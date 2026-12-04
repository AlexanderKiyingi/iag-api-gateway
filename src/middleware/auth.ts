import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  createAuthClient,
  GROUP_ADMIN,
  groupsFromClaims,
  hasAnyPermission,
  isStaff,
  type PrincipalClaims,
} from "@iag/auth-client";
import { appAllowed, blockedTool } from "../tool-access.js";
import { sendGatewayError } from "../errors.js";
import { matchPolicy } from "../policies.js";
import { isProxiedPath } from "../routes.js";

export interface GatewayAuthConfig {
  jwksUrl: string;
  issuer: string;
  /** Required after the hard cutover. The gateway accepts only tokens whose
   *  audience array contains this value (default "iag.gateway"). Backends each
   *  verify their own audience separately. */
  audience: string | string[];
}

/**
 * A limiter from @fastify/rate-limit's createRateLimit (shares its store).
 * `isAllowed: true` only means the key is allow-listed; a counted request
 * comes back `isAllowed: false` and is over budget when `isExceeded`.
 */
export type PrincipalLimiter = (request: FastifyRequest) => Promise<
  | { isAllowed: true; key: string }
  | {
      isAllowed: false;
      key: string;
      max: number;
      remaining: number;
      ttlInSeconds: number;
      isExceeded: boolean;
    }
>;

export function registerAuthMiddleware(
  app: FastifyInstance,
  config: GatewayAuthConfig,
  principalLimiter?: PrincipalLimiter,
) {
  const auth = createAuthClient({
    jwksUrl: config.jwksUrl,
    issuer: config.issuer,
    audience: config.audience,
  });

  app.addHook(
    "onRequest",
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        await enforceAuthPolicy(request, reply, auth, principalLimiter);
      } catch (err) {
        request.log.error({ err }, "auth middleware failed");
        sendGatewayError(
          reply,
          500,
          "INTERNAL_ERROR",
          "Authentication check failed",
        );
      }
    },
  );
}

/**
 * Whether a request may carry its access token as ?token=: a WebSocket upgrade
 * (the Upgrade header is the authoritative signal) or an EventSource stream
 * (a GET that accepts text/event-stream). Neither can set an Authorization
 * header from a browser. Every other request must use the header, so a token
 * pasted into an ordinary URL is not honoured.
 */
export function acceptsQueryToken(
  method: string,
  headers: { upgrade?: string; accept?: string },
): boolean {
  if (headers.upgrade?.toLowerCase() === "websocket") return true;
  return method === "GET" && (headers.accept ?? "").toLowerCase().includes("text/event-stream");
}

async function enforceAuthPolicy(
  request: FastifyRequest,
  reply: FastifyReply,
  auth: ReturnType<typeof createAuthClient>,
  principalLimiter?: PrincipalLimiter,
) {
  const path = request.url.split("?")[0] ?? request.url;
  const policy = matchPolicy(path, request.method);

  if (!policy) {
    if (isProxiedPath(path)) {
      return sendGatewayError(
        reply,
        403,
        "FORBIDDEN",
        "No route policy matches this path",
        { reason: "no_route_policy" },
      );
    }
    return;
  }

  if (policy.public) {
    return;
  }

  let token: string | undefined;
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    token = header.slice("Bearer ".length);
  } else if (acceptsQueryToken(request.method, request.headers)) {
    // Browsers cannot set an Authorization header on a WebSocket or an
    // EventSource, so clients pass the access token as ?token=. Lift it to a
    // Bearer header for the upstream. This applies to every service exposing
    // a WS upgrade endpoint (project-management /v1/ws/workspace,
    // contract-management, the notifications in-app socket at
    // /v1/realtime/ws, …) and to SSE streams (notifications
    // /v1/realtime/stream).
    const q = request.url.includes("?") ? request.url.split("?")[1] : "";
    const fromQuery = new URLSearchParams(q).get("token");
    if (fromQuery) {
      token = fromQuery;
      request.headers.authorization = `Bearer ${fromQuery}`;
    }
  }

  if (!token) {
    return sendGatewayError(
      reply,
      401,
      "UNAUTHORIZED",
      "Missing bearer token",
    );
  }
  let principal;
  try {
    principal = await auth.verifyAccessToken(token);
  } catch {
    return sendGatewayError(
      reply,
      401,
      "UNAUTHORIZED",
      "Invalid or expired token",
    );
  }

  // Stash the verified principal for downstream observability hooks.
  // The gateway no longer injects X-IAG-* trust headers — backends verify
  // the same Authorization header against their own audience.
  request.auth = principal;

  // A person blocked from the calling tool is refused before any permission
  // check, whatever their roles grant (tool-access.ts).
  // Each signed-in person (or service client) draws on a budget of their own,
  // so one busy user behind a shared server address cannot starve the rest.
  if (principalLimiter) {
    const limit = await principalLimiter(request);
    if (!limit.isAllowed && limit.isExceeded) {
      reply.header("retry-after", String(limit.ttlInSeconds));
      reply.header("x-ratelimit-limit", String(limit.max));
      reply.header("x-ratelimit-remaining", "0");
      request.log.warn({ key: limit.key, url: request.url }, "per-user rate limit exceeded");
      return sendGatewayError(
        reply,
        429,
        "TOO_MANY_REQUESTS",
        `Too many requests from this account; try again in ${limit.ttlInSeconds}s.`,
        { reason: "user_rate_limited" },
      );
    }
  }

  const blocked = blockedTool(principal, request.headers["x-iag-app"]);
  if (blocked) {
    return sendGatewayError(
      reply,
      403,
      "TOOL_ACCESS_BLOCKED",
      "Your account is not allowed to use this tool. Ask an administrator to restore access.",
      { reason: "tool_access_blocked", detail: blocked },
    );
  }

  // A route kept to named tools (e.g. registering a contractor) is refused
  // from any other tool before the permission checks.
  if (policy.apps?.length && !appAllowed(principal, request.headers["x-iag-app"], policy.apps)) {
    return sendGatewayError(
      reply,
      403,
      "TOOL_NOT_ALLOWED",
      "This action is only available in another IAG tool.",
      { reason: "tool_not_allowed", detail: policy.apps.join(", ") },
    );
  }

  // Propagate the correlation id so upstream services join the same trace.
  if (request.requestId) {
    request.headers["x-request-id"] = request.requestId;
    request.headers["x-correlation-id"] = request.requestId;
  }

  if (policy.requireAllPermissions?.length) {
    if (
      !auth.authorize(principal, {
        permissions: policy.requireAllPermissions,
        all: true,
      })
    ) {
      return sendGatewayError(
        reply,
        403,
        "FORBIDDEN",
        `Missing required permission (need all of: ${policy.requireAllPermissions.join(", ")})`,
        { required_all_permissions: policy.requireAllPermissions },
      );
    }
  }

  if (
    policy.authenticated &&
    !policy.permissions?.length &&
    !policy.requireStaff &&
    !policy.requireAdmin
  ) {
    return;
  }

  if (
    policy.fleetPlatformAdminRead &&
    canFleetPlatformAdminRead(principal, policy.permissions)
  ) {
    return;
  }

  if (
    !auth.authorize(principal, {
      permissions: policy.permissions,
      requireStaff: policy.requireStaff,
      requireAdmin: policy.requireAdmin,
    })
  ) {
    let message = "Access denied for this route";
    if (policy.requireAdmin) {
      message = "Admin access required";
    } else if (policy.requireStaff) {
      message = "Staff access required";
    } else if (policy.permissions?.length) {
      message = `Missing required permission (need one of: ${policy.permissions.join(", ")})`;
    }
    return sendGatewayError(reply, 403, "FORBIDDEN", message, {
      required_permission: policy.permissions,
      require_staff: policy.requireStaff,
      require_admin: policy.requireAdmin,
    });
  }
}

function canFleetPlatformAdminRead(
  principal: PrincipalClaims,
  required: string[] | undefined,
): boolean {
  if (!required?.length) {
    return false;
  }
  if (hasAnyPermission(principal, required)) {
    return true;
  }
  return isStaff(principal) && groupsFromClaims(principal).includes(GROUP_ADMIN);
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: import("@iag/auth-client").VerifiedPrincipal;
  }
}

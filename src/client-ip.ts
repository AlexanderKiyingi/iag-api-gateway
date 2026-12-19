/**
 * Which address a request is "from", for rate limits and for upstreams.
 *
 * Frontends call the gateway from their server, so `request.ip` (one trusted
 * edge hop, see TRUST_PROXY) is the frontend server's egress address: every
 * user of one app shares each per-IP budget, here and in the services. A
 * frontend that holds a forwarding key may say which browser it is calling
 * for; anyone else's claim is ignored.
 *
 * Upstreams get exactly one X-Forwarded-For value — this address — instead
 * of the client's header passed through. Services behind the gateway (gin's
 * default trusts every hop and reads the left-most entry) otherwise key their
 * own limits on whatever the caller wrote there.
 */
import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { isIP } from "node:net";

/** The browser address a frontend server is calling on behalf of. */
export const CLIENT_IP_HEADER = "x-iag-client-ip";
/** Proves the caller is a frontend allowed to set CLIENT_IP_HEADER. */
export const FORWARD_KEY_HEADER = "x-iag-forward-key";

/** Shortest key accepted: long enough that guessing is not an option. */
export const MIN_FORWARD_KEY_LENGTH = 32;

export type ClientIpSource = {
  ip: string;
  headers: IncomingHttpHeaders;
};

/**
 * FRONTEND_FORWARD_KEYS: comma-separated, so a key can be rotated by adding
 * the new one, moving every frontend over, then dropping the old one.
 */
export function parseForwardKeys(raw: string | undefined): Buffer[] {
  const keys = (raw ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  for (const k of keys) {
    if (k.length < MIN_FORWARD_KEY_LENGTH) {
      throw new Error(
        `FRONTEND_FORWARD_KEYS: every key needs at least ${MIN_FORWARD_KEY_LENGTH} characters`,
      );
    }
  }
  return keys.map((k) => Buffer.from(k, "utf8"));
}

function single(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v ?? "").trim();
}

function keyMatches(presented: string, keys: Buffer[]): boolean {
  if (!presented) return false;
  const got = Buffer.from(presented, "utf8");
  let ok = false;
  // Check every key so timing does not say which one (or how many) exist.
  for (const k of keys) {
    if (k.length === got.length && timingSafeEqual(k, got)) ok = true;
  }
  return ok;
}

/** Set by the federation gateway on its direct internal calls only. */
export const ON_BEHALF_OF_HEADER = "x-on-behalf-of";

export function createClientIpResolver(keys: Buffer[]) {
  const seen = new WeakMap<object, string>();
  return function clientIp(request: ClientIpSource): string {
    const cached = seen.get(request);
    if (cached !== undefined) return cached;
    let ip = request.ip;
    if (keys.length > 0 && keyMatches(single(request.headers[FORWARD_KEY_HEADER]), keys)) {
      const claimed = single(request.headers[CLIENT_IP_HEADER]);
      if (isIP(claimed)) ip = claimed;
    }
    seen.set(request, ip);
    return ip;
  };
}

/**
 * Headers sent upstream: the forwarding pair never leaves the gateway, and the
 * client address is stated once rather than passed through from the caller.
 */
export function upstreamHeaders(
  headers: IncomingHttpHeaders,
  ip: string,
): IncomingHttpHeaders {
  const out: IncomingHttpHeaders = { ...headers };
  delete out[CLIENT_IP_HEADER];
  delete out[FORWARD_KEY_HEADER];
  delete out["x-real-ip"];
  delete out.forwarded;
  // Only the federation gateway may name the user it acts for, and it does so
  // on its own internal calls, never through here. See strip-headers.ts.
  delete out[ON_BEHALF_OF_HEADER];
  if (ip) {
    out["x-forwarded-for"] = ip;
    out["x-real-ip"] = ip;
  } else {
    delete out["x-forwarded-for"];
  }
  return out;
}

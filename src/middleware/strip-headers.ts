import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ON_BEHALF_OF_HEADER } from "../client-ip.js";

/**
 * Reject any client request that includes one of the legacy X-IAG-* trust
 * headers. Pre-cutover, the gateway injected these after JWT verification and
 * backends trusted them via GATEWAY_INTERNAL_SECRET. Post-cutover, the gateway
 * forwards the original Bearer token and backends verify it directly — these
 * headers no longer carry meaning and accepting them would re-open the trust
 * vector.
 */
const FORBIDDEN_CLIENT_HEADERS = [
  "x-iag-user-id",
  "x-iag-email",
  "x-iag-groups",
  "x-iag-roles",
  "x-iag-permissions",
  "x-iag-is-superuser",
  "x-iag-is-staff",
  "x-iag-gateway-secret",
] as const;

export function registerStripTrustHeaders(app: FastifyInstance) {
  app.addHook(
    "onRequest",
    async (request: FastifyRequest, reply: FastifyReply) => {
      // X-On-Behalf-Of names the user a service is acting for. Services honour
      // it only from the federation gateway's own service token, on that
      // gateway's direct internal calls. Nothing arriving through the public
      // gateway may carry it, so it is dropped (not refused: a site node or a
      // stale client sending it should still get its request served, just
      // without the claim). Removing it here also covers WebSocket upgrades,
      // which do not pass through upstreamHeaders.
      delete request.headers[ON_BEHALF_OF_HEADER];

      for (const name of FORBIDDEN_CLIENT_HEADERS) {
        if (request.headers[name] !== undefined) {
          return reply.status(400).send({
            error: {
              code: "BAD_REQUEST",
              message: `Header ${name} is not permitted; the gateway no longer trusts client-supplied principal headers`,
            },
            reason: `header ${name} is not permitted`,
          });
        }
      }
    },
  );
}

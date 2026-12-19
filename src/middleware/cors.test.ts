import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { corsHasWildcard, parseCORSOrigins } from "./cors.js";

describe("parseCORSOrigins", () => {
  it("reads the canonical key first, then the legacy ones", () => {
    assert.deepEqual(
      parseCORSOrigins({ CORS_ALLOWED_ORIGINS: "https://a.example", CORS_ORIGIN: "https://b.example" }),
      ["https://a.example"],
    );
    assert.deepEqual(parseCORSOrigins({ CORS_ORIGIN: "https://b.example" }), ["https://b.example"]);
  });

  // A browser Origin header is scheme://host[:port] and never carries a
  // trailing slash, so an allowlist entry pasted from an address bar silently
  // fails to match and reads as "CORS is broken for that one app".
  it("normalises trailing slashes so pasted URLs still match", () => {
    assert.deepEqual(
      parseCORSOrigins({ CORS_ORIGIN: "https://dmsiag.vercel.app/,https://crmtooliag.vercel.app" }),
      ["https://dmsiag.vercel.app", "https://crmtooliag.vercel.app"],
    );
  });

  it("tolerates the whitespace and newlines multi-line env values pick up", () => {
    assert.deepEqual(
      parseCORSOrigins({ CORS_ORIGIN: " https://a.example , https://b.example \n" }),
      ["https://a.example", "https://b.example"],
    );
  });

  it("drops empty entries from a trailing comma", () => {
    assert.deepEqual(parseCORSOrigins({ CORS_ORIGIN: "https://a.example,," }), ["https://a.example"]);
  });

  it("passes a wildcard through untouched", () => {
    assert.deepEqual(parseCORSOrigins({ CORS_ORIGIN: "*" }), ["*"]);
    assert.equal(corsHasWildcard(parseCORSOrigins({ CORS_ORIGIN: "*" })), true);
  });

  it("falls back to localhost when nothing is configured", () => {
    assert.deepEqual(parseCORSOrigins({}), ["http://localhost:3000", "http://localhost:5173"]);
  });
});

describe("registerCORS", () => {
  it("lets browsers send Idempotency-Key and If-Match, and read ETag and Idempotent-Replayed", async () => {
    const { default: Fastify } = await import("fastify");
    const { registerCORS } = await import("./cors.js");
    const app = Fastify();
    await registerCORS(app, { CORS_ALLOWED_ORIGINS: ["https://app.example"] } as never);
    app.post("/x", async (_req, reply) => {
      reply.header("ETag", '"3"').header("Idempotent-Replayed", "true");
      return {};
    });
    await app.ready();

    const pre = await app.inject({
      method: "OPTIONS",
      url: "/x",
      headers: {
        origin: "https://app.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "idempotency-key,if-match",
      },
    });
    const allowed = String(pre.headers["access-control-allow-headers"]).toLowerCase().split(/,\s*/);
    assert.ok(allowed.includes("idempotency-key"), allowed.join(","));
    assert.ok(allowed.includes("if-match"), allowed.join(","));

    const res = await app.inject({
      method: "POST",
      url: "/x",
      headers: { origin: "https://app.example", "content-type": "application/json" },
      payload: "{}",
    });
    const exposed = String(res.headers["access-control-expose-headers"]).toLowerCase().split(/,\s*/);
    assert.ok(exposed.includes("etag"), exposed.join(","));
    assert.ok(exposed.includes("idempotent-replayed"), exposed.join(","));
    await app.close();
  });
});

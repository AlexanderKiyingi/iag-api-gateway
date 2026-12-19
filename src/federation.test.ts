import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import httpProxy from "@fastify/http-proxy";
import Fastify, { type FastifyInstance } from "fastify";
import { createClientIpResolver, upstreamHeaders } from "./client-ip.js";
import { registerStripTrustHeaders } from "./middleware/strip-headers.js";
import { matchPolicy } from "./policies.js";
import {
  FEDERATION_READ_TIMEOUT_MS,
  isLoopbackUpstream,
  unconfiguredUpstreams,
  matchUpstreamRoute,
  rewriteUpstreamPath,
  upstreamRoutes,
  upstreamTimeoutOptions,
  type UpstreamRoute,
} from "./routes.js";

describe("federation gateway route", () => {
  it("routes /api/v1/federation to UPSTREAM_FEDERATION_GATEWAY, rewritten to /", () => {
    const r = upstreamRoutes["/api/v1/federation"];
    assert.equal(r?.envKey, "UPSTREAM_FEDERATION_GATEWAY");
    assert.equal(r?.rewritePrefix, "/");
    for (const [gatewayPath, upstreamPath] of [
      ["/api/v1/federation/v1/sync/pull", "/v1/sync/pull"],
      ["/api/v1/federation/v1/pull", "/v1/pull"],
      ["/api/v1/federation/v1/sync/push", "/v1/sync/push"],
      ["/api/v1/federation/health", "/health"],
    ] as const) {
      const route = matchUpstreamRoute(gatewayPath);
      assert.equal(route?.prefix, "/api/v1/federation", gatewayPath);
      assert.equal(rewriteUpstreamPath(gatewayPath, route!), upstreamPath);
    }
  });

  it("defaults to loopback on 4022, so an unset variable in production 503s", () => {
    // The default only applies with the variable unset, as in this test run.
    if (process.env.UPSTREAM_FEDERATION_GATEWAY) return;
    const r = upstreamRoutes["/api/v1/federation"]!;
    assert.equal(r.upstream, "http://127.0.0.1:4022");
    assert.equal(isLoopbackUpstream(r.upstream), true);
    assert.ok(unconfiguredUpstreams().some((u) => u.envKey === "UPSTREAM_FEDERATION_GATEWAY"));
    // Not farmer-services' local port.
    assert.notEqual(r.upstream, upstreamRoutes["/api/v1/farmer-services"]?.upstream);
  });

  it("needs a bearer token for everything under /v1, never public", () => {
    for (const m of ["GET", "POST"]) {
      for (const path of [
        "/api/v1/federation/v1/sync/pull",
        "/api/v1/federation/v1/sync/push",
        "/api/v1/federation/v1/nodes",
        "/api/v1/federation/v1/conflicts/x/resolve",
      ]) {
        const p = matchPolicy(path, m);
        assert.equal(p?.authenticated, true, `${m} ${path}`);
        assert.notEqual(p?.public, true, `${m} ${path}`);
      }
    }
  });

  it("leaves only the probes public, and nothing outside /v1 or the probes", () => {
    assert.equal(matchPolicy("/api/v1/federation/health", "GET")?.public, true);
    assert.equal(matchPolicy("/api/v1/federation/ready", "GET")?.public, true);
    // No policy on a proxied path is a 403 no_route_policy at the gateway.
    assert.equal(matchPolicy("/api/v1/federation/metrics", "GET"), undefined);
  });
});

describe("upstream read timeout selection", () => {
  it("gives the federation long-poll at least 90s, within the edge's 120s", () => {
    const route = matchUpstreamRoute("/api/v1/federation/v1/sync/pull")!;
    const { timeout } = upstreamTimeoutOptions(route);
    assert.equal(timeout, FEDERATION_READ_TIMEOUT_MS);
    assert.ok(timeout! >= 90_000);
    assert.ok(timeout! <= 120_000, "nginx proxy_read_timeout is 120s");
  });

  it("leaves every other route on the proxy default", () => {
    for (const route of Object.values(upstreamRoutes)) {
      if (route.prefix === "/api/v1/federation") continue;
      assert.deepEqual(upstreamTimeoutOptions(route), {}, route.prefix);
    }
  });
});

describe("through the proxy", () => {
  let upstream: Server;
  let app: FastifyInstance;
  let seen: Array<{ url?: string; headers: IncomingHttpHeaders }> = [];

  before(async () => {
    upstream = createServer((req, res) => {
      seen.push({ url: req.url, headers: req.headers });
      const delay = req.url?.startsWith("/slow") ? 2_500 : 0;
      setTimeout(() => {
        res.setHeader("content-type", "application/json");
        res.end("{}");
      }, delay);
    });
    await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;

    app = Fastify();
    registerStripTrustHeaders(app);
    const clientIp = createClientIpResolver([]);
    const routes: UpstreamRoute[] = [
      { ...upstreamRoutes["/api/v1/federation"]!, upstream: base },
      // Same wiring as main.ts, with a short timeout so the test can see it bite.
      { envKey: "T", upstream: base, prefix: "/short", rewritePrefix: "/", readTimeoutMs: 500 },
      { envKey: "T", upstream: base, prefix: "/default", rewritePrefix: "/" },
    ];
    for (const config of routes) {
      await app.register(httpProxy, {
        upstream: config.upstream,
        prefix: config.prefix,
        rewritePrefix: config.rewritePrefix,
        replyOptions: {
          ...upstreamTimeoutOptions(config),
          rewriteRequestHeaders: (request, headers) => upstreamHeaders(headers, clientIp(request)),
        },
      });
    }
    await app.ready();
  });

  after(async () => {
    await app.close();
    await new Promise<void>((r) => upstream.close(() => r()));
  });

  it("reaches the federation upstream at the rewritten path, query intact", async () => {
    seen = [];
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/federation/v1/sync/pull?wait=60",
      headers: { authorization: "Bearer t" },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(seen[0]?.url, "/v1/sync/pull?wait=60");
    assert.equal(seen[0]?.headers.authorization, "Bearer t");
  });

  it("strips a client-sent X-On-Behalf-Of before it reaches any upstream", async () => {
    for (const url of ["/api/v1/federation/v1/sync/push", "/default/x"]) {
      seen = [];
      const res = await app.inject({
        method: "POST",
        url,
        headers: {
          "content-type": "application/json",
          "x-on-behalf-of": "someone-else",
          "idempotency-key": "k1",
        },
        payload: "{}",
      });
      assert.equal(res.statusCode, 200, url);
      assert.equal(seen[0]?.headers["x-on-behalf-of"], undefined, url);
      // Ordinary headers still pass through.
      assert.equal(seen[0]?.headers["idempotency-key"], "k1", url);
    }
  });

  it("drops X-On-Behalf-Of in upstreamHeaders too", () => {
    const out = upstreamHeaders({ "x-on-behalf-of": "u", authorization: "Bearer t" }, "203.0.113.5");
    assert.equal(out["x-on-behalf-of"], undefined);
    assert.equal(out.authorization, "Bearer t");
  });

  it("applies a route's read timeout and leaves routes without one alone", async () => {
    const short = await app.inject({ method: "GET", url: "/short/slow" });
    assert.equal(short.statusCode, 504);
    const dflt = await app.inject({ method: "GET", url: "/default/slow" });
    assert.equal(dflt.statusCode, 200);
  });
});

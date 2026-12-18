import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchPolicy } from "./policies.js";
import { upstreamRoutes } from "./routes.js";
import { PLATFORM_ACCESS } from "./service-permissions.js";

describe("logistics service", () => {
  it("routes /api/v1/logistics to UPSTREAM_LOGISTICS, rewritten to /", () => {
    const r = upstreamRoutes["/api/v1/logistics"];
    assert.equal(r?.envKey, "UPSTREAM_LOGISTICS");
    assert.equal(r?.rewritePrefix, "/");
  });

  it("gates reads on its own platform access plus a logistics view codename", () => {
    const p = matchPolicy("/api/v1/logistics/api/shipments", "GET");
    assert.deepEqual(p?.requireAllPermissions, [PLATFORM_ACCESS.logistics]);
    assert.ok(p?.permissions?.includes("logistics.view_shipment"));
    assert.ok(!p?.permissions?.some((c) => c.startsWith("fleet.")));
  });

  it("gates writes on a logistics add/change/delete codename", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
      const p = matchPolicy("/api/v1/logistics/api/lane-rates/x", m);
      assert.deepEqual(p?.requireAllPermissions, [PLATFORM_ACCESS.logistics], m);
      assert.ok(p?.permissions?.includes("logistics.change_lane_rate"), m);
      assert.ok(!p?.permissions?.includes("logistics.view_lane_rate"), m);
    }
  });

  it("uses its own gate, platform.access_logistics, not fleet's", () => {
    assert.equal(PLATFORM_ACCESS.logistics, "platform.access_logistics");
    for (const m of ["GET", "POST"]) {
      assert.ok(!matchPolicy("/api/v1/logistics/api/shipments", m)?.requireAllPermissions?.includes(PLATFORM_ACCESS.fleet), m);
    }
  });

  it("leaves health public", () => {
    assert.equal(matchPolicy("/api/v1/logistics/health", "GET")?.public, true);
  });
});

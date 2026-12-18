import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchPolicy } from "./policies.js";
import { upstreamRoutes } from "./routes.js";
import { PLATFORM_ACCESS } from "./service-permissions.js";

describe("machine-control service", () => {
  it("routes /api/v1/machine-control to UPSTREAM_MACHINE_CONTROL, rewritten to /", () => {
    const r = upstreamRoutes["/api/v1/machine-control"];
    assert.equal(r?.envKey, "UPSTREAM_MACHINE_CONTROL");
    assert.equal(r?.rewritePrefix, "/");
    assert.ok(!r?.websocket, "no WebSocket through the gateway");
  });

  it("gates /api on its own platform access plus a machine_control codename", () => {
    for (const m of ["GET", "POST", "PATCH", "PUT"]) {
      const p = matchPolicy("/api/v1/machine-control/api/commands", m);
      assert.deepEqual(p?.requireAllPermissions, [PLATFORM_ACCESS.machineControl], m);
      assert.ok(p?.permissions?.every((c) => c.startsWith("machine_control.")), m);
      assert.ok(!p?.public, m);
    }
  });

  it("has no policy for the agent stream, so the gateway refuses it", () => {
    assert.equal(matchPolicy("/api/v1/machine-control/agent/v1/stream", "GET"), undefined);
  });

  it("leaves health public", () => {
    assert.equal(matchPolicy("/api/v1/machine-control/health", "GET")?.public, true);
    assert.equal(matchPolicy("/api/v1/machine-control/ready", "GET")?.public, true);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APPROVAL_CHAIN_ROUTES, CONFIRM_MONEY_APPROVAL_CHAINS, matchPolicy } from "./policies.js";

describe("approval chain routes", () => {
  it("lets the manage or confirm permission edit, without the service's platform gate", () => {
    for (const r of APPROVAL_CHAIN_ROUTES) {
      for (const [path, method] of [
        [`${r.base}/admin/approval-chains`, "GET"],
        [`${r.base}/admin/approval-chains/payment`, "PUT"],
        [`${r.base}/admin/approval-chains/payment/confirm`, "POST"],
        [`${r.base}/admin/approval-chains/payment/draft`, "DELETE"],
      ] as const) {
        const p = matchPolicy(path, method);
        assert.deepEqual(p?.permissions, [r.manage, CONFIRM_MONEY_APPROVAL_CHAINS], `${method} ${path}`);
        assert.equal(p?.requireAllPermissions, undefined, `${method} ${path}`);
        assert.notEqual(p?.public, true);
      }
    }
  });

  it("lets any signed-in user read chains, but not write through the read path", () => {
    for (const r of APPROVAL_CHAIN_ROUTES) {
      const read = matchPolicy(`${r.base}/approval-chains/payment@2`, "GET");
      assert.equal(read?.authenticated, true, r.base);
      assert.equal(read?.permissions, undefined, r.base);
      const write = matchPolicy(`${r.base}/approval-chains/payment`, "PUT");
      assert.notEqual(write?.prefix, `${r.base}/approval-chains`, `PUT on read path ${r.base}`);
    }
  });

  it("does not widen a neighbouring route", () => {
    const p = matchPolicy("/api/v1/finance/v1/approvals/tiers", "GET");
    assert.notEqual(p?.prefix?.includes("approval-chains"), true);
  });
});

describe("approval progress", () => {
  it("is readable by any signed-in user on fleet and maintenance", () => {
    assert.equal(matchPolicy("/api/v1/fleet/api/approval-progress/fuel.request/abc", "GET")?.authenticated, true);
    assert.equal(matchPolicy("/api/v1/mes/api/v1/approval-progress/work_order.approval/WO-12", "GET")?.authenticated, true);
  });
});

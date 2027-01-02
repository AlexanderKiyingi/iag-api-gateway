import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isProxiedPath } from "./routes.js";
import { CONTRACTOR_REGISTRATION_APPS, matchPolicy } from "./policies.js";
import { PLATFORM_ACCESS, erpMutatePermissions, erpViewPermissions, mesAdminWritePermissions, mesMutatePermissions, mesViewPermissions, productionAdminWritePermissions, productionMutatePermissions, productionViewPermissions, scmViewPermissions } from "./service-permissions.js";

describe("gateway policies", () => {
  it("guards every tool settings report like the service's own admin reads", () => {
    // IAG Admin's tool pages read GET .../settings from each service. None may
    // fall through to a service-wide read rule that any tool user passes.
    const reports = [
      "/api/v1/production/api/v1/admin/settings",
      "/api/v1/finance/v1/admin/settings",
      "/api/v1/warehouse/api/v1/admin/settings",
      "/api/v1/procurement/api/v1/admin/settings",
      "/api/v1/fleet/api/admin/settings",
      "/api/v1/erp/api/v1/admin/settings",
      "/api/v1/mes/api/v1/admin/settings",
      "/api/v1/quality-control/api/v1/admin/settings",
      "/api/v1/machine-control/api/settings",
      "/api/v1/dms/v1/admin/settings",
      "/api/v1/crm/v1/admin/settings",
      "/api/v1/project-management/api/v1/admin/settings",
      "/api/v1/contract-management/v1/admin/settings",
      "/api/v1/authentication/v1/admin/settings",
      "/api/v1/notifications/v1/admin/tool-settings",
      "/api/v1/traceability/api/v1/admin/settings",
      "/api/v1/supply-chain/api/v1/admin/tool-settings",
      "/api/v1/farmer-services/v1/admin/settings",
    ];
    for (const path of reports) {
      const policy = matchPolicy(path, "GET");
      assert.ok(policy, path);
      assert.match(policy.prefix, /\/(admin|settings)/, `${path} matched ${policy.prefix}`);
      assert.ok(
        policy.requireAdmin || (policy.permissions?.length ?? 0) > 0 || policy.requireStaff,
        `${path} is not admin-guarded`,
      );
      assert.notEqual(policy.authenticated, true, path);
    }
  });

  it("lets every signed-in member of staff reach their own HR, and nothing more", () => {
    // Ordinary staff hold no erp.* codename; iag-erp decides these per caller.
    for (const [path, method] of [
      ["/api/v1/erp/api/v1/me/desk", "GET"],
      ["/api/v1/erp/api/v1/me/employee", "GET"],
      ["/api/v1/erp/api/v1/me/leave-requests", "POST"],
      ["/api/v1/erp/api/v1/me/leave-requests/abc/cancel", "POST"],
      ["/api/v1/erp/api/v1/me/clock-in", "POST"],
      ["/api/v1/erp/api/v1/me/details", "PATCH"],
      ["/api/v1/erp/api/v1/staff-requests", "GET"],
      ["/api/v1/erp/api/v1/staff-requests", "POST"],
      ["/api/v1/erp/api/v1/staff-requests/abc/withdraw", "POST"],
      ["/api/v1/erp/api/v1/hr-settings", "GET"],
      ["/api/v1/erp/api/v1/staff-payments/mode", "GET"],
      ["/api/v1/erp/api/v1/holidays", "GET"],
      ["/api/v1/erp/api/v1/leave-policies", "GET"],
    ] as const) {
      const policy = matchPolicy(path, method);
      assert.equal(policy?.authenticated, true, `${method} ${path}`);
      assert.equal(policy?.permissions, undefined, `${method} ${path}`);
      assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.erp], `${method} ${path}`);
    }
    // Everything else keeps the HR pre-filter: changing settings, other
    // people's records, look-alike prefixes.
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/hr-settings", "PATCH")?.permissions, erpMutatePermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/leave-requests", "GET")?.permissions, erpViewPermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/attendance/clock-in", "POST")?.permissions, erpMutatePermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/members", "GET")?.permissions, erpViewPermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/staff-requestsx", "GET")?.permissions, erpViewPermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/staff-payments/modes", "GET")?.permissions, erpViewPermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/holidays", "POST")?.permissions, erpMutatePermissions);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/leave-policies", "PUT")?.permissions, erpMutatePermissions);
  });

  it("lets every app reach what iag-erp keeps for it, without HR access", () => {
    for (const [path, method] of [
      ["/app-settings", "GET"],
      ["/app-settings/divisions", "PUT"],
      ["/app-changes", "GET"],
      ["/me/form-drafts", "PUT"],
      ["/me/form-drafts/abc", "DELETE"],
      ["/me/app-changes", "POST"],
    ] as const) {
      const policy = matchPolicy(`/api/v1/erp/api/v1${path}`, method);
      assert.equal(policy?.authenticated, true, path);
      assert.equal(policy?.requireAllPermissions ?? policy?.permissions, undefined, path);
    }
    // The HR app's own settings, and the rest of /me, still need HR access.
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/me/desk", "GET")?.requireAllPermissions, [PLATFORM_ACCESS.erp]);
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/app-settingsx", "GET")?.permissions, erpViewPermissions);
    for (const method of ["GET", "POST", "PATCH"]) {
      assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/audit/findings", method)?.permissions, ["auditing.view", "auditing.manage"]);
    }
    assert.deepEqual(matchPolicy("/api/v1/erp/api/v1/audit-trail", "GET")?.permissions, erpViewPermissions);
  });

  it("proxied paths without policy are identifiable", () => {
    assert.equal(isProxiedPath("/api/v1/accounts/v1/ledgers"), true);
    assert.equal(isProxiedPath("/health"), false);
    assert.equal(isProxiedPath("/api/v1"), false);
  });

  // The reports equivalents of these two lived here until the route was
  // removed; the supply-chain pair below covers the same two policy shapes.
  it("keeps registering a contractor to Finance, Project Manager and Contract Manager", () => {
    const create = matchPolicy("/api/v1/contract-management/v1/governance/contractors", "POST");
    assert.deepEqual(create?.apps, CONTRACTOR_REGISTRATION_APPS);
    assert.deepEqual(create?.requireAllPermissions, [PLATFORM_ACCESS.contractManagement]);
    // Reading the register, and editing an existing contractor, stay open to
    // any tool the service permits (the security desk reads it).
    for (const [path, method] of [
      ["/api/v1/contract-management/v1/governance/contractors", "GET"],
      ["/api/v1/contract-management/v1/governance/contractors/c1", "PATCH"],
    ] as const) {
      assert.equal(matchPolicy(path, method)?.apps, undefined, `${method} ${path}`);
    }
  });

  it("lets any member of staff ask for a purchase and their department approve it", () => {
    for (const [path, method] of [
      ["requests", "POST"],
      ["requests/mine", "GET"],
      ["requests/department", "GET"],
      ["requests/r1/department-approve", "POST"],
    ] as const) {
      const policy = matchPolicy(`/api/v1/procurement/api/v1/${path}`, method);
      assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.procurement], path);
      assert.equal(policy?.permissions, undefined, path);
    }
    // Everything else there still asks for a Procurement permission.
    assert.ok(matchPolicy("/api/v1/procurement/api/v1/requisitions", "POST")?.permissions?.length);
  });

  it("lets Finance and Procurement set each other's approval limits, and nobody else", () => {
    for (const base of ["/api/v1/procurement/api/v1", "/api/v1/finance/v1"]) {
      for (const [path, method] of [["", "GET"], ["", "PUT"], ["/l1", "DELETE"]] as const) {
        const policy = matchPolicy(`${base}/approval-limits${path}`, method);
        assert.deepEqual(policy?.permissions, ["procurement.manage_approval_chains", "finance.manage_approval_chains"]);
        assert.equal(policy?.requireAllPermissions, undefined);
      }
    }
  });

  it("lets the mail server's signed webhook POST through, and nothing else", () => {
    // The notifications service checks the HMAC signature itself.
    assert.equal(matchPolicy("/api/v1/notifications/v1/webhooks/iag-mail", "POST")?.public, true);
    // Any other method, or the rest of the API, still needs a session.
    assert.equal(matchPolicy("/api/v1/notifications/v1/webhooks/iag-mail", "GET")?.public, undefined);
    assert.equal(matchPolicy("/api/v1/notifications/v1/webhooks/iag-mail", "GET")?.authenticated, true);
    assert.notEqual(matchPolicy("/api/v1/notifications/v1/templates", "POST")?.public, true);
  });

  it("lets forced two-factor enrolment through without a session, and nothing else", () => {
    // Mid sign-in: the mfaToken in the body is the credential.
    for (const path of ["/api/v1/authentication/v1/auth/mfa/setup", "/api/v1/authentication/v1/auth/mfa/confirm"]) {
      assert.equal(matchPolicy(path, "POST")?.public, true, path);
    }
    // Managing your own second factor still needs a session; resetting
    // someone else's needs an administrator.
    const own = matchPolicy("/api/v1/authentication/v1/users/me/mfa/totp/disable", "POST");
    assert.equal(own?.public, undefined);
    assert.equal(own?.authenticated, true);
    assert.equal(matchPolicy("/api/v1/authentication/v1/admin/users/u1/mfa", "DELETE")?.requireAdmin, true);
  });

  it("lets any signed-in user reach Finance's per-app unit settings, and keeps the rest behind finance access", () => {
    for (const [path, method] of [
      ["/api/v1/finance/v1/unit-settings", "GET"],
      ["/api/v1/finance/v1/unit-settings/inventory", "GET"],
      ["/api/v1/finance/v1/unit-settings/inventory", "PUT"],
    ] as const) {
      const policy = matchPolicy(path, method);
      assert.equal(policy?.authenticated, true, `${method} ${path}`);
      assert.equal(policy?.requireAllPermissions, undefined, `${method} ${path}`);
    }
    // Everything else under /v1 still needs Finance platform access.
    assert.deepEqual(matchPolicy("/api/v1/finance/v1/units", "GET")?.requireAllPermissions, [PLATFORM_ACCESS.finance]);
    assert.deepEqual(matchPolicy("/api/v1/finance/v1/unit-settingsx", "GET")?.requireAllPermissions, [PLATFORM_ACCESS.finance]);
  });

  it("matches public supply-chain QR", () => {
    const policy = matchPolicy("/api/v1/supply-chain/public/q/demo", "GET");
    assert.equal(policy?.public, true);
  });

  it("matches scm view permissions on supply-chain API", () => {
    const policy = matchPolicy("/api/v1/supply-chain/api/v1/farmers", "GET");
    assert.deepEqual(policy?.permissions, scmViewPermissions);
    assert.deepEqual(policy?.requireAllPermissions, [
      PLATFORM_ACCESS.supplyChain,
    ]);
  });

  it("requires platform.access_crm on CRM catch-all", () => {
    const policy = matchPolicy("/api/v1/crm/v1/contacts", "GET");
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.crm]);
  });

  it("matches mes view permissions on MES GET API", () => {
    const policy = matchPolicy("/api/v1/mes/api/v1/bootstrap", "GET");
    assert.deepEqual(policy?.permissions, mesViewPermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.mes]);
  });

  it("matches mes mutate permissions on MES POST API", () => {
    const policy = matchPolicy("/api/v1/mes/api/v1/work-orders", "POST");
    assert.deepEqual(policy?.permissions, mesMutatePermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.mes]);
  });

  // These two lists are an any-of pre-filter: a caller holding none of the
  // codenames is refused here, before iag-erp's own RequirePermission runs. A
  // codename the service enforces but the gateway omits therefore makes that
  // whole module unreachable for the role that owns it — which is what had
  // happened to payroll, compensation, recruitment, lifecycle, performance,
  // disciplinary, training and the HR record store.
  //
  // Source of truth: iag-erp internal/models/permissions.go,
  // PermissionDescriptors(). Update both together.
  const ERP_SERVICE_CATALOGUE = [
    "erp.view_hr_overview",
    "erp.view_employee",
    "erp.change_employee",
    "erp.view_leave",
    "erp.change_leave",
    "erp.approve_leave",
    "erp.view_attendance",
    "erp.change_attendance",
    "erp.view_all_hr",
    "erp.view_compensation",
    "erp.change_compensation",
    "erp.view_payslip",
    "erp.view_payroll",
    "erp.run_payroll",
    "erp.approve_payroll",
    "erp.post_payroll",
    "erp.view_recruitment",
    "erp.change_recruitment",
    "erp.view_lifecycle",
    "erp.change_lifecycle",
    "erp.complete_checklist_item",
    "erp.view_performance",
    "erp.change_performance",
    "erp.manage_performance",
    "erp.view_disciplinary",
    "erp.change_disciplinary",
    "erp.view_training",
    "erp.change_training",
    "erp.view_hr_records",
    "erp.change_hr_records",
    "erp.view_production_order",
    "erp.change_production_order",
  ];

  it("admits every erp permission the service enforces", () => {
    const gated = new Set([
      ...erpViewPermissions,
      ...erpMutatePermissions,
      // Admin-only codenames have their own narrower policy on /admin.
      "erp.admin.read",
    ]);
    const unreachable = ERP_SERVICE_CATALOGUE.filter((p) => !gated.has(p));
    assert.deepEqual(
      unreachable,
      [],
      `iag-erp enforces these but the gateway admits nobody holding only them: ${unreachable.join(", ")}`,
    );
  });

  it("does not gate erp routes on codenames the service never registers", () => {
    const registered = new Set(ERP_SERVICE_CATALOGUE);
    const unknown = [...erpViewPermissions, ...erpMutatePermissions].filter(
      (p) => !registered.has(p),
    );
    assert.deepEqual(
      unknown,
      [],
      `Not in iag-erp's PermissionDescriptors(): ${unknown.join(", ")}`,
    );
  });

  it("matches erp view permissions on ERP GET API", () => {
    const policy = matchPolicy("/api/v1/erp/api/v1/employees", "GET");
    assert.deepEqual(policy?.permissions, erpViewPermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.erp]);
  });

  it("matches erp mutate permissions on ERP POST API", () => {
    const policy = matchPolicy("/api/v1/erp/api/v1/payroll/runs", "POST");
    assert.deepEqual(policy?.permissions, erpMutatePermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.erp]);
  });

  it("matches production view permissions on production GET API", () => {
    const policy = matchPolicy("/api/v1/production/api/v1/bootstrap", "GET");
    assert.deepEqual(policy?.permissions, productionViewPermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.production]);
  });

  it("lets maintenance read what each machine makes, and nothing else of production", () => {
    const list = "/api/v1/production/api/v1/machine-products";
    const read = matchPolicy(list, "GET");
    assert.ok(read?.permissions?.includes("mes.view_plant"));
    assert.ok(productionViewPermissions.every((p) => read?.permissions?.includes(p)));
    assert.deepEqual(read?.requireAllPermissions, [PLATFORM_ACCESS.production]);
    assert.deepEqual(matchPolicy(`${list}/PKA-01`, "PUT")?.permissions, productionMutatePermissions);
    assert.deepEqual(matchPolicy("/api/v1/production/api/v1/machines", "GET")?.permissions, productionViewPermissions);
  });

  it("matches production mutate permissions on production POST API", () => {
    const policy = matchPolicy("/api/v1/production/api/v1/production-runs", "POST");
    assert.deepEqual(policy?.permissions, productionMutatePermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.production]);
  });

  it("lets every Maintenance user record activity, view-only ones included", () => {
    const post = matchPolicy("/api/v1/mes/api/v1/activity", "POST");
    assert.equal(post?.authenticated, true);
    assert.equal(post?.permissions, undefined);
    assert.deepEqual(post?.requireAllPermissions, [PLATFORM_ACCESS.mes]);
    // Reading keeps the ordinary view rule, and other writes keep theirs.
    assert.ok(matchPolicy("/api/v1/mes/api/v1/activity", "GET")?.permissions?.length);
    assert.ok(matchPolicy("/api/v1/mes/api/v1/work-orders", "POST")?.permissions?.length);
  });

  it("lets any production user report a client error, and admins read them", () => {
    const post = matchPolicy("/api/v1/production/api/v1/audit/client-events", "POST");
    assert.equal(post?.authenticated, true);
    assert.equal(post?.permissions, undefined);
    assert.deepEqual(post?.requireAllPermissions, [PLATFORM_ACCESS.production]);
    const get = matchPolicy("/api/v1/production/api/v1/audit/client-events", "GET");
    assert.deepEqual(get?.permissions, ["production.admin.read", "audit.view_api_log"]);
    assert.deepEqual(get?.requireAllPermissions, [PLATFORM_ACCESS.production]);
    // Other production writes keep their write codes.
    const run = matchPolicy("/api/v1/production/api/v1/audit/other", "POST");
    assert.deepEqual(run?.permissions, productionMutatePermissions);
  });

  it("matches production admin write on admin POST API", () => {
    const policy = matchPolicy(
      "/api/v1/production/api/v1/admin/integrations/erp/sync",
      "POST",
    );
    assert.deepEqual(policy?.permissions, productionAdminWritePermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.production]);
  });

  it("matches mes admin write on MES admin POST API", () => {
    const policy = matchPolicy(
      "/api/v1/mes/api/v1/admin/jobs/kpi-rollup",
      "POST",
    );
    assert.deepEqual(policy?.permissions, mesAdminWritePermissions);
    assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.mes]);
  });

  it("allows self profile without platform.access_users", () => {
    const policy = matchPolicy("/api/v1/users/v1/me/profile", "GET");
    assert.equal(policy?.authenticated, true);
    assert.equal(policy?.requireAllPermissions, undefined);
  });
});

describe("site security upstream", () => {
  it("is proxied", () => {
    assert.equal(isProxiedPath("/api/v1/security/api/v1/gate-events"), true);
  });

  it("gates reads and writes on platform.access_security only", () => {
    for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
      const policy = matchPolicy("/api/v1/security/api/v1/gate-events", method);
      assert.ok(policy, `${method} must have a policy`);
      assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.security]);
      assert.equal(PLATFORM_ACCESS.security, "platform.access_security");
      assert.equal(policy?.permissions, undefined, "fine-grained security.* RBAC lives in the service");
      assert.notEqual(policy?.public, true);
    }
  });

  it("leaves health and ready public", () => {
    assert.equal(matchPolicy("/api/v1/security/health", "GET")?.public, true);
    assert.equal(matchPolicy("/api/v1/security/ready", "GET")?.public, true);
  });
});

describe("access devices upstream", () => {
  it("gates the apps' API on platform.access_access_devices only", () => {
    for (const method of ["GET", "POST", "PATCH"]) {
      const policy = matchPolicy("/api/v1/access/api/v1/devices", method);
      assert.ok(policy, `${method} must have a policy`);
      assert.deepEqual(policy?.requireAllPermissions, [PLATFORM_ACCESS.accessDevices]);
      assert.equal(PLATFORM_ACCESS.accessDevices, "platform.access_access_devices");
      assert.equal(policy?.permissions, undefined, "fine-grained access.* RBAC lives in the service");
      assert.notEqual(policy?.public, true);
    }
  });

  it("refuses the device endpoint: devices post to the service's own domain", () => {
    assert.equal(matchPolicy("/api/v1/access/iclock/cdata", "POST"), undefined);
    assert.equal(matchPolicy("/api/v1/access/hik/events/token", "POST"), undefined);
  });

  it("leaves health and ready public", () => {
    assert.equal(matchPolicy("/api/v1/access/health", "GET")?.public, true);
    assert.equal(matchPolicy("/api/v1/access/ready", "GET")?.public, true);
  });
});

describe("support upstream", () => {
  const gate = [PLATFORM_ACCESS.support];

  it("has the gate name the auth service registers", () => {
    assert.equal(PLATFORM_ACCESS.support, "platform.access_support");
  });

  it("lets any signed-in person with the gate raise and follow tickets", () => {
    for (const [method, path] of [
      ["POST", "/api/v1/support/v1/tickets"],
      ["GET", "/api/v1/support/v1/my/tickets"],
      ["GET", "/api/v1/support/v1/my/tickets/ST-0001"],
      ["POST", "/api/v1/support/v1/my/tickets/ST-0001/comments"],
    ]) {
      const policy = matchPolicy(path, method);
      assert.ok(policy, `${method} ${path} must have a policy`);
      assert.equal(policy?.authenticated, true);
      assert.deepEqual(policy?.requireAllPermissions, gate);
      assert.equal(policy?.permissions, undefined, "no staff permission to raise a ticket");
      assert.notEqual(policy?.public, true);
    }
  });

  it("needs view to read the queue and manage to change it, both with the gate", () => {
    for (const path of [
      "/api/v1/support/v1/admin/tickets",
      "/api/v1/support/v1/admin/tickets/ST-0001",
      "/api/v1/support/v1/admin/summary",
      "/api/v1/support/v1/admin/settings",
    ]) {
      const policy = matchPolicy(path, "GET");
      assert.deepEqual(policy?.permissions, ["support.view_tickets"], path);
      assert.deepEqual(policy?.requireAllPermissions, gate, path);
    }
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
      const policy = matchPolicy("/api/v1/support/v1/admin/tickets/ST-0001", method);
      assert.deepEqual(policy?.permissions, ["support.manage_tickets"], method);
      assert.deepEqual(policy?.requireAllPermissions, gate, method);
    }
  });

  it("leaves health and ready public and refuses anything outside /v1", () => {
    assert.equal(matchPolicy("/api/v1/support/health", "GET")?.public, true);
    assert.equal(matchPolicy("/api/v1/support/ready", "GET")?.public, true);
    assert.equal(matchPolicy("/api/v1/support/other", "GET"), undefined);
  });
});

describe("aggregated approval desk", () => {
  it("is authenticated by the gateway, not left to the upstreams", () => {
    const policy = matchPolicy("/api/v1/approvals/desk", "GET");
    assert.ok(policy, "the desk route must have a policy — the auth hook skips unmatched non-proxied paths");
    assert.equal(policy?.authenticated, true);
    assert.notEqual(policy?.public, true);
  });

  it("is not a proxied path, so it cannot be swallowed by an upstream prefix", () => {
    assert.equal(isProxiedPath("/api/v1/approvals/desk"), false);
  });
});

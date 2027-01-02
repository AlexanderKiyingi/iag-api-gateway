/** Gateway route authorization — Django-style permissions and staff flags. */

import {
  fleetMutatePermissions,
  logisticsMutatePermissions,
  logisticsViewPermissions,
  machineControlPermissions,
  fleetViewPermissions,
  mesAdminWritePermissions,
  mesMutatePermissions,
  mesViewPermissions,
  productionAdminWritePermissions,
  productionMutatePermissions,
  productionViewPermissions,
  erpAdminReadPermissions,
  erpMutatePermissions,
  erpViewPermissions,
  PLATFORM_ACCESS,
  procurementMutatePermissions,
  procurementViewPermissions,
  scmMutatePermissions,
  scmViewPermissions,
} from "./service-permissions.js";

/**
 * iag-erp routes every signed-in member of staff may reach (see the policy
 * entries below). Keep in step with iag-erp's router: each one either acts on
 * the caller's own staff record or decides per caller in its store.
 */
export const ERP_SELF_SERVICE: readonly { prefix: string; methods?: string[] }[] = [
  { prefix: "/me" },
  { prefix: "/staff-requests" },
  { prefix: "/hr-settings", methods: ["GET"] },
  { prefix: "/staff-payments/mode", methods: ["GET"] },
  // Company calendar and leave rules: what a person's own balance and
  // "coming up" are worked out from. iag-erp guards neither.
  { prefix: "/holidays", methods: ["GET"] },
  { prefix: "/leave-policies", methods: ["GET"] },
];

/**
 * What iag-erp keeps for every IAG app, not only HR: each app's settings, its
 * change history and a person's half-filled forms. The people of those apps
 * need no HR access; iag-erp checks who may change an app's settings or read
 * its history, and serves drafts to their owner only.
 */
const ERP_FOR_EVERY_APP = ["/app-settings", "/app-changes", "/me/form-drafts", "/me/app-changes"];

export interface RoutePolicy {
  prefix: string;
  methods?: string[];
  public?: boolean;
  authenticated?: boolean;
  /** Require is_staff / staff-capable group / superuser */
  requireStaff?: boolean;
  /** Require Django admin access (superuser or staff+admin perms) */
  requireAdmin?: boolean;
  /** At least one permission codename (app_label.action_model) */
  permissions?: string[];
  /** Every codename required (e.g. platform.access_* service gate) */
  requireAllPermissions?: string[];
  /** Allow platform `admin` group read access without explicit fleet.view_* on the JWT */
  fleetPlatformAdminRead?: boolean;
  /**
   * Only these frontends (X-IAG-App) may call; superusers are exempt.
   *
   * The header is set server-side by each frontend but a direct API client can
   * send any value, so this keeps an action in the tools that own it — it is
   * not an authorization boundary. Permissions still decide who may act.
   */
  apps?: readonly string[];
}

/**
 * New contractors are registered only in Finance, Project Manager and Contract
 * Manager. Every other tool reads the register (the security desk picks a
 * standing pass's company from it) but must not be where a contractor first
 * appears.
 */
export const CONTRACTOR_REGISTRATION_APPS = [
  "iag-finance-test",
  "iag-project-manager",
  "iag-contract-manager",
] as const;

/**
 * Stored approval chains (platform-go chainstore, behind each service's
 * APPROVAL_CHAINS_FROM_DB switch). Every service serves the same API:
 *
 *   {base}/approval-chains[/:chain]   read: any signed-in user, so any app can
 *                                     draw a request's steps
 *   {base}/admin/approval-chains/...  list, draft, confirm, drop, history
 *
 * The admin routes are the iag-admin "Approval chains" screen's, so they do not
 * require the service's platform-access gate: a platform admin edits every
 * service's chains from one place. The gateway lets in holders of the
 * service's manage permission or of the money-chain confirm permission; the
 * service itself decides which of its routes each may use (only the confirm
 * permission confirms a money chain, and never by the person who drafted it).
 */
export const CONFIRM_MONEY_APPROVAL_CHAINS = "finance.confirm_money_approval_chains";

export const APPROVAL_CHAIN_ROUTES: readonly { base: string; manage: string; progress?: boolean }[] = [
  { base: "/api/v1/procurement/api/v1", manage: "procurement.manage_approval_chains" },
  { base: "/api/v1/contract-management/v1", manage: "contracts.manage_approval_chains" },
  { base: "/api/v1/contract-management/v1/governance", manage: "contracts.manage_approval_chains" },
  { base: "/api/v1/finance/v1", manage: "finance.manage_approval_chains" },
  { base: "/api/v1/erp/api/v1", manage: "erp.manage_approval_chains" },
  { base: "/api/v1/warehouse/api/v1", manage: "warehouse.manage_approval_chains" },
  { base: "/api/v1/crm/v1", manage: "approval_chains.manage" },
  { base: "/api/v1/quality-control/api/v1", manage: "qc.manage_approval_chains" },
  { base: "/api/v1/dms/v1", manage: "dms.manage_approval_chains" },
  { base: "/api/v1/fleet/api", manage: "fleet.manage_approval_chains", progress: true },
  { base: "/api/v1/mes/api/v1", manage: "mes.manage_approval_chains", progress: true },
];

function approvalChainPolicies(r: { base: string; manage: string; progress?: boolean }): RoutePolicy[] {
  return [
    { prefix: `${r.base}/admin/approval-chains`, permissions: [r.manage, CONFIRM_MONEY_APPROVAL_CHAINS] },
    { prefix: `${r.base}/approval-chains`, methods: ["GET", "HEAD"], authenticated: true },
    // Fleet and maintenance also serve a request's walk through its steps.
    ...(r.progress ? [{ prefix: `${r.base}/approval-progress`, methods: ["GET", "HEAD"], authenticated: true }] : []),
  ];
}

export const routePolicies: RoutePolicy[] = [
  { prefix: "/health", public: true },
  { prefix: "/api/v1/authentication/oauth/token", public: true },
  { prefix: "/api/v1/authentication/oauth/external", public: true },
  { prefix: "/api/v1/authentication/.well-known", public: true },
  { prefix: "/api/v1/authentication/health", public: true },
  { prefix: "/api/v1/authentication/ready", public: true },
  { prefix: "/api/v1/authentication/v1/auth/forgot-password", public: true },
  { prefix: "/api/v1/authentication/v1/auth/reset-password", public: true },
  // Email verification. Both are unauthenticated by design: the verify link is
  // opened from a mail client with no session, and resend is addressed by email
  // rather than by principal. The auth service rate limits both and answers
  // identically for unknown addresses, so neither enumerates accounts.
  { prefix: "/api/v1/authentication/v1/auth/verify-email", public: true },
  { prefix: "/api/v1/authentication/v1/auth/resend-verification", public: true },
  // Forced two-factor enrolment happens mid sign-in, before the user has a
  // session: the request carries the short-lived mfaToken a correct password
  // earned, and the auth service checks it. (Signed-in two-factor management
  // is /v1/users/me/mfa, which stays under the authenticated rule below.)
  { prefix: "/api/v1/authentication/v1/auth/mfa", public: true },
  { prefix: "/api/v1/authentication/v1/admin", requireAdmin: true },
  { prefix: "/api/v1/authentication/v1", authenticated: true },
  { prefix: "/api/v1/accounts/v1/admin", requireAdmin: true },
  { prefix: "/api/v1/notifications/v1/admin", requireAdmin: true },
  /** @deprecated Legacy prefix — mirrors /api/v1/finance RBAC until clients migrate.
   *  Fine-grained RBAC is delegated to the finance service (see /api/v1/finance/v1). */
  {
    prefix: "/api/v1/accounts/v1",
    requireAllPermissions: [PLATFORM_ACCESS.finance],
  },
  {
    prefix: "/api/v1/notifications/v1/dispatch",
    methods: ["POST"],
    permissions: ["notifications.dispatch", "platform.add_servicecall"],
    requireAllPermissions: [PLATFORM_ACCESS.notifications],
  },
  {
    prefix: "/api/v1/notifications/v1/templates",
    requireStaff: true,
    permissions: ["notifications.manage_templates", "auth.change_group"],
    requireAllPermissions: [PLATFORM_ACCESS.notifications],
  },
  // Delivery webhooks from the IAG mail server (bounces and failures). No
  // session can exist: the notifications service verifies each request's
  // HMAC signature (IAG_MAIL_WEBHOOK_SECRET) and answers 404 while unset.
  { prefix: "/api/v1/notifications/v1/webhooks", methods: ["POST"], public: true },
  { prefix: "/api/v1/notifications/health", public: true },
  { prefix: "/api/v1/notifications/ready", public: true },
  {
    prefix: "/api/v1/notifications/v1/realtime",
    requireAllPermissions: [PLATFORM_ACCESS.notifications],
  },
  {
    // Per-user inbox / mark-read / preferences. The notifications service scopes
    // every read to the caller's JWT subject, so any authenticated user may reach
    // their own notifications (e.g. the in-app bell). Sensitive admin / dispatch /
    // templates / realtime paths are gated by the longer-prefix policies above
    // (matchPolicy is longest-prefix-first, so those still win).
    prefix: "/api/v1/notifications/v1",
    authenticated: true,
  },
  { prefix: "/api/v1/chat/health", public: true },
  { prefix: "/api/v1/chat/ready", public: true },
  { prefix: "/api/v1/chat/healthz", public: true },
  // Realtime WS/SSE — the chat service authenticates the socket (?token=) and
  // enforces per-conversation membership; the gateway only checks platform access.
  {
    prefix: "/api/v1/chat/v1/realtime",
    requireAllPermissions: [PLATFORM_ACCESS.chat],
  },
  // Service-to-service internal API (system messages / thread upsert). Callers
  // present a service-account token; the gateway checks platform access and the
  // chat service enforces RequireService.
  {
    prefix: "/api/v1/chat/internal",
    requireAllPermissions: [PLATFORM_ACCESS.chat],
  },
  // Fine-grained chat RBAC (chat.send, chat.manage_participants, chat.link,
  // chat.moderate) and per-conversation membership are enforced by the chat
  // service; the gateway only gates platform access.
  {
    prefix: "/api/v1/chat/v1",
    requireAllPermissions: [PLATFORM_ACCESS.chat],
  },
  { prefix: "/api/v1/accounts/health", public: true },
  { prefix: "/api/v1/accounts/ready", public: true },
  {
    prefix: "/api/v1/finance/v1/portal",
    authenticated: true,
  },
  { prefix: "/api/v1/finance/v1/admin", requireAdmin: true },
  // Fine-grained finance RBAC — granular capability permissions (manage_fx,
  // close_period, submit_efris, …), tiered approvals, and entity scoping — is
  // enforced by the finance service. The gateway only checks platform access, so
  // granting a narrow finance permission (without the broad change_ledger) works
  // end-to-end instead of being blocked here.
  {
    prefix: "/api/v1/finance/v1",
    requireAllPermissions: [PLATFORM_ACCESS.finance],
  },
  // Unit settings per app (finance migration 144). Every frontend reads its own
  // app's settings to fill its unit pickers, and an app's admins edit them, so
  // the finance platform-access gate above would lock out everyone who is not a
  // Finance user. Any signed-in caller reaches the finance service, which
  // answers GET /unit-settings to finance readers, GET /unit-settings/:app to
  // any signed-in caller, and PUT /unit-settings/:app only to Finance's
  // stock-item managers or the app's own admin permissions.
  {
    prefix: "/api/v1/finance/v1/unit-settings",
    authenticated: true,
  },
  { prefix: "/api/v1/finance/health", public: true },
  { prefix: "/api/v1/finance/ready", public: true },
  { prefix: "/api/v1/supply-chain/health", public: true },
  { prefix: "/api/v1/supply-chain/ready", public: true },
  { prefix: "/api/v1/supply-chain/openapi.yaml", public: true },
  { prefix: "/api/v1/supply-chain/public", public: true },
  {
    prefix: "/api/v1/supply-chain/api/v1/portal",
    authenticated: true,
  },
  { prefix: "/api/v1/supply-chain/api/v1/admin", requireAdmin: true },
  {
    prefix: "/api/v1/supply-chain/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: scmMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.supplyChain],
  },
  {
    prefix: "/api/v1/supply-chain/api/v1",
    permissions: scmViewPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.supplyChain],
  },
  { prefix: "/api/v1/fleet/health", public: true },
  { prefix: "/api/v1/fleet/ready", public: true },
  { prefix: "/api/v1/fleet/healthz", public: true },
  {
    prefix: "/api/v1/fleet/api/iot/pings",
    methods: ["POST"],
    public: true,
  },
  {
    prefix: "/api/v1/fleet/api",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: fleetMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.fleet],
  },
  {
    prefix: "/api/v1/fleet/api/admin/audit-logs",
    permissions: ["fleet.view_audit_entry"],
    requireAllPermissions: [PLATFORM_ACCESS.fleet],
  },
  {
    prefix: "/api/v1/fleet/api",
    permissions: fleetViewPermissions,
    fleetPlatformAdminRead: true,
    requireAllPermissions: [PLATFORM_ACCESS.fleet],
  },
  { prefix: "/api/v1/logistics/health", public: true },
  { prefix: "/api/v1/logistics/ready", public: true },
  {
    prefix: "/api/v1/logistics/api",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: logisticsMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.logistics],
  },
  {
    prefix: "/api/v1/logistics/api",
    permissions: logisticsViewPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.logistics],
  },
  // Machine control: people only, under /api. The service's agent WebSocket
  // (/agent/v1/stream) has no policy here, so the gateway refuses it: agents
  // connect to the service's own domain, never through the gateway.
  { prefix: "/api/v1/machine-control/health", public: true },
  { prefix: "/api/v1/machine-control/ready", public: true },
  {
    prefix: "/api/v1/machine-control/api",
    permissions: machineControlPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.machineControl],
  },
  { prefix: "/api/v1/project-management/health", public: true },
  { prefix: "/api/v1/project-management/ready", public: true },
  { prefix: "/api/v1/project-management/healthz", public: true },
  { prefix: "/api/v1/project-management/public/forms", public: true },
  { prefix: "/api/v1/project-management/shared", public: true },
  {
    prefix: "/api/v1/project-management/api/v1/workspace/members",
    methods: ["POST", "PATCH", "DELETE"],
    permissions: ["pm.admin"],
    requireAllPermissions: [PLATFORM_ACCESS.projectManagement],
  },
  {
    prefix: "/api/v1/project-management/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: ["pm.mutate_workspace"],
    requireAllPermissions: [PLATFORM_ACCESS.projectManagement],
  },
  {
    prefix: "/api/v1/project-management/api/v1",
    permissions: ["pm.view_workspace", "pm.mutate_workspace"],
    requireAllPermissions: [PLATFORM_ACCESS.projectManagement],
  },
  // Aggregated approval desk. Served by the gateway itself rather than
  // proxied, so without a policy the auth hook would skip it entirely — it only
  // enforces where a policy matches, and 403s unmatched paths only when they
  // are proxied. Authentication is asserted here; which desks the caller
  // actually holds stays with each upstream.
  {
    prefix: "/api/v1/approvals/desk",
    methods: ["GET"],
    authenticated: true,
  },
  // Dials every upstream and reports host, port and dial error — internal
  // topology, so admin only.
  { prefix: "/api/v1/upstreams", methods: ["GET"], requireAdmin: true },
  // Per-user tool utilisation (who used which tool, how much, last seen) —
  // personal activity data, so admin only.
  { prefix: "/api/v1/usage", methods: ["GET"], requireAdmin: true },
  { prefix: "/api/v1/procurement/health", public: true },
  { prefix: "/api/v1/procurement/ready", public: true },
  { prefix: "/api/v1/procurement/healthz", public: true },
  {
    prefix: "/api/v1/procurement/api/v1/portal",
    authenticated: true,
  },
  {
    prefix: "/api/v1/procurement/api/v1/notifications/emit",
    methods: ["POST"],
    permissions: ["procurement.emit_notification"],
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  {
    prefix: "/api/v1/procurement/api/v1/notifications",
    permissions: ["procurement.view_inbox"],
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  { prefix: "/api/v1/procurement/api/v1/auth/me", authenticated: true },
  // Purchase requests from any member of staff, in any app, and their own
  // department's approval of them. Procurement checks who may ask
  // (procurement.request_purchase) and who approves for which department.
  {
    prefix: "/api/v1/procurement/api/v1/requests",
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  // How much each person or role may approve. Finance's approval managers set
  // Procurement's limits and Procurement's set Finance's, so neither list asks
  // for access to the other tool.
  ...["/api/v1/procurement/api/v1", "/api/v1/finance/v1"].map((base) => ({
    prefix: `${base}/approval-limits`,
    permissions: ["procurement.manage_approval_chains", "finance.manage_approval_chains"],
  })),
  {
    prefix: "/api/v1/procurement/api/v1/admin/audit-logs",
    permissions: ["audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  {
    prefix: "/api/v1/procurement/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: procurementMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  {
    prefix: "/api/v1/procurement/api/v1",
    permissions: procurementViewPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  { prefix: "/api/v1/contract-management/health", public: true },
  { prefix: "/api/v1/contract-management/ready", public: true },
  { prefix: "/api/v1/contract-management/v1/health", public: true },
  {
    prefix: "/api/v1/contract-management/v1/bootstrap",
    methods: ["GET"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/contracts",
    methods: ["DELETE"],
    permissions: ["contracts.delete"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/contracts",
    methods: ["PATCH"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/contracts",
    methods: ["POST", "PUT"],
    permissions: ["contracts.create", "contracts.update"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/contracts",
    methods: ["GET"],
    permissions: ["contracts.read"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/exports",
    methods: ["GET"],
    permissions: ["reports.read", "reports.create", "contracts.read"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/audit",
    methods: ["GET"],
    permissions: ["audit.read"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/audit",
    methods: ["POST"],
    permissions: ["audit.create"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/admin/audit-logs",
    permissions: ["audit.read"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/admin/monitoring",
    permissions: ["audit.read"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/governance/contractors",
    methods: ["POST"],
    apps: CONTRACTOR_REGISTRATION_APPS,
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1",
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  { prefix: "/api/v1/crm/health", public: true },
  { prefix: "/api/v1/crm/ready", public: true },
  { prefix: "/api/v1/crm/healthz", public: true },
  {
    prefix: "/api/v1/crm/v1/bootstrap",
    methods: ["GET"],
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/audit",
    methods: ["GET"],
    permissions: ["audit.read"],
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/audit",
    methods: ["POST"],
    permissions: ["audit.create"],
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/admin",
    requireStaff: true,
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/accounts",
    methods: ["DELETE"],
    permissions: ["accounts.delete"],
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/accounts",
    methods: ["POST", "PATCH"],
    permissions: ["accounts.create", "accounts.update"],
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/deals",
    methods: ["POST", "PATCH"],
    permissions: ["deals.create", "deals.update"],
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1/platform/status",
    requireStaff: true,
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  {
    prefix: "/api/v1/crm/v1",
    requireAllPermissions: [PLATFORM_ACCESS.crm],
  },
  { prefix: "/api/v1/dms/health", public: true },
  { prefix: "/api/v1/dms/ready", public: true },
  { prefix: "/api/v1/dms/healthz", public: true },
  { prefix: "/api/v1/dms/assets", public: true },
  { prefix: "/api/v1/dms/index.html", public: true },
  {
    prefix: "/api/v1/dms/v1/outlets",
    methods: ["POST", "PATCH"],
    permissions: ["dms.manage_outlets"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/orders",
    methods: ["POST", "PATCH"],
    permissions: ["dms.manage_orders"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/invoices",
    methods: ["POST"],
    permissions: ["dms.manage_invoices"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/claims",
    methods: ["POST"],
    permissions: ["dms.manage_claims"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/promotions",
    methods: ["POST"],
    permissions: ["dms.manage_promotions"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/dispatch",
    methods: ["POST"],
    permissions: ["dms.manage_dispatch"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/reports",
    methods: ["POST"],
    permissions: ["dms.run_reports"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/exports",
    methods: ["POST"],
    permissions: ["dms.run_reports"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/field/check-ins",
    methods: ["PATCH"],
    permissions: ["dms.field_checkin"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/field",
    methods: ["POST"],
    permissions: ["dms.field_checkin"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/audit",
    methods: ["POST"],
    permissions: ["dms.audit.create"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/audit",
    permissions: ["dms.audit.read"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/insights",
    permissions: ["dms.insights.read"],
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/admin",
    requireStaff: true,
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1/platform/status",
    requireStaff: true,
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  {
    prefix: "/api/v1/dms/v1",
    requireAllPermissions: [PLATFORM_ACCESS.dms],
  },
  { prefix: "/api/v1/dms", public: true },
  { prefix: "/api/v1/traceability/health", public: true },
  { prefix: "/api/v1/traceability/ready", public: true },
  { prefix: "/api/v1/traceability/healthz", public: true },
  { prefix: "/api/v1/traceability/public", public: true },
  // Buyer quality links (quality-control): the link is the credential.
  { prefix: "/api/v1/quality-control/public", public: true },
  {
    prefix: "/api/v1/traceability/api/v1/lots",
    methods: ["POST"],
    permissions: ["traceability.publish_qr"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  {
    prefix: "/api/v1/traceability/api/v1/events",
    methods: ["POST"],
    permissions: ["traceability.add_trace_event"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  {
    prefix: "/api/v1/traceability/api/v1/events",
    permissions: ["traceability.view_events"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  {
    prefix: "/api/v1/traceability/api/v1/admin/audit-logs",
    permissions: ["audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  {
    prefix: "/api/v1/traceability/api/v1/admin/monitoring",
    permissions: ["audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  {
    prefix: "/api/v1/traceability/api/v1",
    permissions: ["traceability.view_chain", "traceability.view_events"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  { prefix: "/api/v1/traceag-portal/health", public: true },
  { prefix: "/api/v1/traceag-portal/ready", public: true },
  // TraceAG portal BFF. The portal is a farmer super-app aggregator with no
  // fine-grained RBAC of its own; it trusts a valid platform token (which
  // carries every audience) and enforces access downstream in payments /
  // farmer-services. The gateway only requires an authenticated caller.
  { prefix: "/api/v1/traceag-portal/api", authenticated: true },
  // Farmer services. Probes are public; everything under /v1 needs the
  // platform.access_farmer_services gate, reads and writes alike. The service
  // enforces the fine-grained farmer_services.* codenames itself (no any-of
  // pre-filter here, so a codename the service adds is never stranded at the
  // gateway).
  { prefix: "/api/v1/farmer-services/health", public: true },
  { prefix: "/api/v1/farmer-services/ready", public: true },
  {
    prefix: "/api/v1/farmer-services/v1",
    requireAllPermissions: [PLATFORM_ACCESS.farmerServices],
  },
  // Federation gateway (offline sync for site nodes). Probes are public;
  // everything under /v1 needs a valid bearer token (site nodes sign in as
  // service clients and hold no platform.access_* gate). The service enforces
  // its own federation.* permissions per route.
  { prefix: "/api/v1/federation/health", public: true },
  { prefix: "/api/v1/federation/ready", public: true },
  { prefix: "/api/v1/federation/v1", authenticated: true },
  { prefix: "/api/v1/mes/health", public: true },
  { prefix: "/api/v1/mes/ready", public: true },
  {
    // Device-key ingest for production machines — MES owns IoT for CMMS + production.
    prefix: "/api/v1/mes/api/iot/readings",
    methods: ["POST"],
    public: true,
  },
  {
    prefix: "/api/v1/mes/api/v1/admin",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: mesAdminWritePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.mes],
  },
  {
    prefix: "/api/v1/mes/api/v1/admin",
    permissions: ["mes.admin.read", "audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.mes],
  },
  {
    // The Maintenance app's activity log. Everyone who uses the app must be
    // able to record an error, so this asks only for access to it; the service
    // takes the person from the token.
    prefix: "/api/v1/mes/api/v1/activity",
    methods: ["POST"],
    authenticated: true,
    requireAllPermissions: [PLATFORM_ACCESS.mes],
  },
  {
    prefix: "/api/v1/mes/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: mesMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.mes],
  },
  {
    prefix: "/api/v1/mes/api/v1",
    permissions: mesViewPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.mes],
  },
  { prefix: "/api/v1/production/health", public: true },
  { prefix: "/api/v1/production/ready", public: true },
  {
    // Error reports from the production app (it records errors here instead
    // of showing them). Every user of the app must be able to report, so this
    // asks only for production access, not a run/schedule/shift write code;
    // the service takes the user from the token and accepts only client.*
    // actions.
    prefix: "/api/v1/production/api/v1/audit/client-events",
    methods: ["POST"],
    authenticated: true,
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  {
    // Reading the error log is an admin read, as for /admin/audit-logs.
    prefix: "/api/v1/production/api/v1/audit/client-events",
    permissions: ["production.admin.read", "audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  {
    prefix: "/api/v1/production/api/v1/admin",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: productionAdminWritePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  {
    prefix: "/api/v1/production/api/v1/admin",
    permissions: ["production.admin.read", "audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  {
    prefix: "/api/v1/production/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: productionMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  {
    // What each machine makes. The Maintenance app's machine page says which
    // products stop with it, and maintenance holds no production.* codename.
    prefix: "/api/v1/production/api/v1/machine-products",
    methods: ["GET"],
    permissions: [...productionViewPermissions, "mes.view_plant"],
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  {
    prefix: "/api/v1/production/api/v1",
    permissions: productionViewPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.production],
  },
  { prefix: "/api/v1/erp/health", public: true },
  { prefix: "/api/v1/erp/ready", public: true },
  {
    prefix: "/api/v1/erp/api/v1/admin",
    permissions: erpAdminReadPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.erp],
  },
  // Staff self-service. Ordinary staff hold no erp.* codename (auth's
  // `employee` group carries none), so the any-of HR lists below refused them
  // before iag-erp was asked, and an employee could not see their own leave,
  // send a claim or open their own desk. iag-erp answers these for the person
  // signed in and decides every action itself: /me/* always acts on the
  // caller's own staff record, and the staff-request desk works out from the
  // caller's grants and team what they may see and decide. Signing in to HR
  // (platform.access_erp) is the gate here.
  ...ERP_SELF_SERVICE.map(
    ({ prefix, methods }): RoutePolicy => ({
      prefix: `/api/v1/erp/api/v1${prefix}`,
      ...(methods ? { methods } : {}),
      authenticated: true,
      requireAllPermissions: [PLATFORM_ACCESS.erp],
    }),
  ),
  ...ERP_FOR_EVERY_APP.map(
    (prefix): RoutePolicy => ({ prefix: `/api/v1/erp/api/v1${prefix}`, authenticated: true }),
  ),
  // The Auditor app's registers; iag-erp checks the same permissions per action.
  {
    prefix: "/api/v1/erp/api/v1/audit",
    permissions: ["auditing.view", "auditing.manage"],
    requireAllPermissions: [PLATFORM_ACCESS.erp],
  },
  {
    prefix: "/api/v1/erp/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: erpMutatePermissions,
    requireAllPermissions: [PLATFORM_ACCESS.erp],
  },
  {
    prefix: "/api/v1/erp/api/v1",
    permissions: erpViewPermissions,
    requireAllPermissions: [PLATFORM_ACCESS.erp],
  },
  { prefix: "/api/v1/warehouse/health", public: true },
  { prefix: "/api/v1/warehouse/ready", public: true },
  { prefix: "/api/v1/warehouse/healthz", public: true },
  {
    prefix: "/api/v1/warehouse/api/v1/admin",
    permissions: ["warehouse.admin.read"],
    requireAllPermissions: [PLATFORM_ACCESS.warehouse],
  },
  {
    prefix: "/api/v1/warehouse/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    requireAllPermissions: [PLATFORM_ACCESS.warehouse],
  },
  {
    prefix: "/api/v1/warehouse/api/v1",
    requireAllPermissions: [PLATFORM_ACCESS.warehouse],
  },
  /** iag-site-security: platform gate only — the service enforces security.* RBAC. */
  { prefix: "/api/v1/security/health", public: true },
  { prefix: "/api/v1/security/ready", public: true },
  {
    prefix: "/api/v1/security/api/v1",
    requireAllPermissions: [PLATFORM_ACCESS.security],
  },
  /**
   * iag-access-devices: platform gate only — the service enforces access.*
   * RBAC. People only, under /api/v1: the device endpoint (/iclock, /hik) has
   * no policy here, so the gateway refuses it; devices use the service's own
   * domain.
   */
  { prefix: "/api/v1/access/health", public: true },
  { prefix: "/api/v1/access/ready", public: true },
  {
    prefix: "/api/v1/access/api/v1",
    requireAllPermissions: [PLATFORM_ACCESS.accessDevices],
  },
  /**
   * iag-support — staff support tickets. Everyone signed in with the platform
   * gate may raise and follow their own tickets; the admin queue needs the
   * view/manage codename on top of the gate.
   */
  { prefix: "/api/v1/support/health", public: true },
  { prefix: "/api/v1/support/ready", public: true },
  {
    prefix: "/api/v1/support/v1/admin",
    methods: ["GET"],
    permissions: ["support.view_tickets"],
    requireAllPermissions: [PLATFORM_ACCESS.support],
  },
  {
    prefix: "/api/v1/support/v1/admin",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    permissions: ["support.manage_tickets"],
    requireAllPermissions: [PLATFORM_ACCESS.support],
  },
  {
    prefix: "/api/v1/support/v1",
    authenticated: true,
    requireAllPermissions: [PLATFORM_ACCESS.support],
  },
  { prefix: "/api/v1/quality-control/health", public: true },
  { prefix: "/api/v1/quality-control/ready", public: true },
  {
    prefix: "/api/v1/quality-control/api/v1/admin",
    permissions: ["audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.qualityControl],
  },
  {
    prefix: "/api/v1/quality-control/api/v1",
    methods: ["POST", "PUT", "PATCH", "DELETE"],
    requireAllPermissions: [PLATFORM_ACCESS.qualityControl],
  },
  {
    prefix: "/api/v1/quality-control/api/v1",
    requireAllPermissions: [PLATFORM_ACCESS.qualityControl],
  },
  { prefix: "/api/v1/users/health", public: true },
  { prefix: "/api/v1/users/ready", public: true },
  {
    prefix: "/api/v1/users/v1/admin",
    permissions: ["users.admin"],
    requireAllPermissions: [PLATFORM_ACCESS.users],
  },
  {
    prefix: "/api/v1/users/v1/users",
    methods: ["GET"],
    permissions: ["users.read_profile", "users.admin"],
    requireAllPermissions: [PLATFORM_ACCESS.users],
  },
  {
    prefix: "/api/v1/users/v1/me/profile",
    methods: ["PATCH"],
    authenticated: true,
  },
  { prefix: "/api/v1/users/v1/me/profile", authenticated: true },
  {
    prefix: "/api/v1/users/v1/orgs",
    methods: ["POST", "PATCH", "DELETE"],
    requireAllPermissions: [PLATFORM_ACCESS.users],
  },
  {
    prefix: "/api/v1/users/v1/orgs",
    methods: ["GET"],
    requireAllPermissions: [PLATFORM_ACCESS.users],
  },
  {
    prefix: "/api/v1/users/v1",
    requireAllPermissions: [PLATFORM_ACCESS.users],
  },
  ...APPROVAL_CHAIN_ROUTES.flatMap(approvalChainPolicies),
  // Tool settings reports for IAG Admin's tool pages (GET only; the services
  // serve nothing else on these paths). Each mirrors the permission the
  // service itself checks, so the gateway refuses what the service would,
  // instead of falling through to the service-wide read rule.
  {
    prefix: "/api/v1/procurement/api/v1/admin/settings",
    methods: ["GET"],
    permissions: ["audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.procurement],
  },
  {
    prefix: "/api/v1/fleet/api/admin/settings",
    methods: ["GET"],
    permissions: ["fleet.view_audit_entry"],
    requireAllPermissions: [PLATFORM_ACCESS.fleet],
  },
  {
    prefix: "/api/v1/machine-control/api/settings",
    methods: ["GET"],
    permissions: ["machine_control.manage_agents"],
    requireAllPermissions: [PLATFORM_ACCESS.machineControl],
  },
  {
    prefix: "/api/v1/project-management/api/v1/admin/settings",
    methods: ["GET"],
    requireStaff: true,
    permissions: ["pm.admin"],
    requireAllPermissions: [PLATFORM_ACCESS.projectManagement],
  },
  {
    prefix: "/api/v1/contract-management/v1/admin/settings",
    methods: ["GET"],
    permissions: ["audit.read"],
    requireAllPermissions: [PLATFORM_ACCESS.contractManagement],
  },
  {
    prefix: "/api/v1/traceability/api/v1/admin/settings",
    methods: ["GET"],
    permissions: ["audit.view_api_log"],
    requireAllPermissions: [PLATFORM_ACCESS.traceability],
  },
  {
    prefix: "/api/v1/farmer-services/v1/admin/settings",
    methods: ["GET"],
    permissions: ["farmer_services.view_settings"],
    requireAllPermissions: [PLATFORM_ACCESS.farmerServices],
  },
];

/**
 * Longest-prefix-first policy order, computed once.
 *
 * matchPolicy runs in the gateway's onRequest hook, so it is on the critical
 * path of every request the platform serves — and it used to copy and sort this
 * 165-entry array on each one, on a single-threaded event loop, to produce an
 * order that is constant for the process lifetime.
 */
const policiesByPrefixLength: readonly RoutePolicy[] = [...routePolicies].sort(
  (a, b) => b.prefix.length - a.prefix.length,
);

export function matchPolicy(path: string, method: string): RoutePolicy | undefined {
  return policiesByPrefixLength.find((p) => {
    if (path !== p.prefix && !path.startsWith(p.prefix + "/")) {
      return false;
    }
    if (!p.methods?.length) {
      return true;
    }
    return p.methods.includes(method.toUpperCase());
  });
}

/**
 * Coarse permission sets for gateway edge checks on operations services.
 * Services enforce finer-grained RBAC per route; these lists mirror the
 * codenames registered with iag-authentication (OR semantics at gateway).
 */

/** Per-microservice gateway gate — user must hold the codename (AND with route perms). */
export const PLATFORM_ACCESS = {
  users: "platform.access_users",
  finance: "platform.access_finance",
  notifications: "platform.access_notifications",
  fleet: "platform.access_fleet",
  logistics: "platform.access_logistics",
  machineControl: "platform.access_machine_control",
  procurement: "platform.access_procurement",
  supplyChain: "platform.access_supply_chain",
  traceability: "platform.access_traceability",
  farmerServices: "platform.access_farmer_services",
  projectManagement: "platform.access_project_management",
  contractManagement: "platform.access_contract_management",
  crm: "platform.access_crm",
  dms: "platform.access_dms",
  chat: "platform.access_chat",
  mes: "platform.access_mes",
  erp: "platform.access_erp",
  production: "platform.access_production",
  qualityControl: "platform.access_quality_control",
  warehouse: "platform.access_warehouse",
  security: "platform.access_security",
  accessDevices: "platform.access_access_devices",
  support: "platform.access_support",
} as const;

export const warehouseViewPermissions = [
  "warehouse.view_overview",
  "warehouse.view_location",
  "warehouse.view_item",
  "warehouse.view_stock",
  "warehouse.view_receipt",
  "warehouse.view_issue",
  "warehouse.view_asset",
];

export const warehouseMutatePermissions = [
  "warehouse.add_location",
  "warehouse.change_location",
  "warehouse.add_item",
  "warehouse.change_item",
  "warehouse.add_receipt",
  "warehouse.post_receipt",
  "warehouse.add_issue",
  "warehouse.post_issue",
  "warehouse.issue_consumable",
  "warehouse.production_consume",
  "warehouse.production_output",
  "warehouse.add_transfer",
  "warehouse.adjust_stock",
  "warehouse.cycle_count",
  "warehouse.add_asset",
  "warehouse.checkin_asset",
  "warehouse.checkout_asset",
  "warehouse.add_pick",
  "warehouse.confirm_pick",
  "warehouse.add_pack",
  "warehouse.admin.read",
];

export const mesViewPermissions = [
  "mes.view_overview",
  "mes.view_plant",
  "mes.view_asset",
  "mes.view_work_order",
  "mes.view_downtime",
  "mes.view_shift",
  "mes.view_kpi",
  "mes.view_alert",
  "mes.view_telemetry",
  "mes.view_ai",
  "mes.view_energy",
  // Device registry GET (list/ingestion guide) is gated on manage_iot_device
  // in MES; without it here a principal who only holds that grant is 403'd
  // at the gateway before MES can authorize them (same pattern as fleet).
  "mes.manage_iot_device",
];

export const mesMutatePermissions = [
  "mes.change_plant",
  "mes.change_asset",
  "mes.add_work_order",
  "mes.change_work_order",
  "mes.complete_work_order",
  "mes.add_downtime",
  // Reporting a fault is all a maintenance requester may do; without it here
  // that role is refused before MES can decide.
  "mes.report_fault",
  "mes.change_shift",
  "mes.ack_alert",
  "mes.change_ai",
  "mes.add_energy",
  "mes.manage_iot_device",
];

// Any-of: an administrator can make a role with just one of these, so each
// list names every permission the service checks for that kind of request.
export const productionViewPermissions = [
  "production.view_overview",
  "production.view_run",
  "production.view_schedule",
  "production.view_shift",
  "production.view_config",
  "production.change_shift_setup",
  "production.delete_shift_setup",
];

export const productionMutatePermissions = [
  "production.add_run",
  "production.change_run",
  "production.change_schedule",
  "production.change_shift",
  "production.delete_shift_data",
  "production.change_shift_setup",
  "production.delete_shift_setup",
  "production.change_config",
];

export const productionAdminWritePermissions = [
  "production.admin.write",
  "production.sync_integrations",
];

/**
 * These two lists are an any-of pre-filter: a caller missing every codename
 * here is refused at the edge, before iag-erp's own RequirePermission ever
 * runs. So a partial list does not merely under-document — it makes whole
 * modules unreachable for the roles that own them.
 *
 * Both were copies of iag-erp's HR-and-production surface as it stood when the
 * route was added, and the service has since registered twenty more codenames:
 * payroll, compensation, payslips, recruitment, lifecycle, performance,
 * disciplinary, training and the generic HR record store. A payroll officer
 * holding `erp.view_payroll` and nothing else was getting a gateway 403 on a
 * service that would have served them.
 *
 * Source of truth is iag-erp's own internal/models/permissions.go —
 * PermissionDescriptors(), which the service self-registers at boot. Keep these
 * in step with it; policies.coverage.test.ts pins the pairing.
 */
export const erpViewPermissions = [
  "erp.view_hr_overview",
  "erp.view_employee",
  "erp.view_leave",
  "erp.view_attendance",
  "erp.view_all_hr",
  "erp.view_compensation",
  "erp.view_payslip",
  "erp.view_payroll",
  "erp.view_recruitment",
  "erp.view_lifecycle",
  "erp.view_performance",
  "erp.view_disciplinary",
  "erp.view_training",
  "erp.view_hr_records",
  "erp.view_production_order",
];

export const erpMutatePermissions = [
  "erp.change_employee",
  "erp.change_leave",
  "erp.approve_leave",
  "erp.change_attendance",
  "erp.change_compensation",
  "erp.run_payroll",
  "erp.approve_payroll",
  "erp.post_payroll",
  "erp.change_recruitment",
  "erp.change_lifecycle",
  "erp.complete_checklist_item",
  "erp.change_performance",
  "erp.manage_performance",
  "erp.change_disciplinary",
  "erp.change_training",
  "erp.change_hr_records",
  "erp.change_production_order",
];

export const erpAdminReadPermissions = [
  "erp.admin.read",
  "audit.view_api_log",
];

export const mesAdminWritePermissions = [
  "mes.admin.write",
  "mes.sync_integrations",
];

const fleetEntities = [
  "vehicle",
  "driver",
  "jmp",
  "cargo",
  "cargo_doc",
  "maintenance_item",
  "part",
  "tyre",
  "trip",
  "safety_event",
  "compliance_item",
  "service_request",
  "task_item",
  "deployment_day",
  "fuel_record",
] as const;

export const fleetViewPermissions = [
  ...fleetEntities.map((e) => `fleet.view_${e}`),
  "fleet.view_audit_entry",
  "fleet.view_operator_ticker",
  "fleet.view_telemetry",
  "fleet.view_notification",
  "fleet.view_pm_schedule",
  // 0049 taxonomy and 0057 operations records. The gate is OR across this
  // list, so these matter only for a principal whose sole fleet grant is one
  // of them — a weighbridge clerk, say.
  ...[
    "vehicle_category", "permit_class", "permit_authorisation",
    "vehicle_inspection", "inspection_template", "fuel_request",
    "weighbridge_ticket", "vehicle_diagnostic", "driver_hos_log",
    "driver_safety_score", "fuel_card_reconciliation", "service_reminder",
    "emissions_entry", "route_eta", "carrier", "trip_pod",
  ].map((e) => `fleet.view_${e}`),
];

/**
 * iag-machine-control: control commands for production machines. The gateway
 * only admits holders of the gate plus any machine_control.* codename; the
 * service decides each action itself, on explicit grants only (it ignores
 * is_superuser). Site agents never come through the gateway.
 */
export const machineControlPermissions = [
  "machine_control.view",
  "machine_control.issue",
  "machine_control.approve",
  "machine_control.manage_catalogue",
  "machine_control.manage_agents",
];

/**
 * iag-logistics-service: the Logistics desk's records, moved out of fleet.
 * Gated on its own platform.access_logistics (auth registers it and grants
 * it to every account, like every gate); these lists mirror the service's
 * logistics.* catalogue.
 */
const logisticsEntities = [
  "shipment", "named_route", "lane_rate", "record_note", "shipment_document", "carrier",
] as const;

export const logisticsViewPermissions = logisticsEntities.map((e) => `logistics.view_${e}`);

export const logisticsMutatePermissions = logisticsEntities.flatMap((e) => [
  `logistics.add_${e}`,
  `logistics.change_${e}`,
  `logistics.delete_${e}`,
]);

export const fleetMutatePermissions = [
  ...fleetEntities.flatMap((e) => [
    `fleet.add_${e}`,
    `fleet.change_${e}`,
    `fleet.delete_${e}`,
  ]),
  "fleet.approve_mileage_jmp",
  // Fuel and service-request decisions. fleet gates `POST /api/fuel-requests/
  // :id/approve` and `POST /api/requests/:id/approve` on these, but the gateway
  // 403'd a principal whose only fleet grant was the approve permission before
  // the request ever reached fleet's own RequirePerm.
  "fleet.approve_fuel_request",
  "fleet.approve_service_request",
  "fleet.approve_assignment",
  "fleet.approve_deployment",
  "fleet.approve_jmp",
  "fleet.complete_toolbox_jmp",
  "fleet.complete_jmp",
  "fleet.cancel_jmp",
  "fleet.advance_stage_cargo",
  "fleet.offload_cargo",
  "fleet.demobilise_cargo",
  "fleet.assign_request",
  "fleet.complete_task",
  "fleet.seed_deployment",
  "fleet.add_deployment_entry",
  "fleet.simulate_vehicles",
  "fleet.manage_iot_device",
  "fleet.change_notification",
  "fleet.add_pm_schedule",
  "fleet.change_pm_schedule",
  "fleet.delete_pm_schedule",
  "fleet.change_vehicle_inspection",
  "fleet.change_operator_ticker",
  "fleet.export_data",
  "fleet.import_data",
  "fleet.reset_data",
  // 0049 taxonomy and 0057 operations records, full verb set.
  ...[
    "vehicle_category", "permit_class", "permit_authorisation",
    "vehicle_inspection", "inspection_template", "fuel_request",
    "weighbridge_ticket", "vehicle_diagnostic", "driver_hos_log",
    "driver_safety_score", "fuel_card_reconciliation", "service_reminder",
    "emissions_entry", "route_eta", "carrier", "trip_pod",
  ].flatMap((e) => [`fleet.add_${e}`, `fleet.change_${e}`, `fleet.delete_${e}`]),
];

export const procurementViewPermissions = [
  "procurement.view_seed",
  "procurement.view_inbox",
  "procurement.view_own_po",
  "procurement.view_own_invoice",
  // Whoever records receipts reads the order being received; the service
  // shows them orders and items only.
  "procurement.add_grn",
  "audit.view_api_log",
];

export const procurementMutatePermissions = [
  "procurement.add_requisition",
  "procurement.change_requisition",
  "procurement.delete_requisition",
  "procurement.add_purchase_order",
  "procurement.change_purchase_order",
  "procurement.delete_purchase_order",
  "procurement.add_vendor",
  "procurement.change_vendor",
  "procurement.delete_vendor",
  "procurement.add_item",
  "procurement.change_item",
  "procurement.delete_item",
  "procurement.add_budget",
  "procurement.change_budget",
  "procurement.delete_budget",
  "procurement.add_rfq",
  "procurement.change_rfq",
  "procurement.delete_rfq",
  "procurement.add_grn",
  "procurement.change_grn",
  "procurement.delete_grn",
  "procurement.add_invoice",
  "procurement.change_invoice",
  "procurement.delete_invoice",
  "procurement.add_contract",
  "procurement.change_contract",
  "procurement.delete_contract",
  "procurement.emit_notification",
  // Someone who only approves or only sets the rules changes nothing else, but
  // must still reach the service, which checks each of these on its own route.
  "procurement.approve_requisition_tier1",
  "procurement.approve_requisition_tier2",
  "procurement.approve_requisition_tier3",
  "procurement.approve_purchase_order_tier1",
  "procurement.approve_purchase_order_tier2",
  "procurement.approve_purchase_order_tier3",
  "procurement.approve_invoice",
  "procurement.approve_supplier_return",
  "procurement.manage_approval_chains",
  "procurement.manage_budget_period",
  "procurement.manage_supplier_settings",
];

export const scmViewPermissions = [
  "traceability.view_farmer",
  "traceability.view_batch",
  "traceability.view_chain",
  "traceability.view_events",
  // Harvest lots and field collections (SCM /api/v1/harvest-lots,
  // /api/v1/collections). Plots ride on scm.view_supplier.
  "traceability.view_harvestlot",
  "traceability.view_collection",
  "scm.view_supplier",
  "scm.view_own_supplier",
  "scm.view_own_batch",
  "scm.view_own_farm",
  "scm.view_purchaseorder",
  "scm.view_inventory",
  "scm.view_salesorder",
  "compliance.view_certification",
  "finance.view_farmerpayment",
  "finance.view_own_payment",
  "finance.view_own_ap",
  "admin.view_user",
  "admin.view_group",
  "admin.view_permission",
  "admin.view_auditlog",
];

export const scmMutatePermissions = [
  "traceability.add_farmer",
  "traceability.change_farmer",
  "traceability.change_batch",
  "traceability.add_trace_event",
  "traceability.publish_qr",
  // Harvest lots (create, update, split into batches, delete) and field
  // collections (create, update, receive, pay, void). Plots ride on
  // scm.change_supplier.
  "traceability.add_harvestlot",
  "traceability.change_harvestlot",
  "traceability.delete_harvestlot",
  "traceability.add_collection",
  "traceability.change_collection",
  "scm.add_supplier",
  "scm.change_supplier",
  "scm.add_purchaseorder",
  "scm.change_purchaseorder",
  "scm.add_salesorder",
  "scm.change_salesorder",
  "scm.change_inventory",
  "finance.change_farmerpayment",
  "compliance.change_certification",
  "admin.add_user",
  "admin.change_user",
  "admin.delete_user",
  "admin.add_group",
  "admin.change_group",
  "admin.delete_group",
  "system.change_settings",
  "system.run_demo_seed",
];

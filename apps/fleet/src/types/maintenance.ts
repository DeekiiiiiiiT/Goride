import { parseLineItems, type LineItemInput, type LineSource } from "@roam/types/serviceItems";

/** How the template translates into next-due scheduling (vendor-independent). */
export type MaintenanceFrequencyKind = "recurring" | "once_milestone" | "manual_only";

export type MaintenanceTemplateScope = "global" | "catalog";

/**
 * What a template row is (MER-03): a package, a statutory inspection, one part's schedule, or a
 * check row with no part attached. Keep in sync with the four copies of this file.
 */
export type MaintenanceDueKind =
  | "service_package"
  | "statutory_inspection"
  | "part_schedule"
  | "inspection";

/** System (parent) vs component (loggable leaf). */
export type MaintenanceCategoryKind = "system" | "component";

/** Garage action on a job line. */
/** One action list everywhere (DB check, server WO_LINE_ACTIONS, Dominion) — engine-service-sections-plan D5. */
export type MaintenanceLineAction =
  | "inspect"
  | "clean"
  | "adjust"
  | "replace"
  | "rotate"
  | "balance"
  | "flush"
  | "top_up"
  | "repair"
  | "machine"
  | "rebuild"
  | "other";

export const MAINTENANCE_LINE_ACTIONS: { value: MaintenanceLineAction; label: string }[] = [
  { value: "inspect", label: "Inspect" },
  { value: "clean", label: "Clean" },
  { value: "adjust", label: "Adjust" },
  { value: "replace", label: "Replace" },
  { value: "rotate", label: "Rotate" },
  { value: "balance", label: "Balance" },
  { value: "flush", label: "Flush" },
  { value: "top_up", label: "Top-up" },
  { value: "repair", label: "Repair" },
  { value: "machine", label: "Machine" },
  { value: "rebuild", label: "Rebuild" },
  { value: "other", label: "Other" },
];

export const MAINTENANCE_ACTION_LABEL: Record<string, string> = Object.fromEntries(
  MAINTENANCE_LINE_ACTIONS.map((a) => [a.value, a.label]),
);

export type MaintenanceWorkOrderStatus =
  | "draft"
  | "open"
  | "scheduled"
  | "in_shop"
  | "awaiting_parts"
  | "in_progress"
  | "completed"
  | "closed"
  | "cancelled";

export type MaintenanceInspectionStatus = "pass" | "attention" | "fail";

/** Field definition inside a category's field_schema. */
export interface MaintenanceCategoryFieldDef {
  key: string;
  type: "number" | "text" | "select" | "boolean";
  label: string;
  required?: boolean;
  options?: string[];
}

export interface MaintenanceCategoryFieldSchema {
  fields: MaintenanceCategoryFieldDef[];
}

/** Reusable service category — system (parent) or component (leaf). */
export interface MaintenanceServiceCategory {
  id: string;
  code: string;
  name: string;
  icon_key: string;
  field_schema: MaintenanceCategoryFieldSchema;
  quick_job_eligible: boolean;
  sort_order: number;
  kind: MaintenanceCategoryKind;
  parent_id?: string | null;
  op_code?: string | null;
  /** false = a service/job (alignment, rotation…), true = a physical part. Services get the short Log service form. */
  is_part?: boolean;
  /** What the line saves as its action (Dominion sets it; required for every job). */
  default_action?: MaintenanceLineAction | null;
  /** Plain-English "what is this for" text; shown as the card tooltip in Log service. */
  description?: string | null;
  /** When true, log service can record jobs the inspection found (not done yet). */
  recordsFindings?: boolean;
  /** When true, Fleet tracks LF/RF/LR/RR separately for outstanding work. */
  position_aware?: boolean;
  /** Dominion fit scheme for position chips (before_after_catalyst, four_corners, …). */
  position_scheme?: string | null;
  /** Powertrain job fit: the job touches the high-voltage system (amber "High-voltage" chip). */
  is_high_voltage?: boolean;
  /** Powertrain job fit: only when the list was asked for a car (vehicleId) and the flag is on. */
  fits?: "yes" | "no" | "unknown";
  /** Fallback interval when component is not in a package. */
  default_interval_km?: number | null;
  default_interval_months?: number | null;
  created_at: string;
  updated_at: string;
  /** Populated when listing tree. */
  children?: MaintenanceServiceCategory[];
  parent?: MaintenanceServiceCategory | null;
}

export type MaintenanceComponentChecklistStatus =
  | "outstanding"
  | "satisfied"
  | "partial"
  | "ok";

export interface MaintenancePackageChecklistItem {
  categoryId: string;
  categoryCode: string;
  categoryName: string;
  required: boolean;
  positionAware: boolean;
  status: MaintenanceComponentChecklistStatus;
  outstandingPositions: string[];
  satisfiedPositions: string[];
  lastPerformedDate: string | null;
  lastPerformedMiles: number | null;
}

export interface MaintenanceServiceLedgerEntry {
  id: string;
  organizationId: string;
  vehicleId: string;
  performedAtDate: string;
  performedAtMiles: number | null;
  categoryId?: string | null;
  categoryCode?: string | null;
  categoryName?: string | null;
  position?: string | null;
  action?: string | null;
  templateId?: string | null;
  maintenanceRecordId?: string | null;
  workOrderId?: string | null;
  notes?: string | null;
  createdAt?: string;
}

export interface VehicleComponentScheduleRow {
  id: string;
  organizationId: string;
  vehicleId: string;
  categoryId: string;
  position?: string | null;
  lastPerformedMiles?: number | null;
  lastPerformedDate?: string | null;
  nextDueKm?: number | null;
  nextDueKmMax?: number | null;
  nextDueDate?: string | null;
  scheduleStatus?: "active" | "fulfilled";
  category?: MaintenanceServiceCategory | null;
}

/** Package ↔ category membership row (components only). */
export interface MaintenancePackageCategory {
  id: string;
  template_id: string;
  category_id: string;
  sort_order: number;
  required: boolean;
  created_at?: string;
  category?: MaintenanceServiceCategory;
}

/** Structured line on a service log / work order. */
export interface MaintenanceLogLine {
  id?: string;
  categoryId?: string;
  categoryCode: string;
  categoryName: string;
  systemId?: string;
  systemCode?: string;
  systemName?: string;
  action?: MaintenanceLineAction;
  qty?: number;
  unitPrice?: number;
  material?: number;
  labor?: number;
  laborHours?: number;
  laborRate?: number;
  condition?: "new" | "used" | string;
  positions?: string[];
  brand?: string;
  partNumber?: string;
  warranty?: boolean;
  complimentary?: boolean;
  partId?: string;
  supplierPartOfferId?: string | null;
  /** Set when the user picks a compatible part with confirmedFit from catalog. */
  partConfirmedFit?: boolean;
  notes?: string;
  recommended?: boolean;
  declined?: boolean;
  /** Raw field values from the category form. */
  values?: Record<string, string | number | boolean | null>;
  /** Items used on this job (May need ticks + Other items). Saved with the line. */
  items?: LineItemDraft[];
  /** Read only: items total the server saved for this line. */
  itemsAmount?: number;
  /** Read only: charge + items, as saved. */
  lineTotal?: number;
  /** Read only: set when this job was deleted from a completed service. */
  voidedAt?: string | null;
  /** Read only (powertrain job fit): did the job fit the car when this line was saved. NULL = before this work. */
  fitAtLog?: "yes" | "no" | "unknown" | null;
  /** Read only: the line's job is high-voltage work. */
  isHighVoltage?: boolean;
  fromFoundLineId?: string | null;
  closedAt?: string | null;
  closedReason?: string | null;
  closedBy?: string | null;
  /** Read only on completed inspection services — follow-up state for found (not done yet) jobs. */
  found?: MaintenanceFoundLineStatus;
  /** Read only: job position scheme from maintenance_service_categories. */
  positionScheme?: string | null;
  /** Read only: whether the job is position-aware. */
  positionAware?: boolean | null;
  /**
   * Screen only, never sent: a position chip was tapped on this line. A saved line that was not tapped
   * goes out with no `positions` key, so the server keeps what it has (LS-05, golden rule 10).
   */
  positionsTouched?: boolean;
}

export type MaintenanceFoundLineStatus = {
  status: "waiting" | "done" | "not_needed" | "service_deleted";
  doneWorkOrderId: string | null;
  doneDate: string | null;
  doneSameDay: boolean;
  closedAt: string | null;
  closedByName: string | null;
};

/** One open found job from GET /maintenance-found-work (database RPC keys). */
export type FoundWorkItem = {
  lineId: string;
  workOrderId: string;
  vehicleId: string;
  jobId: string;
  jobName: string;
  systemName: string | null;
  note: string | null;
  foundDate: string;
  daysWaiting: number;
  garage: string | null;
  inspectionJobName: string | null;
  positions?: string[];
  positionScheme?: string | null;
  positionAware?: boolean | null;
  /** LC-10: the job's code, so places read in the car maker's words ("Front (Air fuel ratio sensor)"). */
  jobCode?: string | null;
  /** False = a service, not a part (no "Parts to buy"). */
  jobIsPart?: boolean | null;
  /** LC-15: the garage's quote for this job (not paid; never in spend). */
  quoteAmount?: number | null;
  /** LC-16: the quote's full job form (boxes + items), filled in when the job is marked Done. */
  quoteDetail?: Record<string, unknown> | null;
  /** Slice C: "planned" = added with Plan it (bought first, logged later); else found by an inspection. */
  source?: "planned" | "inspection";
  /** Slice C: the part picked when it was planned. */
  partId?: string | null;
  partName?: string | null;
  partBrand?: string | null;
  partNumber?: string | null;
};

/** Slice C: a "Part on file" message in the maintenance bell (GET /parts/notices). */
export type PartsNotice = {
  id: string;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  carLabel: string | null;
  /** One of the fleet's cars of that model (opens Find parts for it). */
  vehicleId?: string | null;
  jobId: string | null;
  jobName: string | null;
  places: string[] | null;
};

export type FoundWorkCounts = {
  total: number;
  cars: number;
  oldestDays: number | null;
  /** The car whose found job has waited longest (IF-26). */
  oldestVehicleId?: string | null;
  byVehicle: Record<string, number>;
};

/**
 * One item used on a job. Sent as-is to the server (it reads the LineItemInput keys);
 * `unitLabelOne` / `unitLabelMany` / `partLabel` / `partFit` are screen-only, `id` / `unitLabel` /
 * `amount` come back on reads.
 */
export type LineItemDraft = {
  id?: string;
  source: LineSource;
  jobItemId?: string | null;
  itemKind: "part_type" | "supply" | "other";
  partTypeId?: string | null;
  supplyId?: string | null;
  partId?: string | null;
  itemName: string;
  unitLabel?: string;
  unitLabelOne?: string;
  unitLabelMany?: string;
  brand?: string | null;
  partNumber?: string | null;
  /** Screen-only: a catalogue supply's icon key (S15). */
  supplyIconKey?: string | null;
  /** Picked part, e.g. "Toyota genuine · Throttle body gasket". */
  partLabel?: string | null;
  /** How the picked part fits: catalogue part for this car, or by size. */
  partFit?: "car" | "size" | null;
  /** Saved read-back / wire: how the part was chosen (car, size, typed). */
  partSource?: "car" | "size" | "typed" | null;
  qty: string | number;
  /** Blank = cost not recorded (counts as 0). */
  unitCost?: string | number | null;
  amount?: number;
  sourcingState?: "pending" | "sent" | "merged" | "not_sent" | "cancelled" | null;
  sourcingReason?: "car_not_linked" | "daily_limit" | "error" | null;
};

/** One item's amount in cents (qty × cost, rounded like the server), or null while it isn't valid. */
export function lineItemAmountCenti(item: LineItemDraft): bigint | null {
  const res = parseLineItems([lineItemForWire(item)], { declined: false });
  return res.ok ? res.itemsAmountCenti : null;
}

/** The server's validation code for this item, or null when it's fine. */
export function lineItemError(item: LineItemDraft): string | null {
  const res = parseLineItems([lineItemForWire(item)], { declined: false });
  return res.ok ? null : res.code;
}

/** Items total for a line. Invalid items (still being typed) count as 0. */
export function lineItemsAmount(line: Pick<MaintenanceLogLine, "items" | "itemsAmount">): number {
  if (!line.items?.length) return Number(line.itemsAmount ?? 0) || 0;
  let centi = 0n;
  for (const item of line.items) centi += lineItemAmountCenti(item) ?? 0n;
  return Number(centi) / 100;
}

function partSourceForWire(item: LineItemDraft): "car" | "size" | "typed" | null {
  if (item.itemKind !== "part_type") return null;
  if (item.partId) return "car";
  // Read back from the server and not re-picked since (a new pick clears partSource): send what was saved,
  // NULL included, so an older item is never relabelled "typed" just by saving the service again.
  if (item.partSource !== undefined) return item.partSource === "car" ? null : item.partSource;
  if (item.partFit === "size") return "size";
  const brand = item.brand?.toString().trim();
  const partNumber = item.partNumber?.toString().trim();
  if (brand || partNumber) return "typed";
  return null;
}

/** Only the keys the server reads. */
export function lineItemForWire(item: LineItemDraft): LineItemInput {
  const isOther = item.itemKind === "other";
  return {
    source: item.source,
    jobItemId: item.source === "suggested" ? item.jobItemId ?? null : null,
    itemKind: item.itemKind,
    partTypeId: item.itemKind === "part_type" ? item.partTypeId ?? null : null,
    supplyId: item.itemKind === "supply" ? item.supplyId ?? null : null,
    partId: item.itemKind === "part_type" ? item.partId ?? null : null,
    partSource: partSourceForWire(item),
    itemName: isOther ? item.itemName : null,
    brand: item.brand?.toString().trim() ? item.brand.toString().trim() : null,
    partNumber: (item.itemKind === "part_type" || item.itemKind === "other") && item.partNumber?.toString().trim()
      ? item.partNumber.toString().trim()
      : null,
    qty: String(item.qty ?? "").trim(),
    unitCost: item.unitCost == null ? null : String(item.unitCost).trim() || null,
  };
}

/** Work order (job card) for a vehicle visit. */
export interface MaintenanceWorkOrder {
  id: string;
  organizationId?: string;
  vehicleId: string;
  status: MaintenanceWorkOrderStatus;
  openedAt: string;
  closedAt?: string | null;
  performedAtDate?: string | null;
  odometer?: number | null;
  provider?: string | null;
  currency: string;
  templateId?: string | null;
  packageComplete?: boolean;
  logMode?: "package" | "quick_job";
  notes?: string | null;
  invoiceUrl?: string | null;
  totalCost?: number | null;
  maintenanceRecordId?: string | null;
  lines?: MaintenanceLogLine[];
  createdAt?: string;
  updatedAt?: string;
  /** Edits must send this back as expectedVersion. */
  version?: number;
  /** In progress for more than 2 minutes: saved but didn't finish. */
  notFinished?: boolean;
  logNumber?: string | null;
  voidedAt?: string | null;
}

export interface MaintenanceInspectionTemplate {
  id: string;
  system_id: string | null;
  code: string;
  name: string;
  sort_order: number;
  items?: MaintenanceInspectionItem[];
}

export interface MaintenanceInspectionItem {
  id: string;
  template_id: string;
  component_id?: string | null;
  label: string;
  default_action?: string | null;
  sort_order: number;
}

export interface MaintenanceInspectionFinding {
  id: string;
  organizationId: string;
  vehicleId: string;
  workOrderId?: string | null;
  itemId?: string | null;
  systemId?: string | null;
  componentId?: string | null;
  status: MaintenanceInspectionStatus;
  notes?: string | null;
  photoUrl?: string | null;
  declined?: boolean;
}

/** Row from `maintenance_task_templates` (Super Admin). */
export interface MaintenanceTaskTemplate {
  id: string;
  vehicle_catalog_id: string | null;
  template_scope?: MaintenanceTemplateScope;
  applicable_vehicle_classes?: string[] | null;
  task_code?: string | null;
  task_name: string;
  description: string | null;
  icon_key?: string | null;
  interval_km: number | null;
  interval_km_max?: number | null;
  interval_months: number | null;
  frequency_kind?: MaintenanceFrequencyKind;
  frequency_label?: string | null;
  due_kind?: MaintenanceDueKind;
  priority: "critical" | "standard" | "optional";
  sort_order: number;
  created_at: string;
  updated_at: string;
  categories?: MaintenanceServiceCategory[];
}

export interface VehicleMaintenanceScheduleRowApi {
  template_id?: string | null;
  template?: MaintenanceTaskTemplate | null;
  schedule_status?: "active" | "fulfilled";
  computed_status?: string;
  next_due_km?: number | null;
  next_due_km_max?: number | null;
  next_due_date?: string | null;
  [key: string]: unknown;
}

export interface CatalogMaintenanceTaskOption {
  templateId: string;
  label: string;
  checklistLines: string[];
  iconKey?: string;
  categories?: MaintenanceServiceCategory[];
  dueKind?: MaintenanceDueKind;
}

export interface MaintenanceLog {
  id: string;
  vehicleId: string;
  date: string;
  type: string;
  templateId?: string;
  logMode?: "package" | "quick_job";
  workOrderId?: string;
  serviceInterval?: "A" | "B" | "C" | "D";
  cost: number;
  odo: number;
  provider: string;
  providerLocationUrl?: string;
  notes: string;
  checklist?: string[];
  itemCosts?: Record<string, { material: number; labor: number }>;
  lines?: MaintenanceLogLine[];
  inspectionFee?: number;
  inspectionResults?: {
    issues: string[];
    notes: string;
  };
  invoiceUrl?: string;
  currency?: string;
  status?: "Requested" | "Scheduled" | "In Progress" | "Completed" | "Cancelled";
  /** Version of the service behind this log; edits send it back as expectedVersion. */
  version?: number;
}

/** Line amount: qty×unitPrice (or material) + labor amount (or hours×rate). */
export function sumMaintenanceLogLines(lines: MaintenanceLogLine[] | undefined | null): number {
  if (!lines?.length) return 0;
  let total = 0;
  for (const line of lines) {
    // Declined and found ("not done yet") jobs are never charged.
    if (line.declined || line.recommended) continue;
    const qty = Number(line.qty ?? line.values?.qty ?? 0) || 0;
    const unit = Number(line.unitPrice ?? line.values?.unit_price ?? 0) || 0;
    const material = Number(line.material ?? line.values?.material ?? 0) || 0;
    let labor = Number(line.labor ?? line.values?.labor ?? 0) || 0;
    const hours = Number(line.laborHours ?? line.values?.labor_hours ?? 0) || 0;
    const rate = Number(line.laborRate ?? line.values?.labor_rate ?? 0) || 0;
    if (hours > 0 && rate > 0) labor = hours * rate;
    if (line.complimentary) labor = 0;
    if (qty > 0 && unit > 0) total += qty * unit;
    else total += material;
    total += labor;
    total += lineItemsAmount(line);
  }
  return Math.round(total * 100) / 100;
}

/**
 * The part money on a line, as `sumMaintenanceLogLines` counts it: qty × unit price, else material.
 * Not labour, not ticked Items used. Declined and found ("not done yet") lines are 0.
 */
export function linePartsAmount(line: MaintenanceLogLine): number {
  if (line.declined || line.recommended) return 0;
  const qty = Number(line.qty ?? line.values?.qty ?? 0) || 0;
  const unit = Number(line.unitPrice ?? line.values?.unit_price ?? 0) || 0;
  const material = Number(line.material ?? line.values?.material ?? 0) || 0;
  return Math.round((qty > 0 && unit > 0 ? qty * unit : material) * 100) / 100;
}

/** Parse a discount amount (≥ 0, 2 dp); null if invalid or negative. */
export function parseMaintenanceDiscount(input: string | number): number | null {
  if (input === "" || input == null) return 0;
  const n = typeof input === "number" ? input : Number(String(input).trim().replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function maintenanceServiceNetTotal(
  lines: MaintenanceLogLine[] | undefined | null,
  discount: number,
): number {
  const subtotal = sumMaintenanceLogLines(lines);
  const net = subtotal - (Number.isFinite(discount) ? discount : 0);
  return Math.round(Math.max(0, net) * 100) / 100;
}

export function maintenanceDiscountTooLarge(
  lines: MaintenanceLogLine[] | undefined | null,
  discount: number,
): boolean {
  return discount > sumMaintenanceLogLines(lines);
}

export function formatMaintenanceLineLabel(line: MaintenanceLogLine): string {
  const parts = [
    line.systemName,
    line.categoryName,
    line.action ? line.action.replace(/_/g, " ") : null,
  ].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  return line.categoryName || "Service line";
}

/** Group components under their parent systems for UI. */
export function groupCategoriesBySystem(
  categories: MaintenanceServiceCategory[],
): { system: MaintenanceServiceCategory; components: MaintenanceServiceCategory[] }[] {
  const systems = categories
    .filter((c) => c.kind === "system" || (!c.parent_id && c.code?.startsWith("sys_")))
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order);
  const byParent = new Map<string, MaintenanceServiceCategory[]>();
  for (const c of categories) {
    if (c.kind === "system") continue;
    const pid = c.parent_id || "";
    if (!pid) continue;
    const list = byParent.get(pid) || [];
    list.push(c);
    byParent.set(pid, list);
  }
  const out = systems.map((system) => ({
    system,
    components: (byParent.get(system.id) || []).sort((a, b) => a.sort_order - b.sort_order),
  }));
  // Orphan components (no parent match)
  const known = new Set(systems.map((s) => s.id));
  const orphans = categories.filter(
    (c) => c.kind !== "system" && c.parent_id && !known.has(c.parent_id),
  );
  const noParent = categories.filter(
    (c) => c.kind !== "system" && !c.parent_id && !c.code?.startsWith("sys_"),
  );
  if (orphans.length || noParent.length) {
    out.push({
      system: {
        id: "__other__",
        code: "sys_other",
        name: "Other",
        icon_key: "wrench",
        field_schema: { fields: [] },
        quick_job_eligible: true,
        sort_order: 9999,
        kind: "system",
        parent_id: null,
        created_at: "",
        updated_at: "",
      },
      components: [...orphans, ...noParent].sort((a, b) => a.sort_order - b.sort_order),
    });
  }
  return out;
}

/** Maintenance step 11: one work order as the Work orders tab shows it (GET /maintenance/work-orders/board). */
export type WorkOrderBoardCard = {
  id: string;
  status: string;
  stage: "decision" | "waiting" | "garage" | "saving" | "done" | "cancelled";
  stageLabel: string;
  vehicleId: string;
  plate: string | null;
  make: string | null;
  model: string | null;
  year: string | null;
  garage: string | null;
  openedAt: string | null;
  offRoadAt: string | null;
  daysOffRoad: number | null;
  performedAtDate: string | null;
  closedAt: string | null;
  odometer: number | null;
  total: number | null;
  priority: string | null;
  cancelReason: string | null;
  jobs: string[];
  request: {
    recordId: string;
    recordStatus: string;
    type: string | null;
    text: string | null;
    priority: string | null;
    date: string | null;
    photoUrl: string | null;
    odometer: number | null;
    performedAtDate: string | null;
    version: number | null;
  } | null;
};

/**
 * Proof-based backfill for old fleet records that have no company stamp.
 *
 * Rules:
 * - A company is stamped only when links in the record (driver, vehicle, trip,
 *   import batch, fuel card, user, or a payload company id that names a real
 *   company) prove exactly one company.
 * - Existing valid company stamps are never overwritten.
 * - Records with no proof or conflicting proofs are reported, never guessed.
 * - Work is bounded per call; the caller advances with the returned cursor.
 * - Every stamp in a real run is recorded under org_stamp_undo:<runId>: so the
 *   change can be undone.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import {
  FLEET_DOMAINS,
  type FleetDomainDef,
} from "./fleet_domains.ts";
import {
  isSharedCatalogueKind,
  sharedCatalogueKindForDomain,
  sharedCatalogueKindForPrefix,
  sharedCatalogueKindForTable,
  type SharedCatalogueKind,
} from "./org_scope_policy.ts";

export const LEGACY_ORG_PLACEHOLDER = "roam-default-org";
export const ORG_STAMP_UNDO_PREFIX = "org_stamp_undo:";

export function isUnstampedOrgValue(value: unknown): boolean {
  if (value == null) return true;
  const s = String(value).trim();
  if (!s) return true;
  return s.toLowerCase() === LEGACY_ORG_PLACEHOLDER;
}

export function isUsableOrgStamp(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !isUnstampedOrgValue(value);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const ORG_FIELD_KEYS = ["organizationId", "organization_id", "orgId", "org_id"] as const;

export type OrgFieldChange = {
  key: string;
  present: boolean;
  value?: unknown;
};

/**
 * Return a copy with the company stamped into the record and payload.
 * The previous org fields are returned for undo. Nothing else is changed.
 */
export function stampOrgFields(
  raw: Record<string, unknown>,
  orgId: string,
): { value: Record<string, unknown>; previousOrgFields: OrgFieldChange[] } {
  const next = { ...raw };
  const previousOrgFields: OrgFieldChange[] = [];
  const seen = new Set<string>();

  const remember = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      previousOrgFields.push({ key, present: true, value: raw[key] });
    } else {
      previousOrgFields.push({ key, present: false });
    }
  };

  for (const key of ORG_FIELD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key) && isUnstampedOrgValue(raw[key])) {
      remember(key);
      next[key] = orgId;
    }
  }
  // The visibility rule reads organizationId, so always make it present.
  if (!Object.prototype.hasOwnProperty.call(raw, "organizationId") || isUnstampedOrgValue(raw.organizationId)) {
    remember("organizationId");
    next.organizationId = orgId;
  }
  return { value: next, previousOrgFields };
}

export function restoreOrgFields(
  raw: Record<string, unknown>,
  previousOrgFields: OrgFieldChange[],
): Record<string, unknown> {
  const next = { ...raw };
  for (const change of previousOrgFields || []) {
    if (!change || typeof change.key !== "string") continue;
    if (change.present) next[change.key] = change.value;
    else delete next[change.key];
  }
  return next;
}

export type StampTargetKind = "kv" | "table";

export type StampTableSource = {
  kind: "table";
  label: string;
  table: string;
  domain: FleetDomainDef["domain"] | null;
  payload: boolean;
  linkColumns: string[];
};

export type StampKvSource = {
  kind: "kv";
  label: string;
  prefix: string;
};

export type StampSource = StampTableSource | StampKvSource;

const GLOBAL_DOMAINS = new Set(["stations", "toll_plazas", "platform_vendors"]);
const UNMAPPED_TABLES = new Set(["equipment", "inventory"]); // retired views

/**
 * Explicit owner decisions for otherwise-unlinked company records.
 * Shared/catalogue records are never stamped (see sharedKindForSource).
 */
export const OWNER_UNLINKED_DECISIONS: ReadonlyArray<{
  prefix?: string;
  table?: string;
  note: string;
}> = [
  { prefix: "budget:", note: "owner decision: old unlinked budgets belong to the sole Fleet company" },
  // The live earnings policies and the Uber integration (which holds credentials)
  // were made by the sole Fleet company before stamping; they are not shared defaults.
  { table: "earnings_policies", note: "owner decision: old earnings policies belong to the sole Fleet company" },
  { prefix: "earnings_policy:", note: "owner decision: old earnings policies belong to the sole Fleet company" },
  { table: "integrations", note: "owner decision: the old integration (with credentials) belongs to the sole Fleet company" },
  { prefix: "integration:", note: "owner decision: the old integration (with credentials) belongs to the sole Fleet company" },
];

/** The owner decision that applies to this source, if any. */
export function ownerDecisionForSource(source: StampSource) {
  return OWNER_UNLINKED_DECISIONS.find((d) =>
    source.kind === "kv"
      ? Boolean(d.prefix && source.prefix.startsWith(d.prefix))
      : Boolean(d.table && source.table === d.table)
  );
}

function sharedKindForSource(source: StampSource): SharedCatalogueKind | null {
  if (source.kind === "kv") return sharedCatalogueKindForPrefix(source.prefix);
  if (source.table === "maintenance_job_runs") return "maintenance_job_runs";
  return sharedCatalogueKindForDomain(source.domain || source.table) ??
    sharedCatalogueKindForTable(source.table);
}

const LINK_COLUMNS: Record<string, string[]> = {
  drivers: ["user_id", "uber_driver_id", "indrive_driver_id"],
  vehicles: ["license_plate", "current_driver_id"],
  driver_metrics: ["driver_id"],
  vehicle_metrics: ["vehicle_id"],
  trips: ["driver_id", "vehicle_id", "batch_id"],
  payment_ledger_lines: ["driver_id", "trip_id", "batch_id"],
  driver_period_snapshots: ["driver_id", "batch_id"],
  toll_tags: ["vehicle_id"],
  fuel_entries: ["driver_id", "vehicle_id", "card_id", "transaction_id"],
  transactions: ["driver_id", "vehicle_id", "trip_id", "batch_id"],
  checkins: ["driver_id", "vehicle_id"],
  odometer_readings: ["driver_id", "vehicle_id"],
  maintenance_logs: ["vehicle_id"],
};

const DOMAIN_ORDER: Array<FleetDomainDef["domain"]> = [
  "vehicles",
  "drivers",
  "import_batches",
  "trips",
  "fuel_cards",
  "transactions",
  "checkins",
  "fuel_entries",
  "fuel_adjustments",
  "fuel_disputes",
  "driver_metrics",
  "vehicle_metrics",
  "driver_period_snapshots",
  "payment_ledger_lines",
  "toll_ledger",
  "toll_tags",
  "odometer_readings",
  "maintenance_logs",
  "fixed_expenses",
  "expense_documents",
  "expense_payments",
  "expense_rule_groups",
  "expense_rule_assignments",
  "expense_journal",
  "bank_statements",
  "bank_confirmations",
  "claims",
  "earnings_policies",
  "expense_categories",
  "platform_vendors",
  "import_metadata",
  "import_insights",
  "organization_settings",
  "preferences",
  "integrations",
  "ledger_config",
  "stations",
  "toll_plazas",
];

const EXTRA_KV_PREFIXES = [
  "budget:",
  "finalized_report:",
  "dispute-refund:",
];

export function buildStampSources(): StampSource[] {
  const byDomain = new Map(FLEET_DOMAINS.map((d) => [d.domain, d]));
  const sources: StampSource[] = [];
  const ordered: Array<FleetDomainDef["domain"]> = [...DOMAIN_ORDER];
  for (const d of FLEET_DOMAINS) {
    if (!ordered.includes(d.domain)) ordered.push(d.domain);
  }
  for (const domain of ordered) {
    const def = byDomain.get(domain);
    if (!def || UNMAPPED_TABLES.has(domain)) continue;
    sources.push({
      kind: "table",
      label: `table:${domain}`,
      table: def.table,
      domain: def.domain,
      payload: true,
      linkColumns: LINK_COLUMNS[domain] ?? [],
    });
  }
  // Platform job runs are not a mapped company domain, but they have a nullable
  // organization_id and are read with the old no-company fallback.
  sources.push({
    kind: "table",
    label: "table:maintenance_job_runs",
    table: "maintenance_job_runs",
    domain: null,
    payload: false,
    linkColumns: [],
  });

  const prefixes = new Set<string>();
  for (const def of FLEET_DOMAINS) {
    for (const p of def.prefixes) prefixes.add(p);
  }
  for (const p of EXTRA_KV_PREFIXES) prefixes.add(p);
  for (const prefix of prefixes) {
    sources.push({ kind: "kv", label: `kv:${prefix}`, prefix });
  }
  return sources;
}

export type StampCursor = { s: number; k?: string; runId?: string };

export type StampEntry = {
  kind: StampTargetKind;
  source: string;
  key?: string;
  table?: string;
  id?: string;
  companyId: string;
  companyName?: string;
  /** proof = linked evidence; owner_decision = explicit owner policy (old budgets). */
  basis?: "proof" | "owner_decision";
  note?: string;
};

export type CantTellEntry = {
  kind: StampTargetKind;
  source: string;
  key?: string;
  table?: string;
  id?: string;
  reason: string;
};

export type SharedLeftEntry = {
  kind: StampTargetKind;
  source: string;
  key?: string;
  table?: string;
  id?: string;
  catalogueKind: SharedCatalogueKind;
  reason: string;
};

export type UndoEntry = {
  kind: StampTargetKind;
  key?: string;
  table?: string;
  id?: string;
  stampedOrg: string;
  previousOrg: unknown;
  previousPayloadOrgFields: OrgFieldChange[];
};

type OrgMaps = {
  orgNames: Map<string, string>;
  knownOrgs: Set<string>;
  driverOrg: Map<string, string>;
  vehicleOrg: Map<string, string>;
  tripOrg: Map<string, string>;
  batchOrg: Map<string, string>;
  cardOrg: Map<string, string>;
  userOrg: Map<string, string>;
};

function addMap(map: Map<string, string>, key: unknown, org: unknown): void {
  if (typeof key !== "string" || !key.trim()) return;
  if (!isUsableOrgStamp(org)) return;
  const normalized = org.trim();
  const existing = map.get(key.trim());
  map.set(key.trim(), existing && existing !== normalized ? "__ambiguous_company__" : normalized);
}

function addPlate(map: Map<string, string>, plate: unknown, org: unknown): void {
  if (typeof plate !== "string" || !plate.trim()) return;
  if (!isUsableOrgStamp(org)) return;
  const v = plate.trim().toUpperCase().replace(/\s+/g, "");
  const normalized = org.trim();
  const existing = map.get(v);
  map.set(v, existing && existing !== normalized ? "__ambiguous_company__" : normalized);
}

async function selectAll(
  sb: SupabaseClient,
  table: string,
  columns: string,
  orderCol: string,
  maxRows = 20000,
): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  const page = 1000;
  for (let offset = 0; offset < maxRows; offset += page) {
    const { data, error } = await sb
      .from(table)
      .select(columns)
      .order(orderCol, { ascending: true })
      .range(offset, offset + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = ((data || []) as unknown) as Record<string, unknown>[];
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

async function loadOrgMaps(sb: SupabaseClient): Promise<OrgMaps> {
  const maps: OrgMaps = {
    orgNames: new Map(),
    knownOrgs: new Set(),
    driverOrg: new Map(),
    vehicleOrg: new Map(),
    tripOrg: new Map(),
    batchOrg: new Map(),
    cardOrg: new Map(),
    userOrg: new Map(),
  };
  try {
    const orgs = await selectAll(sb, "organizations", "id, name", "id", 5000);
    for (const row of orgs) {
      const id = String(row.id ?? "").trim();
      if (!id) continue;
      maps.orgNames.set(id, String(row.name ?? "").trim() || id);
      maps.knownOrgs.add(id);
    }
  } catch {
    /* organizations table may be unavailable in unit tests */
  }

  const addKnown = (org: unknown) => {
    if (isUsableOrgStamp(org)) maps.knownOrgs.add(org.trim());
    return org;
  };

  try {
    const drivers = await selectAll(
      sb,
      "fleet_drivers",
      "id, user_id, uber_driver_id, indrive_driver_id, organization_id",
      "id",
    );
    for (const r of drivers) {
      const org = addKnown(r.organization_id);
      if (!isUsableOrgStamp(org)) continue;
      for (const key of [r.id, r.user_id, r.uber_driver_id, r.indrive_driver_id]) {
        addMap(maps.driverOrg, key, org);
      }
      if (r.user_id) addMap(maps.userOrg, r.user_id, org);
    }
  } catch { /* optional for unit tests */ }

  try {
    const vehicles = await selectAll(
      sb,
      "fleet_vehicles",
      "id, license_plate, current_driver_id, organization_id, payload_json",
      "id",
    );
    for (const r of vehicles) {
      const org = addKnown(r.organization_id);
      if (!isUsableOrgStamp(org)) continue;
      addMap(maps.vehicleOrg, r.id, org);
      addPlate(maps.vehicleOrg, r.license_plate, org);
      const p = asObject(r.payload_json);
      if (p) {
        for (const k of ["plateNumber", "licensePlate", "vehiclePlate", "plate"]) {
          addPlate(maps.vehicleOrg, p[k], org);
        }
      }
      if (r.current_driver_id) addMap(maps.driverOrg, r.current_driver_id, org);
    }
  } catch { /* optional */ }

  try {
    const trips = await selectAll(sb, "fleet_trips", "id, organization_id", "id");
    for (const r of trips) {
      const org = addKnown(r.organization_id);
      if (isUsableOrgStamp(org)) addMap(maps.tripOrg, r.id, org);
    }
  } catch { /* optional */ }

  try {
    const batches = await selectAll(sb, "fleet_import_batches", "id, organization_id", "id");
    for (const r of batches) {
      const org = addKnown(r.organization_id);
      if (isUsableOrgStamp(org)) addMap(maps.batchOrg, r.id, org);
    }
  } catch { /* optional */ }

  try {
    const cards = await selectAll(sb, "fleet_fuel_cards", "id, organization_id, payload_json", "id");
    for (const r of cards) {
      const org = addKnown(r.organization_id);
      if (!isUsableOrgStamp(org)) continue;
      addMap(maps.cardOrg, r.id, org);
      const p = asObject(r.payload_json);
      if (p) {
        for (const k of ["cardNumber", "number", "cardId"]) addMap(maps.cardOrg, p[k], org);
      }
    }
  } catch { /* optional */ }

  try {
    const members = await selectAll(
      sb,
      "fleet_workforce_memberships",
      "user_id, organization_id, ended_at, status",
      "user_id",
    );
    for (const r of members) {
      // A closed membership is history, not proof of the user's current company.
      if (r.ended_at || String(r.status || "").toLowerCase() === "ended") continue;
      addMap(maps.userOrg, r.user_id, r.organization_id);
      addKnown(r.organization_id);
    }
  } catch { /* optional */ }

  try {
    const profiles = await selectAll(sb, "driver_profiles", "user_id, fleet_id", "user_id");
    for (const r of profiles) {
      if (isUsableOrgStamp(r.fleet_id)) {
        addMap(maps.userOrg, r.user_id, r.fleet_id);
        maps.knownOrgs.add(r.fleet_id);
      }
    }
  } catch { /* optional */ }

  try {
    const orgs = await selectAll(sb, "organizations", "id, owner_id", "id", 5000);
    for (const r of orgs) {
      if (isUsableOrgStamp(r.id)) {
        maps.knownOrgs.add(r.id);
        addMap(maps.userOrg, r.owner_id, r.id);
      }
    }
  } catch { /* optional */ }

  return maps;
}

function addStr(set: Set<string>, value: unknown): void {
  if (typeof value === "string" && value.trim()) set.add(value.trim());
}

function collectTokens(row: Record<string, unknown>, payload: Record<string, unknown> | null) {
  const drivers = new Set<string>();
  const vehicles = new Set<string>();
  const trips = new Set<string>();
  const batches = new Set<string>();
  const cards = new Set<string>();
  const users = new Set<string>();
  const orgs = new Set<string>();
  const meta = payload && asObject(payload.metadata) ? asObject(payload.metadata)! : null;

  const add = (set: Set<string>, value: unknown) => addStr(set, value);
  const addFrom = (set: Set<string>, keys: string[]) => {
    for (const key of keys) {
      add(set, row[key]);
      if (payload) add(set, payload[key]);
      if (meta) add(set, meta[key]);
    }
  };
  addFrom(drivers, ["driver_id", "driverId"]);
  addFrom(vehicles, ["vehicle_id", "vehicleId", "assignedVehicleId", "currentVehicleId"]);
  addFrom(trips, ["trip_id", "tripId"]);
  addFrom(batches, ["batch_id", "batchId", "importBatchId"]);
  addFrom(cards, ["card_id", "cardId", "fuelCardId"]);
  addFrom(users, ["user_id", "userId", "createdBy", "created_by", "uploadedBy", "importedBy", "actorId"]);

  if (payload) {
    for (const key of ["plateNumber", "licensePlate", "vehiclePlate", "plate", "registrationNumber"]) {
      add(vehicles, payload[key]);
    }
    const vehicle = payload.vehicle;
    if (typeof vehicle === "string") {
      const v = vehicle.trim();
      if (v && v.toLowerCase() !== "unassigned") add(vehicles, v);
    } else if (vehicle && typeof vehicle === "object" && !Array.isArray(vehicle)) {
      const v = vehicle as Record<string, unknown>;
      for (const key of ["id", "vehicleId", "plateNumber", "licensePlate", "plate"]) add(vehicles, v[key]);
    }
    for (const key of ORG_FIELD_KEYS) add(orgs, payload[key]);
    if (meta) for (const key of ORG_FIELD_KEYS) add(orgs, meta[key]);
  }
  if (typeof row.license_plate === "string") add(vehicles, row.license_plate);
  return { drivers, vehicles, trips, batches, cards, users, orgs };
}

function orgFromTokens(
  tokens: ReturnType<typeof collectTokens>,
  maps: OrgMaps,
): Set<string> {
  const found = new Set<string>();
  const addOrg = (org: string | undefined) => {
    if (isUsableOrgStamp(org) && maps.knownOrgs.has(org)) found.add(org);
  };
  for (const token of tokens.drivers) addOrg(maps.driverOrg.get(token));
  for (const token of tokens.vehicles) {
    addOrg(maps.vehicleOrg.get(token));
    addOrg(maps.vehicleOrg.get(token.toUpperCase().replace(/\s+/g, "")));
  }
  for (const token of tokens.trips) addOrg(maps.tripOrg.get(token));
  for (const token of tokens.batches) addOrg(maps.batchOrg.get(token));
  for (const token of tokens.cards) addOrg(maps.cardOrg.get(token));
  for (const token of tokens.users) addOrg(maps.userOrg.get(token));
  for (const org of tokens.orgs) addOrg(org);
  return found;
}

function addOrgIfValid(found: Set<string>, org: unknown, maps: OrgMaps): void {
  if (isUsableOrgStamp(org) && maps.knownOrgs.has(org.trim())) found.add(org.trim());
}

async function reverseDriverOrgs(
  sb: SupabaseClient,
  driverId: string,
  maps: OrgMaps,
): Promise<string[]> {
  const found = new Set<string>();
  if (!driverId) return [];
  for (const [table, cols] of [
    ["fleet_checkins", "organization_id, vehicle_id"],
    ["fleet_trips", "organization_id, vehicle_id"],
    ["fleet_transactions", "organization_id, vehicle_id"],
    ["fleet_fuel_entries", "organization_id, vehicle_id"],
    ["fleet_payment_ledger_lines", "organization_id"],
  ] as const) {
    try {
      const { data, error } = await sb
        .from(table)
        .select(cols)
        .eq("driver_id", driverId)
        .limit(25);
      if (error) continue;
      for (const r of ((data || []) as unknown) as Record<string, unknown>[]) {
        if (isUsableOrgStamp(r.organization_id)) addOrgIfValid(found, r.organization_id, maps);
        const viaVehicle = r.vehicle_id ? maps.vehicleOrg.get(String(r.vehicle_id)) : undefined;
        addOrgIfValid(found, viaVehicle, maps);
      }
    } catch { /* optional table */ }
  }
  return [...found];
}

async function reverseVehicleOrgs(
  sb: SupabaseClient,
  vehicleId: string,
  maps: OrgMaps,
): Promise<string[]> {
  const found = new Set<string>();
  if (!vehicleId) return [];
  for (const table of ["fleet_trips", "fleet_checkins", "fleet_transactions", "fleet_fuel_entries"]) {
    try {
      const { data, error } = await sb
        .from(table)
        .select("organization_id")
        .eq("vehicle_id", vehicleId)
        .limit(25);
      if (error) continue;
      for (const r of (data || []) as Record<string, unknown>[]) {
        addOrgIfValid(found, r.organization_id, maps);
      }
    } catch { /* optional table */ }
  }
  return [...found];
}

async function resolveOrgForRecord(
  sb: SupabaseClient,
  source: StampSource,
  row: Record<string, unknown>,
  key: string | undefined,
  payload: Record<string, unknown> | null,
  maps: OrgMaps,
): Promise<{ orgs: string[]; reason: string }> {
  const tokens = collectTokens(row, payload);
  const sourceKey = key ?? "";

  if (source.kind === "kv" && source.prefix === "driver:") {
    addStr(tokens.drivers, sourceKey.slice("driver:".length));
  }
  if (source.kind === "kv" && source.prefix === "trip:") {
    addStr(tokens.trips, sourceKey.slice("trip:".length));
  }
  if (source.kind === "kv" && source.prefix === "vehicle:") {
    addStr(tokens.vehicles, sourceKey.slice("vehicle:".length));
  }
  if (source.kind === "table" && source.domain === "drivers") {
    for (const v of [row.id, row.user_id, row.uber_driver_id, row.indrive_driver_id]) addStr(tokens.drivers, v);
  }
  if (source.kind === "table" && source.domain === "vehicles") {
    for (const v of [row.id, row.license_plate]) addStr(tokens.vehicles, v);
  }
  if (source.kind === "table" && source.domain === "trips") addStr(tokens.trips, row.id);
  if (source.kind === "table" && source.domain === "fuel_cards") addStr(tokens.cards, row.id);
  if (source.kind === "table" && source.domain === "import_batches") addStr(tokens.batches, row.id);
  if (source.kind === "table" && (source.domain === "preferences" || source.domain === "organization_settings")) {
    const id = String(row.id ?? sourceKey.split(":").pop() ?? "").trim();
    if (id && maps.knownOrgs.has(id)) tokens.orgs.add(id);
  }
  if (source.kind === "kv" && (source.prefix === "preferences:" || source.prefix === "organization_settings:")) {
    const id = sourceKey.split(":").pop() || "";
    if (id && maps.knownOrgs.has(id)) tokens.orgs.add(id);
  }

  const found = orgFromTokens(tokens, maps);

  if (source.kind === "table" && source.domain === "drivers") {
    const id = String(row.id ?? "").trim();
    const userId = String(row.user_id ?? "").trim();
    for (const candidate of [id, userId]) {
      if (!candidate) continue;
      if (maps.userOrg.has(candidate)) addOrgIfValid(found, maps.userOrg.get(candidate), maps);
      const viaDriver = maps.driverOrg.get(candidate);
      addOrgIfValid(found, viaDriver, maps);
    }
    for (const org of await reverseDriverOrgs(sb, id, maps)) addOrgIfValid(found, org, maps);
    if (userId) for (const org of await reverseDriverOrgs(sb, userId, maps)) addOrgIfValid(found, org, maps);
    if (found.size === 0) {
      const lookupId = userId || id;
      if (lookupId) {
        try {
          const { data } = await sb.auth.admin.getUserById(lookupId);
          const user = data?.user as { user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> } | undefined;
          for (const meta of [user?.user_metadata, user?.app_metadata]) {
            if (!meta) continue;
            for (const k of ORG_FIELD_KEYS) addOrgIfValid(found, meta[k], maps);
          }
        } catch { /* auth lookup is optional */ }
      }
    }
  }

  if (source.kind === "table" && source.domain === "vehicles") {
    const id = String(row.id ?? "").trim();
    for (const org of await reverseVehicleOrgs(sb, id, maps)) addOrgIfValid(found, org, maps);
  }

  const orgs = [...found];
  if (orgs.length === 1) return { orgs, reason: "" };
  if (orgs.length > 1) {
    return { orgs, reason: `conflicting company links: ${orgs.sort().join(", ")}` };
  }
  if (source.kind === "table" && GLOBAL_DOMAINS.has(String(source.domain))) {
    return { orgs, reason: "shared/global catalogue record; no company link" };
  }
  if (source.kind === "table" && source.table === "maintenance_job_runs") {
    return { orgs, reason: "platform job-run log; no company link" };
  }
  return { orgs, reason: "no proven company link" };
}

function addResolvedToMaps(
  source: StampSource,
  row: Record<string, unknown>,
  key: string | undefined,
  org: string,
  maps: OrgMaps,
): void {
  if (source.kind === "kv") {
    if (source.prefix === "driver:") {
      const id = key?.slice("driver:".length);
      addMap(maps.driverOrg, id, org);
    }
    return;
  }
  if (source.domain === "drivers") {
    for (const k of [row.id, row.user_id, row.uber_driver_id, row.indrive_driver_id]) addMap(maps.driverOrg, k, org);
    if (row.user_id) addMap(maps.userOrg, row.user_id, org);
  } else if (source.domain === "vehicles") {
    addMap(maps.vehicleOrg, row.id, org);
    addPlate(maps.vehicleOrg, row.license_plate, org);
  } else if (source.domain === "trips") addMap(maps.tripOrg, row.id, org);
  else if (source.domain === "import_batches") addMap(maps.batchOrg, row.id, org);
  else if (source.domain === "fuel_cards") addMap(maps.cardOrg, row.id, org);
}

async function fetchSourcePage(
  sb: SupabaseClient,
  source: StampSource,
  after: string | undefined,
  pageSize: number,
): Promise<{ rows: Array<{ row: Record<string, unknown>; key?: string }>; exhausted: boolean; error: Error | null }> {
  if (source.kind === "kv") {
    let q: any = sb
      .from("kv_store_37f42386")
      .select("key, value")
      .like("key", `${source.prefix}%`)
      .or("value->>organizationId.is.null,value->>organizationId.eq.roam-default-org")
      .order("key", { ascending: true });
    if (after) q = q.gt("key", after);
    const { data, error } = await q.limit(pageSize);
    if (error) return { rows: [], exhausted: false, error: new Error(error.message) };
    const rows: Array<{ row: Record<string, unknown>; key?: string }> = [];
    for (const r of (data || []) as Array<{ key: string; value: unknown }>) {
      const val = asObject(r.value);
      if (!val) continue;
      if (!isUnstampedOrgValue(val.organizationId)) continue;
      rows.push({ row: val, key: String(r.key) });
    }
    return { rows, exhausted: (data || []).length < pageSize, error: null };
  }

  const cols = source.payload
    ? ["id", "organization_id", "payload_json", ...source.linkColumns].filter((c, i, a) => a.indexOf(c) === i).join(", ")
    : "id, organization_id, job_name";
  const tableClient = source.table === "maintenance_job_runs" &&
      typeof (sb as unknown as { schema?: (name: string) => SupabaseClient }).schema === "function"
    ? (sb as unknown as { schema: (name: string) => SupabaseClient }).schema("fleet").from("maintenance_job_runs")
    : sb.from(`fleet_${source.table}`);
  let q: any = tableClient
    .select(cols)
    .or("organization_id.is.null,organization_id.eq.roam-default-org")
    .order("id", { ascending: true });
  if (after) q = q.gt("id", after);
  const { data, error } = await q.limit(pageSize);
  if (error) {
    const msg = String(error.message || "");
    if (/Could not find the table|does not exist|relation .* does not exist/i.test(msg)) {
      return { rows: [], exhausted: true, error: null };
    }
    return { rows: [], exhausted: false, error: new Error(msg) };
  }
  return {
    rows: ((data || []) as Record<string, unknown>[]).map((row) => ({ row })),
    exhausted: (data || []).length < pageSize,
    error: null,
  };
}

async function writeUndoChunk(
  sb: SupabaseClient,
  runId: string,
  entries: UndoEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  const key = `${ORG_STAMP_UNDO_PREFIX}${runId}:${crypto.randomUUID()}`;
  const { error } = await sb.from("kv_store_37f42386").upsert({
    key,
    value: {
      runId,
      createdAt: new Date().toISOString(),
      entries,
    },
  });
  if (error) throw new Error(`Could not write undo record: ${error.message}`);
}

export type OrgStampOptions = {
  dryRun: boolean;
  limit: number;
  batchSize: number;
  pauseMs: number;
  cursor?: StampCursor | null;
  runId?: string | null;
  actor?: string;
  /** Optional prefix filter, e.g. ["driver:", "trip:"]. */
  prefixes?: string[] | null;
  /** Company id for owner-decision records (old budgets, policies, integration). Omit = they stay "can't tell". */
  ownerDecisionOrgId?: string | null;
};

export type OrgStampResult = {
  success: true;
  dryRun: boolean;
  runId: string | null;
  undoPrefix: string | null;
  done: boolean;
  nextCursor: StampCursor | null;
  summary: {
    processed: number;
    updated: number;
    skipped: number;
    wouldStamp: number;
    stamped: number;
    canTell: number;
    shared: number;
    ownerDecision: number;
    errors: number;
  };
  bySource: Record<string, { processed: number; wouldStamp: number; stamped: number; canTell: number; shared: number }>;
  byCompany: Record<string, { name: string; wouldStamp: number; stamped: number }>;
  wouldStamp: StampEntry[];
  stamped: StampEntry[];
  cantTell: CantTellEntry[];
  shared: SharedLeftEntry[];
  errors: string[];
};

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export async function runOrgStampBatch(
  sb: SupabaseClient,
  options: OrgStampOptions,
): Promise<OrgStampResult> {
  const dryRun = options.dryRun === true;
  const limit = Math.max(1, Math.min(Number(options.limit) || 1000, 5000));
  const batchSize = Math.max(1, Math.min(Number(options.batchSize) || 25, 100));
  const pauseMs = Math.max(0, Math.min(Number(options.pauseMs ?? 200), 2000));
  const allSources = buildStampSources();
  const wantedPrefixes = (options.prefixes || []).map((p) => String(p)).filter(Boolean);
  const sources = wantedPrefixes.length === 0
    ? allSources
    : allSources.filter((source) => {
        if (source.kind === "kv") {
          return wantedPrefixes.some((p) => source.prefix === p || source.prefix.startsWith(p));
        }
        const def = FLEET_DOMAINS.find((d) => d.domain === source.domain);
        if (!def) return false;
        return def.prefixes.some((p) => wantedPrefixes.some((wanted) => p === wanted || p.startsWith(wanted)));
      });
  const maps = await loadOrgMaps(sb);

  const cursor: StampCursor = {
    s: Math.max(0, Math.min(Number(options.cursor?.s) || 0, sources.length)),
    k: typeof options.cursor?.k === "string" ? options.cursor.k : undefined,
  };
  let runId: string | null = null;
  if (!dryRun) {
    const supplied = options.runId || options.cursor?.runId;
    runId = typeof supplied === "string" && /^[A-Za-z0-9_-]{6,80}$/.test(supplied)
      ? supplied
      : crypto.randomUUID();
  }

  const result: OrgStampResult = {
    success: true,
    dryRun,
    runId,
    undoPrefix: runId ? `${ORG_STAMP_UNDO_PREFIX}${runId}:` : null,
    done: false,
    nextCursor: null,
    summary: {
      processed: 0,
      updated: 0,
      skipped: 0,
      wouldStamp: 0,
      stamped: 0,
      canTell: 0,
      shared: 0,
      ownerDecision: 0,
      errors: 0,
    },
    bySource: {},
    byCompany: {},
    wouldStamp: [],
    stamped: [],
    cantTell: [],
    shared: [],
    errors: [],
  };

  const sourceStats = (label: string) => {
    if (!result.bySource[label]) {
      result.bySource[label] = { processed: 0, wouldStamp: 0, stamped: 0, canTell: 0, shared: 0 };
    }
    return result.bySource[label];
  };
  const companyStats = (org: string) => {
    if (!result.byCompany[org]) {
      result.byCompany[org] = { name: maps.orgNames.get(org) || org, wouldStamp: 0, stamped: 0 };
    }
    return result.byCompany[org];
  };
  const addError = (message: string) => {
    result.errors.push(message);
    result.summary.errors = result.errors.length;
  };

  let undoBuffer: UndoEntry[] = [];
  const flushUndo = async () => {
    if (dryRun || !runId || undoBuffer.length === 0) {
      undoBuffer = [];
      return;
    }
    const chunk = undoBuffer;
    undoBuffer = [];
    await writeUndoChunk(sb, runId, chunk);
  };

  let processed = 0;
  const fetchSize = Math.min(100, Math.max(batchSize, 25));
  while (cursor.s < sources.length && processed < limit) {
    const source = sources[cursor.s];
    const ownerDecision = ownerDecisionForSource(source);
    const ownerDecisionOrg = String(options.ownerDecisionOrgId || "").trim();
    const ownerDecisionActive = Boolean(ownerDecision && ownerDecisionOrg && maps.knownOrgs.has(ownerDecisionOrg));
    // An owner decision outranks the shared-catalogue skip for its own records.
    const sharedCatalogueKind = ownerDecisionActive ? null : sharedKindForSource(source);
    const page = await fetchSourcePage(sb, source, cursor.k, fetchSize);
    if (page.error) {
      throw page.error;
    }
    if (page.rows.length === 0) {
      if (page.exhausted || !cursor.k) {
        cursor.s += 1;
        cursor.k = undefined;
        continue;
      }
      // No unstamped rows in this page; advance to next source because query
      // already filters to unstamped rows, so there is nothing to skip.
      cursor.s += 1;
      cursor.k = undefined;
      continue;
    }

    let stopped = false;
    for (const item of page.rows) {
      if (processed >= limit) {
        stopped = true;
        break;
      }
      const row = item.row;
      const key = item.key;
      const payload = source.kind === "table" && source.payload ? asObject(row.payload_json) : asObject(row);
      const rowForTokens: Record<string, unknown> = { ...row };
      if (payload && key) rowForTokens.id = rowForTokens.id ?? payload.id ?? key.split(":").pop();

      if (sharedCatalogueKind && isSharedCatalogueKind(sharedCatalogueKind)) {
        processed++;
        result.summary.processed = processed;
        result.summary.skipped++;
        result.summary.shared++;
        const stats = sourceStats(source.label);
        stats.processed++;
        stats.shared++;
        const sharedTarget: SharedLeftEntry = {
          kind: source.kind,
          source: source.label,
          catalogueKind: sharedCatalogueKind,
          reason: "shared catalogue; left unstamped by policy",
        };
        if (source.kind === "kv") sharedTarget.key = key;
        else {
          sharedTarget.table = source.table;
          sharedTarget.id = String(row.id ?? "");
        }
        result.shared.push(sharedTarget);
        cursor.k = source.kind === "kv" ? key : String(row.id ?? "");
        if (processed % batchSize === 0) {
          await flushUndo();
          if (processed < limit) await sleep(pauseMs);
        }
        continue;
      }

      const { orgs, reason } = await resolveOrgForRecord(sb, source, rowForTokens, key, payload, maps);
      let resolvedOrgs = orgs;
      let resolvedReason = reason;
      let decisionNote: string | undefined;
      if (orgs.length === 0 && ownerDecision) {
        if (ownerDecisionActive) {
          resolvedOrgs = [ownerDecisionOrg];
          resolvedReason = "";
          decisionNote = `${ownerDecision.note}: ${maps.orgNames.get(ownerDecisionOrg) || ownerDecisionOrg}`;
        } else if (ownerDecisionOrg) {
          resolvedReason = "owner decision company id is not a known company";
        } else {
          resolvedReason = "owner decision needs ownerOrganizationId in the request";
        }
      }
      processed++;
      result.summary.processed = processed;
      const stats = sourceStats(source.label);
      stats.processed++;

      if (resolvedOrgs.length !== 1) {
        result.summary.skipped++;
        result.summary.canTell++;
        stats.canTell++;
        const target: CantTellEntry = {
          kind: source.kind,
          source: source.label,
          reason: resolvedReason,
        };
        if (source.kind === "kv") target.key = key;
        else {
          target.table = source.table;
          target.id = String(row.id ?? "");
        }
        result.cantTell.push(target);
      } else {
        const org = resolvedOrgs[0];
        const target: StampEntry = {
          kind: source.kind,
          source: source.label,
          companyId: org,
          companyName: maps.orgNames.get(org) || org,
          basis: decisionNote ? "owner_decision" : "proof",
          ...(decisionNote ? { note: decisionNote } : {}),
        };
        if (source.kind === "kv") target.key = key;
        else {
          target.table = source.table;
          target.id = String(row.id ?? "");
        }

        if (dryRun) {
          result.wouldStamp.push(target);
          result.summary.wouldStamp++;
          if (decisionNote) result.summary.ownerDecision++;
          stats.wouldStamp++;
          companyStats(org).wouldStamp++;
          addResolvedToMaps(source, rowForTokens, key, org, maps);
        } else {
          try {
            if (source.kind === "kv") {
              const previousRaw = asObject(row)!;
              const previousOrg = previousRaw.organizationId ?? null;
              const stamped = stampOrgFields(previousRaw, org);
              const { data: fresh, error: freshError } = await sb
                .from("kv_store_37f42386")
                .select("key, value")
                .eq("key", key!)
                .maybeSingle();
              if (freshError) throw new Error(`KV check failed: ${freshError.message || JSON.stringify(freshError)}`);
              const freshValue = asObject((fresh as { value?: unknown } | null)?.value);
              if (!freshValue || !isUnstampedOrgValue(freshValue.organizationId)) {
                throw new Error("record changed before update");
              }
              const { data, error } = await sb
                .from("kv_store_37f42386")
                .update({ value: stamped.value })
                .eq("key", key!)
                .select("key");
              if (error) throw new Error(`KV update failed: ${error.message || JSON.stringify(error)}`);
              if (!data || data.length === 0) throw new Error("record changed before update");
              undoBuffer.push({
                kind: "kv",
                key,
                stampedOrg: org,
                previousOrg,
                previousPayloadOrgFields: stamped.previousOrgFields,
              });
              result.stamped.push(target);
              result.summary.updated++;
              result.summary.stamped++;
              if (decisionNote) result.summary.ownerDecision++;
              stats.stamped++;
              companyStats(org).stamped++;
              addResolvedToMaps(source, rowForTokens, key, org, maps);
            } else {
              const previousOrg = row.organization_id ?? null;
              const previousPayload = payload && Object.keys(payload).length > 0 ? payload : (asObject(row.payload_json) ?? {});
              const stampedPayload = source.payload
                ? stampOrgFields(previousPayload, org)
                : { value: previousPayload, previousOrgFields: [] as OrgFieldChange[] };
              const update: Record<string, unknown> = { organization_id: org };
              if (source.payload) update.payload_json = stampedPayload.value;
              let q: any = sb
                .from(`fleet_${source.table}`)
                .update(update)
                .eq("id", row.id);
              if (previousOrg == null) q = q.is("organization_id", null);
              else q = q.eq("organization_id", previousOrg);
              const { data, error } = await q.select("id");
              if (error) throw new Error(`Table update failed: ${error.message || JSON.stringify(error)}`);
              if (!data || data.length === 0) throw new Error("record changed before update");
              undoBuffer.push({
                kind: "table",
                table: source.table,
                id: String(row.id ?? ""),
                stampedOrg: org,
                previousOrg,
                previousPayloadOrgFields: stampedPayload.previousOrgFields,
              });
              result.stamped.push(target);
              result.summary.updated++;
              result.summary.stamped++;
              if (decisionNote) result.summary.ownerDecision++;
              stats.stamped++;
              companyStats(org).stamped++;
              addResolvedToMaps(source, rowForTokens, key, org, maps);
            }
          } catch (e) {
            addError(`${source.label} ${key ?? String(row.id ?? "")}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }

      cursor.k = source.kind === "kv" ? key : String(row.id ?? "");
      if (processed % batchSize === 0) {
        await flushUndo();
        if (processed < limit) await sleep(pauseMs);
      }
    }

    if (!stopped && page.exhausted) {
      cursor.s += 1;
      cursor.k = undefined;
    }
  }

  await flushUndo();
  if (dryRun) result.summary.updated = result.summary.wouldStamp;
  const done = cursor.s >= sources.length;
  result.done = done;
  result.nextCursor = done ? null : { s: cursor.s, k: cursor.k, ...(runId ? { runId } : {}) };
  result.summary.canTell = result.cantTell.length;
  return result;
}

export async function undoOrgStampRun(
  sb: SupabaseClient,
  runId: string,
  dryRun: boolean,
): Promise<{
  success: true;
  dryRun: boolean;
  restored: number;
  wouldRestore: number;
  skipped: number;
  errors: string[];
}> {
  const cleanRun = String(runId || "").trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(cleanRun)) {
    throw new Error("Invalid runId");
  }
  const chunks: Record<string, unknown>[] = [];
  const page = 1000;
  for (let offset = 0; offset < 20000; offset += page) {
    const { data, error } = await sb
      .from("kv_store_37f42386")
      .select("key, value")
      .like("key", `${ORG_STAMP_UNDO_PREFIX}${cleanRun}:%`)
      .order("key", { ascending: true })
      .range(offset, offset + page - 1);
    if (error) throw new Error(error.message);
    const rows = (data || []) as Record<string, unknown>[];
    chunks.push(...rows);
    if (rows.length < page) break;
  }
  const entries: UndoEntry[] = [];
  for (const row of chunks) {
    const value = asObject(row.value);
    const list = value?.entries;
    if (Array.isArray(list)) entries.push(...(list as UndoEntry[]));
  }
  let restored = 0;
  let wouldRestore = 0;
  let skipped = 0;
  const errors: string[] = [];
  for (const entry of entries) {
    if (!entry || !entry.stampedOrg) {
      skipped++;
      continue;
    }
    try {
      if (entry.kind === "kv") {
        if (!entry.key) { skipped++; continue; }
        const { data, error } = await sb
          .from("kv_store_37f42386")
          .select("key, value")
          .eq("key", entry.key)
          .maybeSingle();
        if (error) throw new Error(`KV undo check failed: ${error.message || JSON.stringify(error)}`);
        const current = asObject((data as { value?: unknown } | null)?.value);
        if (!current || current.organizationId !== entry.stampedOrg) {
          skipped++;
          continue;
        }
        if (dryRun) {
          wouldRestore++;
          continue;
        }
        const restoredValue = restoreOrgFields(current, entry.previousPayloadOrgFields || []);
        const { data: changed, error: updateError } = await sb
          .from("kv_store_37f42386")
          .update({ value: restoredValue })
          .eq("key", entry.key)
          .select("key");
        if (updateError) throw new Error(`KV undo failed: ${updateError.message || JSON.stringify(updateError)}`);
        if (!changed || changed.length === 0) { skipped++; continue; }
        restored++;
      } else if (entry.kind === "table") {
        if (!entry.table || !entry.id) { skipped++; continue; }
        const { data, error } = await sb
          .from(`fleet_${entry.table}`)
          .select("id, organization_id, payload_json")
          .eq("id", entry.id)
          .maybeSingle();
        if (error) throw new Error(`Table undo check failed: ${error.message || JSON.stringify(error)}`);
        const current = asObject(data);
        if (!current || current.organization_id !== entry.stampedOrg) {
          skipped++;
          continue;
        }
        if (dryRun) {
          wouldRestore++;
          continue;
        }
        const currentPayload = asObject(current.payload_json) ?? {};
        const update: Record<string, unknown> = {
          organization_id: entry.previousOrg,
          payload_json: restoreOrgFields(currentPayload, entry.previousPayloadOrgFields || []),
        };
        let q: any = sb
          .from(`fleet_${entry.table}`)
          .update(update)
          .eq("id", entry.id)
          .eq("organization_id", entry.stampedOrg);
        const { data: changed, error: updateError } = await q.select("id");
        if (updateError) throw new Error(`Table undo failed: ${updateError.message || JSON.stringify(updateError)}`);
        if (!changed || changed.length === 0) { skipped++; continue; }
        restored++;
      } else {
        skipped++;
      }
    } catch (e) {
      errors.push(`${entry.kind === "kv" ? entry.key : `${entry.table}:${entry.id}`}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { success: true, dryRun, restored, wouldRestore, skipped, errors };
}

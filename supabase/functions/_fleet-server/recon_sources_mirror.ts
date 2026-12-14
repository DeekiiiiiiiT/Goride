/**
 * Keep in sync with packages/finance-core/src/reconSources.ts
 * Deno edge cannot import @roam/finance-core — mirror pure manifest helpers only.
 */

export type SourceKind = "upload" | "native" | "driver_submitted" | "external_dependency";
export type CoverageMode = "daily_rows" | "statement_period" | "none";
export type ReconServiceLine = "rideshare" | "rush_delivery" | "org";
export type ManifestSourceLine = ReconServiceLine | "main_line";
export type SourceRequirement = "required" | "optional" | "not_applicable";

export type ReconSourceId =
  | "uber_bundle"
  | "uber_activity_timeline"
  | "indrive_trips"
  | "roam_trips"
  | "toll_usage"
  | "toll_topup"
  | "cash_tolls"
  | "fuel_card_roam"
  | "fuel_card_self"
  | "cash_fuel"
  | "rush_deliveries"
  | "cod_remittance";

export type RunStepId =
  | "sources"
  | "attribution"
  | "trips_earnings"
  | "tolls"
  | "tag_account"
  | "fuel"
  | "settlement_preview"
  | "close";

export type OrgReconProfile = {
  serviceLines: readonly ReconServiceLine[];
  hasUberDrivers: boolean;
  hasIndriveDrivers: boolean;
  hasTollTags: boolean;
  hasRoamFuelCards: boolean;
  hasSelfServeJaa: boolean;
  rushDeliveryEnabled: boolean;
};

/** WRA-70: server paths that save upload data — used by recon_upload_queue_routes.test.ts */
export type ReconSourceUploadRoute = {
  file: string;
  route: string;
  exception?: "client_register";
  clientRegister?: string;
};

export type ReconSourceDef = {
  id: ReconSourceId;
  line: ManifestSourceLine;
  kind: SourceKind;
  label: string;
  coverage: CoverageMode;
  feeds: readonly RunStepId[];
  requiredWhen: (org: OrgReconProfile, weekKey: string) => SourceRequirement;
  uploadRoutes?: readonly ReconSourceUploadRoute[];
};

const CLASSIC_BATCH_COMPLETE_ROUTE: ReconSourceUploadRoute = {
  file: "register_residual_monolith_routes.tsx",
  route: "/make-server-37f42386/batches/:id",
};

const RECON_IMPORT_REGISTER_ROUTE: ReconSourceUploadRoute = {
  file: "recon_import_routes.ts",
  route: "/recon/imports/:id/register",
};

const RECON_IMPORT_FUEL_COMMIT_ROUTE: ReconSourceUploadRoute = {
  file: "recon_import_routes.ts",
  route: "/recon/imports/:id/commit",
};

const TOLL_V2_CLIENT_REGISTER: ReconSourceUploadRoute = {
  file: "toll_v2_import_controller.ts",
  route: "/toll/v2/import",
  exception: "client_register",
  clientRegister: "apps/fleet/src/utils/registerTollV2WithRecon.ts",
};

function lineActive(profile: OrgReconProfile, line: ReconServiceLine): boolean {
  if (line === "org") return true;
  if (line === "rideshare") return profile.serviceLines.includes("rideshare");
  if (line === "rush_delivery") {
    return profile.serviceLines.includes("rush_delivery") && profile.rushDeliveryEnabled;
  }
  return false;
}

export const RECON_SOURCES: readonly ReconSourceDef[] = [
  {
    id: "uber_bundle",
    line: "rideshare",
    kind: "upload",
    label: "Uber weekly reports",
    coverage: "statement_period",
    feeds: ["trips_earnings", "tolls", "settlement_preview"],
    requiredWhen: (p) =>
      lineActive(p, "rideshare") && p.hasUberDrivers ? "required" : "not_applicable",
    uploadRoutes: [CLASSIC_BATCH_COMPLETE_ROUTE, RECON_IMPORT_REGISTER_ROUTE],
  },
  {
    id: "uber_activity_timeline",
    line: "rideshare",
    kind: "upload",
    label: "Uber activity timeline",
    coverage: "daily_rows",
    feeds: ["trips_earnings", "tolls"],
    requiredWhen: (p) =>
      lineActive(p, "rideshare") && p.hasUberDrivers ? "optional" : "not_applicable",
    uploadRoutes: [
      {
        file: "driver_activity_routes.ts",
        route: "import-uber-timeline",
      },
    ],
  },
  {
    id: "indrive_trips",
    line: "rideshare",
    kind: "upload",
    label: "InDrive trip export",
    // WRA-71: per-day — logged trips or export batch covering that day.
    coverage: "daily_rows",
    feeds: ["trips_earnings"],
    requiredWhen: (p) =>
      lineActive(p, "rideshare") && p.hasIndriveDrivers ? "required" : "not_applicable",
    uploadRoutes: [CLASSIC_BATCH_COMPLETE_ROUTE, RECON_IMPORT_REGISTER_ROUTE],
  },
  {
    id: "roam_trips",
    line: "rideshare",
    kind: "native",
    label: "Roam app trips",
    coverage: "daily_rows",
    feeds: ["trips_earnings"],
    requiredWhen: (p) => (lineActive(p, "rideshare") ? "optional" : "not_applicable"),
  },
  {
    id: "toll_usage",
    line: "main_line",
    kind: "upload",
    label: "Tag account usage statement",
    coverage: "statement_period",
    feeds: ["tolls", "tag_account"],
    requiredWhen: (p) => (p.hasTollTags ? "required" : "not_applicable"),
    uploadRoutes: [RECON_IMPORT_REGISTER_ROUTE, TOLL_V2_CLIENT_REGISTER],
  },
  {
    id: "toll_topup",
    line: "main_line",
    kind: "upload",
    label: "Tag account top-ups",
    coverage: "statement_period",
    feeds: ["tag_account"],
    requiredWhen: (p) => (p.hasTollTags ? "required" : "not_applicable"),
    uploadRoutes: [RECON_IMPORT_REGISTER_ROUTE, TOLL_V2_CLIENT_REGISTER],
  },
  {
    id: "cash_tolls",
    line: "rideshare",
    kind: "driver_submitted",
    label: "Cash tolls",
    // WRA-72: self-resolves from toll v2 driver_cash (no attest button).
    coverage: "daily_rows",
    feeds: ["tolls"],
    requiredWhen: (p) => (lineActive(p, "rideshare") ? "optional" : "not_applicable"),
  },
  {
    id: "fuel_card_roam",
    line: "rideshare",
    kind: "external_dependency",
    label: "Roam-issued fuel card statement",
    coverage: "statement_period",
    feeds: ["fuel"],
    requiredWhen: (p) =>
      lineActive(p, "rideshare") && p.hasRoamFuelCards ? "required" : "not_applicable",
  },
  {
    id: "fuel_card_self",
    line: "rideshare",
    kind: "upload",
    label: "Own fuel card statement",
    coverage: "statement_period",
    feeds: ["fuel"],
    requiredWhen: (p) =>
      lineActive(p, "rideshare") && p.hasSelfServeJaa ? "required" : "not_applicable",
    uploadRoutes: [RECON_IMPORT_REGISTER_ROUTE, RECON_IMPORT_FUEL_COMMIT_ROUTE],
  },
  {
    id: "cash_fuel",
    line: "rideshare",
    kind: "driver_submitted",
    label: "Cash fuel / receipts",
    coverage: "daily_rows",
    feeds: ["fuel"],
    requiredWhen: (p) => (lineActive(p, "rideshare") ? "optional" : "not_applicable"),
  },
  {
    id: "rush_deliveries",
    line: "rush_delivery",
    kind: "native",
    label: "Rush deliveries",
    coverage: "daily_rows",
    feeds: ["trips_earnings", "settlement_preview"],
    requiredWhen: (p) => (lineActive(p, "rush_delivery") ? "required" : "not_applicable"),
  },
  {
    id: "cod_remittance",
    line: "rush_delivery",
    kind: "native",
    label: "COD remittance (display)",
    coverage: "none",
    feeds: ["settlement_preview"],
    requiredWhen: (p) => (lineActive(p, "rush_delivery") ? "optional" : "not_applicable"),
  },
] as const;

export const RECON_SOURCE_IDS: readonly ReconSourceId[] = RECON_SOURCES.map((s) => s.id);

export type ResolvedSourceRequirement = {
  sourceId: ReconSourceId;
  requirement: SourceRequirement;
};

export function resolveSourceRequirements(
  profile: OrgReconProfile,
  weekKey: string,
): ResolvedSourceRequirement[] {
  return RECON_SOURCES.map((def) => ({
    sourceId: def.id,
    requirement: def.requiredWhen(profile, weekKey),
  }));
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const local = new Date(y, m - 1, d, 12, 0, 0);
  local.setDate(local.getDate() + days);
  const yy = local.getFullYear();
  const mm = String(local.getMonth() + 1).padStart(2, "0");
  const dd = String(local.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function weekDayKeys(weekKey: string): string[] {
  const anchor = String(weekKey || "").slice(0, 10);
  const out: string[] = [];
  for (let i = 0; i < 7; i += 1) out.push(addDaysYmd(anchor, i));
  return out;
}

export type SourceCoverageDay =
  | "covered"
  | "covered_over_attest"
  | "zero_attested"
  | "missing"
  | "spill";

export type SourceAggregateStatus =
  | "not_applicable"
  | "missing"
  | "partial"
  | "received"
  | "attested_none"
  | "waived"
  | "waiting_external";

const COVERED_LIKE = new Set<SourceCoverageDay>([
  "covered",
  "covered_over_attest",
  "zero_attested",
]);

export function computeSourceStatusFromCoverage(
  coverage: Record<string, string>,
  requirement: SourceRequirement,
  opts?: { waived?: boolean; waitingExternal?: boolean; noActivity?: boolean },
): SourceAggregateStatus {
  if (opts?.waived) return "waived";
  // The system knows nothing can be in this file this week (Roam card with no money).
  if (opts?.noActivity) return "attested_none";
  if (opts?.waitingExternal) return "waiting_external";
  if (requirement === "not_applicable") return "not_applicable";

  const weekStatus = coverage.week;
  if (weekStatus != null && weekStatus !== "") {
    if (weekStatus === "zero_attested") return "attested_none";
    if (weekStatus === "covered" || weekStatus === "covered_over_attest") return "received";
    return requirement === "optional" ? "missing" : "missing";
  }

  const days = Object.values(coverage);
  if (days.length === 0) {
    return requirement === "optional" ? "received" : "missing";
  }

  const coveredCount = days.filter((d) => COVERED_LIKE.has(d as SourceCoverageDay)).length;
  const attestedNone = days.every((d) => d === "zero_attested");
  const allCovered = days.every((d) => COVERED_LIKE.has(d as SourceCoverageDay));
  const anyCovered = coveredCount > 0;
  const anyMissing = days.some((d) => d === "missing" || !d);

  if (attestedNone && coveredCount === days.length) return "attested_none";
  if (allCovered) return "received";
  if (requirement === "optional") {
    return anyCovered ? "received" : "missing";
  }
  if (anyMissing && anyCovered) return "partial";
  return "missing";
}

export function orgMainLine(
  profile: OrgReconProfile,
): "rideshare" | "rush_delivery" | null {
  const rideshareActive = profile.serviceLines.includes("rideshare");
  const deliveryActive =
    profile.serviceLines.includes("rush_delivery") && profile.rushDeliveryEnabled;
  if (!rideshareActive && !deliveryActive) return null;
  if (rideshareActive) return "rideshare";
  return "rush_delivery";
}

export function resolveSourceLine(
  def: ReconSourceDef,
  runMainLine: "rideshare" | "rush_delivery",
): Exclude<ManifestSourceLine, "main_line" | "org"> | "org" {
  if (def.line === "main_line") return runMainLine;
  return def.line;
}

export function sourcesForLine(
  deskLine: "rideshare" | "rush_delivery",
  runMainLine: "rideshare" | "rush_delivery",
): ReconSourceDef[] {
  return RECON_SOURCES.filter(
    (s) => resolveSourceLine(s, runMainLine) === deskLine,
  );
}

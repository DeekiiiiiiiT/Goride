/**
 * Which feature each Fleet server address belongs to (docs/plans/fleet-packages.md, section 10).
 * The first line that fits wins, so an exact address sits above its family.
 * scripts/check-plan-addresses.mjs fails when an address has no line here: a new one must be placed on purpose.
 */
export type FeatureKey =
  | "base" | "fuel" | "tolls" | "driver_pay" | "expenses" | "maintenance" | "inventory" | "bank_cards" | "statements"
  | "emailed_reports" | "gas_card_updates" | "tracking" | "rental"
  | "trip_analytics" | "driver_analytics" | "vehicle_analytics" | "split_fill" | "fuel_integrity" | "fuel_analytics" | "tag_pull"
  | "service_papers" | "find_parts" | "inspections" | "warranty_claims" | "driver_car_kit" | "driver_transfer_check" | "gps_km" | "at_the_pump";

export type PlanRule = {
  /** ":" stands for one part, a last "*" for anything below (and the address itself). */
  at: string;
  /** "always" = every company. A list = all of them. any = at least one of them. */
  needs: "always" | FeatureKey[];
  any?: boolean;
  /** These sends only look something up, so View only may use them. */
  looks?: boolean;
  /** Still open for weeks a company owes a driver for, after Driver pay is gone. */
  oldWeeks?: boolean;
};

const always = (...at: string[]): PlanRule[] => at.map((a) => ({ at: a, needs: "always" }));
const need = (needs: FeatureKey | FeatureKey[], ...at: string[]): PlanRule[] => at.map((a) => ({ at: a, needs: Array.isArray(needs) ? needs : [needs] }));
const anyOf = (needs: FeatureKey[], ...at: string[]): PlanRule[] => at.map((a) => ({ at: a, needs, any: true }));
const looks = (rules: PlanRule[]): PlanRule[] => rules.map((r) => ({ ...r, looks: true }));
const oldWeeks = (rules: PlanRule[]): PlanRule[] => rules.map((r) => ({ ...r, oldWeeks: true }));

export const PLAN_RULES: readonly PlanRule[] = [
  // Roam's own tools, other products, signing in, and machine calls: never part of a package.
  ...always("/admin/*", "/admin-check", "/admin-login", "/admin-stats", "/fleet-admin/*", "/driver-admin/*", "/enterprise-admin/*", "/enterprise/*",
    "/api-center/*", "/internal/*", "/jobs/*", "/webhooks/*", "/migrations/*", "/test/*", "/system/*", "/health", "/ready", "/ping", "/v1/*",
    "/signup", "/fleet-login", "/driver-login", "/update-password", "/update-user", "/users", "/platform-status", "/platform-feature-flags",
    "/rate-limit-stats", "/diagnostic/*", "/courier-roam-tag/*", "/courier/*", "/rush/*", "/your-plan/*",
    "/maintenance/nightly-run", "/maintenance/overdue-digest", "/maintenance/strip-uber-payment-driver-metrics", "/reports/schedules/run",
    "/recon/worker/*", "/service-papers/read/run", "/service-papers/cleanup/run", "/fuel/photo-read/run", "/fuel/station-check-release/run",
    "/fuel/period-jobs/*", "/fuel/periods/auto-close", "/rentals/file-job", "/driver-financial-periods/process-outbox",
    "/driver-financial-periods/internal-rebuild", "/maintenance-manuals/*", "/maintenance-manual-rows/*", "/maintenance-manual-spec-rows/*",
    "/maintenance-categories/*", "/catalog/*", "/vehicle-catalog-facets", "/vehicle-catalog-matches", "/vehicle-catalog-pending/*"),

  // Smaller parts, above the feature they sit in
  ...looks(need("trip_analytics", "/trips/analytics/trip", "/trips/analytics")),
  ...need("trip_analytics", "/trips/analytics/*"),
  ...need("split_fill", "/fuel/split-fill/*"),
  ...need("fuel_integrity", "/analytics/integrity-metrics"),
  ...need("tag_pull", "/toll/ttag/pull/*"),
  ...need("service_papers", "/service-papers/*"),
  ...need("find_parts", "/parts/*", "/vehicles/:/compatible-parts"),
  ...need("inspections", "/maintenance-requests", "/maintenance-inspection-findings/*", "/maintenance-inspection-templates"),
  ...need("warranty_claims", "/part-warranty-claims/*", "/maintenance-work-order-lines/:/warranty", "/maintenance-work-order-lines/:/warranty-claim"),
  ...need("driver_car_kit", "/inventory/driver/*"),
  ...need("driver_transfer_check", "/bank-cards/statements/:/driver-results", "/bank-cards/lines/:/driver-options", "/bank-cards/lines/:/driver-payout",
    "/bank-cards/lines/:/driver-return", "/bank-cards/lines/:/driver-sent-back", "/bank-cards/lines/:/driver-transfer"),
  ...need("gps_km", "/telematics/days"),
  ...looks(need("at_the_pump", "/telematics/pump-check/*")),

  // Extras
  ...need("gas_card_updates", "/jaa-auto/*", "/jaa-pull/*"),
  ...need("rental", "/rentals/*"),
  ...need(["bank_cards", "rental"], "/bank-cards/lines/:/rental-money", "/bank-cards/lines/:/rental-options"),
  ...need("tracking", "/telematics/*"),
  ...need("emailed_reports", "/reports/schedules/*"),

  // Fuel
  ...need("fuel", "/fuel/*", "/fuel-entries/*", "/fuel-cards/*", "/fuel-audit/*", "/fuel-reconciliation/*", "/fuel-disputes/*", "/fuel-pnl-offset-backfill/*",
    "/cycles/*", "/finalized-reports/*", "/scenarios/*", "/mileage-adjustments/*", "/stations/*", "/parent-companies", "/unverified-vendors/*", "/anchors/*",
    "/migrate-legacy-vendors", "/ai/process-fuel-receipt", "/vehicles/:/tank-status", "/fleet/efficiency-baseline", "/transactions/:/lock",
    "/jaa/*", "/jaa-import/*", "/jaa-csv-imports/*", "/jaa-programs/*", "/jaa-unmatched/*", "/jaa-statements/*", "/jaa-fleet-balances", "/jaa-card-fees",
    "/jaa-fees/*", "/fleet-fuel-topups/*"),

  // Tolls
  ...need("tolls", "/toll/*", "/toll-tags/*", "/toll-plazas/*", "/toll-info/*", "/claims/*"),

  // Driver pay
  ...oldWeeks(need("driver_pay", "/settlements/pay", "/settlements/verify", "/settlements/:/approve", "/settlements/week-close", "/settlements/week-close/prepare",
    "/settlements/week-close/sync", "/settlements/week-close/retry-freeze")),
  // A week is also where tolls and fuel are matched, so either one opens it. Sealing the earnings and the approvals belong to pay.
  ...need("driver_pay", "/recon/runs/:/:/seal-earnings", "/recon/approvals/*"),
  ...anyOf(["driver_pay", "tolls", "fuel"], "/recon/*"),
  ...need("driver_pay", "/settlements/*", "/driver-financial-periods/*", "/driver-payments/*", "/driver-payment-notices/*", "/driver-pay-info/*",
    "/driver-bank-account", "/drivers/:/bank-account/*", "/driver-balances", "/earnings-policies/*", "/fleet-bank-confirms/*", "/fleet-bank-statements/*"),

  // Expenses, Bank & Cards, Statements
  ...need("statements", "/business-finance/statements/*"),
  ...need("bank_cards", "/bank-cards/*"),
  ...need("expenses", "/expense-hub/*", "/fixed-expenses/*", "/budgets/*"),
  ...anyOf(["fuel", "tolls", "expenses", "maintenance"], "/expenses/*", "/scan-receipt"),
  ...anyOf(["expenses", "maintenance", "inventory"], "/parse-invoice"),

  // Maintenance. Odometer readings are Base: every company keeps its km right.
  ...always("/maintenance/odometer/*", "/maintenance/odometer-history/*"),
  ...need("maintenance", "/maintenance/*", "/maintenance-driver-car", "/maintenance-due/*", "/maintenance-fleet-summary", "/maintenance-found-work/*",
    "/maintenance-last-fitted/*", "/maintenance-log-number/*", "/maintenance-logs/*", "/maintenance-outstanding/*", "/maintenance-package-checklist/*",
    "/maintenance-planned-jobs", "/maintenance-schedule/*", "/maintenance-service-ledger/*", "/maintenance-work-order-lines/*", "/maintenance-work-orders/*",
    "/maintenance-alerts", "/maintenance-vehicles/*", "/maintenance-driver-notifications/*", "/maintenance-integrity-report", "/maintenance-job-runs/*",
    "/maintenance-kpi-monthly", "/vehicles/:/maintenance/*", "/service-work-orders/*", "/driver-money-owed/*", "/org-part-stock", "/part-cores",
    "/part-fit-feedback", "/part-quotes", "/part-repeat-alerts/*", "/parts-sourcing-requests"),

  // Inventory
  ...need("inventory", "/inventory/*", "/equipment/*", "/fleet/equipment/*"),

  // Base: looking things up by sending a filter
  ...looks(always("/trips/search", "/trips/stats", "/trips/export", "/trips/last-day-with-trips", "/trips/pay-week-status", "/ledger/search", "/ledger/stats",
    "/ledger/export")),
  ...always("/ai-allowance/*", "/ai/*", "/analyze-fleet", "/audit/*", "/audit-config", "/backfill-org-ids", "/batches/*", "/bulk-delete-execute", "/bulk-delete-preview",
    "/business-finance/*", "/check-ins/*", "/driver-metrics", "/driver-roam-tag/*", "/driver-work-review/*", "/driver/*", "/drivers/*", "/financials",
    "/fleet-owner/*", "/fleet-tag/*", "/fleet-timezone", "/fleet/*", "/geo/*", "/ledger/*", "/map-match", "/maps-config", "/maps-config-rides",
    "/odometer-history/*", "/odometer/*", "/org-billing/*", "/org/*", "/organization-settings", "/parse-document", "/payment-ledger-lines/*", "/performance-report",
    "/places/*", "/preview-reset", "/process-migration-transaction", "/reports/*", "/reset-by-date", "/safety/*", "/scan-odometer", "/settings/*", "/sync/*",
    "/team/*", "/templates", "/transactions/*", "/trips/*", "/uber/*", "/upload", "/vehicle-metrics", "/vehicles/*", "/workforce/*"),
];

function fits(rule: string, path: string): boolean {
  const want = rule.split("/");
  const got = path.split("/");
  const rest = want[want.length - 1] === "*";
  if (rest) want.pop();
  if (rest ? got.length < want.length : got.length !== want.length) return false;
  return want.every((part, i) => part === ":" || part === got[i]);
}

/** The line for an address ("/fuel-entries/123"), or null when it has none. */
export function planRuleFor(path: string): PlanRule | null {
  return PLAN_RULES.find((r) => fits(r.at, path)) ?? null;
}

/** Records of several features share one address: the kind of record decides. null = no feature of its own. */
export function featureOfRecord(path: string, body: unknown): FeatureKey | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (path === "/transactions") {
    const tx = (b.transaction && typeof b.transaction === "object" ? b.transaction : b) as Record<string, unknown>;
    const category = String(tx.category ?? "").toLowerCase();
    if (category.startsWith("fuel")) return "fuel";
    if (category.startsWith("toll")) return "tolls";
    if (/^(maintenance|service|repair)/.test(category)) return "maintenance";
  }
  return null;
}

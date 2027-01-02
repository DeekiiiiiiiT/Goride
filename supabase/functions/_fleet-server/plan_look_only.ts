/**
 * Look only (docs/plans/fleet-packages-by-line.md, rules 22 to 26): a company that didn't pick a package, or stopped its plan.
 * They see and export everything and change nothing. What still opens is written down here, twice:
 *   OPEN   what never changes the fleet's records, or is how they come back
 *   WEEKS  the work on weeks that began before, which passes only for those weeks (the database says which)
 * An address on neither list is refused, a new one too.
 */
const at = (path: string) => new RegExp(`^${path.replace(/\/\*$/, "(/.*)?").replace(/:\w*/g, "[^/]+")}$`);

// Roam's own tools, other products and machine calls are not the company's doing.
const ROAM = ["/admin/*", "/admin-check", "/admin-login", "/admin-stats", "/fleet-admin/*", "/driver-admin/*", "/enterprise-admin/*", "/enterprise/*", "/api-center/*",
  "/internal/*", "/jobs/*", "/webhooks/*", "/migrations/*", "/test/*", "/system/*", "/health", "/ready", "/ping", "/v1/*", "/rate-limit-stats", "/diagnostic/*",
  "/courier-roam-tag/*", "/courier/*", "/rush/*", "/maintenance/nightly-run", "/maintenance/overdue-digest", "/maintenance/strip-uber-payment-driver-metrics",
  "/reports/schedules/run", "/recon/worker/*", "/service-papers/read/run", "/service-papers/cleanup/run", "/fuel/photo-read/run", "/fuel/station-check-release/run",
  "/fuel/period-jobs/*", "/fuel/periods/auto-close", "/rentals/file-job", "/driver-financial-periods/process-outbox", "/driver-financial-periods/internal-rebuild",
  "/driver-work-review/run", "/uber/webhook", "/maintenance-manuals/*", "/maintenance-manual-rows/*", "/maintenance-manual-spec-rows/*", "/maintenance-categories/*", "/catalog/*"];
const THEIRS = [
  // Signing in and out, their own password, and the plan page with picking, stopping and Contact sales
  "/signup", "/fleet-login", "/driver-login", "/update-password", "/your-plan/*",
  // Looking something up by sending a filter, and exports
  "/trips/search", "/trips/stats", "/trips/export", "/trips/last-day-with-trips", "/trips/pay-week-status", "/trips/road-km", "/trips/analytics", "/trips/analytics/trip",
  "/ledger/search", "/ledger/stats", "/ledger/export", "/geo/geocode", "/geo/reverse-geocode", "/map-match", "/telematics/pump-check/*",
  "/bulk-delete-preview", "/preview-reset", "/batches/:id/delete-preview", "/expense-hub/rules/preview", "/inventory/issue/preview", "/jaa-import/preview", "/toll-info/impact-preview",
  // "I saw this": only a mark for the person
  "/driver-pay-info/seen", "/inventory/driver/reports/seen", "/ai-allowance/notice-seen", "/parts/notices/read",
  // A driver's own account, and their phone. A photo is stored before the work it belongs to, and changes nothing by itself.
  "/driver/workforce/leave", "/driver-roam-tag/*", "/workforce/invites/:id/decline", "/fuel/phone-outbox", "/upload",
  // The browser sends toll work straight to the database, so the database asks about the week itself (fleet.toll_door)
  "/toll/v2/commands/:intent", "/toll/v2/import", "/toll/v2/driver/disputes/:id/sent",
];
const OPEN = [...ROAM, ...THEIRS].map(at);
export const openWhileLooking = (method: string, path: string): boolean =>
  ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) || OPEN.some((r) => r.test(path));

type Rec = Record<string, unknown>;
export type Named = { days: string[]; records: { kind: string; id: string; maybe?: boolean }[] };
type Line = {
  /** ":week" is a week, ":record" the record of `record`. */
  at: string; record?: string;
  /** Names of fields that hold a day or a list of days. */
  days?: readonly string[];
  /** Fields that hold one or more record numbers, and what kind they are. */
  ids?: Record<string, string>;
  /** The request is a list, or holds lists: each item has to name a day. */
  each?: readonly string[];
  /** The saved record itself: its number may be a new one. */
  saves?: string;
  only?: (body: Rec) => boolean;
};
const WEEK = ["week", "weekKey", "weekAnchor", "weekStart", "weekStarts", "weeks", "periodAnchor", "periodStart", "periodEnd", "fromWeek", "toWeek"] as const;
const DAY = ["date", "timestamp"] as const;
const fuelOrToll = (b: Rec) => /^(fuel|toll)/i.test(String((b.transaction as Rec | undefined ?? b).category ?? ""));

const WEEKS: readonly (readonly [string, Line])[] = [
  // Pay, and closing the week
  ["POST", { at: "/settlements/collect", days: WEEK }], ["POST", { at: "/settlements/settle-from-balance", days: WEEK }], ["POST", { at: "/settlements/pay", days: WEEK }], ["POST", { at: "/settlements/write-off", days: WEEK }],
  ["POST", { at: "/settlements/reverse", ids: { movementId: "pay", sourceTransactionId: "pay_source" } }], ["POST", { at: "/settlements/verify", ids: { movementId: "pay", sourceTransactionId: "pay_source" } }],
  ["POST", { at: "/settlements/runs", each: ["rows"], days: WEEK }], ["POST", { at: "/settlements/:record/approve", record: "pay" }],
  ["POST", { at: "/settlements/week-close/restatements", ids: { statementId: "statement" } }], ["POST", { at: "/settlements/week-close/*", days: WEEK }],
  ["POST", { at: "/driver-financial-periods/rebuild", days: WEEK }], ["POST", { at: "/driver-financial-periods/force-release", days: WEEK }],
  ["POST", { at: "/driver-payments/:record/:what", record: "driver_payment", days: WEEK }], ["POST", { at: "/driver-payment-notices/:record/:what", record: "payment_notice", days: WEEK }], ["POST", { at: "/driver-pay-info/sent", days: WEEK }],
  // Reconciliation
  ["POST", { at: "/recon/runs/:line/:week/*", days: WEEK }], ["POST", { at: "/recon/approvals", days: WEEK }], ["POST", { at: "/recon/approvals/:record/:what", record: "approval" }],
  ["POST", { at: "/recon/imports", days: WEEK }], ["POST", { at: "/recon/imports/:record/:what", record: "import" }],
  // The platform's own statement for the week
  ["POST", { at: "/batches", days: ["periodStart", "periodEnd", "dataPeriodStart", "dataPeriodEnd"], saves: "batch" }], ["PATCH", { at: "/batches/:record", record: "batch", days: ["periodStart", "periodEnd", "dataPeriodStart", "dataPeriodEnd"] }], ["DELETE", { at: "/batches/:record", record: "batch" }],
  ["POST", { at: "/trips", each: [""], days: DAY, saves: "trip" }], ["DELETE", { at: "/trips/:record", record: "trip" }],
  ["POST", { at: "/driver-metrics", each: [""], days: ["periodStart", "periodEnd"] }], ["POST", { at: "/vehicle-metrics", each: [""], days: ["periodStart", "periodEnd"] }],
  ["POST", { at: "/ledger/canonical-events/append", each: ["events"], days: DAY }], ["POST", { at: "/payment-ledger-lines/import", each: ["lines"], days: ["reportingDay", "reportingAt"] }],
  // Fuel
  ["POST", { at: "/fuel/periods/ensure", days: WEEK }], ["POST", { at: "/fuel/periods/recompute", days: WEEK }], ["POST", { at: "/fuel/periods/:record/*", record: "fuel_week" }], ["PATCH", { at: "/fuel/periods/:record/step", record: "fuel_week" }],
  ["POST", { at: "/fuel-entries", days: DAY, saves: "fuel_entry" }], ["DELETE", { at: "/fuel-entries/:record", record: "fuel_entry" }], ["POST", { at: "/finalized-reports", each: [""], days: ["weekStart"] }],
  ["POST", { at: "/fuel/fill/:record/numbers", record: "money" }], ["POST", { at: "/fuel/driver-fill/:record/numbers", record: "money" }], ["POST", { at: "/fuel/split-fill", days: ["cashTransaction.date", "cardFuelEntry.date"] }], ["POST", { at: "/fuel/split-fill/:record/resolve", record: "split" }],
  ["POST", { at: "/fuel/flags/disposition", ids: { entryId: "fuel_entry" } }], ["POST", { at: "/fuel/flags/disposition/reopen", ids: { entryId: "fuel_entry" } }], ["POST", { at: "/fuel/owed-to-owner/repaid", ids: { entryIds: "fuel_entry" } }],
  ["POST", { at: "/mileage-adjustments", days: DAY }], ["POST", { at: "/expenses/approve", ids: { id: "money" } }], ["POST", { at: "/expenses/reject", ids: { id: "money" } }],
  ["POST", { at: "/transactions", days: ["date", "transaction.date"], saves: "money", only: fuelOrToll }], ["PATCH", { at: "/transactions/:record/lock", record: "money" }], ["DELETE", { at: "/transactions/:record", record: "money" }],
  // Driver work that was kept for one of those weeks
  ["POST", { at: "/driver-work-review/:record/:what", record: "kept_work", days: WEEK }],
];
const LINES = WEEKS.map(([method, line]) => ({ method, line, fits: new RegExp(`^${line.at.replace(/\/\*$/, "(?:/.*)?").replace(/:record/, "(?<record>[^/]+)").replace(/:week/, "(?<week>[^/]+)").replace(/:\w+/g, "[^/]+")}$`) }));

const field = (r: Rec, name: string): unknown => name.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Rec)[k] : undefined), r);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x) => typeof x === "string" || typeof x === "number").map(String).filter(Boolean);

/** The days and records a change is about, or null when this address is never part of finishing a week, or an item names no day. */
export function weeksNamed(method: string, path: string, body: unknown): Named | null {
  for (const { method: m, line, fits } of LINES) {
    const hit = m === method.toUpperCase() ? fits.exec(path) : null;
    if (!hit) continue;
    const named: Named = { days: [], records: [] };
    if (hit.groups?.week) named.days.push(decodeURIComponent(hit.groups.week));
    if (line.record) named.records.push({ kind: line.record, id: decodeURIComponent(hit.groups?.record ?? "") });
    const top = body && typeof body === "object" && !Array.isArray(body) ? body as Rec : {};
    const items: unknown[] = line.each ? line.each.flatMap((k) => { const v = k ? top[k] : body; return Array.isArray(v) ? v : []; }) : [top];
    if (line.each && !items.length) return null;
    for (const item of items) {
      if (!item || typeof item !== "object" || (line.only && !line.only(item as Rec))) return null;
      const r = item as Rec;
      const days = (line.days ?? []).flatMap((k) => texts(field(r, k)));
      if (!days.length && (line.each || line.saves) && !(line.at.includes(":record"))) return null;
      named.days.push(...days);
      if (line.saves) for (const id of texts(r.id ?? (r.transaction as Rec | undefined)?.id)) named.records.push({ kind: line.saves, id, maybe: true });
      for (const [k, kind] of Object.entries(line.ids ?? {})) for (const id of texts(r[k])) named.records.push({ kind, id });
    }
    // A big upload names the same days again and again.
    return { days: [...new Set(named.days)], records: named.records };
  }
  return null;
}

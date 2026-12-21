/**
 * Clean phone fills approve themselves (owner, 4 Dec 2026).
 *
 * After the photo reader has read a cash fill from the driver's phone, it is approved without
 * the Review Queue when every check below passes. Anything that fails one check stays in the
 * Review Queue exactly as before, with the failed checks written on the fill
 * (metadata.autoApproveCheck) so the owner can see why it waited.
 *
 * Checks:
 *  1. Total and litres were both read from the pump photo (nothing typed).
 *  2. The odometer was read from its photo.
 *  3. The driver was at a verified station and did not say they had left it.
 *  4. The price per litre is within PRICE_BAND of this car's usual price (median of its recent
 *     fills; at least MIN_PRICE_HISTORY of them).
 *  5. The odometer is higher than the car's last fill, by no more than MAX_KM_SINCE_LAST.
 *  6. The litres fit in the tank (when the tank size is known).
 *  7. Plain cash fill: not a gas card or split fill, not held, not refused, still Pending.
 *
 * Approval itself does exactly what the Review Queue's Approve does (one claim, station link,
 * fuel log via ensureFuelEntryForApprovedTx, Approved, evidence clock), with no money posted:
 * fuel money still posts only at Finalize.
 */
import { approveRefusal } from "./fuel_review_guards.ts";
import { resolveDriverClaimStation, type VerifiedClaimStation } from "./fuel_driver_claim_station.ts";
import { NOT_A_STATION_PROBLEM, STATION_PROBLEM, type StationDecision } from "./fuel_station_check.ts";

type Rec = Record<string, unknown>;

export const PRICE_BAND = 0.10;
export const MIN_PRICE_HISTORY = 3;
export const MAX_KM_SINCE_LAST = 1000;
export const HISTORY_DAYS = 45;
export const AUTO_APPROVAL_REASON = "Auto-approved — passed every check";

export interface RecentFill {
  date: string;
  amount: number | null;
  liters: number | null;
  odometer: number | null;
}

export interface CleanCheckContext {
  stationVerified: boolean;
  recentFills: RecentFill[];
  tankCapacity: number | null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

function meta(tx: Rec): Rec {
  const m = tx.metadata;
  return m && typeof m === "object" ? (m as Rec) : {};
}

/** Same JSON whatever the key order (the store hands keys back in its own order). */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Rec;
    return `{${
      Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
        .join(",")
    }}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** The fill as checked, minus the claim stamp — used to spot an edit made while the checks ran. */
function fillShape(tx: Rec): string {
  const { reviewClaim: _claim, ...rest } = tx;
  return stableJson(rest);
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const on = (v: unknown) => v === true || v === "true";

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The fill's own numbers that the checks need, or null when it is not a phone cash fill. */
export function isAutoApproveCandidate(tx: Rec): boolean {
  const m = meta(tx);
  const cat = str(tx.category);
  if (cat !== "Fuel" && cat !== "Fuel Reimbursement") return false;
  if (str(tx.type) !== "Expense") return false;
  if (!str(m.captureId)) return false;
  return str(m.photoReadStatus) === "read" && str(m.decisionReason) === "PHOTO_READ_REVIEW";
}

const km = (n: number) => `${n.toLocaleString("en-US")} km`;

/**
 * Price check right after the pump photo is read (owner, 12 Dec 2026: J$300 read for a J$3,000
 * fill — J$20.99 a litre — sailed through as "Read clearly").
 * Compared with the car's usual price (median of its recent fills, at least MIN_PRICE_HISTORY)
 * when there is one, else with a fixed Jamaica range. Wider than the auto-approve PRICE_BAND:
 * this one only catches misreads (a lost digit or decimal point), not normal price moves.
 */
export const PRICE_LOOK_BAND = 0.25;
export const PRICE_RANGE_MIN = 150;
export const PRICE_RANGE_MAX = 300;

const jmd = (n: number) => `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The car's usual price per litre, or null with fewer than MIN_PRICE_HISTORY fills to go on. */
export function usualPricePerLitre(recentFills: RecentFill[]): number | null {
  const prices = recentFills
    .map((f) => (pos(f.amount) != null && pos(f.liters) != null ? Number(f.amount) / Number(f.liters) : null))
    .filter((p): p is number => p != null);
  return prices.length >= MIN_PRICE_HISTORY ? median(prices) : null;
}

/** Plain reason when total ÷ litres doesn't look like a real fuel price; null when it does. Pure. */
export function priceOutOfLine(amount: number | null, liters: number | null, recentFills: RecentFill[]): string | null {
  const a = pos(amount);
  const l = pos(liters);
  if (a == null || l == null) return null;
  const ppl = a / l;
  const usual = usualPricePerLitre(recentFills);
  if (usual != null) {
    if (Math.abs(ppl - usual) <= usual * PRICE_LOOK_BAND) return null;
    return `${jmd(ppl)} a litre — this car usually pays ${jmd(usual)}. Check the total and litres on the pump photo.`;
  }
  if (ppl >= PRICE_RANGE_MIN && ppl <= PRICE_RANGE_MAX) return null;
  return `${jmd(ppl)} a litre — fuel is usually ${jmd(PRICE_RANGE_MIN)} to ${jmd(PRICE_RANGE_MAX)}. Check the total and litres on the pump photo.`;
}

/**
 * Check 5 on its own: the fill's odometer against the car's highest earlier reading.
 * `problem` (check wording) and `reason` (shown to the owner) are set only when it is out of line.
 */
export function odometerOutOfLine(
  tx: Rec,
  recentFills: RecentFill[],
): { last: number | null; problem: string | null; reason: string | null } {
  const odo = pos(tx.odometer);
  const date = str(tx.date).slice(0, 10);
  const earlier = recentFills
    .filter((f) => str(f.date).slice(0, 10) <= date)
    .map((f) => pos(f.odometer))
    .filter((n): n is number => n != null);
  if (odo == null || !earlier.length) return { last: null, problem: null, reason: null };
  const last = Math.max(...earlier);
  if (odo <= last) {
    return {
      last,
      problem: `Odometer ${odo} is not above the last fill (${last})`,
      reason: `Odometer ${km(odo)} is not above the last fill (${km(last)}) — check the photo`,
    };
  }
  if (odo - last > MAX_KM_SINCE_LAST) {
    return {
      last,
      problem: `${odo - last} km since the last fill is too many`,
      reason: `Odometer ${km(odo)} is ${km(odo - last)} past the last fill (${km(last)}) — check the photo`,
    };
  }
  return { last, problem: null, reason: null };
}

/** The metadata keys the odometer check reads (Fleet FuelNeedsLookPanel). */
export function odometerCheckMeta(reason: string, lastFillOdometer: number | null): Rec {
  return {
    needsLogReview: true,
    odometerOutOfLine: true,
    odometerLastFill: lastFillOdometer ?? undefined,
    decisionReason: "REVIEW_ODO",
    logReviewReason: reason,
  };
}

/** Plain-language reasons the fill is not clean. Empty list = clean. Pure. */
export function cleanFillProblems(tx: Rec, ctx: CleanCheckContext): string[] {
  const problems: string[] = [];
  const m = meta(tx);

  // 7. plain cash fill, still waiting
  if (!isAutoApproveCandidate(tx)) problems.push("Not a photo-read phone fill");
  const pay = str(m.paymentSource).toLowerCase();
  if (pay !== "rideshare_cash" && pay !== "driver_cash") problems.push("Not a cash fill");
  if (str(m.fillGroupId) || on(m.awaitingCashStatement)) problems.push("Part of a split fill");
  if (on(m.stationGateHold)) problems.push("Held for station check");
  if (str(m.refusedCode)) problems.push("Refused fill kept for review");
  if (approveRefusal(tx as never)) problems.push("Not ready to approve");

  // 1. total and litres from the pump photo
  const read = Array.isArray(m.readFromPhoto) ? (m.readFromPhoto as unknown[]).map(str) : [];
  if (!read.includes("amount") || !read.includes("liters")) problems.push("Total or litres not read from the photo");
  const amount = pos(Math.abs(Number(tx.amount)));
  const liters = pos(m.fuelVolume) ?? pos(tx.quantity);
  if (amount == null || liters == null) problems.push("Missing total or litres");

  // 2. odometer read from its photo
  const odo = pos(tx.odometer);
  const odoMethod = str(m.odometerMethod);
  if (odo == null || (odoMethod !== "ai_verified" && odoMethod !== "photo_read") || on(m.needsLogReview)) {
    problems.push("Odometer not read from its photo");
  }

  // 3. verified station
  if (!ctx.stationVerified) problems.push("Not at a verified station");

  // 4. price per litre in line with the car's usual price
  const prices = ctx.recentFills
    .map((f) => (pos(f.amount) != null && pos(f.liters) != null ? Number(f.amount) / Number(f.liters) : null))
    .filter((p): p is number => p != null);
  if (amount != null && liters != null) {
    if (prices.length < MIN_PRICE_HISTORY) {
      problems.push("Not enough earlier fills to compare the price");
    } else {
      const usual = median(prices);
      const ppl = amount / liters;
      if (Math.abs(ppl - usual) > usual * PRICE_BAND) {
        problems.push(`Price J$${ppl.toFixed(2)}/L is far from the usual J$${usual.toFixed(2)}/L`);
      }
    }
  }

  // 5. odometer goes up a normal amount since the last fill
  if (odo != null) {
    const odoCheck = odometerOutOfLine(tx, ctx.recentFills);
    if (odoCheck.last == null) problems.push("No earlier odometer to compare");
    else if (odoCheck.problem) problems.push(odoCheck.problem);
  }

  // 6. litres fit in the tank
  if (liters != null && ctx.tankCapacity != null && ctx.tankCapacity > 0 && liters > ctx.tankCapacity * 1.1) {
    problems.push(`${liters} L is more than the tank holds`);
  }

  return [...new Set(problems)];
}

export interface AutoApproveDeps {
  getStation: (stationId: string) => Promise<Rec | null | undefined>;
  loadRecentFills: (orgId: string, vehicleId: string, fromDate: string, toDate: string) => Promise<RecentFill[]>;
  tankCapacity: (vehicleId: string) => Promise<number | null>;
  claim: (id: string) => Promise<string | null>;
  stillHolds: (id: string, token: string) => Promise<boolean>;
  release: (id: string, token: string) => Promise<void>;
  /**
   * The Review Queue's own approve steps from the station link on.
   * "blocked" = can't post (no car / no station link); "lost" = someone else decided it first.
   */
  approve: (tx: Rec, station?: VerifiedClaimStation | null, method?: string) => Promise<"approved" | "blocked" | "lost">;
  /**
   * Dominion Fuel revamp S1: Roam decides the station (fuel_station_check.ts). When given, a fill
   * whose station is not verified is held for a Station check instead of waiting in the queue.
   */
  decideStation?: (tx: Rec) => Promise<StationDecision>;
  /** Opens or joins the Station check; returns the hold metadata to save on the fill. */
  holdForCheck?: (tx: Rec, d: Extract<StationDecision, { kind: "hold" }>, nowIso: string) => Promise<Rec>;
  load: (id: string) => Promise<Rec | null>;
  save: (tx: Rec) => Promise<void>;
  now: () => Date;
}

export type AutoApproveOutcome = "approved" | "kept" | "skipped";

export function minusDays(ymd: string, days: number): string {
  const t = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(t)) return ymd;
  return new Date(t - days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Check a just-read fill and approve it when clean. Never throws for a check failure:
 * the fill then stays Pending in the Review Queue with the reasons on it.
 */
export async function tryAutoApproveCleanFill(fill: Rec, deps: AutoApproveDeps): Promise<AutoApproveOutcome> {
  if (!isAutoApproveCandidate(fill)) return "skipped";
  const id = str(fill.id);
  const orgId = str(fill.organizationId);
  const vehicleId = str(fill.vehicleId);
  const nowIso = deps.now().toISOString();

  const decision: StationDecision = deps.decideStation
    ? await deps.decideStation(fill)
    : await resolveDriverClaimStation(fill, { getStation: deps.getStation, organizationId: orgId || null }).then(
      (claim): StationDecision =>
        claim.station
          ? { kind: "verified", station: claim.station, method: "driver_gps_claim" }
          : { kind: "hold", why: "no_station", placeId: null, lat: null, lng: null, accuracyM: null },
    );
  const station = decision.kind === "verified" ? decision.station : null;
  const date = str(fill.date).slice(0, 10) || nowIso.slice(0, 10);
  const recentFills = vehicleId && orgId
    ? await deps.loadRecentFills(orgId, vehicleId, minusDays(date, HISTORY_DAYS), date)
    : [];
  const tankCapacity = vehicleId ? await deps.tankCapacity(vehicleId) : null;
  const problems = cleanFillProblems(fill, { stationVerified: !!station, recentFills, tankCapacity }).map((p) =>
    p === "Not at a verified station" && deps.decideStation
      ? decision.kind === "not_a_station" ? NOT_A_STATION_PROBLEM : STATION_PROBLEM
      : p
  );
  if (!vehicleId) problems.push("No car on the fill");
  // A photo reading lower than the last fill (or far past it) is a misread: send it to the
  // odometer check, where the owner types the right reading, instead of "Ready to approve".
  const odoFlag = odometerOutOfLine(fill, recentFills);

  /** Write why it waited — only onto the stored fill, and only while it is still undecided. */
  const keep = async (reasons: string[], extra: Rec = {}) => {
    const current = await deps.load(id);
    if (!current || str(current.status).toLowerCase() !== "pending" || current.reviewClaim) return "skipped" as const;
    const sameReading = pos(current.odometer) === pos(fill.odometer);
    await deps.save({
      ...current,
      metadata: {
        ...meta(current),
        autoApproveCheck: { at: nowIso, passed: false, problems: reasons },
        ...(odoFlag.reason && sameReading ? odometerCheckMeta(odoFlag.reason, odoFlag.last) : {}),
        ...extra,
      },
    });
    return "kept" as const;
  };
  // Rule 1: the station is Roam's to check. Hold the fill (no Approve) and put it in a Station check.
  if (decision.kind === "hold" && deps.decideStation && deps.holdForCheck) {
    return keep(problems, await deps.holdForCheck(fill, decision, nowIso));
  }
  if (problems.length) return keep(problems);

  const token = await deps.claim(id);
  if (!token) return "skipped"; // someone is deciding it by hand right now
  let result: "approved" | "blocked" | "lost";
  try {
    // The claim is taken on the fill as stored now. If it changed after it was checked (driver
    // re-sent it, someone edited it), approving the checked copy would overwrite that change:
    // leave it Pending for a person instead.
    const current = await deps.load(id);
    if (!current || fillShape(current) !== fillShape(fill)) {
      await deps.release(id, token);
      return "skipped";
    }
    const tx: Rec = { ...current };
    delete tx.reviewClaim;
    tx.metadata = { ...meta(fill), autoApproveCheck: { at: nowIso, passed: true, problems: [] } };
    result = await deps.approve(tx, station, decision.kind === "verified" ? decision.method : undefined);
  } catch (e) {
    await deps.release(id, token);
    throw e;
  }
  if (result === "approved") return "approved";
  if (result === "lost") return "skipped";
  await deps.release(id, token);
  return keep(["Could not post the fill (no car or station linked)"]);
}

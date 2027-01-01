/**
 * Build canonical ledger_event payloads for runtime writes (trips, fuel, toll).
 * Import/CSV flows use buildCanonicalImportEvents + append separately.
 */
import type { Context } from "npm:hono@4.3.11";
import {
  appendCanonicalLedgerEvents,
  canonicalEventExistsByIdemKey,
  replaceCanonicalLedgerForSources,
  type ReplaceCanonicalLedgerResult,
} from "./ledger_canonical.ts";
import type { FixedExpenseConfig } from "../../../packages/types/src/expenses.ts";
import {
  buildFixedExpenseOccurrences,
} from "../../../packages/finance-core/src/fixedExpenseOccurrences.ts";
import { classifyPostedBusinessTransaction } from "../../../packages/finance-core/src/businessTransactionAccounting.ts";
import {
  buildCanonicalMaintenanceEvent,
  type MaintenanceLedgerRecordInput,
} from "../../../packages/finance-core/src/canonicalMaintenanceLedger.ts";
import { normalizeFuelPaymentSourceEnum } from "./fuel_payment_source.ts";
import { isDeclinedOrFeeRow } from "./fuel_jaa_ledger.ts";
import { isKnownPlatform } from "../../../packages/finance-core/src/normalizePlatform.ts";

export { buildCanonicalMaintenanceEvent, isMaintenanceLedgerEligible } from "../../../packages/finance-core/src/canonicalMaintenanceLedger.ts";
export type { MaintenanceLedgerRecordInput } from "../../../packages/finance-core/src/canonicalMaintenanceLedger.ts";

function isCompletedTripStatus(status: unknown): boolean {
  const s = String(status ?? "").trim().toLowerCase();
  if (!s) return false;
  if (s.includes("cancel") || s.includes("fail")) return false;
  return s.includes("complet") || s === "complete";
}

function isUberPlatform(platform: unknown): boolean {
  const p = String(platform ?? "").trim().toLowerCase();
  return p === "uber" || p.startsWith("uber ");
}

function coerceAmount(amount: unknown): number {
  const n = Number(amount);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Ledger cash: only when the trip explicitly collected physical cash.
 * Do not treat every Roam/InDrive trip as cash — card trips must not inflate the wallet.
 */
function detectTripFarePaymentMethod(trip: Record<string, unknown>): "Cash" | "Card" | undefined {
  const pmRaw = String(trip.paymentMethod ?? "").trim().toLowerCase();
  if (pmRaw === "cash") return "Cash";
  if (pmRaw === "card" || pmRaw.includes("digital") || pmRaw.includes("braintree")) return "Card";

  const rawCash = Math.abs(coerceAmount(trip.cashCollected));
  if (rawCash > 0) return "Cash";

  const platformLc = String(trip.platform ?? "").trim().toLowerCase();
  if (platformLc === "cash" || platformLc === "private") return "Cash";

  return undefined;
}

/** Physical cash for ledger metadata; present cashCollected (incl. 0) is authoritative (R-5). */
function computeTripFareCashCollected(
  trip: Record<string, unknown>,
  fareGross: number,
  netAmount: number,
): number {
  const serviceLine = String(trip.serviceLine ?? trip.service_line ?? "").toLowerCase();
  if (serviceLine === "rush_delivery") return 0;

  // Present including 0 — never invent from fare (align with getTripPhysicalCashCollected).
  if (
    trip.cashCollected != null &&
    trip.cashCollected !== "" &&
    Number.isFinite(Number(trip.cashCollected))
  ) {
    const raw = Math.abs(Number(trip.cashCollected));
    return raw > 0.005 ? raw : 0;
  }

  const pmRaw = String(trip.paymentMethod ?? "").trim().toLowerCase();
  if (pmRaw === "cash") return Math.abs(fareGross > 0 ? fareGross : netAmount);
  const platformLc = String(trip.platform ?? "").trim().toLowerCase();
  if (platformLc === "cash" || platformLc === "private") {
    return Math.abs(fareGross > 0 ? fareGross : netAmount);
  }
  return 0;
}

/** Same money eligibility as tripHasMoneyForLedgerProjection in index.tsx */
export function tripHasMoneyForLedgerProjection(trip: Record<string, unknown>): boolean {
  if (!isCompletedTripStatus(trip?.status)) return false;
  const amt = coerceAmount(trip?.amount);
  const hasTripAmount = amt > 0;
  if (!isUberPlatform(trip?.platform)) return hasTripAmount;
  const uberGrossForLedger =
    coerceAmount(trip?.uberFareComponents) +
    coerceAmount(trip?.uberTips) +
    coerceAmount(trip?.uberPriorPeriodAdjustment);
  return hasTripAmount || uberGrossForLedger > 0;
}

/**
 * Per-trip fare/tip events for all platforms; Uber promotions are import_batch (payments_driver), not per trip.
 * Creates fare_earning, tip (Uber if tips > 0). Uber promotions: see buildCanonicalImportEvents.
 * For Uber: uberFareComponents, uberTips; InDrive: indrive net/fee handling.
 */
/** InDrive trip whose fee came off the driver's BONUS balance (logged with "Paid by bonus"). */
export function isIndriveBonusPaidTrip(trip: Record<string, unknown>): boolean {
  return String(trip.indriveFeePaidFrom || "").toLowerCase() === "bonus";
}

function isCancelledTripStatus(status: unknown): boolean {
  const s = String(status ?? "").trim().toLowerCase();
  return s.includes("cancel");
}

function cancellationFeeOf(trip: Record<string, unknown>): number {
  const direct = coerceAmount(trip.cancellationFare);
  if (direct > 0.005) return direct;
  const breakdown = trip.fareBreakdown;
  if (breakdown && typeof breakdown === "object") {
    return coerceAmount((breakdown as Record<string, unknown>).cancellation);
  }
  return 0;
}

export function buildCanonicalTripFareEventsFromTrip(trip: Record<string, unknown>): Record<string, unknown>[] {
  if (isCancelledTripStatus(trip.status)) {
    const fee = cancellationFeeOf(trip);
    const id = String(trip.id ?? "").trim();
    const driverId = String(trip.driverId ?? "").trim();
    const date = (typeof trip.date === "string" ? trip.date.trim() : "").slice(0, 10);
    if (fee <= 0.005 || !id || !driverId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    const carried = String(trip.carriedFromWeek || "").slice(0, 10);
    return [{
      driverId,
      date,
      currency: "JMD",
      sourceType: "trip",
      sourceId: id,
      platform: String(trip.platform || "Uber").trim(),
      idempotencyKey: `trip:${id}|fare_earning`,
      eventType: "fare_earning",
      direction: "inflow",
      netAmount: fee,
      grossAmount: fee,
      description: "Cancellation fee",
      metadata: {
        tripId: id,
        kind: "cancellation",
        ...(carried ? { carriedFromWeek: carried } : {}),
      },
    }];
  }
  if (!tripHasMoneyForLedgerProjection(trip)) return [];

  const id = String(trip.id ?? "").trim();
  const driverId = String(trip.driverId ?? "").trim();
  if (!id || !driverId) return [];

  const rawDate = typeof trip.date === "string" ? trip.date.trim() : "";
  const date = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];

  const platform = String(trip.platform || "Roam").trim();
  const platformLc = platform.toLowerCase();
  const isUber = isUberPlatform(platform);

  const events: Record<string, unknown>[] = [];

  // Common event fields
  const commonFields = {
    driverId,
    date,
    currency: "JMD",
    sourceType: "trip",
    sourceId: id,
    batchId: typeof trip.batchId === "string" && trip.batchId.trim() ? trip.batchId.trim() : undefined,
    platform,
    vehicleId: typeof trip.vehicleId === "string" && trip.vehicleId.trim() ? trip.vehicleId.trim() : undefined,
  };

  // ─── FARE EARNING ───────────────────────────────────────────────────────────
  let fareGross = coerceAmount(trip.amount);
  let netAmount = fareGross;
  let grossAmount = fareGross;

  if (isUber) {
    // Period Earnings SSOT matches Driver Detail trip rollup: trip.amount = fare + tips.
    // Prefer amount − tips for fare_earning (tips posted as a separate tip event).
    // Fall back to uberFareComponents only when amount is missing/zero.
    const tips = coerceAmount(trip.uberTips);
    const uberFare = coerceAmount(trip.uberFareComponents);
    const priorAdj = coerceAmount(trip.uberPriorPeriodAdjustment);
    const tripAmount = coerceAmount(trip.amount);

    if (tripAmount > 0) {
      fareGross = Math.max(0, Number((tripAmount - tips).toFixed(2)));
      netAmount = fareGross;
      grossAmount = fareGross;
    } else if (uberFare > 0) {
      fareGross = uberFare;
      netAmount = uberFare;
      grossAmount = uberFare;
    } else {
      fareGross = Math.max(0, fareGross - tips - priorAdj);
      netAmount = fareGross;
      grossAmount = fareGross;
    }
  } else if (platformLc === "indrive") {
    // InDrive: handle net income / service fee
    if (isIndriveBonusPaidTrip(trip)) {
      // InDrive took the fee from the driver's BONUS balance (its trip screen shows fee 0.00).
      // The driver kept the whole fare, so it is not a fleet cost: gross = net = fare.
      // The fee rides in metadata.bonusFee for the wallet's bonus pot.
      grossAmount = fareGross;
      netAmount = fareGross;
    } else if (trip.indriveNetIncome != null) {
      const netIncome = coerceAmount(trip.indriveNetIncome);
      grossAmount = fareGross;
      netAmount = netIncome;
      if (netAmount > grossAmount) grossAmount = netAmount;
    } else if (trip.indriveServiceFee != null) {
      const fee = Math.max(0, coerceAmount(trip.indriveServiceFee));
      if (fee > 0) {
        grossAmount = fareGross;
        netAmount = Number((fareGross - fee).toFixed(2));
        if (netAmount < 0) netAmount = 0;
        if (netAmount > grossAmount) grossAmount = netAmount;
      }
    }
  }

  // Only create fare_earning if there's actual fare
  if (fareGross > 0 || netAmount > 0) {
    const paymentMethod = detectTripFarePaymentMethod(trip);
    const metadata: Record<string, unknown> = { tripId: id };
    if (paymentMethod === "Cash") {
      metadata.cashCollected = computeTripFareCashCollected(trip, fareGross, netAmount);
    }
    if (platformLc === "indrive" && isIndriveBonusPaidTrip(trip)) {
      const bonusFee = Math.max(0, coerceAmount(trip.indriveServiceFee));
      if (bonusFee > 0) metadata.bonusFee = Number(bonusFee.toFixed(2));
      metadata.feePaidFrom = "bonus";
    } else if (platformLc === "indrive") {
      // Split fee: the bonus paid part, the InDrive balance the rest (gross − net).
      const bonusPart = Math.max(0, coerceAmount(trip.indriveBonusFee));
      if (bonusPart > 0.005) {
        metadata.bonusFee = Number(bonusPart.toFixed(2));
        metadata.feePaidFrom = "split";
      }
    }

    events.push({
      ...commonFields,
      idempotencyKey: `trip:${id}|fare_earning`,
      eventType: "fare_earning",
      direction: "inflow",
      netAmount,
      grossAmount,
      description: `Trip fare (${platform})`,
      ...(paymentMethod ? { paymentMethod } : {}),
      metadata,
    });
  }

  // ─── TIPS (separate event for Uber) ─────────────────────────────────────────
  if (isUber) {
    const tips = coerceAmount(trip.uberTips);
    if (tips > 0) {
      events.push({
        ...commonFields,
        idempotencyKey: `trip:${id}|tip`,
        eventType: "tip",
        direction: "inflow",
        netAmount: tips,
        grossAmount: tips,
        description: `Trip tip (${platform})`,
        metadata: { tripId: id },
      });
    }
  }

  // ─── PROMOTIONS (Uber) ──────────────────────────────────────────────────────
  // Posted once per driver/period from payments_driver via buildCanonicalImportEvents (import_batch).

  // Uber trip toll = reimbursement credit (plaza tag remains the only charge).
  if (isUber) {
    const tollAmount = coerceAmount(trip.tollCharges);
    if (tollAmount > 0) {
      events.push({
        ...commonFields,
        idempotencyKey: `trip:${id}|toll_reimbursement`,
        eventType: "toll_reimbursement",
        direction: "inflow",
        netAmount: tollAmount,
        grossAmount: tollAmount,
        description: `Uber trip toll reimbursement (${platform})`,
        metadata: { tripId: id, role: "uber_toll_reimbursement" },
      });
    }
  }

  // ─── PRIOR PERIOD ADJUSTMENTS (Uber trips) ──────────────────────────────────
  if (isUber) {
    const priorAdj = coerceAmount(trip.uberPriorPeriodAdjustment);
    if (Math.abs(priorAdj) > 0.005) {
      events.push({
        ...commonFields,
        idempotencyKey: `trip:${id}|prior_period_adjustment`,
        eventType: "prior_period_adjustment",
        direction: priorAdj >= 0 ? "inflow" : "outflow",
        netAmount: priorAdj,
        grossAmount: Math.abs(priorAdj),
        description: `Adjustment from previous period (${platform})`,
        metadata: {
          tripId: id,
          ...(String(trip.carriedFromWeek || "").slice(0, 10)
            ? { carriedFromWeek: String(trip.carriedFromWeek).slice(0, 10) }
            : {}),
        },
      });
    }
  }

  return events;
}

/** Who paid at the pump — omit when unknown so we never default gas-card fills to fare cash. */
function resolveFuelExpensePaymentSource(entry: Record<string, unknown>): string | undefined {
  const meta =
    entry.metadata && typeof entry.metadata === "object"
      ? (entry.metadata as Record<string, unknown>)
      : {};
  const raw = entry.paymentSource ?? meta.paymentSource;
  if (raw != null && String(raw).trim() !== "") {
    return normalizeFuelPaymentSourceEnum(String(raw));
  }
  if (String(entry.type || "") === "Card_Transaction") return "Gas_Card";
  return undefined;
}

/** Fuel entry KV shape — amount & driverId required */
export function buildCanonicalFuelExpenseEvent(entry: Record<string, unknown>): Record<string, unknown> | null {
  const id = String(entry.id ?? "").trim();
  // A fill on a car out with a renter has no driver: it is the fleet's own rental cost.
  const onRental = !String(entry.driverId ?? "").trim() && String(entry.serviceLine ?? entry.service_line ?? "") === "rental";
  const driverId = onRental ? "fleet" : String(entry.driverId ?? "").trim();
  if (!id || !driverId) return null;
  // A declined card swipe bought no fuel; a card fee is Roam's own bill, never fleet fuel.
  if (isDeclinedOrFeeRow(entry)) return null;
  // A gas-card fill is booked once, from its card statement line; the driver's typed log of it never.
  if (String(entry.type || "") !== "Card_Transaction" && resolveFuelExpensePaymentSource(entry) === "Gas_Card") {
    return null;
  }

  const rawDate = typeof entry.date === "string" ? entry.date.trim() : "";
  const date = rawDate.includes("T") ? rawDate.slice(0, 10) : rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const amt = Math.abs(coerceAmount(entry.amount));
  if (amt <= 1e-9) return null;

  let paymentSource = resolveFuelExpensePaymentSource(entry);
  const kind = `${entry.type || ""} ${entry.category || ""}`;
  if (!paymentSource && /reimburs/i.test(kind)) paymentSource = "Rideshare_Cash";

  return {
    idempotencyKey: `fuel_entry:${id}|fuel_expense`,
    date,
    driverId,
    eventType: "fuel_expense",
    direction: "outflow",
    netAmount: amt,
    grossAmount: amt,
    currency: "JMD",
    sourceType: "transaction",
    sourceId: id,
    vehicleId: typeof entry.vehicleId === "string" && entry.vehicleId.trim() ? entry.vehicleId.trim() : undefined,
    platform: "Roam",
    description: typeof entry.vendor === "string" && entry.vendor.trim()
      ? `Fuel — ${entry.vendor.trim()}`
      : "Fuel expense",
    metadata: {
      fuelEntryId: id,
      ...(onRental ? { serviceLine: "rental" } : {}),
      ...(paymentSource ? { paymentSource } : {}),
    },
  };
}

export interface TollLedgerLike {
  id: string;
  date: string;
  driverId: string | null;
  amount: number;
  type: string;
  description?: string | null;
  vehicleId?: string | null;
  tripId?: string | null;
}

export function buildCanonicalTollEventFromTollLedger(entry: TollLedgerLike): Record<string, unknown> | null {
  const id = String(entry.id ?? "").trim();
  const driverId = String(entry.driverId ?? "").trim();
  if (!id || !driverId) return null;

  const date = String(entry.date ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const t = String(entry.type ?? "").toLowerCase();
  const absAmt = Math.abs(Number(entry.amount) || 0);
  if (absAmt <= 1e-9) return null;

  if (t === "usage") {
    return {
      idempotencyKey: `toll_ledger:${id}|toll_charge`,
      date,
      driverId,
      eventType: "toll_charge",
      direction: "outflow",
      netAmount: absAmt,
      grossAmount: absAmt,
      currency: "JMD",
      sourceType: "transaction",
      sourceId: id,
      vehicleId: typeof entry.vehicleId === "string" && entry.vehicleId ? entry.vehicleId : undefined,
      platform: "Roam",
      description: entry.description?.trim() || "Toll charge",
      metadata: {
        tollLedgerId: id,
        ...(entry.tripId ? { tripId: String(entry.tripId) } : {}),
      },
    };
  }

  // Real operator refunds reduce fleet Tolls. Top-ups are tag funding (prepaid
  // cash), not a toll recovery — never emit toll_refund for top_up.
  if (t === "refund") {
    return {
      idempotencyKey: `toll_ledger:${id}|toll_refund`,
      date,
      driverId,
      eventType: "toll_refund",
      direction: "inflow",
      netAmount: absAmt,
      grossAmount: absAmt,
      currency: "JMD",
      sourceType: "transaction",
      sourceId: id,
      vehicleId: typeof entry.vehicleId === "string" && entry.vehicleId ? entry.vehicleId : undefined,
      platform: "Roam",
      description: entry.description?.trim() || "Toll refund",
      metadata: { tollLedgerId: id, tollType: t },
    };
  }

  return null;
}

/**
 * Books a saved fill. If the books can't be written now it is kept for the nightly pass; it throws
 * only when that can't be saved either.
 */
export async function appendCanonicalFuelExpenseIfEligible(
  entry: Record<string, unknown>,
  c: Context,
): Promise<void> {
  const ev = buildCanonicalFuelExpenseEvent(entry);
  if (!ev) return;
  // The automatic gas card update has nobody signed in, so the company comes from the fill
  // (24 Dec: a J$6,629.50 card fill was saved but never booked). A signed-in person's company still wins.
  const company = String(entry.organizationId ?? "").trim();
  if (company) ev.organizationId = company;
  const { keepBookingForLater, retryableAppendError } = await import("./ledger_pending_bookings.ts");
  const problem = retryableAppendError(await appendCanonicalLedgerEvents([ev], c));
  if (problem) {
    const id = String(entry.id);
    await keepBookingForLater(
      { action: "book", recordKey: `fuel_entry:${id}`, sourceType: "transaction", sourceId: id, organizationId: company || null },
      problem,
    );
  }
}

/** Same booking with only a company id (approval paths that have no request at hand). */
export async function appendCanonicalFuelExpenseForOrg(
  entry: Record<string, unknown>,
  organizationId: string | null | undefined,
): Promise<void> {
  const orgId = String(organizationId || entry.organizationId || "").trim();
  if (!orgId) {
    console.error("[CanonicalOps] fuel append skipped: no company on entry", entry.id);
    return;
  }
  const c = {
    get(key: string) {
      if (key !== "rbacUser") return undefined;
      return { userId: "fuel-approval", resolvedRole: "fleet_owner", organizationId: orgId };
    },
  } as unknown as Context;
  await appendCanonicalFuelExpenseIfEligible(entry, c);
}

/** Books a toll. Throws when the books could not be written, so the caller can try again. */
export async function appendCanonicalTollIfEligible(
  tollRecord: TollLedgerLike,
  c: Context,
): Promise<void> {
  const ev = buildCanonicalTollEventFromTollLedger(tollRecord);
  if (!ev) return;
  const { retryableAppendError } = await import("./ledger_pending_bookings.ts");
  const problem = retryableAppendError(await appendCanonicalLedgerEvents([ev], c));
  if (problem) throw new Error(`Toll not booked: ${problem}`);
}

/** Completed maintenance_records with cost > 0 → books. Returns false on append failure. */
export async function appendCanonicalMaintenanceIfEligible(
  record: MaintenanceLedgerRecordInput,
  c: Context,
): Promise<{ posted: boolean; failed: boolean }> {
  const ev = buildCanonicalMaintenanceEvent(record);
  if (!ev) return { posted: false, failed: false };
  try {
    const r = await appendCanonicalLedgerEvents([ev], c);
    const failed = !r.success || r.failed > 0;
    const posted = !failed && (r.inserted > 0 || r.skipped > 0);
    if (failed) {
      console.error("[CanonicalOps] maintenance append failed:", r);
      await keepServiceForLater(record, c, "append failed");
    }
    return { posted, failed };
  } catch (e) {
    console.error("[CanonicalOps] maintenance append failed:", e);
    await keepServiceForLater(record, c, e instanceof Error ? e.message : String(e));
    return { posted: false, failed: true };
  }
}

/** Shown when a service is stored but its cost waits for the nightly pass. */
export const SERVICE_COST_WAITS = "Saved. Its cost will be added to your books tonight.";

async function keepServiceForLater(record: MaintenanceLedgerRecordInput, c: Context, reason: string): Promise<void> {
  const id = String(record.id ?? "").trim();
  const { keepBookingForLater } = await import("./ledger_pending_bookings.ts");
  await keepBookingForLater({
    action: "book",
    recordKey: `maintenance_record:${id}`,
    sourceType: "financial_event",
    sourceId: id,
    organizationId: (c.get("rbacUser") as { organizationId?: string | null } | undefined)?.organizationId ?? null,
  }, reason);
}

/** Books a service again from what it says now, old row out and new row in as one database step. Throws when it could not. */
export async function replaceCanonicalMaintenance(
  record: MaintenanceLedgerRecordInput & { organizationId?: unknown },
  c: Context,
): Promise<{ posted: boolean }> {
  const ev = buildCanonicalMaintenanceEvent(record);
  const org = String(record.organizationId ?? "").trim();
  const r = await replaceCanonicalLedgerForSources(
    "financial_event",
    [String(record.id ?? "").trim()],
    ev ? [org ? { organizationId: org, ...ev } : ev] : [],
    c,
  );
  return { posted: r.inserted > 0 };
}

/** The same, for a screen: when the books cannot be written, the nightly pass does it. */
export async function rebookService(
  record: MaintenanceLedgerRecordInput & { organizationId?: unknown },
  c: Context,
): Promise<{ posted: boolean; failed: boolean }> {
  try {
    return { ...(await replaceCanonicalMaintenance(record, c)), failed: false };
  } catch (e) {
    await keepServiceForLater(record, c, e instanceof Error ? e.message : String(e));
    return { posted: false, failed: true };
  }
}

/**
 * Books saved trips again from what they say now: old rows out and new rows in, as one database step.
 * Throws when the books could not be written, so the save can answer "try again" and a retry repairs it.
 */
export async function replaceCanonicalTripFares(
  trips: Record<string, unknown>[],
  c: Context,
): Promise<ReplaceCanonicalLedgerResult> {
  const ids: string[] = [];
  const events: Record<string, unknown>[] = [];
  for (const trip of trips) {
    const id = String(trip.id ?? "").trim();
    if (!id) continue;
    ids.push(id);
    const org = String(trip.organizationId ?? "").trim();
    for (const ev of buildCanonicalTripFareEventsFromTrip(trip)) {
      events.push(org ? { organizationId: org, ...ev } : ev);
    }
  }
  return await replaceCanonicalLedgerForSources("trip", ids, events, c);
}

/**
 * Books a stored trip that has no money rows yet; one that is booked stays as it is.
 * False only when trying again can help (never for a trip the books cannot take: no company, unknown platform).
 */
export async function bookTripFaresIfMissing(trip: Record<string, unknown>, c: Context): Promise<boolean> {
  const org = String(trip.organizationId ?? "").trim();
  if (!org || !isKnownPlatform(String(trip.platform ?? ""))) return true;
  const events: Record<string, unknown>[] = buildCanonicalTripFareEventsFromTrip(trip).map((ev) => ({ organizationId: org, ...ev }));
  if (!events.length) return true;
  // Some old trips hold their toll as a charge. Adding the refund row too would count it twice.
  const oldToll = events.some((e) => e.eventType === "toll_reimbursement") &&
    await canonicalEventExistsByIdemKey(`trip:${String(trip.id ?? "").trim()}|toll_charge`);
  const missing = oldToll ? events.filter((e) => e.eventType !== "toll_reimbursement") : events;
  const { retryableAppendError } = await import("./ledger_pending_bookings.ts");
  return retryableAppendError(await appendCanonicalLedgerEvents(missing, c)) === null;
}

/** What a trip save answers when the trip is stored but its money is not in the books yet. */
export const TRIP_MONEY_NOT_BOOKED = {
  error: "The trip was saved, but its money was not recorded yet. Try again.",
  code: "MONEY_NOT_BOOKED",
  retryable: true,
} as const;

// ─── InDrive Wallet Credit ──────────────────────────────────────────────────

export function buildCanonicalWalletCreditEvent(
  transaction: Record<string, unknown>,
): Record<string, unknown> | null {
  const id = String(transaction.id ?? "").trim();
  const driverId = String(transaction.driverId ?? "").trim();
  if (!id || !driverId) return null;

  const rawDate =
    typeof transaction.date === "string"
      ? transaction.date.trim()
      : typeof transaction.createdAt === "string"
      ? transaction.createdAt.trim()
      : "";
  const date = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const amt = Math.abs(coerceAmount(transaction.amount));
  if (amt <= 1e-9) return null;

  const orgFromTx =
    typeof transaction.organizationId === "string" && transaction.organizationId.trim()
      ? transaction.organizationId.trim()
      : "";

  return {
    idempotencyKey: `transaction:${id}|wallet_credit`,
    date,
    driverId,
    eventType: "wallet_credit",
    direction: "inflow",
    netAmount: amt,
    grossAmount: amt,
    currency: "JMD",
    sourceType: "transaction",
    sourceId: id,
    platform: "InDrive",
    description:
      typeof transaction.description === "string" && transaction.description.trim()
        ? transaction.description.trim()
        : "InDrive Wallet Credit",
    metadata: { transactionId: id },
    // Prefer tx org so stampOrg no-ops (anon) still leave a tenant tag for fleet reads.
    ...(orgFromTx ? { organizationId: orgFromTx } : {}),
  };
}

// ─── InDrive Wallet Bonus ───────────────────────────────────────────────────
// Bonus = credit InDrive itself puts on the driver's wallet. It raises the wallet
// estimate like a load but is NEVER fleet money out: keep it on `wallet_bonus`
// (never `wallet_credit`) so transfers/Cash & Bank stay unchanged.

export function buildCanonicalWalletBonusEvent(
  transaction: Record<string, unknown>,
): Record<string, unknown> | null {
  const id = String(transaction.id ?? "").trim();
  const driverId = String(transaction.driverId ?? "").trim();
  if (!id || !driverId) return null;

  const rawDate =
    typeof transaction.date === "string"
      ? transaction.date.trim()
      : typeof transaction.createdAt === "string"
      ? transaction.createdAt.trim()
      : "";
  const date = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  // A bonus is always a positive credit — never post zero, NaN or a negative as an inflow.
  const amt = coerceAmount(transaction.amount);
  if (!(amt > 1e-9)) return null;

  const orgFromTx =
    typeof transaction.organizationId === "string" && transaction.organizationId.trim()
      ? transaction.organizationId.trim()
      : "";

  return {
    idempotencyKey: `transaction:${id}|wallet_bonus`,
    date,
    driverId,
    eventType: "wallet_bonus",
    direction: "inflow",
    netAmount: amt,
    grossAmount: amt,
    currency: "JMD",
    sourceType: "transaction",
    sourceId: id,
    platform: "InDrive",
    description:
      typeof transaction.description === "string" && transaction.description.trim()
        ? transaction.description.trim()
        : "InDrive bonus — InDrive digital wallet",
    metadata: { transactionId: id, bonus: true },
    // Prefer tx org so stampOrg no-ops (anon) still leave a tenant tag for fleet reads.
    ...(orgFromTx ? { organizationId: orgFromTx } : {}),
  };
}

// ─── Business overhead: fixed expenses + generic transactions ──────────────

/** Build dated fixed-expense occurrences for one config and recognition window. */
export function buildCanonicalFixedExpenseEvents(
  config: FixedExpenseConfig,
  windowStartYmd: string,
  windowEndYmd: string,
): Record<string, unknown>[] {
  return buildFixedExpenseOccurrences(config, windowStartYmd, windowEndYmd).map((occ) => ({
    idempotencyKey: occ.idempotencyKey,
    date: occ.occurrenceYmd,
    driverId: "fleet",
    eventType: "fixed_expense",
    direction: "outflow",
    netAmount: occ.amount,
    grossAmount: occ.amount,
    currency: occ.currency,
    sourceType: "financial_event",
    sourceId: occ.configId,
    vehicleId: occ.vehicleId,
    category: occ.category,
    description: occ.vendor ? `${occ.name} — ${occ.vendor}` : occ.name,
    metadata: {
      fixedExpenseConfigId: occ.configId,
      occurrenceYmd: occ.occurrenceYmd,
      versionTag: occ.versionTag,
      recognitionBasis: "scheduled_due_date",
    },
  }));
}

export async function appendCanonicalFixedExpenseIfEligible(
  config: FixedExpenseConfig,
  windowStartYmd: string,
  windowEndYmd: string,
  c: Context,
): Promise<{ inserted: number; skipped: number; failed: number }> {
  const { postedFixedOccurrenceDates } = await import("./ledger_canonical.ts");
  const already = config.id ? await postedFixedOccurrenceDates(config.id) : new Set<string>();
  const events = buildCanonicalFixedExpenseEvents(config, windowStartYmd, windowEndYmd)
    .filter((event) => !already.has(String(event.date || "").slice(0, 10)));
  if (!events.length) return { inserted: 0, skipped: 0, failed: 0 };
  // A closed driver week never stops a company cost from being booked: insurance, rent and
  // other fixed costs belong to the business, not to a driver's settlement (CLOSE-04).
  // Bills already work this way.
  const totals = { inserted: 0, skipped: 0, failed: 0 };
  for (let i = 0; i < events.length; i += 200) {
    const result = await appendCanonicalLedgerEvents(events.slice(i, i + 200), c);
    totals.inserted += result.inserted;
    totals.skipped += result.skipped;
    totals.failed += result.failed;
  }
  return totals;
}

/**
 * Generic transaction bridge. Specialized Fuel, Toll, wallet and trip-derived
 * categories are intentionally excluded so their existing writers cannot be
 * double-counted.
 */
export function buildCanonicalGenericTransactionEvent(
  transaction: Record<string, unknown>,
): Record<string, unknown> | null {
  const id = String(transaction.id ?? "").trim();
  const category = String(transaction.category ?? "").trim();
  if (!id || !category) return null;

  const classification = classifyPostedBusinessTransaction(category, transaction.status);
  if (!classification) return null;
  const { eventType, direction } = classification;

  const amount = Math.abs(coerceAmount(transaction.amount));
  if (amount <= 1e-9) return null;
  const rawDate = String(transaction.date ?? transaction.timestamp ?? transaction.createdAt ?? "").trim();
  const date = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const driverId = String(transaction.driverId ?? "").trim() || "fleet";

  return {
    idempotencyKey: `transaction:${id}|${eventType}`,
    date,
    driverId,
    eventType,
    direction,
    netAmount: amount,
    grossAmount: amount,
    currency: String(transaction.currency || "JMD").toUpperCase(),
    sourceType: "transaction",
    sourceId: id,
    vehicleId:
      typeof transaction.vehicleId === "string" && transaction.vehicleId.trim()
        ? transaction.vehicleId.trim()
        : undefined,
    category,
    description:
      typeof transaction.description === "string" && transaction.description.trim()
        ? transaction.description.trim()
        : category,
    paymentMethod: transaction.paymentMethod,
    metadata: {
      transactionId: id,
      recognitionBasis: "transaction_date",
      ...(transaction.metadata && typeof transaction.metadata === "object"
        ? { sourceMetadata: transaction.metadata }
        : {}),
    },
    ...(typeof transaction.organizationId === "string" && transaction.organizationId.trim()
      ? { organizationId: transaction.organizationId.trim() }
      : {}),
  };
}

const INDRIVE_WALLET_BONUS_CATEGORY = "InDrive Wallet Bonus";

/** The books row of a wallet or business money record, or null when another writer books it. */
export function buildCanonicalTransactionEvent(transaction: Record<string, unknown>): Record<string, unknown> | null {
  if (transaction.category === "InDrive Wallet Credit") return buildCanonicalWalletCreditEvent(transaction);
  if (transaction.category === INDRIVE_WALLET_BONUS_CATEGORY) return buildCanonicalWalletBonusEvent(transaction);
  return buildCanonicalGenericTransactionEvent(transaction);
}

/** Swaps a money record's rows for what it says now, in one step. Throws when the books could not be written. */
export async function replaceCanonicalTransaction(transaction: Record<string, unknown>, c: Context): Promise<void> {
  const id = String(transaction.id ?? "").trim();
  if (!id) return;
  const ev = buildCanonicalTransactionEvent(transaction);
  const org = String(transaction.organizationId ?? "").trim();
  await replaceCanonicalLedgerForSources("transaction", [id], ev ? [org ? { organizationId: org, ...ev } : ev] : [], c);
}

// ─── Fuel Reimbursement Credit ──────────────────────────────────────────────

export function buildCanonicalFuelReimbursementEvent(
  walletCredit: Record<string, unknown>,
): Record<string, unknown> | null {
  const id = String(walletCredit.id ?? "").trim();
  const driverId = String(walletCredit.driverId ?? "").trim();
  if (!id || !driverId) return null;

  const rawDate =
    typeof walletCredit.date === "string"
      ? walletCredit.date.trim()
      : typeof walletCredit.createdAt === "string"
      ? walletCredit.createdAt.trim()
      : "";
  const date = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const amt = Math.abs(coerceAmount(walletCredit.amount));
  if (amt <= 1e-9) return null;

  return {
    idempotencyKey: `transaction:${id}|fuel_reimbursement`,
    date,
    driverId,
    eventType: "fuel_reimbursement",
    direction: "inflow",
    netAmount: amt,
    grossAmount: amt,
    currency: "JMD",
    sourceType: "transaction",
    sourceId: id,
    platform: "Roam",
    description:
      typeof walletCredit.description === "string" && walletCredit.description.trim()
        ? walletCredit.description.trim()
        : "Fuel Reimbursement",
    metadata: { transactionId: id },
  };
}

export async function appendCanonicalFuelReimbursementIfEligible(
  walletCredit: Record<string, unknown>,
  c: Context,
): Promise<void> {
  const ev = buildCanonicalFuelReimbursementEvent(walletCredit);
  if (!ev) return;
  try {
    await appendCanonicalLedgerEvents([ev], c);
  } catch (e) {
    console.error("[CanonicalOps] fuel_reimbursement append failed:", e);
  }
}

// ─── Toll Reimbursement Credit ──────────────────────────────────────────────

export function buildCanonicalTollReimbursementEvent(
  walletCredit: Record<string, unknown>,
): Record<string, unknown> | null {
  const id = String(walletCredit.id ?? "").trim();
  const driverId = String(walletCredit.driverId ?? "").trim();
  if (!id || !driverId) return null;

  const rawDate =
    typeof walletCredit.date === "string"
      ? walletCredit.date.trim()
      : typeof walletCredit.createdAt === "string"
      ? walletCredit.createdAt.trim()
      : "";
  const date = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const amt = Math.abs(coerceAmount(walletCredit.amount));
  if (amt <= 1e-9) return null;

  return {
    idempotencyKey: `transaction:${id}|toll_reimbursement`,
    date,
    driverId,
    eventType: "adjustment",
    direction: "inflow",
    netAmount: amt,
    grossAmount: amt,
    currency: "JMD",
    sourceType: "adjustment",
    sourceId: id,
    platform: "Roam",
    description:
      typeof walletCredit.description === "string" && walletCredit.description.trim()
        ? walletCredit.description.trim()
        : "Toll Reimbursement",
    metadata: { transactionId: id, adjustmentType: "toll_reimbursement" },
  };
}

export async function appendCanonicalTollReimbursementIfEligible(
  walletCredit: Record<string, unknown>,
  c: Context,
): Promise<void> {
  const ev = buildCanonicalTollReimbursementEvent(walletCredit);
  if (!ev) return;
  try {
    await appendCanonicalLedgerEvents([ev], c);
  } catch (e) {
    console.error("[CanonicalOps] toll_reimbursement append failed:", e);
  }
}

// ─── Toll Reconciled (bulk-reconcile audit) ─────────────────────────────────

export interface TollReconcileAuditEntry {
  id: string;
  date: string;
  driverId: string;
  amount: number;
  description?: string;
  vehicleId?: string;
  tollLedgerId?: string;
}

export function buildCanonicalTollReconciledEvent(
  entry: TollReconcileAuditEntry,
): Record<string, unknown> | null {
  const id = String(entry.id ?? "").trim();
  const driverId = String(entry.driverId ?? "").trim();
  if (!id || !driverId) return null;

  const date = String(entry.date ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const amt = Math.abs(Number(entry.amount) || 0);

  return {
    idempotencyKey: `toll_reconcile:${id}|toll_reconciled`,
    date,
    driverId,
    eventType: "toll_reconciled",
    direction: "neutral",
    netAmount: amt,
    grossAmount: amt,
    currency: "JMD",
    sourceType: "adjustment",
    sourceId: id,
    vehicleId: entry.vehicleId || undefined,
    platform: "Roam",
    description: entry.description?.trim() || "Toll reconciled",
    metadata: { tollReconcileId: id, tollLedgerId: entry.tollLedgerId },
  };
}

export async function appendCanonicalTollReconciledBatch(
  entries: TollReconcileAuditEntry[],
  c: Context,
): Promise<void> {
  const batch: Record<string, unknown>[] = [];
  for (const entry of entries) {
    const ev = buildCanonicalTollReconciledEvent(entry);
    if (ev) batch.push(ev);
  }
  if (batch.length === 0) return;
  const CHUNK = 200;
  for (let i = 0; i < batch.length; i += CHUNK) {
    const chunk = batch.slice(i, i + CHUNK);
    try {
      await appendCanonicalLedgerEvents(chunk, c);
    } catch (e) {
      console.error("[CanonicalOps] toll_reconciled batch append failed:", e);
    }
  }
}

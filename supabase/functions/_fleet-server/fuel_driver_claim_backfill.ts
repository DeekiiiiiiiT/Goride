/**
 * One-off repair for fills whose phone station claim never reached the fuel log row.
 *
 * POST /expenses/approve now links metadata.driverClaim.stationId (see
 * fuel_driver_claim_station.ts). Fills approved earlier can be in either half-state:
 *
 *   A. transaction not linked, fuel entry not linked  → link both
 *   B. transaction already linked (driver_gps_claim / any verified station), fuel entry not
 *      linked (an apply that died between the two writes) → link the entry only, using the
 *      transaction's matchedStationId as the station
 *
 * Selection gates (both shapes):
 *   Approved + Fuel/Fuel Reimbursement
 *   + metadata.driverClaim.stationId set and driverClaim.leftStation not true
 *   + no hand review / claim conflict
 *   + station:<id> exists, is verified, and is not another organisation's
 *
 * Dry run first: `runDriverClaimStationBackfill()` with no `apply` reads and reports only.
 * The runner is scripts/backfill-driver-claim-stations.ts.
 *
 * Apply order is deliberate: both records are fully prepared (fields, confidence, signature)
 * BEFORE anything is written, then the fuel entry is written first and the transaction last.
 * A failure can therefore never leave the transaction marked done while the entry is not — and
 * an entry-only run (shape B) retries cleanly.
 *
 * Signing needs AUDIT_HMAC_SECRET, which only the edge server has. When it is absent the entry
 * is linked unsigned (no signature, no signedAt, no auto-lock) and confidence is still
 * recomputed; the row is never failed for the missing secret.
 */
import * as kv from "./kv_store.tsx";
import { queryFleet } from "./repos/baseRepo.ts";
import { fuelEntryBelongsToTransaction } from "./fuel_entry_link.ts";
import * as fuelLogic from "./fuel_logic.ts";
import { auditLogic } from "./audit_logic.ts";
import { syncLinkedExpenseTransaction } from "./fuel_transaction_sync.ts";
import {
  DRIVER_CLAIM_VERIFICATION_METHOD,
  driverClaimLeftStation,
  driverClaimStationId,
  isUsableVerifiedStation,
  linkFuelEntryToVerifiedStation,
  linkTransactionToVerifiedStation,
  readDriverClaim,
  type VerifiedClaimStation,
} from "./fuel_driver_claim_station.ts";

const SCAN_CAP = 5000;

export type DriverClaimBackfillCandidate = {
  transactionId: string;
  /** The fuel log row that must be linked too (the fill's fuel_entry id). */
  fuelEntryId: string | null;
  stationId: string;
  stationName: string;
  /** The station's own address (display). */
  stationAddress: string;
  /** Value written to metadata.stationLocation (transaction's value when it already has one). */
  stationLocation: string;
  /** Provenance written to the entry: the transaction's own method when it is already linked. */
  verificationMethod: string;
  organizationId: string | null;
  date: string;
  amount: number;
  driverName?: string;
  vehiclePlate?: string;
  /** Which record(s) still lack the station link. */
  missing: Array<"transaction" | "fuelEntry">;
};

export type DriverClaimBackfillSkip = {
  transactionId: string;
  reason: "station_missing" | "station_not_verified" | "other_org" | "fuel_entry_missing";
};

export type DriverClaimBackfillScan = {
  /** Approved fuel transactions looked at. */
  scanned: number;
  candidates: DriverClaimBackfillCandidate[];
  skipped: DriverClaimBackfillSkip[];
};

export type DriverClaimBackfillApplied = {
  transactionId: string;
  fuelEntryId: string | null;
  stationId: string;
  stationName: string;
  transactionWritten: boolean;
  fuelEntryWritten: boolean;
  /** False = linked without an audit signature (AUDIT_HMAC_SECRET unavailable). */
  signed: boolean;
};

export type DriverClaimBackfillResult = {
  dryRun: boolean;
  scan: DriverClaimBackfillScan;
  applied: DriverClaimBackfillApplied[];
  failed: Array<{ transactionId: string; error: string }>;
};

function text(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function metaOf(record: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const meta = record?.metadata;
  return meta && typeof meta === "object" && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : {};
}

/** A record that already carries a station link (either field placement). */
export function hasMatchedStation(record: Record<string, unknown> | null | undefined): boolean {
  if (!record) return false;
  return Boolean(text(record.matchedStationId) || text(metaOf(record).matchedStationId));
}

/** The station id a transaction is already linked to, or "" when it is not linked yet. */
export function txLinkedStationId(tx: Record<string, unknown> | null | undefined): string {
  if (!tx) return "";
  return text(tx.matchedStationId) || text(metaOf(tx).matchedStationId);
}

/**
 * Fraud / conflict signals that only an admin may clear (same set station_attach protects).
 * A fill carrying one of these is left alone by this repair.
 */
const STICKY_RESOLUTION_REASONS = new Set(["DRIVER_CLAIM_CONFLICT", "STATEMENT_MISMATCH"]);

function hasStickyReview(tx: Record<string, unknown>): boolean {
  const meta = metaOf(tx);
  const review = meta.handReview;
  if (review && typeof review === "object" && !Array.isArray(review) && text((review as Record<string, unknown>).reason)) {
    return true;
  }
  const resolution = meta.stationResolution;
  if (resolution && typeof resolution === "object" && !Array.isArray(resolution)) {
    if (STICKY_RESOLUTION_REASONS.has(text((resolution as Record<string, unknown>).reason))) return true;
  }
  return false;
}

/**
 * Pure transaction-level gates. True = this is an approved phone-claim fill that this repair
 * may touch at all; the station and the fuel entry still have to qualify.
 */
export function isDriverClaimFill(
  tx: Record<string, unknown> | null | undefined,
): boolean {
  if (!tx) return false;
  if (text(tx.status) !== "Approved") return false;
  const category = text(tx.category);
  if (category !== "Fuel" && category !== "Fuel Reimbursement") return false;
  if (!readDriverClaim(tx)) return false;
  if (!driverClaimStationId(tx)) return false;
  if (driverClaimLeftStation(tx)) return false;
  if (hasStickyReview(tx)) return false;
  return true;
}

/** The fuel log row for a transaction: metadata.fuelEntryId first, then transaction_id. */
export async function findFuelEntryForTransaction(
  tx: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const txId = text(tx.id);
  if (!txId) return null;
  const meta = metaOf(tx);

  const linkedId = text(meta.fuelEntryId);
  if (linkedId) {
    const linked = await kv.get(`fuel_entry:${linkedId}`);
    if (linked && fuelEntryBelongsToTransaction(linked, txId)) return linked;
  }

  const byColumn = await queryFleet("fuel_entries", {
    eq: { transaction_id: txId },
    limit: 10,
  });
  if (!byColumn.error) {
    for (const row of byColumn.data) {
      if (fuelEntryBelongsToTransaction(row, txId)) return row;
    }
  }
  return null;
}

/**
 * Build the review line for one fill. Pure. Returns null when the fill, the station or the fuel
 * entry does not qualify, so a caller can never write from a half-checked candidate.
 *
 * `station` must be the transaction's linked station when the transaction is already linked.
 */
export function buildDriverClaimBackfillCandidate(
  tx: Record<string, unknown>,
  station: Record<string, unknown>,
  fuelEntry: Record<string, unknown> | null,
  transactionId?: string,
): DriverClaimBackfillCandidate | null {
  if (!isDriverClaimFill(tx)) return null;

  const organizationId = text(tx.organizationId) || null;
  if (!isUsableVerifiedStation(station, organizationId)) return null;

  const stationId = text(station.id) || driverClaimStationId(tx);
  if (!stationId) return null;

  const linkedStationId = txLinkedStationId(tx);
  if (linkedStationId && linkedStationId !== stationId) return null;

  const entryLinked = fuelEntry ? hasMatchedStation(fuelEntry) : false;
  const missing: Array<"transaction" | "fuelEntry"> = [];
  if (!linkedStationId) missing.push("transaction");
  if (fuelEntry && !entryLinked) missing.push("fuelEntry");
  // Already linked everywhere → nothing to do.
  if (missing.length === 0) return null;
  // A linked transaction with no fuel row is a different repair (fuel posted guarantee).
  if (linkedStationId && !fuelEntry) return null;

  const id = text(transactionId) || text(tx.id);
  if (!id) return null;

  const meta = metaOf(tx);
  const stationAddress = text(station.address);
  const stationLocation = linkedStationId
    ? text(meta.stationLocation) || stationAddress
    : stationAddress || text(meta.stationLocation);
  // When the transaction already carries the link, copy its provenance onto the entry.
  const verificationMethod = linkedStationId
    ? text(meta.verificationMethod) || DRIVER_CLAIM_VERIFICATION_METHOD
    : DRIVER_CLAIM_VERIFICATION_METHOD;

  return {
    transactionId: id,
    fuelEntryId: fuelEntry ? text(fuelEntry.id) || null : null,
    stationId,
    stationName: text(station.name ?? station.stationName),
    stationAddress,
    stationLocation,
    verificationMethod,
    organizationId,
    date: text(tx.date),
    amount: Math.abs(Number(tx.amount) || 0),
    driverName: text(tx.driverName) || undefined,
    vehiclePlate: text(tx.vehiclePlate) || undefined,
    missing,
  };
}

export async function scanDriverClaimBackfill(opts?: {
  organizationId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  limit?: number;
}): Promise<DriverClaimBackfillScan> {
  const limit = Math.min(Math.max(Number(opts?.limit) || SCAN_CAP, 1), SCAN_CAP);
  // PostgREST caps one response (1000 rows on Supabase), so page by (date, id) keyset until the
  // scan budget is spent. queryFleet's keyset filter is ascending, so the scan walks oldest →
  // newest and never uses OFFSET (a fill approved mid-scan cannot shift the window).
  const PAGE = 1000;
  const rows: Array<{ key?: string; value: Record<string, unknown> }> = [];
  const seen = new Set<string>();
  let cursor: { date: string; id: string } | null = null;

  while (rows.length < limit) {
    const pageLimit = Math.min(PAGE, limit - rows.length);
    const page = await queryFleet("transactions", {
      eq: { status: "Approved" },
      in: { category: ["Fuel", "Fuel Reimbursement"] },
      org: opts?.organizationId ?? null,
      dateFrom: opts?.dateFrom ?? null,
      dateTo: opts?.dateTo ?? null,
      order: { col: "date", ascending: true },
      limit: pageLimit,
      ...(cursor ? { keysetAfter: cursor } : {}),
      withKeys: true,
    });
    if (page.error) throw page.error;

    const batch = page.data as Array<{ key?: string; value: Record<string, unknown> }>;
    for (const row of batch) {
      const id = text(row?.value?.id) || String(row?.key || "");
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      rows.push(row);
    }
    if (batch.length < pageLimit) break;

    const last = batch[batch.length - 1]?.value;
    const lastDate = text(last?.date);
    const lastId = text(last?.id);
    if (!lastDate || !lastId) break;
    cursor = { date: lastDate, id: lastId };
  }

  const scan: DriverClaimBackfillScan = { scanned: 0, candidates: [], skipped: [] };

  for (const row of rows) {
    const tx = row?.value;
    if (!tx) continue;
    scan.scanned++;
    if (!isDriverClaimFill(tx)) continue;

    const transactionId =
      text(tx.id) || String(row.key || "").replace(/^transaction:/, "");
    if (!transactionId) continue;

    // A transaction that is already linked decides the station; otherwise the phone's claim.
    const linkedStationId = txLinkedStationId(tx);
    const stationId = linkedStationId || driverClaimStationId(tx);
    const station = await kv.get(`station:${stationId}`);
    if (!station) {
      scan.skipped.push({ transactionId, reason: "station_missing" });
      continue;
    }
    if (text(station.status).toLowerCase() !== "verified") {
      scan.skipped.push({ transactionId, reason: "station_not_verified" });
      continue;
    }
    if (!isUsableVerifiedStation(station, text(tx.organizationId) || null)) {
      scan.skipped.push({ transactionId, reason: "other_org" });
      continue;
    }

    const fuelEntry = await findFuelEntryForTransaction(tx);
    if (linkedStationId && !fuelEntry) {
      scan.skipped.push({ transactionId, reason: "fuel_entry_missing" });
      continue;
    }

    const candidate = buildDriverClaimBackfillCandidate(tx, station, fuelEntry, transactionId);
    if (candidate) scan.candidates.push(candidate);
  }

  return scan;
}

/**
 * Sign a fuel entry when the edge server's audit secret is present in this environment.
 * Returns null when it is not (the local operator run) — caller links the entry unsigned.
 */
export async function signFuelEntryIfSecretPresent(
  record: Record<string, unknown>,
): Promise<string | null> {
  const secret = Deno.env.get("AUDIT_HMAC_SECRET");
  if (!secret || !secret.trim()) return null;
  return await auditLogic.generateRecordHash(record);
}

/** Injectable store/signing hooks so the apply order is testable without a database. */
export type DriverClaimBackfillIo = {
  get: (key: string) => Promise<Record<string, unknown> | null | undefined>;
  set: (key: string, value: Record<string, unknown>) => Promise<void>;
  /** The transaction's fuel log row (defaults to the fleet-table lookup). */
  findEntry: (tx: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  sign: (record: Record<string, unknown>) => Promise<string | null>;
  now: () => Date;
  sync: (entry: Record<string, unknown>) => Promise<void>;
};

export type DriverClaimBackfillApplyOutcome = {
  /** False = the row no longer needed a write when re-checked (already fixed/flagged). */
  applied: boolean;
  transactionWritten: boolean;
  fuelEntryWritten: boolean;
  signed: boolean;
  fuelEntryId: string | null;
  stationId: string;
  stationName: string;
};

function productionBackfillIo(
  stamp?: (record: Record<string, unknown>) => Record<string, unknown>,
): DriverClaimBackfillIo {
  return {
    get: (key) => kv.get(key),
    set: (key, value) => kv.set(key, stamp ? stamp(value) : value),
    findEntry: (tx) => findFuelEntryForTransaction(tx),
    sign: signFuelEntryIfSecretPresent,
    now: () => new Date(),
    sync: (entry) => syncLinkedExpenseTransaction(entry),
  };
}

/**
 * Repair one already-scanned fill.
 *
 * Prepares both records completely before any write; writes the fuel entry first and the
 * transaction last. Re-reads and re-checks the row first, so a fill fixed after the scan is a
 * no-op, not an overwrite.
 */
export async function applyDriverClaimBackfillCandidate(
  candidate: DriverClaimBackfillCandidate,
  deps: DriverClaimBackfillIo,
): Promise<DriverClaimBackfillApplyOutcome> {
  const unchanged: DriverClaimBackfillApplyOutcome = {
    applied: false,
    transactionWritten: false,
    fuelEntryWritten: false,
    signed: false,
    fuelEntryId: candidate.fuelEntryId,
    stationId: candidate.stationId,
    stationName: candidate.stationName,
  };

  const tx = await deps.get(`transaction:${candidate.transactionId}`);
  if (!tx || typeof tx !== "object") throw new Error("transaction disappeared");
  if (!isDriverClaimFill(tx)) return unchanged;

  // The station must still be the one this fill is linked to (or claims).
  const linkedStationId = txLinkedStationId(tx);
  if (linkedStationId && linkedStationId !== candidate.stationId) return unchanged;
  if (!linkedStationId && driverClaimStationId(tx) !== candidate.stationId) return unchanged;
  const station = await deps.get(`station:${candidate.stationId}`);
  if (!isUsableVerifiedStation(station, candidate.organizationId)) {
    throw new Error("station is no longer a usable verified station");
  }

  const fuelEntry = await deps.findEntry(tx);
  const fresh = buildDriverClaimBackfillCandidate(tx, station!, fuelEntry, candidate.transactionId);
  if (!fresh) return unchanged;

  const claimStation: VerifiedClaimStation = {
    id: text(station!.id) || fresh.stationId,
    name: text(station!.name ?? station!.stationName) || null,
    address: text(station!.address) || null,
    status: "verified",
  };

  // ── Prepare BOTH writes before touching the database ──────────────────────────────────────
  const txToSave = fresh.missing.includes("transaction") ? { ...tx } : null;
  if (txToSave) {
    linkTransactionToVerifiedStation(txToSave, claimStation, {
      method: fresh.verificationMethod,
      stationLocation: fresh.stationLocation,
    });
  }

  let entryToSave: Record<string, unknown> | null = null;
  let signed = false;
  if (fuelEntry && fresh.missing.includes("fuelEntry")) {
    entryToSave = { ...fuelEntry };
    linkFuelEntryToVerifiedStation(entryToSave, claimStation, {
      method: fresh.verificationMethod,
      stationLocation: fresh.stationLocation,
    });

    const confidence = fuelLogic.calculateConfidenceScore(entryToSave, station);
    entryToSave.metadata = {
      ...metaOf(entryToSave),
      auditConfidenceScore: confidence.score,
      auditConfidenceBreakdown: confidence.breakdown,
      isHighlyTrusted: confidence.isHighlyTrusted,
    };

    const signature = await deps.sign(entryToSave);
    if (signature) {
      entryToSave.signature = signature;
      entryToSave.signedAt = deps.now().toISOString();
      signed = true;
    } else {
      // The station fields changed, so an old seal would no longer match: drop it, never fake one.
      delete entryToSave.signature;
      delete entryToSave.signedAt;
      console.log(
        `[DriverClaimBackfill] linked fuel_entry ${text(entryToSave.id)} unsigned — AUDIT_HMAC_SECRET is not set in this environment`,
      );
    }
  }

  // ── Write fuel entry first, transaction last ──────────────────────────────────────────────
  if (entryToSave) {
    await deps.set(`fuel_entry:${text(entryToSave.id)}`, entryToSave);
  }
  if (txToSave) {
    await deps.set(`transaction:${candidate.transactionId}`, txToSave);
  }

  if (entryToSave) await deps.sync(entryToSave);

  return {
    applied: true,
    transactionWritten: Boolean(txToSave),
    fuelEntryWritten: Boolean(entryToSave),
    signed,
    fuelEntryId: entryToSave ? text(entryToSave.id) : fresh.fuelEntryId,
    stationId: fresh.stationId,
    stationName: fresh.stationName,
  };
}

/**
 * Run the repair. Without `apply: true` nothing is written — the full candidate list is
 * returned so it can be reviewed first.
 */
export async function runDriverClaimStationBackfill(opts: {
  apply?: boolean;
  organizationId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  limit?: number;
  /** Same role as PersistFuelEntryOptions.stamp — org stamping in the HTTP path. */
  stamp?: (record: Record<string, unknown>) => Record<string, unknown>;
  /** Test seam — defaults to the live fleet tables + the edge audit signer. */
  io?: DriverClaimBackfillIo;
} = {}): Promise<DriverClaimBackfillResult> {
  const scan = await scanDriverClaimBackfill(opts);
  const result: DriverClaimBackfillResult = {
    dryRun: opts.apply !== true,
    scan,
    applied: [],
    failed: [],
  };
  if (!result.dryRun) {
    const io = opts.io ?? productionBackfillIo(opts.stamp);
    for (const candidate of scan.candidates) {
      try {
        const outcome = await applyDriverClaimBackfillCandidate(candidate, io);
        if (!outcome.applied) continue;
        result.applied.push({
          transactionId: candidate.transactionId,
          fuelEntryId: outcome.fuelEntryId,
          stationId: outcome.stationId,
          stationName: outcome.stationName,
          transactionWritten: outcome.transactionWritten,
          fuelEntryWritten: outcome.fuelEntryWritten,
          signed: outcome.signed,
        });
      } catch (e) {
        result.failed.push({
          transactionId: candidate.transactionId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }
  return result;
}

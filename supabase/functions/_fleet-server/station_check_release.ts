/**
 * Dominion Fuel revamp S1 — Station check database calls and the release job
 * (docs/plans/dominion-fuel-revamp.md §7, §8.1).
 *
 * POST /fuel/station-check-release/run    scheduler only (fleet-fuel-cron, every minute)
 * POST /fuel/station-check-backfill/run   service role only: holds today's waiting fills
 *
 * A release clears a fill's station hold and records Roam's answer on it
 * (metadata.stationCheck). Photo fills then go through the full auto-approve again, against the
 * station Roam picked; every other fill moves to "Ready to approve" with its other reasons only.
 * Releasing twice changes nothing; a failed release is retried by the queue (8 tries).
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import { authorizeCronOrServiceRole } from "../_shared/authorizeCronOrServiceRole.ts";
import { keyFromFileLink } from "../_shared/objectStorage/fileLink.ts";
import {
  decideFillStation,
  holdMeta,
  NOT_A_STATION_PROBLEM,
  openCheckArgs,
  pumpPhotoKey,
  STATION_PROBLEM,
  type NearbyPlace,
  type OpenCheckArgs,
  type StationDecision,
} from "./fuel_station_check.ts";
import { linkTransactionToVerifiedStation, type VerifiedClaimStation } from "./fuel_driver_claim_station.ts";
import { isAutoApproveCandidate } from "./fuel_auto_approve.ts";
import { claimPendingTransaction, releaseTransactionClaim, stillHoldsClaim } from "./fuel_review_claim.ts";

type Rec = Record<string, unknown>;

function places() {
  return getServiceClient().schema("places");
}

// ---------- database calls ----------

export async function nearbyFuelPlaces(lat: number, lng: number, radiusM: number, statuses: string[]): Promise<NearbyPlace[]> {
  const { data, error } = await places().rpc("nearby", {
    p_lat: lat,
    p_lng: lng,
    p_radius_m: radiusM,
    p_match_profile: "fuel",
    p_statuses: statuses,
  });
  if (error) throw new Error(`nearby stations: ${error.message}`);
  return ((data || []) as Rec[]).map((r) => ({
    id: String(r.id),
    name: String(r.name || ""),
    status: String(r.status || ""),
    effective_geofence_m: Number(r.effective_geofence_m) || 150,
    distance_m: Number(r.distance_m) || 0,
  }));
}

export async function openOrJoinStationCheck(a: OpenCheckArgs): Promise<string> {
  const { data, error } = await places().rpc("open_or_join_station_check", {
    p_source: "fleet_fill",
    p_ref_id: a.refId,
    p_organization_id: a.organizationId,
    p_lat: a.lat,
    p_lng: a.lng,
    p_accuracy_m: a.accuracyM,
    p_place_id: a.placeId,
    p_why: a.why,
    p_photo_key: a.photoKey,
    p_hand_review: a.handReview,
    p_gps_doubt: a.gpsDoubt,
  });
  if (error) throw new Error(`station check: ${error.message}`);
  return String(data);
}

const getStation = async (id: string) => (await kv.get(`station:${id}`)) as Rec | null;

/** The one station decision every fuel path uses (auto-approve, Fleet approve, backfill). */
export function decideStation(tx: Rec): Promise<StationDecision> {
  return decideFillStation(tx, {
    getStation,
    nearby: nearbyFuelPlaces,
    organizationId: String(tx.organizationId || "") || null,
  });
}

/**
 * Hold a fill for a Station check: open or join the check, then put the hold on the fill.
 * Returns the metadata to merge; the caller saves the fill.
 */
export async function holdForStationCheck(
  tx: Rec,
  d: Extract<StationDecision, { kind: "hold" }>,
  nowIso: string,
): Promise<Rec> {
  const checkId = await openOrJoinStationCheck(openCheckArgs(tx, d, pumpPhotoKey(tx, keyFromFileLink)));
  return holdMeta(d.why, checkId, nowIso);
}

/**
 * A driver's photo fill saved with every number already read on the phone (nothing left for the photo
 * reader): the same station decision, made as it is saved. `wait` = save it Pending and stop there.
 * If the station can't be looked up, the fill is still saved; approving it asks again.
 */
export async function stationOnArrival(
  tx: Rec,
  organizationId: string | null,
  nowIso: string,
  deps: { decide: typeof decideStation; hold: typeof holdForStationCheck } = { decide: decideStation, hold: holdForStationCheck },
): Promise<{ tx: Rec; station: VerifiedClaimStation | null; wait: boolean }> {
  const fill: Rec = { ...tx, organizationId: organizationId || tx.organizationId, metadata: { ...((tx.metadata as Rec) || {}) } };
  try {
    const d = await deps.decide(fill);
    if (d.kind === "verified") {
      linkTransactionToVerifiedStation(fill, d.station, { method: d.method });
      return { tx: fill, station: d.station, wait: false };
    }
    if (d.kind === "hold") {
      const held = await deps.hold(fill, d, nowIso);
      fill.metadata = { ...(fill.metadata as Rec), ...held, decisionReason: "HOLD_STATION" };
    }
  } catch (e) {
    console.error(`[station-on-arrival] ${String(tx.id)}:`, e instanceof Error ? e.message : e);
  }
  return { tx: fill, station: null, wait: true };
}

// ---------- release job ----------

export type ReleaseRow = {
  release_id: string;
  item_id: string;
  attempts: number;
  source: string;
  ref_id: string;
  organization_id: string | null;
  check_id: string;
  resolution: string;
  resolved_place_id: string | null;
  hand_review: boolean;
};

export type ReleaseDeps = {
  claimRows: (limit: number) => Promise<ReleaseRow[]>;
  finish: (releaseId: string, ok: boolean, error?: string) => Promise<void>;
  load: (id: string) => Promise<Rec | null>;
  save: (tx: Rec) => Promise<void>;
  claimFill: (id: string) => Promise<string | null>;
  stillHolds: (id: string, token: string) => Promise<boolean>;
  releaseFill: (id: string, token: string) => Promise<void>;
  getStation: (id: string) => Promise<Rec | null>;
  /** Full auto-approve for a photo fill (resolved station read from metadata.stationCheck). */
  autoApprove: (tx: Rec) => Promise<unknown>;
  now: () => Date;
};

const STATION_PROBLEMS = new Set([
  "Not at a verified station",
  "Held for station check",
  STATION_PROBLEM,
]);

/** The fill with Roam's answer on it and the hold taken off. Pure. */
export function releasedFill(tx: Rec, row: ReleaseRow, station: Rec | null, nowIso: string): Rec {
  const m = (tx.metadata && typeof tx.metadata === "object" ? tx.metadata : {}) as Rec;
  const check = m.autoApproveCheck && typeof m.autoApproveCheck === "object" ? (m.autoApproveCheck as Rec) : null;
  const problems = Array.isArray(check?.problems)
    ? (check!.problems as unknown[]).map(String).filter((p) => !STATION_PROBLEMS.has(p))
    : [];
  if (row.resolution === "not_a_station") problems.push(NOT_A_STATION_PROBLEM);
  const next: Rec = {
    ...tx,
    metadata: {
      ...m,
      stationGateHold: false,
      holdReason: undefined,
      holdTimestamp: undefined,
      gateReason: undefined,
      stationCheck: {
        checkId: row.check_id,
        resolution: row.resolution,
        placeId: row.resolved_place_id,
        at: nowIso,
      },
      ...(check ? { autoApproveCheck: { ...check, problems } } : {}),
    },
  };
  delete next.reviewClaim;
  if (station && row.resolved_place_id && String(station.status || "").toLowerCase() === "verified") {
    linkTransactionToVerifiedStation(next, {
      id: row.resolved_place_id,
      name: String(station.name || "") || null,
      address: String(station.address || "") || null,
      status: "verified",
    }, { method: "roam_station_check" });
  }
  return next;
}

export async function runStationCheckRelease(
  deps: ReleaseDeps,
  limit = 20,
): Promise<{ claimed: number; released: number; failed: number }> {
  const rows = await deps.claimRows(limit);
  let released = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      if (row.source !== "fleet_fill") {
        // Price reports at a pending station are re-checked by places.price_engine_on_verified.
        await deps.finish(row.release_id, true);
        released++;
        continue;
      }
      const tx = await deps.load(row.ref_id);
      if (!tx || String(tx.status || "").toLowerCase() !== "pending") {
        await deps.finish(row.release_id, true); // already decided or gone: nothing to release
        released++;
        continue;
      }
      const token = await deps.claimFill(row.ref_id);
      if (!token) {
        await deps.finish(row.release_id, false, "fill is being decided right now");
        failed++;
        continue;
      }
      let saved = false;
      try {
        const current = await deps.load(row.ref_id);
        if (!current || String(current.status || "").toLowerCase() !== "pending") {
          await deps.finish(row.release_id, true);
          released++;
          continue;
        }
        const station = row.resolved_place_id ? await deps.getStation(row.resolved_place_id) : null;
        const next = releasedFill(current, row, station, deps.now().toISOString());
        if (!(await deps.stillHolds(row.ref_id, token))) throw new Error("lost the fill claim");
        await deps.save(next); // the save also drops our claim (no reviewClaim on `next`)
        saved = true;
        if (isAutoApproveCandidate(next) && row.resolution !== "not_a_station") {
          await deps.autoApprove(next);
        }
      } finally {
        if (!saved) await deps.releaseFill(row.ref_id, token);
      }
      await deps.finish(row.release_id, true);
      released++;
    } catch (e) {
      failed++;
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[station-check-release] ${row.release_id}: ${msg}`);
      await deps.finish(row.release_id, false, msg).catch(() => undefined);
    }
  }
  return { claimed: rows.length, released, failed };
}

function productionReleaseDeps(autoApprove: (tx: Rec) => Promise<unknown>): ReleaseDeps {
  return {
    claimRows: async (limit) => {
      const { data, error } = await places().rpc("station_check_release_claim", { p_limit: limit });
      if (error) throw new Error(`claim failed: ${error.message}`);
      return (data || []) as ReleaseRow[];
    },
    finish: async (releaseId, ok, error) => {
      const { error: e } = await places().rpc("station_check_release_finish", {
        p_release_id: releaseId,
        p_ok: ok,
        p_error: error ?? null,
      });
      if (e) console.warn(`[station-check-release] finish ${releaseId}: ${e.message}`);
    },
    load: async (id) => (await kv.get(`transaction:${id}`)) as Rec | null,
    save: (tx) => kv.set(`transaction:${String(tx.id)}`, tx),
    claimFill: (id) => claimPendingTransaction(id),
    stillHolds: stillHoldsClaim,
    releaseFill: releaseTransactionClaim,
    getStation,
    autoApprove,
    now: () => new Date(),
  };
}

// ---------- backfill ----------

const on = (v: unknown) => v === true || v === "true";

/** A waiting fuel fill with no verified station and no Roam answer yet. Pure. */
export function needsStationCheck(tx: Rec): boolean {
  const cat = String(tx.category || "");
  if (cat !== "Fuel" && cat !== "Fuel Reimbursement") return false;
  if (String(tx.status || "").toLowerCase() !== "pending") return false;
  const m = (tx.metadata && typeof tx.metadata === "object" ? tx.metadata : {}) as Rec;
  if (m.stationCheck || m.stationCheckId) return false;
  if (m.locationStatus === "verified" && (m.matchedStationId || tx.matchedStationId)) return false;
  if (m.fillGroupId || on(m.awaitingCashStatement) || on(m.splitWaitingForRead)) return false;
  return true;
}

async function backfill(limit: number): Promise<{ looked: number; held: number; linked: number }> {
  // Same 180-day lookback as the Review Queue; one-off job, ids only.
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await getServiceClient()
    .from("fleet_transactions")
    .select("id")
    .eq("status", "Pending")
    .in("category", ["Fuel", "Fuel Reimbursement"])
    .gte("date", since)
    .order("date", { ascending: true })
    .limit(limit);
  if (error) throw new Error(`backfill list: ${error.message}`);
  let held = 0;
  let linked = 0;
  for (const r of (data || []) as Rec[]) {
    const id = String(r.id);
    const tx = (await kv.get(`transaction:${id}`)) as Rec | null;
    if (!tx || !needsStationCheck(tx)) continue;
    const d = await decideStation(tx);
    if (d.kind === "verified") {
      linkTransactionToVerifiedStation(tx, d.station, { method: d.method });
      await kv.set(`transaction:${id}`, tx);
      linked++;
    } else if (d.kind === "hold") {
      const extra = await holdForStationCheck(tx, d, new Date().toISOString());
      const current = (await kv.get(`transaction:${id}`)) as Rec | null;
      if (!current || String(current.status || "").toLowerCase() !== "pending" || current.reviewClaim) continue;
      await kv.set(`transaction:${id}`, { ...current, metadata: { ...(current.metadata as Rec), ...extra } });
      held++;
    }
  }
  return { looked: (data || []).length, held, linked };
}

// deno-lint-ignore no-explicit-any
export function registerStationCheckRoutes(app: Hono<any>, BASE_PATH: string, autoApprove: (tx: Rec) => Promise<unknown>): void {
  app.post(`${BASE_PATH}/fuel/station-check-release/run`, async (c: Context) => {
    const auth = await authorizeCronOrServiceRole(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      const result = await runStationCheckRelease(productionReleaseDeps(autoApprove));
      return c.json({ success: true, ...result });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[station-check-release] run failed", msg);
      return c.json({ error: msg }, 500);
    }
  });

  app.post(`${BASE_PATH}/fuel/station-check-backfill/run`, async (c: Context) => {
    const auth = await authorizeCronOrServiceRole(c.req.raw);
    if (!auth.ok) return c.json({ error: auth.error }, auth.status);
    try {
      return c.json({ success: true, ...(await backfill(500)) });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[station-check-backfill] failed", msg);
      return c.json({ error: msg }, 500);
    }
  });
}

/**
 * Dominion Fuel revamp S1 — Station check database calls and the release job
 * (docs/plans/dominion-fuel-revamp.md §7, §8.1).
 *
 * POST /fuel/station-check-release/run    scheduler only (fleet-fuel-cron, every minute)
 *
 * Fills are not held any more: a check is opened when several good fills agree on a spot with no
 * station (fleet.open_new_station_checks, daily). A release records Roam's answer on fills still
 * waiting, and clears an older hold (metadata.stationCheck). Photo fills then go through the full auto-approve again, against the
 * station Roam picked; every other fill moves to "Ready to approve" with its other reasons only.
 * Releasing twice changes nothing; a failed release is retried by the queue (8 tries).
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import { authorizeCronOrServiceRole } from "../_shared/authorizeCronOrServiceRole.ts";
import {
  decideFillStation,
  leaveStationBlank,
  NOT_A_STATION_PROBLEM,
  type StationDecision,
  UNSURE_PROBLEM,
} from "./fuel_station_check.ts";
import { getStation, nearbyFuelPlaces } from "./fuel_places_near.ts";
import { linkTransactionToVerifiedStation, type VerifiedClaimStation } from "./fuel_driver_claim_station.ts";
import { isAutoApproveCandidate } from "./fuel_auto_approve.ts";
import { isRoamCheckingStation } from "./fuel_review_guards.ts";
import { claimPendingTransaction, releaseTransactionClaim, stillHoldsClaim } from "./fuel_review_claim.ts";

type Rec = Record<string, unknown>;

function places() {
  return getServiceClient().schema("places");
}

/** The one station decision every fuel path uses. */
export function decideStation(tx: Rec): Promise<StationDecision> {
  return decideFillStation(tx, { getStation, nearby: nearbyFuelPlaces });
}

/**
 * A driver's photo fill saved with every number already read on the phone (nothing left for the photo
 * reader): the same station decision, made as it is saved. Not sure = no station on it, and it goes on
 * like any other fill. `wait` = Roam still has it open in a Station check, or the station couldn't be
 * looked up: save it Pending and stop there; approving it asks again.
 */
export async function stationOnArrival(
  tx: Rec,
  organizationId: string | null,
  nowIso: string,
  decide: typeof decideStation = decideStation,
): Promise<{ tx: Rec; station: VerifiedClaimStation | null; wait: boolean }> {
  const fill: Rec = { ...tx, organizationId: organizationId || tx.organizationId, metadata: { ...((tx.metadata as Rec) || {}) } };
  if (isRoamCheckingStation(fill as never)) return { tx: fill, station: null, wait: true };
  try {
    const d = await decide(fill);
    if (d.kind === "verified") {
      linkTransactionToVerifiedStation(fill, d.station, { method: d.method });
      return { tx: fill, station: d.station, wait: false };
    }
    leaveStationBlank(fill, d, nowIso);
    return { tx: fill, station: null, wait: false };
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
  "Waiting for Roam to check the station",
  UNSURE_PROBLEM,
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
      stationUnsure: undefined,
      ...(m.verificationMethod === "gps_not_sure" ? { verificationMethod: undefined } : {}),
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
        if (isAutoApproveCandidate(next)) {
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
      const { data, error } = await getServiceClient().schema("places").rpc("station_check_release_claim", { p_limit: limit });
      if (error) throw new Error(`claim failed: ${error.message}`);
      return (data || []) as ReleaseRow[];
    },
    finish: async (releaseId, ok, error) => {
      const { error: e } = await getServiceClient().schema("places").rpc("station_check_release_finish", {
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
}

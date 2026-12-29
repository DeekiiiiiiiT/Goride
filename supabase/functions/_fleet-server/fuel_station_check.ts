/**
 * Which station a fuel fill was at, decided by Roam, never by the company, the phone or the driver.
 *
 *  1. Roam already closed a Station check for this fill (metadata.stationCheck): use its station,
 *     or "not a station".
 *  2. The phone's readings agree on one spot where the car stood (surePoint), and one checked,
 *     verified station is there with no other close by (sureStation): that station.
 *  3. Anything else: blank. Nobody is asked and the fill is not held: it is approved, by itself or
 *     by the company, on its money and photos alone.
 *
 * Pure apart from the injected lookups. Money, litres and odometer are never touched here.
 */
import { type NotSure, SURE_PIN_M, surePoint, sureStation } from "../../../packages/fuel-core/src/fillGps.ts";
import type { VerifiedClaimStation } from "./fuel_driver_claim_station.ts";

type Rec = Record<string, unknown>;

/** Far enough to see every station that could be mixed up with the one at the pin. */
export const NEARBY_M = SURE_PIN_M * 2;

export type NearbyPlace = {
  id: string;
  name: string;
  status: string;
  pin_state: string;
  effective_geofence_m: number;
  distance_m: number;
};

export type StationDecision =
  | { kind: "verified"; station: VerifiedClaimStation; method: string; distanceM?: number }
  | { kind: "not_a_station" }
  | { kind: "blank"; why: NotSure; placeId: string | null };

export type StationDecisionDeps = {
  getStation: (stationId: string) => Promise<Rec | null | undefined>;
  /** places.nearby with p_match_profile 'fuel', nearest first. */
  nearby: (lat: number, lng: number, radiusM: number, statuses: string[]) => Promise<NearbyPlace[]>;
};

function text(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

function meta(tx: Rec): Rec {
  const m = tx.metadata;
  return m && typeof m === "object" ? (m as Rec) : {};
}

export type StationCheckOutcome = {
  checkId: string;
  resolution: "linked" | "verified" | "added" | "not_a_station";
  placeId: string | null;
  at: string;
};

/** Roam's recorded answer for this fill, or null. */
export function stationCheckOutcome(tx: Rec): StationCheckOutcome | null {
  const s = meta(tx).stationCheck;
  if (!s || typeof s !== "object") return null;
  const o = s as Rec;
  const resolution = text(o.resolution);
  if (!["linked", "verified", "added", "not_a_station"].includes(resolution)) return null;
  return {
    checkId: text(o.checkId),
    resolution: resolution as StationCheckOutcome["resolution"],
    placeId: text(o.placeId) || null,
    at: text(o.at),
  };
}

function asStation(s: Rec, id: string): VerifiedClaimStation {
  return {
    id: text(s.id) || id,
    name: text(s.name ?? s.stationName) || null,
    address: text(s.address) || null,
    status: "verified",
    organizationId: text(s.organizationId ?? s.organization_id) || null,
  };
}

/** A lookup that fails throws: a station is never called blank because the database was busy. */
export async function decideFillStation(tx: Rec, deps: StationDecisionDeps): Promise<StationDecision> {
  const verified = async (id: string) => {
    const s = await deps.getStation(id);
    return s && text(s.status).toLowerCase() === "verified" ? asStation(s, id) : null;
  };

  const outcome = stationCheckOutcome(tx);
  if (outcome?.resolution === "not_a_station") return { kind: "not_a_station" };
  if (outcome?.placeId) {
    const station = await verified(outcome.placeId);
    if (station) return { kind: "verified", station, method: "roam_station_check" };
  }

  const point = surePoint(meta(tx).locationMetadata);
  if ("why" in point) return { kind: "blank", why: point.why, placeId: null };

  const near = await deps.nearby(point.lat, point.lng, NEARBY_M, ["verified", "pending", "learnt"]);
  const sure = sureStation(near.map((p) => ({
    id: p.id,
    status: p.status,
    pinChecked: p.pin_state === "confirmed",
    distanceM: p.distance_m,
  })));
  if ("why" in sure) return { kind: "blank", why: sure.why, placeId: sure.stationId ?? null };
  const hit = near.find((p) => p.id === sure.stationId)!;
  if (hit.distance_m > hit.effective_geofence_m) return { kind: "blank", why: "no_station", placeId: null };
  const station = await verified(sure.stationId);
  if (!station) return { kind: "blank", why: "no_station", placeId: null };
  return { kind: "verified", station, method: "gps_sure", distanceM: Math.round(hit.distance_m) };
}

/** Older words for a fill with no station; only a fill Roam can't approve by itself still says the second. */
export const UNSURE_PROBLEM = "Roam isn't sure which station this was";
export const NOT_A_STATION_PROBLEM = "Roam couldn't match this fill to a station";

/** A fill with no station: any link it arrived with goes, and why is kept. Mutates `tx`. */
export function leaveStationBlank(tx: Rec, d: Exclude<StationDecision, { kind: "verified" }>, nowIso: string): void {
  const why: NotSure = d.kind === "blank" ? d.why : "no_station";
  const placeId = d.kind === "blank" ? d.placeId : null;
  delete tx.matchedStationId;
  delete tx.vendor;
  const m: Rec = {
    ...meta(tx),
    locationStatus: "unknown",
    verificationMethod: "gps_not_sure",
    stationUnsure: { why, ...(placeId ? { placeId } : {}), at: nowIso },
  };
  delete m.matchedStationId;
  delete m.stationLocation;
  tx.metadata = m;
}

/** Roam looked at this fill and wasn't sure, and nothing has named its station since. */
export function isLeftBlank(fill: Rec): boolean {
  const m = meta(fill);
  return m.verificationMethod === "gps_not_sure" && !fill.matchedStationId && !m.matchedStationId;
}

/** The photo key Dominion may sign for 10 minutes (never the address itself). */
export function pumpPhotoKey(tx: Rec, keyFromLink: (url: string) => string | null): string | null {
  const m = meta(tx);
  for (const v of [tx.receiptUrl, m.pumpPhotoUrl, m.receiptUrl]) {
    const url = text(v);
    if (!url) continue;
    const key = keyFromLink(url);
    if (key) return key;
  }
  return null;
}

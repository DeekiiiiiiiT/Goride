/**
 * Dominion Fuel revamp S1 — which station a fuel fill was at, decided by Roam, never by the
 * company (docs/plans/dominion-fuel-revamp.md §6 Rule 1, §8.1).
 *
 * Order:
 *  1. Roam already closed a Station check for this fill (metadata.stationCheck): use its station,
 *     or "not a station" (the company then decides the rest).
 *  1b. The phone's readings can't be trusted (weak, moving, or the two photos disagree): held, with
 *     the reason. Nobody asks the driver.
 *  2. The driver's claim of a verified station.
 *  3. GPS (accuracy ≤ GPS_CLEAR_M): a verified station whose fence holds the spot.
 *  Anything else is held for a Station check: at a pending station, near a station but outside
 *  its fence, no station near, or GPS unclear.
 *
 * Pure apart from the injected lookups. Money, litres and odometer are never touched here.
 */
import { type GpsDoubt, gpsDoubt } from "../../../packages/fuel-core/src/fillGps.ts";
import {
  readDriverClaim,
  resolveDriverClaimStation,
  type VerifiedClaimStation,
} from "./fuel_driver_claim_station.ts";

type Rec = Record<string, unknown>;

export const GPS_CLEAR_M = 100;
export const NEARBY_M = 1000;
export const PENDING_JOIN_M = 150;

export type StationCheckWhy = "pending_station" | "outside_fence" | "no_station" | "gps_unclear";

export type NearbyPlace = {
  id: string;
  name: string;
  status: string;
  effective_geofence_m: number;
  distance_m: number;
};

export type StationDecision =
  | { kind: "verified"; station: VerifiedClaimStation; method: string }
  | { kind: "not_a_station" }
  | {
    kind: "hold";
    why: StationCheckWhy;
    placeId: string | null;
    lat: number | null;
    lng: number | null;
    accuracyM: number | null;
    /** Why the phone's location can't be trusted, when that is the reason. */
    gpsDoubt?: GpsDoubt | null;
  };

export type StationDecisionDeps = {
  getStation: (stationId: string) => Promise<Rec | null | undefined>;
  /** places.nearby with p_match_profile 'fuel', nearest first. */
  nearby: (lat: number, lng: number, radiusM: number, statuses: string[]) => Promise<NearbyPlace[]>;
  organizationId?: string | null;
};

function text(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

function meta(tx: Rec): Rec {
  const m = tx.metadata;
  return m && typeof m === "object" ? (m as Rec) : {};
}

/** The phone's GPS fix on the fill, or nulls. */
export function fillSpot(tx: Rec): { lat: number | null; lng: number | null; accuracyM: number | null } {
  const m = meta(tx);
  const loc = (m.locationMetadata && typeof m.locationMetadata === "object" ? m.locationMetadata : {}) as Rec;
  const lat = Number(loc.lat ?? m.lat ?? tx.lat);
  const lng = Number(loc.lng ?? m.lng ?? tx.lng);
  const acc = Number(loc.accuracy ?? m.gpsAccuracy);
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0;
  return {
    lat: ok ? lat : null,
    lng: ok ? lng : null,
    accuracyM: Number.isFinite(acc) && acc >= 0 ? acc : null,
  };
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

export async function decideFillStation(tx: Rec, deps: StationDecisionDeps): Promise<StationDecision> {
  const spot = fillSpot(tx);
  const hold = (why: StationCheckWhy, placeId: string | null = null): StationDecision => ({
    kind: "hold",
    why,
    placeId,
    ...spot,
  });

  // 1. Roam's answer wins.
  const outcome = stationCheckOutcome(tx);
  if (outcome?.resolution === "not_a_station") return { kind: "not_a_station" };
  if (outcome?.placeId) {
    const s = await deps.getStation(outcome.placeId).catch(() => null);
    if (s && text(s.status).toLowerCase() === "verified") {
      return { kind: "verified", station: asStation(s, outcome.placeId), method: "roam_station_check" };
    }
  }

  // 1b. A location Roam can't trust names no station, whatever the phone said it was inside.
  const doubt = gpsDoubt(meta(tx).locationMetadata);
  if (doubt) return { kind: "hold", why: "gps_unclear", placeId: null, ...spot, gpsDoubt: doubt };

  // 2. The driver's claim of a verified station.
  const claim = await resolveDriverClaimStation(tx, { getStation: deps.getStation, organizationId: deps.organizationId });
  if (claim.station) return { kind: "verified", station: claim.station, method: "driver_gps_claim" };

  // The driver picked a station that is not verified yet: that station's check.
  const claimedId = text(readDriverClaim(tx)?.stationId);
  if (claimedId && claim.reason === "station_not_verified") {
    const s = await deps.getStation(claimedId).catch(() => null);
    const status = text(s?.status).toLowerCase();
    if (status === "pending" || status === "learnt") return hold("pending_station", claimedId);
  }

  // 3. GPS.
  if (spot.lat == null || spot.lng == null) return hold("gps_unclear");
  if (spot.accuracyM != null && spot.accuracyM > GPS_CLEAR_M) return hold("gps_unclear");

  const near = await deps.nearby(spot.lat, spot.lng, NEARBY_M, ["verified", "pending", "learnt"]);
  const inFence = near.find((p) => p.status === "verified" && p.distance_m <= p.effective_geofence_m);
  if (inFence) {
    const s = await deps.getStation(inFence.id).catch(() => null);
    if (s && text(s.status).toLowerCase() === "verified") {
      return { kind: "verified", station: asStation(s, inFence.id), method: "gps_geofence" };
    }
  }
  const pendingHere = near.find(
    (p) => (p.status === "pending" || p.status === "learnt") &&
      p.distance_m <= Math.max(p.effective_geofence_m || 0, PENDING_JOIN_M),
  );
  if (pendingHere) return hold("pending_station", pendingHere.id);
  if (near.some((p) => p.status === "verified")) return hold("outside_fence");
  return hold("no_station");
}

/** The words Fleet shows on a held fill (code → plain words). */
export const HOLD_REASON_WORDS: Record<StationCheckWhy, string> = {
  pending_station: "Roam is checking this station",
  outside_fence: "Roam is checking this station",
  no_station: "Roam is checking this station",
  gps_unclear: "Roam is checking this station",
};

export const STATION_PROBLEM = "Waiting for Roam to check the station";
export const NOT_A_STATION_PROBLEM = "Roam couldn't match this fill to a station";

/** Metadata for a fill held for a Station check. */
export function holdMeta(why: StationCheckWhy, checkId: string | null, nowIso: string): Rec {
  return {
    stationGateHold: true,
    holdReason: `station_check:${why}`,
    holdTimestamp: nowIso,
    stationCheckId: checkId || undefined,
    gateReason: HOLD_REASON_WORDS[why],
  };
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

export type OpenCheckArgs = {
  refId: string;
  organizationId: string | null;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  placeId: string | null;
  why: StationCheckWhy;
  photoKey: string | null;
  handReview: boolean;
  gpsDoubt: GpsDoubt | null;
};

/** Args for places.open_or_join_station_check from a held decision. */
export function openCheckArgs(
  tx: Rec,
  d: Extract<StationDecision, { kind: "hold" }>,
  photoKey: string | null,
): OpenCheckArgs {
  const m = meta(tx);
  return {
    refId: text(tx.id),
    organizationId: text(tx.organizationId) || null,
    lat: d.lat,
    lng: d.lng,
    accuracyM: d.accuracyM,
    placeId: d.placeId,
    why: d.why,
    photoKey,
    handReview: m.handReview === true || m.handReview === "true",
    gpsDoubt: d.gpsDoubt ?? null,
  };
}

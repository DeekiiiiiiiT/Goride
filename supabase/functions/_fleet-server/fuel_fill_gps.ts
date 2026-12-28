/**
 * The location readings a phone sends with a fill (metadata.gpsLog).
 *
 * The server works the fill's spot out again from them, so the phone's own answer is never the
 * proof. The readings then leave the fill: they are kept apart in fleet.fill_gps (server only,
 * readings deleted after 30 days), because a company never needs its driver's track.
 */
import { evidenceFrom, type FillPhoto, readGpsLog, surePoint } from "../../../packages/fuel-core/src/fillGps.ts";
import { keyFromFileLink } from "../_shared/objectStorage/fileLink.ts";
import { captureIdOf } from "./fuel_offline_fill.ts";
import { pumpPhotoKey } from "./fuel_station_check.ts";
import { getServiceClient } from "./service_client.ts";

type Rec = Record<string, unknown>;

export type FillGpsRow = {
  capture_id: string;
  ref_id: string;
  organization_id: string | null;
  user_id: string | null;
  filled_on: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  why: string | null;
  readings: unknown;
  photo_key: string | null;
};

const obj = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});

/**
 * Take the readings off a phone fill (both halves of a split share them) and judge its spot.
 * What an older app says about the station (its own guess) is dropped too. Mutates the fills.
 * Null when it isn't a phone fill.
 */
export function takeFillGps(
  fills: Rec[],
  who: { organizationId: string | null; userId: string | null },
  today: string,
): FillGpsRow | null {
  const [main] = fills;
  const captureId = main && captureIdOf(main);
  if (!captureId) return null;
  const log = readGpsLog(obj(main.metadata).gpsLog);
  const wanted: FillPhoto = obj(obj(obj(main.metadata).locationMetadata).evidence).wanted === "odometer" ? "odometer" : "pump";
  for (const f of fills) {
    const m: Rec = { ...obj(f.metadata) };
    for (const k of ["gpsLog", "driverClaim", "nearbyStationChip", "matchedStationId", "locationStatus", "verificationMethod", "stationCheck", "stationUnsure"]) delete m[k];
    delete f.matchedStationId;
    f.metadata = m;
    const loc = obj(m.locationMetadata);
    if (log) {

      const evidence = evidenceFrom(log, wanted);
      const spot = evidence[wanted];
      if (spot) Object.assign(loc, { lat: spot.lat, lng: spot.lng, accuracy: spot.accuracy, fixAt: spot.fixAt });
      m.locationMetadata = { ...loc, evidence };
    }
    const p = surePoint(m.locationMetadata);
    if ("lat" in p) m.locationMetadata = { ...obj(m.locationMetadata), lat: p.lat, lng: p.lng, accuracy: p.accuracy };
  }
  const point = surePoint(obj(main.metadata).locationMetadata);
  const day = String(main.date || "").slice(0, 10);
  return {
    capture_id: captureId,
    ref_id: String(main.id || captureId),
    organization_id: who.organizationId,
    user_id: who.userId,
    // A day in the future is a wrong phone clock.
    filled_on: /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today ? day : today,
    ...("lat" in point
      ? { lat: point.lat, lng: point.lng, accuracy_m: point.accuracy, why: null }
      : { lat: null, lng: null, accuracy_m: null, why: point.why }),
    readings: log,
    photo_key: pumpPhotoKey(main, keyFromFileLink),
  };
}

/** The same phone fill sent again: the spot judged the first time stays, whatever comes with it. */
export function keepStoredGps(sent: Rec, stored: unknown): void {
  const m = obj(sent.metadata);
  if (!("gpsLog" in m)) return;
  const { gpsLog: _log, driverClaim: _claim, nearbyStationChip: _chip, locationMetadata: _loc, ...rest } = m;
  const loc = obj(obj(stored).metadata).locationMetadata;
  sent.metadata = { ...rest, ...(loc ? { locationMetadata: loc } : {}) };
}

/** Kept once per fill. A failure here never costs the driver the fill. */
export async function keepFillGps(row: FillGpsRow | null): Promise<void> {
  if (!row) return;
  const { error } = await getServiceClient().rpc("fleet_keep_fill_gps", { p: row });
  if (error) console.error(`[fill-gps] ${row.capture_id}: ${error.message}`);
}

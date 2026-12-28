/**
 * Which station a Roam Plug fill was at. The same rule as Roam Driver: worked out here from the
 * phone's readings, and blank when Roam isn't sure. The phone's own answer is never the proof.
 */
import { evidenceFrom, type GpsLog, type NotSure, readGpsLog, surePoint } from "../../../packages/fuel-core/src/fillGps.ts";
import { impossibleTravel } from "../_shared/plugCore.ts";
import { decideFillStation, type StationDecisionDeps } from "../_fleet-server/fuel_station_check.ts";

type Point = { lat: number; lng: number; accuracy: number };
export type PlugLastSpot = { lat: number | null; lng: number | null; created_at: string };
export type PlugFillSpot =
  & { log: GpsLog | null; point: Point | null }
  & ({ station: { id: string; name: string | null }; point: Point } | { why: NotSure | "too_far" });

export async function plugFillStation(
  sent: { gpsLog?: unknown; mockLocation?: unknown },
  filledAt: string,
  last: PlugLastSpot | null,
  nearby: StationDecisionDeps["nearby"],
): Promise<PlugFillSpot> {
  const log = readGpsLog(sent.gpsLog);
  if (!log) return { log: null, point: null, why: "no_reading" };
  if (sent.mockLocation === true) return { log, point: null, why: "mock" };
  const locationMetadata = { evidence: evidenceFrom(log, "pump") };
  const point = surePoint(locationMetadata);
  if ("why" in point) return { log, point: null, why: point.why };
  if (last?.lat != null && last.lng != null && impossibleTravel({ lat: last.lat, lng: last.lng, at: last.created_at }, { ...point, at: filledAt })) {
    return { log, point, why: "too_far" };
  }
  let names = new Map<string, string>();
  const decision = await decideFillStation({ metadata: { locationMetadata } }, {
    nearby: async (...where) => {
      const near = await nearby(...where);
      names = new Map(near.filter((p) => p.status === "verified").map((p) => [p.id, p.name]));
      return near;
    },
    getStation: (id) => Promise.resolve(names.has(id) ? { id, name: names.get(id), status: "verified" } : null),
  });
  if (decision.kind !== "verified") return { log, point, why: decision.kind === "blank" ? decision.why : "no_station" };
  return { log, point, station: { id: decision.station.id, name: decision.station.name ?? null } };
}

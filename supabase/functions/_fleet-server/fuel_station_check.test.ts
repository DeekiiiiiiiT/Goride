import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideFillStation, fillSpot, holdMeta, openCheckArgs, pumpPhotoKey, type NearbyPlace } from "./fuel_station_check.ts";

type Rec = Record<string, unknown>;

const stations: Record<string, Rec> = {
  buds: { id: "buds", name: "Buds", status: "verified" },
  total: { id: "total", name: "TOTAL OLD HARBOUR", status: "pending" },
};

function deps(near: NearbyPlace[]) {
  return {
    getStation: async (id: string) => stations[id] ?? null,
    nearby: async () => near,
    organizationId: "org-a",
  };
}

const kenny: Rec = {
  id: "tx-1",
  organizationId: "org-a",
  category: "Fuel",
  metadata: { locationMetadata: { lat: 17.9451917, lng: -77.07145, accuracy: 8.3 } },
};

Deno.test("Kenny's fill: 252 m from a verified station's 150 m fence → held, outside the fence", async () => {
  const d = await decideFillStation(kenny, deps([
    { id: "buds", name: "Buds", status: "verified", effective_geofence_m: 150, distance_m: 252 },
  ]));
  assertEquals(d.kind, "hold");
  if (d.kind === "hold") {
    assertEquals(d.why, "outside_fence");
    assertEquals(d.placeId, null);
    assertEquals([d.lat, d.lng, d.accuracyM], [17.9451917, -77.07145, 8.3]);
  }
});

Deno.test("inside a verified station's fence → verified by GPS", async () => {
  const d = await decideFillStation(kenny, deps([
    { id: "buds", name: "Buds", status: "verified", effective_geofence_m: 300, distance_m: 252 },
  ]));
  assertEquals(d.kind, "verified");
  if (d.kind === "verified") assertEquals([d.station.id, d.method], ["buds", "gps_geofence"]);
});

Deno.test("driver's claim of a verified station wins over GPS", async () => {
  const tx = { ...kenny, metadata: { ...(kenny.metadata as Rec), driverClaim: { stationId: "buds" } } };
  const d = await decideFillStation(tx, deps([]));
  assertEquals(d.kind, "verified");
  if (d.kind === "verified") assertEquals(d.method, "driver_gps_claim");
});

Deno.test("driver claimed a pending station → that station's check", async () => {
  const tx = { ...kenny, metadata: { ...(kenny.metadata as Rec), driverClaim: { stationId: "total" } } };
  const d = await decideFillStation(tx, deps([]));
  assertEquals(d.kind === "hold" ? [d.why, d.placeId] : d.kind, ["pending_station", "total"]);
});

Deno.test("at a pending station by GPS → that station's check", async () => {
  const d = await decideFillStation(kenny, deps([
    { id: "total", name: "TOTAL", status: "pending", effective_geofence_m: 150, distance_m: 40 },
  ]));
  assertEquals(d.kind === "hold" ? [d.why, d.placeId] : d.kind, ["pending_station", "total"]);
});

Deno.test("no station within 1 km → no station near", async () => {
  const d = await decideFillStation(kenny, deps([]));
  assertEquals(d.kind === "hold" ? d.why : d.kind, "no_station");
});

Deno.test("GPS worse than 100 m, or none → GPS unclear", async () => {
  const fuzzy = { ...kenny, metadata: { locationMetadata: { lat: 18, lng: -76.8, accuracy: 140 } } };
  const none = { ...kenny, metadata: {} };
  const a = await decideFillStation(fuzzy, deps([]));
  const b = await decideFillStation(none, deps([]));
  assertEquals([a.kind === "hold" && a.why, b.kind === "hold" && b.why], ["gps_unclear", "gps_unclear"]);
});

Deno.test("Roam's answer wins: linked station, or not a fuel station", async () => {
  const linked = { ...kenny, metadata: { ...(kenny.metadata as Rec), stationCheck: { checkId: "c1", resolution: "linked", placeId: "buds" } } };
  const notStation = { ...kenny, metadata: { stationCheck: { checkId: "c2", resolution: "not_a_station", placeId: null } } };
  const a = await decideFillStation(linked, deps([]));
  const b = await decideFillStation(notStation, deps([]));
  assertEquals(a.kind === "verified" ? [a.station.id, a.method] : a.kind, ["buds", "roam_station_check"]);
  assertEquals(b.kind, "not_a_station");
});

Deno.test("a location Roam can't trust is held with the reason, even inside a fence or with a claim", async () => {
  const spot = (lat: number, x: Rec = {}) => ({ lat, lng: -77.07145, accuracy: 8, fixAt: `f${lat}`, photoAt: "", readings: 3, agree: 3, ...x });
  const tx = (evidence: Rec, extra: Rec = {}) => ({
    ...kenny,
    metadata: { ...(kenny.metadata as Rec), driverClaim: { stationId: "buds" }, locationMetadata: { lat: 17.9451917, lng: -77.07145, accuracy: 8, evidence: { v: 1, wanted: "pump", ...evidence } }, ...extra },
  });
  const inside = deps([{ id: "buds", name: "Buds", status: "verified", effective_geofence_m: 300, distance_m: 20 }]);
  const apart = await decideFillStation(tx({ pump: spot(17.9451917), odometer: spot(17.947) }), inside);
  assertEquals(apart.kind === "hold" ? [apart.why, apart.gpsDoubt, apart.lat] : apart.kind, ["gps_unclear", "apart", 17.9451917]);
  if (apart.kind === "hold") assertEquals(openCheckArgs(kenny, apart, null).gpsDoubt, "apart");
  const none = await decideFillStation(tx({ odometer: spot(17.9451917) }), inside);
  assertEquals(none.kind === "hold" ? none.gpsDoubt : none.kind, "no_reading");
  const good = await decideFillStation(tx({ pump: spot(17.9451917), odometer: spot(17.9452) }), inside);
  assertEquals(good.kind, "verified");
  // Roam's own answer still wins over the doubt.
  const answered = await decideFillStation(tx({ odometer: spot(17.9451917) }, { stationCheck: { checkId: "c1", resolution: "linked", placeId: "buds" } }), inside);
  assertEquals(answered.kind, "verified");
});

Deno.test("hold metadata and check arguments carry no amount, driver or car", () => {
  const m = holdMeta("outside_fence", "c1", "2026-12-21T10:00:00.000Z");
  assertEquals(m.stationGateHold, true);
  assertEquals(m.holdReason, "station_check:outside_fence");
  const args = openCheckArgs({ ...kenny, amount: 3500, driverId: "d1", vehicleId: "v1" }, {
    kind: "hold", why: "outside_fence", placeId: null, lat: 1, lng: 2, accuracyM: 3,
  }, "k");
  assertEquals(Object.keys(args).sort(), ["accuracyM", "gpsDoubt", "handReview", "lat", "lng", "organizationId", "photoKey", "placeId", "refId", "why"]);
});

Deno.test("photo key comes from the file link, never the address", () => {
  const key = pumpPhotoKey({ receiptUrl: "https://x/functions/v1/file-link?k=abc" }, (u) => (u.includes("k=abc") ? "fuel/abc.jpg" : null));
  assertEquals(key, "fuel/abc.jpg");
  assertEquals(pumpPhotoKey({}, () => "x"), null);
  assertEquals(fillSpot({ metadata: { locationMetadata: { lat: 0, lng: 0 } } }).lat, null);
});

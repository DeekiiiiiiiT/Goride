import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideFillStation, isLeftBlank, leaveStationBlank, type NearbyPlace, pumpPhotoKey } from "./fuel_station_check.ts";
import { keepStoredGps, takeFillGps } from "./fuel_fill_gps.ts";

type Rec = Record<string, unknown>;

const stations: Record<string, Rec> = {
  buds: { id: "buds", name: "Buds", status: "verified" },
  total: { id: "total", name: "TOTAL OLD HARBOUR", status: "pending" },
};
const deps = (near: NearbyPlace[]) => ({
  getStation: (id: string) => Promise.resolve(stations[id] ?? null),
  nearby: () => Promise.resolve(near),
});
const place = (over: Partial<NearbyPlace> = {}): NearbyPlace => ({
  id: "buds", name: "Buds", status: "verified", pin_state: "confirmed", effective_geofence_m: 150, distance_m: 12, ...over,
});

const CAPTURE = "5130cded-7d97-4d0f-9c85-88ce28abcbf1";
const T0 = Date.parse("2026-12-24T15:00:00Z");
/** Ten readings, one a second, on one spot while the pump photo was taken. */
const readings = (over: (i: number) => Rec = () => ({})) =>
  Array.from({ length: 12 }, (_, i) => ({
    lat: 17.9451917, lng: -77.07145, accuracy: 5, speed: 0, atMs: T0 + i * 1000, fixAt: new Date(T0 + i * 1000).toISOString(), ...over(i),
  }));
const fill = (rows: unknown[] = readings(), extra: Rec = {}): Rec => ({
  id: "tx-1",
  category: "Fuel",
  date: "2026-12-24",
  metadata: {
    captureId: CAPTURE,
    locationMetadata: { lat: 1, lng: 2, evidence: { v: 1, wanted: "pump" } },
    gpsLog: { photos: { pump: { opened: T0 + 2000, taken: T0 + 9000 } }, readings: rows },
    ...extra,
  },
});
const taken = (tx: Rec) => {
  const row = takeFillGps([tx], { organizationId: "org-a", userId: "u1" }, "2026-12-27");
  return { tx, row };
};
const why = async (tx: Rec, near: NearbyPlace[]) => {
  const d = await decideFillStation(tx, deps(near));
  return d.kind === "blank" ? d.why : d.kind;
};

Deno.test("a parked car at one checked pin names the station", async () => {
  const { tx, row } = taken(fill());
  const d = await decideFillStation(tx, deps([place()]));
  assertEquals(d.kind === "verified" ? [d.station.id, d.method] : d, ["buds", "gps_sure"]);
  assertEquals([row?.why, row?.capture_id, row?.filled_on], [null, CAPTURE, "2026-12-24"]);
});

Deno.test("unchecked pin, a station too far, one close by, or outside its fence → blank", async () => {
  const { tx } = taken(fill());
  assertEquals(await why(tx, [place({ pin_state: "unchecked" })]), "pin_unchecked");
  assertEquals(await why(tx, [place({ id: "total", status: "pending" })]), "pin_unchecked");
  assertEquals(await why(tx, [place({ distance_m: 60 })]), "no_station");
  assertEquals(await why(tx, []), "no_station");
  assertEquals(await why(tx, [place(), place({ id: "total", status: "pending", distance_m: 40 })]), "close_rival");
  assertEquals(await why(tx, [place({ effective_geofence_m: 10 })]), "no_station");
});

Deno.test("too few readings, none, or a faked spot → blank", async () => {
  assertEquals(await why(taken(fill(readings().slice(0, 3))).tx, [place()]), "few");
  assertEquals(await why(taken(fill([])).tx, [place()]), "no_reading");
  assertEquals(await why(taken(fill(readings(() => ({ mock: true })))).tx, [place()]), "mock");
  assertEquals(await why({ metadata: {} }, [place()]), "no_reading");
});

Deno.test("what the phone says about the station is dropped, and its readings leave the fill", async () => {
  const lie = fill(readings().slice(0, 2), {
    driverClaim: { stationId: "buds" }, matchedStationId: "buds", locationStatus: "verified", nearbyStationChip: "Buds",
    stationCheck: { checkId: "x", resolution: "linked", placeId: "buds" },
    locationMetadata: { lat: 17.9451917, lng: -77.07145, evidence: { v: 1, wanted: "pump", pump: { lat: 17.9451917, lng: -77.07145, accuracy: 3, agree: 50, readings: 50, fixAt: "a", photoAt: "b" } } },
  });
  lie.matchedStationId = "buds";
  const { tx, row } = taken(lie);
  const m = tx.metadata as Rec;
  assertEquals([tx.matchedStationId, m.driverClaim, m.matchedStationId, m.locationStatus, m.stationCheck, m.gpsLog], [undefined, undefined, undefined, undefined, undefined, undefined]);
  assertEquals(await why(tx, [place()]), "few");
  assertEquals([row?.lat, row?.why], [null, "few"]);
});

Deno.test("both halves of a split get the same spot", () => {
  const cash = fill();
  const card: Rec = { id: "e1", metadata: { captureId: CAPTURE } };
  takeFillGps([cash, card], { organizationId: null, userId: null }, "2026-12-27");
  const at = (r: Rec) => ((r.metadata as Rec).locationMetadata as Rec).lat;
  assertEquals([at(cash), at(card)], [17.9451917, 17.9451917]);
});

Deno.test("the same fill sent again keeps the first spot and never brings the readings back", () => {
  const { tx: stored } = taken(fill());
  const again = fill(readings(() => ({ lat: 18.5 })), { driverClaim: { stationId: "total" } });
  keepStoredGps(again, stored);
  const m = again.metadata as Rec;
  assertEquals([m.gpsLog, m.driverClaim, m.captureId], [undefined, undefined, CAPTURE]);
  assertEquals(m.locationMetadata, (stored.metadata as Rec).locationMetadata);
  // An edit from the office carries no readings: nothing is touched.
  const edit: Rec = { metadata: { captureId: CAPTURE, note: "x" } };
  keepStoredGps(edit, stored);
  assertEquals(edit, { metadata: { captureId: CAPTURE, note: "x" } });
});

Deno.test("only phone fills are touched; a date from a wrong phone clock is not kept", () => {
  assertEquals(takeFillGps([{ metadata: { driverClaim: 1 } }], { organizationId: null, userId: null }, "2026-12-27"), null);
  assertEquals(taken({ ...fill(), date: "2031-01-01" }).row?.filled_on, "2026-12-27");
});

Deno.test("Roam's answer wins: linked station, or not a fuel station", async () => {
  const a = await decideFillStation({ metadata: { stationCheck: { checkId: "c1", resolution: "linked", placeId: "buds" } } }, deps([]));
  const b = await decideFillStation({ metadata: { stationCheck: { checkId: "c2", resolution: "not_a_station", placeId: null } } }, deps([]));
  assertEquals(a.kind === "verified" ? [a.station.id, a.method] : a.kind, ["buds", "roam_station_check"]);
  assertEquals(b.kind, "not_a_station");
});

Deno.test("blank takes any station off the fill and holds nothing", () => {
  const tx: Rec = { vendor: "Buds", matchedStationId: "buds", amount: -5, metadata: { matchedStationId: "buds", stationLocation: "x" } };
  leaveStationBlank(tx, { kind: "blank", why: "few", placeId: null }, "now");
  assertEquals(tx, { amount: -5, metadata: { locationStatus: "unknown", verificationMethod: "gps_not_sure", stationUnsure: { why: "few", at: "now" } } });
  assertEquals([isLeftBlank(tx), isLeftBlank({ ...tx, matchedStationId: "buds" }), isLeftBlank({ metadata: {} })], [true, false, false]);
});

Deno.test("photo key comes from the file link, never the address", () => {
  assertEquals(pumpPhotoKey({ receiptUrl: "https://x/functions/v1/file-link?k=abc" }, (u) => (u.includes("k=abc") ? "fuel/abc.jpg" : null)), "fuel/abc.jpg");
  assertEquals(pumpPhotoKey({}, () => "x"), null);
});

import { assertEquals } from "jsr:@std/assert@1";
import { plugFillStation } from "./plug_fill_station.ts";
import type { NearbyPlace } from "../_fleet-server/fuel_station_check.ts";

const T = Date.parse("2026-12-28T15:00:00Z"), AT = new Date(T).toISOString();
const HERE = { lat: 18.0179, lng: -76.8099 };
const log = (n = 12, more: Record<string, unknown> = {}, lat = HERE.lat) => ({
  photos: { pump: { opened: T - 20_000, taken: T } },
  readings: Array.from({ length: n }, (_, i) => ({ lat: lat + (i % 3) * 0.000005, lng: HERE.lng, accuracy: 6, speed: 0, atMs: T - 20_000 + i * 1500, fixAt: new Date(T - 20_000 + i * 1500).toISOString(), ...more })),
});
const place = (id: string, distance_m: number, more: Partial<NearbyPlace> = {}): NearbyPlace => ({ id, name: `Station ${id}`, status: "verified", pin_state: "confirmed", effective_geofence_m: 75, distance_m, ...more });
const run = async (sent: Record<string, unknown>, near: NearbyPlace[] = [place("a", 12)], last: Parameters<typeof plugFillStation>[2] = null) => {
  const r = await plugFillStation(sent, AT, last, () => Promise.resolve(near));
  return "station" in r ? r.station.id : r.why;
};

Deno.test("parked at a checked station: named", async () => {
  assertEquals(await run({ gpsLog: log() }), "a");
});
Deno.test("blank: unchecked pin, two close together, none near, a station still waiting", async () => {
  assertEquals(await run({ gpsLog: log() }, [place("a", 12, { pin_state: "unchecked" })]), "pin_unchecked");
  assertEquals(await run({ gpsLog: log() }, [place("a", 12), place("b", 30)]), "close_rival");
  assertEquals(await run({ gpsLog: log() }, []), "no_station");
  assertEquals(await run({ gpsLog: log() }, [place("a", 12, { status: "pending" })]), "pin_unchecked");
});
Deno.test("blank: too few readings, an older app's single spot, no location, a made-up location", async () => {
  assertEquals(await run({ gpsLog: log(3) }), "few");
  assertEquals(await run({ lat: HERE.lat, lng: HERE.lng, accuracyM: 5 }), "no_reading");
  assertEquals(await run({}), "no_reading");
  assertEquals(await run({ gpsLog: { photos: {}, readings: "x" } }), "no_reading");
  assertEquals(await run({ gpsLog: log(12, { mock: true }) }), "mock");
  assertEquals(await run({ gpsLog: log(), mockLocation: true }), "mock");
});
Deno.test("the photo and the numbers were in different places: blank", async () => {
  const far = log(12, {}, 18.0279), photo = { opened: T - 400_000, taken: T - 390_000 };
  const readings = [...far.readings.map((r, i) => ({ ...r, atMs: photo.opened + i * 1500, fixAt: new Date(photo.opened + i * 1500).toISOString() })), ...log().readings];
  assertEquals(await run({ gpsLog: { photos: { odometer: photo, pump: log().photos.pump }, readings } }), "apart");
});
Deno.test("too far from the last fill to be true: blank, never refused", async () => {
  assertEquals(await run({ gpsLog: log() }, undefined, { lat: 18.47, lng: -77.92, created_at: new Date(T - 600_000).toISOString() }), "too_far");
  assertEquals(await run({ gpsLog: log() }, undefined, { lat: 18.47, lng: -77.92, created_at: new Date(T - 86_400_000).toISOString() }), "a");
});
Deno.test("a busy database is an error, not a blank", async () => {
  let said = "";
  try { await plugFillStation({ gpsLog: log() }, AT, null, () => Promise.reject(new Error("busy"))); } catch (e) { said = (e as Error).message; }
  assertEquals(said, "busy");
});

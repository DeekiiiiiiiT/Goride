import { assert, assertEquals } from "jsr:@std/assert@1";
import { checkPump, distanceM, pumpWindow, thinPath } from "./telematics_pump.ts";
import { type PumpDeps, runPumpChecks } from "./telematics_pump_routes.ts";
import type { ServerPosition } from "./telematics_now.ts";

// A station on Old Harbour Road; 1° latitude ≈ 111,320 m.
const ST = { lat: 17.94, lng: -77.11 };
const north = (m: number) => ST.lat + m / 111_320;
const at = (hhmm: string, date = "2026-12-05") => `${date}T${hhmm}:00-05:00`;
const pos = (hhmm: string, metresNorth: number, date?: string): ServerPosition => ({
  deviceId: 7,
  fixTime: new Date(at(hhmm, date)).toISOString(),
  latitude: north(metresNorth),
  longitude: ST.lng,
});
const fill = (over: Partial<Parameters<typeof checkPump>[0]> = {}) => ({
  entryId: "f1",
  date: "2026-12-05",
  time: "16:15:00",
  stationId: "st1",
  station: ST,
  ...over,
});
const LATER = Date.parse(at("23:00"));

Deno.test("1: parked 60 m away 4:12–4:21 → at the pump, with the times", () => {
  const ps = [pos("16:05", 900), pos("16:12", 60), pos("16:16", 40), pos("16:21", 60), pos("16:30", 1200)];
  const c = checkPump(fill(), ps, LATER);
  assertEquals(c.result, "at_pump");
  assertEquals(c.atFrom, new Date(at("16:12")).toISOString());
  assertEquals(c.atTo, new Date(at("16:21")).toISOString());
  assertEquals(c.final, true);
});

Deno.test("2: 2.4 km away the whole time → not at the pump, nearest ~2,400 m at its time", () => {
  const ps = [pos("15:40", 3000), pos("16:15", 2400), pos("16:50", 2900)];
  const c = checkPump(fill(), ps, LATER);
  assertEquals(c.result, "not_at_pump");
  assert(Math.abs((c.nearestM ?? 0) - 2400) <= 50);
  assertEquals(c.nearestAt, new Date(at("16:15")).toISOString());
});

Deno.test("3: nothing in the window → no tracker data (positions outside it are ignored)", () => {
  const c = checkPump(fill(), [pos("12:00", 10), pos("18:00", 10)], LATER);
  assertEquals(c.result, "no_data");
});

Deno.test("4: station without a spot, or no station → can't check", () => {
  assertEquals(checkPump(fill({ station: null }), [], LATER).reason, "station location unknown");
  assertEquals(checkPump(fill({ stationId: null, station: null }), [], LATER).reason, "no station on this fill");
});

Deno.test("5: date-only fill uses the whole Jamaica day", () => {
  const w = pumpWindow("2026-12-01", null)!;
  assertEquals(w.allDay, true);
  assertEquals(new Date(w.from).toISOString(), "2026-12-01T05:00:00.000Z");
  assertEquals(new Date(w.to).toISOString(), "2026-12-02T04:59:59.000Z");
  const t = pumpWindow("2026-12-01", "07:57")!;
  assertEquals(new Date(t.from).toISOString(), "2026-12-01T12:12:00.000Z");
});

Deno.test("distance: a known pair is about right", () => {
  assert(Math.abs(distanceM(ST.lat, ST.lng, north(1000), ST.lng) - 1000) < 2);
});

Deno.test("path: thinned to the limit, keeps the closest point", () => {
  const pts = Array.from({ length: 1000 }, (_, i) => ({ lat: i, lng: 0, at: String(i).padStart(4, "0") }));
  const out = thinPath(pts, 50, "0333");
  assert(out.length <= 51);
  assert(out.some((p) => p.at === "0333"));
});

// ---- the route's logic, with the database and tracking server stood in ----
const FILLS = [
  { id: "f0", vehicle_id: "5179KZ", date: "2026-12-04", time: "10:00:00", station_id: "st1" },
  { id: "f1", vehicle_id: "5179KZ", date: "2026-12-05", time: "16:15:00", station_id: "st1" },
];
const savedRow = (over: Record<string, unknown> = {}) => ({
  fuel_entry_id: "f1",
  vehicle_id: "5179KZ",
  tracker_id: "60918244",
  station_id: "st1",
  result: "at_pump",
  window_from: at("15:30"),
  window_to: at("17:00"),
  ...over,
});
function fakeDeps(
  over: Partial<PumpDeps> & { saved?: Record<string, unknown>[]; sinceMs?: number | null; lastFix?: string } = {},
) {
  const calls = { positions: 0, saved: [] as Record<string, unknown>[] };
  const deps: PumpDeps = {
    savedChecks: async () => over.saved ?? [],
    fills: async (org, ids) => (org === "org-a" ? FILLS.filter((f) => ids.includes(f.id)) : []),
    trackers: async () => new Map([["5179KZ", { tracker: "60918244", sinceMs: over.sinceMs ?? null }]]),
    stations: async () => [{ id: "st1", name: "RUBIS Old Harbour Road", lat: ST.lat, lng: ST.lng }],
    // The server's latest position for the device: by default well after every window.
    devices: async () => ({
      devices: [{ id: 7, uniqueId: "60918244" }],
      positions: [{ deviceId: 7, fixTime: new Date(over.lastFix ?? at("22:00")).toISOString(), latitude: 0, longitude: 0 }],
    }),
    positions: async () => {
      calls.positions += 1;
      return [pos("16:12", 60)];
    },
    save: async (_org, rows) => {
      calls.saved.push(...rows);
    },
    ...over,
  };
  return { deps, calls };
}

Deno.test("6: a window that ended 10 min ago is checked but not saved; 40 min ago is saved", async () => {
  const early = fakeDeps();
  const r1 = await runPumpChecks(early.deps, "org-a", ["f1"], Date.parse(at("17:10")));
  assertEquals(r1.checks.f1.result, "at_pump");
  assertEquals(early.calls.saved.length, 0);

  const late = fakeDeps();
  await runPumpChecks(late.deps, "org-a", ["f1"], Date.parse(at("17:40")));
  assertEquals(late.calls.saved.length, 1);
  assertEquals(late.calls.saved[0].result, "at_pump");
  assertEquals(late.calls.saved[0].station_id, "st1");

  const again = fakeDeps({ saved: [savedRow()] });
  const r3 = await runPumpChecks(again.deps, "org-a", ["f1"], Date.parse(at("18:00")));
  assertEquals(r3.checks.f1.result, "at_pump");
  assertEquals(again.calls.positions, 0);
});

Deno.test("7: another company's fill comes back empty", async () => {
  const { deps, calls } = fakeDeps();
  const r = await runPumpChecks(deps, "org-b", ["f1"], LATER);
  assertEquals(r.checks, {});
  assertEquals(calls.positions, 0);
});

Deno.test("8: tracking server down → saved results still come back, with the message", async () => {
  const { deps } = fakeDeps({
    saved: [savedRow({ fuel_entry_id: "f0", result: "not_at_pump", nearest_m: 2400, window_from: at("09:15", "2026-12-04"), window_to: at("10:45", "2026-12-04") })],
    devices: async () => ({ error: "The tracking server isn't answering right now." }),
  });
  const r = await runPumpChecks(deps, "org-a", ["f0", "f1"], LATER);
  assertEquals(r.checks.f0.result, "not_at_pump");
  assertEquals(r.checks.f1, undefined);
  assertEquals(r.error, "The tracking server isn't answering right now.");
});

Deno.test("unknown tracker on the server → no data, not saved", async () => {
  const { deps, calls } = fakeDeps({ devices: async () => ({ devices: [], positions: [] }) });
  const r = await runPumpChecks(deps, "org-a", ["f1"], LATER);
  assertEquals(r.checks.f1.result, "no_data");
  assertEquals(calls.saved.length, 0);
});

Deno.test("review 1: tracker put on after the fill → can't check, no positions read", async () => {
  const { deps, calls } = fakeDeps({ sinceMs: Date.parse(at("20:00")) });
  const r = await runPumpChecks(deps, "org-a", ["f1"], LATER);
  assertEquals(r.checks.f1.result, "cant_check");
  assertEquals(r.checks.f1.reason, "tracker put on after this fill");
  assertEquals(calls.positions, 0);
});

Deno.test("review 1: positions from before the tracker went on this car are not used", async () => {
  const { deps } = fakeDeps({ sinceMs: Date.parse(at("16:30")) }); // the 16:12 point was on the old car
  const r = await runPumpChecks(deps, "org-a", ["f1"], LATER);
  assertEquals(r.checks.f1.result, "no_data");
});

Deno.test("review 2: a saved result is redone when the fill's station, time or car changed", async () => {
  for (const stale of [savedRow({ station_id: "st9" }), savedRow({ window_from: at("14:30") }), savedRow({ vehicle_id: "1505LM" })]) {
    const { deps, calls } = fakeDeps({ saved: [stale] });
    const r = await runPumpChecks(deps, "org-a", ["f1"], LATER);
    assertEquals(r.checks.f1.result, "at_pump");
    assertEquals(calls.positions, 1);
  }
});

Deno.test("review 3: no report from the tracker since the window ended → shown, not saved", async () => {
  const { deps, calls } = fakeDeps({ lastFix: at("16:50") });
  const r = await runPumpChecks(deps, "org-a", ["f1"], LATER);
  assertEquals(r.checks.f1.result, "at_pump");
  assertEquals(r.checks.f1.final, false);
  assertEquals(calls.saved.length, 0);
});

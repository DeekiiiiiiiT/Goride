import { assertEquals } from "jsr:@std/assert@1";
import { buildVehiclesNow, knotsToKmh, readerAuthHeader, trackerState } from "./telematics_now.ts";

const NOW = Date.parse("2026-12-07T18:42:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

Deno.test("trackerState: online, last seen, offline, not reporting", () => {
  assertEquals(trackerState(ago(2), NOW), "online");
  assertEquals(trackerState(ago(9.9), NOW), "online");
  assertEquals(trackerState(ago(10), NOW), "last_seen");
  assertEquals(trackerState(ago(25), NOW), "last_seen");
  assertEquals(trackerState(ago(24 * 60), NOW), "last_seen");
  assertEquals(trackerState(ago(24 * 60 + 1), NOW), "offline");
  assertEquals(trackerState(null, NOW), "not_reporting");
  assertEquals(trackerState("not a date", NOW), "not_reporting");
});

Deno.test("knotsToKmh rounds and refuses junk", () => {
  assertEquals(knotsToKmh(22.68), 42);
  assertEquals(knotsToKmh(0), 0);
  assertEquals(knotsToKmh(null), null);
  assertEquals(knotsToKmh(-1), null);
  assertEquals(knotsToKmh("x"), null);
});

Deno.test("buildVehiclesNow: only this company's trackers, latest fix wins", () => {
  const devices = [
    { id: 1, uniqueId: "60918244" },
    { id: 2, uniqueId: "OTHERCO1" }, // another company's tracker
    { id: 3, uniqueId: "NEVERSENT" },
  ];
  const positions = [
    { deviceId: 1, fixTime: ago(30), latitude: 18.0, longitude: -76.8, speed: 0 },
    { deviceId: 1, fixTime: ago(1), latitude: 18.04, longitude: -76.79, speed: 22.68, course: 90, attributes: { ignition: true } },
    { deviceId: 2, fixTime: ago(1), latitude: 17.9, longitude: -76.7, speed: 5 },
  ];
  const rows = buildVehiclesNow(
    [
      { id: "car-chr", gps_tracker_id: "60918244" },
      { id: "car-note", gps_tracker_id: "neversent" },
      { id: "car-unknown", gps_tracker_id: "NOTONSERVER" },
    ],
    devices,
    positions,
    NOW,
  );
  assertEquals(rows.length, 3);
  assertEquals(rows[0], {
    vehicleId: "car-chr",
    trackerId: "60918244",
    state: "online",
    lastFixAt: ago(1),
    lat: 18.04,
    lng: -76.79,
    speedKmh: 42,
    engineOn: true,
    heading: 90,
  });
  assertEquals(rows[1].state, "not_reporting");
  assertEquals(rows[1].lat, null);
  assertEquals(rows[2].state, "not_reporting");
  // Company B's tracker never appears.
  assertEquals(rows.some((r) => r.trackerId === "OTHERCO1"), false);
});

Deno.test("buildVehiclesNow: phone app sends no ignition → engine unknown", () => {
  const [row] = buildVehiclesNow(
    [{ id: "car", gps_tracker_id: "60918244" }],
    [{ id: 1, uniqueId: "60918244" }],
    [{ deviceId: 1, fixTime: ago(25), latitude: 18, longitude: -76.8, speed: 0, attributes: {} }],
    NOW,
  );
  assertEquals(row.state, "last_seen");
  assertEquals(row.engineOn, null);
  assertEquals(row.speedKmh, 0);
});

Deno.test("readerAuthHeader", () => {
  assertEquals(readerAuthHeader(""), null);
  assertEquals(readerAuthHeader("nocolon"), null);
  assertEquals(readerAuthHeader(":pw"), null);
  assertEquals(readerAuthHeader("a@b.co:pw"), `Basic ${btoa("a@b.co:pw")}`);
});

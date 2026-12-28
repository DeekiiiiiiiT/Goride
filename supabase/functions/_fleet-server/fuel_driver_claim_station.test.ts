import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  linkApprovedFillStation,
  stationForApproval,
} from "./fuel_driver_claim_station.ts";

/**
 * The real incident (11:07, Fri 27 Nov 2026): phone fill approved from Review Queue with the
 * station box on "From location". Its saved transaction id is 5130cded…, its fuel_entry id is
 * 80f1a080…, and the phone had picked Michaels Service Station (3282e704…).
 */
const ORG = "8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823";
const STATION_ID = "3282e704-2c0b-43db-bc29-376b559285d8";
const OTHER_STATION_ID = "0a5b0d2e-1111-4222-8333-944455556666";
const UNVERIFIED_STATION_ID = "1b6c1e3f-2222-4333-8444-a55566667777";

type AnyRecord = Record<string, unknown>;

function station(overrides: AnyRecord = {}): AnyRecord {
  return {
    id: STATION_ID,
    name: "Michaels Service Station",
    address: "4 S Camp Rd",
    status: "verified",
    ...overrides,
  };
}

const stations = new Map<string, AnyRecord>([
  [STATION_ID, station()],
  [OTHER_STATION_ID, station({ id: OTHER_STATION_ID, name: "Harbour View Gas", address: "1 Main St" })],
  [UNVERIFIED_STATION_ID, station({ id: UNVERIFIED_STATION_ID, name: "Unconfirmed Stop", status: "unverified" })],
]);

const getStation = async (id: string) => stations.get(id) ?? null;

function phoneFill(overrides: AnyRecord = {}): AnyRecord {
  const baseMeta: AnyRecord = {
    captureId: "5130cded-7d97-4d0f-9c85-88ce28abcbf1",
    photoFirst: true,
    driverClaim: {
      stationId: STATION_ID,
      stationName: "Michaels Service Station",
      leftStation: false,
      minutesAgo: 0,
    },
    nearbyStationChip: "Michaels Service Station",
    locationMetadata: { lat: 17.9709517, lng: -76.78289, accuracy: 5.948 },
    locationStatus: "unknown",
    stationGateHold: false,
  };
  const { metadata: metaOverride, ...rest } = overrides;
  return {
    id: "5130cded-7d97-4d0f-9c85-88ce28abcbf1",
    date: "2026-11-27",
    time: "11:07:09",
    type: "Expense",
    category: "Fuel",
    status: "Pending",
    amount: -5000,
    organizationId: ORG,
    driverName: "Keron Gabriel Rowland",
    vehiclePlate: "5138KT",
    ...rest,
    metadata: { ...baseMeta, ...((metaOverride as AnyRecord) || {}) },
  };
}

function meta(tx: AnyRecord): AnyRecord {
  return (tx.metadata as AnyRecord) || {};
}

Deno.test("the phone's own station is never used", async () => {
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, { getStation });
  assertEquals([link.source, link.reason, tx.matchedStationId, meta(tx).locationStatus], ["none", "none_sent", undefined, "unknown"]);
});

Deno.test("the station the company typed is linked", async () => {
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, {
    adminStationId: OTHER_STATION_ID,
    adminStationLocation: "Fleet says this one",
    getStation,
  });

  assertEquals(link.source, "admin");
  assertEquals(tx.matchedStationId, OTHER_STATION_ID);
  assertEquals(tx.vendor, "Harbour View Gas");
  assertEquals(meta(tx).matchedStationId, OTHER_STATION_ID);
  assertEquals(meta(tx).locationStatus, "verified");
  assertEquals(meta(tx).verificationMethod, "admin_approval_station");
  assertEquals(meta(tx).stationLocation, "Fleet says this one");
});

Deno.test("admin-picked station with no location uses the station address", async () => {
  const tx = phoneFill();
  await linkApprovedFillStation(tx, { adminStationId: OTHER_STATION_ID, getStation });
  assertEquals(meta(tx).stationLocation, "1 Main St");
});

Deno.test("an unverified station is not linked", async () => {
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, {
    adminStationId: UNVERIFIED_STATION_ID,
    getStation,
  });

  assertEquals(link.source, "none");
  assertEquals(link.reason, "admin_station_not_verified");
  assertEquals(tx.matchedStationId, undefined);
  assertEquals(meta(tx).locationStatus, "unknown");
});

// ---------- 22 Dec 2026: the company never picks the station of a driver's fill ----------

Deno.test("a station the company picks on a driver's fill is ignored", () => {
  assertEquals(stationForApproval(phoneFill(), OTHER_STATION_ID), undefined);
  assertEquals(stationForApproval({ category: "Fuel", metadata: { source: "Driver App" } }, OTHER_STATION_ID), undefined);
  assertEquals(stationForApproval({ category: "Fuel" }, OTHER_STATION_ID), undefined);
});

Deno.test("a driver's fill re-labelled Manual is still the driver's", () => {
  assertEquals(stationForApproval(phoneFill({ metadata: { source: "Manual" } }), OTHER_STATION_ID), undefined);
});

Deno.test("a link already on a driver's fill is not trusted: Roam works the station out again", () => {
  for (const verificationMethod of ["manual_station_picker", "gps_smart_matching"]) {
    const tx = phoneFill({ metadata: { locationStatus: "verified", matchedStationId: STATION_ID, verificationMethod } });
    assertEquals(stationForApproval(tx, OTHER_STATION_ID), undefined);
  }
});

Deno.test("a fill the company typed in keeps its own station", () => {
  const typed = { category: "Fuel", matchedStationId: STATION_ID, metadata: { source: "Manual", entrySource: "admin-manual" } };
  assertEquals(stationForApproval(typed, OTHER_STATION_ID), OTHER_STATION_ID);
  assertEquals(stationForApproval(typed, undefined), STATION_ID);
  assertEquals(stationForApproval({ category: "Fuel", metadata: { source: "Bulk Manual" } }, ""), undefined);
});

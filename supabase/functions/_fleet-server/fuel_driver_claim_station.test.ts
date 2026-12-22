import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  DRIVER_CLAIM_VERIFICATION_METHOD,
  driverClaimLeftStation,
  driverClaimStationId,
  isUsableVerifiedStation,
  linkApprovedFillStation,
  linkFuelEntryToVerifiedStation,
  resolveDriverClaimStation,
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
    driverName: "Kenny Gregory Rattray",
    vehiclePlate: "5179KZ",
    ...rest,
    metadata: { ...baseMeta, ...((metaOverride as AnyRecord) || {}) },
  };
}

function meta(tx: AnyRecord): AnyRecord {
  return (tx.metadata as AnyRecord) || {};
}

Deno.test("approve with no admin station links the verified phone claim", async () => {
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, {
    adminStationId: undefined,
    organizationId: ORG,
    getStation,
  });

  assertEquals(link.source, "driver_claim");
  assertEquals(link.reason, "linked");
  assertEquals(link.station?.id, STATION_ID);

  // Exactly what ensureFuelEntryForApprovedTx reads when it builds the fuel log row.
  assertEquals(tx.matchedStationId, STATION_ID);
  assertEquals(tx.vendor, "Michaels Service Station");
  assertEquals(meta(tx).matchedStationId, STATION_ID);
  assertEquals(meta(tx).locationStatus, "verified");
  assertEquals(meta(tx).verificationMethod, DRIVER_CLAIM_VERIFICATION_METHOD);
  assertEquals(meta(tx).stationLocation, "4 S Camp Rd");
  assertEquals(meta(tx).stationGateHold, false);
});

Deno.test("a driver who left the station stays unknown", async () => {
  const tx = phoneFill({
    metadata: { driverClaim: { stationId: STATION_ID, stationName: "Michaels Service Station", leftStation: true } },
  });
  const link = await linkApprovedFillStation(tx, { organizationId: ORG, getStation });

  assertEquals(link.source, "none");
  assertEquals(link.reason, "left_station");
  assertEquals(tx.matchedStationId, undefined);
  assertEquals(meta(tx).locationStatus, "unknown");
  assertEquals(meta(tx).verificationMethod, undefined);
  assertEquals(driverClaimLeftStation(tx), true);
});

Deno.test("a station that is not verified stays unknown", async () => {
  const tx = phoneFill({
    metadata: { driverClaim: { stationId: UNVERIFIED_STATION_ID, leftStation: false } },
  });
  const link = await linkApprovedFillStation(tx, { organizationId: ORG, getStation });

  assertEquals(link.source, "none");
  assertEquals(link.reason, "station_not_verified");
  assertEquals(tx.matchedStationId, undefined);
  assertEquals(meta(tx).locationStatus, "unknown");
});

Deno.test("a missing station stays unknown (never invented)", async () => {
  const tx = phoneFill({
    metadata: { driverClaim: { stationId: "99999999-9999-4999-8999-999999999999", leftStation: false } },
  });
  const link = await linkApprovedFillStation(tx, { organizationId: ORG, getStation });

  assertEquals(link.source, "none");
  assertEquals(link.reason, "station_missing");
  assertEquals(tx.matchedStationId, undefined);
  assertEquals(meta(tx).locationStatus, "unknown");
});

Deno.test("a claim with no station id stays unknown", async () => {
  const tx = phoneFill({ metadata: { driverClaim: { stationId: null, leftStation: false } } });
  const link = await linkApprovedFillStation(tx, { organizationId: ORG, getStation });

  assertEquals(link.reason, "no_station_id");
  assertEquals(tx.matchedStationId, undefined);
  assertEquals(driverClaimStationId(tx), "");
});

Deno.test("admin-picked station overrides the phone claim", async () => {
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, {
    adminStationId: OTHER_STATION_ID,
    adminStationLocation: "Fleet says this one",
    organizationId: ORG,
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
  await linkApprovedFillStation(tx, { adminStationId: OTHER_STATION_ID, organizationId: ORG, getStation });
  assertEquals(meta(tx).stationLocation, "1 Main St");
});

Deno.test("an unverified admin pick does not fall back to the phone claim", async () => {
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, {
    adminStationId: UNVERIFIED_STATION_ID,
    organizationId: ORG,
    getStation,
  });

  assertEquals(link.source, "none");
  assertEquals(link.reason, "admin_station_not_verified");
  assertEquals(tx.matchedStationId, undefined);
  assertEquals(meta(tx).locationStatus, "unknown");
});

Deno.test("another organisation's station is never linked", async () => {
  const foreign = new Map(stations);
  foreign.set(STATION_ID, station({ organizationId: "ffffffff-ffff-4fff-8fff-ffffffffffff" }));
  const tx = phoneFill();
  const link = await linkApprovedFillStation(tx, {
    organizationId: ORG,
    getStation: async (id: string) => foreign.get(id) ?? null,
  });

  assertEquals(link.source, "none");
  assertEquals(link.reason, "other_org");
  assertEquals(tx.matchedStationId, undefined);
});

Deno.test("non-fuel spending is never station-linked by a claim", async () => {
  const tx = phoneFill({ category: "Toll", metadata: { driverClaim: { stationId: STATION_ID } } });
  const link = await linkApprovedFillStation(tx, { organizationId: ORG, getStation });
  assertEquals(link.source, "none");
  assertEquals(tx.matchedStationId, undefined);
});

Deno.test("leftStation stored as the string \"true\" is still a left station", () => {
  assertEquals(driverClaimLeftStation({ metadata: { driverClaim: { leftStation: "true" } } }), true);
  assertEquals(driverClaimLeftStation({ metadata: { driverClaim: { leftStation: false } } }), false);
});

Deno.test("station usability requires the verified status", () => {
  assertEquals(isUsableVerifiedStation(station(), ORG), true);
  assertEquals(isUsableVerifiedStation(station({ status: "unverified" }), ORG), false);
  assertEquals(isUsableVerifiedStation(station({ status: "resolved" }), ORG), false);
  assertEquals(isUsableVerifiedStation(null, ORG), false);
});

Deno.test("resolveDriverClaimStation reports the reason without mutating", async () => {
  const tx = phoneFill();
  const before = JSON.stringify(tx);
  const link = await resolveDriverClaimStation(tx, { organizationId: ORG, getStation });
  assertEquals(link.reason, "linked");
  assertEquals(link.station?.address, "4 S Camp Rd");
  assertEquals(JSON.stringify(tx), before);
});

Deno.test("backfill writes the same station fields onto the fuel log row", () => {
  const entry: AnyRecord = {
    id: "80f1a080-821c-4c58-9101-63610e30a268",
    vendor: "Fuel",
    location: "Fuel",
    stationAddress: "",
    metadata: {
      locationStatus: "unknown",
      driverClaim: { stationId: STATION_ID, leftStation: false },
      originalTransactionId: "5130cded-7d97-4d0f-9c85-88ce28abcbf1",
    },
  };
  linkFuelEntryToVerifiedStation(entry, {
    id: STATION_ID,
    name: "Michaels Service Station",
    address: "4 S Camp Rd",
  }, { method: DRIVER_CLAIM_VERIFICATION_METHOD, stationLocation: "4 S Camp Rd" });

  assertEquals(entry.matchedStationId, STATION_ID);
  assertEquals(entry.vendor, "Michaels Service Station");
  assertEquals(entry.location, "Michaels Service Station");
  assertEquals(entry.stationAddress, "4 S Camp Rd");
  assertEquals(meta(entry).matchedStationId, STATION_ID);
  assertEquals(meta(entry).locationStatus, "verified");
  assertEquals(meta(entry).verificationMethod, DRIVER_CLAIM_VERIFICATION_METHOD);
  assertEquals(meta(entry).stationLocation, "4 S Camp Rd");
});

Deno.test("backfill keeps a real place name when the log already had one", () => {
  const entry: AnyRecord = {
    id: "e1",
    vendor: "Fuel",
    location: "Michaels Service Station Car Wash",
    metadata: { locationStatus: "unknown" },
  };
  linkFuelEntryToVerifiedStation(entry, { id: STATION_ID, name: "Michaels Service Station", address: "4 S Camp Rd" }, {
    method: DRIVER_CLAIM_VERIFICATION_METHOD,
  });
  assertEquals(entry.location, "Michaels Service Station Car Wash");
  assert(entry.stationAddress === "4 S Camp Rd");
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

Deno.test("a driver's fill already linked to a verified station keeps that one, not the pick", () => {
  const tx = phoneFill({ metadata: { locationStatus: "verified", matchedStationId: STATION_ID } });
  assertEquals(stationForApproval(tx, OTHER_STATION_ID), STATION_ID);
  const unverified = phoneFill({ metadata: { locationStatus: "unknown", matchedStationId: STATION_ID } });
  assertEquals(stationForApproval(unverified, OTHER_STATION_ID), undefined);
});

Deno.test("a fill the company typed in keeps its own station", () => {
  const typed = { category: "Fuel", matchedStationId: STATION_ID, metadata: { source: "Manual", entrySource: "admin-manual" } };
  assertEquals(stationForApproval(typed, OTHER_STATION_ID), OTHER_STATION_ID);
  assertEquals(stationForApproval(typed, undefined), STATION_ID);
  assertEquals(stationForApproval({ category: "Fuel", metadata: { source: "Bulk Manual" } }, ""), undefined);
});

import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  applyDriverClaimBackfillCandidate,
  buildDriverClaimBackfillCandidate,
  hasMatchedStation,
  isDriverClaimFill,
  signFuelEntryIfSecretPresent,
  type DriverClaimBackfillCandidate,
  type DriverClaimBackfillIo,
} from "./fuel_driver_claim_backfill.ts";

/**
 * The real incident row (approved Fri 27 Nov 2026, J$5,000, 5179KZ, Kenny):
 * transaction 5130cded… with fuel_entry 80f1a080…, phone claim Michaels Service Station
 * (3282e704…). The first --apply wrote only the transaction; this repair must fix the entry.
 */
const ORG = "8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823";
const TX_ID = "5130cded-7d97-4d0f-9c85-88ce28abcbf1";
const FUEL_ENTRY_ID = "80f1a080-821c-4c58-9101-63610e30a268";
const STATION_ID = "3282e704-2c0b-43db-bc29-376b559285d8";

type AnyRecord = Record<string, unknown>;

const incidentTx: AnyRecord = {
  id: TX_ID,
  date: "2026-11-27",
  time: "11:07:09",
  category: "Fuel",
  status: "Approved",
  amount: -5000,
  organizationId: ORG,
  driverName: "Kenny Gregory Rattray",
  vehiclePlate: "5179KZ",
  metadata: {
    captureId: TX_ID,
    driverClaim: {
      stationId: STATION_ID,
      stationName: "Michaels Service Station",
      leftStation: false,
      minutesAgo: 0,
    },
    nearbyStationChip: "Michaels Service Station",
    locationMetadata: { lat: 17.9709517, lng: -76.78289, accuracy: 5.948 },
    locationStatus: "unknown",
    fuelEntryId: FUEL_ENTRY_ID,
    decisionReason: "ADMIN_APPROVED",
  },
};

const incidentEntry: AnyRecord = {
  id: FUEL_ENTRY_ID,
  transactionId: TX_ID,
  vendor: "Fuel",
  location: "Fuel",
  stationAddress: "",
  metadata: {
    locationStatus: "unknown",
    originalTransactionId: TX_ID,
    sourceId: TX_ID,
  },
};

/** The production half-applied state: transaction linked, fuel entry still unknown. */
function halfAppliedTx(): AnyRecord {
  const tx = clone(incidentTx);
  const meta = tx.metadata as AnyRecord;
  tx.matchedStationId = STATION_ID;
  meta.matchedStationId = STATION_ID;
  meta.locationStatus = "verified";
  meta.verificationMethod = "driver_gps_claim";
  meta.stationLocation = "4 S Camp Rd";
  return tx;
}

const verifiedStation: AnyRecord = {
  id: STATION_ID,
  name: "Michaels Service Station",
  address: "4 S Camp Rd",
  status: "verified",
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function metaOf(record: AnyRecord): AnyRecord {
  return (record.metadata as AnyRecord) || {};
}

type FakeStore = {
  map: Map<string, AnyRecord>;
  writes: string[];
  io: DriverClaimBackfillIo;
};

function fakeStore(
  seed: Array<[string, AnyRecord]>,
  opts?: { failPrefix?: string; signature?: string | null },
): FakeStore {
  const map = new Map<string, AnyRecord>(seed.map(([key, value]) => [key, clone(value)]));
  const writes: string[] = [];
  const io: DriverClaimBackfillIo = {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      if (opts?.failPrefix && key.startsWith(opts.failPrefix)) {
        throw new Error(`write failed for ${key}`);
      }
      writes.push(key);
      map.set(key, value);
    },
    findEntry: async (tx) => {
      const meta = metaOf(tx);
      const byId = map.get(`fuel_entry:${String(meta.fuelEntryId ?? "")}`);
      if (byId) return byId;
      for (const [key, value] of map) {
        if (key.startsWith("fuel_entry:") && value.transactionId === tx.id) return value;
      }
      return null;
    },
    sign: async () => (opts?.signature === undefined ? null : opts.signature),
    now: () => new Date("2026-11-30T02:00:00.000Z"),
    sync: async () => {},
  };
  return { map, writes, io };
}

function candidateFor(
  tx: AnyRecord,
  entry: AnyRecord | null,
): DriverClaimBackfillCandidate {
  const candidate = buildDriverClaimBackfillCandidate(tx, verifiedStation, entry);
  assert(candidate !== null, "fixture should be a candidate");
  return candidate;
}

// ── selection ────────────────────────────────────────────────────────────────────────────────

Deno.test("the incident fill is selected by the dry run", () => {
  assertEquals(isDriverClaimFill(incidentTx), true);
});

Deno.test("the untouched incident dry-run line carries the transaction and fuel_entry 80f1a080", () => {
  const candidate = candidateFor(incidentTx, incidentEntry);
  assertEquals(candidate.transactionId, TX_ID);
  assertEquals(candidate.fuelEntryId, FUEL_ENTRY_ID);
  assertEquals(candidate.stationId, STATION_ID);
  assertEquals(candidate.stationName, "Michaels Service Station");
  assertEquals(candidate.stationAddress, "4 S Camp Rd");
  assertEquals(candidate.organizationId, ORG);
  assertEquals(candidate.date, "2026-11-27");
  assertEquals(candidate.amount, 5000);
  assertEquals(candidate.verificationMethod, "driver_gps_claim");
  assertEquals(candidate.missing, ["transaction", "fuelEntry"]);
});

Deno.test("a half-applied fill is selected with missing: fuelEntry only", () => {
  const candidate = candidateFor(halfAppliedTx(), incidentEntry);
  assertEquals(candidate.fuelEntryId, FUEL_ENTRY_ID);
  // Station comes from the transaction's own link, not re-derived from the claim.
  assertEquals(candidate.stationId, STATION_ID);
  assertEquals(candidate.verificationMethod, "driver_gps_claim");
  assertEquals(candidate.stationLocation, "4 S Camp Rd");
  assertEquals(candidate.missing, ["fuelEntry"]);
});

Deno.test("a fully linked fill is not selected", () => {
  const entry = clone(incidentEntry);
  entry.matchedStationId = STATION_ID;
  (entry.metadata as AnyRecord).matchedStationId = STATION_ID;
  assertEquals(buildDriverClaimBackfillCandidate(halfAppliedTx(), verifiedStation, entry), null);
  assertEquals(buildDriverClaimBackfillCandidate(incidentTx, verifiedStation, entry)?.missing, ["transaction"]);
});

Deno.test("an already-linked transaction keeps its own station, not the phone claim", () => {
  const tx = halfAppliedTx();
  (tx.metadata as AnyRecord).driverClaim = {
    stationId: "99999999-9999-4999-8999-999999999999",
    leftStation: false,
  };
  const candidate = candidateFor(tx, incidentEntry);
  assertEquals(candidate.stationId, STATION_ID);
});

Deno.test("a linked transaction whose fuel entry is missing is not this repair", () => {
  assertEquals(buildDriverClaimBackfillCandidate(halfAppliedTx(), verifiedStation, null), null);
});

Deno.test("leftStation true is never selected", () => {
  const tx = clone(incidentTx);
  (tx.metadata as AnyRecord).driverClaim = {
    stationId: STATION_ID,
    stationName: "Michaels Service Station",
    leftStation: true,
  };
  assertEquals(isDriverClaimFill(tx), false);
  assertEquals(buildDriverClaimBackfillCandidate(tx, verifiedStation, incidentEntry), null);
});

Deno.test("a claim with no station id is never selected", () => {
  const tx = clone(incidentTx);
  (tx.metadata as AnyRecord).driverClaim = { stationId: null, leftStation: false };
  assertEquals(isDriverClaimFill(tx), false);
});

Deno.test("no driver claim is never selected", () => {
  const tx = clone(incidentTx);
  delete (tx.metadata as AnyRecord).driverClaim;
  assertEquals(isDriverClaimFill(tx), false);
});

Deno.test("a fill with a hand review or claim conflict is left alone", () => {
  const reviewed = clone(incidentTx);
  (reviewed.metadata as AnyRecord).handReview = { reason: "Driver says he fuelled elsewhere" };
  assertEquals(isDriverClaimFill(reviewed), false);

  const conflicted = clone(incidentTx);
  (conflicted.metadata as AnyRecord).stationResolution = { state: "conflict", reason: "DRIVER_CLAIM_CONFLICT" };
  assertEquals(isDriverClaimFill(conflicted), false);
});

Deno.test("only approved fuel fills are selected", () => {
  const pending = clone(incidentTx);
  pending.status = "Pending";
  assertEquals(isDriverClaimFill(pending), false);

  const toll = clone(incidentTx);
  toll.category = "Toll";
  assertEquals(isDriverClaimFill(toll), false);

  const reimbursement = clone(incidentTx);
  reimbursement.category = "Fuel Reimbursement";
  assertEquals(isDriverClaimFill(reimbursement), true);
});

Deno.test("an unverified station never produces a backfill line", () => {
  assertEquals(
    buildDriverClaimBackfillCandidate(incidentTx, { ...verifiedStation, status: "unverified" }, incidentEntry),
    null,
  );
});

Deno.test("another organisation's station never produces a backfill line", () => {
  assertEquals(
    buildDriverClaimBackfillCandidate(
      incidentTx,
      { ...verifiedStation, organizationId: "ffffffff-ffff-4fff-8fff-ffffffffffff" },
      incidentEntry,
    ),
    null,
  );
});

Deno.test("hasMatchedStation sees both field placements", () => {
  assertEquals(hasMatchedStation({ matchedStationId: STATION_ID }), true);
  assertEquals(hasMatchedStation({ metadata: { matchedStationId: STATION_ID } }), true);
  assertEquals(hasMatchedStation({ metadata: {} }), false);
});

// ── apply ───────────────────────────────────────────────────────────────────────────────────

Deno.test("half-applied fill: repairs the fuel entry only, unsigned, and leaves the transaction alone", async () => {
  const tx = halfAppliedTx();
  const store = fakeStore([
    [`transaction:${TX_ID}`, tx],
    [`fuel_entry:${FUEL_ENTRY_ID}`, incidentEntry],
    [`station:${STATION_ID}`, verifiedStation],
  ]);
  const candidate = candidateFor(tx, incidentEntry);
  const before = clone(store.map.get(`transaction:${TX_ID}`)!);

  const outcome = await applyDriverClaimBackfillCandidate(candidate, store.io);

  assertEquals(outcome.applied, true);
  assertEquals(outcome.transactionWritten, false);
  assertEquals(outcome.fuelEntryWritten, true);
  assertEquals(outcome.signed, false);
  // Entry written, transaction never touched (no second half-apply risk).
  assertEquals(store.writes, [`fuel_entry:${FUEL_ENTRY_ID}`]);
  assertEquals(store.map.get(`transaction:${TX_ID}`), before);

  const saved = store.map.get(`fuel_entry:${FUEL_ENTRY_ID}`)!;
  assertEquals(saved.matchedStationId, STATION_ID);
  assertEquals(saved.vendor, "Michaels Service Station");
  assertEquals(saved.stationAddress, "4 S Camp Rd");
  assertEquals(metaOf(saved).matchedStationId, STATION_ID);
  assertEquals(metaOf(saved).locationStatus, "verified");
  assertEquals(metaOf(saved).verificationMethod, "driver_gps_claim");
  assertEquals(metaOf(saved).stationLocation, "4 S Camp Rd");
  assertEquals(typeof metaOf(saved).auditConfidenceScore, "number");
  // Missing secret → no fake seal.
  assertEquals("signature" in saved, false);
  assertEquals("signedAt" in saved, false);
});

Deno.test("missing AUDIT_HMAC_SECRET links the entry unsigned instead of throwing", async () => {
  const previous = Deno.env.get("AUDIT_HMAC_SECRET");
  Deno.env.delete("AUDIT_HMAC_SECRET");
  try {
    // The real signer used by the operator run returns null instead of throwing.
    assertEquals(await signFuelEntryIfSecretPresent({ id: FUEL_ENTRY_ID }), null);

    const tx = halfAppliedTx();
    const store = fakeStore([
      [`transaction:${TX_ID}`, tx],
      [`fuel_entry:${FUEL_ENTRY_ID}`, incidentEntry],
      [`station:${STATION_ID}`, verifiedStation],
    ]);
    store.io.sign = signFuelEntryIfSecretPresent;
    const candidate = candidateFor(tx, incidentEntry);

    const outcome = await applyDriverClaimBackfillCandidate(candidate, store.io);
    assertEquals(outcome.applied, true);
    assertEquals(outcome.signed, false);
    const saved = store.map.get(`fuel_entry:${FUEL_ENTRY_ID}`)!;
    assertEquals(metaOf(saved).locationStatus, "verified");
    assertEquals("signature" in saved, false);
  } finally {
    if (previous != null) Deno.env.set("AUDIT_HMAC_SECRET", previous);
  }
});

Deno.test("a fuel-entry write failure leaves the transaction untouched", async () => {
  const store = fakeStore([
    [`transaction:${TX_ID}`, incidentTx],
    [`fuel_entry:${FUEL_ENTRY_ID}`, incidentEntry],
    [`station:${STATION_ID}`, verifiedStation],
  ], { failPrefix: "fuel_entry:" });
  const candidate = candidateFor(incidentTx, incidentEntry);
  const before = clone(store.map.get(`transaction:${TX_ID}`)!);

  let threw = false;
  try {
    await applyDriverClaimBackfillCandidate(candidate, store.io);
  } catch {
    threw = true;
  }

  assertEquals(threw, true);
  // Entry write is first, so the transaction write never happened.
  assertEquals(store.writes, []);
  assertEquals(store.map.get(`transaction:${TX_ID}`), before);
});

Deno.test("unlinked fill: entry is written before the transaction, and both get the link", async () => {
  const store = fakeStore([
    [`transaction:${TX_ID}`, incidentTx],
    [`fuel_entry:${FUEL_ENTRY_ID}`, incidentEntry],
    [`station:${STATION_ID}`, verifiedStation],
  ], { signature: "sig-1" });
  const candidate = candidateFor(incidentTx, incidentEntry);

  const outcome = await applyDriverClaimBackfillCandidate(candidate, store.io);

  assertEquals(outcome.applied, true);
  assertEquals(outcome.transactionWritten, true);
  assertEquals(outcome.fuelEntryWritten, true);
  assertEquals(outcome.signed, true);
  assertEquals(store.writes, [`fuel_entry:${FUEL_ENTRY_ID}`, `transaction:${TX_ID}`]);

  const tx = store.map.get(`transaction:${TX_ID}`)!;
  assertEquals(tx.matchedStationId, STATION_ID);
  assertEquals(tx.vendor, "Michaels Service Station");
  assertEquals(metaOf(tx).locationStatus, "verified");
  assertEquals(metaOf(tx).verificationMethod, "driver_gps_claim");
  assertEquals(metaOf(tx).stationLocation, "4 S Camp Rd");

  const entry = store.map.get(`fuel_entry:${FUEL_ENTRY_ID}`)!;
  assertEquals(entry.signature, "sig-1");
  assertEquals(entry.signedAt, "2026-11-30T02:00:00.000Z");
  assertEquals(metaOf(entry).locationStatus, "verified");
});

Deno.test("re-running on an already-fixed fill is a no-op", async () => {
  const tx = halfAppliedTx();
  const candidate = candidateFor(tx, incidentEntry);

  // By the time apply re-reads, the entry is linked too.
  const fixedEntry = clone(incidentEntry);
  fixedEntry.matchedStationId = STATION_ID;
  (fixedEntry.metadata as AnyRecord).matchedStationId = STATION_ID;
  const store = fakeStore([
    [`transaction:${TX_ID}`, tx],
    [`fuel_entry:${FUEL_ENTRY_ID}`, fixedEntry],
    [`station:${STATION_ID}`, verifiedStation],
  ]);

  const outcome = await applyDriverClaimBackfillCandidate(candidate, store.io);
  assertEquals(outcome.applied, false);
  assertEquals(store.writes, []);
});

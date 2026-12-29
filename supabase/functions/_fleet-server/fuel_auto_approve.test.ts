import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  cleanFillProblems,
  phoneReadFill,
  odometerOutOfLine,
  priceOutOfLine,
  usualPricePerLitre,
  tryAutoApproveCleanFill,
  type AutoApproveDeps,
  type CleanCheckContext,
  type RecentFill,
} from "./fuel_auto_approve.ts";
import { runFuelPhotoReader, type PhotoReaderDeps } from "./fuel_photo_reader.ts";

// Numbers from a real 5138KT fill (30 Nov: J$500 · 2.328 L · 201,924 km); made-up ids.
const CAPTURE = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const STATION = "zz-station-verified";

function readFill(extra: Record<string, unknown> = {}, metaExtra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "zz-fill-1",
    organizationId: "zz-org",
    category: "Fuel",
    type: "Expense",
    status: "Pending",
    date: "2026-11-30",
    amount: -500,
    odometer: 201924,
    vehicleId: "zz-car",
    driverId: "zz-driver",
    metadata: {
      captureId: CAPTURE,
      photoReadStatus: "read",
      decisionReason: "PHOTO_READ_REVIEW",
      readFromPhoto: ["amount", "liters"],
      fuelVolume: 2.328,
      odometerMethod: "ai_verified",
      paymentSource: "rideshare_cash",

      ...metaExtra,
    },
    ...extra,
  };
}

const HISTORY: RecentFill[] = [
  { date: "2026-11-29", amount: 4000, liters: 18.622, odometer: 201621 },
  { date: "2026-11-28", amount: 4500, liters: 21.645, odometer: 201461 },
  { date: "2026-11-25", amount: 2000, liters: 9.186, odometer: 200613 },
  { date: "2026-11-24", amount: 1500, liters: 6.99, odometer: 200558 },
];

const ctx = (over: Partial<CleanCheckContext> = {}): CleanCheckContext => ({
  recentFills: HISTORY,
  tankCapacity: 36,
  ...over,
});

Deno.test("clean: Keron's 30 Nov fill passes every check", () => {
  assertEquals(cleanFillProblems(readFill(), ctx()), []);
});

Deno.test("clean: price far from the car's usual price fails", () => {
  const p = cleanFillProblems(readFill({ amount: -800 }), ctx()); // J$343/L vs ~J$214
  assert(p.some((x) => x.startsWith("Price")), p.join("; "));
});

Deno.test("clean: odometer not above the last fill fails", () => {
  const p = cleanFillProblems(readFill({ odometer: 201500 }), ctx());
  assert(p.some((x) => x.includes("not above")), p.join("; "));
});

Deno.test("clean: too many km since the last fill fails", () => {
  const p = cleanFillProblems(readFill({ odometer: 203000 }), ctx());
  assert(p.some((x) => x.includes("too many")), p.join("; "));
});

Deno.test("clean: typed litres, typed odometer, unverified station, gas card each fail", () => {
  assert(cleanFillProblems(readFill({}, { readFromPhoto: ["amount"] }), ctx()).length > 0);
  assert(cleanFillProblems(readFill({}, { odometerMethod: "manual_override" }), ctx()).length > 0);
  assert(cleanFillProblems(readFill({}, { paymentSource: "company_card" }), ctx()).length > 0);
  assert(cleanFillProblems(readFill({}, { fillGroupId: "g1" }), ctx()).length > 0);
});

Deno.test("clean: too little history or too many litres fails", () => {
  assert(cleanFillProblems(readFill(), ctx({ recentFills: HISTORY.slice(0, 2) })).some((x) => x.includes("earlier fills")));
  assert(cleanFillProblems(readFill({}, { fuelVolume: 60 }), ctx()).some((x) => x.includes("tank")));
});

Deno.test("clean: driver-typed numbers are never auto-approved", () => {
  const p = cleanFillProblems(readFill({}, { decisionReason: "DRIVER_NUMBERS_REVIEW" }), ctx());
  assert(p.length > 0);
});

function deps(store: Record<string, Record<string, unknown>>, over: Partial<AutoApproveDeps> = {}) {
  const calls: string[] = [];
  const d: AutoApproveDeps = {
    decideStation: () => Promise.resolve({
      kind: "verified",
      station: { id: STATION, name: "RUBIS", address: null, status: "verified", organizationId: null },
      method: "gps_sure",
    }),
    loadRecentFills: () => Promise.resolve(HISTORY),
    tankCapacity: () => Promise.resolve(36),
    claim: () => {
      calls.push("claim");
      return Promise.resolve("tok");
    },
    stillHolds: () => Promise.resolve(true),
    release: () => {
      calls.push("release");
      return Promise.resolve();
    },
    approve: (tx) => {
      calls.push("approve");
      store[String(tx.id)] = { ...tx, status: "Approved" };
      return Promise.resolve("approved");
    },
    load: (id) => Promise.resolve(store[id] ?? null),
    save: (tx) => {
      calls.push("save");
      store[String(tx.id)] = tx;
      return Promise.resolve();
    },
    now: () => new Date("2026-11-30T23:41:00Z"),
    ...over,
  };
  return { d, calls };
}

Deno.test("auto: a clean fill is claimed and approved", async () => {
  const store = { "zz-fill-1": readFill() };
  const { d, calls } = deps(store);
  assertEquals(await tryAutoApproveCleanFill(readFill(), d), "approved");
  assertEquals(calls, ["claim", "approve"]);
  assertEquals(store["zz-fill-1"].status, "Approved");
});

Deno.test("auto: a fill that fails a check stays Pending with the reasons on it", async () => {
  const store = { "zz-fill-1": readFill({ odometer: 201500 }) };
  const { d, calls } = deps(store);
  assertEquals(await tryAutoApproveCleanFill(readFill({ odometer: 201500 }), d), "kept");
  assertEquals(calls, ["save"]);
  const saved = store["zz-fill-1"];
  assertEquals(saved.status, "Pending");
  const check = (saved.metadata as Record<string, unknown>).autoApproveCheck as Record<string, unknown>;
  assertEquals(check.passed, false);
  assert((check.problems as string[]).length > 0);
  // The station Roam is sure of shows while it waits.
  assertEquals([(saved as Record<string, unknown>).matchedStationId, (saved as Record<string, unknown>).vendor], [STATION, "RUBIS"]);
});

for (const [name, decision, why] of [
  ["isn't sure of the station", { kind: "blank", why: "few", placeId: null }, "few"],
  ["found no station there", { kind: "not_a_station" }, "no_station"],
] as const) {
  Deno.test(`auto: Roam ${name} → a clean fill is approved with the station blank`, async () => {
    const store: Record<string, Record<string, unknown>> = { "zz-fill-1": readFill({ vendor: "RUBIS", matchedStationId: "zz-guess" }) };
    let sent: unknown = "none";
    const { d, calls } = deps(store, { decideStation: () => Promise.resolve(decision) });
    const approve = d.approve;
    d.approve = (tx, station, method) => {
      sent = station;
      return approve(tx, station, method);
    };
    assertEquals(await tryAutoApproveCleanFill(store["zz-fill-1"], d), "approved");
    const saved = store["zz-fill-1"];
    const m = saved.metadata as Record<string, unknown>;
    assertEquals(calls, ["claim", "approve"]);
    assertEquals([sent, saved.vendor, saved.matchedStationId, m.verificationMethod, (m.stationUnsure as Record<string, unknown>).why], [null, undefined, undefined, "gps_not_sure", why]);
    assertEquals(saved.amount, -500);
  });

  Deno.test(`auto: Roam ${name} and the price is odd → waits for the price only`, async () => {
    const store: Record<string, Record<string, unknown>> = { "zz-fill-1": readFill({ amount: -800, vendor: "RUBIS" }) };
    const { d, calls } = deps(store, { decideStation: () => Promise.resolve(decision) });
    assertEquals(await tryAutoApproveCleanFill(store["zz-fill-1"], d), "kept");
    const saved = store["zz-fill-1"];
    const m = saved.metadata as Record<string, unknown>;
    const problems = (m.autoApproveCheck as Record<string, unknown>).problems as string[];
    assertEquals([calls, saved.status, saved.vendor, problems.length], [["save"], "Pending", undefined, 1]);
    assert(problems[0].startsWith("Price J$"));
  });
}

Deno.test("numbers read on the phone: photo is clean, typed or already flagged is not", () => {
  const { photoReadStatus: _s, decisionReason: _d, readFromPhoto: _r, ...m } = readFill().metadata as Record<string, unknown>;
  const phone = (extra: Record<string, unknown>) => cleanFillProblems(phoneReadFill({ ...readFill(), metadata: { ...m, ...extra } }), ctx());
  assertEquals(phone({ numbersFrom: "photo" }), []);
  assert(phone({ numbersFrom: "typed" }).includes("Total or litres not read from the photo"));
  assert(phone({ numbersFrom: "photo", photoReadStatus: "needs_look" }).length > 0);
  assert(phone({ numbersFrom: "photo", refusedCode: "X" }).includes("Refused fill kept for review"));
});

Deno.test("auto: someone already deciding it by hand → left alone", async () => {
  const store = { "zz-fill-1": readFill() };
  const { d, calls } = deps(store, { claim: () => Promise.resolve(null) });
  assertEquals(await tryAutoApproveCleanFill(readFill(), d), "skipped");
  assertEquals(calls, []);
});

Deno.test("auto: decided by hand mid-approve → nothing saved over it", async () => {
  const store = { "zz-fill-1": readFill() };
  const { d, calls } = deps(store, { approve: () => Promise.resolve("lost") });
  assertEquals(await tryAutoApproveCleanFill(readFill(), d), "skipped");
  assertEquals(calls, ["claim"]);
});

Deno.test("auto: can't post (no car) → claim given back, stays Pending with reason", async () => {
  const store = { "zz-fill-1": readFill() };
  const { d, calls } = deps(store, { approve: () => Promise.resolve("blocked") });
  assertEquals(await tryAutoApproveCleanFill(readFill(), d), "kept");
  assertEquals(calls, ["claim", "release", "save"]);
  assertEquals(store["zz-fill-1"].status, "Pending");
});

Deno.test("auto: a fill not read by the photo reader is skipped", async () => {
  const { d, calls } = deps({});
  assertEquals(await tryAutoApproveCleanFill(readFill({}, { photoReadStatus: "needs_look" }), d), "skipped");
  assertEquals(calls, []);
});

Deno.test("reader: a read fill goes to auto-approve; a failure there keeps it Pending", async () => {
  const waiting = {
    id: "zz-w",
    category: "Fuel",
    type: "Expense",
    status: "Pending",
    receiptUrl: "https://example.test/p.jpg",
    metadata: { captureId: CAPTURE, photoReadStatus: "waiting" },
    odometer: 201924,
  };
  for (const [result, expected] of [["approved", 1], ["kept", 0], ["throw", 0]] as const) {
    const store: Record<string, Record<string, unknown>> = { "zz-w": { ...waiting } };
    const seen: string[] = [];
    const rd: PhotoReaderDeps = {
      claim: () => Promise.resolve([{ transaction_id: "zz-w", organization_id: "zz-org", attempts: 1 }]),
      finish: () => Promise.resolve(),
      loadFill: (id) => Promise.resolve(store[id] ?? null),
      saveFill: (f) => {
        store[String(f.id)] = f;
        return Promise.resolve();
      },
      openPhoto: () => Promise.resolve("data:image/jpeg;base64,x"),
      readPump: () => Promise.resolve({ amount: 500, liters: 2.328, odometer: null }),
      readOdometer: () => Promise.resolve(null),
      now: () => new Date("2026-11-30T23:41:00Z"),
      autoApprove: (f) => {
        seen.push(String((f.metadata as Record<string, unknown>).photoReadStatus));
        if (result === "throw") return Promise.reject(new Error("boom"));
        return Promise.resolve(result);
      },
    };
    const run = await runFuelPhotoReader(rd);
    assertEquals(run.read, 1);
    assertEquals(run.autoApproved, expected);
    assertEquals(seen, ["read"]);
  }
});

Deno.test("auto: a fill edited while it was checked is left Pending, not overwritten", async () => {
  // Stored copy already has the driver's corrected amount; the checked copy is the old one.
  const store = { "zz-fill-1": { ...readFill(), amount: -4321 } };
  const { d, calls } = deps(store);
  assertEquals(await tryAutoApproveCleanFill(readFill(), d), "skipped");
  assertEquals(calls, ["claim", "release"]);
  assertEquals(store["zz-fill-1"].amount, -4321);
  assertEquals(store["zz-fill-1"].status, "Pending");
});

Deno.test("auto: the claim stamp alone does not count as an edit", async () => {
  const store = { "zz-fill-1": { ...readFill(), reviewClaim: { token: "tok", at: "2026-11-30T23:41:00Z" } } };
  const { d, calls } = deps(store);
  assertEquals(await tryAutoApproveCleanFill(readFill(), d), "approved");
  assertEquals(calls, ["claim", "approve"]);
  assertEquals("reviewClaim" in store["zz-fill-1"], false);
});

// 10 Dec: 5138KT photo read as 20,252 km; the car's last fill was 202,199 km (a dropped digit).
Deno.test("odometer: a reading below the last fill is out of line, with a plain reason", () => {
  const hist: RecentFill[] = [{ date: "2026-12-08", amount: 2000, liters: 9.4, odometer: 202199 }];
  const r = odometerOutOfLine({ date: "2026-12-10", odometer: 20252 }, hist);
  assertEquals(r.last, 202199);
  assert(r.reason?.includes("20,252 km") && r.reason.includes("202,199 km"), String(r.reason));
  assertEquals(odometerOutOfLine({ date: "2026-12-10", odometer: 202521 }, hist).reason, null);
  assertEquals(odometerOutOfLine({ date: "2026-12-10", odometer: 20252 }, []).reason, null);
});

Deno.test("auto: an out-of-line odometer goes to the odometer check, not Ready to approve", async () => {
  const store = { "zz-fill-1": readFill({ odometer: 20192 }) };
  const { d } = deps(store);
  assertEquals(await tryAutoApproveCleanFill(readFill({ odometer: 20192 }), d), "kept");
  const m = store["zz-fill-1"].metadata as Record<string, unknown>;
  assertEquals(m.needsLogReview, true);
  assertEquals(m.odometerOutOfLine, true);
  assertEquals(m.odometerLastFill, 201621);
  assert(String(m.logReviewReason).includes("not above the last fill"));
});

Deno.test("auto: other failed checks leave the odometer alone", async () => {
  const store = { "zz-fill-1": readFill({ amount: -800 }) };
  const { d } = deps(store);
  assertEquals(await tryAutoApproveCleanFill(readFill({ amount: -800 }), d), "kept");
  const m = store["zz-fill-1"].metadata as Record<string, unknown>;
  assertEquals(m.needsLogReview, undefined);
  assertEquals(m.odometerOutOfLine, undefined);
});

Deno.test("price check: misread total against the car's usual price", () => {
  const usual: RecentFill[] = [
    { date: "2026-12-11", amount: 3000, liters: 14.48, odometer: 202487 },
    { date: "2026-12-12", amount: 3000, liters: 14.225, odometer: 202697 },
    { date: "2026-12-09", amount: 3000, liters: 13.9, odometer: 202300 },
  ];
  const why = priceOutOfLine(300, 14.293, usual);
  assert(why != null && why.startsWith("J$20.99 a litre"), String(why));
  assertEquals(priceOutOfLine(3000, 14.293, usual), null);
  // 25% band: a real price rise still passes
  assertEquals(priceOutOfLine(3400, 14.293, usual), null);
});

Deno.test("price check: no history -> fixed J$150–300 range", () => {
  assertEquals(priceOutOfLine(3000, 14.293, []), null);
  assert(priceOutOfLine(300, 14.293, [])?.includes("J$150.00 to J$300.00"));
  assert(priceOutOfLine(30000, 14.293, []) != null);
  assertEquals(priceOutOfLine(null, 14.293, []), null);
  assertEquals(usualPricePerLitre([{ date: "2026-12-11", amount: 3000, liters: 14.48, odometer: null }]), null);
});

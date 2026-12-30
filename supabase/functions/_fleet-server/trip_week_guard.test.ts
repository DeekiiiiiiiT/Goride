/**
 * Run: deno test supabase/functions/_fleet-server/trip_week_guard.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  appLoggedWriteAnchors,
  closedWeekRefusal,
  deleteTripDecision,
  ledgerDriverWeek,
  storedRecordDriverWeek,
  tripPayAnchor,
  tripWeekGuardTestHooks,
  writeBlockedReason,
} from "./trip_week_guard.ts";

const logged = {
  id: "manual_1c4f6742",
  batchId: "live_driver_app",
  driverId: "driver-1",
  date: "2026-10-04",
  amount: 2500,
};

Deno.test("a late Sunday ride uses the Jamaica day, not the UTC date", () => {
  assertEquals(
    tripPayAnchor({ ...logged, date: "2026-10-05T02:18:00.000Z" }),
    "2026-09-28",
  );
  assertEquals(tripPayAnchor(logged), "2026-09-28");
});

Deno.test("delete refuses imports and closed weeks, and does not call a missing week locked", () => {
  assertEquals(deleteTripDecision(null, "open").allow, false);
  assertEquals(deleteTripDecision({ id: "uber-1", batchId: "uber_csv" }, "open"), {
    allow: false,
    status: 409,
    error: "Imported trips stay in the ledger.",
  });
  assertEquals(deleteTripDecision(logged, "frozen").allow, false);
  const missing = deleteTripDecision(logged, "missing");
  assertEquals(missing.allow, true);
  if (missing.allow) {
    assertEquals(missing.weekMissing, true);
    assertEquals(missing.rebuild, false);
  }
  const open = deleteTripDecision(logged, "open");
  assertEquals(open.allow, true);
  if (open.allow) assertEquals(open.rebuild, true);
});

Deno.test("csv saves are not gated; an app-logged edit checks both weeks", () => {
  assertEquals(
    appLoggedWriteAnchors({ id: "uber-1", batchId: "uber_csv", date: "2026-10-04", driverId: "d" }, null),
    null,
  );
  const pairs = appLoggedWriteAnchors(
    { ...logged, date: "2026-10-06" },
    { ...logged, date: "2026-10-04" },
  );
  assertEquals(pairs?.length, 2);
  assertEquals(writeBlockedReason(pairs, ["open", "frozen"]), "That pay week is closed, so this trip cannot be changed.");
  assertEquals(writeBlockedReason(pairs, ["open", "open"]), null);
});

Deno.test("a closed week is found whichever of the driver's ids a record carries", async () => {
  const asked: string[][] = [];
  tripWeekGuardTestHooks.loadAliases = () => Promise.resolve(new Map([["roam-1", "roam-1"], ["uber-1", "roam-1"], ["old-1", "roam-1"], ["roam-2", "roam-2"]]));
  tripWeekGuardTestHooks.loadWeeks = (ids) => {
    asked.push(ids);
    return Promise.resolve([{ driver_id: "roam-1", period_anchor: "2026-09-28", status: "Finalized", closed_at: "2026-10-06T00:00:00Z", metadata: {} }]);
  };
  try {
    assertEquals((await closedWeekRefusal([{ driverId: "uber-1", week: "2026-09-28" }]))?.closedWeeks, ["2026-09-28"]);
    assertEquals(asked[0], ["old-1", "roam-1", "uber-1"]);
    assertEquals(await closedWeekRefusal([{ driverId: "roam-2", week: "2026-09-28" }]), null);
  } finally {
    tripWeekGuardTestHooks.loadAliases = undefined;
    tripWeekGuardTestHooks.loadWeeks = undefined;
  }
});

Deno.test("many records at once: only the driver's own closed weeks refuse, in one read", async () => {
  let reads = 0;
  tripWeekGuardTestHooks.loadAliases = () => Promise.resolve(new Map());
  tripWeekGuardTestHooks.loadWeeks = () => {
    reads++;
    return Promise.resolve([
      { driver_id: "driver-1", period_anchor: "2026-09-28", status: "Finalized", closed_at: "2026-10-06T00:00:00Z", metadata: {} },
      { driver_id: "driver-2", period_anchor: "2026-10-05", status: "Open", metadata: {} },
    ]);
  };
  try {
    const refused = await closedWeekRefusal([
      storedRecordDriverWeek("trip:a", logged),
      storedRecordDriverWeek("trip:b", { driverId: "driver-2", date: "2026-10-06" }),
      ledgerDriverWeek({ driver_id: "driver-1", effective_at: "2026-10-01T12:00:00Z" }),
    ]);
    assertEquals(refused?.closedWeeks, ["2026-09-28"]);
    assertEquals(refused?.error, "Nothing was deleted. The pay week starting 28 Sept 2026 is closed. Reopen it first.");
    assertEquals(reads, 1);
    // Another driver's closed week, and a company cost with no driver, hold nothing.
    assertEquals(await closedWeekRefusal([{ driverId: "driver-2", week: "2026-09-28" }]), null);
    assertEquals(storedRecordDriverWeek("transaction:x", { date: "2026-10-01", amount: 5 }), null);
  } finally {
    tripWeekGuardTestHooks.loadAliases = undefined;
    tripWeekGuardTestHooks.loadWeeks = undefined;
  }
});

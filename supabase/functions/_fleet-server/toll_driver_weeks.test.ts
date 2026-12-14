import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  driversNeedingTollWeek,
  ensureTollDriverWeeks,
  type TollDriverWeekDeps,
} from "./toll_driver_weeks.ts";

function deps(over: Partial<TollDriverWeekDeps> & { made?: string[] }): TollDriverWeekDeps {
  const made = over.made ?? [];
  return {
    isTollsV2On: over.isTollsV2On ?? (async () => true),
    weekTollLines: over.weekTollLines ?? (async () => []),
    driversWithWeek: over.driversWithWeek ?? (async () => new Set<string>()),
    createWeek: over.createWeek ?? (async (d) => {
      made.push(d);
    }),
    aliasMap: over.aliasMap ?? (async () => new Map()),
  };
}

Deno.test("a driver with toll money and no week gets one", async () => {
  const made: string[] = [];
  const r = await ensureTollDriverWeeks(
    "org-1",
    "2026-11-30",
    deps({
      made,
      weekTollLines: async () => [{ driverId: "kenny", spendMinor: 50000, owesFleetMinor: 50000 }],
    }),
  );
  assertEquals(made, ["kenny"]);
  assertEquals(r.created, ["kenny"]);
});

Deno.test("a driver who already has the week is left alone", async () => {
  const made: string[] = [];
  await ensureTollDriverWeeks(
    "org-1",
    "2026-11-30",
    deps({
      made,
      weekTollLines: async () => [{ driverId: "kenny", spendMinor: 50000 }],
      driversWithWeek: async () => new Set(["kenny"]),
    }),
  );
  assertEquals(made, []);
});

Deno.test("J$0 toll lines and blank drivers are skipped", () => {
  assertEquals(
    driversNeedingTollWeek(
      [
        { driverId: "a", spendMinor: 0, owesFleetMinor: 0, fleetOwesMinor: 0 },
        { driverId: "", spendMinor: 100 },
        { driverId: "b", fleetOwesMinor: 2500 },
      ],
      new Set(),
    ),
    ["b"],
  );
});

Deno.test("companies not on the new toll system are skipped", async () => {
  const made: string[] = [];
  await ensureTollDriverWeeks(
    "org-1",
    "2026-11-30",
    deps({
      made,
      isTollsV2On: async () => false,
      weekTollLines: async () => [{ driverId: "kenny", spendMinor: 50000 }],
    }),
  );
  assertEquals(made, []);
});

Deno.test("one failed week never stops the others or throws", async () => {
  const made: string[] = [];
  const r = await ensureTollDriverWeeks(
    "org-1",
    "2026-11-30",
    deps({
      weekTollLines: async () => [
        { driverId: "a", spendMinor: 100 },
        { driverId: "b", spendMinor: 100 },
      ],
      createWeek: async (d) => {
        if (d === "a") throw new Error("boom");
        made.push(d);
      },
    }),
  );
  assertEquals(made, ["b"]);
  assertEquals(r.errors.length, 1);
});

Deno.test("a bad week key does nothing", async () => {
  const r = await ensureTollDriverWeeks("org-1", "not-a-week", deps({}));
  assertEquals(r, { created: [], errors: [] });
});

Deno.test("a driver whose week is saved under another of their ids is left alone", async () => {
  const made: string[] = [];
  await ensureTollDriverWeeks(
    "org-1",
    "2026-11-30",
    deps({
      made,
      weekTollLines: async () => [{ driverId: "auth-id", spendMinor: 50000 }],
      driversWithWeek: async () => new Set(["legacy-id"]),
      aliasMap: async () => new Map([["auth-id", "legacy-id"]]),
    }),
  );
  assertEquals(made, []);
});

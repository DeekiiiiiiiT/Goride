import { assertEquals } from "jsr:@std/assert@1.0.13";
import { possibleFillFlagsForGate } from "./fuel_week_closable_gate.ts";
import { buildFuelWeekChecks } from "../../../packages/fuel-core/src/fuelWeekChecks.ts";

const V = "5179KZ";
const day = (n: number) => new Date(Date.UTC(2026, 10, 20 + n)).toISOString().slice(0, 10);

Deno.test("Finalize and Fuel checks name the same stretch, card charges or not", () => {
  const fills: Record<string, unknown>[] = Array.from({ length: 24 }, (_, i) => ({
    id: `h${i}`, vehicleId: V, date: day(i), odometer: 198_389 + i * 200,
  }));
  fills.push(
    { id: "e16a", vehicleId: V, date: "2026-12-14T14:38:00", odometer: 203451 },
    // The 15 Dec card charge carrying the 16 Dec photo's reading.
    { id: "c3af", vehicleId: V, date: "2026-12-15", odometer: 203913, entrySource: "fuel-card", metadata: { importSource: "jaa_raw", jaaRowKind: "approved_fuel" } },
    { id: "04c5", vehicleId: V, date: "2026-12-16", odometer: 203913 },
  );
  const week = { weekStart: "2026-12-14", weekEnd: "2026-12-20" };
  const screen = buildFuelWeekChecks({ fills, ...week, todayYmd: week.weekEnd, dispositions: [] })
    .possibleFills.map((f) => f.flagId);
  const gate = possibleFillFlagsForGate(fills, week.weekStart, week.weekEnd).map((f) => f.flagId);
  assertEquals(gate, screen);
  assertEquals(gate.includes("stretch:5179KZ:2026-12-14:2026-12-16"), true);
  assertEquals(gate.includes("stretch:5179KZ:2026-12-14:2026-12-15"), false);
});

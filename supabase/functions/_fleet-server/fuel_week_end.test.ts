import { assertEquals } from "jsr:@std/assert";
import { fuelWeekEnd } from "./fuel_period_routes.ts";

Deno.test("missing week end means Sunday", () => assertEquals(fuelWeekEnd("2026-08-24"), "2026-08-30"));
Deno.test("end equal to start means Sunday", () => assertEquals(fuelWeekEnd("2026-08-24", "2026-08-24"), "2026-08-30"));
Deno.test("a real end date is kept", () => assertEquals(fuelWeekEnd("2026-08-24", "2026-08-30T00:00:00Z"), "2026-08-30"));
Deno.test("month rollover", () => assertEquals(fuelWeekEnd("2026-08-31", ""), "2026-09-06"));

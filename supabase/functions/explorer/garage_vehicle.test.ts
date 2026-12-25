import { assertEquals } from "jsr:@std/assert@1";
import { splitVehicles } from "./garage_vehicle.ts";

Deno.test("the export lists removed vehicles on their own, never as active", () => {
  const now = { id: "a", removed_at: null }, old = { id: "b", removed_at: "2026-12-25T00:00:00Z" };
  assertEquals(splitVehicles([now, old]), { user_vehicle: [now], removed_vehicle: [old] });
  assertEquals(splitVehicles([]), { user_vehicle: [], removed_vehicle: [] });
});

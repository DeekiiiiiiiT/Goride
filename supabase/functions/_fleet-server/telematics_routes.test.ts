import { assertEquals } from "jsr:@std/assert@1";
import { telematicsRangeError } from "./telematics_routes.ts";

Deno.test("range: a week is fine", () => {
  assertEquals(telematicsRangeError("2026-12-01", "2026-12-07"), null);
});

Deno.test("range: bad dates, backwards, or too long refused", () => {
  assertEquals(telematicsRangeError("1 Dec", "2026-12-07") !== null, true);
  assertEquals(telematicsRangeError("2026-12-07", "2026-12-01") !== null, true);
  assertEquals(telematicsRangeError("2026-01-01", "2026-12-31") !== null, true);
});

import { assertEquals } from "jsr:@std/assert@1";
import { pinUsable } from "./fuel_station_match.ts";

Deno.test("a fill is never matched to a live station whose pin nobody checked", () => {
  assertEquals(pinUsable({ status: "verified", pin_state: "confirmed" }), true);
  assertEquals(pinUsable({ status: "verified", pin_state: "unchecked" }), false);
  assertEquals(pinUsable({ status: "verified", pin_state: "offset" }), false);
  // One the apps found is a suggestion, as before.
  assertEquals(pinUsable({ status: "learnt", pin_state: "unchecked" }), true);
  assertEquals(pinUsable({ status: "learnt", pin_state: "offset" }), false);
});

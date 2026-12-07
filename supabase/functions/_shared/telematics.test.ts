import { assertEquals } from "jsr:@std/assert@1";
import { cleanTelematicsDays, normalizeTrackerId, sameSecret } from "./telematics.ts";

Deno.test("tracker ID: spaces and dashes removed, upper case", () => {
  assertEquals(normalizeTrackerId(" 3520-9311 2345678 "), "352093112345678");
  assertEquals(normalizeTrackerId("abc123"), "ABC123");
});

Deno.test("tracker ID: empty means no tracker, bad value refused", () => {
  assertEquals(normalizeTrackerId(""), null);
  assertEquals(normalizeTrackerId(null), null);
  assertEquals(normalizeTrackerId("12345"), false);
  assertEquals(normalizeTrackerId("1234567890123456789012"), false);
  assertEquals(normalizeTrackerId("12345#78"), false);
});

Deno.test("day rows: good row kept and cleaned", () => {
  const out = cleanTelematicsDays([{
    trackerId: "11112222",
    day: "2026-12-06",
    distanceKm: 42.456,
    engineMinutes: 95.4,
    idleMinutes: 12,
    movingMinutes: 80,
    positions: 300,
    firstFixAt: "2026-12-06T11:00:00Z",
    lastFixAt: "2026-12-06T22:00:00Z",
    lastLat: 18.0,
    lastLng: -76.8,
  }]);
  if ("error" in out) throw new Error(out.error);
  assertEquals(out.dropped, 0);
  assertEquals(out.rows[0].distanceKm, 42.46);
  assertEquals(out.rows[0].engineMinutes, 95);
  assertEquals(out.rows[0].startOdometerKm, null);
});

Deno.test("day rows: bad tracker, bad day, negative or impossible km dropped", () => {
  const out = cleanTelematicsDays([
    { trackerId: "1", day: "2026-12-06", distanceKm: 1 },
    { trackerId: "11112222", day: "6 Dec", distanceKm: 1 },
    { trackerId: "11112222", day: "2026-12-06", distanceKm: -3 },
    { trackerId: "11112222", day: "2026-12-06", distanceKm: 9000 },
    { trackerId: "11112222", day: "2026-12-06", distanceKm: 10, lastLat: 200, lastLng: 0 },
  ]);
  if ("error" in out) throw new Error(out.error);
  assertEquals(out.dropped, 4);
  assertEquals(out.rows.length, 1);
  assertEquals(out.rows[0].lastLat, null);
});

Deno.test("day rows: not a list or too many refused", () => {
  assertEquals("error" in cleanTelematicsDays({}), true);
  assertEquals("error" in cleanTelematicsDays(new Array(2001).fill({})), true);
});

Deno.test("secret compare", () => {
  assertEquals(sameSecret("abc", "abc"), true);
  assertEquals(sameSecret("abc", "abd"), false);
  assertEquals(sameSecret("", ""), false);
});

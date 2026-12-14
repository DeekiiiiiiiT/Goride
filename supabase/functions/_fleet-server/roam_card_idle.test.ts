import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { roamCardIdleFromTotals } from "./roam_card_idle.ts";

Deno.test("no top-up this week and the card is empty → not needed", () => {
  assertEquals(
    roamCardIdleFromTotals({ hasHistory: true, sentMinor: 19_000_000, spentMinor: 19_323_830, topupInWeek: false }),
    true,
  );
});

Deno.test("money still on the card → statement needed", () => {
  assertEquals(
    roamCardIdleFromTotals({ hasHistory: true, sentMinor: 20_500_000, spentMinor: 19_323_830, topupInWeek: false }),
    false,
  );
});

Deno.test("a top-up inside the week → statement needed", () => {
  assertEquals(roamCardIdleFromTotals({ hasHistory: true, sentMinor: 0, spentMinor: 0, topupInWeek: true }), false);
});

Deno.test("no Roam statement ever imported → statement needed", () => {
  assertEquals(roamCardIdleFromTotals({ hasHistory: false }), false);
  assertEquals(roamCardIdleFromTotals(null), false);
});

Deno.test("less than J$1,000 left counts as empty", () => {
  assertEquals(
    roamCardIdleFromTotals({ hasHistory: true, sentMinor: 100_000, spentMinor: 1, topupInWeek: false }),
    true,
  );
  assertEquals(
    roamCardIdleFromTotals({ hasHistory: true, sentMinor: 100_001, spentMinor: 1, topupInWeek: false }),
    false,
  );
});

/** Batch C4 (6 Dec): reading slips the owner was asked about — oil grades, brand-only and empty lines, headlamp beams. */
import { assertEquals } from "jsr:@std/assert@1";
import { specValueCore } from "./manual_placement.ts";
import { BRAND_ONLY_OIL_NOTE, EMPTY_FIGURE_NOTE, resolveDraftClashes, type DraftRow } from "./maintenance_manual_specs_prompt.ts";
import { bulbPosition, withBeamsFromBulbs } from "./bulb_position.ts";

const row = (key: string, value: Record<string, unknown>, kind = "fluid"): DraftRow => ({
  kind,
  key,
  appliesTo: null,
  value,
  confidence: "likely",
  version_ids: ["car1"],
  draft_note: null,
});

Deno.test("C4: 0W-8 is a grade, so the JASO wording and the plain grade are one oil", () => {
  assertEquals(specValueCore("fluid", "engine_oil_grade", { value: "JASO GLV-1 0W-8" }), "0w-8");
  assertEquals(specValueCore("fluid", "engine_oil_grade", { value: "0W-8" }), "0w-8");
  assertEquals(specValueCore("fluid", "engine_oil_grade", { value: "Toyota SP 0W-20" }), "0w-20");
  const rows = [row("engine_oil_grade", { value: "0W-8" }), row("engine_oil_grade", { value: "JASO GLV-1 0W-8" })];
  resolveDraftClashes(rows);
  assertEquals(rows.map((r) => r.version_ids), [["car1"], ["car1"]]);
});

Deno.test("C4: a brand-only oil line gives the car up to the grade beside it — no question", () => {
  const grade = row("engine_oil_grade", { value: "0W-16" });
  const brand = row("engine_oil_grade", { value: "Toyota Genuine Castle Motor Oil" });
  resolveDraftClashes([grade, brand]);
  assertEquals(grade.version_ids, ["car1"]);
  assertEquals(grade.draft_note, null);
  assertEquals(brand.version_ids, []);
  assertEquals(brand.draft_note, BRAND_ONLY_OIL_NOTE);
  // Two real grades still clash (a genuine doubt).
  const a = row("engine_oil_grade", { value: "0W-16" });
  const b = row("engine_oil_grade", { value: "5W-30" });
  resolveDraftClashes([a, b]);
  assertEquals([a.version_ids, b.version_ids], [[], []]);
});

Deno.test("C4: a line with no figure gives the car up to the same line with one", () => {
  const empty = row("room_lamp", { printed_name: "Room lamp" }, "bulb");
  const led = row("room_lamp", { printed_name: "Room lamp", bulb_ref: "LED" }, "bulb");
  resolveDraftClashes([empty, led]);
  assertEquals(led.version_ids, ["car1"]);
  assertEquals(empty.version_ids, []);
  assertEquals(empty.draft_note, EMPTY_FIGURE_NOTE);
});

Deno.test("C4: one page's H11 + HB3 headlamp is the low and the high beam; one bulb alone stays as printed", () => {
  const page = [
    { kind: "bulb", key: "Headlamp — Halogen headlamp", appliesTo: null, value: { bulb_ref: "H11" } },
    { kind: "bulb", key: "Headlamp — Halogen headlamp", appliesTo: null, value: { bulb_ref: "HB3" } },
  ];
  const out = withBeamsFromBulbs(page);
  assertEquals(out.map((r) => bulbPosition(r.key, r.appliesTo)), ["headlamp_low_beam", "headlamp_high_beam"]);
  assertEquals(page[0].key, "Headlamp — Halogen headlamp", "the input is not changed");
  assertEquals(withBeamsFromBulbs([page[0]])[0].key, "Headlamp — Halogen headlamp");
  // A dual bulb (H4) never gets a beam from its type.
  assertEquals(withBeamsFromBulbs([page[0], { ...page[1], value: { bulb_ref: "H4" } }])[0].key, "Headlamp — Halogen headlamp");
});

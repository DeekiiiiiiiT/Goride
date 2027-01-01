/** Which car a sheet is for: read from the page, kept through placing, and never a clash between two versions. */
import { assertEquals } from "jsr:@std/assert@1";
import { planCarMatch, planDraftTicks } from "./maintenance_manual_car_match.ts";
import { closeForNote } from "./maintenance_manual_final.ts";
import { buildSpecDraftRows, buildSpecsPagePrompt, parseSpecsPage, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";

const car = (id: string): SpecVersion => ({ id, year_from: 2009, year_to: 2015, drivetrain: "2WD" }) as never;
const tyre = (size: string, extra: Record<string, unknown> = {}) => ({ kind: "tyre", key: "front", value: { size, pressure_kpa: 220 }, confidence: "high", ...extra });
const book = { engineCodes: [], market: null } as never;

Deno.test("the sheet's own car name is on every value of the page, and a row's own name wins", () => {
  const page = parseSpecsPage({ sheet_cars: ["ステップワゴン スパーダ"], specs: [tyre("205/55R17"), tyre("195/65R15", { sheet_cars: ["ステップワゴン"] })] });
  assertEquals(page.rows.map((r) => r.sheetCars), [["ステップワゴン スパーダ"], ["ステップワゴン"]]);
  assertEquals(parseSpecsPage({ specs: [tyre("205/55R17")] }).rows[0].sheetCars, null);
  assertEquals(parseSpecsPage({ sheet_cars: "null", specs: [tyre("205/55R17")] }).rows[0].sheetCars, null);
});

Deno.test("a heading that names two cars is two names, however the reader joins them", () => {
  for (const both of ["ステップワゴン／ステップワゴン スパーダ", "ステップワゴン、ステップワゴン スパーダ", "ステップワゴン\nステップワゴン スパーダ"]) {
    assertEquals(parseSpecsPage({ sheet_cars: both, specs: [tyre("205/55R17")] }).rows[0].sheetCars, ["ステップワゴン", "ステップワゴン スパーダ"]);
  }
});

Deno.test("two sheets on one page that print one figure: the figure keeps both names", () => {
  const page = parseSpecsPage({ specs: [tyre("205/60R16", { sheet_cars: ["Plain"] }), tyre("205/60R16", { sheet_cars: ["Spada"] })] });
  const rows = buildSpecDraftRows({ parsed: page.rows, versions: [car("a")], book });
  assertEquals(rows.map((r) => r.sheet_cars), [["Plain", "Spada"]]);
  const open = parseSpecsPage({ specs: [tyre("205/60R16", { sheet_cars: ["Plain"] }), tyre("205/60R16")] });
  assertEquals(buildSpecDraftRows({ parsed: open.rows, versions: [car("a")], book })[0].sheet_cars, null);
});

Deno.test("two versions' figures for one lamp are not a clash once each is off the other's car", () => {
  const lamp = (id: string, value: unknown) => ({ id, kind: "bulb", key: "front_position", value, applies_to: null, draft_note: null, version_ids: [], confidence: "likely" });
  const drafts = [lamp("plain", { bulb_ref: "W5W" }), lamp("spada", { bulb_ref: "H8" })];
  const versions = [car("RK1"), car("RK5")];
  const wrongCars = new Map([["plain", new Set(["RK5"])], ["spada", new Set(["RK1"])]]);
  const ticks = planDraftTicks({ drafts, versions, book, wrongCars });
  assertEquals(ticks.map((t) => t.version_ids), [["RK1"], ["RK5"]]);
  // No Spada in the catalogue: the value says why it has no car, and is closed without asking a reader.
  const alone = planDraftTicks({ drafts: [drafts[1]], versions: [car("RK1")], book, wrongCars })[0];
  assertEquals([alone.version_ids.length, closeForNote(alone.draft_note)?.kind], [0, "no_car"]);
  // The same two with nothing known about their cars do clash.
  assertEquals(ticks.map((t) => t.draft_note), [null, null]);
  assertEquals(planDraftTicks({ drafts, versions, book }).every((t) => t.draft_note !== null), true);
});

Deno.test("a new car is never offered another version's approved or set-aside value", () => {
  const spec = (id: string, status: string) => ({ id, kind: "tyre", key: "front", value: { size: "205/55R17" }, applies_to: null, status, version_ids: [], set_aside_kind: status === "rejected" ? "no_car" : null, draft_note: null, reject_reason: null });
  const specs = [spec("x", "active"), spec("y", "rejected")];
  const all = planCarMatch(specs, [car("RK1")], book, "RK1");
  assertEquals([all.write.length, all.reopen.length], [1, 1]);
  const none = planCarMatch(specs, [car("RK1")], book, "RK1", new Map([["x", new Set(["RK1"])], ["y", new Set(["RK1"])]]));
  assertEquals([none.write.length, none.reopen.length], [0, 0]);
  const listed = { ...spec("y", "rejected"), version_ids: ["RK1"] };
  assertEquals(planCarMatch([listed], [car("RK1")], book, "RK1", new Map([["y", new Set(["RK1"])]])).reopen.length, 0);
});

Deno.test("the reader is asked for the sheet's car and for a heading's own mark", () => {
  const prompt = buildSpecsPagePrompt({ pageNo: 276, manualTitle: "StepWGN", market: "JP" });
  assertEquals(prompt.includes('"sheet_cars"'), true);
  assertEquals(prompt.includes("4WD 車のみ"), true);
});

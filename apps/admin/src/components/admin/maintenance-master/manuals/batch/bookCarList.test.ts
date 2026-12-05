import { describe, expect, it } from "vitest";
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { BookSpecs } from "./bookCar";
import type { QuickAddCar, QuickAddPlan } from "./quickAddCar";
import { bookCarList, buildEnds, mergedEngineType, mergedGearbox, modelCarList, type ModelBook } from "./bookCarList";

/**
 * BU-ENG-74 — the list is what the BU-ENG-69/70 pastes did by hand. The fixtures are the catalogue rows as they stood
 * before those pastes (C-HR NGX50 4WD missing, Town Ace S402M `4AT` / `2WD`) and the payloads `quickAddPlan` builds
 * from the printed rows (the reader is tested on the real pages in bookManualGearbox.test.ts).
 */

const payload = (over: Partial<VehicleCatalogCreatePayload>): VehicleCatalogCreatePayload =>
  ({ make: "Toyota", model: "C-HR", market: "JP", ...over }) as VehicleCatalogCreatePayload;

const quick = (id: string, p: VehicleCatalogCreatePayload): QuickAddCar => ({ id, label: `${p.make} ${p.model} ${p.chassis_code}`, payload: p, form: {} });

const plan = (cars: QuickAddCar[]): QuickAddPlan => ({ ok: true, cars, addable: cars, missingCars: [], missing: [] }) as unknown as QuickAddPlan;

const specs = (codes: string[], over: Partial<BookSpecs> = {}): BookSpecs =>
  ({
    page: { pdf_page: 443, text: "" },
    variants: codes.map((code) => ({ model_code: code })),
    gearboxes: [
      { kind: "cvt", word: "CVT", pdf_page: 441 },
      { kind: "manual", word: "MT", pdf_page: 440 },
    ],
    model_codes: codes,
    engine_codes: [],
    displacement_cc: null,
    code_words: {},
    printed_page: null,
    generation: null,
    has_motor: false,
    ...over,
  }) as unknown as BookSpecs;

const car = (over: Partial<VehicleCatalogRecord> & { market?: string | null; merged_into_id?: string | null }): VehicleCatalogRecord =>
  ({ make: "Toyota", model: "C-HR", status: "active", merged_into_id: null, ...over }) as unknown as VehicleCatalogRecord;

describe("BU-ENG-74 mergedGearbox / mergedEngineType", () => {
  it("fills a blank, adds / MT keeping Roam's own word, otherwise leaves Roam's", () => {
    expect(mergedGearbox("", "CVT")).toBe("CVT");
    expect(mergedGearbox("4AT", "AT / MT")).toBe("4AT / MT");
    expect(mergedGearbox("CVT / MT", "CVT / MT")).toBeNull();
    expect(mergedGearbox("CVT", "CVT")).toBeNull();
    expect(mergedGearbox("CVT", "")).toBeNull();
  });
  it("adds the turbo word only", () => {
    expect(mergedEngineType("", "Turbo")).toBe("Turbo");
    expect(mergedEngineType("Petrol", "Turbo")).toBe("Turbo Petrol");
    expect(mergedEngineType("Hybrid", "Hybrid Turbo")).toBe("Hybrid Turbo");
    expect(mergedEngineType("Turbo Petrol", "Turbo")).toBeNull();
  });
});

describe("BU-ENG-74 bookCarList", () => {
  const NGX10 = car({ id: "945784c0-816d-44cf-9efb-7073d1e9ca3b", chassis_code: "NGX10", engine_code: "8NR-FTS", drivetrain: "FF", transmission: "CVT", market: "JP", production_start_year: 2016, production_start_month: 12, engine_type: "Turbo Petrol", fuel_category: "Petrol", fuel_type: "Petrol", body_type: "SUV" });
  const NGX50_FF = car({ id: "3a167c66-346f-4122-a957-324a368e0822", chassis_code: "NGX50", engine_code: "2ZR-FAE", drivetrain: "FF", transmission: "CVT", market: "JP", production_start_year: 2016, production_start_month: 12, production_end_year: 2019, production_end_month: 9, fuel_category: "Petrol", fuel_type: "Petrol", body_type: "SUV", engine_type: "Petrol" });

  it("C-HR 2019-10 book: NGX50 4WD is New (Roam's NGX50 ended 2019-09), NGX10 is Complete", () => {
    const list = bookCarList({
      plan: plan([
        quick("v:NGX10:8NR-FTS", payload({ chassis_code: "NGX10", engine_code: "8NR-FTS", drivetrain: "FF", transmission: "CVT", engine_type: "Turbo Petrol", fuel_category: "Petrol", fuel_type: "Petrol", body_type: "SUV", production_start_year: 2019, production_start_month: 10 })),
        quick("v:NGX50:2ZR-FAE", payload({ chassis_code: "NGX50", engine_code: "2ZR-FAE", drivetrain: "4WD", transmission: "CVT", fuel_category: "Petrol", fuel_type: "Petrol", body_type: "SUV", production_start_year: 2019, production_start_month: 10 })),
      ]),
      specs: specs(["NGX10", "NGX50"]),
      catalog: [NGX10, NGX50_FF],
      edition: { year: 2019, month: 10 },
      market: "JP",
    });
    expect(list.noTable).toBe(false);
    expect(list.bookCodes).toEqual(["NGX10", "NGX50"]);
    expect(list.lines.map((l) => l.kind)).toEqual(["complete", "new"]);
    const fresh = list.lines[1];
    expect(fresh.kind === "new" && fresh.car.payload.drivetrain).toBe("4WD");
    expect(fresh.kind === "new" && fresh.page).toBe("page 443");
    expect(list.summary).toBe("This book prints 2 cars. 1 is new and 1 is complete.");
    expect(list.buttonLabel).toBe("Add these cars (1 new)");
  });

  it("Town Ace: S402M 4AT / 2WD fills in 4AT / MT and FR, keeps the server check on what was read", () => {
    const s402m = car({ id: "11111111-1111-4111-8111-111111111111", make: "Toyota", model: "Town Ace", chassis_code: "S402M", engine_code: "3SZ-VE", drivetrain: "2WD", transmission: "4AT", production_start_year: 2008, production_start_month: 2, fuel_category: "Petrol", fuel_type: "Petrol", body_type: "Van", engine_type: "Petrol" });
    const list = bookCarList({
      plan: plan([quick("v:S402M:3SZ-VE", payload({ model: "Town Ace", chassis_code: "S402M", engine_code: "3SZ-VE", drivetrain: "FR", transmission: "AT / MT", fuel_category: "Petrol", fuel_type: "Petrol", body_type: "Van" }))]),
      specs: specs(["S402M"], { page: { pdf_page: 218, text: "" } as BookSpecs["page"], gearboxes: [{ kind: "automatic", word: "Automatic", pdf_page: 222 }, { kind: "manual", word: "MT", pdf_page: 222 }] }),
      catalog: [s402m],
      edition: { year: 2010, month: 7 },
      market: "JP",
    });
    expect(list.lines).toHaveLength(1);
    const line = list.lines[0];
    expect(line.kind).toBe("fill");
    if (line.kind !== "fill") return;
    const byKey = Object.fromEntries(line.facts.map((f) => [f.key, f]));
    expect(byKey.transmission.set).toEqual({ transmission: "4AT / MT" });
    expect(byKey.transmission.expect).toEqual({ transmission: "4AT" });
    expect(byKey.transmission.page).toBe("page 222");
    expect(byKey.drivetrain.set).toEqual({ drivetrain: "FR" });
    expect(byKey.drivetrain.disagrees).toBeUndefined();
    expect(byKey.market.set).toEqual({ market: "JP" });
    expect(byKey.market.expect).toEqual({ market: null });
    expect(byKey.production_start_month).toBeUndefined(); // the car starts 2008, the book is 2010
    expect(list.buttonLabel).toBe("Add these cars (1 filled in)");
  });

  it("a drive the book contradicts is flagged, never quietly less precise", () => {
    const ff = car({ id: "22222222-2222-4222-8222-222222222222", chassis_code: "NGX10", engine_code: "8NR-FTS", drivetrain: "FF", transmission: "CVT", market: "JP", production_start_year: 2019 });
    const list = bookCarList({
      plan: plan([quick("v", payload({ chassis_code: "NGX10", engine_code: "8NR-FTS", drivetrain: "4WD", transmission: "CVT" }))]),
      specs: specs(["NGX10"]),
      catalog: [ff],
      edition: { year: 2019, month: 10 },
      market: "JP",
    });
    const line = list.lines[0];
    expect(line.kind).toBe("fill");
    if (line.kind !== "fill") return;
    expect(line.facts.find((f) => f.key === "drivetrain")?.disagrees).toBe(true);
    // the start month: the car starts in the book's own year with no month
    expect(line.facts.find((f) => f.key === "production_start_month")?.set).toEqual({ production_start_month: 10 });
  });

  it("Camry 2026 book prints no 型式 table: no car can be added", () => {
    const list = bookCarList({ plan: plan([]), specs: specs([], { variants: [] }), catalog: [], edition: { year: 2026, month: 1 }, market: null });
    expect(list).toEqual({ lines: [], noTable: true, bookCodes: [], summary: "", buttonLabel: "" });
    expect(bookCarList({ plan: plan([]), specs: null, catalog: [], edition: null, market: null }).noTable).toBe(true);
  });

  it("a merged or retired car is never filled", () => {
    const merged = car({ id: "33333333-3333-4333-8333-333333333333", chassis_code: "NGX10", engine_code: "8NR-FTS", merged_into_id: "x" });
    const list = bookCarList({
      plan: plan([quick("v", payload({ chassis_code: "NGX10", engine_code: "8NR-FTS", drivetrain: "FF", transmission: "CVT" }))]),
      specs: specs(["NGX10"]),
      catalog: [merged],
      edition: { year: 2019, month: 10 },
      market: "JP",
    });
    expect(list.lines.map((l) => l.kind)).toEqual(["new"]);
  });
});

describe("BU-ENG-74 buildEnds / modelCarList", () => {
  const empty = { lines: [], noTable: false, bookCodes: [], summary: "", buttonLabel: "" };
  const book = (label: string, year: number, month: number | null, codes: string[], page = 300): ModelBook => ({
    label,
    edition: { year, month },
    printed: codes.map((code) => ({ code, engine: null })),
    page,
    list: { ...empty, bookCodes: codes },
  });
  const open = car({ id: "44444444-4444-4444-8444-444444444444", model: "Probox", chassis_code: "NCP160V", production_start_year: 2014, production_start_month: 8 });
  const stays = car({ id: "55555555-5555-4555-8555-555555555555", model: "Probox", chassis_code: "NHP160V", production_start_year: 2018, production_start_month: 11 });

  it("ends the month before the next edition that no longer prints the car", () => {
    const ends = buildEnds([book("2018 book", 2018, 11, ["NCP160V", "NHP160V"], 340), book("2022 book", 2022, 8, ["NHP160V"], 342)], [open, stays]);
    expect(ends).toHaveLength(1);
    const end = ends[0];
    expect(end.kind === "ends" && end.carId).toBe(open.id);
    if (end.kind !== "ends") return;
    expect(end.facts[0].set).toEqual({ production_end_year: 2022, production_end_month: 7 });
    expect(end.facts[0].page).toBe("2018 book · page 340 and 2022 book · page 342");
  });

  it("74-24: never when the next edition prints the same 型式 with only another body letter (Town Ace van-only book)", () => {
    const truck = car({ id: "66666666-6666-4666-8666-666666666666", model: "Townace", chassis_code: "S403U", production_start_year: 2020, production_start_month: 6 });
    const van = car({ id: "77777777-7777-4777-8777-777777777777", model: "Townace", chassis_code: "S403M", production_start_year: 2020, production_start_month: 6 });
    expect(buildEnds([book("Jun 2020 book", 2020, 6, ["S403M", "S413M", "S403U", "S413U"]), book("Jun 2025 book", 2025, 6, ["S403M", "S413M"])], [truck, van])).toEqual([]);
  });

  it("never from one book, never when the next edition has no month, never when a later book prints it again", () => {
    expect(buildEnds([book("2018 book", 2018, 11, ["NCP160V"])], [open])).toEqual([]);
    expect(buildEnds([book("2018 book", 2018, 11, ["NCP160V"]), book("2022 book", 2022, null, ["NHP160V"])], [open])).toEqual([]);
    expect(
      buildEnds([book("2018 book", 2018, 11, ["NCP160V"]), book("2020 book", 2020, 5, ["NHP160V"]), book("2022 book", 2022, 8, ["NCP160V"])], [open]),
    ).toEqual([]);
    const ended = car({ ...open, production_end_year: 2020 } as Partial<VehicleCatalogRecord>);
    expect(buildEnds([book("2018 book", 2018, 11, ["NCP160V"]), book("2022 book", 2022, 8, ["NHP160V"])], [ended])).toEqual([]);
  });

  it("the model list shows a New car once, adds the ends and drops Complete for an ended car", () => {
    const newCar = quick("v", payload({ model: "Probox", chassis_code: "NHP160V", engine_code: "1NZ-FXE", drivetrain: "FF" }));
    const newLine = { kind: "new" as const, key: "new:v", title: "Probox", detail: "", page: "page 340", car: newCar };
    const okLine = { kind: "complete" as const, key: `ok:${open.id}`, carId: String(open.id), title: "Probox", detail: "" };
    const a = { ...book("2018 book", 2018, 11, ["NCP160V", "NHP160V"], 340), list: { ...empty, bookCodes: ["NCP160V", "NHP160V"], lines: [newLine, okLine] } };
    const b = { ...book("2022 book", 2022, 8, ["NHP160V"], 342), list: { ...empty, bookCodes: ["NHP160V"], lines: [newLine] } };
    const list = modelCarList([a, b], [open]);
    expect(list.lines.map((l) => l.kind)).toEqual(["new", "ends"]);
    expect(list.bookCodes).toEqual(["NCP160V", "NHP160V"]);
    expect(list.summary).toBe("These books print 2 cars. 1 is new and 1 build ends.");
    expect(list.buttonLabel).toBe("Add these cars (1 new · 1 build ends)");
  });
});

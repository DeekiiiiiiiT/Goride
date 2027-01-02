/** A booklet that names two cars: the row is Ready only after the owner confirmed its versions and the server checked them. */
import { describe, expect, it } from "vitest";
import type { CarChoice, CarChoices, IdentifyResult, ScopePreviewAnswer } from "../manualsApi";
import { buildUploadStart } from "../identifyFile";
import { basisLine, catalogueModels, missingNamesLine, severalMakes, versionLine, versionLines, versionTitle } from "./carVersions";
import {
  applyIdentify, applyScopePreview, asksCarVersions, canUpload, carVersionsNotChecked, confirmCarVersions, confirmedCarIds, engineAsks, markNotSent, needsPlacement, newRow, refreshRow,
  pickCars, placeFamily, rowBuiltRun, rowCar, rowFamilies, rowTitle, setCountry, tickAllVersions, toggleCarVersion, unpickCars, uploadEngineCodes, versionFamilies, type BatchRow,
} from "./rowStatus";

const car = (id: string, over: Partial<CarChoice> = {}): CarChoice => ({
  id, platform_id: "p1", make: "Toyota", model: "Roomy", chassis_code: "M900A", engine_code: "1KR-FE", engine_type: "Petrol", engine_displacement_l: 1, drivetrain: "2WD",
  trim: null, market: "JP", year_from: 2016, month_from: 11, year_to: 2020, month_to: 8, state: "on_sale", can_tick: true, ticked: true, reason: "", ...over,
});
const LATE = { year_from: 2020, month_from: 9, year_to: null, month_to: null, state: "started_after" as const, can_tick: false, ticked: false, reason: "Started September 2020, after the booklet was printed (June 2020)." };
const choices = (over: Partial<CarChoices> = {}): CarChoices => ({
  basis: "print_date", date: "2020-06-01", names: [{ printed: "Tank", model: "Tank" }, { printed: "Roomy", model: "Roomy" }],
  cars: [car("tank", { model: "Tank" }), car("roomy"), car("turbo", { engine_code: "1KR-VET", engine_type: "Petrol turbo" }), car("late", LATE), car("au", { market: "AU" })], ...over,
});
const answer = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota", model: "Tank/Roomy", title: "Toyota Tank/Roomy 2020", doc_type: "schedule", market: "JP", country: "Japan", printed_date: "2020-06-01", page_offset: 0, page_count: 5,
  pages: [{ pdf_page: 5, printed_page: 5, reason: "table" }], engines: [{ code: "1KR-FE", type: "Petrol", cars: 4 }, { code: "1KR-VET", type: "Petrol turbo", cars: 1 }],
  match_problem: null, families: [{ platform_id: "p1", name: "Roomy", label: null, make: "Toyota", model: "Roomy", years: [] }],
  year_from: 2016, month_from: 11, year_to: 2020, month_to: 8, years_from_printed_date: false, fields: {}, unsure: [], message: "", car_choices: choices(), ...over,
});
const preview = (ids: string[]): ScopePreviewAnswer => ({
  line: "Cars this book can fill: M900A", cars: ids.map((id) => ({ id, code: "M900A", cc: 996, pages: [], grades: [] })), groups: [], notes: [], blockers: [], platform_id: "p1", extra_platform_ids: [],
  dropped_families: [], engine_codes: ["1KR-FE", "1KR-VET"], engine_note: null, needs_you: null, no_cars_reason: null,
  confirmed: { car_ids: ids, basis: "print_date", note: "", year_from: 2016, month_from: 11, year_to: 2020, month_to: 8 },
});
const read = (over: Partial<IdentifyResult> = {}): BatchRow => {
  const row = newRow({ name: "tank_roomy.pdf", size: 1 });
  applyIdentify(row, answer(over));
  return row;
};

describe("a two-name booklet", () => {
  it("asks for its versions, never for an engine, and says both names", () => {
    const row = read();
    expect(row.status).toBe("needs_you");
    expect(row.reason).toBe("This booklet names two cars: Tank and Roomy. Check the versions it is for.");
    expect(row.carVersions?.ticks).toEqual(["tank", "roomy", "turbo"]);
    expect(engineAsks(row)).toBe(false);
    expect(confirmedCarIds(row)).toBeUndefined();
    expect(rowBuiltRun(row)).toBe("November 2016 – August 2020");
  });

  it("is Ready only after the confirmed versions were checked", () => {
    const row = read();
    confirmCarVersions(row);
    expect([row.status, row.reason]).toEqual(["needs_you", "Checking these cars…"]);
    expect(confirmedCarIds(row)).toEqual(["tank", "roomy", "turbo"]);
    applyScopePreview(row, preview(["tank", "roomy", "turbo"]));
    expect(canUpload(row)).toBe(true);
    expect(row.engineChoice).toEqual(["1KR-FE", "1KR-VET"]);
  });

  it("a failed check keeps the ticks and never becomes Ready", () => {
    const row = read();
    confirmCarVersions(row);
    carVersionsNotChecked(row, "Roam couldn't check these cars.");
    expect([row.status, row.reason, row.carVersions?.ticks.length]).toEqual(["needs_you", "Roam couldn't check these cars.", 3]);
  });

  it("a changed tick has to be confirmed again, and shows no old dates", () => {
    const row = read();
    confirmCarVersions(row);
    applyScopePreview(row, preview(["tank", "roomy", "turbo"]));
    toggleCarVersion(row, "turbo");
    expect([canUpload(row), rowBuiltRun(row), row.scopePreview]).toEqual([false, "", null]);
    toggleCarVersion(row, "late");
    expect(row.carVersions?.ticks).toEqual(["tank", "roomy"]);
  });

  it("nothing ticked cannot be confirmed", () => {
    const row = read({ car_choices: choices({ cars: [car("roomy")] }) });
    toggleCarVersion(row, "roomy");
    confirmCarVersions(row);
    expect(row.carVersions?.step).toBe("ask");
  });

  it("another country starts again with its own versions", () => {
    const row = read();
    confirmCarVersions(row);
    setCountry(row, "AU");
    expect([row.carVersions?.ticks, row.carVersions?.step]).toEqual([["au"], "ask"]);
  });

  it("sends the confirmed versions", () => {
    const row = read();
    confirmCarVersions(row);
    const found = answer();
    const start = buildUploadStart({ found, targets: found.families, presetPlatformId: null, market: "JP", docType: "schedule", title: "t", sha256: "s", pageCount: 5, fileBytes: 1, pdfPages: [5], offset: 0, country: null, confirmedCarIds: confirmedCarIds(row) });
    expect(start.confirmed_car_ids).toEqual(["tank", "roomy", "turbo"]);
  });
});

it("cars that are in the catalogue are never 'not in your catalogue', even with no model family", () => {
  const bare = [car("tank", { model: "Tank", platform_id: null, state: "not_ready", can_tick: false, ticked: false, reason: "No family" })];
  const row = read({ families: [], match_problem: "not_in_catalogue", car_choices: choices({ cars: bare }) });
  expect([row.status, row.reason]).toEqual(["needs_you", "Your catalogue has no model family for these cars yet. Fill it in under Vehicles, then add this file again."]);
  expect(needsPlacement(row)).toBe(false);
  const other = read({ families: [], match_problem: "not_in_catalogue", car_choices: choices({ cars: [car("x", { state: "not_named", can_tick: false, ticked: false })] }) });
  expect(other.status).toBe("not_in_catalogue");
});

it("says so when the versions only lack a country", () => {
  const row = read({ car_choices: choices({ cars: [car("x", { market: null })] }) });
  expect(row.reason).toContain("no country for these cars yet");
});

it("no family matched, but its versions can be ticked: the check is sent for the ticked versions' families", () => {
  const row = read({ families: [], match_problem: "not_in_catalogue" });
  expect(versionFamilies(row)).toEqual([]);
  confirmCarVersions(row);
  expect(versionFamilies(row).map((one) => one.platform_id)).toEqual(["p1"]);
  const start = buildUploadStart({
    found: answer({ families: [] }), targets: versionFamilies(row), presetPlatformId: null, market: "JP", docType: "schedule", title: "t", sha256: "a".repeat(64),
    pageCount: 5, fileBytes: 1, pdfPages: [5], offset: 0, country: null, confirmedCarIds: confirmedCarIds(row),
  });
  expect([start.platform_id, start.confirmed_car_ids]).toEqual(["p1", ["tank", "roomy", "turbo"]]);
});

it("a one-name book is unchanged: no versions question, the engine is still asked", () => {
  const row = read({ model: "Roomy", car_choices: undefined });
  expect([asksCarVersions(row), engineAsks(row), confirmedCarIds(row)]).toEqual([false, true, undefined]);
});

describe("the words", () => {
  it("shows the on-sale versions first and the rest behind the button, other countries not at all", () => {
    const { main, others } = versionLines(choices(), "JP");
    expect([main.map((c) => c.id), others.map((c) => [c.id, c.locked, c.why])]).toEqual([["tank", "roomy", "turbo"], [["late", true, LATE.reason]]]);
  });
  it("locks a version with no country", () => {
    expect(versionLines(choices({ cars: [car("x", { market: null })] }), "JP").main[0]).toMatchObject({ locked: true });
  });
  it("tells the turbo from the non-turbo", () => {
    expect(versionTitle(car("t", { engine_code: "1KR-VET", engine_type: "Petrol turbo" }))).toBe("Roomy M900A · 1.0 turbo petrol 1KR-VET");
    expect(versionLine(car("t"))).toBe("Built November 2016 – August 2020 · 2WD");
  });
  it("says the make only when the list holds two", () => {
    const acura = car("a", { make: "Acura", model: "Integra", chassis_code: "DE5", engine_code: "K20C", engine_type: "Petrol turbo", engine_displacement_l: 2 });
    expect([severalMakes(choices()), severalMakes(choices({ cars: [car("t"), acura] }))]).toEqual([false, true]);
    expect(versionTitle(acura, true)).toBe("Acura Integra DE5 · 2.0 turbo petrol K20C");
  });
  it("says how they were chosen and what is missing", () => {
    expect(basisLine(choices())).toBe("Ticked: the versions on sale when the booklet was printed, June 2020.");
    expect(basisLine(choices({ basis: "owner", date: null }))).toContain("prints no date");
    expect(missingNamesLine(choices({ names: [{ printed: "Tank", model: null }, { printed: "Roomy", model: "Roomy" }] }))).toBe(
      "The booklet also names the Tank, which is not in your catalogue. It will be added for the Roomy only.",
    );
    expect(missingNamesLine(choices())).toBe("");
  });
});

describe("a schedule that names no car (Honda's Maintenance Guide)", () => {
  const honda = (id: string, model: string, over: Partial<CarChoice> = {}) => car(id, { make: "Honda", model, year_to: null, month_to: null, ticked: false, ...over });
  const guide = (cars: CarChoice[], over: Partial<IdentifyResult> = {}) =>
    read({
      make: "Honda", model: null, title: "Honda Maintenance Guide 2025", printed_date: "2025-09-01", families: [], match_problem: "not_in_catalogue", engines: [],
      year_from: null, month_from: null, year_to: null, month_to: null, car_choices: choices({ basis: "owners_manuals", date: "2025-09-01", names: [], cars }), ...over,
    });
  const CARS = [
    honda("fit", "Fit", { platform_id: "p1" }), honda("vezel", "Vezel", { platform_id: "p2" }), honda("old", "Fit", { state: "ended_before" }),
    honda("crv", "CR-V", { state: "started_after", reason: "Started February 2026, after the booklet was printed (September 2025)." }),
    honda("has", "WR-V", { state: "has_newer", can_tick: false, reason: "It already has the schedule printed September 2025." }),
  ];

  it("ticks nothing, asks which cars, and never offers to add a car or asks for an engine", () => {
    const row = guide(CARS);
    expect([row.status, row.reason]).toEqual(["needs_you", "This booklet names no car. Tick the cars it goes with."]);
    expect([row.carVersions?.ticks, needsPlacement(row), engineAsks(row), rowBuiltRun(row)]).toEqual([[], false, false, ""]);
    const { main, others } = versionLines(row.book!.car_choices!, "JP");
    expect([main.map((one) => one.id), others.map((one) => one.id)]).toEqual([["fit", "vezel", "crv"], ["old", "has"]]);
    expect(basisLine(row.book!.car_choices!)).toBe("This booklet names no car. Tick the cars whose owner's manual goes with it.");
  });

  it("is sent for the ticked cars of every model", () => {
    const row = guide(CARS);
    confirmCarVersions(row);
    expect(confirmedCarIds(row)).toBeUndefined();
    for (const id of ["fit", "vezel", "has"]) toggleCarVersion(row, id);
    confirmCarVersions(row);
    expect(confirmedCarIds(row)).toEqual(["fit", "vezel"]);
    expect(versionFamilies(row).map((one) => one.platform_id)).toEqual(["p1", "p2"]);
    const checked = preview(["fit", "vezel"]);
    applyScopePreview(row, { ...checked, confirmed: { ...checked.confirmed!, basis: "owners_manuals", year_from: null, month_from: null, year_to: null, month_to: null } });
    expect([canUpload(row), rowBuiltRun(row)]).toEqual([true, ""]);
  });

  it("says what to do when no car can be ticked", () => {
    expect(guide([]).reason).toBe("This booklet names no car, and no owner's manual on file fits it. Add the cars' owner's manuals first.");
    expect(guide([CARS[4]]).reason).toBe("Every car this booklet could be for already has a schedule from the same day or later.");
    expect(needsPlacement(guide([]))).toBe(false);
    // Another country has none of these cars: never "they all have a schedule".
    const abroad = guide(CARS);
    setCountry(abroad, "AU");
    expect(abroad.reason).toContain("no owner's manual on file fits it");
  });
});

describe("the cars chosen by hand", () => {
  const note = (id: string, over: Partial<CarChoice> = {}) =>
    car(id, { make: "Nissan", model: "Note", chassis_code: "E12", platform_id: "n12", state: "not_sure", ticked: false, ...over });
  const NOTES = choices({
    basis: "picked", date: null, names: [],
    cars: [note("old", { platform_id: null, can_tick: false, state: "not_ready", reason: "This version has no model family yet, so a book can't be added to it." }), note("e12"), note("he12", { chassis_code: "HE12" }), note("us", { market: "US" })],
  });
  /** A petrol Note book Roam read as a Serena, with one engine of its own. */
  const wrong = (over: Partial<IdentifyResult> = {}) => read({
    make: "Nissan", model: "Serena", title: "Nissan Serena", doc_type: "owners_manual", model_year: 2014, car_choices: null, engines: [{ code: "MR20DD", type: "Petrol", cars: 2 }],
    families: [{ platform_id: "c26", name: "Serena", label: null, make: "Nissan", model: "Serena", years: [] }], ...over,
  });
  const done = (row: BatchRow, ids: string[]) => applyScopePreview(row, { ...preview(ids), confirmed: { ...preview(ids).confirmed!, basis: "picked" } });

  it("replaces the car Roam read, asks for the versions, and is Ready only after they were checked", () => {
    const row = wrong();
    expect([row.status, rowCar(row)]).toEqual(["ready", "Nissan Serena"]);
    pickCars(row, NOTES);
    expect([row.status, row.reason]).toEqual(["needs_you", "Tick the Nissan Note versions this book is for."]);
    expect([rowCar(row), rowTitle(row), row.carVersions?.ticks, needsPlacement(row), engineAsks(row)]).toEqual(["Nissan Note", "Nissan Note 2014 owner's manual", [], false, false]);
    expect(basisLine(NOTES)).toBe("You chose the Nissan Note. Tick the versions this book is for.");
    tickAllVersions(row, true);
    expect(row.carVersions?.ticks, "this country's versions that can carry a book").toEqual(["e12", "he12"]);
    tickAllVersions(row, false);
    toggleCarVersion(row, "e12");
    toggleCarVersion(row, "old");
    confirmCarVersions(row);
    expect([confirmedCarIds(row), rowFamilies(row).map((one) => one.platform_id)]).toEqual([["e12"], ["n12"]]);
    expect(canUpload(row)).toBe(false);
    done(row, ["e12"]);
    expect(canUpload(row)).toBe(true);
  });

  it("works on a book that is in no catalogue, on the wrong car, and after a refusal", () => {
    const missing = wrong({ families: [], match_problem: "not_in_catalogue" });
    expect(missing.status).toBe("not_in_catalogue");
    pickCars(missing, NOTES);
    expect([missing.status, needsPlacement(missing)]).toEqual(["needs_you", false]);

    const preset = wrong();
    preset.preset = { platformId: "n12", name: "Nissan Note" };
    refreshRow(preset);
    expect(preset.status).toBe("wrong_car");
    pickCars(preset, NOTES);
    expect(preset.status).toBe("needs_you");

    const refused = wrong();
    markNotSent(refused, "That model family was not found.");
    pickCars(refused, NOTES);
    toggleCarVersion(refused, "e12");
    confirmCarVersions(refused);
    done(refused, ["e12"]);
    expect(canUpload(refused)).toBe(true);
  });

  it("one press brings back Roam's own answer, with its engine", () => {
    const row = wrong();
    pickCars(row, NOTES);
    pickCars(row, NOTES);
    unpickCars(row);
    expect([row.status, rowCar(row), rowTitle(row), confirmedCarIds(row), uploadEngineCodes(row)]).toEqual(["ready", "Nissan Serena", row.book?.title, undefined, ["MR20DD"]]);
    const booklet = read();
    pickCars(booklet, NOTES);
    unpickCars(booklet);
    expect(booklet.reason).toBe("This booklet names two cars: Tank and Roomy. Check the versions it is for.");
    // Adding the car to the catalogue places the book on it: the hand-made choice is over.
    pickCars(row, NOTES);
    placeFamily(row, { platform_id: "c26", name: "Serena", label: null, make: "Nissan", model: "Serena" });
    expect([rowCar(row), asksCarVersions(row)]).toEqual(["Nissan Serena", false]);
  });

  it("going back keeps the family the owner had placed, and the check that held the row", () => {
    const placed = wrong({ families: [], match_problem: "not_in_catalogue" });
    placeFamily(placed, { platform_id: "c26", name: "Serena", label: null, make: "Nissan", model: "Serena" });
    pickCars(placed, NOTES);
    unpickCars(placed);
    expect([placed.placedFamily?.platform_id, placed.status === "not_in_catalogue"]).toEqual(["c26", false]);

    const held = wrong();
    applyScopePreview(held, { ...preview(["x"]), confirmed: undefined, needs_you: "Fill it in under Vehicles first." });
    pickCars(held, NOTES);
    expect(held.scopePreview).toBeNull();
    unpickCars(held);
    expect([held.status, held.reason]).toEqual(["needs_you", "Fill it in under Vehicles first."]);
  });

  it("another country starts again, and says when it sells none", () => {
    const row = wrong();
    pickCars(row, NOTES);
    toggleCarVersion(row, "e12");
    setCountry(row, "US");
    expect(row.carVersions?.ticks).toEqual([]);
    setCountry(row, "AU");
    expect(row.reason).toBe("Your catalogue has no Nissan Note sold in this country. Choose another model, or change the country.");
  });

  it("the list of makes and models is the catalogue's own, each once, without retired cars", () => {
    const list = catalogueModels([
      { make: "Nissan", model: "Note" }, { make: "NISSAN ", model: "note" }, { make: "Nissan", model: "AD" }, { make: "Mazda", model: "3", status: "retired" }, { make: "Mazda", model: "CX-30" }, { make: "Mazda", model: "CX-5" }, { make: "", model: "x" },
    ]);
    expect(list).toEqual([{ make: "Mazda", models: ["CX-5", "CX-30"] }, { make: "Nissan", models: ["AD", "Note"] }]);
  });
});

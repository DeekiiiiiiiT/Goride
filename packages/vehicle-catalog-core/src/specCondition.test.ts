/**
 * Step 4c / C4c-1: the fixed condition list and the one mapping, and the parity with the SQL check file.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONDITION_WORD_RULES,
  SPEC_CONDITIONS,
  SPEC_CONDITION_SPELLINGS,
  conditionBoundaryText,
  conditionCode,
  conditionExcKeepsCar,
  conditionExcTokens,
  conditionForCar,
  conditionForCarState,
  conditionIsOption,
  conditionIsUnusable,
  conditionMisfitName,
  conditionNarrowParts,
  conditionOf,
  conditionOptionPart,
  conditionParts,
  conditionQualifies,
  conditionState,
  conditionText,
  isGearboxKey,
  placeCondition,
  specConditionName,
  specConditionWord,
  withoutConditionWords,
} from "./specCondition.ts";

const CHECK_SQL = new URL("../../../supabase/tests/mm_step4c_CHECK.sql", import.meta.url);

describe("the fixed condition list (C4c-1)", () => {
  it("is the audit's list, each with a name, a family and the keys it may qualify", () => {
    expect(SPEC_CONDITIONS.map((c) => c.code)).toEqual([
      "cold_climate",
      "rear_heater",
      "rear_wiper",
      // Step 5b item 2: the lamp type a bulb table prints beside its wattage.
      "lamp_type",
      "lsd",
      "diff_lock",
      "full_load",
      // Step 5b item 4: the option the page prints in its own words.
      "printed_option",
      "drive_4wd",
      "drive_2wd",
      "gearbox_automatic",
      "gearbox_manual",
      "turbo",
      "fuel_diesel",
      "fuel_gasoline",
    ]);
    for (const c of SPEC_CONDITIONS) {
      expect(c.name.length, c.code).toBeGreaterThan(2);
      expect(c.keys.length, c.code).toBeGreaterThan(0);
      expect(["option", "narrow"]).toContain(c.family);
    }
  });

  it("names a condition in the owner's words", () => {
    expect(specConditionName("rear_heater")).toBe("Rear heater / rear air conditioner");
    expect(specConditionName("not_a_condition")).toBe("not_a_condition");
  });

  it("knows which keys each condition may qualify (Step 5b: every option qualifies any key)", () => {
    // Step 5b item 3: an option word is an option on ANY key the book prints it on, so no option can wait for its key.
    expect(conditionQualifies("rear_wiper", "fluid", "washer_capacity_l")).toBe(true);
    expect(conditionQualifies("rear_wiper", "tyre", "front")).toBe(true);
    expect(conditionQualifies("lsd", "fluid", "differential_oil_grade")).toBe(true);
    expect(conditionQualifies("lsd", "fluid", "transmission_fluid")).toBe(true);
    expect(conditionQualifies("full_load", "tyre", "rear")).toBe(true);
    expect(conditionQualifies("full_load", "fluid", "coolant_capacity_l")).toBe(true);
  });
});

describe("the one mapping: printed words -> (condition, with/without)", () => {
  const map = (kind: string, key: string, printed: string | null) => conditionOf(kind, key, printed);

  it("reads 'with' as the option and 'without / except' as the base figure", () => {
    expect(map("fluid", "coolant_capacity_l", "Gasoline, with rear heater")).toBe("fuel_gasoline+rear_heater");
    expect(map("fluid", "coolant_capacity_l", "Gasoline, without rear heater")).toBe("fuel_gasoline+!rear_heater");
    expect(map("fluid", "washer_capacity_l", "Except cold climate specification vehicles")).toBe("!cold_climate");
  });

  it("reads a bare condition word as the option", () => {
    expect(map("fluid", "washer_capacity_l", "Cold climate specification vehicles")).toBe("cold_climate");
    expect(map("fluid", "washer_capacity_l", "Cold region specification")).toBe("cold_climate");
    expect(map("fluid", "coolant_capacity_l", "With rear air conditioner")).toBe("rear_heater");
  });

  it("never reads a negation across another named word", () => {
    // "except Just Low" names a grade the catalogue lacks, not the load: this is the full-load figure.
    expect(map("tyre", "rear", "Long van, except Just Low, Super GL, full load")).toBe("full_load");
    expect(map("fluid", "coolant_capacity_l", "Except turbo, A/T, with rear heater")).toBe("gearbox_automatic+!turbo+rear_heater");
  });

  it("does not read 'automatic air conditioning' as a gearbox", () => {
    expect(map("fluid", "coolant_capacity_l", "without rear automatic air conditioning")).toBe("!rear_heater");
    // A bare "automatic" on a gearbox figure IS the gearbox.
    expect(map("fluid", "transmission_fluid", "automatic")).toBe("gearbox_automatic");
    expect(map("fluid", "coolant_capacity_l", "1NZ-FE, automatic")).toBe("gearbox_automatic");
  });

  it("Step 5b item 3: an option word is an option on any key", () => {
    expect(map("tyre", "front", "With rear wiper, standard tyre")).toBe("rear_wiper");
    expect(conditionMisfitName("?rear_wiper")).toBe("Rear wiper");
    expect(map("fluid", "transmission_fluid_capacity_l", "LSD equipped")).toBe("lsd");
  });

  it("returns null for a remark with no condition word", () => {
    expect(map("fluid", "engine_oil_capacity_l", "1NZ-FE")).toBeNull();
    expect(map("fluid", "coolant_capacity_l", null)).toBeNull();
    // Step 5b item 4: a word the list cannot map is the option the page prints, never null and never a wait.
    expect(map("fluid", "washer_capacity_l", "RC grade")).toBe("printed_option");
    expect(map("tyre", "rear", "Van, unloaded")).toBe("printed_option");
    // ... unless what is left names nothing but a part / figure word ("Rear" alone on a tyre is the row itself).
    expect(map("tyre", "front", "Front")).toBeNull();
    expect(map("tyre", "rear", "Rear, normal")).toBeNull();
  });

  it("takes the condition words out of the remark, so the rest still places the cars", () => {
    expect(withoutConditionWords("fluid", "coolant_capacity_l", "Gasoline, with rear heater")).toBe("with");
    expect(withoutConditionWords("fluid", "washer_capacity_l", "Cold climate specification vehicles")).toBe("");
    expect(withoutConditionWords("tyre", "front", "With rear wiper, standard tyre")).toBe("With, standard tyre");
  });

  it("keeps the case of an engine code it does not touch", () => {
    expect(withoutConditionWords("fluid", "coolant_capacity_l", "1NZ-FE, automatic")).toBe("1NZ-FE");
  });

  it("knows the option from the base and the code inside the answer", () => {
    expect(conditionIsOption("rear_heater")).toBe(true);
    expect(conditionIsOption("!rear_heater")).toBe(false);
    expect(conditionIsOption("?rear_wiper")).toBe(false);
    expect(conditionCode("!rear_heater")).toBe("rear_heater");
    expect(conditionCode("?rear_wiper")).toBe("rear_wiper");
    expect(conditionCode(null)).toBeNull();
  });

  it("gives the placement rule what it needs: the note, the stripped remark, the cars it is not for", () => {
    const cars = [
      { id: "four", drivetrain: "4WD", transmission: "AT", engineType: "2TR-FE", fuelType: "Petrol" },
      { id: "ff", drivetrain: "FF", transmission: "AT", engineType: "2TR-FE", fuelType: "Petrol" },
    ];
    const c = placeCondition("fluid", "coolant_capacity_l", "4WD", cars);
    expect(c?.note).toBe("drive_4wd");
    expect(c?.otherCars).toEqual(["ff"]);
  });
});

describe("C4c-3: the car's own row decides a drive / gearbox / fuel word", () => {
  const car = (drivetrain: string | null, transmission: string | null, fuelType: string | null = "Petrol") => ({
    id: "x",
    drivetrain,
    transmission,
    engineType: "2TR-FE",
    fuelType,
  });

  it("gives the car that names the figure its base value, the both-or-blank car an option", () => {
    expect(conditionState("drive_4wd", car("4WD", "AT"))).toBe("base");
    expect(conditionState("drive_4wd", car("2WD/4WD", "AT"))).toBe("option");
    expect(conditionState("drive_4wd", car(null, null))).toBe("option");
    expect(conditionState("drive_4wd", car("FF", "AT"))).toBe("other");
    expect(conditionState("gearbox_manual", car("FR", "5MT"))).toBe("base");
    expect(conditionState("gearbox_manual", car("FR", "4AT / MT"))).toBe("option");
    expect(conditionState("gearbox_manual", car("FR", "CVT"))).toBe("other");
    expect(conditionState("fuel_diesel", car("FR", "AT", "Diesel"))).toBe("base");
    expect(conditionState("fuel_diesel", car("FR", "AT", "Petrol"))).toBe("other");
  });

  it("never makes an option condition a car's base figure", () => {
    expect(conditionState("rear_heater", car("4WD", "AT"))).toBe("option");
    expect(conditionState("cold_climate", car("4WD", "AT"))).toBe("option");
    expect(conditionState("full_load", car("4WD", "AT"))).toBe("option");
  });

  it("answers which option row a figure is for that car", () => {
    expect(conditionForCar("fluid", "coolant_capacity_l", "with rear heater", car("FR", "AT"))).toBe("rear_heater");
    expect(conditionForCar("fluid", "engine_oil_capacity_l", "4WD", car("4WD", "AT"))).toBeNull();
    expect(conditionForCar("fluid", "engine_oil_capacity_l", "4WD", car("2WD/4WD", "AT"))).toBe("drive_4wd");
    expect(conditionForCar("fluid", "engine_oil_capacity_l", "4WD", car("FF", "AT"))).toBeNull();
  });
});

describe("the shared spelling table is the one the SQL check proves (C4c-1)", () => {
  it("has the same rows as supabase/tests/mm_step4c_CHECK.sql", () => {
    const sql = readFileSync(CHECK_SQL, "utf8");
    const block = /-- BEGIN SHARED CONDITIONS([\s\S]*?)-- END SHARED CONDITIONS/.exec(sql);
    expect(block, "the check file must carry the shared conditions block").not.toBeNull();
    const rows: Array<{ kind: string; key: string; printed: string; code: string | null }> = [];
    const re = /^\s*\('([^']*)', '([^']*)', '((?:[^']|'')*)', (null|'((?:[^']|'')*)')\)/gm;
    for (const m of (block as RegExpExecArray)[1].matchAll(re)) {
      rows.push({
        kind: m[1],
        key: m[2],
        printed: m[3].replace(/''/g, "'"),
        code: m[4] === "null" ? null : (m[5] ?? "").replace(/''/g, "'"),
      });
    }
    expect(rows.length).toBeGreaterThan(50);
    expect(rows).toEqual(SPEC_CONDITION_SPELLINGS.map((r) => ({ kind: r.kind, key: r.key, printed: r.printed, code: r.code })));
  });

  it("every row of the shared table really maps to its code (the same rule the SQL proves)", () => {
    for (const row of SPEC_CONDITION_SPELLINGS) {
      expect({ printed: row.printed, code: conditionOf(row.kind, row.key, row.printed) }).toEqual({
        printed: row.printed,
        code: row.code,
      });
    }
  });
});

describe("C4c-8 / C4c-9 / C4c-10: every word on the figure, and the car it belongs to", () => {
  const car = (drivetrain: string | null, transmission: string | null, fuelType = "Petrol") => ({
    id: "x", drivetrain, transmission, engineType: "2TR-FE", fuelType,
  });

  it("carries the narrowing word AND the option word, and reads the parts back", () => {
    const note = conditionOf("fluid", "coolant_capacity_l", "Manual transmission, with rear heater");
    expect(note).toBe("gearbox_manual+rear_heater");
    expect(conditionNarrowParts(note).map((p) => p.code)).toEqual(["gearbox_manual"]);
    expect(conditionOptionPart(note)?.code).toBe("rear_heater");
    expect(conditionCode(note)).toBe("rear_heater");
    expect(conditionMisfitName("?cold_climate+rear_heater")).toBe("Cold climate specification / Rear heater / rear air conditioner");
    expect(conditionMisfitName("?lsd+diff_lock")).toBe("Limited-slip differential / Differential lock");
  });

  it("narrows the car with the first word and stores the figure under the second", () => {
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Manual transmission, with rear heater", car("FR", "5MT")))
      .toEqual({ state: "option", condition: "rear_heater" });
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Manual transmission, with rear heater", car("FR", "CVT")))
      .toEqual({ state: "other", condition: null });
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Manual transmission, with rear heater", car("FR", "4AT / MT")))
      .toEqual({ state: "option", condition: "rear_heater" });
  });

  it("Batch C3: two option words are ONE option the page prints by name (never one picked, never a wait)", () => {
    expect(conditionOf("fluid", "coolant_capacity_l", "Cold climate specification, with rear heater"))
      .toBe("printed_option");
    expect(conditionOf("fluid", "coolant_capacity_l", "A/T, cold climate specification, with rear heater"))
      .toBe("gearbox_automatic+printed_option");
    // A note Roam still cannot use keeps its "?" meaning.
    expect(conditionIsUnusable("?cold_climate+rear_heater")).toBe(true);
    expect(conditionOptionPart("?cold_climate+rear_heater")).toBeNull();
  });

  it("Step 7 item 1: does not let a car the catalogue cannot prove take the opposite figure", () => {
    // "Except turbo" on a car whose engine type is BLANK: not proved either way, so it is not that car's figure.
    expect(conditionForCarState("fluid", "engine_oil_capacity_l", "Except turbo", { id: "x", drivetrain: "FR", transmission: "AT", engineType: null, fuelType: "Petrol" }))
      .toEqual({ state: "other", condition: null });
    // A car the row names as turbo is turned away by "except turbo".
    expect(conditionForCarState("fluid", "engine_oil_capacity_l", "Except turbo", { id: "x", drivetrain: "FR", transmission: "AT", engineType: "Turbo", fuelType: "Petrol" }))
      .toEqual({ state: "other", condition: null });
    expect(conditionForCarState("fluid", "engine_oil_grade", "Diesel, JASO DL-1", car("FR", "AT", "Petrol")))
      .toEqual({ state: "other", condition: null });
  });

  it("gives a clutch-fluid figure to the cars with a manual gearbox (C4c-9)", () => {
    const clutch = (transmission: string | null) =>
      conditionForCarState("fluid", "brake_fluid", "Clutch fluid", car("FR", transmission), "clutch_fluid");
    expect(clutch("5MT")).toEqual({ state: "base", condition: null });
    expect(clutch("4AT / MT")).toEqual({ state: "option", condition: "gearbox_manual" });
    expect(clutch("CVT")).toEqual({ state: "other", condition: null });
    // A remark that names the gearbox itself keeps its own reading.
    expect(conditionForCarState("fluid", "brake_fluid", "Manual transmission, clutch", car("FR", "5MT"), "clutch_fluid"))
      .toEqual({ state: "base", condition: null });
  });

  it("names the word when the narrowing leaves no car at all (C4c-10)", () => {
    const petrol = [car("FR", "AT", "Petrol")];
    const diesel = conditionOf("fluid", "engine_oil_grade", "Diesel, JASO DL-1");
    const placed = placeCondition("fluid", "engine_oil_grade", "Diesel, JASO DL-1", petrol);
    expect(diesel).toBe("fuel_diesel");
    expect(placed?.otherCars).toEqual(["x"]);
    expect(placed?.noCarsNote).toBe("The cars this book covers have no diesel version, so no car is ticked.");
    expect(specConditionWord("fuel_diesel")).toBe("diesel");
    expect(specConditionWord("drive_4wd")).toBe("4WD");
  });
});

describe("the words are read on the normalised text", () => {
  it("folds case, punctuation and dashes", () => {
    expect(conditionText("Headlamp — Halogen")).toBe(" headlamp halogen ");
    expect(conditionText(null)).toBe("  ");
  });

  it("has one rule per condition code, except the option the page prints (Step 5b)", () => {
    // `printed_option` is the fallback for words no rule names, so it has no printed spelling of its own.
    const rules = [...CONDITION_WORD_RULES.map((r) => r.code)].sort();
    const codes = [...SPEC_CONDITIONS.map((c) => c.code)].sort().filter((code) => code !== "printed_option");
    expect(rules).toEqual(codes);
  });

  it("knows a gearbox figure", () => {
    expect(isGearboxKey("transmission_fluid_capacity_l")).toBe(true);
    expect(isGearboxKey("coolant_capacity_l")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Step 7: turbo can be "no", and "except / without" reads only its own phrase
// ---------------------------------------------------------------------------
describe("Step 7 item 1: turbo can be no", () => {
  it("answers base for a turbo engine type, other for a filled non-turbo one, option for a blank one", () => {
    const turbo = (engineType: string | null) => ({ id: "x", drivetrain: "FR", transmission: "AT", engineType });
    expect(conditionState("turbo", turbo("Turbo"))).toBe("base");
    expect(conditionState("turbo", turbo("Turbo Diesel"))).toBe("base");
    expect(conditionState("turbo", turbo("Twin-turbo"))).toBe("base");
    expect(conditionState("turbo", turbo("Turbo Hybrid"))).toBe("base");
    expect(conditionState("turbo", turbo("Petrol"))).toBe("other");
    expect(conditionState("turbo", turbo("Diesel"))).toBe("other");
    expect(conditionState("turbo", turbo("Hybrid"))).toBe("other");
    expect(conditionState("turbo", turbo("Electric"))).toBe("other");
    // Claude review R7-01: a layout word or a charger says nothing about a turbo, so the car stays unknown.
    expect(conditionState("turbo", turbo("Supercharged"))).toBe("option");
    expect(conditionState("turbo", turbo("Supercharged V8"))).toBe("option");
    expect(conditionState("turbo", turbo("Inline-4"))).toBe("option");
    expect(conditionState("turbo", turbo("V8"))).toBe("option");
    expect(conditionState("turbo", turbo("W12"))).toBe("option");
    expect(conditionState("turbo", turbo("Skyactiv-G"))).toBe("option");
    expect(conditionState("turbo", turbo(null))).toBe("option");
    expect(conditionState("turbo", turbo("  "))).toBe("option");
  });

  it("'Except turbo' is the plain figure of a non-turbo car, and never a turbo car's", () => {
    const plain = { id: "x", drivetrain: "FR", transmission: "4AT", engineType: "Petrol", fuelType: "Petrol" };
    const turbo = { ...plain, engineType: "Turbo" };
    const blank = { ...plain, engineType: null };
    expect(conditionOf("fluid", "engine_oil_grade", "Except turbo")).toBe("!turbo");
    expect(conditionForCarState("fluid", "engine_oil_grade", "Except turbo", plain))
      .toEqual({ state: "base", condition: null });
    expect(conditionForCarState("fluid", "engine_oil_grade", "Except turbo", turbo))
      .toEqual({ state: "other", condition: null });
    // A blank engine type proves nothing either way, so the value waits for that car.
    expect(conditionForCarState("fluid", "engine_oil_grade", "Except turbo", blank))
      .toEqual({ state: "other", condition: null });
    // A plain "Turbo" figure is not a filled non-turbo car's.
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Automatic transmission, with rear heater, turbo", plain))
      .toEqual({ state: "other", condition: null });
  });

  it("the real Pixis Van cases", () => {
    const pixisVe = { id: "ve", drivetrain: "4WD", transmission: "CVT", engineType: "Petrol", fuelType: "Petrol", engineCode: "KF-VE" };
    const pixisBlank = { ...pixisVe, id: "blank", engineType: null, engineCode: "KF" };
    // The 2026 book's "Except turbo" coolant: the KF-VE (non-turbo) car's own figure.
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Automatic transmission, with rear heater, except turbo", pixisVe))
      .toEqual({ state: "option", condition: "rear_heater" });
    // ... and its "turbo" figure is not.
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Automatic transmission, with rear heater, turbo", pixisVe))
      .toEqual({ state: "other", condition: null });
    // A car the catalogue has not proved (no engine type) waits for the "except turbo" figure.
    expect(conditionForCarState("fluid", "coolant_capacity_l", "Automatic transmission, with rear heater, except turbo", pixisBlank))
      .toEqual({ state: "other", condition: null });
  });
});

describe("Step 7 item 3: 'except / without' reads only its own phrase", () => {
  it("keeps the phrase boundaries (a comma, colon or bracket ends a negation)", () => {
    expect(conditionBoundaryText("EU area: EN228; Except EU area: unleaded gasoline only"))
      .toBe("eu area| en228| except eu area| unleaded gasoline only");
    expect(conditionBoundaryText("Except 2NR-FKE engine, FF")).toBe("except 2nr fke engine| ff");
  });

  it("C-HR: 'Except EU area: unleaded gasoline only' is the gasoline figure, not 'except gasoline'", () => {
    const chr = { id: "chr", drivetrain: "FF", transmission: "MT", engineType: "Turbo", fuelType: "Petrol", engineCode: "8NR-FTS", engineDisplacementL: 1.2 };
    expect(conditionOf("fuel", "fuel_grade", "EU area: EN228; Except EU area: unleaded gasoline only")).toBe("fuel_gasoline");
    expect(conditionForCarState("fuel", "fuel_grade", "EU area: EN228; Except EU area: unleaded gasoline only", chr))
      .toEqual({ state: "base", condition: null });
  });

  it("Axio: 'Except 2NR-FKE engine, FF' keeps a 1NR-FE / 1NZ-FE FF car and waits for an unknown engine", () => {
    const axio1nr = { id: "1nr", drivetrain: "FF", transmission: "CVT", engineType: "Petrol", fuelType: "Petrol", engineCode: "1NR-FE", engineDisplacementL: 1.3 };
    const axio1nz = { ...axio1nr, id: "1nz", engineCode: "1NZ-FE", engineDisplacementL: 1.5, transmission: "CVT / 5MT" };
    const unknown = { ...axio1nr, id: "unknown", engineCode: null };
    const remark = "Except 2NR-FKE engine, FF";
    expect(conditionOf("tyre", "front", remark)).toBe("drive_2wd+exc:e:2nrfke");
    expect(conditionForCarState("tyre", "front", remark, axio1nr)).toEqual({ state: "base", condition: null });
    expect(conditionForCarState("tyre", "front", remark, axio1nz)).toEqual({ state: "base", condition: null });
    // No engine code on record: the catalogue cannot prove it is not that engine, so it waits.
    expect(conditionForCarState("tyre", "front", remark, unknown)).toEqual({ state: "other", condition: null });
  });

  it("Probox: 'except 1.5L gasoline FF automatic' excludes only a car that is ALL of them", () => {
    const remark = "100 kg or more load (or 4 or more passengers), except 1.5L gasoline FF automatic";
    expect(conditionOf("tyre", "front", remark))
      .toBe("exc:c:drive_2wd~c:fuel_gasoline~c:gearbox_automatic~s:1.5");
    expect(conditionExcTokens(conditionOf("tyre", "front", remark))).toEqual([
      { kind: "condition", code: "drive_2wd" },
      { kind: "condition", code: "fuel_gasoline" },
      { kind: "condition", code: "gearbox_automatic" },
      { kind: "size", litres: 1.5 },
    ]);
    const base = { drivetrain: "2WD", transmission: "4AT", engineType: "Petrol", fuelType: "Petrol", engineDisplacementL: 1.5 };
    const petrol4wd = { ...base, id: "4wd", drivetrain: "4WD" };
    const bothGearboxes = { ...base, id: "both", engineCode: "1NZ-FE", transmission: "4AT / MT" };
    const cng = { ...base, id: "cng", engineCode: "1NZ-FNE", engineType: null, fuelType: "CNG", transmission: null };
    const smaller = { ...base, id: "small", engineCode: "2NZ-FE", engineDisplacementL: 1.3, transmission: "4AT / MT" };
    // Any one word the car is NOT keeps the figure for it.
    expect(conditionForCarState("tyre", "front", remark, petrol4wd)).toEqual({ state: "base", condition: null });
    expect(conditionForCarState("tyre", "front", remark, cng)).toEqual({ state: "base", condition: null });
    expect(conditionForCarState("tyre", "front", remark, smaller)).toEqual({ state: "base", condition: null });
    // All of them except the gearbox, which the catalogue records as both: it waits for that car.
    expect(conditionForCarState("tyre", "front", remark, bothGearboxes)).toEqual({ state: "other", condition: null });
    // The placement rule leaves exactly that car out.
    const placed = placeCondition("tyre", "front", remark, [petrol4wd, bothGearboxes, cng, smaller]);
    expect(placed?.otherCars).toEqual(["both"]);
  });

  it("HiAce: 'Rear differential, LSD, FR' is not a 4WD car's figure", () => {
    const hiace4wd = { id: "4wd", drivetrain: "4WD", transmission: "AT", engineType: "Petrol", fuelType: "Petrol", engineCode: "2TR-FE" };
    const hiace2wd = { ...hiace4wd, id: "2wd", drivetrain: "2WD" };
    expect(conditionOf("fluid", "differential_oil_grade", "Rear differential, LSD, FR")).toBe("drive_2wd+lsd");
    expect(conditionForCarState("fluid", "differential_oil_grade", "Rear differential, LSD, FR", hiace4wd))
      .toEqual({ state: "other", condition: null });
    expect(conditionForCarState("fluid", "differential_oil_grade", "Rear differential, LSD, FR", hiace2wd))
      .toEqual({ state: "option", condition: "lsd" });
    // "without LSD, FR, standard" is likewise not the 4WD car's.
    expect(conditionForCarState("fluid", "differential_oil_grade", "Rear differential, without LSD, FR, standard", hiace4wd))
      .toEqual({ state: "other", condition: null });
    expect(conditionExcKeepsCar([], hiace4wd)).toBe(true);
  });

  it("still reads a phrase that names only one word, and the differential pair", () => {
    expect(conditionOf("fluid", "differential_oil_grade", "Without LSD, 4WD")).toBe("drive_4wd+!lsd");
    expect(conditionOf("fluid", "differential_oil_grade", "Rear differential, without differential lock and LSD")).toBe("!diff_lock");
    expect(conditionOf("fluid", "coolant_capacity_l", "Gasoline, without rear heater")).toBe("fuel_gasoline+!rear_heater");
    expect(conditionOf("tyre", "rear", "Long van, except Just Low, Super GL, full load")).toBe("full_load");
    expect(conditionOf("fluid", "washer_capacity_l", "With rear wiper (except G's)")).toBe("rear_wiper");
    expect(conditionOf("fluid", "coolant_capacity_l", "Cold-climate vehicle without power heater")).toBe("cold_climate");
  });

  it("reads a size the same way a car's own displacement column does", () => {
    const remark = "Except 1.5L";
    expect(conditionOf("fluid", "engine_oil_capacity_l", remark)).toBe("exc:s:1.5");
    expect(conditionForCarState("fluid", "engine_oil_capacity_l", remark, { id: "a", engineType: "Petrol", engineDisplacementL: 1.5 }))
      .toEqual({ state: "other", condition: null });
    expect(conditionForCarState("fluid", "engine_oil_capacity_l", remark, { id: "b", engineType: "Petrol", engineDisplacementL: 1.2 }))
      .toEqual({ state: "base", condition: null });
    expect(conditionForCarState("fluid", "engine_oil_capacity_l", remark, { id: "c", engineType: "Petrol", engineDisplacementL: null }))
      .toEqual({ state: "other", condition: null });
  });
});

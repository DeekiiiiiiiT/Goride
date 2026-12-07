/**
 * Step 5b (docs/manuals-self-running-audit.md §5 "Step 5b", items 2-5): the words a book prints that the condition list
 * did not understand.
 *
 *   1. a bulb's printed note ("12V (gasoline/LPG)", "24V (diesel)", "halogen") is read like its label, and the lamp type
 *      is the `lamp_type` option;
 *   2. an option word is an option on any key ("rear wiper" on a tyre pressure, "LSD" on a gearbox figure);
 *   3. a word the list cannot map to a car field is the option the page prints (`printed_option`), never a wait — a
 *      narrowing word in the same remark still narrows first, and the plain car column is written only from a value with
 *      no option words;
 *   4. the position word a tyre row repeats from its own key ("Front" on tyre:front) is dropped.
 *
 * Kept beside manual_placement.test.ts so the documented deno command (`manual_placement*.test.ts`) runs it.
 */
import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  CONDITION_IGNORED_WORDS,
  conditionHasNegation,
  conditionLateWords,
  conditionOf,
  conditionForCar,
  placeCondition,
  specConditionName,
  specConditionOfCode,
  withoutTyrePositionWord,
  SPEC_CONDITIONS,
} from "./spec_condition.ts";
import { placeRow, placingRemark, tickNote, withoutOwnTyrePosition } from "./manual_placement.ts";

Deno.test("5b-1: the list carries the two new options, and every option qualifies any key", () => {
  assertEquals(specConditionOfCode("lamp_type")?.family, "option");
  assertEquals(specConditionOfCode("printed_option")?.family, "option");
  for (const row of SPEC_CONDITIONS.filter((c) => c.family === "option")) {
    assertEquals(row.keys, ["*"], `${row.code} is an option on any key`);
  }
  // The sentence the check screen shows for the option the page prints.
  assertEquals(specConditionName("printed_option"), "The option the page prints by name");
});

Deno.test("5b-2: a bulb's printed note is read like its label", () => {
  // The words are the reader's own fields on the row; placingRemark joins them to the label exactly as the database does.
  const note = (grade: string) => placingRemark("bulb", "headlamp", "Headlamp", { grade_note: grade });
  assertEquals(conditionOf("bulb", "headlamp", note("12V (gasoline/LPG)")), "fuel_gasoline");
  assertEquals(conditionOf("bulb", "headlamp", note("12V (gasoline, LPG)")), "fuel_gasoline");
  assertEquals(conditionOf("bulb", "headlamp", note("24V (diesel)")), "fuel_diesel");
  assertEquals(conditionOf("bulb", "headlamp", note("halogen")), "lamp_type");
  assertEquals(conditionOf("bulb", "headlamp", note("LED")), "lamp_type");
  assertEquals(conditionOf("bulb", "headlamp", note("discharge (HID)")), "lamp_type");
  // The printed lamp name is read too.
  assertEquals(placingRemark("bulb", "headlamp", "Headlamp", { printed_name: "24V (diesel)" }), "Headlamp, 24V (diesel)");
  assertEquals(conditionOf("bulb", "headlamp", "Headlamp, 24V (diesel)"), "fuel_diesel");
  // A fluid row is never given a lamp note: the field belongs to a bulb.
  assertEquals(placingRemark("fluid", "coolant_capacity_l", "with rear heater", { grade_note: "24V (diesel)" }),
    "with rear heater");
});

Deno.test("5b-2 / 5b-6: the 24V lamp is the diesel car's own figure, never the petrol car's", () => {
  const diesel = { id: "d", drivetrain: "FR", transmission: "AT", engineType: "Diesel", fuelType: "Diesel" };
  const petrol = { id: "p", drivetrain: "FR", transmission: "AT", engineType: "Petrol", fuelType: "Petrol" };
  assertEquals(conditionForCar("bulb", "headlamp", "Headlamp, 24V (diesel)", diesel), null);
  assertEquals(conditionForCar("bulb", "headlamp", "Headlamp, 24V (diesel)", petrol), null);
  // The narrowing is per car: the state is what the database reads (mm_condition_for_car), and 5b-6 proves it in SQL.
  const note = conditionOf("bulb", "headlamp", "Headlamp, 24V (diesel)");
  assertEquals(note, "fuel_diesel");
});

Deno.test("5b-3: an option word is an option on any key", () => {
  assertEquals(conditionOf("tyre", "front", "Front, with rear wiper"), "rear_wiper");
  assertEquals(conditionOf("fuel", "fuel_tank_capacity", "With LSD"), "lsd");
  assertEquals(conditionOf("fluid", "transmission_fluid_capacity_l", "Manual transmission, with LSD"), "gearbox_manual+lsd");
  // The narrowing word still narrows: "without LSD, 4WD" is the 4WD cars' figure with the LSD word recorded.
  assertEquals(conditionOf("fluid", "differential_oil_capacity_l", "Without LSD, 4WD"), "drive_4wd+!lsd");
});

Deno.test("5b-4: a word that names no car field is the option the page prints", () => {
  // The example of the plan: the narrowing word first, then the option the words name.
  assertEquals(conditionOf("tyre", "rear", "Long van, FR, Just Low, full load"), "drive_2wd+full_load");
  assertEquals(conditionOf("tyre", "rear", "Long van, 4WD, Deluxe, full load"), "drive_4wd+full_load");
  // Words no rule maps are the option: equipment, a grade, a tyre type, a body.
  assertEquals(conditionOf("fluid", "coolant_capacity_l", "With steering heater"), "printed_option");
  assertEquals(conditionOf("fluid", "coolant_capacity_l", "Sub-radiator"), "printed_option");
  assertEquals(conditionOf("fluid", "washer_capacity_l", "RC grade"), "printed_option");
  assertEquals(conditionOf("fluid", "coolant_capacity_l", "With steering heater, 4WD"), "drive_4wd+printed_option");
  // "without / except" keeps the base meaning: which cars lack the thing is not proved.
  assertEquals(conditionOf("fluid", "coolant_capacity_l", "Without steering heater"), null);
  // A remark that names only the car is not an option at all.
  assertEquals(conditionOf("fluid", "engine_oil_capacity_l", "1NZ-FE, automatic"), "gearbox_automatic");
  assertEquals(conditionOf("fluid", "engine_oil_capacity_l", "1NZ-FE"), null);
  assertEquals(conditionOf("fluid", "engine_oil_capacity_l", "Hybrid"), null);
  // An option word the page named wins: the words beside it describe it, they are not a second option.
  assertEquals(conditionOf("tyre", "front", "With rear wiper, standard tyre"), "rear_wiper");
});

Deno.test("5b-4: the words the rule ignores are the part / figure / market words, not the option words", () => {
  assert(CONDITION_IGNORED_WORDS.has("engine"));
  assert(CONDITION_IGNORED_WORDS.has("capacity"));
  assert(CONDITION_IGNORED_WORDS.has("front"));
  assert(CONDITION_IGNORED_WORDS.has("japan"));
  // A body, a grade, a load and equipment are NOT ignored: they are the option the page prints.
  for (const word of ["van", "truck", "deluxe", "payload", "heater", "laden"]) {
    assertEquals(CONDITION_IGNORED_WORDS.has(word), false, word);
  }
  assertEquals(conditionLateWords("fluid", "coolant_capacity_l", "1NZ-FE, automatic"), "");
  assertEquals(conditionLateWords("fluid", "coolant_capacity_l", "With steering heater"), "heater");
  assertEquals(conditionLateWords("fluid", "coolant_capacity_l", "Japan"), "");
  assertEquals(conditionHasNegation("Without steering heater"), true);
  assertEquals(conditionHasNegation("With steering heater"), false);
});

Deno.test("5b-5: the position word a tyre row repeats from its own key is dropped", () => {
  assertEquals(withoutTyrePositionWord("tyre", "front", "Front"), "");
  assertEquals(withoutTyrePositionWord("tyre", "front", "Front, 4WD"), "4WD");
  assertEquals(withoutTyrePositionWord("tyre", "rear", "Rear, normal"), "normal");
  assertEquals(withoutOwnTyrePosition("tyre", "spare", "Spare"), null);
  // A key that is not a tyre keeps its words.
  assertEquals(withoutTyrePositionWord("fluid", "front", "Front"), "Front");
  assertEquals(conditionOf("tyre", "front", "Front"), null);
  assertEquals(conditionOf("tyre", "rear", "Rear, normal"), null);
  assertEquals(conditionOf("tyre", "front", "Front, 4WD"), "drive_4wd");
});

Deno.test("5b-3 / 5b-4: a placed option never becomes the car's plain figure", () => {
  const cars = [
    { id: "fr", label: "FR van", engineCode: "1ZZ-FE", drivetrain: "FR", bodyType: "Van", market: "JP" },
    { id: "4wd", label: "4WD van", engineCode: "1ZZ-FE", drivetrain: "4WD", bodyType: "Van", market: "JP" },
  ];
  const book = { engineCodes: ["1ZZ-FE"], market: "JP", marketGate: true };
  // "Long van, FR, Just Low, full load" is the FR cars' figure, kept as the full-load option.
  const condition = placeCondition("tyre", "rear", "Long van, FR, Just Low, full load", cars as never);
  const tick = placeRow(
    { kind: "tyre", key: "rear", appliesTo: "Long van, FR, Just Low, full load", value: { size: "165R13", pressure_kpa: "250" } },
    cars as never,
    book,
    null,
    condition,
  );
  assertEquals(tick.ids, ["fr"]);
  assertEquals(tick.condition, "full_load");
  assertEquals(tickNote(tick, "Long van, FR, Just Low, full load"), null);

  // A word the list cannot map places every car the rest of the remark keeps, under the option the page prints.
  const equipment = placeCondition("fluid", "coolant_capacity_l", "With steering heater", cars as never);
  const placed = placeRow(
    { kind: "fluid", key: "coolant_capacity_l", appliesTo: "With steering heater", value: { value: "6.1", unit: "L" } },
    cars as never,
    book,
    null,
    equipment,
  );
  assertEquals(placed.ids, ["fr", "4wd"]);
  assertEquals(placed.condition, "printed_option");
});

Deno.test("5b-4: a bulb row's lamp type and fuel narrow the cars it is placed on", () => {
  const cars = [
    { id: "petrol", label: "petrol", engineCode: "1ZZ-FE", fuelType: "Petrol", market: "JP" },
    { id: "diesel", label: "diesel", engineCode: "1ZZ-FE", fuelType: "Diesel", market: "JP" },
  ];
  const book = { engineCodes: ["1ZZ-FE"], market: "JP", marketGate: true };
  const row = { kind: "bulb", key: "headlamp_low_high", appliesTo: "Headlamp", value: { bulb_ref: "H4", wattage_w: "60/55", grade_note: "12V (gasoline/LPG)" } };
  const tick = placeRow(row, cars as never, book, null, placeCondition("bulb", row.key, placingRemark("bulb", row.key, row.appliesTo, row.value), cars as never));
  assertEquals(tick.ids, ["petrol"]);
  assertEquals(tick.condition, "fuel_gasoline");
  // The other system's lamp goes on the other car.
  const dieselRow = { ...row, value: { bulb_ref: "H4", wattage_w: "60/55", grade_note: "24V (diesel)" } };
  const dieselTick = placeRow(dieselRow, cars as never, book, null, placeCondition("bulb", row.key, placingRemark("bulb", row.key, row.appliesTo, dieselRow.value), cars as never));
  assertEquals(dieselTick.ids, ["diesel"]);
});

Deno.test("5b-4 / Batch C3: a 'without' remark is the book's option; a part word alone proves no car", () => {
  const cars = [{ id: "a", label: "a", engineCode: "1ZZ-FE", market: "JP" }];
  const book = { engineCodes: ["1ZZ-FE"], market: "JP", marketGate: true };
  const without = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "Without steering heater", value: { value: "6.1", unit: "L" } }, cars as never, book);
  assertEquals(without.ids, ["a"]);
  for (const printed of ["Rear"]) {
    const tick = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: printed, value: { value: "6.1", unit: "L" } }, cars as never, book);
    assertEquals(tick.ids, [], printed);
    assert(tickNote(tick, printed), printed);
  }
});

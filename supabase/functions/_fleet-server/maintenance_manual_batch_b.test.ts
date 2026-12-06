/** 6 Dec 2026 — Batch B of the manuals → cars fix (docs/manuals-car-matching-second-opinion.md). */
import { assertEquals } from "jsr:@std/assert@1";
import { printedEngineCodes } from "./manual_placement.ts";

Deno.test("B3: a load class or a tyre size is never an engine code", () => {
  assertEquals(printedEngineCodes("Van, 1.5L gasoline FF automatic, 100kg or more load (or 4 or more occupants)"), []);
  assertEquals(printedEngineCodes("Wagon, 100KG or more load (or 4+ occupants)"), []);
  assertEquals(printedEngineCodes("4WD with 185/55R16"), []);
  assertEquals(printedEngineCodes("205/55ZR17"), []);
});

Deno.test("B3: real engine codes are still engine codes", () => {
  assertEquals(printedEngineCodes("1NZ-FE engine"), ["1NZ-FE"]);
  assertEquals(printedEngineCodes("2TR-FE, 4WD"), ["2TR-FE"]);
  assertEquals(printedEngineCodes("Vehicles with M20A-FXS"), ["M20A-FXS"]);
  assertEquals(printedEngineCodes("EN07 turbo"), ["EN07"]);
});

import { placeRow, positionOnlyOfKey } from "./manual_placement.ts";

Deno.test("B2: a remark that only repeats the key's own position is no remark", () => {
  assertEquals(positionOnlyOfKey("washer_front_capacity_l", "Front"), true);
  assertEquals(positionOnlyOfKey("washer_rear_capacity_l", "rear"), true);
  // Not the key's own position, or more than a position: still a remark.
  assertEquals(positionOnlyOfKey("differential_oil_capacity_l", "Rear"), false);
  assertEquals(positionOnlyOfKey("washer_front_capacity_l", "Rear"), false);
  assertEquals(positionOnlyOfKey("washer_front_capacity_l", "Front, with headlamp cleaner"), false);
  assertEquals(positionOnlyOfKey("coolant_capacity_l", "※1"), false);
});

const cars = [
  { id: "ff", label: "FF", drivetrain: "2WD", engineCode: "1NZ-FE" },
  { id: "4wd", label: "4WD", drivetrain: "4WD", engineCode: "1NZ-FE" },
];

Deno.test("B2: 'Front' on the front washer goes on every car; 'Rear' on a differential and a footnote mark still wait; Except is the book's option", () => {
  const front = placeRow({ kind: "fluid", key: "washer_front_capacity_l", appliesTo: "Front", value: { value: "2.5", unit: "L" } }, cars as never);
  assertEquals(front.ids.sort(), ["4wd", "ff"]);
  const foot = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "※1", value: { value: "5.1", unit: "L" } }, cars as never);
  assertEquals(foot.ids, []);
  const except = placeRow({ kind: "fluid", key: "coolant_capacity_l", appliesTo: "Except RC grade", value: { value: "5.1", unit: "L" } }, cars as never);
  // Batch C3: "Except RC grade" is the book's labelled option on every car it covers, never a wait.
  assertEquals(except.ids.sort(), ["4wd", "ff"]);
});

Deno.test("B2: a differential's Front / Rear keep their drive rule (never every car)", () => {
  const three = [
    { id: "ff", label: "FF", drivetrain: "FF", engineCode: "1KR-FE", market: "JP" },
    { id: "fr", label: "FR", drivetrain: "FR", engineCode: "1KR-FE", market: "JP" },
    { id: "4wd", label: "4WD", drivetrain: "4WD", engineCode: "1KR-FE", market: "JP" },
  ];
  const diff = (key: string, appliesTo: string) =>
    placeRow({ kind: "fluid", key, appliesTo, value: { value: "1.1", unit: "L" } }, three as never, { market: "JP", marketGate: true } as never).ids;
  assertEquals(diff("differential_oil_capacity_l", "Front"), ["ff", "4wd"]);
  assertEquals(diff("differential_oil_capacity_l", "Rear"), ["fr", "4wd"]);
});

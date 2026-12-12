import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  isOwnerName,
  mergeRefusal,
  otherNameTerm,
  duplicateMemberMessage,
  opCodePrefixForSystem,
  relationRefusal,
  renumberSortOrders,
  shortOpSuffix,
  slugCode,
  usedJobPatchRefusal,
  plainNameForPatch,
  mapSupplyRowToApi,
  validateSupplyFamily,
  validateSupplyIconKey,
} from "./maintenance_jobs_admin_helpers.ts";

Deno.test("slugCode and op suffix from name", () => {
  assertEquals(slugCode("Fuel Pressure Test"), "fuel_pressure_test");
  assertEquals(shortOpSuffix("Fuel Pressure Test"), "FPT");
  assertEquals(opCodePrefixForSystem("sys_engine"), "ENG-");
});

Deno.test("renumberSortOrders uses 10, 20, 30", () => {
  assertEquals(renumberSortOrders(["a", "b", "c"]), [10, 20, 30]);
});

Deno.test("duplicate member message names section", () => {
  assertEquals(duplicateMemberMessage("Air Intake & Induction"), "Already in Air Intake & Induction.");
});

Deno.test("used job patch refusal for home group and form type", () => {
  const cur = { homeGroupId: "g1", isPart: false };
  assertEquals(usedJobPatchRefusal({ homeGroupId: "x" }, true, cur)?.includes("home group"), true);
  assertEquals(usedJobPatchRefusal({ isPart: true }, true, cur)?.includes("form type"), true);
  assertEquals(usedJobPatchRefusal({ name: "x" }, true, cur), null);
  // The drawer sends the same group and type on every save: not a change, so not refused.
  assertEquals(usedJobPatchRefusal({ homeGroupId: "g1", isPart: false, name: "x" }, true, cur), null);
  assertEquals(usedJobPatchRefusal({ homeGroupId: "x" }, false, cur), null);
});

Deno.test("relation refusal messages", () => {
  assertEquals(relationRefusal("a", "a", false, false), "A job cannot link to itself.");
  assertEquals(relationRefusal("a", "b", true, false), "That link already exists.");
  assertEquals(relationRefusal("a", "b", false, true), "Both jobs must be active.");
});

Deno.test("code clash pattern uses numeric suffix", () => {
  const base = slugCode("Fuel Pressure Test");
  assertEquals(`${base}_2`, "fuel_pressure_test_2");
  const op = `${opCodePrefixForSystem("sys_engine")}${shortOpSuffix("Fuel Pressure Test")}-2`;
  assertEquals(op, "ENG-FPT-2");
});

Deno.test("saving a job keeps its custom short name", () => {
  const custom = { name: "Drive / Serpentine Belt", plainName: "Drive belt" };
  assertEquals(plainNameForPatch({ name: "Drive / Serpentine Belt", description: "x" }, custom), undefined);
  assertEquals(plainNameForPatch({ name: "Serpentine belt" }, custom), undefined);
  assertEquals(plainNameForPatch({ description: "x" }, custom), undefined);
});

Deno.test("short name follows a rename only when it matched the old name", () => {
  assertEquals(plainNameForPatch({ name: "Spark plugs" }, { name: "Spark plug", plainName: "Spark plug" }), "Spark plugs");
  assertEquals(plainNameForPatch({ name: "Spark plugs" }, { name: "Spark plug", plainName: null }), "Spark plugs");
});

Deno.test("short name can be set or cleared on purpose", () => {
  const custom = { name: "Tire Change", plainName: "Tires" };
  assertEquals(plainNameForPatch({ plainName: "Tyres" }, custom), "Tyres");
  assertEquals(plainNameForPatch({ plainName: "  " }, custom), "Tire Change");
  assertEquals(plainNameForPatch({ name: "Tyre change", plainName: "" }, custom), "Tyre change");
});

Deno.test("otherNameTerm tidies a typed name", () => {
  assertEquals(otherNameTerm("  Air   Cleaner Element "), "air cleaner element");
  assertEquals(otherNameTerm(null), "");
});

Deno.test("mergeRefusal turns database refusals into plain words", () => {
  assertEquals(mergeRefusal("ERROR: One is a part and one is a service, so they cannot be merged."), "One is a part and one is a service, so they can't be merged.");
  assertEquals(mergeRefusal("something else"), null);
});

Deno.test("isOwnerName: only owner-added names can be removed", () => {
  assertEquals(isOwnerName("owner"), true);
  assertEquals(isOwnerName(" Owner "), true);
  assertEquals(isOwnerName("seed"), false);
  assertEquals(isOwnerName("roam"), false);
  assertEquals(isOwnerName(null), false);
});

Deno.test("supply family must be one of the 7 families (supplies S1)", () => {
  assertEquals(validateSupplyFamily("cleaner"), { ok: true, family: "cleaner" });
  assertEquals(validateSupplyFamily(" ac "), { ok: true, family: "ac" });
  assertEquals(validateSupplyFamily(""), { ok: false, error: "Choose a family." });
  assertEquals(validateSupplyFamily("paint"), { ok: false, error: "Choose a family." });
});

Deno.test("supply icons: supply set allowed, old job icons still allowed (supplies S8)", () => {
  assertEquals(validateSupplyIconKey("spray_can"), { ok: true, iconKey: "spray_can" });
  assertEquals(validateSupplyIconKey("wind"), { ok: true, iconKey: "wind" });
  assertEquals(validateSupplyIconKey("rocket"), { ok: false, error: "Choose a valid icon." });
});

Deno.test("supply payload carries family and logged counts (supplies S7)", () => {
  const row = { id: "s1", code: "SUP-00002", name: "Brake Cleaner", description: "d", icon_key: "spray_can", unit_id: "u1", status: "active", family: "cleaner" };
  const a = mapSupplyRowToApi(row, "can", 25, undefined, { count: 1, lastAt: "2026-11-15T00:42:16Z" });
  assertEquals([a.family, a.usedOnJobs, a.loggedCount, a.lastLoggedAt], ["cleaner", 25, 1, "2026-11-15T00:42:16Z"]);
  const b = mapSupplyRowToApi({ ...row, family: undefined }, "can", 0);
  assertEquals([b.family, b.loggedCount, b.lastLoggedAt], ["workshop", 0, null]);
});

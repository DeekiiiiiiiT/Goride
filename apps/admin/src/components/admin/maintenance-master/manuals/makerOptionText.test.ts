import { describe, expect, it } from "vitest";
import { makerOptionText } from "./manualsApi";

/** C4c-7: an option figure reads as "7.2 L — Cold climate specification" under its base figure. */
describe("makerOptionText", () => {
  it("shows the value, its unit and the condition's name", () => {
    expect(makerOptionText({ value: "7.2", unit: "L", condition_name: "Cold climate specification" })).toBe(
      "7.2 L — Cold climate specification",
    );
  });

  it("keeps a text value that has no unit", () => {
    expect(makerOptionText({ value: "95D23L", unit: null, condition_name: "Cold climate specification" })).toBe(
      "95D23L — Cold climate specification",
    );
  });

  it("reads a value stored as an object", () => {
    expect(makerOptionText({ value: { value: "13.2" }, unit: "L", condition_name: "Rear heater" })).toBe("13.2 L — Rear heater");
  });

  it("keeps a value's own unit once", () => {
    expect(makerOptionText({ value: "7.2 L", unit: "L", condition_name: "Rear heater" })).toBe("7.2 L — Rear heater");
  });
});

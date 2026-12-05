import { describe, expect, it } from "vitest";
import { makerOptionText } from "./manualsApi";

/**
 * C4c-7: an option figure reads as "7.2 L — Cold climate specification" under its base figure.
 * Step C (W-04): when the book printed its own label for the figure, that label is what a person reads.
 */
describe("makerOptionText", () => {
  it("shows the value, its unit and the condition's name", () => {
    expect(makerOptionText({ value: "7.2", unit: "L", condition_name: "Cold climate specification", printed_label: null })).toBe(
      "7.2 L — Cold climate specification",
    );
  });

  it("keeps a text value that has no unit", () => {
    expect(makerOptionText({ value: "95D23L", unit: null, condition_name: "Cold climate specification", printed_label: null })).toBe(
      "95D23L — Cold climate specification",
    );
  });

  it("reads a value stored as an object", () => {
    expect(makerOptionText({ value: { value: "13.2" }, unit: "L", condition_name: "Rear heater", printed_label: null })).toBe(
      "13.2 L — Rear heater",
    );
  });

  it("keeps a value's own unit once", () => {
    expect(makerOptionText({ value: "7.2 L", unit: "L", condition_name: "Rear heater", printed_label: null })).toBe(
      "7.2 L — Rear heater",
    );
  });

  it("Step C (W-04): a figure the book labelled reads with the book's own words", () => {
    expect(makerOptionText({ value: "2.3", unit: "L", condition_name: "The option the page prints by name", printed_label: "with rear wiper" })).toBe(
      "2.3 L — with rear wiper",
    );
    // The reader never picks between two labelled figures: each keeps its own label.
    expect(makerOptionText({ value: "1.5", unit: "L", condition_name: "The option the page prints by name", printed_label: "without rear wiper" })).toBe(
      "1.5 L — without rear wiper",
    );
  });
});

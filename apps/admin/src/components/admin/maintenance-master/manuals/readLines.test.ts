/**
 * Step E (E-2 / W-14): the answers every read of one page gave.
 *
 * The screen must never hide an answer and never pick one: a value read once shows one line, a value read twice or
 * three times shows each answer, and a read that printed nothing for the item says so in words.
 */
import { describe, expect, it } from "vitest";
import type { SpecRow } from "./manualsApi";
import { readAnswerText, readLines, readsDisagree } from "./readLines";

function row(over: Partial<SpecRow> = {}): SpecRow {
  return {
    id: "row-1",
    manual_id: "book-1",
    kind: "fluid",
    key: "coolant_capacity_l",
    value: { value: "4.6", unit: "L" },
    applies_to: null,
    version_ids: [],
    status: "draft",
    confidence: "likely",
    draft_note: null,
    evidence_page: 412,
    printed_page: 408,
    now: [],
    matches: false,
    ...over,
  } as SpecRow;
}

describe("the reads of one value", () => {
  it("one read: the row's own figure, and nothing invented", () => {
    const lines = readLines(row());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: "first", label: "First read", text: "4.6 L", printedNothing: false });
  });

  it("two reads: the second answer sits beside the first", () => {
    const lines = readLines(row({ second_read: { reader: "gemini", value: "4.4", unit: "L", agrees: false } }));
    expect(lines.map((l) => l.label)).toEqual(["First read", "Second read"]);
    expect(lines[1]).toMatchObject({ text: "4.4 L", reader: "gemini", printedNothing: false, agrees: false });
  });

  it("three reads: all three answers are shown", () => {
    const lines = readLines(row({
      second_read: { reader: "gemini", value: "4.4", unit: "L", agrees: false },
      third_read: { reader: "deepseek", value: "4.6", unit: "L", agrees: true },
    }));
    expect(lines.map((l) => l.text)).toEqual(["4.6 L", "4.4 L", "4.6 L"]);
    expect(lines[2].agrees).toBe(true);
    expect(lines[2].reader).toBe("deepseek");
  });

  it("a read that printed nothing says so, in words, never as an empty value", () => {
    const lines = readLines(row({
      second_read: { reader: "gemini", value: null, unit: null, agrees: false },
      third_read: { reader: "deepseek", value: "4.6", unit: "L", agrees: true },
    }));
    expect(lines[1]).toMatchObject({ text: "printed nothing", printedNothing: true });
    expect(
      readAnswerText({ reader: "gemini", value: "", unit: "L", agrees: false }),
    ).toEqual({ text: "printed nothing", printedNothing: true });
  });

  it("a value already carrying its unit is never given a second one", () => {
    expect(readAnswerText({ value: "H4", unit: null })).toEqual({ text: "H4", printedNothing: false });
    expect(readAnswerText({ value: "4.6 L", unit: "L" })).toEqual({ text: "4.6 L", printedNothing: false });
    expect(readAnswerText({ value: "4.6", unit: "L" })).toEqual({ text: "4.6 L", printedNothing: false });
  });

  it("the reads disagree only when both saved reads printed something else", () => {
    expect(readsDisagree(row())).toBe(false);
    expect(readsDisagree(row({ second_read: { agrees: false }, third_read: { agrees: false } }))).toBe(true);
    expect(readsDisagree(row({ second_read: { agrees: false }, third_read: { agrees: true } }))).toBe(false);
    expect(readsDisagree(row({ second_read: { agrees: true }, third_read: { agrees: false } }))).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  isSetAsideDraft,
  isSetAsideValue,
  setAsideCounts,
  setAsideLine,
  setAsideReason,
  waitsForPerson,
} from "./setAsideText";

describe("set aside is not waiting (Step 5c item 1)", () => {
  it("a draft the rule set aside is decided, and a draft with no mark waits for a person", () => {
    expect(isSetAsideDraft({ status: "draft", set_aside_kind: "newer_edition" })).toBe(true);
    expect(isSetAsideDraft({ status: "draft", set_aside_kind: "duplicate" })).toBe(true);
    expect(isSetAsideDraft({ status: "draft", set_aside_kind: null })).toBe(false);
    expect(isSetAsideDraft({ status: "draft" })).toBe(false);
    // A live value is never "set aside", and a rejected one is counted with the rejected values.
    expect(isSetAsideDraft({ status: "active", set_aside_kind: "newer_edition" })).toBe(false);
    expect(isSetAsideDraft({ status: "rejected", set_aside_kind: "newer_edition" })).toBe(false);
    expect(waitsForPerson({ status: "draft", set_aside_kind: null })).toBe(true);
    expect(waitsForPerson({ status: "draft", set_aside_kind: "newer_edition" })).toBe(false);
    expect(waitsForPerson({ status: "active", set_aside_kind: null })).toBe(false);
  });

  it("the two kinds are the only set-aside types the rule writes", () => {
    expect(isSetAsideValue("newer_edition")).toBe(true);
    expect(isSetAsideValue("duplicate")).toBe(true);
    expect(isSetAsideValue("no_car")).toBe(false);
    expect(isSetAsideValue("not_printed")).toBe(false);
    expect(isSetAsideValue(null)).toBe(false);
  });

  it("a book's waiting count leaves the set-aside values out and counts them apart", () => {
    const rows = [
      { status: "active" },
      { status: "draft" },
      { status: "draft", set_aside_kind: "newer_edition" },
      { status: "draft", set_aside_kind: "duplicate" },
      { status: "rejected", set_aside_kind: "no_car" },
    ];
    expect(setAsideCounts(rows)).toEqual({ waiting: 1, setAside: 2 });
  });

  it("names both books, and says which cars the newer edition decides for", () => {
    expect(setAsideReason({ kind: "newer_edition", newerTitle: "HiAce 2019 (JP)", carLabels: ["TRH200 2WD", "TRH200 4WD"] })).toBe(
      "An older edition. The newer edition, HiAce 2019 (JP), prints this car's figure, so that book decides for TRH200 2WD, TRH200 4WD. This book stays as evidence.",
    );
    // The newer book's name is not always known (its figure may still be waiting).
    expect(setAsideReason({ kind: "newer_edition" })).toContain("A newer edition of the same market prints");
    expect(setAsideReason({ kind: "newer_edition" })).toContain("stays as evidence");
    expect(setAsideReason({ kind: "duplicate", carLabels: ["any"] })).toContain("same lamp is printed twice");
  });

  it("the count panel's line is plain words and is absent when nothing is set aside", () => {
    expect(setAsideLine(0, 0)).toBeNull();
    expect(setAsideLine(1142, 0)).toBe(
      "Set aside, not waiting: an older edition — 1,142 values the newest edition of the same market decides for.",
    );
    expect(setAsideLine(0, 1)).toBe(
      "Set aside, not waiting: the same lamp printed twice — 1 row an earlier row of the same book keeps.",
    );
    expect(setAsideLine(2, 3)).toContain("an older edition — 2 values");
    expect(setAsideLine(2, 3)).toContain("the same lamp printed twice — 3 rows");
  });
});

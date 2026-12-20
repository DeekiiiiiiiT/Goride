import { describe, expect, it } from "vitest";
import { chapterFromArea, chapterOf, partsWord, sidesText } from "./carChapters";

describe("chapterOf (live area names, 19 Dec)", () => {
  const cases: Array<[string, string]> = [
    ["Engine", "engine"], ["Filters", "engine"], ["Fluids", "engine"], ["Belts & hoses", "engine"],
    ["Exhaust & emissions", "engine"], ["Cooling", "engine"],
    ["Brakes", "chassis"], ["Suspension & steering", "chassis"], ["Tires & wheels", "chassis"], ["Tyres & wheels", "chassis"],
    ["Transmission", "chassis"],
    ["HVAC", "body"], ["Cabin climate", "body"],
    ["Battery & electrical", "electrical"], ["Lighting & visibility", "electrical"], ["Hybrid & electric", "electrical"],
    ["Something new", "body"],
  ];
  it.each(cases)("%s → %s", (name, key) => expect(chapterOf(name)).toBe(key));
});

describe("helpers", () => {
  it("reads a chapter from the address", () => {
    expect(chapterFromArea("ch:chassis")).toBe("chassis");
    expect(chapterFromArea("ch:nope")).toBeNull();
    expect(chapterFromArea("problems")).toBeNull();
  });
  it("plain words", () => {
    expect(partsWord(1)).toBe("1 part");
    expect(partsWord(42)).toBe("42 parts");
    expect(sidesText(["left", "right"])).toBe("left, right");
    expect(sidesText(["both"])).toBe("left, right");
    expect(sidesText([null])).toBe("");
  });
});

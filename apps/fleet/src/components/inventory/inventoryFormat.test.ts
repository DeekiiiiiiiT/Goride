import { describe, expect, it } from "vitest";
import { formatJmd, formatRefNo, formatShortWhen, suggestSku } from "./inventoryFormat";

describe("inventoryFormat", () => {
  it("formats JMD with J$ style locale", () => {
    expect(formatJmd(5400)).toBe("J$5,400.00");
    expect(formatJmd(-12.5)).toBe("-J$12.50");
  });

  it("formatRefNo returns dash for empty", () => {
    expect(formatRefNo("")).toBe("—");
    expect(formatRefNo("RCV-8821")).toBe("RCV-8821");
  });

  it("suggestSku makes a code from the name", () => {
    expect(suggestSku("Warning triangle", [])).toBe("WARNING-TRIANGLE");
    expect(suggestSku("  First-aid kit! ", [])).toBe("FIRST-AID-KIT");
    expect(suggestSku("", [])).toBe("ITEM");
  });

  it("suggestSku never reuses a taken code", () => {
    expect(suggestSku("Car jack", ["CAR-JACK"])).toBe("CAR-JACK-2");
    expect(suggestSku("Car jack", ["car-jack", "CAR-JACK-2"])).toBe("CAR-JACK-3");
  });

  it("formatShortWhen shows day, month and time", () => {
    expect(formatShortWhen("2026-12-03T19:30:00Z", "America/Jamaica")).toMatch(/3 Dec.*2:30/i);
    expect(formatShortWhen("", "America/Jamaica")).toBe("—");
    expect(formatShortWhen("not a date")).toBe("not a date");
  });
});

import { describe, expect, it } from "vitest";
import { nowText, pageListText, specLabel, specValueText, ticksFromLabel } from "./specsFormat";
import { pageChips, parsePrintedPages } from "./UploadManualDialog";

describe("pages are shown as the numbers printed in the book (DOC-03/04)", () => {
  it("the Roomy owner's manual: printed = PDF − 4, front memo page has no printed number", () => {
    // PDF 3 (front memo), 406–411, 416–417, 524–530
    const pdf = [3, 406, 407, 408, 409, 410, 411, 416, 417, 524, 525, 526, 527, 528, 529, 530];
    expect(pageChips(pdf, 4).map((c) => c.label)).toEqual(["Front page 3", "402–407", "412–413", "520–526"]);
  });

  it("typing printed pages adds the right PDF pages, inside the PDF only", () => {
    expect(parsePrintedPages("402–404, 413", 4, 568)).toEqual([406, 407, 408, 417]);
    expect(parsePrintedPages("600", 4, 568)).toEqual([]);
  });

  it("a sheet with no offset is one chip", () => {
    expect(pageChips([5], 0).map((c) => c.label)).toEqual(["5"]);
  });

  it("compact list text", () => {
    expect(pageListText([402, 403, 404, 412, 413, 520])).toBe("402–404, 412–413, 520");
  });
});

describe("specs in plain words (DOC-06)", () => {
  it("oil capacity with the filter figure and an allowed grade", () => {
    expect(specValueText({ kind: "fluid", value: { value: "2.9", unit: "L", with_filter: 3.1 } })).toBe("2.9 L · 3.1 L with filter");
    expect(specValueText({ kind: "fluid", value: { value: "0W-20", also: ["5W-30"] } })).toBe("0W-20 (also 5W-30)");
    expect(specLabel({ kind: "fluid", key: "engine_oil_capacity_l" })).toBe("Engine oil capacity");
  });

  it("tyres and bulbs", () => {
    expect(
      specValueText({ kind: "tyre", value: { size: "175/55R15", load_speed_index: "77V", wheel_size: "15×5J", pressure_kpa: 250, is_optional: true } }),
    ).toBe("175/55R15 77V · 15×5J · 250 kPa · optional");
    expect(specValueText({ kind: "bulb", value: { bulb_ref: "H4", wattage_w: "60/55" } })).toBe("H4 · 60/55 W");
    expect(specValueText({ kind: "bulb", value: { bulb_ref: "LED", is_led: true } })).toBe("LED");
    expect(specValueText({ kind: "bulb", value: { bulb_ref: "Unknown" } })).toBe("Not printed — check the page");
  });

  it("Now shows only the ticked versions' values", () => {
    const now = [
      { vehicle_catalog_id: "a", value: "36 L" },
      { vehicle_catalog_id: "b", value: "36 L" },
    ];
    expect(nowText({ now, version_ids: ["b"] })).toBe("36 L");
    expect(nowText({ now, version_ids: [] })).toBe("—");
  });
});

describe("ticksFromLabel (the shared, fail-closed rule — the manual's own remark decides the versions)", () => {
  const versions = [
    { id: "fe", label: "Roomy G 1.0", drivetrain: "2WD", engine_code: "1KR-FE" },
    { id: "vet", label: "Roomy Custom G-T 1.0 turbo", drivetrain: "2WD", engine_code: "1KR-VET" },
  ];
  const wholeLine = { engineCodes: [] as string[] };
  it("ticks only the versions with the printed engine code", () => {
    expect(ticksFromLabel("1KR-VET", versions)?.ids).toEqual(["vet"]);
    expect(ticksFromLabel("1KR-FE", versions)?.ids).toEqual(["fe"]);
  });
  it("says 4WD is missing when the family is 2WD only, and ticks nothing", () => {
    const t = ticksFromLabel("4WD", versions);
    expect(t?.ids).toEqual([]);
    expect(t?.missing).toBe("4WD");
  });
  it("2WD is two engines: it waits for the book's engine, then ticks both", () => {
    expect(ticksFromLabel("2WD", versions)).toMatchObject({ ids: [], ask: "engine" });
    expect(ticksFromLabel("2WD", versions, wholeLine)?.ids).toEqual(["fe", "vet"]);
  });
  it("a remark Roam cannot place ticks no car and asks", () => {
    expect(ticksFromLabel("All models", versions, wholeLine)).toMatchObject({ ids: [], ask: "remark" });
    expect(ticksFromLabel("", versions)).toBeNull();
  });
});

describe("ticksFromLabel: engines, gearboxes, markets (same as the server)", () => {
  it("ticks nothing for 1KR-VET when every car is 1KR-FE (the 4WD Roomy)", () => {
    const fourWd = [
      { id: "a", label: "Roomy 4WD", drivetrain: "4WD", engine_code: "1KR-FE" },
      { id: "b", label: "Tank 4WD", drivetrain: "4WD", engine_code: "1KR-FE" },
    ];
    expect(ticksFromLabel("1KR-VET", fourWd)).toMatchObject({ ids: [], missing: "1KR-VET" });
  });
  it("stays unsure when a car's engine is not known", () => {
    expect(ticksFromLabel("1KR-VET", [{ id: "a", label: "Roomy", engine_code: null }])?.ids).toEqual([]);
  });
  it("reads gearbox and market remarks against the book (C-HR book)", () => {
    const cvt = [
      { id: "a", label: "C-HR 2WD", engine_code: "8NR-FTS", transmission: "CVT" },
      { id: "b", label: "C-HR 4WD", drivetrain: "4WD", engine_code: "8NR-FTS", transmission: "CVT" },
    ];
    expect(ticksFromLabel("Vehicles with a Multidrive", cvt)?.ids).toEqual(["a", "b"]);
    expect(ticksFromLabel("Manual transmission", cvt)?.missing).toBe("MANUAL GEARBOX");
    expect(ticksFromLabel("Manual transmission", [...cvt, { id: "m", label: "C-HR", engine_code: "8NR-FTS", transmission: "6MT" }])?.ids).toEqual(["m"]);
    // "Except EU area" in the European book is Europe outside the EU: the book's own cars, never Japan.
    expect(ticksFromLabel("Except EU area", cvt, { market: "EU" })?.ids).toEqual(["a", "b"]);
    expect(ticksFromLabel("EU area", cvt, { market: "JP" })).toMatchObject({ ids: [], otherMarket: "Europe" });
    expect(ticksFromLabel("EU area: EN228; Except EU area: unleaded gasoline only", cvt, { market: "EU" })).toMatchObject({ ids: [], ask: "merged" });
  });
  it("never takes a fuel standard for an engine (EU area: EN228)", () => {
    const chr = [
      { id: "a", label: "C-HR 2WD", engine_code: "8NR-FTS" },
      { id: "b", label: "C-HR 2WD", engine_code: "M20A-FXS" },
    ];
    expect(ticksFromLabel("EU area: EN228; Except EU area: unleaded gasoline only", chr)?.missing).toBeUndefined();
    expect(ticksFromLabel("Vehicles with 2ZR-FXE engine", chr)?.missing).toBe("2ZR-FXE");
  });
});

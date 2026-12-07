import { describe, expect, it } from "vitest";
import { bulbPositionLabel, nowText, pageListText, pageReadLine, specLabel, specValueText, ticksFromLabel } from "./specsFormat";
import { pageChips, parsePrintedPages } from "./identifyFile";

describe("a page that read fine but threw values away says so (L1 / CR-03)", () => {
  it("a done page with a dropped count shows how many, never a plain 'done'", () => {
    expect(pageReadLine({ status: "done", rows_dropped: 3 })).toBe("Read, 3 values had no home in Roam");
    expect(pageReadLine({ status: "done", rows_dropped: 1 })).toBe("Read, 1 value had no home in Roam");
  });

  it("a page read before the count was kept (null) is 'Read': zero is never assumed", () => {
    // 4,469 live pages were read before rows_dropped existed. None of them may claim it lost nothing.
    expect(pageReadLine({ status: "done", rows_dropped: null })).toBe("Read");
    // A real 0 means the reader read the page and threw nothing away.
    expect(pageReadLine({ status: "done", rows_dropped: 0 })).toBe("Read");
  });

  it("a page that is not done yet has no read line", () => {
    expect(pageReadLine({ status: "queued", rows_dropped: null })).toBe("");
    expect(pageReadLine({ status: "failed", rows_dropped: null })).toBe("");
  });
});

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
    // BU-ENG-57: a lamp the page prints without a bulb number keeps the printed wattage ("21 W").
    expect(specValueText({ kind: "bulb", value: { watts: 21 } })).toBe("21 W");
    expect(specValueText({ kind: "bulb", value: { watts: "16", bulb_ref: "" } })).toBe("16 W");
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

describe("bulbs are shown by the fixed lamp list (G9-6)", () => {
  it("a row keyed by the words the page printed shows the list's name under its group", () => {
    const label = bulbPositionLabel("Headlamp — Halogen headlamp, low beam");
    expect(label.name).toBe("Headlamp low beam");
    expect(label.printed).toBe("Headlamp — Halogen headlamp, low beam");
    expect(label.group).toBe("outside_front");
    expect(label.sort).toBe(10);
  });

  it("a row keyed by the position code takes the page's words from the value, never from the code", () => {
    expect(
      bulbPositionLabel("headlamp_low_beam", { bulb_ref: "H11", printed_name: "Headlamp low beam (halogen headlamp, bulb type H11)" }),
    ).toEqual({
      name: "Headlamp low beam",
      printed: "Headlamp low beam (halogen headlamp, bulb type H11)",
      group: "outside_front",
      sort: 10,
    });
    // A code is never shown as if it were the printed words when the value keeps none.
    expect(bulbPositionLabel("headlamp_low_beam").printed).toBe("");
  });

  it("a lamp Roam does not know keeps the printed words as its name and has no group", () => {
    // Step C (W-11): the names the live library waited on are in the list now, so an unknown lamp is a name Roam really
    // has no position for.
    const label = bulbPositionLabel("Masthead lantern XZ");
    expect(label).toEqual({ name: "Masthead lantern XZ", printed: "Masthead lantern XZ", group: null, sort: 9999 });
    expect(specLabel({ kind: "bulb", key: "Masthead lantern XZ" })).toBe("Masthead lantern XZ");
  });

  it("specLabel names a known bulb by the list and leaves every other kind alone", () => {
    expect(specLabel({ kind: "bulb", key: "Headlamp — Halogen headlamp, low beam" })).toBe("Headlamp low beam");
    expect(specLabel({ kind: "bulb", key: "headlamp_low_beam" })).toBe("Headlamp low beam");
    expect(specLabel({ kind: "fluid", key: "engine_oil_capacity_l" })).toBe("Engine oil capacity");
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
  it("a remark Roam cannot place covers every car (Batch C3: an except remark never waits)", () => {
    // Step 5b + Batch C3: "All models" and an "except …" Roam cannot place both cover every car; the book is the law.
    expect(ticksFromLabel("All models", versions, wholeLine)?.ids).toEqual(["fe", "vet"]);
    expect(ticksFromLabel("Except Zorblax", versions, wholeLine)?.ids).toEqual(["fe", "vet"]);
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

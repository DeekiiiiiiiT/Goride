import { describe, expect, it } from "vitest";
import type { CarVerification } from "../../maintenance-master/manuals/manualsApi";
import { manualFigure, verificationLine } from "./manualVerification";

const roomy: CarVerification = {
  status: "verified",
  manuals: [{ id: "m", title: "Toyota Roomy 2019 owner's manual", checked_at: null }],
  fields: [
    { kind: "fluid", key: "brake_fluid", manual_id: "m", title: "Toyota Roomy 2019 owner's manual", printed_page: 447 },
    { kind: "tyre", key: "front", manual_id: "m", title: "Toyota Roomy 2019 owner's manual", printed_page: 450 },
    { kind: "bulb", key: "Headlamp — Halogen headlamp equipped vehicles", manual_id: "m", title: "Toyota Roomy 2019 owner's manual", printed_page: 451 },
  ],
};

describe("verified vs unverified catalogue (the manual is the truth)", () => {
  it("says which manual stands behind a car and that the rest is placeholder data", () => {
    expect(verificationLine(roomy)).toBe("Verified by Toyota Roomy 2019 owner's manual: every key figure comes from the book.");
    expect(verificationLine({ ...roomy, status: "partly", coverage: { have: 3, need: 9, missing: [] } }))
      .toBe("Partly from Toyota Roomy 2019 owner's manual. 3 of the 9 key figures come from the book; the rest is still placeholder data.");
    expect(verificationLine({ status: "unverified", manuals: [], fields: [] })).toMatch(/^Placeholder data: no maker's manual covers this version yet/);
  });
  it("Step B: a car added from a book says which page the build was printed on", () => {
    expect(verificationLine({
      status: "added_from_manual",
      manuals: [{ id: "fit", title: "Honda Fit 2013-2020 owner's manual", checked_at: null, page: 446 }],
      fields: [],
      coverage: { have: 0, need: 9, missing: [] },
    })).toBe("Added to the catalogue from Honda Fit 2013-2020 owner's manual (PDF p. 446). 0 of the 9 key figures come from the book; the rest is still placeholder data.");
  });
  it("finds the manual behind a spec-table row, tyres and bulbs included", () => {
    expect(manualFigure(roomy, "brake_fluid")?.printed_page).toBe(447);
    expect(manualFigure(roomy, "tire_size")?.printed_page).toBe(450);
    expect(manualFigure(roomy, "headlight_low_bulb")?.printed_page).toBe(451);
    expect(manualFigure(roomy, "battery_type")).toBeNull();
  });
});

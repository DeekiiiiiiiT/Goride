import { describe, expect, it } from "vitest";
import { captureFixtureRecords } from "../vehiclesCaptureFixtures";
import { duplicateLine, duplicateOfExisting, productionRunLabel } from "./vehiclesStitchShared";

describe("add car duplicate on review", () => {
  it("matches Roomy 2016–2020 2WD 1.0 petrol capture draft", () => {
    const items = captureFixtureRecords();
    const match = duplicateOfExisting(items, {
      make: "Toyota",
      model: "Roomy",
      production_start_year: 2016,
      production_end_year: 2020,
      drivetrain: "2WD",
      engine_code: "1KR-FE",
      chassis_code: "M900A",
    });
    expect(match?.id).toBe("ap900005-0000-4000-8000-000000000002");
    expect(duplicateLine(match!)).toBe(
      "A Toyota Roomy 2016–2020 2WD 1.0 petrol is already on file.",
    );
  });
});

describe("productionRunLabel", () => {
  const run = (a: number | null, am: number | null, b: number | null, bm: number | null) =>
    productionRunLabel({ production_start_year: a as number, production_start_month: am, production_end_year: b, production_end_month: bm });
  it("shows the months the catalogue has", () => {
    expect(run(2016, 11, 2020, 8)).toBe("November 2016 – August 2020");
    expect(run(2020, 9, null, null)).toBe("September 2020 – now");
  });
  it("a side with no month shows its year only", () => {
    expect(run(1997, null, 2002, null)).toBe("1997 – 2002");
    expect(run(2016, null, 2020, 8)).toBe("2016 – August 2020");
    expect(run(2016, 11, 9999, null)).toBe("November 2016 – now");
  });
});

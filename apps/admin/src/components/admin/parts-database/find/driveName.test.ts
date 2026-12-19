import { describe, expect, it } from "vitest";
import { driveName, engineLine } from "./findShared";

describe("driveName", () => {
  it("gives one name for every front-wheel-drive spelling", () => {
    for (const raw of ["FF", "FWD", "2WD", "ff", " 2wd "]) expect(driveName(raw)).toBe("2WD");
  });
  it("names rear-drive and four-wheel drive plainly", () => {
    expect(driveName("FR")).toBe("2WD (rear)");
    for (const raw of ["4WD", "AWD", "4x4", "Full-time 4WD"]) expect(driveName(raw)).toBe("4WD");
  });
  it("keeps unknown spellings and empty values as they are", () => {
    expect(driveName("Hybrid AWD-e")).toBe("Hybrid AWD-e");
    expect(driveName(null)).toBe("");
  });
});

describe("engineLine", () => {
  it("shows turbo and the engine code so look-alike versions differ", () => {
    expect(engineLine({ engine_displacement_l: 1, fuel_type: "Petrol", engine_type: "Turbo", engine_code: "1KR-VET" })).toBe("1.0 L turbo petrol · 1KR-VET");
    expect(engineLine({ engine_displacement_l: 1, fuel_type: "Petrol", engine_type: "Petrol", engine_code: "1KR-FE" })).toBe("1.0 L petrol · 1KR-FE");
  });
});

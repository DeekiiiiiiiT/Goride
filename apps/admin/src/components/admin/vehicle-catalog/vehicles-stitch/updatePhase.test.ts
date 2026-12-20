import { describe, expect, it } from "vitest";
import { seriesPhase, updatePhase } from "./VehiclesModelScreen";

const car = (trim_series: string | null, start: number, end: number | null) =>
  ({ trim_series, production_start_year: start, production_end_year: end }) as never;

describe("before / after the update", () => {
  it("reads the car's own series first", () => {
    expect(seriesPhase(car("Facelift", 2016, 2020))).toBe("after");
    expect(seriesPhase(car("Pre-facelift", 2021, null))).toBe("before");
    expect(seriesPhase(car("After the update", 2016, 2018))).toBe("after");
    expect(seriesPhase(car("Before the update", 2022, null))).toBe("before");
    expect(seriesPhase(car("GT", 2016, 2020))).toBeNull();
    expect(seriesPhase(car(null, 2016, 2020))).toBeNull();
  });
  it("falls back to the 2020 rule when the series says nothing", () => {
    expect(updatePhase(car(null, 2016, 2020))).toBe("before");
    expect(updatePhase(car("", 2021, null))).toBe("after");
    expect(updatePhase(car(null, 2018, 2023))).toBeNull();
    expect(updatePhase(car("Facelift", 2016, 2019))).toBe("after");
  });
});

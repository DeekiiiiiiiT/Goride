import { describe, expect, it } from "vitest";
import { asWaiting, chipsOf, factsOf, nameFor, readyWords, startOf, type FleetCar, type FleetChoice } from "./fleetWaitingApi";

const car: FleetCar = { job: "j", make: "TOYOTA", model: "ROOMY", year: 2020, trim: null, body: null, frame: "M900A", vin_start: null, engine: null, cc: 996, fuel: "Petrol", gearbox: "5MT", drive: "AWD" };
const choice = { id: "c", make: "Toyota", model: "Roomy", checks: [{ what: "Frame", ok: true }, { what: "Size", ok: false }], cant_be: true } as FleetChoice;

describe("a Fleet car waiting", () => {
  it("names what's missing, and leaves out the smaller details when they aren't known", () => {
    const facts = factsOf(car, nameFor(car, [choice]));
    expect(facts.map((f) => `${f.word}: ${f.value}`)).toEqual(["Car: Toyota Roomy", "Year: 2020", "Frame: M900A", "Engine: Not given", "Size: 996 cc", "Fuel: Petrol", "Gearbox: 5MT", "Drive: AWD"]);
    expect(facts.filter((f) => f.missing).map((f) => f.word)).toEqual(["Engine"]);
  });
  it("a car with only a VIN says so, and its frame is typed by hand", () => {
    const vin = { ...car, frame: null, vin_start: "JTDBR32E" };
    expect(factsOf(vin, { make: "Toyota", model: "Roomy" })[2]).toMatchObject({ word: "VIN starts with", value: "JTDBR32E" });
    expect(asWaiting(vin)).toMatchObject({ vin: true, starts_with: "" });
    expect(factsOf({ ...car, frame: null }, { make: "Toyota", model: "Roomy" })[2]).toMatchObject({ word: "Frame", value: "Not given", missing: true });
  });
  it("what doesn't agree comes first", () => expect(chipsOf(choice)).toEqual([{ word: "Different size", ok: false }, { word: "Frame", ok: true }]));
  it("what's known starts the new version, and nothing is guessed", () => {
    expect(startOf(car)).toEqual({ engine: "", gearbox: "Manual", drive: "4WD", trim: "" });
    expect(startOf({ ...car, gearbox: "6AT", drive: "2WD" })).toMatchObject({ gearbox: "Automatic", drive: "" });
  });
  it("says how many are ready", () => expect([readyWords(1), readyWords(3)]).toEqual(["1 car is ready", "3 cars are ready"]));
});

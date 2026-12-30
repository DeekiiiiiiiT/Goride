import { describe, expect, it } from "vitest";
import { answerWords, checksOf, factsOf, nameOf, spoken, type CarChoice, type WaitingCar } from "./plugWaitingApi";

const car: WaitingCar = { job: "j", make: "TOYOTA", model: "ROOMY", starts_with: "M900A", cc: 996, fuel: "petrol", from_year: 2020, to_year: 2020, waiting: 1, not_ours: 0, label_code: "DBA-M900A-GBME", label_engine: "1KR-FE", label_gearbox: "K410", label_colour: "B79", label_trim: null, has_photo: false, vin: false };
const choice: CarChoice = { id: "c", make: "Toyota", model: "Roomy", chassis_code: "M900A", engine_code: "1KR-FE", cc: 996, fuel: "Petrol", transmission: "CVT", drivetrain: "2WD", body: null, from_year: 2016, to_year: 2020, trim_name: "X", same_start: true, said_not: false, code_status: null };
const said = (c: Partial<CarChoice>, w: Partial<WaitingCar> = {}) => checksOf({ ...car, ...w }, { ...choice, ...c }).map((k) => k.word);
describe("Which car is this?", () => {
  it("says what agrees, what doesn't first, and leaves out what isn't known", () => {
    expect(said({})).toEqual(["Engine", "Size", "Fuel", "Frame"]);
    expect(said({ engine_code: "1KR-VET", fuel: "Hybrid" })).toEqual(["Different engine", "Different fuel", "Size", "Frame"]);
    expect(said({ engine_code: null, cc: null, fuel: null, same_start: false })).toEqual([]);
    expect(said({ said_not: true }, { label_engine: null })[0]).toBe("They said it isn't this");
  });
  it("shows one person's colour, never a mix of several", () => {
    const words = (w: Partial<WaitingCar>) => factsOf({ ...car, ...w }, { make: "Toyota", model: "Roomy" }).map((f) => f.word);
    expect(words({})).toEqual(["Code", "Frame", "Engine", "Size", "Gearbox", "Colour"]);
    expect(words({ waiting: 2 })).not.toContain("Colour");
    expect(words({ label_code: null })).toEqual(["Car", "Frame", "Size", "Fuel", "Year"]);
  });
  it("spells names the catalogue's way", () => {
    expect(nameOf(car, [choice])).toEqual({ make: "Toyota", model: "Roomy" });
    expect(["TOYOTA", "BMW", "CR-V", "NV200 VANETTE"].map(spoken)).toEqual(["Toyota", "BMW", "CR-V", "NV200 Vanette"]);
  });
  it("says what the answer did", () => {
    expect([answerWords({ ready: 1, left: 0 }), answerWords({ ready: 2, left: 1 }), answerWords({ checking: true })]).toEqual(["1 car is ready", "2 cars are ready. 1 still waiting", "Code saved to be checked. Nobody's car changed."]);
  });
});

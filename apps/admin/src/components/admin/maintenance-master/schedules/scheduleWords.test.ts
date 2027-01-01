import { describe, expect, it } from "vitest";
import type { CarScheduleItem, SchedulePart } from "../maintenanceMasterApi";
import { every, filterParts, findCars, modelTitle, numbersOf, onlyForWords, partName, partPicture, roadStops, soonerWords, versionChoices, versionWords, yearsWords, type CatalogCar } from "./scheduleWords";

const item = (over: Partial<CarScheduleItem>) => ({ component_id: "a", interval_km: 10000, interval_months: null, hard_km: 5000, hard_months: null, hard_use: "sooner", ...over }) as CarScheduleItem;
const car = (over: Record<string, unknown>) => ({ id: "1", make: "Toyota", model: "Roomy", production_start_year: 2020, production_end_year: null, drivetrain: "FF", engine_type: "Petrol", engine_displacement_l: 1, transmission: "CVT", status: "active", ...over }) as unknown as CatalogCar;

describe("schedule words", () => {
  it("says a number plainly and never a dash", () => {
    expect(every(15000, 12)).toBe("15,000 km or 12 months");
    expect(every(null, 1)).toBe("1 month");
    expect(every(null, null)).toBe("");
  });
  it("keeps one naming style", () => {
    expect(partName("Spark Plugs")).toBe("Spark plugs");
    expect(partName("Rear ABS sensor")).toBe("Rear ABS sensor");
  });
  it("shows the drive only when two models share a name", () => {
    const m = (drivetrain: string, name = "Toyota Roomy") => ({ name, drivetrain }) as never;
    expect(modelTitle(m("4WD"), [m("4WD"), m("FF")])).toBe("Toyota Roomy · 4WD");
    expect(modelTitle(m("4WD"), [m("4WD"), m("FF", "Honda Fit")])).toBe("Toyota Roomy");
  });
  it("says what part of a model a schedule is for", () => {
    expect(onlyForWords("CVT, except turbo")).toBe("CVT · Without turbo");
    expect(onlyForWords("manual transmission")).toBe("Manual gearbox");
    expect(onlyForWords(null)).toBe("");
    expect(onlyForWords("With oil monitor system")).toBe("Cars with an oil monitor, also due when it says so");
    expect(onlyForWords("Without oil monitor system")).toBe("Cars without an oil monitor");
  });
  it("tells turbo versions apart and lists look-alikes once", () => {
    expect(versionWords(car({ engine_type: "Turbo" }))).toBe("2WD · 1.0 turbo · CVT");
    expect(versionChoices([car({}), car({ id: "2", engine_type: "Turbo" })]).map((v) => v.label)).toHaveLength(2);
    expect(versionChoices([car({}), car({ id: "2" })])).toHaveLength(1);
    expect(versionChoices([car({ body_type: "Van" }), car({ id: "2", body_type: "Sedan" })])).toHaveLength(2);
  });
  it("finds a car by name and any year it was built", () => {
    const cars = [car({}), car({ id: "2", production_start_year: 2016, production_end_year: 2019 }), car({ id: "3", status: "retired" })];
    expect(findCars(cars, "roomy 2024").hits.map((c) => c.id)).toEqual(["1"]);
    expect(findCars(cars, "roomy").total).toBe(2);
    expect(findCars(cars, "bicycle").total).toBe(0);
  });
  it("puts every part on the road once", () => {
    const items = [item({}), item({ component_id: "b", interval_km: null, interval_months: 24, hard_km: null, hard_months: 24, hard_use: "same" }), item({ component_id: "c", interval_km: null, hard_km: 100000, hard_use: "only" })];
    const road = roadStops(items, false);
    expect(road.stops.map((s) => s.km)).toEqual([10000, 100000]);
    expect(road.byTime).toHaveLength(1);
    expect(roadStops(items, true).stops[0].km).toBe(5000);
  });
  it("marks a hard use only number and half the distance", () => {
    expect(numbersOf(item({ interval_km: null, hard_km: 100000, hard_use: "only" }), false)).toMatchObject({ text: "100,000 km", hardOnly: true });
    expect(soonerWords(item({}))).toBe("Half the distance");
    expect(soonerWords(item({ hard_use: "same" }))).toBe("");
  });
  it("uses the part's own picture, else its area's", () => {
    expect(partPicture("oil", "sys_engine")).toBe("oil");
    expect(partPicture("fuel_pump", "sys_engine")).toBe("sys_engine");
    expect(partPicture("x", null)).toBeNull();
  });
  it("filters parts, and looks for drafts in every group", () => {
    const p = (id: string, over: Partial<SchedulePart>) => ({ id, name: id, area_id: "e", area_name: "Engine", group: "scheduled", sources: ["roam_policy"], confidences: ["uncertain"], own_rules: 0, everyone: {}, ...over }) as SchedulePart;
    const parts = [p("oil", { own_rules: 2, sources: ["maker_manual", "roam_policy"] }), p("belt", { everyone: null, own_rules: 1 }), p("pump", { group: "none", sources: [], everyone: null })];
    const f = { group: "scheduled", area: "", q: "", src: "", who: "", sure: "", status: "" };
    expect(filterParts(parts, f, []).map((x) => x.id)).toEqual(["oil", "belt"]);
    expect(filterParts(parts, { ...f, who: "every" }, []).map((x) => x.id)).toEqual(["oil"]);
    expect(filterParts(parts, { ...f, src: "maker_manual" }, []).map((x) => x.id)).toEqual(["oil"]);
    expect(filterParts(parts, { ...f, status: "draft" }, [{ component_id: "pump", status: "draft" } as never]).map((x) => x.id)).toEqual(["pump"]);
  });
  it("says years plainly", () => {
    expect(yearsWords(2020, null)).toBe("2020 and newer");
    expect(yearsWords(2016, 2020)).toBe("2016–2020");
  });
});

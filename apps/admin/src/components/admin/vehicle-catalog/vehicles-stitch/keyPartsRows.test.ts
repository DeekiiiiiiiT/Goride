import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildKeyPartRows, keyPartKind, keyPartsFor, keyPartsVerifiedCount } from "./keyPartsRows";

const dir = resolve(process.cwd(), "../../supabase/migrations");
const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.endsWith("_car_jobs.sql"))!), "utf8");
const list = [...sql.slice(sql.indexOf("insert into public.key_part"), sql.indexOf("create function private.key_part_kind")).matchAll(/\('([A-Z-]+)', '([^']+)', \d+, '\{([a-z_,]+)\}'/g)].map((m) => ({ code: m[1], label: m[2], kinds: m[3].split(",") }));

const CARS = {
  petrol: { powertrain: "ice", fuel: "petrol" }, diesel: { powertrain: "ice", fuel: "diesel" }, hybrid: { powertrain: "hev", fuel: "petrol" },
  diesel_hybrid: { powertrain: "phev", fuel: "diesel" }, electric: { powertrain: "bev", fuel: "electric" }, motorbike: { vehicle_class: "motorcycle", powertrain: "ice" },
};

describe("key parts on the car page", () => {
  it.each(Object.entries(CARS))("%s: the same parts, names and order as the database", (kind, car) => {
    expect(list.length).toBe(13);
    expect(keyPartKind(car)).toBe(kind);
    expect(keyPartsFor(car).map((p) => [p.opCode, p.label])).toEqual(list.filter((k) => k.kinds.includes(kind)).map((k) => [k.code, k.label]));
  });
  it("counts a car whose fuel isn't known as petrol, and a mild hybrid too", () => {
    expect(keyPartKind({})).toBe("petrol");
    expect(keyPartKind({ powertrain: "mhev", fuel: "petrol" })).toBe("petrol");
    expect(keyPartKind({ powertrain: "fcev" })).toBe("electric");
  });
  it("a part that is not on the car is settled, like the database counts it", () => {
    const rows = buildKeyPartRows([{ opCode: "BELT-SERP", status: "not_applicable" }, { opCode: "FILT-AIR", status: "verified" }], CARS.petrol);
    expect(rows).toHaveLength(11);
    expect(keyPartsVerifiedCount(rows)).toBe(2);
  });
});

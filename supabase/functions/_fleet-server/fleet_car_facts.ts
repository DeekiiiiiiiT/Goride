/** What a Fleet car tells Roam's catalogue about itself: known details only, never its chassis number, plate or owner. */
import { resolveProposedVehicleClassFromVehicle } from "../../../packages/types/src/vehicleCatalog.ts";

type Row = Record<string, unknown>;
export type CarFacts = Partial<Record<"frame" | "vinStart" | "engineCode" | "fuel" | "gearbox" | "drive" | "fullModelCode" | "trimName", string>> & { cc?: number; month?: number };
export type CarRequest = {
  proposed_make: string; proposed_model: string; proposed_year: number | null; proposed_trim_series: string | null;
  proposed_body_type: string | null; proposed_vehicle_class: string; proposed_facts: CarFacts;
};

const said = (v: unknown, most = 60): string => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, most) : "");
const first = (car: Row, keys: string[]): string => { for (const k of keys) { const s = said(car[k]); if (s) return s; } return ""; };
const whole = (v: unknown, from: number, to: number): number | null => { const n = parseInt(said(v).replace(/,/g, ""), 10); return Number.isFinite(n) && n >= from && n <= to ? n : null; };
export const flat = (v: unknown): string => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** These makers end a frame number with six digits, the others with seven (private.car_frame_codes has the same list). */
const SIX = new Set(["NISSAN", "SUZUKI", "MAZDA", "SUBARU", "MITSUBISHI", "ISUZU", "HINO"]);
const CODE = /^[A-Z]+\d+[A-Z0-9]*$/;
/** DBA-, 5BA-, E-: what the car may breathe out, not which car it is. */
const EMISSIONS = /^[A-Z0-9]?[A-Z]{1,2}$/;

/** The model part of a frame number (M900A of M900A-0123456), or "" when it can't be told apart from the car's own number. */
export function frameOf(make: unknown, number: unknown): string {
  const text = said(number, 40).toUpperCase().replace(/\s+/g, "");
  if (text.includes("-")) {
    const part = text.split("-").filter(Boolean).find((p) => !EMISSIONS.test(p)) ?? "";
    // A dash in the wrong place can leave the whole number in one piece.
    return part.length <= 9 && CODE.test(part) ? part : "";
  }
  if (text.length > 16) return "";
  const own = text.match(/^(.*?[A-Z])(\d+)$/);
  let code = text;
  if (own && own[2].length >= 5) code = own[2].length <= 7 ? own[1] : text.slice(0, SIX.has(flat(make)) ? -6 : -7);
  return code.length <= 9 && CODE.test(code) ? code : "";
}

/** Everything the catalogue desk may see about this car. */
export function carRequestOf(car: Row): CarRequest {
  const plate = new Set([car.id, car.licensePlate].map(flat).filter(Boolean));
  const make = said(car.make) || "Unknown";
  // With no chassis number the app fills in "<plate>-VIN".
  const number = /-VIN$/i.test(said(car.vin, 40)) ? "" : said(car.vin, 40).toUpperCase().replace(/\s+/g, "");
  const isVin = /^[A-HJ-NPR-Z0-9]{17}$/.test(number);
  const typed = said(car.vehicle_catalog_chassis_hint, 40).toUpperCase().replace(/\s+/g, "");
  // The app cuts its own guess from the number; a code somebody chose or corrected is worth more.
  const guessed = Boolean(typed) && flat(number).startsWith(flat(typed));
  const frame = isVin ? (guessed ? "" : frameOf(make, typed)) : (guessed ? "" : frameOf(make, typed)) || frameOf(make, number) || frameOf(make, typed);
  const facts: CarFacts = {};
  const add = (key: Exclude<keyof CarFacts, "cc" | "month">, value: string) => { if (value && !plate.has(flat(value))) facts[key] = value; };
  add("frame", frame);
  if (isVin) add("vinStart", number.slice(0, 8));
  add("engineCode", first(car, ["vehicle_catalog_engine_code_hint", "engine_code"]));
  add("fuel", first(car, ["vehicle_catalog_fuel_type_hint", "fuel_type", "fuelType"]));
  add("gearbox", first(car, ["vehicle_catalog_transmission_hint", "transmission"]));
  add("drive", first(car, ["vehicle_catalog_drivetrain_hint", "drivetrain"]));
  add("fullModelCode", first(car, ["vehicle_catalog_full_model_code_hint", "full_model_code"]));
  add("trimName", first(car, ["vehicle_catalog_catalog_trim_hint", "catalog_trim"]));
  const cc = whole(car.ccRating, 50, 20000), month = whole(car.vehicle_catalog_production_month_hint ?? car.vehicle_manufacture_month, 1, 12);
  if (cc) facts.cc = cc;
  if (month) facts.month = month;
  return {
    proposed_make: make, proposed_model: said(car.model) || "Unknown", proposed_year: whole(car.year, 1900, 2100),
    proposed_trim_series: first(car, ["vehicle_catalog_trim_hint", "trim_series", "trim"]) || null, proposed_body_type: said(car.bodyType) || null,
    proposed_vehicle_class: resolveProposedVehicleClassFromVehicle(car), proposed_facts: facts,
  };
}

/** Is this the same car description, however it was spelled? A turned-down car only comes back when this changes. */
export function sameRequest(a: CarRequest, b: CarRequest): boolean {
  const key = (r: CarRequest) => JSON.stringify([
    r.proposed_make, r.proposed_model, r.proposed_year, r.proposed_trim_series, r.proposed_body_type, r.proposed_vehicle_class,
    ...Object.entries(r.proposed_facts ?? {}).sort(([x], [y]) => (x < y ? -1 : 1)).flat(),
  ].map(flat));
  return key(a) === key(b);
}

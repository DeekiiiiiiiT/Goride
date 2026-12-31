/**
 * Does a waiting Fleet car fit a catalogue version? One list of what agrees and what doesn't, used by the desk's screen,
 * by the answer itself and to find other waiting cars. A detail either side doesn't have is left out, never guessed.
 */
import { flat, type CarRequest } from "./fleet_car_facts.ts";

type Row = Record<string, unknown>;
/** `never`: this can't be the same car. Without it, the papers and the catalogue may only word it differently. */
export type Check = { what: "Frame" | "Engine" | "Size" | "Fuel" | "Year" | "Gearbox" | "Drive" | "Body" | "Trim"; ok: boolean; never: boolean };

const num = (v: unknown): number | null => { const n = v === null || v === undefined || v === "" ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const met = <T>(a: T[], b: T[]) => a.some((x) => b.includes(x));

function fuels(v: unknown): string[] {
  const s = String(v ?? "").toLowerCase();
  if (/hybrid|\bhev\b|e-?power|petrol\s*\/\s*electric|gas(oline)?\s*\/\s*electric/.test(s)) return ["hybrid"];
  return [["diesel", /diesel/], ["electric", /electric|^ev$|^bev$/], ["petrol", /petrol|gasoline|^gas$|unlead/], ["gas", /cng|lng|lpg/], ["hydrogen", /hydrogen/]].filter(([, r]) => (r as RegExp).test(s)).map(([w]) => w as string);
}
/** "5MT", "Manual" and "6MT/8AT" (sold with either). AMT is an automatic. */
function gearboxes(v: unknown): string[] {
  return String(v ?? "").toLowerCase().split("/").map((s) => s.trim()).filter(Boolean).map((s) => (/^(\d+\s*-?\s*(speed)?\s*)?(mt|manual)\b/.test(s) ? "manual" : "automatic"));
}
/** 2WD doesn't say which wheels, so it agrees with front and with rear. */
function drives(v: unknown): string[] {
  const s = String(v ?? "").toUpperCase(), out = new Set<string>();
  for (const w of s.split(/[/,\s]+/)) {
    if (["FWD", "FF", "FRONT"].includes(w)) out.add("front");
    else if (["RWD", "FR", "MR", "RR", "REAR"].includes(w)) out.add("rear");
    else if (["2WD", "4X2"].includes(w)) { out.add("front"); out.add("rear"); }
    else if (["4WD", "AWD", "4X4", "ALL"].includes(w)) out.add("all");
  }
  return [...out];
}
/** Toyota writes ZRR80G on the plate and ZRR80 in the frame number. */
const sameFrame = (a: string, b: string, make: string) => a === b || (["TOYOTA", "LEXUS"].includes(make) && [[a, b], [b, a]].some(([long, short]) => /^[A-Z]{2,}\d{2,3}[A-Z]$/.test(long) && long.slice(0, -1) === short));
/** Petrol engines within this many cc are the same engine: papers round. */
const CC_APART = 60;

export function checksOf(catalog: Row, car: CarRequest): Check[] {
  const facts = car.proposed_facts ?? {}, out: Check[] = [];
  const add = (what: Check["what"], known: boolean, ok: boolean, never: boolean) => { if (known) out.push({ what, ok, never: never && !ok }); };
  const frame = flat(facts.frame), frames = [catalog.chassis_code, catalog.generation_code, catalog.generation].map(flat).filter((c) => /^[A-Z]+\d+[A-Z0-9]*$/.test(c));
  add("Frame", Boolean(frame && frames.length), frames.some((f) => sameFrame(f, frame, flat(catalog.make))), true);
  const engine = flat(facts.engineCode), engines = String(catalog.engine_code ?? "").split(/[/,]/).map(flat).filter(Boolean);
  add("Engine", Boolean(engine && engines.length), engines.includes(engine), true);
  const cc = num(facts.cc), size = num(catalog.engine_displacement_cc);
  add("Size", cc !== null && size !== null && size > 0, Math.abs((cc ?? 0) - (size ?? 0)) <= CC_APART, true);
  const fuel = fuels(facts.fuel), theirs = fuels(catalog.fuel_type ?? catalog.fuel);
  add("Fuel", Boolean(fuel.length && theirs.length), met(fuel, theirs), true);
  const year = num(car.proposed_year), from = num(catalog.production_start_year), to = num(catalog.production_end_year);
  // Made after the papers' year: can't be. One that stopped before can: a car is often registered later than it was made.
  add("Year", year !== null && (from !== null || to !== null), (from === null || (year ?? 0) >= from) && (to === null || (year ?? 0) <= to), year !== null && from !== null && year < from);
  const box = gearboxes(facts.gearbox), boxes = gearboxes(catalog.transmission);
  add("Gearbox", Boolean(box.length && boxes.length), met(box, boxes), false);
  const drive = drives(facts.drive), wheels = drives(catalog.drivetrain);
  add("Drive", Boolean(drive.length && wheels.length), met(drive, wheels), false);
  const body = flat(car.proposed_body_type), bodies = flat(catalog.body_type);
  add("Body", Boolean(body && bodies), body === bodies, false);
  const trims = [car.proposed_trim_series, facts.trimName].map(flat).filter(Boolean), names = [catalog.trim_series, catalog.catalog_trim].map(flat).filter(Boolean);
  add("Trim", Boolean(trims.length && names.length), met(trims, names), false);
  return out.sort((a, b) => Number(a.ok) - Number(b.ok));
}
/** What makes this the wrong car, or "" when nothing does. */
export const cantBe = (catalog: Row, car: CarRequest): string => checksOf(catalog, car).filter((c) => c.never).map((c) => c.what.toLowerCase()).join(", ");

/**
 * The one catalogue car these details can be, or null. Used to answer cars nobody looked at, so the frame code has to
 * agree, the year has to be known, and nothing at all may disagree with it. Two that fit are nobody's answer.
 */
export function onlyFit(cars: Row[], car: CarRequest): string | null {
  if (car.proposed_year === null) return null;
  const fit = cars.filter((c) => { const all = checksOf(c, car); return all.every((k) => k.ok) && all.some((k) => k.what === "Frame"); });
  return fit.length === 1 ? String(fit[0].id) : null;
}

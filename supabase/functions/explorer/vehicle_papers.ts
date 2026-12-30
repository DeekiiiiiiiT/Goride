/** A person's fitness and registration, read by the same reader Roam Fleet uses. docs/plans/roam-plug-revamp.md §9 rule 17, §11, §12.
 *  The picture is never kept. The owner's name, address and TRN are never read. */
import type { DocumentReadDeps } from "../_fleet-server/vehicle_document_read.ts";
import { compareDocuments } from "../_shared/vehiclePictures/documentFields.ts";

export type Paper = "fitness" | "registration";
export type PaperFields = { plate: string; make: string; model: string; year: string; color: string; chassis: string; ends: string };
export const FIELDS = ["plate", "make", "model", "year", "color", "chassis", "ends"] as const;
const MOST: Record<(typeof FIELDS)[number], number> = { plate: 20, make: 60, model: 60, year: 4, color: 30, chassis: 40, ends: 10 };

const text = (v: unknown, most: number) => (typeof v === "string" || typeof v === "number" ? String(v).replaceAll("\0", "").replace(/\s+/g, " ").trim().slice(0, most) : "");
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
/** "TOYOTA" and "ROOMY" read better as Toyota and Roomy. A code like "CR-V" or "BMW" stays. */
const nice = (v: string) => (/\d|-/.test(v) || v.length <= 3 ? v : v.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()));

/** "1,797 CC" is 1797. Anything that can't be an engine is left out. */
const engineSize = (v: unknown) => { const n = Number(text(v, 20).replace(/,/g, "").match(/^\d+(\.\d+)?/)?.[0]); return n >= 300 && n <= 20000 ? Math.round(n) : null; };
/** Two papers that say different engine sizes: one was read wrong, so neither chooses the car. */
const sameEngine = (a?: number | null, b?: number | null) => (a && b && Math.abs(a - b) > 60 ? null : a || b || null);
/** The rest of what a paper prints, kept for reminders, renewals and the service plan. Never the owner. */
export type PaperMore = { seats: number | null; body: string; issued: string; certificate: string; control: string; mvid: string; la: string };
const moreOf = (raw: Record<string, unknown>): PaperMore => {
  const seats = Number(text(raw.seating, 10).match(/^\d+/)?.[0]), issued = text(raw.issueDate, 10), code = (v: unknown) => text(v, 40).toUpperCase();
  return { seats: seats >= 1 && seats <= 100 ? seats : null, body: nice(text(raw.bodyAsWritten, 40)), issued: isDay(issued) ? issued : "", certificate: code(raw.certificateNumber), control: code(raw.controlNumber), mvid: code(raw.mvid), la: code(raw.laNumber) };
};
/** What the reader found, in the app's words, and what the person should look at again. */
export function readFields(raw: Record<string, unknown>, flags: string[] = []): { fields: PaperFields; engine: string; fuel: string; cc: number | null; more: PaperMore; check: string[] } {
  const ends = text(raw.expiryDate, 10);
  const fields: PaperFields = {
    plate: text(raw.plate, 20).toUpperCase(), make: nice(text(raw.make, 60)), model: nice(text(raw.model, 60)), year: /^\d{4}$/.test(text(raw.year, 4)) ? text(raw.year, 4) : "",
    color: nice(text(raw.colorAsWritten, 30)), chassis: text(raw.chassis ?? raw.vin, 40).toUpperCase(), ends: isDay(ends) ? ends : "",
  };
  const check: string[] = FIELDS.filter((f) => f !== "color" && !fields[f]);
  for (const flag of flags) { const f = flag === "expiryDate" ? "ends" : flag; if ((FIELDS as readonly string[]).includes(f) && !check.includes(f)) check.push(f); }
  if (fields.chassis && fields.chassis.replace(/[^A-Z0-9]/g, "").length < 7 && !check.includes("chassis")) check.push("chassis");
  return { fields, engine: text(raw.engineNumber, 40).toUpperCase(), fuel: nice(text(raw.fuel, 30)), cc: engineSize(raw.cc), more: moreOf(raw), check };
}
/** The other paper was scanned: it has that one's own numbers and none of this one's. */
export function otherPaper(paper: Paper, raw: Record<string, unknown>): Paper | null {
  const fitness = Boolean(text(raw.certificateNumber, 40) || text(raw.controlNumber, 40)), registration = Boolean(text(raw.mvid, 40) || text(raw.laNumber, 40));
  return paper === "fitness" && registration && !fitness ? "registration" : paper === "registration" && fitness && !registration ? "fitness" : null;
}

export type Car = { make: string; model: string; year: number; plate: string; chassis: string; color: string; engine: string; fuel: string; cc: number | null; fitness_ends: string; registration_ends: string };
export type Source = "read" | "typed";
/** Kept with the vehicle, and never sent back to the phone. */
export type CarMore = { source: Record<string, Source>; more: Record<string, string | number | null> };
export type Plates = { fitness: string; registration: string };
type Side = { typed: unknown; read: { fields?: Partial<PaperFields>; engine?: string; fuel?: string; cc?: number | null; more?: Partial<PaperMore> } };
/** Both papers together, with what the person put right. A sentence means it can't go on. */
export function oneCar(fitness: Side, registration: Side, year = new Date().getUTCFullYear(), plateOn: Paper = "registration"): (Car & CarMore & { plates: Plates | null }) | { error: string; code?: "two_cars" } {
  const side = ({ typed, read }: Side) => {
    const said = (typed && typeof typed === "object" ? typed : {}) as Record<string, unknown>;
    return Object.fromEntries(FIELDS.map((f) => [f, f in said ? text(said[f], MOST[f]) : read.fields?.[f] || ""])) as PaperFields;
  };
  const a = side(fitness), b = side(registration);
  if (compareDocuments({ chassis: a.chassis }, { chassis: b.chassis }).chassisMismatch) return { error: "These are for two different cars", code: "two_cars" };
  const pick = (f: keyof PaperFields) => b[f] || a[f];
  const same = (x: string, y: string) => { const flat = (v: string) => v.toUpperCase().replace(/[^\p{L}\p{N}]/gu, ""); return flat(x) === flat(y); };
  // Two different plates: the person says which one is on the car.
  const plates = a.plate && b.plate && !same(a.plate, b.plate) ? { fitness: a.plate.toUpperCase(), registration: b.plate.toUpperCase() } : null;
  // Read when either paper really says it. Anything else is what the person typed.
  const from = (f: keyof PaperFields, v: string, papers: Side[] = [fitness, registration]): Source => (papers.some((p) => p.read.fields?.[f] && same(p.read.fields[f] as string, v)) ? "read" : "typed");
  const plate = (plates ? (plateOn === "fitness" ? a.plate : b.plate) : pick("plate")).toUpperCase(), color = a.color || b.color, fm = fitness.read.more || {}, rm = registration.read.more || {};
  const car = { make: pick("make"), model: pick("model"), year: Number(pick("year")), plate, chassis: pick("chassis").toUpperCase(), color, engine: registration.read.engine || fitness.read.engine || "", fuel: registration.read.fuel || fitness.read.fuel || "", cc: sameEngine(registration.read.cc, fitness.read.cc), fitness_ends: a.ends, registration_ends: b.ends, plates,
    source: { make: from("make", pick("make")), model: from("model", pick("model")), year: from("year", pick("year")), plate: from("plate", plate), chassis: from("chassis", pick("chassis")), ...(color ? { color: from("color", color) } : {}), fitness_ends: from("ends", a.ends, [fitness]), registration_ends: from("ends", b.ends, [registration]) },
    more: { seats: rm.seats ?? fm.seats ?? null, body: rm.body || fm.body || null, fitness_issued: fm.issued || null, registration_issued: rm.issued || null, certificate: fm.certificate || null, control: fm.control || null, mvid: rm.mvid || null, la: rm.la || null } };
  if (!car.make) return { error: "Type the make" };
  if (!car.model) return { error: "Type the model" };
  if (!Number.isInteger(car.year) || car.year < 1950 || car.year > year + 2) return { error: "Check the year" };
  if (!car.plate) return { error: "Type the plate" };
  if (car.chassis.replace(/[^A-Z0-9]/g, "").length < 5) return { error: "Check the chassis number" };
  if (!isDay(car.fitness_ends)) return { error: "Say when the fitness ends" };
  if (!isDay(car.registration_ends)) return { error: "Say when the registration ends" };
  return car;
}

/** Only on a test copy on this computer, where there is no key to pay for a real read: the "paper" is a picture with its words written after it. */
export function standInRead(bytes: Uint8Array): Record<string, unknown> {
  const all = new TextDecoder().decode(bytes), at = all.lastIndexOf("ROAMPAPER{");
  if (at < 0) return {}; // like a real reader with a photo of the wrong thing
  return JSON.parse(all.slice(at + 9));
}
/** Fleet's reader and settings, with Roam Plug's own limits and no Fleet log. */
export function plugReader(fleet: DocumentReadDeps, standIn: boolean, sent?: Uint8Array): DocumentReadDeps {
  return {
    now: fleet.now,
    loadSettings: standIn ? () => Promise.resolve({}) : fleet.loadSettings,
    assertUserRateLimit: () => Promise.resolve(null), assertOrgRateLimit: () => Promise.resolve(null), recordRead: () => Promise.resolve(),
    // The photo as it came: cleaning it takes the pretend words off the end.
    callReader: standIn ? (input) => Promise.resolve(standInRead(sent ?? input.imageBytes)) : fleet.callReader,
  };
}

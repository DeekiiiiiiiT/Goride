/** Fleet cars waiting for an answer (docs/plans/dominion-pending-catalog.md, step 1): what the server sends, and the small rules the screen uses. */
import { carsWord, nameOf, postTo, spoken, type CarChoice, type Check, type WaitingCar } from "../plug-car/plugWaitingApi";

export type FleetCar = {
  job: string; make: string; model: string; year: number | null; trim: string | null; body: string | null; frame: string | null; vin_start: string | null;
  engine: string | null; cc: number | null; fuel: string | null; gearbox: string | null; drive: string | null;
};
export type FleetChoice = Pick<CarChoice, "id" | "make" | "model" | "trim_name" | "chassis_code" | "engine_code" | "cc" | "fuel" | "from_year" | "to_year"> & { checks: Array<{ what: string; ok: boolean }>; cant_be: boolean };

const call = postTo("fleet-waiting");
export const fleetWaitingApi = {
  one: (token: string, job: string, find = "") => call<{ car: FleetCar; choices: FleetChoice[] }>(token, `/${job}${find ? `?find=${encodeURIComponent(find)}` : ""}`),
  thisCar: (token: string, job: string, catalogId: string) => call<{ ready: number }>(token, `/${job}/this-car`, { catalogId }),
  newVersion: (token: string, job: string, body: Record<string, unknown>) => call<{ ready: number }>(token, `/${job}/new-version`, body),
  sendBack: (token: string, job: string, reason: string) => call<{ sent_back: true }>(token, `/${job}/send-back`, { reason }),
};

export const readyWords = (n: number) => `${carsWord(n)} ${n === 1 ? "is" : "are"} ready`;
/** What doesn't agree comes first: that is what has to be looked at. */
export const chipsOf = (c: FleetChoice): Check[] => c.checks.map((k) => ({ word: k.ok ? k.what : `Different ${k.what.toLowerCase()}`, ok: k.ok })).sort((a, b) => Number(a.ok) - Number(b.ok));

/** What the fleet sent. The details that tell versions apart are named even when they're missing; the rest only when known. */
export function factsOf(car: FleetCar, name: { make: string; model: string }): Array<{ word: string; value: string; first: boolean; missing: boolean }> {
  const rows: Array<[string, string | null, boolean]> = [
    ["Car", `${name.make} ${name.model}`, true], ["Year", car.year ? String(car.year) : null, true], [car.frame || !car.vin_start ? "Frame" : "VIN starts with", car.frame ?? car.vin_start, true],
    ["Engine", car.engine, true], ["Size", car.cc ? `${car.cc} cc` : null, true],
  ];
  const more: Array<[string, string | null, boolean]> = [["Fuel", car.fuel && spoken(car.fuel), false], ["Gearbox", car.gearbox, false], ["Drive", car.drive, false], ["Body", car.body && spoken(car.body), false], ["Trim", car.trim, false]];
  return [...rows, ...more.filter(([, v]) => v)].map(([word, value, first]) => ({ word, value: value || "Not given", first, missing: !value }));
}

/** The same car the way the shared "New version" form reads it. */
export const asWaiting = (car: FleetCar): WaitingCar => ({
  job: car.job, make: car.make, model: car.model, starts_with: car.frame ?? "", cc: car.cc, fuel: car.fuel?.toLowerCase() ?? null, from_year: null, to_year: null, waiting: 1, not_ours: 0,
  label_code: null, label_engine: null, label_gearbox: null, label_colour: null, label_trim: null, has_photo: false, vin: !car.frame,
});
export const nameFor = (car: FleetCar, choices: FleetChoice[]) => nameOf(asWaiting(car), choices);
const boxOf = (v: string | null) => (/cvt/i.test(v ?? "") ? "CVT" : /manual|\dmt\b|^mt$/i.test(v ?? "") ? "Manual" : /auto|\dat\b|^at$/i.test(v ?? "") ? "Automatic" : "");
const driveOf = (v: string | null) => (/^(fwd|ff)$/i.test(v ?? "") ? "FWD" : /^(rwd|fr)$/i.test(v ?? "") ? "RWD" : /^(awd|4wd)$/i.test(v ?? "") ? "4WD" : "");
/** What's already known goes in the form, so only the rest is typed. The car's year isn't the version's first year, so that stays empty. */
export const startOf = (car: FleetCar) => ({ engine: car.engine ?? "", gearbox: boxOf(car.gearbox), drive: driveOf(car.drive), trim: car.trim ?? "" });

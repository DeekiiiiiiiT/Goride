/** Roam Plug cars waiting for an answer (docs/plans/plug-vehicle-verify.md §7): what the server sends, and the small rules the screen uses. */
import { API_ENDPOINTS } from "../../../../services/apiConfig";
import { publicAnonKey } from "../../../../utils/supabase/info";

export type WaitingCar = {
  job: string; make: string; model: string; starts_with: string; cc: number | null; fuel: string | null; from_year: number | null; to_year: number | null; waiting: number; not_ours: number;
  label_code: string | null; label_engine: string | null; label_gearbox: string | null; label_colour: string | null; label_trim: string | null; has_photo: boolean; vin: boolean;
};
export type CarChoice = {
  id: string; make: string; model: string; chassis_code: string | null; engine_code: string | null; cc: number | null; fuel: string | null; transmission: string | null; drivetrain: string | null; body: string | null;
  from_year: number | null; to_year: number | null; trim_name: string | null; same_start: boolean; said_not: boolean; code_status: "confirmed" | "needs_check" | null;
};
export type Answer = { ready?: number; left?: number; checking?: boolean; code?: string; asked?: number };
/** Why the server said no, so the screen can tell "already answered" from a mistake to fix. */
export class Refused extends Error { constructor(message: string, readonly status: number, readonly code?: string) { super(message); } }

/** Roam Plug's and Fleet's waiting cars are asked for the same way, from two addresses. */
export const postTo = (where: "plug-waiting" | "fleet-waiting") => async function call<T>(token: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey, ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
  let res: Response;
  try { res = await fetch(`${API_ENDPOINTS.catalog}/make-server-37f42386/admin/${where}${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw new Refused("No connection. Nothing was saved. Try again.", 0); }
  const said = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new Refused(res.status === 403 ? "Your role can't answer this." : said.error || "That didn't work. Try again.", res.status, said.code);
  return said as T;
};
const call = postTo("plug-waiting");
export const waitingApi = {
  list: (token: string) => call<{ items: WaitingCar[] }>(token, "").then((d) => d.items),
  one: (token: string, job: string, find = "") => call<{ car: WaitingCar; choices: CarChoice[] }>(token, `/${job}${find ? `?find=${encodeURIComponent(find)}` : ""}`),
  photo: (token: string, job: string) => call<{ url: string | null }>(token, `/${job}/photo`).then((d) => d.url),
  thisCar: (token: string, job: string, body: { catalogId: string; checkedAgainst?: string; source?: string }) => call<Answer>(token, `/${job}/this-car`, body),
  newVersion: (token: string, job: string, body: Record<string, unknown>) => call<Answer>(token, `/${job}/new-version`, body),
  clearer: (token: string, job: string) => call<Answer>(token, `/${job}/clearer-photo`, {}),
  again: (token: string, job: string) => call<Answer>(token, `/${job}/check-again`, {}),
  turnDown: (token: string, code: string) => call<{ checked: number }>(token, `/codes/${code}/turn-down`, {}),
};

const flat = (v: string | null | undefined) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Papers print in capitals: TOYOTA is Toyota, but BMW, CR-V and NV200 stay as they are. */
export const spoken = (v: string) => v.replace(/[A-Za-z0-9]+/g, (w) => (w.length <= 3 || /\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()));
/** The make and model, spelled the way the catalogue does. */
export function nameOf(car: Pick<WaitingCar, "make" | "model">, choices: Array<Pick<CarChoice, "make" | "model">>): { make: string; model: string } {
  const make = choices.find((c) => flat(c.make) === flat(car.make))?.make ?? spoken(car.make);
  return { make, model: choices.find((c) => flat(c.model) === flat(car.model))?.model ?? spoken(car.model) };
}
export const choiceName = (c: Pick<CarChoice, "make" | "model" | "trim_name">) => [c.make, c.model, c.trim_name].filter(Boolean).join(" ");
export const yearsOf = (from: number | null, to: number | null) => (from == null ? "" : to == null ? `${from} on` : from === to ? String(from) : `${from} to ${to}`);
export const carsWord = (n: number) => `${n} ${n === 1 ? "car" : "cars"}`;

export type Check = { word: string; ok: boolean };
/** What agrees with this car and what doesn't. A detail either side doesn't have is left out. */
export function checksOf(car: WaitingCar, c: CarChoice): Check[] {
  const out: Check[] = []; const add = (known: boolean, ok: boolean, word: string, not: string) => { if (known) out.push({ word: ok ? word : not, ok }); };
  const a = flat(car.label_engine), b = flat(c.engine_code), fuel = (v: string | null) => (/hybrid/i.test(v ?? "") ? "hybrid" : /diesel/i.test(v ?? "") ? "diesel" : /electric/i.test(v ?? "") ? "electric" : /petrol|gas/i.test(v ?? "") ? "petrol" : "");
  add(Boolean(a && b), a.includes(b) || b.includes(a), "Engine", "Different engine");
  add(Boolean(car.cc && c.cc), Math.abs(Number(car.cc) - Number(c.cc)) <= 60, "Size", "Different size");
  add(Boolean(fuel(car.fuel) && fuel(c.fuel)), fuel(car.fuel) === fuel(c.fuel), "Fuel", "Different fuel");
  if (c.same_start) out.push({ word: "Frame", ok: true });
  if (c.said_not) out.push({ word: "They said it isn't this", ok: false });
  return out.sort((x, y) => Number(x.ok) - Number(y.ok));
}
/** What was read, one line each. Colour and trim are one person's own car, so not when several are waiting. */
export function factsOf(car: WaitingCar, name: { make: string; model: string }): Array<{ word: string; value: string; first?: boolean }> {
  const rows = car.label_code
    ? [["Code", car.label_code, true], ["Frame", car.starts_with, false], ["Engine", car.label_engine, true], ["Size", car.cc ? `${car.cc} cc` : "", true], ["Gearbox", car.label_gearbox, true], ...(car.waiting === 1 ? [["Colour", car.label_colour, false], ["Trim", car.label_trim, false]] : [])]
    : [["Car", `${name.make} ${name.model}`, true], [car.vin ? "VIN starts with" : "Frame", car.starts_with, true], ["Size", car.cc ? `${car.cc} cc` : "", true], ["Fuel", car.fuel ? spoken(car.fuel) : "", true], ["Year", yearsOf(car.from_year, car.to_year), true]];
  return (rows as Array<[string, string | null, boolean]>).filter(([, v]) => v).map(([word, value, first]) => ({ word, value: value!, first }));
}
export function answerWords(a: Answer): string {
  const ready = a.ready ?? 0, left = a.left ?? 0;
  if (a.checking) return "Code saved to be checked. Nobody's car changed.";
  return `${carsWord(ready)} ${ready === 1 ? "is" : "are"} ready${left ? `. ${left} still waiting` : ""}`;
}

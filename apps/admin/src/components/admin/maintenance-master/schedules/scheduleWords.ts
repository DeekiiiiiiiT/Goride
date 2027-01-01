/** Service schedules: every word, number and picture name the screens share. No screen works these out for itself. */
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import type { CarScheduleItem, MaintenanceRule, ModelCard, SchedulePart } from "../maintenanceMasterApi";
import { fuelWord, gearboxWord } from "../MmCarPicker";

export type CatalogCar = VehicleCatalogRecord & {
  catalog_trim?: string | null;
  trim_series?: string | null;
  engine_type?: string | null;
  transmission?: string | null;
  body_type?: string | null;
  drivetrain?: string | null;
  engine_displacement_l?: number | null;
  status?: string | null;
};

type Num = number | null | undefined;

export const kmText = (km: number) => `${Math.round(km).toLocaleString("en-US")} km`;
export const monthsText = (months: number) => `${months} ${Number(months) === 1 ? "month" : "months"}`;

/** "15,000 km or 12 months". Empty when neither is set, so nothing ever shows a dash. */
export const every = (km: Num, months: Num, kmMax?: Num, monthsMax?: Num) =>
  [km != null ? (kmMax != null ? `${Math.round(km).toLocaleString("en-US")} to ${kmText(kmMax)}` : kmText(km)) : "",
    months != null ? (monthsMax != null ? `${months} to ${monthsText(monthsMax)}` : monthsText(months)) : ""].filter(Boolean).join(" or ");
/** Both ends of a schedule's own figure. */
export const ruleEvery = (r: Record<string, unknown>, hard = false) => {
  const n = (key: string) => r[hard ? `severe_${key}` : key] as Num;
  return every(n("interval_km"), n("interval_months"), n("interval_km_max"), n("interval_months_max"));
};

export const SOURCE_WORD: Record<string, string> = { maker_manual: "Car maker", part_maker: "Part maker", roam_policy: "Roam" };
export const SOURCE_ICON: Record<string, string> = { maker_manual: "green-book", part_maker: "package", roam_policy: "shield" };
export const SURE_WORD: Record<string, string> = { confirmed: "Checked", likely: "Likely", uncertain: "Not sure" };
export const STATUS_WORD: Record<string, string> = { active: "Live", needs_checking: "Needs checking", draft: "Draft", retired: "Retired" };
/** Same ending for every chip colour: green, plain, amber. */
export const sureChip = (c: string | null | undefined) => (c === "confirmed" ? " pm-chip-used" : c === "likely" ? "" : " pm-chip-wait");
export const statusChip = (s: string | null | undefined) => (s === "active" ? " pm-chip-used" : s === "needs_checking" ? " pm-chip-wait" : "");

/** The catalogue mixes "Spark Plugs" and "Engine oil": one style, and short names like ABS stay as they are. */
export function partName(name: string | null | undefined): string {
  const words = String(name ?? "").trim().split(/\s+/);
  return words.map((w, i) => (i === 0 || /[A-Z0-9].*[A-Z0-9]/.test(w) ? w : w.toLowerCase())).join(" ") || "Part";
}

export function driveWord(drivetrain: string | null | undefined): string {
  const d = String(drivetrain ?? "").toUpperCase();
  if (/\b(4WD|4X4)\b/.test(d)) return "4WD";
  if (/\bAWD\b/.test(d)) return "AWD";
  if (/\b(2WD|FWD|RWD|FF|FR|MR|RR)\b/.test(d)) return "2WD";
  return "";
}

export function yearsWords(from: Num, to: Num): string {
  if (from && to) return from === to ? String(from) : `${from}–${to}`;
  if (from) return `${from} and newer`;
  if (to) return `Up to ${to}`;
  return "";
}

/** "Toyota Roomy · 4WD": the drive only when another model on screen has the same name. */
export function modelTitle(card: ModelCard, all: ModelCard[]): string {
  const same = all.filter((m) => m.name === card.name).map((m) => driveWord(m.drivetrain));
  const drive = driveWord(card.drivetrain);
  return drive && new Set(same).size > 1 ? `${card.name} · ${drive}` : card.name;
}

const ONLY_FOR: Record<string, string> = {
  "except turbo": "Without turbo",
  turbo: "Turbo",
  "manual transmission": "Manual gearbox",
  llc: "Long life coolant",
  cvt: "CVT",
  "platinum plug": "Platinum plugs",
  "iridium plug": "Iridium plugs",
};
/** An oil monitor car's book prints only a time: the change is also due the moment the car asks for it. */
const oilMonitorWord = (w: string) =>
  !/oil monitor/i.test(w) ? null : /\b(not|non|without|except|no)\b/i.test(w) ? "Cars without an oil monitor" : "Cars with an oil monitor, also due when it says so";
/** What a schedule says it is for: "CVT, except turbo" → "CVT · Without turbo". */
export function onlyForWords(text: string | null | undefined): string {
  return String(text ?? "").split(",").map((w) => w.trim()).filter(Boolean).map((w) => ONLY_FOR[w.toLowerCase()] ?? oilMonitorWord(w) ?? w.charAt(0).toUpperCase() + w.slice(1)).join(" · ");
}

const TURBO = /turbo/i;
/** "4WD · 1.0 petrol turbo · Automatic · Custom G" */
export function versionWords(car: CatalogCar): string {
  const engine = [car.engine_displacement_l ? Number(car.engine_displacement_l).toFixed(1) : "", fuelWord(car.engine_type), TURBO.test(String(car.engine_type ?? "")) ? "turbo" : ""].filter(Boolean).join(" ");
  const box = gearboxWord(car.transmission);
  const trim = String(car.catalog_trim ?? car.trim_series ?? "").trim();
  return [driveWord(car.drivetrain), engine, box ? box.charAt(0).toUpperCase() + box.slice(1) : "", trim].filter(Boolean).join(" · ") || "Standard";
}

export const carYears = (car: CatalogCar) => yearsWords(car.production_start_year, car.production_end_year) || "Years not known";
export const carName = (car: { make?: string | null; model?: string | null }) => [car.make, car.model].filter(Boolean).join(" ") || "Car";
export const carLine = (car: CatalogCar) => `${carYears(car)} · ${versionWords(car)}`;
export const inUse = (car: CatalogCar) => Boolean(car.make && car.model && car.status !== "retired" && car.status !== "merged");

/** Versions of one model and years; two that read the same get their body and start month too. */
export function versionChoices(cars: CatalogCar[]): Array<{ car: CatalogCar; label: string }> {
  const month = (m: unknown) => (m ? new Date(2020, Number(m) - 1, 1).toLocaleDateString("en-GB", { month: "short" }) : "");
  const steps = [
    (c: CatalogCar) => versionWords(c),
    (c: CatalogCar) => [versionWords(c), c.body_type].filter(Boolean).join(" · "),
    (c: CatalogCar) => {
      const r = c as CatalogCar & { production_start_month?: number | null };
      return [versionWords(c), c.body_type, r.production_start_month ? `from ${month(r.production_start_month)} ${c.production_start_year ?? ""}`.trim() : ""].filter(Boolean).join(" · ");
    },
  ];
  let rows = cars.map((car) => ({ car, label: steps[0](car) }));
  for (const step of steps.slice(1)) {
    const count = new Map<string, number>();
    for (const r of rows) count.set(r.label, (count.get(r.label) ?? 0) + 1);
    rows = rows.map((r) => ((count.get(r.label) ?? 0) > 1 ? { car: r.car, label: step(r.car) } : r));
  }
  const seen = new Set<string>();
  // Still word for word the same: to the reader it is one version, so it is listed once.
  return rows.filter((r) => (seen.has(r.label) ? false : Boolean(seen.add(r.label)))).sort((a, b) => a.label.localeCompare(b.label));
}

/** Words match the make, model or version; a year matches any car built that year. */
export function findCars(cars: CatalogCar[], text: string, most = 8): { hits: CatalogCar[]; total: number } {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { hits: [], total: 0 };
  const seen = new Set<string>();
  const hits = cars.filter((c) => {
    if (!inUse(c)) return false;
    const hay = `${c.make} ${c.model} ${versionWords(c)} ${c.body_type ?? ""}`.toLowerCase();
    const fits = words.every((w) => {
      if (/^(19|20)\d\d$/.test(w)) {
        const y = Number(w), from = c.production_start_year, to = c.production_end_year;
        return from != null && y >= from && (to == null || y <= to);
      }
      return hay.includes(w);
    });
    if (!fits) return false;
    const key = `${carName(c)}|${carLine(c)}`;
    return seen.has(key) ? false : Boolean(seen.add(key));
  });
  const starts = (c: CatalogCar) => (String(c.model).toLowerCase().startsWith(words[0]) || String(c.make).toLowerCase().startsWith(words[0]) ? 0 : 1);
  hits.sort((a, b) => starts(a) - starts(b) || (b.production_start_year ?? 0) - (a.production_start_year ?? 0) || carName(a).localeCompare(carName(b)));
  return { hits: hits.slice(0, most), total: hits.length };
}

/** One colour picture per kind of car. */
export function bodyIcon(body: string | null | undefined): { name: string; colour: string } {
  const b = String(body ?? "").toLowerCase();
  if (/pick|truck|chassis|tractor/.test(b)) return { name: "pickup-truck", colour: "#dbe6ff" };
  if (/\bbus\b/.test(b)) return { name: "bus", colour: "#dbe6ff" };
  if (/van|mpv/.test(b)) return { name: "minibus", colour: "#dbe6ff" };
  if (/suv|crossover/.test(b)) return { name: "sport-utility-vehicle", colour: "#dbe6ff" };
  return { name: "automobile", colour: "#dbe6ff" };
}

export const AREA_COLOUR: Record<string, string> = {
  sys_engine: "#ffe6cc", sys_hybrid: "#d5e8d4", sys_filters: "#fff2cc", sys_tires: "#d5e8d4", sys_brakes: "#f8cecc", sys_fluids: "#dbe6ff",
  sys_lighting: "#cdeef0", sys_suspension: "#dbe6ff", sys_hvac: "#cdeef0", sys_electrical: "#fff2cc", sys_exhaust: "#e6e9ef", sys_belts: "#ffe6cc", sys_transmission: "#e1d5e7", sys_shop_fees: "#e6e9ef",
};
export const areaColour = (code: string | null | undefined) => AREA_COLOUR[code ?? ""] ?? "#dbe6ff";

const DRAWN = new Set("oil oil_filter air_filter cabin_filter fuel_filter spark_plugs timing_belt belt brakes brake_fluid brake_hose coolant_part coolant_flush fluids transmission differential_oil transfer_oil suspension tires rotate_tires tire_pressure lights wipers".split(" "));
/** A part's own picture, else its area's. */
export function partPicture(code: string | null | undefined, area: string | null | undefined): string | null {
  if (code && DRAWN.has(code)) return code;
  return area && AREA_COLOUR[area] ? area : null;
}

export type Numbers = { km: number | null; months: number | null; text: string; hardOnly: boolean };
/** The numbers a row shows. A book that gives only a hard use number says so, and shows that number. */
export function numbersOf(item: CarScheduleItem, hard: boolean): Numbers {
  const useHard = hard || item.hard_use === "only";
  const km = useHard ? item.hard_km : item.interval_km;
  const months = useHard ? item.hard_months : item.interval_months;
  return { km, months, text: every(km, months, useHard ? item.hard_km_max : item.interval_km_max, useHard ? item.hard_months_max : item.interval_months_max), hardOnly: item.hard_use === "only" };
}

export function soonerWords(item: CarScheduleItem): string {
  if (item.hard_use !== "sooner") return "";
  if (item.interval_km && item.hard_km && item.hard_km * 2 === item.interval_km) return "Half the distance";
  if (item.interval_km && item.hard_km && item.hard_km < item.interval_km) return "Sooner";
  if (item.interval_months && item.hard_months && item.hard_months * 2 === item.interval_months) return "Half the time";
  return "Sooner";
}

export const SET_FOR: Record<string, string> = { global: "Every car", platform: "This model", platform_family: "This model", engine_family: "This engine", variant: "This version" };

export type Stop = { km: number; items: CarScheduleItem[] };
/** The road: each part once, at its first distance; parts with months only sit apart. */
export function roadStops(items: CarScheduleItem[], hard: boolean): { stops: Stop[]; byTime: CarScheduleItem[] } {
  const at = new Map<number, CarScheduleItem[]>();
  const byTime: CarScheduleItem[] = [];
  for (const item of items) {
    const n = numbersOf(item, hard);
    if (n.km == null) byTime.push(item);
    else at.set(n.km, [...(at.get(n.km) ?? []), item]);
  }
  return { stops: [...at.entries()].sort((a, b) => a[0] - b[0]).map(([km, list]) => ({ km, items: list })), byTime };
}

export function byArea<T extends { area_id: string | null; area_name: string | null; area_code: string | null }>(rows: T[]) {
  const out = new Map<string, { id: string; name: string; code: string | null; rows: T[] }>();
  for (const r of rows) {
    const id = r.area_id ?? "other";
    const g = out.get(id) ?? { id, name: r.area_name ?? "Other", code: r.area_code, rows: [] };
    g.rows.push(r);
    out.set(id, g);
  }
  return [...out.values()];
}

export type PartFilters = { group: string; area: string; q: string; src: string; who: string; sure: string; status: string };
/** The list a set of filters opens. Counts on cards, chips and the filter button all come from here. */
export function filterParts(parts: SchedulePart[], f: PartFilters, rules: MaintenanceRule[]): SchedulePart[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const sources = f.src.split(",").filter(Boolean);
  const other = f.status && f.status !== "active" ? new Set(rules.filter((r) => r.status === f.status).map((r) => String(r.component_id))) : null;
  return parts.filter((p) => {
    // Draft and needs-checking schedules can sit on a part with nothing live, so they are looked for in every group.
    if (other ? !other.has(p.id) : p.group !== f.group) return false;
    if (f.area && p.area_id !== f.area) return false;
    if (words.length && !words.every((w) => `${p.name} ${p.area_name ?? ""}`.toLowerCase().includes(w))) return false;
    if (sources.length && !sources.some((s) => p.sources.includes(s))) return false;
    if (f.who === "every" && !p.everyone) return false;
    if (f.who === "own" && !p.own_rules) return false;
    if (f.sure && !p.confidences.includes(f.sure)) return false;
    return true;
  });
}

/** The strongest source and sureness behind a part, for its one row. */
export const bestOf = (have: string[], order: string[]) => order.find((o) => have.includes(o)) ?? null;

export function ruleHard(r: MaintenanceRule): string {
  if (r.severe_same_as_normal) return "Same as normal";
  return ruleEvery(r, true);
}
/** What a schedule row says: the normal number, or its hard use number when the book gives only that. */
export const ruleText = (r: MaintenanceRule) => ruleEvery(r) || ruleEvery(r, true);
export const ruleHardOnly = (r: MaintenanceRule) => r.interval_km == null && r.interval_months == null && (r.severe_interval_km != null || r.severe_interval_months != null);

export const rung = (r: { template_scope?: unknown }) => { const s = String(r.template_scope ?? "global"); return s === "platform_family" ? "platform" : s; };

export type OwnRow = { key: string; title: string; years: string; icon: { name: string; colour: string }; card: ModelCard | null; lines: Array<{ label: string; text: string; rules: MaintenanceRule[] }>; rules: MaintenanceRule[] };
/** Models, engines and versions with their own number, one row each. Books that agree share a line. */
export function ownRows(rules: MaintenanceRule[], cars: CatalogCar[]): OwnRow[] {
  const cards = [...new Map(rules.filter((r) => r.model_card).map((r) => [String(r.platform_id), r.model_card!])).values()];
  const rows = new Map<string, OwnRow>();
  for (const r of rules) {
    const s = rung(r);
    if (s === "global") continue;
    const key = s === "platform" ? `m${r.platform_id}` : s === "engine_family" ? `e${r.engine_family_id}` : `v${r.vehicle_catalog_id}`;
    const row = rows.get(key) ?? { key, ...whoOf(r, cards, cars), card: r.model_card ?? null, lines: [], rules: [] };
    const label = onlyForWords(r.applies_to as string | null);
    const text = ruleText(r);
    const line = row.lines.find((l) => l.label === label && l.text === text && l.rules[0].status === r.status);
    if (line) line.rules.push(r);
    else row.lines.push({ label, text, rules: [r] });
    row.rules.push(r);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/** Who a schedule is for, in plain words. */
export function whoOf(r: MaintenanceRule, cards: ModelCard[], cars: CatalogCar[]): { title: string; years: string; icon: { name: string; colour: string } } {
  const s = rung(r);
  if (s === "platform" && r.model_card) {
    const c = r.model_card;
    return { title: modelTitle(c, cards), years: yearsWords((r.year_from as Num) ?? c.year_from, (r.year_to as Num) ?? c.year_to), icon: bodyIcon(c.body_type) };
  }
  if (s === "engine_family") return { title: r.engine_name ?? "One engine", years: yearsWords(r.year_from as Num, r.year_to as Num), icon: { name: "nut-and-bolt", colour: "#e1d5e7" } };
  if (s === "variant") {
    const car = cars.find((c) => c.id === r.vehicle_catalog_id);
    return car ? { title: carName(car), years: carLine(car), icon: bodyIcon(car.body_type) } : { title: "One version", years: "", icon: bodyIcon(null) };
  }
  return { title: "Every car", years: yearsWords(r.year_from as Num, r.year_to as Num), icon: { name: "globe-showing-americas", colour: "#dbe6ff" } };
}

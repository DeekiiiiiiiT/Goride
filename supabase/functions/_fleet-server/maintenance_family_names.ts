/**
 * Model families in plain words (maintenance rebuild step 4 / 6): "Toyota Roomy 2016–2020", plus the other
 * names the same car is sold under. Shared by the schedule drawer lookup and the Manuals list.
 */
import { carsForBooks } from "./cars_for_books.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}

/** The model family of a platform: its parent when it has one, otherwise itself. */
export function familyIdOf(platform: { id: string; parent_id: string | null }): string {
  return platform.parent_id ?? platform.id;
}

function yearsText(from: number | null, to: number | null): string {
  if (from && to) return from === to ? String(from) : `${from}–${to}`;
  if (from) return `${from}–`;
  return "";
}

/** One build period of the family's main car, with months when the catalogue has them. */
export type BuildPeriod = { from_year: number | null; from_month: number | null; to_year: number | null; to_month: number | null };

export type FamilyName = {
  name: string;
  also: string[];
  cars: number;
  /** The family's main car, word for word from the catalogue ("Toyota", "Roomy"). */
  make: string | null;
  model: string | null;
  /** The most common drivetrain of the main car ("2WD"), or null. */
  drivetrain: string | null;
  /** Every distinct build period of the main car, oldest first (Nov 2016 – Aug 2020, Sep 2020 – now). */
  periods: BuildPeriod[];
  /** The newest catalogue car of the main name, and its body: what "open this model" opens. */
  car_id: string | null;
  body_type: string | null;
};

/**
 * Plain names for one or more model families: "Toyota Roomy 2016–2020", plus the other names the same car is
 * sold under. Read from the catalogue rows of the family platform and of every platform under it.
 */
export async function familyNames(
  supabase: SupabaseClient,
  familyIds: string[],
): Promise<Map<string, FamilyName>> {
  const out = new Map<string, FamilyName>();
  const ids = [...new Set(familyIds.filter(isUuid))];
  if (!ids.length) return out;

  const { data: children, error: childError } = await supabase
    .from("vehicle_platform")
    .select("id, parent_id")
    .in("parent_id", ids);
  if (childError) throw childError;
  const familyOfPlatform = new Map<string, string>();
  for (const id of ids) familyOfPlatform.set(id, id);
  for (const child of (children ?? []) as Array<{ id: string; parent_id: string }>) {
    familyOfPlatform.set(String(child.id), String(child.parent_id));
  }

  const { data: cars, error: carError } = await carsForBooks(supabase, "id, body_type, status, status_reason, platform_id, make, model, drivetrain, production_start_year, production_end_year, production_start_month, production_end_month")
    .in("platform_id", [...familyOfPlatform.keys()])
    .limit(5000);
  if (carError) throw carError;

  const newest = new Map<string, { car_id: string; body_type: string | null; since: number }>();
  const groups = new Map<string, Map<string, { from: number | null; to: number | null; n: number }>>();
  // Per family and car name: the build periods (with months) and the drivetrains seen.
  const detail = new Map<string, Map<string, { make: string; model: string; periods: Map<string, BuildPeriod>; drive: Map<string, number> }>>();
  const num = (v: unknown) => (v == null ? null : Number(v));
  for (const car of (cars ?? []) as Array<Record<string, unknown>>) {
    const family = familyOfPlatform.get(String(car.platform_id));
    if (!family) continue;
    const key = `${String(car.make ?? "").trim()} ${String(car.model ?? "").trim()}`.trim();
    if (!key) continue;
    const byName = groups.get(family) ?? new Map();
    const cur = byName.get(key) ?? { from: null, to: null, n: 0 };
    const y0 = car.production_start_year == null ? null : Number(car.production_start_year);
    const y1 = car.production_end_year == null ? null : Number(car.production_end_year);
    if (y0 && (cur.from == null || y0 < cur.from)) cur.from = y0;
    if (y1 && (cur.to == null || y1 > cur.to)) cur.to = y1;
    cur.n += 1;
    byName.set(key, cur);
    groups.set(family, byName);

    const byCar = detail.get(family) ?? new Map();
    const d = byCar.get(key) ?? { make: String(car.make ?? "").trim(), model: String(car.model ?? "").trim(), periods: new Map(), drive: new Map() };
    const period: BuildPeriod = {
      from_year: y0,
      from_month: num(car.production_start_month),
      to_year: y1,
      to_month: num(car.production_end_month),
    };
    d.periods.set(`${period.from_year}-${period.from_month}-${period.to_year}-${period.to_month}`, period);
    const since = car.status === "retired" || car.status === "merged" ? -1 : (y0 ?? 0) * 12 + (period.from_month ?? 1);
    const top = newest.get(`${family}|${key}`);
    if (!top || since > top.since || (since === top.since && String(car.id) < top.car_id)) {
      newest.set(`${family}|${key}`, { car_id: String(car.id), body_type: car.body_type ? String(car.body_type) : null, since });
    }
    const drive = String(car.drivetrain ?? "").trim();
    if (drive) d.drive.set(drive, (d.drive.get(drive) ?? 0) + 1);
    byCar.set(key, d);
    detail.set(family, byCar);
  }

  for (const [family, byName] of groups) {
    const ranked = [...byName.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
    const [first, ...rest] = ranked;
    const years = yearsText(first[1].from, first[1].to);
    const main = detail.get(family)?.get(first[0]);
    const periods = [...(main?.periods.values() ?? [])].sort(
      (a, b) => (a.from_year ?? 0) * 12 + (a.from_month ?? 1) - ((b.from_year ?? 0) * 12 + (b.from_month ?? 1)),
    );
    const drive = [...(main?.drive.entries() ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    out.set(family, {
      name: years ? `${first[0]} ${years}` : first[0],
      also: rest.map(([n]) => n),
      cars: ranked.reduce((sum, [, v]) => sum + v.n, 0),
      make: main?.make || null,
      model: main?.model || null,
      drivetrain: drive,
      periods,
      car_id: newest.get(`${family}|${first[0]}`)?.car_id ?? null,
      body_type: newest.get(`${family}|${first[0]}`)?.body_type ?? null,
    });
  }
  return out;
}

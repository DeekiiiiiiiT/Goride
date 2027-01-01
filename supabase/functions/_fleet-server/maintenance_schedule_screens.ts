/**
 * Service schedules screens (Dominion): the shapes the car page, its export and the Review page share.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type FamilyName, familyNames } from "./maintenance_family_names.ts";

/** A model as the screens show it: "Toyota Roomy", "4WD", 2020 to now, and the names it is also sold under. */
export type ModelCard = {
  make: string | null;
  model: string | null;
  name: string;
  drivetrain: string | null;
  year_from: number | null;
  year_to: number | null;
  also: string[];
  car_id: string | null;
  body_type: string | null;
};

export function modelCard(n: FamilyName | undefined): ModelCard {
  const from = (n?.periods ?? []).map((p) => p.from_year).filter((y): y is number => y != null);
  const open = !n?.periods.length || n.periods.some((p) => p.to_year == null);
  return {
    make: n?.make ?? null,
    model: n?.model ?? null,
    name: [n?.make, n?.model].filter(Boolean).join(" ") || "A model",
    drivetrain: n?.drivetrain ?? null,
    year_from: from.length ? Math.min(...from) : null,
    year_to: open ? null : Math.max(...n!.periods.map((p) => p.to_year as number)),
    also: n?.also ?? [],
    car_id: n?.car_id ?? null,
    body_type: n?.body_type ?? null,
  };
}

/** "1.0 L petrol engine", never an engine code. */
export function engineWords(cc: number | null | undefined, fuel: string | null | undefined): string {
  const words = [cc ? `${(Number(cc) / 1000).toFixed(1)} L` : "", String(fuel ?? "").toLowerCase()].filter(Boolean).join(" ");
  return words ? `${words} engine` : "One engine";
}

/** Adds the plain names a schedule row needs on screen: its model, its engine, and the book it comes from. */
export async function describeRules(supabase: SupabaseClient, rules: Array<Record<string, unknown>>) {
  const ids = (key: string) => [...new Set(rules.map((r) => r[key]).filter(Boolean).map(String))];
  const engineIds = ids("engine_family_id");
  const manualIds = ids("manual_id");
  const none = Promise.resolve({ data: [] as unknown[], error: null });
  const [names, engines, manuals] = await Promise.all([
    familyNames(supabase, ids("platform_id")),
    engineIds.length ? supabase.from("engine_family").select("id, displacement_cc, fuel_type").in("id", engineIds) : none,
    manualIds.length ? supabase.from("maintenance_manual").select("id, title, market, page_offset").in("id", manualIds) : none,
  ]);
  if (engines.error) throw engines.error;
  if (manuals.error) throw manuals.error;
  const engine = new Map((engines.data as Array<{ id: string; displacement_cc: number | null; fuel_type: string | null }>).map((e) => [e.id, engineWords(e.displacement_cc, e.fuel_type)]));
  const book = new Map((manuals.data as Array<{ id: string; title: string; market: string; page_offset: number | null }>).map((m) => [m.id, m]));
  return rules.map((r) => {
    const m = book.get(String(r.manual_id ?? ""));
    const page = r.evidence_page == null ? null : Number(r.evidence_page);
    return {
      ...r,
      model_card: r.platform_id ? modelCard(names.get(String(r.platform_id))) : null,
      engine_name: r.engine_family_id ? (engine.get(String(r.engine_family_id)) ?? "One engine") : null,
      manual_title: m?.title ?? null,
      manual_market: m?.market ?? null,
      printed_page: page == null ? null : page - Number(m?.page_offset ?? 0),
    };
  });
}

/** One row of the database function mm_car_schedule. */
export type CarScheduleRow = {
  component_id: string;
  component_name: string;
  component_code: string | null;
  area_id: string | null;
  area_name: string | null;
  area_code: string | null;
  rule_id: string | null;
  template_scope: string | null;
  status: string | null;
  interval_km: number | null;
  interval_months: number | null;
  hard_km: number | null;
  hard_months: number | null;
  /** The later end when the book prints a range; the plain field is the earlier one, when it falls due. */
  interval_km_max?: number | null;
  interval_months_max?: number | null;
  hard_km_max?: number | null;
  hard_months_max?: number | null;
  interval_is_guide?: boolean;
  /** sooner = its own hard use numbers · same = the normal ones · only = the book gives a hard use number only. */
  hard_use: "sooner" | "same" | "only" | null;
  source_type: string | null;
  confidence: string | null;
  evidence_url: string | null;
  manual_id: string | null;
  manual_title: string | null;
  evidence_page: number | null;
  printed_page: number | null;
  only_for: string | null;
  everyone_km: number | null;
  everyone_months: number | null;
  not_on_car_reason: string | null;
};

export function splitCarSchedule(rows: CarScheduleRow[]) {
  return {
    items: rows.filter((r) => r.rule_id && !r.not_on_car_reason),
    not_on_car: rows
      .filter((r) => r.not_on_car_reason)
      .map((r) => ({ component_id: r.component_id, component_name: r.component_name, component_code: r.component_code, reason: r.not_on_car_reason })),
  };
}

const SET_FOR: Record<string, string> = { global: "Every car", platform: "This model", engine_family: "This engine", variant: "This version" };
const SOURCE: Record<string, string> = { maker_manual: "Car maker", part_maker: "Part maker", roam_policy: "Roam" };
const SURE: Record<string, string> = { confirmed: "Checked", likely: "Likely", uncertain: "Not sure" };
const bothEnds = (from: number | null, to: number | null | undefined) => (from != null && to != null ? `${from} to ${to}` : from);

export function carScheduleCsvCells(r: CarScheduleRow, hard: boolean): Array<string | number | null> {
  return [
    r.component_name,
    r.area_name,
    bothEnds(hard ? r.hard_km : r.interval_km, hard ? r.hard_km_max : r.interval_km_max),
    bothEnds(hard ? r.hard_months : r.interval_months, hard ? r.hard_months_max : r.interval_months_max),
    r.only_for,
    SET_FOR[r.template_scope ?? ""] ?? "",
    SOURCE[r.source_type ?? ""] ?? "",
    r.manual_title,
    r.printed_page,
    SURE[r.confidence ?? ""] ?? "",
  ];
}

/** The other one of a pair, or null when the pick is not in the pair at all. */
export function pairLoser(pair: { rule_id_a: string; rule_id_b: string }, pick: string): string | null {
  if (pick === String(pair.rule_id_a)) return String(pair.rule_id_b);
  if (pick === String(pair.rule_id_b)) return String(pair.rule_id_a);
  return null;
}

/**
 * Settles two schedules for the same cars: puts the losers fully away, keeps the winner live, closes the pair,
 * then refreshes the cars of every schedule touched. Stops at the first step that fails, so the pair stays open.
 */
export async function settlePair(
  supabase: SupabaseClient,
  pairId: string,
  opts: { keep: string | null; putAway: string[]; by: string | null },
): Promise<void> {
  const now = new Date().toISOString();
  const away = await supabase
    .from("maintenance_task_templates")
    .update({ status: "retired", archived_at: now, updated_at: now })
    .in("id", opts.putAway);
  if (away.error) throw away.error;
  if (opts.keep) {
    const kept = await supabase
      .from("maintenance_task_templates")
      .update({ status: "active", archived_at: null, updated_at: now })
      .eq("id", opts.keep);
    if (kept.error) throw kept.error;
  }
  for (const id of [...opts.putAway, ...(opts.keep ? [opts.keep] : [])]) {
    const done = await supabase.rpc("recompute_component_schedules_for_rule", { p_rule_id: id });
    if (done.error) throw done.error;
  }
  const closed = await supabase
    .from("maintenance_rule_conflict")
    .update({
      status: "resolved",
      picked_rule_id: opts.keep,
      resolved_at: now,
      resolved_by: opts.by,
      ...(opts.keep ? {} : { resolution_note: "Retire both" }),
    })
    .eq("id", pairId);
  if (closed.error) throw closed.error;
}

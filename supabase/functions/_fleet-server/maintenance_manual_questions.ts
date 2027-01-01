/**
 * What the books on file still need to know: a fact about a car ("Is the 4WD a viscous coupling type?") or a wording
 * nobody has explained. Each is asked once; the answer sorts every line that waits for it (public.mm_waiting_lines,
 * car_fact_set, condition_phrase_set). docs/plans/manual-conditions.md
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assertPlatformStaffResponse, requireAuth } from "./rbac_middleware.ts";
import { assertCatalogGovernResponse, catalogActorId } from "./catalog_access.ts";

type RouteApp = Record<"get" | "post", (path: string, ...handlers: Array<(c: Context, next: () => Promise<void>) => Promise<Response | void>>) => unknown>;

export type WaitingLine = {
  need: string;
  rule_id: string;
  manual_id: string;
  manual_title: string;
  job: string;
  remark: string | null;
  interval_km: number | null;
  interval_months: number | null;
  evidence_page: number | null;
  vehicle_catalog_id: string;
  make: string;
  model: string;
  chassis_code: string | null;
  engine_code: string | null;
  transmission: string | null;
  drivetrain: string | null;
};
export type Kind = { key: string; name: string; question: string; answers: Array<{ value: string; label: string }> };
export type Line = Pick<WaitingLine, "manual_id" | "manual_title" | "job" | "remark" | "interval_km" | "interval_months" | "evidence_page">;
export type CarGroup = { ids: string[]; name: string; detail: string; lines: Line[] };
export type FactQuestion = Kind & { cars: CarGroup[] };

/** One question per fact, one row per kind of car. Cars that read the same on screen are answered together. */
export function factQuestions(waiting: WaitingLine[], kinds: Kind[]): FactQuestion[] {
  const out = new Map<string, { kind: Kind; cars: Map<string, CarGroup> }>();
  for (const w of waiting) {
    const kind = kinds.find((k) => k.key === w.need);
    if (!kind) continue;
    const q = out.get(w.need) ?? { kind, cars: new Map<string, CarGroup>() };
    out.set(w.need, q);
    const detail = [w.chassis_code, w.engine_code, w.transmission, w.drivetrain].filter(Boolean).join(" · ");
    const key = `${w.make}|${w.model}|${detail}`.toLowerCase();
    const car = q.cars.get(key) ?? { ids: [], name: `${w.make} ${w.model}`, detail, lines: [] };
    q.cars.set(key, car);
    if (!car.ids.includes(w.vehicle_catalog_id)) car.ids.push(w.vehicle_catalog_id);
    if (!car.lines.some((l) => l.manual_id === w.manual_id && l.job === w.job && l.remark === w.remark)) {
      const { manual_id, manual_title, job, remark, interval_km, interval_months, evidence_page } = w;
      car.lines.push({ manual_id, manual_title, job, remark, interval_km, interval_months, evidence_page });
    }
  }
  return [...out.values()]
    .map(({ kind, cars }) => ({ ...kind, cars: [...cars.values()].sort((a, b) => a.name.localeCompare(b.name) || a.detail.localeCompare(b.detail)) }))
    .sort((a, b) => b.cars.length - a.cars.length || a.name.localeCompare(b.name));
}

/** A question typed by the owner gets its own key from its words. */
export function factKeyOf(question: string): string {
  return question.normalize("NFKD").toLowerCase().replace(/^(?:does|do|is|are|has|have|was)\b\s*(?:it\b|(?:the|this) car\b)?\s*(?:have\b|has\b)?\s*(?:an?\b|the\b)?\s*/, "")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40).replace(/_+$/, "");
}

function fail(c: Context, what: string, err: unknown): Response {
  const e = (err ?? {}) as { code?: string; message?: string };
  // P0001: said in plain words by the database function itself.
  if (e.code === "P0001") return c.json({ error: e.message }, 400);
  console.error(`[maintenance-manual-questions] ${what} failed`, err);
  return c.json({ error: "That didn't work. Please try again." }, 500);
}

export function registerManualQuestionRoutes(app: RouteApp, supabase: SupabaseClient) {
  app.get("/maintenance-manuals/questions", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      const [waiting, words, kinds] = await Promise.all([
        supabase.rpc("mm_waiting_lines"),
        supabase.rpc("condition_phrases_unknown", { p_limit: 50 }),
        supabase.from("car_fact_kind").select("key, name, question, answers").order("name"),
      ]);
      for (const r of [waiting, words, kinds]) if (r.error) throw r.error;
      const all = (kinds.data ?? []) as Kind[];
      const facts = factQuestions((waiting.data ?? []) as WaitingLine[], all);
      const wordings = ((words.data ?? []) as Array<Record<string, unknown>>).map(({ printed, job, lines, beside, manual_id, manual_title, evidence_page }) => ({ printed, job, lines, beside, manual_id, manual_title, evidence_page }));
      return c.json({ facts, wordings, kinds: all, count: facts.reduce((n, f) => n + f.cars.length, 0) + wordings.length });
    } catch (err) {
      return fail(c, "list", err);
    }
  });

  app.post("/maintenance-manuals/questions/car", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const cars = Array.isArray(body.cars) ? [...new Set(body.cars.map(String))] : [];
    if (!cars.length || cars.length > 500 || cars.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) return c.json({ error: "Choose at least one car." }, 400);
    // An empty answer takes the answer back.
    const { data, error } = await supabase.rpc("car_fact_set", {
      p_cars: cars, p_fact: String(body.fact ?? ""), p_value: body.value == null ? null : String(body.value), p_actor: catalogActorId(c),
    });
    if (error) return fail(c, "car answer", error);
    return c.json({ cars: data });
  });

  app.post("/maintenance-manuals/questions/wording", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const printed = String(body.printed ?? "").trim();
    const about = String(body.about ?? "");
    const answers = Array.isArray(body.answers) ? body.answers.map(String) : [];
    const asked = String(body.new_question ?? "").trim();
    let fact = String(body.fact ?? "");
    let newFact: Record<string, string> | null = null;
    if (asked) {
      fact = factKeyOf(asked);
      if (!/^[a-z][a-z0-9_]+$/.test(fact) || asked.length > 160) return c.json({ error: "Write the question in a few plain words." }, 400);
      const { data, error } = await supabase.from("car_fact_kind").select("key").eq("key", fact).maybeSingle();
      if (error) return fail(c, "question check", error);
      if (data) return c.json({ error: "That question is already in the list. Choose it there." }, 409);
      const words = fact.replace(/_/g, " ");
      newFact = { key: fact, name: words.charAt(0).toUpperCase() + words.slice(1), question: asked.endsWith("?") ? asked : `${asked}?` };
    }
    const { error } = await supabase.rpc("condition_phrase_set", {
      p_printed: printed, p_about: about, p_checks: about === "words" ? [] : [{ fact, is: answers }], p_source: "owner", p_actor: catalogActorId(c), p_new_fact: newFact,
    });
    if (error) return fail(c, "wording", error);
    return c.json({ ok: true });
  });
}

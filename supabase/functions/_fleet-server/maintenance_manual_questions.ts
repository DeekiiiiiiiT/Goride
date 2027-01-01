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

export type CarAnswerRow = {
  vehicle_catalog_id: string;
  fact_key: string;
  value: string;
  car: (Pick<WaitingLine, "make" | "model" | "chassis_code" | "engine_code" | "transmission" | "drivetrain"> & { merged_into_id: string | null }) | null;
};
export type CarAnswer = { fact: string; question: string; ids: string[]; name: string; detail: string; value: string; label: string };
export type WordingRow = { key: string; printed: string; about: string; checks: Array<{ fact: string; is?: string[]; starts?: string[] }>; source: string };
export type WordingAnswer = { key: string; printed: string; meaning: string; by_roam: boolean };

/** The answers already given about cars, one row per kind of car, the newest first. */
export function carAnswers(rows: CarAnswerRow[], kinds: Kind[]): CarAnswer[] {
  const out = new Map<string, CarAnswer>();
  for (const r of rows) {
    const kind = kinds.find((k) => k.key === r.fact_key);
    // A copy joined into another car: the kept car carries the answer.
    if (!kind || !r.car || r.car.merged_into_id) continue;
    const name = `${r.car.make} ${r.car.model}`;
    const detail = [r.car.chassis_code, r.car.engine_code, r.car.transmission, r.car.drivetrain].filter(Boolean).join(" · ");
    const key = `${r.fact_key}|${r.value}|${name}|${detail}`.toLowerCase();
    const label = kind.answers.length ? kind.answers.find((a) => a.value === r.value)?.label ?? r.value : r.value.toUpperCase();
    const row = out.get(key) ?? { fact: kind.key, question: kind.question, ids: [], name, detail, value: r.value, label };
    out.set(key, row);
    row.ids.push(r.vehicle_catalog_id);
  }
  return [...out.values()];
}

/** What an explained wording means, in the words of the list it was chosen from. */
export function wordingAnswers(rows: WordingRow[], kinds: Kind[]): WordingAnswer[] {
  return rows.map(({ key, printed, checks, source }) => ({
    key, printed, by_roam: source !== "owner",
    meaning: checks.length === 0 ? "Every car" : checks.map((c) => {
      const kind = kinds.find((k) => k.key === c.fact);
      const said = c.starts ? c.starts.map((x) => x.toUpperCase()) : (c.is ?? []).map((v) => kind?.answers.find((a) => a.value === v)?.label ?? v);
      return `${kind?.name ?? c.fact}: ${said.join(" or ")}`;
    }).join(", "),
  }));
}

/** A question typed by the owner gets its own key from its words. A key starts with a letter: "4 doors" is q_4_doors. */
export function factKeyOf(question: string): string {
  return question.normalize("NFKD").toLowerCase().replace(/^(?:does|do|is|are|has|have|was)\b\s*(?:it\b|(?:the|this) car\b)?\s*(?:have\b|has\b)?\s*(?:an?\b|the\b)?\s*/, "")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(?=[0-9])/, "q_").slice(0, 40).replace(/_+$/, "");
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
      const [waiting, words, kinds, aCar, aWording] = await Promise.all([
        supabase.rpc("mm_waiting_lines"),
        supabase.rpc("condition_phrases_unknown", { p_limit: 50 }),
        supabase.from("car_fact_kind").select("key, name, question, answers").order("name"),
        supabase.from("car_fact").select("id").is("ended_at", null).limit(1),
        supabase.from("condition_phrase").select("key").neq("source", "roam").limit(1),
      ]);
      for (const r of [waiting, words, kinds, aCar, aWording]) if (r.error) throw r.error;
      const all = (kinds.data ?? []) as Kind[];
      const facts = factQuestions((waiting.data ?? []) as WaitingLine[], all);
      const wordings = ((words.data ?? []) as Array<Record<string, unknown>>).map(({ printed, job, lines, beside, manual_id, manual_title, evidence_page }) => ({ printed, job, lines, beside, manual_id, manual_title, evidence_page }));
      return c.json({ facts, wordings, kinds: all, count: facts.reduce((n, f) => n + f.cars.length, 0) + wordings.length,
        answered: (aCar.data ?? []).length + (aWording.data ?? []).length > 0 });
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
      const words = fact.replace(/^q_(?=[0-9])/, "").replace(/_/g, " ");
      newFact = { key: fact, name: words.charAt(0).toUpperCase() + words.slice(1), question: asked.endsWith("?") ? asked : `${asked}?` };
    }
    const { data: key, error } = await supabase.rpc("condition_phrase_set", {
      p_printed: printed, p_about: about, p_checks: about === "words" ? [] : [{ fact, is: answers }], p_source: "owner", p_actor: catalogActorId(c), p_new_fact: newFact,
    });
    if (error) return fail(c, "wording", error);
    return c.json({ key });
  });

  app.get("/maintenance-manuals/questions/answers", requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      // ponytail: the newest 1,000 of each, the most one request returns. Add pages when more are ever given.
      const [cars, words, kinds] = await Promise.all([
        supabase.from("car_fact").select("vehicle_catalog_id, fact_key, value, car:vehicle_catalog(make, model, chassis_code, engine_code, transmission, drivetrain, merged_into_id)")
          .is("ended_at", null).order("created_at", { ascending: false }).order("id").limit(1000),
        supabase.from("condition_phrase").select("key, printed, about, checks, source").neq("source", "roam").order("updated_at", { ascending: false }).order("key").limit(1000),
        supabase.from("car_fact_kind").select("key, name, question, answers").order("name"),
      ]);
      for (const r of [cars, words, kinds]) if (r.error) throw r.error;
      const all = (kinds.data ?? []) as Kind[];
      return c.json({ cars: carAnswers((cars.data ?? []) as unknown as CarAnswerRow[], all), wordings: wordingAnswers((words.data ?? []) as WordingRow[], all) });
    } catch (err) {
      return fail(c, "answers", err);
    }
  });

  // Takes an explanation back, whoever gave it: the wording is asked again.
  app.post("/maintenance-manuals/questions/wording/again", requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const { data, error } = await supabase.rpc("condition_phrase_clear", { p_key: String(body.key ?? ""), p_actor: catalogActorId(c) });
    if (error) return fail(c, "wording taken back", error);
    return c.json({ printed: data });
  });
}

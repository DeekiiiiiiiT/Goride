/**
 * New wording on a service line ("With snow package"): Roam reads what it means once, for every book that prints it.
 *
 * A line whose words nobody has explained reaches no car (private.mm_rule_verdict). Two different readers look at the
 * page that prints it and say what the words are about; only when they agree is the wording explained. What they can't
 * settle in two tries is the owner's question. No wording and no kind of fact needs code: both are rows.
 * docs/plans/manual-conditions.md
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";

export const CONDITION_WORDS_PER_RUN = 20;
export const CONDITION_PAGES_PER_RUN = 2;
export const CONDITION_TRIES = 2;
const MIN_MS = 35_000;

export type FactKind = { key: string; name: string; question: string; answers: Array<{ value: string; label: string }> };
export type Check = { fact: string; is?: string[]; starts?: string[] };
export type Meaning = { about: "car" | "part" | "words"; checks: Check[]; newFact: { key: string; name: string; question: string } | null };
export type UnknownWords = {
  printed: string;
  job: string;
  beside: string[] | null;
  manual_id: string;
  manual_title: string;
  market: string | null;
  file_key: string;
  evidence_page: number | null;
};

export function buildConditionPrompt(words: UnknownWords[], facts: FactKind[]): string {
  return [
    `You explain conditions printed in a car maker's service schedule: "${words[0]?.manual_title ?? ""}" (${words[0]?.market ?? "market unknown"}). The page is attached and may be in Japanese.`,
    "For each condition below say what it is about:",
    '- "car": it says WHICH CARS the line is for (a gearbox, an engine, 4WD, a piece of equipment the car has or lacks).',
    '- "part": it says WHICH KIND OF THE PART the line is for (an iridium plug, a wet air filter).',
    '- "words": neither. It only names the part or the fluid, or says when or how the job is done.',
    'For "car" and "part" give "checks": the facts that must ALL be true, using only the fact keys and answers listed here.',
    'Each check is {"fact":"<key>","is":["<answer>", ...]}; "is" lists every answer the words allow. "Except X" lists all the other answers.',
    'For an engine use {"fact":"engine","starts":["<engine code in lower case letters and digits>"]}.',
    'Only when no listed fact fits, give "new_fact": {"key":"<short_snake_case>","name":"<2-4 words>","question":"<a yes or no question about the car, in plain English>"} and one check on it, {"fact":"<that key>","is":["yes"]} or ["no"].',
    "Never guess. Leave out a condition you are not sure of.",
    "",
    "Facts:",
    ...facts.map((f) => `- ${f.key}: ${f.question} ${f.answers.length ? f.answers.map((a) => `${a.value} (${a.label})`).join(", ") : "(open)"}`),
    "",
    "Conditions:",
    ...words.map((w, i) => `W${i + 1}: "${w.printed}", on the job "${w.job}"${w.beside?.length ? `; the book also prints: ${w.beside.join("; ")}` : ""}`),
    "",
    'Return JSON only: {"words":[{"id":"W1","about":"car","checks":[{"fact":"gearbox","is":["cvt"]}]},{"id":"W2","about":"words","checks":[]}]}',
  ].join("\n");
}

const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().toLowerCase()).filter(Boolean))].sort() : []);

/** The answers that can be used: listed wordings only, listed facts and answers only, or one new yes/no fact. */
export function parseConditionAnswer(raw: unknown, words: UnknownWords[], facts: FactKind[]): Map<number, Meaning> {
  const out = new Map<number, Meaning>();
  const rows = raw && typeof raw === "object" ? (raw as { words?: unknown }).words : null;
  const known = new Map(facts.map((f) => [f.key, f]));
  for (const row of Array.isArray(rows) ? rows : []) {
    const r = (row ?? {}) as Record<string, unknown>;
    const at = Number(/^W(\d+)$/i.exec(String(r.id ?? "").trim())?.[1] ?? 0) - 1;
    const about = String(r.about ?? "");
    if (!words[at] || out.has(at) || (about !== "car" && about !== "part" && about !== "words")) continue;
    if (about === "words") {
      out.set(at, { about, checks: [], newFact: null });
      continue;
    }
    const n = (r.new_fact ?? null) as Record<string, unknown> | null;
    const key = String(n?.key ?? "").trim().toLowerCase();
    const newFact = n && !known.has(key) && /^[a-z][a-z0-9_]{1,39}$/.test(key) && String(n.name ?? "").trim() && String(n.question ?? "").trim().endsWith("?")
      ? { key, name: String(n.name).trim().slice(0, 60), question: String(n.question).trim().slice(0, 160) }
      : null;
    const checks: Check[] = [];
    let ok = true;
    for (const c of Array.isArray(r.checks) ? (r.checks as Array<Record<string, unknown>>) : []) {
      const fact = String(c?.fact ?? "").trim().toLowerCase();
      const kind = known.get(fact);
      if (kind && !kind.answers.length) {
        const starts = list(c.starts ?? c.is).map((x) => x.replace(/[^a-z0-9]/g, "")).filter(Boolean);
        if (starts.length) checks.push({ fact, starts });
        else ok = false;
        continue;
      }
      const allowed = kind ? kind.answers.map((a) => a.value) : newFact?.key === fact ? ["yes", "no"] : [];
      const is = list(c?.is);
      // Every answer allowed says nothing, and an answer not in the list cannot be compared.
      if (!is.length || is.length >= allowed.length || is.some((x) => !allowed.includes(x))) ok = false;
      else checks.push({ fact, is });
    }
    if (!ok || !checks.length || new Set(checks.map((c) => c.fact)).size !== checks.length) continue;
    checks.sort((a, b) => a.fact.localeCompare(b.fact));
    out.set(at, { about, checks, newFact: newFact && checks.some((c) => c.fact === newFact.key) ? newFact : null });
  }
  return out;
}

/** Two readers agree. A new fact may be named differently by each; that both need one, for the same answer, is what counts. */
export function sameMeaning(a: Meaning | undefined, b: Meaning | undefined): boolean {
  if (!a || !b) return false;
  const text = (m: Meaning) => JSON.stringify([m.about, m.checks.map((c) => [c.fact === m.newFact?.key ? "(new)" : c.fact, c.is ?? null, c.starts ?? null]).sort()]);
  return text(a) === text(b);
}

export type ConditionDeps = {
  supabase: SupabaseClient;
  model: string;
  readPage: (reader: "gemini" | "deepseek", input: { model: string; prompt: string; pdfBytes: Uint8Array; pageNo: number; picture?: boolean }) => Promise<unknown>;
  pagePdf: (manual: { id: string; fileKey: string }, pageNo: number) => Promise<Uint8Array>;
  checkGuardsFor: (reader: "gemini" | "deepseek") => Promise<void>;
  noteSpend?: (reader: "gemini" | "deepseek", usd: number) => Promise<void>;
  now: () => Date;
};
export type ConditionResult = { asked: number; explained: number; left: number; stopped: null | "time" | "budget" | "provider" };

const READERS = ["gemini", "deepseek"] as const;

export async function runConditionsPass(deps: ConditionDeps, opts: { budgetMs: number }): Promise<ConditionResult> {
  const started = deps.now().getTime();
  const result: ConditionResult = { asked: 0, explained: 0, left: 0, stopped: null };
  const { data, error } = await deps.supabase.rpc("condition_phrases_unknown", { p_limit: CONDITION_WORDS_PER_RUN, p_max_tries: CONDITION_TRIES });
  if (error) throw error;
  const all = ((data ?? []) as UnknownWords[]).filter((w) => w.evidence_page != null);
  if (!all.length) return result;

  const pages = new Map<string, UnknownWords[]>();
  for (const w of all) pages.set(`${w.manual_id}|${w.evidence_page}`, [...(pages.get(`${w.manual_id}|${w.evidence_page}`) ?? []), w]);
  for (const words of [...pages.values()].slice(0, CONDITION_PAGES_PER_RUN)) {
    if (opts.budgetMs - (deps.now().getTime() - started) < MIN_MS) {
      result.stopped = "time";
      break;
    }
    // Read again for every page: the page before may have added a fact.
    const kinds = await deps.supabase.from("car_fact_kind").select("key, name, question, answers").order("key");
    if (kinds.error) throw kinds.error;
    const facts = (kinds.data ?? []) as FactKind[];
    const pageNo = Number(words[0].evidence_page);
    const prompt = buildConditionPrompt(words, facts);
    const answers: Array<Map<number, Meaning>> = [];
    try {
      // Two answers or none: one reader alone settles nothing, so neither is paid while the other may not read.
      for (const reader of READERS) await deps.checkGuardsFor(reader);
      const pdfBytes = await deps.pagePdf({ id: words[0].manual_id, fileKey: words[0].file_key }, pageNo);
      for (const reader of READERS) {
        answers.push(parseConditionAnswer(await deps.readPage(reader, { model: deps.model, prompt, pdfBytes, pageNo, picture: reader === "gemini" }), words, facts));
        await deps.noteSpend?.(reader, manualPageReadCostUSD(1)).catch((e) => console.error("[maintenance-manual-conditions] spend not saved", e));
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      // A blocked or busy provider is not the wording's fault: no try is used.
      if (err instanceof ProviderBlockedError || /HTTP (402|429|5\d\d)/.test(text)) {
        result.stopped = err instanceof ProviderBlockedError ? "budget" : "provider";
        // The other reader may have been paid already. Without this the worker comes back every minute and pays it again.
        for (const w of all) {
          const wait = await deps.supabase.rpc("condition_phrase_tried", { p_printed: w.printed, p_said: null, p_busy: true });
          if (wait.error) throw wait.error;
        }
        break;
      }
      console.error("[maintenance-manual-conditions] page read failed", words[0].manual_id, pageNo, text);
    }
    for (const [i, w] of words.entries()) {
      result.asked += 1;
      const [one, two] = [answers[0]?.get(i), answers[1]?.get(i)];
      if (one && sameMeaning(one, two)) {
        const saved = await deps.supabase.rpc("condition_phrase_set", {
          p_printed: w.printed,
          p_about: one.about,
          p_checks: one.checks,
          p_source: "book",
          p_actor: null,
          p_new_fact: one.newFact,
        });
        if (!saved.error) {
          result.explained += 1;
          continue;
        }
        console.error("[maintenance-manual-conditions] wording not saved", w.printed, saved.error.message);
      }
      result.left += 1;
      const tried = await deps.supabase.rpc("condition_phrase_tried", { p_printed: w.printed, p_said: { first: one ?? null, second: two ?? null } });
      if (tried.error) console.error("[maintenance-manual-conditions] try not saved", w.printed, tried.error.message);
    }
  }
  return result;
}

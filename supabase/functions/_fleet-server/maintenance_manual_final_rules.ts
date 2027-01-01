/**
 * Plan G1 (8 Dec 2026) — the final checker for a book's waiting service-schedule rules (maintenance_task_templates).
 * docs/manuals-self-running-audit.md §0 "Plan G".
 *
 * After Plan F settled every value, 185 rules (oil every 20,000 km / 12 months, tyre rotation every 5,000 km, ...) still
 * kept 61 books "waiting": nothing ever settled a rule without a person. Each waiting rule is checked against its page
 * by one Gemini read ("the judge"), the page picture plus the rule as Roam read it:
 *   approve -> the page prints this job with these intervals: the rule goes live (maintenance_manual_approve, the same
 *              writer as the book page's Approve button), and the cars' schedules are recomputed;
 *   fix     -> the page prints other intervals: applied only when a second read gives the same figures (two reads);
 *   close   -> the page does not print the job, repeats another rule, or is for cars the book does not cover: the rule
 *              is retired with the reason (never deleted);
 *   part    -> a rule with no part type ("Tyre rotation" -> "Rotate Tires") gets one from Roam's own list, never made up.
 * Still unsettled on the second try -> closed "The book is unclear here (2 reads)". Every write is logged in
 * mm_final_log (rule names start with "rule"), so public.mm_final_rule_undo puts a whole run back.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import type { DecideManual } from "./maintenance_manual_decide.ts";
import type { FinalCheckMode } from "./maintenance_manual_settings.ts";

export const FINAL_RULE_BOOKS_PER_RUN = 2;
export const FINAL_RULE_PAGES_PER_RUN = 3;
export const FINAL_RULE_MIN_MS = 30_000;

export const RULE_FIELDS = [
  "interval_km",
  "interval_months",
  "severe_interval_km",
  "severe_interval_months",
  "first_interval_km",
  "first_interval_months",
  "interval_km_max",
  "interval_months_max",
  "severe_interval_km_max",
  "severe_interval_months_max",
] as const;
export type RuleField = typeof RULE_FIELDS[number];

export type FinalRule = {
  id: string;
  manual_id: string;
  task_name: string;
  applies_to: string | null;
  component_id: string | null;
  confidence: string | null;
  draft_note: string | null;
  evidence_page: number | null;
  final_tries: number;
  interval_is_guide?: boolean;
} & Record<RuleField, number | null>;

export type FinalPart = { id: string; name: string };

export type RuleAnswer =
  | { id: string; action: "approve"; part: string | null }
  | { id: string; action: "fix"; fields: Partial<Record<RuleField, number | null>>; part: string | null }
  | { id: string; action: "close"; kind: "no_car" | "duplicate" | "other"; reason: string };

const RULE_COLUMNS =
  "id, manual_id, task_name, applies_to, component_id, confidence, draft_note, evidence_page, final_tries, interval_km, interval_months, severe_interval_km, severe_interval_months, first_interval_km, first_interval_months, interval_km_max, interval_months_max, severe_interval_km_max, severe_interval_months_max, interval_is_guide";

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toRule(r: Record<string, unknown>): FinalRule {
  const out = {
    id: String(r.id),
    manual_id: String(r.manual_id),
    task_name: String(r.task_name ?? ""),
    applies_to: r.applies_to == null ? null : String(r.applies_to),
    component_id: r.component_id == null ? null : String(r.component_id),
    confidence: r.confidence == null ? null : String(r.confidence),
    draft_note: r.draft_note == null ? null : String(r.draft_note),
    evidence_page: r.evidence_page == null ? null : Number(r.evidence_page),
    final_tries: Number(r.final_tries ?? 0) || 0,
    interval_is_guide: r.interval_is_guide === true,
  } as FinalRule;
  for (const f of RULE_FIELDS) out[f] = num(r[f]);
  return out;
}

function intervalText(km: number | null, months: number | null, kmMax: number | null = null, monthsMax: number | null = null): string {
  const both = (from: number, to: number | null) => (to != null ? `${from} to ${to}` : String(from));
  const parts = [km != null ? `${both(km, kmMax)} km` : null, months != null ? `${both(months, monthsMax)} months` : null].filter(Boolean);
  return parts.length ? parts.join(" / ") : "-";
}

/** The judge's question for one page: its rules as Roam read them, and the part list when a rule needs one. */
export function buildRulePrompt(args: {
  title: string;
  market: string;
  pageNo: number;
  rules: FinalRule[];
  partName: (id: string | null) => string | null;
  parts: FinalPart[];
}): string {
  const needsPart = args.rules.some((r) => !r.component_id);
  const lines = args.rules.map((r, i) =>
    [
      `R${i + 1}: job "${r.task_name}"`,
      r.applies_to ? `for "${r.applies_to}"` : null,
      `normal ${intervalText(r.interval_km, r.interval_months, r.interval_km_max, r.interval_months_max)}${r.interval_is_guide ? " as a guide" : ""}`,
      `harder driving ${intervalText(r.severe_interval_km, r.severe_interval_months, r.severe_interval_km_max, r.severe_interval_months_max)}`,
      `first time ${intervalText(r.first_interval_km, r.first_interval_months)}`,
      `Roam part type: ${args.partName(r.component_id) ?? "none"}`,
    ].filter(Boolean).join("; ")
  );
  return [
    `You check service-schedule rules that Roam read from page ${args.pageNo} of a maker's book: "${args.title}" (${args.market || "market unknown"}).`,
    "The page picture is attached. The book is the law: answer only from what this page prints. The page may be in Japanese.",
    "",
    "For every rule answer exactly one action:",
    '- "approve": the page prints this job with these intervals ("-" = the page prints none for it).',
    '- "fix": the page prints this job with other intervals. Give "fields" with every interval the page prints for it:',
    '  interval_km, interval_months, severe_interval_km, severe_interval_months, first_interval_km, first_interval_months',
    '  and, only when the page prints a range ("5 to 7 years"), its later end in interval_km_max, interval_months_max,',
    '  severe_interval_km_max or severe_interval_months_max, with the earlier end in the plain field. A printed range is',
    '  a real interval: never close a rule because its interval is a range or is called a guide.',
    "  (whole km, whole months; null when the page prints none). Never guess a number the page does not print.",
    '- "close": the page does not print this job at all, or the rule repeats another rule of this list for the same cars,',
    '  or it is for cars this book is not about. Give "kind" ("other", "duplicate" or "no_car") and a short English "reason".',
    needsPart
      ? '- For a rule whose part type is "none" (or plainly wrong), also give "part": the exact name of the right part type from the list below. Leave it out when none fits.'
      : null,
    "",
    "Rules:",
    ...lines,
    ...(needsPart ? ["", "Part types (use the exact name):", args.parts.map((p) => p.name).join("; ")] : []),
    "",
    'Return JSON only: {"rules":[{"id":"R1","action":"approve"}, {"id":"R2","action":"fix","fields":{"interval_km":10000,"interval_months":6}}, {"id":"R3","action":"close","kind":"other","reason":"..."}]}. No prose, no markdown.',
  ].filter((l) => l != null).join("\n");
}

const KM_MIN = 500;
const KM_MAX = 400_000;
const MONTHS_MAX = 240;

/** The judge's answers that pass the guards: listed rules only, plausible whole numbers, parts from Roam's own list. */
export function parseRuleAnswer(raw: unknown, rules: FinalRule[], parts: FinalPart[]): RuleAnswer[] {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(obj.rules) ? obj.rules : Array.isArray(raw) ? (raw as unknown[]) : [];
  const byLabel = new Map(rules.map((r, i) => [`R${i + 1}`, r]));
  const partByName = new Map(parts.map((p) => [p.name.trim().toLowerCase(), p.name]));
  const out: RuleAnswer[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const a = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const rule = byLabel.get(String(a.id ?? "").trim().toUpperCase());
    if (!rule || seen.has(rule.id)) continue;
    const action = String(a.action ?? "").toLowerCase();
    const partRaw = String(a.part ?? "").trim().toLowerCase();
    const part = partRaw ? partByName.get(partRaw) ?? null : null;
    if (action === "close") {
      const kind = String(a.kind ?? "other");
      const reason = String(a.reason ?? "").trim().slice(0, 300);
      if (!["no_car", "duplicate", "other"].includes(kind) || reason.length < 10) continue;
      seen.add(rule.id);
      out.push({ id: rule.id, action: "close", kind: kind as "no_car" | "duplicate" | "other", reason });
      continue;
    }
    if (action === "approve") {
      seen.add(rule.id);
      out.push({ id: rule.id, action: "approve", part });
      continue;
    }
    if (action === "fix") {
      const given = a.fields && typeof a.fields === "object" && !Array.isArray(a.fields) ? (a.fields as Record<string, unknown>) : {};
      const fields: Partial<Record<RuleField, number | null>> = {};
      let ok = true;
      for (const f of RULE_FIELDS) {
        if (!(f in given)) continue;
        const v = given[f];
        if (v == null || v === "") {
          fields[f] = null;
          continue;
        }
        const n = Number(v);
        const isKm = f.includes("_km");
        if (!Number.isInteger(n) || n <= 0 || (isKm ? n < KM_MIN || n > KM_MAX : n > MONTHS_MAX)) {
          ok = false;
          break;
        }
        fields[f] = n;
      }
      if (!ok) continue;
      // Only what differs from Roam's reading is a fix; a fix that changes nothing is an approval.
      const changed = Object.fromEntries(
        Object.entries(fields).filter(([f, v]) => (rule[f as RuleField] ?? null) !== (v ?? null)),
      ) as Partial<Record<RuleField, number | null>>;
      // A fix that would leave the rule with no interval at all is not a schedule.
      const after = { ...Object.fromEntries(RULE_FIELDS.map((f) => [f, rule[f]])), ...changed } as Record<RuleField, number | null>;
      if (after.interval_km == null && after.interval_months == null) continue;
      // A later end with no earlier one, or not later than it, is not a range: that field is emptied.
      for (const [from, to] of [["interval_km", "interval_km_max"], ["interval_months", "interval_months_max"], ["severe_interval_km", "severe_interval_km_max"], ["severe_interval_months", "severe_interval_months_max"]] as Array<[RuleField, RuleField]>) {
        if (after[to] == null || (after[from] != null && after[to]! > after[from]!)) continue;
        if (rule[to] == null) delete changed[to];
        else changed[to] = null;
      }
      seen.add(rule.id);
      out.push(Object.keys(changed).length ? { id: rule.id, action: "fix", fields: changed, part } : { id: rule.id, action: "approve", part });
    }
  }
  return out;
}

/** Stable text of a fix, to tell whether two reads gave the same figures. */
export function fixKey(fields: Partial<Record<RuleField, number | null>>): string {
  return JSON.stringify(RULE_FIELDS.filter((f) => f in fields).map((f) => [f, fields[f] ?? null]));
}

export type RulePassDeps = {
  supabase: SupabaseClient;
  model: string;
  mode: Exclude<FinalCheckMode, "off">;
  readPage: (input: { model: string; prompt: string; pdfBytes: Uint8Array; pageNo: number; picture?: boolean }) => Promise<unknown>;
  pagePdf: (manual: DecideManual, pageNo: number) => Promise<Uint8Array>;
  checkGuards: () => Promise<void>;
  noteSpend?: (usd: number) => Promise<void>;
  now: () => Date;
};

export type RulePassResult = {
  mode: string;
  run: string | null;
  books: number;
  approved: number;
  fixed: number;
  parts: number;
  closed: number;
  judged: number;
  tried: number;
  stopped: null | "time" | "budget" | "provider";
};

type LogRow = {
  run_id: string;
  mode: "dry" | "on";
  manual_id: string;
  spec_id: string;
  action: "approve" | "fix" | "close" | "tried";
  rule: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
};

async function rpc<T>(supabase: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

async function loadParts(supabase: SupabaseClient): Promise<FinalPart[]> {
  const { data, error } = await supabase
    .from("maintenance_service_categories")
    .select("id, name, status")
    .eq("kind", "component")
    .limit(500);
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>)
    .filter((p) => String(p.status ?? "") !== "retired" && String(p.name ?? "").trim())
    .map((p) => ({ id: String(p.id), name: String(p.name).trim() }));
}

/** A few books a run: every waiting rule settled, logged and (mode "on") written. Never throws for one rule. */
export async function runFinalRulesPass(
  deps: RulePassDeps,
  opts: { books?: number; budgetMs: number; startedAt?: number },
): Promise<RulePassResult> {
  const started = opts.startedAt ?? deps.now().getTime();
  const timeLeft = () => opts.budgetMs - (deps.now().getTime() - started);
  const dry = deps.mode === "dry";
  const result: RulePassResult = {
    mode: deps.mode, run: null, books: 0, approved: 0, fixed: 0, parts: 0, closed: 0, judged: 0, tried: 0, stopped: null,
  };

  const books = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_final_rule_books_next", {
    p_limit: Math.max(1, Math.min(opts.books ?? FINAL_RULE_BOOKS_PER_RUN, 10)),
    p_mode: deps.mode,
  });
  const list = Array.isArray(books) ? books : [];
  if (!list.length) return result;

  const run = crypto.randomUUID();
  result.run = run;
  const logs: LogRow[] = [];
  const log = (r: FinalRule, action: LogRow["action"], rule: string, after: Record<string, unknown> | null, reason: string | null, before?: Record<string, unknown> | null) =>
    logs.push({ run_id: run, mode: dry ? "dry" : "on", manual_id: r.manual_id, spec_id: r.id, action, rule, before: before ?? null, after, reason });
  const tried: string[] = [];
  let pagesRead = 0;
  const parts = await loadParts(deps.supabase);
  const partById = new Map(parts.map((p) => [p.id, p.name]));
  const partIdByName = new Map(parts.map((p) => [p.name, p.id]));
  const partName = (id: string | null) => (id ? partById.get(id) ?? null : null);

  const close = async (r: FinalRule, kind: string, reason: string, why: string) => {
    log(r, "close", why, { kind }, reason, { draft_note: r.draft_note });
    if (!dry) await rpc<boolean>(deps.supabase, "mm_final_rule_close", { p_rule_id: r.id, p_reason: reason });
    result.closed += 1;
  };
  const notYet = async (r: FinalRule, why: string, after: Record<string, unknown> | null = null, reason: string | null = null, keepTry = false) => {
    if (r.final_tries >= 1 && !keepTry) {
      await close(r, "other", "The book is unclear here (2 reads).", "rule_unclear");
      return;
    }
    log(r, "tried", why, after, reason);
    if (!keepTry || r.final_tries < 1) tried.push(r.id);
  };
  const setPart = async (r: FinalRule, part: string | null): Promise<FinalRule> => {
    const partId = part ? partIdByName.get(part) ?? null : null;
    if (!partId || partId === r.component_id) return r;
    log(r, "fix", "rule_part", { component_id: partId, part }, `Part type from Roam's list: ${part}.`, { component_id: r.component_id, draft_note: r.draft_note });
    if (!dry) await rpc(deps.supabase, "mm_final_rule_fix", { p_rule_id: r.id, p_patch: { component_id: partId } });
    result.parts += 1;
    return { ...r, component_id: partId };
  };
  const approve = async (r: FinalRule, reason: string, why: string) => {
    if (!r.component_id) {
      await notYet(r, "rule_no_part", null, "No part type in Roam's list fits this job yet.");
      return;
    }
    // Plan G (8 Dec 2026): editions of one book print the same schedule. When another edition's rule for the same part,
    // cars, years and market is already live, the database's overlap guard keeps this one from going live: a copy with
    // the same figures closes as a duplicate; other figures wait one more read, then close naming the live rule.
    const twins = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_final_rule_live_twin", { p_rule_id: r.id });
    const twin = Array.isArray(twins) && twins.length ? twins[0] : null;
    if (twin) {
      const from = String(twin.twin_title ?? "another edition");
      const after = { twin_id: twin.twin_id ?? null, twin_title: from };
      if (twin.same === true) {
        await close(r, "duplicate", `The same rule is already live from ${from}.`, "rule_twin");
      } else if (r.final_tries >= 1) {
        await close(r, "other", `${from} already has this part's rule live with other figures; this page did not settle which is right.`, "rule_twin_differs");
      } else {
        log(r, "tried", "rule_twin_differs", after, `${from} already has this part's rule live with other figures.`);
        tried.push(r.id);
      }
      return;
    }
    if (dry) {
      log(r, "approve", why, { component_id: r.component_id }, reason, { status: "draft", confidence: r.confidence });
      result.approved += 1;
      return;
    }
    const rows = await rpc<Array<Record<string, unknown>>>(deps.supabase, "maintenance_manual_approve", {
      p_manual_id: r.manual_id,
      p_rule_ids: [r.id],
      p_actor: null,
    });
    const live = (Array.isArray(rows) ? rows : []).some((x) => String(x.rule_id) === r.id && x.became_active === true);
    if (!live) {
      await notYet(r, "rule_not_live", null, "The rule did not go live.");
      return;
    }
    log(r, "approve", why, { component_id: r.component_id }, reason, { status: "draft", confidence: r.confidence });
    result.approved += 1;
    const { error } = await deps.supabase.rpc("recompute_component_schedules_for_rule", { p_rule_id: r.id });
    if (error) console.error("[maintenance-manual-final-rules] recompute failed", r.id, error.message);
  };

  for (const book of list) {
    if (timeLeft() < 5_000) {
      result.stopped = "time";
      break;
    }
    const manual: DecideManual = {
      id: String(book.manual_id ?? ""),
      title: String(book.title ?? ""),
      market: String(book.market ?? ""),
      fileKey: String(book.file_key ?? ""),
      pageOffset: Number(book.page_offset ?? 0) || 0,
    };
    if (!manual.id) continue;
    result.books += 1;
    try {
      const { data, error } = await deps.supabase
        .from("maintenance_task_templates")
        .select(RULE_COLUMNS)
        .eq("manual_id", manual.id)
        .in("status", ["draft", "needs_checking"])
        .is("archived_at", null)
        .lt("final_tries", 2)
        .order("evidence_page", { ascending: true })
        .limit(200);
      if (error) throw error;
      let rules = ((data ?? []) as Array<Record<string, unknown>>).map(toRule);
      if (dry) {
        const { data: seen } = await deps.supabase.from("mm_final_log").select("spec_id").eq("manual_id", manual.id).eq("mode", "dry").like("rule", "rule%");
        const done = new Set(((seen ?? []) as Array<{ spec_id: string }>).map((s) => String(s.spec_id)));
        rules = rules.filter((r) => !done.has(r.id));
      }

      const pages = new Map<number, FinalRule[]>();
      for (const r of rules) {
        if (r.evidence_page == null) {
          await notYet(r, "rule_no_page");
          continue;
        }
        pages.set(r.evidence_page, [...(pages.get(r.evidence_page) ?? []), r]);
      }

      for (const [pageNo, pageRules] of pages) {
        if (pagesRead >= FINAL_RULE_PAGES_PER_RUN || timeLeft() < FINAL_RULE_MIN_MS || result.stopped) break;
        try {
          await deps.checkGuards();
        } catch (err) {
          if (err instanceof ProviderBlockedError) {
            result.stopped = "budget";
            break;
          }
          throw err;
        }
        let raw: unknown;
        try {
          raw = await deps.readPage({
            model: deps.model,
            prompt: buildRulePrompt({ title: manual.title, market: manual.market, pageNo, rules: pageRules, partName, parts }),
            pdfBytes: await deps.pagePdf(manual, pageNo),
            pageNo,
            picture: true,
          });
        } catch (err) {
          const text = err instanceof Error ? err.message : String(err);
          if (err instanceof ProviderBlockedError || /HTTP (402|429)/.test(text)) {
            result.stopped = err instanceof ProviderBlockedError ? "budget" : "provider";
            break;
          }
          console.error("[maintenance-manual-final-rules] judge read failed", manual.id, pageNo, text);
          raw = null;
        }
        pagesRead += 1;
        if (deps.noteSpend && raw != null) {
          await deps.noteSpend(manualPageReadCostUSD(1)).catch((e) => console.error("[maintenance-manual-final-rules] spend not saved", e));
        }
        const answers = raw == null ? [] : parseRuleAnswer(raw, pageRules, parts);
        const byId = new Map(answers.map((a) => [a.id, a]));

        // What an earlier read proposed for a rule (two reads must agree before a figure changes).
        const fixIds = answers.filter((a) => a.action === "fix").map((a) => a.id);
        const earlier = new Map<string, string>();
        if (fixIds.length) {
          const { data: prev } = await deps.supabase.from("mm_final_log").select("spec_id, after")
            .in("spec_id", fixIds).eq("mode", dry ? "dry" : "on").eq("action", "tried");
          for (const p of (prev ?? []) as Array<{ spec_id: string; after: Record<string, unknown> | null }>) {
            const proposed = p.after?.proposed as Partial<Record<RuleField, number | null>> | undefined;
            if (proposed) earlier.set(String(p.spec_id), fixKey(proposed));
          }
        }

        for (const r0 of pageRules) {
          const a = byId.get(r0.id);
          try {
            if (!a) {
              const said = (Array.isArray((raw as { rules?: unknown[] } | null)?.rules) ? (raw as { rules: unknown[] }).rules : [])
                .find((x) => x && typeof x === "object" && String((x as Record<string, unknown>).id ?? "") === `R${pageRules.indexOf(r0) + 1}`);
              await notYet(r0, "rule_no_answer", said ? { judge: said as Record<string, unknown> } : null, said ? "answer dropped by the guards" : null);
              continue;
            }
            result.judged += 1;
            if (a.action === "close") {
              await close(r0, a.kind, a.reason, "rule_judge");
              continue;
            }
            if (a.action === "approve") {
              const r = await setPart(r0, a.part);
              await approve(r, "the page prints this job with these intervals", "rule_judge");
              continue;
            }
            // A fix: the page read gives other figures. Two reads must agree before they change.
            const key = fixKey(a.fields);
            const before = earlier.get(r0.id);
            if (before !== key) {
              if (before != null && r0.final_tries >= 1) {
                await close(r0, "other", "Two reads of the page gave different intervals for this job.", "rule_unclear");
              } else {
                // The first proposal never uses the last try (PR #53): the next read always settles it.
                await notYet(r0, "rule_one_read", { proposed: a.fields }, "The page read gives other intervals; waiting for a second read to agree.", true);
              }
              continue;
            }
            const r = await setPart(r0, a.part);
            log(r, "fix", "rule_two_reads", { fields: a.fields }, "Two reads of the page agree on these intervals.", Object.fromEntries(Object.keys(a.fields).map((f) => [f, r[f as RuleField]])));
            if (!dry) await rpc(deps.supabase, "mm_final_rule_fix", { p_rule_id: r.id, p_patch: a.fields });
            result.fixed += 1;
            await approve({ ...r, ...a.fields } as FinalRule, "two reads of the page agree", "rule_two_reads");
          } catch (err) {
            console.error("[maintenance-manual-final-rules] rule failed", r0.id, err instanceof Error ? err.message : String(err));
            tried.push(r0.id);
          }
        }
      }
    } catch (err) {
      console.error("[maintenance-manual-final-rules] book failed", manual.id, err instanceof Error ? err.message : String(err));
    }
  }

  if (logs.length) {
    const { error } = await deps.supabase.from("mm_final_log").insert(logs);
    if (error) console.error("[maintenance-manual-final-rules] log not saved", error.message);
  }
  if (!dry && tried.length) result.tried = await rpc<number>(deps.supabase, "mm_final_rule_tried", { p_ids: [...new Set(tried)] });
  return result;
}

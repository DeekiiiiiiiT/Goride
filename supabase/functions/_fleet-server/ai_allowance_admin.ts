/** Dominion's side of the AI allowance: the limits, the shared pots, the biggest users and "Give more". */
import { getBudget, readUsageTotals } from "./api_usage_logger.ts";
import { getServiceClient } from "./service_client.ts";

export type Limits = { personDay: number; personMonth: number; plugDay: number; plugMonth: number; companyMonth: number; companyDriver: number };
export type Extra = { kind: "person" | "plug" | "company"; id: string; times: number | null; thisMonth: boolean; reason: string };

const LIMITS = ["personDay", "personMonth", "plugDay", "plugMonth", "companyMonth", "companyDriver"] as const;
const MOST = 100_000;

/** The six numbers, or what to put right. */
export function cleanLimits(body: unknown): Limits | string {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  for (const k of LIMITS) {
    if (typeof b[k] !== "number" || !Number.isInteger(b[k]) || (b[k] as number) < 1 || (b[k] as number) > MOST) return "Each limit must be a whole number from 1 to 100,000";
  }
  const l = Object.fromEntries(LIMITS.map((k) => [k, b[k]])) as Limits;
  if (l.personDay > l.personMonth || l.plugDay > l.plugMonth) return "A day's limit can't be more than the month's";
  return l;
}

/** Who gets more, or `times` null to put them back. */
export function cleanExtra(body: unknown): Extra | string {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const id = typeof b.id === "string" ? b.id.trim() : "";
  if (!["person", "plug", "company"].includes(String(b.kind)) || !id || id.length > 100) return "Pick a person or a company";
  const kind = b.kind as Extra["kind"];
  if (b.times === null) return { kind, id, times: null, thisMonth: false, reason: "" };
  if (![2, 3, 5].includes(b.times as number)) return "Pick 2, 3 or 5 times";
  if (typeof b.thisMonth !== "boolean") return "Pick this month or always";
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (!reason) return "Say why";
  if (reason.length > 200) return "Keep the reason under 200 letters";
  return { kind, id, times: b.times as number, thisMonth: b.thisMonth, reason };
}

async function rpc(fn: string, args: Record<string, unknown> = {}) {
  const { data, error } = await getServiceClient().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return (data || []) as Array<Record<string, unknown>>;
}

/** Today's spending beside each shared limit. */
async function readPots() {
  const day = new Date().toISOString().slice(0, 10);
  const [gemini, openai, geminiUse, openaiUse] = await Promise.all([
    getBudget("gemini"), getBudget("openai"),
    readUsageTotals("gemini", [`${day}:customer`, `${day}:roam`]), readUsageTotals("openai", [day]),
  ]);
  const cap = (n: unknown, on?: boolean) => (on && Number(n) > 0 ? Number(n) : null);
  return [
    { id: "google-customers", name: "Google: Fleet and Driver photos", dailyUSD: cap(gemini?.customerDailyUSD, gemini?.hardStop), spentUSD: geminiUse.get(`${day}:customer`)?.costUSD ?? 0 },
    { id: "openai", name: "OpenAI: customers' papers", dailyUSD: cap(openai?.dailyBudgetUSD, openai?.hardStop), spentUSD: openaiUse.get(day)?.costUSD ?? 0 },
    { id: "google-roam", name: "Google: our own work", dailyUSD: cap(gemini?.roamDailyUSD, gemini?.hardStop), spentUSD: geminiUse.get(`${day}:roam`)?.costUSD ?? 0 },
  ];
}

export async function readAllowances(q: string, filter: string) {
  const [rows, users, pots] = await Promise.all([
    rpc("ai_allowance_limits"),
    rpc("ai_allowance_top", { p_q: q.slice(0, 100), p_filter: ["close", "over"].includes(filter) ? filter : "all", p_limit: 50 }),
    readPots(),
  ]);
  const by = Object.fromEntries(rows.map((r) => [String(r.kind), r]));
  const limits: Limits = {
    personDay: Number(by.person?.per_day), personMonth: Number(by.person?.per_month),
    plugDay: Number(by.plug?.per_day), plugMonth: Number(by.plug?.per_month),
    companyMonth: Number(by.company?.per_month), companyDriver: Number(by.company?.per_driver),
  };
  return {
    limits,
    pots,
    users: users.map((u) => ({
      kind: u.kind, id: u.subject_id, name: u.name, reads: Number(u.reads), limit: Number(u.month_limit), costUSD: Number(u.cost_usd),
      extra: u.times ? { times: Number(u.times), thisMonth: u.until_month != null, reason: u.reason } : null,
    })),
  };
}

export const saveLimits = (l: Limits, by: string) =>
  rpc("ai_allowance_save_limits", {
    p_person_day: l.personDay, p_person_month: l.personMonth, p_plug_day: l.plugDay, p_plug_month: l.plugMonth,
    p_company_month: l.companyMonth, p_company_driver: l.companyDriver, p_by: by,
  });

export const saveExtra = (e: Extra, by: string) =>
  rpc("ai_allowance_set_extra", { p_kind: e.kind, p_subject: e.id, p_times: e.times, p_this_month: e.thisMonth, p_reason: e.reason, p_by: by });

/**
 * api_usage_logger.ts
 *
 * Single entry point every outbound provider call goes through. Handles:
 *   - Pre-flight guards (kill-switch + monthly / daily budget cap).
 *   - Writing a detailed call row + atomic aggregate updates.
 *   - Cost estimation via `api_pricing.ts`.
 *
 * KV key layout (guards only — call rows live in private.api_usage_*):
 *   api_killswitch:{provider}                     — { disabled, reason, by, at }
 *   api_budget:{provider}                         — { monthlyBudgetUSD, dailyBudgetUSD, hardStop, customerDailyUSD?, roamDailyUSD? }
 */

import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import { type AiFor, takeAiRead } from "./ai_allowance.ts";
import { ProviderBlockedError } from "./ai_blocked.ts";
import { estimateCostUSD, groundingCostUSD, type Provider, type UsageInput } from "./api_pricing.ts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ProviderCallEntry {
  provider: Provider;
  /** Which pot it comes out of. */
  for?: AiFor;
  service?: string;
  route?: string;
  model?: string;
  userId?: string;
  orgId?: string | null;
  status: "success" | "error";
  httpStatus?: number;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  images?: number;
  requests?: number;
  requestId?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  /** Allow callers to override estimated cost (rarely used). */
  costUSDOverride?: number;
}

export interface ProviderAggregate {
  provider: Provider;
  period: string;
  calls: number;
  errors: number;
  costUSD: number;
  inputTokens: number;
  outputTokens: number;
  images: number;
  requests: number;
  lastUpdated: string;
}

export interface BudgetConfig {
  provider: Provider;
  monthlyBudgetUSD: number;
  dailyBudgetUSD: number;
  /** When true, guards throw once the cap is exceeded. When false, we only flag. */
  hardStop: boolean;
  /** Two pots inside the daily cap, so our own work (manuals, parts) can't stop customers' photos. 0 or missing: no pot. */
  customerDailyUSD?: number;
  roamDailyUSD?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface KillswitchConfig {
  provider: Provider;
  disabled: boolean;
  reason?: string;
  by?: string;
  at?: string;
}

export { ProviderBlockedError };

/** Our own work stops here, so a quarter of the month is always left for customers' photos. */
export const OWN_WORK_MONTH_SHARE = 0.75;

/** Which spending limit is reached, if any. Pure, so the rules can be tested without a database. */
export function budgetReached(
  budget: BudgetConfig,
  who: AiFor,
  spent: { month: number; day: number; pot: number },
): { reason: "budget_monthly" | "budget_daily"; message: string } | null {
  const { provider, monthlyBudgetUSD: month, dailyBudgetUSD: day } = budget;
  const own = who === "roam";
  // Roam Plug is held to its own daily and monthly amount in its own server (explorer.photo_reading_open).
  const pot = who === "plug" ? 0 : Number(own ? budget.roamDailyUSD : budget.customerDailyUSD) || 0;
  if (month > 0 && spent.month >= month) {
    return { reason: "budget_monthly", message: `Monthly budget of $${month.toFixed(2)} exceeded for ${provider}.` };
  }
  if (own && pot > 0 && month > 0 && spent.month >= month * OWN_WORK_MONTH_SHARE) {
    return { reason: "budget_monthly", message: `Our own ${provider} work stops at $${(month * OWN_WORK_MONTH_SHARE).toFixed(2)} of the $${month.toFixed(2)} month. The rest is kept for customers' photos.` };
  }
  if (day > 0 && spent.day >= day) {
    return { reason: "budget_daily", message: `Daily budget of $${day.toFixed(2)} exceeded for ${provider}.` };
  }
  if (pot > 0 && spent.pot >= pot) {
    return { reason: "budget_daily", message: `Daily ${own ? "roam" : "customer"} budget of $${pot.toFixed(2)} exceeded for ${provider}.` };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function todayYMD(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}
function thisMonthYM(d: Date = new Date()): string {
  return d.toISOString().slice(0, 7);
}

function killswitchKey(provider: Provider): string {
  return `api_killswitch:${provider}`;
}
function budgetKey(provider: Provider): string {
  return `api_budget:${provider}`;
}

// ---------------------------------------------------------------------------
// Pre-flight guards
// ---------------------------------------------------------------------------

export async function getKillswitch(provider: Provider): Promise<KillswitchConfig> {
  const raw = await kv.get(killswitchKey(provider));
  if (!raw) return { provider, disabled: false };
  return { provider, ...raw };
}

export async function getBudget(provider: Provider): Promise<BudgetConfig | null> {
  const raw = await kv.get(budgetKey(provider));
  if (!raw) return null;
  return { provider, ...raw };
}

export async function checkProviderGuards(provider: Provider, who: AiFor = "roam"): Promise<void> {
  const [ks, budget] = await Promise.all([
    getKillswitch(provider),
    getBudget(provider),
  ]);

  if (ks.disabled) {
    throw new ProviderBlockedError(
      provider,
      "killswitch",
      `Provider "${provider}" is disabled by kill-switch${ks.reason ? `: ${ks.reason}` : ""}.`
    );
  }

  if (budget && budget.hardStop) {
    const month = thisMonthYM();
    const day = todayYMD();
    const pot = `${day}:${who === "roam" || who === "plug" ? who : "customer"}`;
    const totals = await readUsageTotals(provider, [month, day, pot]);
    const spent = (period: string) => totals.get(period)?.costUSD ?? 0;
    const reached = budgetReached(budget, who, { month: spent(month), day: spent(day), pot: spent(pot) });
    if (reached) throw new ProviderBlockedError(provider, reached.reason, reached.message);
  }
}

// ---------------------------------------------------------------------------
// Write path
// ---------------------------------------------------------------------------

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function rowToAggregate(
  row: Record<string, unknown>,
  provider: Provider,
  period: string,
): ProviderAggregate {
  return {
    provider,
    period,
    calls: num(row.calls),
    errors: num(row.errors),
    costUSD: num(row.cost_usd ?? row.costUSD),
    inputTokens: num(row.input_tokens ?? row.inputTokens),
    outputTokens: num(row.output_tokens ?? row.outputTokens),
    images: num(row.images),
    requests: num(row.requests),
    lastUpdated: String(row.updated_at || new Date().toISOString()),
  };
}

/** Day and month totals. One read, updated in the database so two calls cannot lose a count. */
export async function readUsageTotals(
  provider: Provider,
  periods: string[],
): Promise<Map<string, ProviderAggregate>> {
  const map = new Map<string, ProviderAggregate>();
  if (periods.length === 0) return map;
  const { data, error } = await getServiceClient().rpc("api_usage_totals", {
    p_provider: provider,
    p_periods: periods,
  });
  if (error) throw new Error(error.message);
  for (const row of (data || []) as Array<Record<string, unknown>>) {
    const period = String(row.period || "");
    if (!period) continue;
    map.set(period, rowToAggregate(row, provider, period));
  }
  return map;
}

export async function readTopRoutes(provider: string, day: string) {
  const { data, error } = await getServiceClient().rpc("api_usage_top_routes", {
    p_provider: provider,
    p_day: day,
  });
  if (error) throw new Error(error.message);
  return ((data || []) as Array<Record<string, unknown>>).map((row) => ({
    route: String(row.route || "(unknown)"),
    calls: num(row.calls),
    costUSD: num(row.cost_usd ?? row.costUSD),
  }));
}

export async function readUsageEvents(opts: {
  provider?: string;
  status?: string;
  q?: string;
  fromDay: string;
  toDay: string;
  limit: number;
}) {
  const { data, error } = await getServiceClient().rpc("api_usage_events_between", {
    p_provider: opts.provider || null,
    p_status: opts.status || null,
    p_q: opts.q || null,
    p_from: opts.fromDay,
    p_to: opts.toDay,
    p_limit: opts.limit,
  });
  if (error) throw new Error(error.message);
  return ((data || []) as Array<Record<string, unknown>>).map((row) => ({
    provider: row.provider,
    service: row.service,
    route: row.route,
    model: row.model,
    status: row.status,
    httpStatus: row.http_status,
    latencyMs: row.latency_ms,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    images: row.images,
    requests: row.requests,
    costUSD: num(row.cost_usd),
    errorCode: row.error_code,
    errorMessage: row.error_message,
    userId: row.user_id,
    orgId: row.org_id,
    timestamp: row.occurred_at,
  }));
}

export async function logProviderCall(entry: ProviderCallEntry): Promise<void> {
  try {
    const now = new Date();
    const usage: UsageInput = {
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      images: entry.images,
      requests: entry.requests,
    };
    const costUSD =
      typeof entry.costUSDOverride === "number"
        ? entry.costUSDOverride
        : estimateCostUSD(entry.provider, entry.model, entry.service, usage);

    const { error } = await getServiceClient().rpc("log_api_usage", {
      p_provider: entry.provider,
      p_service: entry.service ?? null,
      p_route: entry.route ?? null,
      p_model: entry.model ?? null,
      p_status: entry.status,
      p_http_status: entry.httpStatus ?? null,
      p_latency_ms: entry.latencyMs ?? null,
      p_input_tokens: entry.inputTokens ?? null,
      p_output_tokens: entry.outputTokens ?? null,
      p_images: entry.images ?? null,
      p_requests: entry.requests ?? null,
      p_cost_usd: costUSD,
      p_error_code: entry.errorCode ?? null,
      p_error_message: entry.errorMessage ?? null,
      p_user_id: entry.userId ?? null,
      p_org_id: entry.orgId ?? null,
      p_occurred_at: now.toISOString(),
      p_for: entry.for ?? null,
    });
    if (error) throw new Error(error.message);
  } catch (e: any) {
    // Never break the primary call because of a logging failure.
    console.warn(`[ApiUsageLogger] Failed to log provider call: ${e.message}`);
  }
}

/**
 * Log the Google Search grounding queries one Gemini call ran (RE-24). Its own line (service = 'grounding') so the
 * spend guard and the cost-per-job figure include it. The free monthly allowance is applied from the month's count;
 * if that count can't be read, every query is charged.
 */
export async function logGroundingQueries(entry: {
  route?: string;
  model?: string;
  queries: number;
  userId?: string;
  orgId?: string | null;
}): Promise<void> {
  const queries = Math.max(0, Math.floor(entry.queries || 0));
  if (queries === 0) return;
  let used = Number.POSITIVE_INFINITY;
  try {
    const { data, error } = await getServiceClient().rpc("api_grounding_queries_this_month");
    if (!error && data != null) used = Number(data);
  } catch {
    // keep "charge every query"
  }
  await logProviderCall({
    provider: "gemini",
    for: "roam",
    service: "grounding",
    route: entry.route,
    model: entry.model,
    userId: entry.userId,
    orgId: entry.orgId,
    status: "success",
    httpStatus: 200,
    requests: queries,
    costUSDOverride: groundingCostUSD(queries, used),
  });
}

// ---------------------------------------------------------------------------
// Convenience wrapper — lets a call site wrap its provider invocation in one
// line. Handles timing, logging, and guard enforcement.
// ---------------------------------------------------------------------------

export interface TrackedCallOptions<T> {
  provider: Provider;
  /** Whose use this is: a fleet's, a Roam Plug user's, or our own work. A customer's call says userId and orgId too. */
  for: AiFor;
  service?: string;
  route?: string;
  model?: string;
  userId?: string;
  orgId?: string | null;
  /** Pre-declared request count (maps/geocoding). Token usage is extracted from the response via `extractUsage`. */
  requests?: number;
  images?: number;
  run: () => Promise<T>;
  /** Optional mapper from the provider response to token / image counts. */
  extractUsage?: (result: T) => UsageInput & { requestId?: string };
  /**
   * Test seams only. Production leaves both out: the shared pre-flight guards (kill switch, budget) and the shared
   * call log are used. A test that must not touch the database passes its own.
   */
  guards?: () => Promise<void>;
  log?: (entry: ProviderCallEntry) => Promise<void>;
}

export async function trackedProviderCall<T>(opts: TrackedCallOptions<T>): Promise<T> {
  const t0 = Date.now();
  const writeLog = opts.log ?? logProviderCall;
  let giveBack = () => Promise.resolve();
  if (opts.guards) await opts.guards();
  else {
    await checkProviderGuards(opts.provider, opts.for);
    giveBack = await takeAiRead(opts.provider, opts);
  }
  let answered = false;
  try {
    const result = await opts.run();
    answered = true;
    const usage = opts.extractUsage ? opts.extractUsage(result) : {};
    await writeLog({
      provider: opts.provider,
      for: opts.for,
      service: opts.service,
      route: opts.route,
      model: opts.model,
      userId: opts.userId,
      orgId: opts.orgId,
      status: "success",
      httpStatus: 200,
      latencyMs: Date.now() - t0,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      images: usage.images ?? opts.images,
      requests: usage.requests ?? opts.requests,
      requestId: usage.requestId,
    });
    return result;
  } catch (err: any) {
    // The AI service failed: that read doesn't count.
    if (!answered) await giveBack();
    if (err instanceof ProviderBlockedError) {
      await writeLog({
        provider: opts.provider,
        for: opts.for,
        service: opts.service,
        route: opts.route,
        model: opts.model,
        userId: opts.userId,
        orgId: opts.orgId,
        status: "error",
        httpStatus: 503,
        latencyMs: Date.now() - t0,
        errorCode: err.code,
        errorMessage: err.message,
      });
      throw err;
    }
    await writeLog({
      provider: opts.provider,
      for: opts.for,
      service: opts.service,
      route: opts.route,
      model: opts.model,
      userId: opts.userId,
      orgId: opts.orgId,
      status: "error",
      httpStatus: err?.status || err?.httpStatus || 500,
      latencyMs: Date.now() - t0,
      errorCode: err?.code || err?.name,
      errorMessage: err?.message,
      requests: opts.requests,
      images: opts.images,
    });
    throw err;
  }
}

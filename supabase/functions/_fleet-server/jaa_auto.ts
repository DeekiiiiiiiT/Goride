/**
 * Gas cards kept up to date from JAA with a saved login (docs/plans/fleet-gas-card-daily.md §5).
 * One update: the database signs in once and reads four reports, the shared import saves the fills, the matcher links them
 * to drivers' logs, then one database step saves payments, card limits and JAA's balance and calls the update done. Until
 * that last step fleets keep seeing the last good numbers.
 * The password only passes through here on its way to the vault; it is never logged, returned or kept.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { logAdminAction } from "./audit_log.ts";
import { appendCanonicalFuelExpenseForOrg } from "./canonical_from_ops.ts";
import * as kv from "./kv_store.tsx";
import { allowedCodes, importCsv, type ImportResult, innerWith, type LateLine, matchUnlinked, saveImportRecord, summaryText } from "./jaa_pull_routes.ts";
import { buildJaaLines, finishedWeeksIn, normalizeFuelCardCode, parseCsv, parseJaaCsv, parseJaaTransDate } from "./jaa_raw_parser.ts";
import { jaaStaffOnly } from "./jaa_staff.ts";
import { type RbacUser, systemCallEnv } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";
import { planSkips } from "./plan_skips.ts";

type Rec = Record<string, unknown>;
type Run = { id: string; from: string; to: string };

/** Why an update stopped. The words are the page's (gasCardsFormat.ts). */
class Stop extends Error {
  constructor(public reason: string) { super(reason); }
}

/** A database rule said no: its own words are for the person. */
class Refused extends Error {
  constructor(message: string, public status: 409 | 422 | 429) { super(message); }
}

async function db<T>(fn: string, args: Rec = {}): Promise<T> {
  const { data, error } = await getServiceClient().rpc(fn, args);
  if (error) {
    const status = { P0404: 422, P0409: 409, P0422: 422, P0429: 429 }[error.code as string] as 409 | 422 | 429 | undefined;
    if (status) throw new Refused(error.message, status);
    throw new Error(`${fn}: ${error.code}`);
  }
  return data as T;
}

// ---- The three small reports ---------------------------------------------------------------------------

function table(csv: string, needed: string[]): Array<Record<string, string>> {
  const [head = [], ...rows] = parseCsv(csv);
  const header = head.map((h) => h.trim().toUpperCase());
  if (needed.some((n) => header.indexOf(n) < 0 || header.indexOf(n) !== header.lastIndexOf(n))) throw new Stop("changed");
  return rows.map((cells) => Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? "").trim()])));
}

/** "$20,002.75" → 20002.75, "($250.00)" → -250. Only plain money is read; anything else means JAA changed the report. */
function money(raw: string): number {
  const inside = /^\$?\((.+)\)$/.exec(raw.trim());
  const m = /^(-?)\$?(-?)(\d[\d,]*(?:\.\d+)?|\.\d+)$/.exec((inside ? inside[1] : raw).trim());
  if (!m || [inside, m[1], m[2]].filter(Boolean).length > 1) throw new Stop("changed");
  const size = Math.round(Number(m[3].replace(/,/g, "")) * 100) / 100;
  return size && (inside || m[1] || m[2]) ? -size : size;
}

export function readBalance(csv: string): { companyCode: string; balance: number; warnAt: number | null } {
  const rows = table(csv, ["COMPANY_CODE", "BALANCE", "CREDIT_PERCENTAGE"]).filter((r) => r.COMPANY_CODE);
  if (rows.length !== 1) throw new Stop(rows.length ? "wrong_account" : "changed");
  // CR is money on the account, DR is money owed.
  const m = /^(.*?)\s*(CR|DR)?$/i.exec(rows[0].BALANCE)!;
  const amount = money(m[1]);
  if (!m[2] && amount !== 0) throw new Stop("changed");
  let warnAt: number | null = null;
  try { warnAt = money(rows[0].CREDIT_PERCENTAGE); } catch { /* only a note for staff */ }
  return { companyCode: rows[0].COMPANY_CODE.replace(/\D/g, ""), balance: m[2]?.toUpperCase() === "DR" ? -amount : amount, warnAt };
}

/** Only a payment JAA has put on the account counts. One it took back comes off; any other word is left for next time. */
export function readPayments(csv: string): { rows: Array<{ receipt: string; paidOn: string; amount: number; cancelled: boolean }>; notReady: number } {
  let notReady = 0;
  const out = [];
  for (const r of table(csv, ["RECEIPT_DATE", "RECEIPT_NUMBER", "AMOUNT", "RECEIPT_STATUS_NAME"])) {
    if (!r.RECEIPT_NUMBER) continue;
    const paidOn = parseJaaTransDate(r.RECEIPT_DATE)?.date;
    if (!paidOn) throw new Stop("changed");
    const amount = money(r.AMOUNT);
    const cancelled = /CANCEL|VOID|REVERS|BOUNCE|RETURN|DELETE/i.test(r.RECEIPT_STATUS_NAME) || amount < 0;
    if (!cancelled && !/^ALLOCATED$/i.test(r.RECEIPT_STATUS_NAME)) { notReady++; continue; }
    out.push({ receipt: r.RECEIPT_NUMBER.toUpperCase(), paidOn, amount: Math.abs(amount), cancelled });
  }
  return { rows: out, notReady };
}

export function readLimits(csv: string) {
  const rows = table(csv, ["CARD_CODE", "STATUS_NAME", "BUDGET_TOTAL", "UNUSED_BUDGET", "TOTAL_BUDGET_FREQUENCY", "BUDGET_GAS", "UNUSED_GAS", "FUEL_BUDGET_FRQUENCY"]);
  return rows.filter((r) => r.CARD_CODE).map((r) => ({
    cardCode: normalizeFuelCardCode(r.CARD_CODE), active: /^ACTIVE$/i.test(r.STATUS_NAME),
    totalLimit: money(r.BUDGET_TOTAL || "0"), totalLeft: money(r.UNUSED_BUDGET || "0"), totalEvery: r.TOTAL_BUDGET_FREQUENCY,
    fuelLimit: money(r.BUDGET_GAS || "0"), fuelLeft: money(r.UNUSED_GAS || "0"), fuelEvery: r.FUEL_BUDGET_FRQUENCY,
  }));
}

// ---- One update ------------------------------------------------------------------------------------------

/**
 * A card fill that was saved but whose cost never reached the books (the save doesn't stop for that) is booked here.
 * Booking is keyed by the fill, so one already booked is left alone.
 */
export async function bookMissedCardFills(days = 30): Promise<void> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await getServiceClient().from("fleet_fuel_entries")
    .select("id, organization_id, payload_json").eq("type", "Card_Transaction").gte("created_at", since)
    .order("created_at", { ascending: false }).limit(1000);
  if (error) throw new Error(`fuel_entries: ${error.code}`);
  const rows = (data ?? []) as Array<{ id: string; organization_id: string; payload_json: Rec }>;
  for (let i = 0; i < rows.length; i += 8) {
    await Promise.all(rows.slice(i, i + 8).map((r) =>
      appendCanonicalFuelExpenseForOrg({ ...r.payload_json, id: r.id }, r.organization_id)));
  }
}

async function work(app: Hono, run: Run, startedBy: string): Promise<void> {
  // Nobody is signed in when the schedule runs, so an update always calls the import as Roam itself.
  const inner = innerWith(app, {}, systemCallEnv());
  const label = `Update from JAA ${run.from} to ${run.to}`;
  let res: ImportResult | null = null;
  let late: LateLine[] = [];
  const record = (status: "completed" | "failed", weeks: string[]) => saveImportRecord(inner, {
    id: run.id, fileName: label, source: "pull", status, parsedRows: res!.rows, savedEntries: res!.saved,
    unmatchedCount: res!.unmatched.length + res!.held, skippedDuplicates: res!.duplicates, failedSaves: res!.failed,
    summary: summaryText(res!), statementWeeks: weeks, createdByName: startedBy, fromDate: run.from, toDate: run.to,
    declined: res!.declined, feeCount: res!.fees.count,
  });
  const news = () => !!res && res.saved + res.fees.count + res.unmatched.length + res.held > 0;
  let done = false;
  try {
    const got = await db<{ reason?: string; reports?: Record<string, string> }>("jaa_auto_fetch", { p_run: run.id });
    if (!got?.reports) throw new Stop(got?.reason || "site_down");

    // Read everything before saving anything.
    const account = readBalance(got.reports["Company Balance"]);
    const allowed = new Set([account.companyCode]);
    if (!(await allowedCodes()).has(account.companyCode)) throw new Stop("wrong_account");
    const payments = readPayments(got.reports["Company Payments"]);
    const limits = readLimits(got.reports["Vehicle Balance"]);
    const csv = got.reports["Company Transactions"];
    let dry;
    try { dry = buildJaaLines(parseJaaCsv(csv).rows, [], allowed); } catch { throw new Stop("changed"); }
    if (dry.foreignCompany || limits.some((l) => !l.cardCode.startsWith(account.companyCode))) throw new Stop("wrong_account");
    if (dry.problems.length) throw new Stop("changed");

    res = await importCsv(inner, csv, { importId: run.id, allowed, notFor: await planSkips("gas_card_updates", true) });
    if (res.failed || res.problems.length) throw new Stop("save_failed");
    let matched = true;
    try { late = await matchUnlinked(inner, run.from, run.to); } catch (e) { matched = false; console.error("[jaa-auto] matching", (e as Error)?.message); }

    await db("jaa_auto_finish", {
      p_run: run.id, p_code: account.companyCode, p_payments: payments.rows, p_limits: limits, p_balance: account.balance, p_warn: account.warnAt,
      p_result: { rows: res.rows, saved: res.saved, declined: res.declined, fees: res.fees, already: res.duplicates, notInRoam: res.unmatched.length, held: res.held, paymentsNotReady: payments.notReady, late, matched },
    });
    done = true;
    try { await bookMissedCardFills(); } catch (e) { console.error("[jaa-auto] booking missed fills", (e as Error)?.message); }

    // Finished weeks are marked received only now, once each.
    const known = new Set(((await kv.getByPrefix("jaa_csv_import:")) || []).filter((r: Rec) => r?.status === "completed").flatMap((r: Rec) => (r.statementWeeks as string[]) || []));
    const weeks = finishedWeeksIn(run.from, run.to, run.to).filter((w) => !known.has(w));
    if (news() || weeks.length) await record("completed", weeks);
  } catch (e) {
    if (done) { console.error("[jaa-auto] import record", (e as Error)?.message); return; }
    const reason = e instanceof Stop ? e.reason : e instanceof Refused && e.status === 409 ? "busy" : "server_error";
    console.error("[jaa-auto] stopped", reason, e instanceof Stop ? "" : (e as Error)?.message);
    await db("jaa_auto_fail", { p_run: run.id, p_reason: reason }).catch(() => {});
    if (news()) await record("failed", []).catch(() => {});
  }
}

/** Starts an update and answers at once; the page follows it with GET /jaa-auto. */
async function start(app: Hono, actor: string, startedBy: string): Promise<Run> {
  const run = await db<Run>("jaa_auto_start", { p_actor: actor });
  const job = work(app, run, startedBy);
  const edge = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (edge?.waitUntil) edge.waitUntil(job);
  else await job;
  return run;
}

/** The database's schedule. Registered outside the sign-in gate; only the cron secret opens it. */
export function registerJaaAutoJob(parent: Hono, app: Hono) {
  parent.post("/jobs/jaa-update", async (c) => {
    const no = requireInternalSecret(c.req.raw, { envKeys: ["FLEET_CRON_SECRET"], headerNames: ["X-Fleet-Cron-Secret"] });
    if (no) return no;
    try {
      return c.json(await start(app, "schedule", "Schedule"), 202);
    } catch (e) {
      if (e instanceof Refused) return c.json({ skipped: e.message });
      console.error("[jaa-auto] schedule", (e as Error)?.message);
      return c.json({ error: "JAA_SERVER_ERROR" }, 500);
    }
  });
}

// ---- Staff routes ------------------------------------------------------------------------------------------

export function registerJaaAutoRoutes(app: Hono) {
  const guard = jaaStaffOnly();
  const staff = (c: Context) => c.get("rbacUser") as RbacUser;
  const audit = (c: Context, action: string, details: string) =>
    logAdminAction({ actorId: staff(c).userId, actorName: staff(c).email, action, targetId: "jaa_auto", targetEmail: "", details });
  /** Do it, then answer with the whole page's fresh numbers. */
  const page = (act?: (c: Context, body: Rec) => Promise<string[] | void>) =>
    async (c: Context) => {
      try {
        const body = act ? ((await c.req.json().catch(() => ({}))) as Rec) : {};
        const said = await act?.(c, body);
        if (said) await audit(c, said[0], said[1]);
        return c.json(await db<Rec>("jaa_auto_overview"));
      } catch (e) {
        if (e instanceof Refused) return c.json({ error: "JAA_REFUSED", message: e.message }, e.status);
        console.error("[jaa-auto]", c.req.method, c.req.routePath, (e as Error)?.message);
        return c.json({ error: "JAA_SERVER_ERROR", message: "Couldn't do that. Try again." }, 500);
      }
    };
  const code = async () => String((await db<Rec>("jaa_auto_overview")).companyCode || "");

  app.get("/jaa-auto", guard, page());
  app.put("/jaa-auto/login", guard, page(async (c, b) => {
    await db("jaa_auto_login_save", { p_username: String(b.username ?? "").slice(0, 200), p_password: String(b.password ?? "").slice(0, 200), p_actor: staff(c).userId });
    return ["gas_card_login_save", "JAA login saved"];
  }));
  app.delete("/jaa-auto/login", guard, page(async (c) => {
    await db("jaa_auto_login_forget", { p_actor: staff(c).userId });
    return ["gas_card_login_forget", "JAA login removed, schedule off"];
  }));
  app.put("/jaa-auto/settings", guard, page(async (c, b) => {
    const times = (Array.isArray(b.times) ? b.times : []).map(String).slice(0, 10);
    await db("jaa_auto_settings_save", { p_on: b.scheduleOn === true, p_times: times, p_tell: b.tellFailed !== false, p_actor: staff(c).userId,
      p_wait: Number.isInteger(b.waitMinutes) ? b.waitMinutes : null });
    return ["gas_card_schedule", `${b.scheduleOn === true ? "On" : "Off"} at ${times.join(", ")}`];
  }));
  app.post("/jaa-auto/run", guard, page(async (c) => {
    const run = await start(app, staff(c).userId, staff(c).email.split("@")[0] || "Roam staff");
    return ["gas_card_update_now", `Update ${run.from} to ${run.to}`];
  }));
  app.post("/jaa-auto/payments/:receipt/share", guard, page(async (c, b) => {
    const receipt = c.req.param("receipt") as string;
    const shares = (Array.isArray(b.shares) ? b.shares : []) as Rec[];
    await db("gas_card_payment_share_out", { p_code: await code(), p_receipt: receipt, p_shares: shares, p_actor: staff(c).userId });
    return ["gas_card_payment_shared", `${receipt}: ${shares.map((s) => `${s.organizationId} ${s.amount}`).join(", ")}`];
  }));
  app.put("/jaa-auto/fee", guard, page(async (c, b) => {
    const month = String(b.fromMonth ?? "");
    const amount = Number(b.amount);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Refused("Pick the month it starts.", 422);
    if (b.amount === "" || b.amount == null || !Number.isFinite(amount) || amount < 0 || amount > 100000) throw new Refused("Enter an amount from 0 to 100,000.", 422);
    await db("gas_card_fee_save", { p_code: await code(), p_from: `${month}-01`, p_amount: amount, p_actor: staff(c).userId });
    return ["gas_card_fee", `J$${amount} per card a month from ${month}`];
  }));
}

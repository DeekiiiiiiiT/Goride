/**
 * Bank & Cards: reads what a bank or card line could be, and sorts lines. Shared by the bank routes
 * and by driver payments saved elsewhere, which look at the waiting lines again.
 */
import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import type { FleetTopup } from "./fuel_jaa_account.ts";
import type { StatementLineStatus } from "../../../packages/finance-core/src/bankStatementLines.ts";
import {
  sortStatementLines,
  type BillCandidate,
  type ConfirmedWeek,
  type SortAccount,
  type SortResult,
  type SortRule,
} from "../../../packages/finance-core/src/bankStatementSort.ts";
import { DRIVER_LOOK_AHEAD, DRIVER_LOOK_BACK, type DriverPool } from "../../../packages/finance-core/src/bankDriverMatch.ts";

export const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const LINE_COLUMNS =
  "id, account_id, upload_id, posted_on, description, display_text, amount, running_balance, kind, status, link_type, link_id, rule_id, suggestion, ignore_reason, decided_by, decided_at, review_note, difference_label, difference_amount, difference_note";

export type Row = Record<string, unknown>;

function fleet() {
  return getServiceClient();
}

export function addDays(ymd: string, days: number): string {
  const t = Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function weekLabel(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${day} ${d.getUTCDate()} ${mon}`;
}

/* ─────────────────────────────── loaders ─────────────────────────────── */

/** Gas card (JAA) top-ups this fleet saved, not reversed, not linked to a statement line yet. */
export async function loadGasTopups(orgId: string, from: string, to: string, used: Set<string>): Promise<FleetTopup[]> {
  const all = ((await kv.getByPrefix("fleet_fuel_topup:")) || []) as FleetTopup[];
  return all.filter(
    (t) =>
      t &&
      String(t.organizationId) === orgId &&
      !t.reversed &&
      String(t.date) >= from &&
      String(t.date) <= to &&
      !used.has(`fuel_topup:${t.id}`),
  );
}

export async function loadAccounts(orgId: string): Promise<Row[]> {
  const { data, error } = await fleet()
    .from("fleet_money_accounts")
    .select("id, kind, card_type, bank_name, nickname, last4, paid_from_account_id, is_active, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(`accounts: ${error.message}`);
  return data || [];
}

export function toSortAccount(a: Row): SortAccount {
  return {
    id: String(a.id),
    kind: a.kind === "card" ? "card" : "bank",
    last4: (a.last4 as string) || null,
    nickname: String(a.nickname || ""),
    bankName: (a.bank_name as string) || null,
    paidFromAccountId: (a.paid_from_account_id as string) || null,
  };
}

export async function loadRules(orgId: string): Promise<SortRule[]> {
  const { data, error } = await fleet()
    .from("fleet_statement_rules")
    .select("id, match_words, action, category, vendor_id, vendor_name, vehicle_ids, transfer_account_id")
    .eq("organization_id", orgId)
    .limit(1000);
  if (error) throw new Error(`rules: ${error.message}`);
  return (data || []).map((r: Row) => ({
    id: String(r.id),
    matchWords: String(r.match_words || ""),
    action: r.action as SortRule["action"],
    category: (r.category as string) || null,
    vendorId: (r.vendor_id as string) || null,
    vendorName: (r.vendor_name as string) || null,
    vehicleIds: Array.isArray(r.vehicle_ids) ? (r.vehicle_ids as string[]) : [],
    transferAccountId: (r.transfer_account_id as string) || null,
  }));
}

/** The database hands back at most 1,000 rows at a time. */
const LINK_PAGE = 1000;

async function readUsedLinksPage(orgId: string, after: string): Promise<Row[]> {
  let q = fleet()
    .from("fleet_statement_lines")
    .select("id, link_type, link_id")
    .eq("organization_id", orgId)
    .not("link_id", "is", null)
    .order("id", { ascending: true })
    .limit(LINK_PAGE);
  if (after) q = q.gt("id", after);
  const { data, error } = await q;
  if (error) throw new Error(`links: ${error.message}`);
  return (data || []) as Row[];
}

export const usedLinksTestHooks = { readPage: readUsedLinksPage };

/** Link ids already used by saved lines, so one bill / fill / week is never linked twice. */
export async function loadUsedLinks(orgId: string): Promise<Set<string>> {
  const used = new Set<string>();
  let after = "";
  for (;;) {
    const page = await usedLinksTestHooks.readPage(orgId, after);
    for (const r of page) used.add(`${r.link_type}:${r.link_id}`);
    if (page.length < LINK_PAGE) return used;
    after = String(page[page.length - 1].id);
  }
}

export async function loadBills(orgId: string, from: string, to: string, used: Set<string>): Promise<BillCandidate[]> {
  const docs = (await kv.getByPrefixForOrg("expense_doc:", orgId)) as Row[];
  return docs
    .filter((d) => String(d.organizationId || "") === orgId)
    .filter((d) => !String(d.id || "").startsWith("stmt-"))
    .filter((d) => !["draft", "rejected", "voided"].includes(String(d.status || "")))
    .filter((d) => {
      const day = String(d.incurredDate || "").slice(0, 10);
      return day >= from && day <= to;
    })
    .filter((d) => !used.has(`expense_doc:${d.id}`))
    .map((d) => ({
      id: String(d.id),
      date: String(d.incurredDate).slice(0, 10),
      amount: Number(d.netAmount) || 0,
      vendorName: String(d.vendorName || ""),
      description: String(d.description || ""),
      paid: ["paid", "partially_paid"].includes(String(d.status || "")),
    }));
}

export async function loadConfirmedWeeks(orgId: string, used: Set<string>): Promise<ConfirmedWeek[]> {
  // Same read as the Deposits tab (GET /fleet-bank-confirms). A narrower "fleet_bank_confirm:org:" prefix
  // misses the confirms table and returned nothing, so payouts never matched their weeks.
  const rows = ((await kv.getByPrefix("fleet_bank_confirm:")) || []) as Row[];
  const seen = new Set<string>();
  const out: ConfirmedWeek[] = [];
  for (const r of rows) {
    if (String(r.organizationId || "") !== orgId || r.status !== "confirmed") continue;
    const week = String(r.weekStartYmd || "");
    const platform = String(r.platform || "uber");
    const key = `${week}|${platform}`;
    if (!YMD.test(week) || seen.has(key) || used.has(`deposit_week:${key}`)) continue;
    seen.add(key);
    out.push({
      weekStartYmd: week,
      platform,
      amountReceived: Number(r.amountReceived) || 0,
      bankDateYmd: YMD.test(String(r.bankDateYmd || "")) ? String(r.bankDateYmd) : null,
    });
  }
  return out;
}

export async function loadPool(orgId: string, from: string, to: string, used: Set<string>) {
  const { data, error } = await getServiceClient().rpc("svc_bank_cards_match_pool", {
    p_org: orgId,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error(`match pool: ${error.message}`);
  const pool = (data || {}) as { fuel?: Row[]; tolls?: Row[] };
  return {
    fuel: (pool.fuel || [])
      .filter((f) => !used.has(`fuel_entry:${f.id}`))
      .map((f) => ({ id: String(f.id), date: String(f.date), amount: Number(f.amount) || 0, plate: String(f.vehicleId || "") })),
    tolls: (pool.tolls || [])
      .filter((t) => !used.has(`toll_topup:${t.id}`))
      .map((t) => ({ id: String(t.id), date: String(t.date), amount: Number(t.amount) || 0 })),
  };
}

/**
 * Driver payments and payouts the lines between two days could be. Records count from 45 days
 * before a line to 30 days after it; the database gives at most 200 days at a time.
 */
export async function loadDriverPool(orgId: string, firstDay: string, lastDay: string): Promise<DriverPool> {
  const codes = await fleet().rpc("svc_ensure_driver_codes", { p_org: orgId });
  if (codes.error) throw new Error(`driver codes: ${codes.error.message}`);
  const end = addDays(lastDay, DRIVER_LOOK_AHEAD);
  let out: DriverPool | null = null;
  for (let from = addDays(firstDay, -DRIVER_LOOK_BACK), n = 0; from <= end && n < 12; n++) {
    const last = addDays(from, 199);
    const to = last < end ? last : end;
    const { data, error } = await fleet().rpc("svc_bank_driver_match_pool", { p_org: orgId, p_from: from, p_to: to });
    if (error) throw new Error(`driver money: ${error.message}`);
    const part = data as DriverPool;
    // Each day range has its own payments; what drivers owe and their names are the same every time.
    out = out
      ? {
        ...part,
        collects: [...out.collects, ...part.collects],
        payouts: [...out.payouts, ...part.payouts],
        transfers: [...out.transfers, ...part.transfers],
      }
      : part;
    from = addDays(to, 1);
  }
  return out || { collects: [], payouts: [], transfers: [], owes: [], drivers: [], kept: [] };
}

/** Lines still waiting for an answer. */
export async function loadOpenLines(orgId: string, from: string, to: string): Promise<SortableLine[]> {
  const { data, error } = await fleet()
    .from("fleet_statement_lines")
    .select("id, account_id, posted_on, amount, description")
    .eq("organization_id", orgId)
    .in("status", ["to_review", "suggested"])
    .is("link_id", null)
    .gte("posted_on", from)
    .lte("posted_on", to)
    .order("posted_on", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`lines: ${error.message}`);
  return ((data || []) as Row[]).map((l) => ({
    id: String(l.id),
    accountId: String(l.account_id),
    postedOn: String(l.posted_on),
    amount: Number(l.amount),
    description: String(l.description || ""),
  }));
}

export type SortableLine = { id: string; accountId: string; postedOn: string; amount: number; description: string };

/** Everything the sorter needs for lines between from and to. */
export async function sortLines(
  orgId: string,
  lines: SortableLine[],
  /** Finds the company's own category name for bank fees. */
  resolveCategory?: (wanted: string) => Promise<string>,
): Promise<Map<string, SortResult>> {
  if (!lines.length) return new Map();
  const days = lines.map((l) => l.postedOn).sort();
  const from = addDays(days[0], -7);
  const to = addDays(days[days.length - 1], 7);
  const used = await loadUsedLinks(orgId);
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const [accounts, rules, bills, confirmedWeeks, pool, gasTopups, others, drivers, openLines] = await Promise.all([
    loadAccounts(orgId),
    loadRules(orgId),
    loadBills(orgId, from, to, used),
    loadConfirmedWeeks(orgId, used),
    span <= 120 ? loadPool(orgId, from, to, used) : Promise.resolve({ fuel: [], tolls: [] }),
    loadGasTopups(orgId, from, to, used),
    fleet()
      .from("fleet_statement_lines")
      .select("id, account_id, posted_on, amount, description, status")
      .eq("organization_id", orgId)
      .eq("kind", "card_payment")
      .is("link_id", null)
      .gte("posted_on", from)
      .lte("posted_on", to)
      .limit(2000),
    loadDriverPool(orgId, days[0], days[days.length - 1]),
    loadOpenLines(orgId, addDays(days[0], -30), addDays(days[days.length - 1], 30)),
  ]);
  if (others.error) throw new Error(`card payments: ${others.error.message}`);
  const ids = new Set(lines.map((l) => l.id));
  const otherLines = ((others.data || []) as Row[])
    .filter((o) => !ids.has(String(o.id)))
    .map((o) => ({
      id: String(o.id),
      accountId: String(o.account_id),
      postedOn: String(o.posted_on),
      amount: Number(o.amount),
      description: String(o.description || ""),
      status: o.status as StatementLineStatus,
    }));
  const result = sortStatementLines(lines, {
    accounts: accounts.map(toSortAccount),
    rules,
    bills,
    fuel: pool.fuel,
    tolls: pool.tolls,
    gasTopups: gasTopups.map((t) => ({ id: String(t.id), date: String(t.date), amount: Number(t.amount) || 0 })),
    confirmedWeeks,
    otherLines,
    drivers,
    openLines: openLines.filter((l) => !ids.has(l.id)),
  });
  // Bank fee suggestions use the real category name.
  if (!resolveCategory) return result;
  let bankCategory: string | null = null;
  for (const r of result.values()) {
    const s = r.suggestion;
    if (s && s.type === "record" && s.source === "bank_fee") {
      bankCategory = bankCategory ?? (await resolveCategory(s.category));
      s.category = bankCategory;
    }
  }
  return result;
}

/* ─────────────────────────────── saved lines ─────────────────────────────── */

export async function getLine(orgId: string, id: string): Promise<Row | null> {
  const { data, error } = await fleet()
    .from("fleet_statement_lines")
    .select(LINE_COLUMNS)
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function setLine(orgId: string, id: string, patch: Row, onlyIf?: { statuses?: string[]; noLink?: boolean }) {
  let q = fleet().from("fleet_statement_lines").update(patch).eq("organization_id", orgId).eq("id", id);
  if (onlyIf?.statuses) q = q.in("status", onlyIf.statuses);
  if (onlyIf?.noLink) q = q.is("link_id", null);
  const { data, error } = await q.select("id");
  if (error) {
    // RECON-03: one bank line per record (unique index statement_lines_one_line_per_link).
    if ((error as { code?: string }).code === "23505") throw new AlreadyLinkedError();
    throw new Error(error.message);
  }
  return (data || []).length > 0;
}

export class AlreadyLinkedError extends Error {
  constructor() {
    super("That is already linked to another bank line.");
  }
}

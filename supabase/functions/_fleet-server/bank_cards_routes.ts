/**
 * Bank & Cards (docs/bank-and-cards-plan.md §5) — fleet-ops.
 *
 * Every line of a bank or card statement is saved and sorted. A line is proof, never a second
 * set of books: spending only counts once it is a bill, fuel fill or toll. "Record expense"
 * goes through the Expense Hub create route itself, so approvals, journals and the ledger stay
 * exactly as they are for a bill typed by hand.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { getServiceClient } from "./service_client.ts";
import { getOrgId } from "./org_scope.ts";
import {
  effectiveRole,
  hasPermission,
  requireAnyPermission,
  requireAuth,
  requirePermission,
  type RbacUser,
} from "./rbac_middleware.ts";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import { mergeCategoryCatalog } from "./platform_vendor_routes.ts";
import { logAdminAction } from "./audit_log.ts";
import { appendCanonicalLedgerEvents, deleteCanonicalLedgerBySource } from "./ledger_canonical.ts";
import type { FleetTopup } from "./fuel_jaa_account.ts";
import {
  checkBalance,
  fingerprintAll,
  friendlyDescription,
  guessKind,
  isGasCardTopupText,
  matchWords,
  round2,
  ruleWords,
  type ParsedStatementLine,
  type StatementLineStatus,
} from "../../../packages/finance-core/src/bankStatementLines.ts";
import {
  ruleMatches,
  sortStatementLines,
  type BillCandidate,
  type ConfirmedWeek,
  type SortAccount,
  type SortResult,
  type SortRule,
  type Suggestion,
} from "../../../packages/finance-core/src/bankStatementSort.ts";
import { olderUploadsToShow } from "../../../packages/finance-core/src/bankOlderUploads.ts";

const PREFIX = `${OPS_HTTP_PREFIX}/bank-cards`;
const VIEW = ["transactions.view", "expenses.view"] as const;
const EDIT = "transactions.edit";
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 5000;
const LINE_COLUMNS =
  "id, account_id, upload_id, posted_on, description, display_text, amount, running_balance, kind, status, link_type, link_id, rule_id, suggestion, ignore_reason, decided_by, decided_at, review_note, difference_label, difference_amount, difference_note";

type Row = Record<string, unknown>;

function fleet() {
  return getServiceClient();
}

function actor(c: Context): string {
  const u = c.get("rbacUser") as RbacUser | undefined;
  return u?.userId || "unknown";
}

function may(c: Context, permission: string): boolean {
  const u = c.get("rbacUser") as RbacUser | undefined;
  // deno-lint-ignore no-explicit-any
  return Boolean(u && hasPermission(effectiveRole(u), permission as any));
}

function bad(c: Context, message: string, status = 400) {
  return c.json({ error: message }, status as 400);
}

function addDays(ymd: string, days: number): string {
  const t = Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

function weekLabel(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${day} ${d.getUTCDate()} ${mon}`;
}

/* ─────────────────────────────── loaders ─────────────────────────────── */

/** Gas card (JAA) top-ups this fleet saved, not reversed, not linked to a statement line yet. */
async function loadGasTopups(orgId: string, from: string, to: string, used: Set<string>): Promise<FleetTopup[]> {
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

async function loadAccounts(orgId: string): Promise<Row[]> {
  const { data, error } = await fleet()
    .from("fleet_money_accounts")
    .select("id, kind, card_type, bank_name, nickname, last4, paid_from_account_id, is_active, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(`accounts: ${error.message}`);
  return data || [];
}

function toSortAccount(a: Row): SortAccount {
  return {
    id: String(a.id),
    kind: a.kind === "card" ? "card" : "bank",
    last4: (a.last4 as string) || null,
    nickname: String(a.nickname || ""),
    bankName: (a.bank_name as string) || null,
    paidFromAccountId: (a.paid_from_account_id as string) || null,
  };
}

async function loadRules(orgId: string): Promise<SortRule[]> {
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

/** Link ids already used by saved lines, so one bill / fill / week is never linked twice. */
async function loadUsedLinks(orgId: string): Promise<Set<string>> {
  const { data, error } = await fleet()
    .from("fleet_statement_lines")
    .select("link_type, link_id")
    .eq("organization_id", orgId)
    .not("link_id", "is", null)
    .limit(20000);
  if (error) throw new Error(`links: ${error.message}`);
  return new Set((data || []).map((r: Row) => `${r.link_type}:${r.link_id}`));
}

async function loadBills(orgId: string, from: string, to: string, used: Set<string>): Promise<BillCandidate[]> {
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

async function loadConfirmedWeeks(orgId: string, used: Set<string>): Promise<ConfirmedWeek[]> {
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

async function loadPool(orgId: string, from: string, to: string, used: Set<string>) {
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

/** Bank fees → the real category list ("Bank fees" or "Bank charges"), else "Other". */
async function resolveCategory(wanted: string): Promise<string> {
  try {
    const items = await mergeCategoryCatalog();
    const values = items.map((c) => String(c.value || ""));
    const exact = values.find((v) => v.toLowerCase() === wanted.toLowerCase());
    if (exact) return exact;
    if (/bank/i.test(wanted)) {
      const bank = values.find((v) => /bank/i.test(v));
      if (bank) return bank;
    }
    return values.find((v) => /^other/i.test(v)) || "Other";
  } catch {
    return wanted;
  }
}

type SortableLine = { id: string; accountId: string; postedOn: string; amount: number; description: string };

/** Everything the sorter needs for lines between from and to. */
async function sortLines(orgId: string, lines: SortableLine[]): Promise<Map<string, SortResult>> {
  if (!lines.length) return new Map();
  const days = lines.map((l) => l.postedOn).sort();
  const from = addDays(days[0], -7);
  const to = addDays(days[days.length - 1], 7);
  const used = await loadUsedLinks(orgId);
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const [accounts, rules, bills, confirmedWeeks, pool, gasTopups, others] = await Promise.all([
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
  ]);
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
  });
  // Bank fee suggestions use the real category name.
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

/* ─────────────────────────────── line actions ─────────────────────────────── */

async function getLine(orgId: string, id: string): Promise<Row | null> {
  const { data, error } = await fleet()
    .from("fleet_statement_lines")
    .select(LINE_COLUMNS)
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function setLine(orgId: string, id: string, patch: Row, onlyIf?: { statuses?: string[]; noLink?: boolean }) {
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

class AlreadyLinkedError extends Error {
  constructor() {
    super("That is already linked to another bank line.");
  }
}

const DIFF_LABELS = new Set(["timing", "correction", "look_into"]);

/** Write who unlinked or put back a bank line, when, what it pointed at, and why (RECON-07). */
async function logLineChange(c: Context, orgId: string, line: Row, what: string, why: string) {
  const u = c.get("rbacUser") as RbacUser | undefined;
  await logAdminAction({
    actorId: String(u?.userId || "unknown"),
    actorName: String(u?.email || u?.userId || "unknown"),
    action: what,
    targetId: orgId,
    targetEmail: "N/A",
    details: `Bank line ${line.id} (${String(line.posted_on || "").slice(0, 10)}, ${line.amount}) was ${line.status}${line.link_type ? ` to ${line.link_type} ${line.link_id}` : ""}. ${why}`.slice(0, 1000),
  }).catch(() => {});
}

/** Ledger id for a bank line marked as other business income (LEDGER-01). */
function incomeLedgerSourceId(lineId: string): string {
  return `bank_line:${lineId}`;
}

/** Post a bank line marked as other business income to the profit ledger, once. */
async function postIncomeLine(c: Context, orgId: string, line: Row): Promise<void> {
  const id = String(line.id);
  const amount = Math.abs(Number(line.amount) || 0);
  const date = String(line.posted_on || "").slice(0, 10);
  if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const r = await appendCanonicalLedgerEvents([{
    idempotencyKey: `${incomeLedgerSourceId(id)}|other_income`,
    date,
    driverId: "fleet",
    eventType: "other_income",
    direction: "inflow",
    netAmount: amount,
    grossAmount: amount,
    currency: "JMD",
    sourceType: "statement",
    sourceId: incomeLedgerSourceId(id),
    category: "Other Income",
    description: String(line.display_text || line.description || "Other business income").slice(0, 200),
    metadata: { bankLineId: id, accountId: line.account_id ?? null, recognitionBasis: "bank_posted_date" },
    organizationId: orgId,
  }], c);
  if (r.failed > 0) throw new Error("Could not add this income to your books. Try again.");
}

async function saveRule(orgId: string, c: Context, description: string, rule: Partial<SortRule> & { action: SortRule["action"] }) {
  const words = ruleWords(description) || matchWords(description);
  if (!words) return null;
  const { data, error } = await fleet()
    .from("fleet_statement_rules")
    .upsert(
      {
        organization_id: orgId,
        match_words: words,
        action: rule.action,
        category: rule.category ?? null,
        vendor_id: rule.vendorId ?? null,
        vendor_name: rule.vendorName ?? null,
        vehicle_ids: rule.vehicleIds ?? [],
        transfer_account_id: rule.transferAccountId ?? null,
        created_by: actor(c),
      },
      { onConflict: "organization_id,match_words" },
    )
    .select("id")
    .single();
  if (error) throw new Error(`rule: ${error.message}`);
  return String(data.id);
}

async function bumpRule(ruleId: string | null | undefined) {
  if (!ruleId) return;
  const { data } = await fleet().from("fleet_statement_rules").select("times_used").eq("id", ruleId).maybeSingle();
  if (!data) return;
  await fleet().from("fleet_statement_rules").update({ times_used: (Number(data.times_used) || 0) + 1 }).eq("id", ruleId);
}

/** A new rule reaches lines that are still waiting: record → suggested, others act at once. */
async function applyRuleToWaiting(orgId: string, ruleId: string) {
  const rules = await loadRules(orgId);
  const rule = rules.find((r) => r.id === ruleId);
  if (!rule) return 0;
  const { data } = await fleet()
    .from("fleet_statement_lines")
    .select("id, description, amount")
    .eq("organization_id", orgId)
    .eq("status", "to_review")
    .limit(2000);
  let changed = 0;
  for (const l of (data || []) as Row[]) {
    if (!ruleMatches(rule, String(l.description || ""))) continue;
    if (rule.action === "record" && Number(l.amount) >= 0) continue;
    const patch: Row =
      rule.action === "ignore"
        ? { status: "not_business", rule_id: rule.id, ignore_reason: "Rule", decided_by: "roam", decided_at: new Date().toISOString() }
        : rule.action === "transfer"
          ? { status: "transfer", rule_id: rule.id, decided_by: "roam", decided_at: new Date().toISOString() }
          : {
              status: "suggested",
              rule_id: rule.id,
              suggestion: {
                type: "record",
                source: "rule",
                ruleId: rule.id,
                category: rule.category || "Other",
                vendorId: rule.vendorId,
                vendorName: rule.vendorName,
                vehicleIds: rule.vehicleIds,
              } satisfies Suggestion,
            };
    if (await setLine(orgId, String(l.id), patch, { statuses: ["to_review"] })) changed++;
  }
  return changed;
}

type RecordInput = {
  category: string;
  vendorId?: string | null;
  vendorName?: string | null;
  description: string;
  vehicleIds: string[];
  note?: string;
  ruleId?: string | null;
};

/** Calls an Expense Hub route as the same person (same checks as doing it by hand). */
async function hubPost(app: Hono, c: Context, path: string, body: unknown) {
  const url = new URL(c.req.url);
  url.pathname = url.pathname.replace(/\/bank-cards\/.*$/, `/expense-hub${path}`);
  url.search = "";
  const headers = new Headers(c.req.raw.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  const res = await app.request(url.toString(), { method: "POST", headers, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as { error?: string; data?: Row };
  return { res, json };
}

/** Makes the bill through the Expense Hub route (same checks as a bill typed by hand). */
async function recordLine(app: Hono, c: Context, orgId: string, line: Row, input: RecordInput) {
  const amount = round2(Math.abs(Number(line.amount)));
  if (!(Number(line.amount) < 0)) return { ok: false as const, status: 400, error: "Only money going out can be recorded as an expense." };
  if (!input.category) return { ok: false as const, status: 400, error: "Pick what it was for." };

  // Claim the line first: a second click finds it already taken.
  const claimed = await setLine(
    orgId,
    String(line.id),
    { decided_by: actor(c), decided_at: new Date().toISOString(), link_type: "expense_doc", link_id: "pending" },
    { statuses: ["to_review", "suggested"], noLink: true },
  );
  if (!claimed) return { ok: false as const, status: 409, error: "This payment was already handled." };

  const release = () =>
    setLine(orgId, String(line.id), { link_type: null, link_id: null, decided_by: null, decided_at: null });

  try {
    // Re-use a bill already made for this line (a retry after a lost answer); a voided one gets a fresh id.
    let docId = `stmt-${line.id}`;
    const existing = (await kv.get(`expense_doc:${docId}`)) as Row | null;
    if (existing && String(existing.organizationId || "") === orgId && !["voided", "rejected"].includes(String(existing.status))) {
      // A paid-now bill whose payment step failed is left "submitted": finish approving and paying it.
      let status = String(existing.status);
      if (existing.paidNow && may(c, "expenses.pay") && ["draft", "submitted", "approved", "posted"].includes(status)) {
        if (status !== "approved" && status !== "posted") {
          const a = await hubPost(app, c, `/documents/${encodeURIComponent(docId)}/approve`, {});
          if (!a.res.ok) {
            await release();
            return { ok: false as const, status: a.res.status >= 400 ? a.res.status : 500, error: a.json.error || "Could not approve the bill." };
          }
        }
        const p = await hubPost(app, c, `/documents/${encodeURIComponent(docId)}/payments`, {
          amount: Number(existing.netAmount) || amount,
          paymentDate: String(existing.incurredDate || line.posted_on),
          paymentMethod: String(existing.paymentMethod || "Bank Transfer"),
          reference: String(existing.reference || ""),
          idempotencyKey: `stmt-pay:${docId}`,
        });
        if (!p.res.ok || !p.json.data) {
          await release();
          return { ok: false as const, status: p.res.status >= 400 ? p.res.status : 500, error: p.json.error || "Could not pay the bill." };
        }
        status = String(p.json.data.status || "paid");
      }
      await setLine(orgId, String(line.id), {
        status: "recorded",
        link_id: docId,
        rule_id: input.ruleId ?? line.rule_id ?? null,
        suggestion: null,
      });
      return { ok: true as const, docId, status };
    }
    if (existing) docId = `stmt-${line.id}-${Date.now()}`;

    const [{ data: account }, { data: upload }] = await Promise.all([
      fleet().from("fleet_money_accounts").select("kind, nickname, last4").eq("id", String(line.account_id)).maybeSingle(),
      fleet().from("fleet_statement_uploads").select("file_key, file_name, uploaded_at").eq("id", String(line.upload_id)).maybeSingle(),
    ]);
    const paidBy = account ? `${account.nickname}${account.last4 ? ` ••${account.last4}` : ""}` : "Bank statement";
    const canPay = may(c, "expenses.pay");
    const body = {
      id: docId,
      description: input.description.trim() || String(line.display_text || "Expense"),
      category: input.category,
      vendorId: input.vendorId || undefined,
      vendorName: input.vendorName || undefined,
      incurredDate: String(line.posted_on),
      currency: "JMD",
      grossAmount: amount,
      taxAmount: 0,
      netAmount: amount,
      vehicleIds: input.vehicleIds,
      paymentMethod: account?.kind === "card" ? "Credit Card" : "Bank Transfer",
      reference: paidBy,
      paymentDate: String(line.posted_on),
      receipts: upload?.file_key
        ? [{ url: String(upload.file_key), fileName: String(upload.file_name || "Statement"), uploadedAt: String(upload.uploaded_at || new Date().toISOString()) }]
        : [],
      notes: [input.note?.trim(), `From statement: ${line.description} (${paidBy})`].filter(Boolean).join("\n"),
      paidNow: canPay,
      submit: !canPay,
    };
    const url = new URL(c.req.url);
    url.pathname = url.pathname.replace(/\/bank-cards\/.*$/, "/expense-hub/documents");
    url.search = "";
    const headers = new Headers(c.req.raw.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    const res = await app.request(url.toString(), { method: "POST", headers, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { error?: string; data?: Row };
    if (!res.ok || !json.data) {
      await release();
      return { ok: false as const, status: res.status >= 400 ? res.status : 500, error: json.error || "Could not save the expense." };
    }
    await setLine(orgId, String(line.id), {
      status: "recorded",
      link_type: "expense_doc",
      link_id: docId,
      rule_id: input.ruleId ?? line.rule_id ?? null,
      suggestion: null,
    });
    await bumpRule(input.ruleId ?? (line.rule_id as string | null));
    return { ok: true as const, docId, status: String(json.data.status || "") };
  } catch (err) {
    await release();
    throw err;
  }
}

type LinkDifference = { label?: string; note?: string };

async function linkLine(orgId: string, c: Context, line: Row, linkType: string, linkId: string, diff?: LinkDifference) {
  // The record's own amount, to compare with the bank line (RECON-06).
  let recordAmount: number | null = null;
  if (linkType === "deposit_week") {
    const [week, platform] = linkId.split("|");
    if (!YMD.test(week || "") || !platform) return { ok: false as const, error: "Pick a week." };
    const key = `fleet_bank_confirm:org:${orgId}:${week}:${platform}`;
    const confirm = (await kv.get(key)) as Row | null;
    if (!confirm || confirm.status !== "confirmed") return { ok: false as const, error: "Confirm that week first." };
    recordAmount = Number(confirm.amountReceived);
  } else if (linkType === "expense_doc") {
    const doc = (await kv.get(`expense_doc:${linkId}`)) as Row | null;
    if (!doc || String(doc.organizationId || "") !== orgId) return { ok: false as const, error: "That bill was not found." };
    if (["voided", "rejected"].includes(String(doc.status))) return { ok: false as const, error: "That bill was voided." };
    recordAmount = Number(doc.amount);
  } else if (linkType === "fuel_entry") {
    const f = (await kv.get(`fuel_entry:${linkId}`)) as Row | null;
    if (!f || String(f.organizationId || "") !== orgId) return { ok: false as const, error: "That fuel fill was not found." };
    recordAmount = Number(f.amount);
  } else if (linkType === "fuel_topup") {
    const g = (await kv.get(`fleet_fuel_topup:${linkId}`)) as FleetTopup | null;
    if (!g || g.organizationId !== orgId) return { ok: false as const, error: "That gas card top-up was not found." };
    if (g.reversed) return { ok: false as const, error: "That gas card top-up was reversed." };
    recordAmount = Number(g.amount);
  } else if (linkType === "toll_topup") {
    if (!UUID.test(linkId)) return { ok: false as const, error: "Pick the toll top-up." };
    // The toll area is not on the API; read it the way the matcher does (svc_bank_cards_match_pool).
    const day = String(line.posted_on || "").slice(0, 10);
    const { data, error } = await getServiceClient().rpc("svc_bank_cards_match_pool", { p_org: orgId, p_from: addDays(day, -30), p_to: addDays(day, 30) });
    if (error) throw new Error(`match pool: ${error.message}`);
    const toll = (((data || {}) as { tolls?: Row[] }).tolls || []).find((x) => String(x.id) === linkId);
    if (!toll) return { ok: false as const, error: "That toll top-up was not found within a month of this payment." };
    recordAmount = Number(toll.amount);
  } else {
    return { ok: false as const, error: "Unknown link." };
  }
  const gap = Number.isFinite(recordAmount) ? Math.round((Math.abs(Number(line.amount)) - Math.abs(Number(recordAmount))) * 100) / 100 : 0;
  const label = String(diff?.label || "");
  const note = String(diff?.note || "").trim().slice(0, 300);
  if (Math.abs(gap) >= 0.01 && (!DIFF_LABELS.has(label) || note.length < 3)) {
    return {
      ok: false as const,
      error: `The amounts are ${Math.abs(gap).toFixed(2)} apart. Pick why (timing, correction or look into) and say a few words.`,
      code: "DIFFERENCE_REASON_REQUIRED",
      difference: gap,
    };
  }
  const used = await loadUsedLinks(orgId);
  if (used.has(`${linkType}:${linkId}`)) return { ok: false as const, error: "That is already linked to another payment." };
  let ok = false;
  try {
    ok = await setLine(
      orgId,
      String(line.id),
      {
        status: "linked",
        link_type: linkType,
        link_id: linkId,
        suggestion: null,
        review_note: null,
        difference_label: Math.abs(gap) >= 0.01 ? label : null,
        difference_amount: Math.abs(gap) >= 0.01 ? gap : null,
        difference_note: Math.abs(gap) >= 0.01 ? note : null,
        decided_by: actor(c),
        decided_at: new Date().toISOString(),
      },
      { statuses: ["to_review", "suggested"] },
    );
  } catch (e) {
    if (e instanceof AlreadyLinkedError) return { ok: false as const, error: e.message };
    throw e;
  }
  return ok ? { ok: true as const } : { ok: false as const, error: "This payment was already handled." };
}

/** Words for the row: "Fuel fill · 5404LK", "Uber · week of Mon 30 Nov", "Bill: Brake pads". */
type DriverPayment = {
  id: string;
  driverId: string;
  driverName: string;
  weekAnchor: string;
  amount: number;
  method: string;
  reference: string;
  loggedOn: string;
};

/** Driver payments logged in Roam (settlement "collect"), with the driver's name. Reversed ones are left out. */
async function loadDriverPayments(orgId: string, opts: { ids?: string[]; amountMinor?: number; from?: string; to?: string }): Promise<DriverPayment[]> {
  let q = fleet()
    .from("settlement_movements")
    .select("id, driver_id, period_anchor, kind, status, amount_minor, method, reference, created_at")
    .eq("organization_id", orgId)
    .eq("kind", "collect")
    .eq("status", "posted");
  if (opts.ids) q = q.in("id", opts.ids);
  if (opts.amountMinor != null) q = q.eq("amount_minor", opts.amountMinor);
  if (opts.from) q = q.gte("created_at", `${opts.from}T00:00:00Z`);
  if (opts.to) q = q.lte("created_at", `${opts.to}T23:59:59Z`);
  const { data, error } = await q.limit(200);
  if (error) throw new Error(`driver payments: ${error.message}`);
  const rows = (data || []) as Row[];
  if (!rows.length) return [];
  const ids = rows.map((r) => String(r.id));
  const [{ data: rev }, { data: drivers }] = await Promise.all([
    fleet().from("settlement_movements").select("reverses_movement_id").eq("organization_id", orgId).in("reverses_movement_id", ids),
    fleet().from("fleet_drivers").select("id, name").eq("organization_id", orgId).in("id", [...new Set(rows.map((r) => String(r.driver_id)))]),
  ]);
  const reversed = new Set(((rev || []) as Row[]).map((r) => String(r.reverses_movement_id)));
  const names = new Map(((drivers || []) as Row[]).map((d) => [String(d.id), String(d.name || "")]));
  return rows
    .filter((r) => !reversed.has(String(r.id)))
    .map((r) => ({
      id: String(r.id),
      driverId: String(r.driver_id),
      driverName: names.get(String(r.driver_id)) || "Driver",
      weekAnchor: String(r.period_anchor || "").slice(0, 10),
      amount: round2(Number(r.amount_minor) / 100),
      method: String(r.method || ""),
      reference: String(r.reference || ""),
      loggedOn: String(r.created_at || "").slice(0, 10),
    }));
}

async function linkLabels(orgId: string, rows: Row[]): Promise<Map<string, { label: string; billStatus?: string }>> {
  const out = new Map<string, { label: string; billStatus?: string }>();
  const fuelIds = rows.filter((r) => r.link_type === "fuel_entry").map((r) => String(r.link_id));
  const fuel = new Map<string, string>();
  if (fuelIds.length) {
    const { data } = await fleet().from("fleet_fuel_entries").select("id, vehicle_id").eq("organization_id", orgId).in("id", fuelIds);
    for (const f of (data || []) as Row[]) fuel.set(String(f.id), String(f.vehicle_id || ""));
  }
  const accounts = new Map((await loadAccounts(orgId)).map((a) => [String(a.id), a]));
  const payIds = rows.filter((r) => r.link_type === "driver_payment" && r.link_id).map((r) => String(r.link_id));
  const pays = new Map(
    (payIds.length ? await loadDriverPayments(orgId, { ids: payIds }) : []).map((p) => [p.id, p]),
  );
  for (const r of rows) {
    const id = String(r.id);
    const lt = r.link_type as string | null;
    const li = String(r.link_id || "");
    if (lt === "fuel_entry") out.set(id, { label: `Fuel fill${fuel.get(li) ? ` · ${fuel.get(li)}` : ""}` });
    else if (lt === "toll_topup") out.set(id, { label: "Toll top-up" });
    else if (lt === "fuel_topup") {
      const t = (await kv.get(`fleet_fuel_topup:${li}`)) as FleetTopup | null;
      out.set(id, { label: t ? `Gas card top-up · ${weekLabel(String(t.date))}${t.reversed ? " (reversed)" : ""}` : "Gas card top-up" });
    }
    else if (lt === "deposit_week") {
      const [week, platform] = li.split("|");
      const p = platform === "indrive" ? "InDrive" : platform === "roam" ? "Roam" : "Uber";
      out.set(id, { label: YMD.test(week || "") ? `${p} · week of ${weekLabel(week)}` : p });
    } else if (lt === "expense_doc" && li && li !== "pending") {
      const doc = (await kv.get(`expense_doc:${li}`)) as Row | null;
      if (doc) {
        out.set(id, {
          label: r.status === "recorded" ? String(doc.category || "Expense") : `Bill: ${doc.description || doc.vendorName || "Expense"}`,
          billStatus: String(doc.status || ""),
        });
      }
    } else if (lt === "driver_payment") {
      const pay = pays.get(li);
      out.set(id, {
        label: pay
          ? `Driver payment · ${pay.driverName} · week of ${weekLabel(pay.weekAnchor)}`
          : "Driver payment (reversed or removed in the cash wallet)",
      });
    } else if (lt === "cash_lodged") {
      out.set(id, { label: "Cash you lodged" });
    } else if (r.status === "transfer") {
      const other = rows.find((o) => String(o.id) === li);
      const acct = other ? accounts.get(String(other.account_id)) : null;
      out.set(id, { label: acct ? `With ${acct.nickname}` : "Between your accounts" });
    }
  }
  return out;
}

function toClientLine(r: Row, label?: { label: string; billStatus?: string }) {
  return {
    id: String(r.id),
    accountId: String(r.account_id),
    uploadId: String(r.upload_id),
    postedOn: String(r.posted_on),
    description: String(r.description),
    displayText: String(r.display_text),
    amount: Number(r.amount),
    runningBalance: r.running_balance == null ? null : Number(r.running_balance),
    kind: r.kind,
    status: r.status,
    linkType: r.link_type ?? null,
    linkId: r.link_id ?? null,
    linkLabel: label?.label ?? null,
    billStatus: label?.billStatus ?? null,
    ruleId: r.rule_id ?? null,
    ruleWords: ruleWords(String(r.description || "")) || matchWords(String(r.description || "")),
    looksLikeGasTopup: Number(r.amount) < 0 && isGasCardTopupText(String(r.description || "")),
    suggestion: r.suggestion ?? null,
    ignoreReason: r.ignore_reason ?? null,
    decidedBy: r.decided_by ?? null,
    decidedAt: r.decided_at ?? null,
    reviewNote: r.review_note ?? null,
    differenceLabel: r.difference_label ?? null,
    differenceAmount: r.difference_amount == null ? null : Number(r.difference_amount),
    differenceNote: r.difference_note ?? null,
  };
}

/* ─────────────────────────────── routes ─────────────────────────────── */

export function registerBankCardsRoutes(app: Hono) {
  const view = [requireAuth(), requireAnyPermission(...VIEW)];
  const edit = [requireAuth(), requirePermission(EDIT)];

  const guard = (fn: (c: Context, orgId: string) => Promise<Response>) => async (c: Context) => {
    const orgId = getOrgId(c);
    if (!orgId) return c.json({ error: "ORG_REQUIRED" }, 400);
    try {
      return await fn(c, orgId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[bank-cards]", c.req.method, c.req.path, message);
      return c.json({ error: message }, 500);
    }
  };

  /* Accounts */
  app.get(`${PREFIX}/accounts`, ...view, guard(async (c, orgId) => {
    const accounts = await loadAccounts(orgId);
    const { data } = await fleet()
      .from("fleet_statement_uploads")
      .select("account_id, period_to")
      .eq("organization_id", orgId)
      .order("period_to", { ascending: false })
      .limit(500);
    const last = new Map<string, string>();
    for (const u of (data || []) as Row[]) {
      const k = String(u.account_id);
      if (u.period_to && !last.has(k)) last.set(k, String(u.period_to));
    }
    return c.json({
      items: accounts.map((a) => ({
        id: a.id,
        kind: a.kind,
        cardType: a.card_type ?? null,
        bankName: a.bank_name,
        nickname: a.nickname,
        last4: a.last4 ?? null,
        paidFromAccountId: a.paid_from_account_id ?? null,
        isActive: a.is_active !== false,
        statementUpTo: last.get(String(a.id)) ?? null,
      })),
    });
  }));

  const readAccountBody = async (b: Row, orgId: string) => {
    const kind = b.kind === "card" ? "card" : b.kind === "bank" ? "bank" : null;
    const cardType = kind === "card" ? (b.cardType === "debit" ? "debit" : "credit") : null;
    const bankName = String(b.bankName || "").trim().slice(0, 60);
    const nickname = String(b.nickname || "").trim().slice(0, 60);
    const last4 = String(b.last4 || "").trim();
    const paidFrom = b.paidFromAccountId ? String(b.paidFromAccountId) : null;
    if (!kind) return { error: "Pick bank account or card." };
    if (!bankName) return { error: "Enter the bank." };
    if (!nickname) return { error: "Enter a nickname." };
    if (last4 && !/^\d{4}$/.test(last4)) return { error: "Enter only the last 4 digits." };
    if (paidFrom) {
      const { data } = await fleet().from("fleet_money_accounts").select("id").eq("organization_id", orgId).eq("id", paidFrom).maybeSingle();
      if (!data) return { error: "Pick the account that pays this card." };
    }
    return {
      row: {
        kind,
        card_type: cardType,
        bank_name: bankName,
        nickname,
        last4: last4 || null,
        paid_from_account_id: cardType === "credit" ? paidFrom : null,
      },
    };
  };

  app.post(`${PREFIX}/accounts`, ...edit, guard(async (c, orgId) => {
    const r = await readAccountBody((await c.req.json().catch(() => ({}))) as Row, orgId);
    if ("error" in r) return bad(c, r.error!);
    const { data, error } = await fleet()
      .from("fleet_money_accounts")
      .insert({ ...r.row, organization_id: orgId, created_by: actor(c) })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return c.json({ success: true, id: data.id });
  }));

  app.patch(`${PREFIX}/accounts/:id`, ...edit, guard(async (c, orgId) => {
    const id = c.req.param("id");
    const raw = (await c.req.json().catch(() => ({}))) as Row;
    if (Object.keys(raw).length === 1 && typeof raw.isActive === "boolean") {
      const ok = await fleet().from("fleet_money_accounts").update({ is_active: raw.isActive, updated_at: new Date().toISOString() }).eq("organization_id", orgId).eq("id", id).select("id");
      if (ok.error) throw new Error(ok.error.message);
      return (ok.data || []).length ? c.json({ success: true }) : bad(c, "Account not found", 404);
    }
    const r = await readAccountBody(raw, orgId);
    if ("error" in r) return bad(c, r.error!);
    if (r.row.paid_from_account_id === id) return bad(c, "A card can't pay itself.");
    const ok = await fleet().from("fleet_money_accounts").update({ ...r.row, updated_at: new Date().toISOString() }).eq("organization_id", orgId).eq("id", id).select("id");
    if (ok.error) throw new Error(ok.error.message);
    return (ok.data || []).length ? c.json({ success: true }) : bad(c, "Account not found", 404);
  }));

  /* Statements */
  app.get(`${PREFIX}/statements`, ...view, guard(async (c, orgId) => {
    const { data, error } = await fleet()
      .from("fleet_statement_uploads")
      .select("id, account_id, file_key, file_name, format, period_from, period_to, balance_check, off_by, line_count, lines_skipped, money_in, money_out, uploaded_by, uploaded_at")
      .eq("organization_id", orgId)
      .order("uploaded_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    const bankIds = new Set((await loadAccounts(orgId)).filter((a) => a.kind === "bank").map((a) => String(a.id)));
    // Older uploads (before Bank & Cards): only the Uber payouts were kept.
    const { data: older } = await fleet()
      .from("fleet_bank_statements")
      .select("id, file_name, created_at, payload_json")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100);
    return c.json({
      items: (data || []).map((u: Row) => ({
        id: u.id,
        accountId: u.account_id,
        fileUrl: u.file_key ?? null,
        fileName: u.file_name,
        format: u.format,
        periodFrom: u.period_from,
        periodTo: u.period_to,
        balanceCheck: u.balance_check,
        offBy: Number(u.off_by) || 0,
        lineCount: u.line_count,
        linesSkipped: u.lines_skipped,
        moneyIn: Number(u.money_in) || 0,
        moneyOut: Number(u.money_out) || 0,
        uploadedBy: u.uploaded_by,
        uploadedAt: u.uploaded_at,
      })),
      // Copies show once; a month already uploaded in Bank & Cards leaves the list (nothing is deleted).
      older: olderUploadsToShow(
        (older || []).map((o: Row) => {
          const p = (o.payload_json || {}) as { lines?: Row[] };
          return {
            id: String(o.id),
            fileName: String(o.file_name || ""),
            uploadedAt: String(o.created_at || ""),
            payouts: (Array.isArray(p.lines) ? p.lines : []).map((l) => ({
              dateYmd: String(l?.dateYmd || "").slice(0, 10),
              amount: Number(l?.amount) || 0,
            })),
          };
        }),
        // Old uploads were bank statements (Uber pays into the bank), so only bank statements cover them.
        (data || [])
          .filter((u: Row) => bankIds.has(String(u.account_id)))
          .map((u: Row) => ({ from: String(u.period_from || ""), to: String(u.period_to || "") })),
      ),
    });
  }));

  /** Preview (dryRun) or save a statement. Lines were read in the browser; the server checks them. */
  app.post(`${PREFIX}/statements`, ...edit, guard(async (c, orgId) => {
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const dryRun = Boolean(b.dryRun);
    const accountId = String(b.accountId || "");
    const fileName = String(b.fileName || "").trim().slice(0, 200);
    const sha = String(b.fileSha256 || "").toLowerCase();
    const rawLines = Array.isArray(b.lines) ? (b.lines as Row[]) : [];
    if (!accountId) return bad(c, "Pick the account.");
    if (!fileName) return bad(c, "The file has no name.");
    if (!/^[a-f0-9]{64}$/.test(sha)) return bad(c, "The file check is missing.");
    if (!rawLines.length) return bad(c, "No payments were found in this file.");
    if (rawLines.length > MAX_LINES) return bad(c, `A statement can have at most ${MAX_LINES} payments.`);

    const { data: account } = await fleet().from("fleet_money_accounts").select("id").eq("organization_id", orgId).eq("id", accountId).maybeSingle();
    if (!account) return bad(c, "Pick the account.");

    const lines: ParsedStatementLine[] = [];
    for (const r of rawLines) {
      const postedOn = String(r.postedOn || "");
      const amount = round2(Number(r.amount));
      const description = String(r.description || "").replace(/\s+/g, " ").trim().slice(0, 500);
      if (!YMD.test(postedOn) || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) >= 1e11) {
        return bad(c, `A payment line could not be read (${postedOn || "no date"}).`);
      }
      const bal = r.runningBalance == null || r.runningBalance === "" ? null : round2(Number(r.runningBalance));
      lines.push({ postedOn, amount, description: description || "Payment", runningBalance: Number.isFinite(bal as number) ? bal : null });
    }
    const opening = b.openingBalance == null ? null : round2(Number(b.openingBalance));
    const closing = b.closingBalance == null ? null : round2(Number(b.closingBalance));
    const balance = checkBalance({ openingBalance: opening, closingBalance: closing, lines });
    const days = lines.map((l) => l.postedOn).sort();
    const periodFrom = YMD.test(String(b.periodFrom || "")) ? String(b.periodFrom) : days[0];
    const periodTo = YMD.test(String(b.periodTo || "")) ? String(b.periodTo) : days[days.length - 1];

    const { data: dupe } = await fleet()
      .from("fleet_statement_uploads")
      .select("uploaded_at")
      .eq("organization_id", orgId)
      .eq("file_sha256", sha)
      .maybeSingle();
    if (dupe) return c.json({ error: "ALREADY_UPLOADED", uploadedAt: dupe.uploaded_at }, 409);

    const prints = fingerprintAll(lines);
    const already = new Set<string>();
    for (let i = 0; i < prints.length; i += 500) {
      const { data } = await fleet()
        .from("fleet_statement_lines")
        .select("fingerprint")
        .eq("organization_id", orgId)
        .eq("account_id", accountId)
        .in("fingerprint", prints.slice(i, i + 500));
      for (const r of (data || []) as Row[]) already.add(String(r.fingerprint));
    }
    const fresh = lines
      .map((l, i) => ({ ...l, id: crypto.randomUUID(), fingerprint: prints[i], accountId }))
      .filter((l) => !already.has(l.fingerprint));
    const sorted = await sortLines(orgId, fresh);

    const found = { payouts: 0, linked: 0, suggested: 0, transfers: 0, toReview: 0, notBusiness: 0, income: 0 };
    for (const l of fresh) {
      const r = sorted.get(l.id);
      if (r?.kind === "payout") found.payouts++;
      if (r?.status === "linked") found.linked++;
      else if (r?.status === "suggested") found.suggested++;
      else if (r?.status === "transfer") found.transfers++;
      else if (r?.status === "not_business") found.notBusiness++;
      else if (r?.status === "income") found.income++;
      else found.toReview++;
    }
    const moneyIn = round2(lines.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0));
    const moneyOut = round2(-lines.filter((l) => l.amount < 0).reduce((s, l) => s + l.amount, 0));
    const preview = {
      periodFrom,
      periodTo,
      lineCount: lines.length,
      skipped: lines.length - fresh.length,
      moneyIn,
      moneyOut,
      openingBalance: opening,
      closingBalance: closing,
      balance,
      found,
    };
    if (dryRun) return c.json({ success: true, preview });
    if (!fresh.length) return bad(c, "Every payment in this file is already saved. Nothing new to add.", 409);
    if (balance.state === "off_by" && !b.saveAnyway) {
      return c.json({ error: "OFF_BY", preview }, 409);
    }

    const { data: upload, error: upErr } = await fleet()
      .from("fleet_statement_uploads")
      .insert({
        organization_id: orgId,
        account_id: accountId,
        file_key: /^https:\/\/[^\s]+$/i.test(String(b.fileUrl || "")) ? String(b.fileUrl).slice(0, 2000) : null,
        file_name: fileName,
        file_sha256: sha,
        format: String(b.format || "unknown").slice(0, 40),
        period_from: periodFrom,
        period_to: periodTo,
        opening_balance: opening,
        closing_balance: closing,
        balance_check: balance.state,
        off_by: balance.offBy,
        line_count: fresh.length,
        lines_skipped: lines.length - fresh.length,
        money_in: moneyIn,
        money_out: moneyOut,
        uploaded_by: actor(c),
      })
      .select("id")
      .single();
    if (upErr) {
      if (/duplicate key/i.test(upErr.message)) return c.json({ error: "ALREADY_UPLOADED" }, 409);
      throw new Error(upErr.message);
    }
    const now = new Date().toISOString();
    const rows = fresh.map((l) => {
      const r = sorted.get(l.id);
      return {
        id: l.id,
        organization_id: orgId,
        account_id: accountId,
        upload_id: upload.id,
        posted_on: l.postedOn,
        description: l.description,
        display_text: friendlyDescription(l.description, l.amount),
        amount: l.amount,
        running_balance: l.runningBalance,
        fingerprint: l.fingerprint,
        kind: r?.kind ?? guessKind(l),
        status: r?.status ?? "to_review",
        link_type: r?.linkType ?? null,
        link_id: r?.linkId ?? null,
        rule_id: r?.ruleId ?? null,
        suggestion: r?.suggestion ?? null,
        ignore_reason: r?.status === "not_business" ? r.reason || "Rule" : null,
        decided_by: r?.decidedByRoam ? "roam" : null,
        decided_at: r?.decidedByRoam ? now : null,
      };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await fleet()
        .from("fleet_statement_lines")
        .upsert(rows.slice(i, i + 500), { onConflict: "organization_id,account_id,fingerprint", ignoreDuplicates: true });
      if (error) {
        await fleet().from("fleet_statement_uploads").delete().eq("id", upload.id);
        throw new Error(`lines: ${error.message}`);
      }
    }
    // The other side of a paired card payment becomes a transfer too.
    for (const row of rows) {
      if (row.status === "transfer" && row.link_type === "transfer_line" && row.link_id) {
        await setLine(orgId, String(row.link_id), { status: "transfer", link_type: "transfer_line", link_id: row.id, decided_by: "roam", decided_at: now }, { noLink: true });
      }
    }
    return c.json({ success: true, uploadId: upload.id, preview });
  }));

  /* Lines */
  app.get(`${PREFIX}/lines`, ...view, guard(async (c, orgId) => {
    const from = String(c.req.query("from") || "");
    const to = String(c.req.query("to") || "");
    if (!YMD.test(from) || !YMD.test(to) || to < from) return bad(c, "from and to are required");
    const limit = Math.min(Math.max(Number(c.req.query("limit") || 25), 1), 100);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);
    let q = fleet()
      .from("fleet_statement_lines")
      .select(LINE_COLUMNS)
      .eq("organization_id", orgId)
      .gte("posted_on", from)
      .lte("posted_on", to);
    const account = c.req.query("account");
    if (account) q = q.eq("account_id", account);
    const status = c.req.query("status");
    if (status) q = q.in("status", status.split(",").slice(0, 7));
    const text = String(c.req.query("q") || "").replace(/[%_,()*\\]/g, " ").trim().slice(0, 60);
    if (text) q = q.or(`description.ilike.*${text}*,display_text.ilike.*${text}*`);
    const { data, error } = await q
      .order("posted_on", { ascending: false })
      .order("amount", { ascending: true })
      .range(offset, offset + limit - 1);
    if (error) throw new Error(error.message);
    const rows = (data || []) as Row[];
    const labels = await linkLabels(orgId, rows);
    return c.json({ items: rows.map((r) => toClientLine(r, labels.get(String(r.id)))) });
  }));

  app.get(`${PREFIX}/lines/:id`, ...view, guard(async (c, orgId) => {
    const line = await getLine(orgId, c.req.param("id"));
    if (!line) return bad(c, "Not found", 404);
    const labels = await linkLabels(orgId, [line]);
    return c.json({ data: toClientLine(line, labels.get(String(line.id))) });
  }));

  app.get(`${PREFIX}/summary`, ...view, guard(async (c, orgId) => {
    const from = String(c.req.query("from") || "");
    const to = String(c.req.query("to") || "");
    if (!YMD.test(from) || !YMD.test(to) || to < from) return bad(c, "from and to are required");
    const { data, error } = await getServiceClient().rpc("svc_bank_cards_summary", {
      p_org: orgId,
      p_from: from,
      p_to: to,
      p_account: c.req.query("account") || null,
    });
    if (error) throw new Error(`summary: ${error.message}`);
    return c.json({ data });
  }));

  const lineAction = (fn: (c: Context, orgId: string, line: Row, body: Row) => Promise<Response>) =>
    guard(async (c, orgId) => {
      const line = await getLine(orgId, c.req.param("id"));
      if (!line) return bad(c, "Not found", 404);
      const body = (await c.req.json().catch(() => ({}))) as Row;
      return fn(c, orgId, line, body);
    });

  app.post(`${PREFIX}/lines/:id/record`, ...edit, requirePermission("expenses.create"), lineAction(async (c, orgId, line, b) => {
    const input: RecordInput = {
      category: String(b.category || "").trim(),
      vendorId: b.vendorId ? String(b.vendorId) : null,
      vendorName: b.vendorName ? String(b.vendorName) : null,
      description: String(b.description || "").slice(0, 200),
      vehicleIds: Array.isArray(b.vehicleIds) ? (b.vehicleIds as unknown[]).map(String).slice(0, 200) : [],
      note: b.note ? String(b.note).slice(0, 1000) : undefined,
    };
    const r = await recordLine(app, c, orgId, line, input);
    if (!r.ok) return c.json({ error: r.error }, r.status as 400);
    // The rule is saved only once the bill exists, so a failed record leaves no rule behind.
    if (b.remember) {
      input.ruleId = await saveRule(orgId, c, String(line.description), {
        action: "record",
        category: input.category,
        vendorId: input.vendorId,
        vendorName: input.vendorName,
        vehicleIds: input.vehicleIds,
      });
      if (input.ruleId) {
        await fleet().from("fleet_statement_lines").update({ rule_id: input.ruleId }).eq("organization_id", orgId).eq("id", String(line.id));
        await bumpRule(input.ruleId);
      }
    }
    const alsoSuggested = input.ruleId ? await applyRuleToWaiting(orgId, input.ruleId) : 0;
    return c.json({ success: true, docId: r.docId, billStatus: r.status, alsoSuggested });
  }));

  app.post(`${PREFIX}/lines/:id/link`, ...edit, lineAction(async (c, orgId, line, b) => {
    const r = await linkLine(orgId, c, line, String(b.linkType || ""), String(b.linkId || ""), {
      label: b.differenceLabel ? String(b.differenceLabel) : undefined,
      note: b.differenceNote ? String(b.differenceNote) : undefined,
    });
    if (r.ok) return c.json({ success: true });
    return "code" in r && r.code
      ? c.json({ error: r.error, code: r.code, difference: r.difference }, 400)
      : bad(c, r.error);
  }));

  app.post(`${PREFIX}/lines/:id/transfer`, ...edit, lineAction(async (c, orgId, line, b) => {
    const ok = await setLine(
      orgId,
      String(line.id),
      { status: "transfer", suggestion: null, link_type: null, link_id: null, decided_by: actor(c), decided_at: new Date().toISOString() },
      { statuses: ["to_review", "suggested"] },
    );
    if (!ok) return bad(c, "This payment was already handled.", 409);
    let alsoChanged = 0;
    if (b.remember) {
      const other = b.otherAccountId ? String(b.otherAccountId) : null;
      const ruleId = await saveRule(orgId, c, String(line.description), { action: "transfer", transferAccountId: other && UUID.test(other) ? other : null });
      if (ruleId) alsoChanged = await applyRuleToWaiting(orgId, ruleId);
    }
    return c.json({ success: true, alsoChanged });
  }));

  app.post(`${PREFIX}/lines/:id/ignore`, ...edit, lineAction(async (c, orgId, line, b) => {
    const reason = String(b.reason || "").trim();
    if (reason.length < 3) return bad(c, "Say why (a few words).");
    const ok = await setLine(
      orgId,
      String(line.id),
      { status: "not_business", ignore_reason: reason.slice(0, 300), suggestion: null, link_type: null, link_id: null, decided_by: actor(c), decided_at: new Date().toISOString() },
      { statuses: ["to_review", "suggested"] },
    );
    if (!ok) return bad(c, "This payment was already handled.", 409);
    let alsoChanged = 0;
    if (b.remember) {
      const ruleId = await saveRule(orgId, c, String(line.description), { action: "ignore" });
      if (ruleId) alsoChanged = await applyRuleToWaiting(orgId, ruleId);
    }
    return c.json({ success: true, alsoChanged });
  }));

  /** A transfer to the gas card company: link it to the saved top-up, or save the top-up now.
   *  Never an expense — the fills on the gas card are the spending. */
  app.post(`${PREFIX}/lines/:id/gas-topup`, ...edit, lineAction(async (c, orgId, line) => {
    const amount = round2(Math.abs(Number(line.amount)));
    if (!(Number(line.amount) < 0)) return bad(c, "Only money going out can be a gas card top-up.");
    const day = String(line.posted_on);
    // Claim the line first so two clicks never make two top-ups.
    const claimed = await setLine(
      orgId,
      String(line.id),
      { link_type: "fuel_topup", link_id: "pending", decided_by: actor(c), decided_at: new Date().toISOString() },
      { statuses: ["to_review", "suggested"], noLink: true },
    );
    if (!claimed) return bad(c, "This payment was already handled.", 409);
    const release = () =>
      setLine(orgId, String(line.id), { link_type: null, link_id: null, decided_by: null, decided_at: null });
    try {
      const used = await loadUsedLinks(orgId);
      const saved = (await loadGasTopups(orgId, addDays(day, -3), addDays(day, 3), used))
        .filter((t) => Math.abs(round2(Number(t.amount)) - amount) < 0.01)
        .sort((x, y) => Math.abs(Date.parse(x.date) - Date.parse(day)) - Math.abs(Date.parse(y.date) - Date.parse(day)));
      let topup: FleetTopup | undefined = saved[0];
      const created = !topup;
      if (!topup) {
        const who = c.get("rbacUser") as RbacUser | undefined;
        topup = {
          id: crypto.randomUUID(),
          organizationId: orgId,
          date: day,
          amount,
          method: "Bank transfer",
          reference: "",
          note: `Saved from Bank & Cards: ${String(line.display_text || "").slice(0, 200)}`,
          recordedBy: String(who?.email || who?.userId || ""),
          recordedAt: new Date().toISOString(),
          reversed: null,
        };
        await kv.set(`fleet_fuel_topup:${topup.id}`, topup);
        await logAdminAction({
          actorId: String(who?.userId || ""),
          actorName: String(who?.email || ""),
          action: "fleet_fuel_topup_recorded",
          targetId: orgId,
          targetEmail: "N/A",
          details: `Fuel top-up ${amount} on ${day} (Bank transfer, from Bank & Cards).`,
        }).catch(() => {});
      }
      await setLine(orgId, String(line.id), { status: "linked", link_id: topup.id, suggestion: null });
      return c.json({ success: true, created, topupId: topup.id });
    } catch (err) {
      await release();
      throw err;
    }
  }));

  app.post(`${PREFIX}/lines/:id/income`, ...edit, lineAction(async (c, orgId, line) => {
    if (!(Number(line.amount) > 0)) return bad(c, "Only money coming in can be income.");
    const ok = await setLine(
      orgId,
      String(line.id),
      { status: "income", suggestion: null, decided_by: actor(c), decided_at: new Date().toISOString() },
      { statuses: ["to_review", "suggested"] },
    );
    if (!ok) return bad(c, "This payment was already handled.", 409);
    try {
      await postIncomeLine(c, orgId, line);
    } catch (e) {
      // Put the line back so the screen and the books never disagree.
      await setLine(orgId, String(line.id), { status: "to_review", decided_by: null, decided_at: null }, { statuses: ["income"] });
      throw e;
    }
    return c.json({ success: true });
  }));

  /** Driver payments already logged in Roam that this money could be: same amount, logged near the bank date. */
  app.get(`${PREFIX}/lines/:id/driver-payments`, ...edit, guard(async (c, orgId) => {
    const line = await getLine(orgId, c.req.param("id"));
    if (!line) return bad(c, "Not found", 404);
    if (!(Number(line.amount) > 0)) return c.json({ data: [] });
    const day = String(line.posted_on);
    const [pays, used] = await Promise.all([
      loadDriverPayments(orgId, {
        amountMinor: Math.round(Number(line.amount) * 100),
        from: addDays(day, -45),
        to: addDays(day, 30),
      }),
      loadUsedLinks(orgId),
    ]);
    return c.json({ data: pays.filter((p) => !used.has(`driver_payment:${p.id}`) || line.link_id === p.id) });
  }));

  /** Money from a driver: link it to the payment logged in the driver's cash wallet (never counted twice). */
  app.post(`${PREFIX}/lines/:id/driver-payment`, ...edit, lineAction(async (c, orgId, line, b) => {
    if (!(Number(line.amount) > 0)) return bad(c, "Only money coming in can be a driver payment.");
    const movementId = String(b.movementId || "");
    if (!UUID.test(movementId)) return bad(c, "Pick the driver payment.");
    const [pay] = await loadDriverPayments(orgId, { ids: [movementId] });
    if (!pay) return bad(c, "That driver payment was not found, or it was reversed.", 404);
    if (Math.abs(pay.amount - Number(line.amount)) > 0.005) {
      return bad(c, `The driver payment is ${pay.amount.toFixed(2)}, but this deposit is ${Number(line.amount).toFixed(2)}.`);
    }
    const used = await loadUsedLinks(orgId);
    if (used.has(`driver_payment:${movementId}`)) return bad(c, "That driver payment is already linked to another bank line.", 409);
    const ok = await setLine(
      orgId,
      String(line.id),
      { status: "linked", link_type: "driver_payment", link_id: movementId, suggestion: null, decided_by: actor(c), decided_at: new Date().toISOString() },
      { statuses: ["to_review", "suggested"], noLink: true },
    );
    if (!ok) return bad(c, "This payment was already handled.", 409);
    // Two clicks on two lines at once: the later one lets go.
    const { data: twins } = await fleet()
      .from("fleet_statement_lines")
      .select("id, decided_at")
      .eq("organization_id", orgId)
      .eq("link_type", "driver_payment")
      .eq("link_id", movementId)
      .order("decided_at", { ascending: true })
      .order("id", { ascending: true });
    if ((twins || []).length > 1 && String((twins as Row[])[0].id) !== String(line.id)) {
      await setLine(orgId, String(line.id), { status: "to_review", link_type: null, link_id: null, decided_by: null, decided_at: null });
      return bad(c, "That driver payment is already linked to another bank line.", 409);
    }
    return c.json({ success: true, label: `${pay.driverName} · week of ${weekLabel(pay.weekAnchor)}` });
  }));

  /** Cash the owner lodged: already counted when it was logged from the driver, so it is own money moving. */
  app.post(`${PREFIX}/lines/:id/cash-lodged`, ...edit, lineAction(async (c, orgId, line) => {
    if (!(Number(line.amount) > 0)) return bad(c, "Only money coming in can be lodged cash.");
    const ok = await setLine(
      orgId,
      String(line.id),
      { status: "transfer", link_type: "cash_lodged", link_id: null, suggestion: null, decided_by: actor(c), decided_at: new Date().toISOString() },
      { statuses: ["to_review", "suggested"], noLink: true },
    );
    return ok ? c.json({ success: true }) : bad(c, "This payment was already handled.", 409);
  }));

  /** Back to To review. A recorded bill must be voided in Expense Hub first. */
  app.post(`${PREFIX}/lines/:id/restore`, ...edit, lineAction(async (c, orgId, line) => {
    if (line.status === "to_review" && !line.link_id) return c.json({ success: true });
    if (line.status === "recorded" || (line.link_type === "expense_doc" && line.link_id === "pending")) {
      // A stuck "pending" claim: look for the bill this line would have made.
      const docId = line.link_id === "pending" ? `stmt-${line.id}` : String(line.link_id);
      const doc = (await kv.get(`expense_doc:${docId}`)) as Row | null;
      if (doc && !["voided", "rejected"].includes(String(doc.status))) {
        return bad(c, "Void the bill in Expense Hub first. Then this payment goes back to To review.", 409);
      }
    }
    if (line.link_type === "transfer_line" && line.link_id) {
      await setLine(orgId, String(line.link_id), { status: "to_review", link_type: null, link_id: null, decided_by: null, decided_at: null }, { statuses: ["transfer"] });
    }
    await logLineChange(c, orgId, line, "bank_line_restored", "Put back to To review by hand.");
    if (line.status === "income") {
      // Take the income back out of the books before the line goes back to review (LEDGER-01).
      await deleteCanonicalLedgerBySource("statement", [incomeLedgerSourceId(String(line.id))]);
    }
    await setLine(orgId, String(line.id), {
      status: "to_review",
      link_type: null,
      link_id: null,
      suggestion: null,
      ignore_reason: null,
      review_note: null,
      difference_label: null,
      difference_amount: null,
      difference_note: null,
      decided_by: actor(c),
      decided_at: new Date().toISOString(),
    });
    return c.json({ success: true });
  }));

  /** Accept many suggestions: record ones make paid bills, link ones are linked. */
  app.post(`${PREFIX}/lines/accept-suggested`, ...edit, requirePermission("expenses.create"), guard(async (c, orgId) => {
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const ids = Array.isArray(b.ids) ? (b.ids as unknown[]).map(String).slice(0, 100) : [];
    if (!ids.length) return bad(c, "Nothing picked.");
    const done: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];
    for (const id of ids) {
      const line = await getLine(orgId, id);
      const s = line?.suggestion as Suggestion | null;
      if (!line || line.status !== "suggested" || !s) {
        failed.push({ id, error: "Not a suggestion any more." });
        continue;
      }
      if (s.type === "link" && s.ambiguous) {
        // More than one record fits: the owner picks in the line, never in bulk (RECON-01).
        failed.push({ id, error: "More than one record matches. Open the line and pick one." });
        continue;
      }
      try {
        if (s.type === "link") {
          const r = await linkLine(orgId, c, line, s.linkType, s.linkId);
          if (r.ok) done.push(id);
          else failed.push({ id, error: r.error });
        } else {
          const r = await recordLine(app, c, orgId, line, {
            category: s.category,
            vendorId: s.vendorId,
            vendorName: s.vendorName,
            description: String(line.display_text || ""),
            vehicleIds: s.vehicleIds || [],
            ruleId: s.ruleId,
          });
          if (r.ok) done.push(id);
          else failed.push({ id, error: r.error });
        }
      } catch (err) {
        failed.push({ id, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return c.json({ success: failed.length === 0, done, failed });
  }));

  /* Rules */
  app.get(`${PREFIX}/rules`, ...view, guard(async (c, orgId) => {
    const { data, error } = await fleet()
      .from("fleet_statement_rules")
      .select("id, match_words, action, category, vendor_name, vehicle_ids, transfer_account_id, times_used, created_at")
      .eq("organization_id", orgId)
      .order("times_used", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return c.json({
      items: (data || []).map((r: Row) => ({
        id: r.id,
        matchWords: r.match_words,
        action: r.action,
        category: r.category ?? null,
        vendorName: r.vendor_name ?? null,
        vehicleCount: Array.isArray(r.vehicle_ids) ? (r.vehicle_ids as unknown[]).length : 0,
        transferAccountId: r.transfer_account_id ?? null,
        timesUsed: Number(r.times_used) || 0,
      })),
    });
  }));

  app.delete(`${PREFIX}/rules/:id`, ...edit, guard(async (c, orgId) => {
    const ruleId = c.req.param("id");
    const { data: rule } = await fleet().from("fleet_statement_rules").select("id").eq("organization_id", orgId).eq("id", ruleId).maybeSingle();
    if (!rule) return bad(c, "Rule not found", 404);
    {
      const u = c.get("rbacUser") as RbacUser | undefined;
      await logAdminAction({
        actorId: String(u?.userId || "unknown"),
        actorName: String(u?.email || u?.userId || "unknown"),
        action: "bank_rule_deleted",
        targetId: orgId,
        targetEmail: "N/A",
        details: `Bank rule ${ruleId} deleted; its waiting suggestions went back to To review.`,
      }).catch(() => {});
    }
    // Suggestions that came only from this rule go back to To review (before the rule goes).
    const { error: lineErr } = await fleet()
      .from("fleet_statement_lines")
      .update({ status: "to_review", suggestion: null, rule_id: null })
      .eq("organization_id", orgId)
      .eq("status", "suggested")
      .eq("rule_id", ruleId);
    if (lineErr) throw new Error(lineErr.message);
    const { error } = await fleet().from("fleet_statement_rules").delete().eq("organization_id", orgId).eq("id", ruleId);
    if (error) throw new Error(error.message);
    return c.json({ success: true });
  }));
}

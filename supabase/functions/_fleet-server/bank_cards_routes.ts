/**
 * Bank & Cards (docs/bank-and-cards-plan.md §5) — fleet-ops.
 *
 * Only the lines that are for the fleet are saved and sorted: the file itself, the account's
 * balances and payments left out as "Not business" are never kept. A line is proof, never a second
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
} from "../../../packages/finance-core/src/bankStatementLines.ts";
import {
  ruleMatches,
  type SortRule,
  type Suggestion,
} from "../../../packages/finance-core/src/bankStatementSort.ts";
import { DIFFERS_AFTER, DIFFERS_BEFORE, driverSigns } from "../../../packages/finance-core/src/bankDriverMatch.ts";
import { olderUploadsToShow } from "../../../packages/finance-core/src/bankOlderUploads.ts";

import {
  addDays,
  AlreadyLinkedError,
  getLine,
  LINE_COLUMNS,
  loadAccounts,
  loadDriverPool,
  loadGasTopups,
  loadRules,
  loadUsedLinks,
  setLine,
  sortLines,
  weekLabel,
  YMD,
  type Row,
} from "./bank_line_matching.ts";
import {
  applyAuto,
  applyLoggedChoice,
  driverLinkInfo,
  driverOptions,
  logFromLine,
  type DriverLinkInfo,
} from "./bank_driver_lines.ts";
import { payAccountError, readPayAccount, savePayAccount } from "./pay_account.ts";
import { declineNotice } from "./driver_payment_notices.ts";
import { rentalCommand, rentalFail, rentalPerms, rentalRead } from "./rental_routes.ts";
import { clearPayout, driverMoney, otherMoneyIds, settleTransfer, type MoneyContext } from "./settlement_money_actions.ts";
import { fromMinor, SettlementCommandError, toMinor } from "./settlement_commands.ts";

const PREFIX = `${OPS_HTTP_PREFIX}/bank-cards`;
const VIEW = ["transactions.view", "expenses.view"] as const;
const EDIT = "transactions.edit";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 5000;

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

/* ─────────────────────────────── categories ─────────────────────────────── */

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

/* ─────────────────────────────── line actions ─────────────────────────────── */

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

/** Write who changed a driver payment to match the bank, and how. */
async function logDriverSettle(c: Context, orgId: string, driverId: string, what: string, details: string) {
  const u = c.get("rbacUser") as RbacUser | undefined;
  await logAdminAction({
    actorId: String(u?.userId || "unknown"),
    actorName: String(u?.email || u?.userId || "unknown"),
    action: what,
    targetId: driverId,
    targetEmail: "N/A",
    details: details.slice(0, 1000),
    orgId,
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

/** Coded mark of a payment left out: the same as svc_bank_leave_out, so it is recognised but never readable. */
async function leftOutMark(fingerprint: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint));
  return Array.from(new Uint8Array(d)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Not for the fleet: the open payments are deleted and only their coded marks stay. Says how many went. */
async function leaveOut(orgId: string, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { data, error } = await getServiceClient().rpc("svc_bank_leave_out", { p_org: orgId, p_ids: ids });
  if (error) throw new Error(`leave out: ${error.message}`);
  return Number(data) || 0;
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
  if (rule.action === "ignore") {
    return leaveOut(orgId, ((data || []) as Row[]).filter((l) => ruleMatches(rule, String(l.description || ""))).map((l) => String(l.id)));
  }
  let changed = 0;
  for (const l of (data || []) as Row[]) {
    if (!ruleMatches(rule, String(l.description || ""))) continue;
    if (rule.action === "record" && Number(l.amount) >= 0) continue;
    const patch: Row =
      rule.action === "transfer"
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

    const { data: account } = await fleet().from("fleet_money_accounts").select("kind, nickname, last4").eq("id", String(line.account_id)).maybeSingle();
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
      receipts: [],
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

/** What should have left the bank for a bill: the payment this line matches, else all paid so far, else the whole bill. */
export function billBankAmount(doc: Row, payments: Row[], lineAmount: number): number {
  const paid = payments.map((p) => Math.abs(Number(p.amount) || 0)).filter((a) => a > 0);
  const exact = paid.find((a) => Math.abs(a - Math.abs(lineAmount)) < 0.005);
  if (exact !== undefined) return exact;
  if (paid.length) return Math.round(paid.reduce((s, a) => s + a, 0) * 100) / 100;
  return Number(doc.netAmount ?? doc.grossAmount);
}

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
    const payments = ((await kv.getByPrefixForOrg("expense_payment:", orgId)) as Row[]).filter((p) =>
      String(p.documentId || "") === linkId && String(p.organizationId || "") === orgId
    );
    recordAmount = billBankAmount(doc, payments, Number(line.amount));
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

type LineLabel = { label: string; billStatus?: string; driver?: DriverLinkInfo };

/** Words for the row: "Fuel fill · 5462LB", "Uber · week of Mon 30 Nov", "Bill: Brake pads". */
async function linkLabels(orgId: string, rows: Row[]): Promise<Map<string, LineLabel>> {
  const out = new Map<string, LineLabel>(await driverLinkInfo(orgId, rows));
  const fuelIds = rows.filter((r) => r.link_type === "fuel_entry").map((r) => String(r.link_id));
  const fuel = new Map<string, string>();
  if (fuelIds.length) {
    const { data } = await fleet().from("fleet_fuel_entries").select("id, vehicle_id").eq("organization_id", orgId).in("id", fuelIds);
    for (const f of (data || []) as Row[]) fuel.set(String(f.id), String(f.vehicle_id || ""));
  }
  const accounts = new Map((await loadAccounts(orgId)).map((a) => [String(a.id), a]));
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
    } else if (lt === "cash_lodged") {
      out.set(id, { label: "Cash you lodged" });
    } else if (lt === "rental_money") {
      out.set(id, { label: "Rental money" });
    } else if (r.status === "transfer") {
      const other = rows.find((o) => String(o.id) === li);
      const acct = other ? accounts.get(String(other.account_id)) : null;
      out.set(id, { label: acct ? `With ${acct.nickname}` : "Between your accounts" });
    }
  }
  return out;
}

function toClientLine(r: Row, label?: LineLabel) {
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
    driver: label?.driver ?? null,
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
      if (err instanceof SettlementCommandError) {
        return c.json({ error: err.message, code: err.code, ...(err.details || {}) }, err.status as 409);
      }
      const message = err instanceof Error ? err.message : String(err);
      console.error("[bank-cards]", c.req.method, c.req.path, message);
      return c.json({ error: message }, 500);
    }
  };

  /* Accounts */
  app.get(`${PREFIX}/accounts`, ...view, guard(async (c, orgId) => {
    const accounts = await loadAccounts(orgId);
    // Never the number: only whether the details are filled and which account drivers pay into.
    const { data: details, error: detailsError } = await fleet()
      .from("fleet_money_account_details")
      .select("account_id, drivers_pay_here")
      .eq("organization_id", orgId);
    if (detailsError) throw new Error(detailsError.message);
    const payHere = new Map(((details || []) as Row[]).map((d) => [String(d.account_id), d.drivers_pay_here === true]));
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
        detailsSet: payHere.has(String(a.id)),
        driversPayHere: payHere.get(String(a.id)) === true,
      })),
    });
  }));

  /** The full account number: owners and managers only, never saved by the browser. */
  app.get(`${PREFIX}/accounts/:id/details`, ...edit, guard(async (c, orgId) => {
    c.header("Cache-Control", "no-store");
    return c.json({ data: await readPayAccount(orgId, c.req.param("id")) });
  }));

  /** Where drivers pay: only the owner, with a fresh sign-in (rules 27 and 28). */
  app.put(`${PREFIX}/accounts/:id/details`, ...view, requirePermission("settings.edit"), guard(async (c, orgId) => {
    c.header("Cache-Control", "no-store");
    const u = c.get("rbacUser") as RbacUser;
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const r = await savePayAccount(
      { organizationId: orgId, userId: actor(c), name: String(u.email || u.userId), authHeader: c.req.header("Authorization") ?? "" },
      c.req.param("id"),
      b,
    );
    return c.json({ success: true, data: r });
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
      if (ok.error) throw payAccountError(ok.error);
      return (ok.data || []).length ? c.json({ success: true }) : bad(c, "Account not found", 404);
    }
    const r = await readAccountBody(raw, orgId);
    if ("error" in r) return bad(c, r.error!);
    if (r.row.paid_from_account_id === id) return bad(c, "A card can't pay itself.");
    const ok = await fleet().from("fleet_money_accounts").update({ ...r.row, updated_at: new Date().toISOString() }).eq("organization_id", orgId).eq("id", id).select("id");
    if (ok.error) throw payAccountError(ok.error);
    return (ok.data || []).length ? c.json({ success: true }) : bad(c, "Account not found", 404);
  }));

  /* Statements */
  app.get(`${PREFIX}/statements`, ...view, guard(async (c, orgId) => {
    const { data, error } = await fleet()
      .from("fleet_statement_uploads")
      .select("id, account_id, file_name, format, period_from, period_to, balance_check, off_by, lines_skipped, uploaded_by, uploaded_at")
      .eq("organization_id", orgId)
      .order("uploaded_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    const { data: sums, error: sumErr } = await getServiceClient().rpc("svc_bank_statement_totals", { p_org: orgId });
    if (sumErr) throw new Error(`statement totals: ${sumErr.message}`);
    const kept = new Map(((sums || []) as Row[]).map((t) => [String(t.upload_id), t]));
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
        fileName: u.file_name,
        format: u.format,
        periodFrom: u.period_from,
        periodTo: u.period_to,
        balanceCheck: u.balance_check,
        offBy: Number(u.off_by) || 0,
        lineCount: Number(kept.get(String(u.id))?.kept) || 0,
        linesSkipped: u.lines_skipped,
        // Only what is kept for the fleet.
        fleetIn: Number(kept.get(String(u.id))?.money_in) || 0,
        fleetOut: Number(kept.get(String(u.id))?.money_out) || 0,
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

  /** Preview (dryRun) or save a statement. Lines were read in the browser; the server checks them,
   *  saves the ones for the fleet and lets the rest go. The file itself is never sent here. */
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
      .select("id, account_id, uploaded_at")
      .eq("organization_id", orgId)
      .eq("file_sha256", sha)
      .maybeSingle();
    const again = b.includeLeftOut === true;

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
    // Payments left out before stay out, unless they are asked for again.
    const marks = await Promise.all(prints.map(leftOutMark));
    const leftBefore = new Set<string>();
    for (let i = 0; i < marks.length; i += 200) {
      const { data, error } = await fleet()
        .from("fleet_statement_left_out")
        .select("mark")
        .eq("organization_id", orgId)
        .eq("account_id", accountId)
        .in("mark", marks.slice(i, i + 200));
      if (error) throw new Error(`left out: ${error.message}`);
      for (const r of (data || []) as Row[]) leftBefore.add(String(r.mark));
    }
    // The same file again only makes sense to get back what was left out of it.
    if (dupe && (dupe.account_id !== accountId || !leftBefore.size || (!dryRun && !again))) {
      return c.json({ error: "ALREADY_UPLOADED", uploadedAt: dupe.uploaded_at }, 409);
    }
    const unsaved = lines
      .map((l, i) => ({ ...l, id: crypto.randomUUID(), fingerprint: prints[i], mark: marks[i], accountId }))
      .filter((l) => !already.has(l.fingerprint));
    const fresh = again ? unsaved : unsaved.filter((l) => !leftBefore.has(l.mark));
    const sorted = await sortLines(orgId, fresh, resolveCategory);
    // Asked for again: the owner decides, not the rule that left it out.
    for (const l of fresh) {
      const r = sorted.get(l.id);
      if (r?.status === "not_business" && leftBefore.has(l.mark)) sorted.set(l.id, { ...r, status: "to_review", ruleId: null, decidedByRoam: false });
    }

    const found = { payouts: 0, linked: 0, suggested: 0, transfers: 0, toReview: 0, notBusiness: 0, income: 0, driverLinked: 0, driverToConfirm: 0 };
    for (const l of fresh) {
      const r = sorted.get(l.id);
      if (r?.kind === "payout") found.payouts++;
      if (r?.driverAuto) {
        found.driverLinked++;
        found.linked++;
        continue;
      }
      if (r?.suggestion?.type === "driver") found.driverToConfirm++;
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
      skipped: lines.length - unsaved.length,
      leftOut: unsaved.filter((l) => leftBefore.has(l.mark)).length,
      moneyIn,
      moneyOut,
      openingBalance: opening,
      closingBalance: closing,
      balance,
      found,
    };
    if (dryRun) return c.json({ success: true, preview });
    if (!fresh.length) return bad(c, "Every payment in this file is already saved or was left out. Nothing new to add.", 409);
    if (balance.state === "off_by" && !b.saveAnyway) {
      return c.json({ error: "OFF_BY", preview }, 409);
    }

    const keep = fresh.filter((l) => sorted.get(l.id)?.status !== "not_business");
    // No file, no balances and no account totals: only whether it added up.
    const { data: made, error: upErr } = dupe ? { data: null, error: null } : await fleet()
      .from("fleet_statement_uploads")
      .insert({
        organization_id: orgId,
        account_id: accountId,
        file_name: fileName,
        file_sha256: sha,
        format: String(b.format || "unknown").slice(0, 40),
        period_from: periodFrom,
        period_to: periodTo,
        balance_check: balance.state,
        off_by: balance.offBy,
        line_count: keep.length,
        lines_skipped: lines.length - unsaved.length,
        uploaded_by: actor(c),
      })
      .select("id")
      .single();
    if (upErr) {
      if (/duplicate key/i.test(upErr.message)) return c.json({ error: "ALREADY_UPLOADED" }, 409);
      throw new Error(upErr.message);
    }
    const uploadId = String((made ?? dupe)!.id);
    const undoUpload = async () => {
      if (made) await fleet().from("fleet_statement_uploads").delete().eq("organization_id", orgId).eq("id", uploadId);
    };
    const now = new Date().toISOString();
    const rows = keep.map((l) => {
      const r = sorted.get(l.id);
      return {
        id: l.id,
        organization_id: orgId,
        account_id: accountId,
        upload_id: uploadId,
        posted_on: l.postedOn,
        description: l.description,
        display_text: friendlyDescription(l.description, l.amount),
        amount: l.amount,
        fingerprint: l.fingerprint,
        kind: r?.kind ?? guessKind(l),
        status: r?.status ?? "to_review",
        link_type: r?.linkType ?? null,
        link_id: r?.linkId ?? null,
        rule_id: r?.ruleId ?? null,
        suggestion: r?.suggestion ?? null,
        decided_by: r?.decidedByRoam ? "roam" : null,
        decided_at: r?.decidedByRoam ? now : null,
      };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await fleet()
        .from("fleet_statement_lines")
        .upsert(rows.slice(i, i + 500), { onConflict: "organization_id,account_id,fingerprint", ignoreDuplicates: true });
      if (error) {
        await undoUpload();
        throw new Error(`lines: ${error.message}`);
      }
    }
    // Left out by a rule: only the coded mark is saved. Asked for again and saved: its mark goes.
    const out = fresh.filter((l) => sorted.get(l.id)?.status === "not_business");
    for (let i = 0; i < out.length; i += 500) {
      const { error } = await fleet()
        .from("fleet_statement_left_out")
        .upsert(out.slice(i, i + 500).map((l) => ({ organization_id: orgId, account_id: accountId, upload_id: uploadId, mark: l.mark })), {
          onConflict: "organization_id,account_id,mark",
          ignoreDuplicates: true,
        });
      if (error) {
        await undoUpload();
        throw new Error(`left out: ${error.message}`);
      }
    }
    const back = keep.filter((l) => leftBefore.has(l.mark)).map((l) => l.mark);
    for (let i = 0; i < back.length; i += 200) {
      const { error } = await fleet().from("fleet_statement_left_out").delete().eq("organization_id", orgId).eq("account_id", accountId).in("mark", back.slice(i, i + 200));
      // The payment is saved: a mark left behind does no harm, so the rest still has to run.
      if (error) console.error(`[bank-cards] left-out mark not removed: ${error.message}`);
    }
    // The other side of a paired card payment becomes a transfer too.
    for (const row of rows) {
      if (row.status === "transfer" && row.link_type === "transfer_line" && row.link_id) {
        await setLine(orgId, String(row.link_id), { status: "transfer", link_type: "transfer_line", link_id: row.id, decided_by: "roam", decided_at: now }, { noLink: true });
      }
    }
    // Driver money Roam is sure of: linked, and a waiting payout cleared, one save each.
    for (const l of keep) {
      const r = sorted.get(l.id);
      if (!r?.driverAuto || (await applyAuto(orgId, l.id, r))) continue;
      found.driverLinked--;
      found.linked--;
      found.driverToConfirm++;
      found.suggested++;
    }
    return c.json({ success: true, uploadId, preview });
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
    q = status ? q.in("status", status.split(",").slice(0, 7)) : q.neq("status", "not_business");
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

  /** Bank payments logged with drivers that every statement should show but none does (F9). */
  app.get(`${PREFIX}/not-seen`, ...view, guard(async (c, orgId) => {
    const { data, error } = await getServiceClient().rpc("svc_bank_payments_not_seen", { p_org: orgId });
    if (error) throw new Error(`not seen: ${error.message}`);
    const r = data as { count: number; fromDrivers: number; toDrivers: number; items: Row[] };
    // No amount: the driver sent another one, and only the receipt says how much.
    return c.json({ data: { ...r, items: r.items.map(({ amountMinor, ...x }) => ({ ...x, amount: amountMinor == null ? null : fromMinor(Number(amountMinor)) })) } });
  }));

  /** Tell the driver their money isn't in the bank. A message is answered; a payment already logged is taken back. */
  app.post(`${PREFIX}/not-seen/never-came`, ...edit, requirePermission("settlements.collect"), guard(async (c, orgId) => {
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const id = String(b.id || "");
    const kind = String(b.kind || "");
    const reason = String(b.reason || "").trim();
    if (!UUID.test(id) || !["collect", "transfer", "notice"].includes(kind)) return bad(c, "Pick the driver payment.");
    const ctx = money(c, orgId);
    if (kind === "notice") {
      await declineNotice(ctx, id, reason);
      return c.json({ success: true });
    }
    if (!may(c, "settlements.reverse")) return c.json({ error: "You can't take a payment back." }, 403);
    const r = await settleTransfer(ctx, { ...(kind === "transfer" ? { paymentId: id } : { movementIds: [id] }), seenAmount: Number(b.amount), reason });
    await logDriverSettle(c, orgId, r.driverId, "driver_payment_never_came", `J$${Number(b.amount)} taken back: ${reason}`);
    return c.json({ success: true, ...(r.caughtUp ? {} : { updating: true }) });
  }));

  /** What an upload says about each driver payment: exact, short, over, or still to check. */
  app.get(`${PREFIX}/statements/:id/driver-results`, ...view, guard(async (c, orgId) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return bad(c, "Not found", 404);
    const { data, error } = await fleet()
      .from("fleet_statement_lines")
      .select(LINE_COLUMNS)
      .eq("organization_id", orgId)
      .eq("upload_id", id)
      .gt("amount", 0)
      .or("link_type.eq.driver_transfer,suggestion->>type.eq.driver")
      .order("posted_on", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    const rows = (data || []) as Row[];
    const linked = await driverLinkInfo(orgId, rows);
    const items = rows.flatMap((r) => {
      const base = { lineId: String(r.id), postedOn: String(r.posted_on), amount: Number(r.amount) };
      const d = linked.get(String(r.id))?.driver;
      if (d) return [{ ...base, driverName: d.driverName, said: d.said ?? null, gap: d.gap ?? 0, state: d.sentBack ? "sent_back" : d.gap ? (d.gap < 0 ? "short" : "over") : "exact" }];
      const s = r.suggestion as Suggestion | null;
      if (r.status !== "suggested" || s?.type !== "driver") return [];
      const x = s.choice;
      const said = x.kind === "differs" || x.kind === "notice" ? x.said ?? null : null;
      return [{ ...base, driverName: x.driverName, said, gap: x.kind === "differs" || x.kind === "notice" ? x.gap ?? 0 : 0, state: "check" }];
    });
    return c.json({ data: { items } });
  }));

  /**
   * "Find it": bank lines of exactly this amount, 45 days either side, that are not linked to anything.
   * With `driver`: also other amounts that came in about that day and don't name another driver (short or over).
   */
  app.get(`${PREFIX}/not-seen/lines`, ...edit, guard(async (c, orgId) => {
    // A driver who sent another amount: nothing is "the same amount".
    const driver = String(c.req.query("driver") || "");
    const unknown = !!driver && c.req.query("amount") === "other";
    const amount = unknown ? 0 : Number(c.req.query("amount"));
    const day = String(c.req.query("day") || "");
    if (!Number.isFinite(amount) || (amount === 0 && !unknown) || !YMD.test(day)) return bad(c, "amount and day are required");
    // Driver money goes through a bank account, never a card.
    const banks = (await loadAccounts(orgId)).filter((a) => a.kind === "bank").map((a) => String(a.id));
    if (!banks.length) return c.json({ items: [] });
    const open = () =>
      fleet()
        .from("fleet_statement_lines")
        .select(LINE_COLUMNS)
        .eq("organization_id", orgId)
        .in("account_id", banks)
        .is("link_id", null)
        .order("posted_on", { ascending: true })
        .limit(100);
    const [{ data, error }, near] = await Promise.all([
      unknown ? Promise.resolve({ data: [] as Row[], error: null }) : open()
        .eq("amount", round2(amount))
        .in("status", ["to_review", "suggested", "not_business", "income"])
        .gte("posted_on", addDays(day, -45))
        .lte("posted_on", addDays(day, 45)),
      driver && amount >= 0
        ? open().gt("amount", 0).neq("amount", round2(amount)).in("status", ["to_review", "suggested"])
          .gte("posted_on", addDays(day, -DIFFERS_BEFORE)).lte("posted_on", addDays(day, DIFFERS_AFTER))
        : Promise.resolve({ data: [] as Row[], error: null }),
    ]);
    if (error || near.error) throw new Error((error || near.error)!.message);
    const far = (r: Row) => Math.abs(Date.parse(String(r.posted_on)) - Date.parse(day));
    const rows = ((data || []) as Row[]).sort((a, b) => far(a) - far(b));
    let others: Row[] = [];
    if (((near.data || []) as Row[]).length) {
      const pool = await loadDriverPool(orgId, day, day);
      const signs = driverSigns(pool.drivers);
      const me = pool.drivers.find((d) => d.id === driver || d.otherId === driver)?.id;
      others = ((near.data || []) as Row[])
        .map((r) => ({ r, s: signs(String(r.description || "")) }))
        .filter(({ s }) => !s.size || (me && s.has(me)))
        .sort((a, b) => b.s.size - a.s.size || Math.abs(Number(a.r.amount) - amount) - Math.abs(Number(b.r.amount) - amount))
        .slice(0, 20)
        .map(({ r }) => r);
    }
    return c.json({ items: rows.map((r) => toClientLine(r)), others: others.map((r) => toClientLine(r)) });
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
    // Not for the fleet: it is removed, and the log says so without saying what it was.
    if (!(await leaveOut(orgId, [String(line.id)]))) return bad(c, "This payment was already handled.", 409);
    const u = c.get("rbacUser") as RbacUser | undefined;
    await logAdminAction({
      actorId: actor(c),
      actorName: String(u?.email || actor(c)),
      action: "bank_line_left_out",
      targetId: orgId,
      targetEmail: "N/A",
      details: "A bank payment that is not for the fleet was removed.",
    }).catch(() => {});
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

  const money = (c: Context, orgId: string): MoneyContext => {
    const u = c.get("rbacUser") as RbacUser | undefined;
    return {
      organizationId: orgId,
      actorId: actor(c),
      actorName: String(u?.email || u?.userId || "unknown"),
      authHeader: c.req.header("Authorization") ?? null,
    };
  };

  /** What "A driver paid me" and "I paid a driver" list for this line. */
  app.get(`${PREFIX}/lines/:id/driver-options`, ...edit, guard(async (c, orgId) => {
    const line = await getLine(orgId, c.req.param("id"));
    if (!line) return bad(c, "Not found", 404);
    return c.json({ data: await driverOptions(orgId, line) });
  }));

  /** Money in from a driver: link what is already logged, or log it over the weeks and link it. */
  app.post(`${PREFIX}/lines/:id/driver-transfer`, ...edit, requirePermission("settlements.collect"), lineAction(async (c, orgId, line, b) => {
    if (!(Number(line.amount) > 0)) return bad(c, "Only money coming in can be a driver payment.");
    const paymentId = b.paymentId ? String(b.paymentId) : null;
    const movementIds = Array.isArray(b.movementIds) ? (b.movementIds as unknown[]).map(String).slice(0, 20) : [];
    if (paymentId || movementIds.length) {
      if (![paymentId, ...movementIds].filter(Boolean).every((x) => UUID.test(String(x)))) return bad(c, "Pick the driver payment.");
      const which = paymentId ? { paymentId } : { movementIds };
      if (b.acceptAmount === true && toMinor(Number(b.seenAmount)) !== toMinor(Number(line.amount))) {
        // The person saw both amounts: the payment becomes what the bank shows.
        const r = await settleTransfer(money(c, orgId), { ...which, seenAmount: Number(b.seenAmount), lineId: String(line.id) });
        await logDriverSettle(c, orgId, r.driverId, "driver_payment_corrected", `Logged as J$${Number(b.seenAmount)}, the bank shows J$${r.amount}.`);
        if (!r.caughtUp) return c.json({ success: true, updating: true });
      } else {
        await driverMoney("link_transfer", { org: orgId, actor: actor(c), lineId: String(line.id), ...which });
      }
    } else {
      const weeks = Array.isArray(b.weeks) ? (b.weeks as Row[]) : [];
      const r = await logFromLine(money(c, orgId), line, {
        driverId: String(b.driverId || ""),
        kept: Number(b.kept || 0),
        noticeId: b.noticeId && UUID.test(String(b.noticeId)) ? String(b.noticeId) : undefined,
        otherMoney: otherMoneyIds(b.otherMoney),
        acceptAmount: b.acceptAmount === true,
        weeks: weeks.map((w) => ({
          week: String(w?.week || "").slice(0, 10),
          amount: Number(w?.amount),
          owed: Number(w?.owed),
          rowVersion: w?.rowVersion == null ? undefined : Number(w.rowVersion),
        })),
      });
      if (!r.caughtUp) return c.json({ success: true, updating: true });
    }
    return c.json({ success: true });
  }));

  /** Money out to a driver: link the payout, and mark it cleared when it was waiting for the bank. */
  app.post(`${PREFIX}/lines/:id/driver-payout`, ...edit, requirePermission("settlements.pay"), lineAction(async (c, orgId, line, b) => {
    const movementId = String(b.movementId || "");
    if (!UUID.test(movementId)) return bad(c, "Pick the payout.");
    const r = await clearPayout(money(c, orgId), {
      movementId,
      lineId: String(line.id),
      idempotencyKey: `bank-clear:${movementId}`,
      note: "Seen on the bank statement",
      differenceLabel: b.differenceLabel ? String(b.differenceLabel) : undefined,
      differenceNote: b.differenceNote ? String(b.differenceNote).slice(0, 300) : undefined,
    });
    return c.json({ success: true, cleared: r.cleared });
  }));

  /** Money out that is a driver's own payment, sent back by the bank: the payment is taken back and the driver is told. */
  app.post(`${PREFIX}/lines/:id/driver-sent-back`, ...edit, requirePermission("settlements.reverse"), lineAction(async (c, orgId, line, b) => {
    if (!(Number(line.amount) < 0)) return bad(c, "Only money going out can be a payment sent back.");
    const paymentId = b.paymentId ? String(b.paymentId) : null;
    const movementIds = Array.isArray(b.movementIds) ? (b.movementIds as unknown[]).map(String).slice(0, 20) : [];
    if (!(paymentId || movementIds.length) || ![paymentId, ...movementIds].filter(Boolean).every((x) => UUID.test(String(x)))) return bad(c, "Pick the driver payment.");
    const amount = Math.abs(Number(line.amount));
    const r = await settleTransfer(money(c, orgId), { paymentId, movementIds, seenAmount: amount, sentBackLineId: String(line.id), reason: "The bank sent this payment back." });
    await logDriverSettle(c, orgId, r.driverId, "driver_payment_sent_back", `J$${amount} sent back by the bank.`);
    return c.json({ success: true, ...(r.caughtUp ? {} : { updating: true }) });
  }));

  /** Money out that hands kept money back to a driver. */
  app.post(`${PREFIX}/lines/:id/driver-return`, ...edit, requirePermission("settlements.pay"), lineAction(async (c, orgId, line, b) => {
    const paymentId = String(b.paymentId || "");
    if (!UUID.test(paymentId)) return bad(c, "Pick the kept money.");
    await driverMoney("give_back", { org: orgId, actor: actor(c), lineId: String(line.id), paymentId, seenKeptMinor: toMinor(Number(b.seenKept)) });
    return c.json({ success: true });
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

  /** Rental payments that could be on this line (docs/plans/fleet-rental.md 7.7). The rental money is already counted, so this only ties the two together. */
  app.get(`${PREFIX}/lines/:id/rental-options`, ...edit, requirePermission("rentals.money"), lineAction(async (c, orgId, line) => {
    try {
      return c.json(await rentalRead(orgId, "bank_choices", { postedOn: line.posted_on }));
    } catch (e) {
      return rentalFail(c, e, "bank-options");
    }
  }));
  app.post(`${PREFIX}/lines/:id/rental-money`, ...edit, requirePermission("rentals.money"), lineAction(async (c, orgId, line, b) => {
    try {
      await rentalCommand(orgId, UUID.test(actor(c)) ? actor(c) : null, UUID.test(String(b.commandId)) ? String(b.commandId) : crypto.randomUUID(), "bank_match", { lineId: String(line.id), paymentIds: Array.isArray(b.paymentIds) ? b.paymentIds.map(String).slice(0, 100) : [] }, rentalPerms(c));
      return c.json({ success: true });
    } catch (e) {
      return rentalFail(c, e, "bank-match");
    }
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
    if (line.link_type === "rental_money") {
      try {
        await rentalCommand(orgId, UUID.test(actor(c)) ? actor(c) : null, crypto.randomUUID(), "bank_unmatch", { lineId: String(line.id) }, rentalPerms(c));
      } catch (e) {
        return rentalFail(c, e, "bank-unmatch");
      }
      await logLineChange(c, orgId, line, "bank_line_restored", "Unlinked from the rental money by hand.");
      return c.json({ success: true });
    }
    if (["driver_transfer", "driver_payout", "driver_return", "driver_sent_back"].includes(String(line.link_type))) {
      // The logged payment stays. Money a line handed back is kept for the driver again.
      await driverMoney("unlink_line", { org: orgId, actor: actor(c), lineId: String(line.id) });
      await logLineChange(c, orgId, line, "bank_line_restored", "Unlinked from the driver by hand.");
      return c.json({ success: true });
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
      if (s.type === "driver") {
        const more = s.others.length > 0 || s.also.length > 0;
        const logs = s.choice.kind === "log" || s.choice.kind === "notice" || s.choice.kind === "differs" || (s.choice.kind === "payout" && s.choice.waiting);
        const right = s.choice.kind === "payout" ? "settlements.pay" : "settlements.collect";
        if (more || logs || !may(c, right)) {
          failed.push({
            id,
            error: logs
              ? s.choice.kind === "differs" ? "Open these one by one: the amounts are not the same." : s.choice.kind !== "payout" ? "Open these one by one: they log a driver payment." : "Open these one by one: they mark a payout as cleared."
              : more ? "More than one record matches. Open the line and pick one." : "You can't link driver money.",
          });
          continue;
        }
      }
      try {
        if (s.type === "driver") {
          await applyLoggedChoice(money(c, orgId), id, s.choice);
          done.push(id);
        } else if (s.type === "link") {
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

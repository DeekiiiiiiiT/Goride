/**
 * "I sent it" from a driver, on the fleet's side (docs/plans/driver-bank-payments.md rules 22 to 26).
 * A message changes no balance. "Money received" logs the payment and answers the driver in one save;
 * "Not received" answers with a reason. Both work from the week, Driver Settlements and a bank line.
 */
import type { PoolDriver, PoolOwed } from "../../../packages/finance-core/src/bankDriverMatch.ts";
import { signFileLink } from "../_shared/objectStorage/index.ts";
import { periodDriverId } from "./bank_driver_lines.ts";
import { getServiceClient } from "./service_client.ts";
import { fromMinor, SettlementCommandError, toMinor } from "./settlement_commands.ts";
import {
  driverMoney,
  jamaicaToday,
  postTransfer,
  rematchBankLines,
  type MoneyContext,
} from "./settlement_money_actions.ts";

type Row = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS =
  "id, driver_id, weeks, amount_minor, sent_on, reference_code, receipt_key, status, reason, payment_id, answered_by, answered_at, created_at, kept_minor";

export type FleetNotice = {
  id: string;
  driverId: string;
  /** Every id this driver's weeks can be saved under. */
  driverIds: string[];
  driverName: string;
  /** null = they sent another amount; it is on the receipt. */
  amount: number | null;
  sentOn: string;
  /** What they owed when they sent it. */
  weeks: Array<{ week: string; owed: number }>;
  /** What they owe on every open week now. */
  owes: Array<{ week: string; owed: number; rowVersion?: number }>;
  code: string | null;
  receiptUrl: string | null;
  /** Kept money they took off what they sent: it goes on their weeks when this is received. */
  keptUsed: number;
  /** Why an earlier "Money received" was taken back. */
  reversedBecause: string | null;
};

/** What someone answered, for the person who opened it a moment later. */
export type NoticeAnswer = {
  status: "received" | "not_received";
  by: string | null;
  at: string;
  reason: string | null;
};

const sb = getServiceClient;

/** A link that opens the receipt for an hour. */
async function receiptLink(key: unknown): Promise<string | null> {
  if (!key) return null;
  try {
    return await signFileLink({
      key: String(key),
      secret: Deno.env.get("FILE_LINK_SECRET") ?? "",
      supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
      seconds: 3600,
    });
  } catch (e) {
    console.warn("[driver-notices] receipt link not made", e instanceof Error ? e.message : String(e));
    return null;
  }
}

async function pool(organizationId: string): Promise<{ owes: PoolOwed[]; drivers: PoolDriver[] }> {
  const today = jamaicaToday();
  const { data, error } = await sb().rpc("svc_bank_driver_match_pool", { p_org: organizationId, p_from: today, p_to: today });
  if (error) throw new Error(error.message);
  const p = (data || {}) as { owes?: PoolOwed[]; drivers?: PoolDriver[] };
  return { owes: p.owes || [], drivers: p.drivers || [] };
}

async function present(organizationId: string, rows: Row[]): Promise<FleetNotice[]> {
  if (!rows.length) return [];
  const { owes, drivers } = await pool(organizationId);
  return Promise.all(rows.map(async (n) => {
    const id = String(n.driver_id);
    const who = drivers.find((d) => d.id === id) ?? drivers.find((d) => d.otherId === id);
    const ids = who ? [...new Set([who.id, who.otherId].filter(Boolean) as string[])] : [id];
    return {
      id: String(n.id),
      driverId: id,
      driverIds: ids,
      driverName: who?.name || "Driver",
      amount: n.amount_minor == null ? null : fromMinor(Number(n.amount_minor)),
      sentOn: String(n.sent_on),
      weeks: ((n.weeks || []) as Array<{ week: string; owedMinor: number }>).map((w) => ({ week: String(w.week), owed: fromMinor(Number(w.owedMinor) || 0) })),
      owes: owes
        .filter((w) => ids.includes(w.driverId))
        .map((w) => ({ week: w.week, owed: fromMinor(w.owedMinor), rowVersion: w.rowVersion }))
        .sort((a, b) => a.week.localeCompare(b.week)),
      code: n.reference_code ? String(n.reference_code) : null,
      receiptUrl: await receiptLink(n.receipt_key),
      keptUsed: fromMinor(Number(n.kept_minor) || 0),
      reversedBecause: n.reason ? String(n.reason) : null,
    };
  }));
}

/** Every message waiting for an answer, oldest first. */
export async function listNotices(organizationId: string): Promise<FleetNotice[]> {
  const { data, error } = await sb()
    .from("fleet_driver_payment_notices")
    .select(COLUMNS)
    .eq("organization_id", organizationId)
    .eq("status", "sent")
    .order("sent_on", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  return present(organizationId, (data || []) as unknown as Row[]);
}

async function loadNotice(organizationId: string, id: string): Promise<Row> {
  if (!UUID.test(id)) throw new SettlementCommandError("NOTICE_NOT_FOUND", "That message from the driver was not found.", 404);
  const { data, error } = await sb()
    .from("fleet_driver_payment_notices")
    .select(COLUMNS)
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new SettlementCommandError("NOTICE_NOT_FOUND", "That message from the driver was not found.", 404);
  return data as unknown as Row;
}

export async function personName(userId: unknown): Promise<string | null> {
  if (!UUID.test(String(userId || ""))) return null;
  try {
    const { data } = await sb().auth.admin.getUserById(String(userId));
    const meta = (data?.user?.user_metadata || {}) as Row;
    return String(meta.name || meta.full_name || data?.user?.email || "") || null;
  } catch {
    return null;
  }
}

/** One message as it is now: still waiting, or what someone answered. */
export async function noticeNow(organizationId: string, id: string): Promise<{ notice: FleetNotice; answer: NoticeAnswer | null }> {
  const row = await loadNotice(organizationId, id);
  const [notice] = await present(organizationId, [row]);
  if (row.status === "sent") return { notice, answer: null };
  return {
    notice: { ...notice, reversedBecause: null },
    answer: {
      status: row.status as NoticeAnswer["status"],
      by: await personName(row.answered_by),
      at: String(row.answered_at),
      reason: row.reason ? String(row.reason) : null,
    },
  };
}

/** A refusal comes with the message as it is now, so the screen can show the new figure or the answer. */
async function withNow<T>(organizationId: string, id: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (e) {
    if (e instanceof SettlementCommandError && e.status === 409) {
      e.details = { ...(e.details || {}), ...(await noticeNow(organizationId, id).catch(() => ({}))) };
    }
    throw e;
  }
}

export type NoticeWeeks = Array<{ week: string; amount: number; owed: number; rowVersion?: number }>;

/**
 * Money received. The weeks are the split the screen showed; the save refuses them when what the
 * driver owes moved, when a week closed, or when someone else answered first.
 */
export async function receiveNotice(
  ctx: MoneyContext,
  id: string,
  input: { amount: number; weeks: NoticeWeeks; kept: number; acceptAmount?: boolean },
): Promise<{ paymentId: string; caughtUp: boolean }> {
  const org = ctx.organizationId;
  const clean =
    Number.isFinite(input.amount) && input.amount > 0 && input.kept >= 0 && input.weeks.length <= 60 &&
    new Set(input.weeks.map((w) => w.week)).size === input.weeks.length &&
    input.weeks.every((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.week) && w.amount > 0 && Number.isFinite(w.owed));
  if (!clean) throw new SettlementCommandError("INVALID_TRANSFER", "Check the amount.", 400);
  const saved = await withNow(org, id, async () => {
    const row = await loadNotice(org, id);
    if (row.status !== "sent") throw new SettlementCommandError("ALREADY_ANSWERED", "Someone already answered this.", 409);
    const driverId = periodDriverId(await pool(org), String(row.driver_id), input.weeks.map((w) => w.week));
    const r = await postTransfer(ctx, {
      driverId,
      noticeId: id,
      acceptAmount: input.acceptAmount,
      amountMinor: toMinor(input.amount),
      keptMinor: toMinor(input.kept),
      paidOn: String(row.sent_on),
      reference: row.reference_code ? String(row.reference_code) : undefined,
      reason: "Bank transfer from the driver",
      weeks: input.weeks.map((w) => ({ week: w.week, amountMinor: toMinor(w.amount), owedMinor: toMinor(w.owed), rowVersion: w.rowVersion })),
    });
    return { ...r, sentOn: String(row.sent_on) };
  });
  await rematchBankLines(org, [saved.paymentId], saved.sentOn);
  return { paymentId: saved.paymentId, caughtUp: saved.caughtUp };
}

/** Not received: the driver sees the reason and can send again. */
export async function declineNotice(ctx: MoneyContext, id: string, reason: string): Promise<void> {
  const org = ctx.organizationId;
  const row = await loadNotice(org, id);
  await withNow(org, id, () => driverMoney("decline_notice", { org, actor: ctx.actorId, noticeId: id, reason }));
  await rematchBankLines(org, [id], String(row.sent_on));
}

/** Where drivers pay was changed in the last 14 days: every owner and manager is told (rule 28). */
export async function payAccountChange(organizationId: string): Promise<
  { version: number; at: string; by: string | null; nickname: string | null; last4: string | null; on: boolean } | null
> {
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data, error } = await sb()
    .from("fleet_money_account_details")
    .select("account_id, version, updated_at, updated_by, drivers_pay_here")
    .eq("organization_id", organizationId)
    .not("shown_at", "is", null)
    .gte("updated_at", since)
    .order("version", { ascending: false })
    .order("drivers_pay_here", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as unknown as Row;
  const { data: acct } = await sb()
    .from("fleet_money_accounts")
    .select("nickname, last4")
    .eq("organization_id", organizationId)
    .eq("id", String(row.account_id))
    .maybeSingle();
  return {
    version: Number(row.version),
    at: String(row.updated_at),
    by: await personName(row.updated_by),
    nickname: acct?.nickname ? String(acct.nickname) : null,
    last4: acct?.last4 ? String(acct.last4) : null,
    on: row.drivers_pay_here === true,
  };
}

/** "Main ••4821": the account drivers pay into, for the people who check the bank. */
export async function payAccountLabel(organizationId: string): Promise<{ nickname: string; last4: string | null } | null> {
  const { data, error } = await sb()
    .from("fleet_money_account_details")
    .select("account_id")
    .eq("organization_id", organizationId)
    .eq("drivers_pay_here", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { data: acct } = await sb()
    .from("fleet_money_accounts")
    .select("nickname, last4")
    .eq("organization_id", organizationId)
    .eq("id", String((data as Row).account_id))
    .maybeSingle();
  return acct ? { nickname: String(acct.nickname), last4: acct.last4 ? String(acct.last4) : null } : null;
}

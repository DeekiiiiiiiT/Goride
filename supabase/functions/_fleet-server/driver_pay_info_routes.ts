/**
 * Roam Driver: where to pay the fleet, and "I sent it" (docs/plans/driver-bank-payments.md §7, §9).
 *
 *   GET  /driver-pay-info        what they owe on reconciled weeks, which weeks are still pending, the fleet's account, their code, their messages
 *   POST /driver-pay-info/sent   "I sent it": changes no balance
 *   POST /driver-pay-info/seen   they opened an answer or the new account
 *   GET  /driver-bank-account    their own account, where the fleet pays them (never the whole number)
 *   PUT  /driver-bank-account    they save or change it, with the number typed twice
 *
 * The driver and the company come from the sign-in, never from the request. The answer holds a full
 * account number, so it is never kept by the phone or anything in between, and never logged.
 */
import type { Context } from "npm:hono@4.3.11";
import { logAdminAction } from "./audit_log.ts";
import { requireAuth } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import { expandDriverIdVariants } from "./driver_vehicle_assignment.ts";
import { verifyFileLink } from "../_shared/objectStorage/index.ts";
import { fromMinor, SettlementCommandError, toMinor } from "./settlement_commands.ts";
import { driverMoney, driversByAnyId, rematchBankLines } from "./settlement_money_actions.ts";

type RouteApp = Record<"get" | "post" | "put", (path: string, ...handlers: unknown[]) => void>;
type Row = Record<string, unknown>;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** "Account changed" is shown for this long (rule 29). */
const CHANGED_DAYS = 14;

/** The signed-in person as a driver of this company, or a refusal. */
async function me(c: Context): Promise<{ org: string; driverId: string; ids: string[]; name: string }> {
  const org = getOrgId(c);
  const userId = String((c.get("rbacUser") as { userId?: string } | undefined)?.userId || "").trim();
  if (!org || !userId) throw new SettlementCommandError("NOT_A_FLEET_DRIVER", "This is for drivers of a fleet.", 403);
  const mine = await expandDriverIdVariants(userId);
  const rows = await driversByAnyId(org, mine);
  const row = rows.find((d) => d.id === userId) ?? rows[0];
  if (!row) throw new SettlementCommandError("NOT_A_FLEET_DRIVER", "This is for drivers of a fleet.", 403);
  return { org, driverId: row.id, ids: [...new Set([row.id, row.otherId, ...mine].filter(Boolean) as string[])], name: row.name };
}

/** A receipt this company's driver uploaded to our own storage: its place there, never the link itself. */
export async function receiptKeyFrom(url: unknown, org: string, secret = Deno.env.get("FILE_LINK_SECRET") ?? ""): Promise<string> {
  const refused = () => new SettlementCommandError("RECEIPT_REQUIRED", "That photo didn't upload. Add it again.", 400);
  let params: URLSearchParams;
  try {
    params = new URL(String(url)).searchParams;
  } catch {
    throw refused();
  }
  if (!secret) throw refused();
  const link = await verifyFileLink(params, secret);
  if (!link.ok || !link.key.startsWith(`fleet-docs/${org}/`)) throw refused();
  return link.key;
}

async function read(org: string, driverId: string, ids: string[]): Promise<Row> {
  const ask = async () => {
    const { data, error } = await getServiceClient().rpc("svc_driver_pay_info", { p_org: org, p_driver: driverId, p_ids: ids });
    if (error) throw new Error(error.message);
    if (!data) throw new SettlementCommandError("NOT_A_FLEET_DRIVER", "This is for drivers of a fleet.", 403);
    return data as Row;
  };
  const info = await ask();
  if (info.code) return info;
  const { error } = await getServiceClient().rpc("svc_ensure_driver_codes", { p_org: org });
  if (error) throw new Error(error.message);
  return ask();
}

function present(info: Row, now = Date.now()) {
  const a = info.account as Row | null;
  const changedAt = a?.changedAt ? String(a.changedAt) : null;
  return {
    weeks: ((info.weeks || []) as Row[]).map((w) => ({ week: String(w.week), owed: fromMinor(Number(w.owedMinor) || 0) })),
    // Still being reconciled: never a figure, it can still move.
    pendingWeeks: ((info.pendingWeeks || []) as Row[]).map((w) => ({ week: String(w.week), toPay: w.toPay === true })),
    account: a
      ? {
        accountName: String(a.accountName || ""),
        bankName: String(a.bankName || ""),
        branch: String(a.branch || ""),
        accountNumber: String(a.accountNumber || ""),
        accountType: String(a.accountType || ""),
        version: Number(a.version) || 0,
        changedAt: changedAt && now - Date.parse(changedAt) < CHANGED_DAYS * 86_400_000 ? changedAt : null,
        isNew: a.isNew === true && !!changedAt && now - Date.parse(changedAt) < CHANGED_DAYS * 86_400_000,
      }
      : null,
    code: info.code ? String(info.code) : null,
    kept: fromMinor(Number(info.keptMinor) || 0),
    // What comes off the next payment.
    keptFree: fromMinor(Number(info.keptFreeMinor) || 0),
    notices: ((info.notices || []) as Row[]).map((n) => ({
      id: String(n.id),
      weeks: ((n.weeks || []) as Row[]).map((w) => ({ week: String(w.week), owed: fromMinor(Number(w.owedMinor) || 0) })),
      amount: n.amountMinor == null ? null : fromMinor(Number(n.amountMinor)),
      // What the bank showed, and the kept money they counted.
      arrived: n.arrivedMinor == null ? null : fromMinor(Number(n.arrivedMinor)),
      keptUsed: fromMinor(Number(n.keptMinor) || 0),
      sentOn: String(n.sentOn),
      status: String(n.status),
      reason: n.reason ? String(n.reason) : null,
      answeredAt: n.answeredAt ? String(n.answeredAt) : null,
      seen: n.seen === true,
    })),
  };
}

/** The driver's own account as their phone shows it. `seen` goes back with a change, so an old screen can't save over a new one. */
async function readOwnAccount(org: string, driverId: string, ids: string[]): Promise<Row | null> {
  const { data, error } = await getServiceClient()
    .from("fleet_driver_bank_accounts")
    .select("driver_id, account_name, bank_name, branch, account_number, account_type, updated_at")
    .eq("organization_id", org)
    .in("driver_id", ids);
  if (error) throw new Error(error.message);
  const rows = (data || []) as Row[];
  const row = rows.find((r) => r.driver_id === driverId) ?? rows[0];
  if (!row) return null;
  return {
    accountName: String(row.account_name || ""),
    bankName: String(row.bank_name || ""),
    branch: String(row.branch || ""),
    accountType: row.account_type ?? null,
    last4: String(row.account_number || "").slice(-4) || null,
    seen: String(row.updated_at),
  };
}

async function saveOwnAccount(who: { org: string; driverId: string; ids: string[]; name: string; userId: string }, b: Row): Promise<void> {
  const text = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");
  const wrong = (message: string, field: string) => new SettlementCommandError("INVALID_DETAILS", message, 400, { field });
  const saved = { accountName: text(b.accountName), bankName: text(b.bankName), branch: text(b.branch) };
  const asks = { accountName: "Type the name on the account.", bankName: "Pick your bank.", branch: "Type the branch." };
  for (const [field, ask] of Object.entries(asks)) {
    const v = saved[field as keyof typeof saved];
    if (!v) throw wrong(ask, field);
    if (v.length > 80) throw wrong("Keep it under 80 letters.", field);
  }
  const accountNumber = String(b.accountNumber ?? "");
  if (!/^\d{5,20}$/.test(accountNumber)) throw wrong("Only digits, 5 to 20 of them.", "accountNumber");
  if (String(b.accountNumberAgain ?? "") !== accountNumber) throw wrong("The two numbers don't match.", "accountNumberAgain");
  if (b.accountType !== "savings" && b.accountType !== "chequing") throw wrong("Pick savings or chequing.", "accountType");
  const seen = b.seen == null ? null : String(b.seen);
  if (seen !== null && !Number.isFinite(Date.parse(seen))) throw wrong("Close this and try again.", "accountNumber");
  const done = await driverMoney("save_bank_account", {
    org: who.org, driverId: who.driverId, driverIds: who.ids, ...saved, accountNumber, accountType: b.accountType, seen,
  });
  if (!done.changed) return;
  await logAdminAction({
    actorId: who.userId,
    actorName: who.name,
    action: "driver_bank_account_changed",
    targetId: who.driverId,
    targetEmail: who.name,
    details: `Last 4 before ${done.last4Before ? `••${done.last4Before}` : "none"}, after ••${done.last4After}.`,
    orgId: who.org,
  });
}

export function registerDriverPayInfoRoutes(route: RouteApp) {
  const guard = (fn: (c: Context) => Promise<Response>) => async (c: Context) => {
    c.header("Cache-Control", "no-store");
    try {
      return await fn(c);
    } catch (e) {
      if (e instanceof SettlementCommandError) return c.json({ error: e.message, code: e.code, ...(e.details || {}) }, e.status as 400);
      console.error("[driver-pay-info]", c.req.method, (e as { message?: string })?.message ?? e);
      return c.json({ error: "Something went wrong. Try again." }, 500);
    }
  };
  const auth = requireAuth({ strict: true, requireOrg: true });

  route.get("/driver-pay-info", auth, guard(async (c) => {
    const { org, driverId, ids } = await me(c);
    return c.json(present(await read(org, driverId, ids)));
  }));

  route.post("/driver-pay-info/sent", auth, guard(async (c) => {
    const { org, driverId, ids } = await me(c);
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const weeks = Array.isArray(b.weeks) ? [...new Set((b.weeks as unknown[]).map(String))].filter((w) => YMD.test(w)).slice(0, 60) : [];
    const sentOn = String(b.sentOn || "");
    const seenTotal = Number(b.seenTotal);
    if (!weeks.length || !YMD.test(sentOn) || !Number.isFinite(seenTotal)) {
      throw new SettlementCommandError("INVALID_NOTICE", "Something is missing. Close this and try again.", 400);
    }
    const info = await read(org, driverId, ids);
    const saved = await driverMoney("save_notice", {
      org,
      driverId,
      driverIds: ids,
      weeks,
      seenTotalMinor: toMinor(seenTotal),
      // An app from before kept money was counted sends nothing here and pays the full amount.
      seenKeptMinor: b.seenKept == null || !Number.isFinite(Number(b.seenKept)) ? null : toMinor(Number(b.seenKept)),
      different: b.different === true,
      sentOn,
      code: info.code ?? null,
      receiptKey: b.receiptUrl ? await receiptKeyFrom(b.receiptUrl, org) : null,
      clientKey: String(b.clientKey || ""),
    });
    // A bank line that already waits can now say "the driver says they sent this".
    if (!saved.already) await rematchBankLines(org, [String(saved.id)], sentOn);
    return c.json({ success: true, id: saved.id, info: present(await read(org, driverId, ids)) });
  }));

  route.post("/driver-pay-info/seen", auth, guard(async (c) => {
    const { org, driverId } = await me(c);
    const b = (await c.req.json().catch(() => ({}))) as Row;
    await driverMoney("pay_seen", {
      org,
      driverId,
      noticeIds: Array.isArray(b.noticeIds) ? (b.noticeIds as unknown[]).map(String).slice(0, 60) : [],
      accountVersion: Number.isInteger(b.accountVersion) ? b.accountVersion : null,
    });
    return c.json({ success: true });
  }));

  route.get("/driver-bank-account", auth, guard(async (c) => {
    const { org, driverId, ids } = await me(c);
    return c.json({ data: await readOwnAccount(org, driverId, ids) });
  }));

  route.put("/driver-bank-account", auth, guard(async (c) => {
    const who = await me(c);
    const userId = String((c.get("rbacUser") as { userId: string }).userId);
    await saveOwnAccount({ ...who, userId }, (await c.req.json().catch(() => ({}))) as Row);
    return c.json({ data: await readOwnAccount(who.org, who.driverId, who.ids) });
  }));
}

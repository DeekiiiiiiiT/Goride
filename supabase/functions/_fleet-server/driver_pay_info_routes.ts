/**
 * Roam Driver: where to pay the fleet, and "I sent it" (docs/plans/driver-bank-payments.md §7, §9).
 *
 *   GET  /driver-pay-info        what they owe on open weeks, the fleet's account, their code, their messages
 *   POST /driver-pay-info/sent   "I sent it": changes no balance
 *   POST /driver-pay-info/seen   they opened an answer or the new account
 *
 * The driver and the company come from the sign-in, never from the request. The answer holds a full
 * account number, so it is never kept by the phone or anything in between, and never logged.
 */
import type { Context } from "npm:hono@4.3.11";
import { requireAuth } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import { getServiceClient } from "./service_client.ts";
import { expandDriverIdVariants } from "./driver_vehicle_assignment.ts";
import { verifyFileLink } from "../_shared/objectStorage/index.ts";
import { fromMinor, SettlementCommandError, toMinor } from "./settlement_commands.ts";
import { driverMoney, driversByAnyId, rematchBankLines } from "./settlement_money_actions.ts";

type RouteApp = Record<"get" | "post", (path: string, ...handlers: unknown[]) => void>;
type Row = Record<string, unknown>;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** "Account changed" is shown for this long (rule 29). */
const CHANGED_DAYS = 14;

/** The signed-in person as a driver of this company, or a refusal. */
async function me(c: Context): Promise<{ org: string; driverId: string; ids: string[] }> {
  const org = getOrgId(c);
  const userId = String((c.get("rbacUser") as { userId?: string } | undefined)?.userId || "").trim();
  if (!org || !userId) throw new SettlementCommandError("NOT_A_FLEET_DRIVER", "This is for drivers of a fleet.", 403);
  const mine = await expandDriverIdVariants(userId);
  const rows = await driversByAnyId(org, mine);
  const row = rows.find((d) => d.id === userId) ?? rows[0];
  if (!row) throw new SettlementCommandError("NOT_A_FLEET_DRIVER", "This is for drivers of a fleet.", 403);
  return { org, driverId: row.id, ids: [...new Set([row.id, row.otherId, ...mine].filter(Boolean) as string[])] };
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
    notices: ((info.notices || []) as Row[]).map((n) => ({
      id: String(n.id),
      weeks: ((n.weeks || []) as Row[]).map((w) => ({ week: String(w.week), owed: fromMinor(Number(w.owedMinor) || 0) })),
      amount: n.amountMinor == null ? null : fromMinor(Number(n.amountMinor)),
      sentOn: String(n.sentOn),
      status: String(n.status),
      reason: n.reason ? String(n.reason) : null,
      answeredAt: n.answeredAt ? String(n.answeredAt) : null,
      seen: n.seen === true,
    })),
  };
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
}

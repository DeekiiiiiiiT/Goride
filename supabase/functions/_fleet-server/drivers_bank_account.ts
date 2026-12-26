/**
 * A company driver's own bank account, kept in its own private table and never sent with a list
 * (docs/plans/driver-bank-payments.md F-01, F15).
 *   GET  /drivers/:id/bank-account           where to pay this driver
 *   POST /drivers/:id/bank-account/checked   "I checked this with the driver" (rule 32)
 * Only the driver changes it, in Roam Driver (driver_pay_info_routes.ts).
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { logAdminAction } from "./audit_log.ts";
import { getOrgId } from "./org_scope.ts";
import { effectiveRole, hasPermission, requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";
import { SettlementCommandError } from "./settlement_commands.ts";
import { driverMoney, driversByAnyId } from "./settlement_money_actions.ts";

type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? "").trim() || null;

/** The driver's own record keeps its bank details for that driver only. */
export function withoutBankInfo<T extends Row>(driver: T, viewerId?: string | null): T {
  if (!driver || typeof driver !== "object" || !("bankInfo" in driver)) return driver;
  if (viewerId && String(driver.id) === viewerId) return driver;
  const { bankInfo: _private, ...rest } = driver;
  return rest as T;
}

/** This company's driver and every id their account can be saved under, or null. */
async function driverOf(c: Context): Promise<{ org: string; ids: string[]; name: string } | null> {
  const org = getOrgId(c);
  const id = String(c.req.param("id") || "").trim();
  if (!org || !id) return null;
  // By either id: a week can be filed under a driver's second one.
  const rows = await driversByAnyId(org, [id]);
  if (!rows.length) return null;
  return { org, ids: [...new Set(rows.flatMap((d) => [d.id, d.otherId ?? d.id]))], name: rows[0].name };
}

async function getBankAccount(c: Context) {
  c.header("Cache-Control", "no-store");
  try {
    const user = c.get("rbacUser") as RbacUser;
    const driver = await driverOf(c);
    if (!driver) return c.json({ error: "Driver not found" }, 404);
    const { data, error } = await getServiceClient()
      .from("fleet_driver_bank_accounts")
      .select("account_name, bank_name, branch, account_number, account_type, details_changed_at, checked_at")
      .eq("organization_id", driver.org)
      .in("driver_id", driver.ids)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const saved = data as Row | null;
    const number = text(saved?.account_number);
    const bank = text(saved?.bank_name);
    if (!saved || (!number && !bank)) return c.json({ data: null });
    return c.json({
      data: {
        accountName: text(saved.account_name),
        bankName: bank,
        branch: text(saved.branch),
        accountType: text(saved.account_type),
        last4: number ? number.slice(-4) : null,
        // The whole number only for people who can edit drivers.
        accountNumber: number && hasPermission(effectiveRole(user), "drivers.edit") ? number : null,
        changedAt: saved.details_changed_at ?? null,
        // Changed since anyone checked it with the driver: a bank transfer waits for that.
        needsCheck: !!saved.details_changed_at && !saved.checked_at,
      },
    });
  } catch (e) {
    console.error("[drivers/bank-account]", e instanceof Error ? e.message : String(e));
    return c.json({ error: "Couldn't load the bank account. Try again." }, 500);
  }
}

async function checkBankAccount(c: Context) {
  c.header("Cache-Control", "no-store");
  try {
    const user = c.get("rbacUser") as RbacUser;
    const driver = await driverOf(c);
    if (!driver) return c.json({ error: "Driver not found" }, 404);
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const changedAt = String(b.changedAt || "");
    if (!Number.isFinite(Date.parse(changedAt))) return c.json({ error: "Close this and try again." }, 400);
    const done = await driverMoney("check_bank_account", { org: driver.org, driverIds: driver.ids, changedAt, actor: user.userId });
    if (done.changed) {
      await logAdminAction({
        actorId: user.userId,
        actorName: String(user.email || user.userId),
        action: "driver_bank_account_checked",
        targetId: driver.ids[0],
        targetEmail: driver.name,
        details: `Checked with the driver. Last 4 ${done.last4}.`,
        orgId: driver.org,
      });
    }
    return c.json({ success: true });
  } catch (e) {
    if (e instanceof SettlementCommandError) return c.json({ error: e.message, code: e.code }, e.status as 409);
    console.error("[drivers/bank-account/checked]", e instanceof Error ? e.message : String(e));
    return c.json({ error: "Couldn't save that. Try again." }, 500);
  }
}

export function registerDriversBankAccountRoutes(app: Hono) {
  app.get(
    "/make-server-37f42386/drivers/:id/bank-account",
    requireAuth({ requireOrg: true }),
    requirePermission("drivers.view"),
    getBankAccount,
  );
  app.post(
    "/make-server-37f42386/drivers/:id/bank-account/checked",
    requireAuth({ requireOrg: true }),
    requirePermission("settlements.pay"),
    checkBankAccount,
  );
}

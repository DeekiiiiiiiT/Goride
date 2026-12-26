/**
 * A company driver's own bank account, kept in its own private table and never sent with a list
 * (docs/plans/driver-bank-payments.md F-01, F15).
 * GET /drivers/:id/bank-account
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { getOrgId } from "./org_scope.ts";
import { effectiveRole, hasPermission, requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";

type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? "").trim() || null;

/** The driver's own record keeps its bank details for that driver only. */
export function withoutBankInfo<T extends Row>(driver: T, viewerId?: string | null): T {
  if (!driver || typeof driver !== "object" || !("bankInfo" in driver)) return driver;
  if (viewerId && String(driver.id) === viewerId) return driver;
  const { bankInfo: _private, ...rest } = driver;
  return rest as T;
}

async function getBankAccount(c: Context) {
  c.header("Cache-Control", "no-store");
  try {
    const org = getOrgId(c);
    const id = String(c.req.param("id") || "").trim();
    const user = c.get("rbacUser") as RbacUser;
    const record = id ? ((await kv.get(`driver:${id}`)) as Row | null) : null;
    if (!org || !record || String(record.organizationId || "") !== org) return c.json({ error: "Driver not found" }, 404);
    const { data, error } = await getServiceClient()
      .from("fleet_driver_bank_accounts")
      .select("account_name, bank_name, branch, account_number, account_type, details_changed_at")
      .eq("organization_id", org)
      .in("driver_id", [...new Set([id, String(record.driverId || id)])])
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const old = (record.bankInfo || {}) as Row;
    const saved = data as Row | null;
    const number = text(saved ? saved.account_number : old.accountNumber);
    const bank = text(saved ? saved.bank_name : old.bankName);
    if (!number && !bank) return c.json({ data: null });
    return c.json({
      data: {
        accountName: text(saved ? saved.account_name : old.accountName),
        bankName: bank,
        branch: text(saved ? saved.branch : old.branch),
        accountType: text(saved ? saved.account_type : old.accountType),
        last4: number ? number.slice(-4) : null,
        // The whole number only for people who can edit drivers.
        accountNumber: number && hasPermission(effectiveRole(user), "drivers.edit") ? number : null,
        changedAt: saved?.details_changed_at ?? null,
      },
    });
  } catch (e) {
    console.error("[drivers/bank-account]", e instanceof Error ? e.message : String(e));
    return c.json({ error: "Couldn't load the bank account. Try again." }, 500);
  }
}

export function registerDriversBankAccountRoutes(app: Hono) {
  app.get(
    "/make-server-37f42386/drivers/:id/bank-account",
    requireAuth({ requireOrg: true }),
    requirePermission("drivers.view"),
    getBankAccount,
  );
}

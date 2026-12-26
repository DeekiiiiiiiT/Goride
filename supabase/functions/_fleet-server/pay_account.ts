/**
 * The company account drivers pay into (docs/plans/driver-bank-payments.md rules 27 to 29).
 * Changed bank details are the usual payment fraud, so a change needs the owner, the number typed
 * twice and a sign-in from the last 15 minutes. The full number is never logged.
 */
import { logAdminAction } from "./audit_log.ts";
import { getServiceClient } from "./service_client.ts";
import { SettlementCommandError } from "./settlement_commands.ts";
import { driverMoney } from "./settlement_money_actions.ts";
import { assertMfaIfRequired } from "./team_staff_service.ts";

type Row = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const FRESH_SIGN_IN_MINUTES = 15;

export type PayAccount = {
  accountId: string;
  nickname: string;
  bankName: string;
  isActive: boolean;
  accountName: string;
  branch: string;
  accountNumber: string;
  accountType: "savings" | "chequing" | null;
  driversPayHere: boolean;
  /** Sent back when saving; 0 = nothing saved yet. */
  version: number;
  /** Another account drivers pay into now. */
  payHereNow: { id: string; nickname: string } | null;
};

const notFound = () => new SettlementCommandError("ACCOUNT_NOT_FOUND", "That account was not found.", 404);

export async function readPayAccount(organizationId: string, accountId: string): Promise<PayAccount> {
  if (!UUID.test(accountId)) throw notFound();
  const db = getServiceClient();
  const [acct, details, accounts] = await Promise.all([
    db.from("fleet_money_accounts").select("id, kind, nickname, bank_name, is_active").eq("organization_id", organizationId).eq("id", accountId).maybeSingle(),
    db.from("fleet_money_account_details")
      .select("account_id, account_name, branch, account_number, account_type, drivers_pay_here, version")
      .eq("organization_id", organizationId),
    db.from("fleet_money_accounts").select("id, nickname").eq("organization_id", organizationId),
  ]);
  for (const r of [acct, details, accounts]) if (r.error) throw new Error(r.error.message);
  const a = acct.data as Row | null;
  if (!a) throw notFound();
  if (a.kind !== "bank") throw new SettlementCommandError("NOT_A_BANK_ACCOUNT", "Drivers pay into a bank account, not a card.", 400);
  const rows = (details.data || []) as Row[];
  const d = rows.find((x) => String(x.account_id) === accountId);
  const other = rows.find((x) => x.drivers_pay_here === true && String(x.account_id) !== accountId);
  const otherName = other && ((accounts.data || []) as Row[]).find((x) => String(x.id) === String(other.account_id))?.nickname;
  return {
    accountId,
    nickname: String(a.nickname),
    bankName: String(a.bank_name),
    isActive: a.is_active !== false,
    accountName: String(d?.account_name || ""),
    branch: String(d?.branch || ""),
    accountNumber: String(d?.account_number || ""),
    accountType: (d?.account_type as PayAccount["accountType"]) ?? null,
    driversPayHere: d?.drivers_pay_here === true,
    version: Number(d?.version) || 0,
    payHereNow: other ? { id: String(other.account_id), nickname: String(otherName || "another account") } : null,
  };
}

/** When this person last typed a password or used their sign-in, from the token (already verified). */
export function signedInAt(authHeader: string): number | null {
  try {
    const mid = authHeader.replace(/^Bearer\s+/i, "").trim().split(".")[1];
    const payload = JSON.parse(atob(mid.replace(/-/g, "+").replace(/_/g, "/"))) as { amr?: Array<{ timestamp?: number }> };
    const times = (payload.amr || []).map((x) => Number(x?.timestamp)).filter((n) => Number.isFinite(n) && n > 0);
    return times.length ? Math.max(...times) * 1000 : null;
  } catch {
    return null;
  }
}

export function assertFreshSignIn(authHeader: string, now = Date.now()): void {
  const at = signedInAt(authHeader);
  if (at === null || now - at > FRESH_SIGN_IN_MINUTES * 60_000) {
    throw new SettlementCommandError("SIGN_IN_AGAIN", "Sign in again to change where drivers pay.", 403);
  }
}

export async function savePayAccount(
  who: { organizationId: string; userId: string; name: string; authHeader: string },
  accountId: string,
  b: Row,
): Promise<{ changed: boolean; version: number }> {
  if (!UUID.test(accountId)) throw notFound();
  const wrong = (message: string, field: string) => new SettlementCommandError("INVALID_DETAILS", message, 400, { field });
  const text = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");
  const accountName = text(b.accountName);
  const branch = text(b.branch);
  const number = String(b.accountNumber ?? "");
  const type = b.accountType === "savings" || b.accountType === "chequing" ? b.accountType : null;
  const here = b.driversPayHere === true;
  if (accountName.length > 80) throw wrong("Keep the name under 80 letters.", "accountName");
  if (branch.length > 80) throw wrong("Keep the branch under 80 letters.", "branch");
  if (number && !/^\d{5,20}$/.test(number)) throw wrong("Only digits, 5 to 20 of them.", "accountNumber");
  if (here && !accountName) throw wrong("Type the name on the account.", "accountName");
  if (here && !branch) throw wrong("Type the branch.", "branch");
  if (here && !number) throw wrong("Type the full account number.", "accountNumber");
  if (here && !type) throw wrong("Pick savings or chequing.", "accountType");

  const now = await readPayAccount(who.organizationId, accountId);
  const same = accountName === now.accountName && branch === now.branch && number === now.accountNumber && type === now.accountType;
  if (same && here === now.driversPayHere) return { changed: false, version: now.version };
  // Only turning it off sends no driver anywhere new, so the number isn't asked for again.
  if (number && !(same && !here) && String(b.accountNumberAgain ?? "") !== number) {
    throw wrong("The two numbers don't match.", "accountNumberAgain");
  }
  assertFreshSignIn(who.authHeader);
  const mfa = await assertMfaIfRequired(getServiceClient() as unknown as Parameters<typeof assertMfaIfRequired>[0], who.organizationId, who.userId);
  if (mfa) throw new SettlementCommandError("MFA_REQUIRED", mfa, 403);

  const saved = await driverMoney("save_pay_account", {
    org: who.organizationId,
    actor: who.userId,
    accountId,
    accountName,
    branch,
    accountNumber: number,
    accountType: type,
    driversPayHere: here,
    seenVersion: Number(b.version) || 0,
  });
  if (saved.changed) {
    const end = (v: unknown) => (v ? `••${v}` : "none");
    await logAdminAction({
      actorId: who.userId,
      actorName: who.name,
      action: here ? "drivers_pay_account_changed" : saved.wasPayHere ? "drivers_pay_account_off" : "account_details_changed",
      targetId: accountId,
      targetEmail: String(saved.nickname || ""),
      details: `Last 4 before ${end(saved.last4Before)}, after ${end(saved.last4After)}. Drivers pay here: ${here ? "yes" : "no"}.`,
      orgId: who.organizationId,
    });
  }
  return { changed: saved.changed === true, version: Number(saved.version) || 0 };
}

/** An account edit the database refused because drivers pay into it, in plain words. */
export function payAccountError(error: { message: string; hint?: string | null; code?: string }): Error {
  const code = String(error.hint || "");
  return ["PAY_HERE_ACCOUNT", "LAST4_FROM_DETAILS"].includes(code) ? new SettlementCommandError(code, error.message, 409) : new Error(error.message);
}

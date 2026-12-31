/**
 * Delete my account — one shared flow for Roam Fleet, Roam Driver and Roam Plug.
 * docs/account-deletion-plan.md. Routes: identity `GET /account/deletion-check`,
 * identity `POST /account/delete`, explorer `DELETE /me`.
 *
 * Order (every step is safe to repeat):
 *   1. platform.delete_own_account (one transaction): blocks company owners with other people,
 *      otherwise clears personal details and ends company links. Money records are kept.
 *      The addresses of their Roam Plug photos are read before it: it deletes the rows that hold them.
 *   2. Plug crowd data stored under the person's hash, and their stored files. A file that won't go is kept in
 *      explorer.file_to_delete and tried again each night by evidence-cleanup.
 *   3. Apple link revoked (when an Apple code is given and Apple keys are set).
 *   4. Sign-in metadata cleared, every session ended, then the sign-in soft-deleted.
 * Never a hard delete: public.organizations.owner_id cascades and would wipe a company.
 */
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { hashExplorerUser } from "./plugCore.ts";
import { keyFromFileLink } from "./objectStorage/fileLink.ts";
import { isExplorerPhotoOnR2 } from "../explorer/explorer_photo_storage.ts";
import { deleteFilesOrKeep, deleteFreshFiles } from "./filesToDelete.ts";
import { revokeAppleWithCode, type AppleRevokeResult } from "./appleRevoke.ts";

export const DELETE_CONFIRM_WORD = "DELETE";

/** owns_company: a Fleet company. last_partner_owner: the only owner of a Roam Plug Partners business. last_plug_owner: the only Owner of Roam Plug Admin. car_at_shop: a mechanic still has their car. */
export type DeletionBlocker = "owns_company" | "last_partner_owner" | "last_plug_owner" | "car_at_shop";

export type DeletionCheck = {
  canDelete: boolean;
  blocker: DeletionBlocker | null;
  company: { id: string; name: string; otherPeople: number } | null;
  /** The order their car is at a shop for. */
  order?: { id: string; shop: string } | null;
  /** They told Roam something went wrong with an order, and it's still open: it closes with the account. */
  complaint?: { shop: string; count: number } | null;
  usesApple: boolean;
};

export type DeleteResult =
  | { ok: true; apple: AppleRevokeResult | null }
  | { ok: false; status: 409; code: DeletionBlocker; message: string; company: DeletionCheck["company"]; order?: DeletionCheck["order"] };

export function usesApple(user: Pick<User, "identities" | "app_metadata">): boolean {
  if ((user.identities || []).some((i) => i?.provider === "apple")) return true;
  const providers = (user.app_metadata as { providers?: unknown } | undefined)?.providers;
  return Array.isArray(providers) && providers.includes("apple");
}

export function ownsCompanyMessage(company: DeletionCheck["company"]): string {
  const name = company?.name?.trim() || "your company";
  const n = company?.otherPeople ?? 0;
  const people = n === 1 ? "1 other person" : `${n} other people`;
  return `You own ${name}. It has ${people}. Before you delete your account, hand the company to another staff member, or contact us to close it.`;
}

function blockerOf(value: unknown): DeletionBlocker | null {
  return value === "owns_company" || value === "last_partner_owner" || value === "last_plug_owner" || value === "car_at_shop" ? value : null;
}

export function blockedMessage(blocker: DeletionBlocker, company: DeletionCheck["company"], order?: DeletionCheck["order"]): string {
  if (blocker === "car_at_shop") return `Your car is at ${order?.shop?.trim() || "a shop"}. Say you have it back first.`;
  if (blocker === "owns_company") return ownsCompanyMessage(company);
  if (blocker === "last_plug_owner") return "You're the only owner of Roam Plug Admin. Make someone else an owner first.";
  return `You're the only owner of ${company?.name?.trim() || "your business"}. Make someone else an owner first, or close the business in Roam Plug Partners.`;
}

export async function accountDeletionCheck(admin: SupabaseClient, user: User): Promise<DeletionCheck> {
  const { data, error } = await admin.schema("platform").rpc("account_deletion_check", { p_user: user.id });
  if (error) throw new Error(error.message);
  const row = (data || {}) as Partial<DeletionCheck>;
  return {
    canDelete: row.canDelete === true,
    blocker: blockerOf(row.blocker),
    company: row.company ?? null,
    order: row.order ?? null,
    complaint: row.complaint ?? null,
    usesApple: usesApple(user),
  };
}

/** Plug fuel reports and place pins are stored under a hash of the person, not their id. */
function plugPepper(): string {
  const pepper = Deno.env.get("PLUG_USER_HASH_PEPPER")?.trim() || "";
  if (!pepper) throw new Error("PLUG_USER_HASH_PEPPER is not set");
  return pepper;
}

/**
 * Every Roam Plug photo of theirs that is stored: places they added and service receipts. Photos of papers, the odometer
 * and the pump are never kept, and there is no profile picture. (The old photo bucket is gone, so only ours count.)
 */
async function plugPhotosOf(admin: SupabaseClient, userId: string, userHash: string): Promise<string[]> {
  const paths: string[] = [];
  const all = async (ask: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    for (let from = 0;; from += 1000) {
      const { data, error } = await ask(from, from + 999);
      if (error) throw new Error(error.message);
      const rows = (data || []) as { path: string | null }[];
      paths.push(...rows.map((r) => r.path || "").filter((p) => isExplorerPhotoOnR2(p)));
      if (rows.length < 1000) return;
    }
  };
  await all((from, to) => admin.schema("places").from("place_evidence").select("path:photo_path").eq("user_hash", userHash).not("photo_path", "is", null).order("id").range(from, to));
  await all((from, to) => admin.schema("explorer").from("service_log").select("path:receipt_path").eq("user_id", userId).not("receipt_path", "is", null).order("id").range(from, to));
  return paths;
}

async function deletePlugCrowdData(admin: SupabaseClient, userHash: string): Promise<void> {
  const places = admin.schema("places");
  const { error: reportErr } = await places.from("plug_price_report").delete().eq("reporter_hash", userHash);
  if (reportErr) throw new Error(reportErr.message);
  const { error: evidenceErr } = await places.from("place_evidence").delete().eq("user_hash", userHash);
  if (evidenceErr) throw new Error(evidenceErr.message);
}

/** Licence / address photos that sat on the company's driver record. */
function driverFiles(urls: unknown): string[] {
  return (Array.isArray(urls) ? urls : [])
    .map((u) => keyFromFileLink(String(u || "")))
    .filter((k): k is string => Boolean(k));
}

/** Null every key so the admin update (which merges) removes it. */
function nulledKeys(meta: unknown): Record<string, null> {
  const out: Record<string, null> = {};
  if (meta && typeof meta === "object") for (const k of Object.keys(meta)) out[k] = null;
  return out;
}

function isUserGone(message: string | undefined): boolean {
  return /user not found|not_found/i.test(message || "");
}

/** The `sub` of a sign-in token, read without checking it (only used to tell "deleted" from "signed out"). */
export function tokenSubject(token: string): string | null {
  try {
    const part = token.split(".")[1] || "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    const sub = (JSON.parse(json) as { sub?: unknown }).sub;
    return typeof sub === "string" && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null;
  } catch {
    return null;
  }
}

/**
 * A token the auth server refused: was its account deleted (so a retried delete already worked),
 * or is the person just signed out? Only "deleted" when the account is really gone or soft-deleted.
 */
export async function accountAlreadyDeleted(admin: SupabaseClient, token: string): Promise<boolean> {
  const sub = tokenSubject(token);
  if (!sub) return false;
  const { data, error } = await admin.auth.admin.getUserById(sub);
  if (error) return isUserGone(error.message) || (error as { status?: number }).status === 404;
  return Boolean((data?.user as { deleted_at?: string | null } | undefined)?.deleted_at);
}

export async function deleteOwnAccount(
  admin: SupabaseClient,
  user: User,
  accessToken: string,
  opts: { appleCode?: string | null; appleClientId?: string | null; removeFiles?: (keys: string[]) => Promise<void> } = {},
): Promise<DeleteResult> {
  // Checked before anything changes: without it the Plug reports could not be found later.
  const userHash = await hashExplorerUser(user.id, plugPepper());
  // The next step deletes the rows that say where their photos are.
  const photos = await plugPhotosOf(admin, user.id, userHash);

  const { data, error } = await admin.schema("platform").rpc("delete_own_account", { p_user: user.id });
  if (error) throw new Error(error.message);
  const row = (data || {}) as { deleted?: boolean; blocker?: unknown; company?: DeletionCheck["company"]; order?: DeletionCheck["order"]; files?: unknown };
  if (row.deleted !== true) {
    const code = blockerOf(row.blocker) ?? "owns_company";
    const company = row.company ?? null, order = row.order ?? null;
    return { ok: false, status: 409, code, message: blockedMessage(code, company, order), company, order };
  }

  // The database step has committed and cleared the file links, so a retry would not see these
  // files again. Never let a storage hiccup stop the delete: what is left is tried again each night.
  await deleteFilesOrKeep(admin, [...photos, ...driverFiles(row.files)], opts.removeFiles).catch((e) =>
    console.error("[account-delete] files left", user.id, e instanceof Error ? e.message : "unknown")
  );
  // The photo of their car's ID label, let go when the vehicle went.
  await deleteFreshFiles(admin, opts.removeFiles);
  try {
    await deletePlugCrowdData(admin, userHash);
  } catch (e) {
    console.error("[account-delete] plug crowd data left", user.id, e instanceof Error ? e.message : "unknown");
  }
  // Location readings of this person's fuel fills.
  {
    const { error: gpsErr } = await admin.rpc("fleet_forget_fill_gps", { p_user: user.id });
    if (gpsErr) console.error("[account-delete] fill readings left", user.id, gpsErr.message);
  }

  let apple: AppleRevokeResult | null = null;
  if (opts.appleCode && opts.appleClientId) {
    apple = await revokeAppleWithCode(opts.appleCode, opts.appleClientId);
  }

  const { error: metaErr } = await admin.auth.admin.updateUserById(user.id, {
    user_metadata: nulledKeys(user.user_metadata),
    app_metadata: { ...nulledKeys(user.app_metadata), provider: null, providers: null },
  });
  if (metaErr && !isUserGone(metaErr.message)) throw new Error(metaErr.message);

  // Ends every session of this person (all phones and browsers).
  await admin.auth.admin.signOut(accessToken, "global").catch(() => undefined);

  const { error: delErr } = await admin.auth.admin.deleteUser(user.id, true);
  if (delErr && !isUserGone(delErr.message)) throw new Error(delErr.message);

  return { ok: true, apple };
}

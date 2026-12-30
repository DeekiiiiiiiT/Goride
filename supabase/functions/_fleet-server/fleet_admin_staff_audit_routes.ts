/**
 * Roam Fleet Admin revamp, round 4 (plan S1, S4).
 *
 * Audit log:
 *   GET  /fleet-admin/audit-log?staff=&org=&kind=&days=&q=&beforeAt=&beforeId=&limit=  newest first, 50 a page
 *   GET  /fleet-admin/audit-log.csv  (same filters, up to 5,000 rows)
 * Staff & access (Roam people who sign in to Fleet Admin):
 *   GET    /fleet-admin/staff
 *   POST   /fleet-admin/staff/invite        { name, email, role: owner|support|viewer }
 *   PATCH  /fleet-admin/staff/:userId       { role }
 *   DELETE /fleet-admin/staff/:userId       remove access (keeps the login, takes the admin role off, signs it out)
 *   POST   /fleet-admin/staff/:userId/resend    invite not used yet → set-password email again
 *   DELETE /fleet-admin/staff/:userId/invite    invite not used yet → delete that unused login
 *   POST   /fleet-admin/staff/accept            the invited person themselves, signed in with a link we emailed
 * An invited role waits in app_metadata.invitedRole: anyone can sign up with an address, so it is only
 * given to someone who has shown the mailbox is theirs.
 * Reads: any Fleet Admin staff (Viewer included). Changes: owners only.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type ProductAdminUser, requireProductAdmin } from "./product_admin_guard.ts";
import { AUDIT_KINDS, auditPage, logAdminAction, type AuditRow } from "./audit_log.ts";
import { signOutUserEverywhere } from "./sign_out_everywhere.ts";
import { mailboxIsProven, signInMethods } from "../_shared/mailboxProof.ts";

type Handler = (c: Context) => Promise<Response> | Response;
type RouteApp = {
  get: (path: string, handler: Handler) => unknown;
  post: (path: string, handler: Handler) => unknown;
  patch: (path: string, handler: Handler) => unknown;
  delete: (path: string, handler: Handler) => unknown;
};

const P = "/make-server-37f42386/fleet-admin";

/** Screen kinds → login roles. Platform roles are shown but only changed in Dominion. */
export const STAFF_ROLE: Record<"owner" | "support" | "viewer", string> = {
  owner: "fleet_admin",
  support: "fleet_ops",
  viewer: "fleet_admin_viewer",
};
const FLEET_ADMIN_ROLES = new Set(Object.values(STAFF_ROLE));
const PLATFORM_ROLES = new Set(["superadmin", "platform_owner", "platform_support", "platform_analyst"]);
export const OWNER_ROLES = new Set(["fleet_admin", "platform_owner", "superadmin"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_REDIRECT = "https://roamfleet.co/admin";

export type StaffRow = {
  id: string;
  email: string;
  name: string;
  role: string;
  invitedAt: string | null;
  lastSignIn: string | null;
  twoStep: boolean;
  banned: boolean;
};

function isOwner(auth: ProductAdminUser): boolean {
  return [auth.role, ...(auth.roles ?? [])].some((r) => OWNER_ROLES.has(r));
}

/** Only links back to Roam Fleet or a local copy of it. */
export function safeRedirect(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_REDIRECT;
  try {
    const u = new URL(raw);
    const local = (u.hostname === "localhost" || u.hostname === "127.0.0.1") && u.protocol === "http:";
    if (local || (u.protocol === "https:" && (u.hostname === "roamfleet.co" || u.hostname.endsWith(".roamfleet.co")))) {
      return `${u.origin}/admin`;
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_REDIRECT;
}

/** Roles on a login after swapping its Fleet Admin role (null = take it off). */
export function nextRoles(app: Record<string, unknown>, newRole: string | null): { role: string; roles: string[] } {
  const current = Array.isArray(app.roles) ? (app.roles as unknown[]).map(String) : app.role ? [String(app.role)] : [];
  const kept = current.filter((r) => !FLEET_ADMIN_ROLES.has(r) && r !== "unassigned");
  const roles = newRole ? [newRole, ...kept] : kept;
  const role = roles[0] ?? "unassigned";
  return { role, roles: roles.length ? roles : ["unassigned"] };
}

/** The role an invite left waiting on this login. */
export function waitingRole(app: Record<string, unknown>): string | null {
  const role = String(app.invitedRole ?? "");
  return FLEET_ADMIN_ROLES.has(role) ? role : null;
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  // Keep spreadsheets from treating a cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function auditCsv(rows: AuditRow[]): string {
  const head = ["When (UTC)", "Staff", "Kind", "Action", "Company", "Person", "Details"];
  const lines = rows.map((r) =>
    [r.at, r.actorName, r.kind, r.action, r.orgId, r.targetEmail, r.details].map(csvCell).join(","),
  );
  return [head.join(","), ...lines].join("\r\n");
}

function filtersFrom(c: Context) {
  const q = (k: string) => (c.req.query(k) || "").trim();
  const staff = q("staff");
  const kind = q("kind");
  const days = Number(q("days"));
  const beforeId = Number(q("beforeId"));
  const beforeAt = q("beforeAt");
  return {
    actorId: UUID.test(staff) ? staff : null,
    orgId: q("org") || null,
    orgEmail: EMAIL.test(q("orgEmail")) ? q("orgEmail") : null,
    kind: (AUDIT_KINDS as string[]).includes(kind) ? kind : null,
    since: Number.isFinite(days) && days > 0 ? new Date(Date.now() - Math.min(days, 3660) * 86_400_000).toISOString() : null,
    q: q("q").slice(0, 120) || null,
    beforeAt: beforeAt && !Number.isNaN(Date.parse(beforeAt)) ? beforeAt : null,
    beforeId: Number.isFinite(beforeId) && beforeId > 0 ? beforeId : null,
  };
}

function fail(c: Context, where: string, e: unknown): Response {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`[fleet-admin/${where}]:`, msg);
  return c.json({ error: msg || "Request failed" }, 500);
}

export function registerFleetAdminStaffAuditRoutes(
  app: RouteApp,
  supabase: SupabaseClient,
  deps?: { guard?: (c: Context) => Promise<ProductAdminUser | Response> },
) {
  const signIn = (c: Context) => (deps?.guard ? deps.guard(c) : requireProductAdmin(c, "fleet"));

  const actorName = async (auth: ProductAdminUser): Promise<string> => {
    try {
      const { data } = await supabase.auth.admin.getUserById(auth.id);
      const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
      return String(meta.name || meta.full_name || auth.email || "Roam staff");
    } catch {
      return auth.email || "Roam staff";
    }
  };

  const listStaff = async (): Promise<StaffRow[]> => {
    const { data, error } = await supabase.rpc("fleet_admin_staff");
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? (data as StaffRow[]) : [];
  };

  /** The staff row being changed, if it is a Fleet Admin login an owner may change. */
  const changeable = async (c: Context, auth: ProductAdminUser): Promise<StaffRow | Response> => {
    if (!isOwner(auth)) return c.json({ error: "Only an owner can change staff access." }, 403);
    const id = c.req.param("userId") || "";
    if (!UUID.test(id)) return c.json({ error: "Unknown staff member." }, 400);
    if (id === auth.id) return c.json({ error: "You can't change your own access." }, 409);
    const row = (await listStaff()).find((s) => s.id === id);
    if (!row) return c.json({ error: "That person is not Fleet Admin staff." }, 404);
    if (PLATFORM_ROLES.has(row.role)) return c.json({ error: "Roam platform staff are changed in Dominion." }, 409);
    return row;
  };

  /* ── Audit log ── */

  app.get(`${P}/audit-log`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const limit = Math.min(Math.max(Number(c.req.query("limit")) || 50, 1), 200);
      const rows = await auditPage({ ...filtersFrom(c), limit: limit + 1 });
      const more = rows.length > limit;
      return c.json({ entries: rows.slice(0, limit), more });
    } catch (e) {
      return fail(c, "audit-log", e);
    }
  });

  app.get(`${P}/audit-log.csv`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const rows = await auditPage({ ...filtersFrom(c), beforeAt: null, beforeId: null, limit: 5000 });
      return new Response(auditCsv(rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="roam-fleet-audit-log.csv"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (e) {
      return fail(c, "audit-log.csv", e);
    }
  });

  /* ── Staff & access ── */

  app.get(`${P}/staff`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      return c.json({ staff: await listStaff(), you: auth.id, canEdit: isOwner(auth) });
    } catch (e) {
      return fail(c, "staff", e);
    }
  });

  app.post(`${P}/staff/accept`, async (c) => {
    const token = (c.req.header("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return c.json({ error: "Sign in first." }, 401);
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return c.json({ error: "Sign in first." }, 401);
      const user = data.user;
      const app_metadata = user.app_metadata ?? {};
      const role = waitingRole(app_metadata);
      if (!role) return c.json({ error: "No invite is waiting for you." }, 404);
      if (!mailboxIsProven(user, signInMethods(token))) {
        return c.json({ error: 'We need to check this email is yours. Use "Forgot password" and open the link we email you.' }, 403);
      }
      const { error: roleErr } = await supabase.auth.admin.updateUserById(user.id, {
        app_metadata: { ...app_metadata, ...nextRoles(app_metadata, role), invitedRole: null },
      });
      if (roleErr) throw new Error(roleErr.message);
      await logAdminAction({
        actorId: user.id,
        actorName: String(user.user_metadata?.name || user.email || "Roam staff"),
        action: "staff_accept_invite",
        targetId: user.id,
        targetEmail: user.email ?? "",
        details: "Accepted their Fleet Admin invite",
      });
      return c.json({ success: true });
    } catch (e) {
      return fail(c, "staff/accept", e);
    }
  });

  app.post(`${P}/staff/invite`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    if (!isOwner(auth)) return c.json({ error: "Only an owner can invite staff." }, 403);
    try {
      const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; role?: unknown; redirectTo?: unknown };
      const name = String(body.name ?? "").trim().slice(0, 120);
      const email = String(body.email ?? "").trim().toLowerCase();
      const kind = String(body.role ?? "") as keyof typeof STAFF_ROLE;
      if (!name) return c.json({ error: "Type their name." }, 400);
      if (!EMAIL.test(email)) return c.json({ error: "Type a real email address." }, 400);
      if (!STAFF_ROLE[kind]) return c.json({ error: "Pick Owner, Support or Viewer." }, 400);
      const role = STAFF_ROLE[kind];

      const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, {
        data: { name },
        redirectTo: safeRedirect(body.redirectTo),
      });
      if (error || !data?.user) {
        const msg = error?.message || "Could not send the invite.";
        if (/already|registered|exists/i.test(msg)) {
          return c.json({ error: "This email already has a Roam login. Ask Dominion to give it Fleet Admin access." }, 409);
        }
        throw new Error(msg);
      }
      const { error: roleErr } = await supabase.auth.admin.updateUserById(data.user.id, {
        app_metadata: { role: "unassigned", roles: ["unassigned"], invitedRole: role },
      });
      if (roleErr) {
        await supabase.auth.admin.deleteUser(data.user.id).catch(() => undefined);
        throw new Error(roleErr.message);
      }
      await logAdminAction({
        actorId: auth.id,
        actorName: await actorName(auth),
        action: "staff_invite",
        targetId: data.user.id,
        targetEmail: email,
        details: `Invited ${name} as ${kind[0].toUpperCase()}${kind.slice(1)}`,
      });
      return c.json({ success: true, id: data.user.id });
    } catch (e) {
      return fail(c, "staff/invite", e);
    }
  });

  app.patch(`${P}/staff/:userId`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const row = await changeable(c, auth);
      if (row instanceof Response) return row;
      const body = (await c.req.json().catch(() => ({}))) as { role?: unknown };
      const kind = String(body.role ?? "") as keyof typeof STAFF_ROLE;
      if (!STAFF_ROLE[kind]) return c.json({ error: "Pick Owner, Support or Viewer." }, 400);
      if (row.role === STAFF_ROLE[kind]) return c.json({ success: true, unchanged: true });
      const { data: u, error: getErr } = await supabase.auth.admin.getUserById(row.id);
      if (getErr || !u?.user) throw new Error(getErr?.message || "Login not found");
      const app = u.user.app_metadata ?? {};
      const app_metadata = waitingRole(app)
        ? { ...app, invitedRole: STAFF_ROLE[kind] }
        : { ...app, ...nextRoles(app, STAFF_ROLE[kind]) };
      const { error } = await supabase.auth.admin.updateUserById(row.id, { app_metadata });
      if (error) throw new Error(error.message);
      // Their next sign-in carries the new role.
      await signOutUserEverywhere(supabase, row.id).catch((e) => console.warn(`[staff/role] sign-out: ${e.message}`));
      await logAdminAction({
        actorId: auth.id,
        actorName: await actorName(auth),
        action: "staff_change_role",
        targetId: row.id,
        targetEmail: row.email,
        details: `Changed ${row.name || row.email} to ${kind[0].toUpperCase()}${kind.slice(1)}`,
      });
      return c.json({ success: true });
    } catch (e) {
      return fail(c, "staff/role", e);
    }
  });

  app.delete(`${P}/staff/:userId`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const row = await changeable(c, auth);
      if (row instanceof Response) return row;
      const { data: u, error: getErr } = await supabase.auth.admin.getUserById(row.id);
      if (getErr || !u?.user) throw new Error(getErr?.message || "Login not found");
      const app_metadata = { ...(u.user.app_metadata ?? {}), ...nextRoles(u.user.app_metadata ?? {}, null), invitedRole: null };
      const { error } = await supabase.auth.admin.updateUserById(row.id, { app_metadata });
      if (error) throw new Error(error.message);
      await signOutUserEverywhere(supabase, row.id);
      await logAdminAction({
        actorId: auth.id,
        actorName: await actorName(auth),
        action: "staff_remove",
        targetId: row.id,
        targetEmail: row.email,
        details: `Removed Fleet Admin access for ${row.name || row.email}`,
      });
      return c.json({ success: true });
    } catch (e) {
      return fail(c, "staff/remove", e);
    }
  });

  app.post(`${P}/staff/:userId/resend`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const row = await changeable(c, auth);
      if (row instanceof Response) return row;
      if (row.lastSignIn) return c.json({ error: "They have already signed in." }, 409);
      const body = (await c.req.json().catch(() => ({}))) as { redirectTo?: unknown };
      const { error } = await supabase.auth.resetPasswordForEmail(row.email, { redirectTo: safeRedirect(body.redirectTo) });
      if (error) throw new Error(error.message);
      await logAdminAction({
        actorId: auth.id,
        actorName: await actorName(auth),
        action: "staff_resend_invite",
        targetId: row.id,
        targetEmail: row.email,
        details: `Sent ${row.name || row.email} the invite email again`,
      });
      return c.json({ success: true });
    } catch (e) {
      return fail(c, "staff/resend", e);
    }
  });

  app.delete(`${P}/staff/:userId/invite`, async (c) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const row = await changeable(c, auth);
      if (row instanceof Response) return row;
      if (row.lastSignIn) return c.json({ error: "They have already signed in. Use Remove access instead." }, 409);
      const { data: u, error: getErr } = await supabase.auth.admin.getUserById(row.id);
      if (getErr || !u?.user) throw new Error(getErr?.message || "Login not found");
      const others = nextRoles(u.user.app_metadata ?? {}, null).roles.filter((r) => r !== "unassigned");
      if (others.length) return c.json({ error: "This login has other Roam access. Use Remove access instead." }, 409);
      const { error } = await supabase.auth.admin.deleteUser(row.id);
      if (error) throw new Error(error.message);
      await logAdminAction({
        actorId: auth.id,
        actorName: await actorName(auth),
        action: "staff_cancel_invite",
        targetId: row.id,
        targetEmail: row.email,
        details: `Cancelled the invite for ${row.name || row.email}`,
      });
      return c.json({ success: true });
    } catch (e) {
      return fail(c, "staff/cancel-invite", e);
    }
  });
}

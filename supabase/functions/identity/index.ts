/**
 * Identity service — RBAC permissions API.
 */
import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { applyCors } from "../_shared/corsAllowlist.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  dbUserMaxRoleLevel,
  fetchUserPermissionKeys,
  resolveUserPermissions,
} from "../_shared/rbacQuery.ts";
import { getJwtRoles, jwtPrimaryRole } from "../_shared/authEdge.ts";
import { publicApiKey, serviceKey } from "../_shared/serviceKey.ts";
import { createClient as createNpmClient } from "npm:@supabase/supabase-js@2";
import {
  accountAlreadyDeleted,
  accountDeletionCheck,
  DELETE_CONFIRM_WORD,
  deleteOwnAccount,
} from "../_shared/accountDeletion.ts";

const app = new Hono().basePath("/identity");

applyCors(app, {
  allowMethods: ["GET", "POST", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "apikey", "x-client-info"],
});

function authClient(authHeader: string) {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    publicApiKey()?? "",
    { global: { headers: { Authorization: authHeader } } },
  );
}

app.get("/health", (c) => c.json({ service: "identity", status: "ok" }));

function adminClient() {
  return createNpmClient(Deno.env.get("SUPABASE_URL") ?? "", serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The caller's own sign-in, checked by the auth server (never trusted from the body). */
async function signedInUser(authHeader: string | undefined) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const { data: { user }, error } = await adminClient().auth.getUser(token);
  if (error || !user) return null;
  return { user, token };
}

/** Delete my account, step 1: can this person delete, or must they hand over a company first? */
app.get("/account/deletion-check", async (c) => {
  const me = await signedInUser(c.req.header("Authorization"));
  if (!me) return c.json({ code: "unauthorized", message: "Please sign in again." }, 401);
  try {
    return c.json(await accountDeletionCheck(adminClient(), me.user));
  } catch (e) {
    console.error("[identity] deletion-check failed", e instanceof Error ? e.message : "unknown");
    return c.json({ code: "server_error", message: "We couldn't check your account. Try again." }, 500);
  }
});

/** Delete my account, step 2: the caller's own account only. docs/account-deletion-plan.md */
app.post("/account/delete", async (c) => {
  const me = await signedInUser(c.req.header("Authorization"));
  if (!me) {
    // A retry after the first try already worked: say so, so the app can finish instead of erroring.
    const token = (c.req.header("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (token && await accountAlreadyDeleted(adminClient(), token).catch(() => false)) {
      return c.json({ code: "already_deleted", message: "Your account is already deleted." }, 410);
    }
    return c.json({ code: "unauthorized", message: "Please sign in again." }, 401);
  }
  const body = await c.req.json().catch(() => null) as
    | { confirm?: unknown; appleAuthorizationCode?: unknown; appleClientId?: unknown }
    | null;
  if (String(body?.confirm ?? "").trim().toUpperCase() !== DELETE_CONFIRM_WORD) {
    return c.json({ code: "confirm_required", message: "Type DELETE to confirm." }, 400);
  }
  const appleCode = typeof body?.appleAuthorizationCode === "string"
    ? body.appleAuthorizationCode.slice(0, 2048)
    : null;
  const appleClientId = typeof body?.appleClientId === "string" ? body.appleClientId.slice(0, 200) : null;
  try {
    const result = await deleteOwnAccount(adminClient(), me.user, me.token, { appleCode, appleClientId });
    if (!result.ok) {
      return c.json({ code: result.code, message: result.message, company: result.company, order: result.order ?? null }, 409);
    }
    console.log("[identity] account deleted", me.user.id);
    return c.json({ deleted: true, appleRevoked: result.apple?.revoked === true });
  } catch (e) {
    console.error("[identity] account delete failed", me.user.id, e instanceof Error ? e.message : "unknown");
    return c.json({ code: "server_error", message: "Your account wasn't deleted. Try again." }, 500);
  }
});

/** Current user's resolved permissions (DB + JWT fallback). */
app.get("/permissions", async (c) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const { data: { user }, error } = await authClient(authHeader).auth.getUser();
  if (error || !user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const permissions = await resolveUserPermissions(user.id, user);
  const roleLevel = await dbUserMaxRoleLevel(user.id);
  const roles = getJwtRoles(user);

  return c.json({
    userId: user.id,
    email: user.email,
    primaryRole: jwtPrimaryRole(user),
    roles,
    permissions,
    roleLevel,
    isPlatformUser: permissions.includes("system.config")
      || roles.some((r) => ["platform_owner", "superadmin", "platform_support"].includes(r)),
  });
});

/** Lightweight permission check for a single key. */
app.get("/permissions/check", async (c) => {
  const authHeader = c.req.header("Authorization");
  const key = c.req.query("key");
  if (!authHeader?.startsWith("Bearer ") || !key) {
    return c.json({ error: "Unauthorized or missing key" }, 401);
  }

  const { data: { user }, error } = await authClient(authHeader).auth.getUser();
  if (error || !user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const permissions = await fetchUserPermissionKeys(user.id);
  const resolved = permissions.length > 0
    ? permissions
    : await resolveUserPermissions(user.id, user);

  return c.json({ key, allowed: resolved.includes(key) });
});

Deno.serve(app.fetch);

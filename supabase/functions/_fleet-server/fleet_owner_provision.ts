/**
 * Fleet owner provisioning — server-only role/metadata writes (Uber-style dual identity).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import * as kv from "./kv_store.tsx";
import { ensureCustomerOrganization } from "./ensure_customer_org.ts";
import { rushModuleOverridesForServiceLines } from "./enterprise_modules.ts";
import { enableFlagForOrg, FEATURE_FLAGS } from "./feature_flags.ts";
import { primaryBusinessTypeFromServiceLines } from "./rush_rollout_admin.ts";
import { inferProductLineFromUser, signupProductLine, type ProductLine } from "./product_line.ts";
import { checkSignupKinds } from "../_shared/transportKinds.ts";
import { hasDriverWeeks, knownServiceLines } from "../_shared/serviceLines.ts";
import { invalidateAccessCache } from "./access_cache.ts";
import { drivesForAnotherFleet } from "./workforce_membership.ts";

function readRolesArray(meta: Record<string, unknown> | undefined): string[] {
  const raw = meta?.roles;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
    .map((r) => r.trim());
}

export function getJwtRoles(user: {
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): string[] {
  const fromApp = readRolesArray(user.app_metadata as Record<string, unknown> | undefined);
  const appRole = user.app_metadata?.role;
  const primary = typeof appRole === "string" && appRole.trim() ? appRole.trim() : "";
  const merged = primary ? [primary, ...fromApp] : fromApp;
  return [...new Set(merged)];
}

export function userCanAccessFleetPortal(user: {
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): boolean {
  const roles = getJwtRoles(user);
  return roles.includes("admin") || roles.includes("fleet_owner");
}

export function userCanAccessDriverPortal(user: {
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): boolean {
  return getJwtRoles(user).includes("driver");
}

export function isFleetOwnerProvisioned(user: {
  id?: string;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): boolean {
  if (!userCanAccessFleetPortal(user)) return false;
  const appMeta = user.app_metadata || {};
  const userMeta = user.user_metadata || {};
  const productLine = inferProductLineFromUser(userMeta);
  if (productLine === "enterprise") return false;
  const orgId =
    (typeof appMeta.organizationId === "string" && appMeta.organizationId) ||
    (typeof userMeta.organizationId === "string" && userMeta.organizationId) ||
    undefined;
  if (orgId) return true;
  const appRole = typeof appMeta.role === "string" ? appMeta.role : "";
  return appRole === "admin" || appRole === "fleet_owner";
}

const ASSIGNABLE_ROLES = new Set([
  "admin",
  "fleet_owner",
  "driver",
  "fleet_manager",
  "fleet_accountant",
  "fleet_rental_desk",
  "fleet_viewer",
]);

async function assignUserRoles(
  auth: SupabaseClient,
  userId: string,
  roles: string[],
  primaryRole?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const normalized = [...new Set(roles.map((r) => r.trim()).filter(Boolean))];
  if (normalized.length === 0) return { ok: false, error: "At least one role is required" };
  for (const r of normalized) {
    if (!ASSIGNABLE_ROLES.has(r)) return { ok: false, error: `Invalid role: ${r}` };
  }
  const primary = (primaryRole?.trim() || normalized[0]).trim();
  const rolesWithPrimary = normalized.includes(primary) ? normalized : [primary, ...normalized];

  const { data: existing, error: getErr } = await auth.auth.admin.getUserById(userId);
  if (getErr || !existing?.user) return { ok: false, error: getErr?.message ?? "User not found" };

  const prevApp = (existing.user.app_metadata ?? {}) as Record<string, unknown>;
  const { error: updateErr } = await auth.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...prevApp,
      role: primary,
      roles: rolesWithPrimary,
    },
  });
  if (updateErr) return { ok: false, error: updateErr.message };
  return { ok: true };
}

export type ProvisionFleetOwnerOpts = {
  name?: string | null;
  /** When true (default), also grant driver role + driver profile linked to fleet org */
  alsoDrive?: boolean;
  productLine?: ProductLine;
  /** What the person picked, exactly as it was sent: checked here against the kinds that are open. */
  serviceLines?: unknown;
  companyName?: string | null;
  enabledModules?: Record<string, boolean>;
};

export type ProvisionFleetOwnerDeps = {
  supabase: SupabaseClient;
  upsertDriverProfile: (opts: {
    userId: string;
    mode: "fleet" | "independent";
    fleetId?: string | null;
    displayName?: string | null;
    status?: string;
    onboardingComplete?: boolean;
    markFleetJoined?: boolean;
  }) => Promise<void>;
  invalidateCustomerCache: () => Promise<void>;
};

/** Saves the company and what it runs. Throws when either write fails. */
async function saveCompany(
  supabase: SupabaseClient,
  input: {
    orgId: string;
    email: string;
    name: string;
    serviceLines: string[];
    enabledModules: Record<string, boolean> | null;
  },
): Promise<void> {
  const businessType = primaryBusinessTypeFromServiceLines(input.serviceLines);
  await ensureCustomerOrganization(supabase, {
    userId: input.orgId,
    email: input.email,
    name: input.name,
    businessType,
    productLine: "fleet",
    serviceLines: input.serviceLines,
  });
  const { data, error } = await supabase
    .from("organizations")
    .update({
      service_lines: input.serviceLines,
      business_type: businessType,
      enabled_modules: rushModuleOverridesForServiceLines(input.serviceLines, input.enabledModules),
    })
    .eq("id", input.orgId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("the company was not saved");
}

/**
 * A login from before the company was saved first can be marked as an owner with no company behind it.
 * Only an owner of their own company is repaired; a company that exists is never changed here.
 */
async function repairMissingCompany(
  supabase: SupabaseClient,
  user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> },
  orgId: string,
  opts: ProvisionFleetOwnerOpts,
): Promise<{ ok: true } | { ok: false; error: string; status?: number; code?: string }> {
  if (orgId !== user.id) return { ok: true };
  const { data, error } = await supabase.from("organizations").select("id").eq("id", orgId).maybeSingle();
  if (error) return { ok: false, error: "Could not check your fleet. Try again.", status: 500 };
  if (data) return { ok: true };
  const meta = user.user_metadata ?? {};
  const picked = checkSignupKinds(opts.serviceLines ?? meta.serviceLines);
  if (!picked.ok) return picked;
  try {
    await saveCompany(supabase, {
      orgId,
      email: user.email ?? "",
      name: opts.companyName?.trim() || (typeof meta.name === "string" && meta.name.trim()) || "Fleet",
      serviceLines: picked.lines,
      enabledModules: opts.enabledModules ?? null,
    });
  } catch (e) {
    console.error("[provisionFleetOwner] company repair failed:", e);
    return { ok: false, error: "Could not create your fleet. Try again.", status: 500 };
  }
  return { ok: true };
}

export async function provisionFleetOwner(
  deps: ProvisionFleetOwnerDeps,
  userId: string,
  opts: ProvisionFleetOwnerOpts = {},
): Promise<
  | { ok: true; alreadyProvisioned: boolean; organizationId: string }
  | { ok: false; error: string; status?: number; code?: string }
> {
  const productLine = opts.productLine ?? "fleet";

  const { data: authData, error: authErr } = await deps.supabase.auth.admin.getUserById(userId);
  if (authErr || !authData?.user) {
    return { ok: false, error: "User not found", status: 404 };
  }

  const user = authData.user;
  if (isFleetOwnerProvisioned(user)) {
    const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
    const orgId =
      (typeof appMeta.organizationId === "string" && appMeta.organizationId) ||
      user.id;
    const repaired = await repairMissingCompany(deps.supabase, user, orgId, opts);
    if (!repaired.ok) return repaired;
    return { ok: true, alreadyProvisioned: true, organizationId: orgId };
  }

  const picked = checkSignupKinds(opts.serviceLines);
  if (!picked.ok) return picked;
  const serviceLines = picked.lines;
  const primaryBusinessType = primaryBusinessTypeFromServiceLines(serviceLines);

  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const appMetaExisting = (user.app_metadata || {}) as Record<string, unknown>;
  const legacyRole =
    (typeof appMetaExisting.role === "string" && appMetaExisting.role) ||
    (typeof meta.role === "string" ? meta.role : "");
  if (legacyRole === "passenger") {
    return { ok: false, error: "Passenger accounts cannot create a fleet on Roam Fleet.", status: 403 };
  }

  // A company that only rents cars out has no drivers, so its owner is never made one.
  const alsoDrive = hasDriverWeeks(serviceLines) && (opts.alsoDrive !== false || legacyRole === "driver");

  const existingLine = signupProductLine(user);
  if (existingLine === "enterprise" && productLine === "fleet") {
    return {
      ok: false,
      error: "This account is registered on Roam Enterprise. Use roamenterprise.co for fleet management.",
      status: 403,
    };
  }

  const displayName =
    (opts.name && opts.name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    (user.email?.split("@")[0] ?? "Fleet Owner");

  const orgId = userId;
  // A login holds one company: starting one here would quietly take a driver out of the fleet they work for.
  let elsewhere: boolean;
  try {
    elsewhere = await drivesForAnotherFleet(deps.supabase, userId, orgId);
  } catch (e) {
    console.error("[provisionFleetOwner] fleet membership check failed:", e);
    return { ok: false, error: "Could not create your fleet. Try again.", status: 500 };
  }
  if (elsewhere) {
    return {
      ok: false,
      error: "This login already drives for a fleet, so it can't start a new one. Use another email.",
      status: 409,
      code: "in_another_fleet",
    };
  }

  // A company keeps its first owner's id. After it is handed over, that person must not take it back here.
  const { data: company, error: companyErr } = await deps.supabase
    .from("organizations")
    .select("owner_id")
    .eq("id", orgId)
    .maybeSingle();
  if (companyErr) return { ok: false, error: "Could not create your fleet. Try again.", status: 500 };
  if (company && company.owner_id !== userId) {
    return {
      ok: false,
      error: "You handed your fleet over to someone else, so this account can't start a new one. Use another email.",
      status: 409,
      code: "company_handed_over",
    };
  }

  // The company is saved before the login is marked as an owner's. If this fails nothing says "done",
  // so trying again runs the whole thing instead of leaving a company that is missing or the wrong kind.
  try {
    await saveCompany(deps.supabase, {
      orgId,
      email: user.email ?? "",
      name: opts.companyName?.trim() || displayName,
      serviceLines,
      enabledModules: opts.enabledModules ?? null,
    });
  } catch (orgErr) {
    console.error("[provisionFleetOwner] company save failed:", orgErr);
    return { ok: false, error: "Could not create your fleet. Try again.", status: 500 };
  }

  const roles = new Set(getJwtRoles(user));
  roles.add("admin");
  if (alsoDrive) roles.add("driver");

  const roleAssign = await assignUserRoles(deps.supabase, userId, [...roles], "admin");
  if (!roleAssign.ok) return { ok: false, error: roleAssign.error, status: 500 };

  // Display fields only in user_metadata; role/org live in app_metadata
  const nextUserMeta: Record<string, unknown> = {
    ...meta,
    name: displayName,
    productLine: "fleet",
    businessType: primaryBusinessType,
    serviceLines,
  };
  delete nextUserMeta.role;
  delete nextUserMeta.organizationId;

  const prevApp = (user.app_metadata || {}) as Record<string, unknown>;
  const { error: metaErr } = await deps.supabase.auth.admin.updateUserById(userId, {
    user_metadata: nextUserMeta,
    app_metadata: {
      ...prevApp,
      role: "admin",
      roles: [...roles],
      organizationId: orgId,
    },
  });
  if (metaErr) return { ok: false, error: metaErr.message, status: 500 };

  const { error: attachErr } = await deps.supabase.rpc("svc_module_purchase_attach_org", {
    p_user: userId,
    p_org: orgId,
  });
  if (attachErr) console.warn("[provisionFleetOwner] module purchase attach failed:", attachErr.message);

  if (serviceLines.includes("rush_delivery")) {
    const rushFlags = [
      FEATURE_FLAGS.SERVICE_LINES_ENABLED,
      FEATURE_FLAGS.RUSH_COURIER_LINK,
      FEATURE_FLAGS.RUSH_TRIP_PROJECTION,
      FEATURE_FLAGS.RUSH_UI,
      FEATURE_FLAGS.RUSH_SETTLEMENT,
    ];
    for (const flag of rushFlags) {
      try {
        await enableFlagForOrg(flag, orgId, "fleet_owner_provision");
      } catch (flagErr) {
        console.warn(`[provisionFleetOwner] enable ${flag} failed:`, flagErr);
      }
    }
  }

  try {
    const { ensureStandardFuelPolicy } = await import("./register_fuel_scenario_routes.ts");
    await ensureStandardFuelPolicy(orgId);
    await kv.set(`preferences:${userId}`, { businessType: primaryBusinessType, serviceLines });
    const existingGeneral = await kv.get("preferences:general") || {};
    await kv.set("preferences:general", { ...existingGeneral, businessType: "rideshare" });
  } catch (prefErr) {
    console.warn("[provisionFleetOwner] preferences save failed:", prefErr);
  }

  if (alsoDrive) {
    const driverKvKey = `driver:${userId}`;
    try {
      const driverKv = await kv.get(driverKvKey);
      const email = user.email || "";
      if (driverKv) {
        await kv.set(driverKvKey, {
          ...driverKv,
          organizationId: orgId,
        });
      } else {
        await kv.set(driverKvKey, {
          id: userId,
          driverId: userId,
          driverName: displayName,
          email,
          status: "active",
          createdAt: new Date().toISOString(),
          acceptanceRate: 0,
          cancellationRate: 0,
          completionRate: 0,
          ratingLast500: 5.0,
          totalEarnings: 0,
          organizationId: orgId,
        });
      }
    } catch (kvErr) {
      console.warn("[provisionFleetOwner] driver kv (non-fatal):", kvErr);
    }

    const { data: existingProf } = await deps.supabase
      .from("driver_profiles")
      .select("onboarding_complete")
      .eq("user_id", userId)
      .maybeSingle();

    await deps.upsertDriverProfile({
      userId,
      mode: "fleet",
      fleetId: orgId,
      displayName,
      status: "active",
      onboardingComplete: existingProf?.onboarding_complete === true,
      markFleetJoined: true,
    });
  }

  try {
    await deps.invalidateCustomerCache();
  } catch (e) {
    console.warn("[provisionFleetOwner] cache invalidate (non-fatal):", e);
  }

  invalidateAccessCache(userId);
  return { ok: true, alreadyProvisioned: false, organizationId: orgId };
}

export async function enableDriverForFleetOwner(
  deps: ProvisionFleetOwnerDeps,
  userId: string,
): Promise<
  | { ok: true; alreadyEnabled: boolean }
  | { ok: false; error: string; status?: number }
> {
  const { data: authData, error: authErr } = await deps.supabase.auth.admin.getUserById(userId);
  if (authErr || !authData?.user) {
    return { ok: false, error: "User not found", status: 404 };
  }

  const user = authData.user;
  if (!isFleetOwnerProvisioned(user)) {
    return { ok: false, error: "Create your fleet account before enabling driver access.", status: 403 };
  }

  const { data: own, error: ownErr } = await deps.supabase
    .from("organizations")
    .select("service_lines")
    .eq("id", (user.app_metadata?.organizationId as string | undefined) || userId)
    .maybeSingle();
  if (ownErr) return { ok: false, error: "Could not check your fleet. Try again.", status: 500 };
  const lines = knownServiceLines(own?.service_lines);
  if (lines.length && !hasDriverWeeks(lines)) {
    return { ok: false, error: "A rental company has no drivers.", status: 409 };
  }

  const roles = new Set(getJwtRoles(user));
  if (roles.has("driver")) {
    const { data: prof } = await deps.supabase
      .from("driver_profiles")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (prof) return { ok: true, alreadyEnabled: true };
  }

  roles.add("driver");
  const roleAssign = await assignUserRoles(deps.supabase, userId, [...roles], "admin");
  if (!roleAssign.ok) return { ok: false, error: roleAssign.error, status: 500 };

  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const orgId =
    (typeof appMeta.organizationId === "string" && appMeta.organizationId) ||
    userId;
  const displayName =
    (typeof meta.name === "string" && meta.name.trim()) ||
    (user.email?.split("@")[0] ?? "Driver");

  const { data: existingProf } = await deps.supabase
    .from("driver_profiles")
    .select("onboarding_complete")
    .eq("user_id", userId)
    .maybeSingle();

  try {
    const driverKvKey = `driver:${userId}`;
    const driverKv = await kv.get(driverKvKey);
    const email = user.email || "";
    if (driverKv) {
      await kv.set(driverKvKey, { ...driverKv, organizationId: orgId });
    } else {
      await kv.set(driverKvKey, {
        id: userId,
        driverId: userId,
        driverName: displayName,
        email,
        status: "active",
        createdAt: new Date().toISOString(),
        acceptanceRate: 0,
        cancellationRate: 0,
        completionRate: 0,
        ratingLast500: 5.0,
        totalEarnings: 0,
        organizationId: orgId,
      });
    }
  } catch (kvErr) {
    console.warn("[enableDriverForFleetOwner] driver kv (non-fatal):", kvErr);
  }

  await deps.upsertDriverProfile({
    userId,
    mode: "fleet",
    fleetId: orgId,
    displayName,
    status: "active",
    onboardingComplete: existingProf?.onboarding_complete === true,
    markFleetJoined: true,
  });

  const metaPatch = { ...meta };
  delete metaPatch.role;
  delete metaPatch.organizationId;
  const prevApp = (user.app_metadata || {}) as Record<string, unknown>;
  roles.add("admin");
  roles.add("driver");
  await deps.supabase.auth.admin.updateUserById(userId, {
    user_metadata: metaPatch,
    app_metadata: {
      ...prevApp,
      role: "admin",
      roles: [...roles],
      organizationId: orgId,
    },
  });

  return { ok: true, alreadyEnabled: false };
}

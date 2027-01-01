import type { Context } from "npm:hono@4.3.11";
import { hasPlatformOwnerAccess, requirePlatformStaff, type RbacUser } from "./rbac_middleware.ts";

/** The older gas-card addresses: platform staff with two-step sign-in, but an analyst only looks. */
export function jaaChangeStaff() {
  const platform = requirePlatformStaff();
  return async (c: Context, next: () => Promise<void>) => {
    let passed = false;
    const res = await platform(c, async () => { passed = true; });
    if (!passed) return res;
    if ((c.get("rbacUser") as RbacUser).resolvedRole === "platform_analyst") {
      return c.json({ error: "View only", message: "Your access is look-only. Ask an owner to make this change." }, 403);
    }
    await next();
  };
}

/** Roam's gas-card account with JAA: only owner staff (platform_owner, superadmin) with two-step sign-in. */
export function jaaStaffOnly() {
  const platform = requirePlatformStaff();
  return async (c: Context, next: () => Promise<void>) => {
    let passed = false;
    const res = await platform(c, async () => { passed = true; });
    if (!passed) return res;
    const user = c.get("rbacUser") as RbacUser;
    if (!hasPlatformOwnerAccess(user)) {
      return c.json({ error: "JAA_STAFF_ONLY", message: "Only Roam's owner staff can do this." }, 403);
    }
    await next();
  };
}

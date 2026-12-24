/** Roam's gas-card account with JAA: only owner staff (platform_owner, superadmin) with two-step sign-in. */
import type { Context } from "npm:hono@4.3.11";
import { hasPlatformOwnerAccess, requirePlatformStaff, type RbacUser } from "./rbac_middleware.ts";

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

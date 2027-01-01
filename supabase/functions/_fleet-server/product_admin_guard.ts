/**
 * Product-scoped admin guard (fleet product admin at roamfleet.co/admin).
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import type { ProductLine } from "./product_line.ts";
import { PLATFORM_STAFF_RAW_ROLES } from "./rbac_middleware.ts";
import { publicApiKey } from "../_shared/serviceKey.ts";

/**
 * Look-only roles in each admin: every page opens, every change is refused here.
 * Keep the fleet list in step with isViewOnlyLogin in apps/fleet/src/admin/revamp/adminApi.ts.
 */
const LOOK_ONLY_ROLES: Partial<Record<FleetProductKey, ReadonlySet<string>>> = {
  fleet: new Set(["fleet_admin_viewer", "platform_analyst"]),
};
const NO_ROLES: ReadonlySet<string> = new Set();

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type FleetProductKey = "fleet" | "enterprise" | "dash" | "rides" | "driver" | "haul";

/** Platform staff raw roles — SoT from rbac_middleware (includes analyst + legacy superadmin). */
const PLATFORM_ROLES = PLATFORM_STAFF_RAW_ROLES;

const PRODUCT_ADMIN_ROLES: Record<FleetProductKey, Set<string>> = {
  fleet: new Set([...PLATFORM_ROLES, "fleet_admin", "fleet_ops", "fleet_admin_viewer"]),
  enterprise: new Set([...PLATFORM_ROLES, "enterprise_admin", "enterprise_ops"]),
  dash: new Set([...PLATFORM_ROLES, "dash_admin", "dash_ops"]),
  rides: new Set([...PLATFORM_ROLES, "rides_admin", "rides_ops"]),
  driver: new Set([...PLATFORM_ROLES, "driver_admin", "driver_ops"]),
  haul: new Set([...PLATFORM_ROLES, "haul_admin", "haul_ops"]),
};

export type ProductAdminUser = {
  id: string;
  email: string;
  role: string;
  isPlatformRole: boolean;
  /** May open pages here but not change anything. */
  lookOnly?: boolean;
  /** Every role on the account (role is only the first one that let them in). */
  roles?: string[];
};

function authClient(authHeader: string) {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    publicApiKey()?? "",
    { global: { headers: { Authorization: authHeader } } },
  );
}

/** Trusted sign-in record only. A person can edit their own user_metadata, so a role there means nothing. */
export function getRoles(user: { app_metadata?: Record<string, unknown> }): string[] {
  const app = user.app_metadata || {};
  const roles = app.roles;
  if (Array.isArray(roles) && roles.length > 0) {
    return roles.map((r) => String(r));
  }
  const single = app.role;
  return single ? [String(single)] : [];
}

export async function requireProductAdmin(
  c: {
    req: { header: (n: string) => string | undefined; method?: string };
    json: (b: unknown, s?: number) => Response;
  },
  product: FleetProductKey,
): Promise<ProductAdminUser | Response> {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Unauthorized: missing Authorization header" }, 401);
  }

  const { data: { user }, error } = await authClient(authHeader).auth.getUser();
  if (error || !user) {
    return c.json({ error: "Unauthorized: invalid token" }, 401);
  }

  const roles = getRoles(user);
  const allowedRoles = PRODUCT_ADMIN_ROLES[product];
  const lookOnlyRoles = LOOK_ONLY_ROLES[product] ?? NO_ROLES;
  // A full admin role wins over a look-only one on the same login.
  const matched = roles.find((r) => allowedRoles.has(r) && !lookOnlyRoles.has(r)) ?? roles.find((r) => allowedRoles.has(r));

  if (!matched) {
    return c.json(
      {
        error: "Forbidden",
        message: `${product} admin role required`,
        allowedRoles: Array.from(allowedRoles),
      },
      403,
    );
  }

  const lookOnly = lookOnlyRoles.has(matched);
  if (lookOnly && !READ_METHODS.has(String(c.req.method || "").toUpperCase())) {
    return c.json({ error: "View only", message: "Your access is look-only. Ask an owner to make this change." }, 403);
  }

  return {
    id: user.id,
    email: user.email || "",
    role: matched,
    isPlatformRole: PLATFORM_ROLES.has(matched),
    lookOnly,
    roles,
  };
}

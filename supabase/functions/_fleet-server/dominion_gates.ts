/**
 * Who may use Dominion's strongest tools.
 * Being Roam staff is enough to look. Changing things for everyone needs either the matching
 * right (dominionPermissions.ts) or the platform owner, always with the two-step login done.
 */
import type { Context, Next } from "npm:hono@4.3.11";
import { dominionCan, type DominionAction } from "../../../packages/auth-client/src/dominionPermissions.ts";
import {
  hasPlatformOwnerAccess,
  hasPlatformStaffAccess,
  isPlatformOwnerFromAuthUser,
  platformMfaRequiredResponse,
  type RbacUser,
} from "./rbac_middleware.ts";

const OWNER_ONLY = "Only the platform owner can do this.";

/** `owner` = platform owner only. Otherwise the named Dominion right. */
export type DominionNeed = "owner" | DominionAction;

/** Null when this person may go on, otherwise the refusal to send back. Does not check the two-step login. */
export function dominionNeedBlock(c: Context, user: RbacUser | null | undefined, need: DominionNeed): Response | null {
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  if (hasPlatformOwnerAccess(user)) return null;
  if (need === "owner") return c.json({ error: OWNER_ONLY }, 403);
  if (dominionCan(user.resolvedRole, need)) return null;
  return c.json({ error: "Your role can't change this." }, 403);
}

/** Platform owner with the two-step login done. Put it after requireAuth(). */
export function requirePlatformOwner() {
  return async (c: Context, next: Next) => {
    const user = c.get("rbacUser") as RbacUser | undefined;
    const blocked = dominionNeedBlock(c, user, "owner") ?? platformMfaRequiredResponse(c, user);
    if (blocked) return blocked;
    await next();
  };
}

/**
 * Data tools a company owner uses on their own company. Roam staff have no company, so the same
 * tool would reach every company: only the platform owner, with two-step, may use it that way.
 */
export function everyCompanyDataBlock(c: Context): Response | null {
  const user = c.get("rbacUser") as RbacUser | undefined;
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  if (hasPlatformStaffAccess(user) || hasPlatformOwnerAccess(user)) {
    return dominionNeedBlock(c, user, "owner") ?? platformMfaRequiredResponse(c, user);
  }
  return user.organizationId ? null : c.json({ error: "Your account is not linked to a company." }, 403);
}

type AuthUser = { id: string; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> };

/** The platform owner's own login can only be changed by that same person. */
export function protectedOwnerBlock(c: Context, actorId: string, target: AuthUser): Response | null {
  if (target.id === actorId || !isPlatformOwnerFromAuthUser(target)) return null;
  return c.json({ error: "Only the platform owner can change their own account." }, 403);
}

/** Websites a password email may send someone to. Same list as auth.additional_redirect_urls. */
const OUR_SITES = [
  "roamfleet.co", "roamenterprise.co", "roamdominion.co", "roamdriver.co",
  "roamrush.app", "roam-s.co", "roamhaul.co", "roamplug.app",
];

/** True for https pages on our own sites, and for localhost while building. */
export function isOurRedirect(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") return url.protocol === "http:" || url.protocol === "https:";
  return url.protocol === "https:" && !url.port && OUR_SITES.some((site) => host === site || host.endsWith(`.${site}`));
}

/**
 * Org-scoped general preferences with legacy preferences:general fallback.
 */
import type { Context } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { getOrgId, stampOrg } from "./org_scope.ts";

export const PREFS_GENERAL_KEY = "preferences:general";

export function orgPreferencesKey(orgId: string): string {
  return `preferences:org:${orgId}`;
}

export async function loadOrgPreferences(orgId: string | null | undefined): Promise<Record<string, unknown>> {
  if (orgId) {
    const orgPrefs = ((await kv.get(orgPreferencesKey(orgId))) || null) as Record<
      string,
      unknown
    > | null;
    if (orgPrefs && typeof orgPrefs === "object") {
      return { ...orgPrefs };
    }
  }
  const general = ((await kv.get(PREFS_GENERAL_KEY)) || {}) as Record<string, unknown>;
  return { ...general };
}

export async function loadPreferencesForRequest(c: Context): Promise<Record<string, unknown>> {
  return loadOrgPreferences(getOrgId(c));
}

export async function savePreferencesForRequest(
  c: Context,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const currency = "jmd";
  const timezone = "America/Jamaica";
  const preferences = {
    ...body,
    currency,
    timezone,
  };
  const orgId = getOrgId(c);
  if (orgId) {
    const stamped = stampOrg({ ...preferences, organizationId: orgId }, c);
    await kv.set(orgPreferencesKey(orgId), stamped);
    return stamped;
  }
  // Platform / no-org: keep writing legacy global key
  await kv.set(PREFS_GENERAL_KEY, preferences);
  return preferences;
}

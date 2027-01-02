/**
 * RoamFleet × Rush — platform admin helpers for org service lines and rollout flags.
 */

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { businessTypeForLines, knownServiceLines } from "../_shared/serviceLines.ts";
import {
  FEATURE_FLAGS,
  type FeatureFlagValue,
  getAllFeatureFlags,
  isFeatureEnabled,
} from "./feature_flags.ts";
import {
  RUSH_MODULE_KEYS,
  rushModuleOverridesForServiceLines,
} from "./enterprise_modules.ts";
import {
  hasPlatformOwnerAccess,
  hasPlatformStaffAccess,
  type RbacUser,
} from "./rbac_middleware.ts";

export const RUSH_ROLLOUT_FLAG_NAMES = [
  FEATURE_FLAGS.SERVICE_LINES_ENABLED,
  FEATURE_FLAGS.RUSH_COURIER_LINK,
  FEATURE_FLAGS.RUSH_TRIP_PROJECTION,
  FEATURE_FLAGS.RUSH_UI,
  FEATURE_FLAGS.RUSH_SETTLEMENT,
] as const;

export type RushRolloutFlagName = (typeof RUSH_ROLLOUT_FLAG_NAMES)[number];

export const RUSH_ROLLOUT_FLAG_CATALOG: ReadonlyArray<{
  key: RushRolloutFlagName;
  label: string;
  description: string;
  step: number;
}> = [
  {
    key: FEATURE_FLAGS.SERVICE_LINES_ENABLED,
    label: "Service lines config",
    description: "Org reads multi-line service_lines instead of business_type only",
    step: 1,
  },
  {
    key: FEATURE_FLAGS.RUSH_COURIER_LINK,
    label: "Courier linking",
    description: "Workforce invites and courier↔fleet membership",
    step: 2,
  },
  {
    key: FEATURE_FLAGS.RUSH_TRIP_PROJECTION,
    label: "Trip projection",
    description: "Project Rush orders into fleet.trips",
    step: 3,
  },
  {
    key: FEATURE_FLAGS.RUSH_UI,
    label: "Delivery UI",
    description: "Delivery navigation and pages in RoamFleet",
    step: 4,
  },
  {
    key: FEATURE_FLAGS.RUSH_SETTLEMENT,
    label: "Settlement",
    description: "Include delivery revenue in weekly settlement",
    step: 5,
  },
];

export function isRushRolloutFlag(flagName: string): flagName is RushRolloutFlagName {
  return (RUSH_ROLLOUT_FLAG_NAMES as readonly string[]).includes(flagName);
}

/**
 * Who may change feature switches: the platform owner and support. A switch acts on every company,
 * so nobody from a company may, not even for their own; an analyst only looks.
 */
export function canChangeFeatureSwitches(user: RbacUser): boolean {
  return hasPlatformOwnerAccess(user) || user.resolvedRole === "platform_support";
}

/** One named switch. The Rush rollout ones stay with the platform owner. */
export function canMutateFeatureFlag(user: RbacUser, flagName: string): { allowed: boolean; reason?: string } {
  if (!canChangeFeatureSwitches(user)) {
    return { allowed: false, reason: "Only the platform owner and support can change feature switches." };
  }
  if (isRushRolloutFlag(flagName) && !hasPlatformOwnerAccess(user)) {
    return { allowed: false, reason: "Rush rollout flags require platform owner" };
  }
  return { allowed: true };
}

export function canViewPlatformOrgAdmin(user: RbacUser): boolean {
  return hasPlatformStaffAccess(user);
}

export function canEditOrgServiceLines(user: RbacUser): boolean {
  return hasPlatformOwnerAccess(user);
}

export function parseServiceLinesInput(raw: unknown): string[] | null {
  const lines = knownServiceLines(raw);
  return lines.length ? lines : null;
}

export function primaryBusinessTypeFromServiceLines(lines: string[]): string {
  return businessTypeForLines(lines);
}

/**
 * The one way the server changes a company's services. The database writes the list, the business type and, for a company
 * that pays for each service, its packages in one step (docs/plans/fleet-packages-by-line.md, rule 5). A "no" comes back
 * as an error whose message starts with PLAN: and planRefusal() turns it into words.
 */
export async function applyOrgServiceLines(
  supabase: SupabaseClient,
  orgId: string,
  lines: string[],
  by: string,
  /** What to say if the company pays for each service and this person may not change what it pays. */
  mayNot: string | null = null,
): Promise<{
  serviceLines: string[];
  businessType: string;
  enabledModules: Record<string, boolean>;
  /** Set when a service comes off on a later Monday instead of now. */
  dueOn: string | null;
}> {
  const { data: existing, error: unread } = await supabase
    .from("organizations")
    .select("enabled_modules")
    .eq("id", orgId)
    .maybeSingle();
  // Going on without them would save an empty list over the company's own.
  if (unread) throw unread;

  const { data, error } = await supabase.rpc("svc_plan_set_lines", {
    p_org: orgId,
    p_lines: lines,
    p_modules: rushModuleOverridesForServiceLines(
      lines,
      (existing?.enabled_modules as Record<string, boolean> | null) ?? null,
    ),
    p_by: by,
    p_may_not: mayNot,
  });
  if (error) throw error;
  return data;
}

export function pickRushModules(
  enabledModules: Record<string, boolean> | null | undefined,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of RUSH_MODULE_KEYS) {
    out[key] = enabledModules?.[key] === true;
  }
  return out;
}

export type RushRolloutFlagStatus = {
  flag: RushRolloutFlagName;
  label: string;
  description: string;
  step: number;
  globalEnabled: boolean;
  enabledForOrg: boolean;
  disabledForOrg: boolean;
  effectiveForOrg: boolean;
};

export async function buildRushRolloutStatus(orgId: string): Promise<{
  orgId: string;
  serviceLines: string[];
  businessType: string | null;
  rushModulesEffective: Record<string, boolean>;
  flags: RushRolloutFlagStatus[];
}> {
  const flagsMap = await getAllFeatureFlags();

  let serviceLines: string[] = ["rideshare"];
  let businessType: string | null = null;
  let rushModulesEffective: Record<string, boolean> = {};

  return {
    orgId,
    serviceLines,
    businessType,
    rushModulesEffective,
    flags: await Promise.all(
      RUSH_ROLLOUT_FLAG_CATALOG.map(async (entry) => {
        const config = flagsMap[entry.key] as FeatureFlagValue | undefined;
        const effectiveForOrg = await isFeatureEnabled(entry.key, orgId);
        return {
          flag: entry.key,
          label: entry.label,
          description: entry.description,
          step: entry.step,
          globalEnabled: config?.enabled === true,
          enabledForOrg: config?.enabledForOrgs?.includes(orgId) === true,
          disabledForOrg: config?.disabledForOrgs?.includes(orgId) === true,
          effectiveForOrg,
        };
      }),
    ),
  };
}

export async function buildRushRolloutStatusWithOrg(
  supabase: SupabaseClient,
  orgId: string,
): Promise<Awaited<ReturnType<typeof buildRushRolloutStatus>>> {
  const { data: org } = await supabase
    .from("organizations")
    .select("service_lines, business_type, enabled_modules")
    .eq("id", orgId)
    .maybeSingle();

  const base = await buildRushRolloutStatus(orgId);
  base.serviceLines = (org?.service_lines as string[] | null) ?? ["rideshare"];
  base.businessType = (org?.business_type as string | null) ?? null;
  base.rushModulesEffective = pickRushModules(
    org?.enabled_modules as Record<string, boolean> | null,
  );
  return base;
}

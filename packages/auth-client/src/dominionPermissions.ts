/**
 * One permission list for Dominion's menu and its save API.
 * Owner can do all of it. Support can edit master data.
 * An analyst can look and cannot save. Back office and staff stay with the owner.
 */
export const DOMINION_ACTIONS = [
  "catalog.write",
  "catalog.govern",
  "stations.verify",
  "stations.edit",
  "tolls.edit",
  "vendors.edit",
  "maps.publish",
  "gct.edit",
  "staff.manage",
  "backoffice",
  // Dominion Fuel revamp (plan §4): look and export / clear station checks and data fixes / settings.
  "fuel.view",
  "fuel.check",
  "fuel.settings",
] as const;

export type DominionAction = (typeof DOMINION_ACTIONS)[number];

const MASTER_EDITS = new Set<DominionAction>([
  "catalog.write",
  "stations.verify",
  "stations.edit",
  "tolls.edit",
  "vendors.edit",
  "maps.publish",
  "gct.edit",
  "fuel.check",
]);

const PLATFORM_ROLES = new Set(["platform_owner", "superadmin", "platform_support", "platform_analyst"]);

export function dominionCan(role: string | null | undefined, action: DominionAction): boolean {
  if (role === "platform_owner" || role === "superadmin") return true;
  if (action === "catalog.govern") return false;
  if (action === "fuel.view") return PLATFORM_ROLES.has(String(role || ""));
  if (role === "platform_support") return MASTER_EDITS.has(action);
  return false;
}

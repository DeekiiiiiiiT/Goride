/**
 * The kinds of work a company or a car can do, as stored in organizations.service_lines and
 * fleet.vehicles.service_lines. Same list as packages/business-config/src/serviceLines.ts
 * (apps/fleet/src/config/rental.test.ts fails if they differ).
 *
 * Code about drivers' weeks only knows rideshare and delivery on purpose: rental has no driver week.
 */
export const ORG_SERVICE_LINES = ["rideshare", "rush_delivery", "rental"] as const;
export type OrgServiceLine = (typeof ORG_SERVICE_LINES)[number];

export function isOrgServiceLine(value: unknown): value is OrgServiceLine {
  return typeof value === "string" && (ORG_SERVICE_LINES as readonly string[]).includes(value);
}

/** The known words in a stored list, each once. Unknown words are dropped, never swapped for rideshare. */
export function knownServiceLines(raw: unknown): OrgServiceLine[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isOrgServiceLine))] : [];
}

/** Does this company have drivers with weekly pay? A rental-only company doesn't. */
export function hasDriverWeeks(lines: readonly string[]): boolean {
  return lines.includes("rideshare") || lines.includes("rush_delivery");
}

/** The one word kept in organizations.business_type. */
export function businessTypeForLines(lines: readonly string[]): "rideshare" | "delivery" | "rental" {
  if (lines.includes("rideshare")) return "rideshare";
  if (lines.includes("rush_delivery")) return "delivery";
  return lines.includes("rental") ? "rental" : "rideshare";
}

/** Business types that belong to Roam Fleet when a login doesn't say which product it is. */
export function isFleetBusinessType(value: unknown): boolean {
  return value === "rideshare" || value === "rental";
}

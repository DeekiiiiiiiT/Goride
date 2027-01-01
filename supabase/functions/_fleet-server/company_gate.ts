/**
 * One rule for every signed-in Fleet request: no company, no company data.
 *
 * requireAuth() calls this after it knows who the caller is. A person with no company
 * is refused unless the address is on the short list below: joining a company, their own
 * tag, their own password. Everything new is refused by default, so a route that forgets
 * its company check can't leak another company's data to a brand new login.
 *
 * The same idea covers drivers inside a company: they reach their own side of the app
 * (OPEN_TO_DRIVERS) and nothing else. driver_own_records.ts then keeps the lists to their own rows.
 */

/** Sign-up, joining and own-account steps people take before they have a company. "*" is one path part. */
const OPEN_WITHOUT_COMPANY: ReadonlyArray<readonly [method: string, path: string]> = [
  // Creating a fleet, or being one already
  ["POST", "/fleet-owner/provision"],
  ["POST", "/fleet-owner/enable-driver"],
  ["GET", "/fleet-owner/status"],
  // Joining one
  ["GET", "/workforce/invites/mine"],
  ["POST", "/workforce/invites/accept"],
  ["POST", "/workforce/invites/*/accept"],
  ["POST", "/workforce/invites/*/decline"],
  ["POST", "/workforce/join-requests"],
  ["GET", "/fleet-tag/lookup/*"],
  ["POST", "/team/claim-driver"],
  ["POST", "/driver/join-fleet"],
  // Joining its office, or taking it over; each answers about, or acts for, the caller only
  ["GET", "/team/access"],
  ["GET", "/team/staff/invites/mine"],
  ["POST", "/team/staff/invites/accept"],
  ["POST", "/team/ownership-transfer/*/accept"],
  ["POST", "/team/ownership-transfer/*/cancel"],
  ["POST", "/fleet-admin/staff/accept"],
  // Typing an address while setting up
  ["GET", "/places/autocomplete"],
  ["GET", "/places/*/details"],
  // Own tag and own membership
  ["POST", "/driver-roam-tag/ensure"],
  ["GET", "/driver-roam-tag/me"],
  ["PATCH", "/driver-roam-tag/me"],
  ["GET", "/driver-roam-tag/lookup/*"],
  ["POST", "/courier-roam-tag/ensure"],
  ["GET", "/courier-roam-tag/me"],
  ["PATCH", "/courier-roam-tag/me"],
  ["GET", "/courier-roam-tag/lookup/*"],
  ["GET", "/driver/workforce/me"],
  ["GET", "/driver/workforce/offboarding-check"],
  ["POST", "/driver/workforce/leave"],
  ["GET", "/courier/workforce/me"],
  ["POST", "/courier/workforce/leave"],
  // Own account; the route checks it is their own
  ["POST", "/update-password"],
  // The handover check answers only about the caller when they have no company
  ["GET", "/check-ins/eligibility"],
  // Nothing private in the answer
  ["GET", "/ping"],
  ["GET", "/fleet-timezone"],
  ["POST", "/system/log-error"],
];

/**
 * What a driver's (or courier's) login may call once they are in a company. They carry no
 * permissions, so any route that only asks "are you signed in?" would otherwise be open to them.
 * Taken from the Driver app's own calls and checked against a week of live traffic.
 */
const OPEN_TO_DRIVERS: ReadonlyArray<readonly [method: string, path: string]> = [
  // Themselves and their car
  ["GET", "/drivers"],
  ["GET", "/vehicles"],
  ["GET", "/driver-metrics"],
  ["GET", "/enterprise/me/modules"],
  ["GET", "/your-plan/state"],
  ["GET", "/settings/preferences"],
  ["POST", "/update-user"],
  ["GET", "/vehicles/*/tank-status"],
  ["POST", "/vehicles/*/confirm-custody"],
  ["GET", "/vehicles/*/compatible-parts"],
  ["GET", "/odometer/current/*"],
  ["GET", "/vehicle-catalog-pending/my"],
  ["GET", "/vehicle-catalog-facets"],
  ["GET", "/vehicle-catalog-matches"],
  // Trips and handovers
  ["GET", "/trips"],
  ["POST", "/trips"],
  ["POST", "/trips/search"],
  ["POST", "/trips/stats"],
  ["POST", "/trips/road-km"],
  ["GET", "/check-ins"],
  ["POST", "/check-ins"],
  ["POST", "/map-match"],
  // Money and fuel
  ["GET", "/transactions"],
  ["POST", "/transactions"],
  ["GET", "/fuel-entries"],
  ["POST", "/fuel-entries"],
  ["GET", "/fuel-cards"],
  ["GET", "/stations"],
  ["POST", "/fuel/split-fill"],
  ["POST", "/fuel/phone-outbox"],
  ["POST", "/fuel/driver-fill/*/numbers"],
  ["GET", "/fuel-disputes"],
  ["POST", "/fuel-disputes"],
  ["DELETE", "/fuel-disputes/*"],
  ["GET", "/driver-financial-periods"],
  ["GET", "/driver-balances"],
  ["GET", "/driver-pay-info"],
  ["POST", "/driver-pay-info/sent"],
  ["POST", "/driver-pay-info/seen"],
  ["GET", "/driver-bank-account"],
  ["PUT", "/driver-bank-account"],
  ["GET", "/claims"],
  ["POST", "/claims"],
  ["DELETE", "/claims/*"],
  // Tolls
  ["GET", "/toll-info"],
  ["GET", "/toll/v2/driver-cash/mine"],
  ["POST", "/toll/v2/driver-cash"],
  ["GET", "/toll/v2/driver/disputes"],
  ["POST", "/toll/v2/driver/disputes/*/sent"],
  // Photos and reading them
  ["POST", "/upload"],
  ["POST", "/scan-receipt"],
  ["POST", "/scan-odometer"],
  ["POST", "/ai/process-fuel-receipt"],
  ["POST", "/ai/verify-odometer"],
  // Servicing and the car kit
  ["GET", "/maintenance-driver-car"],
  ["GET", "/maintenance-fleet-summary"],
  ["GET", "/maintenance-driver-notifications"],
  ["GET", "/maintenance-inspection-templates"],
  ["POST", "/maintenance-inspection-findings"],
  ["POST", "/maintenance-requests"],
  ["GET", "/service-papers/mine"],
  ["POST", "/service-papers"],
  ["POST", "/service-papers/*/pages"],
  ["POST", "/service-papers/*/paid"],
  ["GET", "/service-work-orders/mine"],
  ["POST", "/service-work-orders/*/at-shop"],
  ["POST", "/service-work-orders/*/money"],
];

/** Every address under these is the driver's own side of a feature. */
const DRIVER_AREAS = ["/inventory/driver/"];

/** Admin areas for product staff. Every route under these checks the admin role itself. */
const PRODUCT_STAFF_AREAS = ["/fleet-admin/", "/enterprise-admin/", "/admin/"];

const PRODUCT_STAFF_ROLES = new Set([
  "fleet_admin", "fleet_ops", "fleet_admin_viewer",
  "enterprise_admin", "enterprise_ops",
  "driver_admin", "driver_ops",
  "rides_admin", "rides_ops",
  "dash_admin", "dash_ops", "dash_concierge",
  "haul_admin", "haul_ops",
  "courier_admin", "courier_ops",
]);

const PLATFORM_ROLES = new Set([
  "superadmin", "platform_owner", "platform_support", "platform_catalog_editor", "platform_analyst",
]);

/** "/fleet-core/make-server-37f42386/x", "/make-server-37f42386/x" and "/fleet-ops/x" are all "/x". */
export function routePathOf(rawPath: string): string {
  const path = rawPath
    .replace(/^\/functions\/v1(?=\/)/, "")
    .replace(/^\/fleet-(?:core|ops|fuel|toll|pay|claims)(?=\/)/, "")
    .replace(/^\/make-server-37f42386(?=\/)/, "");
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function matches(pattern: string, path: string): boolean {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length &&
    want.every((part, i) => (part === "*" ? got[i].length > 0 : part === got[i]));
}

/**
 * Addresses that work without a signed-in person: the sign-in pages themselves, and machine calls
 * whose handler checks a secret or a signature. Matched on the whole address: a longer address
 * that merely contains one of these words still needs a login.
 */
const OPEN_WITHOUT_LOGIN = [
  "/fleet-login", "/driver-login", "/admin-login", "/admin-check", "/signup",
  // Retired: the request falls through to 404.
  "/admin-seed", "/recover-platform-owner",
  "/platform-status", "/platform-feature-flags",
  // The browser's own map key.
  "/maps-config", "/maps-config-rides",
  // Timers and other servers: the route checks the cron secret or the service key.
  "/internal/activity/*", "/internal/vehicle-pictures/*", "/internal/trips/project",
  "/driver-work-review/run", "/fuel/period-jobs/sweep", "/fuel/periods/auto-close", "/fuel/photo-read/run", "/fuel/station-check-release/run",
  "/api-center/supabase/sync-cron",
  // Outside companies: the route checks their signature.
  "/uber/webhook", "/webhooks/wipay-fleet-modules",
];

export function opensWithoutLogin(rawPath: string): boolean {
  const path = routePathOf(rawPath);
  if (OPEN_WITHOUT_LOGIN.some((p) => matches(p, path))) return true;
  // Week seals are service-role calls; the kernel has already checked that key.
  if (/^\/internal\/seal-[a-z0-9-]+(\/|$)/.test(path)) return true;
  // Uptime checks: a function's own /health, never a feature's health screen.
  const bare = rawPath.replace(/^\/functions\/v1(?=\/)/, "");
  return path === "/health" || (path === bare && /^\/[a-z0-9-]+\/health$/.test(path));
}

/** Drivers and couriers: in a company, but with no staff seat there. */
export function isFieldWorker(user: { resolvedRole: string; rawRole?: string; staffRole?: string | null }): boolean {
  return !user.staffRole && (user.resolvedRole === "driver" || user.resolvedRole === "unassigned");
}

export type CompanyGateCaller = {
  staffRole?: string | null;
  organizationId: string | null;
  rawRole: string;
  resolvedRole: string;
  /** Roles from the trusted sign-in record (app_metadata), never the self-edited profile. */
  trustedRoles: readonly string[];
};

export type CompanyGateAnswer = "allow" | "needs_company" | "needs_two_step" | "staff_only";

export function companyGate(
  caller: CompanyGateCaller,
  method: string,
  rawPath: string,
  twoStepDone: boolean,
): CompanyGateAnswer {
  if (caller.organizationId && !isFieldWorker(caller)) return "allow";
  if (PLATFORM_ROLES.has(caller.resolvedRole) || PLATFORM_ROLES.has(caller.rawRole)) {
    // Roam staff with no company selected see every company, so the password alone is not enough.
    return twoStepDone ? "allow" : "needs_two_step";
  }
  const path = routePathOf(rawPath);
  const verb = method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase();
  if (OPEN_WITHOUT_COMPANY.some(([m, p]) => m === verb && matches(p, path))) return "allow";
  if (
    PRODUCT_STAFF_AREAS.some((area) => path.startsWith(area)) &&
    caller.trustedRoles.some((role) => PRODUCT_STAFF_ROLES.has(role))
  ) {
    return "allow";
  }
  if (caller.organizationId) {
    const theirs = DRIVER_AREAS.some((area) => path.startsWith(area)) ||
      OPEN_TO_DRIVERS.some(([m, p]) => m === verb && matches(p, path));
    return theirs ? "allow" : "staff_only";
  }
  return "needs_company";
}

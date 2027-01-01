/** Which feature each Roam Fleet page and each right belongs to. A page or right with no line here is in every plan. */

/** All of these must work. Several = any one of them is enough. */
const PAGES: Record<string, string[]> = {
  'fuel-management': ['fuel'], 'fuel-overview': ['fuel'], 'fuel-reimbursements': ['fuel'], 'fuel-cards': ['fuel'], 'fuel-logs': ['fuel'], 'fuel-configuration': ['fuel'], 'fuel-audit': ['fuel'], 'fuel-reports': ['fuel'],
  'fuel-integrity': ['fuel_integrity'], 'fuel-flags': ['fuel_integrity'], 'fuel-integrity-gap': ['fuel_integrity'], 'fuel-analytics': ['fuel_analytics'], 'fuel-reconciliation': ['fuel'],
  'tag-inventory': ['tolls'], 'toll-health': ['tolls'], 'toll-tags': ['tolls'], 'toll-logs': ['tolls'], 'toll-analytics': ['tolls'], 'claimable-loss': ['tolls'], 'toll-rate-drift': ['tolls'], 'toll-low-balance': ['tolls'],
  // Matching tolls and fuel happens here too, so Fuel or Tolls on its own opens it without the pay steps.
  'week-reconciliation': ['driver_pay', 'tolls', 'fuel'],
  'close-week': ['driver_pay'], 'restatement-queue': ['driver_pay'], 'driver-settlements': ['driver_pay'], 'driver-payouts': ['driver_pay'], earnings: ['driver_pay'], 'earnings-policy': ['driver_pay'], 'tier-config': ['driver_pay'], wallet: ['driver_pay'],
  'owed-to-drivers': ['maintenance'], 'maintenance-hub': ['maintenance'], inventory: ['inventory'], 'expense-hub': ['expenses'], 'fleet-financials': ['bank_cards'], 'fleet-statements': ['statements'],
  'trip-analytics': ['trip_analytics'], trips: [], 'driver-analytics': ['driver_analytics'], 'vehicle-analytics': ['vehicle_analytics'], rentals: ['rental'],
};
/** The name on the page while it isn't in the plan. */
const PAGE_NAME: Record<string, string> = { 'week-reconciliation': 'Week Reconciliation', 'owed-to-drivers': 'Owed to drivers', 'tag-inventory': 'Tag Inventory', 'toll-health': 'Tolls', earnings: 'Earnings', wallet: 'Wallet' };
export const pageTitle = (page: string, feature: string) => PAGE_NAME[page] ?? feature;

export type PlanState = 'on' | 'view' | 'off';
type Look = (feature: string) => PlanState;
const RANK: Record<PlanState, number> = { off: 0, view: 1, on: 2 };

/** The feature that decides for this page, and how it stands. null = the page is in every plan. */
export function planOfPage(page: string, stateOf: Look): { feature: string; state: PlanState } | null {
  const any = PAGES[page];
  if (!any?.length) return null;
  const feature = any.reduce((a, b) => (RANK[stateOf(b)] > RANK[stateOf(a)] ? b : a));
  return { feature, state: stateOf(feature) };
}

const RIGHTS: [string, string][] = [['fuel.', 'fuel'], ['toll.', 'tolls'], ['expenses.', 'expenses'], ['inventory.', 'inventory'], ['maintenance.', 'maintenance'], ['rentals.', 'rental']];
/** Looking at something and taking it out always works. */
const looks = (right: string) => right.startsWith('nav.') || right.endsWith('.view') || right.endsWith('.export');

/**
 * Can this right be used, given the plan? `here` is the page's own state, for a page full of records from a lost feature.
 * Paying drivers what they are owed from old weeks stays open; the server checks which weeks.
 */
export function planAllows(right: string, stateOf: Look, here: PlanState | null): boolean {
  if (right.startsWith('nav.')) return true;
  const feature = RIGHTS.find(([start]) => right.startsWith(start))?.[1];
  if (feature && stateOf(feature) === 'off') return false;
  if (looks(right) || right.startsWith('settlements.')) return true;
  return here !== 'view' && (!feature || stateOf(feature) === 'on');
}

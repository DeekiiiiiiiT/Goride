import type { BusinessType } from '../../types/data';
import { isSidebarItemVisible } from '../../utils/businessTypes';
import {
  canSeeCourierOps as computeCanSeeCourierOps,
  canSeeEarningsPolicy as computeCanSeeEarningsPolicy,
  hasSharedOps as computeHasSharedOps,
  rushModuleNavEnabled,
} from './sidebarGating';
import type { NavLeaf } from './nav/types';

export const FUEL_PAGE_IDS = [
  'fuel-management',
  'fuel-overview',
  'fuel-reconciliation',
  'fuel-cards',
  'fuel-logs',
  'fuel-integrity',
  'fuel-flags',
  'fuel-configuration',
  'fuel-reimbursements',
] as const;

export const TOLL_PAGE_IDS = [
  'toll-tags',
  'tag-inventory',
] as const;

/** Screens about drivers' trips, pay and weeks. A company that only rents cars out has none of these. */
export const DRIVER_WEEK_PAGE_IDS: readonly string[] = [
  'drivers', 'driver-analytics', 'driver-settlements', 'driver-payouts', 'owed-to-drivers',
  'trips', 'trip-analytics', 'vehicle-analytics', 'fuel-analytics',
  'earnings', 'earnings-policy', 'wallet', 'indrive-wallet', 'performance', 'tier-config',
  'week-reconciliation', 'close-week', 'restatement-queue', 'fuel-reconciliation', 'toll-tags', 'toll-health',
  'fuel-reimbursements', 'fuel-integrity', 'fuel-flags', 'fuel-configuration',
  'couriers', 'courier-analytics', 'courier-settlements', 'deliveries', 'delivery-analytics', 'supply-health',
];

export function fleetOpsActive(page: string) {
  return page === 'rentals' || ([...FUEL_PAGE_IDS, ...TOLL_PAGE_IDS] as string[]).includes(page);
}

export function isNavLeafActive(
  item: Pick<NavLeaf, 'id' | 'activeIds'>,
  currentPage: string,
) {
  if (item.id === currentPage) return true;
  return item.activeIds?.includes(currentPage) ?? false;
}

export type FleetNavLabels = {
  dashboardTitle: string;
  drivers: string;
  vehiclesPageTitle: string;
};

export type BuildFleetNavModelInput = {
  canView: (page: string) => boolean;
  isModuleEnabled: (key: string) => boolean;
  businessType: BusinessType;
  serviceLines: string[];
  rushVisible: boolean;
  rideshareVisible: boolean;
  rentalVisible?: boolean;
  labels: FleetNavLabels;
  /** Live Review Queue work count (log review + pending ready). */
  reviewQueueCount?: number;
  /** Unattributed fuel fills in the lookback window (health signal). */
  unattributedFuelCount?: number;
  /** Platform flag fleet_inventory_phase2_stock (fail-closed). */
  inventoryPhase2Enabled?: boolean;
  /** Week Reconciliation switch-over (§9); off hides Week Reconciliation and keeps the old close path. */
  reconV2Enabled?: boolean;
};

export type FleetNavDesk = {
  id: string;
  label: string;
  items: NavLeaf[];
};

export type FleetNavModel = {
  dashboard: NavLeaf | null;
  fleetOps: {
    visible: boolean;
    rentals: NavLeaf | null;
    fuel: FleetNavDesk | null;
    toll: FleetNavDesk | null;
  };
  driverOps: { visible: boolean; items: NavLeaf[] };
  money: { visible: boolean; items: NavLeaf[] };
  vehicleOps: { visible: boolean; items: NavLeaf[] };
  courierOps: { visible: boolean; items: NavLeaf[] };
  analytics: { visible: boolean; items: NavLeaf[] };
  reports: NavLeaf | null;
  businessFinance: { visible: boolean; items: NavLeaf[] };
  system: { visible: boolean; items: NavLeaf[] };
};

function compactLeaves(items: Array<NavLeaf | false | null | undefined>): NavLeaf[] {
  return items.filter(Boolean) as NavLeaf[];
}

/** Pure builder — shared by sidebar + desktop top nav. */
export function buildFleetNavModel(input: BuildFleetNavModelInput): FleetNavModel {
  const rentalVisible = input.rentalVisible === true;
  const rentalOnly = rentalVisible && !input.rideshareVisible && !input.rushVisible;
  const canView = (page: string) =>
    !(rentalOnly && DRIVER_WEEK_PAGE_IDS.includes(page)) && input.canView(page);
  // Some pages are shown by another page's right, so what goes in the menu is checked by its own name as well.
  const leaf = (condition: boolean, item: NavLeaf | false | null | undefined): NavLeaf | null =>
    condition && item && !(rentalOnly && DRIVER_WEEK_PAGE_IDS.includes(item.id)) ? item : null;
  const {
    isModuleEnabled,
    businessType,
    serviceLines,
    rushVisible,
    rideshareVisible,
    labels,
    reviewQueueCount = 0,
    unattributedFuelCount = 0,
    inventoryPhase2Enabled = false,
  } = input;

  const hasRushDeliveryLine = serviceLines.includes('rush_delivery');
  const hasSharedOps = computeHasSharedOps({ rushVisible, rideshareVisible, rentalVisible });

  const canSeeFuelDesk =
    isModuleEnabled('fuelManagement') &&
    (canView('fuel-reimbursements') ||
      canView('fuel-reconciliation') ||
      canView('fuel-cards') ||
      canView('fuel-logs') ||
      canView('fuel-configuration'));
  const canSeeTollDesk =
    isModuleEnabled('tollManagement') &&
    isSidebarItemVisible('toll-management', businessType) &&
    (canView('toll-tags') || canView('tag-inventory'));
  const canSeeBusinessFinanceHome =
    isModuleEnabled('businessFinance') && canView('business-finance');
  const canSeeBusinessFinanceNav =
    canSeeBusinessFinanceHome ||
    canView('fleet-financials') ||
    canView('driver-settlements') ||
    canView('driver-payouts') ||
    canView('indrive-wallet') ||
    canView('transaction-list') ||
    canView('fuel-reconciliation') ||
    canView('toll-tags');
  const canSeeWeekReconciliation =
    input.reconV2Enabled === true && (canView('fuel-reconciliation') || canView('toll-tags'));
  const canSeeTollHealthNav =
    input.reconV2Enabled === true &&
    (canView('toll-tags') || canView('fuel-reconciliation'));
  const rentals = leaf(rentalVisible && canView('rentals'), { id: 'rentals', label: 'Rentals' });
  const canSeeFleetOps = hasSharedOps && (rentals !== null || canSeeFuelDesk || canSeeTollDesk || canSeeTollHealthNav);
  const canSeeCouriersInDriverOps =
    hasRushDeliveryLine &&
    isModuleEnabled('rush_couriers') &&
    canView('couriers');
  const canSeeDriverOps =
    (rideshareVisible && canView('drivers')) || canSeeCouriersInDriverOps;
  const canSeeEarningsPolicyNav = computeCanSeeEarningsPolicy({
    hasSharedOps,
    sidebarVisible: isSidebarItemVisible('earnings-policy', businessType),
    canView: canView('earnings-policy'),
  });
  const canSeeVehicleOps =
    hasSharedOps &&
    (canView('vehicles') ||
      canView('maintenance-hub') ||
      canView('inventory'));
  const canSeeCourierOps = computeCanSeeCourierOps({
    hasRushDeliveryLine,
    rushModuleEnabled: rushModuleNavEnabled(isModuleEnabled),
    canViewAnyCourierPage:
      canView('deliveries') ||
      canView('courier-settlements') ||
      canView('supply-health'),
  });
  const canSeeAnalytics =
    (hasSharedOps &&
      (canView('fuel-analytics') ||
        canView('fuel-overview') ||
        canView('vehicle-analytics'))) ||
    (rideshareVisible &&
      (canView('driver-analytics') || canView('drivers') || canView('trips'))) ||
    (hasRushDeliveryLine &&
      rushModuleNavEnabled(isModuleEnabled) &&
      (canView('courier-analytics') || canView('delivery-analytics')));
  const canSeeSystem =
    canView('user-management') || canView('settings') || canView('imports');

  const fuelItems = compactLeaves([
    leaf(canView('fuel-reimbursements'), {
      id: 'fuel-reimbursements',
      label: 'Review Queue',
      ...(reviewQueueCount > 0 || unattributedFuelCount > 0
        ? { badgeCount: reviewQueueCount > 0 ? reviewQueueCount : unattributedFuelCount }
        : {}),
      ...(unattributedFuelCount > 0
        ? {
            title:
              reviewQueueCount > 0
                ? `Review Queue · ${unattributedFuelCount} unattributed`
                : `Review Queue · ${unattributedFuelCount} unattributed (no pending approve)`,
          }
        : {}),
    }),
    leaf(canView('fuel-cards'), { id: 'fuel-cards', label: 'Fuel Cards' }),
    leaf(canView('fuel-logs'), { id: 'fuel-logs', label: 'Transaction Logs' }),
    leaf(canView('fuel-logs'), {
      id: 'fuel-integrity',
      label: 'Fuel Integrity',
      activeIds: ['fuel-integrity', 'fuel-flags'],
    }),
    leaf(canView('fuel-configuration'), {
      id: 'fuel-configuration',
      label: 'Configuration',
    }),
  ]);

  const tollItems = compactLeaves([
    leaf(canSeeTollDesk && canView('tag-inventory'), { id: 'tag-inventory', label: 'Tag Inventory' }),
    // Toll health lives with the tags under Toll Management (owner, 18 Dec), not under Money.
    leaf(canSeeTollHealthNav, { id: 'toll-health', label: 'Tolls' }),
  ]);

  const driverItems = compactLeaves([
    leaf(
      (rideshareVisible && canView('drivers')) || canSeeCouriersInDriverOps,
      {
        id: 'drivers',
        label: labels.drivers,
      },
    ),
  ]);

  const vehicleItems = compactLeaves([
    leaf(canView('vehicles'), {
      id: 'vehicles',
      label: labels.vehiclesPageTitle,
    }),
    leaf(canView('maintenance-hub'), {
      id: 'maintenance-hub',
      label: 'Maintenance',
    }),
    leaf(canView('inventory'), {
      id: 'inventory',
      label: 'Inventory & Asset Management',
      showNewBadge: inventoryPhase2Enabled,
    }),
  ]);

  const financeItems = compactLeaves([
    leaf(canSeeBusinessFinanceHome, {
      id: 'business-finance',
      label: 'Overview',
    }),
    leaf(canSeeBusinessFinanceHome && canView('fleet-statements'), {
      id: 'fleet-statements',
      label: 'Statements',
    }),
    leaf(isModuleEnabled('businessFinance') && canView('expense-hub'), {
      id: 'expense-hub',
      label: 'Expense Hub',
    }),
    leaf(canView('fleet-financials'), {
      id: 'fleet-financials',
      label: 'Bank & Cards',
    }),
    leaf(canSeeWeekReconciliation, {
      id: 'week-reconciliation',
      label: 'Week Reconciliation',
    }),
    leaf(canView('driver-settlements') && rideshareVisible, {
      id: 'driver-settlements',
      label: 'Driver Settlements',
    }),
    leaf(
      !(canView('driver-settlements') && rideshareVisible) &&
        (canView('driver-settlements') || canView('fuel-reconciliation')),
      { id: 'close-week', label: 'Close Week' },
    ),
    leaf(
      !(canView('driver-settlements') && rideshareVisible) &&
        (canView('driver-settlements') || canView('fuel-reconciliation')),
      { id: 'restatement-queue', label: 'Restatement Queue' },
    ),
    leaf(
      canView('courier-settlements') &&
        hasRushDeliveryLine &&
        isModuleEnabled('rush_courier_settlements'),
      { id: 'courier-settlements', label: 'Courier Settlements' },
    ),
    leaf(canView('indrive-wallet'), {
      id: 'indrive-wallet',
      label: 'InDrive Wallet',
    }),
    leaf(canView('transaction-list'), {
      id: 'transaction-list',
      label: 'Ledgers',
    }),
  ]);

  const courierItems = compactLeaves([
    leaf(isModuleEnabled('rush_deliveries') && canView('deliveries'), {
      id: 'deliveries',
      label: 'Deliveries',
    }),
    leaf(isModuleEnabled('rush_supply_health') && canView('supply-health'), {
      id: 'supply-health',
      label: 'Supply Health',
    }),
  ]);

  const analyticsItems = compactLeaves([
    leaf(
      hasSharedOps &&
        isModuleEnabled('fuelManagement') &&
        (canView('fuel-analytics') || canView('fuel-overview')),
      {
        id: 'fuel-analytics',
        label: 'Fuel Analytics',
        activeIds: ['fuel-management', 'fuel-overview'],
        showNewBadge: true,
      },
    ),
    leaf(rideshareVisible && (canView('driver-analytics') || canView('drivers')), {
      id: 'driver-analytics',
      label: 'Driver Analytics',
      showNewBadge: true,
    }),
    leaf(hasSharedOps && canView('vehicle-analytics'), {
      id: 'vehicle-analytics',
      label: 'Vehicle Analytics',
    }),
    leaf(
      hasRushDeliveryLine &&
        isModuleEnabled('rush_couriers') &&
        canView('courier-analytics'),
      {
        id: 'courier-analytics',
        label: 'Courier Analytics',
        showNewBadge: true,
      },
    ),
    leaf(
      hasRushDeliveryLine &&
        isModuleEnabled('rush_deliveries') &&
        canView('delivery-analytics'),
      {
        id: 'delivery-analytics',
        label: 'Delivery Analytics',
      },
    ),
    leaf(rideshareVisible && canView('trips'), {
      id: 'trip-analytics',
      label: 'Trip Analytics',
    }),
  ]);

  const systemItems = compactLeaves([
    leaf(canView('user-management'), {
      id: 'user-management',
      label: 'User Management',
    }),
    leaf(canView('settings'), { id: 'settings', label: 'Settings' }),
    leaf(canView('imports'), { id: 'imports', label: 'Data Center' }),
  ]);

  const moneyItems = compactLeaves([
    leaf(canSeeEarningsPolicyNav, { id: 'earnings', label: 'Earnings' }),
    leaf(canSeeEarningsPolicyNav, {
      id: 'earnings-policy',
      label: 'Earnings Policy',
    }),
    leaf(canSeeEarningsPolicyNav, { id: 'wallet', label: 'Wallet' }),
    // Service work orders: repairs drivers paid for, and money a driver needs to return.
    leaf(canSeeEarningsPolicyNav, { id: 'owed-to-drivers', label: 'Owed to drivers' }),
  ]);

  return {
    dashboard: leaf(canView('dashboard'), {
      id: 'dashboard',
      label: labels.dashboardTitle,
    }),
    fleetOps: {
      visible: canSeeFleetOps,
      rentals,
      fuel:
        canSeeFuelDesk && fuelItems.length > 0
          ? { id: 'fuel', label: 'Fuel Management', items: fuelItems }
          : null,
      toll:
        tollItems.length > 0
          ? { id: 'toll', label: 'Toll Management', items: tollItems }
          : null,
    },
    driverOps: {
      visible: canSeeDriverOps && driverItems.length > 0,
      items: driverItems,
    },
    money: {
      visible: moneyItems.length > 0,
      items: moneyItems,
    },
    vehicleOps: {
      visible: canSeeVehicleOps && vehicleItems.length > 0,
      items: vehicleItems,
    },
    courierOps: {
      visible: canSeeCourierOps && courierItems.length > 0,
      items: courierItems,
    },
    analytics: {
      visible: canSeeAnalytics && analyticsItems.length > 0,
      items: analyticsItems,
    },
    reports: leaf(canView('reports'), { id: 'reports', label: 'Reports' }),
    businessFinance: {
      visible: canSeeBusinessFinanceNav && financeItems.length > 0,
      items: financeItems,
    },
    system: {
      visible: canSeeSystem && systemItems.length > 0,
      items: systemItems,
    },
  };
}

export function navDeskHasActivePage(
  desk: FleetNavDesk | null | undefined,
  currentPage: string,
) {
  return Boolean(desk?.items.some((item) => isNavLeafActive(item, currentPage)));
}

export function navItemsHaveActivePage(items: NavLeaf[], currentPage: string) {
  return items.some((item) => isNavLeafActive(item, currentPage));
}

/** Flat label lookup for mobile chrome — prefers exact id, then activeIds. */
export function resolveNavPageTitle(
  model: FleetNavModel,
  currentPage: string | undefined,
): string | null {
  if (!currentPage) return null;

  const leaves: NavLeaf[] = [];
  if (model.dashboard) leaves.push(model.dashboard);
  if (model.reports) leaves.push(model.reports);
  if (model.fleetOps.rentals) leaves.push(model.fleetOps.rentals);
  for (const desk of [model.fleetOps.fuel, model.fleetOps.toll]) {
    if (desk) leaves.push(...desk.items);
  }
  leaves.push(
    ...model.driverOps.items,
    ...model.money.items,
    ...model.vehicleOps.items,
    ...model.courierOps.items,
    ...model.analytics.items,
    ...model.businessFinance.items,
    ...model.system.items,
  );

  const match =
    leaves.find((item) => item.id === currentPage) ??
    leaves.find((item) => item.activeIds?.includes(currentPage));
  if (!match) return null;
  if (PHONE_TITLE_SHORT[match.id]) return PHONE_TITLE_SHORT[match.id];
  return typeof match.label === 'string' ? match.label : null;
}

/** Phone/tablet title bar: shorter names where the menu label would be cut off (Stitch phone screens). */
const PHONE_TITLE_SHORT: Record<string, string> = {
  inventory: 'Inventory',
};

/** Takes pages out of the menu, and a group that has nothing left. */
export function leaveOut(m: FleetNavModel, gone: (page: string) => boolean): FleetNavModel {
  const keep = <T extends { id: string } | null>(x: T): T | null => (x && gone(x.id) ? null : x);
  const group = (g: { visible: boolean; items: NavLeaf[] }) => {
    const items = g.items.filter((i) => !gone(i.id));
    return { visible: g.visible && items.length > 0, items };
  };
  const desk = (d: FleetNavDesk | null) => {
    const items = d?.items.filter((i) => !gone(i.id)) ?? [];
    return d && items.length ? { ...d, items } : null;
  };
  const fuel = desk(m.fleetOps.fuel), toll = desk(m.fleetOps.toll), rentals = keep(m.fleetOps.rentals);
  return {
    dashboard: m.dashboard,
    fleetOps: { visible: m.fleetOps.visible && !!(fuel || toll || rentals), rentals, fuel, toll },
    driverOps: group(m.driverOps), money: group(m.money), vehicleOps: group(m.vehicleOps), courierOps: group(m.courierOps),
    analytics: group(m.analytics), reports: keep(m.reports), businessFinance: group(m.businessFinance), system: group(m.system),
  };
}

import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
// Build stability ping: 2026-03-17 transaction-review-wizard
import { AuthProvider, useAuth } from './components/auth/AuthContext';
import { BusinessConfigProvider } from './components/auth/BusinessConfigContext';
import { PlatformConfigProvider } from './components/auth/PlatformConfigContext';
import { LoginPage } from './components/auth/LoginPage';
import { FleetOwnerSignupPage } from './components/auth/signup/FleetOwnerSignupPage';
import { AlreadyInFleet } from './components/auth/signup/AlreadyInFleet';
import { FleetOwnerSignupComplete } from './components/auth/signup/FleetOwnerSignupComplete';
import { isFleetPortalUser } from './utils/fleetOwnerUser';
import { PassengerFleetSurfaceGate } from './components/auth/PassengerFleetSurfaceGate';
import { AppLayout } from './components/layout/AppLayout';
import { NoticeHost } from './components/fleet-financials/settlements/DriverNotices';
import { Dashboard } from './components/dashboard/Dashboard';
import { SettingsPage } from './components/settings/SettingsPage';
import { FleetMaintenanceHub } from './components/vehicles/FleetMaintenanceHub';
import { InventoryPageGate } from './components/inventory/InventoryPageGate';
import { ReportsPage } from './components/reports/ReportsPage';
import { UserManagementPage } from './components/users/UserManagementPage';
import { StaffInvitePage } from './components/auth/fleet-auth/StaffInvitePage';
import { FleetSigningIn } from './components/auth/fleet-auth/FleetSigningIn';
import { FleetPasswordRecoveryPage } from './components/auth/fleet-auth/FleetPasswordRecoveryPage';
import { EarningsPolicyConfiguration } from './components/earnings-policy';
import { EarningsPage } from './components/earnings/EarningsPage';
import { WalletPage } from './components/wallet/WalletPage';
import { VehicleAnalytics } from './components/vehicles/VehicleAnalytics';
import { IndriveWalletCenterPage } from './components/fleet-financials/IndriveWalletCenterPage';
import type { ExpenseHubSubview } from './components/business-finance/expense-hub/ExpenseHubPage';

import { OfflineProvider } from './components/providers/OfflineProvider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PhoneAlertSheet } from './components/phone/PhoneAlertSheet';
import { failReadsWithNoSignal } from './utils/failReadsWithNoSignal';
import { PlatformConfigProvider as OpsPlatformConfigProvider, PlatformSessionProvider } from '@roam/platform-ops-ui';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { API_ENDPOINTS } from './services/apiConfig';
import { api } from './services/api';
import { toast } from 'sonner';
import { withProductLineHeaders } from './config/productLine';

import { PermissionGate } from './components/auth/PermissionGate';
import { PAGE_PERMISSION_MAP } from './utils/permissions';
import { PlanProvider, usePlan } from './plan/PlanContext';
import { PlanGate } from './plan/PlanPages';
import { usePermissions } from './hooks/usePermissions';
import { useReconV2 } from './hooks/useReconV2';
import { DRIVER_WEEK_PAGE_IDS } from './components/layout/fleetNavModel';
import { useServiceLineScope } from './contexts/ServiceLineScopeContext';

import { isPassengerOnlyMetadataRole, TestCopyBar } from '@roam/auth-client';

type SettlementsHubTab = 'cash' | 'close-week' | 'restatements' | 'disputes';
type WeekReconciliationHubTab = 'fuel' | 'tolls';

const DriversPage = lazy(() => import('./components/drivers/DriversPage'));
const DriverAnalytics = lazy(() =>
  import('./components/drivers/analytics/DriverAnalytics').then((m) => ({
    default: m.DriverAnalytics,
  })),
);
const ImportsPage = lazy(() =>
  import('./components/imports/ImportsPage').then((m) => ({ default: m.ImportsPage })),
);
const VehiclesPage = lazy(() =>
  import('./components/vehicles/VehiclesPage').then((m) => ({ default: m.VehiclesPage })),
);
const FuelManagement = lazy(() =>
  import('./pages/FuelManagement').then((m) => ({ default: m.FuelManagement })),
);
const FuelAnalytics = lazy(() =>
  import('./components/fuel/analytics/FuelAnalytics').then((m) => ({ default: m.FuelAnalytics })),
);
const DriverSettlementsPage = lazy(() =>
  import('./components/fleet-financials/DriverSettlementsPage').then((m) => ({
    default: m.DriverSettlementsPage,
  })),
);
const WeekReconciliationPage = lazy(() =>
  import('./components/fleet-financials/WeekReconciliationPage').then((m) => ({
    default: m.WeekReconciliationPage,
  })),
);
const TollHealthPage = lazy(() =>
  import('./components/fleet-financials/TollHealthPage').then((m) => ({
    default: m.TollHealthPage,
  })),
);
const StatementsPage = lazy(() =>
  import('./components/business-finance/statements/StatementsPage').then((m) => ({
    default: m.StatementsPage,
  })),
);
const OwedToDriversPage = lazy(() =>
  import('./components/vehicles/maintenance-logging/work-orders/OwedToDriversPage').then((m) => ({
    default: m.OwedToDriversPage,
  })),
);
const BankCardsPage = lazy(() =>
  import('./components/business-finance/bank-cards/BankCardsPage').then((m) => ({
    default: m.BankCardsPage,
  })),
);
const CloseWeekPage = lazy(() =>
  import('./pages/CloseWeekPage').then((m) => ({ default: m.CloseWeekPage })),
);
const RestatementQueuePage = lazy(() =>
  import('./pages/RestatementQueuePage').then((m) => ({ default: m.RestatementQueuePage })),
);
const BusinessFinancePage = lazy(() =>
  import('./components/business-finance/BusinessFinancePage').then((m) => ({
    default: m.BusinessFinancePage,
  })),
);
const ExpenseHubPage = lazy(() =>
  import('./components/business-finance/expense-hub/ExpenseHubPage').then((m) => ({
    default: m.ExpenseHubPage,
  })),
);
const TripAnalyticsPage = lazy(() =>
  import('./components/trips/analytics/TripAnalyticsPage').then((m) => ({ default: m.TripAnalyticsPage })),
);
const TransactionsPage = lazy(() =>
  import('./components/transactions/TransactionsPage').then((m) => ({ default: m.TransactionsPage })),
);
const RentalsPage = lazy(() => import('./components/rentals/RentalsPage').then((m) => ({ default: m.RentalsPage })));
const RentalDashboard = lazy(() => import('./components/dashboard/RentalDashboard').then((m) => ({ default: m.RentalDashboard })));
const TagInventory = lazy(() =>
  import('./pages/TagInventory').then((m) => ({ default: m.TagInventory })),
);
import { PlatformMaintenanceSplash } from './components/PlatformMaintenanceSplash';
import { FeatureFlagProvider } from './components/auth/FeatureFlagContext';
import { WrongProductLineGate } from './components/auth/WrongProductLineGate';
import { FleetProductAdminPortal } from './admin/FleetProductAdminPortal';
import { AdminConfirmProvider } from './admin/contexts/AdminConfirmContext';
import { PRODUCT_LINE, IS_ENTERPRISE_PRODUCT } from './config/productLine';
import { AuthRecoveryGate, inviteLinkSession, isPasswordRecoveryUrl } from '@roam/auth-client';
// Soft path rules shared with apps/fleet/middleware.js (Vercel Edge cookie gate).
import { requiresSessionGate } from './middleware/sessionGate';
import { PwaProvider } from './components/pwa/PwaProvider';
import { ServiceLineScopeProvider } from './contexts/ServiceLineScopeContext';
import {
  pathForDriverDetail,
  pathForPageId,
  parseDriversPath,
  resolvePageFromPathname,
  type DriverDetailTab,
} from './navigation/pageRegistry';
import { CourierAnalyticsPage } from './components/couriers/CourierAnalyticsPage';
import { CourierSettlementsPage } from './components/couriers/CourierSettlementsPage';
import { SupplyHealthPage } from './components/couriers/SupplyHealthPage';
import { DeliveriesPage } from './components/deliveries/DeliveriesPage';
import { DeliveryAnalyticsPage } from './components/deliveries/DeliveryAnalyticsPage';
import { PageSkeleton } from './components/ui/LoadingSkeletons';
import { OPEN_SETTINGS_TAB_EVENT } from './components/settings/settingsEvents';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 30, // 30 minutes
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

failReadsWithNoSignal(queryClient);

function inferClientProductLine(
  meta: Record<string, unknown> | undefined,
  appMeta?: Record<string, unknown> | undefined,
): 'fleet' | 'enterprise' {
  const pl = meta?.productLine ?? appMeta?.productLine;
  if (pl === 'fleet' || pl === 'enterprise') return pl;
  if (meta?.businessType === 'rideshare' || meta?.businessType === 'delivery' || meta?.businessType === 'rental') return 'fleet';
  if (Array.isArray(meta?.serviceLines) && meta.serviceLines.length > 0) return 'fleet';
  return 'enterprise';
}

/** Bridges Fleet AuthProvider session into shared platform-ops UI. */
function PlatformSessionFromAuth({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  return (
    <PlatformSessionProvider accessToken={session?.access_token ?? null}>
      <OpsPlatformConfigProvider>{children}</OpsPlatformConfigProvider>
    </PlatformSessionProvider>
  );
}

function AppContent() {
  const { user, role, resolvedRole, loading, needsProvision, signOut, teamAccess, refreshSession } = useAuth();
  const { canView, permissions } = usePermissions();
  const { rideshareVisible, rushVisible, rentalVisible } = useServiceLineScope();
  const plan = usePlan();
  /** A page that isn't in the plan says so itself, instead of opening a neighbour. */
  const notInPlan = React.useCallback((page: string) => plan.pageOf(page)?.state === 'off', [plan]);
  /** Rents cars out and nothing else: no drivers, no driver weeks. */
  const rentalOnly = rentalVisible && !rideshareVisible && !rushVisible;
  /** Close Week / Restatements live on Driver Settlements when that desk is available. */
  const canUseSettlementsHub = canView('driver-settlements') && rideshareVisible;
  /**
   * Fuel / Toll recon live on Week Reconciliation hub — only once the company's
   * recon_v2 switch is on (audit §9). Off: the old close path stays (Driver Settlements
   * → Close Week, Fuel and Toll pages).
   */
  const reconV2 = useReconV2(!!user);
  const canUseWeekReconHub =
    reconV2 === true && !rentalOnly &&
    (canView('fuel-reconciliation') ||
      canView('toll-tags') ||
      permissions.some((p) => String(p) === 'recon.view' || String(p) === 'nav.recon'));
  
  const [currentPage, setCurrentPage] = useState(() =>
    typeof window !== 'undefined' ? resolvePageFromPathname(window.location.pathname) : 'dashboard',
  );
  const [driverIdForDetail, setDriverIdForDetail] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    if (resolvePageFromPathname(window.location.pathname) !== 'drivers') return null;
    return parseDriversPath(window.location.pathname).driverId ?? null;
  });
  const [driverDetailTab, setDriverDetailTab] = useState<DriverDetailTab | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    if (resolvePageFromPathname(window.location.pathname) !== 'drivers') return undefined;
    return parseDriversPath(window.location.pathname).tab;
  });
  const [businessFinanceTab, setBusinessFinanceTab] = useState<'overview' | 'workbench' | 'expenses'>('overview');
  /** Period handoff when leaving BF hub for Bank / Wallet */
  const [financePeriodHint, setFinancePeriodHint] = useState<{
    startYmd: string;
    endYmd: string;
    driverId?: string;
  } | null>(null);
  /** Vehicle deep link into Expense Hub (register or recurring) */
  const [expenseHubVehicleId, setExpenseHubVehicleId] = useState<string | null>(null);
  /** Vehicles ⋯ → Log fuel: car to open the Fuel Log fuel pop-up for. */
  const [fuelLogVehicleId, setFuelLogVehicleId] = useState<string | null>(null);
  const clearFuelLogVehicle = useCallback(() => setFuelLogVehicleId(null), []);
  const [expenseHubSubview, setExpenseHubSubview] = useState<ExpenseHubSubview | null>(null);
  /** Deep link from Tag Inventory → Toll Reconciliation */
  const [tollReconFocus, setTollReconFocus] = useState<{
    vehicleId?: string;
    driverId?: string;
    vehicleLabel?: string;
  } | null>(null);

  type NavigateOpts =
    | { startYmd: string; endYmd?: string; driverId?: string; step?: string }
    | { weekKey?: string; step?: string; line?: 'rideshare' | 'rush_delivery' }
    | { vehicleId?: string; driverId?: string; vehicleLabel?: string };

  const [closeWeekKeyHint, setCloseWeekKeyHint] = useState<string | null>(null);
  const [settlementsHubTabHint, setSettlementsHubTabHint] = useState<SettlementsHubTab | null>(null);
  const [weekReconHubTabHint, setWeekReconHubTabHint] = useState<WeekReconciliationHubTab | null>(
    null,
  );
  const [weekReconWeekHint, setWeekReconWeekHint] = useState<string | null>(null);
  const [weekReconStepHint, setWeekReconStepHint] = useState<string | null>(null);
  const [weekReconLineHint, setWeekReconLineHint] = useState<'rideshare' | 'rush_delivery' | null>(null);

  /** Open driver detail with URL `/drivers/:id` (clears stale list-only state). */
  const openDriverDetail = (driverId: string, tab: DriverDetailTab = 'overview') => {
    setDriverIdForDetail(driverId);
    setDriverDetailTab(tab);
    setCurrentPage('drivers');
    if (typeof window !== 'undefined') {
      const nextPath = pathForDriverDetail(driverId, tab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState({ page: 'drivers', driverId, tab }, '', nextPath);
      }
    }
  };

  const clearDriverDetail = () => {
    setDriverIdForDetail(null);
    setDriverDetailTab(undefined);
  };

  const handleNavigate = (page: string, opts?: NavigateOpts) => {
    if (page === 'trips') page = 'trip-analytics';
    if (notInPlan(page)) {
      clearDriverDetail();
      setCurrentPage(page);
      const path = pathForPageId(page);
      if (window.location.pathname !== path) window.history.pushState({ page }, '', path);
      return;
    }
    const periodHint =
      opts && 'startYmd' in opts && typeof opts.startYmd === 'string'
        ? {
            startYmd: opts.startYmd,
            endYmd: opts.endYmd || opts.startYmd,
            driverId: 'driverId' in opts && opts.driverId ? String(opts.driverId) : undefined,
          }
        : undefined;
    if (opts && 'weekKey' in opts && typeof opts.weekKey === 'string') {
      setCloseWeekKeyHint(opts.weekKey);
    } else if (page !== 'close-week' && page !== 'driver-settlements' && page !== 'driver-payouts') {
      setCloseWeekKeyHint(null);
    }
    const tollFocus =
      opts &&
      !('startYmd' in opts) &&
      !('weekKey' in opts) &&
      ('vehicleId' in opts || 'driverId' in opts || 'vehicleLabel' in opts)
        ? {
            vehicleId: opts.vehicleId,
            driverId: opts.driverId,
            vehicleLabel: opts.vehicleLabel,
          }
        : undefined;

    if (periodHint) {
      setFinancePeriodHint(periodHint);
    } else if (page === 'business-finance') {
      setFinancePeriodHint(null);
    }

    if (page === 'toll-tags') {
      setTollReconFocus(tollFocus || null);
    } else if (page !== 'week-reconciliation') {
      setTollReconFocus(null);
    }
    if (page === 'transactions') {
      // Legacy Financial Analytics → Workbench (one set of books)
      setBusinessFinanceTab('workbench');
      clearDriverDetail();
      setCurrentPage('business-finance');
      return;
    }
    if (page === 'business-finance') {
      setBusinessFinanceTab('overview');
      setExpenseHubVehicleId(null);
      setExpenseHubSubview(null);
    }
    if (page === 'expense-hub') {
      setExpenseHubVehicleId(null);
      setExpenseHubSubview(null);
      if (!periodHint) setFinancePeriodHint(null);
    }
    // Legacy Accounting nav → Expense Hub Recurring expenses tab
    if (page === 'expense-accounting') {
      setExpenseHubVehicleId(null);
      setExpenseHubSubview('recurring');
      setFinancePeriodHint(null);
      clearDriverDetail();
      setCurrentPage('expense-hub');
      return;
    }
    // Business Finance "Open Approvals" → Expense Hub Approvals tab
    if (page === 'expense-hub-approvals') {
      setExpenseHubVehicleId(null);
      setExpenseHubSubview('approvals');
      clearDriverDetail();
      setCurrentPage('expense-hub');
      if (typeof window !== 'undefined') {
        const base = pathForPageId('expense-hub');
        const qs = new URLSearchParams();
        if (periodHint) {
          qs.set('from', periodHint.startYmd);
          qs.set('to', periodHint.endYmd);
        }
        const nextPath = qs.toString() ? `${base}?${qs.toString()}` : base;
        window.history.pushState({ page: 'expense-hub' }, '', nextPath);
      }
      return;
    }
    // Legacy Fuel Overview / Fuel Management hub → Fuel Analytics
    if (page === 'fuel-overview' || page === 'fuel-management') {
      clearDriverDetail();
      setCurrentPage('fuel-analytics');
      return;
    }
    // Station catalogue is Roam platform reference data (Dominion Super Admin only).
    // Fleet apps consume stations; they must not own or edit the shared DB.
    if (page === 'fuel-stations') {
      clearDriverDetail();
      setCurrentPage('fuel-analytics');
      return;
    }

    if (canUseWeekReconHub && page === 'close-week') {
      const week =
        opts && 'weekKey' in opts && typeof opts.weekKey === 'string' ? opts.weekKey : undefined;
      const line =
        opts && 'line' in opts && (opts.line === 'rush_delivery' || opts.line === 'rideshare')
          ? opts.line
          : 'rideshare';
      setWeekReconWeekHint(week || null);
      setWeekReconStepHint('close');
      setWeekReconLineHint(line);
      clearDriverDetail();
      setCurrentPage('week-reconciliation');
      if (typeof window !== 'undefined') {
        const qs = new URLSearchParams();
        qs.set('line', line);
        qs.set('step', 'close');
        if (week) qs.set('week', week);
        window.history.pushState(
          { page: 'week-reconciliation', week, step: 'close' },
          '',
          `/week-reconciliation?${qs.toString()}`,
        );
      }
      return;
    }

    // Restatement → Driver Settlements hub when that desk is available
    if (canUseSettlementsHub && (page === 'close-week' || page === 'restatement-queue')) {
      const hubTab: SettlementsHubTab =
        page === 'close-week' ? 'close-week' : 'restatements';
      setSettlementsHubTabHint(hubTab);
      clearDriverDetail();
      setCurrentPage('driver-settlements');
      if (typeof window !== 'undefined') {
        const nextPath = pathForPageId(page);
        if (window.location.pathname !== nextPath) {
          window.history.pushState({ page: 'driver-settlements', hubTab }, '', nextPath);
        }
      }
      return;
    }

    // Fuel / Toll recon → Week Reconciliation hub
    if (
      canUseWeekReconHub &&
      page === 'week-reconciliation' &&
      opts &&
      ('weekKey' in opts || 'step' in opts)
    ) {
      const week =
        opts && 'weekKey' in opts && typeof opts.weekKey === 'string' ? opts.weekKey : undefined;
      const step = opts && 'step' in opts && opts.step ? String(opts.step) : undefined;
      const line =
        opts && 'line' in opts && (opts.line === 'rush_delivery' || opts.line === 'rideshare')
          ? opts.line
          : 'rideshare';
      setWeekReconHubTabHint('tolls');
      setWeekReconWeekHint(week || null);
      setWeekReconStepHint(step || null);
      setWeekReconLineHint(line);
      clearDriverDetail();
      setCurrentPage('week-reconciliation');
      if (typeof window !== 'undefined') {
        const qs = new URLSearchParams();
        qs.set('line', line);
        if (week) qs.set('week', week);
        if (step) qs.set('step', step);
        window.history.pushState(
          { page: 'week-reconciliation', week, step },
          '',
          `/week-reconciliation?${qs.toString()}`,
        );
      }
      return;
    }

    if (canUseWeekReconHub && (page === 'fuel-reconciliation' || page === 'toll-tags')) {
      const hubTab: WeekReconciliationHubTab =
        page === 'fuel-reconciliation' ? 'fuel' : 'tolls';
      setWeekReconHubTabHint(hubTab);
      if (periodHint?.startYmd) {
        setWeekReconWeekHint(periodHint.startYmd);
      }
      clearDriverDetail();
      setCurrentPage('week-reconciliation');
      if (typeof window !== 'undefined') {
        const qs = new URLSearchParams();
        if (periodHint?.startYmd) qs.set('week', periodHint.startYmd);
        if (opts && 'step' in opts && opts.step) qs.set('step', String(opts.step));
        const base = pathForPageId(page);
        const nextPath = qs.toString() ? `${base}?${qs.toString()}` : base;
        if (`${window.location.pathname}${window.location.search}` !== nextPath) {
          window.history.pushState({ page: 'week-reconciliation', hubTab }, '', nextPath);
        }
      }
      return;
    }

    if (page === 'driver-settlements' || page === 'driver-payouts') {
      setSettlementsHubTabHint('cash');
    } else if (page !== 'close-week' && page !== 'restatement-queue') {
      setSettlementsHubTabHint(null);
    }

    if (page === 'week-reconciliation') {
      setWeekReconHubTabHint((prev) => prev || (canView('fuel-reconciliation') ? 'fuel' : 'tolls'));
    } else if (page !== 'fuel-reconciliation' && page !== 'toll-tags') {
      setWeekReconHubTabHint(null);
    }

    // Nav away from drivers OR click Drivers → always list (drop detail deep link)
    clearDriverDetail();

    setCurrentPage(page);
    if (typeof window !== 'undefined') {
      const base = pathForPageId(page);
      const qs = new URLSearchParams();
      if (page === 'expense-hub' && periodHint) {
        qs.set('from', periodHint.startYmd);
        qs.set('to', periodHint.endYmd);
      }
      const nextPath = qs.toString() ? `${base}?${qs.toString()}` : base;
      if (`${window.location.pathname}${window.location.search}` !== nextPath) {
        window.history.pushState({ page }, '', nextPath);
      }
      // Already in Rentals with something open: the menu goes back to its first page.
      if (page === 'rentals') window.dispatchEvent(new Event('roam:rentals-moved'));
      // Already on Settings inside a tab: go back to its start (phone list / General), not stay put.
      if (page === 'settings') {
        window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_TAB_EVENT, { detail: 'home' }));
      }
    }
  };

  /** Vehicle page → Expense Hub Recurring expenses for hub-managed vehicles */
  const openExpenseHubForVehicle = (vehicleId: string) => {
    setExpenseHubVehicleId(vehicleId);
    setExpenseHubSubview('recurring');
    setFinancePeriodHint(null);
    setCurrentPage('expense-hub');
  };

  // Sync browser back/forward with in-app page state (+ driver detail deep links)
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      // Map fullscreen sentinel — FleetMap owns close; do not thrash page state
      const overlay = (event.state as { overlay?: string } | null)?.overlay;
      if (overlay === 'map-fullscreen') return;

      const pathname = window.location.pathname;
      const page = resolvePageFromPathname(pathname);
      setCurrentPage(page);
      if (page === 'drivers') {
        const parsed = parseDriversPath(pathname);
        setDriverIdForDetail(parsed.driverId ?? null);
        setDriverDetailTab(parsed.tab);
      } else {
        setDriverIdForDetail(null);
        setDriverDetailTab(undefined);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // A company that only rents cars out has no driver weeks: an old bookmark opens the Dashboard.
  useEffect(() => {
    if (!rentalOnly || !DRIVER_WEEK_PAGE_IDS.includes(currentPage)) return;
    setCurrentPage('dashboard');
    window.history.replaceState({ page: 'dashboard' }, '', '/');
  }, [currentPage, rentalOnly]);

  // Trip Logs was removed — rewrite old /trips bookmarks to Trip Analytics.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/trips' || path.startsWith('/trips/')) {
      window.history.replaceState({ page: 'trip-analytics' }, '', '/trip-analytics');
      setCurrentPage('trip-analytics');
    }
  }, [currentPage]);

  // Couriers moved under Drivers — rewrite legacy /couriers bookmarks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/couriers' || path.startsWith('/couriers/')) {
      const next = '/drivers?workforce=couriers';
      window.history.replaceState({ page: 'drivers' }, '', next);
      setCurrentPage('drivers');
    }
  }, [currentPage]);

  // Old Tier Config / legacy bookmarks → Earnings Policy Configuration
  useEffect(() => {
    if (currentPage === 'tier-config' || currentPage === 'tier-config-legacy') {
      setCurrentPage('earnings-policy');
    }
  }, [currentPage]);

  // Retired Fuel Overview → Fuel Analytics
  useEffect(() => {
    if (currentPage === 'fuel-overview' || currentPage === 'fuel-management') {
      setCurrentPage('fuel-analytics');
    }
  }, [currentPage]);

  // Station catalogue stays Dominion-only — block stale fleet bookmarks / deep links
  useEffect(() => {
    if (currentPage === 'fuel-stations') {
      setCurrentPage('fuel-analytics');
    }
  }, [currentPage]);

  // Legacy page id if somehow set without handleNavigate
  useEffect(() => {
    if (currentPage === 'transactions') {
      setBusinessFinanceTab('workbench');
      setCurrentPage('business-finance');
    }
  }, [currentPage]);

  // Legacy Accounting bookmark → Expense Hub Recurring expenses
  useEffect(() => {
    if (currentPage === 'expense-accounting') {
      setExpenseHubSubview('recurring');
      setCurrentPage('expense-hub');
    }
  }, [currentPage]);

  // /close-week and /restatement-queue bookmarks → Driver Settlements hub tabs
  useEffect(() => {
    if (notInPlan(currentPage)) return;
    if (currentPage === 'close-week' && canUseWeekReconHub) {
      setWeekReconStepHint('close');
      if (closeWeekKeyHint) setWeekReconWeekHint(closeWeekKeyHint);
      setCurrentPage('week-reconciliation');
      if (typeof window !== 'undefined') {
        const qs = new URLSearchParams();
        qs.set('line', 'rideshare');
        qs.set('step', 'close');
        if (closeWeekKeyHint) qs.set('week', closeWeekKeyHint);
        window.history.replaceState(
          { page: 'week-reconciliation', step: 'close' },
          '',
          `/week-reconciliation?${qs.toString()}`,
        );
      }
      return;
    }
    if (!canUseSettlementsHub) return;
    if (currentPage === 'close-week') {
      setSettlementsHubTabHint((prev) => prev || 'close-week');
      setCurrentPage('driver-settlements');
    } else if (currentPage === 'restatement-queue') {
      setSettlementsHubTabHint((prev) => prev || 'restatements');
      setCurrentPage('driver-settlements');
    }
  }, [currentPage, canUseSettlementsHub, canUseWeekReconHub, closeWeekKeyHint, notInPlan]);

  // recon_v2 off: a /week-reconciliation bookmark opens the old close path instead.
  useEffect(() => {
    if (reconV2 !== false || currentPage !== 'week-reconciliation' || notInPlan(currentPage)) return;
    const page = canUseSettlementsHub ? 'driver-settlements' : 'close-week';
    if (canUseSettlementsHub) setSettlementsHubTabHint('close-week');
    setCurrentPage(page);
    if (typeof window !== 'undefined') window.history.replaceState({ page }, '', `/${page}`);
  }, [reconV2, currentPage, canUseSettlementsHub, notInPlan]);

  // /fuel-reconciliation and /toll-tags bookmarks → Week Reconciliation hub tabs
  useEffect(() => {
    if (!canUseWeekReconHub || notInPlan(currentPage)) return;
    if (currentPage === 'fuel-reconciliation') {
      setWeekReconHubTabHint((prev) => prev || 'fuel');
      setCurrentPage('week-reconciliation');
    } else if (currentPage === 'toll-tags') {
      setWeekReconHubTabHint((prev) => prev || 'tolls');
      setCurrentPage('week-reconciliation');
    }
  }, [currentPage, canUseWeekReconHub, notInPlan]);

  // ── Maintenance Mode Check ────────────────────────────────────────────
  // Check if the platform is in maintenance mode.
  // Platform-tier users see a warning banner; everyone else sees MaintenancePage.
  const [maintenanceStatus, setMaintenanceStatus] = useState<{
    active: boolean;
    message: string;
    platformName: string;
    checked: boolean;
  }>({ active: false, message: '', platformName: 'Roam Fleet', checked: false });

  useEffect(() => {
    fetch(`${API_ENDPOINTS.fleetCore}/platform-status`, { headers: withProductLineHeaders() })
      .then(res => res.json())
      .then(data => {
        setMaintenanceStatus({
          active: data.maintenanceMode || false,
          message: data.maintenanceMessage || '',
          platformName: data.platformName || 'Roam Fleet',
          checked: true,
        });
      })
      .catch(() => {
        // Fail-open: if we can't reach the status endpoint, allow access
        setMaintenanceStatus(prev => ({ ...prev, checked: true }));
      });
  }, []);

  // OAuth Callback Handler
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    // Check if we are in a popup
    if (code && window.opener) {
        // Send code to main window
        window.opener.postMessage({ type: 'uber-auth-code', code }, '*');
        window.close();
        return; 
    }
  }, []);

  // Show a blank loading screen if we are authenticating in a popup
  const params = new URLSearchParams(window.location.search);
  const authCode = params.get('code');
  const authError = params.get('error');

  if (window.opener && (authCode || authError)) {
      if (authError) {
          return (
              <div className="flex flex-col items-center justify-center h-screen bg-slate-50 text-slate-900 p-8 text-center">
                  <div className="bg-red-100 text-red-600 p-4 rounded-full mb-4">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>
                  </div>
                  <h2 className="text-xl font-bold mb-2">Connection Failed</h2>
                  <p className="text-slate-600 mb-6 max-w-sm mx-auto">
                      Uber returned an error: <br/>
                      <code className="bg-slate-200 px-2 py-1 rounded text-sm mt-2 inline-block">{authError}</code>
                  </p>
                  <button 
                      onClick={() => window.close()}
                      className="bg-slate-900 text-white px-6 py-2 rounded-lg font-medium hover:bg-slate-800 transition-colors"
                  >
                      Close Window
                  </button>
              </div>
          );
      }
      return <div className="flex items-center justify-center h-screen bg-slate-50 text-slate-500">Authenticating with Uber...</div>;
  }

  // ---------------------------------------------------------------------------
  // Rendering Branches
  // ---------------------------------------------------------------------------

  if (loading) {
      return <FleetSigningIn />;
  }

  if (user && isPassengerOnlyMetadataRole(user.user_metadata?.role as string | undefined)) {
    return <PassengerFleetSurfaceGate user={user} onSignOut={signOut} />;
  }

  const signupPath =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/signup' || window.location.pathname.startsWith('/signup/'));
  const fromRoamdriver =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('from') === 'roamdriver';

  // In a fleet already, without office access: a driver, or staff who were paused. Never asked to start one.
  const inFleetAs =
    needsProvision && teamAccess && !teamAccess.portal && !teamAccess.pendingInvite
      ? teamAccess.suspended
        ? 'paused'
        : teamAccess.organizationId && teamAccess.organizationId !== user?.id
          ? 'driver'
          : null
      : null;

  if (signupPath) {
    if (!user) {
      return <FleetOwnerSignupPage fromRoamdriver={fromRoamdriver} />;
    }
    if (inFleetAs) return <AlreadyInFleet as={inFleetAs} />;
    if (needsProvision) {
      return <FleetOwnerSignupComplete fromRoamdriver={fromRoamdriver} />;
    }
    if ((teamAccess?.portal || isFleetPortalUser(user)) && !needsProvision) {
      window.location.replace('/');
      return (
        <FleetSigningIn />
      );
    }
  }

  if (loading) {
    return (
      <FleetSigningIn />
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (teamAccess?.pendingInvite && !teamAccess.portal) {
    return (
      <StaffInvitePage
        invite={teamAccess.pendingInvite}
        user={user}
        onAccepted={() => void refreshSession()}
        onSignOut={signOut}
      />
    );
  }

  if (!IS_ENTERPRISE_PRODUCT && inFleetAs) return <AlreadyInFleet as={inFleetAs} />;

  // Signed in, but no company yet: the phone app comes back here from Google, not to /signup.
  // Only once the server said so (teamAccess); a check that failed must never ask staff to start a fleet.
  if (!IS_ENTERPRISE_PRODUCT && needsProvision && teamAccess && !teamAccess.portal) {
    return <FleetOwnerSignupComplete fromRoamdriver={fromRoamdriver} />;
  }

  // Main Fleet Portal — Authentication Gate
  if (!teamAccess?.portal && !isFleetPortalUser(user)) {
    if (
      typeof window !== 'undefined' &&
      requiresSessionGate(window.location.pathname) &&
      window.location.pathname !== '/'
    ) {
      window.history.replaceState(null, '', '/');
    }
    return <LoginPage />;
  }

  if (needsProvision) {
    return <FleetOwnerSignupComplete fromRoamdriver={fromRoamdriver} />;
  }

  const ownerProductLine =
    teamAccess?.productLine === 'fleet' || teamAccess?.productLine === 'enterprise'
      ? teamAccess.productLine
      : inferClientProductLine(
          user.user_metadata as Record<string, unknown>,
          user.app_metadata as Record<string, unknown>,
        );
  if (ownerProductLine !== PRODUCT_LINE) {
    return (
      <WrongProductLineGate
        expectedProductLine={ownerProductLine}
        email={user.email}
        onSignOut={signOut}
      />
    );
  }

  // Maintenance Mode Gate — block non-platform users when maintenance is active
  const isPlatformUser = role === 'superadmin' || ['platform_owner', 'platform_support', 'platform_analyst'].includes(resolvedRole || '');
  if (maintenanceStatus.checked && maintenanceStatus.active && !isPlatformUser) {
    return (
      <PlatformMaintenanceSplash
        message={maintenanceStatus.message}
        platformName={maintenanceStatus.platformName}
      />
    );
  }

  // Phase 4: Pending approval gate — block fleet managers with pending_approval status
  const accountStatus = (user as any)?.user_metadata?.accountStatus;
  if (role === 'admin' && accountStatus === 'pending_approval') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 max-w-md w-full text-center shadow-lg">
          <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-500/15 flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-amber-600 dark:text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Account Pending Approval</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
            Your account has been created but is awaiting approval from a platform administrator. You'll be able to access your fleet dashboard once approved.
          </p>
          <button
            onClick={signOut}
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium rounded-lg hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Fleet Manager View (Default)
  return (
    <AppLayout currentPage={currentPage} onNavigate={handleNavigate} onLogout={signOut}>
      {teamAccess?.pendingTransfer && (
        <PhoneAlertSheet id="ownership" title="Become the owner?" body={`From ${teamAccess.pendingTransfer.fromName}`} tone="info" actionLabel="Answer">
        <div className="mb-4 flex flex-col gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 sm:flex-row sm:items-center sm:justify-between">
          <p>
            {teamAccess.pendingTransfer.fromName} wants you to become the owner of {teamAccess.pendingTransfer.organizationName}.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md bg-indigo-700 px-3 py-2 text-sm font-medium text-white"
              onClick={() => {
                void api.acceptOwnershipTransfer(teamAccess.pendingTransfer!.id)
                  .then(() => {
                    toast.success('You are now the owner.');
                    void refreshSession();
                  })
                  .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not accept'));
              }}
            >
              Accept
            </button>
            <button
              type="button"
              className="rounded-md border px-3 py-2 text-sm"
              onClick={() => {
                void api.cancelOwnershipTransfer(teamAccess.pendingTransfer!.id)
                  .then(() => {
                    toast.success('Transfer declined');
                    void refreshSession();
                  })
                  .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not decline'));
              }}
            >
              Decline
            </button>
          </div>
        </div>
        </PhoneAlertSheet>
      )}
      <ErrorBoundary
        key={currentPage}
        name={`MainContent:${currentPage}`}
        userId={user?.id}
        onRecoverNavigate={() => {
          setCurrentPage('dashboard');
          setDriverIdForDetail(null);
          setDriverDetailTab(undefined);
        }}
      >
        <PlanGate page={currentPage} onHome={() => handleNavigate('dashboard')}>
        {currentPage === 'dashboard' && rentalOnly && (
          <Suspense fallback={<PageSkeleton />}><RentalDashboard onNavigate={handleNavigate} /></Suspense>
        )}
        {currentPage === 'rentals' && (
          <PermissionGate permission="rentals.view" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}><RentalsPage onNavigate={handleNavigate} /></Suspense>
          </PermissionGate>
        )}
        {currentPage === 'dashboard' && !rentalOnly && (
          <Dashboard onSelectDriver={(driverId) => openDriverDetail(driverId)} onNavigate={handleNavigate} />
        )}
        {currentPage === 'imports' && (
          <PermissionGate permission="nav.imports" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <ImportsPage onNavigate={setCurrentPage} />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'drivers' && (
          <PermissionGate permission="nav.drivers" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <DriversPage
                initialDriverId={driverIdForDetail}
                initialTab={driverDetailTab}
                onDriverDeepLinkChange={(driverId, tab) => {
                  setDriverIdForDetail(driverId);
                  setDriverDetailTab(tab);
                }}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'driver-analytics' && (
          <PermissionGate permission="nav.drivers" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <DriverAnalytics
                onNavigate={setCurrentPage}
                onSelectDriver={(driverId) => {
                  openDriverDetail(driverId);
                }}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'vehicles' && (
          <PermissionGate permission="nav.vehicles" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <VehiclesPage
                onNavigateToExpenseHub={openExpenseHubForVehicle}
                onLogFuel={canView("fuel-logs") ? (vehicleId) => {
                  setFuelLogVehicleId(vehicleId);
                  setCurrentPage("fuel-logs");
                } : undefined}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'vehicle-analytics' && (
          <PermissionGate permission="nav.vehicle_analytics" onNavigate={setCurrentPage}>
            <VehicleAnalytics onNavigate={setCurrentPage} />
          </PermissionGate>
        )}
        {currentPage === 'maintenance-hub' && (
          <PermissionGate permission="nav.maintenance" onNavigate={setCurrentPage}>
            <FleetMaintenanceHub onNavigate={setCurrentPage} />
          </PermissionGate>
        )}
        {currentPage === 'inventory' && (
          <PermissionGate permission="inventory.view" onNavigate={setCurrentPage}>
            <InventoryPageGate />
          </PermissionGate>
        )}
        {currentPage === 'trip-analytics' && (
          <PermissionGate permission="nav.trips" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <TripAnalyticsPage onNavigate={setCurrentPage} />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'reports' && (
          <PermissionGate permission="nav.reports" onNavigate={setCurrentPage}>
            <ReportsPage onNavigate={setCurrentPage} />
          </PermissionGate>
        )}
        {currentPage === 'business-finance' && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <BusinessFinancePage
                key={`${businessFinanceTab}:${expenseHubVehicleId || ''}`}
                initialTab={businessFinanceTab}
                expensesInitialVehicleId={expenseHubVehicleId ?? undefined}
                onNavigate={(page, periodHint) => {
                  handleNavigate(page, periodHint);
                }}
                onOpenDriver={(driverId) => {
                  openDriverDetail(driverId);
                }}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'expense-hub' && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <ExpenseHubPage
                key={`${expenseHubVehicleId || 'expense-hub'}:${expenseHubSubview || 'default'}:${financePeriodHint?.startYmd || ''}`}
                initialVehicleId={expenseHubVehicleId ?? undefined}
                initialStart={financePeriodHint?.startYmd}
                initialEnd={financePeriodHint?.endYmd}
                initialSubview={
                  expenseHubSubview || (expenseHubVehicleId ? 'register' : 'overview')
                }
                onNavigate={(page, periodHint) => {
                  handleNavigate(page, periodHint);
                }}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'transaction-list' && (
          <PermissionGate permission="nav.transaction_list" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <TransactionsPage
                onNavigate={(page) => handleNavigate(page)}
                onBackToBusinessFinance={() => handleNavigate('business-finance')}
                onOpenTollRecon={({ startYmd, endYmd }) =>
                  handleNavigate('toll-tags', { startYmd, endYmd })
                }
                onOpenWeekRecon={(weekKey) => handleNavigate('week-reconciliation', { weekKey, line: 'rideshare' })}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'toll-health' && canUseWeekReconHub && (
          <PermissionGate permission="nav.toll_reconciliation" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <TollHealthPage onNavigate={(page, opts) => handleNavigate(page, opts)} />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'week-reconciliation' && canUseWeekReconHub && (
          <Suspense fallback={<PageSkeleton />}>
            <WeekReconciliationPage
              onBackToBusinessFinance={() => handleNavigate('business-finance')}
              onNavigate={(page, opts) => handleNavigate(page, opts)}
              initialHubTab={weekReconHubTabHint}
              initialWeekStart={weekReconWeekHint}
              initialStep={weekReconStepHint}
              initialLine={weekReconLineHint}
              tollFocus={tollReconFocus}
              onHintsConsumed={() => {
                setWeekReconHubTabHint(null);
                setWeekReconWeekHint(null);
                setWeekReconStepHint(null);
                setWeekReconLineHint(null);
              }}
              onViewDriverLedger={(driverId) => {
                openDriverDetail(driverId);
              }}
            />
          </Suspense>
        )}
        {currentPage === 'tag-inventory' && (
          <PermissionGate permission="nav.toll_tag_inventory" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <TagInventory onNavigate={handleNavigate} />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'earnings' && (
          <PermissionGate permission="nav.tier_config" onNavigate={setCurrentPage}>
            <EarningsPage onNavigate={handleNavigate} />
          </PermissionGate>
        )}
        {currentPage === 'wallet' && (
          <PermissionGate permission="nav.tier_config" onNavigate={setCurrentPage}>
            <WalletPage
              onNavigate={handleNavigate}
              onOpenDriver={(id) => openDriverDetail(id, 'wallet')}
            />
          </PermissionGate>
        )}
        {currentPage === 'owed-to-drivers' && (
          <PermissionGate permission="nav.tier_config" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <OwedToDriversPage onNavigate={handleNavigate} />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'earnings-policy' && (
          <PermissionGate permission="nav.tier_config" onNavigate={setCurrentPage}>
            <EarningsPolicyConfiguration onNavigate={handleNavigate} />
          </PermissionGate>
        )}
        {currentPage === 'fleet-statements' && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <StatementsPage onNavigate={(page) => handleNavigate(page)} />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'fleet-financials' && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <BankCardsPage
                initialWeekFrom={financePeriodHint?.startYmd}
                initialWeekTo={financePeriodHint?.endYmd}
                onBackToBusinessFinance={() => handleNavigate('business-finance')}
                onPeriodHintConsumed={() => setFinancePeriodHint(null)}
                onNavigate={(page, opts) => handleNavigate(page, opts)}
              />
            </Suspense>
          </PermissionGate>
        )}
        {(currentPage === 'driver-settlements' || currentPage === 'driver-payouts') && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <DriverSettlementsPage
                onBackToBusinessFinance={() => handleNavigate('business-finance')}
                onOpenDriver={(driverId) => {
                  openDriverDetail(driverId);
                }}
                onNavigate={(page, opts) => handleNavigate(page, opts)}
                initialHubTab={settlementsHubTabHint}
                initialWeekKey={closeWeekKeyHint}
                initialCashWeekFrom={financePeriodHint?.startYmd}
                initialCashWeekTo={financePeriodHint?.endYmd}
                initialCashDriverId={financePeriodHint?.driverId}
                onSettlementsHintsConsumed={() => {
                  setSettlementsHubTabHint(null);
                  setCloseWeekKeyHint(null);
                  setFinancePeriodHint(null);
                }}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'close-week' && !canUseSettlementsHub && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <CloseWeekPage
                initialWeekKey={closeWeekKeyHint || undefined}
                onNavigate={(page, opts) => handleNavigate(page, opts)}
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'restatement-queue' && !canUseSettlementsHub && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <RestatementQueuePage
                onNavigate={(page, opts) =>
                  handleNavigate(page, opts?.weekKey ? { weekKey: opts.weekKey } : undefined)
                }
              />
            </Suspense>
          </PermissionGate>
        )}
        {currentPage === 'indrive-wallet' && (
          <PermissionGate permission="nav.financial_analytics" onNavigate={setCurrentPage}>
            <IndriveWalletCenterPage
              onNavigate={(page) => handleNavigate(page)}
              initialDateFrom={financePeriodHint?.startYmd}
              initialDateTo={financePeriodHint?.endYmd}
              onBackToBusinessFinance={() => handleNavigate('business-finance')}
              onPeriodHintConsumed={() => setFinancePeriodHint(null)}
            />
          </PermissionGate>
        )}
        
        {currentPage === 'fuel-analytics' && (
          <PermissionGate permission="nav.fuel_reports" onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <FuelAnalytics onNavigate={setCurrentPage} />
            </Suspense>
          </PermissionGate>
        )}

        {['fuel-cards', 'fuel-logs', 'fuel-integrity', 'fuel-flags', 'fuel-configuration', 'fuel-reimbursements'].includes(currentPage) && (
          <PermissionGate permission={PAGE_PERMISSION_MAP[currentPage] || 'nav.fuel_overview'} onNavigate={setCurrentPage}>
            <Suspense fallback={<PageSkeleton />}>
              <FuelManagement 
                  logFuelForVehicleId={fuelLogVehicleId}
                  onLogFuelOpened={clearFuelLogVehicle}
                  defaultTab={
                      currentPage === 'fuel-reimbursements' ? 'reimbursements' :
                      currentPage === 'fuel-cards' ? 'cards' :
                      currentPage === 'fuel-logs' ? 'logs' :
                      currentPage === 'fuel-integrity' || currentPage === 'fuel-flags' ? 'integrity' :
                      currentPage === 'fuel-configuration' ? 'configuration' :
                      'logs'
                  }
                  onTabChange={(t) => {
                      // Legacy flags tab id → canonical integrity page
                      const pageTab = t === 'flags' ? 'integrity' : t;
                      setCurrentPage(`fuel-${pageTab}`);
                      setDriverIdForDetail(null);
                      setDriverDetailTab(undefined);
                  }}
                  onViewDriverLedger={(driverId) => {
                      openDriverDetail(driverId);
                  }}
              />
            </Suspense>
          </PermissionGate>
        )}

        {currentPage === 'user-management' && (
          <PermissionGate permission="nav.user_management" onNavigate={setCurrentPage}>
            <UserManagementPage />
          </PermissionGate>
        )}
        {currentPage === 'settings' && (
          <PermissionGate permission="nav.settings" onNavigate={setCurrentPage}>
            <SettingsPage />
          </PermissionGate>
        )}
        {currentPage === 'courier-analytics' && (
          <PermissionGate permission="nav.courier_analytics" onNavigate={setCurrentPage}>
            <CourierAnalyticsPage />
          </PermissionGate>
        )}
        {currentPage === 'deliveries' && (
          <PermissionGate permission="nav.deliveries" onNavigate={setCurrentPage}>
            <DeliveriesPage />
          </PermissionGate>
        )}
        {currentPage === 'delivery-analytics' && (
          <PermissionGate permission="nav.delivery_analytics" onNavigate={setCurrentPage}>
            <DeliveryAnalyticsPage />
          </PermissionGate>
        )}
        {currentPage === 'courier-settlements' && (
          <PermissionGate permission="nav.courier_settlements" onNavigate={setCurrentPage}>
            <CourierSettlementsPage />
          </PermissionGate>
        )}
        {currentPage === 'supply-health' && (
          <PermissionGate permission="nav.supply_health" onNavigate={setCurrentPage}>
            <SupplyHealthPage />
          </PermissionGate>
        )}
        </PlanGate>
      </ErrorBoundary>
    </AppLayout>
  );
}

/** Read once: the page takes the sign-in out of the address as soon as it has it. */
const openedInvite = inviteLinkSession() !== null;

export default function App() {
  const isAdmin =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');

  // Fleet owners and staff get the Roam Fleet look for "Choose a new password";
  // Fleet Admin (/admin) keeps the shared page.
  // An office invite opens the same page: they choose a password, then see the invite.
  if (!isAdmin && typeof window !== 'undefined' && (openedInvite || isPasswordRecoveryUrl())) {
    return (
      <PwaProvider>
        <div data-test-copy><TestCopyBar /></div>
        <FleetPasswordRecoveryPage
          signInHref="/"
          productName={IS_ENTERPRISE_PRODUCT ? 'Roam Enterprise' : 'Roam Fleet'}
        />
      </PwaProvider>
    );
  }

  return (
    <PwaProvider>
      {isAdmin ? <TestCopyBar /> : <div data-test-copy><TestCopyBar /></div>}
      <AuthRecoveryGate
        title="Reset password"
        subtitle={isAdmin ? 'Roam Fleet Admin' : IS_ENTERPRISE_PRODUCT ? 'Roam Enterprise' : 'Roam Fleet'}
        signInHref={isAdmin ? '/admin' : '/'}
      >
        {isAdmin ? (
          <QueryClientProvider client={queryClient}>
            <AdminConfirmProvider>
              <FleetProductAdminPortal />
            </AdminConfirmProvider>
          </QueryClientProvider>
        ) : (
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <PlatformSessionFromAuth>
                <OfflineProvider>
                  <BusinessConfigProvider>
                    <PlatformConfigProvider>
                      <FeatureFlagProvider>
                        <PlanProvider>
                          <ServiceLineScopeProvider>
                            <AppContent />
                            <NoticeHost />
                          </ServiceLineScopeProvider>
                        </PlanProvider>
                      </FeatureFlagProvider>
                    </PlatformConfigProvider>
                  </BusinessConfigProvider>
                </OfflineProvider>
              </PlatformSessionFromAuth>
            </AuthProvider>
          </QueryClientProvider>
        )}
      </AuthRecoveryGate>
    </PwaProvider>
  );
}
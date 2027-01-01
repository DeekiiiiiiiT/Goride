import React, { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { AdminLayout } from './AdminLayout';
import { repairCatalogAddress } from './parts-database/partsCatalogUrl';
import { canPublishMaps } from './world-maps/mapPermissions';
import { mapAddress, repairMapAddress } from './world-maps/mapAddress';

import { leave } from './routes/leave';
const lazyNamed = (loader: () => Promise<Record<string, unknown>>, name: string) =>
  lazy(() => loader().then((mod) => ({ default: mod[name] as React.ComponentType<any> })));

const AdminDashboard = lazyNamed(() => import('./AdminDashboard'), 'AdminDashboard');
const RoutesSection = lazyNamed(() => import('./routes/RoutesSection'), 'RoutesSection');
const CountriesPage = lazyNamed(() => import('./countries/CountriesPage'), 'CountriesPage');
const PlatformTeam = lazyNamed(() => import('./PlatformTeam'), 'PlatformTeam');
const ActivityLog = lazyNamed(() => import('./ActivityLog'), 'ActivityLog');
const TollDatabaseView = lazyNamed(() => import('../toll/TollDatabaseView'), 'TollDatabaseView');
const TollInfoPage = lazyNamed(() => import('../toll/TollInfoPage'), 'TollInfoPage');
const GlobalPlatformSettingsPage = lazyNamed(() => import('@roam/admin-core/settings'), 'GlobalPlatformSettingsPage');
const ApiCommandCenter = lazyNamed(() => import('./api-center/ApiCommandCenter'), 'ApiCommandCenter');
const VehicleCatalogManager = lazyNamed(() => import('./vehicle-catalog/VehicleCatalogManager'), 'VehicleCatalogManager');
const PendingVehicleCatalogManager = lazyNamed(() => import('./vehicle-catalog/PendingVehicleCatalogManager'), 'PendingVehicleCatalogManager');
const VehiclePicturesPage = lazyNamed(() => import('./vehicle-catalog/vehicle-pictures/VehiclePicturesPage'), 'VehiclePicturesPage');
const PartPicturesPage = lazyNamed(() => import('./part-pictures/PartPicturesPage'), 'PartPicturesPage');
const MaintenanceMasterPage = lazyNamed(() => import('./maintenance-master/MaintenanceMasterPage'), 'MaintenanceMasterPage');
const PartsDatabasePage = lazyNamed(() => import('./parts-database/PartsDatabasePage'), 'PartsDatabasePage');
const VehiclesHomePage = lazyNamed(() => import('./parts-database/VehiclesHomePage'), 'VehiclesHomePage');
const QualityPage = lazyNamed(() => import('./data-quality/QualityPage'), 'QualityPage');
const LogosPage = lazyNamed(() => import('./logos/LogosPage'), 'LogosPage');
const PlatformsPage = lazyNamed(() => import('./platforms/PlatformsPage'), 'PlatformsPage');
const WorldMapsPage = lazyNamed(() => import('./world-maps/WorldMapsPage'), 'WorldMapsPage');
const ExpenseCategoriesManager = lazyNamed(() => import('./accounting/ExpenseCategoriesManager'), 'ExpenseCategoriesManager');
const GctEnginePage = lazyNamed(() => import('./gct/GctEnginePage'), 'GctEnginePage');
const GctRatesPage = lazyNamed(() => import('./gct/GctRatesPage'), 'GctRatesPage');
const GctEntitiesPage = lazyNamed(() => import('./gct/GctEntitiesPage'), 'GctEntitiesPage');
const GctLedgerPage = lazyNamed(() => import('./gct/GctLedgerPage'), 'GctLedgerPage');
const GctRemittancePage = lazyNamed(() => import('./gct/GctRemittancePage'), 'GctRemittancePage');
const GctKnowledgeBasePage = lazyNamed(() => import('./gct/GctKnowledgeBasePage'), 'GctKnowledgeBasePage');
import { ErrorBoundary } from '@roam/roam-shared';
const StationsPage = lazyNamed(() => import('./station-database/StationsPage'), 'StationsPage');
const PlacesPage = lazyNamed(() => import('./places/PlacesPage'), 'PlacesPage');
const JaaListPage = lazyNamed(() => import('./jaa-list/JaaListPage'), 'JaaListPage');
const StationChecksPage = lazyNamed(() => import('./station-checks/StationChecksPage'), 'StationChecksPage');
const StationAnalyticsPage = lazyNamed(() => import('./station-analytics/StationAnalyticsPage'), 'StationAnalyticsPage');
import { API_ENDPOINTS } from '../../services/apiConfig';
import { useAuth } from '../auth/AuthContext';
import { StaffMfaStep } from '../auth/StaffMfaStep';
import { supabase } from '../../utils/supabase/client';
import { LEGACY_PAGE_REDIRECTS, MOVED_PAGES, pageAllowedForRole, settingsTabFromPageId } from './adminNavConfig';
const GlobalIdentitySearch = lazyNamed(() => import('./platform/GlobalIdentitySearch'), 'GlobalIdentitySearch');
const MatchingBrainPage = lazyNamed(() => import('./matching-brain/MatchingBrainPage'), 'MatchingBrainPage');
const FuelBrainPage = lazyNamed(() => import('./fuel-brain/FuelBrainPage'), 'FuelBrainPage');
const RefineriesPage = lazyNamed(() => import('./refineries/RefineriesPage'), 'RefineriesPage');
const PricesPage = lazyNamed(() => import('./fuel-prices/PricesPage'), 'PricesPage');
const GasCardProgramsPage = lazyNamed(() => import('./gas-cards/GasCardProgramsPage'), 'GasCardProgramsPage');
const TollBrainPage = lazyNamed(() => import('./toll-brain/TollBrainPage'), 'TollBrainPage');
import { applyPortalTheme } from '../../hooks/usePortalTheme';
import { vault } from '../vault/vaultControl';
import { HomeLoading } from './home/HomeStates';
import { api } from '../../services/api';
import { DominionLoading, DominionMoved, DominionNoAccess } from './DominionStates';
import { DominionMasterList } from './DominionMasterList';
import { dominionCan } from '@roam/auth-client/dominionPermissions';
import { PlacesFrame, isPlacesPage } from './places-home/PlacesFrame';
// Keep the shared master-list shell in the admin import graph for reachability.
void DominionMasterList;
const AppsDirectory = lazyNamed(() => import('./AppsDirectory'), 'AppsDirectory');
const ChangeRequestInbox = lazyNamed(() => import('./ChangeRequestInbox'), 'ChangeRequestInbox');
const FuelHomePage = lazyNamed(() => import('./fuel-home/FuelHomePage'), 'FuelHomePage');
const PlacesHomePage = lazyNamed(() => import('./places-home/PlacesHomePage'), 'PlacesHomePage');
const PlatformOpsHome = lazyNamed(() => import('./PlatformOpsHome'), 'PlatformOpsHome');
const TaxVendorsHome = lazyNamed(() => import('./DominionHomes'), 'TaxVendorsHome');
const TollsHome = lazyNamed(() => import('./DominionHomes'), 'TollsHome');
const TollSettingsPage = lazy(() =>
  import('../../pages/TollSettingsPage').then((m) => ({ default: m.TollSettingsPage })),
);

function normalizePortalPage(page: string): string {
  // Old Resolution Queue bookmarks (Station database ?tab=resolution-queue) open Station checks.
  if (page === "fuel-stations" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "resolution-queue") {
    return "fuel-station-checks";
  }
  return LEGACY_PAGE_REDIRECTS[page] ?? page;
}

/** Re-read `window.location.search` when the portal page or history changes (activity-log deep links). */
function usePortalQueryParams(syncKey: string) {
  const [search, setSearch] = useState(() => (typeof window !== 'undefined' ? window.location.search : ''));
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const sync = () => setSearch(window.location.search);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useEffect(() => {
    if (typeof window !== 'undefined') setSearch(window.location.search);
  }, [syncKey]);
  return useMemo(() => new URLSearchParams(search), [search]);
}

/**
 * AdminPortal — Dominion platform shell that routes purely via internal page IDs.
 */
export function AdminPortal() {
  const { session, user, role, signOut } = useAuth();
  const [mfaNeeded, setMfaNeeded] = useState(true);
  const [currentPageRaw, setCurrentPageRaw] = useState(() => {
    if (typeof window !== 'undefined') {
      repairCatalogAddress();
      repairMapAddress();
      const page = new URLSearchParams(window.location.search).get('page');
      if (page) return normalizePortalPage(page);
    }
    return normalizePortalPage('dashboard');
  });
  const writePageUrl = useCallback((page: string, params?: Record<string, string>) => {
    const allowed: Record<string, string[]> = {
      'fuel-analytics': ['grade', 'week', 'pcode', 'brand'],
      'fuel-prices': ['refinery', 'week', 'range', 'year'],
      'fuel-stations': ['q', 'status', 'pcode', 'brand', 'pin', 'source', 'issue', 'sort', 'dir', 'p', 'tab', 'queue', 'station', 'sheet'],
      'fuel-station-checks': ['why', 'sort', 'p', 'check'],
      'fuel-jaa': ['view', 'group', 'show', 'station', 'status', 'q', 'parish', 'company', 'match', 'sort', 'p', 'site', 'fuel', 'state'],
      'fuel-price-engine': ['tab', 'source', 'reason', 'grade', 'parish', 'q', 'p', 'report', 'conf', 'outdated'],
      // Nothing is kept: other pages use the same words (car, view, q) for other things, and the menu means "the list".
      'pending-motor-vehicles': [],
      'motor-vehicles': ['v', 'make', 'model', 'car', 'tab'],
      'activity-log': ['filter', 'conflict'],
      'part-pictures': ['savedPageId'],
      'maintenance-templates': ['tab', 'view', 'models', 'group', 'area', 'q', 'src', 'who', 'sure', 'status', 'car', 'part', 'show', 'use', 'schedule', 'wait', 'item', 'kind', 'days', 'find'],
    };
    const url = new URL(window.location.href);
    const keep = new Set(allowed[page] || []);
    const next = new URLSearchParams({ page, ...params });
    if (!params) for (const key of keep) {
      const value = url.searchParams.get(key);
      if (value) next.set(key, value);
    }
    window.history.pushState({ page }, '', `${url.pathname}?${next.toString()}`);
  }, []);

  /** Open a page. With params, the page opens on exactly those filters. */
  const setCurrentPage = useCallback((page: string, params?: Record<string, string>) => {
    const moved = mapAddress(page, params);
    const next = normalizePortalPage(moved?.page ?? page);
    setCurrentPageRaw(next);
    writePageUrl(next, moved?.params ?? params);
    // Already on Pending catalog with a car open: back to its list.
    if (next === 'pending-motor-vehicles') window.dispatchEvent(new PopStateEvent('popstate'));
  }, [writePageUrl]);

  /** The side menu and the search: asks first when something on the page isn't saved. */
  const navigate = useCallback((page: string, params?: Record<string, string>) => leave(() => setCurrentPage(page, params)), [setCurrentPage]);

  const currentPage = currentPageRaw;
  const portalQuery = usePortalQueryParams(currentPage);

  const accessToken = session?.access_token;

  useEffect(() => {
    if (!session) {
      setMfaNeeded(true);
      return;
    }
    let cancelled = false;
    void supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (cancelled) return;
      setMfaNeeded(data?.currentLevel !== 'aal2');
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  useEffect(() => {
    const onPop = () => {
      repairCatalogAddress();
      repairMapAddress();
      const page = new URLSearchParams(window.location.search).get('page') || 'dashboard';
      setCurrentPageRaw(normalizePortalPage(page));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    api.getPreferences()
      .then((prefs) => {
        if (prefs?.darkMode !== undefined) {
          applyPortalTheme(prefs.darkMode);
        }
      })
      .catch(() => {});
  }, []);

  // Both steps are done and Dominion is on screen: the vault opens over it.
  useEffect(() => {
    if (!mfaNeeded) vault.enter();
  }, [mfaNeeded]);

  if (mfaNeeded) {
    return (
      <StaffMfaStep
        onCancel={() => void signOut()}
        onVerified={() => setMfaNeeded(false)}
      />
    );
  }

  const moved = MOVED_PAGES[currentPage];
  if (moved) {
    return (
      <AdminLayout currentPage={currentPage} onNavigate={setCurrentPage}>
        <DominionMoved title={moved.title} appName={moved.appName} href={moved.href} />
      </AdminLayout>
    );
  }

  if (!pageAllowedForRole(role, currentPage)) {
    return (
      <AdminLayout currentPage={currentPage} onNavigate={setCurrentPage}>
        {role === 'platform_owner' ? (
          <div className="rounded-xl border border-[#e2e8f0] bg-white p-8">
            <h1 className="text-lg font-semibold text-[#0f172a]">This page is not in Dominion</h1>
            <p className="mt-2 text-sm text-[#64748b]">Customer lists live in each product’s own admin.</p>
          </div>
        ) : (
          <DominionNoAccess />
        )}
      </AdminLayout>
    );
  }

  return (
    <AdminLayout currentPage={currentPage} onNavigate={navigate}>
      <Suspense fallback={currentPage === 'dashboard' ? <HomeLoading /> : <DominionLoading />}>
      {currentPage === 'dashboard' && <AdminDashboard onNavigate={setCurrentPage} />}
      {currentPage === 'vehicles-home' && <VehiclesHomePage onNavigate={setCurrentPage} />}
      {isPlacesPage(currentPage) && (
        <PlacesFrame page={currentPage} onNavigate={setCurrentPage}>
          {currentPage === 'places-home' && <PlacesHomePage onNavigate={setCurrentPage} accessToken={accessToken || ''} canWrite={role === 'platform_owner'} />}
          {currentPage === 'places-register' && <PlacesPage mode="register" canWrite={role === 'platform_owner'} onNavigate={setCurrentPage} />}
          {currentPage === 'places-categories' && <PlacesPage mode="categories" canWrite={role === 'platform_owner'} />}
          {currentPage === 'places-review' && <PlacesPage mode="review" canWrite={dominionCan(role, 'stations.verify')} onNavigate={setCurrentPage} />}
          {currentPage === 'places-routes' && <RoutesSection role={role} />}
          {currentPage === 'places-countries' && <CountriesPage role={role} />}
          {currentPage.startsWith('world-') && accessToken && (
            <WorldMapsPage page={currentPage} accessToken={accessToken} canWrite={canPublishMaps(user)} />
          )}
        </PlacesFrame>
      )}
      {currentPage === 'logos' && <LogosPage canWrite={dominionCan(role, 'catalog.govern')} />}
      {currentPage === 'platforms' && <PlatformsPage />}
      {currentPage === 'fuel-home' && <FuelHomePage onNavigate={setCurrentPage} />}
      {currentPage === 'tolls-home' && <TollsHome onNavigate={setCurrentPage} />}
      {currentPage === 'tax-vendors-home' && <TaxVendorsHome onNavigate={setCurrentPage} />}
      {currentPage === 'apps-directory' && <AppsDirectory />}
      {currentPage === 'change-requests' && <ChangeRequestInbox onNavigate={setCurrentPage} />}
      {currentPage === 'platform-ops' && <PlatformOpsHome onNavigate={setCurrentPage} />}

      {currentPage === 'global-identity' && (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/40 overflow-hidden min-h-[560px] p-2">
          <GlobalIdentitySearch />
        </div>
      )}
      {currentPage === 'platform-team' && <PlatformTeam />}
      {currentPage === 'matching-brain' && <MatchingBrainPage onNavigate={setCurrentPage} />}
      {currentPage === 'fuel-jaa-cards' && <GasCardProgramsPage role={role} onNavigate={setCurrentPage} />}
      {currentPage === 'fuel-brain' && <FuelBrainPage onNavigate={setCurrentPage} />}
      {currentPage === 'fuel-prices' && <RefineriesPage onNavigate={setCurrentPage} />}
      {currentPage === 'fuel-price-engine' && <PricesPage role={role} onNavigate={setCurrentPage} />}
      {currentPage === 'activity-log' && (
        <ActivityLog
          conflictId={portalQuery.get('conflict')}
          topicFilter={portalQuery.get('filter')}
        />
      )}
      {currentPage === 'fuel-stations' && (
        <StationsPage role={role} onNavigate={setCurrentPage} />
      )}
      {currentPage === 'fuel-jaa' && <JaaListPage role={role} onNavigate={setCurrentPage} />}
      {currentPage === 'fuel-station-checks' && <StationChecksPage onNavigate={setCurrentPage} />}
      {currentPage === 'fuel-analytics' && <StationAnalyticsPage onNavigate={setCurrentPage} />}
      {currentPage === 'toll-brain' && <TollBrainPage onNavigate={setCurrentPage} />}
      {currentPage === 'toll-stations' && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden min-h-[600px] dark:bg-card">
          <TollDatabaseView />
        </div>
      )}
      {currentPage === 'toll-info' && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden min-h-[600px] dark:bg-card">
          <TollInfoPage />
        </div>
      )}
      {currentPage === 'toll-settings' && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden min-h-[600px] dark:bg-card p-4">
          <Suspense fallback={<div className="p-8 text-slate-500">Loading toll settings…</div>}>
            <TollSettingsPage onNavigate={setCurrentPage} />
          </Suspense>
        </div>
      )}
      {currentPage === 'motor-vehicles' && (
        <div className="min-h-[600px]">
          <VehicleCatalogManager />
        </div>
      )}
      {currentPage === 'pending-motor-vehicles' && <PendingVehicleCatalogManager />}
      {currentPage === 'vehicle-pictures' && (
        <Suspense fallback={<div className="p-8 text-slate-500">Loading car pictures…</div>}>
          <VehiclePicturesPage isOwner={role === 'platform_owner'} onWhichCar={() => setCurrentPage('pending-motor-vehicles')} onBack={() => setCurrentPage('vehicles-home')} />
        </Suspense>
      )}
      {currentPage === 'part-pictures' && (
        <Suspense fallback={<div className="p-8 text-slate-500">Loading part pictures…</div>}>
          <PartPicturesPage isOwner={role === 'platform_owner'} onBack={() => setCurrentPage('vehicles-home')} />
        </Suspense>
      )}
      {currentPage === 'maintenance-templates' && (
        <Suspense fallback={<div className="p-8 text-slate-500">Loading service schedules…</div>}>
          <MaintenanceMasterPage onNavigate={setCurrentPage} />
        </Suspense>
      )}
      {currentPage === 'parts-catalog' && <PartsDatabasePage />}
      {currentPage === 'catalog-quality' && <QualityPage />}
      {currentPage === 'gct-engine' && (
        <ErrorBoundary>
          <GctEnginePage />
        </ErrorBoundary>
      )}
      {currentPage === 'gct-rates' && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden min-h-[600px] dark:bg-card">
          <ErrorBoundary>
            <GctRatesPage />
          </ErrorBoundary>
        </div>
      )}
      {currentPage === 'gct-entities' && (
        <ErrorBoundary>
          <GctEntitiesPage />
        </ErrorBoundary>
      )}
      {currentPage === 'gct-ledger' && (
        <ErrorBoundary>
          <GctLedgerPage />
        </ErrorBoundary>
      )}
      {currentPage === 'gct-remittance' && (
        <ErrorBoundary>
          <GctRemittancePage />
        </ErrorBoundary>
      )}
      {currentPage === 'gct-knowledge' && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden h-[calc(100vh-7.5rem)] dark:bg-card">
          <ErrorBoundary>
            <GctKnowledgeBasePage />
          </ErrorBoundary>
        </div>
      )}
      {currentPage === 'expense-categories' && (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden min-h-[600px] dark:bg-card">
          <ErrorBoundary>
            <ExpenseCategoriesManager />
          </ErrorBoundary>
        </div>
      )}
      {currentPage.startsWith('global-settings-') && (
        <GlobalPlatformSettingsPage
          apiBaseUrl={API_ENDPOINTS.admin}
          accessToken={session?.access_token}
          userEmail={user?.email}
          userRole={role ?? ''}
          activeTab={settingsTabFromPageId(currentPage) ?? 'general'}
          onNavigate={setCurrentPage}
        />
      )}
      {(currentPage === 'api-center' || currentPage.startsWith('api-center-')) && (
        <ApiCommandCenter
          activeTab={currentPage === 'api-center' ? 'overview' : currentPage.replace('api-center-', '')}
          onNavigate={setCurrentPage}
        />
      )}
      </Suspense>
    </AdminLayout>
  );
}

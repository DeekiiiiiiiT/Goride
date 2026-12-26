/**
 * Roam Fleet Admin revamp — every page and tab lives in the URL, so Back and Refresh work.
 */
import { useCallback, useEffect, useState } from 'react';

export type CompanyTab = 'overview' | 'people' | 'cars' | 'activity';
export type GasCardsView = 'summary' | 'upload' | 'imports' | 'settings' | 'log' | 'fleets' | 'payments' | 'login' | 'fee' | 'updates' | GasTab;
/** The desktop page's tabs after Overview. A phone opens its own screen for each. */
export type GasTab = 'history' | 'by-hand' | 'setup';
const GAS_VIEWS: GasCardsView[] = ['summary', 'upload', 'imports', 'settings', 'log', 'fleets', 'payments', 'login', 'fee', 'updates', 'history', 'by-hand', 'setup'];

export type SettingsTab = 'general' | 'features' | 'sign-up' | 'security' | 'announcements' | 'app-version';

export type AdminRoute =
  | { page: 'overview' }
  | { page: 'companies' }
  | { page: 'company'; orgId: string; tab: CompanyTab }
  | { page: 'sign-ups'; filter?: 'waiting' | 'approved' | 'rejected' }
  | { page: 'people' }
  | { page: 'toll-platforms' }
  | { page: 'trackers' }
  | { page: 'gas-cards'; view?: GasCardsView }
  | { page: 'health' }
  | { page: 'storage' }
  | { page: 'audit-log' }
  | { page: 'staff' }
  | { page: 'settings'; tab: SettingsTab };

export type MenuPage = Exclude<AdminRoute['page'], 'company' | 'storage'>;

const COMPANY_TABS: CompanyTab[] = ['overview', 'people', 'cars', 'activity'];
const SETTINGS_TABS: SettingsTab[] = ['general', 'features', 'sign-up', 'security', 'announcements', 'app-version'];

export function parseAdminPath(pathname: string): AdminRoute {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  // parts[0] is "admin"
  const [, a, b, c] = parts.map((p) => decodeURIComponent(p));
  switch (a) {
    case undefined:
    case '':
      return { page: 'overview' };
    case 'companies':
      if (b) return { page: 'company', orgId: b, tab: COMPANY_TABS.includes(c as CompanyTab) ? (c as CompanyTab) : 'overview' };
      return { page: 'companies' };
    case 'sign-ups':
      return { page: 'sign-ups', filter: b === 'approved' || b === 'rejected' ? b : 'waiting' };
    case 'people':
      return { page: 'people' };
    case 'toll-platforms':
      return { page: 'toll-platforms' };
    case 'trackers':
      return { page: 'trackers' };
    case 'gas-cards':
      return GAS_VIEWS.includes(b as GasCardsView) ? { page: 'gas-cards', view: b as GasCardsView } : { page: 'gas-cards' };
    case 'health':
      return b === 'storage' ? { page: 'storage' } : { page: 'health' };
    case 'audit-log':
      return { page: 'audit-log' };
    case 'staff':
      return { page: 'staff' };
    case 'settings':
      return { page: 'settings', tab: SETTINGS_TABS.includes(b as SettingsTab) ? (b as SettingsTab) : 'general' };
    default:
      return { page: 'overview' };
  }
}

export function adminPath(route: AdminRoute): string {
  switch (route.page) {
    case 'overview':
      return '/admin';
    case 'companies':
      return '/admin/companies';
    case 'company':
      return `/admin/companies/${encodeURIComponent(route.orgId)}${route.tab === 'overview' ? '' : `/${route.tab}`}`;
    case 'sign-ups':
      return route.filter && route.filter !== 'waiting' ? `/admin/sign-ups/${route.filter}` : '/admin/sign-ups';
    case 'people':
      return '/admin/people';
    case 'toll-platforms':
      return '/admin/toll-platforms';
    case 'trackers':
      return '/admin/trackers';
    case 'gas-cards':
      return route.view ? `/admin/gas-cards/${route.view}` : '/admin/gas-cards';
    case 'health':
      return '/admin/health';
    case 'storage':
      return '/admin/health/storage';
    case 'audit-log':
      return '/admin/audit-log';
    case 'staff':
      return '/admin/staff';
    case 'settings':
      return route.tab === 'general' ? '/admin/settings' : `/admin/settings/${route.tab}`;
  }
}

/** Which menu item is lit for a route (the company page lights Companies, Storage lights Health). */
export function menuPageOf(route: AdminRoute): MenuPage {
  if (route.page === 'company') return 'companies';
  if (route.page === 'storage') return 'health';
  return route.page;
}

export function useAdminRoute(): [AdminRoute, (next: AdminRoute, opts?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState<AdminRoute>(() =>
    typeof window === 'undefined' ? { page: 'overview' } : parseAdminPath(window.location.pathname),
  );

  useEffect(() => {
    const onPop = () => setRoute(parseAdminPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((next: AdminRoute, opts?: { replace?: boolean }) => {
    const path = adminPath(next);
    if (`${window.location.pathname}${window.location.search}` !== path) {
      if (opts?.replace) window.history.replaceState(null, '', path);
      else window.history.pushState(null, '', path);
    }
    setRoute(next);
    window.scrollTo({ top: 0 });
  }, []);

  return [route, go];
}

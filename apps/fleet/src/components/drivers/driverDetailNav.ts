/**
 * Driver Detail address-bar helpers (B-09, B-11, B-27).
 */
import {
  isDriverDetailTab,
  parseDriversPath,
  resolvePageFromPathname,
} from '../../navigation/pageRegistry';

function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

/**
 * `/drivers/:id/:tab` whose tab can't be shown: unknown (B-27), or Activity while the
 * company has Activity switched off (B-11). Returns the driver id so the caller can
 * replace the URL with the Overview path; null when the URL is fine.
 */
export function invalidDriverTabInPath(
  pathname: string,
  opts: { activityOff: boolean },
): { driverId: string; badTab: string } | null {
  const normalized = normalizePath(pathname);
  if (!normalized.startsWith('/drivers/')) return null;
  const parts = normalized.slice('/drivers/'.length).split('/').filter(Boolean);
  if (!parts[0] || !parts[1]) return null;
  const driverId = decodeURIComponent(parts[0]);
  const tab = parts[1];
  if (!isDriverDetailTab(tab)) return { driverId, badTab: tab };
  if (tab === 'activity' && opts.activityOff) return { driverId, badTab: tab };
  return null;
}

type NavEntryLike = { url: string | null };
type NavigationLike = {
  entries: () => NavEntryLike[];
  currentEntry: { index: number } | null;
};

/**
 * How many steps back the Drivers list is, when the entries before this one are only
 * this driver's own tabs and then the list. Null when the list isn't directly behind.
 */
export function stepsBackToDriversList(
  entries: NavEntryLike[],
  currentIndex: number,
  driverId: string,
  origin: string,
): number | null {
  let i = currentIndex - 1;
  const pathOf = (e: NavEntryLike): string | null => {
    if (!e?.url) return null;
    try {
      const u = new URL(e.url);
      return u.origin === origin ? u.pathname : null;
    } catch {
      return null;
    }
  };
  while (i >= 0) {
    const p = pathOf(entries[i]);
    if (!p || resolvePageFromPathname(p) !== 'drivers') return null;
    const parsed = parseDriversPath(p);
    if (!parsed.driverId) return normalizePath(p) === '/drivers' ? currentIndex - i : null;
    if (parsed.driverId !== driverId) return null;
    i -= 1;
  }
  return null;
}

/**
 * B-09 "Back to Drivers": when the list is the page before, go back in history so the
 * browser Back button doesn't return to the driver. Otherwise replace this entry with
 * the list, so Back doesn't bounce to the driver either.
 */
export function backToDriversList(driverId: string, onBack: () => void): void {
  if (typeof window === 'undefined') {
    onBack();
    return;
  }
  const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
  if (nav && typeof nav.entries === 'function' && nav.currentEntry) {
    const steps = stepsBackToDriversList(
      nav.entries(),
      nav.currentEntry.index,
      driverId,
      window.location.origin,
    );
    if (steps != null && steps > 0) {
      // popstate in App.tsx clears the open driver and shows the list.
      window.history.go(-steps);
      return;
    }
  }
  if (normalizePath(window.location.pathname) !== '/drivers') {
    window.history.replaceState({ page: 'drivers' }, '', '/drivers');
  }
  onBack();
}

// Design: docs/stitch/dominion-vault/sample
import { PENDING_CATALOG_COUNTS_EVENT } from './vehicle-catalog/pendingCatalogEvent';
import React, { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, LogOut, Map as MapIcon, Menu, Search, X } from 'lucide-react';
import { MAP_LICENCE } from '@roam/street-map';
import { isLocalSupabaseUrl } from '@roam/auth-client';
import { useAuth } from '../auth/AuthContext';
import { ThemeToggle } from './ThemeToggle';
import {
  NAV_ITEMS,
  PLATFORM_ROLE_PAGES,
  DOMINION_SECTIONS,
  type NavChild,
} from './adminNavConfig';
import '../vault/vault.css';
import './home/home.css';

const IS_MAC = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
/** The test copy has a warning bar across the top (TestCopyBar); the menu starts under it. */
const TEST_BAR = isLocalSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined) ? '2rem' : '0px';

interface AdminLayoutProps {
  children: React.ReactNode;
  currentPage: string;
  onNavigate: (page: string) => void;
}

function roleLabel(role: string): string {
  if (role === 'platform_owner') return 'Owner';
  if (role === 'platform_support') return 'Support';
  if (role === 'platform_analyst') return 'Analyst';
  return 'Staff';
}

export function AdminLayout({ children, currentPage, onNavigate }: AdminLayoutProps) {
  const { user, role, signOut, session } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const topFind = useRef<HTMLInputElement>(null);
  const menuFind = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLElement>(null);
  const [pendingCatalogOpenCount, setPendingCatalogOpenCount] = useState(0);
  const [pendingCatalogTotal, setPendingCatalogTotal] = useState(0);

  const resolved = role || '';
  const allowedPages = PLATFORM_ROLE_PAGES[resolved] || [];
  const canViewPage = (pageId: string) => allowedPages.includes(pageId);
  const needle = query.trim().toLowerCase();

  useEffect(() => {
    const token = session?.access_token;
    if (!token || !allowedPages.includes('pending-motor-vehicles')) return;
    let cancelled = false;
    (async () => {
      try {
        const { listPendingVehicleCatalogRequests } = await import(
          '../../services/pendingVehicleCatalogService'
        );
        const res = await listPendingVehicleCatalogRequests(token, { status: 'open', limit: 1 });
        if (!cancelled) setPendingCatalogOpenCount(res.total ?? 0);
      } catch {
        if (!cancelled) setPendingCatalogOpenCount(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.access_token, resolved]);

  // "Vehicles" badge = what the Pending catalog tabs count (parts + vehicles waiting for you + matches to check).
  useEffect(() => {
    const token = session?.access_token;
    if (!token || !allowedPages.includes('pending-motor-vehicles')) return;
    let cancelled = false;
    const onCounts = (e: Event) => {
      const total = (e as CustomEvent<{ total?: number }>).detail?.total;
      if (typeof total === 'number') setPendingCatalogTotal(total);
    };
    window.addEventListener(PENDING_CATALOG_COUNTS_EVENT, onCounts);
    (async () => {
      try {
        const { loadPendingCatalogCounts, pendingCatalogTotal } = await import('./vehicle-catalog/pendingCatalogCounts');
        const c = await loadPendingCatalogCounts(token);
        if (!cancelled && c.parts !== null && c.vehicles !== null && c.matches !== null) {
          setPendingCatalogTotal(pendingCatalogTotal({ parts: c.parts, vehicles: c.vehicles, matches: c.matches }));
        }
      } catch {
        /* badge stays as it was */
      }
    })();
    return () => {
      cancelled = true;
      window.removeEventListener(PENDING_CATALOG_COUNTS_EVENT, onCounts);
    };
  }, [session?.access_token, resolved]);

  const handleNav = (page: string) => {
    onNavigate(page);
    setMobileOpen(false);
  };
  const closeMenu = () => {
    setMobileOpen(false);
    setQuery('');
    menuButton.current?.focus();
  };

  // Ctrl K or ⌘K goes to "Find a page". On a phone it opens the menu, where the box is.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      if (topFind.current?.offsetParent) topFind.current.select();
      else {
        setMobileOpen(true);
        requestAnimationFrame(() => menuFind.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The open menu keeps the keyboard inside it, closes on Escape, and stops the page behind from scrolling.
  useEffect(() => {
    if (!mobileOpen) return;
    const items = () => Array.from(rail.current?.querySelectorAll<HTMLElement>('button, a, input') ?? []).filter((el) => el.offsetParent);
    (query ? menuFind.current : items()[0])?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
      if (event.key !== 'Tab') return;
      const all = items();
      const at = document.activeElement;
      const last = all[all.length - 1];
      if (event.shiftKey ? at === all[0] : at === last) {
        event.preventDefault();
        (event.shiftKey ? last : all[0]).focus();
      }
    };
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    // Turned sideways, a tablet shows the fixed menu instead: this one is done.
    const wide = window.matchMedia('(min-width: 1024px)');
    const onWide = () => { if (wide.matches) setMobileOpen(false); };
    wide.addEventListener('change', onWide);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
    };
  }, [mobileOpen]);

  const userName = (user as { user_metadata?: { name?: string } })?.user_metadata?.name
    || user?.email?.split('@')[0]
    || 'Admin';
  const initials = userName.split(' ').map((word) => word[0]).join('').toUpperCase().slice(0, 2);

  const visible = (child: NavChild) => canViewPage(child.id) || !!child.activeWhen?.some((pageId) => canViewPage(pageId));
  const isActive = (child: NavChild) => !child.href && (currentPage === child.id || (child.activeWhen?.includes(currentPage) ?? false));
  const overview = NAV_ITEMS[0];
  const showOverview = !needle || overview.label.toLowerCase().includes(needle);
  const sections = DOMINION_SECTIONS.map((section) => ({
    ...section,
    children: section.children.filter((child) => visible(child) && (
      !needle || child.label.toLowerCase().includes(needle) || section.label.toLowerCase().includes(needle)
    )),
  })).filter((section) => section.children.length > 0);
  const pageName = currentPage === overview.id
    ? overview.label
    : DOMINION_SECTIONS.flatMap((section) => section.children).find(isActive)?.label ?? 'Dominion';

  /** Enter opens the first page that matches. */
  const openFirst = () => {
    if (!needle) return;
    const first = showOverview ? overview.id : sections[0]?.children[0]?.id;
    if (!first) return;
    setQuery('');
    handleNav(first);
  };

  const find = (ref: React.RefObject<HTMLInputElement>, shortcut: boolean) => (
    <label className="dv-find">
      <Search size={18} aria-hidden />
      <input
        ref={ref}
        value={query}
        aria-label="Find a page"
        placeholder="Find a page"
        autoComplete="off"
        enterKeyHint="go"
        onChange={(event) => {
          setQuery(event.target.value);
          // On a tablet the menu is closed, so its matches would be out of sight: open it and carry on typing there.
          if (shortcut && !mobileOpen && window.innerWidth < 1024) setMobileOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') openFirst();
          if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery(''); }
        }}
      />
      {shortcut ? <kbd aria-hidden>{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd> : null}
    </label>
  );

  const who = (
    <span className="dv-who">
      <span className="dv-face" aria-hidden><span>{initials}</span></span>
      <span title={userName}>{userName}<small>{roleLabel(resolved)}</small></span>
    </span>
  );

  const renderChild = (child: NavChild) => {
    const Icon = child.icon;
    const badge = child.id === 'vehicles-home'
      ? pendingCatalogTotal
      : child.id === 'change-requests'
      ? pendingCatalogOpenCount
      : child.badgeCount;
    const body = (
      <>
        <Icon aria-hidden />
        <span>{child.label}</span>
        {typeof badge === 'number' && badge > 0 ? (
          <em data-testid={`nav-badge-${child.id}`}>{badge > 99 ? '99+' : badge}</em>
        ) : null}
      </>
    );
    if (child.href) return <a key={child.id} href={child.href}>{body}</a>;
    return (
      <button key={child.id} type="button" aria-current={isActive(child) ? 'page' : undefined} onClick={() => handleNav(child.id)}>
        {body}
      </button>
    );
  };

  const home = currentPage === 'dashboard';
  return (
    <div className="dv-frame bg-slate-50 text-slate-800 antialiased" style={{ '--dv-bar': TEST_BAR } as React.CSSProperties}>
      {mobileOpen ? <div className="dv dv-shade lg:hidden" onClick={closeMenu} aria-hidden /> : null}

      <aside
        ref={rail}
        id="dominion-menu"
        className={`dv dv-rail${mobileOpen ? ' is-open' : ''}`}
        {...(mobileOpen ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Menu' } : {})}
      >
        <div className="dv-brand">
          <span className="dv-mark" aria-hidden />
          <b>DOMINION</b>
          <button type="button" onClick={closeMenu} aria-label="Close menu" className="dv-ico dv-menu-only ml-auto"><X size={20} aria-hidden /></button>
        </div>
        <div className="px-3 pb-2 lg:hidden">{find(menuFind, false)}</div>
        <nav className="dv-nav" aria-label="Dominion">
          {showOverview ? (
            <button type="button" aria-current={home ? 'page' : undefined} onClick={() => handleNav(overview.id)}>
              <LayoutDashboard aria-hidden />
              <span>{overview.label}</span>
            </button>
          ) : null}
          {sections.map((section) => (
            <div key={section.id}>
              <h2>{section.label}</h2>
              {section.children.map(renderChild)}
            </div>
          ))}
          {/* The map licence: this line is what lets the credit fade off the maps. */}
          {needle ? null : <div><h2>Map data</h2><a href={MAP_LICENCE} target="_blank" rel="noopener noreferrer"><MapIcon aria-hidden /><span>© OpenStreetMap</span></a></div>}
          {!showOverview && sections.length === 0 ? <p role="status">No page called “{query.trim()}”</p> : null}
        </nav>
        <div className="dv-rail-foot">
          {who}
          <span className="flex-1" />
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="dv dv-top">
          <button ref={menuButton} type="button" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen} aria-controls="dominion-menu" className="dv-ico dv-menu-only"><Menu size={20} aria-hidden /></button>
          {home ? <h1 className="dv-top-name dv-ph">{pageName}</h1> : <span className="dv-top-name dv-ph">{pageName}</span>}
          <div className="dv-desk">{find(topFind, true)}</div>
          <span className="dv-desk flex-1" />
          <span id="dv-top-slot" className="dv-ph" />
          <span className="dv-desk"><ThemeToggle /></span>
          <span className="dv-desk">{who}</span>
          <button type="button" onClick={() => void signOut()} className="dv-ico" aria-label="Sign out" title="Sign out"><LogOut size={19} aria-hidden /></button>
        </header>

        <main className={`flex min-h-[calc(100vh-4rem)] flex-1 flex-col p-4 text-slate-800 lg:p-8 ${home ? 'dv dv-main-home' : 'bg-slate-50/60 dark:bg-transparent'}`}>
          <div>{children}</div>
        </main>
      </div>
    </div>
  );
}

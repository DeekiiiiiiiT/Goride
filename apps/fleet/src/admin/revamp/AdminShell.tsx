/**
 * Roam Fleet Admin revamp — the frame every screen sits in (menu, top bar, page wash).
 * Ported from docs/stitch/fleet-admin-revamp/health (the reference frame for all 26 screens).
 */
import React, { useEffect, useRef, useState } from 'react';
import './adminTheme.css';
import { cx, Icon, useViewOnly } from './ui';
import type { AdminRoute, MenuPage } from './adminRoute';
import { menuPageOf } from './adminRoute';
import { useIsPhone, usePhoneBarValue } from './phoneBar';

const DRIVER_ADMIN_URL = 'https://roamdriver.co/admin';

/** Manrope + the fill-able Material Symbols, loaded once for the admin only. */
function useAdminFonts() {
  useEffect(() => {
    const id = 'fa-admin-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap';
    document.head.appendChild(link);
  }, []);
}

type MenuItem = { page: MenuPage; label: string; icon: string; route: AdminRoute };
type MenuGroup = { heading?: string; items: MenuItem[] };

const MENU: MenuGroup[] = [
  { items: [{ page: 'overview', label: 'Overview', icon: 'dashboard', route: { page: 'overview' } }] },
  {
    heading: 'CUSTOMERS',
    items: [
      { page: 'companies', label: 'Companies', icon: 'business', route: { page: 'companies' } },
      { page: 'sign-ups', label: 'Sign-up requests', icon: 'person_add', route: { page: 'sign-ups' } },
      { page: 'people', label: 'People', icon: 'group', route: { page: 'people' } },
    ],
  },
  {
    heading: 'FLEET SETUP',
    items: [
      { page: 'packages', label: 'Packages', icon: 'home_repair_service', route: { page: 'packages', tab: 'packages' } },
      { page: 'toll-platforms', label: 'Toll platforms', icon: 'toll', route: { page: 'toll-platforms' } },
      { page: 'trackers', label: 'Trackers', icon: 'gps_fixed', route: { page: 'trackers' } },
      { page: 'gas-cards', label: 'Gas cards', icon: 'credit_card', route: { page: 'gas-cards' } },
    ],
  },
  {
    heading: 'SYSTEM',
    items: [
      { page: 'health', label: 'Health', icon: 'monitor_heart', route: { page: 'health' } },
      { page: 'audit-log', label: 'Audit log', icon: 'history', route: { page: 'audit-log' } },
    ],
  },
  {
    heading: 'ROAM STAFF',
    items: [
      { page: 'staff', label: 'Staff & access', icon: 'admin_panel_settings', route: { page: 'staff' } },
      { page: 'settings', label: 'Settings', icon: 'settings', route: { page: 'settings', tab: 'general' } },
    ],
  },
];

export function AdminShell({
  route,
  go,
  staffName,
  staffRole,
  waitingCount,
  onSignOut,
  children,
}: {
  route: AdminRoute;
  go: (r: AdminRoute) => void;
  staffName: string;
  staffRole: string;
  waitingCount: number;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  useAdminFonts();
  const lit = menuPageOf(route);
  const searchRef = useRef<HTMLInputElement>(null);
  const isPhone = useIsPhone();

  // Ctrl K / Cmd K jumps to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchRef.current?.value.trim() ?? '';
    if (!q) return;
    go({ page: 'companies' });
    window.dispatchEvent(new CustomEvent('fa-search', { detail: q }));
  };

  if (isPhone) {
    return (
      <PhoneShell lit={lit} go={go} staffName={staffName} staffRole={staffRole} waitingCount={waitingCount} onSignOut={onSignOut}>
        {children}
      </PhoneShell>
    );
  }

  return (
    <div className="fa relative min-h-screen">
      <div className="fa-wash pointer-events-none absolute inset-x-0 top-0 h-80" />
      <div className="relative flex min-h-screen">
        {/* Menu */}
        <aside className="sticky top-4 m-4 flex h-[calc(100vh-2rem)] w-64 shrink-0 flex-col justify-between overflow-y-auto rounded-xl border border-[#e2e8f0] bg-white p-4 shadow-[0_16px_36px_-16px_rgba(13,148,136,0.18)]">
          <div>
            <div className="mb-6 flex items-center gap-3 px-2 pt-1">
              <div className="fa-harbour fa-head flex h-10 w-10 items-center justify-center rounded-[12px] text-[18px] font-extrabold" aria-hidden>
                R
              </div>
              <div className="leading-tight">
                <div className="fa-head text-[16px] font-bold text-[#0f172a]">Roam Fleet</div>
                <div className="text-[13px] text-[#64748b]">Admin</div>
              </div>
            </div>

            <nav aria-label="Main menu" className="space-y-1">
              {MENU.map((group, gi) => (
                <div key={gi} className={gi > 0 ? 'pt-3' : undefined}>
                  {group.heading ? (
                    <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-[#94a3b8]">{group.heading}</div>
                  ) : null}
                  {group.items.map((item) => {
                    const on = item.page === lit;
                    return (
                      <button
                        key={item.page}
                        type="button"
                        aria-current={on ? 'page' : undefined}
                        onClick={() => go(item.route)}
                        className={cx(
                          'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] font-semibold transition-colors duration-150',
                          on ? 'fa-harbour shadow-[0_10px_24px_-12px_rgba(13,148,136,0.6)]' : 'text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]',
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <Icon name={item.icon} fill={on} className="text-[20px]" />
                          {item.label}
                        </span>
                        {item.page === 'sign-ups' && waitingCount > 0 ? (
                          <span className={cx('rounded-full px-2 text-[12px] font-bold', on ? 'bg-white/25 text-white' : 'bg-[#fef3c7] text-[#b45309]')}>
                            {waitingCount}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </div>

          <div className="mt-6 space-y-1 border-t border-[#e2e8f0] pt-4">
            <a
              href={DRIVER_ADMIN_URL}
              target="_blank"
              rel="noreferrer"
              className="mb-2 flex h-11 w-full items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#cbd5e1] bg-white text-[14px] font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
            >
              <Icon name="directions_car" />
              Driver admin
            </a>
            <div className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[14px] font-semibold text-[#475569]">
              <Icon name="person" />
              <span className="truncate">
                {staffName} ({staffRole})
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] font-semibold text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <Icon name="logout" />
              Sign out
            </button>
          </div>
        </aside>

        {/* Page */}
        <div className="min-w-0 flex-1">
          <header className="flex items-center justify-between gap-4 px-10 py-6">
            <form onSubmit={onSearch} className="relative w-full max-w-md" role="search">
              <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-[#64748b]" />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search companies"
                placeholder="Search companies, owners or emails"
                className="h-11 w-full rounded-[14px] border border-[#cbd5e1] bg-white pl-10 pr-16 text-[15px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:ring-2 focus:ring-[#0ea5e9]/40"
              />
              <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-1.5 py-0.5 text-[11px] font-semibold text-[#64748b]">
                Ctrl K
              </kbd>
            </form>
            <button
              type="button"
              aria-label={waitingCount > 0 ? `${waitingCount} sign-up waiting` : 'Nothing waiting'}
              title={waitingCount > 0 ? `${waitingCount} sign-up waiting` : 'Nothing waiting'}
              onClick={() => go({ page: 'sign-ups' })}
              className="relative flex h-11 w-11 items-center justify-center rounded-[14px] border border-[#cbd5e1] bg-white text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a]"
            >
              <Icon name="notifications" className="text-[22px]" />
              {waitingCount > 0 ? <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#f43f5e] ring-2 ring-white" /> : null}
            </button>
          </header>
          <main className="w-full max-w-[1240px] px-10 pb-12 pt-2">
            <ViewOnlyNote />
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

/** Viewers see why the change buttons are missing. */
function ViewOnlyNote() {
  if (!useViewOnly()) return null;
  return (
    <div className="mb-6 flex items-center gap-3 rounded-[16px] border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3 text-[14px] text-[#3730a3]" role="status">
      <Icon name="visibility" />
      <span>You have look-only access. You can open every page, but an owner makes the changes.</span>
    </div>
  );
}

/** The menu items (desktop side menu and the phone drawer). */
function MenuList({ lit, go, waitingCount, onPick }: { lit: MenuPage; go: (r: AdminRoute) => void; waitingCount: number; onPick?: () => void }) {
  return (
    <nav aria-label="Main menu" className="space-y-1">
      {MENU.map((group, gi) => (
        <div key={gi} className={gi > 0 ? 'pt-3' : undefined}>
          {group.heading ? <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-[#94a3b8]">{group.heading}</div> : null}
          {group.items.map((item) => {
            const on = item.page === lit;
            return (
              <button
                key={item.page}
                type="button"
                aria-current={on ? 'page' : undefined}
                onClick={() => {
                  go(item.route);
                  onPick?.();
                }}
                className={cx(
                  'flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] font-semibold',
                  on ? 'fa-harbour' : 'text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]',
                )}
              >
                <span className="flex items-center gap-3">
                  <Icon name={item.icon} fill={on} className="text-[20px]" />
                  {item.label}
                </span>
                {item.page === 'sign-ups' && waitingCount > 0 ? (
                  <span className={cx('rounded-full px-2 text-[12px] font-bold', on ? 'bg-white/25 text-white' : 'bg-[#fef3c7] text-[#b45309]')}>{waitingCount}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

const MENU_LABEL = Object.fromEntries(MENU.flatMap((g) => g.items.map((i) => [i.page, i.label]))) as Record<string, string>;

/** Phone frame: top bar (☰ or ←, title, the page's one action) and the menu as a drawer. */
function PhoneShell({
  lit,
  go,
  staffName,
  staffRole,
  waitingCount,
  onSignOut,
  children,
}: {
  lit: MenuPage;
  go: (r: AdminRoute) => void;
  staffName: string;
  staffRole: string;
  waitingCount: number;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const bar = usePhoneBarValue();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const roundBtn = 'flex h-12 w-12 items-center justify-center rounded-full border border-[#e2e8f0] bg-white text-[#0f172a] active:scale-95';
  return (
    <div className="fa relative min-h-screen">
      <div className="fa-wash pointer-events-none absolute inset-x-0 top-16 h-72" />
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-[#e2e8f0] bg-white px-3">
        {bar?.onBack ? (
          <button type="button" aria-label="Back" onClick={bar.onBack} className={roundBtn}>
            <Icon name="arrow_back" className="text-[22px]" />
          </button>
        ) : (
          <button type="button" aria-label="Open the menu" aria-expanded={open} onClick={() => setOpen(true)} className={roundBtn}>
            <Icon name="menu" className="text-[22px]" />
          </button>
        )}
        <h1 className="fa-head min-w-0 flex-1 truncate text-center text-[18px] font-bold text-[#0f172a]">{bar?.title ?? MENU_LABEL[lit] ?? 'Roam Fleet Admin'}</h1>
        <div className="flex h-12 min-w-12 items-center justify-center gap-1">{bar?.action ?? null}</div>
      </header>
      <main className="relative px-4 pb-28 pt-4">
        <ViewOnlyNote />
        {children}
      </main>
      {open ? (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-[#334155]/45 backdrop-blur-[4px]" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[86%] max-w-[320px] flex-col justify-between overflow-y-auto bg-white p-4 shadow-xl">
            <div>
              <div className="mb-5 flex items-center justify-between gap-3 px-2 pt-1">
                <div className="flex items-center gap-3">
                  <div className="fa-harbour fa-head flex h-10 w-10 items-center justify-center rounded-[12px] text-[18px] font-extrabold" aria-hidden>R</div>
                  <div className="leading-tight">
                    <div className="fa-head text-[16px] font-bold text-[#0f172a]">Roam Fleet</div>
                    <div className="text-[13px] text-[#64748b]">Admin</div>
                  </div>
                </div>
                <button type="button" aria-label="Close the menu" onClick={() => setOpen(false)} className={roundBtn}>
                  <Icon name="close" />
                </button>
              </div>
              <MenuList lit={lit} go={go} waitingCount={waitingCount} onPick={() => setOpen(false)} />
            </div>
            <div className="mt-6 space-y-1 border-t border-[#e2e8f0] pt-4">
              <div className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-[14px] font-semibold text-[#475569]">
                <Icon name="person" />
                <span className="truncate">{staffName} ({staffRole})</span>
              </div>
              <button type="button" onClick={onSignOut} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] font-semibold text-[#475569]">
                <Icon name="logout" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

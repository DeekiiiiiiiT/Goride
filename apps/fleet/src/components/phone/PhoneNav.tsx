import { BarChart3, CarFront, ChevronDown, FileText, Fuel, KeyRound, Landmark, LayoutGrid, LogOut, MoreHorizontal, Package, Receipt, Settings, Trash2, UploadCloud, UserCog, Users, Wallet, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { isNavLeafActive } from '../layout/fleetNavModel';
import type { NavLeaf } from '../layout/nav/types';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { useAccountIdentity } from '../layout/useAccountIdentity';
import { useFleetNavModel, withNavBadge } from '../layout/useFleetNavModel';
import { ResponsiveDialog, ResponsiveDialogClose, ResponsiveDialogContent, ResponsiveDialogDescription, ResponsiveDialogTitle } from '../ui/responsive-dialog';
import { cn } from '../ui/utils';
import { X } from 'lucide-react';

const DASHBOARD = { id: 'dashboard', label: 'Dashboard', Icon: LayoutGrid };
const VEHICLES = { id: 'vehicles', label: 'Vehicles', Icon: CarFront };
const MAIN = [DASHBOARD, { id: 'drivers', label: 'Drivers', Icon: Users }, VEHICLES];
/** A company that only rents cars out has no drivers: their place in the bar goes to Rentals. */
const RENTAL_MAIN = [DASHBOARD, { id: 'rentals', label: 'Rentals', Icon: KeyRound }, VEHICLES];

/** Phone and tablet bottom bar: solid, edge to edge. Three main places and More (the full menu). */
export function PhoneNav({ currentPage, onNavigate, menuOpen, onOpenMenu }: { currentPage?: string; onNavigate?: (page: string) => void; menuOpen: boolean; onOpenMenu: () => void }) {
  const { rentalVisible, rideshareVisible, rushVisible } = useServiceLineScope();
  const main = rentalVisible && !rideshareVisible && !rushVisible ? RENTAL_MAIN : MAIN;
  const inMore = !main.some(({ id }) => id === currentPage);
  const item = (on: boolean) =>
    cn(
      'flex min-h-[60px] min-w-max flex-1 flex-col items-center justify-center gap-1 text-[13px] font-semibold transition-colors',
      on ? 'text-indigo-700' : 'text-slate-600 hover:bg-slate-50',
    );
  const mark = (on: boolean) => cn('flex h-7 w-14 items-center justify-center rounded-full', on && 'bg-indigo-100');
  return (
    <nav className="shrink-0 border-t border-[#e9ecf5] bg-white" aria-label="Main" data-frame="nav" data-fleet-bottom-bar="">
      <div className="mx-auto flex w-full max-w-[640px]">
        {main.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={item(currentPage === id)}
            aria-current={currentPage === id ? 'page' : undefined}
            data-home={id === 'dashboard' ? '' : undefined}
            onClick={() => onNavigate?.(id)}
          >
            <span className={mark(currentPage === id)}><Icon className="h-[22px] w-[22px]" aria-hidden /></span>
            {label}
          </button>
        ))}
        <button type="button" className={item(inMore)} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={onOpenMenu}>
          <span className={mark(inMore)}><MoreHorizontal className="h-[22px] w-[22px]" aria-hidden /></span>
          More
        </button>
      </div>
    </nav>
  );
}

const SYSTEM_ICONS: Record<string, LucideIcon> = { 'user-management': UserCog, settings: Settings, imports: UploadCloud };
type Group = { id: string; label: string; Icon: LucideIcon; items: NavLeaf[] };

/** The full menu: groups open in place, every row is one tap, and your account is at the end. */
export function PhoneMenu({
  open,
  onOpenChange,
  currentPage = 'dashboard',
  onNavigate,
  onLogout,
  onDeleteAccount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentPage?: string;
  onNavigate?: (page: string) => void;
  onLogout?: () => void;
  onDeleteAccount?: () => void;
}) {
  const nav = useFleetNavModel();
  const account = useAccountIdentity();
  const groups: Group[] = [
    { id: 'fuel', label: 'Fuel Management', Icon: Fuel, items: (nav.fleetOps.visible && nav.fleetOps.fuel?.items) || [] },
    { id: 'toll', label: 'Toll Management', Icon: Receipt, items: (nav.fleetOps.visible && nav.fleetOps.toll?.items) || [] },
    { id: 'money', label: 'Money', Icon: Wallet, items: nav.money.visible ? nav.money.items : [] },
    // Drivers and Vehicles are in the bottom bar; what is left of their groups is here.
    { id: 'vehicle-ops', label: 'Vehicle Operations', Icon: CarFront, items: nav.vehicleOps.visible ? nav.vehicleOps.items : [] },
    { id: 'courier-ops', label: 'Delivery Operations', Icon: Package, items: nav.courierOps.visible ? nav.courierOps.items : [] },
    { id: 'business-finance', label: 'Business Finance', Icon: Landmark, items: nav.businessFinance.visible ? nav.businessFinance.items : [] },
    { id: 'analytics', label: 'Analytics', Icon: BarChart3, items: nav.analytics.visible ? nav.analytics.items : [] },
  ].filter((g) => g.items.length > 0);
  const here = groups.find((g) => g.items.some((i) => isNavLeafActive(i, currentPage)))?.id ?? null;
  const [picked, setPicked] = useState<string | null>();
  const openGroup = picked === undefined ? here : picked;

  const change = (next: boolean) => {
    // The next open starts on the group you are in.
    if (next) setPicked(undefined);
    onOpenChange(next);
  };
  const go = (page: string) => {
    change(false);
    setPicked(undefined);
    onNavigate?.(page);
  };
  const row = (on: boolean) => cn('flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-3 text-left text-[16px] font-semibold', on ? 'bg-indigo-50 text-indigo-700' : 'text-slate-800 hover:bg-slate-50');

  return (
    <ResponsiveDialog open={open} onOpenChange={change}>
      <ResponsiveDialogContent hideCloseButton className="max-h-[88dvh] overflow-hidden sm:max-w-md" data-testid="phone-menu">
        <div className="flex shrink-0 items-center justify-between pl-3">
          <ResponsiveDialogTitle className="text-[20px] font-extrabold tracking-tight text-slate-900">Menu</ResponsiveDialogTitle>
          <ResponsiveDialogClose aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100">
            <X className="h-5 w-5" aria-hidden />
          </ResponsiveDialogClose>
        </div>
        <ResponsiveDialogDescription className="sr-only">Every page, and your account</ResponsiveDialogDescription>
        <nav aria-label="Menu" className="min-h-0 pb-2 md:max-h-[70dvh] md:overflow-y-auto">
          {nav.fleetOps.rentals ? (
            <button type="button" className={row(currentPage === 'rentals')} aria-current={currentPage === 'rentals' ? 'page' : undefined} onClick={() => go('rentals')}>
              <KeyRound className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
              {nav.fleetOps.rentals.label}
            </button>
          ) : null}
          {groups.map(({ id, label, Icon, items }) => {
            const isOpen = openGroup === id;
            return (
              <div key={id}>
                <button type="button" className={cn(row(false), isOpen && 'text-slate-900')} aria-expanded={isOpen} onClick={() => setPicked(isOpen ? null : id)}>
                  <Icon className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <ChevronDown className={cn('h-5 w-5 shrink-0 text-slate-400 transition-transform', isOpen && 'rotate-180')} aria-hidden />
                </button>
                {isOpen ? (
                  <div className="mb-1 ml-5 border-l-2 border-slate-100 pl-3">
                    {items.map(withNavBadge).map((i) => {
                      const on = isNavLeafActive(i, currentPage);
                      return (
                        <button key={i.id} type="button" title={i.title} className={cn(row(on), 'text-[15px] font-medium')} aria-current={on ? 'page' : undefined} onClick={() => go(i.id)}>
                          <span className="min-w-0 flex-1 truncate">{i.label}</span>
                          {i.badge}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
          {[...(nav.reports ? [{ ...nav.reports, Icon: FileText }] : []), ...(nav.system.visible ? nav.system.items.map((i) => ({ ...i, Icon: SYSTEM_ICONS[i.id] ?? UploadCloud })) : [])].map(({ id, label, Icon }) => (
            <button key={id} type="button" className={row(currentPage === id)} aria-current={currentPage === id ? 'page' : undefined} onClick={() => go(id)}>
              <Icon className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
              {label}
            </button>
          ))}
          <div className="my-2 h-px bg-[#e9ecf5]" />
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-indigo-600 to-sky-500 text-sm font-bold text-white" aria-hidden>
              {account.avatarUrl ? <img src={account.avatarUrl} alt="" className="h-full w-full object-cover" /> : account.initials}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-slate-900">{account.name}</span>
              <span className="block truncate text-[13px] text-slate-500">{account.roleLabel}</span>
            </span>
          </div>
          <button type="button" className={cn(row(false), 'text-rose-700')} onClick={() => { change(false); onLogout?.(); }}>
            <LogOut className="h-5 w-5 shrink-0" aria-hidden /> Log out
          </button>
          {onDeleteAccount ? (
            <button type="button" className={row(false)} data-testid="fleet-delete-account-drawer" onClick={() => { change(false); onDeleteAccount(); }}>
              <Trash2 className="h-5 w-5 shrink-0 text-slate-500" aria-hidden /> Delete my account
            </button>
          ) : null}
        </nav>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

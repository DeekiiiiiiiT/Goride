import React from 'react';
import { ChevronDown, LogOut, Trash2 } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../ui/utils';
import {
  fleetOpsActive,
  isNavLeafActive,
  navDeskHasActivePage,
  navItemsHaveActivePage,
} from './fleetNavModel';
import { useAccountIdentity } from './useAccountIdentity';
import { BellContent, BellItem, BellLabel, BellMenu, BellSeparator, BellTrigger } from './BellMenu';
import { NavCountBadge, NavNewBadge, useFleetNavModel } from './useFleetNavModel';
import { FleetMaintenanceAlertsMenu } from './FleetMaintenanceAlertsMenu';
import { ReconAlertsMenu } from './ReconAlertsMenu';
import { ThemeToggleButton } from './ThemeToggleButton';
import { LookOnlyChip, ReminderChip } from '../../plan/PlanChip';
import type { NavLeaf } from './nav/types';

type Props = {
  currentPage?: string;
  onNavigate?: (page: string) => void;
  onLogout?: () => void;
  onDeleteAccount?: () => void;
};

function TopLink({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative whitespace-nowrap px-2.5 py-2 text-sm font-medium transition-colors',
        active
          ? 'text-slate-900 dark:text-slate-50'
          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-50',
      )}
    >
      {label}
      {active ? (
        <span
          className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-slate-900 dark:bg-slate-100"
          aria-hidden
        />
      ) : null}
    </button>
  );
}

function TopMenu({
  label,
  active,
  children,
}: {
  label: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'relative inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-2 text-sm font-medium transition-colors outline-none',
            active
              ? 'text-slate-900 dark:text-slate-50'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-50',
          )}
        >
          {label}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />
          {active ? (
            <span
              className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-slate-900 dark:bg-slate-100"
              aria-hidden
            />
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[220px]">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LeafItems({
  items,
  currentPage,
  onNavigate,
  bell = false,
}: {
  bell?: boolean;
  items: NavLeaf[];
  currentPage: string;
  onNavigate: (page: string) => void;
}) {
  return (
    <>
      {items.map((item) => {
        const active = isNavLeafActive(item, currentPage);
        const Item = bell ? BellItem : DropdownMenuItem;
        return (
          <Item
            key={item.id}
            onClick={() => onNavigate(item.id)}
            title={item.title}
            className={cn(active && 'bg-slate-100 font-medium dark:bg-slate-800')}
          >
            <span className="flex-1">{item.label}</span>
            {item.badgeCount != null && item.badgeCount > 0 ? (
              <NavCountBadge count={item.badgeCount} />
            ) : item.showNewBadge ? (
              <NavNewBadge />
            ) : null}
          </Item>
        );
      })}
    </>
  );
}

export function AppTopNav({
  currentPage = 'dashboard',
  onNavigate,
  onLogout,
  onDeleteAccount,
}: Props) {
  const nav = useFleetNavModel();
  const account = useAccountIdentity();
  const [fleetName, setFleetName] = React.useState<string | null>(null);

  React.useEffect(() => {
    const stored = localStorage.getItem('roam_fleet_name');
    if (stored) setFleetName(stored);

    const handleUpdate = () => {
      const updated = localStorage.getItem('roam_fleet_name');
      if (updated) setFleetName(updated);
    };

    window.addEventListener('fleetNameUpdated', handleUpdate);
    return () => window.removeEventListener('fleetNameUpdated', handleUpdate);
  }, []);

  const go = (page: string) => onNavigate?.(page);

  const fleetOpsIsActive =
    fleetOpsActive(currentPage) ||
    navDeskHasActivePage(nav.fleetOps.fuel, currentPage) ||
    navDeskHasActivePage(nav.fleetOps.toll, currentPage);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <div className="flex h-14 items-center gap-3 px-4 lg:px-6">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <img
            src="/icons/mark-128.png"
            alt="Roam Fleet"
            className="h-9 w-9 shrink-0 rounded-lg"
          />
          {fleetName ? (
            <div className="ml-1 hidden max-w-[160px] items-center gap-1.5 truncate rounded-full border border-indigo-100 bg-indigo-50 px-2.5 py-1 text-indigo-700 xl:flex dark:border-indigo-800 dark:bg-indigo-900/20 dark:text-indigo-300">
              <span className="truncate text-xs font-medium uppercase tracking-wide">
                {fleetName}
              </span>
            </div>
          ) : null}
        </div>

        <nav
          aria-label="Main navigation"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {nav.dashboard ? (
            <TopLink
              label={String(nav.dashboard.label)}
              active={currentPage === 'dashboard'}
              onClick={() => go('dashboard')}
            />
          ) : null}

          {nav.fleetOps.visible && (nav.fleetOps.rentals || nav.fleetOps.fuel || nav.fleetOps.toll) ? (
            <TopMenu label="Fleet Operations" active={fleetOpsIsActive}>
              {nav.fleetOps.rentals ? (
                <LeafItems items={[nav.fleetOps.rentals]} currentPage={currentPage} onNavigate={go} />
              ) : null}
              {nav.fleetOps.rentals && (nav.fleetOps.fuel || nav.fleetOps.toll) ? <DropdownMenuSeparator /> : null}
              {nav.fleetOps.fuel ? (
                <>
                  <DropdownMenuLabel>{nav.fleetOps.fuel.label}</DropdownMenuLabel>
                  <LeafItems
                    items={nav.fleetOps.fuel.items}
                    currentPage={currentPage}
                    onNavigate={go}
                  />
                </>
              ) : null}
              {nav.fleetOps.fuel && nav.fleetOps.toll ? <DropdownMenuSeparator /> : null}
              {nav.fleetOps.toll ? (
                <>
                  <DropdownMenuLabel>{nav.fleetOps.toll.label}</DropdownMenuLabel>
                  <LeafItems
                    items={nav.fleetOps.toll.items}
                    currentPage={currentPage}
                    onNavigate={go}
                  />
                </>
              ) : null}
            </TopMenu>
          ) : null}

          {nav.driverOps.visible ? (
            <TopMenu
              label="Driver Operations"
              active={navItemsHaveActivePage(nav.driverOps.items, currentPage)}
            >
              <LeafItems
                items={nav.driverOps.items}
                currentPage={currentPage}
                onNavigate={go}
              />
            </TopMenu>
          ) : null}

          {nav.money.visible ? (
            <TopMenu
              label="Money"
              active={navItemsHaveActivePage(nav.money.items, currentPage)}
            >
              <LeafItems
                items={nav.money.items}
                currentPage={currentPage}
                onNavigate={go}
              />
            </TopMenu>
          ) : null}

          {nav.vehicleOps.visible ? (
            <TopMenu
              label="Vehicle Operations"
              active={navItemsHaveActivePage(nav.vehicleOps.items, currentPage)}
            >
              <LeafItems
                items={nav.vehicleOps.items}
                currentPage={currentPage}
                onNavigate={go}
              />
            </TopMenu>
          ) : null}

          {nav.courierOps.visible ? (
            <TopMenu
              label="Delivery Operations"
              active={navItemsHaveActivePage(nav.courierOps.items, currentPage)}
            >
              <LeafItems
                items={nav.courierOps.items}
                currentPage={currentPage}
                onNavigate={go}
              />
            </TopMenu>
          ) : null}

          {nav.analytics.visible ? (
            <TopMenu
              label="Analytics"
              active={navItemsHaveActivePage(nav.analytics.items, currentPage)}
            >
              <LeafItems
                items={nav.analytics.items}
                currentPage={currentPage}
                onNavigate={go}
              />
            </TopMenu>
          ) : null}

          {nav.reports ? (
            <TopLink
              label={String(nav.reports.label)}
              active={currentPage === 'reports'}
              onClick={() => go('reports')}
            />
          ) : null}

          {nav.businessFinance.visible ? (
            <TopMenu
              label="Business Finance"
              active={navItemsHaveActivePage(nav.businessFinance.items, currentPage)}
            >
              <LeafItems
                items={nav.businessFinance.items}
                currentPage={currentPage}
                onNavigate={go}
              />
            </TopMenu>
          ) : null}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <LookOnlyChip onNavigate={onNavigate} />
          <ReminderChip onNavigate={onNavigate} />
          <ThemeToggleButton />
          <ReconAlertsMenu onNavigate={go} />
          <FleetMaintenanceAlertsMenu
            onOpen={() => {
              go('maintenance-hub');
            }}
          />
          <AccountMenu
            currentPage={currentPage}
            onNavigate={onNavigate}
            onLogout={onLogout}
            onDeleteAccount={onDeleteAccount}
          />
        </div>
      </div>
    </header>
  );
}

/** Account menu (avatar): shared by the desktop top bar and the phone/tablet title bar. */
export function AccountMenu({
  currentPage = 'dashboard',
  onNavigate,
  onLogout,
  onDeleteAccount,
  compact = false,
}: Props & { compact?: boolean }) {
  const nav = useFleetNavModel();
  const account = useAccountIdentity();
  const go = (page: string) => onNavigate?.(page);
  return (
    <BellMenu compact={compact}>
      <BellTrigger>
        <Button
          variant="ghost"
          className={compact ? "h-11 gap-1 rounded-full px-1 hover:bg-slate-100" : "h-9 gap-2 rounded-full px-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"}
          aria-label="Account menu"
        >
          <Avatar className={compact ? "h-10 w-10" : "h-8 w-8 ring-2 ring-slate-100 dark:ring-slate-800"}>
            {account.avatarUrl ? <AvatarImage src={account.avatarUrl} alt="" /> : null}
            <AvatarFallback className={compact ? "bg-gradient-to-br from-indigo-600 to-sky-500 text-sm font-bold text-white" : undefined}>{account.initials}</AvatarFallback>
          </Avatar>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />
        </Button>
      </BellTrigger>
      <BellContent title="Account" className="w-64 max-w-[calc(100vw-1.5rem)]">
        <BellLabel className="font-normal">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {account.name}
            </span>
            <span className="text-xs text-slate-500">{account.roleLabel}</span>
          </div>
        </BellLabel>
        {nav.system.visible ? (
          <>
            <BellSeparator />
            <BellLabel>System</BellLabel>
            <LeafItems
                bell
              items={nav.system.items}
              currentPage={currentPage}
              onNavigate={go}
            />
          </>
        ) : null}
        <BellSeparator />
        {onDeleteAccount ? (
          <BellItem
            className="text-slate-700 dark:text-slate-200"
            onClick={() => onDeleteAccount()}
            data-testid="fleet-delete-account"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete my account
          </BellItem>
        ) : null}
        <BellItem
          className="text-rose-600 focus:text-rose-700"
          onClick={() => onLogout?.()}
        >
          <LogOut className="mr-2 h-4 w-4" />
          Log out
        </BellItem>
      </BellContent>
    </BellMenu>
  );
}

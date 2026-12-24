import React from 'react';
import { cn } from '../ui/utils';
import { FuelServiceLineTabs } from './FuelServiceLineTabs';
import { FuelDriftBanner } from './FuelDriftBanner';
import { usePermissions } from '../../hooks/usePermissions';
import { NotOnPhone, PhoneFixed, PhonePages } from '../phone/PhoneFrame';
import './fuelLook.css';

/** The 5 Fuel pages, in the Stitch phone pill order. Tab id → App page id `fuel-<tab>`. */
const FUEL_PAGES: { tab: string; label: string }[] = [
  { tab: 'reimbursements', label: 'Review Queue' },
  { tab: 'cards', label: 'Fuel Cards' },
  { tab: 'logs', label: 'Transaction Logs' },
  { tab: 'integrity', label: 'Fuel Integrity' },
  { tab: 'configuration', label: 'Configuration' },
];

interface FuelLayoutProps {
  children: React.ReactNode;
  title?: string;
  description?: string;
  /** When true, omit page H1 — Week Reconciliation hub owns chrome. */
  embedded?: boolean;
  /** Extra classes for the page title. */
  titleClassName?: string;
  /** Optional header actions (e.g. Add fuel on Transaction Logs). */
  headerActions?: React.ReactNode;
  /** Optional per-tab counts for the service-line strip. */
  serviceLineCounts?: Partial<Record<'all' | 'rideshare' | 'delivery', number>>;
  /** Current Fuel page tab — drives the phone page strip. */
  activeTab?: string;
  /** Switch Fuel page (phone page strip). */
  onSelectTab?: (tab: string) => void;
}

/** Phone only: the 5 Fuel pages, opened from the screen's name. */
function FuelPageStrip({ activeTab, onSelectTab }: { activeTab: string; onSelectTab: (tab: string) => void }) {
  const { canView } = usePermissions();
  const pages = FUEL_PAGES.filter((p) => canView(`fuel-${p.tab}`));
  return <PhonePages items={pages.map((p) => ({ id: p.tab, label: p.label }))} current={activeTab} onPick={onSelectTab} />;
}

export function FuelLayout({
  children,
  title = 'Fuel Management',
  description = 'Track consumption, reconcile expenses, and manage gas cards.',
  embedded = false,
  headerActions,
  serviceLineCounts,
  titleClassName,
  activeTab,
  onSelectTab,
}: FuelLayoutProps) {
  return (
    <div className={cn('rfu', embedded ? 'space-y-4' : 'space-y-6 max-md:space-y-4')}>
      {!embedded && activeTab && onSelectTab ? (
        <FuelPageStrip activeTab={activeTab} onSelectTab={onSelectTab} />
      ) : null}

      {/* Desktop: title row. Phone: the top bar shows the title. */}
      {!embedded ? (
        <>
          <div className="hidden md:flex flex-row justify-between items-center gap-4">
            <div className="min-w-0">
              <h1
                className={cn(
                  'text-[36px] leading-[44px] font-extrabold tracking-[-0.02em] text-slate-900 dark:text-slate-50',
                  titleClassName,
                )}
              >
                {title}
              </h1>
              {description ? (
                <p className="text-[15px] leading-[22px] text-slate-500 mt-1 dark:text-slate-400">{description}</p>
              ) : null}
            </div>
            {headerActions ? (
              <NotOnPhone><div className="flex flex-wrap items-center gap-3 shrink-0">{headerActions}</div></NotOnPhone>
            ) : null}
          </div>
        </>
      ) : null}

      {/* Service-line lens — dual-line orgs only */}
      <FuelServiceLineTabs counts={serviceLineCounts} className={cn(embedded ? 'mb-2' : undefined)} />

      <FuelDriftBanner />

      <div className={embedded ? undefined : 'md:mt-2'}>{children}</div>
    </div>
  );
}

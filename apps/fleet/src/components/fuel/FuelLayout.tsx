import React, { useEffect, useRef } from 'react';
import { cn } from '../ui/utils';
import { FuelServiceLineTabs } from './FuelServiceLineTabs';
import { FuelDriftBanner } from './FuelDriftBanner';
import { usePermissions } from '../../hooks/usePermissions';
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
  /** Hide subtitle under md — used to declutter Transaction Logs on phones. */
  hideDescriptionOnMobile?: boolean;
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

/** Phone only: one sliding row of the 5 Fuel pages (Stitch pill strip). */
function FuelPageStrip({ activeTab, onSelectTab }: { activeTab: string; onSelectTab: (tab: string) => void }) {
  const { canView } = usePermissions();
  const rowRef = useRef<HTMLDivElement>(null);
  const pages = FUEL_PAGES.filter((p) => canView(`fuel-${p.tab}`));

  useEffect(() => {
    const el = rowRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [activeTab]);

  if (pages.length < 2) return null;
  return (
    <nav aria-label="Fuel pages" className="md:hidden -mx-4 px-4">
      <div
        ref={rowRef}
        className="flex items-center gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {pages.map((p) => {
          const on = p.tab === activeTab;
          return (
            <button
              key={p.tab}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => onSelectTab(p.tab)}
              className={cn(
                'shrink-0 min-h-[44px] rounded-full px-4 text-[13px] font-semibold transition-all active:scale-95',
                on
                  ? 'bg-gradient-to-r from-indigo-600 to-sky-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Fuel page chrome. Expects FuelServiceLineProvider above (FuelManagement wraps it)
 * so tabs and table filters share one ?line= lens.
 */
export function FuelLayout({
  children,
  title = 'Fuel Management',
  description = 'Track consumption, reconcile expenses, and manage gas cards.',
  hideDescriptionOnMobile = false,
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

      {/* Desktop: title row. Phone: the top bar shows the title; only the short line shows here. */}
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
              <div className="flex flex-wrap items-center gap-3 shrink-0">{headerActions}</div>
            ) : null}
          </div>
          {description && !hideDescriptionOnMobile ? (
            <p className="md:hidden text-[13px] leading-[18px] text-slate-500 dark:text-slate-400">{description}</p>
          ) : null}
        </>
      ) : null}

      {/* Service-line lens — dual-line orgs only */}
      <FuelServiceLineTabs counts={serviceLineCounts} className={cn(embedded ? 'mb-2' : undefined)} />

      <FuelDriftBanner />

      <div className={embedded ? undefined : 'md:mt-2'}>{children}</div>
    </div>
  );
}

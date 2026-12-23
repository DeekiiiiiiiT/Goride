import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarDays, Car, ChevronDown, ChevronLeft, ChevronRight, Fuel, FileText, MoreHorizontal } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { TripLedgerWithManualAdd } from './TripLedgerWithManualAdd';
import { mergeTripLedgerColumnConfig } from '@roam/platform-ops-ui';
import { FuelTab } from './fuel/FuelTab';
import { StatementSummaryView } from './statement/StatementSummaryView';
import { LedgerPeriodProvider, useLedgerPeriod } from '../../contexts/LedgerPeriodContext';
import { PeriodWeekDropdown } from '../ui/PeriodWeekDropdown';
import { useAuth } from '../auth/AuthContext';
import { useBusinessConfig } from '../auth/BusinessConfigContext';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { BusinessType } from '../../types/data';
import { cx, r } from '../reports/reportsUi';
import { dayLabel } from './ledgerUi';
import { LedgerMoreProvider, MoreSheet, WeekPickerSheet, roundBtn, useMoreRegistry, weekRangeLabel } from './ledgerPhone';
import { BarIcon, NotOnPhone, PhoneActions, PhoneFixed, PhonePartsOff, usePhoneFrame } from '../phone/PhoneFrame';
import { useChosenTabInView } from '../business-finance/PhoneRow';
import type { StatementPart } from './statement/StatementSummaryView';

/** Phone: the three tabs and the switches inside two of them, as one sliding row. */
const PHONE_TABS: Array<{ id: string; label: string; tab: TransactionTab; fuel?: FuelView; part?: StatementPart }> = [
  { id: 'trips', label: 'Trips', tab: 'trips' },
  { id: 'fuel', label: 'Fuel fill-ups', tab: 'fuel', fuel: 'fills' },
  { id: 'fuel-expenses', label: 'Fuel expenses', tab: 'fuel', fuel: 'accounting' },
  { id: 'statement', label: 'Statement summary', tab: 'statement', part: 'apps' },
  { id: 'statement-drivers', label: 'By driver', tab: 'statement', part: 'drivers' },
];

/** Stitch week button: "Mon 7 Dec – Sun 13 Dec 2026" over "Pay week". */
function weekButtonLabel(start?: string | null, end?: string | null): string {
  if (!start || !end) return 'Pick a week';
  return `${dayLabel(start)} – ${dayLabel(end)} ${String(end).slice(0, 4)}`;
}

function shiftYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type TransactionTab = 'trips' | 'fuel' | 'statement';
type FuelView = 'fills' | 'accounting';

type LedgerTab = 'main' | 'trip' | 'fuel' | 'toll';

interface ColumnConfig {
  key: string;
  label: string;
  visible: boolean;
  custom?: boolean;
}

interface LedgerConfig {
  businessType: BusinessType;
  enabledLedgers: LedgerTab[];
  columns?: Record<LedgerTab, ColumnConfig[]>;
}

const TRANSACTION_TABS: { id: TransactionTab; label: string; icon: React.ElementType; description: string }[] = [
  { id: 'trips', label: 'Trips', icon: Car, description: 'Individual trip records with earnings breakdown' },
  { id: 'fuel', label: 'Fuel', icon: Fuel, description: 'Fill-ups and approved fuel expenses' },
  { id: 'statement', label: 'Statement summary', icon: FileText, description: 'Period payouts, bank transfers, and statement totals' },
];

function readTabFromUrl(): TransactionTab {
  try {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('ledgerTab');
    // Legacy Review Queue Closed / expense-ledger deep links
    if (t === 'history' || t === 'fuel-expense-ledger' || t === 'fuel-expenses') return 'fuel';
    if (t === 'trips' || t === 'fuel' || t === 'statement') return t;
  } catch { /* ignore */ }
  return 'trips';
}

function writeTabToUrl(tab: TransactionTab) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('ledgerTab', tab);
    window.history.replaceState({}, '', url.toString());
  } catch { /* ignore */ }
}

function LedgersInner({
  onOpenTollRecon,
  onOpenWeekRecon,
}: {
  onOpenTollRecon?: (opts: { startYmd: string; endYmd: string }) => void;
  onOpenWeekRecon?: (weekKey: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<TransactionTab>(readTabFromUrl);
  const [fuelView, setFuelView] = useState<FuelView>(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('ledgerTab');
      return t === 'fuel-expenses' || t === 'fuel-expense-ledger' || t === 'history' ? 'accounting' : 'fills';
    } catch { return 'fills'; }
  });
  // R-03: mount panel content on first visit, then keep mounted behind hidden
  const [visited, setVisited] = useState<Set<TransactionTab>>(() => new Set([readTabFromUrl()]));
  const onPhone = usePhoneFrame() !== null;
  const [statementPart, setStatementPart] = useState<StatementPart>('apps');
  const phoneTab = PHONE_TABS.find((t) => t.tab === activeTab && (!t.fuel || t.fuel === fuelView) && (!t.part || t.part === statementPart)) ?? PHONE_TABS[0];
  const phoneTabRow = useChosenTabInView(phoneTab.id);
  const { period, setPeriod } = useLedgerPeriod();
  const { session } = useAuth();
  const { businessType } = useBusinessConfig();
  const accessToken = session?.access_token;
  const moreRegistry = useMoreRegistry();
  const [weekSheet, setWeekSheet] = useState(false);
  const [moreSheet, setMoreSheet] = useState(false);

  // F-33: same Super-Admin ledger-config source as CustomerLedgerView / LedgerColumnSettings (API, not localStorage)
  const { data: ledgerConfig } = useQuery<LedgerConfig>({
    queryKey: ['ledgerConfig', businessType],
    queryFn: async () => {
      const res = await fetch(`${API_ENDPOINTS.admin}/admin/ledger-config/${businessType}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        return { businessType, enabledLedgers: ['trip', 'fuel', 'toll'] };
      }
      return res.json();
    },
    enabled: !!accessToken,
    staleTime: 5 * 60 * 1000,
  });

  const tripColumnConfig = useMemo(
    () => (ledgerConfig?.columns?.trip ? mergeTripLedgerColumnConfig(ledgerConfig.columns.trip) : undefined),
    [ledgerConfig?.columns?.trip],
  );
  const fuelColumnConfig = ledgerConfig?.columns?.fuel;

  useEffect(() => {
    writeTabToUrl(activeTab);
  }, [activeTab]);

  useEffect(() => {
    const sync = () => {
      const next = readTabFromUrl();
      setActiveTab(next);
      setVisited((prev) => {
        if (prev.has(next)) return prev;
        const added = new Set(prev);
        added.add(next);
        return added;
      });
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('goride:ledger-nav', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('goride:ledger-nav', sync);
    };
  }, []);

  const tabs = TRANSACTION_TABS;

  const selectTab = (id: TransactionTab) => {
    setActiveTab(id);
    setVisited((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let next = index;
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
    if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = tabs.length - 1;
    selectTab(tabs[next].id);
    const btn = document.getElementById(`ledger-tab-${tabs[next].id}`);
    btn?.focus();
  };

  const noWeek = !period.startDate || !period.endDate;
  const prevWeek = () => setPeriod({ startDate: shiftYmd(period.startDate, -7), endDate: shiftYmd(period.endDate, -7) });
  const nextWeek = () => setPeriod({ startDate: shiftYmd(period.startDate, 7), endDate: shiftYmd(period.endDate, 7) });

  return (
    <LedgerMoreProvider registry={moreRegistry}>
    <div className="space-y-4 lg:space-y-6 animate-in fade-in duration-500">
      {/* Phone: ‹ pay week › and ⋯ (Stitch screen 72). Desktop keeps its header below. */}
      <PhoneFixed className="lg:hidden">
      <div className="flex items-center gap-2 lg:hidden" data-testid="ledger-phone-period">
        <button type="button" className={roundBtn} aria-label="Previous week" disabled={noWeek} onClick={prevWeek}>
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setWeekSheet(true)}
          aria-label={`Pay week ${weekRangeLabel(period.startDate, period.endDate)}. Change week`}
          className="min-w-0 flex-1 h-[52px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-center leading-tight hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900"
        >
          <span className="block text-[12px] text-[#64748b] dark:text-slate-400">Pay week</span>
          <span className="block truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">
            {weekRangeLabel(period.startDate, period.endDate)}
          </span>
        </button>
        <button type="button" className={roundBtn} aria-label="Next week" disabled={noWeek} onClick={nextWeek}>
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
        <NotOnPhone>
        <button
          type="button"
          aria-label="More actions"
          onClick={() => setMoreSheet(true)}
          data-testid="ledger-more"
          className="inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        >
          <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
        </button>
        </NotOnPhone>
      </div>
      </PhoneFixed>
      {weekSheet ? (
        <WeekPickerSheet
          start={period.startDate}
          end={period.endDate}
          onPick={(w) => setPeriod({ startDate: w.start, endDate: w.end })}
          onClose={() => setWeekSheet(false)}
        />
      ) : null}
      {moreSheet ? <MoreSheet content={moreRegistry.current[activeTab]} onClose={() => setMoreSheet(false)} /> : null}

      <div className="hidden lg:flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <span className="hidden sm:inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#e2dfff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
            <BookOpen className="w-6 h-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className={cx(r.h1, r.text)}>Ledgers</h1>
            <p className={cx(r.body, r.muted, 'mt-1')}>Every trip and fuel record, with the money in full.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative min-w-[300px] sm:min-w-[320px]">
            <PeriodWeekDropdown
              menuAlign="end"
              buttonClassName="w-full min-h-[52px] rounded-full !bg-white !border-[#c7c4d8] hover:!bg-[#f2f3ff] [&>*]:invisible dark:!bg-[#16161f] dark:!border-[#2a2a35]"
              selectedStart={period.startDate || undefined}
              selectedEnd={period.endDate || undefined}
              onSelect={(opt) => {
                if (opt.startDate && opt.endDate) {
                  setPeriod({ startDate: opt.startDate, endDate: opt.endDate });
                }
              }}
              placeholder="Pay week"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center gap-3 px-5" aria-hidden="true">
              <CalendarDays className="w-5 h-5 shrink-0 text-[#4f46e5] dark:text-[#a5b4fc]" />
              <span className="min-w-0 flex-1 leading-tight">
                <span className={cx('block truncate text-[15px] font-semibold', r.text)}>{weekButtonLabel(period.startDate, period.endDate)}</span>
                <span className={cx('block text-[13px]', r.muted)}>Pay week</span>
              </span>
              <ChevronDown className={cx('w-4 h-4 shrink-0', r.muted)} />
            </div>
          </div>
          <button
            type="button"
            className={r.round}
            aria-label="Previous week"
            disabled={!period.startDate || !period.endDate}
            onClick={() => setPeriod({ startDate: shiftYmd(period.startDate, -7), endDate: shiftYmd(period.endDate, -7) })}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            className={r.round}
            aria-label="Next week"
            disabled={!period.startDate || !period.endDate}
            onClick={() => setPeriod({ startDate: shiftYmd(period.startDate, 7), endDate: shiftYmd(period.endDate, 7) })}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>


      <PhoneFixed>
      {onPhone ? (
        <div ref={phoneTabRow} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div role="tablist" aria-label="Ledger tabs" className="flex w-max gap-2 pr-4">
            {PHONE_TABS.map((t) => {
              const on = t.id === phoneTab.id;
              return (
                <button
                  key={t.id}
                  id={`ledger-tab-${t.id}`}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={`ledger-panel-${t.tab}`}
                  onClick={() => {
                    if (t.fuel) setFuelView(t.fuel);
                    if (t.part) setStatementPart(t.part);
                    selectTab(t.tab);
                  }}
                  className={cx(
                    'min-h-12 shrink-0 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold',
                    on ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white' : 'border border-[#e2e8f0] bg-white text-[#334155]',
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
      <div
        className="flex w-full lg:inline-flex lg:w-auto max-w-full overflow-x-auto p-1 rounded-full gap-1 border max-lg:bg-white max-lg:border-[#eef0f6] max-lg:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] lg:bg-[#eaedff] lg:border-[#c7c4d8]/60 dark:bg-[#1f1f2a] dark:border-[#2a2a35]"
        role="tablist"
        aria-label="Ledger tabs"
      >
        {tabs.map((tab, index) => {
          const isActive = activeTab === tab.id;
          const panelId = `ledger-panel-${tab.id}`;
          return (
            <button
              key={tab.id}
              id={`ledger-tab-${tab.id}`}
              role="tab"
              aria-selected={isActive}
              aria-controls={panelId}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(e) => onTabKeyDown(e, index)}
              className={cx(
                'min-h-[44px] max-lg:flex-1 px-3 lg:px-5 rounded-full text-[14px] lg:text-[15px] font-semibold lg:font-medium whitespace-nowrap transition-colors',
                isActive
                  ? 'max-lg:bg-gradient-to-r max-lg:from-[#4f46e5] max-lg:to-[#0ea5e9] max-lg:text-white max-lg:shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] lg:bg-[#ffffff] lg:text-[#131b2e] lg:shadow-[0_1px_3px_rgba(19,27,46,0.12)] dark:lg:bg-[#16161f] dark:lg:text-[#f8fafc]'
                  : 'text-[#464555] hover:text-[#131b2e] dark:text-[#a1a1aa]',
              )}
              title={tab.description}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      )}
      </PhoneFixed>

      <div
        className={
          activeTab === 'trips'
            ? undefined
            : 'lg:bg-white dark:lg:bg-slate-900 lg:rounded-xl lg:border lg:border-slate-200 dark:lg:border-slate-700 lg:overflow-hidden'
        }
      >
        {/* Mount on first visit (R-03); keep mounted behind hidden after that (F-14) */}
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const panelId = `ledger-panel-${tab.id}`;
          return (
            <div
              key={tab.id}
              id={panelId}
              role="tabpanel"
              aria-labelledby={`ledger-tab-${tab.id}`}
              hidden={!isActive}
            >
              {visited.has(tab.id) && (
                <PhonePartsOff off={!isActive}>
                  {tab.id === 'trips' && <TripLedgerWithManualAdd columnConfig={tripColumnConfig} onOpenWeekRecon={onOpenWeekRecon} />}
                  {tab.id === 'fuel' && (
                    <FuelTab view={fuelView} onView={setFuelView} columnConfig={fuelColumnConfig as never} />
                  )}
                  {tab.id === 'statement' && <StatementSummaryView onOpenTollRecon={onOpenTollRecon} phonePart={statementPart} />}
                </PhonePartsOff>
              )}
            </div>
          );
        })}
      </div>
      <PhoneActions key={activeTab} order={6}>
        <BarIcon label="More actions" icon={MoreHorizontal} aria-haspopup="dialog" data-testid="ledger-more" onClick={() => setMoreSheet(true)} />
      </PhoneActions>
    </div>
    </LedgerMoreProvider>
  );
}

export function TabbedTransactionList({
  onOpenTollRecon,
  onOpenWeekRecon,
}: {
  onOpenTollRecon?: (opts: { startYmd: string; endYmd: string }) => void;
  onOpenWeekRecon?: (weekKey: string) => void;
} = {}) {
  return (
    <LedgerPeriodProvider>
      <LedgersInner onOpenTollRecon={onOpenTollRecon} onOpenWeekRecon={onOpenWeekRecon} />
    </LedgerPeriodProvider>
  );
}

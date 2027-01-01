/**
 * Roam Fleet — Reports (docs/reports-dashboard-review.md, Stitch docs/stitch/reports-dashboard/).
 * Report dashboards for any week, month, quarter or year, built from checked numbers,
 * compared with the period before. Export makes a real PDF/CSV; scheduled emails send it.
 */
import { useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Download, Mail, Plus, Sparkles } from 'lucide-react';
import {
  addMonths,
  comparePeriod,
  jamaicaDay,
  periodContaining,
  periodTitle,
  rangeLabel,
  shiftPeriod,
  shortPeriodLabel,
  type ReportPeriod,
} from '@roam/finance-core';
import { usePermissions } from '../../hooks/usePermissions';
import { useServiceLineScopeParam } from '../../hooks/useServiceLineScopeParam';
import { useBusinessReport, useYearReport, type CompareMode } from './reportsApi';
import { usePlan } from '../../plan/PlanContext';
import { tabsIn, type ReportCtx, type ReportTabKey } from './reportsContext';
import { Chip, cx, r } from './reportsUi';
import { PeriodPicker } from './PeriodPicker';
import { phoneRangeLabel } from './PeriodButton';
import { ExportDialog } from './ExportDialog';
import { SchedulesPanel } from './SchedulesPanel';
import { CarPanel } from './CarPanel';
import { BusinessTab } from './tabs/BusinessTab';
import { CarsTab } from './tabs/CarsTab';
import { DriversTab } from './tabs/DriversTab';
import { FuelTab } from './tabs/FuelTab';
import { TollsTab } from './tabs/TollsTab';
import { MaintenanceTab } from './tabs/MaintenanceTab';
import { YearTab } from './tabs/YearTab';
import { NotOnPhone, OnPhone, PageAlerts, PhoneAlert, PhoneFixed, PhoneFooter } from '../phone/PhoneFrame';
import { useCurrentInView } from '../phone/useCurrentInView';

const STORE = 'roam.reports.view.v1';

type Saved = { tab: ReportTabKey; period: ReportPeriod; compare: CompareMode };

function loadSaved(today: string): Saved {
  const lastMonth = periodContaining('month', addMonths(today, -1), today);
  const fallback: Saved = { tab: 'business', period: lastMonth, compare: 'before' };
  try {
    const raw = sessionStorage.getItem(STORE);
    if (!raw) return fallback;
    const s = JSON.parse(raw) as Saved;
    if (!s?.period?.from || !s?.period?.to || s.period.from > today) return fallback;
    const tab = s.tab && tabsIn(() => true).some((t) => t.key === s.tab) ? s.tab : 'business';
    const period = s.period.kind === 'custom' ? s.period : periodContaining(s.period.kind, s.period.from, today);
    return { tab, period, compare: s.compare === 'last_year' || s.compare === 'none' ? s.compare : 'before' };
  } catch {
    return fallback;
  }
}

export function ReportsPage({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const today = jamaicaDay(new Date().toISOString());
  const [state, setState] = useState<Saved>(() => loadSaved(today));
  const [picker, setPicker] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [schedules, setSchedules] = useState(false);
  const [carId, setCarId] = useState<string | null>(null);
  const TABS = tabsIn(usePlan().has);
  const tabRow = useCurrentInView(state.tab, TABS.length);
  const { can } = usePermissions();
  const { serviceLineParam } = useServiceLineScopeParam();
  const canExport = can('reports.export');

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      // private mode: the view just isn't remembered
    }
  }, [state]);

  const { compare } = state;
  const tab = TABS.some((t) => t.key === state.tab) ? state.tab : 'business';
  // Year end always shows the whole year of the chosen period.
  const period = tab === 'year' ? periodContaining('year', state.period.to, today) : state.period;
  // The Year end tab already gets its status from /year; don't load a second full-year report.
  const biz = useBusinessReport(period, compare === 'none' ? 'before' : compare, tab !== 'year');
  const yearQ = useYearReport(period.to.slice(0, 4), tab === 'year');
  const status = tab === 'year' ? yearQ.data?.status : biz.data?.status;

  const cmpPeriod = useMemo(() => {
    if (compare === 'last_year') {
      return { ...period, from: addMonths(period.from, -12), to: addMonths(period.to, -12), fullTo: addMonths(period.fullTo, -12) };
    }
    return comparePeriod(period, today);
  }, [period, compare, today]);

  const vsLabel =
    compare === 'last_year' ? `${shortPeriodLabel(cmpPeriod)} ${cmpPeriod.from.slice(0, 4)}` : shortPeriodLabel(cmpPeriod);
  const nextDisabled = period.kind === 'custom' || period.fullTo >= today;

  const ctx: ReportCtx = {
    period,
    compare: compare === 'none' ? 'before' : compare,
    vsLabel,
    showCompare: compare !== 'none',
    onNavigate: (page) => onNavigate?.(page),
    openTab: (t) => setState((s) => ({ ...s, tab: t })),
    openCar: setCarId,
    openExport: () => setExporting(true),
  };

  const isEmpty =
    tab !== 'year' &&
    biz.data &&
    status?.state !== 'draft' &&
    status?.weeks !== undefined &&
    Math.abs(biz.data.current.moneyIn.total) < 0.005 &&
    Math.abs(biz.data.current.moneyOut.total) < 0.005;

  const step = (dir: -1 | 1) => setState((s) => ({ ...s, period: shiftPeriod(period, dir, today) }));

  return (
    <div className={cx(r.page, 'max-md:!bg-transparent')} data-testid="reports-page">
      <main className={cx(r.main, 'pb-28 max-md:!p-0 max-md:!space-y-0 sm:pb-8')}>
        <section className="space-y-5 max-md:!space-y-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <NotOnPhone><div className="flex items-center gap-4">
              <span className={cx('w-12 h-12 rounded-xl inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                <BarChart3 className="w-6 h-6" />
              </span>
              <div>
                <h1 className={r.h1}>Reports</h1>
              </div>
            </div></NotOnPhone>

            <PhoneFixed>
            <div className="flex flex-wrap items-center gap-2.5 max-md:flex-nowrap">
              <button
                type="button"
                onClick={() => setPicker(true)}
                data-testid="reports-period-button"
                className="min-h-[48px] max-md:min-w-0 max-md:flex-1 px-4 rounded-xl max-md:rounded-[14px] bg-[#ffffff] border border-[#c7c4d8] flex items-center gap-3 hover:bg-[#f2f3ff] transition-colors text-left dark:bg-[#16161f] dark:border-[#2a2a35]"
              >
                <CalendarDays className={cx('w-5 h-5 max-md:hidden', r.muted)} />
                <span className="max-md:min-w-0 max-md:flex-1">
                  <span className={cx(r.label, 'block leading-tight max-md:truncate')}>{periodTitle(period)}</span>
                  <span className={cx(r.xs, r.muted, 'block leading-tight font-normal max-md:truncate')}><NotOnPhone>{rangeLabel(period.from, period.to)}</NotOnPhone><OnPhone>{phoneRangeLabel(period.from, period.to, today)}{status?.state === 'draft' ? ' · Draft' : status?.state === 'in_progress' ? ' · In progress' : status?.state === 'checked' ? ' · Checked' : ''}</OnPhone></span>
                </span>
                <ChevronDown className={cx('w-4 h-4 ml-1', r.muted)} />
              </button>
              <button type="button" className={r.round} aria-label="Previous period" onClick={() => step(-1)} disabled={period.kind === 'custom'}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button type="button" className={r.round} aria-label="Next period" onClick={() => step(1)} disabled={nextDisabled}>
                <ChevronRight className="w-4 h-4" />
              </button>
              {canExport ? (
                <div className="hidden md:flex items-center gap-2.5">
                  <button type="button" className={r.btn} onClick={() => setSchedules(true)}>
                    <Mail className="w-4 h-4" /> Schedule emails
                  </button>
                  <button type="button" className={r.btnPrimary} onClick={() => setExporting(true)} disabled={Boolean(isEmpty)}>
                    <Download className="w-4 h-4" /> Export
                  </button>
                </div>
              ) : null}
            </div>
            </PhoneFixed>
          </div>

          <NotOnPhone><div className="flex flex-wrap items-center gap-3 min-h-[24px]">
            {compare !== 'none' ? <span className={cx(r.small, r.muted)}>Compared with {periodTitle(cmpPeriod).replace(' so far', '')}{compare === 'last_year' && period.kind !== 'year' && period.kind !== 'month' ? ` ${cmpPeriod.from.slice(0, 4)}` : ''}</span> : null}
            {status?.state === 'draft' ? (
              <Chip tone="amber">
                {/* Business names the open weeks in its alert; the other tabs have only this. */}
                • Draft{tab === 'business' ? '' : status.openWeeks.length === 1 ? ' · 1 week not closed yet' : ` · ${status.openWeeks.length} weeks not closed yet`}
              </Chip>
            ) : status?.state === 'in_progress' ? (
              <Chip tone="amber">• In progress · this period is not over</Chip>
            ) : status?.state === 'checked' ? (
              <Chip tone="green">✓ Every week checked</Chip>
            ) : null}
            <PageAlerts />
          </div></NotOnPhone>
          {status?.state === 'draft' ? (
            <OnPhone>
              <PhoneAlert
                id="report-draft"
                title={`Draft: ${status.openWeeks.length === 1 ? '1 week is' : `${status.openWeeks.length} weeks are`} not closed yet`}
                tone="warning"
                actionLabel="Open Week Reconciliation"
                onAction={() => onNavigate?.('week-reconciliation')}
              />
            </OnPhone>
          ) : null}

          <PhoneFixed order={1}>
          <div ref={tabRow} className="-mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto [scrollbar-width:none]">
            <div role="tablist" className="inline-flex items-center p-1 rounded-full bg-[#eaedff] border border-[#c7c4d8]/60 gap-1 dark:bg-[#1f1f2a] dark:border-[#2a2a35]">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  aria-current={tab === t.key ? 'page' : undefined}
                  onClick={() => setState((s) => ({ ...s, tab: t.key }))}
                  className={cx(
                    'min-h-[44px] max-md:min-h-[48px] px-4 rounded-full text-[14px] font-medium whitespace-nowrap transition-colors',
                    tab === t.key
                      ? 'bg-[#ffffff] text-[#131b2e] shadow-[0_1px_3px_rgba(19,27,46,0.12)] dark:bg-[#16161f] dark:text-[#f8fafc]'
                      : 'text-[#464555] hover:text-[#131b2e] dark:text-[#a1a1aa] dark:hover:text-[#f8fafc]',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          </PhoneFixed>
        </section>

        {isEmpty ? (
          <section className={cx(r.card, 'p-8 sm:p-12 flex flex-col items-center text-center')} data-testid="reports-empty">
            <div className={cx('relative w-20 h-20 rounded-3xl inline-flex items-center justify-center mb-5', r.tone.indigo)}>
              <BarChart3 className="w-9 h-9" />
              <Sparkles className="w-5 h-5 absolute -top-1 -right-1 text-[#4f46e5]" />
            </div>
            <h2 className={r.h2}>{status?.weeks ? 'Nothing to report yet for this period' : 'Your first report is on its way'}</h2>
            <p className={cx(r.body, r.muted, 'mt-2 max-w-md')}>
              Reports fill in once your first week is closed. Close a week and your numbers will appear here.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 mt-6 w-full sm:w-auto">
              <button type="button" className={r.btnPrimary} onClick={() => onNavigate?.('week-reconciliation')}>
                Open Week Reconciliation
              </button>
              <button type="button" className={r.btn} onClick={() => onNavigate?.('vehicles')}>
                <Plus className="w-4 h-4" /> Add a car
              </button>
            </div>
          </section>
        ) : tab === 'business' ? (
          <BusinessTab ctx={ctx} />
        ) : tab === 'cars' ? (
          <CarsTab ctx={ctx} />
        ) : tab === 'drivers' ? (
          <DriversTab ctx={ctx} />
        ) : tab === 'fuel' ? (
          <FuelTab ctx={ctx} />
        ) : tab === 'tolls' ? (
          <TollsTab ctx={ctx} />
        ) : tab === 'maintenance' ? (
          <MaintenanceTab ctx={ctx} />
        ) : (
          <YearTab ctx={ctx} canExport={canExport} />
        )}
      </main>

      {canExport ? (
        <OnPhone><PhoneFooter>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className={r.btn} onClick={() => setSchedules(true)}>
            <Mail className="w-4 h-4" /> Schedule
          </button>
          <button type="button" className={r.btnPrimary} onClick={() => setExporting(true)} disabled={Boolean(isEmpty)}>
            <Download className="w-4 h-4" /> Export
          </button>
        </div>
        </PhoneFooter></OnPhone>
      ) : null}

      {picker ? (
        <PeriodPicker
          period={state.period}
          compare={compare}
          today={today}
          onClose={() => setPicker(false)}
          onApply={(p, c) => {
            setState((s) => ({ ...s, period: p, compare: c, tab: s.tab === 'year' && p.kind !== 'year' ? 'business' : s.tab }));
            setPicker(false);
          }}
        />
      ) : null}
      {exporting ? (
        <ExportDialog period={period} status={status} initialTab={tab} scope={serviceLineParam || undefined} onClose={() => setExporting(false)} />
      ) : null}
      {schedules ? <SchedulesPanel onClose={() => setSchedules(false)} /> : null}
      {carId ? <CarPanel ctx={ctx} vehicleId={carId} onClose={() => setCarId(null)} /> : null}
    </div>
  );
}

export default ReportsPage;

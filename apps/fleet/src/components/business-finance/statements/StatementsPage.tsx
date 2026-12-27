/**
 * Business Finance → Statements (docs/financial-statements-plan.md, Stitch docs/stitch/financial-statements/).
 * Tabs: Profit & Loss · Balance Sheet · Cash Flow · Projections · Notes · Set up, plus Export.
 * Phone/tablet (Stitch file 13, screens 2–7): pill strip, back row, a period button that opens the Period sheet,
 * Export, and Refresh behind "⋯". Desktop keeps its header with the period bar.
 */
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown, Download, FileBarChart, MoreHorizontal, RefreshCw } from 'lucide-react';
import { addMonths, comparePeriod, dayLabel, jamaicaDay, periodContaining, periodTitle, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import { PeriodPicker } from '../PeriodPicker';
import { BackRow, cx, r, Sheet } from './stLook';
import { BusinessFinanceStrip } from '../../fleet-financials/settlements/settlementsLook';
import { useIsCompact } from '../../ui/use-mobile';
import { useCashFlow, useProfitLoss } from './statementsApi';
import { ProfitLossTab, StatusChip } from './ProfitLossTab';
import { NotesTab } from './NotesTab';
import { SetUpTab } from './SetUpTab';
import { BalanceSheetTab } from './BalanceSheetTab';
import { CashFlowTab } from './CashFlowTab';
import { ProjectionsTab } from './ProjectionsTab';
import { ExportDialog } from './ExportDialog';
import { BarIcon, NotOnPhone, PageAlerts, PhoneActions, PhoneFixed, PhoneHelp } from '../../phone/PhoneFrame';
import { useChosenTabInView } from '../PhoneRow';


const STORE = 'roam.statements.view.v1';

type TabKey = 'pnl' | 'bs' | 'cf' | 'proj' | 'notes' | 'setup';
const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'pnl', label: 'Profit & Loss' },
  { key: 'bs', label: 'Balance Sheet' },
  { key: 'cf', label: 'Cash Flow' },
  { key: 'proj', label: 'Projections' },
  { key: 'notes', label: 'Notes' },
  { key: 'setup', label: 'Set up' },
];

type Saved = { tab: TabKey; period: ReportPeriod };

function loadSaved(today: string): Saved {
  const fallback: Saved = { tab: 'pnl', period: periodContaining('month', addMonths(today, -1), today) };
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE) || 'null') as Saved | null;
    if (!s?.period?.from || !s?.period?.to || s.period.from > today || s.period.kind === 'week') return fallback;
    const period = s.period.kind === 'custom' ? s.period : periodContaining(s.period.kind, s.period.from, today);
    return { tab: TABS.some((t) => t.key === s.tab) ? s.tab : 'pnl', period };
  } catch {
    return fallback;
  }
}

export function StatementsPage({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const today = jamaicaDay(new Date().toISOString());
  const [state, setState] = useState<Saved>(() => loadSaved(today));
  const [exporting, setExporting] = useState(false);
  const [periodSheet, setPeriodSheet] = useState(false);
  const [moreSheet, setMoreSheet] = useState(false);
  const phone = useIsCompact();
  const qc = useQueryClient();

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      // private mode: the view just isn't remembered
    }
  }, [state]);

  const { tab, period } = state;
  const tabRow = useChosenTabInView(tab);
  // Projections look at the next 12 months and Set up has no dates, so the period row would do nothing there.
  const dated = tab !== 'proj' && tab !== 'setup';
  const pl = useProfitLoss(period);
  const cf = useCashFlow(period, tab === 'cf');
  const asAt = period.to > today ? today : period.to;
  const go = (page: string) => (page === 'fs-setup' ? setState((s) => ({ ...s, tab: 'setup' })) : onNavigate?.(page));
  const refreshing = pl.isFetching || cf.isFetching;
  const refresh = () => void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] || '').startsWith('fs-') });
  const cmp = comparePeriod(period, today);
  const setPeriod = (p: ReportPeriod) => setState((s) => ({ ...s, period: p }));
  const quiet =
    tab === 'bs'
      ? `As at ${dayLabel(asAt)} ${asAt.slice(0, 4)}`
      : tab === 'proj'
        ? 'The next 12 months · from your last 12 weeks'
        : `${rangeLabel(period.from, period.to)} · compared with ${periodTitle(cmp).replace(' so far', '')}`;

  const exportBtn = (
    <button type="button" className={cx(r.btn, 'shrink-0')} onClick={() => setExporting(true)} data-testid="statements-export">
      <Download className="w-4 h-4" /> Export
    </button>
  );

  const tabs = (
    <div ref={tabRow} className="-mx-5 px-5 max-md:-mx-4 max-md:px-4 sm:mx-0 sm:px-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-[#e9ecf5] dark:border-slate-800">
      <div role="tablist" aria-label="Statements" className="flex items-center gap-5 max-md:w-max max-md:pr-4 sm:gap-6">
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setState((s) => ({ ...s, tab: t.key }))}
              className={cx(
                'relative min-h-[48px] shrink-0 text-[14px] whitespace-nowrap transition-colors',
                on ? 'font-semibold text-[#0b1026] dark:text-slate-50' : 'font-medium text-[#64748b] hover:text-[#0b1026] dark:text-slate-400 dark:hover:text-slate-100',
              )}
            >
              {t.label}
              {on ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );

  const quietLine = tab !== 'setup' ? <p className={cx(r.small, r.muted)}>{quiet}</p> : null;

  return (
    <div className={r.page} data-testid="statements-page">
      <main className={cx(r.main, 'pb-28 sm:pb-8')}>
        {phone ? (
          <section className="space-y-4 empty:hidden">
            <BusinessFinanceStrip current="fleet-statements" onNavigate={onNavigate} />
            <NotOnPhone><BackRow onBack={() => onNavigate?.('business-finance')} here="Statements" />
            <div className="flex items-start gap-3">
              <span className={cx('w-11 h-11 rounded-xl inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                <FileBarChart className="w-6 h-6" />
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
                <h1 className={r.h1}>Statements</h1>
                <PageAlerts />
              </div>
            </div></NotOnPhone>
            <PhoneActions>
              <BarIcon label="Export" icon={Download} aria-haspopup="dialog" onClick={() => setExporting(true)} data-testid="statements-export" />
            </PhoneActions>
            {dated ? <PhoneHelp text={quiet}>{null}</PhoneHelp> : null}
            <PhoneActions order={5}>
              <BarIcon label="More Statements actions" icon={MoreHorizontal} aria-haspopup="dialog" onClick={() => setMoreSheet(true)} />
            </PhoneActions>
            <PhoneFixed className="space-y-2">
            <div className={cx('flex items-center gap-3', !dated && 'max-md:hidden')}>
              <button
                type="button"
                className={cx(r.btn, 'flex-1 min-w-0 !justify-between')}
                onClick={() => setPeriodSheet(true)}
                aria-haspopup="dialog"
              >
                <span className="truncate" data-testid="statements-period">{periodTitle(period)}</span>
                {(tab === 'pnl' || tab === 'notes') && pl.data ? <span className="ml-auto md:hidden"><StatusChip status={pl.data.status} /></span> : null}
                <ChevronDown className={cx('w-5 h-5 shrink-0', r.muted)} aria-hidden />
              </button>
              <NotOnPhone>{exportBtn}<button type="button" className={cx(r.btn, '!w-[52px] !px-0 shrink-0')} aria-label="More Statements actions" onClick={() => setMoreSheet(true)}>
                <MoreHorizontal className="w-5 h-5" aria-hidden />
              </button></NotOnPhone>
            </div>
            <NotOnPhone>{quietLine}</NotOnPhone>
            {tabs}
            </PhoneFixed>
          </section>
        ) : (
          <section className="space-y-5">
            {/* The alert sits at the end of this line: beside the period buttons it would push them onto a second row. */}
            <div className="flex min-h-11 items-center justify-between gap-3">
            <nav className="flex items-center gap-2">
              <button type="button" className={r.btnSmall} onClick={() => onNavigate?.('business-finance')}>
                <ArrowLeft className="w-4 h-4" /> Business Finance
              </button>
              <span className={cx(r.small, r.muted)}>› Statements</span>
            </nav>
            <PageAlerts />
            </div>

            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <span className={cx('w-12 h-12 rounded-xl inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                  <FileBarChart className="w-6 h-6" />
                </span>
                <div>
                  <h1 className={r.h1}>Statements</h1>
                </div>
              </div>

              <div className="flex min-w-0 flex-col items-start lg:items-end gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <PeriodPicker period={period} today={today} onChange={setPeriod} testId="statements-period" />
                  <button type="button" className={r.btn} onClick={refresh} disabled={refreshing}>
                    <RefreshCw className={cx('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
                  </button>
                  {exportBtn}
                </div>
                <p className={cx(r.small, r.muted)}>{quiet}</p>
              </div>
            </div>

            {tabs}
          </section>
        )}

        {tab === 'pnl' ? (
          <ProfitLossTab query={pl} onNavigate={go} onOpenNotes={() => setState((s) => ({ ...s, tab: 'notes' }))} />
        ) : tab === 'bs' ? (
          <BalanceSheetTab asAt={asAt} onNavigate={go} />
        ) : tab === 'cf' ? (
          <CashFlowTab query={cf} onNavigate={go} />
        ) : tab === 'proj' ? (
          <ProjectionsTab />
        ) : tab === 'notes' ? (
          <NotesTab query={pl} period={period} />
        ) : (
          <SetUpTab />
        )}
      </main>

      {exporting ? <ExportDialog period={period} today={today} onClose={() => setExporting(false)} /> : null}

      {phone && periodSheet ? (
        <Sheet title="Period" subtitle={`${periodTitle(period)} · ${rangeLabel(period.from, period.to)}`} onClose={() => setPeriodSheet(false)}>
          <PeriodPicker
            period={period}
            today={today}
            stacked
            onChange={(p) => {
              setPeriod(p);
              if (p.kind === 'custom') setPeriodSheet(false);
            }}
          />
          <button type="button" className={cx(r.btnPrimary, 'mt-5 w-full')} onClick={() => setPeriodSheet(false)}>
            Show statements
          </button>
        </Sheet>
      ) : null}

      {phone && moreSheet ? (
        <Sheet title="More Statements actions" onClose={() => setMoreSheet(false)}>
          <button
            type="button"
            className={cx(r.btn, 'w-full')}
            disabled={refreshing}
            onClick={() => {
              refresh();
              setMoreSheet(false);
            }}
          >
            <RefreshCw className={cx('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
          </button>
        </Sheet>
      ) : null}
    </div>
  );
}

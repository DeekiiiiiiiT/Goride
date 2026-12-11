/**
 * Business Finance → Statements (docs/financial-statements-plan.md, Stitch docs/stitch/financial-statements/).
 * Tabs: Profit & Loss · Balance Sheet · Cash Flow · Projections · Notes · Set up, plus Export.
 */
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, FileBarChart, RefreshCw } from 'lucide-react';
import {
  addMonths,
  comparePeriod,
  customPeriod,
  daysBetween,
  dayLabel,
  jamaicaDay,
  periodContaining,
  periodTitle,
  rangeLabel,
  shiftPeriod,
  type ReportPeriod,
} from '@roam/finance-core';
import { Dialog, fieldClass, Segmented } from '../../reports/Overlay';
import { cx, r } from '../../reports/reportsUi';
import { useCashFlow, useProfitLoss } from './statementsApi';
import { ProfitLossTab } from './ProfitLossTab';
import { NotesTab } from './NotesTab';
import { SetUpTab } from './SetUpTab';
import { BalanceSheetTab } from './BalanceSheetTab';
import { CashFlowTab } from './CashFlowTab';
import { ProjectionsTab } from './ProjectionsTab';
import { ExportDialog } from './ExportDialog';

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

type Kind = 'month' | 'quarter' | 'year' | 'custom';
const KINDS: Array<{ value: Kind; label: string }> = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
  { value: 'custom', label: 'Custom' },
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

function CustomDialog({ period, today, onClose, onApply }: {
  period: ReportPeriod;
  today: string;
  onClose: () => void;
  onApply: (p: ReportPeriod) => void;
}) {
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to && to <= today && daysBetween(from, to) <= 400;
  return (
    <Dialog
      title="Pick your own dates"
      subtitle="Up to 400 days."
      onClose={onClose}
      width={480}
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>Cancel</button>
          <button type="button" className={r.btnPrimary} disabled={!ok} onClick={() => onApply(customPeriod(from, to))}>Show statements</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="space-y-1.5">
          <span className={r.label}>From</span>
          <input type="date" className={fieldClass} value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className={r.label}>To</span>
          <input type="date" className={fieldClass} value={to} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {!ok && from && to ? <p className={cx(r.small, r.red, 'mt-3')}>Pick a start before the end, no later than today, up to 400 days.</p> : null}
    </Dialog>
  );
}

export function StatementsPage({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const today = jamaicaDay(new Date().toISOString());
  const [state, setState] = useState<Saved>(() => loadSaved(today));
  const [custom, setCustom] = useState(false);
  const [exporting, setExporting] = useState(false);
  const qc = useQueryClient();

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      // private mode: the view just isn't remembered
    }
  }, [state]);

  const { tab, period } = state;
  const pl = useProfitLoss(period);
  const cf = useCashFlow(period, tab === 'cf');
  const asAt = period.to > today ? today : period.to;
  const go = (page: string) => (page === 'fs-setup' ? setState((s) => ({ ...s, tab: 'setup' })) : onNavigate?.(page));
  const refreshing = pl.isFetching || cf.isFetching;
  const refresh = () => void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] || '').startsWith('fs-') });
  const cmp = comparePeriod(period, today);
  const nextDisabled = period.kind === 'custom' || period.fullTo >= today;

  const setKind = (k: Kind) => {
    if (k === 'custom') {
      setCustom(true);
      return;
    }
    setState((s) => ({ ...s, period: periodContaining(k, s.period.to, today) }));
  };
  const step = (dir: -1 | 1) => setState((s) => ({ ...s, period: shiftPeriod(s.period, dir, today) }));

  return (
    <div className={r.page} data-testid="statements-page">
      <main className={cx(r.main, 'pb-28 sm:pb-8')}>
        <section className="space-y-5">
          <nav className="flex items-center gap-2">
            <button type="button" className={r.btn} onClick={() => onNavigate?.('business-finance')}>
              <ArrowLeft className="w-4 h-4" /> Business Finance
            </button>
            <span className={cx(r.small, r.muted)}>› Statements</span>
          </nav>

          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <span className={cx('w-12 h-12 rounded-xl inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                <FileBarChart className="w-6 h-6" />
              </span>
              <div>
                <h1 className={r.h1}>Statements</h1>
                <p className={cx(r.body, r.muted)}>Your business in the reports a bank or accountant asks for.</p>
              </div>
            </div>

            <div className="flex flex-col items-start lg:items-end gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <Segmented<Kind> value={period.kind === 'week' ? 'month' : (period.kind as Kind)} options={KINDS} onChange={setKind} />
                <div className="inline-flex items-center gap-1">
                  <button type="button" className={r.round} aria-label="Previous period" onClick={() => step(-1)} disabled={period.kind === 'custom'}>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className={cx(r.label, 'px-2 min-w-[120px] text-center')} data-testid="statements-period">
                    {periodTitle(period)}
                  </span>
                  <button type="button" className={r.round} aria-label="Next period" onClick={() => step(1)} disabled={nextDisabled}>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
                <button type="button" className={r.btn} onClick={refresh} disabled={refreshing}>
                  <RefreshCw className={cx('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
                </button>
                <button type="button" className={r.btnPrimary} onClick={() => setExporting(true)} data-testid="statements-export">
                  <Download className="w-4 h-4" /> Export
                </button>
              </div>
              <p className={cx(r.small, r.muted)}>
                {tab === 'bs'
                  ? `As at ${dayLabel(asAt)} ${asAt.slice(0, 4)}`
                  : tab === 'proj'
                    ? 'The next 12 months · from your last 12 weeks'
                    : `${rangeLabel(period.from, period.to)} · compared with ${periodTitle(cmp).replace(' so far', '')}`}
              </p>
            </div>
          </div>

          <div className="-mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto border-b border-[#c7c4d8] dark:border-[#2a2a35]">
            <div role="tablist" className="flex items-center gap-6">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => setState((s) => ({ ...s, tab: t.key }))}
                  className={cx(
                    'min-h-[44px] -mb-px border-b-2 text-[14px] font-medium whitespace-nowrap transition-colors',
                    tab === t.key
                      ? 'border-[#4f46e5] text-[#3525cd] dark:text-[#a5b4fc] dark:border-[#818cf8]'
                      : 'border-transparent text-[#131b2e] hover:text-[#3525cd] dark:text-[#f8fafc]',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </section>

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

      {custom ? (
        <CustomDialog
          period={period}
          today={today}
          onClose={() => setCustom(false)}
          onApply={(p) => {
            setCustom(false);
            setState((s) => ({ ...s, period: p }));
          }}
        />
      ) : null}
    </div>
  );
}

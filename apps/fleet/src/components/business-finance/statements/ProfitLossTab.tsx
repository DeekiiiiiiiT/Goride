/** Statements → Profit & Loss (Stitch Screens 1, 18, 20). */
import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, ChevronRight, TrendingUp, Wallet, Banknote } from 'lucide-react';
import { dayLabel, type PnlLine, type PnlSection } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r } from '../../reports/reportsUi';
import type { ProfitLossReport, StatementStatus } from './statementsApi';
import { DepreciationPanel } from './DepreciationPanel';

function signed(v: number | null): string {
  if (v == null) return '—';
  return v < -0.005 ? `−${jmd(Math.abs(v))}` : jmd(v);
}

export function StatusChip({ status }: { status: StatementStatus }) {
  if (status.state === 'draft') return <Chip tone="amber">• Draft</Chip>;
  if (status.state === 'in_progress') return <Chip tone="amber">• In progress</Chip>;
  if (status.state === 'checked') return <Chip tone="green">• Final</Chip>;
  return null;
}

export function DraftBanner({ status, onNavigate }: { status: StatementStatus; onNavigate?: (page: string) => void }) {
  if (status.state !== 'draft' && status.state !== 'in_progress') return null;
  const text =
    status.state === 'draft'
      ? `${status.openWeeks.length === 1 ? '1 week is' : `${status.openWeeks.length} weeks are`} not closed yet (from ${dayLabel(status.openWeeks[0])}). Numbers can still change.`
      : 'This period is not over yet. Numbers will change as weeks close.';
  return (
    <div
      className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:bg-[#3a2a0a] dark:border-[#78350f]"
      data-testid="statements-draft-banner"
    >
      <p className={cx(r.body, r.amber, 'flex items-center gap-2')}>
        <CalendarDays className="w-4 h-4 shrink-0" />
        <span><strong>Draft</strong> · {text}</span>
      </p>
      {status.state === 'draft' ? (
        <button type="button" className={r.btn} onClick={() => onNavigate?.('week-reconciliation')}>
          Open Week Reconciliation
        </button>
      ) : null}
    </div>
  );
}

function StatCard({ label, value, sub, icon, tone, draft, accent }: {
  label: string;
  value: string;
  sub: React.ReactNode;
  icon: React.ReactNode;
  tone: 'indigo' | 'green' | 'grey';
  draft: boolean;
  accent: string;
}) {
  return (
    <div className={cx(r.card, 'p-4 sm:p-5 border-t-4')} style={{ borderTopColor: accent }}>
      <div className="flex items-start justify-between gap-2">
        <p className={cx(r.label, r.muted)}>{label}</p>
        {draft ? <Chip tone="amber">Draft</Chip> : <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center', r.tone[tone])}>{icon}</span>}
      </div>
      <p className={cx(r.cardNumber, 'mt-3', tone === 'green' && r.green)}>{value}</p>
      <p className={cx(r.small, r.muted, 'mt-1')}>{sub}</p>
    </div>
  );
}

function LineRow({ line, showCompare, onNavigate, onDepreciation }: { line: PnlLine; showCompare: boolean; onNavigate?: (page: string) => void; onDepreciation?: () => void }) {
  const open = line.key === 'depreciation' && line.amount != null && onDepreciation
    ? onDepreciation
    : line.page ? () => onNavigate?.(line.page as string) : undefined;
  return (
    <tr
      className={cx(r.row, open && 'cursor-pointer hover:bg-[#f2f3ff] dark:hover:bg-[#1f1f2a]')}
      onClick={open}
      data-testid={`pnl-line-${line.key}`}
    >
      <td className={cx(r.td, 'first:pl-5 sm:first:pl-6')}>
        <span className="block">{line.label}</span>
        {line.note ? <span className={cx(r.small, r.muted, 'block')}>{line.note}</span> : null}
      </td>
      <td className={cx(r.td, 'text-right whitespace-nowrap', line.amount == null && r.faint)}>{signed(line.amount)}</td>
      {showCompare ? <td className={cx(r.td, 'text-right whitespace-nowrap hidden sm:table-cell', r.muted)}>{signed(line.compare)}</td> : null}
      <td className={cx(r.td, 'w-10 pr-4 text-right')}>
        {open ? (
          <button type="button" className="inline-flex items-center justify-center w-11 h-11 -my-2 rounded-full hover:bg-[#eaedff]" aria-label={`Open ${line.label}`}>
            <ChevronRight className={cx('w-4 h-4', r.muted)} />
          </button>
        ) : null}
      </td>
    </tr>
  );
}

function SectionRows({ s, showCompare, last, margin, onNavigate, onDepreciation }: {
  s: PnlSection;
  showCompare: boolean;
  last: boolean;
  margin: number | null;
  onNavigate?: (page: string) => void;
  onDepreciation?: () => void;
}) {
  return (
    <tbody>
      <tr>
        <td colSpan={4} className={cx('pt-6 pb-2 pl-5 sm:pl-6 uppercase tracking-[0.06em]', r.xs, r.muted)}>{s.title}</td>
      </tr>
      {s.lines.map((l) => (
        <LineRow key={l.key} line={l} showCompare={showCompare} onNavigate={onNavigate} onDepreciation={onDepreciation} />
      ))}
      <tr className={cx(last ? 'border-t-2 border-[#c7c4d8] dark:border-[#2a2a35]' : 'bg-[#f2f3ff] dark:bg-[#1f1f2a]', r.row)} data-testid={`pnl-total-${s.total.key}`}>
        <td className={cx(r.td, 'first:pl-5 sm:first:pl-6 font-semibold', last && 'text-[16px] py-4')}>{s.total.label}</td>
        <td className={cx(r.td, 'text-right font-semibold whitespace-nowrap', last && 'text-[16px] py-4', last && s.total.amount >= 0 && r.green, s.total.amount < 0 && r.red)}>
          {last && margin != null ? <span className="mr-2 align-middle"><Chip tone={margin >= 0 ? 'green' : 'red'}>{margin}% margin</Chip></span> : null}
          {signed(s.total.amount)}
        </td>
        {showCompare ? <td className={cx(r.td, 'text-right font-semibold whitespace-nowrap hidden sm:table-cell')}>{signed(s.total.compare)}</td> : null}
        <td className={r.td} />
      </tr>
    </tbody>
  );
}

export function ProfitLossTab({ query, onNavigate, onOpenNotes }: {
  query: UseQueryResult<ProfitLossReport>;
  onNavigate?: (page: string) => void;
  onOpenNotes: () => void;
}) {
  const [mobileCompare, setMobileCompare] = useState(false);
  const [depOpen, setDepOpen] = useState(false);
  if (query.isLoading) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardSkeleton lines={8} />
      </section>
    );
  }
  if (query.isError || !query.data) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardError title="Profit & Loss" error={query.error} onRetry={() => void query.refetch()} />
      </section>
    );
  }
  const d = query.data;
  const s = d.statement;
  const draft = d.status.state === 'draft';
  const empty = Math.abs(s.revenue) < 0.005 && s.sections.every((x) => x.lines.every((l) => Math.abs(l.amount ?? 0) < 0.005));
  const periodShort = d.title.replace(' so far', '');
  const compareShort = d.compare.title.replace(' so far', '');

  return (
    <section className="space-y-5" data-testid="statements-pnl">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Profit &amp; Loss</h2>
          <StatusChip status={d.status} />
        </div>
        <p className={cx(r.body, r.muted)}>
          Income Statement
          {d.status.state === 'checked' ? ` · every week in ${periodShort} is closed` : ''}
        </p>
      </div>

      <DraftBanner status={d.status} onNavigate={onNavigate} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Revenue"
          value={jmd(s.revenue)}
          sub={s.revenueChangePercent == null ? 'Fares after platform fees, plus tips' : `${s.revenueChangePercent >= 0 ? '+' : '−'}${Math.abs(s.revenueChangePercent)}% vs ${compareShort}`}
          icon={<Banknote className="w-4 h-4" />}
          tone="indigo"
          draft={draft}
          accent="#4f46e5"
        />
        <StatCard
          label="Gross profit"
          value={jmd(s.grossProfit)}
          sub={s.grossMarginPercent == null ? 'After drivers, fuel and tolls' : `${s.grossMarginPercent}% of revenue · after drivers, fuel and tolls`}
          icon={<Wallet className="w-4 h-4" />}
          tone="indigo"
          draft={draft}
          accent="#3525cd"
        />
        <StatCard
          label="Profit before depreciation"
          value={jmd(s.beforeDepreciation)}
          sub="What the Overview shows as profit"
          icon={<TrendingUp className="w-4 h-4" />}
          tone="grey"
          draft={draft}
          accent="#777587"
        />
        <StatCard
          label="Profit before tax"
          value={jmd(s.profitBeforeTax)}
          sub={s.carsSetUp ? `${s.marginPercent ?? 0}% margin · after depreciation and interest` : 'Depreciation shows once your cars have a price'}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
          draft={draft}
          accent="#006c4a"
        />
      </div>

      {empty ? (
        <section className={cx(r.card, 'p-8 text-center')} data-testid="statements-pnl-empty">
          <p className={r.h3}>Nothing recorded for {periodShort}</p>
          <p className={cx(r.body, r.muted, 'mt-1')}>Pick another month, or close a week in Week Reconciliation.</p>
        </section>
      ) : (
        <section className={cx(r.card, 'overflow-hidden')}>
          <div className="sm:hidden flex justify-end p-3 border-b border-[#c7c4d8]/60">
            <button type="button" className={r.btn} onClick={() => setMobileCompare((v) => !v)}>
              {mobileCompare ? `Show ${periodShort}` : 'Compare'}
            </button>
          </div>
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#c7c4d8] dark:border-[#2a2a35]">
                <th className={cx(r.th, 'first:pl-5 sm:first:pl-6 uppercase tracking-[0.06em]')}>Line item</th>
                <th className={cx(r.th, 'text-right')}>{mobileCompare ? <span className="sm:hidden">{compareShort}</span> : null}<span className={mobileCompare ? 'hidden sm:inline' : ''}>{periodShort}</span></th>
                <th className={cx(r.th, 'text-right hidden sm:table-cell')}>{compareShort}</th>
                <th className={r.th} />
              </tr>
            </thead>
            {s.sections.map((sec, i) => (
              <SectionRows
                key={sec.key}
                s={mobileCompare ? mobileSwap(sec) : sec}
                showCompare
                last={i === s.sections.length - 1}
                margin={i === s.sections.length - 1 && s.carsSetUp ? s.marginPercent : null}
                onNavigate={onNavigate}
                onDepreciation={mobileCompare ? undefined : () => setDepOpen(true)}
              />
            ))}
          </table>
        </section>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className={cx(r.small, r.muted)}>Tax is not worked out by Roam. Give this statement to your accountant.</p>
        <button type="button" className={r.btn} onClick={onOpenNotes}>Read the notes</button>
      </div>
      {depOpen ? (
        <DepreciationPanel period={d.period} title={periodShort} onOpenSetup={() => onNavigate?.('fs-setup')} onClose={() => setDepOpen(false)} />
      ) : null}
    </section>
  );
}

/** Phone "Compare": show the compare period's numbers in the one visible column. */
function mobileSwap(sec: PnlSection): PnlSection {
  return {
    ...sec,
    lines: sec.lines.map((l) => ({ ...l, amount: l.compare, compare: l.amount })),
    total: { ...sec.total, amount: sec.total.compare ?? 0, compare: sec.total.amount },
  };
}

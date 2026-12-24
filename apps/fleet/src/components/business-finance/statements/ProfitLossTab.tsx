/** Statements → Profit & Loss (Stitch Screens 1, 18, 20). */
import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, ChevronRight, TrendingUp, Wallet, Banknote } from 'lucide-react';
import { dayLabel, type PnlLine, type PnlSection } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r, StatTile } from './stLook';
import { useIsCompact } from '../../ui/use-mobile';
import type { ProfitLossReport, StatementStatus } from './statementsApi';
import { DepreciationPanel } from './DepreciationPanel';
import { NotOnPhone, PhoneAlert, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard, PhoneRowGroup } from '../PhoneRow';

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
    <PhoneAlert
      id="statements-draft"
      tone="warning"
      title={`Draft · ${text}`}
      actionLabel={status.state === 'draft' ? 'Open Week Reconciliation' : undefined}
      onAction={status.state === 'draft' ? () => onNavigate?.('week-reconciliation') : undefined}
    >
    <div
      className={cx(r.warn, 'flex flex-col sm:flex-row sm:items-center justify-between gap-3')}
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
    </PhoneAlert>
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
    <StatTile
      label={label}
      value={value}
      sub={sub}
      icon={icon}
      tone={tone}
      accent={accent}
      valueClass={tone === 'green' ? r.green : undefined}
      badge={draft ? <Chip tone="amber">Draft</Chip> : undefined}
    />
  );
}

function LineRow({ line, showCompare, onNavigate, onDepreciation }: { line: PnlLine; showCompare: boolean; onNavigate?: (page: string) => void; onDepreciation?: () => void }) {
  const open = line.key === 'depreciation' && line.amount != null && onDepreciation
    ? onDepreciation
    : line.page ? () => onNavigate?.(line.page as string) : undefined;
  return (
    <tr
      className={cx(r.row, open && 'cursor-pointer hover:bg-[#f8f9fe] dark:hover:bg-slate-800/60')}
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
          <button type="button" className="inline-flex items-center justify-center w-11 h-11 -my-2 rounded-full hover:bg-[#f5f6fe] dark:hover:bg-slate-800" aria-label={`Open ${line.label}`}>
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
        <td colSpan={4} className={cx('pt-6 pb-2 pl-5 sm:pl-6', r.label)}>{s.title}</td>
      </tr>
      {s.lines.map((l) => (
        <LineRow key={l.key} line={l} showCompare={showCompare} onNavigate={onNavigate} onDepreciation={onDepreciation} />
      ))}
      <tr className={cx(last ? 'border-t-2 border-[#e2e8f0] dark:border-slate-700' : 'bg-[#f5f6fe] dark:bg-slate-800/60', r.row)} data-testid={`pnl-total-${s.total.key}`}>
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

/** Phone: one card per section; each linked row has its own named button (never a wide table). */
function PhoneSection({ s, last, margin, onNavigate, onDepreciation }: {
  s: PnlSection;
  last: boolean;
  margin: number | null;
  onNavigate?: (page: string) => void;
  onDepreciation?: () => void;
}) {
  return (
    <section className={cx(r.card, 'p-5')} data-testid={`pnl-section-${s.key}`}>
      <h3 className={cx(r.h3, 'mb-1')}>{s.title}</h3>
      <div className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
        {s.lines.map((line) => {
          const open = line.key === 'depreciation' && line.amount != null && onDepreciation
            ? onDepreciation
            : line.page ? () => onNavigate?.(line.page as string) : undefined;
          return (
            <div key={line.key} className="py-3.5" data-testid={`pnl-line-${line.key}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={cx(r.body, 'font-medium')}>{line.label}</p>
                  {line.note ? <p className={cx(r.small, r.muted, 'mt-0.5')}>{line.note}</p> : null}
                </div>
                <p className={cx(r.body, 'font-semibold tabular-nums whitespace-nowrap shrink-0', line.amount == null && r.faint, (line.amount ?? 0) < -0.005 && r.red)}>{signed(line.amount)}</p>
              </div>
              {open ? (
                <button type="button" className={cx(r.btnSmall, 'mt-2')} onClick={open}>
                  Open {line.label} <ChevronRight className="w-4 h-4" aria-hidden />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1 pt-3.5 border-t border-[#e2e8f0] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2" data-testid={`pnl-total-${s.total.key}`}>
        <span className={cx(last ? 'text-[16px]' : 'text-[15px]', 'font-bold')}>{s.total.label}</span>
        <span className="flex items-center gap-2">
          {last && margin != null ? <Chip tone={margin >= 0 ? 'green' : 'red'}>{margin}% margin</Chip> : null}
          <span className={cx(last ? 'text-[16px]' : 'text-[15px]', 'font-bold tabular-nums', last && s.total.amount >= 0 && r.green, s.total.amount < 0 && r.red)}>{signed(s.total.amount)}</span>
        </span>
      </div>
    </section>
  );
}

/** Phone: the whole statement as one card of compact rows; a row with something behind it opens on a tap. */
function PhoneStatement({ sections, title, margin, notes, compare, onNavigate, onDepreciation }: {
  sections: PnlSection[];
  title: string;
  margin: number | null;
  /** A quiet line under a total, by its key. */
  notes: Record<string, string | undefined>;
  compare: React.ReactNode;
  onNavigate?: (page: string) => void;
  onDepreciation?: () => void;
}) {
  return (
    <PhoneRowCard>
      <div className="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
        <span className="text-[15px] font-bold text-[#0b1026]">{title}</span>
        {compare}
      </div>
      {sections.map((s, i) => {
        const last = i === sections.length - 1;
        return (
          <div key={s.key} className="divide-y divide-[#f0f2f8]" data-testid={`pnl-section-${s.key}`}>
            <PhoneRowGroup>{s.title}</PhoneRowGroup>
            {s.lines.map((line) => {
              const open = line.key === 'depreciation' && line.amount != null && onDepreciation
                ? onDepreciation
                : line.page ? () => onNavigate?.(line.page as string) : undefined;
              return (
                <PhoneRow
                  key={line.key}
                  testId={`pnl-line-${line.key}`}
                  title={line.label}
                  sub={line.note}
                  value={signed(line.amount)}
                  valueClass={line.amount == null ? r.faint : line.amount < -0.005 ? r.red : undefined}
                  openLabel={`Open ${line.label}`}
                  onOpen={open}
                />
              );
            })}
            <PhoneRow
              testId={`pnl-total-${s.total.key}`}
              bold
              title={s.total.label}
              sub={notes[s.total.key]}
              value={signed(s.total.amount)}
              valueClass={cx(last && s.total.amount >= 0 && r.green, s.total.amount < 0 && r.red)}
              under={last && margin != null ? <Chip tone={margin >= 0 ? 'green' : 'red'}>{margin}% margin</Chip> : undefined}
            />
          </div>
        );
      })}
    </PhoneRowCard>
  );
}

export function ProfitLossTab({ query, onNavigate, onOpenNotes }: {
  query: UseQueryResult<ProfitLossReport>;
  onNavigate?: (page: string) => void;
  onOpenNotes: () => void;
}) {
  const [mobileCompare, setMobileCompare] = useState(false);
  const [depOpen, setDepOpen] = useState(false);
  const phone = useIsCompact();
  const onPhone = usePhoneFrame() !== null;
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
      <NotOnPhone><div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Profit &amp; Loss</h2>
          <StatusChip status={d.status} />
        </div>
        <p className={cx(r.body, r.muted)}>
          Income Statement
          {d.status.state === 'checked' ? ` · every week in ${periodShort} is closed` : ''}
        </p>
      </div></NotOnPhone>

      <DraftBanner status={d.status} onNavigate={onNavigate} />

      <PhoneStats
        items={[
          { label: s.revenueChangePercent == null ? 'Revenue' : `Revenue · ${s.revenueChangePercent >= 0 ? '+' : '−'}${Math.abs(s.revenueChangePercent)}%`, value: jmd(s.revenue) },
          { label: 'Profit before tax', value: signed(s.profitBeforeTax), tone: s.profitBeforeTax >= 0 ? 'good' : 'bad' },
        ]}
      >
      <div className="fit-2 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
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
          accent="#4338ca"
        />
        <StatCard
          label="Profit before depreciation"
          value={jmd(s.beforeDepreciation)}
          sub="What the Overview shows as profit"
          icon={<TrendingUp className="w-4 h-4" />}
          tone="grey"
          draft={draft}
          accent="#94a3b8"
        />
        <StatCard
          label="Profit before tax"
          value={jmd(s.profitBeforeTax)}
          sub={s.carsSetUp ? `${s.marginPercent ?? 0}% margin · after depreciation and interest` : 'Depreciation shows once your cars have a price'}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
          draft={draft}
          accent="#059669"
        />
      </div>
      </PhoneStats>

      {empty ? (
        <section className={cx(r.card, 'p-8 text-center')} data-testid="statements-pnl-empty">
          <p className={r.h3}>Nothing recorded for {periodShort}</p>
          <p className={cx(r.body, r.muted, 'mt-1')}>Pick another month, or close a week in Week Reconciliation.</p>
        </section>
      ) : onPhone ? (
        <PhoneStatement
          sections={mobileCompare ? s.sections.map(mobileSwap) : s.sections}
          title={mobileCompare ? compareShort : periodShort}
          margin={s.carsSetUp && !mobileCompare ? s.marginPercent : null}
          notes={mobileCompare || s.grossMarginPercent == null ? {} : { grossProfit: `${s.grossMarginPercent}% of revenue` }}
          compare={
            <button type="button" className={cx(r.btnSmall, 'min-h-[48px]')} aria-pressed={mobileCompare} onClick={() => setMobileCompare((v) => !v)}>
              {mobileCompare ? `Show ${periodShort}` : `Compare ${compareShort}`}
            </button>
          }
          onNavigate={onNavigate}
          onDepreciation={mobileCompare ? undefined : () => setDepOpen(true)}
        />
      ) : phone ? (
        <div className="space-y-4">
          {mobileCompare ? (
            <p className={cx(r.info, r.small, r.indigo, 'font-semibold')}>Showing {compareShort}. Tap "Show {periodShort}" to go back.</p>
          ) : null}
          {s.sections.map((sec, i) => (
            <PhoneSection
              key={sec.key}
              s={mobileCompare ? mobileSwap(sec) : sec}
              last={i === s.sections.length - 1}
              margin={i === s.sections.length - 1 && s.carsSetUp && !mobileCompare ? s.marginPercent : null}
              onNavigate={onNavigate}
              onDepreciation={mobileCompare ? undefined : () => setDepOpen(true)}
            />
          ))}
          <button type="button" className={cx(r.btn, 'w-full')} aria-pressed={mobileCompare} onClick={() => setMobileCompare((v) => !v)}>
            {mobileCompare ? `Show ${periodShort}` : 'Compare'}
          </button>
        </div>
      ) : (
        <section className={cx(r.card, 'overflow-hidden')}>
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#e9ecf5] dark:border-slate-800">
                <th className={cx(r.th, 'first:pl-5 sm:first:pl-6')}>Line item</th>
                <th className={cx(r.th, 'text-right')}>{periodShort}</th>
                <th className={cx(r.th, 'text-right')}>{compareShort}</th>
                <th className={r.th} />
              </tr>
            </thead>
            {s.sections.map((sec, i) => (
              <SectionRows
                key={sec.key}
                s={sec}
                showCompare
                last={i === s.sections.length - 1}
                margin={i === s.sections.length - 1 && s.carsSetUp ? s.marginPercent : null}
                onNavigate={onNavigate}
                onDepreciation={() => setDepOpen(true)}
              />
            ))}
          </table>
        </section>
      )}

      <PhoneHelp text="Tax is not worked out by Roam. Give this statement to your accountant.">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className={cx(r.small, r.muted)}>Tax is not worked out by Roam. Give this statement to your accountant.</p>
        <button type="button" className={cx(r.btn, 'max-sm:w-full')} onClick={onOpenNotes}>Read the notes</button>
      </div>
      </PhoneHelp>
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

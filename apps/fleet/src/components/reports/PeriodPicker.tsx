/** Reports — period picker (Stitch Screen 8 + review fixes). */
import { useState } from 'react';
import { customPeriod, daysBetween, periodContaining, periodTitle, rangeLabel, shiftPeriod, type ReportPeriod, type ReportPeriodKind } from '@roam/finance-core';
import { usePeriodList, type CompareMode, type PeriodListItem } from './reportsApi';

/** A list row; status is null when the list was built in the app. */
type Row = Omit<PeriodListItem, 'status'> & { status: PeriodListItem['status'] | null };
import { Dialog, fieldClass, Segmented } from './Overlay';
import { CardError, CardSkeleton, Chip, cx, r } from './reportsUi';

const KINDS: Array<{ value: ReportPeriodKind; label: string }> = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
  { value: 'custom', label: 'Custom' },
];

/**
 * The last periods of a kind, built in the app. Used when the server list can't be read
 * (people without Reports access on Fuel / Analytics pages): same periods, no Checked label.
 */
function localPeriods(kind: Exclude<ReportPeriodKind, 'custom'>, today: string): Row[] {
  const count = kind === 'week' ? 16 : kind === 'month' ? 13 : kind === 'quarter' ? 8 : 4;
  const out: Row[] = [];
  let p = periodContaining(kind, today, today);
  for (let i = 0; i < count; i++) {
    out.push({ ...p, title: periodTitle(p), status: null });
    p = shiftPeriod(p, -1, today);
  }
  return out;
}

export function PeriodPicker({
  period,
  compare,
  today,
  onClose,
  onApply,
  showCompare = true,
  applyLabel = 'Show report',
}: {
  period: ReportPeriod;
  compare: CompareMode;
  today: string;
  onClose: () => void;
  onApply: (p: ReportPeriod, compare: CompareMode) => void;
  /** Hide 'Compare with' where nothing is compared (e.g. fuel Transaction Logs). */
  showCompare?: boolean;
  applyLabel?: string;
}) {
  const [kind, setKind] = useState<ReportPeriodKind>(period.kind);
  const [picked, setPicked] = useState<ReportPeriod | null>(period.kind === 'custom' ? null : period);
  const [from, setFrom] = useState(period.kind === 'custom' ? period.from : '');
  const [to, setTo] = useState(period.kind === 'custom' ? period.to : '');
  const [cmp, setCmp] = useState<CompareMode>(compare);
  const list = usePeriodList(kind === 'custom' ? 'month' : kind, kind !== 'custom');
  const items: Row[] | undefined = list.data ?? (list.isError && kind !== 'custom' ? localPeriods(kind, today) : undefined);

  const customOk = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to && to <= today && daysBetween(from, to) <= 400;
  const choice: ReportPeriod | null = kind === 'custom' ? (customOk ? customPeriod(from, to) : null) : picked && picked.kind === kind ? picked : null;

  return (
    <Dialog
      title="Choose a period"
      onClose={onClose}
      width={640}
      testId="reports-period-picker"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={r.btnPrimary} disabled={!choice} onClick={() => choice && onApply(choice, cmp)}>
            {applyLabel}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Segmented
          value={kind}
          options={KINDS}
          onChange={(k) => {
            setKind(k);
            if (k !== 'custom') setPicked(periodContaining(k, today, today));
          }}
        />

        {kind === 'custom' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <span className={r.label}>From</span>
              <input type="date" className={fieldClass} value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="space-y-1.5">
              <span className={r.label}>To</span>
              <input type="date" className={fieldClass} value={to} max={today} onChange={(e) => setTo(e.target.value)} />
            </label>
            {from && to && !customOk ? (
              <p className={cx(r.small, r.red, 'sm:col-span-2')}>Pick a start day on or before the end day, not after today, and no more than 400 days apart.</p>
            ) : null}
          </div>
        ) : list.isLoading && !items ? (
          <CardSkeleton lines={5} />
        ) : !items ? (
          <CardError title="The list of periods" error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <div className="md:max-h-[360px] md:overflow-y-auto -mx-1 px-1 space-y-1.5">
            {items.map((it) => {
              const sel = choice && choice.from === it.from && choice.kind === it.kind;
              const chip = !it.status ? null :
                it.status.state === 'checked' ? (
                  <Chip tone="green">Checked</Chip>
                ) : it.status.state === 'draft' ? (
                  <Chip tone="amber">
                    {it.status.openWeeks.length === 1 ? '1 week not closed' : `${it.status.openWeeks.length} weeks not closed`}
                  </Chip>
                ) : it.status.state === 'in_progress' ? (
                  <Chip tone="amber">In progress</Chip>
                ) : (
                  <Chip tone="grey">No weeks yet</Chip>
                );
              return (
                <button
                  key={`${it.kind}-${it.from}`}
                  type="button"
                  onClick={() => setPicked({ kind: it.kind, from: it.from, to: it.to, fullTo: it.fullTo })}
                  aria-pressed={Boolean(sel)}
                  className={cx(
                    'w-full min-h-[56px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-left transition-colors',
                    sel
                      ? 'bg-[#e2dfff]/60 border-[#4f46e5] dark:bg-[#1e1b4b] dark:border-[#818cf8]'
                      : 'bg-[#ffffff] border-[#c7c4d8]/70 hover:bg-[#f2f3ff] dark:bg-[#16161f] dark:border-[#2a2a35]',
                  )}
                >
                  <div className="min-w-0">
                    <div className={r.label}>{it.title}</div>
                    <div className={cx(r.xs, r.muted)}>{rangeLabel(it.from, it.to)}</div>
                  </div>
                  {chip}
                </button>
              );
            })}
          </div>
        )}

        {showCompare ? (
        <label className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <span className={cx(r.label, 'shrink-0')}>Compare with</span>
          <select className={cx(fieldClass, 'sm:max-w-[260px]')} value={cmp} onChange={(e) => setCmp(e.target.value as CompareMode)}>
            <option value="before">The period before</option>
            <option value="last_year">Same period last year</option>
            <option value="none">None</option>
          </select>
        </label>
        ) : null}
      </div>
    </Dialog>
  );
}

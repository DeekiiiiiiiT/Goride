/**
 * Bank & Cards → Deposits (Stitch phone screens 15, 57). The old Bank Deposits page restyled:
 * same expected sums (utils/fleetBankReceive), same confirm writes (fleet-bank-confirms),
 * same Confirm / Enter amount / Edit / Undo and "Show older weeks". Driver Settlements,
 * the Overview and the wallet snapshot read these confirms, so nothing about them changes.
 * Phone: number cards stacked, week cards with an age chip; desktop keeps the table.
 */
import React from 'react';
import { toast } from 'sonner';
import { addDays, format, parseISO } from 'date-fns';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../../../services/api';
import {
  fleetBankDisplayStatus,
  fleetBankPlatformLabel,
  fleetBankReceiveRowKey,
  type FleetBankPlatform,
  type FleetBankReceiveRow,
} from '../../../utils/fleetBankReceive';
import { ledgerFetchErrorCopy } from '../../../utils/ledgerRangeError';
import { useAuth } from '../../auth/AuthContext';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { todayYmd } from '../simple/hub/hubUi';
import { jd } from '../bfLook';
import { DEPOSIT_STEP_WEEKS, defaultDepositBounds, useDepositWeeks } from './bankCardsData';
import { errText } from './bcParts';
import { BcChip, BcSheet, LoadError, NumberCard, SkeletonRows, bc, btn, inputCls, labelCls, rowBtn } from './bcLook';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFilters, PhoneStats } from '../../phone/PhoneStats';

type View = 'waiting' | 'done' | 'all';
const PLATFORMS: FleetBankPlatform[] = ['uber', 'roam', 'indrive'];

function weekRange(mondayYmd: string): string {
  const end = format(addDays(parseISO(mondayYmd), 6), 'yyyy-MM-dd');
  return `${dayLabel(mondayYmd)} – ${dayLabel(end)}`;
}

/** How long a payout has waited since its week ended, flagged at 30 / 60 / 90 days (RECON-05, RECON-08). */
function WaitAge({ weekStartYmd }: { weekStartYmd: string }) {
  const end = addDays(parseISO(weekStartYmd), 6);
  const days = Math.floor((parseISO(todayYmd()).getTime() - end.getTime()) / 86_400_000);
  if (days < 1) return null;
  const tone = days >= 90 ? 'rose' : days >= 30 ? 'amber' : 'neutral';
  return (
    <BcChip tone={tone} testId="deposit-wait-age">
      {days >= 90 ? 'Over 90 days' : days >= 60 ? 'Over 60 days' : days >= 30 ? 'Over 30 days' : `${days} day${days === 1 ? '' : 's'}`}
    </BcChip>
  );
}

function StatusChip({ row }: { row: FleetBankReceiveRow }) {
  const display = fleetBankDisplayStatus(row);
  return (
    <BcChip
      tone={display === 'needs_statement' ? 'violet' : display === 'statement_matched' ? 'emerald' : 'neutral'}
      title={row.statementFileName || undefined}
    >
      {display === 'needs_statement' ? 'Waiting for statement' : display === 'statement_matched' ? 'From statement' : 'Entered by hand · not proven yet'}
    </BcChip>
  );
}

function variance(row: FleetBankReceiveRow): string {
  return row.variance == null ? '—' : jd(row.variance, { sign: 'always' });
}

export function DepositsTab({
  canEdit,
  initialWeekFrom,
  initialWeekTo,
  focusWeek,
  onWaitingCount,
}: {
  canEdit: boolean;
  initialWeekFrom?: string;
  initialWeekTo?: string;
  focusWeek?: string | null;
  onWaitingCount?: (n: number) => void;
}) {
  const { organizationId } = useAuth();
  const onPhone = usePhoneFrame() !== null;
  const [lookback, setLookback] = React.useState(DEPOSIT_STEP_WEEKS);
  const bounds = React.useMemo(() => defaultDepositBounds(lookback), [lookback]);
  const fromMonday = initialWeekFrom && lookback === DEPOSIT_STEP_WEEKS ? initialWeekFrom : bounds.fromMonday;
  const toMonday = initialWeekTo || bounds.toMonday;
  const weeks = useDepositWeeks(fromMonday, toMonday);
  const [view, setView] = React.useState<View>(focusWeek ? 'all' : 'waiting');
  const [savingKey, setSavingKey] = React.useState<string | null>(null);
  const [enterRow, setEnterRow] = React.useState<FleetBankReceiveRow | null>(null);

  const rows = weeks.rows;
  const waiting = rows.filter((r) => r.status !== 'confirmed');
  const done = rows.filter((r) => r.status === 'confirmed');
  React.useEffect(() => onWaitingCount?.(waiting.length), [waiting.length, onWaitingCount]);
  const shown = (view === 'waiting' ? waiting : view === 'done' ? done : rows)
    .slice()
    .sort((a, b) => b.weekStartYmd.localeCompare(a.weekStartYmd) || a.platform.localeCompare(b.platform));

  const byPlatform = (list: FleetBankReceiveRow[], pick: (r: FleetBankReceiveRow) => number) =>
    PLATFORMS.map((p) => `${fleetBankPlatformLabel(p)} ${jd(list.filter((r) => r.platform === p).reduce((t, r) => t + pick(r), 0))}`).join(' · ');
  const expected = rows.reduce((t, r) => t + (r.expected ?? 0), 0);
  const received = done.reduce((t, r) => t + (r.amountReceived ?? 0), 0);
  const waitingSum = waiting.reduce((t, r) => t + (r.expected ?? 0), 0);
  const diffRows = done.filter((r) => r.variance != null && Math.abs(r.variance) > 0.005);
  const diff = diffRows.reduce((t, r) => t + (r.variance ?? 0), 0);
  const diffHint =
    diffRows.length === 0
      ? 'Every confirmed week matches'
      : diffRows.length === 1
        ? `${fleetBankPlatformLabel(diffRows[0].platform)}, week of ${dayLabel(diffRows[0].weekStartYmd)}`
        : `${diffRows.length} weeks differ`;

  async function saveConfirm(row: FleetBankReceiveRow, amountReceived: number, method: 'manual' | 'statement' = 'manual', bankDateYmd?: string) {
    const key = fleetBankReceiveRowKey(row.weekStartYmd, row.platform);
    setSavingKey(key);
    // Editing a statement-matched row keeps its statement trail (same rule as the old page).
    const effective = method === 'manual' && row.confirmMethod === 'statement' && row.status === 'confirmed' ? 'statement' : method;
    try {
      await api.upsertFleetBankConfirm({
        organizationId: organizationId || undefined,
        weekStartYmd: row.weekStartYmd,
        amountReceived,
        expectedAmount: row.expected,
        confirmMethod: effective,
        bankDateYmd: effective === 'statement' ? row.bankDateYmd || undefined : bankDateYmd,
        statementFileName: effective === 'statement' ? row.statementFileName || undefined : undefined,
        platform: row.platform,
      });
      toast.success('Deposit saved');
      setEnterRow(null);
      weeks.refetch();
    } catch (e) {
      toast.error(errText(e, 'Failed to save'));
    } finally {
      setSavingKey(null);
    }
  }

  async function undo(row: FleetBankReceiveRow) {
    const key = fleetBankReceiveRowKey(row.weekStartYmd, row.platform);
    setSavingKey(key);
    try {
      await api.deleteFleetBankConfirm({ organizationId: organizationId || undefined, weekStartYmd: row.weekStartYmd, platform: row.platform });
      toast.success('Moved back to Waiting');
      weeks.refetch();
    } catch (e) {
      toast.error(errText(e, 'Failed to undo'));
    } finally {
      setSavingKey(null);
    }
  }

  /** The buttons for one week (same on the phone card and the desktop row). */
  const actions = (row: FleetBankReceiveRow, phone: boolean) => {
    const busy = savingKey === fleetBankReceiveRowKey(row.weekStartYmd, row.platform);
    if (!canEdit) return <span className={cn(bc.small, bc.muted)}>View only</span>;
    const wrap = phone ? 'grid grid-cols-2 gap-3' : 'flex justify-end gap-2';
    return row.status !== 'confirmed' ? (
      <div className={wrap}>
        <button type="button" className={rowBtn.soft} disabled={busy} onClick={() => void saveConfirm(row, row.expected, 'manual')}>
          {busy ? 'Saving…' : 'Confirm'}
        </button>
        <button type="button" className={rowBtn.secondary} disabled={busy} onClick={() => setEnterRow(row)}>
          Enter amount
        </button>
      </div>
    ) : (
      <div className={wrap}>
        <button type="button" className={rowBtn.secondary} disabled={busy} onClick={() => setEnterRow(row)}>
          Edit
        </button>
        <button type="button" className={rowBtn.secondary} disabled={busy} onClick={() => void undo(row)}>
          Undo
        </button>
      </div>
    );
  };

  const pill = (on: boolean) =>
    cn(
      'inline-flex min-h-[44px] shrink-0 items-center rounded-full px-4 text-[14px] font-semibold transition active:scale-95',
      on
        ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
        : 'border border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
    );

  const num = (n: number) => (weeks.isLoading ? '…' : jd(n));
  const older = (
    <>
      <span className={cn(bc.small, bc.muted)}>
        {dayLabel(fromMonday)} – {dayLabel(format(addDays(parseISO(toMonday), 6), 'yyyy-MM-dd'))}
      </span>
      <button type="button" className={cn(rowBtn.secondary, 'w-full lg:w-auto')} onClick={() => setLookback((w) => w + DEPOSIT_STEP_WEEKS)}>
        Show older weeks
      </button>
      {lookback > DEPOSIT_STEP_WEEKS ? (
        <button type="button" className={cn(rowBtn.secondary, 'w-full lg:w-auto')} onClick={() => setLookback(DEPOSIT_STEP_WEEKS)}>
          Back to {DEPOSIT_STEP_WEEKS} weeks
        </button>
      ) : null}
    </>
  );

  return (
    <div className="space-y-6">
      <PhoneHelp>
        <p className={cn(bc.text, bc.body)}>
          Uber, InDrive and Roam card fares paid into your bank, week by week. Uploading a statement fills these in.
        </p>
      </PhoneHelp>

      <PhoneStats
        items={[
          { label: 'Expected', value: num(expected) },
          { label: done.length ? `Received · ${done.length} of ${rows.length}` : 'Received', value: num(received) },
          { label: waiting.length ? `Waiting · ${waiting.length}` : 'Waiting', value: num(waitingSum), tone: waiting.length ? 'warn' : undefined },
          { label: 'Difference', value: num(diff), tone: diffRows.length ? 'bad' : undefined },
        ]}
        moreTitle="By platform"
        more={
          <>
            <NumberCard edge="indigo" label="Expected" value={jd(expected)} hint={byPlatform(rows, (r) => r.expected ?? 0)} loading={weeks.isLoading} />
            <NumberCard edge="emerald" label="Received" value={jd(received)} hint={byPlatform(done, (r) => r.amountReceived ?? 0)} loading={weeks.isLoading} />
            <NumberCard edge="rose" label="Difference" value={jd(diff)} hint={diffHint} loading={weeks.isLoading} />
          </>
        }
      >
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-4 lg:gap-6">
        <NumberCard edge="indigo" label="Expected" value={jd(expected)} hint={byPlatform(rows, (r) => r.expected ?? 0)} loading={weeks.isLoading} />
        <NumberCard
          edge="emerald"
          label="Received"
          value={jd(received)}
          hint={`${done.length} of ${rows.length} weeks · ${byPlatform(done, (r) => r.amountReceived ?? 0)}`}
          loading={weeks.isLoading}
        />
        <NumberCard
          edge="amber"
          label="Waiting"
          value={jd(waitingSum)}
          valueClass={bc.indigo}
          hint={`${waiting.length} week${waiting.length === 1 ? '' : 's'} need${waiting.length === 1 ? 's' : ''} a statement`}
          loading={weeks.isLoading}
        />
        <NumberCard className="hidden lg:flex" edge="rose" label="Difference" value={jd(diff)} hint={diffHint} loading={weeks.isLoading} />
      </section>
      {!weeks.isLoading ? (
        <p className={cn(bc.panel, 'flex items-start gap-2 px-4 py-3 lg:hidden', bc.small, bc.body)}>
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4f46e5]" aria-hidden />
          <span>
            Difference <span className="font-semibold tabular-nums">{jd(diff)}</span> · {diffHint}
          </span>
        </p>
      ) : null}
      </PhoneStats>

      <section className="space-y-3 lg:space-y-0 lg:overflow-hidden lg:rounded-[24px] lg:border lg:border-[#eef0f6] lg:bg-white lg:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:dark:border-slate-800 lg:dark:bg-slate-900">
        <div className={cn('flex flex-col gap-3 max-md:hidden lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:border-b lg:px-6 lg:py-4', bc.line)}>
          <PhoneFilters title="Show weeks" active={view !== 'waiting'} onClear={() => setView('waiting')} doneLabel="Show weeks">
          <div className="flex gap-2" role="group" aria-label="Show">
            <button type="button" aria-pressed={view === 'waiting'} className={pill(view === 'waiting')} onClick={() => setView('waiting')}>
              Waiting {waiting.length}
            </button>
            <button type="button" aria-pressed={view === 'done'} className={pill(view === 'done')} onClick={() => setView('done')}>
              Done {done.length}
            </button>
            <button type="button" aria-pressed={view === 'all'} className={pill(view === 'all')} onClick={() => setView('all')}>
              All
            </button>
          </div>
          </PhoneFilters>
          {onPhone ? null : <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">{older}</div>}
        </div>

        {weeks.isLoading ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <SkeletonRows rows={4} label="Loading deposits…" />
          </div>
        ) : weeks.error ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <LoadError message={ledgerFetchErrorCopy(weeks.error, 'Failed to load bank deposits')} onRetry={weeks.refetch} />
          </div>
        ) : rows.length === 0 ? (
          <p className={cn(bc.card, 'px-6 py-12 text-center lg:rounded-none lg:border-0 lg:shadow-none', bc.text, bc.body)}>
            {onPhone
              ? 'No platform payouts in these weeks. Import the Uber payments file first.'
              : 'No platform payouts in these weeks. Import the Uber payments file and driver statements first — amounts are never made up here.'}
          </p>
        ) : shown.length === 0 ? (
          <div className={cn(bc.card, 'flex flex-col items-center gap-3 px-6 py-12 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
            <p className={cn(bc.text, bc.body)}>{view === 'waiting' ? 'Nothing waiting. Every week is confirmed.' : 'Nothing here yet.'}</p>
            {view !== 'all' ? (
              <button type="button" className={btn.secondary} onClick={() => setView('all')}>
                Show all weeks
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Phone and tablet: one card per week. */}
            <ul className="space-y-3 lg:hidden">
              {shown.map((row) => {
                const key = fleetBankReceiveRowKey(row.weekStartYmd, row.platform);
                const focus = focusWeek && row.weekStartYmd === focusWeek;
                if (onPhone) {
                  const confirmed = row.status === 'confirmed';
                  return (
                    <li key={key} className={cn(bc.card, 'space-y-2 !rounded-[20px] px-4 py-3', focus && 'ring-2 ring-[#4f46e5]/50')}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={cn('text-[15px] font-semibold leading-5', bc.ink)}>{fleetBankPlatformLabel(row.platform)}</p>
                          <p className={cn(bc.small, bc.muted)}>{weekRange(row.weekStartYmd)}</p>
                          {confirmed ? (
                            <p className={cn(bc.small, bc.muted, 'tabular-nums')}>
                              Expected {jd(row.expected)}
                              {row.bankDateYmd ? ` · paid in ${dayLabel(row.bankDateYmd)}` : ''}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <p className={cn('text-[15px] font-bold leading-5 tabular-nums', bc.ink)}>{jd(confirmed && row.amountReceived != null ? row.amountReceived : row.expected)}</p>
                          {confirmed && row.variance && Math.abs(row.variance) > 0.005 ? (
                            <p className={cn(bc.small, bc.warn, 'tabular-nums')}>{variance(row)}</p>
                          ) : null}
                          {confirmed ? null : <WaitAge weekStartYmd={row.weekStartYmd} />}
                        </div>
                      </div>
                      {confirmed || view === 'all' ? <StatusChip row={row} /> : null}
                      {actions(row, true)}
                    </li>
                  );
                }
                return (
                  <li key={key} className={cn(bc.card, 'space-y-2 p-4', focus && 'ring-2 ring-[#4f46e5]/50')}>
                    <div className="flex items-start justify-between gap-3">
                      <p className={cn('text-[14px] font-semibold', bc.ink)}>{weekRange(row.weekStartYmd)}</p>
                      {row.status !== 'confirmed' ? <WaitAge weekStartYmd={row.weekStartYmd} /> : null}
                    </div>
                    <p className={cn(bc.small, bc.muted)}>{fleetBankPlatformLabel(row.platform)}</p>
                    <p className={cn(bc.small, bc.body, 'tabular-nums')}>
                      Expected {jd(row.expected)} · Received {row.amountReceived == null ? '—' : jd(row.amountReceived)} · Difference{' '}
                      <span className={row.variance && Math.abs(row.variance) > 0.005 ? bc.warn : undefined}>{variance(row)}</span>
                    </p>
                    <p className={cn(bc.small, bc.body)}>Paid in on {row.bankDateYmd ? dayLabel(row.bankDateYmd) : '—'}</p>
                    <div className="pb-1">
                      <StatusChip row={row} />
                    </div>
                    {actions(row, true)}
                  </li>
                );
              })}
            </ul>
            {/* Desktop: the table. */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[880px] text-[14px]">
                <thead>
                  <tr className={cn('border-b bg-[#f8f9fe] text-left text-[13px] font-semibold text-[#475569] dark:bg-slate-800/60 dark:text-slate-300', bc.line)}>
                    <th className="px-6 py-3 font-semibold">Week</th>
                    <th className="px-3 py-3 font-semibold">Platform</th>
                    <th className="px-3 py-3 text-right font-semibold">Expected</th>
                    <th className="px-3 py-3 text-right font-semibold">Received</th>
                    <th className="px-3 py-3 text-right font-semibold">Difference</th>
                    <th className="px-3 py-3 font-semibold">Paid in on</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-6 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className={bc.rows}>
                  {shown.map((row) => {
                    const key = fleetBankReceiveRowKey(row.weekStartYmd, row.platform);
                    const focus = focusWeek && row.weekStartYmd === focusWeek;
                    return (
                      <tr key={key} className={focus ? 'bg-[#eef2ff] dark:bg-indigo-950/40' : ''}>
                        <td className={cn('whitespace-nowrap px-6 py-3', bc.ink)}>
                          <span className="inline-flex items-center gap-2">
                            {weekRange(row.weekStartYmd)}
                            {row.status !== 'confirmed' ? <WaitAge weekStartYmd={row.weekStartYmd} /> : null}
                          </span>
                        </td>
                        <td className={cn('px-3 py-3', bc.ink)}>{fleetBankPlatformLabel(row.platform)}</td>
                        <td className={cn('px-3 py-3 text-right tabular-nums', bc.ink)}>{jd(row.expected)}</td>
                        <td className={cn('px-3 py-3 text-right tabular-nums', bc.ink)}>{row.amountReceived == null ? '—' : jd(row.amountReceived)}</td>
                        <td className={cn('px-3 py-3 text-right tabular-nums', row.variance && Math.abs(row.variance) > 0.005 ? bc.warn : bc.ink)}>
                          {variance(row)}
                        </td>
                        <td className={cn('whitespace-nowrap px-3 py-3', bc.muted)}>{row.bankDateYmd ? dayLabel(row.bankDateYmd) : '—'}</td>
                        <td className="px-3 py-3">
                          <StatusChip row={row} />
                        </td>
                        <td className="px-6 py-3">{actions(row, false)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {onPhone && !weeks.isLoading ? <div className="flex flex-col gap-2 pt-1 text-center">{older}</div> : null}
      </section>

      {enterRow ? (
        <EnterAmountDialog
          row={enterRow}
          busy={savingKey === fleetBankReceiveRowKey(enterRow.weekStartYmd, enterRow.platform)}
          onClose={() => setEnterRow(null)}
          onSave={(amount, date) => void saveConfirm(enterRow, amount, 'manual', date)}
        />
      ) : null}
    </div>
  );
}

/** "How much came in?" — bottom sheet on a phone (screen 57), dialog on desktop. */
function EnterAmountDialog({
  row,
  busy,
  onClose,
  onSave,
}: {
  row: FleetBankReceiveRow;
  busy: boolean;
  onClose: () => void;
  onSave: (amount: number, bankDateYmd?: string) => void;
}) {
  const [amount, setAmount] = React.useState(String(row.amountReceived ?? row.expected ?? ''));
  const [date, setDate] = React.useState(row.bankDateYmd || todayYmd());
  const n = Number(amount.replace(/,/g, ''));
  const ok = Number.isFinite(n) && n >= 0 && amount.trim() !== '';
  return (
    <BcSheet
      onClose={onClose}
      busy={busy}
      title="How much came in?"
      description={`${fleetBankPlatformLabel(row.platform)} · ${weekRange(row.weekStartYmd)} · Expected ${jd(row.expected)}`}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} disabled={busy || !ok} onClick={() => onSave(n, date || undefined)}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <label htmlFor="bc-enter-amount" className={labelCls}>Amount received</label>
      <div className="relative">
        <span className={cn('absolute left-4 top-1/2 -translate-y-1/2', bc.muted)}>J$</span>
        <input
          id="bc-enter-amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={!ok}
          className={cn(inputCls, 'pl-11 tabular-nums')}
        />
      </div>
      {!ok ? <p className={cn(bc.small, bc.bad, 'mt-2')}>Enter the amount that reached the bank.</p> : null}
      <label htmlFor="bc-enter-date" className={cn(labelCls, 'mt-4')}>Date it reached the bank</label>
      <input id="bc-enter-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      <p className={cn(bc.small, bc.muted, 'mt-3')}>Tip: upload your bank statement and Roam fills this in for you.</p>
    </BcSheet>
  );
}

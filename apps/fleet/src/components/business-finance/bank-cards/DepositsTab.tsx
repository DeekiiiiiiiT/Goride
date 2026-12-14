/**
 * Bank & Cards → Deposits (Stitch screens 11, 12). The old Bank Deposits page restyled:
 * same expected sums (utils/fleetBankReceive), same confirm writes (fleet-bank-confirms),
 * same Confirm / Enter amount / Edit / Undo and "Show older weeks". Driver Settlements,
 * the Overview and the wallet snapshot read these confirms, so nothing about them changes.
 */
import React from 'react';
import { toast } from 'sonner';
import { addDays, format, parseISO } from 'date-fns';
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
import { bf, dayLabel, jmd } from '../simple/bfUi';
import { CloseButton, HubDialog, ListError, Pill, RowsSkeleton, hub } from '../simple/hub/hubParts';
import { todayYmd } from '../simple/hub/hubUi';
import { DEPOSIT_STEP_WEEKS, defaultDepositBounds, useDepositWeeks } from './bankCardsData';
import { errText } from './bcParts';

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
  const tone =
    days >= 90
      ? 'bg-[#ffdad6] text-[#93000a] dark:bg-[#3b0a0a] dark:text-[#ffb4ab]'
      : days >= 30
        ? 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]'
        : 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]';
  return (
    <span className={`ml-2 inline-flex px-2 py-0.5 rounded-full text-[12px] font-medium ${tone}`} data-testid="deposit-wait-age">
      {days >= 90 ? 'Over 90 days' : days >= 60 ? 'Over 60 days' : days >= 30 ? 'Over 30 days' : `${days} day${days === 1 ? '' : 's'}`}
    </span>
  );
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
    PLATFORMS.map((p) => `${fleetBankPlatformLabel(p)} ${jmd(list.filter((r) => r.platform === p).reduce((t, r) => t + pick(r), 0))}`).join(' · ');
  const expected = rows.reduce((t, r) => t + (r.expected ?? 0), 0);
  const received = done.reduce((t, r) => t + (r.amountReceived ?? 0), 0);
  const waitingSum = waiting.reduce((t, r) => t + (r.expected ?? 0), 0);
  const diffRows = done.filter((r) => r.variance != null && Math.abs(r.variance) > 0.005);
  const diff = diffRows.reduce((t, r) => t + (r.variance ?? 0), 0);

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

  return (
    <div className="space-y-6">
      <p className={`${bf.body} ${bf.muted}`}>
        Uber, InDrive and Roam card fares paid into your bank, week by week. Uploading a statement fills these in.
      </p>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <Card border={bf.topBorder.indigo} label="Expected" value={jmd(expected)} hint={byPlatform(rows, (r) => r.expected ?? 0)} loading={weeks.isLoading} />
        <Card
          border={bf.topBorder.green}
          label="Received"
          value={jmd(received)}
          hint={`${done.length} of ${rows.length} weeks · ${byPlatform(done, (r) => r.amountReceived ?? 0)}`}
          loading={weeks.isLoading}
        />
        <Card
          border="border-t-4 border-t-[#d97706]"
          label="Waiting"
          value={jmd(waitingSum)}
          hint={`${waiting.length} week${waiting.length === 1 ? '' : 's'} need${waiting.length === 1 ? 's' : ''} a statement`}
          loading={weeks.isLoading}
        />
        <Card
          border={bf.topBorder.red}
          label="Difference"
          value={jmd(diff)}
          hint={
            diffRows.length === 0
              ? 'Every confirmed week matches'
              : diffRows.length === 1
                ? `${fleetBankPlatformLabel(diffRows[0].platform)}, week of ${dayLabel(diffRows[0].weekStartYmd)}`
                : `${diffRows.length} weeks differ`
          }
          loading={weeks.isLoading}
        />
      </section>

      <section className={`${bf.card} overflow-hidden`}>
        <div className={`px-4 sm:px-6 py-4 border-b ${bf.divider} flex flex-wrap items-center justify-between gap-3`}>
          <div className="flex gap-2" role="group" aria-label="Show">
            <Pill on={view === 'waiting'} onClick={() => setView('waiting')}>Waiting {waiting.length}</Pill>
            <Pill on={view === 'done'} onClick={() => setView('done')}>Done {done.length}</Pill>
            <Pill on={view === 'all'} onClick={() => setView('all')}>All</Pill>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${bf.small} ${bf.muted}`}>{dayLabel(fromMonday)} – {dayLabel(format(addDays(parseISO(toMonday), 6), 'yyyy-MM-dd'))}</span>
            <button type="button" className={bf.btn} onClick={() => setLookback((w) => w + DEPOSIT_STEP_WEEKS)}>
              Show older weeks
            </button>
            {lookback > DEPOSIT_STEP_WEEKS ? (
              <button type="button" className={bf.btn} onClick={() => setLookback(DEPOSIT_STEP_WEEKS)}>
                Back to {DEPOSIT_STEP_WEEKS} weeks
              </button>
            ) : null}
          </div>
        </div>

        {weeks.isLoading ? (
          <RowsSkeleton rows={5} />
        ) : weeks.error ? (
          <ListError message={ledgerFetchErrorCopy(weeks.error, 'Failed to load bank deposits')} onRetry={weeks.refetch} />
        ) : rows.length === 0 ? (
          <p className={`px-6 py-12 text-center ${bf.body} ${bf.muted}`}>
            No platform payouts in these weeks. Import Uber payments (payments_organization) and driver statements first — amounts are never made up here.
          </p>
        ) : shown.length === 0 ? (
          <p className={`px-6 py-12 text-center ${bf.body} ${bf.muted}`}>{view === 'waiting' ? 'Nothing waiting. Every week is confirmed.' : 'Nothing here yet.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-[14px]">
              <thead>
                <tr className={`text-left ${bf.small} ${bf.muted} border-b ${bf.divider}`}>
                  <th className="px-4 sm:px-6 py-3 font-medium">Week</th>
                  <th className="px-3 py-3 font-medium">Platform</th>
                  <th className="px-3 py-3 font-medium text-right">Expected</th>
                  <th className="px-3 py-3 font-medium text-right">Received</th>
                  <th className="px-3 py-3 font-medium text-right">Difference</th>
                  <th className="px-3 py-3 font-medium">Paid in on</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-4 sm:px-6 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
                {shown.map((row) => {
                  const key = fleetBankReceiveRowKey(row.weekStartYmd, row.platform);
                  const busy = savingKey === key;
                  const display = fleetBankDisplayStatus(row);
                  const focus = focusWeek && row.weekStartYmd === focusWeek;
                  return (
                    <tr key={key} className={focus ? 'bg-[#e2dfff]/40 dark:bg-[#1e1b4b]/60' : ''}>
                      <td className={`px-4 sm:px-6 py-3 whitespace-nowrap ${bf.text}`}>
                        {weekRange(row.weekStartYmd)}
                        {row.status !== 'confirmed' ? <WaitAge weekStartYmd={row.weekStartYmd} /> : null}
                      </td>
                      <td className={`px-3 py-3 ${bf.text}`}>{fleetBankPlatformLabel(row.platform)}</td>
                      <td className={`px-3 py-3 text-right tabular-nums ${bf.text}`}>{jmd(row.expected, true)}</td>
                      <td className={`px-3 py-3 text-right tabular-nums ${bf.text}`}>{row.amountReceived == null ? '—' : jmd(row.amountReceived, true)}</td>
                      <td className={`px-3 py-3 text-right tabular-nums ${row.variance && Math.abs(row.variance) > 0.005 ? 'text-[#92400e] dark:text-[#fcd34d]' : bf.text}`}>
                        {row.variance == null ? '—' : `${row.variance > 0 ? '+' : row.variance < 0 ? '−' : ''}${jmd(Math.abs(row.variance), true)}`}
                      </td>
                      <td className={`px-3 py-3 whitespace-nowrap ${bf.muted}`}>{row.bankDateYmd ? dayLabel(row.bankDateYmd) : '—'}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[13px] font-medium whitespace-nowrap ${
                            display === 'needs_statement'
                              ? 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]'
                              : display === 'statement_matched'
                                ? 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]'
                                : 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]'
                          }`}
                          title={row.statementFileName || undefined}
                        >
                          {display === 'needs_statement'
                            ? 'Waiting for statement'
                            : display === 'statement_matched'
                              ? 'From statement'
                              : 'Entered by hand · not proven yet'}
                        </span>
                      </td>
                      <td className="px-4 sm:px-6 py-3">
                        <div className="flex justify-end gap-2">
                          {!canEdit ? (
                            <span className={`${bf.small} ${bf.muted}`}>View only</span>
                          ) : row.status !== 'confirmed' ? (
                            <>
                              <button type="button" className={bf.btnPrimary} disabled={busy} onClick={() => void saveConfirm(row, row.expected, 'manual')}>
                                Confirm
                              </button>
                              <button type="button" className={bf.btn} disabled={busy} onClick={() => setEnterRow(row)}>
                                Enter amount
                              </button>
                            </>
                          ) : (
                            <>
                              <button type="button" className={bf.btn} disabled={busy} onClick={() => setEnterRow(row)}>
                                Edit
                              </button>
                              <button type="button" className={bf.btn} disabled={busy} onClick={() => void undo(row)}>
                                Undo
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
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

function Card({ border, label, value, hint, loading }: { border: string; label: string; value: string; hint: string; loading: boolean }) {
  return (
    <article className={`${bf.card} ${border} p-4 sm:p-6`}>
      <p className={`${bf.label} ${bf.muted}`}>{label}</p>
      {loading ? (
        <div className="space-y-2 mt-3" aria-hidden>
          <div className={`${bf.skeleton} h-8 w-28`} />
          <div className={`${bf.skeleton} h-3 w-36`} />
        </div>
      ) : (
        <>
          <p className={`${bf.kpi} ${bf.text} mt-2`}>{value}</p>
          <p className={`${bf.small} ${bf.muted} mt-3`}>{hint}</p>
        </>
      )}
    </article>
  );
}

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
    <HubDialog labelledBy="bc-enter-title" onClose={onClose} busy={busy} width="max-w-[480px]">
      <div className="flex items-start justify-between gap-4">
        <h2 id="bc-enter-title" className={`${bf.h2} ${bf.text}`}>How much came in?</h2>
        <CloseButton onClick={onClose} disabled={busy} />
      </div>
      <p className={`${bf.body} ${bf.muted} mt-2`}>
        {fleetBankPlatformLabel(row.platform)} · {weekRange(row.weekStartYmd)} · Expected {jmd(row.expected, true)}
      </p>
      <label htmlFor="bc-enter-amount" className={`${hub.fieldLabel} mt-5`}>Amount received</label>
      <div className="relative">
        <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
        <input id="bc-enter-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${hub.input} pl-11 tabular-nums`} />
      </div>
      <label htmlFor="bc-enter-date" className={`${hub.fieldLabel} mt-4`}>Date it reached the bank</label>
      <input id="bc-enter-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={hub.input} />
      <p className={`${bf.small} ${bf.muted} mt-3`}>Tip: upload your bank statement and Roam fills this in for you.</p>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={bf.btnPrimary} disabled={busy || !ok} onClick={() => onSave(n, date || undefined)}>
          Save
        </button>
      </div>
    </HubDialog>
  );
}

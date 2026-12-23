/**
 * Step 6 Trips & earnings (Stitch screen 8). Reads only saved rows (WRA-07):
 * the calculator's close check and the saved driver weeks. Nothing runs on open.
 *  - Seal earnings / Reseal is a button (a change through the week wrapper).
 *  - Statement cash vs trip cash per driver, with Accept statement cash
 *    (approval dialog: Send for approval or Approve it myself).
 *  - Activity vs trips per driver (WRA-21): read only, never blocks Close.
 */
import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import { btn, headingFont, jd, Money, rowBtn, StatusBox, tableCls } from './reconLook';
import { PhoneHelp } from '../../phone/PhoneFrame';
import { usePhoneSections } from '../../phone/PhoneSections';
import { TRIPS_EARNINGS_BLOCKER_CODES } from '@roam/finance-core';
import {
  fetchWeekActivityAndTimeline,
  fetchWeekMoney,
  sealEarnings,
  sendForApproval,
  type ReconCashMismatch,
  type ReconWeekActivity,
  type ReconRunPayload,
} from '../../../services/reconApi';
import { weekCloseApi } from '../../../services/weekCloseApi';
import { humanBlockerLabel } from '../../../utils/weekCloseBlockers';
import { CloseWeekUberReimportDialog } from '../CloseWeekUberReimportDialog';
import { toast } from 'sonner';
import { ReconApprovalDialog } from './ReconApprovalDialog';
import { approvalErrorMessage, assertWeekUnchanged, useReconApprovals } from './useReconApprovals';
import { formatWeekRange } from './weekListFormat';
import { ReconActivityTimelineCard } from './ReconActivityTimelineCard';

const TRIPS_EARNINGS_CODES = new Set<string>(TRIPS_EARNINGS_BLOCKER_CODES);
const EARNINGS_SEAL_CODES = new Set(['EARNINGS_STATEMENT_MISSING', 'EARNINGS_STATEMENT_UNVERIFIED', 'EARNINGS_ENGINE_DRIFT']);

const TRIP_PARTS = [
  { id: 'cash', label: 'Cash check' },
  { id: 'activity', label: 'Activity vs trips' },
] as const;

const MONEY = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : jd(n));

type StepBlocker = { code: string; message: string | null; driverId: string | null; severity: string };

/** Trips & earnings items from the saved close check. Exported for tests. */
export function tripsStepBlockers(closeCheck: ReconRunPayload['closeCheck']): {
  waiting: boolean;
  failed: boolean;
  items: StepBlocker[];
  needsSeal: boolean;
} {
  if (!closeCheck || closeCheck.status === 'none') return { waiting: true, failed: false, items: [], needsSeal: false };
  if (closeCheck.status === 'error') return { waiting: false, failed: true, items: [], needsSeal: false };
  const items = closeCheck.blockers
    .filter((b) => TRIPS_EARNINGS_CODES.has(String(b.code || '').toUpperCase()))
    .map((b) => ({ code: b.code, message: b.message, driverId: b.driver_id, severity: b.severity }));
  return {
    waiting: false,
    failed: false,
    items,
    needsSeal: items.some((b) => EARNINGS_SEAL_CODES.has(String(b.code).toUpperCase())),
  };
}

function hoursText(h: number): string {
  return `${(Number.isFinite(h) && h > 0 ? h : 0).toFixed(1)} h`;
}

/** WRA-21: one line per driver; Roam's own name when the Uber driver is known to Roam. */
export function activityCardRows(
  activity: ReconWeekActivity | undefined,
  roamNames: Map<string, string>,
): Array<{ driverId: string; name: string; online: string; onTrip: string; share: string; trips: number }> {
  if (!activity || activity.status !== 'ok') return [];
  return activity.drivers.map((d) => ({
    driverId: d.driverId,
    name: roamNames.get(d.driverId) || d.name,
    online: hoursText(d.onlineHours),
    onTrip: hoursText(d.onTripHours),
    share: d.onTripPct === null ? '—' : `${d.onTripPct}%`,
    trips: d.tripsCompleted,
  }));
}

function ActivityVsTrips({
  line,
  weekKey,
  roamNames,
}: {
  line: 'rideshare' | 'rush_delivery';
  weekKey: string;
  roamNames: Map<string, string>;
}) {
  const query = useQuery({
    queryKey: ['recon-week-activity', line, weekKey],
    queryFn: () => fetchWeekActivityAndTimeline(line, weekKey),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const activity = query.data?.activity;
  const timeline = query.data?.timeline;
  const rows = activityCardRows(activity, roamNames);

  const quiet = 'rounded-2xl bg-[#f5f6fe] px-4 py-3 text-[15px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-300';
  return (
    <section className="space-y-3" data-testid="recon-activity-vs-trips">
      <div className="max-md:hidden">
        <h3 style={headingFont} className={cn('text-[18px] font-bold text-[#0b1026] dark:text-slate-50')}>Activity vs trips</h3>
        <p className="mt-0.5 text-[14px] leading-5 text-[#475569] dark:text-slate-300">
          {timeline?.status === 'ok'
            ? 'Each day from the Uber activity timeline: online, waiting, driving to a pickup and on a trip, with trips checked against Uber\x27s trip file. For a look only — it never stops Close.'
            : 'Uber hours online against hours on a trip, from this week\x27s Uber upload. For a look only — it never stops Close. Add the activity timeline in step 1 for a day-by-day view.'}
          {' '}InDrive has no activity export.
        </p>
      </div>
      {query.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-[20px] bg-[#f5f6fe] dark:bg-slate-800/60" />
          ))}
        </div>
      ) : query.isError ? (
        <StatusBox tone="bad" title="Couldn't load activity">
          Reload the week.
        </StatusBox>
      ) : timeline?.status === 'ok' ? (
        <ReconActivityTimelineCard timeline={timeline} roamNames={roamNames} />
      ) : !activity || activity.status === 'no_upload' ? (
        <p className={quiet}>No Uber upload for this week yet.</p>
      ) : activity.status === 'not_recorded' ? (
        <p className={quiet}>Not recorded for this week. Hours are saved with Uber uploads made from 11 Nov 2026.</p>
      ) : rows.length === 0 ? (
        <p className={quiet}>This week&apos;s Uber upload has no driver hours.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((r) => (
            <div
              key={r.driverId}
              className="rounded-[20px] border border-[#eef0f6] bg-white p-4 text-[14px] max-md:p-3 dark:border-slate-800 dark:bg-slate-900"
              data-testid="recon-activity-row"
            >
              <p className="text-[16px] font-semibold text-[#0b1026] dark:text-slate-50">{r.name}</p>
              <dl className="mt-2 grid grid-cols-4 gap-2">
                {[
                  ['Online', r.online],
                  ['On a trip', r.onTrip],
                  ['On a trip %', r.share],
                  ['Trips', String(r.trips)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[13px] text-[#64748b]">{k}</dt>
                    <dd className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function ReconTripsEarningsStep({
  run,
  onRefresh,
}: {
  run: ReconRunPayload;
  onRefresh?: (payload?: ReconRunPayload) => void | Promise<void>;
}) {
  const weekKey = run.run.weekKey;
  const line = run.run.serviceLine as 'rideshare' | 'rush_delivery';
  const version = Number(run.run.version);
  const closed = run.run.state === 'closed';
  const approvals = useReconApprovals();
  const isMobile = useIsMobile();
  const parts = usePhoneSections('Trips and earnings', TRIP_PARTS);
  const [uberOpen, setUberOpen] = useState(false);
  const [sealing, setSealing] = useState(false);
  const [cashTarget, setCashTarget] = useState<ReconCashMismatch | null>(null);
  const [busy, setBusy] = useState(false);

  const state = tripsStepBlockers(run.closeCheck);
  const moneyQuery = useQuery({
    queryKey: ['recon-week-money', line, weekKey, version],
    queryFn: () => fetchWeekMoney(line, weekKey),
    staleTime: 30_000,
    retry: false,
  });
  const nameById = useMemo(
    () => new Map((moneyQuery.data?.drivers ?? []).map((d) => [d.driverId, d.driverName || `Driver ${d.driverId.slice(0, 8)}`])),
    [moneyQuery.data?.drivers],
  );
  const openCash = (moneyQuery.data?.cashSourceMismatches ?? []).filter((m) => !m.accepted);

  const doSeal = async () => {
    setSealing(true);
    try {
      const payload = await sealEarnings(line, weekKey, version);
      toast.success('Earnings sealed from the uploaded trips');
      await onRefresh?.(payload && (payload as ReconRunPayload).run ? payload : undefined);
    } catch (e) {
      toast.error(approvalErrorMessage(e));
    } finally {
      setSealing(false);
    }
  };

  const sendCash = async (reason: string) => {
    if (!cashTarget) return;
    setBusy(true);
    try {
      await sendForApproval({ line, weekKey, action: 'accept_statement_cash', params: { driverId: cashTarget.driverId }, reason, expectedVersion: version });
      toast.success('Sent for approval');
      setCashTarget(null);
      approvals.refresh();
    } catch (e) {
      toast.error(approvalErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const selfCash = async (reason: string) => {
    if (!cashTarget) return;
    setBusy(true);
    try {
      await assertWeekUnchanged(line, weekKey, version);
      await weekCloseApi.acknowledgeCashSource(weekKey, cashTarget.driverId, reason);
      toast.success('Statement cash accepted');
      setCashTarget(null);
      await moneyQuery.refetch();
      await onRefresh?.();
    } catch (e) {
      toast.error(approvalErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const driverName = (m: { driverId: string; driverName?: string | null }) =>
    m.driverName || nameById.get(m.driverId) || `Driver ${m.driverId.slice(0, 8)}`;

  const otherItems = state.items.filter((b) => !EARNINGS_SEAL_CODES.has(String(b.code).toUpperCase()));

  return (
    <div className="space-y-6 max-md:space-y-3" data-testid="recon-trips-step">
      {parts.strip}
      {parts.show('cash') ? (
        <PhoneHelp text="Cash on the platform statement against the cash on each driver's trips." />
      ) : (
        <PhoneHelp text="Uber hours online against hours on a trip, from this week's Uber upload. For a look only: it never stops Close. InDrive has no activity export." />
      )}
      {parts.show('cash') ? (
      <>
      {state.waiting ? (
        <p className="flex items-center gap-3 rounded-2xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3 text-[15px] text-[#3730a3] dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden /> Waiting for the calculator to check this week.
        </p>
      ) : state.failed ? (
        <StatusBox tone="bad" title="Couldn't load this week's checks">
          Reload the week.
        </StatusBox>
      ) : (
        <div
          className={cn(
            'flex flex-col gap-3 rounded-[20px] border p-4 max-md:p-3 sm:flex-row sm:items-center sm:justify-between md:px-5',
            !state.needsSeal && 'max-md:flex-row max-md:items-center max-md:justify-between',
            state.needsSeal
              ? 'border-[#fde68a] bg-[#fffbeb] dark:border-amber-900 dark:bg-amber-950/30'
              : 'border-[#a7f3d0] bg-[#ecfdf5] dark:border-emerald-900 dark:bg-emerald-950/30',
          )}
          data-testid="recon-earnings-seal"
        >
          <p className="flex items-center gap-3 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
            {state.needsSeal ? (
              <AlertCircle className="h-6 w-6 shrink-0 text-[#d97706]" aria-hidden />
            ) : (
              <CheckCircle2 className="h-6 w-6 shrink-0 text-[#059669]" aria-hidden />
            )}
            {state.needsSeal ? 'Earnings are not sealed from the uploaded trips yet.' : 'Earnings sealed from the uploaded trips.'}
          </p>
          {!closed ? (
            <button
              type="button"
              onClick={() => void doSeal()}
              disabled={sealing}
              data-testid="recon-seal-earnings"
              className={cn(state.needsSeal ? btn.primary : btn.secondary, 'w-full shrink-0 sm:w-auto', !state.needsSeal && 'max-md:!w-auto max-md:!px-4')}
            >
              {sealing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
              {state.needsSeal ? 'Seal earnings' : 'Reseal'}
            </button>
          ) : null}
        </div>
      )}

      {otherItems.length > 0 ? (
        <ul className="space-y-2">
          {otherItems.map((b, i) => (
            <li
              key={`${b.code}-${i}`}
              className="flex gap-3 rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-[15px] text-[#0b1026] dark:border-amber-900 dark:bg-amber-950/30 dark:text-slate-100"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#d97706]" aria-hidden />
              <span>
                {humanBlockerLabel(b as never)}
                {b.driverId ? ` — ${nameById.get(b.driverId) || `Driver ${b.driverId.slice(0, 8)}`}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <section className="space-y-3" data-testid="recon-cash-check">
        <div>
          <h3 style={headingFont} className={cn('text-[18px] font-bold text-[#0b1026] max-md:text-[16px] dark:text-slate-50')}>Statement cash vs trip cash</h3>
          <p className="max-md:hidden mt-0.5 text-[14px] text-[#475569] dark:text-slate-300">Cash on the platform statement against the cash on each driver&apos;s trips.</p>
        </div>
        {moneyQuery.isLoading ? (
          <div className="space-y-3" aria-busy="true">
            {[0, 1].map((i) => (
              <div key={i} className="h-[88px] animate-pulse rounded-[20px] bg-[#f5f6fe] dark:bg-slate-800/60" />
            ))}
          </div>
        ) : moneyQuery.isError ? (
          <StatusBox
            tone="bad"
            title="Couldn't load the cash check"
            action={
              <button type="button" onClick={() => void moneyQuery.refetch()} className={cn(btn.secondary, 'w-full sm:w-auto')}>
                Try again
              </button>
            }
          >
            Reload to try again.
          </StatusBox>
        ) : openCash.length === 0 ? (
          <StatusBox tone="good" title="All cash matches">
            Every driver&apos;s cash matches, or was accepted.
          </StatusBox>
        ) : isMobile ? (
          <ul className="space-y-3">
            {openCash.map((m) => (
              <li
                key={m.driverId}
                className="rounded-[20px] border border-[#eef0f6] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[16px] font-semibold text-[#0b1026] dark:text-slate-50">{driverName(m)}</p>
                  <span className="shrink-0 rounded-full bg-[#ffe4e6] px-2.5 py-0.5 text-[13px] font-semibold text-[#be123c]">Cash mismatch</span>
                </div>
                <dl className="mt-1 grid grid-cols-3 gap-2 text-[14px] [&_dt]:text-[13px]">
                  <div><dt className="text-[#475569] dark:text-slate-300">Statement</dt><dd className="font-semibold"><Money n={m.uberCash} /></dd></div>
                  <div><dt className="text-[#475569] dark:text-slate-300">Trips</dt><dd className="font-semibold"><Money n={m.uberTripCash} /></dd></div>
                  <div><dt className="text-[#475569] dark:text-slate-300">Difference</dt><dd className="font-semibold"><Money n={m.mismatch} tone="owes" /></dd></div>
                </dl>
                {!closed ? (
                  <button type="button" onClick={() => setCashTarget(m)} className={cn(rowBtn.soft, 'mt-2 !h-12 w-full')}>
                    Accept statement cash
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <div className={tableCls.wrap}>
            <div className={tableCls.scroll}>
              <table className={cn(tableCls.table, '!min-w-[600px]')}>
                <thead className={tableCls.head}>
                  <tr>
                    <th className={tableCls.th}>Driver</th>
                    <th className={cn(tableCls.th, 'text-right')}>Statement</th>
                    <th className={cn(tableCls.th, 'text-right')}>Trips</th>
                    <th className={cn(tableCls.th, 'text-right')}>Difference</th>
                    <th className={tableCls.th}>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {openCash.map((m) => (
                    <tr key={m.driverId} className={tableCls.row}>
                      <td className={cn(tableCls.td, 'font-semibold')}>{driverName(m)}</td>
                      <td className={cn(tableCls.td, 'text-right')}><Money n={m.uberCash} /></td>
                      <td className={cn(tableCls.td, 'text-right')}><Money n={m.uberTripCash} /></td>
                      <td className={cn(tableCls.td, 'text-right font-semibold')}><Money n={m.mismatch} tone="owes" /></td>
                      <td className={cn(tableCls.td, 'text-right')}>
                        {!closed ? (
                          <button type="button" onClick={() => setCashTarget(m)} className={cn(btn.primary, '!h-11 !px-4 !text-[14px]')}>
                            Accept statement cash
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      </>
      ) : null}

      {parts.show('activity') ? <ActivityVsTrips line={line} weekKey={weekKey} roamNames={nameById} /> : null}

      {!closed ? (
        <button type="button" onClick={() => setUberOpen(true)} className={cn(btn.secondary, 'w-full sm:w-auto')}>
          Re-upload Uber week
        </button>
      ) : null}

      {uberOpen ? (
        <CloseWeekUberReimportDialog
          open={uberOpen}
          onOpenChange={setUberOpen}
          weekLabel={formatWeekRange(weekKey)}
          weekKey={weekKey}
          onImported={async () => {
            await onRefresh?.();
          }}
        />
      ) : null}

      <ReconApprovalDialog
        open={!!cashTarget}
        onOpenChange={(o) => !o && setCashTarget(null)}
        title="Accept statement cash?"
        summary={cashTarget ? `${driverName(cashTarget)} · difference ${MONEY(cashTarget.mismatch)}` : ''}
        detail={
          cashTarget
            ? `Settlement uses the statement cash (${MONEY(cashTarget.uberCash)}); the trips add up to ${MONEY(cashTarget.uberTripCash)}. Accepting clears this check without changing collected cash.`
            : ''
        }
        confirmLabel="Approve & accept"
        canApprove={approvals.canApprove}
        otherApprovers={approvals.otherApprovers}
        busy={busy}
        onSend={sendCash}
        onSelfApprove={selfCash}
      />
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fromMoneyMinor, computeTagAccountRollForward } from '@roam/finance-core';
import { Loader2, CheckCircle2, AlertTriangle, Eye, HelpCircle } from 'lucide-react';
import { ReconTagAccountOpeningResetDialog } from './ReconTagAccountOpeningResetDialog';
import { ReconUnexplainedTagUse } from './ReconUnexplainedTagUse';
import type { ReconRunPayload } from '../../../services/reconApi';
import {
  fetchTagAccountRollForward,
  isReconUnavailable,
  postRunEvent,
  ReconApiError,
} from '../../../services/reconApi';
import { RECON_WEEK_CHANGED_EVENT } from '../../../services/reconWeekContext';
import { toast } from 'sonner';
import { cn } from '../../ui/utils';
import { btn, headingFont, inputCls, jd, labelCls, StatusBox } from './reconLook';
import { ReconTtagRow } from '../../toll-tags/ttagPull/ReconTtagRow';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { formatWeekTitle } from './weekListFormat';

/** Done-test 9b: a refused save says so. 409 = someone else changed (or closed) the week. */
export function reportTagAccountSaveError(err: unknown) {
  if (err instanceof ReconApiError && err.status === 409) {
    window.dispatchEvent(
      new CustomEvent(RECON_WEEK_CHANGED_EVENT, { detail: { code: /closed/i.test(err.message) ? 'WEEK_CLOSED' : 'WEEK_CHANGED' } }),
    );
    return;
  }
  toast.error(err instanceof Error && err.message ? err.message : 'Could not save the tag account. Try again.');
}

/** J$ with 2 decimals and a true minus. */
function fmtJ(minor: number, sign?: 'always'): string {
  return jd(fromMoneyMinor(minor as import('@roam/finance-core').MoneyMinor), sign ? { sign } : {});
}


export function ReconTagAccountStep({
  run,
  onRefresh,
}: {
  run: ReconRunPayload;
  onRefresh: () => void;
}) {
  const line = run.run.serviceLine as 'rideshare' | 'rush_delivery';
  const weekKey = run.run.weekKey;
  const onPhone = usePhoneFrame() !== null;
  const [statementInput, setStatementInput] = useState('');
  const [busy, setBusy] = useState(false);
  /** WRA-48: show the typed-balance box instead of the Confirm card. */
  const [editing, setEditing] = useState(false);
  const [resetDialog, setResetDialog] = useState<'edit' | 'read' | null>(null);
  const weekClosed = run.run.state === 'closed';

  const rollQuery = useQuery({
    queryKey: ['recon-tag-account', line, weekKey],
    queryFn: () => fetchTagAccountRollForward(line, weekKey),
    staleTime: 15_000,
    retry: false,
  });

  const statementMinor = useMemo(() => {
    const raw = statementInput.trim().replace(/,/g, '');
    if (!raw) return rollQuery.data?.statementClosingMinor ?? null;
    const major = Number(raw);
    if (!Number.isFinite(major)) return null;
    return Math.round(major * 100);
  }, [statementInput, rollQuery.data?.statementClosingMinor]);

  const liveRoll = useMemo(() => {
    if (!rollQuery.data) return null;
    // First week (no earlier closing): the statement closing sets the opening, same as the server.
    const firstWeek = !rollQuery.data.priorWeekKey && statementMinor != null;
    return computeTagAccountRollForward({
      openingMinor: firstWeek
        ? statementMinor - rollQuery.data.topUpsMinor - (rollQuery.data.rebatesMinor ?? 0) + rollQuery.data.tagUsageMinor
        : rollQuery.data.openingMinor,
      topUpsMinor: rollQuery.data.topUpsMinor,
      rebatesMinor: rollQuery.data.rebatesMinor ?? 0,
      tagUsageMinor: rollQuery.data.tagUsageMinor,
      statementClosingMinor: statementMinor,
    });
  }, [rollQuery.data, statementMinor]);

  React.useEffect(() => {
    if (rollQuery.data?.statementClosingMinor != null && !statementInput) {
      setStatementInput(String(fromMoneyMinor(rollQuery.data.statementClosingMinor as import('@roam/finance-core').MoneyMinor)));
    }
  }, [rollQuery.data?.statementClosingMinor, statementInput]);

  const postClosing = async (closingMinor: number, confirmedExpected: boolean) => {
    setBusy(true);
    try {
      await postRunEvent(line, weekKey, {
        kind: 'tag_account_statement_closing',
        expectedVersion: run.run.version,
        payload: { statementClosingMinor: closingMinor, ...(confirmedExpected ? { confirmedExpected: true } : {}) },
      });
      setStatementInput(String(fromMoneyMinor(closingMinor as import('@roam/finance-core').MoneyMinor)));
      setEditing(false);
      await rollQuery.refetch();
      onRefresh();
    } catch (err) {
      reportTagAccountSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  /** "I don't know": keep no balance for this week; next week's check covers both weeks. */
  const postBalanceUnknown = async () => {
    setBusy(true);
    try {
      await postRunEvent(line, weekKey, {
        kind: 'tag_account_statement_closing',
        expectedVersion: run.run.version,
        payload: { statementClosingMinor: null, balanceUnknown: true },
      });
      setStatementInput('');
      setEditing(false);
      await rollQuery.refetch();
      onRefresh();
    } catch (err) {
      reportTagAccountSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  const saveStatement = async () => {
    if (statementMinor == null) return;
    await postClosing(statementMinor, false);
  };

  const applyOpeningReset = async (statementClosingMinor: number, reason: string) => {
    setBusy(true);
    try {
      await postRunEvent(line, weekKey, {
        kind: 'tag_account_opening_reset',
        expectedVersion: run.run.version,
        reason,
        payload: { statementClosingMinor },
      });
      setResetDialog(null);
      await rollQuery.refetch();
      onRefresh();
    } catch (err) {
      reportTagAccountSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  const undoOpeningReset = async () => {
    setBusy(true);
    try {
      await postRunEvent(line, weekKey, {
        kind: 'tag_account_opening_reset_undo',
        expectedVersion: run.run.version,
        payload: {},
      });
      await rollQuery.refetch();
      onRefresh();
    } catch (err) {
      reportTagAccountSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  const varianceAction = async (action: 'missing_topup' | 'provider_fee' | 'investigate') => {
    setBusy(true);
    try {
      await postRunEvent(line, weekKey, {
        kind: 'tag_account_variance_action',
        expectedVersion: run.run.version,
        payload: {
          action,
          varianceMinor: liveRoll?.varianceMinor ?? null,
          statementClosingMinor: statementMinor,
          expectedClosingMinor: liveRoll?.expectedClosingMinor ?? null,
        },
      });
      onRefresh();
    } catch (err) {
      reportTagAccountSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  const intro = (
    <>
    <PhoneHelp text="Match your toll provider's prepaid balance: opening (from last closed week) plus top-ups and rebates, minus tag usage, should equal the statement closing balance." />
    <p className="text-[15px] leading-6 text-[#475569] max-md:hidden dark:text-slate-300">
      Match your toll provider&apos;s prepaid balance: opening (from last closed week) plus top-ups and rebates, minus tag usage,
      should equal the statement closing balance.
    </p>
    </>
  );
  const tile = 'rounded-[20px] border border-[#e0e7ff] bg-[#f5f6fe] p-4 max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:px-4 max-md:py-2.5 dark:border-slate-700 dark:bg-slate-800/60';
  const card = 'rounded-[24px] border border-[#eef0f6] bg-white p-4 md:p-6 dark:border-slate-800 dark:bg-slate-900';

  if (rollQuery.isLoading) {
    return (
      <div className="space-y-5" aria-busy="true">
        {intro}
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn(tile, 'h-[84px] animate-pulse')} />
          ))}
        </div>
        <div className="h-28 animate-pulse rounded-[24px] bg-[#f5f6fe] dark:bg-slate-800/60" />
      </div>
    );
  }

  if (rollQuery.isError && isReconUnavailable(rollQuery.error)) {
    return (
      <StatusBox tone="info" title="Not available here yet">
        Tag account roll-forward is not available in this environment yet.
      </StatusBox>
    );
  }

  if (rollQuery.isError || !rollQuery.data || !liveRoll) {
    return (
      <StatusBox
        tone="bad"
        title="Couldn't load the tag account for this week"
        action={
          <button type="button" onClick={() => void rollQuery.refetch()} className={cn(btn.secondary, 'w-full sm:w-auto')}>
            Try again
          </button>
        }
      />
    );
  }

  const data = rollQuery.data;
  const tied = liveRoll.ties;
  const hasStatement = statementMinor != null;
  // WRA-48: with an earlier closing, the app works the balance out itself
  // (opening + top-ups − usage) and the user confirms it against TransJam.
  const hasPrior = data.priorWeekKey != null;
  const workedOutMinor = computeTagAccountRollForward({
    openingMinor: data.openingMinor,
    topUpsMinor: data.topUpsMinor,
    rebatesMinor: data.rebatesMinor ?? 0,
    tagUsageMinor: data.tagUsageMinor,
  }).expectedClosingMinor;
  const savedMinor = data.statementClosingMinor;
  const hasOpeningReset = data.openingReset != null;
  const previousOpeningMinor = data.baselineOpeningMinor ?? data.openingMinor;
  const showUnknownCard =
    hasPrior && !editing && !hasOpeningReset && savedMinor == null && data.balanceUnknown === true;
  const showConfirmCard =
    hasPrior && !editing && !hasOpeningReset && !showUnknownCard && (savedMinor == null || data.ties);
  const staleConfirm =
    hasPrior && savedMinor != null && !data.ties && data.statementConfirmedFromExpected === true;
  const showResetOffer =
    !hasOpeningReset && !weekClosed && liveRoll.varianceMinor != null && !liveRoll.ties;

  const half = 'w-full sm:w-auto';

  return (
    <div className="space-y-5 max-md:space-y-3">
      <ReconTtagRow weekKey={weekKey} expectedMinor={hasPrior || hasOpeningReset ? liveRoll.expectedClosingMinor : null} onPulled={() => { void rollQuery.refetch(); onRefresh(); }} />
      {intro}

      {hasOpeningReset && data.openingReset ? (
        <div
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#e0e7ff] bg-white px-4 py-2 text-[15px] text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          data-testid="tag-opening-reset-summary"
        >
          <span>
            Starting balance set from statement · old-records correction{' '}
            <strong className="tabular-nums">{fmtJ(data.openingReset.differenceMinor)}</strong>
          </span>
          <button
            type="button"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#4f46e5] hover:bg-[#eef2ff] dark:text-indigo-300 dark:hover:bg-slate-800"
            aria-label="View starting balance details"
            onClick={() => setResetDialog('read')}
            data-testid="tag-opening-reset-eye"
          >
            <Eye className="h-5 w-5" aria-hidden />
          </button>
        </div>
      ) : null}

      <dl className="grid gap-3 max-md:!grid-cols-1 max-md:gap-0 max-md:divide-y max-md:divide-[#eef0f6] max-md:rounded-[20px] max-md:border max-md:border-[#e9ecf5] max-md:bg-white sm:grid-cols-2">
        <div className={tile}>
          <div className="flex items-start justify-between gap-3">
            <dt className="text-[14px] text-[#475569] dark:text-slate-300">Opening balance</dt>
            <dd className="text-[18px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
              {fmtJ(data.openingMinor)}
            </dd>
          </div>
          {data.priorWeekKey ? (
            <p className="mt-1 text-[13px] text-[#64748b]" data-testid="tag-account-opening-source">
              {onPhone ? `after the ${formatWeekTitle(data.priorWeekKey).replace('Week', 'week')}` : `after week ${data.priorWeekKey}`}
              {data.carriedWeekKeys?.length
                ? ` · includes ${data.carriedWeekKeys.length === 1 ? 'week' : 'weeks'} of ${(onPhone ? data.carriedWeekKeys.map((k) => formatWeekTitle(k).replace(/^Week of /, '')) : data.carriedWeekKeys).join(', ')}`
                : ''}
            </p>
          ) : data.openingFromStatement ? (
            <p className="mt-1 text-[13px] text-[#64748b]">(first week — worked out from the statement closing below)</p>
          ) : (
            <p className="mt-1 text-[13px] text-[#64748b]">(first week — enter the statement closing below; it sets the opening)</p>
          )}
        </div>
        <div className={cn(tile, 'flex items-center justify-between gap-3')}>
          <dt className="text-[14px] text-[#475569] dark:text-slate-300">Top-ups this week (money in)</dt>
          <dd className="text-[18px] font-bold tabular-nums text-[#047857] dark:text-emerald-300" style={headingFont}>
            {fmtJ(data.topUpsMinor, 'always')}
          </dd>
        </div>
        {(data.rebatesMinor ?? 0) > 0 ? (
          <div className={cn(tile, 'flex items-center justify-between gap-3')}>
            <dt className="text-[14px] text-[#475569] dark:text-slate-300">Rebates this week (money back)</dt>
            <dd className="text-[18px] font-bold tabular-nums text-[#047857] dark:text-emerald-300" style={headingFont}>
              {fmtJ(data.rebatesMinor ?? 0, 'always')}
            </dd>
          </div>
        ) : null}
        <div className={cn(tile, 'flex items-center justify-between gap-3')}>
          <dt className="text-[14px] text-[#475569] dark:text-slate-300">Tag usage this week (money out)</dt>
          <dd className="text-[18px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {fmtJ(-Math.abs(data.tagUsageMinor))}
          </dd>
        </div>
        <div className={cn(tile, 'flex items-center justify-between gap-3')}>
          <dt className="text-[14px] text-[#475569] dark:text-slate-300">Expected closing</dt>
          <dd className="text-[18px] font-extrabold tabular-nums text-[#4338ca] dark:text-indigo-300" style={headingFont}>
            {fmtJ(liveRoll.expectedClosingMinor)}
          </dd>
        </div>
      </dl>

      {showConfirmCard ? (
        savedMinor == null ? (
          <div className="space-y-4 rounded-[24px] border border-[#c7d2fe] bg-[#eef2ff] p-4 md:p-6 dark:border-indigo-900 dark:bg-indigo-950/30" data-testid="tag-confirm-card">
            <div>
              <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Balance at the end of this week</p>
              <p className="mt-1 text-[30px] font-extrabold leading-9 tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
                {fmtJ(workedOutMinor)}
              </p>
              <p className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-slate-300">
                Worked out from last week&apos;s closing, this week&apos;s top-ups and tolls. Check it matches your
                TransJam balance, then confirm.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                disabled={busy}
                onClick={() => void postClosing(workedOutMinor, true)}
                data-testid="tag-confirm-balance"
                className={cn(btn.primary, half)}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Confirm {fmtJ(workedOutMinor)}
              </button>
              <button type="button" disabled={busy} onClick={() => setEditing(true)} className={cn(btn.secondary, half)}>
                TransJam shows a different balance
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void postBalanceUnknown()}
                data-testid="tag-balance-unknown"
                className={cn(btn.secondary, half)}
              >
                I don&apos;t know
              </button>
            </div>
            <PhoneHelp text="Can't see this week's TransJam balance any more? Choose I don't know. Next week's balance check will cover this week too." />
            <p className="text-[13px] leading-5 text-[#64748b] max-md:hidden">
              Can&apos;t see this week&apos;s TransJam balance any more? Choose I don&apos;t know. Next week&apos;s
              balance check will cover this week too.
            </p>
          </div>
        ) : (
          <div
            className="flex flex-col gap-3 rounded-[20px] border border-[#a7f3d0] bg-[#ecfdf5] p-4 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-900 dark:bg-emerald-950/30"
            data-testid="tag-confirmed-card"
          >
            <p className="flex items-center gap-3 text-[15px] text-[#064e3b] dark:text-emerald-200">
              <CheckCircle2 className="h-6 w-6 shrink-0 text-[#059669]" aria-hidden />
              <span>
                Closing balance <strong className="tabular-nums">{fmtJ(savedMinor)}</strong> saved — it ties.
              </span>
            </p>
            <button type="button" disabled={busy} onClick={() => setEditing(true)} className={cn(btn.secondary, half)}>
              Change balance
            </button>
          </div>
        )
      ) : null}

      {showUnknownCard ? (
        <div
          className="flex flex-col gap-3 rounded-[20px] border border-[#e2e8f0] bg-[#f8f9fc] p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-800/60"
          data-testid="tag-unknown-card"
        >
          <p className="flex items-start gap-3 text-[15px] text-[#0b1026] dark:text-slate-100">
            <HelpCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#64748b]" aria-hidden />
            <span>Balance not checked this week. Next week&apos;s TransJam check will cover this week too.</span>
          </p>
          <button type="button" disabled={busy} onClick={() => setEditing(true)} className={cn(btn.secondary, half)}>
            Enter the balance
          </button>
        </div>
      ) : null}

      {staleConfirm && !editing ? (
        <div className="space-y-3 rounded-[20px] border border-[#fde68a] bg-[#fffbeb] p-4 text-[15px] text-[#78350f] dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="tag-stale-confirm">
          <p>
            The toll files changed after you confirmed {fmtJ(savedMinor ?? 0)}. The balance now works out to{' '}
            <strong className="tabular-nums">{fmtJ(workedOutMinor)}</strong>.
          </p>
          <button type="button" disabled={busy} onClick={() => void postClosing(workedOutMinor, true)} className={cn(btn.primary, half)}>
            Confirm {fmtJ(workedOutMinor)}
          </button>
        </div>
      ) : null}

      {showConfirmCard || showUnknownCard ? null : (
        <div className={cn(card, 'space-y-3')}>
          <label htmlFor="tag-statement-closing" className={cn(labelCls, '!text-[17px] !font-bold text-[#0b1026] dark:text-slate-50')} style={headingFont}>
            Statement closing balance
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <input
              id="tag-statement-closing"
              type="text"
              inputMode="decimal"
              placeholder="From provider statement"
              value={statementInput}
              onChange={(e) => setStatementInput(e.target.value)}
              className={cn(inputCls, 'tabular-nums sm:max-w-xs sm:flex-1')}
            />
            <button
              type="button"
              disabled={busy || statementMinor == null}
              onClick={() => void saveStatement()}
              className={cn(btn.secondary, half)}
            >
              Save closing
            </button>
            {hasPrior && !hasOpeningReset && !weekClosed ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void postBalanceUnknown()}
                data-testid="tag-balance-unknown-typed"
                className={cn(btn.secondary, half)}
              >
                I don&apos;t know
              </button>
            ) : null}
          </div>
          {hasPrior && editing ? (
            <button type="button" disabled={busy} onClick={() => setEditing(false)} className={cn(btn.secondary, half)}>
              Back to the worked-out balance
            </button>
          ) : null}
        </div>
      )}

      {!(showConfirmCard || showUnknownCard) && hasStatement && liveRoll.varianceMinor != null ? (
        <div
          className={cn(
            'flex items-center gap-3 rounded-2xl border px-4 py-3 text-[15px] font-semibold',
            tied
              ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46] dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
              : 'border-[#fde68a] bg-[#fffbeb] text-[#92400e] dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200',
          )}
        >
          {tied ? <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> : <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />}
          <span>
            Variance: <span className="tabular-nums">{fmtJ(liveRoll.varianceMinor, 'always')}</span>
            {tied ? ' — ties' : ' — investigate or explain.'}
          </span>
        </div>
      ) : null}

      {!weekClosed && !showConfirmCard && !hasOpeningReset && hasStatement && !tied && (liveRoll?.varianceMinor ?? 0) < 0 ? (
        <ReconUnexplainedTagUse
          weekKey={weekKey}
          gapMinor={Math.abs(liveRoll?.varianceMinor ?? 0)}
          onAdded={() => {
            void rollQuery.refetch();
            onRefresh();
          }}
        />
      ) : null}

      {!showConfirmCard && !hasOpeningReset && hasStatement && !tied ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button type="button" disabled={busy} onClick={() => void varianceAction('missing_topup')} className={cn(btn.secondary, half)}>
            Missing top-up
          </button>
          <button type="button" disabled={busy} onClick={() => void varianceAction('provider_fee')} className={cn(btn.secondary, half)}>
            Provider fee
          </button>
          <button type="button" disabled={busy} onClick={() => void varianceAction('investigate')} className={cn(btn.secondary, half)}>
            Investigate
          </button>
        </div>
      ) : null}

      {showResetOffer ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => setResetDialog('edit')}
          data-testid="tag-set-starting-balance"
          className={cn(btn.secondary, half)}
        >
          Set starting balance from statement
        </button>
      ) : null}

      {hasOpeningReset && data.openingReset?.undoable ? (
        <button type="button" disabled={busy} onClick={() => void undoOpeningReset()} className={cn(btn.secondary, half)}>
          Undo starting balance
        </button>
      ) : null}

      <ReconTagAccountOpeningResetDialog
        open={resetDialog != null}
        onOpenChange={(o) => !o && setResetDialog(null)}
        mode={resetDialog === 'read' ? 'read' : 'edit'}
        topUpsMinor={data.topUpsMinor}
        rebatesMinor={data.rebatesMinor ?? 0}
        tagUsageMinor={data.tagUsageMinor}
        previousOpeningMinor={previousOpeningMinor}
        reset={data.openingReset}
        savedStatementClosingMinor={data.openingReset ? null : data.statementClosingMinor}
        busy={busy}
        onConfirm={applyOpeningReset}
      />
    </div>
  );
}

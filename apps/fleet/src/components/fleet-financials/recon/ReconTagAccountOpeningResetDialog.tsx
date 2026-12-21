import React, { useMemo, useState } from 'react';
import {
  buildTagAccountOpeningResetPayload,
  fromMoneyMinor,
  type MoneyMinor,
} from '@roam/finance-core';
import { Info } from 'lucide-react';
import { cn } from '../../ui/utils';
import { btn, BusyLabel, inputCls, jd, labelCls } from './reconLook';
import { ReconSheet } from './ReconApprovalDialog';

export const TAG_OPENING_RESET_DEFAULT_REASON =
  'Old toll records were off; starting the new system from the statement';

/** J$ with 2 decimals and a true minus. */
function fmtJ(minor: number): string {
  return jd(fromMoneyMinor(minor as MoneyMinor));
}

export type TagOpeningResetView = {
  statementClosingMinor: number;
  openingMinor: number;
  previousOpeningMinor: number;
  differenceMinor: number;
  reason: string;
  actor?: string;
  at?: string;
};

export function ReconTagAccountOpeningResetDialog({
  open,
  onOpenChange,
  mode,
  topUpsMinor,
  rebatesMinor = 0,
  tagUsageMinor,
  previousOpeningMinor,
  reset,
  savedStatementClosingMinor,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'edit' | 'read';
  topUpsMinor: number;
  rebatesMinor?: number;
  tagUsageMinor: number;
  previousOpeningMinor: number;
  reset?: TagOpeningResetView | null;
  /** The statement closing already saved on step 4; the box starts with it (the opening was typed in by mistake 23 Nov). */
  savedStatementClosingMinor?: number | null;
  busy?: boolean;
  onConfirm?: (statementClosingMinor: number, reason: string) => void;
}) {
  const [statementInput, setStatementInput] = useState('');
  const [reason, setReason] = useState(TAG_OPENING_RESET_DEFAULT_REASON);

  React.useEffect(() => {
    if (!open || mode !== 'edit') return;
    const start = reset?.statementClosingMinor ?? savedStatementClosingMinor ?? null;
    setStatementInput(start != null ? String(fromMoneyMinor(start as MoneyMinor)) : '');
    setReason(TAG_OPENING_RESET_DEFAULT_REASON);
  }, [open, mode, reset?.statementClosingMinor, savedStatementClosingMinor]);

  const statementMinor = useMemo(() => {
    if (mode === 'read' && reset) return reset.statementClosingMinor;
    const raw = statementInput.trim().replace(/,/g, '');
    if (!raw) return null;
    const major = Number(raw);
    if (!Number.isFinite(major)) return null;
    return Math.round(major * 100);
  }, [mode, reset, statementInput]);

  const preview = useMemo(() => {
    if (statementMinor == null) return null;
    return buildTagAccountOpeningResetPayload({
      statementClosingMinor: statementMinor,
      previousOpeningMinor,
      topUpsMinor,
      rebatesMinor,
      tagUsageMinor,
      reason,
    });
  }, [statementMinor, previousOpeningMinor, topUpsMinor, rebatesMinor, tagUsageMinor, reason]);

  const read = mode === 'read' && reset;

  const row = 'flex items-start justify-between gap-4 py-3';
  return (
    <ReconSheet
      open={open}
      onOpenChange={onOpenChange}
      busy={busy}
      testId="tag-opening-reset-dialog"
      title={read ? 'Starting balance from statement' : 'Set starting balance from statement'}
      description={
        read
          ? 'One-time correction recorded on this week only. Earlier weeks are unchanged.'
          : 'The new toll system will open from your provider balance. Old-record carry is not used after this.'
      }
      footer={
        read ? (
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Close
          </button>
        ) : (
          <>
            <button type="button" className={btn.secondary} disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={btn.primary}
              disabled={busy || statementMinor == null || !reason.trim()}
              onClick={() => statementMinor != null && onConfirm?.(statementMinor, reason.trim())}
              data-testid="tag-reset-confirm"
            >
              <BusyLabel busy={!!busy}>Save starting balance</BusyLabel>
            </button>
          </>
        )
      }
    >
      {read ? (
        <dl className="divide-y divide-[#e9ecf5] rounded-2xl bg-[#f5f6fe] px-4 text-[15px] dark:divide-slate-700 dark:bg-slate-800/60">
          <div className={row}>
            <dt className="text-[#475569] dark:text-slate-300">Statement closing</dt>
            <dd className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{fmtJ(reset.statementClosingMinor)}</dd>
          </div>
          <div className={row}>
            <dt className="text-[#475569] dark:text-slate-300">Opening (corrected)</dt>
            <dd className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{fmtJ(reset.openingMinor)}</dd>
          </div>
          <div className={row}>
            <dt className="text-[#475569] dark:text-slate-300">Was (old records)</dt>
            <dd className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{fmtJ(reset.previousOpeningMinor)}</dd>
          </div>
          <div className={row}>
            <dt className="text-[#475569] dark:text-slate-300">Old-records correction</dt>
            <dd className="font-semibold tabular-nums text-[#4338ca] dark:text-indigo-300">{fmtJ(reset.differenceMinor)}</dd>
          </div>
          <div className={row}>
            <dt className="shrink-0 text-[#475569] dark:text-slate-300">Reason</dt>
            <dd className="text-right text-[#0b1026] dark:text-slate-100">{reset.reason}</dd>
          </div>
          {reset.actor ? (
            <div className={row}>
              <dt className="text-[#475569] dark:text-slate-300">By</dt>
              <dd className="text-right text-[#0b1026] dark:text-slate-100">{reset.actor}</dd>
            </div>
          ) : null}
          {reset.at ? (
            <div className={row}>
              <dt className="text-[#475569] dark:text-slate-300">When</dt>
              <dd className="text-right text-[#0b1026] dark:text-slate-100">{new Date(reset.at).toLocaleString()}</dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="tag-reset-statement" className={labelCls}>
              Statement closing balance
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-[#64748b]" aria-hidden>
                J$
              </span>
              <input
                id="tag-reset-statement"
                type="text"
                inputMode="decimal"
                placeholder="From provider statement"
                value={statementInput}
                onChange={(e) => setStatementInput(e.target.value)}
                className={cn(inputCls, '!pl-11 tabular-nums')}
              />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="tag-reset-reason" className={labelCls}>
              Reason
            </label>
            <input id="tag-reset-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          </div>
          {preview ? (
            <p
              className="flex gap-3 rounded-2xl border border-[#c7d2fe] bg-[#eef2ff] p-4 text-[15px] leading-6 text-[#3730a3] dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200"
              data-testid="tag-reset-preview"
            >
              <Info className="mt-1 h-5 w-5 shrink-0" aria-hidden />
              <span>
                Opening becomes <strong className="tabular-nums">{fmtJ(preview.openingMinor)}</strong> (was{' '}
                <span className="tabular-nums">{fmtJ(preview.previousOpeningMinor)}</span> from old records). Difference{' '}
                <strong className="tabular-nums">{fmtJ(preview.differenceMinor)}</strong> is recorded as an old-records
                correction.
              </span>
            </p>
          ) : null}
        </div>
      )}
    </ReconSheet>
  );
}

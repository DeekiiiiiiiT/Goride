import React, { useEffect, useMemo, useState } from 'react';
import { Undo } from 'lucide-react';
import { TollV2Popup } from '../TollV2Popup';
import { cn } from '../../../../ui/utils';
import { TollV2PrimaryButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { fmtTollMinor, formatTimeJm } from '../tollV2Format';
import { formatWeekTitle } from '../../weekListFormat';
import type { TollV2TakeBack, TollV2TakeBackCandidate } from '../types';

export function TollV2RecordTakeBackDialog({
  open,
  onOpenChange,
  takeBack,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  takeBack: TollV2TakeBack | null;
  busy: boolean;
  onSubmit: (opts: {
    candidate: TollV2TakeBackCandidate;
    bearer: 'driver' | 'fleet';
    reference: string;
    paidOn: string;
  }) => void;
}) {
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [bearer, setBearer] = useState<'driver' | 'fleet' | null>(null);
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState('');

  useEffect(() => {
    if (!open || !takeBack) return;
    setReference(takeBack.reference ?? '');
    setPaidOn(takeBack.paidOn?.slice(0, 10) ?? '');
    setCandidateId(null);
    setBearer(null);
  }, [open, takeBack]);

  const candidate = useMemo(
    () => takeBack?.candidates.find((c) => c.paybackId === candidateId) ?? null,
    [candidateId, takeBack],
  );

  const disabledReason = useMemo(() => {
    if (!candidate) return null;
    if (candidate.weekSealed && candidate.weekPaid) return null;
    if (candidate.weekSealed && !candidate.weekPaid) return 'Reopen that week\'s tolls first';
    return null;
  }, [candidate]);

  if (!takeBack) return null;

  const canSubmit = Boolean(
    candidate && bearer && reference.trim() && paidOn && !disabledReason && !busy,
  );

  const fieldCls =
    'h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] text-[#0b1026] outline-none focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12';
  const choiceCls = (on: boolean) =>
    cn(
      'rounded-2xl border-[1.5px] p-4 text-left transition',
      on
        ? 'border-[#4f46e5] bg-[#eef2ff] dark:bg-indigo-950/40'
        : 'border-[#e2e8f0] bg-white hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900',
    );

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title={`Uber took back ${fmtTollMinor(takeBack.amountMinor)}`}
      description="Choose the payback Uber reversed, then who bears it."
      icon={<Undo className="h-5 w-5" />}
      width="md"
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </TollV2SecondaryButton>
          <TollV2PrimaryButton
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              if (!candidate || !bearer) return;
              onSubmit({ candidate, bearer, reference, paidOn });
            }}
          >
            Record the take-back
          </TollV2PrimaryButton>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Which payback?</legend>
        {(takeBack.candidates ?? []).map((c) => (
          <label key={c.paybackId} className={cn('flex min-h-[56px] cursor-pointer items-center gap-3', choiceCls(candidateId === c.paybackId))}>
            <input
              type="radio"
              name="takeback-payback"
              className="h-5 w-5 shrink-0 accent-[#4f46e5]"
              checked={candidateId === c.paybackId}
              onChange={() => setCandidateId(c.paybackId)}
            />
            <span className="text-[15px] text-[#0b1026] dark:text-slate-100">
              <span className="font-bold tabular-nums">{fmtTollMinor(c.amountMinor)}</span>
              <span className="text-[#475569] dark:text-slate-400">
                {' '}
                · {formatWeekTitle(c.weekKey)} · trip {formatTimeJm(c.trip?.pickupAt)}
              </span>
            </span>
          </label>
        ))}
        {(takeBack.candidates ?? []).length === 0 ? (
          <p className="rounded-2xl bg-[#f5f6fe] px-4 py-4 text-[15px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-300">
            No payback of {fmtTollMinor(takeBack.amountMinor)} for this driver yet. It shows here once its Uber file is in.
          </p>
        ) : null}
      </fieldset>

      {candidate ? (
        <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Who bears it">
          {(
            [
              ['driver', 'The driver pays it back', takeBack.driverName ? `Charged to ${takeBack.driverName}` : ''],
              ['fleet', 'The fleet absorbs it', 'Counted as fleet cost'],
            ] as const
          ).map(([id, title, sub]) => (
            <button
              key={id}
              type="button"
              aria-pressed={bearer === id}
              disabled={!!disabledReason}
              onClick={() => setBearer(id)}
              className={cn('min-h-[64px] disabled:opacity-50', choiceCls(bearer === id))}
            >
              <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{title}</p>
              {sub ? <p className="mt-1 text-[13px] text-[#475569] dark:text-slate-400">{sub}</p> : null}
            </button>
          ))}
        </div>
      ) : null}

      {disabledReason ? (
        <p className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-[14px] font-medium text-[#92400e]">{disabledReason}</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="tb-ref" className="mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
            Uber reference
          </label>
          {/* The reference from Uber's file ties this record to the reported take-back, so it can't be changed. */}
          <input id="tb-ref" value={reference} readOnly className={cn(fieldCls, 'bg-[#f5f6fe] dark:bg-slate-800')} />
        </div>
        <div>
          <label htmlFor="tb-date" className="mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
            Taken back date
          </label>
          <input id="tb-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={fieldCls} />
        </div>
      </div>
    </TollV2Popup>
  );
}

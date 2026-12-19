import React, { useEffect, useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { TollV2Popup } from '../TollV2Popup';
import type { TollV2Charge, TollV2Suggestion, TollV2Trip } from '../types';
import {
  chargeWhen,
  fmtTollMinor,
  formatTimeJm,
  formatTripChoiceLabel,
  uberPaidBackLabel,
} from '../tollV2Format';
import { TollV2DangerOutlineButton, TollV2PrimaryButton } from '../TollV2Buttons';
import { cn } from '../../../../ui/utils';
import { TollV2PickTripTimeline } from './TollV2PickTripTimeline';

const NONE_ID = '__none__';

function msOf(iso: string | undefined | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

const minsWord = (n: number) => `${n} min${n === 1 ? '' : 's'}`;

/** Where the toll sits against the trip: before it started, during it, or after dropoff (P3-R4 check: compare with the start first). */
export function tollTimingNote(chargeAt: string, trip: TollV2Trip | null | undefined): string | null {
  if (!trip) return null;
  const toll = msOf(chargeAt);
  const start = msOf(trip.pickupAt) ?? msOf(trip.requestAt);
  const drop = msOf(trip.dropoffAt);
  if (toll == null) return null;
  if (start != null && toll < start) {
    const n = Math.max(1, Math.round((start - toll) / 60_000));
    return `Toll happened ${minsWord(n)} before the trip started, while driving to the pickup.`;
  }
  if (drop != null && toll <= drop) {
    const n = Math.round((drop - toll) / 60_000);
    return n === 0
      ? `Toll happened at ${formatTimeJm(chargeAt)}, at dropoff.`
      : `Toll happened at ${formatTimeJm(chargeAt)}, ${minsWord(n)} before dropoff.`;
  }
  if (drop != null && toll > drop) {
    const n = Math.max(1, Math.round((toll - drop) / 60_000));
    return `Toll happened ${minsWord(n)} after dropoff.`;
  }
  return null;
}

export function TollV2PickTripDialog({
  open,
  onOpenChange,
  charge,
  pickQueue,
  onConfirm,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  charge: TollV2Charge | null;
  pickQueue: { current: number; total: number };
  onConfirm: (suggestion: TollV2Suggestion) => void;
  onNone?: () => void;
  busy: boolean;
}) {
  const suggestions = charge?.suggestions ?? [];
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelected(suggestions[0]?.suggestionId ?? null);
    }
  }, [open, charge?.id, suggestions]);

  const selectedSug = suggestions.find((s) => s.suggestionId === selected) ?? suggestions[0];
  const noneSelected = selected === NONE_ID;

  const note = useMemo(() => {
    if (!selectedSug?.alsoFits?.length) return null;
    const first = selectedSug.alsoFits[0];
    return `This trip also fits the ${chargeWhen(first.occurredAt)} ${first.plazaName || 'toll'}`;
  }, [selectedSug, charge]);

  if (!charge) return null;

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Which trip was this toll on?"
      closeLabel="Close dialog"
      width="lg"
      description={
        <>
          {charge.plazaName || 'Toll'} · {chargeWhen(charge.occurredAt)} · {fmtTollMinor(charge.amountMinor)}
          {pickQueue.total > 1 ? (
            <span className="mt-0.5 block text-[13px] text-[#64748b]">
              {pickQueue.current} of {pickQueue.total} tolls to resolve
            </span>
          ) : null}
        </>
      }
      footer={
        <>
          <TollV2DangerOutlineButton type="button" data-testid="toll-v2-pick-cancel" onClick={() => onOpenChange(false)}>
            Cancel
          </TollV2DangerOutlineButton>
          <TollV2PrimaryButton
            type="button"
            disabled={busy || (!noneSelected && !selectedSug)}
            onClick={() => {
              if (noneSelected) {
                onOpenChange(false);
                return;
              }
              if (selectedSug) onConfirm(selectedSug);
            }}
          >
            {noneSelected ? 'Close' : 'Use this trip'}
          </TollV2PrimaryButton>
        </>
      }
    >
      <TollV2PickTripTimeline charge={charge} suggestions={suggestions} />
      <div className="max-h-[50vh] space-y-3 overflow-y-auto" role="radiogroup" aria-label="Trips">
        {suggestions.map((s) => {
          const trip = s.trip;
          const timing = tollTimingNote(charge.occurredAt ?? '', trip);
          const checked = (selected ?? suggestions[0]?.suggestionId) === s.suggestionId;
          return (
            <label key={s.suggestionId} className={choiceCls(checked)}>
              <input
                type="radio"
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#4f46e5]"
                name="toll-v2-pick-trip"
                checked={checked}
                onChange={() => setSelected(s.suggestionId)}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">Uber trip {formatTripChoiceLabel(trip)}</p>
                  <span className="shrink-0 rounded-full bg-[#e0f2fe] px-2.5 py-0.5 text-[13px] font-semibold text-[#0369a1]">
                    {uberPaidBackLabel(s.paidBackMinor)}
                  </span>
                </div>
                {timing ? <p className="text-[14px] text-[#475569] dark:text-slate-400">{timing}</p> : null}
              </div>
            </label>
          );
        })}
        <label className={choiceCls(noneSelected)} data-testid="toll-v2-pick-none">
          <input
            type="radio"
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#4f46e5]"
            name="toll-v2-pick-trip"
            checked={noneSelected}
            onChange={() => setSelected(NONE_ID)}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">None of these — decide who pays instead</p>
            <p className="text-[14px] text-[#475569] dark:text-slate-400">Leave this toll in Pick the right trip until you choose driver or fleet.</p>
          </div>
        </label>
        {note && !noneSelected ? (
          <p className="flex items-start gap-2 rounded-2xl border border-[#e0e7ff] bg-[#f5f3ff] px-4 py-3 text-[14px] text-[#4338ca] dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {note}
          </p>
        ) : null}
      </div>
    </TollV2Popup>
  );
}

function choiceCls(checked: boolean) {
  return cn(
    'flex min-h-[64px] cursor-pointer gap-3 rounded-[20px] border-[1.5px] px-4 py-4 transition',
    checked
      ? 'border-[#4f46e5] bg-[#f8f7ff] shadow-[0_8px_20px_-12px_rgba(79,70,229,0.5)] dark:bg-indigo-950/40'
      : 'border-[#e2e8f0] bg-white hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900',
  );
}

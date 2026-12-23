import React from 'react';
import { Banknote, Car, Check, Tag, UserX } from 'lucide-react';
import type { TollV2Charge, TollV2Suggestion } from './types';
import {
  chargeWhen,
  confidenceChipClass,
  confidenceLabel,
  decisionChipClass,
  decisionKindLabel,
  fmtTollMinor,
  formatDecidedAt,
  formatTripChoiceLabel,
  formatTimeJm,
  paidByChipLabel,
  rejectReasonLabel,
  tripPill,
  decisionUndoPayload,
} from './tollV2Format';
import { TollV2DangerOutlineButton, TollV2PrimaryButton, TollV2SecondaryButton } from './TollV2Buttons';
import { PhoneTollRow, phoneRowBtn, phoneSoftBtn } from './PhoneTollRow';
import { usePhoneFrame } from '../../../phone/PhoneFrame';
import { cn } from '../../../ui/utils';

export type TollV2RowActions = {
  onConfirm?: (c: TollV2Charge) => void;
  onPickTrip?: (c: TollV2Charge) => void;
  onPickSuggestion?: (c: TollV2Charge, s: TollV2Suggestion) => void;
  onCompareTimeline?: (c: TollV2Charge) => void;
  onDriverPays?: (c: TollV2Charge) => void;
  onFleetPays?: (c: TollV2Charge) => void;
  onCheckReceipt?: (c: TollV2Charge) => void;
  onReviewDuplicate?: (c: TollV2Charge) => void;
  onUndo?: (c: TollV2Charge) => void;
  readOnly?: boolean;
};

function TollRowIcon({ charge }: { charge: TollV2Charge }) {
  const cash = charge.paidBy?.toLowerCase() === 'cash';
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] dark:bg-indigo-950/40">
      {cash ? (
        <Banknote className="h-[18px] w-[18px] text-[#4f46e5]" aria-hidden />
      ) : (
        <Tag className="h-[18px] w-[18px] text-[#4f46e5]" aria-hidden />
      )}
    </div>
  );
}

/** Stitch row: line 1 = time · plaza, line 2 = plate + driver, line 3 = amount + Tag/Cash (fixed lines, so a long plaza never pushes chips around). */
function ChargeMeta({ charge }: { charge: TollV2Charge }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="whitespace-nowrap text-[15px] font-medium tabular-nums text-[#0b1026]">{chargeWhen(charge.occurredAt)}</span>
        <span className="text-[#cbd5e1]">·</span>
        <span className="truncate text-[15px] font-medium text-[#0b1026]">{charge.plazaName || 'Toll'}</span>
      </div>
      {charge.plate || charge.driverName ? (
        <div className="flex min-w-0 items-center gap-2">
          {charge.plate ? (
            <span className="shrink-0 rounded-md border-[1.5px] border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
              {charge.plate}
            </span>
          ) : null}
          {charge.driverName ? <span className="truncate text-[15px] text-[#475569]">{charge.driverName}</span> : null}
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <span className="text-[17px] font-bold tabular-nums text-[#0b1026]">{fmtTollMinor(charge.amountMinor)}</span>
        <span className="rounded-full bg-[#eef2ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">
          {paidByChipLabel(charge.paidBy)}
        </span>
      </div>
    </div>
  );
}

export function TollV2ChargeRow({ charge, actions }: { charge: TollV2Charge; actions: TollV2RowActions }) {
  const onPhone = usePhoneFrame() !== null;
  const sealed = actions.readOnly;
  const conf = confidenceLabel(charge.confidence);
  const topSug =
    charge.suggestions?.find((x) => x.top !== false && x.kind !== 'rider_pays_driver') ??
    charge.suggestions?.find((x) => x.kind !== 'rider_pays_driver');

  if (onPhone) {
    const pickTrip = actions.onCompareTimeline ?? actions.onPickTrip;
    const decided = charge.section === 'decided';
    const kind = charge.decision?.kind;
    const trip = charge.decision?.trip ?? topSug?.trip;
    const canPay = !sealed && (charge.section === 'no_trip' || charge.section === 'part_paid');
    return (
      <PhoneTollRow
        charge={charge}
        chip={decided ? (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-semibold ${decisionChipClass(kind)}`}>{decisionKindLabel(kind)}</span>
        ) : undefined}
        lines={decided ? [
          trip ? `Uber trip ${formatTimeJm(trip.requestAt)}–${formatTimeJm(trip.dropoffAt || trip.pickupAt)}` : null,
          kind === 'duplicate' && !charge.decision?.at && !charge.decision?.by ? 'Found automatically' : formatDecidedAt(charge.decision?.at, charge.decision?.by),
        ] : [
          charge.offlineFlag ? (
            <span className="font-semibold text-[#be123c]" data-testid="toll-v2-offline-flag">Driver offline at {formatTimeJm(charge.occurredAt)} · likely personal</span>
          ) : charge.section === 'no_trip' && charge.driverStatus === 'online' ? (
            <span data-testid="toll-v2-status-online">Driver was online on Uber, waiting or driving to a pickup</span>
          ) : charge.section === 'no_trip' && charge.driverStatus === 'no_timeline' ? (
            <span data-testid="toll-v2-status-no-timeline">No activity timeline for this day</span>
          ) : null,
          charge.section === 'part_paid' || (charge.openMinor > 0 && charge.openMinor < charge.amountMinor) ? (
            <span data-testid="toll-v2-part-paid-line">
              Paid back {fmtTollMinor(charge.allocatedMinor ?? charge.amountMinor - charge.openMinor)} ·{' '}
              <span className="font-semibold text-[#0b1026]">{fmtTollMinor(charge.openMinor)} left</span>
            </span>
          ) : null,
          charge.section === 'awaiting_cash' ? <span className="font-medium text-[#92400e]">Waiting for the rider&apos;s cash</span> : null,
          topSug && (charge.section === 'suggested' || charge.section === 'no_trip') ? `Uber trip ${tripPill(topSug.trip, topSug.paidBackMinor)}` : null,
          kind === 'receipt_rejected' && charge.decision?.reasonCode ? rejectReasonLabel(charge.decision.reasonCode) : null,
        ]}
        buttons={sealed ? null : (
          <>
            {charge.section === 'pick' ? (
              <>
                {(charge.suggestions ?? []).map((s) => (
                  <TollV2SecondaryButton key={s.suggestionId} type="button" className={cn(phoneSoftBtn, 'basis-full')} onClick={() => actions.onPickSuggestion?.(charge, s)}>
                    {formatTripChoiceLabel(s.trip)}
                  </TollV2SecondaryButton>
                ))}
                {pickTrip ? (
                  <TollV2SecondaryButton type="button" className={cn(phoneRowBtn, 'basis-full')} onClick={() => pickTrip(charge)}>Compare on a timeline</TollV2SecondaryButton>
                ) : null}
              </>
            ) : null}
            {charge.section === 'suggested' && actions.onConfirm ? (
              <>
                <TollV2SecondaryButton type="button" className={phoneSoftBtn} onClick={() => actions.onConfirm!(charge)}>Confirm</TollV2SecondaryButton>
                {pickTrip ? <TollV2SecondaryButton type="button" className={phoneRowBtn} onClick={() => pickTrip(charge)}>Pick another trip</TollV2SecondaryButton> : null}
              </>
            ) : null}
            {canPay && actions.onDriverPays ? (
              <TollV2SecondaryButton type="button" className={charge.offlineFlag ? phoneSoftBtn : phoneRowBtn} onClick={() => actions.onDriverPays!(charge)}>Driver pays</TollV2SecondaryButton>
            ) : null}
            {canPay && actions.onFleetPays ? (
              <TollV2SecondaryButton type="button" className={phoneRowBtn} onClick={() => actions.onFleetPays!(charge)}>Fleet pays</TollV2SecondaryButton>
            ) : null}
            {charge.section === 'receipts' && actions.onCheckReceipt ? (
              <TollV2SecondaryButton type="button" className={phoneSoftBtn} onClick={() => actions.onCheckReceipt!(charge)}>Check receipt</TollV2SecondaryButton>
            ) : null}
            {charge.section === 'duplicates' && actions.onReviewDuplicate ? (
              <TollV2SecondaryButton type="button" className={phoneSoftBtn} onClick={() => actions.onReviewDuplicate!(charge)}>Review</TollV2SecondaryButton>
            ) : null}
            {decided && decisionUndoPayload(charge.decision) && actions.onUndo ? (
              <TollV2DangerOutlineButton type="button" className={phoneRowBtn} onClick={() => actions.onUndo!(charge)}>Undo</TollV2DangerOutlineButton>
            ) : null}
          </>
        )}
      />
    );
  }

  if (charge.section === 'pick') {
    const whenLine = (
      <>
        <span className="whitespace-nowrap text-[15px] font-medium tabular-nums text-[#0b1026]" data-testid="toll-v2-pick-when">
          {chargeWhen(charge.occurredAt)}
        </span>
        <span className="text-[#cbd5e1]">·</span>
        <span className="text-[15px] font-medium text-[#0b1026]">{charge.plazaName || 'Toll'}</span>
      </>
    );
    return (
      <li className="flex flex-col gap-3 rounded-[20px] border border-[#e9ecf5] bg-[#fbfbff] p-4 dark:border-slate-700 dark:bg-slate-900/60 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <TollRowIcon charge={charge} />
          {whenLine}
          {charge.plate ? (
            <span className="rounded-md border-[1.5px] border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
              {charge.plate}
            </span>
          ) : null}
          {charge.driverName ? <span className="text-[15px] text-[#475569]">{charge.driverName}</span> : null}
          <span className="text-[17px] font-bold tabular-nums text-[#0b1026]">{fmtTollMinor(charge.amountMinor)}</span>
          {conf ? (
            <span className={`rounded-full px-2 py-0.5 text-[13px] font-semibold ${confidenceChipClass(charge.confidence)}`}>
              {conf}
            </span>
          ) : null}
        </div>
        {!sealed ? (
          <div className="flex w-full min-w-0 flex-col gap-2 xl:w-auto xl:max-w-md xl:shrink-0">
            <span className="text-[13px] font-medium text-[#475569]">Choose trip:</span>
            <div className="flex flex-wrap items-center gap-2">
              {(charge.suggestions ?? []).map((s) => (
                <TollV2SecondaryButton
                  key={s.suggestionId}
                  type="button"
                  className="text-left"
                  onClick={() => actions.onPickSuggestion?.(charge, s)}
                >
                  <span className="inline-flex items-center gap-1">
                    <Check className="h-3.5 w-3.5 text-[#475569]" aria-hidden />
                    {formatTripChoiceLabel(s.trip)}
                  </span>
                </TollV2SecondaryButton>
              ))}
            </div>
            {actions.onCompareTimeline || actions.onPickTrip ? (
              <TollV2SecondaryButton
                type="button"
                className="w-fit"
                onClick={() =>
                  actions.onCompareTimeline ? actions.onCompareTimeline(charge) : actions.onPickTrip!(charge)
                }
              >
                Compare on a timeline
              </TollV2SecondaryButton>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  if (charge.section === 'decided') {
    const kind = charge.decision?.kind;
    const trip = charge.decision?.trip ?? topSug?.trip;
    return (
      <li className="flex flex-col gap-3 rounded-[20px] border border-[#e9ecf5] bg-[#fbfbff] p-4 dark:border-slate-700 dark:bg-slate-900/60 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${decisionChipClass(kind)}`}
          >
            {kind === 'matched' ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
            {decisionKindLabel(kind)}
          </span>
          <span className="text-[15px] font-medium tabular-nums text-[#0b1026]">{chargeWhen(charge.occurredAt)}</span>
          <span className="text-[15px] text-[#0b1026]">{charge.plazaName || 'Toll'}</span>
          <span className="text-[15px] font-bold tabular-nums">{fmtTollMinor(charge.amountMinor)}</span>
          {trip ? (
            <span className="rounded-xl border border-[#cbd5e1] bg-white px-2 py-1 text-[13px] text-[#0b1026]">
              Uber trip {formatTimeJm(trip.requestAt)}–{formatTimeJm(trip.dropoffAt || trip.pickupAt)}
            </span>
          ) : null}
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <span className="text-[13px] text-[#475569]">
            {charge.decision?.kind === 'duplicate' && !charge.decision?.at && !charge.decision?.by
              ? 'Found automatically'
              : formatDecidedAt(charge.decision?.at, charge.decision?.by)}
          </span>
          {!sealed && decisionUndoPayload(charge.decision) && actions.onUndo ? (
            <TollV2DangerOutlineButton type="button" onClick={() => actions.onUndo!(charge)}>
              Undo
            </TollV2DangerOutlineButton>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-3 rounded-[20px] border border-[#e9ecf5] bg-[#fbfbff] p-4 dark:border-slate-700 dark:bg-slate-900/60 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 flex-1 gap-3">
        <TollRowIcon charge={charge} />
        <div className="min-w-0 flex-1 space-y-2">
          <ChargeMeta charge={charge} />
          {charge.offlineFlag ? (
            <p
              className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#ffe4e6] px-2.5 py-0.5 text-[13px] font-semibold text-[#be123c]"
              data-testid="toll-v2-offline-flag"
            >
              <UserX className="h-3.5 w-3.5" aria-hidden />
              Driver offline at {formatTimeJm(charge.occurredAt)} · likely personal
            </p>
          ) : charge.section === 'no_trip' && charge.driverStatus === 'online' ? (
            <p className="text-[13px] text-[#475569]" data-testid="toll-v2-status-online">
              Driver was online on Uber, waiting or driving to a pickup
            </p>
          ) : charge.section === 'no_trip' && charge.driverStatus === 'no_timeline' ? (
            <p className="text-[13px] text-[#475569]" data-testid="toll-v2-status-no-timeline">
              No activity timeline for this day
            </p>
          ) : null}
          {charge.section === 'part_paid' || (charge.openMinor > 0 && charge.openMinor < charge.amountMinor) ? (
            <p className="text-[15px] text-[#0b1026]" data-testid="toll-v2-part-paid-line">
              {fmtTollMinor(charge.amountMinor)} · paid back {fmtTollMinor(charge.allocatedMinor ?? charge.amountMinor - charge.openMinor)} ·{' '}
              <span className="font-semibold">{fmtTollMinor(charge.openMinor)} left</span>
            </p>
          ) : null}
          {charge.section === 'awaiting_cash' ? (
            <p className="text-[13px] font-medium text-[#92400e]">Waiting for the rider&apos;s cash</p>
          ) : null}
          {topSug && (charge.section === 'suggested' || charge.section === 'no_trip') ? (
            <div className="flex max-w-lg items-start gap-2 rounded-xl border border-[#bae6fd] bg-[#f0f9ff] px-3 py-2 dark:border-sky-900 dark:bg-sky-950/30 text-[13px] text-[#0b1026]">
              <Car className="mt-0.5 h-4 w-4 shrink-0 text-[#475569]" aria-hidden />
              <span>
                Uber trip {tripPill(topSug.trip, topSug.paidBackMinor)}
              </span>
            </div>
          ) : null}
          {charge.decision?.kind === 'receipt_rejected' && charge.decision.reasonCode ? (
            <p className="text-[13px] text-[#475569]">{rejectReasonLabel(charge.decision.reasonCode)}</p>
          ) : null}
        </div>
      </div>
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
        {conf && charge.section !== 'decided' ? (
          <span className={`rounded-full px-2 py-0.5 text-[13px] font-semibold ${confidenceChipClass(charge.confidence)}`}>
            {conf}
          </span>
        ) : null}
        {!sealed && charge.section === 'suggested' && actions.onConfirm ? (
          <>
            <TollV2PrimaryButton type="button" onClick={() => actions.onConfirm!(charge)}>
              Confirm
            </TollV2PrimaryButton>
            {actions.onCompareTimeline ?? actions.onPickTrip ? (
              <TollV2SecondaryButton
                type="button"
                onClick={() =>
                  actions.onCompareTimeline ? actions.onCompareTimeline(charge) : actions.onPickTrip!(charge)
                }
              >
                Pick another trip
              </TollV2SecondaryButton>
            ) : null}
          </>
        ) : null}
        {!sealed && (charge.section === 'no_trip' || charge.section === 'part_paid') ? (
          <>
            {actions.onDriverPays ? (
              charge.offlineFlag ? (
                <TollV2PrimaryButton type="button" onClick={() => actions.onDriverPays!(charge)}>
                  Driver pays
                </TollV2PrimaryButton>
              ) : (
                <TollV2SecondaryButton type="button" onClick={() => actions.onDriverPays!(charge)}>
                  Driver pays
                </TollV2SecondaryButton>
              )
            ) : null}
            {actions.onFleetPays ? (
              <TollV2SecondaryButton type="button" onClick={() => actions.onFleetPays!(charge)}>
                Fleet pays
              </TollV2SecondaryButton>
            ) : null}
          </>
        ) : null}
        {!sealed && charge.section === 'receipts' && actions.onCheckReceipt ? (
          <TollV2PrimaryButton type="button" onClick={() => actions.onCheckReceipt!(charge)}>
            Check receipt
          </TollV2PrimaryButton>
        ) : null}
        {!sealed && charge.section === 'duplicates' && actions.onReviewDuplicate ? (
          <TollV2PrimaryButton type="button" onClick={() => actions.onReviewDuplicate!(charge)}>
            Review
          </TollV2PrimaryButton>
        ) : null}
      </div>
    </li>
  );
}

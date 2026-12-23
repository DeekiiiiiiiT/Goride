import React from 'react';
import { ArrowLeft, ArrowRight, Banknote, Car, Check, Lock } from 'lucide-react';
import type { TollV2Charge, TollV2Desk, TollV2KeptPayback, TollV2PartNo, TollV2Payback, TollV2Suggestion } from './types';
import {
  PART_META,
  PART_NOS,
  chargesInPart,
  part5Paybacks,
  pillFor,
  pillStatusLabel,
  splitMatches,
  topSuggestion,
} from './tollV2Parts';
import { chargeWhen, fmtTollMinor, formatTripWindow } from './tollV2Format';
import { TollV2Sections } from './TollV2Sections';
import { TollV2ChargeRow, type TollV2RowActions } from './TollV2ChargeRow';
import { TollV2PrimaryButton, TollV2SecondaryButton } from './TollV2Buttons';
import { PhoneTollRow, phoneRowBtn, phoneSoftBtn } from './PhoneTollRow';
import { PhoneFixed, PhoneHelp, usePhoneFrame } from '../../../phone/PhoneFrame';
import { useChosenTabInView } from '../../../business-finance/PhoneRow';
import { cn } from '../../../ui/utils';
import { headingFont } from '../../../settings/settingsLook';

/** The six-pill progress row (Stitch `tolls_part_3_disputes_with_uber_12_to_send` pill style for every part). */
export function TollV2PartsRow({
  desk,
  current,
  onGo,
}: {
  desk: TollV2Desk;
  current: TollV2PartNo;
  onGo: (p: TollV2PartNo) => void;
}) {
  const row = useChosenTabInView<HTMLOListElement>(String(current));
  return (
    <PhoneFixed>
    <nav aria-label="Toll parts" data-testid="toll-v2-parts-row" className="space-y-2">
      <ol ref={row} className="max-md:!-mx-4 max-md:!px-4 max-md:!pb-0 -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:grid md:grid-cols-6 md:overflow-visible">
        {PART_NOS.map((n) => {
          const pill = pillFor(desk, n);
          const on = n === current;
          const clear = pill?.status === 'clear' || pill?.status === 'sealed' || pill?.status === 'ready';
          const status = pillStatusLabel(pill, desk.disputes);
          const hot = pill?.status === 'todo' || pill?.status === 'blocked';
          return (
            <li key={n} className="shrink-0 md:min-w-0">
              <button
                type="button"
                onClick={() => onGo(n)}
                aria-current={on ? 'step' : undefined}
                aria-label={`Part ${n} ${PART_META[n].pill}: ${status}`}
                data-testid={`toll-v2-pill-${n}`}
                data-status={pill?.status ?? 'clear'}
                className={cn(
                  'flex min-h-[44px] max-md:min-h-12 items-center gap-2 rounded-full px-4 py-2 text-left transition md:min-h-[64px] md:w-full md:flex-col md:items-start md:justify-center md:gap-1 md:rounded-2xl md:px-3',
                  on
                    ? 'bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                    : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[14px] font-semibold md:w-full">
                  {clear && !on ? <Check className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden /> : null}
                  {n === 6 && !on && !clear ? <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
                  <span className="md:truncate">
                    {n} {PART_META[n].pill}
                  </span>
                </span>
                <span
                  className={cn(
                    'whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold md:max-w-full md:truncate',
                    on
                      ? 'bg-white/20 text-white'
                      : hot
                        ? 'bg-[#fef3c7] text-[#92400e]'
                        : pill?.status === 'waiting'
                          ? 'bg-[#e0e7ff] text-[#4338ca]'
                          : clear
                            ? 'bg-[#d1fae5] text-[#047857]'
                            : 'bg-[#f1f5f9] text-[#475569]',
                  )}
                >
                  {status}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eef0f6] max-md:hidden dark:bg-slate-800" aria-hidden>
        <div className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] transition-all" style={{ width: `${(current / 6) * 100}%` }} />
      </div>
    </nav>
    </PhoneFixed>
  );
}

/** The part card: title, subtitle, status chip, body, and the Back · "Part N of 6" · Next footer. Next is never blocked. */
export function TollV2PartCard({
  desk,
  part,
  onGo,
  children,
}: {
  desk: TollV2Desk;
  part: TollV2PartNo;
  onGo: (p: TollV2PartNo) => void;
  children: React.ReactNode;
}) {
  const meta = PART_META[part];
  const pill = pillFor(desk, part);
  const status = pillStatusLabel(pill, desk.disputes);
  const hot = pill?.status === 'todo' || pill?.status === 'blocked';
  const next = part < 6 ? ((part + 1) as TollV2PartNo) : null;
  const prev = part > 1 ? ((part - 1) as TollV2PartNo) : null;
  return (
    <section
      className="mt-4 flex flex-col gap-6 rounded-[24px] max-md:!mt-0 max-md:!gap-3 max-md:!rounded-none max-md:!border-0 max-md:!bg-transparent max-md:!p-0 border border-[#e9ecf5] bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6"
      data-testid={`toll-v2-part-card-${part}`}
      aria-labelledby={`toll-v2-part-title-${part}`}
    >
      <PhoneHelp text={meta.subtitle} />
      <header className="flex items-start justify-between gap-4 max-md:hidden">
        <div>
          <h2 id={`toll-v2-part-title-${part}`} className="text-[22px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {meta.title}
          </h2>
          <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-400">{meta.subtitle}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-semibold ${
            hot ? 'bg-[#fef3c7] text-[#92400e]' : pill?.status === 'waiting' ? 'bg-[#e0e7ff] text-[#4338ca]' : 'bg-[#d1fae5] text-[#047857]'
          }`}
          data-testid="toll-v2-part-chip"
        >
          {status}
        </span>
      </header>
      {children}
      <footer className="flex items-center justify-between gap-2 max-md:hidden border-t border-[#eef0f6] pt-4 dark:border-slate-800">
        <TollV2SecondaryButton
          type="button"
          className="w-auto"
          disabled={!prev}
          onClick={() => prev && onGo(prev)}
          data-testid="toll-v2-part-back"
        >
          <ArrowLeft className="mr-1 h-4 w-4" aria-hidden /> Back
        </TollV2SecondaryButton>
        <span className="text-[13px] font-medium text-[#475569]">Part {part} of 6</span>
        {next ? (
          <TollV2PrimaryButton type="button" className="w-auto" onClick={() => onGo(next)} data-testid="toll-v2-part-next">
            <span className="hidden sm:inline">Next: {PART_META[next].title}</span>
            <span className="sm:hidden">Next</span>
            <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
          </TollV2PrimaryButton>
        ) : (
          <span className="w-[72px]" aria-hidden />
        )}
      </footer>
    </section>
  );
}

export type TollV2RiderActions = {
  onRiderDriverPays: (c: TollV2Charge, s: TollV2Suggestion) => void;
  onRiderFleetPays: (c: TollV2Charge, s: TollV2Suggestion) => void;
  onConfirmAllRider: () => void;
};

/** Part 1: Uber paid it back (payback matches) + InDrive rider pays the driver (no payback, no score). */
export function TollV2MatchesPart({
  charges,
  rowActions,
  sureCount,
  onConfirmAllSure,
  rider,
  busy,
}: {
  charges: TollV2Charge[];
  rowActions: TollV2RowActions;
  sureCount: number;
  onConfirmAllSure?: () => void;
  rider: TollV2RiderActions;
  busy: boolean;
}) {
  const { payback, rider: riderRows } = splitMatches(charges);
  const sealed = !!rowActions.readOnly;
  return (
    <div className="flex flex-col gap-6 max-md:gap-4" data-testid="toll-v2-part-matches">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[17px] font-bold text-[#0b1026] dark:text-slate-50">
            Uber paid it back
            <span className="rounded-full bg-[#eef2ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">
              {payback.length} match{payback.length === 1 ? '' : 'es'}
            </span>
          </h3>
          {!sealed && sureCount > 0 && onConfirmAllSure ? (
            <TollV2PrimaryButton type="button" onClick={onConfirmAllSure} data-testid="toll-v2-confirm-all-open">
              <Check className="mr-1 h-4 w-4" aria-hidden /> Confirm all sure matches ({sureCount})
            </TollV2PrimaryButton>
          ) : null}
        </div>
        {payback.length === 0 ? (
          <EmptyRow text="Nothing to confirm" testId="toll-v2-empty-matches" />
        ) : (
          <ul className="flex flex-col gap-3">
            {payback.map((c) => (
              <TollV2ChargeRow key={c.id} charge={c} actions={rowActions} />
            ))}
          </ul>
        )}
      </section>

      {riderRows.length > 0 ? (
        <section className="flex flex-col gap-3" data-testid="toll-v2-rider-matches">
          <div className="flex flex-col gap-1">
            <h3 className="flex items-center gap-2 text-[17px] font-bold text-[#0b1026] dark:text-slate-50">
              InDrive: rider pays the driver
              <span className="rounded-full bg-[#eef2ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">
                {riderRows.length} match{riderRows.length === 1 ? '' : 'es'}
              </span>
            </h3>
            <p className="text-[15px] text-[#475569] max-md:hidden">
              On an InDrive cash trip, the rider owes the toll and the driver collects it in cash.
            </p>
          </div>
          {!sealed ? (
            <TollV2PrimaryButton
              type="button"
              className="w-fit self-start max-md:!w-full"
              disabled={busy}
              onClick={rider.onConfirmAllRider}
              data-testid="toll-v2-rider-confirm-all"
            >
              <Check className="mr-1 h-4 w-4" aria-hidden /> Confirm all Driver pays ({riderRows.length})
            </TollV2PrimaryButton>
          ) : null}
          <ul className="flex flex-col gap-3">
            {riderRows.map((c) => (
              <RiderRow key={c.id} charge={c} sealed={sealed} busy={busy} rider={rider} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function RiderRow({
  charge,
  sealed,
  busy,
  rider,
}: {
  charge: TollV2Charge;
  sealed: boolean;
  busy: boolean;
  rider: TollV2RiderActions;
}) {
  const s = topSuggestion(charge)!;
  const onPhone = usePhoneFrame() !== null;
  if (onPhone) {
    return (
      <PhoneTollRow
        testId={`toll-v2-rider-row-${charge.id}`}
        charge={charge}
        lines={[`InDrive trip ${formatTripWindow(s.trip)}`, <span key="why" data-testid="toll-v2-rider-reason">Rider owed it, driver collects in cash</span>]}
        buttons={sealed ? null : (
          <>
            <TollV2SecondaryButton type="button" className={phoneSoftBtn} disabled={busy} onClick={() => rider.onRiderDriverPays(charge, s)} data-testid="toll-v2-rider-driver-pays">
              Confirm Driver pays
            </TollV2SecondaryButton>
            <TollV2SecondaryButton type="button" className={phoneRowBtn} disabled={busy} onClick={() => rider.onRiderFleetPays(charge, s)} data-testid="toll-v2-rider-fleet-pays">
              Fleet pays
            </TollV2SecondaryButton>
          </>
        )}
      />
    );
  }
  return (
    <li
      className="flex flex-col gap-3 rounded-[20px] border border-[#e9ecf5] bg-[#fbfbff] p-4 dark:border-slate-700 dark:bg-slate-900/60 xl:flex-row xl:items-center xl:justify-between"
      data-testid={`toll-v2-rider-row-${charge.id}`}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] dark:bg-indigo-950/40">
          <Banknote className="h-[18px] w-[18px] text-[#4f46e5]" aria-hidden />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="whitespace-nowrap text-[15px] font-medium tabular-nums text-[#0b1026]">{chargeWhen(charge.occurredAt)}</span>
            <span className="text-[#cbd5e1]">·</span>
            <span className="truncate text-[15px] font-medium text-[#0b1026]">{charge.plazaName || 'Toll'}</span>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {charge.plate ? (
              <span className="rounded-md border-[1.5px] border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">{charge.plate}</span>
            ) : null}
            {charge.driverName ? <span className="truncate text-[15px] text-[#475569]">{charge.driverName}</span> : null}
            <span className="text-[17px] font-bold tabular-nums text-[#0b1026]">{fmtTollMinor(charge.amountMinor)}</span>
          </div>
          <div className="flex max-w-lg items-start gap-2 rounded-xl border border-[#bae6fd] bg-[#f0f9ff] px-3 py-2 dark:border-sky-900 dark:bg-sky-950/30 text-[13px] text-[#0b1026]">
            <Car className="mt-0.5 h-4 w-4 shrink-0 text-[#475569]" aria-hidden />
            <span>InDrive trip {formatTripWindow(s.trip)}</span>
          </div>
          <p className="text-[13px] italic text-[#475569]" data-testid="toll-v2-rider-reason">
            Rider owed it, driver collects in cash
          </p>
        </div>
      </div>
      {!sealed ? (
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <TollV2PrimaryButton type="button" disabled={busy} onClick={() => rider.onRiderDriverPays(charge, s)} data-testid="toll-v2-rider-driver-pays">
            Confirm Driver pays
          </TollV2PrimaryButton>
          <TollV2SecondaryButton type="button" disabled={busy} onClick={() => rider.onRiderFleetPays(charge, s)} data-testid="toll-v2-rider-fleet-pays">
            Fleet pays
          </TollV2SecondaryButton>
        </div>
      ) : null}
    </li>
  );
}

function EmptyRow({ text, testId }: { text: string; testId: string }) {
  return (
    <p className="flex items-center gap-2 rounded-2xl bg-[#f5f6fe] px-4 py-4 max-md:border max-md:border-[#e9ecf5] max-md:bg-white text-[15px] text-[#475569]" data-testid={testId}>
      <Check className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden />
      {text}
    </p>
  );
}

/** Parts 2, 4 and 5 reuse today's groups and rows unchanged (AD1), each with only the charges of its part. */
export function TollV2SectionsPart({
  part,
  desk,
  rowActions,
}: {
  part: 2 | 4 | 5;
  desk: TollV2Desk;
  rowActions: TollV2RowActions & {
    onLinkPayback?: (p: TollV2Payback) => void;
    onLeaveUnlinked?: (p: TollV2Payback) => void;
    onUndoKept?: (k: TollV2KeptPayback) => void;
  };
}) {
  const charges = chargesInPart(desk.charges, part);
  const only =
    part === 2 ? ['pick'] : part === 4 ? ['no_trip'] : ['receipts', 'awaiting_cash', 'part_paid', 'duplicates', 'paybacks'];
  return (
    <div data-testid={`toll-v2-part-sections-${part}`}>
      <TollV2Sections
        charges={charges}
        paybacks={part === 5 ? part5Paybacks(desk.paybacks ?? [], desk.blockers) : []}
        kept={part === 5 ? desk.kept ?? [] : []}
        rowActions={rowActions}
        sureCount={0}
        sealed={desk.sealed}
        only={only}
        bare={part !== 5}
      />
    </div>
  );
}

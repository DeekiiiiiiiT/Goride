import React, { useState } from 'react';
import { AlertTriangle, Check, Clock, Smartphone, Undo2 } from 'lucide-react';
import type { TollV2DisputeResult, TollV2DisputeRow, TollV2DisputesBlock } from './types';
import { fmtTollMinor, formatDecidedAt } from './tollV2Format';
import {
  daysLeftText,
  disputeMoneyLine,
  disputeOwedChip,
  disputeStateChip,
  disputeTitle,
  disputeTripPill,
  fromWeekChip,
  resultChip,
  type DisputeChip,
} from './tollV2Parts';
import { TollV2DangerOutlineButton, TollV2PrimaryButton, TollV2SecondaryButton } from './TollV2Buttons';
import { PhoneHelp, usePhoneFrame } from '../../../phone/PhoneFrame';
import { phoneRowBtn, phoneSoftBtn } from './PhoneTollRow';

const TONE: Record<DisputeChip['tone'], string> = {
  amber: 'bg-[#fef3c7] text-[#92400e]',
  blue: 'bg-[#e0e7ff] text-[#4338ca]',
  red: 'bg-[#ffe4e6] text-[#be123c]',
  green: 'bg-[#d1fae5] text-[#059669]',
  grey: 'bg-[#f5f6fe] text-[#475569]',
};

export type TollV2DisputeActions = {
  onMarkSent: (d: TollV2DisputeRow) => void;
  onRefundReceived: (d: TollV2DisputeRow) => void;
  onLost: (d: TollV2DisputeRow) => void;
  onOpenTrip: (d: TollV2DisputeRow) => void;
  onUndoResult: (r: TollV2DisputeResult) => void;
};

const FIRST_ROWS = 5;

export function TollV2DisputesPart({
  disputes,
  results,
  busy,
  actions,
}: {
  disputes: TollV2DisputesBlock;
  results: TollV2DisputeResult[];
  busy: boolean;
  actions: TollV2DisputeActions;
}) {
  const onPhone = usePhoneFrame() !== null;
  const [showAll, setShowAll] = useState(false);
  const active = disputes.active ?? [];
  const rows = showAll ? active : active.slice(0, FIRST_ROWS);
  const { toSend, sent, late } = disputes.tiles;
  // Owner 21 Nov: two tabs at the top, so the results are not at the bottom of a long list.
  const [tab, setTab] = useState<'open' | 'results'>(() => (active.length === 0 && results.length > 0 ? 'results' : 'open'));
  const openMinor = active.reduce((n, d) => n + (d.leftMinor ?? 0), 0);

  return (
    <div className="flex flex-col gap-5 max-md:gap-3" data-testid="toll-v2-part-disputes">
      <PhoneHelp text="The driver sees each dispute in the Roam driver app with the text to copy into Uber." />
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#f5f6fe] p-1 max-md:border max-md:border-[#e9ecf5] max-md:bg-white" role="tablist" aria-label="Disputes">
        <DisputeTab
          selected={tab === 'open'}
          onClick={() => setTab('open')}
          label="Open disputes"
          sub={active.length === 0 ? 'None' : `${active.length} · ${fmtTollMinor(openMinor)}`}
          testId="toll-v2-disputes-tab-open"
        />
        <DisputeTab
          selected={tab === 'results'}
          onClick={() => setTab('results')}
          label="Results this week"
          sub={results.length === 0 ? 'None yet' : String(results.length)}
          testId="toll-v2-disputes-tab-results"
        />
      </div>

      {tab === 'open' ? (
        <>
          <div className="grid grid-cols-1 gap-3 max-md:grid-cols-3 max-md:gap-0 max-md:rounded-[20px] max-md:border max-md:border-[#e9ecf5] max-md:bg-white max-md:px-2 max-md:py-1 sm:grid-cols-3">
            <Tile label="To send" count={toSend.count} amountMinor={toSend.amountMinor} tone={toSend.count ? 'amber' : 'none'} testId="toll-v2-tile-to-send" />
            <Tile label={onPhone ? 'With Uber' : 'Sent, waiting on Uber'} count={sent.count} amountMinor={sent.amountMinor} tone={sent.count ? 'blue' : 'none'} testId="toll-v2-tile-sent" />
            <Tile label="Late" count={late.count} amountMinor={late.amountMinor} tone={late.count ? 'red' : 'none'} testId="toll-v2-tile-late" />
          </div>

          {active.length === 0 ? (
            <p className="flex items-center gap-2 text-[15px] text-[#475569]" data-testid="toll-v2-empty-disputes">
              <Check className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden />
              Nothing to review
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((d) => (
                <DisputeRow key={d.id} d={d} busy={busy} actions={actions} />
              ))}
            </ul>
          )}
          {active.length > FIRST_ROWS && !showAll ? (
            <div className="flex justify-center">
              <TollV2SecondaryButton type="button" onClick={() => setShowAll(true)} data-testid="toll-v2-disputes-show-all">
                Show all {active.length} disputes
              </TollV2SecondaryButton>
            </div>
          ) : null}

          {active.length > 0 ? (
            <p className="flex items-center justify-center gap-2 py-1 text-center max-md:hidden text-[13px] text-[#475569] sm:text-[15px]">
              <Smartphone className="h-4 w-4 shrink-0" aria-hidden />
              The driver sees each dispute in the Roam driver app with the text to copy into Uber.
            </p>
          ) : null}
        </>
      ) : results.length === 0 ? (
        <p className="flex items-center gap-2 text-[15px] text-[#475569]" data-testid="toll-v2-results-empty">
          <Check className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden />
          No disputes were won, lost or closed this week yet.
        </p>
      ) : (
        <section className="flex flex-col gap-3" data-testid="toll-v2-results">
          <ul className="flex flex-col gap-2">
            {results.map((r) => (
              <ResultRow key={r.id} r={r} busy={busy} onUndo={actions.onUndoResult} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function DisputeTab({
  selected,
  onClick,
  label,
  sub,
  testId,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  sub: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      data-testid={testId}
      className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl px-3 py-2 text-[15px] font-semibold transition ${
        selected ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_8px_20px_-10px_rgba(79,70,229,0.6)]' : 'text-[#475569] hover:bg-white'
      }`}
    >
      {label}
      <span className={`text-[13px] font-medium ${selected ? 'text-white/80' : 'text-[#475569]'}`}>{sub}</span>
    </button>
  );
}

function Tile({
  label,
  count,
  amountMinor,
  tone,
  testId,
}: {
  label: string;
  count: number;
  amountMinor: number;
  tone: 'amber' | 'blue' | 'red' | 'none';
  testId: string;
}) {
  const box =
    tone === 'red' ? 'bg-[#fff1f2]' : tone === 'blue' ? 'bg-[#eef2ff]' : 'bg-[#f5f6fe]';
  const head =
    tone === 'amber' ? 'text-[#92400e]' : tone === 'blue' ? 'text-[#4338ca]' : tone === 'red' ? 'text-[#be123c]' : 'text-[#475569]';
  const num = tone === 'none' ? 'text-[#475569]' : tone === 'red' ? 'text-[#be123c]' : tone === 'blue' ? 'text-[#4338ca]' : 'text-[#0b1026]';
  return (
    <div className={`flex min-w-0 flex-col rounded-xl p-3.5 max-md:!bg-transparent max-md:p-2 ${box}`} data-testid={testId}>
      <span className={`flex items-center gap-1 text-[13px] font-semibold ${head}`}>
        {tone === 'red' ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> : null}
        {label}
      </span>
      <div className="mt-1 flex items-baseline gap-2 max-md:mt-0 max-md:gap-1">
        <span className={`text-2xl font-bold tabular-nums max-md:text-[17px] ${num}`}>{count}</span>
        <span className={`text-[15px] max-md:text-[13px] font-medium tabular-nums ${tone === 'none' ? 'text-[#475569]' : num}`}>
          · {fmtTollMinor(amountMinor)}
        </span>
      </div>
    </div>
  );
}

function Chip({ chip, testId }: { chip: DisputeChip; testId?: string }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${TONE[chip.tone]}`} data-testid={testId}>
      {chip.text}
    </span>
  );
}

function RowHead({ d }: { d: TollV2DisputeRow }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">{disputeTitle(d)}</span>
      {d.plate ? (
        <span className="rounded-md border-[1.5px] border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">{d.plate}</span>
      ) : null}
      {d.driverName ? <span className="truncate text-[15px] text-[#475569]">{d.driverName}</span> : null}
    </div>
  );
}

function DisputeRow({ d, busy, actions }: { d: TollV2DisputeRow; busy: boolean; actions: TollV2DisputeActions }) {
  const trip = disputeTripPill(d);
  const days = daysLeftText(d);
  const from = fromWeekChip(d.fromWeekKey);
  const onPhone = usePhoneFrame() !== null;
  if (onPhone) {
    return (
      <li className="space-y-1.5 rounded-[20px] border border-[#e9ecf5] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]" data-testid={`toll-v2-dispute-${d.id}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold leading-5 text-[#0b1026]">{disputeTitle(d)}</p>
            <p className="text-[13px] leading-[18px] text-[#64748b]">{[d.plate, d.driverName].filter(Boolean).join(' · ')}</p>
            <p className="text-[13px] leading-[18px] text-[#64748b]">{disputeMoneyLine(d)}</p>
            {trip ? <p className="text-[13px] leading-[18px] text-[#64748b]">{trip}</p> : null}
          </div>
          <span className="shrink-0 rounded-md bg-[#fffbeb] px-1.5 py-0.5 text-[13px] font-semibold text-[#92400e]">{disputeOwedChip(d)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Chip chip={disputeStateChip(d)} testId="toll-v2-dispute-state" />
          {from ? <span className="text-[13px] font-semibold text-[#475569]" data-testid="toll-v2-dispute-from-week">{from}</span> : null}
          {days && !d.windowClosed ? <span className={`text-[13px] ${d.red ? 'font-semibold text-[#e11d48]' : 'text-[#475569]'}`}>{days}</span> : null}
        </div>
        {d.state === 'to_send' && d.bearerIfNotSent ? (
          <p className="text-[13px] leading-[18px] text-[#475569]">
            If it isn&apos;t sent in time, {d.bearerIfNotSent.bearer === 'fleet' ? 'the fleet' : 'the driver'} pays {fmtTollMinor(d.bearerIfNotSent.amountMinor)}.
          </p>
        ) : null}
        <div className="flex gap-2 pt-0.5">
          {d.canRefundReceived ? (
            <TollV2SecondaryButton type="button" className={phoneSoftBtn} disabled={busy} onClick={() => actions.onRefundReceived(d)} data-testid="toll-v2-dispute-refund">Refund received</TollV2SecondaryButton>
          ) : null}
          {d.canLost ? (
            <TollV2DangerOutlineButton type="button" className={phoneRowBtn} disabled={busy} onClick={() => actions.onLost(d)} data-testid="toll-v2-dispute-lost">Lost</TollV2DangerOutlineButton>
          ) : null}
          <TollV2SecondaryButton type="button" className={phoneRowBtn} onClick={() => actions.onOpenTrip(d)} data-testid="toll-v2-dispute-open-trip">Open trip</TollV2SecondaryButton>
        </div>
      </li>
    );
  }
  return (
    <li
      className="flex flex-col justify-between gap-4 rounded-[20px] border border-[#e9ecf5] bg-[#fbfbff] p-4 dark:border-slate-700 dark:bg-slate-900/60 lg:flex-row lg:items-center"
      data-testid={`toll-v2-dispute-${d.id}`}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <RowHead d={d} />
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <span className="text-[#475569]">{disputeMoneyLine(d)}</span>
          <span className="text-[#cbd5e1]">·</span>
          <span className="rounded-md bg-[#fffbeb] px-1.5 py-0.5 font-semibold text-[#92400e]">{disputeOwedChip(d)}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          {trip ? <span className="rounded-full bg-[#f5f6fe] px-2.5 py-0.5 text-[13px] text-[#0b1026]">{trip}</span> : null}
          <Chip chip={disputeStateChip(d)} testId="toll-v2-dispute-state" />
          {from ? (
            <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[13px] font-semibold text-[#475569]" data-testid="toll-v2-dispute-from-week">
              {from}
            </span>
          ) : null}
          {days && !d.windowClosed ? (
            <span className={`flex items-center gap-1 text-[13px] ${d.red ? 'font-semibold text-[#e11d48]' : 'text-[#475569]'}`}>
              <Clock className="h-3.5 w-3.5" aria-hidden /> {days}
            </span>
          ) : null}
        </div>
        {d.state === 'to_send' && d.bearerIfNotSent ? (
          <p className="text-[13px] text-[#475569]">
            If it isn&apos;t sent in time, {d.bearerIfNotSent.bearer === 'fleet' ? 'the fleet' : 'the driver'} pays{' '}
            {fmtTollMinor(d.bearerIfNotSent.amountMinor)}.
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col gap-2 self-stretch sm:flex-row sm:items-center lg:self-center">
        {/* Owner 21 Nov: the driver files it with Uber and marks it in Roam Driver; the fleet only sees the status. */}
        {d.canRefundReceived ? (
          <TollV2PrimaryButton type="button" disabled={busy} onClick={() => actions.onRefundReceived(d)} data-testid="toll-v2-dispute-refund">
            Refund received
          </TollV2PrimaryButton>
        ) : null}
        {d.canLost ? (
          <TollV2DangerOutlineButton type="button" disabled={busy} onClick={() => actions.onLost(d)} data-testid="toll-v2-dispute-lost">
            Lost
          </TollV2DangerOutlineButton>
        ) : null}
        <TollV2SecondaryButton type="button" onClick={() => actions.onOpenTrip(d)} data-testid="toll-v2-dispute-open-trip">
          Open trip
        </TollV2SecondaryButton>
      </div>
    </li>
  );
}

function ResultRow({ r, busy, onUndo }: { r: TollV2DisputeResult; busy: boolean; onUndo: (r: TollV2DisputeResult) => void }) {
  const trip = disputeTripPill(r);
  return (
    <li
      className="flex flex-col justify-between gap-3 rounded-2xl bg-[#f5f6fe] p-4 max-md:border max-md:border-[#e9ecf5] max-md:bg-white max-md:p-3 sm:flex-row sm:items-center"
      data-testid={`toll-v2-result-${r.id}`}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">{disputeTitle(r)}</span>
          <span className="text-[15px] font-semibold tabular-nums text-[#0b1026]">{fmtTollMinor(r.owedMinor)}</span>
          <Chip chip={resultChip(r)} testId="toll-v2-result-chip" />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#475569]">
          {r.plate ? <span className="rounded-md border-[1.5px] border-[#d7dbe8] bg-white px-2 py-0.5 font-bold text-[#0b1026]">{r.plate}</span> : null}
          {r.driverName ? <span>{r.driverName}</span> : null}
          {trip ? <span className="rounded-full bg-white px-2.5 py-0.5">{trip}</span> : null}
          {r.decider?.at || r.decider?.by ? <span>{formatDecidedAt(r.decider?.at, r.decider?.by)}</span> : null}
        </div>
      </div>
      {r.undo?.decision_id ? (
        <TollV2DangerOutlineButton type="button" disabled={busy} onClick={() => onUndo(r)} data-testid="toll-v2-result-undo">
          <Undo2 className="mr-1 h-4 w-4" aria-hidden />
          Undo
        </TollV2DangerOutlineButton>
      ) : null}
    </li>
  );
}

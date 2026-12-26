/**
 * Fleet Settlement → Cash Settlement tab.
 * Outstanding = Fleet call amount (after driver share) — same SSOT as roamfleet Cash Wallet.
 * Newest week = the slim read-out card; other weeks = compact cards; Details = Settlement breakdown sheet (Cockpit).
 */

import React, { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { ArrowUp, Banknote, Check, CircleAlert, CircleCheck, Clock3, PiggyBank, Scale, Send, Wallet } from 'lucide-react';
import { MIN_PAY, payableWeeks, totalOf, waitingFor } from '../../../hooks/useDriverPay';
import type { DriverPayInfo, DriverPayNotice } from '../../../types/driverPay';
import { shortDay, shortWeek } from './payWords';
import { CockpitEmpty } from '../../cockpit/CockpitState';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { InfoTip } from '../../cockpit/InfoTip';
import { jmd } from '../../cockpit/money';
import { weekRange } from '../../cockpit/weekRange';
import type { PayoutPeriodRow } from '../../../types/driverPayoutPeriod';
import {
  buildWalletCallOutstandingByMonday,
  type WalletCallOutstanding,
} from '../../../utils/walletCallOutstanding';

/** What the tab shows; built from the server rows and saved whole on the phone (driver offline L1). */
export type CashSettlementView = { recent: WeekCardModel[]; olderOpen: WeekCardModel[] };

/** Paying the fleet: what the server says can be paid, and where Pay and Send again go. */
export type PayFleet = {
  info: DriverPayInfo | null;
  /** The amounts couldn't be read (no signal, or it failed): Pay still opens, and says why. */
  unread: boolean;
  /** No weeks named = everything that can be paid. */
  onPay: (weeks?: string[]) => void;
  /** The driver looked at these answers. */
  onSeen: (noticeIds: string[]) => void;
};

type FleetCashSettlementTabProps = {
  view: CashSettlementView;
  pay: PayFleet;
  /** Opened from the bell: this week's details come up at once. */
  openWeek?: string | null;
  onOpened?: () => void;
};

export type WeekCardModel = {
  row: PayoutPeriodRow;
  call: WalletCallOutstanding;
  /** Amount the driver still owes the fleet (0 when cleared or fleet owes). */
  outstanding: number;
  paid: number;
  statusLabel: 'Cleared' | 'Cash owed' | 'Cash with you' | 'Fleet owes you';
};

const RECENT_PERIOD_LIMIT = 5;

function buildWeekCards(periodRows: PayoutPeriodRow[]): WeekCardModel[] {
  const byMonday = buildWalletCallOutstandingByMonday(periodRows);
  // Newest first
  const sorted = [...periodRows].sort(
    (a, b) => b.periodStart.getTime() - a.periodStart.getTime(),
  );
  return sorted.map((row) => {
    const weekKey = format(row.periodStart, 'yyyy-MM-dd');
    const call = byMonday[weekKey];
    const paid = call?.breakdown.cashReturned ?? row.cashPaid ?? 0;
    const outstanding =
      call && call.callDirection !== 'fleet_owes' ? call.callAmount : 0;
    let statusLabel: WeekCardModel['statusLabel'] = 'Cleared';
    if (call?.callDirection === 'fleet_owes' && call.callAmount > 0.005) {
      statusLabel = 'Fleet owes you';
    } else if (outstanding < 0.005) {
      statusLabel = 'Cleared';
    } else if (call?.callDirection === 'driver_owes') {
      statusLabel = 'Cash owed';
    } else {
      statusLabel = 'Cash with you';
    }
    return { row, call, outstanding, paid, statusLabel };
  });
}

/** Still open: driver owes / cash with driver, or fleet owes driver. */
function isOpenCashPosition(week: WeekCardModel): boolean {
  if (week.outstanding > 0.005) return true;
  return week.statusLabel === 'Fleet owes you' && week.call.callAmount > 0.005;
}

/**
 * Last N weeks always, plus any older weeks that are not fully settled
 * (driver still owes or fleet owes the driver).
 */
export function buildCashSettlementView(periodRows: PayoutPeriodRow[]): CashSettlementView {
  return selectVisibleCashWeeks(buildWeekCards(periodRows));
}

function selectVisibleCashWeeks(all: WeekCardModel[]): {
  recent: WeekCardModel[];
  olderOpen: WeekCardModel[];
} {
  const recent = all.slice(0, RECENT_PERIOD_LIMIT);
  const recentKeys = new Set(recent.map((w) => w.call.weekKey));
  const olderOpen = all.filter(
    (w) => !recentKeys.has(w.call.weekKey) && isOpenCashPosition(w),
  );
  return { recent, olderOpen };
}

const CHIP_TONE: Record<WeekCardModel['statusLabel'], 'mint' | 'gold' | 'danger'> = {
  Cleared: 'mint',
  'Cash owed': 'danger',
  'Cash with you': 'gold',
  'Fleet owes you': 'mint',
};

function Chip({ color, icon: Icon, children }: { color: string; icon?: typeof Check; children: React.ReactNode }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-[13px] font-semibold"
      style={{
        color,
        borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
      }}
    >
      {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
      {children}
    </span>
  );
}

function StatusChip({ status, sent = false }: { status: WeekCardModel['statusLabel']; sent?: boolean }) {
  if (sent) return <Chip color="var(--ck-gold)" icon={Clock3}>Sent, waiting</Chip>;
  const tone = CHIP_TONE[status];
  const color = tone === 'mint' ? 'var(--ck-mint)' : tone === 'gold' ? 'var(--ck-gold)' : 'var(--ck-danger)';
  return <Chip color={color} icon={status === 'Cleared' ? Check : undefined}>{status}</Chip>;
}

/** The amount a week card leads with: what the fleet owes you, else what is still to hand back. */
function headlineAmount(week: WeekCardModel): number {
  return week.statusLabel === 'Fleet owes you' ? week.call.callAmount : week.outstanding < 0.005 ? 0 : week.outstanding;
}

/** A moved week says where its cash went ("Moved to week of Dec 7"): the chip alone can't. */
function movedNote(week: WeekCardModel): string | null {
  return /^Moved/.test(week.call.callLabel) ? week.call.callLabel : null;
}

function clearedPercent(week: WeekCardModel): number {
  return week.outstanding < 0.005
    ? 100
    : Math.max(0, Math.min(100, (1 - week.outstanding / Math.max(week.outstanding + week.paid, 0.01)) * 100));
}

function gaugeWord(week: WeekCardModel): string {
  if (week.statusLabel === 'Fleet owes you') return 'Owed to you';
  if (week.statusLabel === 'Cleared') return 'Cleared';
  return 'To hand back';
}

/** Newest week: the amount, how much is cleared, and where it came from. */
function CashHeroCard({ week, owesAny, pay, onDetails }: { week: WeekCardModel; owesAny: boolean; pay: PayFleet; onDetails: (week: WeekCardModel) => void }) {
  const toPay = payableWeeks(pay.info);
  const total = totalOf(toPay);
  // The amount is for finished weeks, not for the week on this card: say which.
  const payFor = toPay.length > 1 ? `For ${toPay.length} weeks` : toPay.length && toPay[0].week !== week.call.weekKey ? `For ${shortWeek(toPay[0].week)}` : '';
  const { passengerCash, cashReturned, settlementPaid } = week.call.breakdown;
  const pct = clearedPercent(week);
  const amount = jmd(headlineAmount(week));
  const word = gaugeWord(week);
  const moved = movedNote(week);
  const rows = [
    { icon: Banknote, label: 'Cash received', value: passengerCash, color: 'var(--ck-mint)' },
    { icon: ArrowUp, label: 'Cash returned', value: cashReturned, color: 'var(--ck-mint)' },
    { icon: Wallet, label: 'Paid to you', value: settlementPaid, color: 'var(--ck-gold)' },
  ];
  return (
    <section className="ck-glass p-4" aria-label={weekRange(week.row.periodStart, week.row.periodEnd)}>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[14px] ck-muted">{weekRange(week.row.periodStart, week.row.periodEnd)}</p>
        <StatusChip status={week.statusLabel} sent={Boolean(waitingFor(pay.info, week.call.weekKey))} />
      </div>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-[13px] ck-muted">{word}</p>
          <p className="ck-num whitespace-nowrap text-[28px] font-extrabold leading-tight ck-text">{amount}</p>
        </div>
        {week.statusLabel === 'Cleared' ? null : <p className="shrink-0 text-[14px] font-medium ck-accent">{Math.round(pct)}% cleared</p>}
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--ck-track)]" aria-hidden>
        <span className="block h-full rounded-full bg-[var(--ck-mint)]" style={{ width: `${pct}%` }} />
      </div>
      {moved ? <p className="mt-2 text-[13px] ck-muted">{moved}</p> : null}
      <ul className="mt-3 divide-y divide-[var(--ck-glass-border)] border-y border-[var(--ck-glass-border)]">
        {rows.map(({ icon: Icon, label, value, color }) => (
          <li key={label} className="flex min-h-11 items-center justify-between gap-3">
            <span className="flex items-center gap-3 text-[15px] ck-muted">
              <Icon className="h-5 w-5 shrink-0" style={{ color }} aria-hidden />
              {label}
            </span>
            <span className="ck-num text-[15px] font-semibold ck-text">{jmd(value)}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => onDetails(week)} className="ck-btn ck-btn-secondary mt-3 w-full !min-h-12">
        Details
      </button>
      {pay.info && pay.info.kept > 0.005 ? (
        <p className="mt-3 flex items-center gap-2 text-[14px] ck-muted" data-testid="kept-for-you">
          <PiggyBank className="h-[18px] w-[18px] shrink-0 ck-accent" aria-hidden />
          <span><span className="ck-num font-semibold ck-text">{jmd(pay.info.kept)}</span> kept for next week</span>
        </p>
      ) : null}
      {total >= MIN_PAY ? (
        <>
          {payFor ? <p className="mt-3 text-center text-[14px] ck-muted" data-testid="pay-for">{payFor}</p> : null}
          <button type="button" onClick={() => pay.onPay()} className={`ck-btn ck-btn-primary w-full ${payFor ? 'mt-1.5' : 'mt-3'}`} data-testid="pay-all">
            Pay {jmd(total)} <Send className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </>
      ) : pay.unread && owesAny ? (
        <button type="button" onClick={() => pay.onPay()} className="ck-btn ck-btn-primary mt-3 w-full">
          Pay your fleet <Send className="h-[18px] w-[18px]" aria-hidden />
        </button>
      ) : null}
    </section>
  );
}

/** Every other week: dates, chip, the amount, Details, and cash received. */
function CashWeekCard({ week, pay, onDetails }: { week: WeekCardModel; pay: PayFleet; onDetails: (week: WeekCardModel) => void }) {
  const moved = movedNote(week);
  return (
    <section className="ck-glass p-4" aria-label={weekRange(week.row.periodStart, week.row.periodEnd)}>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[14px] ck-muted">{weekRange(week.row.periodStart, week.row.periodEnd)}</p>
        <StatusChip status={week.statusLabel} sent={Boolean(waitingFor(pay.info, week.call.weekKey))} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <p className="ck-num whitespace-nowrap text-[26px] font-bold ck-text">{jmd(headlineAmount(week))}</p>
          {moved ? <p className="text-[13px] ck-muted">{moved}</p> : null}
        </div>
        <button type="button" onClick={() => onDetails(week)} className="ck-btn ck-btn-secondary shrink-0 !min-h-12 px-5">
          Details
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--ck-glass-border)] pt-3 text-[15px]">
        <span className="ck-muted">Cash received</span>
        <span className="ck-num ck-text">{jmd(week.call.breakdown.passengerCash)}</span>
      </div>
    </section>
  );
}

function BreakdownRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <li className="flex min-h-12 items-center justify-between gap-3 py-2">
      <span className={strong ? 'font-bold ck-text' : 'ck-muted'}>{label}</span>
      <span className={`ck-num shrink-0 ${strong ? 'font-bold ck-accent' : 'font-semibold ck-text'}`}>{value}</span>
    </li>
  );
}

function bigLabel(week: WeekCardModel): string {
  switch (week.statusLabel) {
    case 'Cash with you':
      return 'Still with you';
    case 'Cash owed':
      return 'Still owed';
    case 'Fleet owes you':
      return 'Fleet owes you';
    default:
      return 'Cleared';
  }
}

/** Settlement breakdown bottom sheet (Stitch: settlement breakdown balance panel). */
function CashBreakdownSheet({ week, pay, onClose }: { week: WeekCardModel | null; pay: PayFleet; onClose: () => void }) {
  // Keep the last week while the sheet slides away.
  const [shown, setShown] = useState<WeekCardModel | null>(week);
  if (week && week !== shown) setShown(week);
  const w = week ?? shown;
  const b = w?.call.breakdown;
  const sent = w ? pay.info?.notices.filter((n) => n.weeks.some((x) => x.week === w.call.weekKey)) ?? [] : [];
  const payable = w ? payableWeeks(pay.info, [w.call.weekKey]) : [];
  // Answers on this sheet are read once it is open.
  const unread = week ? sent.filter((n) => n.status !== 'sent' && !n.seen).map((n) => n.id).join(',') : '';
  const seen = useRef(pay.onSeen);
  seen.current = pay.onSeen;
  useEffect(() => {
    if (unread) seen.current(unread.split(','));
  }, [unread]);
  return (
    <CockpitSheet
      open={week !== null}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title="Settlement breakdown"
      tall
      footer={
        totalOf(payable) >= MIN_PAY ? (
          <button type="button" onClick={() => pay.onPay(payable.map((p) => p.week))} className="ck-btn ck-btn-primary w-full" data-testid="pay-week">
            Pay {jmd(totalOf(payable))}
          </button>
        ) : (
          <button type="button" onClick={onClose} className="ck-btn ck-btn-primary w-full">
            Close
          </button>
        )
      }
    >
      {w && b ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-[14px] ck-muted">{weekRange(w.row.periodStart, w.row.periodEnd)}</p>
            <StatusChip status={w.statusLabel} sent={Boolean(waitingFor(pay.info, w.call.weekKey))} />
          </div>
          <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <p className="text-[13px] ck-muted">{bigLabel(w)}</p>
              <p className="ck-num whitespace-nowrap text-[32px] font-extrabold leading-tight ck-accent">{jmd(headlineAmount(w))}</p>
            </div>
            <div className="ml-auto shrink-0 text-right">
              <p className="text-[13px] ck-muted">Paid to you</p>
              <p className="ck-num text-[18px] font-bold ck-text">{jmd(b.settlementPaid)}</p>
            </div>
          </div>
          {sent.length ? (
            <section aria-label="Payments you sent">
              <h3 className="mb-2 text-[17px] font-bold ck-text">Payments you sent</h3>
              <ul className="space-y-2">
                {sent.map((n) => (
                  <SentRow key={n.id} notice={n} canSendAgain={totalOf(payableWeeks(pay.info, n.weeks.map((x) => x.week))) >= MIN_PAY} onSendAgain={() => pay.onPay(n.weeks.map((x) => x.week))} />
                ))}
              </ul>
            </section>
          ) : null}
          <ul className="ck-glass divide-y divide-[var(--ck-glass-border)] px-4 text-[15px]">
            <BreakdownRow label="Cash received" value={jmd(b.passengerCash)} />
            {b.personalToll > 0.005 && <BreakdownRow label="Personal toll charged" value={jmd(b.personalToll)} />}
            <BreakdownRow label="Cash returned" value={jmd(b.cashReturned)} />
            {b.fuelCredit > 0.005 && <BreakdownRow label="Fuel credit" value={jmd(b.fuelCredit)} />}
            {b.cashTollCredit > 0.005 && <BreakdownRow label="Cash toll credit" value={jmd(b.cashTollCredit)} />}
            {b.cashWrittenOff > 0.005 && <BreakdownRow label="Written off" value={jmd(b.cashWrittenOff)} />}
            {b.carriedIn > 0.005 && <BreakdownRow label="Carried in from earlier weeks" value={jmd(b.carriedIn)} />}
            {Math.abs(b.corrections) > 0.005 && (
              <BreakdownRow
                label={b.corrections > 0 ? 'Corrections in your favour' : 'Corrections you owe'}
                value={jmd(Math.abs(b.corrections))}
              />
            )}
            <BreakdownRow label="Paid to you" value={jmd(b.settlementPaid)} />
            <BreakdownRow label="Driver share applied" value={jmd(b.netPayoutApplied)} />
            <li className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 py-2">
              <span>
                <span className="flex items-center gap-1 font-bold ck-text">
                  Outstanding
                  <InfoTip
                    label="About outstanding"
                    text="Outstanding is after fuel, tolls and your driver share, not the full cash received."
                  />
                </span>
                <span className="block text-[13px] ck-muted">{w.call.callLabel}</span>
              </span>
              <span className="ck-num shrink-0 font-bold ck-accent">{jmd(w.outstanding)}</span>
            </li>
          </ul>
        </div>
      ) : null}
    </CockpitSheet>
  );
}

const SENT_LOOK = {
  sent: { color: 'var(--ck-gold)', icon: Clock3, word: 'Waiting' },
  received: { color: 'var(--ck-mint)', icon: CircleCheck, word: 'Received' },
  not_received: { color: 'var(--ck-danger)', icon: CircleAlert, word: 'Not received' },
} as const;

/** One "I sent it", and what the fleet answered. */
function SentRow({ notice: n, canSendAgain, onSendAgain }: { notice: DriverPayNotice; canSendAgain: boolean; onSendAgain: () => void }) {
  const look = SENT_LOOK[n.status];
  return (
    <li className="ck-glass border-l-4 p-4" style={{ borderLeftColor: look.color }} data-testid={`sent-${n.status}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="ck-num text-[17px] font-bold ck-text">{n.amount == null ? 'A different amount' : jmd(n.amount)}</p>
        <Chip color={look.color} icon={look.icon}>{look.word}</Chip>
      </div>
      <p className="mt-1 text-[14px] ck-muted">
        Sent {shortDay(n.sentOn)}
        {n.weeks.length > 1 ? ` · ${n.weeks.length} weeks` : ''}
      </p>
      {n.status === 'not_received' && n.reason ? <p className="mt-1 text-[15px] ck-text">“{n.reason}”</p> : null}
      {n.status === 'not_received' && canSendAgain ? (
        <button type="button" onClick={onSendAgain} className="ck-btn ck-btn-secondary mt-3 !min-h-12">
          Send again
        </button>
      ) : null}
    </li>
  );
}

/** The bell opened a week: its details come up once. */
function useOpenWeek(weeks: WeekCardModel[], open: ((w: WeekCardModel) => void), openWeek?: string | null, onOpened?: () => void) {
  const latest = useRef({ weeks, open, onOpened });
  latest.current = { weeks, open, onOpened };
  useEffect(() => {
    if (!openWeek) return;
    const found = latest.current.weeks.find((w) => w.call.weekKey === openWeek);
    if (!found) return;
    latest.current.open(found);
    latest.current.onOpened?.();
  }, [openWeek]);
}

export function FleetCashSettlementTab({ view, pay, openWeek, onOpened }: FleetCashSettlementTabProps) {
  const [selected, setSelected] = useState<WeekCardModel | null>(null);
  useOpenWeek(view.recent, setSelected, openWeek, onOpened);
  const [hero, ...rest] = view.recent;
  if (!hero) return <CockpitEmpty title="No cash settlement weeks yet" icon={Scale} />;
  return (
    <div className="flex flex-col gap-3">
      <CashHeroCard week={hero} owesAny={[...view.recent, ...view.olderOpen].some((w) => w.outstanding >= MIN_PAY)} pay={pay} onDetails={setSelected} />
      {rest.map((week) => (
        <CashWeekCard key={week.call.weekKey} week={week} pay={pay} onDetails={setSelected} />
      ))}
      <CashBreakdownSheet week={selected} pay={pay} onClose={() => setSelected(null)} />
    </div>
  );
}

/** Older weeks that are still open: their own tab, never a second list under the first. */
export function FleetOlderWeeksTab({ view, pay, openWeek, onOpened }: FleetCashSettlementTabProps) {
  const [selected, setSelected] = useState<WeekCardModel | null>(null);
  useOpenWeek(view.olderOpen, setSelected, openWeek, onOpened);
  return (
    <div className="flex flex-col gap-3">
      {view.olderOpen.map((week) => (
        <CashWeekCard key={week.call.weekKey} week={week} pay={pay} onDetails={setSelected} />
      ))}
      <CashBreakdownSheet week={selected} pay={pay} onClose={() => setSelected(null)} />
    </div>
  );
}

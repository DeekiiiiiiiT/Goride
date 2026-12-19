/**
 * Fleet Settlement → Cash Settlement tab.
 * Outstanding = Fleet call amount (after driver share) — same SSOT as roamfleet Cash Wallet.
 * Newest week = gauge card; other weeks = compact cards; Details = Settlement breakdown sheet (Cockpit).
 */

import React, { useState } from 'react';
import { format } from 'date-fns';
import { ArrowUp, Banknote, Check, ChevronRight, Scale, Wallet } from 'lucide-react';
import { ArcGauge } from '../../cockpit/ArcGauge';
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

type FleetCashSettlementTabProps = {
  view: CashSettlementView;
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

function StatusChip({ status }: { status: WeekCardModel['statusLabel'] }) {
  const tone = CHIP_TONE[status];
  const color = tone === 'mint' ? 'var(--ck-mint)' : tone === 'gold' ? 'var(--ck-gold)' : 'var(--ck-danger)';
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-[13px] font-semibold"
      style={{
        color,
        borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
      }}
    >
      {status === 'Cleared' ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
      {status}
    </span>
  );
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

/** Newest week: the gauge read-out (Stitch: Fleet Settlement cash balance). */
function CashHeroCard({ week, onDetails }: { week: WeekCardModel; onDetails: (week: WeekCardModel) => void }) {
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
    <section className="ck-glass p-5" aria-label={weekRange(week.row.periodStart, week.row.periodEnd)}>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[14px] ck-muted">{weekRange(week.row.periodStart, week.row.periodEnd)}</p>
        <StatusChip status={week.statusLabel} />
      </div>
      <ArcGauge
        className="mx-auto mt-2 w-full max-w-[260px]"
        value={pct / 100}
        label={word}
        readout={amount}
        sub={week.statusLabel === 'Cleared' ? undefined : `${Math.round(pct)}% cleared`}
        ariaLabel={`${word} ${amount}, ${Math.round(pct)}% cleared`}
      />
      {moved ? <p className="-mt-2 mb-2 text-center text-[13px] ck-muted">{moved}</p> : null}
      <ul className="divide-y divide-[var(--ck-glass-border)] border-y border-[var(--ck-glass-border)]">
        {rows.map(({ icon: Icon, label, value, color }) => (
          <li key={label} className="flex min-h-12 items-center justify-between gap-3">
            <span className="flex items-center gap-3 text-[15px] ck-muted">
              <Icon className="h-5 w-5 shrink-0" style={{ color }} aria-hidden />
              {label}
            </span>
            <span className="ck-num text-[15px] font-semibold ck-text">{jmd(value)}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => onDetails(week)} className="ck-btn ck-btn-secondary mt-4 w-full">
        Details
      </button>
    </section>
  );
}

/** Every other week: dates, chip, the amount, Details, and cash received. */
function CashWeekCard({ week, onDetails }: { week: WeekCardModel; onDetails: (week: WeekCardModel) => void }) {
  const moved = movedNote(week);
  return (
    <section className="ck-glass p-5" aria-label={weekRange(week.row.periodStart, week.row.periodEnd)}>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[14px] ck-muted">{weekRange(week.row.periodStart, week.row.periodEnd)}</p>
        <StatusChip status={week.statusLabel} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="ck-num truncate text-[26px] font-bold ck-text">{jmd(headlineAmount(week))}</p>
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
function CashBreakdownSheet({ week, onClose }: { week: WeekCardModel | null; onClose: () => void }) {
  // Keep the last week while the sheet slides away.
  const [shown, setShown] = useState<WeekCardModel | null>(week);
  if (week && week !== shown) setShown(week);
  const w = week ?? shown;
  const b = w?.call.breakdown;
  return (
    <CockpitSheet
      open={week !== null}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title="Settlement breakdown"
      tall
      footer={
        <button type="button" onClick={onClose} className="ck-btn ck-btn-primary w-full">
          Close
        </button>
      }
    >
      {w && b ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-[14px] ck-muted">{weekRange(w.row.periodStart, w.row.periodEnd)}</p>
            <StatusChip status={w.statusLabel} />
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] ck-muted">{bigLabel(w)}</p>
              <p className="ck-num truncate text-[32px] font-extrabold leading-tight ck-accent">{jmd(headlineAmount(w))}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[13px] ck-muted">Paid to you</p>
              <p className="ck-num text-[18px] font-bold ck-text">{jmd(b.settlementPaid)}</p>
            </div>
          </div>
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
            <li className="flex min-h-14 items-center justify-between gap-3 py-2">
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

export function FleetCashSettlementTab({ view }: FleetCashSettlementTabProps) {
  const { recent, olderOpen } = view;
  const [selected, setSelected] = useState<WeekCardModel | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const [hero, ...rest] = recent;

  if (recent.length === 0 && olderOpen.length === 0) {
    return <CockpitEmpty title="No cash settlement weeks yet" icon={Scale} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {hero ? <CashHeroCard week={hero} onDetails={setSelected} /> : null}
      {rest.map((week) => (
        <CashWeekCard key={week.call.weekKey} week={week} onDetails={setSelected} />
      ))}

      {olderOpen.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showOlder}
            aria-controls="older-open-periods"
            onClick={() => setShowOlder((v) => !v)}
            className="ck-glass flex min-h-14 items-center justify-between gap-3 px-5 text-left font-semibold ck-text"
          >
            <span className="flex items-center gap-2">
              Older open periods
              <span className="ck-num rounded-full bg-[var(--ck-chip-active-bg)] px-2 py-0.5 text-[13px] ck-accent">
                {olderOpen.length}
              </span>
            </span>
            <ChevronRight
              className={`h-5 w-5 ck-muted transition-transform ${showOlder ? 'rotate-90' : ''}`}
              aria-hidden
            />
          </button>
          {showOlder ? (
            <div id="older-open-periods" className="flex flex-col gap-4">
              {olderOpen.map((week) => (
                <CashWeekCard key={week.call.weekKey} week={week} onDetails={setSelected} />
              ))}
            </div>
          ) : null}
        </>
      )}

      <CashBreakdownSheet week={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

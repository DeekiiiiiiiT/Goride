/**
 * Fleet Settlement → Earnings tab (view-only).
 * Cards: Earned / Deductions / Net. Details: Week breakdown sheet — Fuel / Tolls / Maintenance / Other (Cockpit).
 */

import React, { useState } from 'react';
import { Fuel, MoreHorizontal, Ticket, Wallet as WalletIcon, Wrench, type LucideIcon } from 'lucide-react';
import { CockpitEmpty } from '../../cockpit/CockpitState';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { jmd } from '../../cockpit/money';
import { weekRange } from '../../cockpit/weekRange';
import type { FinancialTransaction } from '../../../types/data';
import type { DriverFinancialPeriodClient } from '../../../types/driverPayoutPeriod';
import {
  buildEarningsWeeksFromPeriods,
  type FleetExpenseType,
  type FleetExpenseWeekGroup,
} from '../../../utils/fleetExpenseItems';

const RECENT_WEEK_LIMIT = 5;

type FleetEarningsSettlementTabProps = {
  /** Built from the server rows and saved whole on the phone (driver offline L1). */
  weeks: FleetExpenseWeekGroup[];
};

/** The week cards for the Earnings tab. */
export function buildEarningsSettlementWeeks(
  periods: DriverFinancialPeriodClient[],
  transactions: FinancialTransaction[],
): FleetExpenseWeekGroup[] {
  return buildEarningsWeeksFromPeriods({ periods, transactions, limit: RECENT_WEEK_LIMIT });
}

const CATEGORY: Record<FleetExpenseType, { label: string; icon: LucideIcon; color: string }> = {
  fuel: { label: 'Fuel', icon: Fuel, color: 'var(--ck-mint)' },
  toll: { label: 'Tolls', icon: Ticket, color: '#00a86b' },
  maintenance: { label: 'Maintenance', icon: Wrench, color: 'var(--ck-gold)' },
  misc: { label: 'Other', icon: MoreHorizontal, color: 'var(--ck-helper)' },
};

function netClass(net: number) {
  return net >= 0.005 ? 'ck-accent' : net < -0.005 ? 'text-[var(--ck-danger)]' : 'ck-muted';
}

function isThisWeek(week: FleetExpenseWeekGroup, now = Date.now()) {
  const s = new Date(week.start).getTime();
  const e = new Date(week.end).getTime();
  return s <= now && now <= e;
}

/** Fuel / Tolls / Maintenance / Other as one bar, each its share of the week's deductions. */
function DeductionBar({ week }: { week: FleetExpenseWeekGroup }) {
  if (week.deductionsTotal <= 0.005) return null;
  return (
    <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full bg-[var(--ck-track)]" aria-hidden>
      {week.categories
        .filter((c) => c.total > 0.005)
        .map((c) => (
          <span
            key={c.type}
            className="h-full rounded-full"
            style={{ width: `${(c.total / week.deductionsTotal) * 100}%`, background: CATEGORY[c.type].color }}
          />
        ))}
    </div>
  );
}

function Figures({ week }: { week: FleetExpenseWeekGroup }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3 gap-y-2">
      <div className="min-w-[30%]">
        <p className="text-[13px] ck-muted">Earned</p>
        <p className={`ck-num whitespace-nowrap text-[15px] font-semibold ${week.earned > 0.005 ? 'ck-text' : 'ck-muted'}`}>{jmd(week.earned)}</p>
      </div>
      <div className="min-w-[30%]">
        <p className="text-[13px] ck-muted">Deductions</p>
        <p className={`ck-num whitespace-nowrap text-[15px] font-semibold ${week.deductionsTotal > 0.005 ? 'ck-gold' : 'ck-muted'}`}>
          {jmd(week.deductionsTotal)}
        </p>
      </div>
      <div className="ml-auto min-w-[30%] text-right">
        <p className="text-[13px] ck-muted">Net</p>
        <p className={`ck-num whitespace-nowrap text-[15px] font-bold ${netClass(week.net)}`}>{jmd(week.net)}</p>
      </div>
    </div>
  );
}

function WeekNotes({ week }: { week: FleetExpenseWeekGroup }) {
  return (
    <>
      {week.tipsWithheld > 0.005 ? (
        <p className="text-[13px] ck-gold">Tips held by fleet (quota missed): {jmd(week.tipsWithheld)}</p>
      ) : null}
      {(week.notes || []).map((note) => (
        <p key={note} className="text-[13px] ck-muted">
          {note}
        </p>
      ))}
    </>
  );
}

/** One week (Stitch: weekly earnings trip computer). The newest week gets the bar and a full-width Details. */
function EarningsWeekCard({
  week,
  hero,
  onDetails,
}: {
  week: FleetExpenseWeekGroup;
  hero: boolean;
  onDetails: (week: FleetExpenseWeekGroup) => void;
}) {
  const dates = weekRange(week.start, week.end);
  const current = isThisWeek(week);
  return (
    <section className="ck-glass flex flex-col gap-3 p-5" aria-label={dates}>
      <div className="flex min-h-12 items-center justify-between gap-3 border-b border-[var(--ck-glass-border)] pb-3">
        <p className={`flex items-center gap-2 font-semibold ck-text ${hero ? 'text-[18px]' : 'text-[15px]'}`}>
          {dates}
          {current ? (
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--ck-mint)] shadow-[0_0_8px_var(--ck-mint)]" role="img" aria-label="This week" />
          ) : null}
        </p>
        {!hero ? (
          <button type="button" onClick={() => onDetails(week)} className="ck-btn ck-btn-secondary shrink-0 !min-h-12 px-5">
            Details
          </button>
        ) : null}
      </div>
      <Figures week={week} />
      {hero ? <DeductionBar week={week} /> : null}
      <WeekNotes week={week} />
      {hero ? (
        <button type="button" onClick={() => onDetails(week)} className="ck-btn ck-btn-secondary mt-1 w-full">
          Details
        </button>
      ) : null}
    </section>
  );
}

/** Week breakdown bottom sheet (Stitch: earnings week breakdown deduction panel). */
function WeekBreakdownSheet({ week, onClose }: { week: FleetExpenseWeekGroup | null; onClose: () => void }) {
  // Keep the last week while the sheet slides away.
  const [shown, setShown] = useState<FleetExpenseWeekGroup | null>(week);
  if (week && week !== shown) setShown(week);
  const w = week ?? shown;
  return (
    <CockpitSheet
      open={week !== null}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title="Week breakdown"
      tall
      footer={
        <button type="button" onClick={onClose} className="ck-btn ck-btn-primary w-full">
          Close
        </button>
      }
    >
      {w ? (
        <div className="flex flex-col gap-4">
          <p className="text-[15px] ck-muted">{weekRange(w.start, w.end)}</p>
          <div className="ck-glass flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-3 text-[15px]">
              <span className="ck-muted">Earned</span>
              <span className="ck-num font-semibold ck-text">{jmd(w.earned)}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="text-[15px] ck-muted">Net</span>
              <span className={`ck-num whitespace-nowrap text-[32px] font-extrabold leading-tight ${netClass(w.net)}`}>{jmd(w.net)}</span>
            </div>
            <div className="flex justify-end">
              <span
                className="ck-num rounded-full border px-3 py-1 text-[13px] font-semibold ck-gold"
                style={{
                  borderColor: 'color-mix(in srgb, var(--ck-gold) 45%, transparent)',
                  background: 'color-mix(in srgb, var(--ck-gold) 12%, transparent)',
                }}
              >
                Deductions {jmd(w.deductionsTotal)}
              </span>
            </div>
            <WeekNotes week={w} />
          </div>
          <DeductionBar week={w} />
          <ul className="flex flex-col">
            {w.categories.map((cat) => {
              const { label, icon: Icon, color } = CATEGORY[cat.type];
              return (
                <li key={cat.type} className="flex min-h-14 items-center justify-between gap-3 py-1.5">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
                      <Icon className="h-5 w-5" style={{ color }} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] ck-text">{label}</span>
                      {cat.note ? <span className="block text-[13px] ck-muted">{cat.note}</span> : null}
                    </span>
                  </span>
                  <span className={`ck-num shrink-0 text-[15px] font-semibold ${cat.total > 0.005 ? 'ck-text' : 'ck-muted'}`}>
                    {jmd(cat.total)}
                  </span>
                </li>
              );
            })}
            <li className="mt-1 flex min-h-12 items-center justify-between gap-3 border-t border-[var(--ck-glass-border)] pt-2">
              <span className="font-bold ck-text">Total deductions</span>
              <span className="ck-num font-bold ck-text">{jmd(w.deductionsTotal)}</span>
            </li>
          </ul>
        </div>
      ) : null}
    </CockpitSheet>
  );
}

export function FleetEarningsSettlementTab({ weeks }: FleetEarningsSettlementTabProps) {
  const [selected, setSelected] = useState<FleetExpenseWeekGroup | null>(null);

  if (weeks.length === 0) {
    return <CockpitEmpty title="No weekly earnings yet" icon={WalletIcon} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {weeks.map((week, i) => (
        <EarningsWeekCard key={week.weekKey} week={week} hero={i === 0} onDetails={setSelected} />
      ))}
      <WeekBreakdownSheet week={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

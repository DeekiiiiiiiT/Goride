/**
 * Paycheck period detail — earned cut → cash held → Amount Due (SSOT settlement math).
 * Narration matches: Amount Due = Net Take-Home − Cash Still Held.
 * Look: Stitch payout_detail_sheet (web: side panel from the right; phone: bottom sheet).
 */
import React, { useState } from 'react';
import { format } from 'date-fns';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '../ui/sheet';
import { ChevronDown, X } from 'lucide-react';
import type { PayoutPeriodRow } from '../../types/driverPayoutPeriod';
import { getPeriodSettlementComponents } from '../../utils/driverSettlementMath';
import { payoutStatusLabel } from '../../utils/computePayoutSummaryTotals';
import { formatJMD } from '../../utils/formatJMD';
import { payoutStatusConfig as statusConfig } from './payoutStatusConfig';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';

interface PayoutPeriodDetailProps {
  row: PayoutPeriodRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** False for daily view — cash columns are weekly-only. */
  showCash?: boolean;
}

const fmt = (n: number) => formatJMD(Math.abs(n), 2);

type Tone = 'ink' | 'muted' | 'bad' | 'warn' | 'good' | 'primary';
const toneClass: Record<Tone, string> = {
  ink: 'text-[color:var(--rfd-ink)]',
  muted: 'text-[color:var(--rfd-muted)]',
  bad: 'text-rose-700 dark:text-rose-300',
  warn: 'text-amber-700 dark:text-amber-300',
  good: 'text-emerald-700 dark:text-emerald-300',
  primary: 'text-[color:var(--rfd-primary)]',
};

function LineItem({
  label,
  value,
  tone = 'ink',
  bold,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  tone?: Tone;
  bold?: boolean;
  sub?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 py-2', bold && 'mt-1 border-t border-[color:var(--rfd-line)] pt-3')}>
      <div className="min-w-0">
        <p className={cn('text-[15px]', bold ? 'font-bold text-[color:var(--rfd-ink)]' : 'text-[color:var(--rfd-body)]')}>{label}</p>
        {sub && <p className="mt-0.5 text-[13px] text-[color:var(--rfd-muted)]">{sub}</p>}
      </div>
      <span className={cn('rfd-num shrink-0 whitespace-nowrap text-[15px]', bold ? 'font-bold' : 'font-medium', toneClass[tone])}>
        {value}
      </span>
    </div>
  );
}

/** A light card with a real open/close button on its title row (Stitch). */
function Section({
  id,
  title,
  open,
  onToggle,
  preview,
  children,
}: {
  id: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  preview?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl bg-[color:var(--rfd-panel)]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-5 text-left focus-visible:outline-2 focus-visible:outline-[color:var(--rfd-primary)]"
      >
        <span className="font-[family-name:var(--rfd-heading)] text-base font-semibold text-[color:var(--rfd-ink)]">{title}</span>
        <span className="flex items-center gap-3">
          {!open && preview ? <span className="rfd-num text-[15px] text-[color:var(--rfd-body)]">{preview}</span> : null}
          <ChevronDown className={cn('h-5 w-5 text-[color:var(--rfd-ink)] transition-transform', open && 'rotate-180')} aria-hidden />
        </span>
      </button>
      {open ? (
        <div id={id} className="mx-5 border-t border-[color:var(--rfd-line)] pb-4 pt-2">
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function PayoutPeriodDetail({
  row,
  open,
  onOpenChange,
  showCash = true,
}: PayoutPeriodDetailProps) {
  const isMobile = useIsMobile();
  const [secEarned, setSecEarned] = useState(true);
  const [secCash, setSecCash] = useState(false);
  const [secOwes, setSecOwes] = useState(true);

  if (!row) return null;

  const periodLabel = `${format(row.periodStart, 'MMM d')} – ${format(row.periodEnd, 'MMM d, yyyy')}`;
  const cfg = statusConfig[row.status] ?? statusConfig.Pending;
  const isEstimate = Boolean(row.isEstimate && !row.isFinalized);
  const parts = getPeriodSettlementComponents(row, {
    includeEstimate: isEstimate,
  });

  const { adjCashBalance, netPayoutApplied } = parts;
  // Monthly: who owes whom = the saved weeks added up (PAY-07).
  const settlement = row.settlementFromWeeks ? row.settlementFromWeeks.settlement : parts.settlement;
  const passengerCash =
    row.passengerCash != null && row.passengerCash > 0.005 ? row.passengerCash : row.cashOwed;
  const cashReturned = Math.max(0, row.cashPaid || 0);
  const fuelCredits = Math.max(0, row.fuelCredits || 0);
  const cashTollWash = Math.max(0, row.cashTollWash || 0);
  const tollPersonal = Math.max(0, row.personalTollCharge || 0);
  const netTakeHome = isEstimate || row.isFinalized ? row.netPayout : netPayoutApplied;
  const known = row.isFinalized || isEstimate;
  // Every part of the total gets its own line (PAY-05).
  const tips = Math.max(0, row.tipsPaidToDriver || 0);
  const writtenOff = row.cashWrittenOff || 0;
  const carriedIn = Math.max(0, row.openingCashCustody || 0);
  const corrections = row.postedAdjustments || 0;
  const alreadyPaid = row.settlementPaid || 0;
  const signed = (v: number) => (v < -0.005 ? `−${fmt(Math.abs(v))}` : v > 0.005 ? `+${fmt(v)}` : fmt(0));

  const driverOwes = settlement < -0.005;
  const companyOwes = settlement > 0.005;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        hideCloseButton
        className={cn(
          'rfd rfd-dialog !gap-0 !p-0 flex flex-col border-[color:var(--rfd-line)] bg-[color:var(--rfd-card)]',
          isMobile ? 'max-h-[92dvh] rounded-t-[24px]' : 'w-full rounded-l-[24px] sm:!max-w-[600px]',
        )}
      >
        {isMobile ? <div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-[color:var(--rfd-border)]" aria-hidden /> : null}
        <SheetHeader className="flex-row items-start justify-between gap-3 border-b border-[color:var(--rfd-line)] !px-6 !py-5 text-left">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <SheetTitle className="!text-[24px] !font-bold tracking-tight">Payout detail</SheetTitle>
              <span className={`rfd-chip rfd-chip-dot rfd-chip-${cfg.tone}`}>{payoutStatusLabel(row.status)}</span>
            </div>
            <SheetDescription className="mt-1 !text-[15px]">{periodLabel}</SheetDescription>
          </div>
          <SheetClose className="rfd-icon-btn shrink-0" aria-label="Close">
            <X className="h-5 w-5" />
          </SheetClose>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-6">
          <p className="text-sm text-[color:var(--rfd-body)]">{cfg.description}.</p>

          <Section id="payout-keeps" title="What the driver keeps" open={secEarned} onToggle={() => setSecEarned((v) => !v)}>
            <LineItem
              label="Fare"
              value={fmt(row.grossRevenue)}
              sub={`${row.tripCount} trip${row.tripCount !== 1 ? 's' : ''}`}
            />
            <LineItem
              label="Tier"
              value={
                <span className="rfd-chip rfd-chip-dot rfd-chip-info">
                  {row.tierName} · {row.driverSharePercent}%
                </span>
              }
            />
            <LineItem label="Driver's share" value={fmt(row.driverShare)} />
            <LineItem
              label={isEstimate ? 'Fuel (est.)' : 'Fuel'}
              value={known ? (row.fuelDeduction > 0.005 ? `−${fmt(row.fuelDeduction)}` : fmt(0)) : 'Not final yet'}
              tone={!known ? 'warn' : row.fuelDeduction > 0.005 ? 'ink' : 'muted'}
            />
            {tips > 0.005 ? <LineItem label="Tips" value={`+${fmt(tips)}`} sub="Tips paid to the driver, on top of the share" /> : null}
            <LineItem
              label="Tolls charged to driver"
              value={fmt(tollPersonal)}
              tone={tollPersonal > 0.005 ? 'ink' : 'muted'}
              sub="Personal tag tolls. Settled in the cash part below."
            />
            <LineItem
              label={`Driver takes home${isEstimate ? ' (est.)' : ''}`}
              value={known ? signed(netTakeHome) : 'Not final yet'}
              tone={known ? 'ink' : 'warn'}
              sub="What the driver keeps before cash is settled"
              bold
            />
          </Section>

          {showCash && (
            <Section
              id="payout-cash"
              title="Cash still held"
              open={secCash}
              onToggle={() => setSecCash((v) => !v)}
              preview={fmt(adjCashBalance)}
            >
              <LineItem label="Cash from trips" value={fmt(passengerCash)} sub="what passengers paid in cash" />
              <LineItem
                label="Cash returned"
                value={cashReturned > 0.005 ? `−${fmt(cashReturned)}` : fmt(0)}
                tone={cashReturned > 0.005 ? 'ink' : 'muted'}
              />
              <LineItem
                label="Fuel credit"
                value={fuelCredits > 0.005 ? `−${fmt(fuelCredits)}` : fmt(0)}
                tone={fuelCredits > 0.005 ? 'ink' : 'muted'}
                sub="fuel the driver paid for"
              />
              <LineItem
                label="Toll credit"
                value={cashTollWash > 0.005 ? `−${fmt(cashTollWash)}` : fmt(0)}
                tone={cashTollWash > 0.005 ? 'ink' : 'muted'}
                sub="toll plaza cash the driver paid this week"
              />
              <LineItem
                label="Tolls charged to driver"
                value={tollPersonal > 0.005 ? `+${fmt(tollPersonal)}` : fmt(0)}
                tone={tollPersonal > 0.005 ? 'ink' : 'muted'}
                sub="tag tolls the driver pays back"
              />
              {Math.abs(writtenOff) > 0.005 ? (
                <LineItem label="Cash written off" value={signed(-writtenOff)} sub="cash the fleet agreed not to collect" />
              ) : null}
              {carriedIn > 0.005 ? (
                <LineItem label="Carried in" value={`+${fmt(carriedIn)}`} sub="still owed from earlier weeks" />
              ) : null}
              <LineItem
                label={isEstimate ? 'Cash still held (est.)' : 'Cash still held'}
                value={fmt(adjCashBalance)}
                tone={adjCashBalance > 0.005 ? 'bad' : 'muted'}
                bold
              />
            </Section>
          )}

          {showCash && (
            <Section id="payout-owes" title="Who owes whom" open={secOwes} onToggle={() => setSecOwes((v) => !v)}>
              <LineItem
                label="Driver takes home"
                value={known ? signed(netTakeHome) : 'Not final yet'}
                tone={known ? 'ink' : 'warn'}
              />
              <LineItem
                label="Cash still held"
                value={adjCashBalance > 0.005 ? `−${fmt(adjCashBalance)}` : fmt(0)}
                tone={adjCashBalance > 0.005 ? 'ink' : 'muted'}
              />
              {Math.abs(corrections) > 0.005 ? (
                <LineItem label="Corrections" value={signed(corrections)} sub="fixes added after the week, e.g. work orders" />
              ) : null}
              {Math.abs(alreadyPaid) > 0.005 ? (
                <LineItem label="Already paid" value={signed(-alreadyPaid)} />
              ) : null}
              <div className="mt-1 flex items-start justify-between gap-4 border-t border-[color:var(--rfd-line)] pt-3">
                <p className="text-[15px] text-[color:var(--rfd-ink)]">
                  {!known
                    ? 'Final amount waits for the fuel report'
                    : companyOwes
                      ? 'Fleet pays the driver'
                      : driverOwes
                        ? 'Driver pays the fleet'
                        : 'Both sides are even'}
                </p>
                <p
                  className={cn(
                    'rfd-num shrink-0 text-[17px] font-extrabold',
                    companyOwes ? toneClass.primary : driverOwes ? toneClass.bad : toneClass.ink,
                  )}
                >
                  {settlement < 0 ? '−' : settlement > 0 ? '+' : ''}
                  {fmt(settlement)}
                  {isEstimate ? <span className="ml-1 text-[13px] font-semibold text-[color:var(--rfd-muted)]">est.</span> : null}
                </p>
              </div>
              <p className="mt-2 text-[13px] text-[color:var(--rfd-muted)]">Marked est. where a week&apos;s fuel is still an estimate.</p>
              {row.settlementFromWeeks ? (
                <p className="mt-2 text-[13px] text-[color:var(--rfd-muted)]">
                  Total = the {row.settlementFromWeeks.weeks} closed week{row.settlementFromWeeks.weeks !== 1 ? "s" : ""} that start this month, added up. The lines above are this month&apos;s activity.
                  {row.settlementFromWeeks.openWeeks > 0
                    ? ` ${row.settlementFromWeeks.openWeeks} week${row.settlementFromWeeks.openWeeks !== 1 ? "s are" : " is"} still open and not in the total.`
                    : ""}
                </p>
              ) : null}
            </Section>
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-[color:var(--rfd-line)] px-6 py-4">
          <SheetClose asChild>
            <button type="button" className="rfd-btn rfd-btn-secondary w-full md:w-auto">Close</button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}

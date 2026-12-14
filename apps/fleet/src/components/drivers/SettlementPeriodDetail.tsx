// ════════════════════════════════════════════════════════════════════════════
// Settlement Period Detail — Version A waterfall (cash in → credits → Net → who owes)
// Look: Stitch settlement_detail_sheet (web: side panel from the right; phone: bottom sheet).
// ════════════════════════════════════════════════════════════════════════════

import React from 'react';
import { format } from 'date-fns';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '../ui/sheet';
import { X } from 'lucide-react';
import type { SettlementRow } from './SettlementSummaryView';
import type { BankSettledDisplay } from '../../utils/fleetBankReceive';
import { formatJMD } from '../../utils/formatJMD';
import { settlementStatusConfig as statusConfig } from './settlementStatusConfig';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';

interface SettlementPeriodDetailProps {
  row: SettlementRow | null;
  /** Fleet Financials confirm gate — Pending until ops confirms bank receipt. */
  bankSettledDisplay?: BankSettledDisplay;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const fmt = (n: number) => formatJMD(Math.abs(n), 2);

type Tone = 'ink' | 'muted' | 'bad' | 'warn';
const toneClass: Record<Tone, string> = {
  ink: 'text-[color:var(--rfd-ink)]',
  muted: 'text-[color:var(--rfd-muted)]',
  bad: 'text-rose-700 dark:text-rose-300',
  warn: 'text-amber-700 dark:text-amber-300',
};

function LineItem({
  label,
  value,
  tone = 'ink',
  bold,
  sub,
}: {
  label: string;
  value: string;
  tone?: Tone;
  bold?: boolean;
  sub?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className={cn('text-[15px] text-[color:var(--rfd-ink)]', bold && 'font-bold')}>{label}</p>
        {sub && <p className="mt-0.5 text-[13px] text-[color:var(--rfd-body)]">{sub}</p>}
      </div>
      <span className={cn('rfd-num shrink-0 whitespace-nowrap text-[15px]', bold ? 'font-bold' : 'font-medium', toneClass[tone])}>
        {value}
      </span>
    </div>
  );
}

function SectionHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-1 border-b border-[color:var(--rfd-line)] pb-2.5">
      <h3 className="font-[family-name:var(--rfd-heading)] text-base font-semibold text-[color:var(--rfd-ink)]">{title}</h3>
      {description && <p className="mt-0.5 text-[13px] text-[color:var(--rfd-body)]">{description}</p>}
    </div>
  );
}

/** Bold total on a light lavender strip (Stitch). */
function TotalStrip({
  label,
  sub,
  value,
  tone = 'ink',
}: {
  label: string;
  sub?: string;
  value: string;
  tone?: Tone | 'primary';
}) {
  return (
    <div className="mt-2 flex items-start justify-between gap-4 rounded-2xl bg-[color:var(--rfd-panel)] px-5 py-4">
      <div className="min-w-0">
        <p className="text-[15px] font-bold text-[color:var(--rfd-ink)]">{label}</p>
        {sub && <p className="mt-0.5 text-[13px] text-[color:var(--rfd-body)]">{sub}</p>}
      </div>
      <p
        className={cn(
          'rfd-num shrink-0 text-[17px] font-extrabold',
          tone === 'primary' ? 'text-[color:var(--rfd-primary)]' : toneClass[tone],
        )}
      >
        {value}
      </p>
    </div>
  );
}

export function SettlementPeriodDetail({
  row,
  bankSettledDisplay,
  open,
  onOpenChange,
}: SettlementPeriodDetailProps) {
  const isMobile = useIsMobile();
  if (!row) return null;

  const periodLabel = `${format(row.periodStart, 'MMM d')} – ${format(row.periodEnd, 'MMM d, yyyy')}`;
  const cfg = statusConfig[row.settlementStatus] ?? statusConfig.Pending;
  const netApplied = row.isFinalized ? row.netPayout : 0;
  // Prefer Fleet Financials gate; fall back to ledger-only if confirms not loaded.
  const bankDisplay: BankSettledDisplay =
    bankSettledDisplay ??
    (row.bankSettled > 0.005 ? { kind: 'pending' } : { kind: 'none' });

  const bottomLine =
    row.settlementStatus === 'Pending'
      ? 'Final amount waits for the fuel report'
      : row.settlementStatus === 'Settled'
        ? 'Both sides are even'
        : row.settlement >= 0
          ? 'Fleet pays the driver'
          : 'Driver pays the fleet';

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
              <SheetTitle className="!text-[24px] !font-bold tracking-tight">Settlement detail</SheetTitle>
              <span className={`rfd-chip rfd-chip-dot rfd-chip-${cfg.tone}`}>{cfg.label}</span>
            </div>
            <SheetDescription className="mt-1 !text-[15px]">
              {periodLabel} · {row.tripCount} trip{row.tripCount !== 1 ? 's' : ''}
              {!row.isFinalized && row.grossRevenue > 0 && ' · fuel report not final yet'}
            </SheetDescription>
          </div>
          <SheetClose className="rfd-icon-btn shrink-0" aria-label="Close">
            <X className="h-5 w-5" />
          </SheetClose>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-6 py-6">
          <section>
            <SectionHeader title="Driver's pay" />
            <LineItem label="Fare" value={fmt(row.grossRevenue)} sub="what passengers paid, before the platform cut" />
            <LineItem label="Driver's share" value={fmt(row.driverShare)} sub="the driver's cut" />
            <LineItem
              label="Fuel"
              value={row.expenseDeductions > 0.005 ? `−${fmt(row.expenseDeductions)}` : fmt(0)}
              tone={row.expenseDeductions > 0.005 ? 'ink' : 'muted'}
              sub="the driver's part of the fuel bill, taken off the share"
            />
            <LineItem
              label="Tolls charged to driver"
              value={fmt(row.chargedToDriver > 0.005 ? row.chargedToDriver : 0)}
              tone={row.chargedToDriver > 0.005 ? 'ink' : 'muted'}
              sub="personal tag tolls, settled in the cash part below"
            />
            <TotalStrip
              label="Driver keeps"
              sub="the driver's cut for this week"
              value={row.isFinalized ? fmt(row.netPayout) : 'Not final yet'}
              tone={row.isFinalized ? 'ink' : 'warn'}
            />
          </section>

          {bankDisplay.kind !== 'none' && (
            <section>
              <SectionHeader title="Bank" description="This driver's part of Uber's bank payment to the fleet" />
              <LineItem
                label="Bank paid"
                value={bankDisplay.kind === 'confirmed' ? fmt(bankDisplay.amount) : 'Not checked yet'}
                tone={bankDisplay.kind === 'confirmed' ? 'ink' : 'warn'}
                sub={
                  bankDisplay.kind === 'pending'
                    ? 'Confirm the payment arrived on Bank & Cards → Deposits'
                    : 'Paid into the bank and checked.'
                }
              />
            </section>
          )}

          <section>
            <SectionHeader title="Who owes whom" />
            <LineItem label="Cash from trips" value={fmt(row.passengerCash)} sub="cash from Uber, InDrive and Roam trips" />
            <LineItem
              label="Tolls charged to driver"
              value={row.chargedToDriver > 0.005 ? `+${fmt(row.chargedToDriver)}` : fmt(0)}
              tone={row.chargedToDriver > 0.005 ? 'ink' : 'muted'}
              sub="tag tolls the driver pays back"
            />
            <LineItem
              label="Cash returned"
              value={row.cashHandbacks > 0.005 ? `−${fmt(row.cashHandbacks)}` : fmt(0)}
              tone={row.cashHandbacks > 0.005 ? 'ink' : 'muted'}
              sub="cash logged for this settlement week"
            />
            <LineItem
              label="Fuel credit"
              value={row.fuelCreditsApplied > 0.005 ? `−${fmt(row.fuelCreditsApplied)}` : fmt(0)}
              tone={row.fuelCreditsApplied > 0.005 ? 'ink' : 'muted'}
              sub="the company's part of the fuel bill"
            />
            <LineItem
              label="Toll credit"
              value={row.cashTollCredits > 0.005 ? `−${fmt(row.cashTollCredits)}` : fmt(0)}
              tone={row.cashTollCredits > 0.005 ? 'ink' : 'muted'}
              sub="toll plaza cash the driver paid"
            />
            <div className="mt-1 border-t border-[color:var(--rfd-line)]">
              <LineItem
                label="Cash still held"
                value={fmt(row.cashStillHeld)}
                tone={row.cashStillHeld > 0.005 ? 'bad' : 'muted'}
                bold
                sub="cash from trips + tolls charged, minus what came back"
              />
            </div>
            <LineItem
              label="Driver keeps"
              value={row.isFinalized ? (netApplied > 0.005 ? `−${fmt(netApplied)}` : fmt(0)) : 'Not in yet (counted as J$0)'}
              tone={row.isFinalized ? 'ink' : 'warn'}
              sub="the driver's pay, taken off the cash they still have"
            />
            <TotalStrip
              label="Who owes whom"
              sub={bottomLine}
              value={`${row.settlement < 0 ? '−' : ''}${fmt(row.settlement)}`}
              tone={row.settlement < -0.005 ? 'bad' : 'primary'}
            />
          </section>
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

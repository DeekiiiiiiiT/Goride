/**
 * Driver Settlements → Reconciled — Fleet vs Driver period scoreboard.
 * Reads DFP projection fields for the closed-week money split.
 */
import React, { useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '../ui/sheet';
import { CheckCircle2, X } from 'lucide-react';
import { useIsMobile } from '../ui/use-mobile';
import { Skeleton } from '../ui/skeleton';
import { ListSkeleton } from '../ui/LoadingSkeletons';
import type { FinancialTransaction } from '../../types/data';
import { cn } from '../ui/utils';
import { OCT12_CORRECTION_AMOUNT } from '@roam/finance-core';
import { OVERPAID_BADGE_TOOLTIP, overpaidBadgeLabel } from '../../utils/settlementDeskUx';
import { DriverWeekFuelCard } from './DriverWeekFuelCard';
import { btn, headingFont, jd } from './settlements/settlementsLook';

/** Closed Oct 12 shows frozen fuel credit; claw-back lives on Oct 19. */
const OCT12_ANCHOR = '2026-10-12';
const OCT19_ANCHOR_LABEL = 'Oct 19';

export type ReconciledPeriodDetail = {
  driverId: string;
  periodAnchor: string;
  periodEnd: string;
  earningsGross: number;
  driverShare: number;
  fleetShare: number;
  driverSharePercent: number;
  fuelDeduction: number;
  fuelFleetShare: number;
  tollChargedToDriver: number;
  tollCashSpend: number;
  cashCollected: number;
  cashReturned: number;
  cashWrittenOff: number;
  settlementPaid: number;
  cashStillHeld: number;
  payoutNet: number;
  settlementAmount: number;
  tripCount: number;
  fuelFinalized?: boolean;
  settlementStatus?: string;
  tierName?: string | null;
  tipsPaidToDriver?: number;
  tipsWithheld?: number;
  cashSourceMismatch?: number;
  /** Statement / ledger Uber cash (payments_driver). */
  uberCash?: number;
  /** Trip-rollup Uber cash (payments_transaction). */
  uberTripCash?: number;
  overpaidAmount?: number;
  projectionSources?: Record<string, string>;
  serviceLineBreakdown?: Record<string, unknown>;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverName: string;
  detail: ReconciledPeriodDetail | null;
  loading?: boolean;
  partialData?: boolean;
  /** Kept for call-site compatibility; payments list no longer shown in overlay. */
  transactions?: FinancialTransaction[];
  /** Fuel card "View week": Week Reconciliation on that week, step 5. */
  onViewWeek?: (weekStart: string) => void;
};

/** Amounts read as positive J$ here; the label carries the − / + (same as before). */
const fmt = (n: number) => jd(Math.abs(Number(n) || 0));

function ServiceLineBreakdownPanel({
  breakdown,
}: {
  breakdown?: Record<string, unknown>;
}) {
  if (!breakdown || Object.keys(breakdown).length === 0) return null;
  const labels: Record<string, string> = {
    rideshare: 'Rideshare',
    rush_delivery: 'Delivery',
  };
  return (
    <div className="rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60">
      <p className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Per-line commission (combined statement)</p>
      <div className="space-y-2">
        {Object.entries(breakdown).map(([line, raw]) => {
          const row = raw as Record<string, unknown>;
          const gross = Number(row.earningsGross) || 0;
          const share = Number(row.driverShare) || 0;
          const trips = Number(row.tripCount) || 0;
          return (
            <div key={line} className="border-b border-[#e9ecf5] pb-2 text-[13px] last:border-0 last:pb-0 dark:border-slate-700">
              <p className="font-semibold text-[#0b1026] dark:text-slate-100">{labels[line] || line}</p>
              <p className="tabular-nums text-[#475569] dark:text-slate-300">
                {trips} trip{trips !== 1 ? 's' : ''} · gross {fmt(gross)} · driver {fmt(share)}
                {row.tierName ? ` · ${String(row.tierName)}` : ''}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Line({
  label,
  value,
  hint,
  tone,
  bold,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'muted' | 'fleet' | 'driver' | 'ok' | 'warn';
  bold?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className={cn('text-[14px] leading-5', bold ? 'font-bold text-[#0b1026] dark:text-slate-50' : 'text-[#475569] dark:text-slate-300')}>{label}</p>
        {hint ? <p className="mt-0.5 text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">{hint}</p> : null}
      </div>
      <span
        className={cn(
          'shrink-0 whitespace-nowrap text-[14px] tabular-nums',
          bold ? 'font-bold' : 'font-medium',
          tone === 'fleet' && 'text-[#4338ca] dark:text-indigo-300',
          tone === 'driver' && 'text-[#047857] dark:text-emerald-300',
          tone === 'ok' && 'text-[#047857] dark:text-emerald-300',
          tone === 'warn' && 'text-[#b45309] dark:text-amber-300',
          tone === 'muted' && 'text-[#64748b] dark:text-slate-400',
          !tone && 'text-[#0b1026] dark:text-slate-100',
        )}
      >
        {value}
      </span>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-3 text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50" style={headingFont}>
      {children}
    </h3>
  );
}

const panelCls = 'rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60';
const ruleCls = 'my-2 border-t border-[#e2e6f2] dark:border-slate-700';

export function ReconciledPeriodOverlay({
  open,
  onOpenChange,
  driverName,
  detail,
  loading,
  partialData,
  onViewWeek,
}: Props) {
  const phone = useIsMobile();
  const periodLabel = useMemo(() => {
    if (!detail) return '';
    try {
      return `${format(parseISO(`${detail.periodAnchor}T12:00:00`), 'MMM d')} – ${format(
        parseISO(`${detail.periodEnd}T12:00:00`),
        'MMM d, yyyy',
      )}`;
    } catch {
      return `${detail.periodAnchor} – ${detail.periodEnd}`;
    }
  }, [detail]);

  const minus = (n: number) => (n > 0.005 ? `−${fmt(n)}` : jd(0));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={phone ? 'bottom' : 'right'}
        hideCloseButton
        data-testid="fleet-vs-driver"
        className={cn(
          'gap-0 overflow-y-auto border-0 bg-white p-0 dark:bg-slate-900',
          phone
            ? 'h-[94dvh] max-h-[94dvh] rounded-t-[28px] !pb-[max(24px,env(safe-area-inset-bottom,0px))]'
            : 'w-full sm:!max-w-[520px] shadow-[-30px_0_60px_-20px_rgba(15,23,42,0.35)]',
        )}
      >
        <div className={cn('px-5 md:px-8', phone ? 'pt-3' : 'pt-8')}>
          {phone ? <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full bg-[#d7dbe8]" /> : null}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <SheetTitle className="!text-[22px] !font-bold !leading-7 !text-[#0b1026] dark:!text-slate-50" style={headingFont}>
                Fleet vs Driver
              </SheetTitle>
              <SheetDescription className="mt-1 !text-[15px] !text-[#475569] dark:!text-slate-300">
                {driverName}
                {periodLabel ? ` · ${periodLabel}` : ''}
              </SheetDescription>
            </div>
            {phone ? (
              <button
                type="button"
                aria-label="Close"
                onClick={() => onOpenChange(false)}
                className="-mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f5f6fe] text-[#0b1026] dark:bg-slate-800 dark:text-slate-100"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            ) : (
              <button type="button" onClick={() => onOpenChange(false)} className={cn(btn.secondary, '!h-11 shrink-0 !px-4 !text-[14px]')}>
                Close
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        </div>

        {loading || !detail ? (
          <div className="space-y-5 px-5 pb-8 pt-6 md:px-8" aria-busy="true">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-32 w-full rounded-2xl" />
              <Skeleton className="h-32 w-full rounded-2xl" />
            </div>
            <ListSkeleton rows={4} itemClassName="h-8" className="space-y-2" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : (
          <div className="space-y-6 px-5 pb-8 pt-6 md:px-8">
            {partialData ? (
              <p role="status" className="rounded-2xl bg-[#fef3c7] px-4 py-3 text-[14px] leading-5 text-[#78350f]">
                Showing list-row data — live week detail could not be loaded. Amounts may be incomplete.
              </p>
            ) : null}
            {Number(detail.overpaidAmount) > 0.005 ? (
              <p className="rounded-2xl bg-[#ede9fe] px-4 py-3 text-[14px] leading-5 text-[#5b21b6]" title={OVERPAID_BADGE_TOOLTIP}>
                {overpaidBadgeLabel(detail.overpaidAmount)} — fleet paid out more than the driver earned this week. Getting it back shows
                in Driver owes / settlement residual.
              </p>
            ) : null}

            <div className="rounded-[20px] border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-4 dark:border-emerald-900 dark:bg-emerald-950/40">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-3 py-1 text-[14px] font-semibold text-[#047857]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  Reconciled
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/80 px-3 py-1 text-[14px] font-semibold text-[#047857] dark:bg-slate-900/60">
                  Residual {fmt(detail.settlementAmount)}
                </span>
              </div>
              <p className="mt-2 text-[14px] text-[#0b1026] dark:text-slate-200">
                {detail.tripCount} trip{detail.tripCount !== 1 ? 's' : ''}
                {detail.tierName ? ` · ${detail.tierName}` : ''}
                {detail.driverSharePercent > 0 ? ` · Driver ${detail.driverSharePercent}%` : ''}
              </p>
            </div>

            <ServiceLineBreakdownPanel breakdown={detail.serviceLineBreakdown} />

            <section>
              <SectionTitle>How the money split</SectionTitle>
              <div className={cn(panelCls, 'mb-3')}>
                <Line label="Gross revenue" value={fmt(detail.earningsGross)} bold />
                <Line
                  label="Tips paid to driver"
                  value={fmt(detail.tipsPaidToDriver || 0)}
                  tone={(detail.tipsPaidToDriver || 0) > 0.005 ? 'driver' : 'muted'}
                />
                <Line
                  label="Tips withheld (fleet)"
                  value={fmt(detail.tipsWithheld || 0)}
                  hint="Missed quota — kept in the fleet share"
                  tone={(detail.tipsWithheld || 0) > 0.005 ? 'fleet' : 'muted'}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className={panelCls}>
                  <p className="mb-1 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Fleet</p>
                  <Line label="Fleet share" value={fmt(detail.fleetShare)} tone="fleet" />
                  <Line
                    label="Fuel credit"
                    value={fmt(detail.fuelFleetShare)}
                    hint="Company fuel share"
                    tone={detail.fuelFleetShare > 0.005 ? 'fleet' : 'muted'}
                  />
                  {detail.periodAnchor === OCT12_ANCHOR ? (
                    <Line
                      label={`Corrected in ${OCT19_ANCHOR_LABEL}`}
                      value={`−${fmt(Math.abs(OCT12_CORRECTION_AMOUNT))}`}
                      hint="Gas-card fuel credit overstatement recovered on Oct 19"
                      tone="warn"
                    />
                  ) : null}
                  <Line
                    label="Cash toll credit"
                    value={fmt(detail.tollCashSpend)}
                    hint="Cash toll plaza wash"
                    tone={detail.tollCashSpend > 0.005 ? 'fleet' : 'muted'}
                  />
                  <Line
                    label="Personal toll charged"
                    value={fmt(detail.tollChargedToDriver)}
                    hint="Driver owes back"
                    tone={detail.tollChargedToDriver > 0.005 ? 'warn' : 'muted'}
                  />
                </div>
                <div className={panelCls}>
                  <p className="mb-1 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Driver</p>
                  <Line label="Driver share" value={fmt(detail.driverShare)} tone="driver" />
                  <Line
                    label="Charged to driver"
                    value={fmt(detail.tollChargedToDriver)}
                    hint="Personal tag tolls"
                    tone={detail.tollChargedToDriver > 0.005 ? 'warn' : 'muted'}
                  />
                  <div className={ruleCls} />
                  <Line label="Net payout" value={fmt(detail.payoutNet)} bold />
                </div>
              </div>
            </section>

            {/* Part J screens 13, 14: the fuel lines replace the single "Fuel deduction" row. */}
            <DriverWeekFuelCard
              driverId={detail.driverId}
              weekStart={detail.periodAnchor}
              fallbackDeduction={detail.fuelDeduction}
              onViewWeek={onViewWeek}
            />

            <section>
              <SectionTitle>How it closed</SectionTitle>
              {detail.cashSourceMismatch != null && Math.abs(detail.cashSourceMismatch) > 0.5 ? (
                <p className="mb-3 rounded-2xl bg-[#fef3c7] px-4 py-3 text-[14px] leading-5 text-[#78350f]">
                  Cash source mismatch {fmt(detail.cashSourceMismatch)}
                  {detail.uberCash != null && detail.uberTripCash != null
                    ? ` — statement ${fmt(detail.uberCash)} vs trip sum ${fmt(detail.uberTripCash)}`
                    : ' — trip Uber cash disagrees with statement (ledger) cash'}
                  . The statement wins for passenger cash. It does not block Pay. Accept it in Week Reconciliation before the week
                  is locked.
                </p>
              ) : null}
              <div className={panelCls}>
                <Line label="Passenger cash" value={fmt(detail.cashCollected)} />
                <Line label="− Cash returned" value={minus(detail.cashReturned)} tone={detail.cashReturned > 0.005 ? 'ok' : 'muted'} />
                <Line label="− Fleet fuel credit" value={minus(detail.fuelFleetShare)} tone={detail.fuelFleetShare > 0.005 ? 'ok' : 'muted'} />
                {detail.periodAnchor === OCT12_ANCHOR ? (
                  <Line
                    label={`Corrected in ${OCT19_ANCHOR_LABEL}`}
                    value={`−${fmt(Math.abs(OCT12_CORRECTION_AMOUNT))}`}
                    hint="Do not reopen Oct 12 — claw-back already on Oct 19"
                    tone="warn"
                  />
                ) : null}
                <Line label="− Cash toll credit" value={minus(detail.tollCashSpend)} tone={detail.tollCashSpend > 0.005 ? 'ok' : 'muted'} />
                <Line
                  label="+ Personal toll charged"
                  value={detail.tollChargedToDriver > 0.005 ? `+${fmt(detail.tollChargedToDriver)}` : jd(0)}
                  tone={detail.tollChargedToDriver > 0.005 ? 'warn' : 'muted'}
                />
                <Line label="− Cash write-offs" value={minus(detail.cashWrittenOff)} tone={detail.cashWrittenOff > 0.005 ? 'ok' : 'muted'} />
                <div className={ruleCls} />
                <Line label="Cash still held (before net)" value={fmt(detail.cashStillHeld)} bold />
                <Line label="− Net payout (driver keeps)" value={minus(detail.payoutNet)} tone="driver" />
                <Line
                  label="− Settlement paid to driver"
                  value={minus(detail.settlementPaid)}
                  hint="Cleared driver payouts tagged to this week"
                  tone={detail.settlementPaid > 0.005 ? 'ok' : 'muted'}
                />
                <div className={ruleCls} />
                <Line label="Residual (should be about J$0.00)" value={fmt(detail.settlementAmount)} tone="ok" bold />
              </div>
            </section>

            {phone ? (
              <button type="button" onClick={() => onOpenChange(false)} className={cn(btn.secondary, 'w-full')}>
                Close
              </button>
            ) : null}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

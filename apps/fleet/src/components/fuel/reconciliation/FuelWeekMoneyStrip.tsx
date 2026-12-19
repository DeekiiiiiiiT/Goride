/**
 * Stitch B collapsed Weekly Fuel Cost + Stitch C Money Check rail.
 * Same strip.* fields only — no invented money actions.
 */
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, HelpCircle, Wallet } from 'lucide-react';
import { FUEL_SPEND_EPS } from '../../../utils/fuelMoneyEpsilon';
import { formatFuelMoney } from '../../../utils/formatFuelMoney';
import {
  UNATTRIBUTED_FILL_LABEL,
  WINDOW_TIMING_LABEL,
  unexplainedLabel,
} from '../../../utils/fuelReconGlossary';
import {
  buildFuelPartyAllocation,
  type FuelPartyAllocationParty,
} from '../../../utils/buildFuelPartyAllocation';
import type { FuelScenario, WeeklyFuelReport } from '../../../types/fuel';
import { Button } from '../../ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import { btn } from '../../settings/settingsLook';

export function FuelWeekMoneyStrip({
  gasCard,
  cashFromEarnings,
  companyPaid = 0,
  totalSpend,
  company,
  driver,
  leakage,
  windowTiming = 0,
  unattributedFill = 0,
  driverFromUnexplained = 0,
  priorMedian,
  variant = 'collapsed',
  liveReports = [],
  scenarios = [],
  checks,
}: {
  /** Fuel checks part (Part J screens 4, 5): fills still waiting and open missed-fill checks. */
  checks?: { waiting: number; totalFills: number; possibleFills: number };
  gasCard: number;
  cashFromEarnings: number;
  /** Fills the company paid another way (petty cash, the owner's own pocket, bank). */
  companyPaid?: number;
  totalSpend: number;
  company: number;
  driver: number;
  leakage: number;
  windowTiming?: number;
  unattributedFill?: number;
  driverFromUnexplained?: number;
  priorMedian?: { totalSpend: number; unexplained: number };
  variant?: 'collapsed' | 'rail';
  /** Enables Driver charge / Company keeps category overlay. */
  liveReports?: WeeklyFuelReport[];
  scenarios?: FuelScenario[];
}) {
  const [whyOpen, setWhyOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [allocParty, setAllocParty] = useState<FuelPartyAllocationParty | null>(null);
  const sourcesTie = Math.abs(gasCard + cashFromEarnings + companyPaid - totalSpend) <= FUEL_SPEND_EPS;
  const overExplainedResidual = leakage < -FUEL_SPEND_EPS;
  const splitTie = overExplainedResidual
    ? Math.abs(company + driver + leakage - totalSpend) <= FUEL_SPEND_EPS
    : Math.abs(company + driver - totalSpend) <= FUEL_SPEND_EPS;
  const balanced = sourcesTie && splitTie;
  const showLeakage = Math.abs(leakage) > FUEL_SPEND_EPS;

  const alloc = useMemo(() => {
    if (!allocParty) return null;
    return buildFuelPartyAllocation(liveReports, scenarios, allocParty);
  }, [allocParty, liveReports, scenarios]);

  const frozenShare = allocParty === 'driver' ? driver : company;
  const allocMismatch =
    alloc != null && Math.abs(alloc.total - frozenShare) > FUEL_SPEND_EPS;

  useEffect(() => {
    if (!import.meta.env.DEV || !allocMismatch || !allocParty || !alloc) return;
    console.assert(
      false,
      `[FuelWeekMoneyStrip] ${allocParty} breakdown ${alloc.total} ≠ frozen share ${frozenShare}`,
    );
  }, [alloc, allocMismatch, allocParty, frozenShare]);

  const paAbsorb = useMemo(() => {
    let earnedCost = 0;
    let earnedKm = 0;
    for (const r of liveReports) {
      const pa = r.metadata?.personalAllowance;
      if (!pa) continue;
      earnedCost += Number(pa.earnedCost) || 0;
      earnedKm += Number(pa.earnedKm) || 0;
    }
    return { earnedCost, earnedKm };
  }, [liveReports]);

  const moneyRow = (label: string, amount: number, tone: 'default' | 'total' | 'warn' = 'default') => (
    <div
      className={`flex items-baseline justify-between gap-4 ${
        tone === 'total'
          ? 'border-t border-slate-200 pt-2.5 text-sm font-semibold text-slate-900'
          : tone === 'warn'
            ? 'text-sm text-rose-700'
            : 'text-sm text-slate-600'
      }`}
    >
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{formatFuelMoney(amount)}</span>
    </div>
  );

  const tiePill = (ok: boolean, okText: string, badText: string) => (
    <p
      className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
        ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'
      }`}
    >
      <CheckCircle2
        className={`h-3.5 w-3.5 ${ok ? 'text-emerald-600' : 'text-rose-600'}`}
        aria-hidden
      />
      {ok ? okText : badText}
    </p>
  );

  const detailBody = (
    <div className="space-y-3">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="mb-3 text-[12px] font-semibold text-slate-400">
          Where the money came from
        </p>
        <div className="space-y-2.5">
          {moneyRow('Gas card (company paid)', gasCard)}
          {moneyRow('Cash from earnings', cashFromEarnings)}
          {companyPaid > FUEL_SPEND_EPS ? (
            <div data-testid="fuel-why-company-paid">{moneyRow('Paid by you (cash or bank)', companyPaid)}</div>
          ) : null}
          {moneyRow('Total fuel bought', totalSpend, 'total')}
        </div>
        {tiePill(
          sourcesTie,
          'The ways it was paid add up to the total',
          'The ways it was paid do not add up to the total',
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="mb-3 text-[12px] font-semibold text-slate-400">
          Who ends up paying
        </p>
        <div className="space-y-2.5">
          {moneyRow('Company keeps', company)}
          {moneyRow('Driver’s fuel share', driver)}
          {Math.abs(windowTiming) > FUEL_SPEND_EPS
            ? moneyRow(WINDOW_TIMING_LABEL, windowTiming)
            : null}
          {Math.abs(unattributedFill) > FUEL_SPEND_EPS
            ? moneyRow(UNATTRIBUTED_FILL_LABEL, unattributedFill, 'warn')
            : null}
          {showLeakage ? moneyRow(unexplainedLabel(leakage), leakage, 'warn') : null}
          {Math.abs(driverFromUnexplained) > FUEL_SPEND_EPS
            ? moneyRow('Charged to driver from unexplained', driverFromUnexplained, 'warn')
            : (
              <p className="text-sm text-slate-600">
                {Math.abs(leakage) > FUEL_SPEND_EPS
                  ? 'Leftover fuel follows this week’s policy. Company pays it unless a driver share is set.'
                  : 'No leftover fuel this week.'}
              </p>
            )}
          {paAbsorb.earnedCost > FUEL_SPEND_EPS ? (
            <p className="text-sm text-slate-600">
              Personal allowance absorbed by company:{' '}
              <span className="font-semibold tabular-nums text-slate-900">
                {formatFuelMoney(paAbsorb.earnedCost)}
              </span>
              {paAbsorb.earnedKm > 0
                ? ` (${paAbsorb.earnedKm % 1 === 0 ? paAbsorb.earnedKm : paAbsorb.earnedKm.toFixed(1)} earned km)`
                : ''}
            </p>
          ) : null}
        </div>
        {tiePill(
          splitTie,
          'Company + driver equals the total',
          'Company + driver does not equal the total',
        )}
      </section>

      {priorMedian != null && (
        <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 shadow-sm">
          vs 4-week median spend:{' '}
          <span className="font-semibold tabular-nums text-slate-800">
            {totalSpend - priorMedian.totalSpend >= 0 ? '+' : ''}
            {formatFuelMoney(totalSpend - priorMedian.totalSpend)}
          </span>
        </p>
      )}

      <p className="rounded-xl border border-[#4f46e5]/15 bg-[#4f46e5]/5 px-4 py-3 text-xs leading-relaxed text-slate-600">
        Gas card is company-paid fuel. Cash from earnings is what drivers already paid from their
        pocket. Paid by you is fuel you paid another way, like petty cash or your own pocket. Company keeps vs driver charge is who pays after policy rules. Timing and
        unexplained leftovers are carved out before settle-up — they are not a third payer.
      </p>
    </div>
  );

  const whySheet = (
    <Sheet open={whyOpen} onOpenChange={setWhyOpen}>
      <SheetContent
        side="right"
        className="rfu w-full gap-0 overflow-y-auto border-l border-slate-200 bg-slate-50 p-0 shadow-2xl sm:max-w-[420px]"
      >
        <SheetHeader className="space-y-1 border-b border-slate-200 bg-white px-5 py-5 pr-12">
          <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-[#4f46e5]/10">
            <Wallet className="h-4 w-4 text-[#4f46e5]" aria-hidden />
          </div>
          <SheetTitle className="text-lg font-bold tracking-tight text-slate-900">
            Why these numbers?
          </SheetTitle>
          <SheetDescription className="text-sm text-slate-500">
            Plain-English money check for this week.
          </SheetDescription>
        </SheetHeader>
        <div className="px-5 py-5">{detailBody}</div>
      </SheetContent>
    </Sheet>
  );

  const allocSheet = (
    <Sheet
      open={allocParty != null}
      onOpenChange={(open) => {
        if (!open) setAllocParty(null);
      }}
    >
      <SheetContent side="right" className="rfu z-[80] w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            {allocParty === 'driver' ? 'Driver charge breakdown' : 'Company keeps breakdown'}
          </SheetTitle>
          <SheetDescription>
            {allocParty === 'driver'
              ? 'How this week’s driver deduction splits across fuel categories.'
              : 'How this week’s company fuel expense splits across categories.'}
          </SheetDescription>
        </SheetHeader>
        {alloc ? (
          <div className="mt-4 space-y-3">
            {allocMismatch ? (
              <p
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                role="alert"
              >
                Breakdown disagrees with settlement by{' '}
                {formatFuelMoney(Math.abs(alloc.total - frozenShare))} — do not lock
              </p>
            ) : null}
            <ul className="space-y-2 rounded-md border border-slate-200 bg-white p-3 text-sm">
              {alloc.lines.map((line) => (
                <li
                  key={line.key}
                  className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0"
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex max-w-[70%] items-center gap-1 text-left text-slate-700 underline decoration-slate-300 decoration-dotted underline-offset-2 hover:text-slate-900"
                      >
                        <span>{line.label}</span>
                        <HelpCircle className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="max-w-[260px] text-xs leading-relaxed">
                      {line.tooltip}
                    </TooltipContent>
                  </Tooltip>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatFuelMoney(line.amount)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold">
              <span>Total</span>
              <span className="tabular-nums">{formatFuelMoney(alloc.total)}</span>
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );

  if (variant === 'rail') {
    const row = 'flex min-h-[48px] w-full items-center justify-between gap-3 border-b border-[#e9ecf5] py-2 text-left last:border-b-0 dark:border-slate-700';
    const num = "font-['Plus_Jakarta_Sans',Inter,sans-serif] tabular-nums";
    return (
      <aside className="rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-2">
          <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans',Inter,sans-serif] text-[17px] font-bold text-[#0b1026] dark:text-slate-50">
            <Wallet className="h-5 w-5 text-[#4f46e5]" aria-hidden />
            Fuel summary
          </h2>
          {checks ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">
              {checks.totalFills} {checks.totalFills === 1 ? 'fill' : 'fills'}
            </span>
          ) : null}
        </div>

        <div className="mt-3">
          <div className={row}>
            <span className="text-[14px] text-[#475569] dark:text-slate-400">Total fuel spend</span>
            <span className={`${num} flex items-baseline gap-1.5 text-[18px] font-extrabold text-[#0b1026] dark:text-slate-50`}>
              {formatFuelMoney(totalSpend)}
              {checks && (checks.waiting > 0 || checks.possibleFills > 0) ? (
                <span className="text-[12px] font-medium text-[#64748b]">so far</span>
              ) : null}
            </span>
          </div>
          {checks && checks.waiting > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e9ecf5] py-2 dark:border-slate-700" data-testid="money-check-waiting">
              <span className="text-[14px] tabular-nums text-[#475569] dark:text-slate-400">
                {checks.totalFills - checks.waiting} of {checks.totalFills} fills priced
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[13px] font-semibold text-[#b45309]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                {checks.waiting} {checks.waiting === 1 ? 'fill' : 'fills'} waiting
              </span>
            </div>
          ) : null}
          {checks && checks.possibleFills > 0 ? (
            <p className="border-b border-[#e9ecf5] py-2 text-[14px] font-semibold text-[#be123c] dark:border-slate-700" data-testid="money-check-possible-fill">
              {checks.possibleFills} possible {checks.possibleFills === 1 ? 'fill' : 'fills'} not scanned
            </p>
          ) : null}
          <button type="button" onClick={() => setAllocParty('driver')} className={row} aria-label="Open driver charge category breakdown">
            <span className="text-[14px] text-[#475569] dark:text-slate-400">Driver pays</span>
            <span className={`${num} text-[15px] font-semibold text-[#be123c]`}>{formatFuelMoney(driver)}</span>
          </button>
          <button type="button" onClick={() => setAllocParty('company')} className={row} aria-label="Open company keeps category breakdown">
            <span className="text-[14px] text-[#475569] dark:text-slate-400">Company keeps</span>
            <span className={`${num} text-[15px] font-semibold text-[#0369a1]`}>{formatFuelMoney(company)}</span>
          </button>
          {showLeakage ? (
            <div className={row}>
              <span className="text-[14px] font-semibold text-[#be123c]">
                {unexplainedLabel(leakage)}
                <span className="block text-[12px] font-normal text-[#64748b]">Held until reviewed</span>
              </span>
              <span className={`${num} text-[15px] font-bold text-[#be123c]`}>{formatFuelMoney(leakage)}</span>
            </div>
          ) : null}
        </div>

        <div className="mt-3 overflow-hidden rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60">
          <button
            type="button"
            className="flex min-h-[48px] w-full items-center justify-between px-4 text-left"
            onClick={() => setSourcesOpen((v) => !v)}
            aria-expanded={sourcesOpen}
          >
            <span className="text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">How it was paid</span>
            <ChevronDown className={`h-4 w-4 text-[#64748b] transition-transform ${sourcesOpen ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {sourcesOpen && (
            <div className="space-y-2 px-4 pb-3 text-[14px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-slate-400">
                  <span className="h-2 w-2 rounded-full bg-[#4f46e5]" aria-hidden />
                  Gas card (company paid)
                </span>
                <span className="font-semibold tabular-nums">{formatFuelMoney(gasCard)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-slate-400">
                  <span className="h-2 w-2 rounded-full bg-[#059669]" aria-hidden />
                  Cash from earnings (driver fronted)
                </span>
                <span className="font-semibold tabular-nums">{formatFuelMoney(cashFromEarnings)}</span>
              </div>
              {companyPaid > FUEL_SPEND_EPS ? (
                <div className="flex items-center justify-between gap-2" data-testid="fuel-source-company-paid">
                  <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-slate-400">
                    <span className="h-2 w-2 rounded-full bg-[#d97706]" aria-hidden />
                    Paid by you (cash or bank)
                  </span>
                  <span className="font-semibold tabular-nums">{formatFuelMoney(companyPaid)}</span>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div
          className={`mt-3 flex items-start gap-2 rounded-2xl px-4 py-3 text-[14px] font-medium ${
            balanced
              ? 'bg-[#ecfdf5] text-[#047857] dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'bg-[#fff1f2] text-[#be123c] dark:bg-rose-950/30 dark:text-rose-300'
          }`}
          role="status"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {balanced ? 'Ledger balanced with your fleet cards' : 'Numbers don’t balance — check attribution'}
        </div>

        <button type="button" className={`${btn.secondary} mt-3 w-full`} onClick={() => setWhyOpen(true)}>
          <HelpCircle className="h-4 w-4" aria-hidden />
          What does this mean?
        </button>
        {whySheet}
        {allocSheet}
      </aside>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <span className="text-[12px] font-semibold text-slate-500">
          Weekly Fuel Cost
        </span>
        <span className="text-xs text-slate-400">JMD</span>
      </div>
      <div className="grid grid-cols-2 gap-3 pb-3 pt-3.5">
        <div className="border-r border-slate-200/70 pr-2">
          <p className="text-xs text-slate-500">Total fuel bought</p>
          <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums text-slate-900">
            {formatFuelMoney(totalSpend)}
          </p>
        </div>
        <div className="pl-1">
          <p className="text-xs text-slate-500">Amount drivers will pay</p>
          <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums text-slate-900">
            {formatFuelMoney(driver)}
          </p>
        </div>
      </div>
      <div
        className={`mt-2 flex items-center gap-2 rounded-lg border px-3 py-2 ${
          balanced
            ? 'border-slate-200 bg-slate-50 text-emerald-800'
            : 'border-rose-200 bg-rose-50 text-rose-800'
        }`}
        role="status"
      >
        <CheckCircle2
          className={`h-[18px] w-[18px] shrink-0 ${balanced ? 'text-emerald-600' : 'text-rose-600'}`}
          aria-hidden
        />
        <span className="text-sm font-medium">
          {balanced
            ? 'Numbers balance with your fleet cards'
            : 'Numbers don’t balance — tap why'}
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between pt-2">
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 gap-1 rounded-[14px] bg-[#eef0fb] px-4 text-sm font-semibold text-[#4338ca] hover:bg-[#e0e7ff]"
          onClick={() => setWhyOpen(true)}
        >
          See how we got this
          <span aria-hidden>→</span>
        </Button>
        <span className="text-xs text-slate-400">Auto-synced</span>
      </div>
      {whySheet}
    </section>
  );
}

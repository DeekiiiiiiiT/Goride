import { formatJMD } from '../../utils/formatJMD';
import { useIndriveWallet, type IndriveWalletDateRange } from '../../hooks/useIndriveWallet';
import { useDriverFinancialPeriods } from '../../hooks/useDriverFinancialPeriods';
import React, { useMemo, useState } from 'react';
import { resolvePeriodTollCashWash } from '../../utils/periodTollCashSpend';
import { Loader2, Info, ChevronDown, ChevronUp, ChevronRight, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '../ui/card';
import { Progress } from '../ui/progress';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Switch } from '../ui/switch';
import {
  Tooltip,
  PieChart as RawPieChart,
  Pie,
} from 'recharts';
import { SafeResponsiveContainer as ResponsiveContainer } from '../ui/SafeResponsiveContainer';
import { cn } from '../ui/utils';
import { Tooltip as UiTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { PhoneHelp, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneFacts, PhoneRow, PhoneRowList, PhoneSheetRow } from './look/PhoneRows';
import './look/driversLook.css';

// ── Shared constants (exported for use by DriverDetail.tsx) ──
export const PLATFORM_COLORS: Record<string, string> = {
  Uber: '#3b82f6',
  InDrive: '#10b981',
  Roam: '#6366f1',
  Private: '#f59e0b',
  Cash: '#84cc16',
  Other: '#64748b'
};

export const getPlatformColor = (platform: string) => PLATFORM_COLORS[platform] || PLATFORM_COLORS['Other'];

// ── PieChart wrapper removed — use RawPieChart directly with explicit keys ──

function fmtMoney(n: number) {
  return formatJMD(Number(n) || 0, 2);
}

/** '2026-12-07' → 'Dec 7, 2026' (falls back to the raw text). */
function plainYmd(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Phone: pop-ups sit at the bottom like a sheet (Stitch phone screens). */
const SHEET_ON_PHONE =
  'max-sm:!top-auto max-sm:!bottom-0 max-sm:!left-0 max-sm:!translate-x-0 max-sm:!translate-y-0 max-sm:!max-w-full max-sm:!rounded-b-none max-sm:!rounded-t-[28px]';

function BreakdownMoneyRow({
  label,
  value,
  bold,
  quiet,
  valueClassName,
}: {
  label: React.ReactNode;
  value: number;
  bold?: boolean;
  /** Smaller, muted line (a platform's cut, fees). */
  quiet?: boolean;
  valueClassName?: string;
}) {
  return (
    <div className={cn('flex justify-between gap-4', quiet ? 'text-[14px]' : 'text-[15px]')}>
      <span className={quiet ? 'text-[var(--rfd-muted)]' : 'text-[var(--rfd-body)]'}>{label}</span>
      <span
        className={cn(
          'rfd-num',
          bold ? 'font-bold text-[var(--rfd-ink)]' : quiet ? 'text-[var(--rfd-body)]' : 'font-semibold text-[var(--rfd-ink)]',
          valueClassName,
        )}
      >
        {fmtMoney(value)}
      </span>
    </div>
  );
}

function DeductionRow({ label, magnitude }: { label: string; magnitude: number }) {
  if (magnitude <= 0.0001) return null;
  return (
    <div className="flex justify-between gap-4 text-[15px]">
      <span className="text-[var(--rfd-body)]">{label}</span>
      <span className="rfd-num font-semibold text-rose-700 dark:text-rose-400">
        −{fmtMoney(magnitude)}
      </span>
    </div>
  );
}

function PlatformHeading({ platform }: { platform: string }) {
  return (
    <h3 className="flex items-center gap-2 text-[16px] font-bold text-[var(--rfd-ink)] [font-family:var(--rfd-heading)]">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: getPlatformColor(platform) }} aria-hidden="true" />
      {platform}
    </h3>
  );
}

/** One line inside an open row: coloured dot, platform, amount. */
function DotLine({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-4 text-[15px]">
      <span className="flex min-w-0 items-center gap-3 text-[var(--rfd-ink)]">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: getPlatformColor(label) }} aria-hidden="true" />
        {label}
      </span>
      <span className="rfd-num text-[var(--rfd-body)]">{fmtMoney(value)}</span>
    </div>
  );
}

/** A row of the breakdown card (Stitch: label left, amount + chevron right; opens when it has detail). */
function SummaryRow({
  title,
  amount,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  amount: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
}) {
  const head = (
    <>
      <span className="min-w-0 text-[15px] text-[var(--rfd-ink)]">{title}</span>
      <span className="flex shrink-0 items-center gap-3">
        <span className="rfd-num text-[15px] font-semibold text-[var(--rfd-ink)]">{fmtMoney(amount)}</span>
        {children ? (
          <ChevronDown className="rfd-sum-chev h-5 w-5 text-[var(--rfd-ink)] transition-transform duration-200" aria-hidden="true" />
        ) : (
          <span className="hidden w-5 md:inline-block" aria-hidden="true" />
        )}
      </span>
    </>
  );
  if (!children) {
    return <div className="flex min-h-14 items-center justify-between gap-4 bg-[var(--rfd-panel)] px-5">{head}</div>;
  }
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="bg-[var(--rfd-panel)] [&[data-state=open]_.rfd-sum-chev]:rotate-180"
    >
      <CollapsibleTrigger className="flex min-h-14 w-full items-center justify-between gap-4 px-5 text-left outline-none transition-colors hover:bg-[var(--rfd-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rfd-primary)]">
        {head}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-3 px-5 pb-5 md:pl-9 md:pr-14">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Same row look as the breakdown card; used inside the Uber detail (collapsed by default). */
function PeriodBreakdownCollapsible({
  title,
  headerAmount,
  hideHeaderAmount,
  children,
}: {
  title: React.ReactNode;
  headerAmount?: number;
  /** Payout-style sections with no summary number on the trigger. */
  hideHeaderAmount?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible
      defaultOpen={false}
      className="[&[data-state=open]_.period-breakdown-chevron]:rotate-180"
    >
      <CollapsibleTrigger className="flex min-h-14 w-full items-center justify-between gap-4 px-5 text-left text-[15px] outline-none transition-colors hover:bg-[var(--rfd-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rfd-primary)]">
        <span className="text-[var(--rfd-ink)]">{title}</span>
        <span className="flex shrink-0 items-center gap-3">
          {!hideHeaderAmount && headerAmount !== undefined && (
            <span className="rfd-num font-semibold text-[var(--rfd-ink)]">
              {fmtMoney(headerAmount)}
            </span>
          )}
          <ChevronDown className="period-breakdown-chevron h-5 w-5 shrink-0 text-[var(--rfd-ink)] transition-transform duration-200" aria-hidden="true" />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="space-y-2.5 px-5 pb-4 text-[15px] text-[var(--rfd-body)] md:pl-9 md:pr-14">
          {children}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function PeriodBreakdownSubLine({
  label,
  value,
  valueClassName,
}: {
  label: React.ReactNode;
  value: number;
  valueClassName?: string;
}) {
  return (
    <li className="flex justify-between gap-4">
      <span>{label}</span>
      <span className={cn('rfd-num font-medium text-[var(--rfd-ink)]', valueClassName)}>
        {fmtMoney(value)}
      </span>
    </li>
  );
}

// ── MetricCard (exported for use elsewhere in DriverDetail) ──
export function MetricCard({ title, value, trend, trendUp, target, progress, progressColor = "bg-indigo-600", subtext, icon, breakdown, action, tooltip, loading, onClick, interactiveLabel }: any) {
   return (
      <Card
        className={cn(
          loading && "animate-pulse",
          onClick && "cursor-pointer transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/50 border-slate-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
        )}
        onClick={onClick}
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
        onKeyDown={
          onClick
            ? (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onClick();
                }
              }
            : undefined
        }
        aria-label={onClick ? interactiveLabel || title : undefined}
      >
         <CardContent className="p-6">
            <div className="flex items-center justify-between space-y-0 pb-2">
               <div className="flex items-center gap-2">
                   <p className="text-sm font-medium text-slate-500">{title}</p>
                   {tooltip && (
                       <TooltipProvider>
                           <UiTooltip>
                               <TooltipTrigger asChild>
                                   <button
                                     type="button"
                                     className="inline-flex rounded-sm text-slate-400 outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
                                     onClick={(e) => e.stopPropagation()}
                                     onKeyDown={(e) => e.stopPropagation()}
                                   >
                                     <Info className="h-3 w-3" aria-hidden />
                                   </button>
                               </TooltipTrigger>
                               <TooltipContent>
                                   <p className="max-w-[200px] text-xs">{tooltip}</p>
                               </TooltipContent>
                           </UiTooltip>
                       </TooltipProvider>
                   )}
               </div>
               {icon}
            </div>
            <div className="flex items-baseline gap-2 mt-2">
               {loading ? (
                   <div className="h-8 w-24 bg-slate-200 rounded animate-pulse"></div>
               ) : (
                   <h2 className="text-2xl font-bold">{value}</h2>
               )}
               {trend && !loading && (
                  <span className={`text-xs font-medium ${trendUp ? 'text-emerald-600' : 'text-rose-600'}`}>
                     {trend}
                  </span>
               )}
            </div>
            {(target || progress !== undefined) && (
               <div className="mt-3 space-y-1">
                  {target && <p className="text-xs text-slate-500">{target}</p>}
                  {progress !== undefined && (
                     <Progress value={loading ? 0 : progress} className="h-1.5" indicatorClassName={progressColor} />
                  )}
               </div>
            )}
            {subtext && !loading && <p className="text-xs text-slate-500 mt-1">{subtext}</p>}
            {loading && !target && !progress && <div className="h-3 w-32 bg-slate-100 rounded mt-2"></div>}
            
            {breakdown && breakdown.length > 0 && (
                <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
                    {loading ? (
                        [1, 2].map(i => <div key={i} className="flex justify-between h-3 bg-slate-50 rounded"></div>)
                    ) : (
                        breakdown.map((item: any, index: number) => (
                            <div key={index} className="flex justify-between items-center text-xs">
                                <span className="text-slate-500 flex items-center gap-1.5">
                                    <span className={`w-2 h-2 rounded-full`} style={{ backgroundColor: item.color }}></span>
                                    {item.label}
                                </span>
                                <span className="font-medium text-slate-700">{item.value}</span>
                            </div>
                        ))
                    )}
                </div>
            )}
            
            {action && !loading && (
                <div className="mt-4 pt-2 border-t border-slate-100">
                    {action}
                </div>
            )}
         </CardContent>
      </Card>
   )
}

// ── New-look Overview card (Stitch SCREEN 14). MetricCard above stays for the Dashboard. ──
const TIME_SEGMENTS = [
  { key: 'available', label: 'Waiting', color: '#38bdf8', help: 'Online and free to take a trip, waiting for a request.' },
  { key: 'toTrip', label: 'To pickup', color: '#8b5cf6', help: 'Driving to the pickup after accepting a request.' },
  { key: 'onTrip', label: 'On trip', color: '#4f46e5', help: 'With a passenger or delivery, from pickup to drop-off.' },
  { key: 'unavailable', label: 'Unavailable', color: '#cbd5e1', help: 'Logged in but marked unavailable, for example on a break.' },
] as const;

function trendLabel(percent: unknown, up: boolean): string | undefined {
  const raw = String(percent ?? '').trim();
  if (!raw || raw === 'NaN') return undefined;
  const signed = /^[+-]/.test(raw) ? raw : `${up ? '+' : ''}${raw}`;
  return `${signed}% vs the period before`;
}

function periodEarningsSentence(rf: any): string {
  if (rf?.tripFallback) return 'From trip logs for these dates — the saved pay week may differ.';
  if (rf?.readModelSource === 'driver_financial_periods') return 'The saved pay week — the same basis as Settlement.';
  if (rf?.dataIncomplete) {
    const missing = Array.isArray(rf.missingPlatforms) && rf.missingPlatforms.length ? `: ${rf.missingPlatforms.join(', ')}` : '';
    return `Some money isn't recorded yet${missing}.`;
  }
  if (rf?.source === 'ledger') return 'Fare from completed trips in this period.';
  return "Couldn't work this out for these dates.";
}

/**
 * "How this is worked out" pop-up behind the ⓘ button on the Overview cards (Stitch
 * how_this_is_worked_out_panel). One shared piece: a plain paragraph, a "Where this comes from"
 * toggle with one line naming the dates, Copy detail and Close.
 */
export function HowWorkedOutDialog({
  open,
  onOpenChange,
  cardTitle,
  explanation,
  sourceLine,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cardTitle: string;
  explanation: string;
  sourceLine?: string;
}) {
  const [showSource, setShowSource] = useState(true);
  const copyText = [cardTitle, explanation, sourceLine].filter(Boolean).join('\n');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`rfd rfd-dialog flex w-full max-w-[560px] flex-col gap-0 sm:max-w-[560px] md:!p-9 ${SHEET_ON_PHONE}`}
      >
        <DialogHeader className="pr-10 text-left">
          <DialogTitle className="!text-[24px] md:!text-[26px]">How this is worked out</DialogTitle>
          <DialogDescription className="sr-only">{cardTitle}</DialogDescription>
        </DialogHeader>
        <p className="mt-6 text-[16px] leading-7 text-[var(--rfd-body)]">{explanation}</p>
        {sourceLine ? (
          <div className="mt-4 max-md:border-t max-md:border-[var(--rfd-line)] max-md:pt-4">
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-0 text-[15px] font-medium text-[var(--rfd-ink)] md:min-h-10 md:bg-[var(--rfd-panel)] md:px-4"
              aria-expanded={showSource}
              onClick={() => setShowSource((v) => !v)}
            >
              Where this comes from
              {showSource ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {showSource ? (
              <p className="mt-2 text-[15px] leading-6 text-[var(--rfd-muted)] md:text-[var(--rfd-body)]">{sourceLine}</p>
            ) : null}
          </div>
        ) : null}
        <div className="mt-8 flex flex-col gap-3 md:flex-row md:justify-end">
          <button
            type="button"
            className="rfd-btn rfd-btn-secondary max-md:w-full"
            onClick={() =>
              navigator.clipboard
                ?.writeText(copyText)
                .then(() => toast.success('Copied'))
                .catch(() => toast.error("Couldn't copy"))
            }
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy detail
          </button>
          <DialogClose asChild>
            <button type="button" className="rfd-btn rfd-btn-secondary max-md:w-full">
              Close
            </button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function OverviewCard({
  title,
  value,
  trend,
  trendUp,
  sentence,
  tooltip,
  sourceLine,
  breakdown,
  loading,
  onOpen,
  openLabel,
  warn = false,
  quietRows = false,
  className,
  valueClassName,
  children,
}: {
  title: string;
  value: React.ReactNode;
  trend?: string;
  trendUp?: boolean;
  sentence?: string;
  /** Plain explanation shown in the "How this is worked out" pop-up (the ⓘ button). */
  tooltip?: string;
  /** One plain line naming where the number comes from and its dates. */
  sourceLine?: string;
  breakdown?: Array<{ label: string; value: string; color: string }>;
  loading?: boolean;
  onOpen?: () => void;
  openLabel?: string;
  warn?: boolean;
  quietRows?: boolean;
  className?: string;
  /** e.g. the amber rating. */
  valueClassName?: string;
  /** Extra content under the number (a progress bar, a note). */
  children?: React.ReactNode;
}) {
  const [howOpen, setHowOpen] = useState(false);
  return (
    <>
    <section
      className={cn(
        'rfd-card flex flex-col p-5 md:p-8',
        onOpen && 'cursor-pointer transition-shadow hover:shadow-[0_24px_48px_-20px_rgba(79,70,229,0.35)]',
        className,
      )}
      aria-label={title}
      aria-busy={loading || undefined}
      onClick={onOpen}
    >
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-[var(--rfd-ink)] md:text-[17px] md:font-bold md:[font-family:var(--rfd-heading)]">
          {title}
        </h3>
        <span className="flex items-center gap-1">
        {tooltip ? (
          <button
            type="button"
            className="rfd-icon-btn !h-9 !w-9 max-md:!h-11 max-md:!w-11"
            aria-label={`About ${title.toLowerCase()}`}
            title="How this is worked out"
            onClick={(e) => {
              e.stopPropagation();
              setHowOpen(true);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Info className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
        {/* Phone: the card opens with a tap; a chevron says so instead of a big button. */}
        {onOpen ? (
          <button
            type="button"
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--rfd-muted)] hover:bg-[var(--rfd-panel)] md:hidden"
            aria-label={openLabel || 'Open'}
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
        </span>
      </div>
      <div className="mt-1 flex flex-col items-start gap-2 md:mt-4 md:items-end md:gap-3">
        {loading ? (
          <span className="rfd-skel block h-10 w-3/5 md:w-2/5" aria-hidden="true" />
        ) : (
          <p
            className={cn(
              'rfd-big !text-[30px] !leading-10 md:!text-[34px] md:!leading-[42px]',
              valueClassName,
            )}
          >
            {value}
          </p>
        )}
        {trend && !loading ? (
          <span className={cn('rfd-chip rfd-chip-dot', trendUp ? 'rfd-chip-info' : 'rfd-chip-bad')}>{trend}</span>
        ) : null}
      </div>
      {children && !loading ? <div className="mt-5">{children}</div> : null}
      <div className="flex-1 md:min-h-6" aria-hidden="true" />
      {breakdown && breakdown.length > 0 ? (
        <ul
          className={cn(
            'mb-1 mt-4 space-y-2.5 border-t border-[var(--rfd-line)] pt-4 text-[15px] md:mt-0',
            quietRows && 'order-last mb-0 mt-4',
          )}
        >
          {loading
            ? [1, 2].map((i) => <li key={i} className="rfd-skel h-4" />)
            : breakdown.map((item) => (
                <li key={item.label} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-[var(--rfd-body)]">
                    {quietRows ? null : (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
                    )}
                    {item.label}
                  </span>
                  <span className="rfd-num font-semibold text-[var(--rfd-ink)]">{item.value}</span>
                </li>
              ))}
        </ul>
      ) : null}
      {/* Phone keeps the card short: the sentence (it is also in the ⓘ pop-up) and the open button
          only show from tablet up. A warning sentence still shows on phone. */}
      {sentence || onOpen ? (
        <div
          className={cn(
            'flex-col gap-3 pt-4 md:flex md:flex-row md:flex-wrap md:items-end md:justify-between',
            warn && sentence ? 'flex' : 'hidden',
            !quietRows && 'border-t border-[var(--rfd-line)]',
          )}
        >
          {sentence ? (
            <p className={cn('min-w-0 flex-1 text-[15px] leading-6', warn && 'font-medium text-amber-700')}>
              {loading ? ' ' : sentence}
            </p>
          ) : null}
          {onOpen ? (
            <button
              type="button"
              className="hidden min-h-11 rounded-2xl text-[15px] font-semibold text-[var(--rfd-primary)] hover:underline md:inline-flex md:items-center"
              onClick={(e) => {
                e.stopPropagation();
                onOpen();
              }}
            >
              {openLabel || 'Open'}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
    {tooltip ? (
      <HowWorkedOutDialog
        open={howOpen}
        onOpenChange={setHowOpen}
        cardTitle={title}
        explanation={tooltip}
        sourceLine={sourceLine}
      />
    ) : null}
    </>
  );
}


// ── Props ──
/** Aggregated `payments_driver`-style totals for the selected range (from imported driver metrics). */
export type UberPaymentCsvRollup = {
  totalEarnings: number;
  refundsAndExpenses: number;
  netEarnings: number;
  cashCollected: number;
};

interface OverviewMetricsGridProps {
  resolvedFinancials: any;
  metrics: any;
  /** Statement-level Uber CSV totals overlapping the period — used to mirror payments_driver row labels. */
  uberPaymentCsvRollup?: UberPaymentCsvRollup | null;
  /** Period Earnings / Cash Collected wait on ledger overview. */
  earningsLoading?: boolean;
  /** Km Driven / Time Metrics wait on trip fetch. */
  tripsLoading?: boolean;
  /** Tolls card waits on financial periods (or overview fallback). */
  tollsLoading?: boolean;
  /** @deprecated Prefer per-card flags; kept as fallback when new props omitted. */
  localLoading?: boolean;
  isToday: boolean;
  driverId?: string;
  walletRange?: IndriveWalletDateRange | null;
  /** When false, driver-overview may omit platforms — InDrive wallet GET uses all InDrive rows for the same dates. */
  platformFilterAllPlatforms?: boolean;
  /** Phone: what the Km driven row opens. */
  distance?: React.ReactNode;
}

// ── The Grid Component ──
export function OverviewMetricsGrid({
  resolvedFinancials,
  metrics,
  uberPaymentCsvRollup = null,
  earningsLoading,
  tripsLoading,
  tollsLoading,
  localLoading = false,
  isToday,
  driverId,
  walletRange,
  platformFilterAllPlatforms = true,
  distance,
}: OverviewMetricsGridProps) {
  const phone = usePhoneFrame() !== null;
  const [periodEarningsOpen, setPeriodEarningsOpen] = useState(false);
  const [cashCollectedOpen, setCashCollectedOpen] = useState(false);
  const [platformFeesExpanded, setPlatformFeesExpanded] = useState(false);
  const [howWorkedOutOpen, setHowWorkedOutOpen] = useState(false);
  const [showPlatformDetail, setShowPlatformDetail] = useState(false);
  /** Lazy-fetch InDrive fee alignment only when Period Earnings dialog is open. */
  const [feeAlignOpen, setFeeAlignOpen] = useState(false);

  const rangeReady = !!(driverId && walletRange?.startDate && walletRange?.endDate);
  const { data: walletData, loading: walletLoading, error: walletError } =
    useIndriveWallet(driverId, rangeReady ? walletRange : null, {
      enabled: periodEarningsOpen && feeAlignOpen,
    });
  const periodsQuery = useDriverFinancialPeriods(driverId || '');
  const earningsBusy = earningsLoading ?? localLoading;
  const tripsBusy = tripsLoading ?? localLoading;
  const tollsBusy = (tollsLoading ?? localLoading) || periodsQuery.isLoading;
  const weekPeriod = useMemo(() => {
    const start = walletRange?.startDate?.slice(0, 10);
    if (!start) return null;
    return (periodsQuery.data || []).find((p) => String(p.periodAnchor).slice(0, 10) === start) || null;
  }, [periodsQuery.data, walletRange?.startDate]);

  // Cash wash SSOT: period rollup (resolvePeriodTollCashWash). Prefer over dual toll-charges API.
  const cashWash = useMemo(() => {
    if (!weekPeriod) return 0;
    return Number(resolvePeriodTollCashWash(weekPeriod) || 0);
  }, [weekPeriod]);

  /** Dates named in the "How this is worked out" pop-ups. */
  const datesLabel =
    walletRange?.startDate && walletRange?.endDate
      ? `${plainYmd(walletRange.startDate)} – ${plainYmd(walletRange.endDate)}`
      : null;

  const tollsBreakdown = useMemo(() => {
    if (weekPeriod) {
      const tagSpent = Number(weekPeriod.tollTagSpend) || 0;
      const tagCredited = Number(weekPeriod.tollReimbursed) || 0;
      const cashSpent = Number(weekPeriod.tollCashSpend) || 0;
      const support = Number(resolvedFinancials.disputeRefunds) || 0;
      const rows: Array<{ label: string; value: string; color: string }> = [
        { label: 'Tag spent', value: fmtMoney(tagSpent), color: '#64748b' },
        { label: 'Tag credited', value: fmtMoney(tagCredited), color: '#10b981' },
        { label: 'Cash spent', value: fmtMoney(cashSpent), color: '#0ea5e9' },
        { label: 'Cash washed', value: fmtMoney(cashWash), color: '#38bdf8' },
      ];
      if (support > 0.005) {
        rows.push({ label: 'Uber/support', value: fmtMoney(support), color: '#3b82f6' });
      }
      return rows;
    }
    const dr = Number(resolvedFinancials.disputeRefunds) || 0;
    if (dr <= 0.005) return [];
    return [
      {
        label: 'Uber/support',
        value: formatJMD(dr, 2),
        color: getPlatformColor('Uber'),
      },
    ];
  }, [weekPeriod, cashWash, resolvedFinancials]);

  const fareGrossMinusNet = useMemo(() => {
    const gross = Number(resolvedFinancials.totalBaseFare) || 0;
    const net = Number(resolvedFinancials.periodEarnings) || 0;
    return gross - net;
  }, [resolvedFinancials.totalBaseFare, resolvedFinancials.periodEarnings]);

  /** Period earnings modal — Cash allocation section (same as before dedicated Cash card). */
  const cashByPlatformRows = useMemo(() => {
    const statsMap = (resolvedFinancials.platformStats || {}) as Record<string, { cashCollected?: number }>;
    return Object.entries(statsMap)
      .filter(([, stats]) => (stats?.cashCollected || 0) > 0)
      .sort((a, b) => (b[1].cashCollected || 0) - (a[1].cashCollected || 0));
  }, [resolvedFinancials.platformStats]);

  /** Period earnings modal — what each platform earned, with its share (Stitch: the open Fare row). */
  const earnedByPlatformRows = useMemo(() => {
    const statsMap = (resolvedFinancials.platformStats || {}) as Record<string, { earnings?: number }>;
    const rows = Object.entries(statsMap).filter(([, st]) => (Number(st?.earnings) || 0) > 0);
    const total = rows.reduce((acc, [, st]) => acc + (Number(st?.earnings) || 0), 0);
    return rows
      .sort((a, b) => (Number(b[1].earnings) || 0) - (Number(a[1].earnings) || 0))
      .map(([label, st]) => {
        const v = Number(st?.earnings) || 0;
        return [total > 0 ? `${label} · ${((v / total) * 100).toFixed(1)}%` : label, v] as [string, number];
      });
  }, [resolvedFinancials.platformStats]);

  /** Admin-focused cash metrics (period ledger). */
  const cashAdminDetail = useMemo(() => {
    const cashTotal = Number(resolvedFinancials.cashCollected) || 0;
    const netFare = Number(resolvedFinancials.periodEarnings) || 0;
    const tips = Number(resolvedFinancials.totalTips) || 0;
    const accruedTripRevenue = netFare + tips;
    const cashVsAccruedPct =
      accruedTripRevenue > 0.0001 ? (cashTotal / accruedTripRevenue) * 100 : null;

    const platformRows = Object.entries(resolvedFinancials.platformStats || {})
      .map(([label, stats]: [string, any]) => {
        const c = Number(stats?.cashCollected) || 0;
        const e = Number(stats?.earnings) || 0;
        const trips = Number(stats?.trips ?? stats?.completed) || 0;
        const mixPct = e > 0.0001 ? (c / e) * 100 : c > 0 ? null : 0;
        return { label, cash: c, earnings: e, trips, mixPct };
      })
      .filter((r) => r.cash > 0.0001 || r.earnings > 0.0001)
      .sort((a, b) => b.cash - a.cash);

    return { cashTotal, accruedTripRevenue, cashVsAccruedPct, platformRows };
  }, [resolvedFinancials]);
  /** Cash collected pop-up: each platform's share of all the cash (Stitch "Share" column). */
  const cashPlatformTotal = cashAdminDetail.platformRows.reduce((acc, row) => acc + (Number(row.cash) || 0), 0);

  const platformFeesLedgerRows = useMemo(() => {
    const fees = (resolvedFinancials.platformFeesByPlatform || {}) as Record<string, number>;
    return Object.entries(fees)
      .filter(([, v]) => (v || 0) > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [resolvedFinancials.platformFeesByPlatform]);

  const fareGapByPlatformRows = useMemo(() => {
    const gaps = (resolvedFinancials.fareGrossMinusNetByPlatform || {}) as Record<string, number>;
    return Object.entries(gaps)
      .filter(([, v]) => (v || 0) > 0.005)
      .sort((a, b) => b[1] - a[1]);
  }, [resolvedFinancials.fareGrossMinusNetByPlatform]);

  /** Same rule as GET /ledger/driver-indrive-wallet `periodFees` (ledger platform_fee or fare gross−net for InDrive). */
  const inDriveFeesFromLedgerOverlay = useMemo(() => {
    const pf = resolvedFinancials.platformFeesByPlatform || {};
    const fg = resolvedFinancials.fareGrossMinusNetByPlatform || {};
    const ledgerFee = Number(pf.InDrive ?? 0) || 0;
    const gap = Number(fg.InDrive ?? 0) || 0;
    return ledgerFee > 0 ? ledgerFee : gap;
  }, [resolvedFinancials.platformFeesByPlatform, resolvedFinancials.fareGrossMinusNetByPlatform]);

  // Show financial values from ledger, or trip-log fallback when canonical ledger is empty (prod backfill gap).
  const showFinancialValues =
    resolvedFinancials?.source === "ledger" ||
    (resolvedFinancials?.source === "trips" && resolvedFinancials?.tripFallback === true);

  const uberLedger = resolvedFinancials.uberLedgerReconciliation;

  const showUberFareBlock = useMemo(() => {
    if (uberPaymentCsvRollup) return true;
    if (resolvedFinancials?.source === 'ledger' && uberLedger) return true;
    const pp = resolvedFinancials?.uberLedgerReconciliation?.priorPeriodAdjustments;
    if (resolvedFinancials?.source === 'ledger' && pp != null && Math.abs(pp) > 0.0001) return true;
    const u = resolvedFinancials.platformStats?.Uber;
    if (!u) return false;
    return (
      (u.earnings || 0) > 0.0001 ||
      (u.completed || 0) > 0 ||
      (u.trips || 0) > 0 ||
      (u.cashCollected || 0) > 0.0001 ||
      (u.tolls || 0) > 0.0001
    );
  }, [
    uberPaymentCsvRollup,
    uberLedger,
    resolvedFinancials.source,
    resolvedFinancials.platformStats,
    resolvedFinancials.uberLedgerReconciliation?.priorPeriodAdjustments,
  ]);

  const nonUberFarePlatforms = useMemo(() => {
    const stats = resolvedFinancials.platformStats || {};
    const skip = new Set(['Uber', 'Dispute Recoveries']);
    const keys = Object.keys(stats).filter((k) => !skip.has(k));
    const prefer = ['InDrive', 'Roam'];
    const ordered: string[] = [];
    for (const p of prefer) if (keys.includes(p)) ordered.push(p);
    for (const k of [...keys].sort()) if (!ordered.includes(k)) ordered.push(k);
    return ordered.filter((platform) => {
      const s = stats[platform];
      return (
        (s?.earnings || 0) > 0.0001 ||
        (s.completed || 0) > 0 ||
        (s.trips || 0) > 0 ||
        (s.cashCollected || 0) > 0.0001 ||
        (s.tolls || 0) > 0.0001
      );
    });
  }, [resolvedFinancials.platformStats]);

  return (
    <>
      <Dialog
        open={periodEarningsOpen}
        onOpenChange={(open) => {
          setPeriodEarningsOpen(open);
          if (!open) {
            setPlatformFeesExpanded(false);
            setHowWorkedOutOpen(false);
            setShowPlatformDetail(false);
          }
        }}
      >
        <DialogContent
          className={`rfd rfd-dialog flex max-h-[90vh] w-full max-w-[760px] flex-col gap-0 overflow-y-auto sm:max-w-[760px] md:!p-8 ${SHEET_ON_PHONE} max-md:!pb-0`}
        >
          <DialogHeader className="pr-10 text-left">
            <DialogTitle className="!text-[22px] md:!text-[24px]">
              {isToday ? "Today's earnings — breakdown" : 'Period earnings — breakdown'}
            </DialogTitle>
            <DialogDescription className="text-left !text-[15px]">
              Where this period&apos;s money came from
              {(resolvedFinancials.tripCount || 0) > 0
                ? ` (${resolvedFinancials.tripCount} trip${resolvedFinancials.tripCount === 1 ? '' : 's'}).`
                : '.'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 space-y-5 text-[15px]">
            {!showFinancialValues ? (
              <p className="rounded-2xl bg-[var(--rfd-panel)] px-4 py-3 text-[var(--rfd-body)]">
                Some trips in these dates have no money recorded yet. Use Repair on the Overview page, then open this again.
              </p>
            ) : (
              <>
                <div
                  className="divide-y divide-[var(--rfd-line)] overflow-hidden rounded-[20px] border border-[var(--rfd-line)]"
                  data-testid="period-breakdown-summary"
                >
                  <SummaryRow title="Fare before platform cut" amount={resolvedFinancials.totalBaseFare || 0} />
                  <SummaryRow title="Platform cut" amount={fareGrossMinusNet} />
                  {(resolvedFinancials.platformFees || 0) > 0 && (
                    <SummaryRow
                      title="Platform fees"
                      amount={resolvedFinancials.platformFees}
                      open={platformFeesExpanded}
                      onOpenChange={setPlatformFeesExpanded}
                    >
                      {platformFeesLedgerRows.length > 0 && (
                        <div className="space-y-2.5">
                          <p className="text-[13px] font-semibold text-[var(--rfd-muted)]">Fees by platform</p>
                          {platformFeesLedgerRows.map(([label, amt]) => (
                            <DotLine key={label} label={label} value={amt as number} />
                          ))}
                        </div>
                      )}
                      {fareGapByPlatformRows.length > 0 && (
                        <div className="space-y-2.5">
                          <p className="text-[13px] font-semibold text-[var(--rfd-muted)]">Cut by platform</p>
                          {fareGapByPlatformRows.map(([label, amt]) => (
                            <DotLine key={`gap-${label}`} label={label} value={amt as number} />
                          ))}
                        </div>
                      )}
                      {platformFeesLedgerRows.length === 0 && fareGapByPlatformRows.length === 0 && (
                        <p className="text-[14px] text-[var(--rfd-muted)]">No split by platform for these dates.</p>
                      )}
                    </SummaryRow>
                  )}
                  <SummaryRow title="Tips" amount={resolvedFinancials.totalTips || 0} />
                  <SummaryRow title="Paid in cash" amount={resolvedFinancials.cashCollected || 0}>
                    {cashByPlatformRows.length > 0
                      ? cashByPlatformRows.map(([label, stats]: [string, any]) => (
                          <DotLine key={label} label={label} value={stats.cashCollected} />
                        ))
                      : undefined}
                  </SummaryRow>
                  <div className="flex min-h-16 items-center justify-between gap-4 bg-[var(--rfd-card)] px-5 md:pr-14">
                    <span className="text-[16px] font-bold text-[var(--rfd-ink)]">Total earned</span>
                    <span className="rfd-num text-[17px] font-bold text-[var(--rfd-ink)]">
                      {fmtMoney(resolvedFinancials.periodEarnings || 0)}
                    </span>
                  </div>
                  {earnedByPlatformRows.length > 1 ? (
                    <div className="space-y-2.5 bg-[var(--rfd-card)] px-5 pb-5 pt-1 md:pr-14">
                      <p className="text-[13px] font-semibold text-[var(--rfd-muted)]">Earned by platform</p>
                      {earnedByPlatformRows.map(([label, amt]) => (
                        <DotLine key={label} label={label} value={amt} />
                      ))}
                    </div>
                  ) : null}
                </div>

                {resolvedFinancials.cashSourceMismatch && (
                  <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[14px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    Uber's statement says {fmtMoney(resolvedFinancials.cashSourceMismatch.csv)} in cash, our trips say{' '}
                    {fmtMoney(resolvedFinancials.cashSourceMismatch.ledger)}. We use our trips.
                  </p>
                )}

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-secondary rfd-btn-sm whitespace-nowrap !px-3"
                    aria-expanded={howWorkedOutOpen}
                    onClick={() => setHowWorkedOutOpen((v) => !v)}
                  >
                    How is this worked out?
                  </button>
                  <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap text-[14px] font-medium text-[var(--rfd-body)]">
                    Show the detail
                    <Switch checked={showPlatformDetail} onCheckedChange={setShowPlatformDetail} />
                  </label>
                </div>

                {howWorkedOutOpen && (
                  <div className="space-y-2 rounded-2xl bg-[var(--rfd-panel)] px-4 py-3 text-[14px] leading-6 text-[var(--rfd-body)]">
                    <p>{periodEarningsSentence(resolvedFinancials)}</p>
                    <p>Financials → Earnings shows fare before the platform cut, so its numbers are higher.</p>
                  </div>
                )}

                {showPlatformDetail && (
                  <div className="space-y-6" data-testid="period-breakdown-detail">
                {showUberFareBlock &&
                  (() => {
                    const u = resolvedFinancials.platformStats?.Uber;
                    const ul = uberLedger;
                    const csv = uberPaymentCsvRollup;
                    const ledgerOk = resolvedFinancials.source === 'ledger' && !!ul;
                    const priorAdj = ledgerOk ? Number(ul!.priorPeriodAdjustments) || 0 : 0;
                    const stmtTotal = ledgerOk ? Number(ul!.statementTotalEarnings) : NaN;
                    const fareC = ul?.fareComponents ?? 0;
                    const promoC = ul?.promotions ?? 0;
                    const tipsRaw = ul?.tips ?? 0;
                    /**
                     * Statement total can match either:
                     * - fare + promotions + tips + prior (CSV-style separate lines), or
                     * - fare + tips + prior when `fareComponents` already embeds promotions (trip roll + statement promo),
                     *   in which case fare+promo+tips+prior double-counts promo and must not drive `periodTips` heuristics.
                     */
                    const sumSeparatePromoPrior = fareC + promoC + tipsRaw + priorAdj;
                    const sumFareEmbedsPromoPrior = fareC + tipsRaw + priorAdj;
                    const stmtTol = 0.05;
                    const matchesSeparatePromo =
                      Number.isFinite(stmtTotal) &&
                      Math.abs(sumSeparatePromoPrior - stmtTotal) < stmtTol;
                    const matchesFareEmbedsPromo =
                      Number.isFinite(stmtTotal) &&
                      Math.abs(sumFareEmbedsPromoPrior - stmtTotal) < stmtTol;
                    const matchesStmtAsSeparate = matchesSeparatePromo || matchesFareEmbedsPromo;
                    const promotionsDoubleCountedInFare =
                      matchesFareEmbedsPromo && !matchesSeparatePromo && promoC > 0.005;
                    /** Tips line may include prior-period tip; if statement total already reconciles, do not subtract. */
                    const periodTips =
                      ledgerOk &&
                      priorAdj > 0.005 &&
                      tipsRaw > priorAdj + 0.005 &&
                      !matchesStmtAsSeparate
                        ? Math.max(0, tipsRaw - priorAdj)
                        : tipsRaw;
                    const totalEarningsRow = ledgerOk
                      ? Number.isFinite(stmtTotal) && Math.abs(stmtTotal) > 0.005
                        ? stmtTotal
                        : (ul!.fareComponents ?? 0) +
                          (ul!.tips ?? 0) +
                          (ul!.promotions ?? 0) +
                          priorAdj
                      : csv?.totalEarnings ?? null;
                    const refundsMag = ledgerOk
                      ? ul.refundExpense
                      : Number(csv?.refundsAndExpenses) || 0;
                    const statementMismatch =
                      ledgerOk &&
                      csv != null &&
                      Math.abs(
                        ul.fareComponents + ul.tips + ul.promotions + priorAdj - csv.totalEarnings,
                      ) > 0.05;
                    const tollSupportAmt = Number(resolvedFinancials.disputeRefunds) || 0;
                    const tollsSub =
                      (u?.tolls || 0) > 0.005
                        ? u!.tolls
                        : Math.max(0, refundsMag - tollSupportAmt);
                    /** Matches Statement Summary / mapper: tolls + toll support, not `refundExpense` alone (toll_charge → platform tolls, not pUberRefund). */
                    const totalRefundsExpenses = tollsSub + tollSupportAmt;
                    const periodTotalEarnings = ledgerOk
                      ? promotionsDoubleCountedInFare
                        ? fareC + periodTips
                        : fareC + promoC + periodTips
                      : 0;
                    const uberGrandTotal = ledgerOk
                      ? periodTotalEarnings - totalRefundsExpenses + priorAdj
                      : 0;
                    const payoutCash =
                      (u?.cashCollected || 0) > 0.005
                        ? u!.cashCollected
                        : Number(csv?.cashCollected) || 0;
                    const bankMag = Math.abs(Number(resolvedFinancials.bankTransferred) || 0);
                    const showPayoutBank = ledgerOk && bankMag > 0.005;

                    return (
                      <section className="space-y-3">
                        <PlatformHeading platform="Uber" />
                        <div className="divide-y divide-[var(--rfd-line)] overflow-hidden rounded-[20px] border border-[var(--rfd-line)] bg-[var(--rfd-panel)]">
                          {totalEarningsRow != null && (
                            <div className="px-5 py-4">
                              <BreakdownMoneyRow label="Total earnings" value={totalEarningsRow} bold />
                            </div>
                          )}

                          {ledgerOk ? (
                            <>
                              <PeriodBreakdownCollapsible
                                title="Earned this period"
                                headerAmount={periodTotalEarnings}
                              >
                                <PeriodBreakdownSubLine
                                  label="Fare"
                                  value={ul.fareComponents}
                                />
                                <PeriodBreakdownSubLine
                                  label="Promotions"
                                  value={ul.promotions}
                                  valueClassName="text-indigo-700 dark:text-indigo-400"
                                />
                                <PeriodBreakdownSubLine
                                  label="Tips"
                                  value={periodTips}
                                  valueClassName="text-emerald-700 dark:text-emerald-400"
                                />
                              </PeriodBreakdownCollapsible>

                              <PeriodBreakdownCollapsible
                                title="Tolls and refunds"
                                headerAmount={totalRefundsExpenses}
                              >
                                <PeriodBreakdownSubLine label="Tolls" value={tollsSub} />
                                <PeriodBreakdownSubLine
                                  label="Toll support from Uber"
                                  value={tollSupportAmt}
                                />
                              </PeriodBreakdownCollapsible>

                              <PeriodBreakdownCollapsible
                                title="Adjustments from earlier weeks"
                                headerAmount={priorAdj}
                              >
                                <PeriodBreakdownSubLine
                                  label="From earlier weeks"
                                  value={priorAdj}
                                  valueClassName="text-violet-700 dark:text-violet-400"
                                />
                              </PeriodBreakdownCollapsible>

                              <PeriodBreakdownCollapsible title="How it was paid" hideHeaderAmount>
                                <PeriodBreakdownSubLine label="Paid in cash" value={payoutCash} />
                                {showPayoutBank ? (
                                  <PeriodBreakdownSubLine label="Sent to bank" value={bankMag} />
                                ) : (
                                  <li className="flex justify-between gap-4">
                                    <span>Sent to bank</span>
                                    <span className="rfd-num font-medium text-[var(--rfd-muted)]">—</span>
                                  </li>
                                )}
                              </PeriodBreakdownCollapsible>

                              <div className="flex min-h-14 items-center justify-between gap-4 bg-[var(--rfd-card)] px-5 font-bold text-[var(--rfd-ink)] md:pr-14">
                                <span>Total</span>
                                <span className="rfd-num">{fmtMoney(uberGrandTotal)}</span>
                              </div>

                              {(u?.earnings || 0) > 0.005 && (
                                <div className="bg-[var(--rfd-card)] px-5 py-4">
                                  <BreakdownMoneyRow
                                    label="Trip earnings (after Uber's cut, tips included)"
                                    value={u.earnings}
                                    bold
                                  />
                                </div>
                              )}
                            </>
                          ) : csv ? (
                            <div className="space-y-3 px-5 py-4">
                              <BreakdownMoneyRow label="Total earnings (Uber statement)" value={csv.totalEarnings} />
                              <DeductionRow label="Refunds & expenses" magnitude={refundsMag} />
                              {(csv.cashCollected || 0) > 0.005 && (
                                <BreakdownMoneyRow
                                  label="Paid in cash (Uber statement)"
                                  value={csv.cashCollected}
                                />
                              )}
                              <p className="text-[13px] text-[var(--rfd-muted)]">
                                These come from the Uber statement. Trip-by-trip detail shows once the trips are recorded.
                              </p>
                            </div>
                          ) : null}

                          {statementMismatch && (
                            <p className="bg-amber-50 px-5 py-3 text-[14px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                              Uber's statement says {fmtMoney(csv!.totalEarnings)}, but the trips add up to{' '}
                              {fmtMoney(ul!.fareComponents + ul!.tips + ul!.promotions + priorAdj)}. The statement may
                              cover different dates.
                            </p>
                          )}
                        </div>
                      </section>
                    );
                  })()}

                {nonUberFarePlatforms.map((platform) => {
                  const s = resolvedFinancials.platformStats[platform];
                  const fee = Number(resolvedFinancials.platformFeesByPlatform?.[platform]) || 0;
                  const gap = Number(resolvedFinancials.fareGrossMinusNetByPlatform?.[platform]) || 0;
                  return (
                    <section key={platform} className="space-y-3">
                      <PlatformHeading platform={platform} />
                      <div className="space-y-3 rounded-[20px] border border-[var(--rfd-line)] bg-[var(--rfd-panel)] px-5 py-4">
                        <BreakdownMoneyRow label="Trip earnings" value={s.earnings || 0} bold />
                        {gap > 0.005 && <BreakdownMoneyRow label="Platform's cut" value={gap} quiet />}
                        {fee > 0.005 && <BreakdownMoneyRow label="Platform fees" value={fee} quiet />}
                        {(s.tolls || 0) > 0.005 && (
                          <BreakdownMoneyRow label="Tolls and refunds" value={s.tolls} />
                        )}
                        {(s.cashCollected || 0) > 0.005 && (
                          <BreakdownMoneyRow label="Paid in cash" value={s.cashCollected} quiet />
                        )}
                        {platform === 'InDrive' && resolvedFinancials.source === 'ledger' && rangeReady && (
                          <div className="rounded-2xl border border-[var(--rfd-line)] bg-[var(--rfd-card)] p-4 text-[14px]">
                            <p className="font-semibold text-[var(--rfd-ink)]">Check InDrive fees</p>
                            {!feeAlignOpen ? (
                              <button
                                type="button"
                                className="rfd-btn rfd-btn-secondary rfd-btn-sm mt-3"
                                onClick={() => setFeeAlignOpen(true)}
                              >
                                Compare with the InDrive wallet
                              </button>
                            ) : walletLoading ? (
                              <p className="mt-2 text-[var(--rfd-muted)]">Loading InDrive wallet summary…</p>
                            ) : walletError ? (
                              <p className="mt-2 text-rose-700">{walletError}</p>
                            ) : walletData ? (
                              <div className="mt-2 space-y-2">
                                <BreakdownMoneyRow label="InDrive wallet says" value={walletData.periodFees} />
                                <BreakdownMoneyRow label="Our trips say" value={inDriveFeesFromLedgerOverlay} />
                                {!platformFilterAllPlatforms && (
                                  <p className="text-[13px] leading-5 text-[var(--rfd-muted)]">
                                    You picked one platform, so the totals above may leave InDrive out. This check still uses every InDrive trip in these dates.
                                  </p>
                                )}
                                {platformFilterAllPlatforms &&
                                  Math.abs(walletData.periodFees - inDriveFeesFromLedgerOverlay) <= 0.02 && (
                                    <p className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400">They match.</p>
                                  )}
                                {platformFilterAllPlatforms &&
                                  Math.abs(walletData.periodFees - inDriveFeesFromLedgerOverlay) > 0.02 && (
                                    <p className="text-[13px] leading-5 text-amber-700 dark:text-amber-400">
                                      They differ: the wallet counts fees on cash trips plus fees paid from the bonus; our number is InDrive's cut on every trip.
                                    </p>
                                  )}
                              </div>
                            ) : (
                              <p className="mt-2 text-[var(--rfd-muted)]">
                                See Business Finance → InDrive Wallet for fee detail.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 max-md:pb-[calc(12px+var(--phone-b))] mt-6 flex justify-end border-t border-[var(--rfd-line)] pt-5">
            <DialogClose asChild>
              <button type="button" className="rfd-btn rfd-btn-secondary max-sm:w-full">
                Close
              </button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={cashCollectedOpen} onOpenChange={setCashCollectedOpen}>
        <DialogContent
          className={`rfd rfd-dialog flex max-h-[90vh] w-full max-w-[760px] flex-col gap-0 overflow-y-auto sm:max-w-[760px] md:!p-8 ${SHEET_ON_PHONE} max-md:!pb-0`}
        >
          <DialogHeader className="pr-10 text-left">
            <DialogTitle className="!text-[22px] md:!text-[24px]">Cash collected — detail</DialogTitle>
            <DialogDescription className="text-left !text-[15px]">
              Cash the passengers paid for completed trips
              {walletRange?.startDate && walletRange?.endDate
                ? `, ${plainYmd(walletRange.startDate)} – ${plainYmd(walletRange.endDate)}.`
                : ' in this period.'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 space-y-6 text-[15px]">
            {!showFinancialValues ? (
              <p className="rounded-2xl bg-[var(--rfd-panel)] px-4 py-3 text-[var(--rfd-body)]">
                Some trips in these dates have no money recorded yet. Use Repair on the Overview page, then open this again.
              </p>
            ) : (
              <>
                <section
                  className="divide-y divide-[var(--rfd-line)] rounded-[20px] bg-[var(--rfd-panel)] px-5"
                  aria-label="These dates"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <span className="text-[var(--rfd-body)]">Total cash collected</span>
                    <span className="rfd-num text-[24px] font-extrabold text-[var(--rfd-ink)] md:text-[26px]">
                      {fmtMoney(cashAdminDetail.cashTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 py-4">
                    <span className="text-[var(--rfd-body)]">Fare plus tips</span>
                    <span className="rfd-num font-semibold text-[var(--rfd-ink)]">
                      {fmtMoney(cashAdminDetail.accruedTripRevenue)}
                    </span>
                  </div>
                  {cashAdminDetail.cashVsAccruedPct != null && (
                    <div className="flex justify-between gap-4 py-4">
                      <span className="text-[var(--rfd-body)]">Cash as a share of fare plus tips</span>
                      <span className="rfd-num font-semibold text-[var(--rfd-ink)]">
                        {cashAdminDetail.cashVsAccruedPct.toFixed(1)}%
                      </span>
                    </div>
                  )}
                </section>

                <section className="space-y-3">
                  <h3 className="text-[17px] font-bold text-[var(--rfd-ink)] [font-family:var(--rfd-heading)]">By platform</h3>
                  <div className="overflow-x-auto rounded-[20px] border border-[var(--rfd-line)]">
                    <table className="w-full text-[14px] md:min-w-[420px] md:text-[15px]">
                      <thead>
                        <tr className="bg-[var(--rfd-panel)] text-[13px] font-semibold text-[var(--rfd-muted)]">
                          <th scope="col" className="px-2.5 py-3 first:pl-4 last:pr-4 md:px-4 text-left font-semibold">Platform</th>
                          <th scope="col" className="px-2.5 py-3 first:pl-4 last:pr-4 md:px-4 text-right font-semibold">Cash</th>
                          <th scope="col" className="px-2.5 py-3 first:pl-4 last:pr-4 md:px-4 text-right font-semibold">Share</th>
                          <th scope="col" className="px-2.5 py-3 first:pl-4 last:pr-4 md:px-4 text-right font-semibold">Trips</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rfd-line)]">
                        {cashAdminDetail.platformRows.map((row) => (
                          <tr key={row.label}>
                            <td className="px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4">
                              <span className="flex min-w-0 items-center gap-2 text-[var(--rfd-ink)]">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: getPlatformColor(row.label) }}
                                  aria-hidden="true"
                                />
                                {row.label}
                              </span>
                            </td>
                            <td className="rfd-num px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4 text-right text-[var(--rfd-ink)]">{fmtMoney(row.cash)}</td>
                            <td className="rfd-num px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4 text-right text-[var(--rfd-body)]">
                              {cashPlatformTotal > 0 ? `${((row.cash / cashPlatformTotal) * 100).toFixed(1)}%` : '—'}
                            </td>
                            <td className="rfd-num px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4 text-right text-[var(--rfd-body)]">{row.trips}</td>
                          </tr>
                        ))}
                      </tbody>
                      {cashAdminDetail.platformRows.length > 1 ? (
                        <tfoot>
                          <tr className="border-t border-[var(--rfd-line)] bg-[var(--rfd-panel)] font-bold text-[var(--rfd-ink)]">
                            <td className="px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4">Total</td>
                            <td className="rfd-num px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4 text-right">{fmtMoney(cashPlatformTotal)}</td>
                            <td className="rfd-num px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4 text-right">100.0%</td>
                            <td className="rfd-num px-2.5 py-3.5 first:pl-4 last:pr-4 md:px-4 md:py-4 text-right">
                              {cashAdminDetail.platformRows.reduce((acc, row) => acc + (Number(row.trips) || 0), 0)}
                            </td>
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                </section>
              </>
            )}
            <p className="text-[14px] text-[var(--rfd-body)]">
              For payouts, bank transfers and InDrive wallet top-ups, open Cash Wallet.
            </p>
          </div>

          <div className="max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 max-md:pb-[calc(12px+var(--phone-b))] mt-6 flex justify-end">
            <DialogClose asChild>
              <button type="button" className="rfd-btn rfd-btn-secondary max-sm:w-full">
                Close
              </button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      {/* Stitch tablet: earnings full width, cash + km side by side, time and tolls full width; 12-col only from xl. */}
      {phone ? (
        <div className="rfd">
        <PhoneHelp>
          <p>Period earnings is the fare from completed trips in the dates you picked; the saved pay week on Financials can differ. Cash collected is passenger cash on the saved pay week, the same number as Settlement.</p>
        </PhoneHelp>
        <PhoneRowList label="This period">
          <PhoneRow
            title={isToday ? "Today's earnings" : 'Period earnings'}
            sub={resolvedFinancials.dataIncomplete === true ? periodEarningsSentence(resolvedFinancials) : undefined}
            value={earningsBusy ? '…' : showFinancialValues ? formatJMD(resolvedFinancials.periodEarnings, 2) : '—'}
            chip={(() => {
              const trend = showFinancialValues && !earningsBusy ? trendLabel(resolvedFinancials.trendPercent, resolvedFinancials.trendUp) : undefined;
              return trend ? <span className={cn('rfd-chip', resolvedFinancials.trendUp ? 'rfd-chip-info' : 'rfd-chip-bad')}>{trend.replace(' vs the period before', '')}</span> : null;
            })()}
            label={`Open breakdown of ${isToday ? "today's" : 'period'} earnings`}
            onClick={() => setPeriodEarningsOpen(true)}
          />
          <PhoneRow
            title="Cash collected"
            value={earningsBusy ? '…' : showFinancialValues ? formatJMD(resolvedFinancials.cashCollected, 2) : '—'}
            label="Open cash detail"
            onClick={() => setCashCollectedOpen(true)}
          />
          <PhoneSheetRow title="Km driven" value={tripsBusy ? '…' : `${metrics.totalDistance.toFixed(1)} km`} sheetTitle="Distance by platform">
            {distance}
          </PhoneSheetRow>
          <PhoneSheetRow title="Hours online" value={tripsBusy ? '…' : `${metrics.tripRatio.totalOnline.toFixed(2)} h`} sheetTitle="Hours online">
            <PhoneFacts items={TIME_SEGMENTS.map((s) => ({ label: s.label, note: s.help, value: `${metrics.tripRatio[s.key].toFixed(2)} h` }))} />
          </PhoneSheetRow>
          <PhoneSheetRow
            title="Tolls"
            sub={weekPeriod ? 'Charged to the driver' : 'Refunds the driver may owe back'}
            value={tollsBusy ? '…' : showFinancialValues ? (weekPeriod ? fmtMoney(Number(weekPeriod.tollChargedToDriver) || 0) : formatJMD(resolvedFinancials.disputeRefunds || 0, 2)) : '—'}
            sheetTitle="Tolls"
          >
            <PhoneFacts items={showFinancialValues ? tollsBreakdown.map((t) => ({ label: t.label, value: t.value })) : []} />
            <p className="mt-3 text-[14px] leading-5 text-[#64748b]">
              Tag spend against what Uber credited, cash plaza tolls and washes, and personal tolls billed to the driver. Uber and support refunds are only a cash risk here.
            </p>
          </PhoneSheetRow>
        </PhoneRowList>
        </div>
      ) : (
      <div className="rfd grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 xl:grid-cols-12">
        {/* Card 1: Period Earnings — date-range trip/overview roll-up (≠ week Ledger Gross) */}
        <OverviewCard
          className="md:col-span-2 xl:col-span-7"
          title={isToday ? "Today's earnings" : 'Period earnings'}
          tooltip="Fare from completed trips in the dates you picked. The saved pay week on Financials can differ."
          sourceLine={`${periodEarningsSentence(resolvedFinancials)}${datesLabel ? ` Dates: ${datesLabel}.` : ''}`}
          value={showFinancialValues ? formatJMD(resolvedFinancials.periodEarnings, 2) : '—'}
          trend={showFinancialValues ? trendLabel(resolvedFinancials.trendPercent, resolvedFinancials.trendUp) : undefined}
          trendUp={resolvedFinancials.trendUp}
          sentence={periodEarningsSentence(resolvedFinancials)}
          warn={resolvedFinancials.dataIncomplete === true}
          loading={earningsBusy}
          onOpen={() => setPeriodEarningsOpen(true)}
          openLabel="Open breakdown"
        />

        {/* Card 2: Cash Collected — dedicated admin cash detail (per-platform split lives in the pop-up). */}
        <OverviewCard
          className="xl:col-span-5"
          title="Cash collected"
          tooltip="Passenger cash on the saved pay week — the same number as Settlements."
          sourceLine={datesLabel ? `Cash passengers paid on completed trips, ${datesLabel}.` : undefined}
          value={showFinancialValues ? formatJMD(resolvedFinancials.cashCollected, 2) : '—'}
          sentence="Cash the passengers paid on these trips."
          loading={earningsBusy}
          onOpen={() => setCashCollectedOpen(true)}
          openLabel="Open cash detail"
        />

        {/* Card 3: Km Driven (operational — the per-platform split is in Distance by platform). */}
        <OverviewCard
          className="xl:col-span-4"
          title="Km driven"
          value={`${metrics.totalDistance.toFixed(1)} km`}
          sentence="Distance on this driver's trips."
          loading={tripsBusy}
        />

        {/* Card 4: Time Metrics Donut */}
        <section className="rfd-card flex flex-col p-5 md:col-span-2 md:p-8 xl:col-span-4" aria-label="Time metrics">
          <h3 className="text-[15px] font-semibold text-[var(--rfd-ink)] md:text-[17px] md:font-bold md:[font-family:var(--rfd-heading)]">
            Time metrics
          </h3>
          <div className="mt-4 flex flex-1 flex-col items-center gap-5 md:flex-row md:items-center">
            <div
              className="relative h-[140px] w-[140px] shrink-0"
              role="img"
              aria-label={`Time metrics: ${metrics.tripRatio.totalOnline.toFixed(2)} hours online. Waiting ${metrics.tripRatio.available.toFixed(2)}h, to pickup ${metrics.tripRatio.toTrip.toFixed(2)}h, on trip ${metrics.tripRatio.onTrip.toFixed(2)}h, unavailable ${metrics.tripRatio.unavailable.toFixed(2)}h.`}
            >
              {tripsBusy ? (
                <div className="absolute inset-0 z-10 flex items-center justify-center rounded-full bg-white/60 dark:bg-slate-900/60">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                </div>
              ) : null}
              <ResponsiveContainer width="100%" height="100%">
                <RawPieChart>
                  <Pie
                    key="pie-time"
                    data={TIME_SEGMENTS.map((s) => ({ name: s.label, value: metrics.tripRatio[s.key], fill: s.color }))}
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={68}
                    paddingAngle={0}
                    dataKey="value"
                    startAngle={90}
                    endAngle={-270}
                    stroke="none"
                  />
                  <Tooltip
                    key="tt-time"
                    formatter={(value) => {
                      const n = typeof value === 'number' ? value : Number(value) || 0;
                      return [n.toFixed(2) + ' hrs', 'Duration'];
                    }}
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 24px -8px rgb(79 70 229 / 0.35)' }}
                    itemStyle={{ color: '#475569' }}
                  />
                </RawPieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
                <div className="rfd-num text-[22px] font-extrabold text-[var(--rfd-ink)]">
                  {metrics.tripRatio.totalOnline.toFixed(2)}
                </div>
                <div className="text-[12px] font-medium text-[var(--rfd-muted)]">Hours online</div>
              </div>
            </div>
            <TooltipProvider>
              <ul className="w-full min-w-0 flex-1 space-y-1 lg:w-auto">
                {TIME_SEGMENTS.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-3 text-[15px]">
                    <UiTooltip>
                      <TooltipTrigger asChild>
                        <button type="button" className="flex min-h-9 min-w-0 items-center gap-2 text-left text-[var(--rfd-body)]">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
                          <span className="truncate">{s.label}</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="max-w-xs">{s.help}</p>
                      </TooltipContent>
                    </UiTooltip>
                    <span className="rfd-num shrink-0 font-bold text-[var(--rfd-ink)]">{metrics.tripRatio[s.key].toFixed(2)} h</span>
                  </li>
                ))}
              </ul>
            </TooltipProvider>
          </div>
          <p className="mt-6 hidden border-t border-[var(--rfd-line)] pt-4 text-[15px] leading-6 md:block">How the driver&apos;s online time was spent.</p>
        </section>

        {/* Card 5: pay-week toll snapshot (tag / cash / charged) + Uber/support cash-risk. */}
        <OverviewCard
          className="md:col-span-2 xl:col-span-4"
          title="Tolls"
          value={
            showFinancialValues
              ? weekPeriod
                ? fmtMoney(Number(weekPeriod.tollChargedToDriver) || 0)
                : formatJMD((resolvedFinancials.disputeRefunds || 0), 2)
              : '—'
          }
          sentence={
            weekPeriod
              ? 'Tolls charged to the driver this settlement week.'
              : 'Uber or support refunds the driver may owe back.'
          }
          tooltip="Tag spend against what Uber credited, cash plaza tolls and washes, and personal tolls billed to the driver. Uber/support refunds are only a cash risk here — plaza totals live on Business Finance."
          sourceLine={
            weekPeriod
              ? `The settlement week starting ${plainYmd(String(weekPeriod.periodAnchor))}.`
              : datesLabel
                ? `Uber or support refunds, ${datesLabel}.`
                : undefined
          }
          loading={tollsBusy}
          breakdown={showFinancialValues ? tollsBreakdown : []}
          quietRows
        />
      </div>
      )}
    </>
  );
}

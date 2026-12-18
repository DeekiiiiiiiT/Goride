import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown, X } from 'lucide-react';
import { api } from '../../services/api';
import { useDriverOperationalPeriods } from '../../hooks/useDriverOperationalPeriods';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import type { EarningsPlatformTab } from './EarningsSummaryCard';
import { earningsAmounts, platformName } from './EarningsSummaryCard';
import { buildEarningsOverlayModel, type OverlayDetailLine } from '../../utils/buildEarningsOverlayModel';
import type { StatementSummary } from '../../types/statementSummary';
import { DriverAvatar, StateError, btn, headingFont, jd, jdOut, periodLabel } from '../money/moneyLook';

function formatDistanceKm(km: number): string {
  return `${km.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 })} km`;
}

const PLATFORM_DOT: Record<string, string> = { Roam: 'bg-[#4f46e5]', Uber: 'bg-[#0b1026]', InDrive: 'bg-[#10b981]' };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driver: { id: string; name: string; avatarUrl?: string } | null;
  startDate: string;
  endDate: string;
  platformTab: EarningsPlatformTab;
  summaries?: StatementSummary[];
};

export function EarningsDriverOverlay({ open, onOpenChange, driver, startDate, endDate, platformTab, summaries: providedSummaries }: Props) {
  const phone = useIsMobile();
  const [earningsOpen, setEarningsOpen] = useState(true);
  const [refundsOpen, setRefundsOpen] = useState(false);
  const [adjustmentsOpen, setAdjustmentsOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);

  const statementQuery = useQuery({
    queryKey: ['statement-summary', 'driver-overlay', driver?.id, startDate, endDate],
    queryFn: () => api.getStatementSummary({ platform: 'all', startDate, endDate, driverId: driver!.id }),
    enabled: open && providedSummaries == null && Boolean(driver?.id && startDate && endDate),
    staleTime: 30_000,
  });

  const ops = useDriverOperationalPeriods(open && driver?.id ? driver.id : '', startDate, endDate);

  const model = useMemo(() => {
    const summaries = providedSummaries ?? ((statementQuery.data?.summaries ?? []) as StatementSummary[]);
    return buildEarningsOverlayModel(summaries, platformTab);
  }, [providedSummaries, statementQuery.data, platformTab]);

  const summary = model.summary;
  const a = earningsAmounts(summary);
  const loading = providedSummaries == null && statementQuery.isLoading;
  const failed = providedSummaries == null && statementQuery.isError;
  const name = driver?.name?.trim() || 'Unknown driver';
  const sub = `${periodLabel(startDate, endDate)} · ${platformName(platformTab)}`;
  const empty = !loading && !failed && !summary;

  const tripCount = ops.totals.tripCount > 0 ? ops.totals.tripCount : model.tripCount;
  const distanceKm = ops.totals.distanceKm;
  const hasDistance = distanceKm > 0.005;

  const v = (n: string) => (loading ? '—' : empty ? '—' : n);

  const body = failed ? (
    <StateError title="Couldn't load this driver's earnings" message="Check your connection and try again." onRetry={() => void statementQuery.refetch()} />
  ) : (
    <div className="space-y-3" aria-busy={loading || undefined}>
      {loading ? (
        <p role="status" className="text-[13px] text-[#64748b]">
          Loading earnings…
        </p>
      ) : null}
      {model.isAll && model.platformStrip.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {model.platformStrip.map((p) => (
            <span key={p.platform} className="inline-flex items-center gap-2 rounded-full bg-[#f5f6fe] px-3 py-1.5 text-[13px] dark:bg-slate-800">
              <span aria-hidden className={cn('h-2 w-2 rounded-full', PLATFORM_DOT[p.platform] ?? 'bg-[#64748b]')} />
              <span className="text-[#475569] dark:text-slate-300">{p.platform}</span>
              <span className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-50">{loading ? '—' : jd(p.totalEarnings)}</span>
            </span>
          ))}
        </div>
      ) : null}

      <Section label="Money in · Total earnings" value={v(jd(a.earnings))} open={earningsOpen} onToggle={() => setEarningsOpen((x) => !x)} tone="in">
        <DetailLines lines={model.earningsLines} splitLabel="By platform (part of the total above)" />
      </Section>
      <Section label="Money out · Refunds & expenses" value={v(jdOut(a.refunds))} open={refundsOpen} onToggle={() => setRefundsOpen((x) => !x)} tone="out">
        <DetailLines lines={model.refundsLines} splitLabel="By platform" />
      </Section>
      {model.adjustmentsExpandable ? (
        <Section label="Adjustments from previous periods" value={v(jd(a.adjustments, { sign: 'always' }))} open={adjustmentsOpen} onToggle={() => setAdjustmentsOpen((x) => !x)}>
          <DetailLines lines={model.adjustmentsLines} />
        </Section>
      ) : (
        <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-[20px] bg-[#f5f6fe] px-4 dark:bg-slate-800/60">
          <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Adjustments from previous periods</span>
          <span className="tabular-nums font-semibold text-[#0b1026] dark:text-slate-50">{v(jd(a.adjustments, { sign: 'always' }))}</span>
        </div>
      )}
      <Section label="Money out · Payout" value={v(jdOut(a.payout))} open={payoutOpen} onToggle={() => setPayoutOpen((x) => !x)} tone="out">
        <DetailLines lines={model.payoutLines} splitLabel="By platform" />
      </Section>

      <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-[20px] border-[1.5px] border-[#e2e8f0] px-4 dark:border-slate-700">
        <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
          Net earnings
        </span>
        <span className="text-[17px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont} data-testid="overlay-net">
          {loading ? '—' : jd(empty ? 0 : model.netEarnings)}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-6 px-1 pt-3">
        <div>
          <p className="text-[13px] text-[#64748b]">Trips</p>
          <p className="mt-1 text-[20px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {loading && ops.loading ? '—' : tripCount > 0 ? tripCount.toLocaleString('en-US') : '—'}
          </p>
        </div>
        <div>
          <p className="text-[13px] text-[#64748b]">Distance</p>
          <p className="mt-1 text-[20px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {hasDistance ? formatDistanceKm(distanceKm) : '—'}
          </p>
        </div>
      </div>
    </div>
  );

  const head = (
    <div className="flex items-center gap-3">
      <DriverAvatar id={driver?.id ?? name} name={name} avatarUrl={driver?.avatarUrl} size={phone ? 40 : 48} />
      <div className="min-w-0 flex-1">
        <SheetTitle className="truncate text-left text-[20px] font-extrabold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {name}
        </SheetTitle>
        <SheetDescription className="text-left text-[13px] text-[#64748b] dark:text-slate-400">{sub}</SheetDescription>
      </div>
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={phone ? 'bottom' : 'right'}
        hideCloseButton
        data-testid="driver-earnings-overlay"
        className={cn(
          'flex flex-col gap-0 overflow-hidden border-0 bg-white p-0 dark:bg-slate-900',
          phone ? '!h-[100dvh] !max-h-[100dvh] rounded-none' : 'w-full sm:!max-w-[520px] rounded-l-[28px]',
        )}
      >
        <div className={cn('shrink-0 px-5 md:px-7', phone ? 'pt-[max(16px,env(safe-area-inset-top,0px))]' : 'pt-6')}>
          <div className="flex items-center justify-between gap-3">
            {phone ? (
              <button type="button" onClick={() => onOpenChange(false)} aria-label="Back to Earnings" className="inline-flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] text-[#0b1026] dark:border-slate-600 dark:text-slate-100">
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Close driver earnings"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#f5f6fe] text-[#475569] hover:bg-[#eef0f6] dark:bg-slate-800 dark:text-slate-300"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <div className="mt-3 pb-4">{head}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 md:px-7">{body}</div>
        {phone ? (
          <div className="shrink-0 border-t border-[#eef0f6] bg-white px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom,0px))] dark:border-slate-800 dark:bg-slate-900">
            <button type="button" onClick={() => onOpenChange(false)} className={cn(btn.secondary, 'w-full')}>
              Close
            </button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** Detail lines; the platform split starts at the first "<Platform> …" line and gets its own small heading. */
function DetailLines({ lines, splitLabel }: { lines: OverlayDetailLine[]; splitLabel?: string }) {
  if (!lines.length) {
    return <p className="py-1 text-[13px] text-[#64748b]">No detail for this period.</p>;
  }
  const isSplit = (l: OverlayDetailLine) => /^(Roam|Uber|InDrive)\b/.test(l.label);
  const firstSplit = splitLabel ? lines.findIndex(isSplit) : -1;
  return (
    <div className="space-y-2">
      {lines.map((line, i) => (
        <div key={`${line.label}-${i}`}>
          {i === firstSplit && i > 0 ? (
            <p className="mb-2 mt-3 border-t border-[#e2e8f0] pt-3 text-[13px] font-semibold text-[#475569] dark:border-slate-700 dark:text-slate-400">{splitLabel}</p>
          ) : null}
          <div className={cn('flex justify-between gap-4 text-[14px]', line.muted ? 'italic text-[#64748b]' : 'text-[#334155] dark:text-slate-300')}>
            <span>{line.label}</span>
            <span className="shrink-0 tabular-nums">{jd(line.value)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Section({
  label,
  value,
  open,
  onToggle,
  children,
  tone,
}: {
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  tone?: 'in' | 'out';
}) {
  return (
    <div className="rounded-[20px] bg-[#f5f6fe] px-4 dark:bg-slate-800/60">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[56px] w-full items-center justify-between gap-3 text-left">
        <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{label}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              'font-bold tabular-nums',
              tone === 'in' ? 'text-[#047857] dark:text-emerald-300' : tone === 'out' ? 'text-[#be123c] dark:text-rose-300' : 'text-[#0b1026] dark:text-slate-50',
            )}
          >
            {value}
          </span>
          <ChevronDown className={cn('h-4 w-4 text-[#64748b] transition-transform', open && 'rotate-180')} aria-hidden />
        </span>
      </button>
      {open ? <div className="border-t border-[#e2e8f0] py-3 dark:border-slate-700">{children}</div> : null}
    </div>
  );
}

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  GitCompareArrows,
  Landmark,
  Loader2,
  Undo2,
} from 'lucide-react';
import { formatWeekTitle } from './recon/weekListFormat';
import { fmtTollMinor } from './recon/tolls-v2/tollV2Format';
import {
  metricAgeDays,
  metricAgeLabel,
  useTollV2Metrics,
  type TollV2MetricBucket,
} from './recon/tolls-v2/useTollV2Metrics';
import { useTollV2Weeks } from './recon/tolls-v2/useTollV2Weeks';
import { Skeleton } from '../ui/skeleton';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { btn, Chip, headingFont, IconCircle, SCard } from '../toll-tags/tollLook';
import { StateEmpty, StateError } from '../vehicles/maintenance-logging/maintLook';
import { PhoneAlert, PhoneHelp } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { PhoneRow } from '../settings/PhoneRow';
import { isTollReadAccessRefusal, TOLL_V2_NO_ACCESS_MESSAGE } from './recon/tolls-v2/tollV2ReadAccess';

/** Week Reconciliation opens a week only after its Sunday (Jamaica time). */
export function weekOpensAfter(weekKey: string, now: Date = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekKey)) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(now);
  const end = new Date(`${weekKey}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  const endKey = end.toISOString().slice(0, 10);
  if (today > endKey) return null;
  const label = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(end);
  return `Opens after Sun ${label}`;
}

function OpenWeekButton({
  weekKey,
  onNavigate,
  label,
  className,
}: {
  weekKey: string;
  onNavigate: TollHealthNavigate;
  label: string;
  className: string;
}) {
  const wait = weekOpensAfter(weekKey);
  if (wait) return <span className="text-[13px] text-[#64748b] dark:text-slate-400">{wait}</span>;
  return (
    <button
      type="button"
      className={className}
      onClick={() => onNavigate('week-reconciliation', { weekKey, step: 'tolls' })}
    >
      {label}
    </button>
  );
}

type TollHealthNavigate = (
  page: string,
  opts?: { weekKey?: string; step?: string; line?: 'rideshare' | 'rush_delivery' },
) => void;

type TileSpec = {
  key: string;
  label: string;
  icon: React.ReactNode;
  bucket?: TollV2MetricBucket;
  countOverride?: number;
  amountOverride?: number;
  showAmount?: boolean;
  openWeek?: string;
  footerHint?: string;
  /** The read behind this number failed: the number is unknown, not zero. */
  unknown?: boolean;
};

export function TollHealthPage({
  onNavigate,
}: {
  onNavigate?: TollHealthNavigate;
}) {
  // The new toll system is the only one, so Toll Health always reads it.
  const metricsQ = useTollV2Metrics(true);
  const weeksQ = useTollV2Weeks(true);

  const takeBackCount = weeksQ.data?.takeBacks?.length ?? 0;
  const openWeek = weeksQ.data?.openWeek ?? '';
  // A tile is unknown whenever the read behind it has not answered (still loading or failed). Never show 0 —
  // and never "All clear" — for a number we do not have.
  const metricsUnknown = metricsQ.isError || metricsQ.isPending;
  const weeksUnknown = weeksQ.isError || weeksQ.isPending;

  const tiles: TileSpec[] = useMemo(
    () => [
      {
        key: 'pending',
        label: 'Tolls waiting for a decision',
        icon: <GitCompareArrows className="h-5 w-5" aria-hidden />,
        bucket: metricsQ.data?.pendingCharges,
        showAmount: true,
        openWeek,
        unknown: metricsUnknown,
      },
      {
        key: 'receipts',
        label: 'Cash receipts to check',
        icon: <Camera className="h-5 w-5" aria-hidden />,
        bucket: metricsQ.data?.unverifiedReceipts,
        showAmount: true,
        openWeek,
        unknown: metricsUnknown,
      },
      {
        key: 'paybacks',
        label: 'Uber paybacks not matched yet',
        icon: <Banknote className="h-5 w-5" aria-hidden />,
        bucket: metricsQ.data?.unallocatedPaybacks,
        showAmount: true,
        openWeek,
        unknown: metricsUnknown,
        footerHint: 'Confirm their matches in the week',
      },
      {
        key: 'after-seal',
        label: 'Arrived after sealing',
        icon: <Clock className="h-5 w-5" aria-hidden />,
        bucket: metricsQ.data?.afterSeal,
        showAmount: false,
        openWeek,
        unknown: metricsUnknown,
      },
      {
        key: 'dupes',
        label: 'Possible duplicates',
        icon: <Copy className="h-5 w-5" aria-hidden />,
        countOverride: metricsQ.data?.reviewPairsOpen ?? 0,
        showAmount: false,
        openWeek,
        unknown: metricsUnknown,
      },
      {
        key: 'takebacks',
        label: 'Uber take-backs not recovered',
        icon: <Undo2 className="h-5 w-5" aria-hidden />,
        countOverride: takeBackCount,
        showAmount: false,
        openWeek,
        // How many take-backs there are is unknown while the weeks read is loading or has failed.
        unknown: weeksUnknown,
      },
    ],
    [metricsQ.data, openWeek, takeBackCount, metricsUnknown, weeksUnknown],
  );

  const nightly = weeksQ.data?.nightly;
  const failedCheck = nightly?.checks?.find((c) => c.ok === false);

  const loading = metricsQ.isLoading || weeksQ.isLoading;
  const errored = metricsQ.isError || weeksQ.isError;
  // A permission refusal is not a connection problem — say what actually happened.
  const noAccess = isTollReadAccessRefusal(metricsQ.error) || isTollReadAccessRefusal(weeksQ.error);

  const phone = useIsMobile();
  const nightlyFailed = Boolean(nightly && (nightly.ok === false || failedCheck));

  if (phone) {
    const canOpen = Boolean(openWeek && onNavigate && !weekOpensAfter(openWeek));
    const openTheWeek = (weekKey: string) => onNavigate?.('week-reconciliation', { weekKey, step: 'tolls' });
    const retry = () => {
      void metricsQ.refetch();
      void weeksQ.refetch();
    };
    const weeks = weeksQ.data?.weeks ?? [];
    return (
      <div className="pb-2" data-testid="toll-health-page">
        <PhoneHelp>What needs attention across your toll weeks</PhoneHelp>
        {nightlyFailed ? (
          <PhoneAlert
            id="toll-nightly"
            tone="danger"
            title="The nightly money check failed"
            body={failedCheck?.name ? phoneCheckWords(failedCheck.name) : undefined}
            actionLabel="Open the week"
            onAction={canOpen ? () => openTheWeek(openWeek) : undefined}
          />
        ) : null}
        {metricsQ.isError && !weeksQ.isError ? (
          <PhoneAlert id="toll-checks" tone="warning" title="Couldn't load the toll checks" body={noAccess ? TOLL_V2_NO_ACCESS_MESSAGE : undefined} actionLabel="Try again" onAction={noAccess ? undefined : retry} />
        ) : null}
        <PhoneStats
          label="Toll checks"
          items={tiles.slice(0, 3).map((t, i) => {
            const count = t.bucket?.count ?? 0;
            return {
              label: ['To decide', 'Receipts', 'Uber paybacks'][i],
              value: t.unknown ? '—' : String(count),
              tone: !t.unknown && count > 0 ? ('warn' as const) : undefined,
              testId: `toll-health-stat-${t.key}`,
            };
          })}
          moreTitle="All toll checks"
          more={
            <div className="space-y-2.5">
              {tiles.map((t) => <CheckRow key={t.key} spec={t} onOpen={canOpen ? () => openTheWeek(openWeek) : undefined} />)}
              <PhoneRow
                testId="toll-health-nightly"
                lead={<IconCircle tone={nightlyFailed ? 'rose' : 'emerald'} size={40}><Landmark className="h-5 w-5" /></IconCircle>}
                title="Nightly money check"
                sub={
                  weeksUnknown ? "Couldn't check"
                    : !nightly ? 'No nightly check has run yet'
                      : nightlyFailed ? (failedCheck?.name ? phoneCheckWords(failedCheck.name) : '1 check failed')
                        : `All checks passed${nightly.at ? ` last night at ${formatNightlyAt(nightly.at)}` : ''}`
                }
              />
            </div>
          }
        />
        <div data-testid="toll-health-weeks">
          {weeksQ.isError ? (
            <div data-testid="toll-health-error">
              <StateError title="Couldn't load weeks" message={noAccess ? TOLL_V2_NO_ACCESS_MESSAGE : 'Check your connection and try again.'} onRetry={noAccess ? undefined : retry} />
            </div>
          ) : weeksQ.isPending ? (
            <div role="status" aria-label="Loading weeks" className="space-y-2.5">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[76px] w-full rounded-[20px]" aria-hidden data-loading-row />)}
            </div>
          ) : weeks.length === 0 ? (
            <StateEmpty icon="toll" title="No toll weeks yet" />
          ) : (
            <ul className="space-y-2.5" aria-label="Toll weeks">
              {weeks.map((w) => {
                const wait = weekOpensAfter(w.weekKey);
                return (
                  <li key={w.weekKey}>
                    <PhoneRow
                      title={formatWeekTitle(w.weekKey)}
                      sub={`${w.tolls ?? 0} tolls · ${fmtTollMinor(w.spendMinor)}${wait ? ` · ${wait}` : ''}`}
                      value={w.sealed ? <Chip tone="neutral">Sealed</Chip> : <Chip tone={w.toDecide ? 'amber' : 'emerald'}>{`${w.toDecide ?? 0} to decide`}</Chip>}
                      note={(w.toDecideMinor ?? 0) > 0 ? fmtTollMinor(w.toDecideMinor) : undefined}
                      label={`Open ${formatWeekTitle(w.weekKey)}`}
                      onClick={onNavigate && !wait ? () => openTheWeek(w.weekKey) : undefined}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10" data-testid="toll-health-page">
          <nav className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-slate-300" aria-label="Breadcrumb">
            <span>Toll Management</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            <span className="font-semibold text-[#0b1026] dark:text-slate-100">Tolls</span>
          </nav>
          <header>
            <h1 className="text-[36px] font-extrabold leading-tight tracking-tight text-[#0b1026] dark:text-white" style={headingFont}>Toll health</h1>
            <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">What needs attention across your toll weeks</p>
          </header>

      {loading ? (
        <p className="flex items-center gap-2 text-[13px] font-medium text-[#4f46e5]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Refreshing numbers…
        </p>
      ) : null}

      {errored ? (
        <div
          className="flex items-start gap-3 rounded-2xl bg-[#ffe4e6] px-5 py-4 text-[15px] text-[#be123c] dark:bg-rose-950/40 dark:text-rose-200"
          role="alert"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <span data-testid="toll-health-error">{noAccess ? TOLL_V2_NO_ACCESS_MESSAGE : 'Check your connection and try again.'}</span>
        </div>
      ) : null}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-2 md:gap-6 lg:grid-cols-3" aria-label="Toll health tiles">
        {tiles.map((t) => (
          <HealthTile key={t.key} spec={t} openWeek={openWeek} onNavigate={onNavigate} />
        ))}
      </section>

      <section
        className="relative overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-7 dark:border-slate-800 dark:bg-slate-900"
        data-testid="toll-health-nightly"
      >
        <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1', nightlyFailed ? 'bg-[#e11d48]' : 'bg-[#0ea5e9]')} />
        <div className="flex items-start gap-4">
          <IconCircle tone={nightlyFailed ? 'rose' : 'sky'}>
            <Landmark className="h-5 w-5" />
          </IconCircle>
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-bold text-[#0b1026] md:text-[20px] dark:text-slate-50" style={headingFont}>Nightly money check</h2>
            {weeksQ.isError ? (
              <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">Couldn't check</p>
            ) : weeksQ.isPending ? (
              <Skeleton className="mt-2 h-4 w-56" aria-hidden data-loading-row />
            ) : !nightly ? (
              <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">No nightly check has run yet</p>
            ) : !nightlyFailed ? (
              <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">
                All checks passed
                {nightly.at ? ` last night at ${formatNightlyAt(nightly.at)}` : ''}
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[15px] font-semibold text-[#e11d48]">
                  {failedCheck?.name ? `1 check failed — ${plainCheckName(failedCheck.name)}` : '1 check failed'}
                </p>
                {openWeek && onNavigate ? (
                  <OpenWeekButton weekKey={openWeek} onNavigate={onNavigate} label="Open the week" className={btn.danger} />
                ) : null}
              </div>
            )}
          </div>
        </div>
      </section>

      <SCard>
        <div data-testid="toll-health-weeks">
          <h2 className="mb-4 text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Weeks</h2>
          <ul className="divide-y divide-[#e9ecf5] dark:divide-slate-800">
            {weeksQ.isError ? (
              <li className="py-3 text-[15px] text-[#475569] dark:text-slate-300">Couldn't load weeks</li>
            ) : weeksQ.isPending ? (
              [0, 1, 2].map((i) => (
                <li key={i} className="py-3">
                  <Skeleton className="h-14 w-full rounded-2xl" aria-hidden data-loading-row />
                </li>
              ))
            ) : (weeksQ.data?.weeks ?? []).length === 0 ? (
              <li className="py-3 text-[15px] text-[#475569] dark:text-slate-300">No toll weeks yet</li>
            ) : (
              (weeksQ.data?.weeks ?? []).map((w) => {
                const chip = w.sealed ? (
                  <Chip tone="neutral">Sealed</Chip>
                ) : (
                  <Chip tone="rose">{`${w.toDecide ?? 0} left to decide`}</Chip>
                );
                const summary = (
                  <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-300">
                    {w.tolls ?? 0} tolls · {fmtTollMinor(w.spendMinor)}
                    {(w.toDecideMinor ?? 0) > 0 ? <span> · Still to decide {fmtTollMinor(w.toDecideMinor)}</span> : null}
                  </p>
                );
                const open = onNavigate ? (
                  <OpenWeekButton weekKey={w.weekKey} onNavigate={onNavigate} label="Open" className={cn(btn.secondary, 'h-11 md:h-11')} />
                ) : null;
                return (
                  <li key={w.weekKey} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{formatWeekTitle(w.weekKey)}</p>
                      {summary}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {chip}
                      {open}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </SCard>

    </div>
  );
}

function HealthTile({
  spec,
  openWeek,
  onNavigate,
}: {
  spec: TileSpec;
  openWeek: string;
  onNavigate?: TollHealthNavigate;
}) {
  const count = spec.countOverride ?? spec.bucket?.count ?? 0;
  const amount = spec.amountOverride ?? spec.bucket?.amountMinor ?? 0;
  const days = metricAgeDays(spec.bucket?.oldestAt);
  const over14 = days != null && days > 14;
  const clear = count === 0;
  const unknown = spec.unknown === true;
  const edge = unknown ? '#cbd5e1' : clear ? '#059669' : '#fda4af';

  const badge = unknown ? null : over14 && count > 0 ? (
    <Chip tone="amber">Over 14 days</Chip>
  ) : clear ? (
    <Chip tone="emerald">All clear</Chip>
  ) : count > 0 ? (
    <AlertTriangle className="h-5 w-5 shrink-0 text-[#e11d48]" aria-label="Needs a look" />
  ) : null;

  const footer = unknown ? (
    <span>Couldn't check</span>
  ) : spec.footerHint ? (
    <span>{spec.footerHint}</span>
  ) : spec.bucket ? (
    <span>Oldest {metricAgeLabel(days)}</span>
  ) : (
    <span>{clear ? 'Nothing to check' : 'Needs a look'}</span>
  );

  const openBtn =
    !unknown && count > 0 && openWeek && onNavigate ? (
      <OpenWeekButton
        weekKey={openWeek}
        onNavigate={onNavigate}
        label="Open week"
        className={cn(btn.secondary, 'h-11 md:h-12')}
      />
    ) : null;

  return (
    <article
      className="relative flex h-full flex-col justify-between overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white p-7 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900"
      data-testid={`toll-health-tile-${spec.key}`}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: edge }} />
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <IconCircle tone="indigo" size={48}>{spec.icon}</IconCircle>
          <p className="text-[13px] font-medium text-[#0b1026] md:text-[15px] dark:text-slate-100">{spec.label}</p>
        </div>
        {badge}
      </div>
      <div className="my-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 md:my-4">
        <span className="text-[24px] font-extrabold tabular-nums text-[#0b1026] md:text-[36px] dark:text-slate-50" style={headingFont}>
          {unknown ? '—' : count}
        </span>
        {spec.showAmount !== false ? (
          <span className="text-[14px] font-semibold tabular-nums text-[#0b1026] md:text-[17px] dark:text-slate-100">
            {unknown ? '—' : fmtTollMinor(amount)}
          </span>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-[#e9ecf5] pt-4 text-[14px] text-[#475569] dark:border-slate-800 dark:text-slate-300">
        {footer}
        {openBtn}
      </div>
    </article>
  );
}

/** Phone: one check in the "All toll checks" sheet. */
function CheckRow({ spec, onOpen }: { spec: TileSpec; onOpen?: () => void }) {
  const count = spec.countOverride ?? spec.bucket?.count ?? 0;
  const days = metricAgeDays(spec.bucket?.oldestAt);
  const waiting = !spec.unknown && count > 0;
  const facts = [
    spec.showAmount !== false ? fmtTollMinor(spec.amountOverride ?? spec.bucket?.amountMinor ?? 0) : null,
    spec.bucket ? `Oldest ${metricAgeLabel(days)}` : null,
    spec.footerHint,
  ].filter(Boolean);
  return (
    <PhoneRow
      testId={`toll-health-tile-${spec.key}`}
      lead={
        <IconCircle tone={waiting ? 'amber' : spec.unknown ? 'indigo' : 'emerald'} size={40}>
          {waiting || spec.unknown ? spec.icon : <CheckCircle2 className="h-5 w-5" />}
        </IconCircle>
      }
      title={spec.label}
      chip={waiting && days != null && days > 14 ? <Chip tone="amber">Over 14 days</Chip> : null}
      sub={spec.unknown ? "Couldn't check" : waiting ? facts.join(' · ') || 'Needs a look' : 'All clear'}
      value={spec.unknown ? '—' : count}
      label={waiting ? `${spec.label}: ${count}. Open the week` : undefined}
      onClick={waiting ? onOpen : undefined}
    />
  );
}

/** Plain words for a failed check, since its own name is a code. */
function phoneCheckWords(name: string): string {
  const week = name.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  return week ? `${formatWeekTitle(week)}: the toll money doesn't add up` : "The toll money doesn't add up";
}

function formatNightlyAt(iso: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Jamaica',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(new Date(iso));
    const upper = parts
      .map((p) => (p.type === 'dayPeriod' ? p.value.toUpperCase() : p.value))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    return upper;
  } catch {
    return '—';
  }
}

function plainCheckName(name: string): string {
  return name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Banknote,
  Camera,
  ChevronRight,
  GitCompareArrows,
  History,
  Landmark,
  Loader2,
  Lock,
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
  if (wait) return <span className="text-xs text-[#47464c]">{wait}</span>;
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
        icon: <Lock className="h-5 w-5" aria-hidden />,
        bucket: metricsQ.data?.afterSeal,
        showAmount: false,
        openWeek,
        unknown: metricsUnknown,
      },
      {
        key: 'dupes',
        label: 'Possible duplicates',
        icon: <GitCompareArrows className="h-5 w-5" aria-hidden />,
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

  return (
    <div className="space-y-6 pb-8" data-testid="toll-health-page">
      <nav className="flex items-center gap-1 text-sm text-[#47464c]" aria-label="Breadcrumb">
        <span className="font-medium">Toll Management</span>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        <span className="font-semibold text-[#0b1c30]">Tolls</span>
      </nav>

      <header>
        <h1 className="text-2xl font-bold tracking-tight text-[#0b1c30]">Toll health</h1>
        <p className="mt-1 text-sm text-[#47464c]">What needs attention across your toll weeks</p>
      </header>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#47464c]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Refreshing numbers…
        </div>
      ) : null}

      {errored ? (
        <div
          className="rounded-xl border border-[#ba1a1a]/30 bg-[#ffdad6]/30 p-4 text-sm text-[#ba1a1a]"
          data-testid="toll-health-error"
        >
          {noAccess ? TOLL_V2_NO_ACCESS_MESSAGE : 'Check your connection and try again.'}
        </div>
      ) : null}

      <section className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3" aria-label="Toll health tiles">
        {tiles.map((t) => (
          <HealthTile key={t.key} spec={t} openWeek={openWeek} onNavigate={onNavigate} />
        ))}
      </section>

      <section
        className={`rounded-2xl border p-4 ${
          nightly && (nightly.ok === false || failedCheck)
            ? 'border-[#ba1a1a]/40 bg-[#ffdad6]/20'
            : 'border-[#e5eeff] bg-[#eff4ff]/50'
        }`}
        data-testid="toll-health-nightly"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-[#0b1c30]">
          <Landmark className={`h-4 w-4 ${nightly ? '' : 'text-[#78767d]'}`} aria-hidden />
          Nightly money check
        </p>
        {weeksQ.isError ? (
          <p className="mt-1 text-sm text-[#47464c]">Couldn't check</p>
        ) : weeksQ.isPending ? (
          <Skeleton className="mt-2 h-4 w-56" aria-hidden data-loading-row />
        ) : !nightly ? (
          <p className="mt-1 text-sm text-[#47464c]">No nightly check has run yet</p>
        ) : nightly.ok !== false && !failedCheck ? (
          <p className="mt-1 text-sm text-[#47464c]">
            All checks passed
            {nightly.at ? ` last night at ${formatNightlyAt(nightly.at)}` : ''}
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-[#ba1a1a]">
              {failedCheck?.name ? `1 check failed — ${plainCheckName(failedCheck.name)}` : '1 check failed'}
            </p>
            {openWeek && onNavigate ? (
              <OpenWeekButton
                weekKey={openWeek}
                onNavigate={onNavigate}
                label="Open the week"
                className="rounded-lg border border-[#ba1a1a]/40 px-3 py-1 text-sm font-medium text-[#ba1a1a]"
              />
            ) : null}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e5eeff] bg-white shadow-sm" data-testid="toll-health-weeks">
        <h2 className="border-b border-[#e5eeff] px-4 py-3 text-sm font-semibold text-[#0b1c30]">Weeks</h2>
        <ul className="divide-y divide-[#e5eeff]">
          {weeksQ.isError ? (
            <li className="px-4 py-3 text-sm text-[#47464c]">Couldn't load weeks</li>
          ) : (
            (weeksQ.data?.weeks ?? []).map((w) => (
            <li key={w.weekKey} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-[#0b1c30]">{formatWeekTitle(w.weekKey)}</p>
                <p className="text-xs text-[#47464c]">
                  {w.tolls ?? 0} tolls · {fmtTollMinor(w.spendMinor)}
                  {(w.toDecideMinor ?? 0) > 0 ? (
                    <span> · Still to decide {fmtTollMinor(w.toDecideMinor)}</span>
                  ) : null}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    w.sealed ? 'bg-[#eff4ff] text-[#47464c]' : 'bg-[#fffbeb] text-[#b45309]'
                  }`}
                >
                  {w.sealed ? 'Sealed' : `${w.toDecide ?? 0} left to decide`}
                </span>
                {onNavigate ? (
                  <OpenWeekButton
                    weekKey={w.weekKey}
                    onNavigate={onNavigate}
                    label="Open"
                    className="w-full rounded-lg border border-[#cbd5e1] px-3 py-1.5 text-sm font-medium sm:w-auto"
                  />
                ) : null}
              </div>
            </li>
            ))
          )}
        </ul>
      </section>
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

  return (
    <article
      className="flex h-full min-h-[168px] flex-col justify-between rounded-2xl border border-[#e5eeff] bg-white p-5 shadow-sm"
      data-testid={`toll-health-tile-${spec.key}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e5eeff] text-[#47464c]">
            {spec.icon}
          </div>
          <p className="text-xs font-medium text-[#47464c]">{spec.label}</p>
        </div>
        {unknown ? null : over14 && count > 0 ? (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
            Over 14 days
          </span>
        ) : clear ? (
          <span className="rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#069669]">All clear</span>
        ) : count > 0 ? (
          <AlertTriangle className="h-4 w-4 text-[#ba1a1a]" aria-hidden />
        ) : null}
      </div>
      <div className="my-2 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-bold tabular-nums text-[#0b1c30]">{unknown ? '—' : count}</span>
        {spec.showAmount !== false ? (
          <span className="text-sm font-semibold tabular-nums text-[#0b1c30]">
            {unknown ? '—' : fmtTollMinor(amount)}
          </span>
        ) : null}
      </div>
      <div className="flex items-center justify-between border-t border-[#e5eeff] pt-2 text-xs text-[#47464c]">
        {unknown ? (
          <span>Couldn't check</span>
        ) : spec.footerHint ? (
          <span>{spec.footerHint}</span>
        ) : (
          <span className="inline-flex items-center gap-1">
            <History className="h-3.5 w-3.5" aria-hidden />
            Oldest {metricAgeLabel(days)}
          </span>
        )}
        {!unknown && count > 0 && openWeek && onNavigate ? (
          <OpenWeekButton
            weekKey={openWeek}
            onNavigate={onNavigate}
            label="Open week"
            className="rounded-lg border border-[#cbd5e1] px-2 py-1 text-xs font-medium"
          />
        ) : null}
      </div>
    </article>
  );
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

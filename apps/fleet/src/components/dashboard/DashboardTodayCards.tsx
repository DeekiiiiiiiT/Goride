import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Car, Coins, Route, Users } from 'lucide-react';
import { cn } from '../ui/utils';

export type DashboardTodayNumbers = {
  activeDrivers: number;
  tripsToday: number;
  earningsToday: number;
  vehiclesAssigned: number;
  vehiclesTotal: number;
};

type Props = {
  numbers: DashboardTodayNumbers | null;
  /** Trip/earnings numbers still loading (first load only). */
  loading: boolean;
  /** Trip/earnings numbers failed: dashes + Try again, never zeros. */
  failed: boolean;
  onRetry: () => void;
  /** Vehicles still loading. */
  vehiclesLoading: boolean;
  /** Yesterday's numbers for the "vs yesterday" lines; null when unknown. */
  yesterday?: { activeDrivers: number; earnings: number } | null;
};

/**
 * Today is still running, so a drop against all of yesterday is not real yet.
 * Ahead of yesterday → "+12% vs yesterday"; otherwise just show yesterday's number, no arrow.
 */
function vsYesterday(
  today: number,
  before: number | undefined,
  show: (n: number) => string,
): { text: string; up: boolean; neutral?: boolean } | null {
  if (before == null || before <= 0) return null;
  const pct = Math.round(((today - before) / before) * 100);
  if (pct > 0) return { text: `+${pct}% vs yesterday`, up: true };
  return { text: `Yesterday: ${show(before)}`, up: false, neutral: true };
}

export function formatJmd(amount: number): string {
  return `J$${amount.toLocaleString('en-JM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const TONES = {
  emerald: { edge: 'before:bg-emerald-500', icon: 'bg-emerald-50 text-emerald-700' },
  sky: { edge: 'before:bg-sky-500', icon: 'bg-sky-50 text-sky-700' },
  amber: { edge: 'before:bg-amber-500', icon: 'bg-amber-50 text-amber-700' },
  indigo: { edge: 'before:bg-indigo-600', icon: 'bg-indigo-50 text-indigo-700' },
} as const;

function StatCard({
  tone,
  icon,
  label,
  value,
  helper,
  trend,
  loading,
  failed,
  onRetry,
  className,
}: {
  tone: keyof typeof TONES;
  icon: ReactNode;
  label: string;
  value: string;
  helper: string;
  trend?: { text: string; up: boolean; neutral?: boolean } | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-3xl bg-white p-5 shadow-[0_10px_30px_-18px_rgba(30,41,90,0.35)] ring-1 ring-[#e9ecf5] md:p-6',
        "before:absolute before:inset-x-0 before:top-0 before:h-1 before:content-['']",
        t.edge,
        className,
      )}
      aria-busy={loading || undefined}
    >
      <span className={cn('flex h-11 w-11 items-center justify-center rounded-full', t.icon)} aria-hidden>
        {icon}
      </span>
      {loading ? (
        <div aria-hidden className="mt-5 space-y-2">
          <div className="h-8 w-2/5 animate-pulse rounded-lg bg-slate-100" />
          <p className="text-[15px] font-semibold text-slate-900">{label}</p>
          <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
        </div>
      ) : (
        <>
          <p className="mt-4 text-[28px] font-extrabold leading-tight tracking-tight text-slate-900 tabular-nums md:text-[34px]">
            {failed ? '—' : value}
          </p>
          <p className="mt-1 text-[15px] font-semibold text-slate-900">{label}</p>
          {failed ? (
            <p className="mt-1 text-[13px] text-slate-500">
              Couldn't load —{' '}
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-[44px] items-center font-semibold text-indigo-700 hover:text-indigo-800"
              >
                Try again
              </button>
            </p>
          ) : trend ? (
            <p className={cn('mt-1 flex items-center gap-1 text-[13px] font-semibold', trend.up ? 'text-emerald-700' : 'text-slate-600')}>
              {trend.neutral ? null : trend.up ? <ArrowUp className="h-3.5 w-3.5" aria-hidden /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden />}
              {trend.text}
            </p>
          ) : (
            <p className="mt-1 text-[13px] text-slate-500 max-md:hidden">{helper}</p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Today numbers for the whole company (not filtered by the Rideshare/Delivery switch).
 * Desktop/tablet: 4 cards. Phone: one thin Today's earnings bar.
 */
export function DashboardTodayCards({ numbers, loading, failed, onRetry, vehiclesLoading, yesterday }: Props) {
  const n = numbers;
  const trips = n?.tripsToday ?? 0;
  const drivers = n?.activeDrivers ?? 0;
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
      <StatCard
        tone="emerald"
        icon={<Users className="h-5 w-5" />}
        label="Active drivers today"
        value={String(drivers)}
        helper={drivers > 0 ? 'Drove at least one trip today' : 'No trips yet today'}
        trend={drivers > 0 ? vsYesterday(drivers, yesterday?.activeDrivers, (n) => `${n} driver${n === 1 ? '' : 's'}`) : null}
        loading={loading}
        failed={failed}
        onRetry={onRetry}
        className="max-md:hidden"
      />
      <StatCard
        tone="sky"
        icon={<Car className="h-5 w-5" />}
        label="Vehicles online"
        value={n ? `${n.vehiclesAssigned} of ${n.vehiclesTotal}` : '0 of 0'}
        helper="Currently assigned"
        loading={vehiclesLoading}
        failed={false}
        onRetry={onRetry}
        className="max-md:hidden"
      />
      <StatCard
        tone="amber"
        icon={<Route className="h-5 w-5" />}
        label="Trips today"
        value={String(trips)}
        helper={trips > 0 ? 'Completed today' : 'Trips show once they are uploaded'}
        loading={loading}
        failed={failed}
        onRetry={onRetry}
        className="max-md:hidden"
      />
      <StatCard
        tone="indigo"
        icon={<Coins className="h-5 w-5" />}
        label="Today's earnings"
        value={formatJmd(n?.earningsToday ?? 0)}
        helper={trips > 0 ? `From ${trips} trip${trips === 1 ? '' : 's'}` : 'No trips yet today'}
        trend={trips > 0 ? vsYesterday(n?.earningsToday ?? 0, yesterday?.earnings, formatJmd) : null}
        loading={loading}
        failed={failed}
        onRetry={onRetry}
        className="max-md:hidden"
      />
      {/* Phone: one thin earnings bar */}
      <div
        className="col-span-2 flex min-h-[56px] items-center justify-between gap-3 rounded-2xl bg-white px-4 py-2 shadow-[0_10px_30px_-18px_rgba(30,41,90,0.35)] ring-1 ring-[#e9ecf5] md:hidden"
        aria-busy={loading || undefined}
      >
        <span className="text-[15px] font-semibold text-slate-600">Today's earnings</span>
        {loading ? (
          <span aria-hidden className="h-6 w-24 animate-pulse rounded-lg bg-slate-100" />
        ) : failed ? (
          <button type="button" onClick={onRetry} className="min-h-[44px] text-[14px] font-semibold text-indigo-700">
            Couldn't load — Try again
          </button>
        ) : (
          <span className="text-[20px] font-extrabold tracking-tight text-slate-900 tabular-nums">
            {formatJmd(n?.earningsToday ?? 0)}
          </span>
        )}
      </div>
    </div>
  );
}

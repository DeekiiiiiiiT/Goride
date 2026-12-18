import React, { useState } from 'react';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { CheckCircle, Loader2, Radio, RefreshCw, Star } from 'lucide-react';
import { cn } from '@roam/ui';
import { formatMoneyMinor } from '@roam/types/rides';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useIndependentEarnings } from '../../hooks/useIndependentEarnings';
import { useOnlineSessionDuration } from '../../hooks/useOnlineSessionDuration';
import { OnlineGaugeSlider } from '../rides/OnlineGaugeSlider';
import { DriverHomePeriodToggle, type HomePeriod } from './DriverHomeEarningsHero';
import { useSignalStatus } from '../../services/offline/signal';

function formatStatAmount(minor: number, currency: string): string {
  return formatMoneyMinor(minor, currency).replace(/^[A-Z]{3}\s+/i, '').trim();
}

type StatCardProps = {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  loading?: boolean;
};

function StatCard({ label, value, valueClassName, loading }: StatCardProps) {
  return (
    <div className="driver-home-premium-card flex-1 p-4">
      <p className="mb-1 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden />
      ) : (
        <p className={cn('text-xl font-bold tabular-nums text-slate-900 dark:text-white', valueClassName)}>
          {value}
        </p>
      )}
    </div>
  );
}

type Props = {
  tripFlowActive: boolean;
  /** Fleet-only: small manual "Start Trip" control rendered under the stats row. */
  startTripSlot?: React.ReactNode;
};

export function DriverHomeDashboard({ tripFlowActive, startTripSlot }: Props) {
  const [period, setPeriod] = useState<HomePeriod>('today');
  const { data, loading, error, refresh } = useIndependentEarnings(period);
  const { driverRecord } = useCurrentDriver();
  const { canGoOnlineForDispatch } = useDriver();
  const { online, goingOnline, toggleOnline, locationGoOnlineBlocked } = useRideDispatchContext();
  const onlineTime = useOnlineSessionDuration(online);
  // Plan 10.3: no raw errors. With no signal the Offline chip already says it — show nothing here.
  const signal = useSignalStatus();
  const showEarningsError = Boolean(error) && signal !== 'offline';
  const goOnlineBlocked = !canGoOnlineForDispatch || locationGoOnlineBlocked;
  // G3-05: going online or offline for rides is live dispatch: needs signal.
  const needsSignal = useNeedsSignal();

  const rating =
    typeof driverRecord?.rating === 'number'
      ? driverRecord.rating
      : typeof driverRecord?.ratingLast500 === 'number'
        ? driverRecord.ratingLast500
        : null;

  const earningsAmount =
    data != null
      ? formatStatAmount(data.total_minor ?? data.cash_minor + data.digital_minor, data.currency)
      : loading
        ? null
        : formatStatAmount(0, 'JMD');

  const tripCount = data?.trip_count ?? 0;
  const tripLabel = tripCount === 1 ? '1 Trip' : `${tripCount} Trips`;
  const earningsLabel = period === 'today' ? "Today's Earnings" : 'Work Week Earnings';

  if (tripFlowActive) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col px-6 pb-1 pt-2">
      <div className="shrink-0">
        <DriverHomePeriodToggle period={period} onPeriodChange={setPeriod} />
        <div className="flex w-full gap-3">
        <StatCard
          label={earningsLabel}
          value={earningsAmount ?? '—'}
          valueClassName="text-[#006d43] dark:text-[#59de9b]"
          loading={loading && !data}
        />
        <StatCard
          label="Online Time"
          value={online ? onlineTime : '0m'}
          loading={false}
        />
        </div>
        {startTripSlot ? <div className="mt-3 flex justify-end">{startTripSlot}</div> : null}
      </div>

      {showEarningsError ? (
        <div className="mt-3 flex shrink-0 items-center justify-center gap-2 text-center">
          <p className="text-xs text-red-500">Couldn't load your earnings.</p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#006d43] dark:text-[#59de9b]"
          >
            <RefreshCw className="h-3 w-3" aria-hidden />
            Retry
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 items-center justify-center py-2">
        <div className="driver-home-pulse-container flex items-center justify-center">
          {online ? (
            <>
              <div className="driver-home-pulse-ring" aria-hidden />
              <div className="driver-home-pulse-ring" aria-hidden />
              <div className="driver-home-pulse-ring" aria-hidden />
            </>
          ) : null}
          <div
            className={cn(
              'driver-home-status-orb',
              online ? 'driver-home-status-orb--online' : 'driver-home-status-orb--offline',
            )}
          >
            <Radio className="h-9 w-9 text-white" strokeWidth={2.25} aria-hidden />
          </div>
        </div>
      </div>

      <div className="shrink-0 space-y-4">
        <p className="text-center text-sm text-slate-500 dark:text-slate-400">
          {online
            ? 'Waiting for nearby passengers…'
            : !canGoOnlineForDispatch
              ? "Passenger trips aren't available for your account yet."
              : locationGoOnlineBlocked
                ? 'Allow location to go online'
                : 'Slide below to start receiving rides'}
        </p>

        <div className="grid grid-cols-2 gap-3">
          <div className="driver-home-premium-card flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#006d43]/20 text-[#006d43] dark:text-[#59de9b]">
              <CheckCircle className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Accepted</p>
              {loading && !data ? (
                <Loader2 className="mt-1 h-5 w-5 animate-spin text-slate-400" />
              ) : (
                <p className="text-lg font-bold text-slate-900 dark:text-white">{tripLabel}</p>
              )}
            </div>
          </div>
          <div className="driver-home-premium-card flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#006d43]/20 text-[#006d43] dark:text-[#59de9b]">
              <Star className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Rating</p>
              <p className="text-lg font-bold text-slate-900 dark:text-white">
                {rating != null && Number.isFinite(rating) ? rating.toFixed(2) : '—'}
              </p>
            </div>
          </div>
        </div>

        {canGoOnlineForDispatch ? (
          <div className="driver-home-premium-card mt-4 rounded-3xl p-4 shadow-2xl">
            <OnlineGaugeSlider
              variant="premium"
              online={online}
              goingOnline={goingOnline}
              onToggle={toggleOnline}
              disabled={(!online && goOnlineBlocked) || needsSignal}
            />
            {needsSignal ? <NeedsSignalNote className="mt-2 flex justify-center" text="Needs signal for rides" /> : null}
          </div>
        ) : (
          <div className="driver-home-premium-card mt-4 rounded-3xl p-4 text-center text-sm text-slate-600 dark:text-slate-300">
            Passenger trips aren&apos;t available for your account yet. Ask your fleet if you should be on the dispatch pilot.
          </div>
        )}
      </div>
    </div>
  );
}

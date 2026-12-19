import React, { useState } from 'react';
import { ChevronRight, PauseCircle } from 'lucide-react';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useSavedEarnings } from '../../hooks/useIndependentEarnings';
import { HOURS, jamaicaWeekMonday } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { useOnlineSessionDuration } from '../../hooks/useOnlineSessionDuration';
import { OnlineGaugeSlider } from '../rides/OnlineGaugeSlider';
import { DriverHomePeriodToggle, workWeekRangeLabel, type HomePeriod } from './DriverHomeEarningsHero';
import { useSignalStatus } from '../../services/offline/signal';
import { ArcGauge } from '../cockpit/ArcGauge';
import { InfoTip } from '../cockpit/InfoTip';
import { jmdMinor } from '../cockpit/money';
import { formatMoneyMinor } from '@roam/types/rides';
import { CockpitLoadingWord } from '../cockpit/CockpitState';
import { DRIVER_HELP_HREF } from '../../utils/driverPasswordReset';

/** Full-scale marks of the Home gauges (like a speedometer's top mark). */
const EARNINGS_SCALE_MINOR: Record<HomePeriod, number> = { today: 1_000_000, week: 6_000_000 };
const ONLINE_SCALE_MINUTES = 12 * 60;

function durationToMinutes(text: string): number {
  const h = /(\d+)h/.exec(text);
  const m = /(\d+)m/.exec(text);
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

type Props = {
  tripFlowActive: boolean;
  /** Fleet-only: the manual "Start Trip" control, last row of the cluster. */
  startTripSlot?: React.ReactNode;
  /** Fleet-only: the car status panel. */
  carSlot?: React.ReactNode;
};

export function DriverHomeDashboard({ tripFlowActive, startTripSlot, carSlot }: Props) {
  const [period, setPeriod] = useState<HomePeriod>('today');
  // L1 (plan G2-01): the saved copy shows at once; no spinner and no 0 when there is no signal.
  const earnings = useSavedEarnings(period, { screen: 'home-earnings', maxAgeMs: 48 * HOURS });
  const data = earnings.data;
  const loading = earnings.state === 'loading' && !data;
  const { driverRecord } = useCurrentDriver();
  const { canGoOnlineForDispatch } = useDriver();
  const { online, goingOnline, toggleOnline, locationGoOnlineBlocked } = useRideDispatchContext();
  const onlineTime = useOnlineSessionDuration(online);
  const signal = useSignalStatus();
  // G3-05: going online or offline for rides is live dispatch: needs signal.
  const needsSignal = useNeedsSignal();

  const rating =
    typeof driverRecord?.rating === 'number'
      ? driverRecord.rating
      : typeof driverRecord?.ratingLast500 === 'number'
        ? driverRecord.ratingLast500
        : null;

  // Never a made-up zero: no figures → a dash and the saved-copy note says why.
  const hasData = data != null && hasFigures(earnings);
  const totalMinor = hasData ? (data!.total_minor ?? data!.cash_minor + data!.digital_minor) : null;
  const tripCount = hasData ? (data!.trip_count ?? 0) : null;
  const tripWord = tripCount == null ? '' : tripCount === 1 ? '1 trip' : `${tripCount} trips`;
  const earningsLabel = period === 'today' ? "Today's earnings" : 'Work week earnings';
  const currency = hasData ? data!.currency : 'JMD';
  const earningsReadout = loading
    ? ''
    : totalMinor == null
      ? '—'
      : !currency || currency === 'JMD'
        ? jmdMinor(totalMinor)
        : formatMoneyMinor(totalMinor, currency);

  const offlineSignal = signal === 'offline';
  const onlineReadout = offlineSignal ? '—' : online ? onlineTime : '0m';
  // The timer is the current online session (both periods): say so, never a weekly total.
  const onlineSub = offlineSignal ? 'no signal' : online ? 'this session' : 'not online';
  const onlineMinutes = online && !offlineSignal ? durationToMinutes(onlineTime) : 0;

  if (tripFlowActive) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 pt-2">
      <div className="flex items-baseline justify-between px-1">
        <h1 className="ck-head text-[28px] font-extrabold leading-tight tracking-tight ck-text">Home</h1>
        {loading ? (
          <CockpitLoadingWord />
        ) : period === 'week' ? (
          <span className="text-xs ck-muted">{workWeekRangeLabel(jamaicaWeekMonday())}</span>
        ) : null}
      </div>

      <DriverHomePeriodToggle period={period} onPeriodChange={setPeriod} />

      <section className="ck-glass p-3" aria-busy={loading} aria-label="Instrument cluster">
        <div className="grid grid-cols-2 gap-2">
          <ArcGauge
            value={totalMinor != null ? totalMinor / EARNINGS_SCALE_MINOR[period] : null}
            label={earningsLabel}
            readout={earningsReadout}
            sub={tripWord || undefined}
            ariaLabel={`${earningsLabel} ${earningsReadout}${tripWord ? `, ${tripWord}` : ''}`}
          />
          <ArcGauge
            value={onlineMinutes / ONLINE_SCALE_MINUTES}
            label="Online time"
            readout={onlineReadout}
            sub={onlineSub}
            ariaLabel={`Online time ${onlineReadout}, ${onlineSub}`}
          />
        </div>
      </section>

      <SavedCopyNote blocks={[earnings]} className="shrink-0" />

      {canGoOnlineForDispatch ? (
        <div>
          <OnlineGaugeSlider
            variant="cockpit"
            online={online}
            goingOnline={goingOnline}
            onToggle={toggleOnline}
            // Location not allowed yet is not a dead end: sliding opens the location sheet, then asks
            // the phone (useRideDispatch.attemptGoOnline → goOnline → ensureDriverLocationAccess).
            disabled={(!online && !canGoOnlineForDispatch) || needsSignal}
          />
          {needsSignal ? (
            <NeedsSignalNote className="mt-2 flex justify-center" text="Needs signal for rides" />
          ) : !online && locationGoOnlineBlocked && !goingOnline ? (
            <div className="mt-2 flex justify-center">
              <button type="button" onClick={toggleOnline} className="ck-btn ck-btn-secondary min-h-11 px-4 text-xs">
                Allow location
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div
          className="ck-glass flex min-h-16 items-center gap-2 border-[var(--ck-gold)] py-1 pl-3 pr-1"
          style={{ borderColor: 'color-mix(in srgb, var(--ck-gold) 70%, transparent)' }}
        >
          <PauseCircle className="h-7 w-7 shrink-0 ck-gold" aria-hidden />
          <p className="min-w-0 flex-1 text-[15px] font-semibold leading-snug ck-text">Passenger trips unavailable</p>
          <InfoTip
            label="Why passenger trips are unavailable"
            text="Your fleet turns on passenger trips for your account."
          />
          <button
            type="button"
            onClick={() => window.open(DRIVER_HELP_HREF, '_self')}
            className="ck-btn ck-btn-secondary min-h-11 shrink-0 gap-1 px-3 text-xs"
          >
            Get help
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      <div className="ck-glass grid grid-cols-2 divide-x divide-[var(--ck-glass-border)] rounded-xl px-3 py-2.5">
        <div className="flex items-center justify-between pr-3">
          <span className="flex items-center gap-1.5 text-xs ck-muted">
            <span className="h-2.5 w-1 rounded-full bg-[var(--ck-primary)]" aria-hidden />
            Accepted
          </span>
          <span className="ck-num text-lg font-semibold ck-text">{tripCount ?? '—'}</span>
        </div>
        <div className="flex items-center justify-between pl-3">
          <span className="flex items-center gap-1.5 text-xs ck-muted">
            <span className="h-2.5 w-1 rounded-full bg-[var(--ck-gold)]" aria-hidden />
            Rating
          </span>
          <span className="ck-num text-lg font-semibold ck-text">
            {rating != null && Number.isFinite(rating) ? rating.toFixed(2) : '—'}
          </span>
        </div>
      </div>

      {carSlot}
      {startTripSlot}
    </div>
  );
}

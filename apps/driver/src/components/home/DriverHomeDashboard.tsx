import React, { useState } from 'react';
import { Screen } from '../frame/Screen';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useDriver } from '../../contexts/DriverContext';
import { useSavedEarnings } from '../../hooks/useIndependentEarnings';
import { HOURS, jamaicaWeekMonday } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { useOnlineSessionDuration } from '../../hooks/useOnlineSessionDuration';
import { OnlineGaugeSlider } from '../rides/OnlineGaugeSlider';
import { DriverHomePeriodToggle, workWeekRangeLabel, type HomePeriod } from './DriverHomeEarningsHero';
import { useSignalStatus } from '../../services/offline/signal';
import { ArcGauge } from '../cockpit/ArcGauge';
import { jmdMinor } from '../cockpit/money';
import { formatMoneyMinor } from '@roam/types/rides';
import { CockpitLoadingWord } from '../cockpit/CockpitState';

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
  /** Fleet-only: the gas card and toll tag balances, right under the gauges. */
  balancesSlot?: React.ReactNode;
  /** Fleet-only: money still to pay, floating over the page. */
  bubble?: React.ReactNode;
};

export function DriverHomeDashboard({ tripFlowActive, startTripSlot, balancesSlot, bubble }: Props) {
  const [period, setPeriod] = useState<HomePeriod>('today');
  // L1 (plan G2-01): the saved copy shows at once; no spinner and no 0 when there is no signal.
  const earnings = useSavedEarnings(period, { screen: 'home-earnings', maxAgeMs: 48 * HOURS });
  const data = earnings.data;
  const loading = earnings.state === 'loading' && !data;
  const { canGoOnlineForDispatch } = useDriver();
  const { online, goingOnline, toggleOnline, locationGoOnlineBlocked } = useRideDispatchContext();
  const onlineTime = useOnlineSessionDuration(online);
  const signal = useSignalStatus();
  // G3-05: going online or offline for rides is live dispatch: needs signal.
  const needsSignal = useNeedsSignal();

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

  if (tripFlowActive) return <Screen title="Home" />;

  return (
    <Screen title="Home" bodyClassName="gap-3">
      <DriverHomePeriodToggle period={period} onPeriodChange={setPeriod} />

      <section className="ck-glass px-3 pb-1 pt-3" aria-busy={loading} aria-label="Instrument cluster">
        <div className="flex min-h-5 items-center justify-center">
          {loading ? (
            <CockpitLoadingWord />
          ) : (
            <span className="text-[13px] ck-muted">{period === 'week' ? workWeekRangeLabel(jamaicaWeekMonday()) : 'Today'}</span>
          )}
        </div>
        {/* Never taller than the first view allows on a wide, short screen. */}
        <div className="mx-auto grid w-full max-w-[52dvh] grid-cols-2 gap-2">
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

      {balancesSlot}

      <SavedCopyNote blocks={[earnings]} bellOnly />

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
        {/* Greyed: one short reason. The details are in the bell. */}
        {!canGoOnlineForDispatch ? (
          <p className="mt-1.5 text-center text-[13px] ck-muted">Passenger trips unavailable</p>
        ) : needsSignal ? (
          <NeedsSignalNote className="mt-1.5 flex justify-center" text="Needs signal for rides" />
        ) : null}
      </div>

      {startTripSlot}

      {bubble}
    </Screen>
  );
}

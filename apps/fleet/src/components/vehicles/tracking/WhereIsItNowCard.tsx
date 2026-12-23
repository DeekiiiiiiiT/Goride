/**
 * Vehicle page → "Where is it now" (plan W-09 to W-13, Stitch Screens 1–3).
 * Never blocks the page: every failure is one line inside the card.
 */
import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { BiggerMapOverlay } from './BiggerMapOverlay';
import { NotOnPhone } from '../../phone/PhoneFrame';
import { TrackerStateChip } from './TrackerStateChip';
import { VehicleLocationMap } from './VehicleLocationMap';
import {
  agoLabel,
  chipLabel,
  clockLabel,
  engineLabel,
  lastReportLabel,
  speedLabel,
  type VehicleNow,
} from './trackingNow';

export type WhereIsItNowCardProps = {
  plate: string;
  title: string;
  driverName?: string | null;
  hasTracker: boolean;
  now: VehicleNow | null;
  checkedAt: string | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onAddTracker: () => void;
  nowMs?: number;
};

function FactTiles({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <div className="grid grid-cols-1 gap-4 rounded-xl bg-surface p-4 max-md:grid-cols-3 max-md:gap-0 max-md:p-2 sm:grid-cols-3">
      {items.map((it, i) => (
        <div key={it.label} className={`flex flex-col gap-1 px-2 ${i ? 'sm:border-l sm:border-outline-variant' : ''}`}>
          <span className="text-sm text-on-surface-variant">{it.label}</span>
          <span className="text-2xl font-semibold tabular-nums text-on-surface max-md:text-[15px]">{it.value}</span>
        </div>
      ))}
    </div>
  );
}

function SoftBox({ tone = 'plain', children }: { tone?: 'plain' | 'error'; children: React.ReactNode }) {
  const look = tone === 'error' ? 'bg-red-50 dark:bg-red-950/40' : 'bg-surface';
  return <div className={`flex flex-col items-center gap-2 rounded-xl px-6 py-8 text-center ${look}`}>{children}</div>;
}

export function WhereIsItNowCard({
  plate,
  title,
  driverName,
  hasTracker,
  now,
  checkedAt,
  loading,
  error,
  onRefresh,
  onAddTracker,
  nowMs = Date.now(),
}: WhereIsItNowCardProps) {
  const [big, setBig] = useState(false);
  const hasSpot = now != null && now.lat != null && now.lng != null;
  const firstLoad = loading && !now && !error;

  let chip: React.ReactNode;
  if (!hasTracker) chip = <TrackerStateChip tone="none" label="No tracker" />;
  else if (error && !now) chip = <TrackerStateChip tone="error" label="Can’t load" />;
  else if (firstLoad) chip = null;
  else chip = now ? <TrackerStateChip tone={now.state} label={chipLabel(now, nowMs)} /> : <TrackerStateChip tone="not_reporting" label="Not reporting yet" />;

  const refreshButton = (
    <Button type="button" variant="outline" className="min-h-11 gap-2 rounded-xl" onClick={onRefresh} disabled={loading}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="material-symbols-outlined text-[18px]">refresh</span>}
      Refresh
    </Button>
  );

  let body: React.ReactNode;
  if (!hasTracker) {
    body = (
      <SoftBox>
        <span className="material-symbols-outlined text-[24px] text-on-surface-variant">location_off</span>
        <p className="font-semibold text-on-surface">No tracker on this vehicle</p>
        <p className="text-sm text-on-surface-variant">Add the tracker’s ID to see where this car is.</p>
        <Button type="button" className="mt-2 min-h-11 rounded-xl" onClick={onAddTracker}>
          Add a tracker
        </Button>
      </SoftBox>
    );
  } else if (error && !now) {
    body = (
      <SoftBox tone="error">
        <p className="font-semibold text-red-700 dark:text-red-300">{error}</p>
        <p className="text-sm text-on-surface-variant">The rest of this page still works. Try again in a minute.</p>
        <Button type="button" variant="outline" className="mt-2 min-h-11 rounded-xl" onClick={onRefresh} disabled={loading}>
          Try again
        </Button>
      </SoftBox>
    );
  } else if (firstLoad) {
    body = (
      <div className="flex h-[360px] items-center justify-center gap-2 rounded-xl bg-surface-container-low text-sm text-on-surface-variant">
        <Loader2 className="h-4 w-4 animate-spin" /> Finding the car…
      </div>
    );
  } else if (!hasSpot) {
    body = (
      <SoftBox>
        <p className="font-semibold text-on-surface">This tracker hasn’t sent anything yet.</p>
        <p className="text-sm text-on-surface-variant">
          Check it has power and signal. It shows here within a few minutes of its first report.
        </p>
        <Button type="button" variant="outline" className="mt-2 min-h-11 rounded-xl" onClick={onRefresh} disabled={loading}>
          Refresh
        </Button>
      </SoftBox>
    );
  } else {
    const live = now!.state === 'online';
    body = (
      <>
        <VehicleLocationMap lat={now!.lat!} lng={now!.lng!} label={plate} live={live} className={now!.state === 'offline' ? 'h-[240px]' : 'h-[360px] max-md:h-[300px]'} />
        <FactTiles
          items={[
            { label: 'Speed', value: now!.state === 'offline' ? '—' : speedLabel(now!.speedKmh) },
            { label: 'Engine', value: now!.state === 'offline' ? '—' : engineLabel(now!.engineOn) },
            { label: 'Last report', value: lastReportLabel(now!) },
          ]}
        />
        {now!.state === 'last_seen' ? (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            This tracker hasn’t reported for {agoLabel(now!.lastFixAt!, nowMs).replace(' ago', '')}. The car is
            shown where it last was. It may be parked somewhere with no signal.
          </p>
        ) : null}
        {now!.state === 'offline' ? (
          <p className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            This tracker has been quiet since {lastReportLabel(now!)}. Check it still has power and its SIM has data.
          </p>
        ) : null}
        <p className="text-sm text-on-surface-variant">
          Updated {clockLabel(checkedAt)}<NotOnPhone> · Location comes from the tracker in this vehicle.</NotOnPhone>
        </p>
      </>
    );
  }

  return (
    <section className="mb-4 flex flex-col gap-5 rounded-xl bg-surface-container-lowest p-6 shadow-sm max-md:gap-3 max-md:rounded-[20px] max-md:p-3" aria-label="Where is it now">
      <div className="flex flex-col justify-between gap-4 max-md:gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <NotOnPhone>
            <span className="material-symbols-outlined text-[20px] text-on-surface">location_on</span>
            <h2 className="text-lg font-semibold text-on-surface">Where is it now</h2>
          </NotOnPhone>
          {chip}
        </div>
        {hasTracker && !(error && !now) ? (
          <div className="flex items-center gap-3">
            {hasSpot ? (
              <Button type="button" variant="outline" className="min-h-11 gap-2 rounded-xl" onClick={() => setBig(true)}>
                <span className="material-symbols-outlined text-[18px]">open_in_full</span>
                Bigger map
              </Button>
            ) : null}
            {refreshButton}
          </div>
        ) : null}
      </div>
      {body}
      {hasSpot && big ? (
        <BiggerMapOverlay
          open={big}
          onClose={() => setBig(false)}
          plate={plate}
          title={title}
          driverName={driverName}
          now={now!}
          loading={loading}
          onRefresh={onRefresh}
          nowMs={nowMs}
        />
      ) : null}
    </section>
  );
}

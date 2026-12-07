/**
 * Fuel Integrity → GPS km → "Fills this week" (Stitch: fuel_integrity_fills_this_week_gps_km).
 * Every fill in the week on a car with a tracker, checked against that car's tracker. Red rows first.
 * A flag to look at; it never blocks anything.
 */
import React, { useMemo, useState } from 'react';
import { Fuel, Loader2, Map as MapIcon } from 'lucide-react';
import type { FuelEntry } from '../../../types/fuel';
import type { Vehicle } from '../../../types/vehicle';
import { Button } from '../../ui/button';
import { PumpChip } from './PumpChip';
import { PumpMapOverlay } from './PumpMapOverlay';
import {
  fillWhenLabel,
  moneyLabel,
  pumpHasMap,
  pumpSentence,
  pumpSortRank,
  type PumpCheck,
  usePumpChecks,
} from './pumpCheck';

const ymd = (d: string) => String(d || '').slice(0, 10);
const stationOf = (e: FuelEntry) => e.vendor || e.location || e.stationAddress || 'Unknown station';
const sortKey = (e: FuelEntry) => `${ymd(e.date)}T${e.time || '00:00'}`;

export function FillsThisWeekCard({
  vehicles,
  fuelEntries,
  weekStart,
  weekEnd,
}: {
  vehicles: Vehicle[];
  fuelEntries: FuelEntry[];
  weekStart: string;
  weekEnd: string;
}) {
  const vehicleById = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const untracked = vehicles.filter((v) => !v.gpsTrackerId).length;
  const fills = useMemo(
    () =>
      fuelEntries.filter((e) => {
        const d = ymd(e.date);
        return d >= weekStart && d <= weekEnd && e.vehicleId && vehicleById.get(e.vehicleId)?.gpsTrackerId;
      }),
    [fuelEntries, weekStart, weekEnd, vehicleById],
  );
  const ids = useMemo(() => fills.map((e) => e.id), [fills]);
  const { checks, loading, error, reload } = usePumpChecks(ids);
  const [mapFor, setMapFor] = useState<{ entry: FuelEntry; check: PumpCheck } | null>(null);

  const rows = useMemo(
    () =>
      [...fills].sort((a, b) => {
        const r = pumpSortRank(checks[a.id]) - pumpSortRank(checks[b.id]);
        return r !== 0 ? r : sortKey(b).localeCompare(sortKey(a));
      }),
    [fills, checks],
  );

  const carTitle = (v: Vehicle | undefined) => [v?.make, v?.model].filter(Boolean).join(' ') || '';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-[#2a2a2d]">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Fuel aria-hidden className="mt-0.5 h-5 w-5 text-[#0a0a0a] dark:text-zinc-100" />
          <div>
            <h3 className="text-lg font-semibold text-[#0a0a0a] dark:text-zinc-50">Fills this week</h3>
            <p className="mt-1 text-sm text-[#717182] dark:text-zinc-400">Checked against the tracker in each car.</p>
          </div>
        </div>
        {error && Object.keys(checks).length ? (
          <Button type="button" variant="outline" className="min-h-11 shrink-0 rounded-xl" onClick={() => void reload()}>
            Try again
          </Button>
        ) : null}
      </div>

      {error ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          <span>{error}</span>
          {!Object.keys(checks).length ? (
            <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={() => void reload()}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}

      {!fills.length ? (
        <p className="mt-6 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-[#717182] dark:border-zinc-700">
          No fills on tracked cars this week.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-slate-100 border-t border-slate-100 dark:divide-zinc-800 dark:border-zinc-800">
          {rows.map((e) => {
            const v = e.vehicleId ? vehicleById.get(e.vehicleId) : undefined;
            const c = checks[e.id];
            const red = c?.result === 'not_at_pump';
            return (
              <li
                key={e.id}
                className={`grid grid-cols-1 items-center gap-4 px-5 py-5 sm:grid-cols-[1fr_auto_minmax(0,1.2fr)] ${
                  red ? 'border-l-4 border-l-red-200 bg-red-50/60 dark:border-l-red-900 dark:bg-red-950/20' : ''
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm text-[#717182] dark:text-zinc-400">{fillWhenLabel(e.date, e.time)}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-sm font-medium text-slate-800 dark:bg-zinc-800 dark:text-zinc-100">
                      {v?.licensePlate || e.vehicleId}
                    </span>
                    <span className="font-medium text-[#0a0a0a] dark:text-zinc-50">{carTitle(v)}</span>
                  </p>
                  <p className="mt-1 truncate text-sm text-[#47464c] dark:text-zinc-300">{stationOf(e)}</p>
                </div>
                <p className="text-right text-lg font-semibold tabular-nums text-[#0a0a0a] dark:text-zinc-50">
                  {moneyLabel(e.amount)}
                </p>
                <div className="flex items-center justify-end gap-4">
                  {c ? (
                    <div className="flex min-w-0 flex-col items-end gap-1 text-right">
                      <PumpChip result={c.result} />
                      <span className="text-sm text-[#717182] dark:text-zinc-400">{pumpSentence(c, true)}</span>
                    </div>
                  ) : loading ? (
                    <span className="flex items-center gap-2 text-sm text-[#717182]">
                      <Loader2 className="h-4 w-4 animate-spin" /> Checking the tracker…
                    </span>
                  ) : null}
                  {c && pumpHasMap(c) ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 shrink-0 rounded-xl"
                      onClick={() => setMapFor({ entry: e, check: c })}
                    >
                      <MapIcon className="mr-2 h-4 w-4" /> See on map
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-4 text-sm text-[#717182] dark:text-zinc-400">
        Only cars with a tracker are listed.
        {untracked > 0 ? ` ${untracked} car${untracked === 1 ? ' has' : 's have'} no tracker.` : ''}
      </p>

      {mapFor ? (
        <PumpMapOverlay
          open
          onClose={() => setMapFor(null)}
          entryId={mapFor.entry.id}
          plate={vehicleById.get(mapFor.entry.vehicleId || '')?.licensePlate || mapFor.entry.vehicleId || ''}
          carTitle={[carTitle(vehicleById.get(mapFor.entry.vehicleId || '')), vehicleById.get(mapFor.entry.vehicleId || '')?.year]
            .filter(Boolean)
            .join(' ')}
          stationName={stationOf(mapFor.entry)}
          whenLabel={fillWhenLabel(mapFor.entry.date, mapFor.entry.time)}
          amountLabel={moneyLabel(mapFor.entry.amount)}
          check={mapFor.check}
        />
      ) : null}
    </section>
  );
}

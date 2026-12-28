/**
 * Fuel Integrity → GPS km → "Fills this week" (Stitch: fuel_integrity_fills_this_week_gps_km).
 * Every fill in the week on a car with a tracker, checked against that car's tracker. Red rows first.
 * A flag to look at; it never blocks anything.
 */
import React, { useMemo, useState } from 'react';
import { Loader2, Map as MapIcon } from 'lucide-react';
import type { FuelEntry } from '../../../types/fuel';
import type { Vehicle } from '../../../types/vehicle';
import { STATION_NOT_KNOWN } from '../../../utils/stationNotKnown';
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
const stationOf = (e: FuelEntry) => e.vendor || e.location || e.stationAddress || STATION_NOT_KNOWN;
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
    <section className="rounded-2xl bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] dark:bg-[#2a2a2d]">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span aria-hidden className="material-symbols-outlined mt-0.5 text-[#1a1a28] dark:text-zinc-100">local_gas_station</span>
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-[#1a1a28] dark:text-zinc-50">Fills this week</h2>
            <p className="mt-0.5 text-[13px] leading-[18px] text-[#717182] dark:text-zinc-400">Checked against the tracker in each car.</p>
          </div>
        </div>
        {error && Object.keys(checks).length ? (
          <Button type="button" variant="outline" className="min-h-11 shrink-0 rounded-xl" onClick={() => void reload()}>
            Try again
          </Button>
        ) : null}
      </div>

      {error ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          <span>{error}</span>
          {!Object.keys(checks).length ? (
            <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={() => void reload()}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}

      {!fills.length ? (
        <p className="border-y border-[#c9c5cd]/25 px-4 py-8 text-center text-sm text-[#717182] dark:border-zinc-700">
          No fills on tracked cars this week.
        </p>
      ) : (
        <ul className="divide-y divide-[#c9c5cd]/25 border-y border-[#c9c5cd]/25 dark:divide-zinc-800 dark:border-zinc-800">
          {rows.map((e) => {
            const v = e.vehicleId ? vehicleById.get(e.vehicleId) : undefined;
            const c = checks[e.id];
            const red = c?.result === 'not_at_pump';
            return (
              <li
                key={e.id}
                className={`flex flex-col justify-between gap-4 px-4 py-4 lg:flex-row lg:items-center ${
                  red ? 'border-l-4 border-l-[#fecaca] bg-[#fffafa] dark:border-l-red-900 dark:bg-red-950/20' : ''
                }`}
              >
                <div className="min-w-0 space-y-1 lg:w-5/12">
                  <p className="text-[13px] leading-[18px] tabular-nums text-[#717182] dark:text-zinc-400">{fillWhenLabel(e.date, e.time)}</p>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#e2e8f0] bg-[#f1f5f9] px-2 py-0.5 text-xs font-medium tabular-nums text-[#0f172a] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100">
                      {v?.licensePlate || e.vehicleId}
                    </span>
                    <span className="text-sm font-semibold text-[#1a1a28] dark:text-zinc-50">{carTitle(v)}</span>
                  </p>
                  <p className="truncate text-[13px] leading-[18px] text-[#47464c] dark:text-zinc-300">{stationOf(e)}</p>
                </div>
                <p className="text-base font-semibold tabular-nums text-[#1a1a28] dark:text-zinc-50 lg:w-2/12 lg:text-right">
                  {moneyLabel(e.amount)}
                </p>
                <div className="flex flex-col justify-end gap-4 sm:flex-row sm:items-center lg:w-5/12">
                  {c ? (
                    <div className="space-y-1 sm:text-right">
                      <PumpChip result={c.result} />
                      <p className="text-[13px] leading-[18px] text-[#717182] dark:text-zinc-400">{pumpSentence(c, true)}</p>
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
                      className="min-h-11 shrink-0 rounded-xl border-[#cbd5e1] px-4 text-sm font-semibold"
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

      <p className="mt-4 text-[13px] leading-[18px] text-[#717182] dark:text-zinc-400">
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

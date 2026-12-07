/**
 * Fuel Integrity → GPS km tab (Roam Tracking).
 * For the selected week, each tracked vehicle's GPS km next to the km between the odometers
 * typed on its fills. A second, independent reading — it never changes fill flags or money.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../../../services/api';
import type { FuelEntry } from '../../../types/fuel';
import type { Vehicle } from '../../../types/vehicle';
import { Button } from '../../ui/button';
import { FillsThisWeekCard } from '../pump-check/FillsThisWeekCard';
import {
  kmDifferenceNeedsLook,
  minutesLabel,
  summarizeVehicleWeek,
  type TelematicsDay,
} from './telematicsEvidence';

export type FuelTelematicsPanelProps = {
  vehicles: Vehicle[];
  fuelEntries: FuelEntry[];
  weekStart?: string | null;
  weekEnd?: string | null;
};

const km = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} km`);

function lastSeenLabel(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Jamaica',
  });
}

function dayLabel(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function FuelTelematicsPanel({ vehicles, fuelEntries, weekStart = null, weekEnd = null }: FuelTelematicsPanelProps) {
  const tracked = useMemo(() => vehicles.filter((v) => v.gpsTrackerId), [vehicles]);
  const [days, setDays] = useState<TelematicsDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const latestWeek = useRef('');

  const load = useCallback(async () => {
    if (!weekStart || !weekEnd) return;
    const key = `${weekStart}|${weekEnd}`;
    latestWeek.current = key;
    setLoading(true);
    setError(null);
    try {
      const rows = await api.getTelematicsDays(weekStart, weekEnd);
      if (latestWeek.current === key) setDays(rows);
    } catch (e) {
      if (latestWeek.current === key) setError(e instanceof Error ? e.message : 'Could not load tracking data');
    } finally {
      if (latestWeek.current === key) setLoading(false);
    }
  }, [weekStart, weekEnd]);

  const daysInRange =
    weekStart && weekEnd
      ? Math.max(1, Math.round((Date.parse(`${weekEnd}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86_400_000) + 1)
      : 7;

  useEffect(() => {
    void load();
  }, [load]);

  const weeks = useMemo(
    () =>
      weekStart && weekEnd
        ? tracked.map((v) => ({ vehicle: v, w: summarizeVehicleWeek(v.id, days, fuelEntries, weekStart, weekEnd) }))
        : [],
    [tracked, days, fuelEntries, weekStart, weekEnd],
  );

  if (!weekStart || !weekEnd) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-16 text-center shadow-sm">
        <p className="text-sm font-medium text-slate-800">Pick a week to see GPS km</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">GPS km this week</h3>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Kilometres each tracked vehicle really drove, from Roam Tracking, next to the kilometres between the
            odometer readings typed on its fills. A big difference is worth a look. This doesn’t change fill flags or
            money.
          </p>
        </div>
        <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Refresh
        </Button>
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>Couldn’t load GPS km: {error}</span>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : loading && !days.length ? (
        <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading GPS km…
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">Vehicle</th>
                <th className="px-3 py-2 text-right">GPS km</th>
                <th className="px-3 py-2 text-right">Km on fill odometers</th>
                <th className="px-3 py-2 text-right">Difference</th>
                <th className="px-3 py-2 text-right">Driving</th>
                <th className="px-3 py-2 text-right">Idle</th>
                <th className="px-3 py-2">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map(({ vehicle, w }) => {
                const isOpen = open === vehicle.id;
                const look = kmDifferenceNeedsLook(w);
                return (
                  <React.Fragment key={vehicle.id}>
                    <tr
                      className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                      onClick={() => setOpen(isOpen ? null : vehicle.id)}
                    >
                      <td className="px-3 py-3">
                        <span className="inline-flex min-h-11 items-center gap-1 font-medium text-slate-900">
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          {vehicle.licensePlate || vehicle.id}
                          {vehicle.model ? <span className="font-normal text-slate-500"> · {vehicle.model}</span> : null}
                        </span>
                        <span className="ml-5 block text-xs text-slate-500">
                          {w.daysTracked} of {daysInRange} days tracked
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">{km(w.gpsKm)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {km(w.fillOdometerKm)}
                        {w.fillOdometerKm == null ? (
                          <span className="block text-xs text-slate-400">
                            {w.fillOdometerReadings === 1 ? 'Only 1 reading' : 'No readings'}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {w.differenceKm == null ? (
                          '—'
                        ) : (
                          <>
                            <span className={look ? 'font-semibold text-amber-700' : 'text-slate-700'}>
                              {w.differenceKm > 0 ? '+' : ''}
                              {km(w.differenceKm)}
                            </span>
                            {look ? (
                              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                Check
                              </span>
                            ) : null}
                            {w.gpsKmBetweenFills != null ? (
                              <span className="block text-xs text-slate-400">
                                vs {km(w.gpsKmBetweenFills)} GPS between fills
                              </span>
                            ) : null}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{minutesLabel(w.movingMinutes)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{minutesLabel(w.idleMinutes)}</td>
                      <td className="px-3 py-3 text-slate-600">{lastSeenLabel(w.lastFixAt)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50">
                        <td colSpan={7} className="px-6 py-3">
                          {w.days.length ? (
                            <table className="w-full text-xs">
                              <thead className="text-left text-slate-500">
                                <tr>
                                  <th className="py-1">Day</th>
                                  <th className="py-1 text-right">GPS km</th>
                                  <th className="py-1 text-right">Driving</th>
                                  <th className="py-1 text-right">Idle</th>
                                  <th className="py-1 text-right">Top speed</th>
                                </tr>
                              </thead>
                              <tbody>
                                {w.days.map((d) => (
                                  <tr key={d.day} className="border-t border-slate-200">
                                    <td className="py-2">{dayLabel(d.day)}</td>
                                    <td className="py-2 text-right tabular-nums">{km(d.distanceKm)}</td>
                                    <td className="py-2 text-right tabular-nums">{minutesLabel(d.movingMinutes)}</td>
                                    <td className="py-2 text-right tabular-nums">{minutesLabel(d.idleMinutes)}</td>
                                    <td className="py-2 text-right tabular-nums">
                                      {d.maxSpeedKmh == null ? '—' : `${Math.round(d.maxSpeedKmh)} km/h`}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <p className="text-xs text-slate-500">
                              No GPS data this week. Check the tracker has power and signal.
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <FillsThisWeekCard vehicles={vehicles} fuelEntries={fuelEntries} weekStart={weekStart} weekEnd={weekEnd} />
    </div>
  );
}

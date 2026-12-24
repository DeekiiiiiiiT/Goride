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
import { BarIcon, PhoneActions, usePhoneFrame } from '../../phone/PhoneFrame';
import { MoneyPopup, btn } from '../../money/moneyLook';
import { EmptyNote, PhoneRows } from '../../trips/analytics/phoneAnalytics';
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
  const phone = usePhoneFrame() !== null;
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

  const carName = (v: Vehicle) => [v.make, v.model, v.year].filter(Boolean).join(' ') || v.licensePlate || v.id;

  const dayDetails = (w: (typeof weeks)[number]['w']) => (
    <>
                            <p className="mb-3 text-[13px] text-slate-500 dark:text-zinc-400">
                              {w.daysTracked} of {daysInRange} days tracked · Driving {minutesLabel(w.movingMinutes)} · Idle{' '}
                              {minutesLabel(w.idleMinutes)} · Last seen {lastSeenLabel(w.lastFixAt)}
                            </p>
                            {w.days.length ? (
                              <table className="w-full text-xs">
                                <thead className="text-left text-[#717182]">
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
                                    <tr key={d.day} className="border-t border-slate-200/25">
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
                              <p className="text-xs text-[#717182]">No GPS data this week. Check the tracker has power and signal.</p>
                            )}
    </>
  );

  if (phone) {
    const picked = weeks.find((x) => x.vehicle.id === open) || null;
    return (
      <>
        <PhoneActions><BarIcon label="Refresh" icon={RefreshCw} disabled={loading} onClick={() => void load()} /></PhoneActions>
        {error ? (
          <div className="rounded-[20px] border border-rose-200 bg-rose-50 p-4 text-[15px] text-rose-800">
            Couldn’t load GPS km: {error}
            <button type="button" className={`${btn.secondary} mt-3 w-full`} onClick={() => void load()}>Try again</button>
          </div>
        ) : loading && !days.length ? (
          <EmptyNote>Loading GPS km…</EmptyNote>
        ) : (
          <PhoneRows
            label="GPS km this week"
            empty="No tracked cars."
            rows={weeks.map(({ vehicle, w }) => ({
              id: vehicle.id,
              title: [vehicle.licensePlate, vehicle.model].filter(Boolean).join(' · ') || 'Car',
              sub: `Odometer ${km(w.fillOdometerKm)}`,
              value: km(w.gpsKm),
              valueSub: w.differenceKm == null ? undefined : `${w.differenceKm > 0 ? '+' : ''}${km(w.differenceKm)}`,
              chip: kmDifferenceNeedsLook(w) ? { text: 'Check', tone: 'warn' as const } : undefined,
              onOpen: () => setOpen(vehicle.id),
            }))}
          />
        )}
        <MoneyPopup open={!!picked} onOpenChange={(o) => !o && setOpen(null)} title={picked?.vehicle.licensePlate || 'This car'}>
          {picked ? dayDetails(picked.w) : null}
        </MoneyPopup>
      </>
    );
  }

  // Stitch fuel_integrity_fills_this_week_gps_km: one white card, a plain four-column table.
  // Driving, idle, last seen and the day-by-day list open under a row (nothing from before is lost).
  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-[#1a1a28] dark:text-zinc-50">GPS km this week</h2>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 shrink-0 rounded-xl border-[#cbd5e1] px-4 text-sm font-semibold"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Refresh
          </Button>
        </div>

        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <span>Couldn’t load GPS km: {error}</span>
            <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : loading && !days.length ? (
          <p className="flex items-center gap-2 py-3 text-sm text-[#717182]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading GPS km…
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/40 text-xs font-medium text-slate-500 dark:text-zinc-400">
                  <th className="py-3 pr-4">Car</th>
                  <th className="px-4 py-3 text-right">GPS km</th>
                  <th className="px-4 py-3 text-right">Odometer km</th>
                  <th className="py-3 pl-4 text-right">Difference</th>
                  <th className="w-12 py-3 pl-2">
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#c9c5cd]/25 text-[15px]">
                {weeks.map(({ vehicle, w }) => {
                  const isOpen = open === vehicle.id;
                  const look = kmDifferenceNeedsLook(w);
                  return (
                    <React.Fragment key={vehicle.id}>
                      <tr
                        className="cursor-pointer hover:bg-[#f8fafc] dark:hover:bg-zinc-800/40"
                        onClick={() => setOpen(isOpen ? null : vehicle.id)}
                      >
                        <td className="py-4 pr-4">
                          <div className="flex items-center gap-2.5">
                            <span className="rounded border border-[#e2e8f0] bg-[#f1f5f9] px-2 py-0.5 text-xs font-medium tabular-nums text-[#0f172a] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100">
                              {vehicle.licensePlate || vehicle.id}
                            </span>
                            <span className="font-medium text-[#1a1a28] dark:text-zinc-50">{carName(vehicle)}</span>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-right tabular-nums text-[#1a1a28] dark:text-zinc-50">{km(w.gpsKm)}</td>
                        <td className="px-4 py-4 text-right tabular-nums text-[#1a1a28] dark:text-zinc-50">
                          {km(w.fillOdometerKm)}
                          {w.fillOdometerKm == null ? (
                            <span className="block text-xs text-[#717182]">
                              {w.fillOdometerReadings === 1 ? 'Only 1 reading' : 'No readings'}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-4 pl-4 text-right tabular-nums text-slate-500 dark:text-zinc-400">
                          {w.differenceKm == null ? (
                            '—'
                          ) : (
                            <>
                              <span className={look ? 'font-semibold text-amber-700' : undefined}>
                                {w.differenceKm > 0 ? '+' : ''}
                                {km(w.differenceKm)}
                              </span>
                              {look ? (
                                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                  Check
                                </span>
                              ) : null}
                              {w.gpsKmBetweenFills != null ? (
                                <span className="block text-xs text-[#717182]">
                                  vs {km(w.gpsKmBetweenFills)} GPS between fills
                                </span>
                              ) : null}
                            </>
                          )}
                        </td>
                        <td className="py-4 pl-2 text-right text-[#717182]">
                          <span className="inline-flex h-11 w-11 items-center justify-center" aria-label={isOpen ? 'Hide days' : 'Show days'}>
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#f8fafc] dark:bg-zinc-900/50">
                          <td colSpan={5} className="px-4 py-4">
                            {dayDetails(w)}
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
      </section>

      <FillsThisWeekCard vehicles={vehicles} fuelEntries={fuelEntries} weekStart={weekStart} weekEnd={weekEnd} />
    </div>
  );
}

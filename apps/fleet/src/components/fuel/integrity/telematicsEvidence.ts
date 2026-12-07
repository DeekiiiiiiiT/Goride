/**
 * Roam Tracking evidence for Fuel Integrity.
 * GPS day totals come from the server (fleet-fuel /telematics/days); this file only lines them up
 * per vehicle for one week and next to the odometer typed on fills. It never changes fill flags or
 * stop-to-stop money — it is a second, independent distance reading.
 */
import type { FuelEntry } from '../../../types/fuel';

export type TelematicsDay = {
  vehicleId: string;
  day: string;
  trackerId: string;
  distanceKm: number;
  startOdometerKm: number | null;
  endOdometerKm: number | null;
  engineMinutes: number;
  idleMinutes: number;
  movingMinutes: number;
  maxSpeedKmh: number | null;
  positions: number;
  lastFixAt: string | null;
};

export type VehicleWeekTelematics = {
  vehicleId: string;
  gpsKm: number;
  movingMinutes: number;
  idleMinutes: number;
  engineMinutes: number;
  daysTracked: number;
  maxSpeedKmh: number | null;
  lastFixAt: string | null;
  /** Km between the lowest and highest odometer typed on this week's fills (null if under 2 readings). */
  fillOdometerKm: number | null;
  fillOdometerReadings: number;
  /** GPS km from the first fill day to the last fill day (null if under 2 readings or no GPS then). */
  gpsKmBetweenFills: number | null;
  /** fillOdometerKm − gpsKmBetweenFills (positive = more km typed than driven). Null when either side is missing. */
  differenceKm: number | null;
  days: TelematicsDay[];
};

/** Typed km may differ from GPS by this much (or this share) before we point it out. */
export const KM_DIFF_TOLERANCE_KM = 15;
export const KM_DIFF_TOLERANCE_SHARE = 0.1;

export function kmDifferenceNeedsLook(w: VehicleWeekTelematics): boolean {
  if (w.differenceKm == null) return false;
  const allowed = Math.max(KM_DIFF_TOLERANCE_KM, (w.gpsKmBetweenFills ?? w.gpsKm) * KM_DIFF_TOLERANCE_SHARE);
  return Math.abs(w.differenceKm) > allowed;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function summarizeVehicleWeek(
  vehicleId: string,
  days: TelematicsDay[],
  fuelEntries: FuelEntry[],
  weekStart: string,
  weekEnd: string,
): VehicleWeekTelematics {
  const mine = days
    .filter((d) => d.vehicleId === vehicleId && d.day >= weekStart && d.day <= weekEnd)
    .sort((a, b) => a.day.localeCompare(b.day));
  let gpsKm = 0;
  let moving = 0;
  let idle = 0;
  let engine = 0;
  let maxSpeed: number | null = null;
  let lastFixAt: string | null = null;
  for (const d of mine) {
    gpsKm += d.distanceKm;
    moving += d.movingMinutes;
    idle += d.idleMinutes;
    engine += d.engineMinutes;
    if (d.maxSpeedKmh != null) maxSpeed = Math.max(maxSpeed ?? 0, d.maxSpeedKmh);
    if (d.lastFixAt && (!lastFixAt || d.lastFixAt > lastFixAt)) lastFixAt = d.lastFixAt;
  }

  const fills = fuelEntries
    .filter((e) => e.vehicleId === vehicleId)
    .map((e) => ({ day: String(e.date || '').slice(0, 10), odo: Number(e.odometer) }))
    .filter((f) => f.day >= weekStart && f.day <= weekEnd && Number.isFinite(f.odo) && f.odo > 0);
  const readings = fills.map((f) => f.odo);
  const fillOdometerKm = readings.length >= 2 ? round1(Math.max(...readings) - Math.min(...readings)) : null;

  // Compare like with like: only GPS km from the first fill day to the last fill day.
  let gpsKmBetweenFills: number | null = null;
  if (fillOdometerKm != null) {
    const firstDay = fills.reduce((a, f) => (f.day < a ? f.day : a), fills[0].day);
    const lastDay = fills.reduce((a, f) => (f.day > a ? f.day : a), fills[0].day);
    const between = mine.filter((d) => d.day >= firstDay && d.day <= lastDay);
    if (between.length) gpsKmBetweenFills = round1(between.reduce((s, d) => s + d.distanceKm, 0));
  }

  gpsKm = round1(gpsKm);
  return {
    vehicleId,
    gpsKm,
    movingMinutes: moving,
    idleMinutes: idle,
    engineMinutes: engine,
    daysTracked: mine.filter((d) => d.positions > 0).length,
    maxSpeedKmh: maxSpeed,
    lastFixAt,
    fillOdometerKm,
    fillOdometerReadings: readings.length,
    gpsKmBetweenFills,
    differenceKm: fillOdometerKm != null && gpsKmBetweenFills != null ? round1(fillOdometerKm - gpsKmBetweenFills) : null,
    days: mine,
  };
}

/** "1 h 25 min" / "40 min". */
export function minutesLabel(min: number): string {
  if (!min) return '0 min';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

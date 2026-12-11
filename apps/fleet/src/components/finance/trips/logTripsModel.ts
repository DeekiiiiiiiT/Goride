/**
 * Log trips — the "several trips" grid, as plain data.
 * Each line becomes one ManualTripInput, so the money maths stays in tripFactory.
 */
import type { ManualTripInput } from '../../../utils/tripFactory';
import { calculateMultiLegRouteDistance } from '../../../utils/locationService';

export type TripPlatform = 'InDrive' | 'Roam';
export type TripKind = 'ride' | 'courier' | 'cancelled';
export type PayMethod = 'Cash' | 'Card';

export interface TripLine {
  key: string;
  time: string; // HH:mm
  kind: TripKind;
  fare: string; // what the passenger paid (completed) — typed text
  /** InDrive: "My income" on the trip screen — what the driver kept. */
  kept: string;
  /** InDrive: the fee % InDrive prints on the trip (e.g. "12.19"). */
  feePct: string;
  /** True while Fee % was worked out from My income (not typed). */
  feePctAuto: boolean;
  /** True while My income was worked out from Fee % (not typed). */
  keptAuto: boolean;
  km: string;
  cancelledBy: '' | 'rider' | 'driver';
  cancelFee: string;
  // Details (optional)
  open: boolean;
  endTime: string;
  pickup: string;
  pickupCoords?: { lat: number; lon: number };
  stops: Array<{ id: string; address: string; coords?: { lat: number; lon: number } }>;
  dropoff: string;
  dropoffCoords?: { lat: number; lon: number };
  kmTyped: boolean;
  payment: PayMethod | '';
  note: string;
}

export interface LineProblems {
  time?: string;
  endTime?: string;
  fare?: string;
  kept?: string;
  feePct?: string;
  cancelledBy?: string;
}

/**
 * Km from the picked addresses (pickup → stops → dropoff), same sum as "One trip with route".
 * Leaves the box alone once the person typed their own km.
 */
export function withAutoKm(line: TripLine): TripLine {
  if (line.kmTyped || !line.pickupCoords || !line.dropoffCoords) return line;
  const points = [line.pickupCoords, ...line.stops.flatMap((s) => (s.coords ? [s.coords] : [])), line.dropoffCoords];
  const km = calculateMultiLegRouteDistance(points);
  return km === null ? line : { ...line, km: km.toFixed(1) };
}

let seq = 0;
export function newLine(time = '', kind: TripKind = 'ride'): TripLine {
  seq += 1;
  return {
    key: `line_${Date.now().toString(36)}_${seq}`,
    time,
    kind,
    fare: '',
    kept: '',
    feePct: '',
    feePctAuto: false,
    keptAuto: false,
    km: '',
    cancelledBy: '',
    cancelFee: '',
    open: false,
    endTime: '',
    pickup: '',
    stops: [],
    dropoff: '',
    kmTyped: false,
    payment: '',
    note: '',
  };
}

/** Money typed as "1,200" / "J$1200" / "1200.50" → number (NaN when empty or not a number). */
export function money(text: string): number {
  const clean = String(text ?? '').replace(/[^0-9.]/g, '');
  if (!clean) return NaN;
  const v = Number(clean);
  return Number.isFinite(v) ? v : NaN;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Fee % typed: more than 0 and under 100, else NaN. */
export function feePct(line: Pick<TripLine, 'feePct'>): number {
  const pct = money(line.feePct);
  return pct > 0 && pct < 100 ? pct : NaN;
}

/**
 * Fee % and My income fill each other (InDrive only), never over a box the person typed:
 * - Fee % known, My income empty (or worked out) → My income = fare − fee (all off the InDrive balance).
 * - My income typed, Fee % empty (or worked out) → Fee % = (fare − income) ÷ fare.
 * When both were typed, neither changes: the gap is what the bonus paid.
 */
export function withAutoFee(line: TripLine): TripLine {
  const fare = money(line.fare);
  const pct = feePct(line);
  const kept = money(line.kept);
  if (!(fare > 0)) {
    return {
      ...line,
      ...(line.keptAuto ? { kept: '', keptAuto: false } : {}),
      ...(line.feePctAuto ? { feePct: '', feePctAuto: false } : {}),
    };
  }
  // A worked-out box empties again when the box it came from is emptied.
  if (line.keptAuto && (line.feePctAuto || !Number.isFinite(pct))) return withAutoFee({ ...line, kept: '', keptAuto: false });
  if (line.feePctAuto && !(kept >= 0 && kept < fare)) return withAutoFee({ ...line, feePct: '', feePctAuto: false });
  if (!line.feePctAuto && Number.isFinite(pct) && (line.keptAuto || !line.kept.trim())) {
    return { ...line, kept: round2(fare - (fare * pct) / 100).toFixed(2), keptAuto: true };
  }
  if (!line.keptAuto && kept >= 0 && kept < fare && (line.feePctAuto || !line.feePct.trim())) {
    return { ...line, feePct: String(round2(((fare - kept) / fare) * 100)), feePctAuto: true };
  }
  return line;
}

/** InDrive and the phone round to the cent differently; this much either way is still a match. */
const SLACK = 1;

export interface IndriveSplit {
  /** InDrive's whole fee (fare × %). */
  fee: number;
  pct: number;
  /** Part that came off the InDrive (top-up) balance: fare − My income ("I paid"). */
  fromBalance: number;
  /** Part the bonus balance paid: fee − fromBalance. */
  fromBonus: number;
}

/**
 * InDrive takes its fee from the bonus balance first and the rest from the InDrive balance.
 * From Fare, Fee % and My income: InDrive balance paid fare − income, the bonus paid the rest of the fee.
 * Null while it cannot be worked out yet (or the numbers cannot be right).
 */
export function indriveSplit(line: Pick<TripLine, 'fare' | 'kept' | 'feePct'> & { feePctAuto?: boolean }): IndriveSplit | null {
  const fare = money(line.fare);
  const kept = money(line.kept);
  if (!(fare > 0) || !(kept >= 0) || kept > fare) return null;
  const fromBalance = round2(fare - kept);
  // A % worked out from My income is rounded, so it says nothing about the bonus.
  const pct = line.feePctAuto ? NaN : feePct(line);
  if (!Number.isFinite(pct)) {
    // No % typed: the whole fee came off the InDrive balance (needs the % if the driver kept it all).
    if (fromBalance <= 0.005) return null;
    return { fee: fromBalance, pct: round2((fromBalance / fare) * 100), fromBalance, fromBonus: 0 };
  }
  const fee = round2((fare * pct) / 100);
  if (fromBalance > fee + SLACK) return null;
  return { fee: Math.max(fee, fromBalance), pct: round2(pct), fromBalance, fromBonus: round2(Math.max(0, fee - fromBalance)) };
}

/** A line nobody has typed into yet is skipped, not an error. */
export function isBlank(line: TripLine): boolean {
  // feePct is carried over from the last trip, so it does not count as typing.
  return !line.fare.trim() && !line.kept.trim() && !line.km.trim() && line.kind !== 'cancelled' && !line.note.trim()
    && !line.pickup.trim() && !line.dropoff.trim();
}

export function lineProblems(line: TripLine, platform: TripPlatform): LineProblems {
  const out: LineProblems = {};
  if (!/^\d{2}:\d{2}$/.test(line.time)) out.time = 'Type the pickup time';
  if (line.kind === 'cancelled') {
    if (!line.cancelledBy) out.cancelledBy = 'Pick who cancelled';
    return out;
  }
  // A dropoff "before" pickup reads as a 20-hour trip; real trips are far shorter.
  const took = minutesBetween(line.time, line.endTime);
  if (took !== undefined && took > MAX_TRIP_MINUTES) out.endTime = 'Dropoff is before pickup';
  const fare = money(line.fare);
  if (!(fare > 0)) out.fare = 'Type the fare';
  if (platform === 'InDrive') {
    const kept = money(line.kept);
    const pct = feePct(line);
    if (line.feePct.trim() && !Number.isFinite(pct)) out.feePct = 'Type the fee % InDrive shows';
    if (!line.kept.trim() || !(kept >= 0)) out.kept = 'Type My income from the InDrive app';
    else if (fare > 0 && kept > fare) out.kept = `More than the fare (J$${fare.toLocaleString('en-US')})`;
    else if (fare > 0 && kept >= fare - 0.005 && !Number.isFinite(pct)) out.feePct = 'Type the fee % InDrive shows';
    // A % worked out from My income is rounded, so it cannot prove My income too low.
    else if (fare > 0 && Number.isFinite(pct) && !line.feePctAuto) {
      const fee = round2((fare * pct) / 100);
      if (fare - kept > fee + SLACK) out.kept = `Too low — InDrive's fee is only J$${fee.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    }
  }
  return out;
}

export function hasProblems(p: LineProblems): boolean {
  return Object.keys(p).length > 0;
}

/** Longer than this between pickup and dropoff is a typing mistake (8:02 → 7:58). */
const MAX_TRIP_MINUTES = 6 * 60;

function minutesBetween(start: string, end: string): number | undefined {
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return undefined;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  return diff;
}

export function durationLabel(start: string, end: string): string | null {
  const m = minutesBetween(start, end);
  if (m === undefined) return null;
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${m % 60} min` : `${m} min`;
}

/** One grid line → the same input the old form produced, so tripFactory does the money. */
export function lineToInput(
  line: TripLine,
  ctx: { day: string; platform: TripPlatform; payment: PayMethod; vehicleId: string },
): ManualTripInput {
  const payment = (line.payment || ctx.payment) as PayMethod;
  const km = money(line.km);
  const base: ManualTripInput = {
    date: ctx.day,
    time: line.time,
    endTime: line.endTime || undefined,
    duration: line.endTime ? minutesBetween(line.time, line.endTime) : undefined,
    amount: 0,
    platform: ctx.platform as ManualTripInput['platform'],
    paymentMethod: payment,
    pickupLocation: line.pickup.trim(),
    dropoffLocation: line.dropoff.trim(),
    pickupCoords: line.pickupCoords,
    dropoffCoords: line.dropoffCoords,
    notes: line.note.trim(),
    distance: Number.isFinite(km) ? km : 0,
    vehicleId: ctx.vehicleId,
    route: [],
    stops: [],
    totalWaitTime: 0,
    resolutionMethod: 'manual',
    tripStatus: 'Completed',
    intermediateStops: line.stops.filter((s) => s.address.trim()),
  };
  if (line.kind === 'cancelled') {
    const fee = money(line.cancelFee);
    return {
      ...base,
      tripStatus: 'Cancelled',
      cancelledBy: line.cancelledBy || undefined,
      cancellationFee: Number.isFinite(fee) ? fee : 0,
      // What the trip would have paid, when typed (kept as the lost fare).
      amount: money(line.fare) > 0 ? money(line.fare) : 0,
    };
  }
  const fare = money(line.fare);
  const input: ManualTripInput = { ...base, amount: fare };
  if (ctx.platform === 'InDrive') {
    const f = indriveSplit(line);
    input.indriveNetIncome = money(line.kept);
    input.indriveServiceFee = f?.fee;
    input.indriveServiceFeePercent = f?.pct;
    if (f && f.fromBonus > 0.005 && f.fromBalance <= 0.005) {
      // The bonus balance paid the whole fee: the driver kept the whole fare.
      input.indriveNetIncome = fare;
      input.indriveFeePaidFrom = 'bonus';
    } else if (f && f.fromBonus > 0.005) {
      // The bonus paid part; the rest came off the InDrive balance.
      input.indriveBonusFee = f.fromBonus;
    }
    input.serviceCategory = line.kind === 'courier' ? 'courier' : 'ride';
  }
  return input;
}

export interface DayTotals {
  trips: number;
  cancelled: number;
  fares: number;
  /** Cancel fees on cancelled trips (not in `fares`). */
  cancelFees: number;
  fees: number;
  /** Part of `fees` InDrive took from the bonus balance. */
  bonusFees: number;
  kept: number;
  cash: number;
}

export function dayTotals(lines: TripLine[], platform: TripPlatform, payment: PayMethod): DayTotals {
  const t: DayTotals = { trips: 0, cancelled: 0, fares: 0, cancelFees: 0, fees: 0, bonusFees: 0, kept: 0, cash: 0 };
  for (const line of lines) {
    if (isBlank(line)) continue;
    const pay = line.payment || payment;
    if (line.kind === 'cancelled') {
      t.cancelled += 1;
      const fee = money(line.cancelFee);
      if (fee > 0) t.cancelFees += fee;
      if (pay === 'Cash' && fee > 0) t.cash += fee;
      continue;
    }
    t.trips += 1;
    const fare = money(line.fare);
    if (fare > 0) {
      t.fares += fare;
      if (pay === 'Cash') t.cash += fare;
    }
    if (platform === 'InDrive') {
      const f = indriveSplit(line);
      if (f) {
        t.fees += f.fee;
        t.bonusFees += f.fromBonus;
        t.kept += money(line.kept);
      }
    } else if (fare > 0) {
      t.kept += fare;
    }
  }
  for (const k of Object.keys(t) as Array<keyof DayTotals>) t[k] = round2(t[k]);
  return t;
}

/** Existing trip for this driver on the day: time (HH:mm) and fare. */
export interface ExistingTrip {
  time: string;
  amount: number;
}

/** Same driver, same day, same time and same fare — looks like it is already logged. */
export function looksLogged(line: TripLine, existing: ExistingTrip[]): boolean {
  if (line.kind === 'cancelled') return false;
  const fare = money(line.fare);
  if (!(fare > 0) || !line.time) return false;
  return existing.some((e) => e.time === line.time && Math.abs(e.amount - fare) < 0.005);
}

/** Next line starts at the previous line's time, so typing is quicker. */
export function nextLineTime(lines: TripLine[]): string {
  for (let i = lines.length - 1; i >= 0; i -= 1) if (lines[i].time) return lines[i].time;
  return '';
}

/** "7:15 AM" for an HH:mm value. */
export function timeLabel(hhmm: string): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

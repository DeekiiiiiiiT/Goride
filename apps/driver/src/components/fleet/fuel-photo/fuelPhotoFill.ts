/**
 * Fuel log, photos first (docs/fuel-log-offline-first-audit.md, FO-01/FO-05/FO-12/FO-13).
 *
 * A fill is a draft from the first photo until Save. Save turns it into one waiting-list item
 * (the only path to the server, online or not). Numbers are optional: the server reads the
 * photos (S5/S6). Pure — no storage, no network.
 */
import { gpsDoubt, type FillPhoto, type GpsEvidence, type PhotoSpot } from '@roam/fuel-core/fillGps';
import type { OfflineAction } from '../../../types/offline';

export type FuelPhotoPayment = 'rideshare_cash' | 'gas_card' | 'gas_card_and_cash';
export type FuelPhotoStep = 'odometer' | 'pay' | 'pump' | 'grade';

/** The screens of a fill, in order. A Gas Card fill has no pump photo. */
export function fuelSteps(payment?: FuelPhotoPayment): FuelPhotoStep[] {
  return payment === 'gas_card' ? ['odometer', 'pay', 'grade'] : ['odometer', 'pay', 'pump', 'grade'];
}

/** The step a saved draft opens on. Older app versions ended a Gas Card fill on a 'gascard' step. */
export function currentStep(d: { step: string; payment?: FuelPhotoPayment }): FuelPhotoStep {
  if (d.step === 'gascard') return 'grade';
  return fuelSteps(d.payment).find((s) => s === d.step) ?? 'pay';
}

/** What went in the tank. The driver taps it; the values are the ones the price rules read. */
export type FuelGrade = 'Gasoline_87' | 'Gasoline_90' | 'Diesel' | 'ULSD';
export const FUEL_GRADES: Array<{ id: FuelGrade; label: string }> = [
  { id: 'Gasoline_87', label: '87' },
  { id: 'Gasoline_90', label: '90' },
  { id: 'Diesel', label: 'Diesel' },
  { id: 'ULSD', label: 'ULSD' },
];

export interface FuelPhotoLocation {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: string;
  fixAt: string;
  ageS?: number;
  mock?: boolean;
  speed?: number;
  evidence?: GpsEvidence;
}

export interface FuelPhotoDraft {
  captureId: string;
  /** Time of the first photo (ISO). The fill's date and time come from this. */
  capturedAt: string;
  step: FuelPhotoStep;
  hasOdometerPhoto: boolean;
  hasPumpPhoto: boolean;
  odometerKm?: number;
  /** 'photo' = read from the photo; 'typed' = the driver typed it. */
  odometerSource?: 'photo' | 'typed';
  payment?: FuelPhotoPayment;
  total?: number;
  liters?: number;
  totalSource?: 'photo' | 'typed';
  grade?: FuelGrade;
  /** First reading after the screen opened: only used when no photo has one of its own. */
  location?: FuelPhotoLocation;
  /** Where the phone was at each photo (new drafts). */
  spots?: Partial<Record<FillPhoto, PhotoSpot>>;
  /** Why there is no location (shown to Fleet, never blocks). */
  locationMissingReason?: string;
  /** Gas Card + Cash: id of the card half, made once so re-sends reuse it. */
  splitCardEntryId?: string;
  savedAt: number;
}

export type FuelStation = {
  id: string;
  name: string;
  status?: string;
  location?: { lat?: number; lng?: number; radius?: number };
  geofenceRadius?: number;
};

/**
 * The verified station the fill was inside, for the office to see. Found by GPS alone: the driver is
 * never asked where they fuelled, and a doubtful location names no station (Roam checks it instead).
 */
export function stationInside(
  location: FuelPhotoLocation | undefined,
  stations: FuelStation[],
  distance: (aLat: number, aLng: number, bLat: number, bLng: number) => number,
): { id: string; name: string } | null {
  if (!location || gpsDoubt(location)) return null;
  let best: { id: string; name: string; d: number } | null = null;
  for (const s of stations) {
    if (s.status && s.status !== 'verified') continue;
    const lat = Number(s.location?.lat);
    const lng = Number(s.location?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const d = distance(location.lat, location.lng, lat, lng);
    if (d <= (Number(s.geofenceRadius ?? s.location?.radius) || 75) && (!best || d < best.d)) best = { id: s.id, name: s.name, d };
  }
  return best ? { id: best.id, name: best.name } : null;
}

/** Status chip on a fill in the fuel list (Stitch screen 8). */
export type FuelFillChip = 'on_phone' | 'sent' | 'read' | 'needs_look';

/**
 * Server photo-read state → chip. Fills without the new flow's state show no chip (the list keeps
 * its existing status), so old fills look as they did.
 */
export function fillChipForServerFill(photoReadStatus: unknown): FuelFillChip | null {
  const s = String(photoReadStatus ?? '');
  if (s === 'needs_look') return 'needs_look';
  if (s === 'read') return 'read';
  if (s === 'waiting') return 'sent';
  return null;
}

export function odometerBlobKey(captureId: string): string {
  return `fuel-photo-odo-${captureId}`;
}

export function pumpBlobKey(captureId: string): string {
  return `fuel-photo-pump-${captureId}`;
}

export function newFuelPhotoDraft(captureId: string, nowMs: number): FuelPhotoDraft {
  return {
    captureId,
    capturedAt: new Date(nowMs).toISOString(),
    step: 'odometer',
    hasOdometerPhoto: false,
    hasPumpPhoto: false,
    spots: {},
    savedAt: nowMs,
  };
}

function positive(n: unknown): number | undefined {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

/** "Next" on the odometer step: works once there is a photo (the reading is optional). */
export function canLeaveOdometerStep(d: FuelPhotoDraft): boolean {
  return d.hasOdometerPhoto;
}

/**
 * Drivers never type fuel numbers (owner, 12 Dec 2026). Only readings taken from the photos are
 * kept; anything else (e.g. a draft typed into before this change) is dropped, and the server
 * reads the photos instead.
 */
export function photoNumbersOnly(d: FuelPhotoDraft): FuelPhotoDraft {
  return {
    ...d,
    odometerKm: d.odometerSource === 'photo' ? d.odometerKm : undefined,
    ...(d.totalSource === 'photo' ? {} : { total: undefined, liters: undefined }),
  };
}

/**
 * "Save": Cash and Gas Card + Cash need the pump photo; Gas Card needs nothing more. The numbers
 * never block Save (driver offline P0.5): what the phone couldn't read, the server reads from the
 * photo — for Gas Card + Cash the two halves are made only once it has. The fuel grade is one tap,
 * and always needed.
 */
export function canSave(draft: FuelPhotoDraft): boolean {
  const d = photoNumbersOnly(draft);
  if (!d.hasOdometerPhoto || !d.payment || !d.grade) return false;
  if (d.payment === 'rideshare_cash' || d.payment === 'gas_card_and_cash') return d.hasPumpPhoto;
  return d.payment === 'gas_card';
}

/** J$ a litre, when both numbers are there. */
export function pricePerLitre(total?: number, liters?: number): number | undefined {
  const t = positive(total);
  const l = positive(liters);
  return t && l ? Math.round((t / l) * 100) / 100 : undefined;
}

export interface FuelPhotoContext {
  driverId: string;
  driverName?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  /** Gas Card: the card when the phone knows it. Without it the server attaches the card (FO-12). */
  cardId?: string;
}

function ymd(iso: string): string {
  // Local date of the photo, not UTC.
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function hms(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function shortDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * The fill's location: where the phone was at the pump photo (the odometer photo for a Gas Card
 * fill, which has no pump photo), with the proof for each photo so Roam can judge it.
 */
export function fillLocation(d: FuelPhotoDraft): FuelPhotoLocation | undefined {
  // A draft started on an older app version has one location and no spots: sent as it was.
  if (!d.spots) {
    if (!d.location) return undefined;
    const ageMs = Date.parse(d.capturedAt) - Date.parse(d.location.fixAt);
    return { ...d.location, ageS: Number.isFinite(ageMs) ? Math.max(0, Math.round(ageMs / 1000)) : d.location.ageS };
  }
  const wanted: FillPhoto = d.payment === 'gas_card' ? 'odometer' : 'pump';
  const { odometer } = d.spots;
  // A pump photo left over from another way of paying is not proof for a Gas Card fill.
  const pump = wanted === 'pump' ? d.spots.pump : undefined;
  const evidence: GpsEvidence = { v: 1, wanted, ...(odometer ? { odometer } : {}), ...(pump ? { pump } : {}) };
  const spot = evidence[wanted] ?? odometer;
  if (!spot) return d.location ? { ...d.location, evidence } : undefined;
  return {
    lat: spot.lat,
    lng: spot.lng,
    accuracy: spot.accuracy,
    timestamp: spot.fixAt,
    fixAt: spot.fixAt,
    ageS: Math.round(Math.abs(Date.parse(spot.photoAt) - Date.parse(spot.fixAt)) / 1000),
    ...(spot.mock ? { mock: true } : {}),
    ...(spot.speed != null ? { speed: spot.speed } : {}),
    evidence,
  };
}

type NewAction = Omit<OfflineAction, 'id' | 'timestamp' | 'retryCount'>;

/**
 * FO-05: Save → one waiting-list item. The item owns the draft's photos (they are deleted from the
 * phone only after the server confirms the item arrived).
 */
export function buildFuelPhotoQueueAction(
  draft: FuelPhotoDraft,
  ctx: FuelPhotoContext,
  station?: { id: string; name: string } | null,
): NewAction {
  const d = photoNumbersOnly(draft);
  const date = ymd(d.capturedAt);
  const time = hms(d.capturedAt);
  const odometer = positive(d.odometerKm);
  const odometerMethod = odometer == null ? undefined : d.odometerSource === 'photo' ? 'ai_verified' : 'manual_override';
  const location = fillLocation(d);
  const common = {
    captureId: d.captureId,
    capturedAt: d.capturedAt,
    photoFirst: true,
    odometerMethod,
    locationMetadata: location,
    locationMissingReason: location ? undefined : d.locationMissingReason,
    ...(d.grade ? { fuelType: d.grade, fuelGradeFrom: 'driver' } : {}),
    ...(station
      ? {
          driverClaim: { stationId: station.id, stationName: station.name, leftStation: false, minutesAgo: 0 },
          nearbyStationChip: station.name,
        }
      : {}),
  };

  if (d.payment === 'gas_card_and_cash') {
    // Both numbers or neither: a split is never saved with half a reading. 0 = "read it from the
    // photo" (the server keeps it as a pending split until its photo reader has both).
    const bothRead = !!positive(d.total) && !!positive(d.liters);
    const pumpTotal = bothRead ? positive(d.total)! : 0;
    const pumpLiters = bothRead ? positive(d.liters)! : 0;
    const fillGroupId = d.captureId;
    // Same shape as the current Gas Card + Cash screen (buildCashSplitMetadata / buildCardSplitMetadata).
    const cashMeta = { fillGroupId, splitRole: 'cash', splitPumpTotal: pumpTotal, splitVolumeOwner: true, awaitingCashStatement: true };
    const cardMeta = { fillGroupId, splitRole: 'card', splitPumpTotal: pumpTotal, splitVolumeOwner: false };
    return {
      type: 'SUBMIT_SPLIT_FUEL_FILL',
      payload: {
        fillGroupId,
        cashTransaction: {
          id: d.captureId,
          date,
          time,
          category: 'Fuel',
          type: 'Expense',
          status: 'Pending',
          description: 'Fuel (split — cash pending statement)',
          driverId: ctx.driverId,
          driverName: ctx.driverName,
          vehicleId: ctx.vehicleId,
          vehiclePlate: ctx.vehiclePlate,
          amount: 0,
          paymentMethod: 'RideShare Cash',
          odometer,
          metadata: {
            ...common,
            ...cashMeta,
            fuelVolume: pumpLiters,
            pricePerLiter: pricePerLitre(pumpTotal, pumpLiters),
            paymentSource: 'rideshare_cash',
          },
        },
        cardFuelEntry: {
          id: d.splitCardEntryId || `${d.captureId.slice(0, 24)}card00000000`,
          date,
          time,
          ...(ctx.cardId ? { cardId: ctx.cardId } : {}),
          vehicleId: ctx.vehicleId,
          driverId: ctx.driverId,
          driverName: ctx.driverName,
          amount: 0,
          liters: 0,
          odometer,
          type: 'Manual_Entry',
          ...(d.grade ? { fuelType: d.grade } : {}),
          entryMode: 'Anchor',
          paymentSource: 'Gas_Card',
          entrySource: 'driver-portal',
          reconciliationStatus: 'Pending',
          metadata: {
            ...common,
            ...cardMeta,
            awaitingCardStatement: true,
            paymentSource: 'company_card',
            countsInFuelSpend: false,
            countsInFuelVolume: false,
          },
        },
        odometerBlobKey: d.hasOdometerPhoto ? odometerBlobKey(d.captureId) : undefined,
        receiptBlobKey: d.hasPumpPhoto ? pumpBlobKey(d.captureId) : undefined,
        odometerFileName: 'odometer.jpg',
        receiptFileName: 'pump.jpg',
        odometerMimeType: 'image/jpeg',
        receiptMimeType: 'image/jpeg',
        label: `Fuel · Gas Card + Cash · ${shortDay(d.capturedAt)}`,
      },
    } as NewAction;
  }

  if (d.payment === 'gas_card') {
    const id = d.captureId;
    return {
      type: 'SUBMIT_GAS_CARD_ANCHOR',
      payload: {
        fuelEntry: {
          id,
          date,
          time,
          ...(ctx.cardId ? { cardId: ctx.cardId } : {}),
          vehicleId: ctx.vehicleId,
          driverId: ctx.driverId,
          amount: 0,
          liters: positive(d.liters) ?? 0,
          odometer,
          type: 'Manual_Entry',
          ...(d.grade ? { fuelType: d.grade } : {}),
          entryMode: 'Anchor',
          paymentSource: 'Gas_Card',
          entrySource: 'driver-portal',
          reconciliationStatus: 'Pending',
          metadata: {
            ...common,
            awaitingCardStatement: true,
            paymentSource: 'company_card',
            countsInFuelSpend: false,
            countsInFuelVolume: false,
          },
        },
        odometerBlobKey: d.hasOdometerPhoto ? odometerBlobKey(d.captureId) : undefined,
        odometerFileName: 'odometer.jpg',
        odometerMimeType: 'image/jpeg',
        label: `Fuel · Gas Card · ${shortDay(d.capturedAt)}`,
      },
    } as NewAction;
  }

  const total = positive(d.total);
  const liters = positive(d.liters);
  return {
    type: 'SUBMIT_FUEL_EXPENSE',
    payload: {
      transaction: {
        id: d.captureId,
        date,
        time,
        type: 'Expense',
        category: 'Fuel',
        status: 'Pending',
        driverId: ctx.driverId,
        driverName: ctx.driverName,
        vehicleId: ctx.vehicleId,
        vehiclePlate: ctx.vehiclePlate,
        description: 'Fuel',
        paymentMethod: 'RideShare Cash',
        // No total yet = the server reads it from the pump photo (S5).
        ...(total ? { amount: -total } : {}),
        odometer,
        metadata: {
          ...common,
          fuelVolume: liters,
          pricePerLiter: pricePerLitre(total, liters),
          paymentSource: 'rideshare_cash',
          numbersFrom: total ? d.totalSource ?? 'typed' : undefined,
          needsLogReview: odometerMethod && odometerMethod !== 'ai_verified' ? true : undefined,
          logReviewReason: odometerMethod === 'manual_override' ? 'Odometer typed by the driver' : undefined,
        },
      },
      odometerBlobKey: d.hasOdometerPhoto ? odometerBlobKey(d.captureId) : undefined,
      receiptBlobKey: d.hasPumpPhoto ? pumpBlobKey(d.captureId) : undefined,
      odometerFileName: 'odometer.jpg',
      receiptFileName: 'pump.jpg',
      odometerMimeType: 'image/jpeg',
      receiptMimeType: 'image/jpeg',
      label: `Fuel · ${shortDay(d.capturedAt)}`,
    },
  } as NewAction;
}

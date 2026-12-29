import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Car, CheckCircle2, Clock, Route, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ManualTripInput } from '../../utils/tripFactory';
import { CLOSED_WEEK_TRIP_MESSAGE, isClosedWeekSaveError } from '../../utils/closedWeekTrip';
import type { RoutePoint, TripStop } from '../../types/tripSession';
import type { RouteGap, TripDistanceInfo } from '../../utils/tripRoute';

const LIVE_TRIP_PLATFORM = 'Roam' as const;
const LIVE_TRIP_PAYMENT = 'Cash' as const;

export type TripFareInitialData = {
  date: string;
  time: string;
  endTime?: string;
  duration?: number;
  pickupLocation?: string;
  endLocation?: string;
  pickupCoords?: { lat: number; lon: number };
  dropoffCoords?: { lat: number; lon: number };
  distance?: number;
  distanceEstimated?: boolean;
  distanceInfo?: TripDistanceInfo;
  roadGaps?: RouteGap[];
  route?: RoutePoint[];
  stops?: TripStop[];
  totalWaitTime?: number;
  resolutionMethod?: 'instant' | 'background' | 'manual' | 'pending';
  geocodeError?: string;
  isOffline?: boolean;
  /** P1.3: fixed at Start (older drafts get one when saved). */
  tripId?: string;
  startedAt?: string;
  vehicleId?: string | null;
};

type TripFareDialogProps = {
  open: boolean;
  onClose: () => void;
  initialData?: TripFareInitialData;
  defaultVehicleId?: string;
  /** "Toyota Roomy · 5138KT" (saved copy) — a read-out row only. */
  carLabel?: string | null;
  onSubmit: (data: ManualTripInput) => Promise<void>;
};

/** Fare entry after Complete — plain portal, no Radix Dialog (prevents grey-screen freeze). */
export function TripFareDialog({
  open,
  onClose,
  initialData,
  defaultVehicleId,
  carLabel = null,
  onSubmit,
}: TripFareDialogProps) {
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setLoading(false);
  }, [open, initialData]);

  // Escape = the X: the launcher asks "Discard this trip?" while the draft is unsaved.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onClose]);

  const handleSave = async () => {
    if (!initialData) {
      toast.error('Enter a fare amount');
      return;
    }
    const fare = parseFloat(amount);
    if (!fare || fare <= 0) {
      toast.error('Enter a fare amount');
      return;
    }

    const payload: ManualTripInput = {
      date: initialData.date,
      time: initialData.time,
      endTime: initialData.endTime,
      duration: initialData.duration,
      amount: fare,
      platform: LIVE_TRIP_PLATFORM,
      paymentMethod: LIVE_TRIP_PAYMENT,
      pickupLocation: initialData.pickupLocation,
      dropoffLocation: initialData.endLocation,
      pickupCoords: initialData.pickupCoords,
      dropoffCoords: initialData.dropoffCoords,
      distance: initialData.distance,
      distanceEstimated: initialData.distanceEstimated,
      distanceInfo: initialData.distanceInfo,
      route: initialData.route,
      stops: initialData.stops,
      totalWaitTime: initialData.totalWaitTime,
      vehicleId: defaultVehicleId || '',
      isLiveRecorded: true,
      resolutionMethod: initialData.resolutionMethod,
      geocodeError: initialData.geocodeError,
      tripStatus: 'Completed',
    };

    try {
      setLoading(true);
      setSaveError('');
      await onSubmit(payload);
      onClose();
    } catch (err) {
      if (isClosedWeekSaveError(err)) setSaveError(CLOSED_WEEK_TRIP_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const parsed = parseFloat(amount) || 0;

  const clock = (hhmm?: string) => {
    if (!hhmm) return '';
    const [h, m] = hhmm.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };

  // Stitch enter_fare_received_fare_sheet. Plain portal, no Radix (prevents the grey-screen freeze).
  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col justify-end" role="presentation">
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-black/55 backdrop-blur-sm" aria-label="Close" onClick={() => !loading && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trip-fare-title"
        className="ck-canvas relative mx-auto w-full max-w-lg rounded-t-3xl border-t border-[var(--ck-glass-border)] px-5 pb-[max(1rem,var(--safe-b))] pt-3"
      >
        <div className="mx-auto h-1.5 w-12 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
        <div className="mt-2 flex items-center justify-between gap-3">
          <h2 id="trip-fare-title" className="ck-head text-[26px] font-bold ck-text">
            Enter fare received
          </h2>
          <button type="button" onClick={onClose} disabled={loading} aria-label="Close" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-text">
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>

        <label className="mt-3 block">
          <span className="text-[14px] font-medium ck-muted">Fare received</span>
          <span className="ck-glass mt-2 flex h-16 items-center gap-2 rounded-2xl px-4 focus-within:border-[var(--ck-mint)]">
            <span className="ck-num text-[20px] ck-muted" aria-hidden>
              J$
            </span>
            <input
              id="trip-fare-amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              autoFocus
              placeholder="0.00"
              className="ck-num min-w-0 flex-1 bg-transparent text-[26px] font-bold ck-text outline-none placeholder:text-[var(--ck-helper)] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && parsed > 0 && !loading) void handleSave();
              }}
            />
          </span>
        </label>
        {saveError ? (
          <p className="mt-2 text-sm font-medium ck-gold" role="alert">
            {saveError}
          </p>
        ) : null}

        <ul className="ck-glass mt-4 divide-y divide-[var(--ck-glass-border)]">
          {initialData?.time ? (
            <li className="flex min-h-12 items-center justify-between px-4 text-[15px] ck-text">
              Started {clock(initialData.time)}
              <Clock className="h-5 w-5 ck-accent" aria-hidden />
            </li>
          ) : null}
          {initialData?.endTime ? (
            <li className="flex min-h-12 items-center justify-between px-4 text-[15px] ck-text">
              Ended {clock(initialData.endTime)}
              <CheckCircle2 className="h-5 w-5 ck-accent" aria-hidden />
            </li>
          ) : null}
          {initialData?.distance != null ? (
            <li className="flex min-h-12 items-center justify-between px-4 text-[15px] ck-text">
              {initialData.distanceEstimated ? 'About ' : ''}
              {initialData.distance.toFixed(1)} km
              <Route className="h-5 w-5 ck-accent" aria-hidden />
            </li>
          ) : null}
          {carLabel ? (
            <li className="flex min-h-12 items-center justify-between px-4 text-[15px] ck-text">
              {carLabel}
              <Car className="h-5 w-5 ck-muted" aria-hidden />
            </li>
          ) : null}
        </ul>

        <span className="sr-only" aria-live="polite">
          {loading ? 'Saving trip' : ''}
        </span>
        <button
          type="button"
          className="ck-btn ck-btn-primary mt-5 w-full"
          disabled={loading || parsed <= 0}
          onClick={() => void handleSave()}
        >
          {loading ? 'Saving…' : 'Save trip'}
        </button>
      </div>
    </div>,
    document.body,
  );
}

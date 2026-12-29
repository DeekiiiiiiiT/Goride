import { MapPinOff } from 'lucide-react';
import type { TripTrackingState } from '../../hooks/useTripTracker';

/** On the trip map: is the route being recorded? Location off is a button that opens the phone's setting. */
export function TripRecordingChip({ state, onTurnOn }: { state: TripTrackingState; onTurnOn: () => void }) {
  if (state === 'off') return null;
  if (state === 'location_off') {
    return (
      <button type="button" onClick={onTurnOn} className="ck-btn ck-btn-primary absolute inset-x-3 bottom-3 z-[1000] gap-2">
        <MapPinOff className="h-5 w-5" aria-hidden />
        Turn on location
      </button>
    );
  }
  const recording = state === 'recording';
  return (
    <span
      role="status"
      className="ck-canvas absolute bottom-3 left-3 z-[1000] inline-flex items-center gap-2 rounded-full border border-[var(--ck-glass-border)] px-3 py-1.5 text-[13px] font-medium ck-text"
    >
      <span
        className="h-2.5 w-2.5 rounded-full motion-safe:animate-pulse"
        style={{ background: recording ? 'var(--ck-mint)' : 'var(--ck-gold)' }}
        aria-hidden
      />
      {recording ? 'Recording route' : 'Finding you…'}
    </span>
  );
}

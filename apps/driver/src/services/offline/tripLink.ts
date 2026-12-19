/**
 * P1.3 (plan 5.4 "What is saved"): a cash toll saved during, or just after, a Start Trip trip that
 * is not sent yet names that trip, so the trip always reaches the fleet first.
 */
import type { OfflineAction } from '../../types/offline';

const JUST_FINISHED_MS = 3 * 60 * 60 * 1000;

function tripIdIn(key: string): string | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as { tripId?: unknown; isActive?: unknown; status?: unknown };
    if (key === 'current_trip_session' && !(v.isActive || (v.status && v.status !== 'IDLE'))) return null;
    return typeof v.tripId === 'string' && v.tripId ? v.tripId : null;
  } catch {
    return null;
  }
}

/** The trip on the screen that is not saved yet (running, or waiting for its fare). */
export function unsavedTripIds(): Set<string> {
  const ids = new Set<string>();
  const run = tripIdIn('current_trip_session');
  const fare = tripIdIn('pending_fare_trip');
  if (run) ids.add(run);
  if (fare) ids.add(fare);
  return ids;
}

/** `local:trip:<id>` or undefined when the toll stands alone. */
export function tollDependsOn(items: OfflineAction[], now = Date.now()): string | undefined {
  const live = tripIdIn('current_trip_session') ?? tripIdIn('pending_fare_trip');
  if (live) return `local:trip:${live}`;
  const unsent = items
    .filter(
      (i) =>
        i.type === 'SUBMIT_MANUAL_TRIP' &&
        (i.outboxState === undefined || i.outboxState === 'waiting' || i.outboxState === 'needs_look') &&
        now - i.timestamp < JUST_FINISHED_MS,
    )
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  return unsent ? `local:trip:${unsent.id}` : undefined;
}

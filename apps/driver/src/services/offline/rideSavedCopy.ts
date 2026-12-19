/**
 * Driver offline L5 (docs/driver-offline-plan.md 6, G2-19): the last active ride, kept on this phone
 * for 12 hours so a driver who reopens the app with no signal still sees that a ride exists.
 * Read-only: no chat, no route line, no rider PIN. Nothing here moves a ride on or settles it.
 */
import type { RideRequestRow } from '@roam/types/rides';
import { getSnapshot, putSnapshot, snapshotKey } from './driverOfflineDb';
import { getOfflineOwner, onOfflineOwnerChange } from './offlineOwner';

export const ACTIVE_RIDE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

const key = (owner: string) => snapshotKey(owner, null, 'active-ride', {});

export function rideForSaving(ride: RideRequestRow): RideRequestRow {
  const {
    route_polyline_encoded: _route,
    verification_pin: _pin,
    last_driver_lat: _lat,
    last_driver_lng: _lng,
    ...rest
  } = ride as RideRequestRow & Record<string, unknown>;
  const out: Record<string, unknown> = { ...rest };
  for (const k of Object.keys(out)) if (k.startsWith('last_driver_') || k.includes('chat')) delete out[k];
  return out as unknown as RideRequestRow;
}

let lastSavedAt: number | null = null;
/** What was last written, so an unchanged ride is not written again on every update. */
let lastWritten: { owner: string; text: string; at: number } | null = null;
/** An unchanged ride is written again at most this often (keeps its "Last updated" honest). */
export const UNCHANGED_RIDE_REWRITE_MS = 60_000;
// Sign-out wipes the copy: the next save must write it again, changed or not.
onOfflineOwnerChange(() => {
  lastWritten = null;
});

/** Saved every time the app's active ride changes; `null` (no ride) is saved too, so an ended ride never comes back. */
export async function saveActiveRide(ride: RideRequestRow | null, now = Date.now()): Promise<void> {
  const owner = getOfflineOwner();
  if (!owner) return;
  lastSavedAt = now;
  const data = { ride: ride ? rideForSaving(ride) : null };
  const text = JSON.stringify(data);
  if (lastWritten && lastWritten.owner === owner && lastWritten.text === text && now - lastWritten.at < UNCHANGED_RIDE_REWRITE_MS) {
    return;
  }
  lastWritten = { owner, text, at: now };
  await putSnapshot({
    owner,
    org: null,
    key: key(owner),
    data,
    maxAgeMs: ACTIVE_RIDE_MAX_AGE_MS,
    now,
  }).catch(() => undefined);
}

/** The saved ride and when it was saved; nothing once it is older than 12 hours. */
export async function loadActiveRide(now = Date.now()): Promise<{ ride: RideRequestRow | null; updatedAt: number } | undefined> {
  const owner = getOfflineOwner();
  if (!owner) return undefined;
  try {
    const rec = await getSnapshot<{ ride: RideRequestRow | null }>(owner, key(owner));
    if (!rec || now > rec.expiresAt) return undefined;
    return { ride: rec.data.ride, updatedAt: rec.updatedAt };
  } catch {
    return undefined;
  }
}

/** When the ride on screen was last confirmed by the server (this session), for "Last updated …". */
export const activeRideSavedAt = () => lastSavedAt;
export const setActiveRideSavedAt = (t: number | null) => {
  lastSavedAt = t;
};

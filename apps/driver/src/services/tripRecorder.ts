/**
 * The phone's own trip recorder (TripRecorderService on Android, TripRecorderPlugin on iPhone). It keeps the
 * route in a file on the phone while the screen is locked or another app is in front; the page only reads it.
 */
import { registerPlugin } from '@capacitor/core';
import { getNativeGeolocation, isNativeCapacitorPlatform } from '@roam/types';
import type { RoutePoint } from '../types/tripSession';

export type RecorderRead = {
  points: RoutePoint[];
  /** Ask from here next time. */
  next: number;
  recording: boolean;
  locationOn: boolean;
  allowed: boolean;
};

type TripRecorderPlugin = {
  start(o: { tripId: string; startedAt: number }): Promise<void>;
  getPoints(o: { tripId: string; after: number }): Promise<RecorderRead>;
  discard(o: { tripId?: string }): Promise<void>;
  askNotifications(): Promise<void>;
};

const TripRecorder = registerPlugin<TripRecorderPlugin>('TripRecorder');

export const hasTripRecorder = (): boolean => isNativeCapacitorPlatform();

/** Asks for the location permission when it is missing, then starts (or carries on) recording this trip. */
export async function startTripRecorder(tripId: string, startedAt: number, ask: boolean): Promise<void> {
  if (ask) {
    // The plugin refuses this question while the phone's location is off: the recorder starts anyway and waits for it.
    try {
      const Geo = await getNativeGeolocation();
      const perm = await Geo?.checkPermissions();
      if (Geo && perm?.location !== 'granted' && perm?.location !== 'limited') await Geo.requestPermissions();
    } catch {
      /* start() below says whether it may record */
    }
  }
  await TripRecorder.start({ tripId, startedAt });
  if (ask) {
    // Android 13+: asked after recording has begun, so the question never costs any route.
    await TripRecorder.askNotifications().catch(() => undefined);
    // Put the notification up again, now that it may be shown.
    await TripRecorder.start({ tripId, startedAt });
  }
}

export const readTripRecorder = (tripId: string, after: number): Promise<RecorderRead> => TripRecorder.getPoints({ tripId, after });

let stops = 0;
/** Goes up each time recording is stopped: a trip screen still closing must not start it again. */
export const recorderStops = (): number => stops;

/** Stops and deletes one trip's points, or everything (sign-out, no trip running). Never throws. */
export async function discardTripRecorder(tripId?: string): Promise<void> {
  stops += 1;
  if (!hasTripRecorder()) return;
  await TripRecorder.discard(tripId ? { tripId } : {}).catch(() => undefined);
}

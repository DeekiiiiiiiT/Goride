import { gpsLogFor, type GpsLog, type GpsReading, type PhotoTimes } from '@roam/fuel-core/fillGps';
import { listenForReadings, type PhoneFix } from '@roam/fuel-core/gpsListener';

/**
 * Where the car stood while a fill was logged. The phone only collects; Roam's server judges.
 * Readings stay in memory while Log fuel is open: only the ones near the photo and the numbers go with the fill.
 */
const none = (error: string): PhoneFix => ({ lat: null, lng: null, accuracy: null, timestamp: null, error });
function watch(onFix: (fix: PhoneFix) => void, sharp = true): () => void {
  if (!navigator.geolocation) { onFix(none('Geolocation not supported')); return () => undefined; }
  const id = navigator.geolocation.watchPosition(
    (p) => onFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, timestamp: p.timestamp, error: null }),
    (e) => onFix(none(e.code === e.PERMISSION_DENIED ? 'Location permission denied' : 'No location')),
    { enableHighAccuracy: sharp, timeout: 12_000, maximumAge: 0 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** The last minute with the numbers, and the camera's few seconds. */
const NUMBERS_MS = 60_000, CAMERA_MS = 15_000, KEEP = 900;
export function fuelSpot() {
  const opened = Date.now(); let readings: GpsReading[] = [], photo: PhotoTimes | undefined, numbers = 0;
  const stop = listenForReadings((r) => { readings = [...readings.slice(-KEEP), r]; }, () => undefined, watch);
  return {
    stop,
    photoTaken: () => { const now = Date.now(); photo = { opened: Math.max(opened, now - CAMERA_MS), taken: now }; },
    /** The photo was thrown away and the number typed. */
    photoGone: () => { photo = undefined; },
    numbersOpen: () => { numbers = numbers || Date.now(); },
    log: (): GpsLog => { const now = Date.now(); return gpsLogFor(readings, { ...(photo ? { odometer: photo } : {}), pump: { opened: Math.max(numbers || opened, now - NUMBERS_MS), taken: now } }); },
  };
}

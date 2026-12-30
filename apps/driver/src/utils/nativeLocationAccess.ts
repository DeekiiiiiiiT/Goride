import { Capacitor } from '@capacitor/core';
import {
  checkGeolocationGranted,
  getNativeGeolocation,
  isNativeCapacitorPlatform,
  requestGeolocationPermission,
} from '@roam/types';

/** @capacitor/geolocation's code for "location services are off" (GeolocationErrors, Android and iPhone). */
const isLocationSwitchedOff = (e: unknown) => (e as { code?: string } | null)?.code === 'OS-PLUG-GLOC-0007';

export type DriverLocationAccessResult = 'granted' | 'denied_needs_settings' | 'gps_off' | 'unsupported';

export async function ensureDriverLocationAccess(): Promise<DriverLocationAccessResult> {
  if (!isNativeCapacitorPlatform()) {
    const state = await requestGeolocationPermission();
    return state === 'granted' ? 'granted' : 'denied_needs_settings';
  }

  const Geo = await getNativeGeolocation();
  if (!Geo) return 'unsupported';
  let perm: Awaited<ReturnType<typeof Geo.checkPermissions>>;
  try {
    perm = await Geo.checkPermissions();
    if (perm.location !== 'granted' && perm.location !== 'limited') {
      perm = await Geo.requestPermissions();
    }
  } catch (e) {
    // The plugin does not even answer about the permission while the phone's location is switched off.
    if (isLocationSwitchedOff(e)) return 'gps_off';
    throw e;
  }

  if (perm.location !== 'granted' && perm.location !== 'limited') {
    return 'denied_needs_settings';
  }

  try {
    await Geo.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 10000,
    });
    return 'granted';
  } catch {
    const recheck = await checkGeolocationGranted();
    if (recheck !== 'granted') return 'denied_needs_settings';
    // Permission granted; GPS fix may still be warming up.
    return 'granted';
  }
}

export type DriverGeolocationFix = {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  timestamp: number | null;
  error: string | null;
  /** Android mock-location flag when the platform exposes it. */
  mock?: boolean;
  /** Metres a second, when the phone knows it. */
  speed?: number | null;
};

/** Geolocation options — local type avoids DOM PositionOptions lib gaps in tsc. */
type FuelGeoOptions = {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
};

/** Prefer a fresh high-accuracy fix; fall back to low-accuracy if canopy/timeout. */
const FUEL_GPS_HIGH_ACCURACY: FuelGeoOptions = {
  enableHighAccuracy: true,
  timeout: 12000,
  maximumAge: 10000,
};

const FUEL_GPS_LOW_ACCURACY: FuelGeoOptions = {
  enableHighAccuracy: false,
  timeout: 25000,
  maximumAge: 10000,
};

/** What @capacitor/geolocation 7 answers with (GeolocationErrors, Android and iPhone). */
const NATIVE_GEO_ERRORS: Record<string, string> = {
  'OS-PLUG-GLOC-0002': 'Location information unavailable',
  'OS-PLUG-GLOC-0003': 'Location permission denied',
  'OS-PLUG-GLOC-0007': 'Location is switched off',
  'OS-PLUG-GLOC-0008': 'Location permission denied',
  // "denied" matters: the fuel listener stops on it, so Android's "turn on location" box is not shown again and again.
  'OS-PLUG-GLOC-0009': 'Turning on location was denied',
  'OS-PLUG-GLOC-0010': 'Location request timed out',
};

export function mapNativeGeoError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  return (code && NATIVE_GEO_ERRORS[code]) || `Failed to get location${code ? ` (${code})` : ''}`;
}

/** Prefer plugin/browser fix time; never invent wall-clock as the measurement time. */
function fixTimestampMs(raw: number | undefined | null): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  return Date.now();
}

function readMockFlag(pos: { coords?: Record<string, unknown> }): boolean | undefined {
  const coords = pos?.coords || {};
  // Capacitor Geolocation rarely exposes a mock flag — leave unset when unknown.
  // Never invent mock:false; callers must preserve mock when present (Retry GPS included).
  if (typeof coords.isFromMockProvider === 'boolean') return coords.isFromMockProvider;
  if (typeof coords.mocked === 'boolean') return coords.mocked;
  return undefined;
}

async function readNativeFix(
  Geo: NonNullable<Awaited<ReturnType<typeof getNativeGeolocation>>>,
  opts: FuelGeoOptions,
): Promise<DriverGeolocationFix> {
  return fixOf((await Geo.getCurrentPosition(opts)) as unknown as GeolocationPosition);
}

function fixOf(pos: GeolocationPosition): DriverGeolocationFix {
  const mock = readMockFlag(pos as unknown as { coords?: Record<string, unknown> });
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracy: pos.coords.accuracy ?? null,
    speed: pos.coords.speed ?? null,
    timestamp: fixTimestampMs(pos.timestamp),
    error: null,
    ...(mock !== undefined ? { mock } : {}),
  };
}

function browserGeoError(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) return 'Location permission denied';
  if (error.code === error.POSITION_UNAVAILABLE) return 'Location information unavailable';
  if (error.code === error.TIMEOUT) return 'Location request timed out';
  return 'Failed to get location';
}

function readBrowserFix(opts: FuelGeoOptions): Promise<DriverGeolocationFix> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(fixOf(position)),
      (error) => resolve({ lat: null, lng: null, accuracy: null, timestamp: null, error: browserGeoError(error) }),
      opts,
    );
  });
}

/**
 * Fuel GPS lock: high-accuracy first (maxAge ≤ 10s), then low-accuracy fallback.
 * `timestamp` is the real fix time from the plugin/browser when available.
 */
export async function readDriverGeolocationFix(
  options?: FuelGeoOptions,
): Promise<DriverGeolocationFix> {
  // Explicit caller options skip the dual-attempt path (tests / probes).
  if (options) {
    if (isNativeCapacitorPlatform()) {
      const Geo = await getNativeGeolocation();
      if (!Geo) {
        return { lat: null, lng: null, accuracy: null, timestamp: null, error: 'Geolocation not supported' };
      }
      let perm = await Geo.checkPermissions();
      if (perm.location !== 'granted' && perm.location !== 'limited') {
        perm = await Geo.requestPermissions();
      }
      if (perm.location !== 'granted' && perm.location !== 'limited') {
        return { lat: null, lng: null, accuracy: null, timestamp: null, error: 'Location permission denied' };
      }
      try {
        return await readNativeFix(Geo, { ...FUEL_GPS_HIGH_ACCURACY, ...options });
      } catch (err) {
        return { lat: null, lng: null, accuracy: null, timestamp: null, error: mapNativeGeoError(err) };
      }
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return { lat: null, lng: null, accuracy: null, timestamp: null, error: 'Geolocation not supported' };
    }
    return readBrowserFix({ ...FUEL_GPS_HIGH_ACCURACY, ...options });
  }

  if (isNativeCapacitorPlatform()) {
    const Geo = await getNativeGeolocation();
    if (!Geo) {
      return { lat: null, lng: null, accuracy: null, timestamp: null, error: 'Geolocation not supported' };
    }

    let perm = await Geo.checkPermissions();
    if (perm.location !== 'granted' && perm.location !== 'limited') {
      perm = await Geo.requestPermissions();
    }
    if (perm.location !== 'granted' && perm.location !== 'limited') {
      return { lat: null, lng: null, accuracy: null, timestamp: null, error: 'Location permission denied' };
    }

    try {
      return await readNativeFix(Geo, FUEL_GPS_HIGH_ACCURACY);
    } catch {
      try {
        return await readNativeFix(Geo, FUEL_GPS_LOW_ACCURACY);
      } catch (err) {
        return { lat: null, lng: null, accuracy: null, timestamp: null, error: mapNativeGeoError(err) };
      }
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { lat: null, lng: null, accuracy: null, timestamp: null, error: 'Geolocation not supported' };
  }

  const high = await readBrowserFix(FUEL_GPS_HIGH_ACCURACY);
  if (high.lat != null && high.lng != null) return high;
  return readBrowserFix(FUEL_GPS_LOW_ACCURACY);
}

/**
 * Every location the phone makes, about one every 2 seconds, until the returned function is called.
 * One open request keeps the GPS awake, so readings settle and come while the camera is open.
 */
export function watchDriverGeolocation(onFix: (fix: DriverGeolocationFix) => void, sharp = true): () => void {
  const failed = (error: string) => onFix({ lat: null, lng: null, accuracy: null, timestamp: null, error });
  let stopped = false;
  let stop = () => undefined as void;

  if (!isNativeCapacitorPlatform()) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      failed('Geolocation not supported');
      return stop;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => onFix(fixOf(p)),
      (e) => failed(browserGeoError(e)),
      { enableHighAccuracy: sharp, timeout: 12_000, maximumAge: 0 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }

  void (async () => {
    const Geo = await getNativeGeolocation();
    if (!Geo) return failed('Geolocation not supported');
    try {
      let perm = await Geo.checkPermissions();
      if (perm.location !== 'granted' && perm.location !== 'limited') perm = await Geo.requestPermissions();
      if (stopped) return;
      if (perm.location !== 'granted' && perm.location !== 'limited') return failed('Location permission denied');
      // On Android `timeout` is how often a location is asked for, not a limit. Every second: Android gives none
      // while the camera is on top, so a quick fill has only the few seconds between the photos.
      const every = Capacitor.getPlatform() === 'android' ? 1_000 : 12_000;
      const id = await Geo.watchPosition(
        { enableHighAccuracy: sharp, timeout: every, maximumAge: 0, minimumUpdateInterval: 1_000 },
        (pos, err) => {
          if (stopped) return;
          if (pos) onFix(fixOf(pos as unknown as GeolocationPosition));
          else failed(mapNativeGeoError(err));
        },
      );
      const clear = () => void Geo.clearWatch({ id }).catch(() => undefined);
      if (stopped) clear();
      else stop = clear;
    } catch (err) {
      if (!stopped) failed(mapNativeGeoError(err));
    }
  })();
  return () => {
    stopped = true;
    stop();
  };
}

export type DriverPosition = {
  lat: number;
  lng: number;
  heading?: number | null;
};

export async function readCurrentDriverPosition(): Promise<DriverPosition | null> {
  if (isNativeCapacitorPlatform()) {
    const Geo = await getNativeGeolocation();
    if (!Geo) return null;
    try {
      const pos = await Geo.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 10000,
      });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        heading: pos.coords.heading,
      };
    } catch {
      return null;
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) return null;

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading: pos.coords.heading,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 },
    );
  });
}

export async function openRoamDriverAppSettings(): Promise<void> {
  if (!isNativeCapacitorPlatform()) return;
  try {
    const { NativeSettings, AndroidSettings, IOSSettings } = await import('capacitor-native-settings');
    await NativeSettings.open({ optionAndroid: AndroidSettings.ApplicationDetails, optionIOS: IOSSettings.App });
  } catch (e) {
    console.warn('openRoamDriverAppSettings failed', e);
  }
}

export async function openAndroidLocationSettings(): Promise<void> {
  if (!isNativeCapacitorPlatform()) return;
  try {
    const { NativeSettings, AndroidSettings, IOSSettings } = await import('capacitor-native-settings');
    await NativeSettings.open({ optionAndroid: AndroidSettings.Location, optionIOS: IOSSettings.App });
  } catch (e) {
    console.warn('openAndroidLocationSettings failed', e);
  }
}

export async function promptDriverLocationAccess(): Promise<DriverLocationAccessResult> {
  const result = await ensureDriverLocationAccess();
  if (result === 'denied_needs_settings') {
    await openRoamDriverAppSettings();
  } else if (result === 'gps_off') {
    await openAndroidLocationSettings();
  }
  return result;
}

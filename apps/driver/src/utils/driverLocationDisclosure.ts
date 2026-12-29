const STORAGE_KEY = 'roam:driver:bg-location-disclosure:v1';
/** Its own yes: the words say the route is recorded with the app closed (Google Play and Apple ask for that). */
const TRIP_KEY = 'roam:driver:trip-recording-disclosure:v1';

export function hasAcceptedTripRecordingDisclosure(): boolean {
  return typeof localStorage !== 'undefined' && localStorage.getItem(TRIP_KEY) === 'accepted';
}

export function acceptTripRecordingDisclosure(): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(TRIP_KEY, 'accepted');
}

export function hasAcceptedDriverBackgroundLocationDisclosure(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(STORAGE_KEY) === 'accepted';
}

export function acceptDriverBackgroundLocationDisclosure(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, 'accepted');
}

export function clearDriverBackgroundLocationDisclosure(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

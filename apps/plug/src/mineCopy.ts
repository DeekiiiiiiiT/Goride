/** Copies of a person's own things on this phone, for when there's no signal. */
export const COPY = 'plug-mine-';
/** Signed out: nothing of theirs stays on the phone. */
export function forgetMine() {
  try { Object.keys(localStorage).filter((k) => k.startsWith(COPY)).forEach((k) => localStorage.removeItem(k)); } catch { /* nothing kept */ }
}

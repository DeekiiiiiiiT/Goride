/** Copies of a person's own things on this phone, for when there's no signal. */
export const COPY = 'plug-mine-';
/** The tick on the sign-in page is one person's. The next one to use this phone is asked too. */
export function forgetAgreement() {
  try { localStorage.removeItem('plug-agreed'); localStorage.removeItem('plug-agreed-by'); } catch { /* nothing kept */ }
}
/** Said to the open pages once everything of theirs is gone. */
export const FORGOT = 'plug-forgot';
/** Signed out: nothing of theirs stays on the phone. */
export function forgetMine() {
  forgetAgreement();
  try { Object.keys(localStorage).filter((k) => k.startsWith(COPY)).forEach((k) => localStorage.removeItem(k)); } catch { /* nothing kept */ }
  window.dispatchEvent(new Event(FORGOT));
}

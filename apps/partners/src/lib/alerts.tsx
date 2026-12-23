import { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import { useOnline } from './link';
import { alertsAllowed, appVersion, askForAlerts, isApp, phoneToken, type Allowed } from './phone';

/** This phone's morning alerts (plan §16.23, P1-105 to P1-108). The website only shows and flips the person's switch. */
const SAVED = 'partners-phone-token'; const LEAVING = 'partners-phone-leaving'; const TOLD = 'partners-alerts-told';
export type MorningAlerts = { email: boolean; push: boolean; /** Their phones that can get one. */ phones: number };

let line: Promise<unknown> = Promise.resolve();
/** One at a time, so a goodbye never overtakes the next person's hello. */
const inTurn = <T,>(f: () => Promise<T>): Promise<T> => { const next = line.then(f, f); line = next.catch(() => undefined); return next; };

/** Tells Roam this phone is theirs. False: this phone can't get alerts. */
export const savePhone = () => inTurn(async () => {
  const token = await phoneToken(); if (!token) return false;
  await api('/phones', { method: 'POST', body: { token, version: appVersion?.build ?? 0 } });
  localStorage.setItem(SAVED, token); if (localStorage.getItem(LEAVING) === token) localStorage.removeItem(LEAVING);
  return true;
});
/** Signed out: this phone gets nothing more. Without a connection it's told as soon as there is one. */
const leavePhone = () => inTurn(async () => {
  const token = localStorage.getItem(SAVED); if (token) { localStorage.setItem(LEAVING, token); localStorage.removeItem(SAVED); }
  const going = localStorage.getItem(LEAVING); if (!going) return;
  await api('/phones/forget', { method: 'POST', signedOut: true, body: { token: going } });
  localStorage.removeItem(LEAVING);
});

const DAY = 24 * 60 * 60 * 1000;
/** Keeps Roam's note of this phone right: on opening, once a day while it stays open, and on signing out. */
export function PhoneSignedIn({ ready, user }: { ready: boolean; user: string | undefined }) {
  const online = useOnline();
  useEffect(() => {
    if (!isApp || !ready) return;
    if (!user) { void leavePhone().catch(() => undefined); return; }
    if (!online) return;
    let last = 0;
    const tell = async () => { if (Date.now() - last < DAY || (await alertsAllowed()) !== 'yes') return; last = Date.now(); await savePhone(); };
    const go = () => { if (!document.hidden) void tell().catch(() => { last = 0; }); };
    go(); document.addEventListener('visibilitychange', go); return () => document.removeEventListener('visibilitychange', go);
  }, [ready, user, online]);
  return null;
}

/** Android's answer now, and again each time the person comes back from its settings. */
export function useAllowed(): [Allowed | null, () => Promise<Allowed>] {
  const [allowed, setAllowed] = useState<Allowed | null>(null);
  const look = async () => { const a = await alertsAllowed(); setAllowed(a); return a; };
  useEffect(() => {
    if (!isApp) return;
    const go = () => { if (!document.hidden) void look().catch(() => setAllowed('no')); };
    go(); document.addEventListener('visibilitychange', go); return () => document.removeEventListener('visibilitychange', go);
  }, []);
  return [allowed, look];
}
export const NO_PERMISSION = 'not_allowed_here';
/** Before the switch goes on in the app: Android's question, then this phone. */
export async function readyPhone() {
  if ((await alertsAllowed()) === 'ask') await askForAlerts();
  if ((await alertsAllowed()) !== 'yes') throw new ApiError(0, NO_PERMISSION, 'Notifications are off for this app.');
  if (!(await savePhone())) throw new ApiError(0, 'no_alerts', navigator.onLine ? "Alerts don't work on this phone." : 'Connect to turn this on.');
}
export const testPhone = async () => {
  if (!(await savePhone())) throw new ApiError(0, 'no_alerts', "Alerts don't work on this phone.");
  await api('/phones/test', { method: 'POST', body: { token: localStorage.getItem(SAVED) } });
};
/** Asked once on this phone, never again. */
export const wasTold = () => localStorage.getItem(TOLD) === '1';
export const nowTold = () => localStorage.setItem(TOLD, '1');

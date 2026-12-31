import { useEffect } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { useAuth } from './auth';
import { plugSend } from './api';
import { changed } from './app/mine';
import { pageIn } from './links';

/**
 * Alerts from the Android app (docs/plans/plug-website.md §17). This phone's address is kept with the person signed in on it, moves
 * when someone else signs in, and goes when they sign out. The phone's own part is loaded only when it's used.
 */
const PhoneBars = registerPlugin<{ alertsOn(): Promise<{ on: boolean }>; openAlertSettings(): Promise<void> }>('PhoneBars'); // android/.../PhoneBarsPlugin.java
/** A build without its Firebase file can't get alerts, and asking for them would close the app (phoneAlerts in vite.config.ts). */
export const canAlert = () => Capacitor.getPlatform() === 'android' && import.meta.env.VITE_PHONE_ALERTS !== '0';
const SAVED = 'plug-phone-token', LEAVING = 'plug-phone-leaving', BACK = 'plug-app-back', DAY = 24 * 60 * 60 * 1000;
/** Never hand an add-on itself out of an async function: a promise takes it for another promise, asks it for `then`, and waits forever. */
const push = () => import('@capacitor/push-notifications');

export type Allowed = 'yes' | 'no' | 'ask';
const said = (r: string): Allowed => (r === 'granted' ? 'yes' : r === 'denied' ? 'no' : 'ask');
export async function alertsAllowed(): Promise<Allowed> {
  const a = said((await (await push()).PushNotifications.checkPermissions()).receive);
  // Before Android 13 there is no question, only the switch in the phone's settings.
  return a === 'yes' && !(await PhoneBars.alertsOn()).on ? 'no' : a;
}
export const openAlertSettings = () => PhoneBars.openAlertSettings();

/** Back from another app or the phone's settings. Android says so itself; the page's own sign doesn't always come. */
export function onBackHere(f: () => void) {
  const seen = () => { if (!document.hidden) f(); };
  window.addEventListener(BACK, f); document.addEventListener('visibilitychange', seen);
  return () => { window.removeEventListener(BACK, f); document.removeEventListener('visibilitychange', seen); };
}
export const saidBackHere = () => window.dispatchEvent(new Event(BACK));

/** Tapped on the phone: it isn't new in the app any more. */
async function sawAlert(page: string) {
  const { rows } = await plugSend<{ rows: { id: string; link: string | null; read_at: string | null }[] }>('/me/alerts', 'GET');
  await Promise.all(rows.filter((a) => !a.read_at && a.link === page).map((a) => plugSend('/me/alerts/read', 'POST', { id: a.id })));
}
/** Once, as the app opens. A tapped alert opens its page, also when the tap started the app, and as often as it's tapped. */
export async function listenForAlerts() {
  if (!canAlert()) return;
  const { PushNotifications: p } = await push();
  await p.createChannel({ id: 'holds', name: "Shops' answers", description: 'When a shop answers, or your car is ready', importance: 4 });
  await p.createChannel({ id: 'alerts', name: 'Vehicle, reports and news', importance: 3 });
  await p.addListener('pushNotificationReceived', () => changed());
  await p.addListener('pushNotificationActionPerformed', (a) => {
    const page = pageIn((a.notification.data as { url?: string } | undefined)?.url); if (!page) return;
    window.location.hash = page; void sawAlert(page).catch(() => undefined).finally(changed);
  });
}
/** They're looking at the list in the app, or signed out: the phone's own list goes. */
export function clearAlerts() { if (canAlert()) void push().then(({ PushNotifications: p }) => p.removeAllDeliveredNotifications()).catch(() => undefined); }

let asking: Promise<string | null> | null = null;
/** This phone's address for alerts. Null: this phone can't get them. */
function phoneToken(): Promise<string | null> {
  asking ??= (async () => {
    const { PushNotifications: p } = await push(); const heard: { remove: () => Promise<void> }[] = [];
    try {
      return await new Promise<string | null>((done) => {
        setTimeout(() => done(null), 15_000);
        void (async () => {
          heard.push(await p.addListener('registration', (t) => done(t.value)), await p.addListener('registrationError', () => done(null)));
          await p.register();
        })().catch(() => done(null));
      });
    } finally { for (const h of heard) void h.remove(); asking = null; }
  })();
  return asking;
}

let line: Promise<unknown> = Promise.resolve();
/** One at a time, so a goodbye never overtakes the next person's hello. A stuck one gives way after 25 seconds. If it still arrives later it does no harm: Roam only sends to a phone whose sign-in is live. */
const inTurn = <T,>(f: () => Promise<T>): Promise<T> => { const timed = () => { let t = 0; return Promise.race([f(), new Promise<never>((_, no) => { t = window.setTimeout(() => no(new Error('slow')), 25_000); })]).finally(() => window.clearTimeout(t)); }; const next = line.then(timed, timed); line = next.catch(() => undefined); return next; };
/** Tells Roam this phone is theirs. False: this phone can't get alerts. */
const savePhone = () => inTurn(async () => {
  const token = await phoneToken(); if (!token) return false;
  const { App } = await import('@capacitor/app'); const version = Number((await App.getInfo()).build) || 0;
  await plugSend('/phones', 'POST', { token, version });
  localStorage.setItem(SAVED, token); if (localStorage.getItem(LEAVING) === token) localStorage.removeItem(LEAVING);
  return true;
});
/** Signed out: this phone gets nothing more. Without a connection it's told as soon as there is one. */
const leavePhone = () => inTurn(async () => {
  const token = localStorage.getItem(SAVED); if (token) { clearAlerts(); localStorage.setItem(LEAVING, token); localStorage.removeItem(SAVED); }
  const going = localStorage.getItem(LEAVING); if (!going) return;
  await plugSend('/phones/forget', 'POST', { token: going }, false);
  localStorage.removeItem(LEAVING);
});

/** The button: Android's own question if it wasn't asked, then this phone. */
export async function turnOnAlerts(): Promise<'on' | 'blocked' | 'cannot'> {
  if ((await alertsAllowed()) === 'ask') await (await push()).PushNotifications.requestPermissions();
  if ((await alertsAllowed()) !== 'yes') return 'blocked';
  return (await savePhone()) ? 'on' : 'cannot';
}

/** Keeps Roam's note of this phone right: on opening, once a day while it stays open, and on signing out. */
export function PhoneSignedIn() {
  const { ready, joined, session } = useAuth(); const user = session?.user?.id;
  useEffect(() => {
    if (!canAlert() || !ready || (user && !joined)) return undefined;
    let last = 0, soon = 0, wait = 10_000;
    const tell = async () => {
      if (!user) { await leavePhone(); return; }
      if (Date.now() - last < DAY || (await alertsAllowed()) !== 'yes') return;
      last = Date.now(); if (!(await savePhone())) last = 0;
    };
    // Not told: again soon, then less and less often, not only when the phone says there's a signal.
    let gone = false;
    const go = () => { window.clearTimeout(soon); void tell().catch(() => { last = 0; wait = Math.min(wait * 2, 600_000); soon = gone ? 0 : window.setTimeout(go, wait); }); };
    go(); window.addEventListener('online', go); const stop = onBackHere(go);
    return () => { gone = true; window.clearTimeout(soon); window.removeEventListener('online', go); stop(); };
  }, [ready, joined, user]);
  return null;
}

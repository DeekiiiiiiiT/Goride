import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Everything that differs in the Android app (plan §16.23). On the website `isApp` is false and nothing here does anything.
 * The phone's own parts are loaded only when they're used, so the website doesn't carry them.
 */
export const isApp = Capacitor.isNativePlatform();

const TEST = import.meta.env.MODE.startsWith('testcopy');
/** Google, Apple and email links come back to the app here. Same as `authScheme` in android/app/build.gradle. */
export const APP_RETURN = `co.roam.plug.partners${TEST ? '.testcopy' : ''}://login`;
const SITE = 'partners.roamplug.app';
export const STORE_PAGE = 'https://play.google.com/store/apps/details?id=co.roam.plug.partners';

const PhoneBars = registerPlugin<{ setButtons(o: { lightPage: boolean }): Promise<void>; alertsOn(o: { channel: AlertKind | '' }): Promise<{ on: boolean }> }>('PhoneBars'); // android/.../PhoneBarsPlugin.java
const PrintPage = registerPlugin<{ print(o: { name: string; paper: Paper }): Promise<void> }>('PrintPage'); // android/.../PrintPagePlugin.java
type Paper = 'letter' | 'label';

/** The app's version: `build` is the number the server compares, `name` is what people read. */
export let appVersion: { build: number; name: string } | null = null;

/** A page of ours from a link or an alert, never the address as it came: only the ones Roam sends people to. */
export function ownPage(link: unknown): string | null {
  if (typeof link !== 'string') return null;
  try {
    const u = new URL(link, `https://${SITE}`);
    return u.protocol === 'https:' && u.host === SITE && !u.username && (['/invite', '/reorder', '/holds', '/services', '/jobs'].includes(u.pathname) || /^\/jobs\/[0-9a-f-]{36}(\/prices)?$/.test(u.pathname)) ? u.pathname + u.search + u.hash : null;
  } catch { return null; }
}
const PAGE = 'partners-open-page'; let drawn = false; let listening = false; let missed: string | null = null;
/** The app is open already: go there. */
export function onOpenPage(go: (path: string) => void) {
  const on = (e: Event) => go((e as CustomEvent<string>).detail); window.addEventListener(PAGE, on); listening = true;
  if (missed) { const path = missed; missed = null; go(path); }
  return () => { listening = false; window.removeEventListener(PAGE, on); };
}
function openPage(link: unknown) {
  const path = ownPage(link) ?? '/';
  // Before the first draw it's as if the app was opened there.
  if (!drawn) window.history.replaceState({}, '', path); else if (!listening) missed = path; else window.dispatchEvent(new CustomEvent(PAGE, { detail: path }));
}

const BACK = 'partners-app-back';
/** Back from another app or the phone's settings. Android says so itself; the page's own sign doesn't always come. */
export function onBackHere(f: () => void) {
  const seen = () => { if (!document.hidden) f(); };
  window.addEventListener(BACK, f); document.addEventListener('visibilitychange', seen);
  return () => { window.removeEventListener(BACK, f); document.removeEventListener('visibilitychange', seen); };
}

type Hooks = { /** The address signing in came back to. */ onReturn: (url: URL) => Promise<void>; back: () => boolean };
/** Before the app draws. Nothing in here may stop it from opening. */
export async function startPhone({ onReturn, back }: Hooks): Promise<void> {
  if (!isApp) return;
  try {
    const { App } = await import('@capacitor/app');
    const info = await App.getInfo(); appVersion = { build: Number(info.build) || 0, name: info.version };
    const link = async (url: string) => {
      if (!url.startsWith(`${APP_RETURN}`)) { if (ownPage(url)) openPage(url); return; }
      // The window over the app closes first: what the app says next must be seen.
      void import('@capacitor/browser').then(({ Browser }) => Browser.close()).catch(() => undefined);
      await onReturn(new URL(url.replace(APP_RETURN, `https://${SITE}/`)));
    };
    await App.addListener('appUrlOpen', ({ url }) => void link(url));
    await App.addListener('appStateChange', ({ isActive }) => { if (isActive) window.dispatchEvent(new Event(BACK)); });
    await App.addListener('backButton', () => { if (!back()) void App.minimizeApp(); });
    const first = await App.getLaunchUrl(); if (first?.url) await link(first.url);
    await listenForAlerts();
  } catch (e) { console.warn('[partners] phone start', e); }
}
/** The first screen is there: the start picture goes. */
export function phoneReady() {
  drawn = true; if (!isApp) return;
  void import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide()).catch(() => undefined);
}
/** The clock, battery and the phone's own buttons stay readable in light and dark. */
export function phoneBars(dark: boolean) {
  if (!isApp) return;
  void import('@capacitor/status-bar').then(async ({ StatusBar, Style }) => {
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }); await StatusBar.setBackgroundColor({ color: dark ? '#050b1a' : '#eef4ff' }); await PhoneBars.setButtons({ lightPage: !dark });
  }).catch(() => undefined);
}
/** Google refuses to sign people in inside an app's own window, so its page opens in a browser window over the app. */
export async function openOver(url: string) { const { Browser } = await import('@capacitor/browser'); await Browser.open({ url }); }
export async function openPhoneSettings(what: 'app' | 'alerts') {
  const { AndroidSettings, NativeSettings } = await import('capacitor-native-settings');
  await NativeSettings.openAndroid({ option: what === 'app' ? AndroidSettings.ApplicationDetails : AndroidSettings.AppNotification });
}

/** Prints the page as it is now. Android doesn't read a page's paper size, so it's told. */
export async function printPage(name: string, paper: Paper = 'letter') { if (isApp) await PrintPage.print({ name, paper }); else window.print(); }

export const NO_PRINT = "The print window didn't open. Try again.";

const base64 = (data: ArrayBuffer) => { const b = new Uint8Array(data); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export class PhoneFull extends Error { constructor() { super("This phone is full. The file wasn't saved."); } }
/** A file: a download on the website. In the app Android's share window opens with it: keep it, or send it on. */
export async function giveFile(name: string, data: ArrayBuffer | string, type: string): Promise<'saved' | 'shared'> {
  if (!isApp) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    return 'saved';
  }
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  // The last one was handed over long ago.
  await Filesystem.rmdir({ path: 'files', directory: Directory.Cache, recursive: true }).catch(() => undefined);
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data).buffer as ArrayBuffer : data;
  const { uri } = await Filesystem.writeFile({ path: `files/${name}`, data: base64(bytes), directory: Directory.Cache, recursive: true }).catch(() => { throw new PhoneFull(); });
  // Closing the share window isn't a problem to report.
  await Share.share({ title: name, files: [uri] }).catch((e: unknown) => { if (!/cancel/i.test(String((e as Error)?.message))) throw e; });
  return 'shared';
}

// ─── Morning alerts ──────────────────────────────────────────────────────────
/** A build without its Firebase file can't get alerts, and asking for them would close the app (scripts/build-phone-web.mjs). */
export const canAlert = isApp && import.meta.env.VITE_PHONE_ALERTS !== '0';
export type Allowed = 'yes' | 'no' | 'ask';
/** Each has its own switch in the phone's settings. */
export type AlertKind = 'reorder' | 'jobs';
/** Never hand an add-on itself out of an async function: a promise takes it for another promise, asks it for `then`, and waits forever. */
const push = () => import('@capacitor/push-notifications');
const said = (r: string): Allowed => (r === 'granted' ? 'yes' : r === 'denied' ? 'no' : 'ask');
/** Without a kind: may this app show anything at all. */
export async function alertsAllowed(kind?: AlertKind): Promise<Allowed> {
  if (!isApp) return 'no';
  const a = said((await (await push()).PushNotifications.checkPermissions()).receive);
  // Before Android 13 there is no question, only the switch in the phone's settings; on any version each kind has its own.
  return a === 'yes' && !(await PhoneBars.alertsOn({ channel: kind ?? '' })).on ? 'no' : a;
}
/** Android's own question. */
export const askForAlerts = async (): Promise<Allowed> => said((await (await push()).PushNotifications.requestPermissions()).receive);
const ALERT = 'partners-alert';
export const onAlert = (f: () => void) => { window.addEventListener(ALERT, f); return () => window.removeEventListener(ALERT, f); };
async function listenForAlerts() {
  const { PushNotifications: p } = await push();
  await p.createChannel({ id: 'reorder', name: 'Reorder alerts', description: 'What to buy, from 7:00 am', importance: 3 });
  await p.createChannel({ id: 'jobs', name: 'New orders', description: 'When a customer orders, and what they answer', importance: 4 });
  await p.addListener('pushNotificationReceived', () => window.dispatchEvent(new Event(ALERT)));
  await p.addListener('pushNotificationActionPerformed', (a) => openPage((a.notification.data as { url?: string } | undefined)?.url));
}
export function clearAlerts() { if (isApp) void push().then(({ PushNotifications: p }) => p.removeAllDeliveredNotifications()).catch(() => undefined); }
let asking: Promise<string | null> | null = null;
/** This phone's address for alerts. Null: this phone can't get them. */
export function phoneToken(): Promise<string | null> {
  if (!canAlert) return Promise.resolve(null);
  asking ??= (async () => {
    const { PushNotifications: p } = await push(); const heard: { remove: () => Promise<void> }[] = [];
    try {
      return await new Promise<string | null>((done) => {
        setTimeout(() => done(null), 15000);
        void (async () => {
          heard.push(await p.addListener('registration', (t) => done(t.value)), await p.addListener('registrationError', () => done(null)));
          await p.register();
        })().catch(() => done(null));
      });
    } finally { for (const h of heard) void h.remove(); asking = null; }
  })();
  return asking;
}

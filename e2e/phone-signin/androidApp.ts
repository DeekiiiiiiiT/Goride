import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { TESTCOPY_DB_CONTAINER } from '../testcopySlot';

/**
 * A built app as it runs in the Android app: Capacitor's REAL Android bridge script, and a "phone"
 * that answers only the methods the REAL Android plugins have (read from their Java), so a call to a
 * method that doesn't exist fails here exactly as on a phone (24 Dec 2026: App.openUrl).
 */
const req = createRequire(join(__dirname, '../../apps/driver/package.json'));
const pkg = (name: string) => dirname(req.resolve(`${name}/package.json`));
const bridge = readFileSync(join(pkg('@capacitor/android'), 'capacitor/src/main/assets/native-bridge.js'), 'utf8');

/** Method list of a real Android plugin, plus the listener methods every plugin inherits. */
function header(name: string, npm: string, java: string, folder = 'com/capacitorjs/plugins') {
  return headerOf(name, join(pkg(npm), 'android/src/main/java', folder, java));
}
function headerOf(name: string, file: string) {
  const src = readFileSync(file, 'utf8');
  const own = [...src.matchAll(/@PluginMethod[^\n]*\s+(?:public void|(?:override )?fun) (\w+)\(/g)].map((m) => m[1]);
  if (own.length === 0) throw new Error(`No methods read for ${name}`);
  return {
    name,
    methods: [
      { name: 'addListener', rtype: 'callback' },
      { name: 'removeListener', rtype: 'callback' },
      ...own.map((method) => ({ name: method, rtype: 'promise' })),
    ],
  };
}
const HEADERS = [
  header('App', '@capacitor/app', 'app/AppPlugin.java'),
  header('Browser', '@capacitor/browser', 'browser/BrowserPlugin.java'),
  header('AppUpdate', '@capawesome/capacitor-app-update', 'appupdate/AppUpdatePlugin.java', 'io/capawesome/capacitorjs/plugins'),
];

/** The phone's location and our own trip recorder: only for checks that ask for them (`trips`). */
const tripHeaders = () => [
  headerOf('Geolocation', join(pkg('@capacitor/geolocation'), 'android/src/main/kotlin/com/capacitorjs/plugins/geolocation/GeolocationPlugin.kt')),
  headerOf('TripRecorder', join(__dirname, '../../apps/driver/android/app/src/main/java/co/roamenterprise/driver/TripRecorderPlugin.java')),
  header('NativeSettings', 'capacitor-native-settings', 'NativeSettingsPlugin.java', 'nl/raphael/settings'),
];

type Call = { pluginId: string; methodName: string; options: Record<string, unknown> };
type Win = Window & Record<string, any> & { __calls: Call[] };

export class Phone {
  constructor(readonly page: Page) {}
  calls = (plugin: string, method: string) =>
    this.page.evaluate(([p, m]) => (window as unknown as Win).__calls.filter((c) => c.pluginId === p && c.methodName === m), [plugin, method]);
  opened = () => this.calls('Browser', 'open');
  closed = async () => (await this.calls('Browser', 'close')).length;
  /** What Google Play answers from now on (kept over a reload). */
  play = (store: { info: Record<string, unknown>; code?: number; fail?: string[] }) =>
    this.page.evaluate((s) => localStorage.setItem('__play', JSON.stringify(s)), store);
  failBrowser = () => this.page.evaluate(() => { (window as unknown as Win).__failBrowser = true; });
  /** The phone hands a link to the open app. */
  async open(url: string) {
    await this.page.waitForFunction(() => (window as unknown as Win).__heard?.appUrlOpen);
    await this.page.evaluate((u) => (window as unknown as Win).__openLink(u), url);
  }
  /** The next start (or reload) of the app is by this link. */
  startBy = (url: string) => this.page.addInitScript((u) => { (window as unknown as Win).__launch = u; }, url);
  /** A signed-in session of the app is on the phone. */
  signedIn = () =>
    this.page.evaluate(() => Object.entries(localStorage).some(([k, v]) => /^sb-/.test(k) && !/verifier|recovery/.test(k) && v.includes('access_token')));
  /** Tap Google and give back the address that opened in the browser. */
  async tapGoogle(): Promise<URL> {
    const before = (await this.opened()).length;
    await this.page.getByRole('button', { name: 'Continue with Google' }).click();
    await expect.poll(async () => (await this.opened()).length).toBe(before + 1);
    return new URL(String((await this.opened())[before].options.url));
  }
}

/** Call before the first page.goto. Google and Apple are off on the test copy; the app reads the switches from here. */
export async function androidPhone(page: Page, { trips = false } = {}): Promise<Phone> {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  await page.route('**/auth/v1/settings', (r) =>
    r.fulfill({ json: { external: { google: true, apple: true } }, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.addInitScript(
    ({ bridgeCode, headers }) => {
      const w = window as unknown as Win;
      w.__calls = [];
      w.__heard = {};
      w.androidBridge = {
        postMessage(json: string) {
          const c = JSON.parse(json);
          if (!c.pluginId) return;
          w.__calls.push({ pluginId: c.pluginId, methodName: c.methodName, options: c.options });
          if (c.methodName === 'addListener') {
            w.__heard[c.options.eventName] = c.callbackId;
            return;
          }
          // Google Play, as a check sets it with play(); nothing newer unless it does.
          const store = JSON.parse(localStorage.getItem('__play') ?? '{"info":{"updateAvailability":1}}');
          const fail = (c.pluginId === 'Browser' && c.methodName === 'open' && w.__failBrowser) || store.fail?.includes(c.methodName);
          const data =
            c.methodName === 'getLaunchUrl' && w.__launch ? { url: w.__launch }
            : c.methodName === 'getAppUpdateInfo' ? store.info
            : c.methodName === 'performImmediateUpdate' ? { code: store.code ?? 0 }
            : {};
          // Set by a check that plays more of the phone (trip recording): { data } or { error }, and how long it takes.
          const played = w.__answer?.(c.pluginId, c.methodName, c.options ?? {});
          setTimeout(() =>
            w.Capacitor.fromNative({
              callbackId: c.callbackId, pluginId: c.pluginId, methodName: c.methodName,
              success: !fail && !played?.error, data: played?.data ?? data,
              error: played?.error ?? (fail ? { message: 'Unable to display URL' } : undefined),
            }), played?.ms ?? 0);
        },
      };
      (0, eval)(bridgeCode);
      w.Capacitor.PluginHeaders = headers;
      w.__openLink = (url: string) =>
        w.Capacitor.fromNative({
          callbackId: w.__heard.appUrlOpen, pluginId: 'App', methodName: 'addListener',
          success: true, save: true, data: { url },
        });
    },
    { bridgeCode: bridge, headers: trips ? [...HEADERS, ...tripHeaders()] : HEADERS },
  );
  return new Phone(page);
}

export const sql = (q: string) =>
  execFileSync('docker', ['exec', TESTCOPY_DB_CONTAINER, 'psql', '-U', 'postgres', '-Atc', q], { encoding: 'utf8' }).trim();

/**
 * What Supabase writes when Google says yes to this address: a one-time code tied to the app's
 * secret. The app must then swap it at the REAL local sign-in server.
 */
export function googleSaysYes(authorize: URL, email: string): string {
  const challenge = authorize.searchParams.get('code_challenge') ?? '';
  if (!/^[\w-]{43,}$/.test(challenge) || !/^[\w.@-]+$/.test(email)) throw new Error('No code challenge in the Google address');
  const code = randomUUID();
  sql(
    `insert into auth.flow_state (id, user_id, auth_code, code_challenge_method, code_challenge, provider_type, provider_access_token, provider_refresh_token, created_at, updated_at, authentication_method, auth_code_issued_at)
     select gen_random_uuid(), id, '${code}', 's256', '${challenge}', 'google', '', '', now(), now(), 'oauth', now() from auth.users where email = '${email}'`,
  );
  return code;
}

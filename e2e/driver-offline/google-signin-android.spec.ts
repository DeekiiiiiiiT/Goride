import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { TESTCOPY_API } from '../testcopySlot';
import { DRIVER_URL, login } from './support/accounts';

/**
 * Continue with Google in the Android app. The built page runs with Capacitor's REAL Android bridge
 * script, and the "phone" answers only the methods the REAL Android plugins have (read from their Java),
 * so a call to a method that doesn't exist fails here exactly as it does on a phone (24 Dec 2026:
 * App.openUrl). Google itself is not opened: the test copy has no Google.
 */
const req = createRequire(join(__dirname, '../../apps/driver/package.json'));
const pkg = (name: string) => dirname(req.resolve(`${name}/package.json`));
const APP = DRIVER_URL; // test copy only (accounts.ts refuses anything else)
const RETURN = 'co.roamenterprise.driver://login';

const bridge = readFileSync(
  join(pkg('@capacitor/android'), 'capacitor/src/main/assets/native-bridge.js'),
  'utf8',
);

/** Method list of a real Android plugin, plus the listener methods every plugin inherits. */
function header(name: string, npm: string, java: string) {
  const src = readFileSync(join(pkg(npm), 'android/src/main/java/com/capacitorjs/plugins', java), 'utf8');
  const own = [...src.matchAll(/@PluginMethod[^\n]*\s+public void (\w+)\(/g)].map((m) => m[1]);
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
];

type Call = { pluginId: string; methodName: string; options: Record<string, unknown> };
type Phone = Window & {
  __calls: Call[];
  __failBrowser?: boolean;
  __openLink: (url: string) => void;
};

async function openAsAndroid(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  // Google is off on the test copy; the app reads the switches from here.
  await page.route('**/auth/v1/settings', (r) =>
    r.fulfill({ json: { external: { google: true, apple: true } }, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.addInitScript(
    ({ bridgeCode, headers }) => {
      const w = window as unknown as Phone & Record<string, any>;
      w.__calls = [];
      const listeners: Record<string, string> = {};
      w.androidBridge = {
        postMessage(json: string) {
          const c = JSON.parse(json);
          if (!c.pluginId) return;
          w.__calls.push({ pluginId: c.pluginId, methodName: c.methodName, options: c.options });
          if (c.methodName === 'addListener') {
            listeners[c.options.eventName] = c.callbackId;
            return;
          }
          const fail = c.pluginId === 'Browser' && c.methodName === 'open' && w.__failBrowser;
          setTimeout(() =>
            w.Capacitor.fromNative({
              callbackId: c.callbackId, pluginId: c.pluginId, methodName: c.methodName,
              success: !fail, data: {}, error: fail ? { message: 'Unable to display URL' } : undefined,
            }), 0);
        },
      };
      (0, eval)(bridgeCode);
      w.Capacitor.PluginHeaders = headers;
      w.__openLink = (url: string) =>
        w.Capacitor.fromNative({
          callbackId: listeners.appUrlOpen, pluginId: 'App', methodName: 'addListener',
          success: true, save: true, data: { url },
        });
    },
    { bridgeCode: bridge, headers: HEADERS },
  );
  await page.goto(APP);
  const google = page.getByRole('button', { name: 'Continue with Google' });
  const signIn = page.getByRole('button', { name: /^(sign in|log in|i already have an account)/i }).first();
  await expect(google.or(signIn).first()).toBeVisible();
  if (!(await google.isVisible())) await signIn.click();
  await expect(google).toBeVisible();
  return google;
}

const opened = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Phone).__calls.filter((c) => c.pluginId === 'Browser' && c.methodName === 'open'),
  );

test.use({ storageState: { cookies: [], origins: [] } });

test('Google opens in the phone browser, with the right return link and no error', async ({ page }) => {
  const google = await openAsAndroid(page);
  await google.click();
  await expect.poll(async () => (await opened(page)).length).toBe(1);
  const url = new URL(String((await opened(page))[0].options.url));
  expect(url.pathname).toBe('/auth/v1/authorize');
  expect(url.searchParams.get('provider')).toBe('google');
  expect(url.searchParams.get('redirect_to')).toBe(RETURN);
  await expect(page.getByText(/couldn't sign you in/i)).toHaveCount(0);
  // Closed the browser without choosing an account: the button works again.
  await expect(google).toBeEnabled();
  await google.click();
  await expect.poll(async () => (await opened(page)).length).toBe(2);
});

test('Apple opens in the phone browser too', async ({ page }) => {
  await openAsAndroid(page);
  await page.getByRole('button', { name: 'Continue with Apple' }).click();
  await expect.poll(async () => (await opened(page)).length).toBe(1);
  const url = new URL(String((await opened(page))[0].options.url));
  expect(url.searchParams.get('provider')).toBe('apple');
  await expect(page.getByText(/couldn't sign you in/i)).toHaveCount(0);
});

test('a phone that cannot open a browser still gets the plain message', async ({ page }) => {
  const google = await openAsAndroid(page);
  await page.evaluate(() => { (window as unknown as Phone).__failBrowser = true; });
  await google.click();
  await expect(page.getByText(/couldn't sign you in with Google/i)).toBeVisible();
  await expect(google).toBeEnabled();
});

test('coming back from Google signs the driver in and closes the browser', async ({ page, request }) => {
  const google = await openAsAndroid(page);
  await google.click();
  await expect.poll(async () => (await opened(page)).length).toBe(1);

  // A real test-copy sign-in stands in for the one Google would have given.
  const { email, password } = login('fleetDriver');
  const env = readFileSync(join(__dirname, '../../apps/driver/.env.testcopy'), 'utf8');
  const anon = /ANON_KEY=["']?([^"'\s]+)/.exec(env)?.[1] ?? '';
  const res = await request.post(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, {
    headers: { apikey: anon }, data: { email, password },
  });
  expect(res.ok()).toBe(true);
  const s = await res.json();
  await page.evaluate(
    (url) => (window as unknown as Phone).__openLink(url),
    `${RETURN}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer`,
  );
  await expect(google).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Phone).__calls.some((c) => c.pluginId === 'Browser' && c.methodName === 'close'),
      ),
    )
    .toBe(true);
  await expect(page.getByText(/couldn't sign you in/i)).toHaveCount(0);
});

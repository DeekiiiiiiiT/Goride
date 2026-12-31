import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { TESTCOPY_API, TESTCOPY_LOGINS, testcopyUrl } from '../testcopySlot';
import { androidPhone, googleSaysYes, type Phone } from './androidApp';

/** Google / Apple coming back into the phone apps. Codes are swapped at the real local sign-in server. */
const accounts = (JSON.parse(readFileSync(TESTCOPY_LOGINS, 'utf8')) as { accounts: Record<string, { email: string; password: string }> }).accounts;
const FAILED = "We couldn't finish signing you in. Try again, or use your email and password.";
const STOPPED = 'That sign-in stopped. Try again, or use your email and password.';
const EXPIRED = 'That link has expired or was already used. Try signing in, or ask for a new link.';
const OFFLINE = "We couldn't reach Roam. Check your connection and try again.";
const CONFIRMED = 'Your email is confirmed. Sign in with your email and password.';

type App = { name: 'driver' | 'fleet' | 'plug'; back: string; who: { email: string; password: string }; signIn: (page: Page) => Promise<void> };
const google = (page: Page) => page.getByRole('button', { name: 'Continue with Google' });
const APPS: App[] = [
  { name: 'driver', back: 'co.roamenterprise.driver://login', who: accounts.fleetDriver, signIn: async (page) => { await page.getByRole('button', { name: 'Sign in', exact: true }).click(); } },
  { name: 'fleet', back: 'co.roamenterprise.fleet://login', who: accounts.fleetOwner, signIn: async () => undefined },
  { name: 'plug', back: 'co.roam.plug://login', who: accounts.plugCustomer, signIn: async () => undefined },
];

async function passwordSession(who: App['who']) {
  const env = readFileSync(`apps/driver/.env.testcopy${process.env.TESTCOPY_SLOT && process.env.TESTCOPY_SLOT !== 'a' ? `-${process.env.TESTCOPY_SLOT}` : ''}`, 'utf8');
  const apikey = /(?:ANON|PUBLISHABLE)_KEY=["']?([^"'\s]+)/.exec(env)?.[1] ?? '';
  const res = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey, 'content-type': 'application/json' }, body: JSON.stringify(who) });
  if (!res.ok) throw new Error(`test login answered ${res.status}`);
  return { apikey, ...((await res.json()) as { access_token: string; refresh_token: string }) };
}

for (const app of APPS) {
  test.describe(app.name, () => {
    const start = async (page: Page): Promise<Phone> => {
      const phone = await androidPhone(page);
      await page.goto(testcopyUrl(app.name));
      await expect(google(page).or(page.getByRole('button', { name: 'Sign in', exact: true })).first()).toBeVisible();
      await app.signIn(page);
      await expect(google(page)).toBeVisible();
      return phone;
    };
    const signsIn = async (phone: Phone) => {
      await expect.poll(phone.signedIn).toBe(true);
      await expect(google(phone.page)).toHaveCount(0);
    };

    test('Google sends back a one-time code; the code signs in and the browser closes', async ({ page }) => {
      const phone = await start(page);
      const url = await phone.tapGoogle();
      expect(url.searchParams.get('redirect_to')).toBe(app.back);
      expect(url.searchParams.get('code_challenge_method')).toBe('s256');
      const code = googleSaysYes(url, app.who.email);
      // Another app that caught the link has the code but not this phone's secret.
      const { apikey } = await passwordSession(app.who);
      const thief = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=pkce`, { method: 'POST', headers: { apikey, 'content-type': 'application/json' }, body: JSON.stringify({ auth_code: code, code_verifier: randomUUID() + randomUUID() }) });
      expect(thief.ok).toBe(false);
      await phone.open(`${app.back}?code=${code}`);
      await signsIn(phone);
      expect(await phone.closed()).toBeGreaterThan(0);
    });

    test('a link that carries the session itself is refused', async ({ page }) => {
      const phone = await start(page);
      const s = await passwordSession(app.who);
      await phone.open(`${app.back}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer`);
      await expect(page.getByText(FAILED)).toBeVisible();
      expect(await phone.signedIn()).toBe(false);
    });

    test('stopped, expired, made-up code, no signal: each says so in plain words, and trying again works', async ({ page }) => {
      const phone = await start(page);
      await phone.tapGoogle();
      // Browser closed without choosing: the buttons are alive again.
      await expect(google(page)).toBeEnabled();
      await phone.open(`${app.back}?error=access_denied&error_description=<b>raw+words</b>`);
      await expect(page.getByText(STOPPED)).toBeInViewport({ ratio: 1 });
      await expect(page.getByText(/raw words/)).toHaveCount(0);
      expect(await phone.closed()).toBe(1);
      await phone.open(`${app.back}?error=access_denied&error_code=otp_expired`);
      await expect(page.getByText(EXPIRED)).toBeInViewport({ ratio: 1 });
      await phone.open(`${app.back}?code=${randomUUID()}`);
      await expect(page.getByText(FAILED)).toBeInViewport({ ratio: 1 });

      const lost = googleSaysYes(await phone.tapGoogle(), app.who.email);
      await expect(page.getByText(FAILED)).toHaveCount(0);
      await page.route('**/auth/v1/token?grant_type=pkce', (r) => r.abort());
      await phone.open(`${app.back}?code=${lost}`);
      await expect(page.getByText(OFFLINE)).toBeInViewport({ ratio: 1 });
      await page.unroute('**/auth/v1/token?grant_type=pkce');

      const code = googleSaysYes(await phone.tapGoogle(), app.who.email);
      await phone.open(`${app.back}?code=${code}`);
      await signsIn(phone);
    });

    test('the app was closed meanwhile: the link starts it signed in, and the same link again changes nothing', async ({ page }) => {
      const phone = await start(page);
      const code = googleSaysYes(await phone.tapGoogle(), app.who.email);
      await phone.startBy(`${app.back}?code=${code}`);
      await page.goto(testcopyUrl(app.name));
      await signsIn(phone);
      await page.reload();
      await signsIn(phone);
      // Android starts it by the old link once more, now signed out: the sign-in page, without a complaint.
      await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^sb-|offline/i.test(k)) localStorage.removeItem(k); sessionStorage.clear(); indexedDB.databases().then((l) => l.forEach((d) => d.name && indexedDB.deleteDatabase(d.name))); });
      await page.goto('about:blank');
      await page.goto(testcopyUrl(app.name));
      await expect(google(page).or(page.getByRole('button', { name: 'Sign in', exact: true })).first()).toBeVisible();
      await page.waitForTimeout(1500);
      await expect(page.getByText(FAILED)).toHaveCount(0);
    });

    test('a failed link that starts the app is explained on the sign-in page', async ({ page }) => {
      const phone = await androidPhone(page);
      await phone.startBy(`${app.back}?error=server_error`);
      await page.goto(testcopyUrl(app.name));
      await expect(page.getByText(STOPPED)).toBeVisible();
      await expect(google(page)).toBeEnabled();
    });

    test('someone signed in is not disturbed by a stray link', async ({ page }) => {
      const phone = await start(page);
      await phone.open(`${app.back}?code=${googleSaysYes(await phone.tapGoogle(), app.who.email)}`);
      await signsIn(phone);
      await phone.open(`${app.back}?code=${randomUUID()}`);
      await phone.open(`${app.back}?error=access_denied`);
      await page.waitForTimeout(1500);
      expect(await phone.signedIn()).toBe(true);
      await expect(page.getByText(/couldn't finish signing|sign-in stopped/)).toHaveCount(0);
    });
  });
}

test('driver: a confirm link asked for by an older app says the email is confirmed', async ({ page }) => {
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl('driver'));
  const s = await passwordSession(accounts.fleetDriver);
  await phone.open(`${APPS[0].back}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&type=signup`);
  await expect(page.getByText(CONFIRMED)).toBeInViewport({ ratio: 1 });
  expect(await phone.signedIn()).toBe(false);
});

test('driver: the message fits a small phone, and goes when the driver moves on', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl('driver'));
  await page.getByRole('button', { name: 'Become a driver' }).click();
  await phone.open(`${APPS[0].back}?error=access_denied`);
  await expect(page.getByRole('heading', { name: 'Become a driver' })).toBeVisible();
  await expect(page.getByText(STOPPED)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: /Sign in$/ }).click();
  await expect(google(page)).toBeVisible();
  await expect(page.getByText(STOPPED)).toHaveCount(0);
});

test('driver: back from the browser while the app still thinks there is no signal, it signs in', async ({ page }) => {
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl('driver'));
  await APPS[0].signIn(page);
  const code = googleSaysYes(await phone.tapGoogle(), accounts.fleetDriver.email);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByText('Needs signal to sign in')).toBeVisible();
  await phone.open(`${APPS[0].back}?code=${code}`);
  await expect.poll(phone.signedIn).toBe(true);
});

test('fleet: the Create your fleet page says it too', async ({ page }) => {
  const phone = await androidPhone(page);
  await page.goto(`${testcopyUrl('fleet')}/signup`);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await phone.tapGoogle();
  await expect(google(page)).toBeEnabled();
  await phone.open(`${APPS[1].back}?error=access_denied`);
  await expect(page.getByText(STOPPED)).toBeInViewport({ ratio: 1 });
});

test('driver website: Google still comes back to the page the way it did', async ({ page }) => {
  let asked: URL | null = null;
  await page.route('**/auth/v1/settings', (r) => r.fulfill({ json: { external: { google: true } }, headers: { 'access-control-allow-origin': '*' } }));
  await page.route('**/auth/v1/authorize**', (r) => { asked = new URL(r.request().url()); return r.abort(); });
  await page.goto(testcopyUrl('driver'));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await google(page).click();
  await expect.poll(() => asked?.searchParams.get('redirect_to')).toBe(`${testcopyUrl('driver')}/`);
  expect(asked!.searchParams.get('code_challenge')).toBeNull();
  const s = await passwordSession(accounts.fleetDriver);
  await page.goto('about:blank');
  await page.goto(`${testcopyUrl('driver')}/#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer`);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-driver')))).toBe(true);
  await expect(page.getByRole('button', { name: 'Become a driver' })).toHaveCount(0);
});

test('driver: a sign-out that finishes late does not spoil the Google sign-in started after it', async ({ page }) => {
  const app = APPS[0];
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl('driver'));
  await app.signIn(page);
  await phone.open(`${app.back}?code=${googleSaysYes(await phone.tapGoogle(), app.who.email)}`);
  await expect.poll(phone.signedIn).toBe(true);
  // Opened again next day: the app renews the sign-in, and the answer takes its time.
  let answer = () => undefined as void;
  const slow = new Promise<void>((done) => { answer = done; });
  let asked = false;
  await page.route('**/auth/v1/token?grant_type=refresh_token', async (r) => {
    asked = true;
    await slow;
    await r.fulfill({ status: 400, json: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-driver'))!;
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1 }));
  });
  await page.reload();
  await expect.poll(() => asked).toBe(true);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Sign out' }).click();
  await app.signIn(page);
  const code = googleSaysYes(await phone.tapGoogle(), app.who.email);
  const secret = () => page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-driver-code-verifier')));
  expect(await secret()).toBe(true);
  answer();
  await expect.poll(secret).toBe(false); // the late end of the sign-out wiped it
  await phone.open(`${app.back}?code=${code}`);
  await expect.poll(phone.signedIn).toBe(true);
  await expect(page.getByText(FAILED)).toHaveCount(0);
});

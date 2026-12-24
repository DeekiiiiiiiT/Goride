import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { TESTCOPY_API, TESTCOPY_LOGINS, testcopyUrl } from '../testcopySlot';
import { androidPhone, googleSaysYes, type Phone } from './androidApp';

/** Roam Fleet: signing out on a bad connection, then signing in again straight away. */
const owner = (JSON.parse(readFileSync(TESTCOPY_LOGINS, 'utf8')) as { accounts: Record<string, { email: string; password: string }> }).accounts.fleetOwner;
const BACK = 'co.roamenterprise.fleet://login';
// One at a time: signing out ends every session of the login they share.
test.describe.configure({ mode: 'default' });
const google = (page: Page) => page.getByRole('button', { name: 'Continue with Google' });

async function signInWithPassword(page: Page) {
  await page.locator('input[type="email"]').fill(owner.email);
  await page.locator('input[type="password"]').fill(owner.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function signedInPhone(page: Page): Promise<Phone> {
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl('fleet'));
  await signInWithPassword(page);
  await expect.poll(phone.signedIn).toBe(true);
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
  return phone;
}

/** The server gets the sign-out, but its answer is held until `answer()`. */
async function holdSignOut(page: Page) {
  let answer = () => undefined as void;
  const held = new Promise<void>((done) => { answer = done; });
  const seen = { asked: false };
  await page.route('**/auth/v1/logout**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.continue();
    seen.asked = true;
    await held;
    await r.continue();
  });
  return { seen, answer };
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(google(page)).toBeVisible();
}

/** Signed in, and still signed in once everything late has arrived. */
async function staysSignedIn(phone: Phone) {
  await expect.poll(phone.signedIn).toBe(true);
  await phone.page.waitForTimeout(1500);
  expect(await phone.signedIn()).toBe(true);
  await expect(google(phone.page)).toHaveCount(0);
  // The server agrees: signing out ends every session the account has at that moment.
  const token = await phone.page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
    return (JSON.parse(localStorage.getItem(key)!) as { access_token: string }).access_token;
  });
  const env = readFileSync(`apps/fleet/.env.testcopy${process.env.TESTCOPY_SLOT && process.env.TESTCOPY_SLOT !== 'a' ? `-${process.env.TESTCOPY_SLOT}` : ''}`, 'utf8');
  const apikey = /(?:ANON|PUBLISHABLE)_KEY=["']?([^"'\s]+)/.exec(env)?.[1] ?? '';
  const me = await fetch(`${TESTCOPY_API}/auth/v1/user`, { headers: { apikey, authorization: `Bearer ${token}` } });
  expect(me.status).toBe(200);
}

test('fleet: a sign-out that finishes late does not spoil the Google sign-in started after it', async ({ page }) => {
  const phone = await signedInPhone(page);
  const { seen, answer } = await holdSignOut(page);
  await signOut(page);
  await expect.poll(() => seen.asked).toBe(true);
  await google(page).click();
  await page.waitForTimeout(1500);
  const done = page.waitForResponse('**/auth/v1/logout**');
  answer();
  await done;
  await expect.poll(async () => (await phone.opened()).length).toBe(1);
  await page.waitForTimeout(500);
  const url = new URL(String((await phone.opened())[0].options.url));
  await phone.open(`${BACK}?code=${googleSaysYes(url, owner.email)}`);
  await staysSignedIn(phone);
});

for (const seconds of [1, 8]) {
  test(`fleet: a sign-out that finishes ${seconds} s late does not undo the password sign-in made after it`, async ({ page }) => {
    const phone = await signedInPhone(page);
    const { seen, answer } = await holdSignOut(page);
    await signOut(page);
    await expect.poll(() => seen.asked).toBe(true);
    await signInWithPassword(page);
    await page.waitForTimeout(seconds * 1000);
    const done = page.waitForResponse('**/auth/v1/logout**');
    answer();
    await done;
    await staysSignedIn(phone);
  });
}

test('fleet: signed out with no signal, the phone is still signed out when the app opens again', async ({ page }) => {
  const phone = await signedInPhone(page);
  await page.route('**/auth/v1/logout**', (r) => r.abort());
  await signOut(page);
  await expect.poll(phone.signedIn).toBe(false);
  await page.reload();
  await expect(google(page)).toBeVisible();
  // …and signing in again works.
  await signInWithPassword(page);
  await staysSignedIn(phone);
});

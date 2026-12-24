import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { testcopyUrl } from '../testcopySlot';
import { androidPhone, sql } from './androidApp';
import { startMailAuth, tapMailLink, type MailAuth } from './mailAuth';

/** Confirm and reset links, with real emails from a real (local) sign-in server. New people each time; removed after. */
const DRIVER = 'co.roamenterprise.driver://login';
const PLUG = 'co.roam.plug://login';
const WEB = testcopyUrl('driver');
const PASS = `Roam-${randomUUID()}`;
let mail: MailAuth;
const made: string[] = [];
const someone = () => { const e = `phone-link-${randomUUID().slice(0, 8)}@local.test`; made.push(e); return e; };

test.beforeAll(async () => { mail = await startMailAuth([DRIVER, `${DRIVER}/reset-password`, PLUG, `${WEB}/**`]); });
test.afterAll(() => {
  mail?.stop();
  if (made.length) sql(`delete from auth.users where email in (${made.map((e) => `'${e}'`).join(',')})`);
});

/** The 45-second wait before Resend counts down in about a second. Only one-second timers run faster. */
const quickCountdown = (page: Page) =>
  page.addInitScript(() => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => real(f, ms === 1000 ? 20 : ms, ...a)) as typeof window.setTimeout;
  });

const signUp = async (page: Page, email: string) => {
  await page.goto(WEB);
  await page.getByRole('button', { name: 'Become a driver' }).click();
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASS);
  await page.getByLabel('Confirm password').fill(PASS);
  await page.getByRole('checkbox').check({ force: true });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
};
const onlyACode = (to: string, back: string) => {
  expect(to.startsWith(`${back}?`)).toBe(true);
  expect(new URL(to).searchParams.get('code'), to).toBeTruthy();
  expect(to).not.toMatch(/token/);
};
const signInByPassword = async (page: Page, email: string, password: string) => {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};
const resetFrom = async (page: Page, email: string) => {
  sql(`update auth.users set email_confirmed_at = now() where email = '${email}'`);
  await page.goto(WEB);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  return tapMailLink(await mail.link(email, 2));
};
const newPassword = async (page: Page) => {
  const next = `New-${randomUUID()}`;
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByLabel('Confirm new password').fill(next);
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
  return next;
};

test('driver app: the confirm link brings a code and signs the new driver in; used again it says so', async ({ page }) => {
  const email = someone();
  const phone = await androidPhone(page);
  await mail.use(page);
  await signUp(page, email);
  const link = await mail.link(email);
  const to = await tapMailLink(link);
  onlyACode(to, DRIVER);
  await phone.open(to);
  await expect.poll(phone.signedIn).toBe(true);
  expect(sql(`select raw_user_meta_data->>'role' from auth.users where email = '${email}'`)).toBe('driver');
  const again = await tapMailLink(link);
  await page.evaluate(() => { localStorage.clear(); indexedDB.databases().then((l) => l.forEach((d) => d.name && indexedDB.deleteDatabase(d.name))); });
  await page.goto(WEB);
  await phone.open(again);
  await expect(page.getByText('That link has expired or was already used.')).toBeVisible();
});

test('driver app: Resend email also brings a code, and it signs in', async ({ page }) => {
  const email = someone();
  await quickCountdown(page);
  const phone = await androidPhone(page);
  await mail.use(page);
  await signUp(page, email);
  await mail.link(email);
  await page.getByRole('button', { name: 'Resend email', exact: true }).click();
  await expect(page.getByText(`We sent another email to ${email}.`)).toBeVisible();
  const to = await tapMailLink(await mail.link(email, 2));
  onlyACode(to, DRIVER);
  await phone.open(to);
  await expect.poll(phone.signedIn).toBe(true);
});

test('driver app: a Resend that fails leaves the first email working', async ({ page }) => {
  const email = someone();
  await quickCountdown(page);
  const phone = await androidPhone(page);
  await mail.use(page);
  await signUp(page, email);
  const to = await tapMailLink(await mail.link(email));
  await page.route('**/auth/v1/signup**', (r) => r.fulfill({ status: 429, json: { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }, headers: { 'access-control-allow-origin': '*' } }));
  await page.getByRole('button', { name: 'Resend email', exact: true }).click();
  await expect(page.getByText('Too many emails in a short time.')).toBeVisible();
  await phone.open(to);
  await expect.poll(phone.signedIn).toBe(true);
});

test('driver app: a confirm link opened on another phone explains itself, and the password works', async ({ page, browser }) => {
  const email = someone();
  const other = await browser.newContext();
  const first = await other.newPage();
  await androidPhone(first);
  await mail.use(first);
  await signUp(first, email);
  const to = await tapMailLink(await mail.link(email));
  await other.close();
  const phone = await androidPhone(page);
  await mail.use(page);
  await page.goto(WEB);
  await phone.open(to);
  await expect(page.getByText("We couldn't finish signing you in. Try again, or use your email and password.")).toBeVisible();
  await signInByPassword(page, email, PASS);
  await expect.poll(phone.signedIn).toBe(true);
});

test('driver app: the reset link opens Set a new password, and the new one signs in', async ({ page }) => {
  const email = someone();
  const phone = await androidPhone(page);
  await mail.use(page);
  await signUp(page, email);
  await mail.link(email);
  const to = await resetFrom(page, email);
  onlyACode(to, `${DRIVER}/reset-password`);
  await phone.open(to);
  const next = await newPassword(page);
  await page.goto(`${WEB}/?view=login`);
  await signInByPassword(page, email, next);
  await expect.poll(phone.signedIn).toBe(true);
});

test('driver website: confirm, resend and reset links work as before', async ({ page }) => {
  const [email, second] = [someone(), someone()];
  await mail.use(page);
  await signUp(page, email);
  await page.goto('about:blank');
  await page.goto(await tapMailLink(await mail.link(email)));
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-driver')))).toBe(true);
  await page.evaluate(() => { localStorage.clear(); indexedDB.databases().then((l) => l.forEach((d) => d.name && indexedDB.deleteDatabase(d.name))); });
  await page.goto('about:blank');

  await signUp(page, second);
  await mail.link(second);
  await page.goto(await resetFrom(page, second));
  await newPassword(page);
});

test('driver website: Resend email link still signs in', async ({ page }) => {
  const email = someone();
  await quickCountdown(page);
  await mail.use(page);
  await signUp(page, email);
  await mail.link(email);
  await page.getByRole('button', { name: 'Resend email', exact: true }).click();
  const to = await tapMailLink(await mail.link(email, 2));
  await page.goto('about:blank');
  await page.goto(to);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-driver')))).toBe(true);
});

test('plug app: confirm link signs in; reset link opens Choose a new password', async ({ page }) => {
  const email = someone();
  const phone = await androidPhone(page);
  await mail.use(page);
  await page.goto(testcopyUrl('plug'));
  await page.getByRole('button', { name: 'New here? Create account' }).click();
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(PASS);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  const to = await tapMailLink(await mail.link(email));
  onlyACode(to, PLUG);
  await phone.open(to);
  await expect.poll(phone.signedIn).toBe(true);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('about:blank');
  await page.goto(testcopyUrl('plug'));
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByRole('button', { name: 'Forgot password' }).click();
  await phone.open(await tapMailLink(await mail.link(email, 2)));
  await expect(page).toHaveURL(/#\/reset/);
});

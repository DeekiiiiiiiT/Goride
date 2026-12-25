/**
 * "A new version is ready" (docs/plans/driver-balances-update.md). The app runs as in the Android app and a
 * pretend Google Play answers (e2e/phone-signin/androidApp.ts). Google's own window needs a real phone.
 */
import type { Page } from '@playwright/test';
import { androidPhone, type Phone } from '../phone-signin/androidApp';
import { DRIVER_URL } from './support/accounts';
import { expect, test } from './support/fixtures';
import { finishTrip, logToll, startTrip } from './support/flows';
import { autoCamera, expectOffline, expectOnline, menu, shot } from './support/phone';

const newer = (build = 40, more: Record<string, unknown> = {}) => ({
  info: { updateAvailability: 2, currentVersionCode: String(build), availableVersionCode: '42', currentVersionName: '1.0.39', immediateUpdateAllowed: true, ...more },
});
const panel = (page: Page) => page.getByTestId('app-update-panel');
const must = (page: Page) => page.getByTestId('app-update-must');
const home = (page: Page) => expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });

/** What Driver Admin > Settings > App version holds, answered here so every check has its own. */
async function rules(page: Page, r: { minBuild?: number; whatsNew?: string[]; whatsNewBuild?: number } | 'down') {
  await page.route('**/platform-status?segment=driver', (route) =>
    r === 'down'
      ? route.abort()
      : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { appUpdate: { minBuild: r.minBuild ?? null, whatsNew: r.whatsNew ?? [], whatsNewBuild: r.whatsNewBuild ?? null } } }),
  );
}
async function open(page: Page, store: Parameters<Phone['play']>[0], r: Parameters<typeof rules>[1] = {}): Promise<Phone> {
  const phone = await androidPhone(page);
  await rules(page, r);
  await page.goto(DRIVER_URL);
  await home(page);
  await phone.play(store);
  await page.reload();
  await home(page);
  return phone;
}
const none = async (page: Page) => {
  await page.waitForTimeout(2500);
  await expect(panel(page)).toHaveCount(0);
  await expect(must(page)).toHaveCount(0);
};

test('a newer version: the panel, what is new, and Update hands over to Google Play', async ({ page, net }, info) => {
  void net;
  const phone = await open(page, newer(), { whatsNew: ['Gas card balance', 'Toll tag balance'], whatsNewBuild: 41 });
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'A new version is ready' })).toContainText('Toll tag balance');
  await page.waitForTimeout(1200);
  await shot(page, 'update-panel', info);
  await panel(page).getByRole('button', { name: 'Update' }).click();
  await expect.poll(async () => (await phone.calls('AppUpdate', 'performImmediateUpdate')).length).toBe(1);
  expect(await phone.calls('AppUpdate', 'openAppStore')).toHaveLength(0);
});

test('nothing newer: nothing shows, also below the oldest version allowed', async ({ page, net }) => {
  void net;
  await open(page, { info: { updateAvailability: 1, currentVersionCode: '40' } }, { minBuild: 99 });
  await none(page);
});

test('Later: gone for today, back tomorrow', async ({ page, net }) => {
  void net;
  await open(page, newer());
  await panel(page).getByRole('button', { name: 'Later' }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.reload();
  await home(page);
  await none(page);
  await page.evaluate(() => localStorage.setItem('roam_driver_update_later', '2026-01-01'));
  await page.reload();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
});

test('swiping or pressing Escape is the same as Later; old news is not shown', async ({ page, net }) => {
  void net;
  await open(page, newer(41), { whatsNew: ['Old news'], whatsNewBuild: 41 });
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).not.toContainText('Old news');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('roam_driver_update_later'))).toMatch(/^\d{4}-\d\d-\d\d$/);
});

test('too old: a full screen with only Update; Escape and Tab do not get past it', async ({ page, net }, info) => {
  void net;
  const phone = await open(page, newer(40), { minBuild: 41 });
  await expect(must(page)).toBeVisible();
  await expect(must(page)).toContainText('Update to keep going');
  await expect(must(page).getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(must(page).getByRole('button', { name: 'Update' })).toBeFocused();
  await page.waitForTimeout(1000);
  await shot(page, 'must-update', info);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await phone.calls('AppUpdate', 'performImmediateUpdate')).length).toBe(1);
});

test('exactly the oldest version allowed is still fine; settings that cannot be read stop nobody', async ({ page, net }) => {
  void net;
  await open(page, newer(41), { minBuild: 41 });
  await expect(panel(page)).toBeVisible();
  await expect(must(page)).toHaveCount(0);
  await page.unroute('**/platform-status?segment=driver');
  await rules(page, 'down');
  await page.reload();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
});

test('Google says no: Cancel keeps the panel; failing or not allowed opens the store page; no store says so', async ({ page, net }) => {
  void net;
  const phone = await open(page, { ...newer(), code: 1 });
  const update = panel(page).getByRole('button', { name: 'Update' });
  await update.click();
  await expect(update).toBeEnabled();
  await expect(panel(page)).toBeVisible();
  expect(await phone.calls('AppUpdate', 'openAppStore')).toHaveLength(0);

  await phone.play({ ...newer(), code: 2 });
  await update.click();
  await expect.poll(async () => (await phone.calls('AppUpdate', 'openAppStore')).length).toBe(1);

  await phone.play(newer(40, { immediateUpdateAllowed: false }));
  await update.click();
  await expect.poll(async () => (await phone.calls('AppUpdate', 'openAppStore')).length).toBe(2);

  await phone.play({ ...newer(40, { immediateUpdateAllowed: false }), fail: ['openAppStore'] });
  await update.click();
  await expect(panel(page).getByRole('alert')).toContainText("Couldn't open the store");
});

test('Google Play cannot be asked: nothing shows and the app works', async ({ page, net }) => {
  void net;
  await open(page, { ...newer(), fail: ['getAppUpdateInfo'] }, { minBuild: 99 });
  await none(page);
});

test('no signal: nobody is stopped', async ({ page, net }) => {
  await open(page, newer(), { minBuild: 41 });
  await expect(must(page)).toBeVisible();
  await net.off(page);
  await expect(must(page)).toHaveCount(0, { timeout: 60_000 });
});

test('it waits: not over another page, a fuel log or an open sheet', async ({ page, net }) => {
  void net;
  const phone = await androidPhone(page);
  await rules(page, {});
  await page.goto(DRIVER_URL);
  await home(page);
  await menu(page, 'Expenses');
  await phone.play(newer());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await none(page);
  await page.getByRole('button', { name: /Log expense/i }).filter({ visible: true }).first().click();
  await none(page);
  await page.reload();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
});

test('must update also waits while the driver is logging fuel', async ({ page, net }) => {
  void net;
  const phone = await androidPhone(page);
  await rules(page, { minBuild: 41 });
  await page.goto(DRIVER_URL);
  await home(page);
  await menu(page, 'Expenses');
  await page.getByRole('button', { name: /Log expense/i }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: /fuel/i }).filter({ visible: true }).first().click();
  await expect(page.locator('[data-frame="nav"]')).toHaveCount(0);
  await phone.play(newer());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await none(page);
});

test('the website never asks', async ({ driver }) => {
  await driver.evaluate(() => localStorage.setItem('__play', '{"info":{"updateAvailability":2}}'));
  await driver.reload();
  await home(driver);
  await none(driver);
});

test('light look, both', async ({ page, net }, info) => {
  void net;
  await open(page, newer());
  await expect(panel(page)).toBeVisible();
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.waitForTimeout(1000);
  await shot(page, 'update-panel-light', info);
});

test('must update says how many saved items stay on the phone', async ({ page, net }) => {
  autoCamera(page);
  const phone = await androidPhone(page);
  await rules(page, { minBuild: 41 });
  await page.goto(DRIVER_URL);
  await home(page);
  await net.off(page);
  await expectOffline(page);
  await logToll(page);
  // The server is up but can't save yet, so the item is still on the phone.
  await page.route(/functions\/v1\/fleet-/, (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, json: { error: 'busy' } }) : r.fallback()));
  await net.on(page);
  await expectOnline(page);
  await phone.play(newer());
  await page.reload();
  await expect(must(page)).toContainText('1 saved item stays on this phone', { timeout: 60_000 });
});

test('both wait for a Start Trip trip, running or waiting for its fare', async ({ page, net }) => {
  void net;
  const phone = await androidPhone(page);
  await rules(page, { minBuild: 41 });
  await page.goto(DRIVER_URL);
  await home(page);
  await startTrip(page);
  await phone.play(newer());
  await page.reload();
  await home(page);
  await none(page);
  await finishTrip(page);
  await expect(must(page)).toBeVisible({ timeout: 60_000 });
});

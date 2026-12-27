/**
 * "A new version is ready" in the Roam Fleet app. The app runs as in the Android app and a pretend Google Play
 * answers (e2e/phone-signin/androidApp.ts). Google's own window needs a real phone.
 */
import { expect, test, type Page } from '@playwright/test';
import { androidPhone, sql, type Phone } from './phone-signin/androidApp';
import { signInAs } from './dominionTestcopySignIn';

const newer = (build = 12, more: Record<string, unknown> = {}) => ({
  info: { updateAvailability: 2, currentVersionCode: String(build), availableVersionCode: '14', currentVersionName: '1.0.11', immediateUpdateAllowed: true, ...more },
});
const panel = (page: Page) => page.getByTestId('app-update-panel');
const must = (page: Page) => page.getByTestId('app-update-must');
const nav = (page: Page, name: string) => page.locator('[data-frame="nav"]').getByRole('button', { name });
const home = (page: Page) => expect(page.locator('nav [data-home][aria-current="page"]')).toBeAttached({ timeout: 60_000 });
const back = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    w.Capacitor.fromNative({ callbackId: w.__heard.backButton, pluginId: 'App', methodName: 'addListener', success: true, save: true, data: { canGoBack: false } });
  });

type Rules = { minBuild?: number; whatsNew?: string[]; whatsNewBuild?: number } | 'down';
/** What Fleet Admin > Settings > App version holds, answered here so every check has its own. */
async function rules(page: Page, r: Rules) {
  await page.route('**/platform-status?segment=fleet', (route) =>
    r === 'down'
      ? route.abort()
      : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { appUpdate: { minBuild: r.minBuild ?? null, whatsNew: r.whatsNew ?? [], whatsNewBuild: r.whatsNewBuild ?? null } } }),
  );
}
async function open(page: Page, store: Parameters<Phone['play']>[0], r: Rules = {}): Promise<Phone> {
  const phone = await androidPhone(page);
  await rules(page, r);
  await page.goto('/');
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
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(1200);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/fleet-${name}.png` });
};

test('a newer version: the panel, what is new, and Update hands over to Google Play', async ({ page }) => {
  const phone = await open(page, newer(), { whatsNew: ['Bank payments from drivers', 'Not seen in the bank'], whatsNewBuild: 13 });
  await expect(page.getByRole('dialog', { name: 'A new version is ready' })).toContainText('Not seen in the bank');
  await shot(page, 'update-panel');
  for (const name of ['Update', 'Later']) {
    const box = await panel(page).getByRole('button', { name }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(48);
    expect(box!.y + box!.height).toBeLessThanOrEqual(852);
  }
  await panel(page).getByRole('button', { name: 'Update' }).click();
  await expect.poll(async () => (await phone.calls('AppUpdate', 'performImmediateUpdate')).length).toBe(1);
  expect(await phone.calls('AppUpdate', 'openAppStore')).toHaveLength(0);
});

test('nothing newer: nothing shows, also below the oldest version allowed', async ({ page }) => {
  await open(page, { info: { updateAvailability: 1, currentVersionCode: '12' } }, { minBuild: 99 });
  await none(page);
});

test('Later: gone for today, back tomorrow', async ({ page }) => {
  await open(page, newer());
  await panel(page).getByRole('button', { name: 'Later' }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.reload();
  await home(page);
  await none(page);
  await page.evaluate(() => localStorage.setItem('roam_fleet_update_later', '2026-01-01'));
  await page.reload();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
});

test('Escape and the phone\'s Back button are the same as Later; old news is not shown', async ({ page }) => {
  await open(page, newer(13), { whatsNew: ['Old news'], whatsNewBuild: 13 });
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).not.toContainText('Old news');
  await back(page);
  await expect(panel(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('roam_fleet_update_later'))).toMatch(/^\d{4}-\d\d-\d\d$/);
  await page.evaluate(() => localStorage.removeItem('roam_fleet_update_later'));
  await page.reload();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('too old: a full screen with only Update; Escape and Tab stay on it, Back leaves the app', async ({ page }) => {
  const phone = await open(page, newer(12), { minBuild: 13 });
  await expect(must(page)).toContainText('Update to keep going');
  await expect(must(page).getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(must(page).getByRole('button', { name: 'Update' })).toBeFocused();
  await shot(page, 'must-update');
  await back(page);
  await expect.poll(async () => (await phone.calls('App', 'minimizeApp')).length).toBe(1);
  await expect(must(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await phone.calls('AppUpdate', 'performImmediateUpdate')).length).toBe(1);
});

test('exactly the oldest version allowed is still fine; settings that cannot be read stop nobody', async ({ page }) => {
  await open(page, newer(12), { minBuild: 12 });
  await expect(panel(page)).toBeVisible();
  await expect(must(page)).toHaveCount(0);
  await page.unroute('**/platform-status?segment=fleet');
  await rules(page, 'down');
  await page.reload();
  await expect(panel(page)).toBeVisible({ timeout: 60_000 });
  await expect(must(page)).toHaveCount(0);
});

test('Google says no: Cancel keeps the panel; failing or not allowed opens the store page; no store says so', async ({ page }) => {
  const phone = await open(page, { ...newer(), code: 1 });
  const update = panel(page).getByRole('button', { name: 'Update' });
  await update.click();
  await expect(update).toBeEnabled();
  await expect(panel(page)).toBeVisible();
  expect(await phone.calls('AppUpdate', 'openAppStore')).toHaveLength(0);

  await phone.play({ ...newer(), code: 2 });
  await update.click();
  await expect.poll(async () => (await phone.calls('AppUpdate', 'openAppStore')).length).toBe(1);

  await phone.play(newer(12, { immediateUpdateAllowed: false }));
  await update.click();
  await expect.poll(async () => (await phone.calls('AppUpdate', 'openAppStore')).length).toBe(2);

  await phone.play({ ...newer(12, { immediateUpdateAllowed: false }), fail: ['openAppStore'] });
  await update.click();
  await expect(panel(page).getByRole('alert')).toContainText("Couldn't open the store");
});

test('Google Play cannot be asked: nothing shows and the app works', async ({ page }) => {
  await open(page, { ...newer(), fail: ['getAppUpdateInfo'] }, { minBuild: 99 });
  await none(page);
  await nav(page, 'Drivers').click();
  await expect(nav(page, 'Drivers')).toHaveAttribute('aria-current', 'page');
});

test('no signal: nobody is stopped, and it comes back with the signal', async ({ page, context }) => {
  await open(page, newer(), { minBuild: 13 });
  await expect(must(page)).toBeVisible();
  await context.setOffline(true);
  await expect(must(page)).toHaveCount(0);
  await context.setOffline(false);
  await expect(must(page)).toBeVisible();
});

for (const [name, r] of [['a new version', {}], ['must update', { minBuild: 13 }]] as const) {
  test(`${name} waits: not over another page or an open sheet, then shows on the Dashboard`, async ({ page }) => {
    const phone = await androidPhone(page);
    await rules(page, r);
    await page.goto('/');
    await home(page);
    await nav(page, 'Drivers').click();
    await phone.play(newer());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await none(page);
    await page.locator('nav [data-home]').click();
    const shown = page.getByTestId(/^app-update-(panel|must)$/);
    await expect(shown).toBeVisible();

    // Open the menu first, then let the store answer.
    await phone.play({ info: { updateAvailability: 1 } });
    await page.reload();
    await home(page);
    await nav(page, 'More').click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
    await phone.play(newer());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await none(page);
    await back(page);
    await expect(shown).toBeVisible();
  });
}

test('the website never asks', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('__play', '{"info":{"updateAvailability":2}}'));
  await page.reload();
  await home(page);
  await none(page);
});

test('small phone and tablet: everything fits', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, newer(), { whatsNew: ['Bank payments from drivers', 'Not seen in the bank', 'Faster week close'], whatsNewBuild: 13 });
  const later = panel(page).getByRole('button', { name: 'Later' });
  await expect(later).toBeInViewport({ ratio: 1 });
  await shot(page, 'update-small');
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(later).toBeInViewport({ ratio: 1 });
  await shot(page, 'update-tablet');
});

test.describe('Fleet Admin > Settings > App version', () => {
  const KEY = `key = 'platform:settings:fleet'`;
  const saved = () => JSON.parse(sql(`select coalesce((select (value -> 'appUpdate')::text from public.kv_store_37f42386 where ${KEY}), 'null')`));
  let before = '';
  test.beforeAll(() => { before = sql(`select coalesce((select replace(encode(convert_to(value::text, 'UTF8'), 'base64'), chr(10), '') from public.kv_store_37f42386 where ${KEY}), '')`); });
  test.afterAll(() => {
    sql(`delete from public.kv_store_37f42386 where ${KEY}`);
    if (before) sql(`insert into public.kv_store_37f42386 (key, value) values ('platform:settings:fleet', convert_from(decode('${before}', 'base64'), 'UTF8')::jsonb)`);
  });

  test('staff set it, phones get it, and an owner cannot change it', async ({ browser, baseURL }) => {
    const ADMIN = 'test-results/.fleet-app-update-admin.json';
    await signInAs('dominionOwner', `${baseURL}/admin`, ADMIN);
    const ctx = await browser.newContext({ storageState: ADMIN, viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
    const page = await ctx.newPage();
    const read = page.waitForRequest((r) => r.url().endsWith('/admin/platform-settings'));
    await page.goto(`${baseURL}/admin/settings/app-version`);
    const base = (await read).url().split('/functions/v1/')[0];
    const oldest = page.getByLabel(/Oldest version allowed/);
    await expect(oldest).toHaveValue('');
    await oldest.fill('12x');
    await expect(oldest).toHaveValue('12');
    await page.getByLabel("What's new, line 1").fill('Bank payments');
    await page.getByLabel("What's new, line 3").fill('Week close');
    await page.getByLabel(/New in version/).fill('13');
    await shot(page, 'admin-app-version');
    const save = async () => {
      const put = page.waitForResponse((r) => r.request().method() === 'PUT');
      await page.getByRole('button', { name: 'Save changes' }).click();
      expect((await put).status()).toBe(200);
    };
    await save();
    const want = { minBuild: 12, whatsNew: ['Bank payments', 'Week close'], whatsNewBuild: 13 };
    expect(saved()).toEqual(want);
    // Phones may get an answer up to 30 seconds old.
    await expect.poll(async () => (await (await page.request.get(`${base}/functions/v1/fleet-core/platform-status?segment=fleet`)).json()).appUpdate, { timeout: 40_000 }).toEqual(want);

    // Another tab's save keeps it; clearing the number lets everyone on.
    await page.reload();
    await expect(oldest).toHaveValue('12');
    await oldest.fill('');
    await save();
    expect(saved()).toEqual({ ...want, minBuild: null });
    await ctx.close();

    const owner = await browser.newContext({ storageState: 'test-results/.fleet-app-update-owner.json' });
    const op = await owner.newPage();
    const ask = op.waitForRequest((r) => r.url().includes('/functions/v1/') && /^Bearer ey/.test(r.headers().authorization ?? ''));
    await op.goto(`${baseURL}/`);
    const { authorization, apikey } = (await ask).headers();
    const res = await op.request.put(`${base}/functions/v1/fleet-core/admin/platform-settings`, { headers: { authorization, apikey, 'X-Roam-Settings-Segment': 'fleet' }, data: { appUpdate: { minBuild: 9999 } } });
    expect(res.status()).toBeGreaterThanOrEqual(401);
    expect(saved().minBuild).toBeNull();
    await owner.close();
  });
});

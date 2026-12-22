/** P1.6 — online-only (Group 3) actions say "Needs signal" calmly; nothing is queued, nothing spins. */
import type { Page } from '@playwright/test';
import { DRIVER_URL } from './support/accounts';
import { expect, test } from './support/fixtures';
import { openLogExpenses } from './support/flows';
import { Net } from './support/net';
import { expectOffline, menu, outbox, shot } from './support/phone';

const NEEDS_SIGNAL = 'Needs signal — nothing was changed. Your details are still here. Try again.';

async function openProfile(page: Page) {
  await page.getByRole('button', { name: 'Profile' }).last().click();
  await expect(page.getByText('Personal Information').first()).toBeVisible();
}

test.describe('P1.6 Needs signal', () => {
  test('expenses offline: Maintenance and Other say Needs signal; Fuel and Tolls still open', async ({ driver, net }, info) => {
    await openLogExpenses(driver);
    await net.off(driver);
    await expectOffline(driver);
    for (const id of ['Maintenance', 'Other Expenses']) {
      const tile = driver.getByTestId(`expense-category-${id}`);
      await expect(tile).toBeDisabled();
      await expect(tile).toContainText('Needs signal');
    }
    await expect(driver.getByTestId('expense-category-Fuel')).toBeEnabled();
    await expect(driver.getByTestId('expense-category-Tolls')).toBeEnabled();
    await shot(driver, 'expense categories offline', info);
  });

  test('fleet invites offline: opened with no signal and no saved list says "No saved copy …", not "No pending invites"; Leave fleet greyed', async ({ driver, net }, info) => {
    // L5: the invites list is a saved copy now; this checks the phone that has none.
    await net.off(driver);
    await driver.evaluate(async () => {
      const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('roam_driver_offline_v1'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const tx = db.transaction('snapshots', 'readwrite');
      const store = tx.objectStore('snapshots');
      const keys: IDBValidKey[] = await new Promise((res) => { const g = store.getAllKeys(); g.onsuccess = () => res(g.result); });
      for (const k of keys) if (String(k).split('|')[2] === 'fleet-invites') store.delete(k);
      await new Promise((res) => (tx.oncomplete = () => res(null)));
      db.close();
    });
    await driver.reload();
    await expectOffline(driver);
    await openProfile(driver);
    await driver.getByText('Fleet invites').first().click();
    await driver.getByRole('tab', { name: /^Invites/ }).click();
    await expect(driver.getByTestId('invites-not-loaded')).toContainText('No saved copy on this phone. Connect to see this.');
    await expect(driver.getByText('No pending invites')).toHaveCount(0);
    await driver.getByRole('tab', { name: 'My fleet' }).click();
    const leave = driver.getByRole('button', { name: 'Leave fleet' });
    if (await leave.count()) {
      await expect(leave).toBeDisabled();
      await expect(driver.getByTestId('needs-signal').first()).toBeVisible();
    }
    await shot(driver, 'fleet invites offline', info);
  });

  test('bank details offline: not shown, not saved on the phone, and nothing is kept to send later', async ({ driver, net }, info) => {
    await openProfile(driver);
    await driver.getByText('Personal Information').first().click();
    await driver.getByRole('tab', { name: 'Bank' }).click();
    const save = driver.getByRole('button', { name: 'Save bank details' });
    await expect(save).toBeVisible();
    const before = (await outbox(driver)).length;
    await net.off(driver);
    await expectOffline(driver);
    // L5 (G2-14): with no signal the bank fields and Save make way for one sentence.
    await expect(save).toHaveCount(0);
    await expect(driver.getByTestId('bank-not-saved')).toHaveText('Bank details are not saved on this phone. Connect to see or change them.');
    await shot(driver, 'bank details offline', info);
    expect((await outbox(driver)).length).toBe(before);
  });

  test('weak signal: a save that hangs stops at 8 s with "Needs signal — nothing was changed…", the button comes back', async ({ driver, net }, info) => {
    await openProfile(driver);
    await driver.getByText('Personal Information').first().click();
    await driver.getByRole('tab', { name: 'Bank' }).click();
    const save = driver.getByRole('button', { name: /Save bank details|Saving/ });
    await expect(save).toBeVisible();
    await driver.getByLabel('Name on Account').fill('Test Driver');
    await driver.getByLabel('Account Number').fill('000');
    net.hangRequests('POST', /fleet-core\/drivers$/, 20_000);
    const started = Date.now();
    await driver.getByRole('button', { name: 'Save bank details' }).click();
    await expect(driver.getByText(NEEDS_SIGNAL)).toBeVisible({ timeout: 12_000 });
    const took = Date.now() - started;
    expect(took).toBeGreaterThan(7_000);
    expect(took).toBeLessThan(11_500);
    await expect(driver.getByRole('button', { name: 'Save bank details' })).toBeEnabled();
    await shot(driver, 'weak signal 8 s', info);
    // Never tried again behind the driver's back.
    expect(net.sent('POST', /fleet-core\/drivers$/).length).toBe(1);
  });

  test('delete account offline: greyed with Needs signal', async ({ driver, net }, info) => {
    await menu(driver, 'Settings');
    const del = driver.getByTestId('driver-delete-account');
    await expect(del).toBeEnabled();
    await net.off(driver);
    await expectOffline(driver);
    await expect(del).toBeDisabled();
    await expect(del).toContainText('Needs signal');
    await shot(driver, 'delete account offline', info);
  });

  test('delete account with work still on the phone: refused with the reason, the delete box never opens', async ({ driver, net }, info) => {
    // A toll saved with no signal, then the signal comes back but the server refuses sends.
    await net.off(driver);
    const { logToll } = await import('./support/flows');
    await logToll(driver);
    // The server is having trouble, so it stays on the phone.
    net.failRequests('POST', /toll\/v2\/driver-cash$/);
    await net.on(driver);
    await menu(driver, 'Settings');
    await driver.getByTestId('driver-delete-account').click();
    const blocked = driver.getByTestId('delete-blocked-unsent');
    await expect(blocked).toBeVisible({ timeout: 70_000 });
    await expect(blocked).toContainText("haven't reached your fleet yet");
    await expect(driver.getByRole('dialog').filter({ hasText: /delete/i })).toHaveCount(0);
    await shot(driver, 'delete refused unsent', info);
    expect((await outbox(driver)).some((r) => r.item.type === 'SUBMIT_CASH_TOLL' && r.state === 'waiting')).toBe(true);
  });

  test('theme and menu work with no signal (local controls)', async ({ driver, net }) => {
    await net.off(driver);
    await expectOffline(driver);
    const html = driver.locator('html');
    const wasDark = ((await html.getAttribute('class')) ?? '').includes('dark');
    await menu(driver, 'Settings');
    await driver.getByRole('switch', { name: /dark/i }).click();
    await expect.poll(async () => ((await html.getAttribute('class')) ?? '').includes('dark')).toBe(!wasDark);
    await driver.getByRole('switch', { name: /dark/i }).click();
    await expect(driver.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await menu(driver, 'Expenses');
    await expect(driver.getByRole('button', { name: 'Log expense', exact: true })).toBeVisible();
  });

  test('sign-in: signal drops on the form → typed email stays, "Needs signal to sign in", button greyed; signal back → can sign in', async ({ browser }, info) => {
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
    const net = new Net(ctx);
    await net.install();
    const page = await ctx.newPage();
    await page.goto(DRIVER_URL);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByPlaceholder('you@example.com').fill('nobody@local.test');
    await net.off(page);
    await expect(page.getByTestId('needs-signal')).toContainText('Needs signal to sign in');
    await expect(page.getByPlaceholder('you@example.com')).toHaveValue('nobody@local.test');
    await expect(page.locator('button[form="driver-signin"]')).toBeDisabled();
    await expect(page.getByText('No connection')).toHaveCount(0);
    await shot(page, 'sign-in offline', info);
    await net.on(page);
    // Phone checklist 18 Dec: the sign-in screen re-checks every few seconds and trusts one good answer.
    await expect(page.locator('button[form="driver-signin"]')).toBeEnabled({ timeout: 10_000 });
    await expect(page.getByPlaceholder('you@example.com')).toHaveValue('nobody@local.test');
    await ctx.close();
  });
});

test.describe('Phone checklist 18 Dec', () => {
  test('No connection: Try again moves on at once when signal is back', async ({ browser }, info) => {
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
    const net = new Net(ctx);
    await net.install();
    const page = await ctx.newPage();
    // The phone says offline at opening (airplane mode): the signed-out screens say No connection.
    // (On the phone the app's files are on the phone; here only the phone's hint is faked.)
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
    await net.off(page);
    await page.goto(DRIVER_URL);
    await expect(page.getByText('No connection')).toBeVisible({ timeout: 20_000 });
    await shot(page, 'no connection', info);
    await net.on(page);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('No connection')).toHaveCount(0, { timeout: 5_000 });
    await ctx.close();
  });

  test('icons come from the app itself: no Google icon font, icons drawn with no signal', async ({ driver, net }, info) => {
    const googleIcons: string[] = [];
    driver.on('request', (r) => {
      if (/fonts\.(googleapis|gstatic)\.com.*(Material|materialsymbols)/i.test(r.url())) googleIcons.push(r.url());
    });
    await net.off(driver);
    await driver.reload();
    await expectOffline(driver);
    // Home draws no font icons: ask for the icon font the way a screen with icons does.
    await expect
      .poll(() => driver.evaluate(async () => (await document.fonts.load('24px "Material Symbols Outlined"', 'cloud_off')).length > 0))
      .toBe(true);
    await expect
      .poll(() =>
        driver.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].some((f) => f.family.includes('Material Symbols Outlined') && f.status === 'loaded');
        }),
      )
      .toBe(true);
    expect(googleIcons).toEqual([]);
    await shot(driver, 'icons offline', info);
  });

  test('Send now with no signal: no "still on this phone" pop-up', async ({ driver, net }) => {
    await net.off(driver);
    const { logToll } = await import('./support/flows');
    await logToll(driver);
    const { openItemsOnThisPhone } = await import('./support/phone');
    const sheet = await openItemsOnThisPhone(driver);
    const send = sheet.getByRole('button', { name: 'Send now' }).first();
    if (await send.isEnabled()) await send.click();
    await driver.waitForTimeout(2_500);
    await expect(driver.getByText(/still on this phone\. It sends by itself/)).toHaveCount(0);
  });
});

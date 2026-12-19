/**
 * L3 — saved copies for Toll disputes, My Vehicle and Profile documents (plan 6 G2-07/08/09, 6.1).
 * Disputes are fixed, recognisable rows; the car and papers are the test copy's own.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { Net } from './support/net';
import { expectOffline, expectOnline, menu, shot } from './support/phone';

const NO_COPY = 'No saved copy on this phone. Connect to see this.';
const TOO_OLD = 'This saved copy is too old. Connect to see the latest.';
const DAY = 86_400_000;

function dispute(id: string, plaza: string, leftMinor: number, deadlineInMs: number, state = 'to_send') {
  return {
    id,
    version: 1,
    state,
    platform: 'uber',
    occurredAt: new Date(Date.now() - 2 * DAY).toISOString(),
    plazaName: plaza,
    plate: '5678 JX',
    tollMinor: leftMinor + 10000,
    paidMinor: 10000,
    leftMinor,
    deadline: new Date(Date.now() + deadlineInMs).toISOString(),
    windowDays: 9,
    daysLeft: Math.max(0, Math.round(deadlineInMs / DAY)),
    windowClosed: false,
    red: deadlineInMs <= 2 * DAY,
    canMarkSent: state === 'to_send',
    bearerIfNotSent: { bearer: 'driver', amountMinor: leftMinor },
    text: `Hello Uber, the ${plaza} toll was not fully paid back.`,
  };
}

const DISPUTES = [
  dispute('aaaaaaaa-0000-4000-8000-000000000001', 'Spanish Town Plaza', 45000, 6 * DAY),
  dispute('aaaaaaaa-0000-4000-8000-000000000002', 'Portmore Plaza', 32000, 5 * DAY),
  dispute('aaaaaaaa-0000-4000-8000-000000000003', 'Vineyards Plaza', 18000, 4 * DAY, 'sent'),
];

/** Fixed disputes answer while answering; with no signal the request falls through to `net`. */
async function fakeDisputes(page: Page, net: Net) {
  const state = { answering: true };
  await page.route(/\/toll\/v2\/driver\/disputes(\?.*)?$/, async (route) => {
    if (!state.answering || net.isDown || route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, disputes: DISPUTES }),
    });
  });
  await page.reload();
  return state;
}

async function idb<T>(page: Page, fn: string, arg: unknown): Promise<T> {
  return page.evaluate(
    async ({ fn, arg }) => {
      const db: IDBDatabase = await new Promise((res, rej) => {
        const r = indexedDB.open('roam_driver_offline_v1');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const tx = db.transaction('snapshots', 'readwrite');
      const store = tx.objectStore('snapshots');
      const all: any[] = await new Promise((res) => {
        const g = store.getAll();
        g.onsuccess = () => res(g.result);
      });
      // eslint-disable-next-line no-new-func
      const out = new Function('all', 'store', 'arg', fn)(all, store, arg);
      await new Promise((res) => (tx.oncomplete = () => res(null)));
      db.close();
      return out;
    },
    { fn, arg },
  );
}

const screenOf = 'const s = (r) => String(r.key).split("|")[2];';

async function snapshots(page: Page, screen: string): Promise<any[]> {
  return idb(page, `${screenOf} return all.filter((r) => s(r) === arg).map((r) => r.data);`, screen);
}

async function changeSnapshots(page: Page, screens: string[], how: 'delete' | 'age') {
  await idb(
    page,
    `${screenOf} for (const r of all) { if (!arg.screens.includes(s(r))) continue;
      if (arg.how === 'delete') store.delete(r.key);
      else store.put({ ...r, updatedAt: r.updatedAt - 40 * 86400000, expiresAt: Date.now() - 60000 }); }`,
    { screens, how },
  );
}

async function reopenOffline(page: Page, net: Net) {
  await net.off();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 30_000 });
  await expectOffline(page);
}

async function expectLastUpdatedOnce(page: Page) {
  const lines = page.getByText(/^Last updated Today, \d{1,2}:\d{2}\s?[AP]M$/).filter({ visible: true });
  await expect(lines.first()).toBeVisible({ timeout: 10_000 });
  const texts = (await lines.allInnerTexts()).map((t) => t.trim());
  expect(new Set(texts).size).toBe(texts.length);
}

async function openDisputes(page: Page) {
  await menu(page, 'Tolls to dispute');
  await expect(page.getByTestId('toll-disputes-page')).toBeVisible();
}

async function openVehicle(page: Page) {
  await menu(page, 'My Vehicle');
  await expect(page.getByRole('heading', { name: 'My Vehicle' })).toBeVisible();
}

async function openDocuments(page: Page) {
  await page.getByRole('button', { name: 'Profile', exact: true }).last().click();
  await page.getByRole('button', { name: /Documents/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();
}

/** Visible text of the open screen, without the saved-copy time lines. */
async function screenText(page: Page): Promise<string> {
  const text = await page.locator('main').innerText().catch(async () => page.locator('body').innerText());
  return text
    .replace(/Last updated[^\n]*/g, '')
    .replace(/Offline|Updating…|Slow signal — showing the saved copy/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

test.describe('L3 saved car, papers and tolls', () => {
  test('Toll disputes: no signal shows the saved list and one toll; the three actions need signal', async ({ driver, net }, info) => {
    await fakeDisputes(driver, net);
    await openDisputes(driver);
    await expect(driver.getByText(/2 to send/)).toBeVisible({ timeout: 30_000 });

    await reopenOffline(driver, net);
    await openDisputes(driver);
    const page = driver.getByTestId('toll-disputes-page');
    await expect(page.getByText(/2 to send/)).toBeVisible({ timeout: 5_000 });
    await expect(page).toContainText('J$770.00');
    await expect(page.getByTestId('toll-disputes-sent')).toContainText('Vineyards Plaza');
    await expectLastUpdatedOnce(driver);
    await shot(driver, 'toll disputes offline', info);

    await page.getByTestId('toll-dispute-card-aaaaaaaa-0000-4000-8000-000000000001').click();
    for (const id of ['toll-dispute-copy', 'toll-dispute-open-uber', 'toll-dispute-mark-sent']) {
      await expect(driver.getByTestId(id)).toBeDisabled();
    }
    await expect(driver.getByText(/Needs signal — sending a dispute/)).toBeVisible();
    await expect(driver.getByTestId('toll-dispute-sheet')).toHaveCount(0);
    await shot(driver, 'one toll offline', info);
  });

  test('Toll disputes: a saved deadline that has passed says "Window ended — connect to confirm", never "Time is up"', async ({ driver, net }, info) => {
    await fakeDisputes(driver, net);
    await openDisputes(driver);
    await expect(driver.getByText(/2 to send/)).toBeVisible({ timeout: 30_000 });
    await net.off();
    // The phone's clock has moved past the first toll's deadline since it was saved.
    await idb(
      driver,
      `${screenOf} for (const r of all) { if (s(r) !== 'toll-disputes') continue;
        r.data.disputes[0].deadline = new Date(Date.now() - 3600000).toISOString(); store.put(r); }`,
      null,
    );
    await driver.reload();
    await expectOffline(driver);
    await openDisputes(driver);
    const card = driver.getByTestId('toll-dispute-card-aaaaaaaa-0000-4000-8000-000000000001');
    await expect(card).toContainText('Window ended — connect to confirm', { timeout: 5_000 });
    await expect(driver.getByText('Time is up')).toHaveCount(0);
    await expect(driver.getByText(/1 to send/)).toBeVisible();
    await shot(driver, 'toll window ended offline', info);
  });

  test('Toll disputes: no saved copy and no signal says so — not "No tolls to dispute"', async ({ driver, net }) => {
    await fakeDisputes(driver, net);
    await openDisputes(driver);
    await expect(driver.getByText(/2 to send/)).toBeVisible({ timeout: 30_000 });
    // Back to Home first: the menu entry needs the list, so open the page before the copy goes.
    await net.off();
    await changeSnapshots(driver, ['toll-disputes'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    // No copy → the entry is hidden (the company switch isn't known); nothing claims "none".
    await driver.getByRole('button', { name: /menu/i }).first().click();
    await expect(driver.getByRole('button', { name: 'Tolls to dispute' })).toHaveCount(0);
    await expect(driver.getByText('No tolls to dispute')).toHaveCount(0);
  });

  test('My Vehicle: no signal shows the same car, colour and mileage; no photo is saved', async ({ driver, net }, info) => {
    await openVehicle(driver);
    await expect(driver.getByText('Odometer', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(driver.getByText(/km$/).first()).toBeVisible({ timeout: 30_000 });
    const online = await screenText(driver);
    const [saved] = await snapshots(driver, 'driver-vehicle');
    expect(saved.vehicle).toBeTruthy();
    expect(saved.vehicle.image).toBeUndefined();

    await reopenOffline(driver, net);
    await openVehicle(driver);
    await expect(driver.getByText('Odometer', { exact: true })).toBeVisible({ timeout: 5_000 });
    expect(await screenText(driver)).toBe(online);
    await expect(driver.getByText('No vehicle on file')).toHaveCount(0);
    await expectLastUpdatedOnce(driver);
    await shot(driver, 'my vehicle offline', info);
  });

  test('My Vehicle: no saved copy and no signal → the no-copy words, never "No vehicle on file"', async ({ driver, net }, info) => {
    await openVehicle(driver);
    await expect(driver.getByText('Odometer', { exact: true })).toBeVisible({ timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['driver-vehicle', 'vehicle-mileage'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    await openVehicle(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(NO_COPY, { timeout: 10_000 });
    await expect(driver.getByText('No vehicle on file')).toHaveCount(0);
    await expect(driver.getByText('Loading vehicle…')).toHaveCount(0);
    await shot(driver, 'my vehicle offline no copy', info);
  });

  test('My Vehicle: a copy older than 30 days says it is too old', async ({ driver, net }) => {
    await openVehicle(driver);
    await expect(driver.getByText('Odometer', { exact: true })).toBeVisible({ timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['driver-vehicle'], 'age');
    await driver.reload();
    await expectOffline(driver);
    await openVehicle(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(TOO_OLD, { timeout: 10_000 });
    await expect(driver.getByText('No vehicle on file')).toHaveCount(0);
  });

  test('Documents: no signal keeps the saved names, status and dates; Background Check says Needs signal', async ({ driver, net }, info) => {
    await openDocuments(driver);
    const row = (name: string) => driver.getByText(name, { exact: true }).locator('xpath=../..');
    await expect(row('Vehicle Insurance')).toBeVisible({ timeout: 30_000 });
    const before: Record<string, string> = {};
    for (const n of ["Driver's License", 'Vehicle Insurance', 'Vehicle Inspection (Fitness)', 'Vehicle Registration']) {
      before[n] = (await row(n).innerText()).replace(/\s+/g, ' ');
    }
    await expect(row('Background Check')).toContainText('Valid');

    await reopenOffline(driver, net);
    await openDocuments(driver);
    for (const [n, text] of Object.entries(before)) {
      await expect(row(n)).toHaveText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*')), { timeout: 5_000 });
    }
    await expect(row('Background Check')).toContainText('Needs signal');
    await expect(row('Background Check')).not.toContainText('Valid');
    await shot(driver, 'documents offline', info);
  });

  test('Documents: no saved car with no signal → car papers say Needs signal, never Missing', async ({ driver, net }, info) => {
    await openDocuments(driver);
    await expect(driver.getByText('Vehicle Insurance')).toBeVisible({ timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['driver-vehicle'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    await openDocuments(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(NO_COPY, { timeout: 10_000 });
    for (const n of ['Vehicle Insurance', 'Vehicle Inspection (Fitness)', 'Vehicle Registration']) {
      const r = driver.getByText(n, { exact: true }).locator('xpath=../..');
      await expect(r).toContainText('Needs signal');
      await expect(r).not.toContainText('Missing');
    }
    await shot(driver, 'documents offline no car copy', info);
  });

  test('Signal back: My Vehicle reads again and the saved-copy note goes away', async ({ driver, net }) => {
    await openVehicle(driver);
    await expect(driver.getByText('Odometer', { exact: true })).toBeVisible({ timeout: 30_000 });
    await reopenOffline(driver, net);
    await openVehicle(driver);
    await expectLastUpdatedOnce(driver);
    await net.on(driver);
    await expectOnline(driver);
    await expect(driver.getByTestId('saved-copy-note')).toHaveCount(0, { timeout: 20_000 });
  });
});

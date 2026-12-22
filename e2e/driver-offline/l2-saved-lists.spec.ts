/**
 * L2 — saved copies for Trip history and the Expense list (plan 6 G2-05 / G2-06, 6.1).
 * Trips are fixed, recognisable rows (one waiting for cash, one too old to keep) so the saved copy
 * can't be mistaken for a fresh list. The Expense list uses the test copy's own rows.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { Net } from './support/net';
import { expectOffline, expectOnline, menu, shot } from './support/phone';

const NO_COPY = 'No saved copy on this phone. Connect to see this.';
const TOO_OLD = 'This saved copy is too old. Connect to see the latest.';
const COULD_NOT_UPDATE = "Couldn't update. Showing the saved copy.";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function trip(id: string, status: string, ageMs: number, pickup: string, dropoff: string, fare: number) {
  const at = new Date(Date.now() - ageMs).toISOString();
  return {
    id,
    rider_user_id: 'rider-1',
    status,
    pickup_lat: 18.01,
    pickup_lng: -76.79,
    pickup_address: pickup,
    dropoff_lat: 18.02,
    dropoff_lng: -76.8,
    dropoff_address: dropoff,
    vehicle_option: 'standard',
    fare_estimate_minor: fare,
    fare_final_minor: fare,
    surge_multiplier: 1,
    currency: 'JMD',
    distance_estimate_km: 5,
    eta_pickup_seconds_estimate: 120,
    assigned_driver_user_id: 'me',
    idempotency_key: null,
    cancel_reason: null,
    cancelled_by: null,
    driver_offer_timeout_seconds: 30,
    matching_wave: 1,
    payment_method: 'cash',
    created_at: at,
    completed_at: status === 'completed' ? at : null,
    trip_started_at: at,
    route_polyline_encoded: 'abc123polyline',
    last_driver_lat: 18.015,
    last_driver_lng: -76.795,
    verification_pin: '4321',
  };
}

const TRIPS = [
  trip('11111111-aaaa-4aaa-8aaa-000000000001', 'completed', 2 * HOUR, 'Half Way Tree Square', 'Norman Manley Airport', 250000),
  trip('22222222-bbbb-4bbb-8bbb-000000000002', 'awaiting_cash_settlement', 5 * HOUR, 'Liguanea Plaza', 'Devon House', 180000),
  trip('33333333-cccc-4ccc-8ccc-000000000003', 'completed', 10 * DAY, 'Portmore Mall', 'Spanish Town Road', 90000),
  // Ten weeks ago: outside the eight weeks a phone keeps.
  trip('44444444-dddd-4ddd-8ddd-000000000004', 'completed', 70 * DAY, 'Old Harbour', 'May Pen', 70000),
];

/** Fixed trip-history answer while `answering` is true; with no signal it falls through to `net`. */
async function fakeTrips(page: Page, net: Net) {
  const state = { answering: true };
  await page.route('**/v1/drivers/me/trips**', async (route) => {
    if (!state.answering || net.isDown || route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ trips: TRIPS, total: TRIPS.length, page: 1, limit: 100 }),
    });
  });
  await page.reload();
  return state;
}

/** Saved copies of one screen on this phone, with their data. */
async function snapshots(page: Page, screen: string): Promise<Array<{ key: string; data: any }>> {
  return page.evaluate(async (screen) => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('roam_driver_offline_v1');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all: any[] = await new Promise((res) => {
      const g = db.transaction('snapshots', 'readonly').objectStore('snapshots').getAll();
      g.onsuccess = () => res(g.result);
    });
    db.close();
    return all.filter((r) => String(r.key).split('|')[2] === screen).map((r) => ({ key: r.key, data: r.data }));
  }, screen);
}

async function changeSnapshots(page: Page, screens: string[], how: 'delete' | 'age') {
  await page.evaluate(
    async ({ screens, how }) => {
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
      for (const r of all) {
        if (!screens.includes(String(r.key).split('|')[2])) continue;
        if (how === 'delete') store.delete(r.key);
        else store.put({ ...r, updatedAt: r.updatedAt - 8 * 86_400_000, expiresAt: Date.now() - 60_000 });
      }
      await new Promise((res) => (tx.oncomplete = () => res(null)));
      db.close();
    },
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

async function openTrips(page: Page) {
  await page.getByRole('button', { name: 'Trips', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Trips', exact: true })).toBeVisible();
}

async function openExpenseList(page: Page) {
  await menu(page, 'Expenses');
  await expect(page.getByRole('heading', { name: 'Expenses', level: 1 })).toBeVisible();
}

/** Fuel and Tolls totals once they have loaded. */
async function expenseTotals(page: Page): Promise<string[]> {
  const boxes = [page.getByRole('button', { name: /^Fuel J\$/ }).first(), page.getByRole('button', { name: /^Tolls J\$/ }).first()];
  const out: string[] = [];
  for (const b of boxes) {
    await expect(b).toContainText(/\$\d/, { timeout: 30_000 });
    out.push((await b.innerText()).replace(/\s+/g, ' ').trim());
  }
  return out;
}

/** The rows under a chosen Fuel / Tolls box, as text. */
async function expenseRows(page: Page, which: 'Fuel' | 'Tolls'): Promise<string> {
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: which, exact: true }).click();
  const done = page.getByText(/No fuel this week|No tolls this week|\$[\d,]+\.\d\d/).last();
  await expect(done).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Loading (fuel|toll) logs/)).toHaveCount(0);
  const body = await page.locator('main').innerText().catch(async () => page.locator('body').innerText());
  return body
    .replace(/Last updated[^\n]*/g, '')
    .replace(/Offline|Updating…|Slow signal — showing the saved copy/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

test.describe('L2 saved lists', () => {
  test('Trip history: no signal shows the saved trips; search and date work on the phone', async ({ driver, net }, info) => {
    await fakeTrips(driver, net);
    await openTrips(driver);
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible({ timeout: 30_000 });

    // The phone keeps 8 weeks, no route, no live position, never the PIN.
    const [saved] = await snapshots(driver, 'trip-history');
    expect(saved.data.trips.map((t: any) => t.pickup_address)).toEqual(['Half Way Tree Square', 'Liguanea Plaza', 'Portmore Mall']);
    const raw = JSON.stringify(saved.data);
    for (const gone of ['abc123polyline', '4321', 'last_driver_lat']) expect(raw).not.toContain(gone);

    await reopenOffline(driver, net);
    await openTrips(driver);
    for (const place of ['Half Way Tree Square', 'Liguanea Plaza', 'Portmore Mall']) {
      await expect(driver.getByText(place)).toBeVisible({ timeout: 5_000 });
    }
    await expect(driver.getByText('Last 30 days')).toBeVisible();
    await expectLastUpdatedOnce(driver);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);

    await driver.getByRole('searchbox', { name: 'Search trips' }).fill('devon');
    await expect(driver.getByText('Liguanea Plaza')).toBeVisible();
    await expect(driver.getByText('Half Way Tree Square')).toHaveCount(0);
    await driver.getByRole('searchbox', { name: 'Search trips' }).fill('nowhere at all');
    await expect(driver.getByText('No trips match your search')).toBeVisible();
    await driver.getByRole('searchbox', { name: 'Search trips' }).fill('');
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible();
    await shot(driver, 'trips offline with saved copy', info);
  });

  test('Trip Details offline: saved fare and facts, map and cash collection need signal', async ({ driver, net }, info) => {
    await fakeTrips(driver, net);
    await openTrips(driver);
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible({ timeout: 30_000 });
    await reopenOffline(driver, net);
    await openTrips(driver);

    await driver.getByText('Half Way Tree Square').click();
    const sheet = driver.getByRole('dialog');
    await expect(sheet.getByText('Trip details')).toBeVisible();
    for (const t of ['Fare breakdown', 'Total fare', 'Trip #RM-', 'Norman Manley Airport']) {
      await expect(sheet.getByText(t).first()).toBeVisible();
    }
    await expect(sheet.getByText('Map needs signal')).toBeVisible();
    await expect(sheet.locator('.leaflet-container')).toHaveCount(0);
    await shot(driver, 'trip details offline', info);
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(sheet).toHaveCount(0);

    // A trip waiting for cash opens read-only: "Enter cash received" is off and says why.
    await driver.getByText('Liguanea Plaza').click();
    const cash = driver.getByRole('dialog').getByRole('button', { name: 'Enter cash received' });
    await expect(cash).toBeDisabled();
    await expect(driver.getByRole('dialog').getByTestId('needs-signal').filter({ hasText: 'Needs signal' }).filter({ hasNotText: 'Map' })).toBeVisible();
    await shot(driver, 'trip waiting for cash offline', info);
  });

  test('Trip history: no saved copy and no signal says so — not "No trips found"', async ({ driver, net }, info) => {
    await fakeTrips(driver, net);
    await openTrips(driver);
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible({ timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['trip-history'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    await openTrips(driver);
    const note = driver.getByTestId('saved-copy-note');
    await expect(note).toContainText(NO_COPY, { timeout: 10_000 });
    await expect(note.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(driver.getByText('No trips match your search')).toHaveCount(0);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);
    await shot(driver, 'trips offline no saved copy', info);
  });

  test('Trip history: a copy older than 7 days says it is too old and shows no trips', async ({ driver, net }) => {
    await fakeTrips(driver, net);
    await openTrips(driver);
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible({ timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['trip-history'], 'age');
    await driver.reload();
    await expectOffline(driver);
    await openTrips(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(TOO_OLD, { timeout: 10_000 });
    await expect(driver.getByText('Half Way Tree Square')).toHaveCount(0);
  });

  test('Trip history: online but the server fails → saved trips stay with "Couldn\'t update"; signal back clears it', async ({ driver, net }, info) => {
    const fake = await fakeTrips(driver, net);
    await openTrips(driver);
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible({ timeout: 30_000 });
    fake.answering = false;
    net.failRequests('GET', /\/v1\/drivers\/me\/trips/);
    await driver.reload();
    await openTrips(driver);
    await expect(driver.getByText('Half Way Tree Square')).toBeVisible({ timeout: 30_000 });
    await expect(driver.getByTestId('saved-copy-note')).toContainText(COULD_NOT_UPDATE, { timeout: 15_000 });
    await shot(driver, 'trips refresh failed', info);

    // Back to a working server: a fresh answer replaces the copy and the note goes away.
    await reopenOffline(driver, net);
    fake.answering = true;
    await openTrips(driver);
    await net.on(driver);
    await expectOnline(driver);
    await expect(driver.getByTestId('saved-copy-note')).toHaveCount(0, { timeout: 20_000 });
  });

  test('Expense list: no signal shows the same totals and rows as last time, read-only', async ({ driver, net }, info) => {
    await openExpenseList(driver);
    const totals = await expenseTotals(driver);
    const fuelRows = await expenseRows(driver, 'Fuel');
    const tollRows = await expenseRows(driver, 'Tolls');
    expect((await snapshots(driver, 'expenses-list')).length).toBe(1);

    await reopenOffline(driver, net);
    await openExpenseList(driver);
    expect(await expenseTotals(driver)).toEqual(totals);
    await expectLastUpdatedOnce(driver);
    expect(await expenseRows(driver, 'Fuel')).toBe(fuelRows);
    expect(await expenseRows(driver, 'Tolls')).toBe(tollRows);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);
    await expect(driver.getByText(/Couldn't load this period/)).toHaveCount(0);
    await shot(driver, 'expenses offline with saved copy', info);
  });

  test('Expense list: no saved copy and no signal → dashes and the no-copy words, never $0.00', async ({ driver, net }, info) => {
    await openExpenseList(driver);
    await expenseTotals(driver);
    await net.off();
    await changeSnapshots(driver, ['expenses-list'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    await openExpenseList(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(NO_COPY, { timeout: 10_000 });
    await expect(driver.getByText('$0.00')).toHaveCount(0);
    await driver.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Tolls', exact: true }).click();
    await expect(driver.getByText('No tolls this week')).toHaveCount(0);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);
    await shot(driver, 'expenses offline no saved copy', info);
  });

  test('Expense list: a toll logged with no signal shows at once next to the saved rows', async ({ driver, net }, info) => {
    await openExpenseList(driver);
    await expenseTotals(driver);
    await reopenOffline(driver, net);
    const { logToll } = await import('./support/flows');
    await logToll(driver);
    await openExpenseList(driver);
    await driver.getByRole('button', { name: /^Tolls/ }).first().click();
    await expect(driver.getByText('On this phone').first()).toBeVisible({ timeout: 10_000 });
    await expectLastUpdatedOnce(driver);
    await shot(driver, 'expenses offline toll on this phone', info);
  });
});

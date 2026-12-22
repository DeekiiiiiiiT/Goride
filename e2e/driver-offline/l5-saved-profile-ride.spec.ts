/**
 * L5 — saved copies for Profile, Fleet invites, the announcement banner, the active ride
 * (fleet test driver) and Tax Center / Insurance (independent test driver). Plan 6, G2-14 to G2-19.
 * Invites, the banner and the ride are fixed answers from the test, so the saved copy is recognisable.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { DRIVER_URL, login } from './support/accounts';
import { Net } from './support/net';
import { button, closeAlerts, expectOffline, menu, openAlerts, shot } from './support/phone';

const NO_COPY = 'No saved copy on this phone. Connect to see this.';
const JSON_HEADERS = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
const HOUR = 3_600_000;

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
const snapshots = (page: Page, screen: string) =>
  idb<any[]>(page, `${screenOf} return all.filter((r) => s(r) === arg).map((r) => r.data);`, screen);
const changeSnapshots = (page: Page, screens: string[], how: 'delete' | 'age', ageMs = 20 * 86_400_000) =>
  idb(
    page,
    `${screenOf} for (const r of all) { if (!arg.screens.includes(s(r))) continue;
      if (arg.how === 'delete') store.delete(r.key);
      else store.put({ ...r, updatedAt: r.updatedAt - arg.ageMs, expiresAt: Date.now() - 60000 }); }`,
    { screens, how, ageMs },
  );

const home = (page: Page) => expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 30_000 });

async function reopenOffline(page: Page, net: Net) {
  await net.off();
  await page.reload();
  await home(page);
  await expectOffline(page);
}

/** No signal first (so no read still running can save a copy again), then remove or age the copies. */
async function offlineWithout(page: Page, net: Net, screens: string[], how: 'delete' | 'age', ageMs?: number) {
  await reopenOffline(page, net);
  await changeSnapshots(page, screens, how, ageMs);
  await page.reload();
  await home(page);
  await expectOffline(page);
}

async function openProfile(page: Page) {
  await page.getByRole('navigation').getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByRole('button', { name: /^Roam Tag/ })).toBeVisible({ timeout: 30_000 });
}

const INVITE = {
  id: 'dddddddd-0000-4000-8000-000000000001',
  organization_id: 'dddddddd-0000-4000-8000-0000000000aa',
  organization_name: 'Portmore Cab Co',
  service_line: 'rideshare',
  invite_kind: 'roam_tag',
  status: 'pending',
  created_at: new Date(Date.now() - 86_400_000).toISOString(),
  expires_at: new Date(Date.now() + 6 * 86_400_000).toISOString(),
};

/** One pending invite while answering; with no signal requests fall through to `net`. */
async function fakeInvites(page: Page, net: Net) {
  await page.route(/\/workforce\/invites\/mine(\?.*)?$/, async (route) => {
    if (net.isDown || route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ invites: [INVITE] }) });
  });
}

const RIDE = {
  id: 'eeeeeeee-0000-4000-8000-000000000001',
  rider_user_id: 'eeeeeeee-0000-4000-8000-0000000000aa',
  status: 'on_trip',
  pickup_lat: 18.0123,
  pickup_lng: -76.7977,
  pickup_address: 'Half Way Tree Transport Centre',
  dropoff_lat: 18.0333,
  dropoff_lng: -76.7666,
  dropoff_address: 'Liguanea Plaza',
  vehicle_option: 'standard',
  fare_estimate_minor: 145000,
  fare_final_minor: null,
  surge_multiplier: 1,
  currency: 'JMD',
  distance_estimate_km: 5.2,
  eta_pickup_seconds_estimate: 0,
  assigned_driver_user_id: null,
  idempotency_key: null,
  cancel_reason: null,
  cancelled_by: null,
  driver_offer_timeout_seconds: 30,
  matching_wave: 1,
  payment_method: 'cash',
  trip_started_at: new Date(Date.now() - 600_000).toISOString(),
  route_polyline_encoded: 'secret_route_line',
  verification_pin: '4821',
  last_driver_lat: 18.02,
  last_driver_lng: -76.78,
};

/** The fixed ride as the server's active ride; every POST to a ride is counted. */
async function fakeRide(page: Page, net: Net) {
  const posts: string[] = [];
  await page.context().route(/\/v1\/(drivers\/me\/active-ride|requests\/eeeeeeee-[^/?]+)(\/[^?]*)?(\?.*)?$/, async (route) => {
    const req = route.request();
    if (req.method() === 'POST' || req.method() === 'PATCH') posts.push(req.url());
    if (net.isDown) return route.fallback();
    if (req.method() !== 'GET') return route.fulfill({ status: 409, headers: JSON_HEADERS, body: '{"error":"test"}' });
    await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ ride: RIDE }) });
  });
  return posts;
}

test.describe('L5 saved Profile, invites, banner and ride (fleet driver)', () => {
  test('Profile: no signal shows the saved basics; bank details are not on the phone; changes need signal', async ({ driver, net }, info) => {
    await openProfile(driver);
    await expect(driver.getByText(/rating$/i).first()).toBeVisible();
    await driver.waitForLoadState('networkidle');
    const rating = (await driver.getByText(/ rating$/i).first().innerText()).trim();
    expect((await snapshots(driver, 'roam-tag')).length).toBe(1);
    const saved = JSON.stringify(await snapshots(driver, 'current-driver'));
    expect(saved).not.toMatch(/bankInfo|accountNumber|dateOfBirth/);

    await reopenOffline(driver, net);
    await openProfile(driver);
    await expect(driver.getByText(rating).first()).toBeVisible();
    await button(driver, /^Roam Tag/).click();
    await expect(driver.getByText('Connect to see your Roam Tag.')).toHaveCount(0);
    await expect(driver.getByText('All documents up to date')).toHaveCount(0);
    const save = driver.getByRole('button', { name: 'Save Roam Tag' });
    if (await save.count()) await expect(save).toBeDisabled();
    await driver.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await shot(driver, 'profile offline', info);

    await button(driver, 'Personal Information').click();
    await expect(driver.getByRole('button', { name: 'Request Change' }).first()).toBeDisabled();
    await driver.getByRole('tab', { name: 'Bank' }).click();
    await expect(driver.getByTestId('bank-not-saved')).toHaveText(
      'Bank details are not saved on this phone. Connect to see or change them.',
    );
    await expect(driver.getByLabel('Account Number')).toHaveCount(0);
    await shot(driver, 'personal information offline', info);
  });

  test('Profile: no saved Roam Tag and no signal → it says so, nothing to type', async ({ driver, net }) => {
    await openProfile(driver);
    await driver.waitForLoadState('networkidle');
    await offlineWithout(driver, net, ['roam-tag'], 'delete');
    await openProfile(driver);
    await button(driver, /^Roam Tag/).click();
    await expect(driver.getByTestId('roam-tag-unknown')).toHaveText('Connect to see your Roam Tag.');
    await expect(driver.getByRole('textbox', { name: 'Roam Tag' })).toHaveAttribute('readonly', '');
  });

  test('Fleet invites: no signal shows the saved invite with Accept / Decline greyed; Home still counts it', async ({ driver, net }, info) => {
    await fakeInvites(driver, net);
    await driver.reload();
    await home(driver);
    await openProfile(driver);
    await expect(driver.getByText('1 waiting')).toBeVisible({ timeout: 30_000 });

    await reopenOffline(driver, net);
    await expect((await openAlerts(driver)).getByText('1 fleet invite waiting')).toBeVisible({ timeout: 10_000 });
    await closeAlerts(driver);
    await openProfile(driver);
    await expect(driver.getByText('1 waiting')).toBeVisible();
    await button(driver, 'Fleet invites').click();
    await expect(driver.getByText('Portmore Cab Co')).toBeVisible();
    await expect(driver.getByRole('button', { name: 'Accept' })).toBeDisabled();
    await expect(driver.getByRole('button', { name: 'Decline' })).toBeDisabled();
    await expect(driver.getByTestId('needs-signal').first()).toBeVisible();
    await expect(driver.getByText('No pending invites')).toHaveCount(0);
    await shot(driver, 'fleet invites offline', info);
  });

  test('Fleet invites: a declined invite leaves the bell at once', async ({ driver }) => {
    let waiting = true;
    await driver.route(/\/workforce\/invites\/(mine|[^/]+\/decline)(\?.*)?$/, async (route) => {
      const read = route.request().method() === 'GET';
      if (route.request().method() === 'OPTIONS') return route.fallback();
      if (!read) waiting = false;
      await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(read ? { invites: waiting ? [INVITE] : [] } : { ok: true, success: true }) });
    });
    await driver.reload();
    await home(driver);
    await expect((await openAlerts(driver)).getByText('1 fleet invite waiting')).toBeVisible({ timeout: 30_000 });
    await driver.getByRole('button', { name: 'See invites' }).click();
    await driver.getByRole('button', { name: 'Decline' }).click();
    await expect(driver.getByText('Portmore Cab Co')).toHaveCount(0);
    await expect((await openAlerts(driver)).getByText(/fleet invite/)).toHaveCount(0);
  });

  test('Fleet invites: no saved list and no signal → the no-copy words, never "No pending invites"', async ({ driver, net }) => {
    await openProfile(driver);
    await button(driver, 'Fleet invites').click();
    await driver.waitForLoadState('networkidle');
    await offlineWithout(driver, net, ['fleet-invites'], 'delete');
    await openProfile(driver);
    await button(driver, 'Fleet invites').click();
    await driver.getByRole('tab', { name: /^Invites/ }).click();
    await expect(driver.getByText(NO_COPY)).toBeVisible();
    await expect(driver.getByText('No pending invites')).toHaveCount(0);
  });

  test('Announcement: the last message shows with no signal (labelled Offline), dismiss works; gone after 2 days', async ({ driver, net }, info) => {
    await driver.route(/\/platform-status(\?.*)?$/, async (route) => {
      if (net.isDown) return route.fallback();
      await route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({ announcement: { message: 'Roads closed in Half Way Tree today.', type: 'warning', dismissible: true } }),
      });
    });
    await driver.reload();
    await home(driver);
    const banner = driver.getByTestId('announcement-banner');
    await openAlerts(driver);
    await expect(banner).toContainText('Roads closed in Half Way Tree today.', { timeout: 30_000 });

    await reopenOffline(driver, net);
    await openAlerts(driver);
    await expect(banner).toContainText('Roads closed in Half Way Tree today.');
    await expect(driver.getByTestId('alerts-list')).toContainText('Offline');
    await shot(driver, 'announcement offline', info);
    await banner.getByRole('button', { name: /^Dismiss/ }).click();
    await expect(banner).toHaveCount(0);

    await driver.evaluate(() => sessionStorage.removeItem('announcement_dismissed'));
    await changeSnapshots(driver, ['announcement'], 'age', 3 * 86_400_000);
    await driver.reload();
    await home(driver);
    await expect(driver.getByTestId('announcement-banner')).toHaveCount(0);
  });

  test('Active ride: reopened with no signal it still shows, read-only; nothing is sent; no PIN or route kept', async ({ driver, net }, info) => {
    const posts = await fakeRide(driver, net);
    await driver.reload();
    const ride = driver.getByRole('region', { name: 'On trip' });
    await expect(ride).toBeVisible({ timeout: 30_000 });
    await expect(ride).toContainText('Liguanea Plaza');
    await expect.poll(async () => (await snapshots(driver, 'active-ride')).length).toBe(1);
    const [saved] = await snapshots(driver, 'active-ride');
    expect(saved.ride.id).toBe(RIDE.id);
    expect(JSON.stringify(saved)).not.toMatch(/secret_route_line|4821|last_driver/);

    // "Close the app": a new tab has no session copy, only the one saved on the phone.
    await net.off();
    const again = await driver.context().newPage();
    await again.goto(DRIVER_URL);
    const rideAgain = again.getByRole('region', { name: 'On trip' });
    await expect(rideAgain).toBeVisible({ timeout: 30_000 });
    await expect(rideAgain).toContainText('Liguanea Plaza');
    await openAlerts(again);
    await expect(again.getByTestId('ride-needs-signal')).toContainText('Needs signal to change or settle this ride.');
    await expect(again.getByTestId('ride-needs-signal')).toContainText(/Last updated/);
    await closeAlerts(again);
    // Real buttons only (the map's pin is an image with a button role).
    const buttons = rideAgain.locator('[data-frame=scroll] button, [data-frame=footer] button');
    expect(await buttons.count()).toBeGreaterThan(0);
    const n = await buttons.count();
    for (let i = 0; i < n; i++) await expect(buttons.nth(i)).toBeDisabled();
    await shot(again, 'active ride offline', info);
    expect(posts).toHaveLength(0);
    await again.close();
  });

  test('Active ride: a saved ride older than 12 hours is not shown', async ({ driver, net }) => {
    await fakeRide(driver, net);
    await driver.reload();
    await expect(driver.getByRole('region', { name: 'On trip' })).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await snapshots(driver, 'active-ride')).length).toBe(1);
    await net.off();
    await changeSnapshots(driver, ['active-ride'], 'age', 13 * HOUR);
    const again = await driver.context().newPage();
    await again.goto(DRIVER_URL);
    await home(again);
    await expect(again.getByRole('region', { name: 'On trip' })).toHaveCount(0);
    await again.close();
  });
});

test.describe('L5 Tax Center and Insurance (independent driver)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  async function signInIndependent(page: Page) {
    const a = login('independentDriver');
    await page.goto(DRIVER_URL);
    const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
    await expect(signIn).toBeVisible({ timeout: 60_000 });
    await signIn.click();
    await page.getByLabel('Email').fill(a.email);
    await page.locator('input[type="password"]').first().fill(a.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await home(page);
  }

  test('Tax Center and Insurance: no signal shows the saved summary in the server currency, never US$', async ({ page, net }, info) => {
    await signInIndependent(page);
    await menu(page, 'Tax Center');
    await expect(page.getByTestId('tax-income')).not.toHaveText('—', { timeout: 30_000 });
    const income = (await page.getByTestId('tax-income').innerText()).trim();
    const expenses = (await page.getByTestId('tax-expenses').innerText()).trim();
    expect(income).not.toBe('—');
    expect(expenses).not.toBe('—');
    expect(income).not.toMatch(/US\$|USD/);
    expect(income).toMatch(/^J\$/);
    await menu(page, 'Insurance');
    await expect(page.getByRole('region', { name: 'Insurance status' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const insurance = (await page.getByRole('region', { name: 'Insurance status' }).innerText()).trim();
    expect(insurance).not.toMatch(/—|Loading/);

    await net.off();
    await page.reload();
    await home(page);
    await expectOffline(page);
    await menu(page, 'Tax Center');
    await expect(page.getByTestId('tax-income')).toHaveText(income);
    await expect(page.getByTestId('tax-expenses')).toHaveText(expenses);
    await shot(page, 'tax center offline', info);
    await menu(page, 'Insurance');
    await expect.poll(async () => (await page.getByRole('region', { name: 'Insurance status' }).innerText()).trim()).toBe(insurance);
    await shot(page, 'insurance offline', info);

    // No saved summary: a dash, never J$0.00.
    await changeSnapshots(page, ['tax-summary'], 'delete');
    await page.reload();
    await home(page);
    await menu(page, 'Tax Center');
    await expect(page.getByText(NO_COPY)).toBeVisible();
    await expect(page.getByTestId('tax-income')).toHaveText('—');
  });
});

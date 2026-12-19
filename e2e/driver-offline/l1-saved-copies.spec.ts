/**
 * L1 — saved copies for Home, Earnings and Fleet Settlement (plan 4.6, 6 G2-01/03/04, 6.1).
 * The earnings and wallet answers are fixed, recognisable numbers so the saved copy can't be
 * mistaken for a fresh zero. Settlement uses the test copy's own weeks.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { Net } from './support/net';
import { expectOffline, expectOnline, menu, shot } from './support/phone';

const NO_COPY = 'No saved copy on this phone. Connect to see this.';
const TOO_OLD = 'This saved copy is too old. Connect to see the latest.';
const COULD_NOT_UPDATE = "Couldn't update. Showing the saved copy.";

const TODAY = { total: 345600, cash: 145600, digital: 200000, inHand: 120000, trips: 7 };
const WEEK = { total: 1234500, cash: 434500, digital: 800000, inHand: 300000, trips: 23 };
const ALL = { total: 9876500, cash: 3876500, digital: 6000000, inHand: 2500000, trips: 140 };
const money = (minor: number) =>
  (minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Fixed earnings / wallet answers while `answering` is true. With no signal (or answering off) the
 * request falls through to `net`, which drops it like a dead radio.
 */
async function fakeEarnings(page: Page, net: Net) {
  const state = { answering: true };
  await page.route('**/v1/drivers/me/earnings**', async (route) => {
    if (!state.answering || net.isDown || route.request().method() !== 'GET') return route.fallback();
    const period = new URL(route.request().url()).searchParams.get('period') ?? 'today';
    const f = period === 'today' ? TODAY : period === 'week' ? WEEK : ALL;
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({
        period,
        cash_minor: f.cash,
        digital_minor: f.digital,
        total_minor: f.total,
        cash_in_hand_minor: f.inHand,
        currency: 'JMD',
        trip_count: f.trips,
        digital_payments_enabled: true,
      }),
    });
  });
  await page.route('**/v1/drivers/me/wallets**', async (route) => {
    if (!state.answering || net.isDown || route.request().method() !== 'GET') return route.fallback();
    const bal = (n: number) => ({ balance_minor: n, arrears_minor: 0 });
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({
        wallets: { currency: 'JMD', digital: bal(55500), cash: bal(0), debt: { balance_minor: 0, arrears_minor: 22200 } },
      }),
    });
  });
  await page.reload();
  return state;
}

/** Saved copies on this phone (the `snapshots` store), optionally only one screen. */
async function snapshots(page: Page, screen?: string): Promise<Array<{ key: string; expiresAt: number; updatedAt: number }>> {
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
    return all
      .filter((r) => !screen || String(r.key).split('|')[2] === screen)
      .map((r) => ({ key: r.key, expiresAt: r.expiresAt, updatedAt: r.updatedAt }));
  }, screen);
}

/** Remove saved copies of these screens (a phone that never had them), or make them old. */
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
        else store.put({ ...r, updatedAt: r.updatedAt - 3 * 86_400_000, expiresAt: Date.now() - 60_000 });
      }
      await new Promise((res) => (tx.oncomplete = () => res(null)));
      db.close();
    },
    { screens, how },
  );
}

/** Close and reopen the app with no signal (the Driver web app itself is local). */
async function reopenOffline(page: Page, net: Net) {
  await net.off();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 30_000 });
  await expectOffline(page);
}

/** "Last updated Today, …" is on screen, and the same line is never shown twice. */
async function expectLastUpdatedOnce(page: Page) {
  const lines = page.getByText(/^Last updated Today, \d{1,2}:\d{2}\s?[AP]M$/).filter({ visible: true });
  await expect(lines.first()).toBeVisible({ timeout: 10_000 });
  const texts = (await lines.allInnerTexts()).map((t) => t.trim());
  expect(new Set(texts).size).toBe(texts.length);
}

/** Home's earnings gauge (Cockpit, section 01): its label, read-out and trip count are inside the gauge. */
const homeTile = (page: Page) => page.getByRole('img', { name: /^(Today's earnings|Work week earnings)/ });
/** Home's online-time gauge. */
const onlineTile = (page: Page) => page.getByRole('img', { name: /^Online time/ });
/** Home's loading word (replaces the old spinners). */
const homeLoading = (page: Page) => page.getByRole('status').filter({ hasText: /^Loading$/ });

async function openEarnings(page: Page) {
  await page.getByRole('button', { name: 'Earnings' }).last().click();
  await expect(page.getByText('Card trips').first()).toBeVisible();
}

async function openSettlement(page: Page) {
  await menu(page, 'Fleet Settlement');
  await expect(page.getByRole('heading', { name: 'Fleet Settlement' })).toBeVisible();
}

/** What the Cash Settlement tab shows once it has loaded (week cards or the real empty words). */
async function settlementBody(page: Page): Promise<string> {
  const loaded = page.getByText(/No cash settlement weeks yet|To hand back|Owed to you|Cleared/).first();
  await expect(loaded).toBeVisible({ timeout: 30_000 });
  const text = await page.getByTestId('fleet-settlement').innerText();
  return text
    .replace(/Last updated[^\n]*/g, '')
    .replace(/Offline|Updating…|Slow signal — showing the saved copy/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

test.describe('L1 saved copies', () => {
  test('Home: opened with no signal shows the saved earnings, Offline, Last updated — no spinner, no 0', async ({ driver, net }, info) => {
    await fakeEarnings(driver, net);
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 30_000 });
    await expect(homeTile(driver)).toContainText('7 trips');
    // Work week opened once online → it has its own saved copy too.
    await driver.getByRole('button', { name: /Work week/i }).first().click();
    await expect(homeTile(driver)).toContainText(money(WEEK.total), { timeout: 30_000 });
    await driver.getByRole('button', { name: /Today/i }).first().click();
    await expect(homeTile(driver)).toContainText(money(TODAY.total));
    expect((await snapshots(driver, 'home-earnings')).length).toBe(2);

    await reopenOffline(driver, net);
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 5_000 });
    await expect(homeTile(driver)).toContainText('7 trips');
    await expectLastUpdatedOnce(driver);
    // Online time is live dispatch: it says no signal, not an old duration.
    await expect(onlineTile(driver)).toContainText('no signal');
    await expect(homeLoading(driver)).toHaveCount(0);
    await expect(driver.getByText('$0.00')).toHaveCount(0);
    await shot(driver, 'home offline with saved copy', info);

    // Work week has its own saved copy.
    await driver.getByRole('button', { name: /Work week/i }).first().click();
    await expect(homeTile(driver)).toContainText(money(WEEK.total));
    await expect(homeTile(driver)).toContainText('23 trips');
  });

  test('Home: no saved copy and no signal says so with Try again — dashes, never 0.00', async ({ driver, net }, info) => {
    await fakeEarnings(driver, net);
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['home-earnings'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    const note = driver.getByTestId('saved-copy-note');
    await expect(note).toContainText(NO_COPY, { timeout: 10_000 });
    await expect(note.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(homeTile(driver)).toContainText('—');
    await expect(homeTile(driver)).not.toContainText('0.00');
    await expect(homeLoading(driver)).toHaveCount(0);
    await shot(driver, 'home offline no saved copy', info);
  });

  test('Home: signal drops while the earnings read hangs → the tiles stop spinning at once', async ({ driver, net }, info) => {
    // Hang earnings reads, then reload so no older read is still running (it could save a new copy
    // right after the delete); only then remove the copy and open Home again.
    net.hangRequests('GET', /\/v1\/drivers\/me\/earnings/, 60_000);
    await driver.reload();
    await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 30_000 });
    await changeSnapshots(driver, ['home-earnings'], 'delete');
    await driver.reload();
    await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 30_000 });
    await expect(homeLoading(driver)).toBeVisible();
    await net.off(driver);
    await expectOffline(driver);
    await expect(homeLoading(driver)).toHaveCount(0, { timeout: 5_000 });
    await expect(driver.getByTestId('saved-copy-note')).toContainText(NO_COPY);
    await shot(driver, 'home hung read then offline', info);
  });

  test('Home: a copy past 48 hours says it is too old, shows its time, no figures', async ({ driver, net }, info) => {
    await fakeEarnings(driver, net);
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['home-earnings'], 'age');
    await driver.reload();
    await expectOffline(driver);
    const note = driver.getByTestId('saved-copy-note');
    await expect(note).toContainText(TOO_OLD, { timeout: 10_000 });
    await expect(note).toContainText('Last updated');
    await expect(homeTile(driver)).not.toContainText(money(TODAY.total));
    await shot(driver, 'home too old', info);
  });

  test('Home: online but the server fails → the saved copy stays with "Couldn\'t update"', async ({ driver, net }, info) => {
    const fake = await fakeEarnings(driver, net);
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 30_000 });
    fake.answering = false;
    net.failRequests('GET', /\/v1\/drivers\/me\/earnings/);
    await driver.reload();
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 30_000 });
    await expect(driver.getByTestId('saved-copy-note')).toContainText(COULD_NOT_UPDATE, { timeout: 15_000 });
    await expect(driver.getByTestId('saved-copy-note')).toContainText('Last updated');
    await shot(driver, 'home refresh failed', info);
  });

  test('Home: signal back → fresh figures replace the copy and the note goes away', async ({ driver, net }) => {
    const fake = await fakeEarnings(driver, net);
    await expect(homeTile(driver)).toContainText(money(TODAY.total), { timeout: 30_000 });
    await reopenOffline(driver, net);
    await expectLastUpdatedOnce(driver);
    fake.answering = true;
    await net.on(driver);
    await expectOnline(driver);
    await expect(driver.getByTestId('saved-copy-note')).toHaveCount(0, { timeout: 20_000 });
    await expect(homeTile(driver)).toContainText(money(TODAY.total));
  });

  test('Earnings: no signal shows the saved totals, chips and week; no raw error', async ({ driver, net }, info) => {
    await fakeEarnings(driver, net);
    await openEarnings(driver);
    await expect(driver.getByText(money(ALL.total)).first()).toBeVisible({ timeout: 30_000 });
    await expect(driver.getByText(`+JMD ${money(WEEK.total)}`).or(driver.getByText(money(WEEK.total))).first()).toBeVisible();

    await reopenOffline(driver, net);
    await openEarnings(driver);
    for (const v of [ALL.total, ALL.digital, WEEK.total]) {
      await expect(driver.getByText(money(v)).first()).toBeVisible({ timeout: 5_000 });
    }
    await expect(driver.getByText('23 trips', { exact: true })).toBeVisible();
    // The wallet split row (Digital) only shows when the VITE_CASH_SETTLEMENT switch is on.
    if (await driver.getByText('Digital', { exact: true }).count()) {
      await expect(driver.getByText(money(55500)).first()).toBeVisible();
    }
    await expectLastUpdatedOnce(driver);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);
    await expect(driver.getByText(/Failed|error/i)).toHaveCount(0);
    await shot(driver, 'earnings offline with saved copy', info);
  });

  test('Earnings: no saved copy with no signal → dashes and the no-copy words, never J$0.00', async ({ driver, net }, info) => {
    await fakeEarnings(driver, net);
    await openEarnings(driver);
    await expect(driver.getByText(money(ALL.total)).first()).toBeVisible({ timeout: 30_000 });
    await net.off();
    await changeSnapshots(driver, ['earnings-summary', 'earnings-wallets'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    await openEarnings(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(NO_COPY, { timeout: 10_000 });
    await expect(driver.getByText(/0\.00/)).toHaveCount(0);
    await expect(driver.getByText('0 trips', { exact: true })).toHaveCount(0);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);
    await shot(driver, 'earnings offline no saved copy', info);
  });

  test('Fleet Settlement: no signal shows the same weeks as last time, Details opens and closes', async ({ driver, net }, info) => {
    await openSettlement(driver);
    const online = await settlementBody(driver);
    expect((await snapshots(driver, 'fleet-settlement')).length).toBe(1);

    await reopenOffline(driver, net);
    await openSettlement(driver);
    await expectLastUpdatedOnce(driver);
    expect(await settlementBody(driver)).toBe(online);
    const details = driver.getByRole('button', { name: 'Details' }).first();
    if (await details.count()) {
      await details.click();
      await expect(driver.getByRole('dialog')).toBeVisible();
      await driver.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click();
      await expect(driver.getByRole('dialog')).toHaveCount(0);
    }
    await driver.getByTestId('fleet-settlement').getByRole('tab', { name: 'Weekly earnings' }).click();
    await expect(driver.getByText(/Earned|Net/).first()).toBeVisible();
    await shot(driver, 'settlement offline with saved copy', info);
  });

  test('Fleet Settlement: no saved copy with no signal → the no-copy words, not "No cash settlement weeks yet"', async ({ driver, net }, info) => {
    await openSettlement(driver);
    await settlementBody(driver);
    await net.off();
    await changeSnapshots(driver, ['fleet-settlement'], 'delete');
    await driver.reload();
    await expectOffline(driver);
    await openSettlement(driver);
    await expect(driver.getByTestId('saved-copy-note')).toContainText(NO_COPY, { timeout: 10_000 });
    await expect(driver.getByText('No cash settlement weeks yet')).toHaveCount(0);
    await expect(driver.locator('.animate-spin')).toHaveCount(0);
    await shot(driver, 'settlement offline no saved copy', info);
  });

  test('Offline pill is warm amber, never red', async ({ driver, net }) => {
    await net.off(driver);
    await expectOffline(driver);
    const pill = driver.getByRole('status').filter({ hasText: /^Offline$/ }).first();
    const bg = await pill.evaluate((el) => getComputedStyle(el).backgroundColor);
    // Light #fff7ec or dark #2a1d0c — the warm amber pair, never a red.
    expect(['rgb(255, 247, 236)', 'rgb(42, 29, 12)']).toContain(bg);
  });
});

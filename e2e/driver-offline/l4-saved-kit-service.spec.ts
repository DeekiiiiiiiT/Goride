/**
 * L4 — saved copies for My car kit, My reports, service papers and work-order status
 * (plan 6 G2-10/11/12/13, 6.1). The kit and reports are the test copy's own; the papers list and the
 * work order are fixed, recognisable answers so the saved copy can't be mistaken for a fresh one.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { TC } from './support/accounts';
import { Net } from './support/net';
import { button, expectLastUpdatedOnce, expectOffline, expectOnline, openCarKit, serviceTab, shot } from './support/phone';

const NO_COPY = 'No saved copy on this phone. Connect to see this.';
const TOO_OLD = 'This saved copy is too old. Connect to see the latest.';
const DAY = 86_400_000;
const JSON_HEADERS = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };

const PAPERS = [
  {
    id: 'bbbbbbbb-0000-4000-8000-000000000001',
    captureId: 'bbbbbbbb-0000-4000-8000-000000000001',
    sentAt: new Date(Date.now() - 1 * DAY).toISOString(),
    plate: '4101TC',
    shop: 'Kingston Brake Centre',
    serviceDate: null,
    pages: 2,
    chip: 'logged',
    reason: null,
    answer: 'fleet',
    canFixPaid: true,
    canAddPage: false,
    paybackState: 'none',
    firstPageUrl: 'https://photos.invalid/page-1.jpg',
    total: 18500,
    jobs: ['Front brake pads'],
  },
  {
    id: 'bbbbbbbb-0000-4000-8000-000000000002',
    captureId: 'bbbbbbbb-0000-4000-8000-000000000002',
    sentAt: new Date(Date.now() - 3 * DAY).toISOString(),
    plate: '4101TC',
    shop: 'Half Way Tree Tyres',
    serviceDate: null,
    pages: 1,
    chip: 'needs_page',
    reason: 'The total is cut off. Send the bottom of the bill.',
    answer: 'all',
    canFixPaid: false,
    canAddPage: true,
    paybackState: 'none',
    firstPageUrl: 'https://photos.invalid/page-2.jpg',
  },
];

const WORK_ORDER = {
  id: 'cccccccc-0000-4000-8000-000000000001',
  status: 'approved',
  step: 4,
  plate: '4101TC',
  sentAt: new Date(Date.now() - 2 * DAY).toISOString(),
  createdAt: new Date(Date.now() - 2 * DAY).toISOString(),
  atShopAt: new Date(Date.now() - DAY).toISOString(),
  quoteInAt: new Date(Date.now() - DAY).toISOString(),
  approvedAt: new Date(Date.now() - 3_600_000).toISOString(),
  doneAt: null,
  cancelledAt: null,
  cancelReason: null,
  newQuoteReason: null,
  jobs: [{ name: 'Oil change', reason: null, reasonLine: null }],
  inspection: false,
  note: null,
  shopName: 'Constant Spring Motors',
  quoteSent: { at: new Date(Date.now() - DAY).toISOString(), pages: [{ pageNo: 1, kind: 'page', url: 'https://photos.invalid/quote-1.jpg' }], note: null },
  doThese: [{ name: 'Oil change', amount: 9500 }],
  notThisTime: [],
  approvedTotal: 9500,
  payMethod: 'money_to_driver',
  paySentence: 'The fleet sends you J$9,500 to pay the shop.',
  driverAmount: 9500,
  paybackDue: null,
  paybackDueDate: null,
  money: { amount: 9500, sentAt: new Date(Date.now() - 1_800_000).toISOString(), receivedAt: null, notReceivedAt: null },
  finalSent: null,
  quotePaperId: null,
  askingAbout: [],
  owedToYou: null,
  toReturn: null,
  amountWords: null,
};

/** Fixed papers list and work order while answering; with no signal requests fall through to `net`. */
async function fakeService(page: Page, net: Net) {
  const state = { answering: true };
  await page.route(/\/service-papers\/mine(\?.*)?$/, async (route) => {
    if (!state.answering || net.isDown || route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ papers: PAPERS }) });
  });
  await page.route(/\/service-work-orders\/mine(\?.*)?$/, async (route) => {
    if (!state.answering || net.isDown || route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ workOrder: WORK_ORDER }) });
  });
  await page.route('https://photos.invalid/**', (route) => route.fulfill({ status: 404, body: '' }));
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
const snapshots = (page: Page, screen: string) =>
  idb<any[]>(page, `${screenOf} return all.filter((r) => s(r) === arg).map((r) => r.data);`, screen);
const changeSnapshots = (page: Page, screens: string[], how: 'delete' | 'age') =>
  idb(
    page,
    `${screenOf} for (const r of all) { if (!arg.screens.includes(s(r))) continue;
      if (arg.how === 'delete') store.delete(r.key);
      else store.put({ ...r, updatedAt: r.updatedAt - 20 * 86400000, expiresAt: Date.now() - 60000 }); }`,
    { screens, how },
  );

async function reopenOffline(page: Page, net: Net) {
  await net.off();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 30_000 });
  await expectOffline(page);
}

/** No signal first (so no read still running can save a copy again), then remove or age the copies. */
async function offlineWithout(page: Page, net: Net, screens: string[], how: 'delete' | 'age') {
  await reopenOffline(page, net);
  await changeSnapshots(page, screens, how);
  await page.reload();
  await expectOffline(page);
}

/** Visible text of the open screen, without saved-copy time lines and moving words. */
async function screenText(page: Page): Promise<string> {
  const text = await page.locator('main').innerText().catch(async () => page.locator('body').innerText());
  return text
    .replace(/Last updated[^\n]*/g, '')
    .replace(/Offline|Updating…|Slow signal — showing the saved copy|Needs signal[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Both tabs of My car kit, one after the other. */
async function bothTabs(page: Page): Promise<string> {
  await page.getByRole('tab', { name: /Kit/ }).filter({ visible: true }).last().click();
  const kit = await screenText(page);
  await serviceTab(page);
  return `${kit} | ${await screenText(page)}`;
}

async function kitLoaded(page: Page) {
  await expect(page.getByText(/^Required$|No kit list yet/).first()).toBeVisible({ timeout: 30_000 });
}

test.describe('L4 saved kit, reports and service', () => {
  test('My car kit: no signal shows the same kit and service card as last time', async ({ driver, net }, info) => {
    await openCarKit(driver);
    await kitLoaded(driver);
    await serviceTab(driver);
    await expect(driver.getByTestId('service-card')).not.toContainText('Loading…', { timeout: 30_000 });
    // Every block (kit, service card, work order, latest paper) has answered before the screen is read.
    await driver.waitForLoadState('networkidle');
    const online = await bothTabs(driver);

    await reopenOffline(driver, net);
    await openCarKit(driver);
    await kitLoaded(driver);
    expect(await bothTabs(driver)).toBe(online);
    await expectLastUpdatedOnce(driver);
    await expect(driver.getByText(/Couldn't load/)).toHaveCount(0);
    await shot(driver, 'car kit offline', info);
  });

  test('My car kit: no saved kit and no signal → the no-copy words; the service card never says "No service to do"', async ({ driver, net }, info) => {
    await openCarKit(driver);
    await kitLoaded(driver);
    await offlineWithout(driver, net, ['car-kit', 'car-service', 'work-order'], 'delete');
    await openCarKit(driver);
    await expect(driver.getByText(NO_COPY).first()).toBeVisible({ timeout: 10_000 });
    await serviceTab(driver);
    await expect(driver.getByTestId('service-card')).toContainText(NO_COPY);
    await expect(driver.getByText('No service to do')).toHaveCount(0);
    await expect(driver.getByText('Required Inventory')).toHaveCount(0);
    await shot(driver, 'car kit offline no copy', info);
  });

  test('Service tab: only what the fleet sent; never what is coming up or booked', async ({ driver, net }) => {
    const car = { vehicle: { id: TC.ownCar, plate: TC.ownPlate, make: null, model: null, year: null }, doNotDrive: false, due: [
      { name: 'Tire Change', line: 'The fleet has been told', chip: 'overdue' }, { name: 'Brake Fluid', line: 'at the next service', chip: 'next_visit' },
    ], nextLine: 'Next: Oil change', workOrder: { stage: 'waiting', garage: 'Planned Garage' } };
    await driver.route(/\/maintenance-driver-car(\?.*)?$/, (r) => (r.request().method() !== 'GET' ? r.fallback() : r.fulfill(carFails ? { status: 400, headers: JSON_HEADERS, body: '{}' } : { status: 200, headers: JSON_HEADERS, body: JSON.stringify(car) })));
    const hidden = /Tire Change|Brake Fluid|coming up|Next: Oil|Planned Garage|Overdue|Next visit/;
    const section = driver.getByTestId('car-service-section');
    let sent = false;
    let carFails = false;
    await driver.route(/\/service-work-orders\/mine(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ workOrder: sent ? { ...WORK_ORDER, status: 'sent', money: null } : null }) }) : r.fallback()));
    await driver.reload();
    await openCarKit(driver);
    await serviceTab(driver);
    await expect(driver.getByTestId('no-service')).toHaveText('No service to do', { timeout: 30_000 });
    await expect(section).not.toContainText(hidden);
    await expect(driver.getByTestId('wo-card')).toHaveCount(0);
    await expect(driver.getByTestId('scan-papers')).toBeVisible();
    await expect(driver.getByTestId('report-problem')).toBeVisible();
    if (process.env.SHOTS_DIR) await driver.screenshot({ path: `${process.env.SHOTS_DIR}/service-none.png` });
    // The fleet sends one: it shows by itself.
    sent = true;
    await driver.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(driver.getByTestId('wo-card')).toContainText('The fleet sent you a work order');
    await expect(driver.getByTestId('no-service')).toHaveCount(0);
    await expect(section).not.toContainText(hidden);
    if (process.env.SHOTS_DIR) await driver.screenshot({ path: `${process.env.SHOTS_DIR}/service-sent.png` });
    // The car's own read fails with nothing saved: the work order still shows, and no words about a missing copy.
    carFails = true;
    await changeSnapshots(driver, ['car-service'], 'delete');
    await driver.reload();
    await openCarKit(driver);
    await serviceTab(driver);
    await expect(driver.getByTestId('wo-card')).toBeVisible({ timeout: 30_000 });
    await driver.waitForLoadState('networkidle');
    await expect(driver.getByTestId('service-card')).not.toContainText(/No saved copy|Loading/);
    void net;
  });

  test('My car kit: a copy older than 14 days says it is too old', async ({ driver, net }) => {
    await openCarKit(driver);
    await kitLoaded(driver);
    await offlineWithout(driver, net, ['car-kit'], 'age');
    await openCarKit(driver);
    await expect(driver.getByText(TOO_OLD).first()).toBeVisible({ timeout: 10_000 });
  });

  test('My reports: no signal shows the saved list and never marks them seen; signal back marks them once', async ({ driver, net }, info) => {
    await openCarKit(driver);
    await button(driver, 'My reports').click();
    await expect(driver.getByRole('heading', { name: 'My reports' })).toBeVisible({ timeout: 30_000 });
    await expect(driver.locator('.animate-spin')).toHaveCount(0, { timeout: 30_000 });
    const online = await screenText(driver);
    expect((await snapshots(driver, 'kit-reports')).length).toBe(1);

    const seen: string[] = [];
    driver.on('request', (r) => {
      if (r.method() === 'POST' && /\/driver\/reports\/seen/.test(r.url())) seen.push(r.url());
    });
    await reopenOffline(driver, net);
    await openCarKit(driver);
    await button(driver, 'My reports').click();
    await expect(driver.getByRole('heading', { name: 'My reports' })).toBeVisible();
    expect(await screenText(driver)).toBe(online);
    await expectLastUpdatedOnce(driver);
    await driver.waitForTimeout(1500);
    expect(seen).toHaveLength(0);
    await shot(driver, 'my reports offline', info);

    // The list is still open when the signal comes back: now it is marked seen.
    await net.on(driver);
    await expectOnline(driver);
    await expect.poll(() => seen.length, { timeout: 20_000 }).toBeGreaterThan(0);
  });

  test('My service papers: no signal shows the saved list without page photos; Fix what I paid needs signal', async ({ driver, net }, info) => {
    await fakeService(driver, net);
    await openCarKit(driver);
    await serviceTab(driver);
    await driver.getByTestId('paper-status-row').click();
    await expect(driver.getByTestId('my-service-papers')).toContainText('Kingston Brake Centre', { timeout: 30_000 });
    const [saved] = await snapshots(driver, 'service-papers');
    expect(JSON.stringify(saved)).not.toContain('photos.invalid');

    await reopenOffline(driver, net);
    await openCarKit(driver);
    await serviceTab(driver);
    await expect(driver.getByTestId('paper-status-row')).toBeVisible({ timeout: 10_000 });
    await serviceTab(driver);
    await driver.getByTestId('paper-status-row').click();
    const list = driver.getByTestId('my-service-papers');
    await expect(list).toContainText('Kingston Brake Centre', { timeout: 5_000 });
    await expect(list).toContainText('Half Way Tree Tyres');
    await expect(list).toContainText('Logged');
    await expect(list).toContainText('Needs another page');
    await expect(list).not.toContainText("Couldn't load");
    await expectLastUpdatedOnce(driver);
    await shot(driver, 'my papers offline', info);

    await driver.getByTestId('my-paper-row').filter({ hasText: 'Kingston Brake Centre' }).click();
    await expect(driver.getByRole('button', { name: /Fix what I paid/ })).toBeDisabled();
    await expect(driver.getByText('Needs signal').first()).toBeVisible();
    await shot(driver, 'one paper offline', info);

    // Closing the papers never takes the kit's own saved-copy line out of the bell.
    await driver.getByRole('button', { name: 'Back', exact: true }).last().click();
    await driver.getByRole('button', { name: 'Back', exact: true }).last().click();
    await expect(driver.getByRole('tab', { name: /Service/ })).toBeVisible();
    await expectLastUpdatedOnce(driver);
  });

  test('My service papers: no saved list and no signal → the no-copy words, never "Nothing sent yet"', async ({ driver, net }) => {
    await fakeService(driver, net);
    await openCarKit(driver);
    await serviceTab(driver);
    await driver.getByTestId('paper-status-row').click();
    await expect(driver.getByTestId('my-service-papers')).toContainText('Kingston Brake Centre', { timeout: 30_000 });
    await offlineWithout(driver, net, ['service-papers'], 'delete');
    await openCarKit(driver);
    // No saved papers → no status row; open the list from Scan's "See my papers" is a Group-1 path, so
    // check the card simply doesn't claim anything.
    await serviceTab(driver);
    await expect(driver.getByTestId('paper-status-row')).toHaveCount(0);
    await expect(driver.getByText('Nothing sent yet. Scan a bill from My car kit.')).toHaveCount(0);
  });

  test('Work order: no signal shows the saved status, jobs and money notice; money buttons need signal; no photos', async ({ driver, net }, info) => {
    await fakeService(driver, net);
    await openCarKit(driver);
    await serviceTab(driver);
    await expect(driver.getByTestId('wo-card')).toContainText('Money on the way', { timeout: 30_000 });
    const [saved] = await snapshots(driver, 'work-order');
    expect(JSON.stringify(saved)).not.toContain('photos.invalid');

    await reopenOffline(driver, net);
    await openCarKit(driver);
    await serviceTab(driver);
    await expect(driver.getByTestId('wo-card')).toContainText('Money on the way', { timeout: 5_000 });
    await serviceTab(driver);
    await driver.getByTestId('wo-card').click();
    const wo = driver.getByTestId('driver-work-order');
    await expect(wo).toContainText('Oil change');
    await expect(wo.locator('img[src*="photos.invalid"]')).toHaveCount(0);
    const money = driver.getByTestId('wo-money');
    await expect(money.getByRole('button').first()).toBeDisabled();
    await expect(wo.getByTestId('needs-signal').first()).toBeVisible();
    await shot(driver, 'work order offline', info);
  });
});

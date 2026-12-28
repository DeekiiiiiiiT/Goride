/**
 * Pay your fleet and "I sent it" (docs/plans/driver-bank-payments.md D1 to D4, D6). Real server and
 * database on the test copy; Andre's weeks and messages are put back at the end.
 *   TESTCOPY_SLOT=b node node_modules/@playwright/test/cli.js test -c playwright.driver-offline.config.ts pay-fleet
 */
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ORG, WEEK, balance, caller, jd, notice, noticeStatus, openWeeks, putBack, q, receiptLink, reconciled, signIn, sql, today } from '../driverPayCheckHelpers';
import { TC } from './support/accounts';
import { expect, test } from './support/fixtures';
import { closeAlerts, menu, openAlerts } from './support/phone';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const NUMBER = '0012344821';
const started = new Date().toISOString();
let owner: ReturnType<typeof caller>;
let account = '';
let owed = 0;

async function shot(page: Page, name: string) {
  await page.waitForTimeout(700);
  if (process.env.SHOTS_DIR) {
    mkdirSync(process.env.SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
  }
  const m = await page.evaluate(() => {
    const seen = [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type="file"])')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && !e.closest('[data-test-copy]') && getComputedStyle(e).visibility !== 'hidden';
    });
    return {
      sideways: document.documentElement.scrollWidth - innerWidth,
      small: seen.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.innerText || e.getAttribute('aria-label')),
      cut: seen.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText),
    };
  });
  expect(m, name).toEqual({ sideways: 0, small: [], cut: [] });
}
const details = (over: Record<string, unknown> = {}) =>
  owner('PUT', `/fleet-ops/bank-cards/accounts/${account}/details`, {
    accountName: 'Island Star Fleet Ltd', branch: 'Half Way Tree', accountNumber: NUMBER, accountNumberAgain: NUMBER, accountType: 'chequing', driversPayHere: true, version: 0, ...over,
  });
const clearAccount = () => sql(`delete from fleet.driver_account_seen where organization_id=${q(ORG)}; delete from fleet.money_account_details where organization_id=${q(ORG)}`);
async function openSettlement(page: Page) {
  await page.reload();
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  await menu(page, 'Fleet Settlement');
  await expect(page.getByTestId('fleet-settlement')).toBeVisible();
}
/** 21 – 27 Dec: it ended and Andre owes on it, but the fleet is still reconciling it unless a check says so. */
const NEXT = '2026-12-21';
const nextCard = (page: Page) => page.getByTestId('fleet-settlement').getByRole('region', { name: /Mon 21 – Sun 27 Dec/ });
const nextOwed = () => -Number(sql(`select settlement_amount from ledger.driver_financial_periods where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)} and period_anchor=${q(NEXT)}`));
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name });
const card = (page: Page) => page.getByTestId('fleet-settlement').getByRole('region', { name: /Mon 14 – Sun 20 Dec/ });

let undoWeeks = '';
test.beforeAll(async () => {
  owner = caller(await signIn('fleetOwner', 'testfleet-owner@local.test'));
  undoWeeks = openWeeks([TC.driverId], NEXT);
  owed = -balance(TC.driverId);
  expect(owed).toBeGreaterThan(100);
  account = (await owner('POST', '/fleet-ops/bank-cards/accounts', { kind: 'bank', bankName: 'Sagicor Bank', nickname: `Driver app ${Date.now() % 10000}`, last4: '4821' })).j.id;
});
test.beforeEach(async () => {
  reconciled(WEEK, true);
  reconciled(NEXT, false);
  clearAccount();
  expect((await details()).status).toBe(200);
});
test.afterEach(async () => {
  await putBack(owner, [TC.driverId], started);
  expect(balance(TC.driverId)).toBeCloseTo(-owed, 2);
});
test.afterAll(async () => {
  sql(undoWeeks);
  sql(`delete from recon.week_runs where organization_id=${q(ORG)} and week_key in (${q(WEEK)}, ${q(NEXT)})`);
  clearAccount();
  await owner('PATCH', `/fleet-ops/bank-cards/accounts/${account}`, { isActive: false });
});

for (const theme of ['light', 'dark'] as const) {
  test(`D1 D2 D3 D4 ${theme}: pay, copy, tell the fleet, received`, async ({ driver, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await driver.emulateMedia({ colorScheme: theme });
    await driver.evaluate((t) => {
      for (const k of Object.keys(localStorage)) if (/theme/i.test(k) && /^"?(light|dark|system)"?$/.test(localStorage.getItem(k) || '')) localStorage.setItem(k, (localStorage.getItem(k) || '').replace(/light|dark|system/, t));
    }, theme);
    await openSettlement(driver);
    await driver.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
    await expect(driver.getByTestId('pay-card')).toHaveText(`Pay ${jd(owed)}`);
    await expect(driver.getByTestId('pay-card'), 'one Pay, on its own week').toHaveCount(1);
    await expect(card(driver).getByTestId('pay-card')).toBeVisible();
    await driver.getByTestId('pay-card').scrollIntoViewIfNeeded();
    await shot(driver, `d1-${theme}`);
    await driver.getByTestId('pay-card').click();

    const page = driver.getByTestId('pay-fleet');
    await expect(page.getByTestId('pay-total')).toHaveText(jd(owed));
    await expect(page.getByTestId('pay-number')).toHaveText(NUMBER);
    await shot(driver, `d2-${theme}`);
    const code = (await page.getByRole('region', { name: 'Reference' }).locator('p').last().innerText()).trim();
    for (const [label, value] of [['Name', 'Island Star Fleet Ltd'], ['Bank', 'Sagicor Bank'], ['Branch', 'Half Way Tree'], ['Account number', NUMBER], ['Type', 'Chequing'], ['Reference', code]]) {
      if (label !== 'Reference') await expect(page.getByTestId('pay-account').locator('dl > div').filter({ hasText: label })).toContainText(value);
      await page.getByRole('button', { name: `Copy ${label.toLowerCase()}`, exact: true }).click();
      await expect(driver.getByText(`${label} copied`).first()).toBeVisible();
      expect(await driver.evaluate(() => navigator.clipboard.readText()), `copies only the ${label}`).toBe(value);
    }

    await page.getByRole('button', { name: 'I sent it' }).click();
    const s = sheet(driver, 'I sent it');
    await expect(s).toContainText(`Did you send ${jd(owed)}?`);
    await s.getByRole('button', { name: 'Yesterday' }).click();
    await shot(driver, `d3-${theme}`);
    const posts: string[] = [];
    driver.on('request', (r) => r.url().endsWith('/driver-pay-info/sent') && posts.push(r.postData() || ''));
    await s.getByRole('button', { name: 'Tell my fleet' }).dblclick();
    await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
    expect(sql(`select count(*) from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`), '29 one message').toBe('1');
    expect(balance(TC.driverId), '29 the balance has not moved').toBeCloseTo(-owed, 2);

    await expect(card(driver)).toContainText('Sent, waiting');
    await expect(driver.getByTestId('pay-card')).toHaveCount(0);
    await card(driver).getByRole('button', { name: 'Details' }).click();
    await expect(driver.getByTestId('sent-sent')).toContainText(jd(owed));
    await expect(driver.getByTestId('sent-sent')).toContainText('Waiting');
    await shot(driver, `d4-waiting-${theme}`);

    const id = sql(`select id from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`);
    const now = (await owner('GET', `/fleet-pay/driver-payment-notices/${id}`)).j.notice;
    expect((await owner('POST', `/fleet-pay/driver-payment-notices/${id}/received`, { amount: owed, kept: 0, weeks: [{ week: WEEK, amount: owed, owed: now.owes[0].owed }] })).status).toBe(200);
    await openSettlement(driver);
    await expect(card(driver)).not.toContainText('Sent, waiting');
    const list = await openAlerts(driver);
    await expect(list.getByTestId('bell-received')).toBeVisible();
    await list.getByRole('button', { name: 'Dismiss: Payment received' }).click();
    await expect(list.getByTestId('bell-received')).toHaveCount(0);
    await expect.poll(() => sql(`select driver_seen_at is not null from fleet.driver_payment_notices where id=${q(id)}`)).toBe('t');
    await closeAlerts(driver);
    await card(driver).getByRole('button', { name: 'Details' }).click();
    await expect(driver.getByTestId('sent-received')).toContainText(jd(owed));
    await shot(driver, `d4-received-${theme}`);
  });
}

test('32 not received: the bell says so until opened, the reason shows, Send again', async ({ driver }) => {
  const id = notice(TC.driverId, owed, owed);
  await owner('POST', `/fleet-pay/driver-payment-notices/${id}/not-received`, { reason: 'Not in the bank yet' });
  await driver.reload();
  const list = await openAlerts(driver);
  await expect(list.getByTestId('bell-not-received')).toContainText('Not in the bank yet');
  await expect(list, 'no amount in the bell').not.toContainText(jd(owed));
  await shot(driver, 'd6-bell');
  await list.getByRole('button', { name: 'See payment' }).click();
  const row = driver.getByTestId('sent-not_received');
  await expect(row).toContainText('Not in the bank yet');
  await shot(driver, 'd4-not-received');
  await row.getByRole('button', { name: 'Send again' }).click();
  await driver.getByRole('button', { name: 'I sent it' }).click();
  await sheet(driver, 'I sent it').getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
  await (await openAlerts(driver)).isVisible();
  await expect(driver.getByTestId('bell-not-received')).toHaveCount(0);
  await closeAlerts(driver);
});

test('30 another amount needs the photo; a day outside 14 days is refused; a failed upload can be tried again', async ({ driver }) => {
  let fail = true;
  await driver.route('**/fleet-core/upload', (r) => {
    const headers = { 'access-control-allow-origin': '*' };
    return fail ? r.fulfill({ status: 400, headers, json: { error: 'x' } }) : r.fulfill({ status: 200, headers, json: { url: receiptLink() } });
  });
  await openSettlement(driver);
  await card(driver).getByRole('button', { name: 'Details' }).click();
  await expect(driver.getByTestId('pay-week')).toHaveText(`Pay ${jd(owed)}`);
  await driver.getByTestId('pay-week').click();
  await driver.getByRole('button', { name: 'I sent it' }).click();
  const s = sheet(driver, 'I sent it');
  await s.getByRole('button', { name: 'A different amount' }).click();
  await expect(s).toContainText('Required');
  await expect(s.getByRole('button', { name: 'Tell my fleet' })).toBeDisabled();
  await s.getByRole('button', { name: 'Pick a day' }).click();
  await s.getByLabel('Day sent', { exact: true }).last().fill('2026-10-01');
  await expect(s).toContainText('Pick a day in the last 14 days.');
  await s.getByLabel('Day sent', { exact: true }).last().fill(today);
  await driver.getByTestId('receipt-file').setInputFiles({ name: 'slip.png', mimeType: 'image/png', buffer: PNG });
  await expect(s).toContainText('Photo added');
  await shot(driver, 'd3-different');
  await s.getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(s.getByRole('alert')).toContainText("The photo didn't upload");
  fail = false;
  await s.getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
  expect(sql(`select amount_minor is null and receipt_key like 'fleet-docs/%' from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`)).toBe('t');
  await card(driver).getByRole('button', { name: 'Details' }).click();
  await expect(driver.getByTestId('sent-sent')).toContainText('A different amount');
});

test('28 no signal: no number on the screen or in the phone; back when signal is', async ({ driver, net }) => {
  await openSettlement(driver);
  await driver.getByTestId('pay-card').click();
  await expect(driver.getByTestId('pay-number')).toBeVisible();
  await net.off(driver);
  await expect(driver.getByText('You need signal to see the account')).toBeVisible({ timeout: 60_000 });
  await expect(driver.getByTestId('pay-number')).toHaveCount(0);
  await expect(driver.getByRole('button', { name: 'I sent it' })).toHaveCount(0);
  await shot(driver, 'd2-no-signal');
  const kept = await driver.evaluate(async (number) => {
    const found: string[] = [];
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if ((s.getItem(k) || '').includes(number)) found.push(k);
    for (const { name } of await indexedDB.databases()) {
      const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open(name!); r.onsuccess = () => res(r.result); });
      for (const store of [...db.objectStoreNames]) {
        const all: unknown[] = await new Promise((res) => { const g = db.transaction(store).objectStore(store).getAll(); g.onsuccess = () => res(g.result); g.onerror = () => res([]); });
        if (JSON.stringify(all).includes(number)) found.push(`${name}/${store}`);
      }
      db.close();
    }
    for (const c of await caches.keys()) for (const req of await (await caches.open(c)).keys()) {
      const r = await (await caches.open(c)).match(req);
      if ((await r!.text()).includes(number)) found.push(req.url);
    }
    return found;
  }, NUMBER);
  expect(kept).toEqual([]);
});

test('the account could not load, then does; no account yet; it changed', async ({ driver }) => {
  await openSettlement(driver);
  await expect(driver.getByTestId('pay-card')).toBeVisible();
  let fail = true;
  await driver.route('**/driver-pay-info', (r) => (fail ? r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'x' } }) : r.fallback()));
  await driver.getByTestId('pay-card').click();
  await expect(driver.getByText("Couldn't load the account")).toBeVisible({ timeout: 30_000 });
  await shot(driver, 'd2-failed');
  fail = false;
  await driver.getByRole('button', { name: 'Try again' }).click();
  await expect(driver.getByTestId('pay-number')).toBeVisible();
  await driver.getByRole('button', { name: 'Back' }).click();

  expect((await details({ version: 1, accountNumber: '9988776655', accountNumberAgain: '9988776655' })).status).toBe(200);
  await driver.reload();
  const list = await openAlerts(driver);
  await expect(list.getByTestId('bell-account')).toBeVisible();
  await list.getByRole('button', { name: 'See account' }).click();
  await expect(driver.getByTestId('pay-number')).toHaveText('9988776655');
  await expect(driver.getByTestId('account-changed')).toContainText('Use this one.');
  await shot(driver, 'd2-changed');
  await expect.poll(() => sql(`select version from fleet.driver_account_seen where organization_id=${q(ORG)}`)).toBe('2');
  await openAlerts(driver);
  await expect(driver.getByTestId('bell-account')).toHaveCount(0);
  await closeAlerts(driver);

  clearAccount();
  await openSettlement(driver);
  await driver.getByTestId('pay-card').click();
  await expect(driver.getByText("Your fleet hasn't added its account yet. Ask them to.")).toBeVisible();
  await expect(driver.getByRole('button', { name: 'I sent it' })).toHaveCount(0);
  await shot(driver, 'd2-no-account');
});

test('already told from another phone: says so, sends nothing twice', async ({ driver }) => {
  await openSettlement(driver);
  await driver.getByTestId('pay-card').click();
  await driver.getByRole('button', { name: 'I sent it' }).click();
  notice(TC.driverId, owed, owed);
  await sheet(driver, 'I sent it').getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(driver.getByText('You already told your fleet about this.')).toBeVisible();
  await expect(sheet(driver, 'I sent it')).toHaveCount(0);
  await expect(driver.getByText('Nothing to pay right now')).toBeVisible();
  await shot(driver, 'd2-nothing');
  expect(sql(`select count(*) from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`)).toBe('1');
});

test('what they owe changed while the sheet was open: the new amount shows before it can be sent', async ({ driver }) => {
  await openSettlement(driver);
  await driver.getByTestId('pay-card').click();
  await driver.getByRole('button', { name: 'I sent it' }).click();
  await owner('POST', '/fleet-pay/settlements/collect', { driverId: TC.driverId, weekAnchor: WEEK, amount: 30, method: 'Cash', idempotencyKey: crypto.randomUUID() });
  const s = sheet(driver, 'I sent it');
  await s.getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(s.getByRole('alert')).toContainText('What you owe changed');
  await expect(s).toContainText(`Did you send ${jd(owed - 30)}?`);
  await s.getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
  expect(noticeStatus(sql(`select id from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`))).toBe('sent');
});

const twoWeeks = (page: Page) =>
  page.route('**/driver-pay-info', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const res = await r.fetch();
    const j = await res.json();
    const info = j.info ?? j;
    info.weeks = [...info.weeks, { week: '2026-12-07', owed: 1200 }];
    await r.fulfill({ response: res, json: j });
  });
const bubble = (page: Page) => page.getByTestId('pay-bubble');

for (const theme of ['light', 'dark'] as const) {
  test(`Home bubble ${theme}: shows what is owed, opens the account, goes once sent`, async ({ driver }) => {
    await driver.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
    await expect(bubble(driver)).toContainText(jd(owed));
    await expect(bubble(driver)).toContainText('14 – 20 Dec');
    await shot(driver, `home-bubble-${theme}`);
    // Scrolled to the end, nothing is left under it.
    const covered = await driver.evaluate(() => {
      const s = document.querySelector('[data-frame="scroll"]')!;
      s.scrollTop = s.scrollHeight;
      const b = document.querySelector('[data-testid="pay-bubble"]')!;
      const top = b.getBoundingClientRect().top;
      return [...s.querySelectorAll<HTMLElement>('button')].filter((e) => e !== b && e.getBoundingClientRect().bottom > top + 1).map((e) => e.innerText);
    });
    expect(covered).toEqual([]);
    await shot(driver, `home-bubble-end-${theme}`);
    await bubble(driver).click();
    await expect(driver.getByTestId('pay-total')).toHaveText(jd(owed));
    await driver.getByRole('button', { name: 'I sent it' }).click();
    await sheet(driver, 'I sent it').getByRole('button', { name: 'Tell my fleet' }).click();
    await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
    await driver.reload();
    await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
    await driver.waitForResponse((r) => r.url().endsWith('/driver-pay-info') && r.request().method() === 'GET').catch(() => null);
    await expect(bubble(driver)).toHaveCount(0);
  });
}

test('small phone: the bubble never hides the end of Home; a long name and account number are not cut', async ({ driver }) => {
  expect((await details({ version: 1, accountName: 'Island Star Transport and Logistics Company Limited', accountNumber: '00123448219988776', accountNumberAgain: '00123448219988776' })).status).toBe(200);
  await driver.setViewportSize({ width: 360, height: 640 });
  await driver.reload();
  await expect(bubble(driver)).toBeVisible({ timeout: 60_000 });
  await shot(driver, 'small-home');
  const gap = await driver.evaluate(() => {
    const s = document.querySelector('[data-frame="scroll"]')!;
    s.scrollTop = s.scrollHeight;
    const b = document.querySelector('[data-testid="pay-bubble"]')!;
    const others = [...s.querySelectorAll<HTMLElement>('button')].filter((e) => e !== b).map((e) => e.getBoundingClientRect().bottom);
    return b.getBoundingClientRect().top - Math.max(...others);
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  await shot(driver, 'small-home-end');
  await bubble(driver).click();
  await expect(driver.getByTestId('pay-number')).toHaveText('00123448219988776');
  const cut = await driver.getByTestId('pay-account').evaluate((e) => [...e.querySelectorAll('dd')].filter((d) => d.scrollWidth > d.clientWidth + 1).length);
  expect(cut).toBe(0);
  await shot(driver, 'small-account');
});

test('two weeks owed: each week has its own Pay, the bubble pays both', async ({ driver }) => {
  await twoWeeks(driver);
  await driver.reload();
  await expect(bubble(driver)).toContainText(jd(owed + 1200), { timeout: 60_000 });
  await expect(bubble(driver)).toContainText('2 weeks');
  await bubble(driver).click();
  await expect(driver.getByTestId('pay-total')).toHaveText(jd(owed + 1200));
  await driver.getByRole('button', { name: 'Back' }).click();
  await expect(driver.getByTestId('pay-card')).toHaveCount(2);
  await expect(card(driver).getByTestId('pay-card')).toHaveText(`Pay ${jd(owed)}`);
  const older = driver.getByTestId('fleet-settlement').getByRole('region', { name: /Mon 7 – Sun 13 Dec/ });
  await expect(older.getByTestId('pay-card')).toHaveText(`Pay ${jd(1200)}`);
  await shot(driver, 'd1-two-weeks');
  await older.getByTestId('pay-card').click();
  await expect(driver.getByTestId('pay-total'), 'only that week').toHaveText(jd(1200));
});

test('amounts could not be read: every open week is Pending, never a figure that may be wrong', async ({ driver }) => {
  await driver.route('**/driver-pay-info', (r) => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'x' } }));
  await openSettlement(driver);
  await expect(card(driver)).toContainText('Pending', { timeout: 30_000 });
  await expect(nextCard(driver)).toContainText('Pending');
  await expect(card(driver)).not.toContainText(jd(owed));
  await expect(driver.getByTestId('pay-card')).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`Pending ${theme}: only the reconciled week is paid; the other says Pending with no amount`, async ({ driver }) => {
    const next = nextOwed();
    expect(next).toBeGreaterThan(1);
    await driver.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
    await expect(bubble(driver)).toContainText(jd(owed));
    await expect(bubble(driver)).toContainText('14 – 20 Dec');
    await bubble(driver).click();
    const page = driver.getByTestId('pay-fleet');
    await expect(page.getByTestId('pay-total')).toHaveText(jd(owed));
    await expect(page.getByTestId('week-pending')).toHaveText(/21 – 27 Dec\s*Pending/);
    await expect(page.getByRole('list', { name: 'Weeks' })).toContainText(`14 – 20 Dec ${jd(owed)}`);
    await expect(page).not.toContainText(jd(next));
    await shot(driver, `pending-pay-${theme}`);
    await page.getByRole('button', { name: 'Back' }).click();

    await expect(nextCard(driver)).toContainText('Pending');
    await expect(nextCard(driver).getByTestId('not-final')).toBeVisible();
    await expect(nextCard(driver)).not.toContainText(jd(next));
    await expect(nextCard(driver).getByTestId('pay-card')).toHaveCount(0);
    await expect(card(driver).getByTestId('pay-card')).toHaveText(`Pay ${jd(owed)}`);
    await driver.getByRole('button', { name: 'About pending' }).first().click();
    await expect(driver.getByText('Your fleet is still checking this week.')).toBeVisible();
    await shot(driver, `pending-week-${theme}`);
    await driver.keyboard.press('Escape');
    await nextCard(driver).getByRole('button', { name: 'Details' }).click();
    const s = sheet(driver, 'Settlement breakdown');
    await expect(s).toContainText('Not final yet');
    await expect(s).not.toContainText(jd(next));
    await expect(s.getByTestId('pay-week')).toHaveCount(0);
    await shot(driver, `pending-details-${theme}`);
    await s.getByRole('button', { name: 'Close' }).last().click();
    await card(driver).getByTestId('pay-card').click();
    await expect(driver.getByTestId('week-pending'), 'one week: only that week').toHaveCount(0);

    await driver.getByRole('button', { name: 'I sent it' }).click();
    await sheet(driver, 'I sent it').getByRole('button', { name: 'Tell my fleet' }).click();
    await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
    expect(sql(`select weeks -> 0 ->> 'week' || jsonb_array_length(weeks) from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`)).toBe(`${WEEK}1`);
  });
}

test('Pending: nothing reconciled, nothing to pay; the fleet finishes, then both weeks can be paid', async ({ driver }) => {
  reconciled(WEEK, false);
  expect((await details({ version: 1, accountNumber: '9988776655', accountNumberAgain: '9988776655' })).status).toBe(200);
  await openSettlement(driver);
  await expect(card(driver)).toContainText('Pending');
  await expect(driver.getByTestId('pay-card')).toHaveCount(0);
  await driver.getByRole('button', { name: 'Back' }).click();
  await expect(bubble(driver)).toHaveCount(0);
  await (await openAlerts(driver)).getByRole('button', { name: 'See account' }).click();
  await expect(driver.getByText('Nothing to pay right now')).toBeVisible();
  await expect(driver.getByTestId('week-pending')).toHaveCount(2);
  await expect(driver.getByRole('button', { name: 'I sent it' })).toHaveCount(0);
  await shot(driver, 'pending-nothing');

  reconciled(WEEK, true);
  reconciled(NEXT, true);
  await driver.reload();
  await expect(bubble(driver)).toContainText(jd(owed + nextOwed()), { timeout: 60_000 });
  await bubble(driver).click();
  await expect(driver.getByTestId('pay-total')).toHaveText(jd(owed + nextOwed()));
  await expect(driver.getByTestId('week-pending')).toHaveCount(0);
});

test('Pending: new data arrives while the sheet is open, so it can not be sent', async ({ driver }) => {
  await openSettlement(driver);
  await driver.getByTestId('pay-card').click();
  await driver.getByRole('button', { name: 'I sent it' }).click();
  reconciled(WEEK, false);
  await sheet(driver, 'I sent it').getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(driver.getByText('Your fleet is still checking this week. Pay when it is ready.')).toBeVisible();
  await expect(sheet(driver, 'I sent it')).toHaveCount(0);
  await expect(driver.getByText('Nothing to pay right now')).toBeVisible();
  await expect(driver.getByTestId('week-pending')).toHaveCount(1);
  expect(sql(`select count(*) from fleet.driver_payment_notices where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`)).toBe('0');
});

test('Pending: with no signal after reopening the app, the week still says Pending', async ({ driver, net }) => {
  await openSettlement(driver);
  await expect(card(driver)).toContainText(jd(owed));
  await expect(nextCard(driver)).toContainText('Pending');
  await driver.waitForTimeout(1500);
  await net.off(driver);
  await openSettlement(driver);
  await expect(nextCard(driver)).toContainText('Pending');
  await expect(nextCard(driver)).not.toContainText(jd(nextOwed()));
  await expect(card(driver)).toContainText(jd(owed));
  await shot(driver, 'pending-no-signal');
});

test('Pending: one failed read keeps the last known weeks, also with no signal', async ({ driver, net }) => {
  await openSettlement(driver);
  await expect(card(driver)).toContainText(jd(owed));
  await expect(nextCard(driver)).toContainText('Pending');
  await driver.waitForTimeout(1500);
  await driver.route('**/driver-pay-info', (r) => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { error: 'x' } }));
  await driver.reload();
  await openSettlement(driver);
  await driver.waitForTimeout(6000);
  await expect(card(driver)).toContainText(jd(owed));
  await expect(nextCard(driver)).toContainText('Pending');
  await net.off(driver);
  await openSettlement(driver);
  await expect(card(driver)).toContainText(jd(owed));
  await expect(nextCard(driver)).toContainText('Pending');
});

/* docs/plans/driver-transfer-results.md D1, D2, D4: another amount came, and kept money comes off the next payment. */
/** They said `owed`; the fleet saw `came`. What the week can't take is kept. */
async function received(came: number) {
  const id = notice(TC.driverId, owed, owed);
  const onWeek = Math.min(came, owed);
  const r = await owner('POST', `/fleet-pay/driver-payment-notices/${id}/received`, {
    amount: came, acceptAmount: true, kept: Math.round((came - onWeek) * 100) / 100, weeks: [{ week: WEEK, amount: onWeek, owed }],
  });
  expect(r.status, JSON.stringify(r.j)).toBe(200);
  return id;
}

for (const theme of ['light', 'dark'] as const) {
  test(`D1 less came than they sent, ${theme}: the bell and the week say how much`, async ({ driver }) => {
    await received(owed - 50);
    await driver.emulateMedia({ colorScheme: theme });
    await driver.reload();
    await driver.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
    const list = await openAlerts(driver);
    await expect(list.getByTestId('bell-other-amount')).toContainText(`${jd(owed - 50)} arrived`);
    await expect(list.getByTestId('bell-other-amount')).toContainText('J$50.00 short of what you sent.');
    await shot(driver, `r1-bell-${theme}`);
    await list.getByRole('button', { name: 'See payment' }).click();
    await expect(driver.getByTestId('sent-received').getByTestId('arrived-gap')).toHaveText(`${jd(owed - 50)} arrived, J$50.00 short`);
    await expect(driver.getByTestId('pay-week')).toHaveText('Pay J$50.00');
    await shot(driver, `r1-week-${theme}`);
  });
}

test('D1 D2 more came: the extra is kept, and comes off the next payment', async ({ driver }) => {
  await received(owed + 50);
  reconciled(NEXT, true);
  await openSettlement(driver);
  await card(driver).getByRole('button', { name: 'Details' }).click();
  await expect(driver.getByTestId('arrived-gap')).toHaveText(`${jd(owed + 50)} arrived, J$50.00 extra, kept for you`);
  await shot(driver, 'r2-extra');
  await driver.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await expect(nextCard(driver).getByTestId('pay-card')).toHaveText('Pay J$244.00');
  await nextCard(driver).getByTestId('pay-card').click();
  await expect(driver.getByTestId('pay-total')).toHaveText('J$244.00');
  await expect(driver.getByTestId('kept-off')).toHaveText('J$294.00 less J$50.00 your fleet kept');
  await shot(driver, 'r2-pay');
  await driver.getByRole('button', { name: 'I sent it' }).click();
  await expect(sheet(driver, 'I sent it')).toContainText('Did you send J$244.00?');
  await sheet(driver, 'I sent it').getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(driver.getByText('Sent. Your fleet will check their bank.').first()).toBeVisible();
  await nextCard(driver).getByRole('button', { name: 'Details' }).click();
  await expect(driver.getByTestId('sent-sent')).toContainText('Plus J$50.00 your fleet kept');
  await shot(driver, 'r2-sent');
  // Confirming it puts the kept money on the week: S15 in scripts/driver-transfer-results-api-checks.mjs, on a week whose debt is real.
});

test('D2 kept money covers the week: nothing to send', async ({ driver }) => {
  await received(owed + 300);
  reconciled(NEXT, true);
  await openSettlement(driver);
  await expect(nextCard(driver).getByTestId('kept-covers')).toHaveText('Your kept money covers this. Nothing to send.');
  await expect(driver.getByTestId('pay-card')).toHaveCount(0);
  await shot(driver, 'r3-covered');
});

test('D4 the kept money changed while the page was open: the new amount shows before it can be sent', async ({ driver }) => {
  let old = true;
  await driver.route('**/driver-pay-info', async (r) => {
    if (r.request().method() !== 'GET' || !old) return r.fallback();
    const res = await r.fetch();
    const j = await res.json();
    (j.info ?? j).keptFree = 80;
    await r.fulfill({ response: res, json: j });
  });
  await openSettlement(driver);
  await driver.getByTestId('pay-card').click();
  await expect(driver.getByTestId('pay-total')).toHaveText(jd(owed - 80));
  await driver.getByRole('button', { name: 'I sent it' }).click();
  old = false;
  const s = sheet(driver, 'I sent it');
  await s.getByRole('button', { name: 'Tell my fleet' }).click();
  await expect(s.getByRole('alert')).toContainText('What you owe changed');
  await expect(s).toContainText(`Did you send ${jd(owed)}?`);
});

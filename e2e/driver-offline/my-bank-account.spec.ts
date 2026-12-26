/**
 * My bank account (docs/plans/driver-bank-payments.md D5, test 35). Real server and database on the
 * test copy; Andre's account is removed at the end.
 *   TESTCOPY_SLOT=b node node_modules/@playwright/test/cli.js test -c playwright.driver-offline.config.ts my-bank-account
 */
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ORG, q, sql } from '../driverPayCheckHelpers';
import { TC } from './support/accounts';
import { expect, test } from './support/fixtures';

const NUMBER = '5544332211';
const NEXT = '9988001234';
const row = (what: string) => sql(`select ${what} from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`);
const clear = () => sql(`delete from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`);
const seed = () => sql(`insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type) values (${q(ORG)}, ${q(TC.driverId)}, 'Andre Test', 'Island Credit Union', 'Main', ${q(NUMBER)}, 'savings')`);

async function shot(page: Page, name: string) {
  await page.waitForTimeout(700);
  if (process.env.SHOTS_DIR) {
    mkdirSync(process.env.SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
  }
  const m = await page.evaluate(() => {
    const seen = [...document.querySelectorAll<HTMLElement>('button, a[href], input, select')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && !e.closest('[data-test-copy]');
    });
    return {
      sideways: document.documentElement.scrollWidth - innerWidth,
      small: seen.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.innerText || e.getAttribute('aria-label')),
    };
  });
  expect(m, name).toEqual({ sideways: 0, small: [] });
}
const bankRow = (page: Page) => page.getByRole('button', { name: /^Bank account/ });
const profile = (page: Page) => page.getByRole('button', { name: 'Profile' }).last().click();
async function openBank(page: Page) {
  await profile(page);
  await bankRow(page).click();
}
const form = (page: Page) => page.getByTestId('my-bank-form');
async function fill(page: Page, number: string, again = number) {
  const f = form(page);
  await f.getByLabel('Name on account').fill('Andre Test');
  await f.getByLabel('Bank', { exact: true }).selectOption('Sagicor');
  await f.getByLabel('Branch').fill('Half Way Tree');
  await f.getByLabel('Account number', { exact: true }).fill(number);
  await f.getByLabel('Account number again').fill(again);
}
const save = (page: Page) => form(page).getByRole('button', { name: 'Save' });

test.beforeEach(() => clear());
test.afterAll(() => clear());

for (const theme of ['light', 'dark'] as const) {
  test(`35 D5 ${theme}: add it, see the last 4, change it`, async ({ driver }) => {
    await driver.emulateMedia({ colorScheme: theme });
    await driver.evaluate((t) => {
      for (const k of Object.keys(localStorage)) if (/theme/i.test(k) && /^"?(light|dark|system)"?$/.test(localStorage.getItem(k) || '')) localStorage.setItem(k, (localStorage.getItem(k) || '').replace(/light|dark|system/, t));
    }, theme);
    await driver.reload();
    await driver.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
    await profile(driver);
    await expect(bankRow(driver)).toContainText('Add to get paid');
    await shot(driver, `d5-row-${theme}`);
    await bankRow(driver).click();
    await expect(form(driver)).toContainText('Add it so your fleet can pay you.');
    await shot(driver, `d5-empty-${theme}`);
    await save(driver).click();
    await expect(form(driver)).toContainText('Type the name on the account.');
    await fill(driver, NUMBER, '5544332212');
    await save(driver).click();
    await expect(form(driver)).toContainText("The two numbers don't match.");
    await expect(form(driver).getByRole('img', { name: 'The numbers match' })).toHaveCount(0);
    await form(driver).getByLabel('Account number again').fill(NUMBER);
    await expect(form(driver).getByRole('img', { name: 'The numbers match' })).toBeVisible();
    await save(driver).click();
    await expect(form(driver)).toContainText('Pick savings or chequing.');
    await form(driver).getByRole('button', { name: 'Savings' }).click();
    await shot(driver, `d5-filled-${theme}`);
    await save(driver).dblclick();
    await expect(driver.getByTestId('my-bank-card')).toContainText('2211');
    expect(row('account_number'), 'the driver saved it').toBe(NUMBER);
    await expect(driver.locator('body'), 'never the whole number again').not.toContainText(NUMBER);
    await shot(driver, `d5-saved-${theme}`);

    await driver.getByRole('button', { name: 'Change' }).click();
    await expect(form(driver).getByLabel('Account number', { exact: true })).toHaveValue('');
    await expect(form(driver).getByLabel('Name on account')).toHaveValue('Andre Test');
    await shot(driver, `d5-change-${theme}`);
    await fill(driver, NEXT);
    await save(driver).click();
    await expect(driver.getByTestId('my-bank-card')).toContainText('1234');
    await driver.getByRole('button', { name: 'Back' }).click();
    await expect(bankRow(driver)).toContainText('••1234');
  });
}

test('35 leaving with something typed asks first; another bank keeps its name', async ({ driver }) => {
  seed();
  await openBank(driver);
  await driver.getByRole('button', { name: 'Change' }).click();
  await expect(form(driver).getByLabel('Name of your bank')).toHaveValue('Island Credit Union');
  await form(driver).getByLabel('Branch').fill('Spanish Town');
  await driver.getByRole('button', { name: 'Back' }).click();
  await expect(driver.getByText('Leave without saving?')).toBeVisible();
  await shot(driver, 'd5-leave');
  await driver.getByRole('button', { name: 'Keep typing' }).last().click();
  await expect(form(driver).getByLabel('Branch')).toHaveValue('Spanish Town');
  await driver.getByRole('button', { name: 'Back' }).click();
  await driver.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(driver.getByTestId('my-bank-card')).toBeVisible();
  expect(row('branch')).toBe('Main');
});

test('35 changed on another phone meanwhile: says so, keeps what was typed, then saves', async ({ driver }) => {
  seed();
  await openBank(driver);
  await driver.getByRole('button', { name: 'Change' }).click();
  sql(`update fleet.driver_bank_accounts set account_number='100200300', updated_at=now() where driver_id=${q(TC.driverId)}`);
  await fill(driver, NEXT);
  await save(driver).click();
  await expect(form(driver).getByRole('alert')).toContainText('changed on another phone');
  await expect(driver.getByTestId('my-bank-card')).toContainText('0300');
  await shot(driver, 'd5-stale');
  await save(driver).click();
  await expect(driver.getByTestId('my-bank')).toContainText('1234');
  expect(row('account_number')).toBe(NEXT);
});

test('35 no signal: nothing to see or save, and nothing of it is kept on the phone', async ({ driver, net }) => {
  seed();
  await openBank(driver);
  await expect(driver.getByTestId('my-bank-card')).toContainText('2211');
  await driver.getByRole('button', { name: 'Change' }).click();
  await fill(driver, NEXT);
  await net.off(driver);
  await expect(form(driver).getByText('You need signal to save')).toBeVisible({ timeout: 60_000 });
  await expect(save(driver)).toBeDisabled();
  await shot(driver, 'd5-form-no-signal');
  const kept = await driver.evaluate(async (words) => {
    const found: string[] = [];
    const has = (s: string) => words.some((w) => s.includes(w));
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (has(s.getItem(k) || '')) found.push(k);
    for (const { name } of await indexedDB.databases()) {
      const db: IDBDatabase = await new Promise((res) => { const r = indexedDB.open(name!); r.onsuccess = () => res(r.result); });
      for (const store of [...db.objectStoreNames]) {
        const all: unknown[] = await new Promise((res) => { const g = db.transaction(store).objectStore(store).getAll(); g.onsuccess = () => res(g.result); g.onerror = () => res([]); });
        if (has(JSON.stringify(all))) found.push(`${name}/${store}`);
      }
      db.close();
    }
    for (const c of await caches.keys()) for (const req of await (await caches.open(c)).keys()) {
      const r = await (await caches.open(c)).match(req);
      if (has(await r!.text())) found.push(req.url);
    }
    return found;
  }, [NUMBER, NEXT, 'Island Credit Union', 'my-bank-account']);
  expect(kept).toEqual([]);
  await driver.getByRole('button', { name: 'Back' }).click();
  await driver.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(driver.getByText('You need signal to see your bank account')).toBeVisible();
  await expect(driver.getByTestId('my-bank-card')).toHaveCount(0);
  await shot(driver, 'd5-no-signal');
});

test('35 it could not load, then does; a save that fails keeps what was typed', async ({ driver }) => {
  let fail = true;
  await driver.route('**/driver-bank-account', (r) => (fail ? r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'x' } }) : r.fallback()));
  await openBank(driver);
  await expect(driver.getByText("Couldn't load your bank account")).toBeVisible({ timeout: 30_000 });
  await shot(driver, 'd5-failed');
  fail = false;
  await driver.getByRole('button', { name: 'Try again' }).click();
  await expect(form(driver)).toBeVisible();
  await fill(driver, NUMBER);
  await form(driver).getByRole('button', { name: 'Chequing' }).click();
  fail = true;
  await save(driver).click();
  await expect(form(driver).getByRole('alert')).toContainText("Couldn't save");
  await expect(form(driver).getByLabel('Account number', { exact: true })).toHaveValue(NUMBER);
  fail = false;
  await save(driver).click();
  await expect(driver.getByTestId('my-bank-card')).toContainText('2211');
  expect(row('account_type')).toBe('chequing');
});

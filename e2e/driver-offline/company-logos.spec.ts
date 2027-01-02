/**
 * Dominion's bank logos in Roam Driver (docs/plans/dominion-logos.md). Andre's account is made up and removed at the end.
 *   node node_modules/@playwright/test/cli.js test -c playwright.driver-offline.config.ts company-logos
 */
import type { Page } from '@playwright/test';
import { ORG, q, sql } from '../driverPayCheckHelpers';
import { TC } from './support/accounts';
import { expect, test } from './support/fixtures';

const clear = () => sql(`delete from fleet.driver_bank_accounts where organization_id=${q(ORG)} and driver_id=${q(TC.driverId)}`);
const LOGO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="red"/></svg>')}`;
const give = (page: Page, logo: string, status = 200) => page.route('**/catalog/v1/logos', (r) => r.fulfill({ status, json: { items: [{ group: 'bank', name: 'Scotiabank', aliases: [], logo }] } }));
async function openBank(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: 'Profile' }).last().click();
  await page.getByRole('button', { name: /^Bank account/ }).click();
  await expect(page.getByTestId('my-bank-card')).toBeVisible();
}

test.beforeAll(() => {
  clear();
  sql(`insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type) values (${q(ORG)}, ${q(TC.driverId)}, 'Andre Test', 'Scotia bank ', 'Main', '5544332211', 'savings')`);
});
test.afterAll(() => clear());

test('my bank account shows the bank\'s logo', async ({ driver }) => {
  await give(driver, LOGO);
  await openBank(driver);
  await expect(driver.getByTestId('my-bank-card').locator('img')).toBeVisible();
  await driver.waitForTimeout(600);
  if (process.env.PICTURES) await driver.screenshot({ path: `${process.env.PICTURES}/driver-bank.png` });
});

test('no logos, or one that can\'t load, leaves the bank icon', async ({ driver }) => {
  await give(driver, '', 500);
  await openBank(driver);
  await driver.waitForTimeout(1500);
  await expect(driver.getByTestId('my-bank-card').locator('img')).toHaveCount(0);
  await expect(driver.getByTestId('my-bank-card').locator('svg').first()).toBeVisible();
  await driver.unroute('**/catalog/v1/logos');
  await give(driver, 'http://127.0.0.1:9/none.png');
  await openBank(driver);
  await driver.waitForTimeout(1500);
  await expect(driver.getByTestId('my-bank-card').locator('img')).toHaveCount(0);
});

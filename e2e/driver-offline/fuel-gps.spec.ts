/** Fuel fills: location read quietly at each photo, grade tapped, the driver never asked for a station. */
import type { BrowserContext, Page } from '@playwright/test';
import { runJob } from '../stationChecksTestcopy';
import { one, q } from './support/db';
import { expect, test } from './support/fixtures';
import { choosePay, logFuel, openLogExpenses, type FuelPay } from './support/flows';
import { button, menu, newest, waitForState } from './support/phone';

const SAVE = { latitude: 18.0179, longitude: -76.8099, accuracy: 8 };

/** A real phone gives a new reading each time, a metre or so off the last. The fake one repeats itself. */
function standAt(context: BrowserContext, spot: typeof SAVE): () => void {
  let n = 0;
  const step = () => void context.setGeolocation({ ...spot, latitude: spot.latitude + (n++ % 3) * 0.000005 }).catch(() => undefined);
  step();
  const t = setInterval(step, 700);
  return () => clearInterval(t);
}
const near = (lat: number, want: number) => expect(Math.abs(lat - want)).toBeLessThan(0.00003);

async function toPump(page: Page, how: FuelPay = 'Cash') {
  await openLogExpenses(page);
  await page.getByText('Fuel', { exact: true }).click();
  await button(page, /Take odometer photo/).click();
  await expect(page.getByRole('heading', { name: 'How did you pay?' })).toBeVisible();
  await page.waitForTimeout(3_500);
  await choosePay(page, how);
}
const meta = (item: { item: { payload: unknown } }, key = 'transaction') => (item.item.payload as any)[key].metadata;
const doubtOf = (id: string) => one(`select coalesce(c.gps_doubt, 'none') from places.station_check c join places.station_check_item i on i.check_id = c.id where i.ref_id = ${q(id)}`);

test('cash: two or more readings at the pump, grade 87, no station question', async ({ driver, context }) => {
  const leave = standAt(context, SAVE);
  await toPump(driver);
  await button(driver, /^Take photo$/).click();
  await driver.waitForTimeout(3_500);
  await driver.getByRole('radio', { name: '87', exact: true }).click();
  await expect(driver.getByRole('radio', { name: '87', exact: true })).toHaveAttribute('aria-checked', 'true');
  for (const g of ['87', '90', 'Diesel', 'ULSD']) {
    const box = (await driver.getByRole('radio', { name: g, exact: true }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.x + box.width).toBeLessThanOrEqual(393);
  }
  expect(await driver.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await button(driver, /^Save fill/).click();
  await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
  await expect(driver.getByText('Where did you fuel?')).toHaveCount(0);
  const m = meta(await newest(driver, 'SUBMIT_FUEL_EXPENSE'));
  expect(m).toMatchObject({ fuelType: 'Gasoline_87', fuelGradeFrom: 'driver' });
  expect(m.locationMetadata).toMatchObject({ lng: -76.8099, accuracy: 8, evidence: { v: 1, wanted: 'pump' } });
  near(m.locationMetadata.lat, SAVE.latitude);
  expect(m.locationMetadata.evidence.pump.agree).toBeGreaterThanOrEqual(2);
  expect(m.locationMetadata.evidence.odometer.agree).toBeGreaterThanOrEqual(2);
  leave();
});

test('gas card: uses the odometer photo, grade goes on the fill', async ({ driver, context }) => {
  await context.setGeolocation(SAVE);
  await toPump(driver, 'Gas Card');
  await driver.getByRole('radio', { name: '90', exact: true }).click();
  await button(driver, /^Save fill/).click();
  await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
  const m = meta(await newest(driver, 'SUBMIT_GAS_CARD_ANCHOR'), 'fuelEntry');
  expect(m.fuelType).toBe('Gasoline_90');
  expect(m.locationMetadata.evidence).toMatchObject({ wanted: 'odometer', odometer: { lat: 18.0179 } });
  expect(m.locationMetadata.evidence.pump).toBeUndefined();
});

test('the two photos were taken in different places: Roam checks it with that reason', async ({ driver, context }) => {
  let leave = standAt(context, SAVE);
  await toPump(driver);
  leave();
  leave = standAt(context, { ...SAVE, latitude: 18.0209 }); // 330 m on
  await driver.waitForTimeout(16_000);
  await button(driver, /^Take photo$/).click();
  await driver.waitForTimeout(3_000);
  await driver.getByRole('radio', { name: '87', exact: true }).click();
  await button(driver, /^Save fill/).click();
  const item = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
  leave();
  near(meta(item).locationMetadata.lat, 18.0209);
  expect(meta(item).locationMetadata.evidence.pump.agree).toBeGreaterThanOrEqual(2);
  expect(meta(item).driverClaim).toBeUndefined();
  await waitForState(driver, item.id, ['sent', 'review'], 90_000);
  await runJob('station-check-backfill'); // the server's own sweep over waiting fills
  expect(doubtOf(item.id)).toBe('apart');
});

/** The phone reads both photos itself (faked reader answers), so the server gets a complete fill. */
async function readsPhotos(context: BrowserContext) {
  const head = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  await context.route(/process-fuel-receipt/, (r) =>
    r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, headers: head, body: JSON.stringify({ success: true, data: { amount: 3500, liters: 17.2 }, amount: 3500, liters: 17.2 }) }));
}

test('a fill the phone read in full is judged too: held with the reason, nothing learnt, not approved', async ({ driver, context }) => {
  await readsPhotos(context);
  const learnt = () => one(`select count(*) from public.kv_store_37f42386 where key like 'learnt_location:%'`);
  const before = learnt();
  let leave = standAt(context, SAVE);
  await toPump(driver);
  leave();
  leave = standAt(context, { ...SAVE, latitude: 18.0209 });
  await driver.waitForTimeout(16_000);
  await button(driver, /^Take photo$/).click();
  // What was read shows on the pump screen: Back, then Next.
  await expect(driver.getByRole('heading', { name: 'Fuel grade' })).toBeVisible();
  await button(driver, 'Back').click();
  await expect(driver.getByText(/3,500/).first()).toBeVisible();
  await button(driver, /^Next/).click();
  await driver.waitForTimeout(3_000);
  await driver.getByRole('radio', { name: '87', exact: true }).click();
  await button(driver, /^Save fill/).click();
  leave();
  const item = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
  expect((item.item.payload as any).transaction.amount).toBe(-3500);
  await waitForState(driver, item.id, ['sent', 'review'], 90_000);
  expect(doubtOf(item.id)).toBe('apart');
  expect(one(`select status || '/' || (payload_json->'metadata'->>'stationGateHold') from fleet.transactions where id = ${q(item.id)}`)).toBe('Pending/true');
  expect(learnt()).toBe(before);
});

test('a pump photo that is retaken loses the old numbers, and a photo nobody could read says so at the pump', async ({ driver, context }) => {
  await readsPhotos(context);
  await context.setGeolocation(SAVE);
  await toPump(driver);
  await button(driver, /^Take photo$/).click();
  await button(driver, 'Back').click();
  await expect(driver.getByText(/3,500/).first()).toBeVisible();
  // The second photo can't be read.
  await context.unroute(/process-fuel-receipt/);
  await context.route(/process-fuel-receipt/, (r) => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '{}' })));
  await button(driver, 'Retake').click();
  await expect(driver.getByRole('heading', { name: 'Fuel grade' })).toBeVisible();
  await expect(driver.getByText("We couldn't read the pump photo. Retake it if it's blurry.")).toBeVisible();
  await expect(button(driver, 'Retake')).toBeVisible();
  await driver.getByRole('radio', { name: '87', exact: true }).click();
  await button(driver, /^Save fill/).click();
  const item = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
  expect((item.item.payload as any).transaction.amount).toBeUndefined();
  expect(meta(item).fuelVolume).toBeUndefined();
});

test('a Gas Card + Cash fill waiting for its statement is one row on the list', async ({ driver, context }) => {
  await readsPhotos(context);
  await context.setGeolocation(SAVE);
  await toPump(driver, 'Gas Card + Cash');
  await button(driver, /^Take photo$/).click();
  await button(driver, 'Back').click();
  await expect(driver.getByText(/3,500/).first()).toBeVisible();
  await button(driver, /^Next/).click();
  await driver.getByRole('radio', { name: '87', exact: true }).click();
  await button(driver, /^Save fill/).click();
  await waitForState(driver, (await newest(driver, 'SUBMIT_SPLIT_FUEL_FILL')).id, ['sent', 'review'], 90_000);
  await driver.reload();
  await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  await menu(driver, 'Expenses');
  const list = driver.getByLabel('Expense logs');
  await expect(list).toBeVisible();
  const all = driver.getByRole('button', { name: /^Show all/ });
  if (await all.count()) await all.click();
  // The card half is the row (under its station's name); the cash half waits for its amount.
  await expect(list).toContainText('J$0.00');
  await expect(list.getByText(/cash portion/)).toHaveCount(0);
});

test('location refused: the fill still saves and says why', async ({ driver, context }) => {
  await context.clearPermissions();
  await logFuel(driver, 'Cash');
  const m = meta(await newest(driver, 'SUBMIT_FUEL_EXPENSE'));
  expect(m.locationMetadata).toBeUndefined();
  expect(m.locationMissingReason).toMatch(/denied/i);
});

test('the app closed half-way: photos, grade and photo spots are still there', async ({ driver, context }) => {
  await context.setGeolocation(SAVE);
  await toPump(driver);
  await button(driver, /^Take photo$/).click();
  await driver.waitForTimeout(3_500);
  await driver.getByRole('radio', { name: 'Diesel', exact: true }).click();
  await driver.waitForTimeout(1_000);
  await driver.reload();
  await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  await openLogExpenses(driver);
  await driver.getByText('Fuel', { exact: true }).click();
  await button(driver, /continue|resume|finish/i).click({ timeout: 5_000 }).catch(() => undefined);
  await expect(driver.getByRole('radio', { name: 'Diesel', exact: true })).toHaveAttribute('aria-checked', 'true');
  await button(driver, /^Save fill/).click();
  const m = meta(await newest(driver, 'SUBMIT_FUEL_EXPENSE'));
  expect(m.fuelType).toBe('Diesel');
  expect(m.locationMetadata.evidence.pump.lat).toBe(18.0179);
});

test('a cash fill and a Gas Card fill on one day, both waiting for their amount, are both on the list', async ({ driver }) => {
  await logFuel(driver, 'Gas Card');
  await waitForState(driver, (await newest(driver, 'SUBMIT_GAS_CARD_ANCHOR')).id, ['sent', 'review'], 90_000);
  await logFuel(driver, 'Cash');
  await waitForState(driver, (await newest(driver, 'SUBMIT_FUEL_EXPENSE')).id, ['sent', 'review'], 90_000);
  await driver.reload();
  await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  await menu(driver, 'Expenses');
  const list = driver.getByLabel('Expense logs');
  const all = driver.getByRole('button', { name: /^Show all/ });
  await expect(list).toBeVisible();
  if (await all.count()) await all.click();
  await expect(list.getByText('Gas Card · amount from statement').first()).toBeVisible();
  await expect(list).toContainText(/Fuel\s*Amount coming/);
  // The day it was logged, not the day before (a plain date is not London time).
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Jamaica' }).replace(',', '');
  await expect(list.getByText(today).first()).toBeVisible();
});

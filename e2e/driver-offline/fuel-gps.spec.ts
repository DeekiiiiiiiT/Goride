/** Fuel fills: location read quietly at each photo, grade tapped, the driver never asked for a station. */
import type { BrowserContext, Page } from '@playwright/test';
import { exec, one, q } from './support/db';
import { caller, signIn } from '../driverPayCheckHelpers';
import { TC } from './support/accounts';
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
const why = (id: string) => one(`select coalesce(why, 'sure') from fleet.fill_gps where ref_id = ${q(id)}`);
/** The fill on the server: status, station, how it was found, and that nothing holds it or opened a check. */
const onServer = (id: string) =>
  one(`select concat_ws('/', status, coalesce(payload_json->>'matchedStationId', payload_json->'metadata'->>'matchedStationId', 'none'),
    payload_json->'metadata'->>'verificationMethod', case when payload_json->'metadata'->>'stationGateHold' = 'true' then 'held' else 'free' end,
    (select count(*) from places.station_check_item i where i.ref_id = t.id)) from fleet.transactions t where id = ${q(id)}`);

/** A checked station 11 m from where the fake driver stands (others near it are moved out of the way). */
const STATION = 'tc-station-sure';
function stationHere(pin: 'confirmed' | 'unchecked') {
  exec(`insert into places.place (id, place_type, name, lat, lng, status, pin_state, geofence_m)
    values ('${STATION}', 'gas_station', 'TC Sure Station', 18.0180, -76.8099, 'verified', '${pin}', 75)
    on conflict (id) do update set status = 'verified', pin_state = excluded.pin_state, lat = excluded.lat, lng = excluded.lng`);
}
test.afterEach(() => exec(`update places.place set status = 'closed' where id = '${STATION}'`));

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

/** The phone reads both photos itself (faked reader answers), so the server gets a complete fill. */
async function readsPhotos(context: BrowserContext) {
  const head = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  await context.route(/process-fuel-receipt/, (r) =>
    r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, headers: head, body: JSON.stringify({ success: true, data: { amount: 3500, liters: 17.2 }, amount: 3500, liters: 17.2 }) }));
}

test('the two photos were taken in different places: saved with no station, nothing held, nobody asked', async ({ driver, context }) => {
  await readsPhotos(context);
  stationHere('confirmed');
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
  expect(why(item.id)).toBe('apart');
  expect(onServer(item.id)).toBe('Pending/none/gps_not_sure/free/0');
  expect(learnt()).toBe(before);
});

for (const pin of ['confirmed', 'unchecked'] as const) {
  test(`parked at a station whose pin is ${pin}: ${pin === 'confirmed' ? 'Roam names it' : 'left blank'}`, async ({ driver, context }) => {
    await readsPhotos(context);
    stationHere(pin);
    const leave = standAt(context, SAVE);
    await toPump(driver);
    await driver.waitForTimeout(6_000);
    await button(driver, /^Take photo$/).click();
    await driver.waitForTimeout(6_000);
    await driver.getByRole('radio', { name: '87', exact: true }).click();
    await button(driver, /^Save fill/).click();
    leave();
    const item = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    const m = meta(item);
    expect(m.driverClaim).toBeUndefined();
    expect(m.gpsLog.readings.length).toBeGreaterThanOrEqual(5);
    await waitForState(driver, item.id, ['sent', 'review'], 90_000);
    expect(why(item.id)).toBe('sure');
    expect(onServer(item.id)).toMatch(pin === 'confirmed' ? new RegExp(`/${STATION}/gps_sure/free/0$`) : /^Pending\/none\/gps_not_sure\/free\/0$/);
    // The readings never stay on the fill the company sees.
    expect(one(`select payload_json->'metadata' ? 'gpsLog' from fleet.transactions where id = ${q(item.id)}`)).toBe('f');
    expect(one(`select jsonb_array_length(readings->'readings') >= 5 from fleet.fill_gps where ref_id = ${q(item.id)}`)).toBe('t');
  });
}

test('Save right after the pump photo: the fill waits a few seconds and takes the next readings along', async ({ driver, context }) => {
  await readsPhotos(context);
  stationHere('confirmed');
  const leave = standAt(context, SAVE);
  await toPump(driver);
  await button(driver, /^Take photo$/).click();
  await driver.getByRole('radio', { name: '87', exact: true }).click();
  await button(driver, /^Save fill/).click();
  await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
  const saved = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
  const atSave = meta(saved).gpsLog.readings.length;
  expect(saved.state).toBe('waiting');
  const taken = meta(saved).gpsLog.photos.pump.taken;
  await driver.waitForTimeout(6_000);
  const later = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
  expect(later.id).toBe(saved.id);
  expect(later.state).toBe('waiting');
  expect(meta(later).gpsLog.readings.length).toBeGreaterThan(atSave);
  // It goes by itself when the 15 seconds are over (no nudge from the test).
  await expect.poll(() => why(saved.id), { timeout: 25_000 }).toBe('sure');
  leave();
  expect(onServer(saved.id)).toMatch(new RegExp(`/${STATION}/gps_sure/free/0$`));
  expect(one(`select max((v->>'atMs')::numeric) > ${taken + 6_000} from fleet.fill_gps, jsonb_array_elements(readings->'readings') v where ref_id = ${q(saved.id)}`)).toBe('t');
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

test('an owner who drives: the server judges their fills too, and no readings stay on them, sent once or twice', async () => {
  const owner = caller(await signIn('fleetOwner', 'testfleet-owner@local.test'));
  const day = new Date().toISOString().slice(0, 10);
  const t0 = Date.now() - 60_000;
  // Ten readings over ten seconds, a minute ago; the phone claims another spot.
  const log = (lat: number) => ({
    photos: { odometer: { opened: t0, taken: t0 + 8_000 }, pump: { opened: t0, taken: t0 + 8_000 } },
    readings: Array.from({ length: 10 }, (_, i) => ({ lat, lng: -76.8099, accuracy: 6, speed: 0, atMs: t0 + i * 1000, fixAt: new Date(t0 + i * 1000).toISOString() })),
  });
  const metadata = (id: string, wanted: string, lat = 18.0179) => ({
    captureId: id, driverClaim: { stationId: STATION }, gpsLog: log(lat), locationMetadata: { lat: 17.5, lng: -76.5, accuracy: 3, evidence: { v: 1, wanted } },
  });
  const kept = (table: string, id: string) =>
    one(`select concat_ws('/', payload_json->'metadata' ? 'gpsLog', payload_json->'metadata' ? 'driverClaim', payload_json->'metadata'->'locationMetadata'->>'lat') from fleet.${table} where id = ${q(id)}`);
  const cash = crypto.randomUUID();
  const card = crypto.randomUUID();
  try {
    const tx = (lat?: number) => ({ id: cash, date: day, type: 'Expense', category: 'Fuel', status: 'Pending', amount: -3500, quantity: 17.2, driverId: TC.driverId, metadata: metadata(cash, 'pump', lat) });
    expect((await owner('POST', '/fleet-core/transactions', tx())).status).toBe(200);
    expect(kept('transactions', cash)).toBe('f/f/18.0179');
    expect((await owner('POST', '/fleet-core/transactions', tx(18.3))).status).toBe(200);
    expect(kept('transactions', cash)).toBe('f/f/18.0179');
    expect(why(cash)).toBe('sure');
    const entry = { id: card, date: day, amount: 0, liters: 0, odometer: 0, type: 'Card_Transaction', paymentSource: 'Gas_Card', driverId: TC.driverId, metadata: metadata(card, 'odometer') };
    const sent = await owner('POST', '/fleet-fuel/fuel-entries', entry);
    expect(sent.status, JSON.stringify(sent.j)).toBe(200);
    expect(kept('fuel_entries', card)).toBe('f/f/18.0179');
    expect(why(card)).toBe('sure');
  } finally {
    exec(`delete from fleet.transactions where id = ${q(cash)}; delete from fleet.fuel_entries where id = ${q(card)}; delete from fleet.fill_gps where ref_id in (${q(cash)}, ${q(card)})`);
  }
});

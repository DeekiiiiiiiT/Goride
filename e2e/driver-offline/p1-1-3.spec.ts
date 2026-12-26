/** P1.1 cash toll, P1.2 hand-over + kit check, P1.3 Start Trip trip — saved on the phone, sent once. */
import type { Page } from '@playwright/test';
import { FLEET_URL, TC } from './support/accounts';
import { count, one, q } from './support/db';
import { expect, test } from './support/fixtures';
import { carBackInCustody, doHandover, finishTrip, handOverCar, logToll, openLogExpenses, startTrip } from './support/flows';
import { openFleetAlert } from './support/phone';
import { patchOutboxPayload, patchOutboxTrip } from './support/outboxEdit';
import { button, expectOffline, newest, outbox, shot, waitForState } from './support/phone';

const TOLL_SAVE = /toll\/v2\/driver-cash$/;
const HANDOVER_SAVE = /check-ins$/;
const TRIP_SAVE = /trips$/;

const tripIdOnPhone = (page: Page) =>
  page.evaluate(() => {
    for (const k of ['current_trip_session', 'pending_fare_trip']) {
      const raw = localStorage.getItem(k) ?? Object.entries(localStorage).find(([key]) => key.endsWith(k))?.[1];
      if (!raw) continue;
      try {
        const v = JSON.parse(raw);
        const id = v?.id ?? v?.tripId ?? v?.trip?.id;
        if (id) return String(id);
      } catch {
        /* not json */
      }
    }
    return null;
  });

async function cardAction(fleet: Page, title: string, itemText: RegExp | string, action: string) {
  await fleet.getByRole('button', { name: 'Drivers' }).first().click();
  await openFleetAlert(fleet, 'Driver work needing review');
  const card = fleet.locator('li').filter({ hasText: title }).filter({ hasText: itemText }).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: action }).click();
}

test.describe('P1.1 cash toll', () => {
  test('offline: review opens at once, honest words, saved with car + time; signal back + lost reply → booked once', async ({ driver, net }, info) => {
    await net.off(driver);
    await expectOffline(driver);
    await logToll(driver, '130');
    const toll = await newest(driver, 'SUBMIT_CASH_TOLL');
    expect(toll.item.payload.vehicleId).toBe(TC.ownCar);
    expect(toll.item.payload.capturedAt).toBeTruthy();
    await shot(driver, 'toll saved offline', info);
    net.loseReplies('POST', TOLL_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, toll.id, ['sent', 'review']);
    expect(net.lost(TOLL_SAVE).length).toBe(1);
    expect(count(`select 1 from toll.charges where source_ref = ${q('submission:' + toll.id)}`)).toBe(1);
    expect(one(`select vehicle_id from toll.charges where source_ref = ${q('submission:' + toll.id)}`)).toBe(TC.ownCar);
  });

  test('car not his at the time → held for the fleet, not booked', async ({ driver, net }) => {
    await net.off(driver);
    await logToll(driver, '90');
    const toll = await newest(driver, 'SUBMIT_CASH_TOLL');
    await patchOutboxPayload(driver, toll.id, { vehicleId: TC.otherCar, vehiclePlate: '4102TC' });
    await net.on(driver);
    await waitForState(driver, toll.id, ['sent', 'review']);
    expect(count(`select 1 from toll.charges where source_ref = ${q('submission:' + toll.id)}`)).toBe(0);
    expect(one(`select reason_code from fleet.driver_work_review where client_item_id = ${q(toll.id)}`)).toBe('VEHICLE_NOT_YOURS_AT_CAPTURE');
  });
});

test.describe('Phone checklist 18 Dec: the driver never types a toll amount', () => {
  test('no amount box; sent without an amount → Fleet types it from the photo → booked once with that amount', async ({ driver, fleet, net }, info) => {
    await net.off(driver);
    await logToll(driver);
    const toll = await newest(driver, 'SUBMIT_CASH_TOLL');
    expect(Number(toll.item.payload.amountMinor) || 0).toBe(0);
    await net.on(driver);
    await waitForState(driver, toll.id, ['sent', 'review']);
    // The test copy has no receipt reader: the photo can't be read, so Fleet reads it.
    expect(one(`select reason_code from fleet.driver_work_review where client_item_id = ${q(toll.id)}`)).toBe('AMOUNT_NOT_READ');
    expect(count(`select 1 from toll.charges where source_ref = ${q('submission:' + toll.id)}`)).toBe(0);

    await fleet.goto(`${FLEET_URL}/week-reconciliation`);
    await openFleetAlert(fleet, 'Driver cash tolls needing review');
    const card = fleet.getByTestId('held-driver-tolls').locator('li').filter({ hasText: 'Amount not read from the photo' }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    const add = card.getByRole('button', { name: 'Add', exact: true });
    await expect(add).toBeDisabled();
    await card.getByPlaceholder('e.g. 370').fill('370');
    await shot(fleet, 'fleet types the toll amount', info);
    await add.click();
    await expect.poll(() => count(`select 1 from fleet.driver_work_review where client_item_id = ${q(toll.id)} and status = 'resolved'`)).toBe(1);
    const chargeId = one(`select result_record_id from fleet.driver_work_review where client_item_id = ${q(toll.id)}`);
    expect(one(`select amount_minor::text from toll.charges where id::text = ${q(String(chargeId))}`)).toBe('37000');
  });
});

test.describe('Phone checklist 18 Dec: no typed amount on Maintenance / Other', () => {
  for (const category of ['Maintenance', 'Other Expenses'] as const) {
    test(`${category}: receipt photo only → Fleet types the amount from the photo`, async ({ driver, fleet }, info) => {
      await openLogExpenses(driver);
      await driver.getByText(category === 'Other Expenses' ? 'Other' : category, { exact: true }).click();
      await expect(driver.getByPlaceholder('0.00')).toHaveCount(0);
      await expect(driver.getByTestId('expense-amount')).toContainText(/From the receipt photo/);
      const vendor = `E2E shop ${Date.now()}`;
      const vendorBox = driver.getByPlaceholder(/vendor|merchant|shop/i).filter({ visible: true });
      if (await vendorBox.count()) await vendorBox.first().fill(vendor);
      await driver.getByRole('button', { name: /^Take photo$/ }).click();
      await expect(driver.getByTestId('expense-amount')).toContainText(/from the receipt photo|from receipt/i, { timeout: 30_000 });
      await shot(driver, `${category} no amount box`, info);
      const started = new Date(Date.now() - 60_000).toISOString();
      await button(driver, /Save expense/).click();
      await expect(driver.getByText(/Expense submitted for approval|Expense saved/).first()).toBeVisible({ timeout: 30_000 });
      const sql = `select id from fleet.transactions where category = ${q(category)} and created_at >= ${q(started)} order by created_at desc limit 1`;
      await expect.poll(() => one(sql), { timeout: 30_000 }).not.toBeNull();
      const id = String(one(sql));
      expect(Number(one(`select coalesce(amount,0)::text from fleet.transactions where id = ${q(id)}`))).toBe(0);

      await fleet.goto(`${FLEET_URL}/drivers`);
      await openFleetAlert(fleet, 'Driver work needing review');
      const row = fleet.getByTestId('expense-needs-amount').filter({ hasText: category }).first();
      await expect(row).toBeVisible({ timeout: 30_000 });
      const saveAmount = row.getByRole('button', { name: 'Save amount' });
      await expect(saveAmount).toBeDisabled();
      await row.getByPlaceholder(/e\.g\. 4500/).fill('4500');
      await shot(fleet, `fleet types the ${category} amount`, info);
      await saveAmount.click();
      await expect.poll(() => one(`select amount::text from fleet.transactions where id = ${q(id)}`), { timeout: 30_000 }).toMatch(/^-4500(\.0+)?$/);
    });
  }
});

test.describe('P1.2 hand-over', () => {
  test.afterEach(() => carBackInCustody());

  test('offline: photo with no typing, kit step, saved; app reopened keeps it; signal back + lost reply → once, kit saved, custody done', async ({ driver, net }, info) => {
    handOverCar();
    await driver.reload();
    await expect(driver.getByRole('dialog', { name: 'Vehicle hand-over' })).toBeVisible({ timeout: 30_000 });
    await net.off(driver);
    await expectOffline(driver);
    await expect(driver.locator('input[type=number], input[inputmode=numeric]').filter({ visible: true })).toHaveCount(0);
    await doHandover(driver, 'all');
    await shot(driver, 'hand-over saved', info);
    const h = await newest(driver, 'SUBMIT_HANDOVER');
    await driver.reload();
    expect((await outbox(driver)).find((r) => r.id === h.id)?.state).toBe('waiting');
    net.loseReplies('POST', HANDOVER_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, h.id, ['sent', 'review'], 120_000);
    expect(net.lost(HANDOVER_SAVE).length).toBe(1);
    expect(count(`select 1 from fleet.checkins where id = ${q(h.id)}`)).toBe(1);
    expect(count(`select 1 from fleet.driver_kit_checks where handover_id = ${q(h.id)}`)).toBe(1);
    await expect.poll(() => one(`select custody_status from fleet.vehicles where id = ${q(TC.ownCar)}`)).not.toBe('handed_over');
  });

  test('car not his at the time → held; Fleet "Add to the car he used" books it once', async ({ driver, fleet, net }) => {
    handOverCar();
    await driver.reload();
    await expect(driver.getByRole('dialog', { name: 'Vehicle hand-over' })).toBeVisible({ timeout: 30_000 });
    await net.off(driver);
    await doHandover(driver, 'all');
    const h = await newest(driver, 'SUBMIT_HANDOVER');
    await patchOutboxPayload(driver, h.id, { vehicleId: TC.otherCar, vehiclePlate: '4102TC' });
    await net.on(driver);
    await waitForState(driver, h.id, ['sent', 'review'], 120_000);
    expect(one(`select reason_code from fleet.driver_work_review where client_item_id = ${q(h.id)}`)).toBe('VEHICLE_NOT_YOURS_AT_CAPTURE');
    expect(count(`select 1 from fleet.checkins where id = ${q(h.id)}`)).toBe(0);
    await cardAction(fleet, 'Vehicle hand-over', '4102TC', 'Add to the car he used');
    await expect.poll(() => one(`select status from fleet.driver_work_review where client_item_id = ${q(h.id)}`)).toBe('resolved');
    expect(count(`select 1 from fleet.checkins where id = ${q(h.id)}`)).toBe(1);
  });
});

test.describe('P1.3 Start Trip', () => {
  test('offline: start, reload keeps the same trip, fare saved; signal back + lost reply → 1 trip, 1 fare, car + start kept', async ({ driver, net }, info) => {
    await net.off(driver);
    await expectOffline(driver);
    await startTrip(driver);
    const id = await tripIdOnPhone(driver);
    expect(id).toBeTruthy();
    await driver.reload();
    await expect(driver.getByText('Trip in progress').first()).toBeVisible();
    expect(await tripIdOnPhone(driver)).toBe(id);
    await finishTrip(driver, '1300');
    await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
    await shot(driver, 'trip saved offline', info);
    const trip = (await outbox(driver)).find((r) => r.id === id)!;
    expect(trip.item.payload.trip.vehicleId).toBe(TC.ownCar);
    net.loseReplies('POST', TRIP_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, id!, ['sent', 'review']);
    expect(net.lost(TRIP_SAVE).length).toBe(1);
    expect(count(`select 1 from fleet.trips where id = ${q(id!)}`)).toBe(1);
    expect(one(`select vehicle_id from fleet.trips where id = ${q(id!)}`)).toBe(TC.ownCar);
    expect(count(`select 1 from fleet.trip_facts where trip_id = ${q(id!)}`)).toBe(1);
  });

  test('car not his → held, driver sees "Sent — your fleet will check it"; Fleet adds it to the car he used, booked once', async ({ driver, fleet, net }) => {
    await net.off(driver);
    await startTrip(driver);
    const id = (await tripIdOnPhone(driver))!;
    await finishTrip(driver, '1100');
    await patchOutboxTrip(driver, id, { vehicleId: TC.otherCar, vehiclePlate: '4102TC' });
    await net.on(driver);
    await waitForState(driver, id, ['sent', 'review']);
    expect(one(`select reason_code from fleet.driver_work_review where client_item_id = ${q(id)}`)).toBe('VEHICLE_NOT_YOURS_AT_CAPTURE');
    expect(count(`select 1 from fleet.trips where id = ${q(id)}`)).toBe(0);
    await cardAction(fleet, 'Trip', '4102TC', 'Add to the car he used');
    await expect.poll(() => count(`select 1 from fleet.trips where id = ${q(id)}`)).toBe(1);
    expect(one(`select vehicle_id from fleet.trips where id = ${q(id)}`)).toBe(TC.otherCar);
  });

  test('Discard sheet: Keep the trip keeps it, Discard trip drops only the unsaved trip', async ({ driver, net }) => {
    await net.off(driver);
    const before = (await outbox(driver)).length;
    await startTrip(driver);
    await driver.getByRole('button', { name: 'Complete trip', exact: true }).click();
    await driver.getByRole('dialog', { name: 'Enter fare received' }).getByRole('button', { name: 'Close' }).click();
    await driver.getByRole('button', { name: 'Keep trip' }).last().click();
    await expect(driver.getByText('Enter fare received')).toBeVisible();
    await driver.getByRole('dialog', { name: 'Enter fare received' }).getByRole('button', { name: 'Close' }).click();
    await driver.getByRole('button', { name: 'Discard trip' }).click();
    await expect(driver.getByRole('button', { name: 'Complete trip', exact: true })).toBeHidden();
    expect((await outbox(driver)).length).toBe(before);
  });

  test('toll logged right after a trip that has not sent yet waits for it; then trip first, toll second, each once', async ({ driver, net }) => {
    await net.off(driver);
    await startTrip(driver);
    const id = (await tripIdOnPhone(driver))!;
    await finishTrip(driver, '1500');
    await logToll(driver, '200');
    const toll = await newest(driver, 'SUBMIT_CASH_TOLL');
    expect(toll.item.dependsOn).toBe(`local:trip:${id}`);
    await net.on(driver);
    await waitForState(driver, toll.id, ['sent', 'review']);
    const tripAt = net.log.find((l) => l.method === 'POST' && TRIP_SAVE.test(l.path))!.at;
    const tollAt = net.log.find((l) => l.method === 'POST' && TOLL_SAVE.test(l.path))!.at;
    expect(tripAt).toBeLessThan(tollAt);
    expect(count(`select 1 from fleet.trips where id = ${q(id)}`)).toBe(1);
    expect(count(`select 1 from toll.charges where source_ref = ${q('submission:' + toll.id)}`)).toBe(1);
  });
});

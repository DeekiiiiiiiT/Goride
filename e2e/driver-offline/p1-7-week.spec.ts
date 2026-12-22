/**
 * P1.7 — P1 field proof, test-copy half: a working week of everyday journeys, each one a whole day
 * with the interruptions a driver really meets (signal coming and going, weak signal all day, back
 * online somewhere else, a shop visit, the app closed again and again). Every day ends with the same
 * question: did each thing the driver saved reach Fleet exactly once, on the car and at the place
 * and time it was captured, with nothing left stuck on the phone?
 *
 * The real-phone half (camera, Android killing the app, phone restart) is a hand checklist:
 * docs/driver-offline-phone-checklist.md.
 */
import type { Page } from '@playwright/test';
import { TC } from './support/accounts';
import { count, one, q } from './support/db';
import { expect, test } from './support/fixtures';
import {
  carBackInCustody,
  doHandover,
  finishTrip,
  handOverCar,
  logFuel,
  logToll,
  openScanPapers,
  scanPaperPages,
  startTrip,
} from './support/flows';
import { button, expectOffline, newest, openCarKit, openItemsOnThisPhone, outbox, photo, serviceTab, shot, waitForState } from './support/phone';

const CASH_FUEL_SAVE = /fleet-core\/transactions$/;
const TOLL_SAVE = /toll\/v2\/driver-cash$/;
const HANDOVER_SAVE = /check-ins$/;
const TRIP_SAVE = /trips$/;
const REPORT_SAVE = /fleet-ops\/maintenance-requests$/;
const PAPER_SAVE = /fleet-ops\/service-papers$/;

/** Pump A (Half Way Tree) and place B (Portmore), far enough apart that a mix-up would show. */
const PLACE_A = { latitude: 18.0179, longitude: -76.8099 };
const PLACE_B = { latitude: 17.9522, longitude: -76.8829 };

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

const fuelRows = (id: string) => count(`select 1 from fleet.transactions where id = ${q(id)}`);
const tollRows = (id: string) => count(`select 1 from toll.charges where source_ref = ${q('submission:' + id)}`);
const tripRows = (id: string) => count(`select 1 from fleet.trips where id = ${q(id)}`);

/** End of the day: nothing waiting, nothing needing a look, and the phone's list says so. */
async function nothingLeftOnThePhone(driver: Page, ids: string[]) {
  const box = await outbox(driver);
  for (const id of ids) {
    const rec = box.find((r) => r.id === id);
    expect(['sent', 'review', undefined], `item ${id} left as ${rec?.state}`).toContain(rec?.state);
  }
  expect(box.filter((r) => r.state === 'waiting' || r.state === 'needs_look').map((r) => `${r.item.type} ${r.state}`)).toEqual([]);
  const list = await openItemsOnThisPhone(driver);
  await expect(list.getByText(/Waiting to send/)).toHaveCount(0);
  await expect(list.getByText(/Needs a look/)).toHaveCount(0);
  await expect(list.getByRole('button', { name: 'Send now' })).toHaveCount(0);
  await driver.keyboard.press('Escape');
}

test.describe('P1.7 a week of journeys', () => {
  test.afterEach(async ({ context }) => {
    carBackInCustody();
    await context.setGeolocation(PLACE_A);
  });

  test('Monday — opens with no signal: hand-over, trip (app closed mid-trip), toll, fuel; signal back with every first reply lost → each once', async ({ driver, net }, info) => {
    // Overnight the fleet asked for a hand-over; the phone saw it before the signal went.
    handOverCar();
    await driver.reload();
    await expect(driver.getByRole('dialog', { name: 'Vehicle hand-over' })).toBeVisible({ timeout: 30_000 });

    // Morning: the app is opened again in a dead spot.
    await net.off(driver);
    await driver.reload();
    await expectOffline(driver);
    await doHandover(driver, 'all');
    const handover = await newest(driver, 'SUBMIT_HANDOVER');
    await driver.keyboard.press('Escape').catch(() => undefined);
    await driver.reload();

    // First job: a Start Trip ride; Android closes the app halfway.
    await startTrip(driver);
    const tripId = (await tripIdOnPhone(driver))!;
    expect(tripId).toBeTruthy();
    await driver.waitForTimeout(1500);
    await driver.reload();
    await expect(driver.getByText('Trip in progress').first()).toBeVisible();
    expect(await tripIdOnPhone(driver)).toBe(tripId);
    await finishTrip(driver, '1800');
    await expect(driver.getByText('Saved on this phone').first()).toBeVisible();

    // A toll on the way back, then fuel at the pump — still no signal.
    await logToll(driver, '150');
    const toll = await newest(driver, 'SUBMIT_CASH_TOLL');
    expect(toll.item.dependsOn).toBe(`local:trip:${tripId}`);
    await logFuel(driver, 'Cash');
    const fuel = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    await shot(driver, 'monday: 4 things saved with no signal', info);
    const waiting = (await outbox(driver)).filter((r) => r.state === 'waiting').map((r) => r.id);
    for (const id of [handover.id, tripId, toll.id, fuel.id]) expect(waiting).toContain(id);

    // Signal comes back in a bad patch: the server saves each one, the phone never hears back.
    for (const p of [HANDOVER_SAVE, TRIP_SAVE, TOLL_SAVE, CASH_FUEL_SAVE]) net.loseReplies('POST', p, 1);
    await net.on(driver);
    for (const id of [handover.id, tripId, toll.id, fuel.id]) await waitForState(driver, id, ['sent', 'review'], 180_000);

    for (const p of [HANDOVER_SAVE, TRIP_SAVE, TOLL_SAVE, CASH_FUEL_SAVE]) expect(net.lost(p).length, `${p} reply lost once`).toBe(1);
    expect(count(`select 1 from fleet.checkins where id = ${q(handover.id)}`)).toBe(1);
    expect(count(`select 1 from fleet.driver_kit_checks where handover_id = ${q(handover.id)}`)).toBe(1);
    expect(tripRows(tripId)).toBe(1);
    expect(count(`select 1 from fleet.trip_facts where trip_id = ${q(tripId)}`)).toBe(1);
    expect(one(`select vehicle_id from fleet.trips where id = ${q(tripId)}`)).toBe(TC.ownCar);
    expect(tollRows(toll.id)).toBe(1);
    expect(one(`select vehicle_id from toll.charges where source_ref = ${q('submission:' + toll.id)}`)).toBe(TC.ownCar);
    expect(fuelRows(fuel.id)).toBe(1);
    // Trip went before the toll that hangs off it.
    const tripAt = net.log.find((l) => l.method === 'POST' && TRIP_SAVE.test(l.path))!.at;
    const tollAt = net.log.find((l) => l.method === 'POST' && TOLL_SAVE.test(l.path))!.at;
    expect(tripAt).toBeLessThan(tollAt);
    await nothingLeftOnThePhone(driver, [handover.id, tripId, toll.id, fuel.id]);
    await shot(driver, 'monday: all sent', info);
  });

  test('Tuesday — weak signal all day: Slow label, saves never spin, sends that hang stay waiting; good signal → each once', async ({ driver, net }, info) => {
    net.setReadDelay(3_200);
    await driver.getByRole('button', { name: 'Earnings' }).first().click();
    await expect(driver.getByText(/Slow signal/).first()).toBeVisible({ timeout: 30_000 });

    // Sends get nowhere (weak signal), but the app must not sit on a spinner.
    net.hangRequests('POST', CASH_FUEL_SAVE, 15_000);
    net.hangRequests('POST', TOLL_SAVE, 15_000);
    const t0 = Date.now();
    await logFuel(driver, 'Cash');
    expect(Date.now() - t0, 'fuel saves on the phone without waiting on the signal').toBeLessThan(30_000);
    const fuel = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    await logToll(driver, '230');
    const toll = await newest(driver, 'SUBMIT_CASH_TOLL');
    await shot(driver, 'tuesday: saved on slow signal', info);

    // An hour of weak signal: tries go out and hang; nothing is lost or doubled.
    await driver.waitForTimeout(20_000);
    for (const id of [fuel.id, toll.id]) expect(['waiting', 'sent', 'review']).toContain((await outbox(driver)).find((r) => r.id === id)?.state);
    expect(fuelRows(fuel.id)).toBe(0);
    expect(tollRows(toll.id)).toBe(0);

    // Good signal at last.
    net.clearTrouble();
    await net.on(driver);
    await waitForState(driver, fuel.id, ['sent', 'review'], 180_000);
    await waitForState(driver, toll.id, ['sent', 'review'], 180_000);
    expect(fuelRows(fuel.id)).toBe(1);
    expect(tollRows(toll.id)).toBe(1);
    await expect(driver.getByText(/Slow signal/)).toHaveCount(0, { timeout: 40_000 });
    await nothingLeftOnThePhone(driver, [fuel.id, toll.id]);
  });

  test('Wednesday — back online somewhere else: fuel place and trip end stay where they were captured', async ({ driver, net, context }, info) => {
    await context.setGeolocation(PLACE_A);
    await net.off(driver);
    await expectOffline(driver);
    await startTrip(driver);
    const tripId = (await tripIdOnPhone(driver))!;
    await driver.waitForTimeout(2000);
    await finishTrip(driver, '900');
    await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
    await logFuel(driver, 'Cash');
    const fuel = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    const savedLat = JSON.stringify(fuel.item.payload).match(/"locationMetadata":\{[^}]*"lat":(-?[\d.]+)/)?.[1];
    expect(Number(savedLat), 'fill saved with the pump place').toBeCloseTo(PLACE_A.latitude, 3);

    // He drives to Portmore, then the signal comes back.
    await context.setGeolocation(PLACE_B);
    await driver.waitForTimeout(3000);
    await net.on(driver);
    await waitForState(driver, tripId, ['sent', 'review'], 180_000);
    await waitForState(driver, fuel.id, ['sent', 'review'], 180_000);

    const fuelLat = Number(one(`select jsonb_path_query_first(payload_json, 'strict $.**.locationMetadata.lat') from fleet.transactions where id = ${q(fuel.id)}`));
    expect(fuelLat).toBeCloseTo(PLACE_A.latitude, 3);
    const endLat = Number(one(`select payload_json->>'endLat' from fleet.trips where id = ${q(tripId)}`));
    expect(endLat).toBeCloseTo(PLACE_A.latitude, 3);
    expect(tripRows(tripId)).toBe(1);
    expect(fuelRows(fuel.id)).toBe(1);
    await nothingLeftOnThePhone(driver, [tripId, fuel.id]);
    await shot(driver, 'wednesday: sent from somewhere else', info);
  });

  test('Thursday — shop day with no signal: car problem with photo, 2-page service paper (app closed mid-scan); signal back + lost replies → one of each', async ({ driver, net }, info) => {
    await openCarKit(driver);
    await net.off(driver);
    await expectOffline(driver);
    await serviceTab(driver);
    await button(driver, 'Report a car problem').click();
    const sheet = driver.getByTestId('report-sheet');
    await sheet.getByRole('button', { name: 'Brakes' }).click();
    await sheet.locator('input[type=file]').setInputFiles(await photo(driver, 'brakes'));
    await driver.getByTestId('report-send').click();
    await expect(driver.getByTestId('report-sent')).toContainText('Saved on this phone');
    const report = await newest(driver, 'SUBMIT_SERVICE_REPORT');

    // At the shop: start the papers, the app is closed after the first page.
    await driver.reload();
    await openScanPapers(driver);
    await scanPaperPages(driver, { pages: 1, mileage: false, paid: 'fleet' });
    await driver.waitForTimeout(1500);
    await driver.reload();
    await openScanPapers(driver);
    await expect(driver.getByTestId('paper-page-tile')).toHaveCount(1);
    await scanPaperPages(driver, { pages: 1, mileage: true, answerWhoPaid: false });
    await driver.getByTestId('paper-send').click();
    await expect(driver.getByRole('heading', { name: 'Saved on this phone' })).toBeVisible();
    const paper = await newest(driver, 'SUBMIT_SERVICE_PAPER');
    await shot(driver, 'thursday: report + paper saved', info);

    net.loseReplies('POST', REPORT_SAVE, 1);
    net.loseReplies('POST', PAPER_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, report.id, ['sent', 'review'], 180_000);
    await waitForState(driver, paper.id, ['sent', 'review'], 180_000);
    expect(count(`select 1 from public.maintenance_records where id = ${q(report.id)}`)).toBe(1);
    expect(count(`select 1 from public.maintenance_work_orders where maintenance_record_id = ${q(report.id)}`)).toBe(1);
    expect(count(`select 1 from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe(1);
    expect(
      count(`select 1 from fleet.service_paper_pages pg join fleet.service_papers sp on sp.id = pg.paper_id where sp.capture_id = ${q(paper.id)} and pg.kind = 'page'`),
    ).toBe(2);
    await nothingLeftOnThePhone(driver, [report.id, paper.id]);
  });

  test('Friday — a long day in a dead zone: 5 things saved across 4 app closes, sent in one go, in order, each once', async ({ driver, net }, info) => {
    await net.off(driver);
    await expectOffline(driver);
    const ids: Array<{ id: string; kind: 'fuel' | 'toll' | 'trip' }> = [];

    await logFuel(driver, 'Cash');
    ids.push({ id: (await newest(driver, 'SUBMIT_FUEL_EXPENSE')).id, kind: 'fuel' });
    await driver.reload();
    await expectOffline(driver);

    await startTrip(driver);
    const tripId = (await tripIdOnPhone(driver))!;
    await driver.reload();
    await finishTrip(driver, '2200');
    await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
    ids.push({ id: tripId, kind: 'trip' });

    await logToll(driver, '130');
    ids.push({ id: (await newest(driver, 'SUBMIT_CASH_TOLL')).id, kind: 'toll' });
    await driver.reload();

    await logToll(driver, '370');
    ids.push({ id: (await newest(driver, 'SUBMIT_CASH_TOLL')).id, kind: 'toll' });
    await driver.reload();

    await logFuel(driver, 'Cash');
    ids.push({ id: (await newest(driver, 'SUBMIT_FUEL_EXPENSE')).id, kind: 'fuel' });

    const box = await outbox(driver);
    for (const { id } of ids) expect(box.find((r) => r.id === id)?.state, `item ${id} kept through the app closes`).toBe('waiting');
    const list = await openItemsOnThisPhone(driver);
    await expect(list.getByText(/Safe to close the app/).first()).toBeVisible();
    await shot(driver, 'friday: 5 waiting', info);
    await driver.keyboard.press('Escape');

    await net.on(driver);
    for (const { id } of ids) await waitForState(driver, id, ['sent', 'review'], 240_000);
    for (const { id, kind } of ids) {
      const n = kind === 'fuel' ? fuelRows(id) : kind === 'toll' ? tollRows(id) : tripRows(id);
      expect(n, `${kind} ${id} booked once`).toBe(1);
    }
    // Each was sent once (no lost replies today → no second tries).
    expect(net.sent('POST', CASH_FUEL_SAVE).length).toBe(2);
    expect(net.sent('POST', TOLL_SAVE).length).toBe(2);
    expect(net.sent('POST', TRIP_SAVE).length).toBe(1);
    await nothingLeftOnThePhone(driver, ids.map((x) => x.id));
  });
});

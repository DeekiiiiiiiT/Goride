/**
 * Roam trips record the whole drive (the phone's own recorder), and a hole is never saved as real km.
 * The recorder and GPS are played by support/tripPhone; the screens, outbox, server and database are real.
 * That Android itself keeps recording with the screen locked can only be proven on a phone.
 */
import type { Page } from '@playwright/test';
import { DRIVER_URL, FLEET_URL } from './support/accounts';
import { count, one, q } from './support/db';
import { expect, test } from './support/fixtures';
import { finishTrip, startTrip } from './support/flows';
import { button, menu, outbox, shot, waitForState } from './support/phone';
import { drive, tripPhone, type TripPhone } from './support/tripPhone';

/** Its own fare for every trip and run: the server keeps one of two look-alike trips (trip_save_dedupe). */
const newFare = () => String(1000 + Math.floor(Math.random() * 8000));
const ROAD = '**/trips/road-km';
const NOTICE = 'Record your trip route';

const notice = (page: Page) => page.getByRole('dialog', { name: NOTICE });
const inProgress = (page: Page) => page.getByText('Trip in progress').first();
const complete = (page: Page) => page.getByRole('button', { name: 'Complete trip', exact: true }).click();
const fareSheet = (page: Page) => page.getByRole('dialog', { name: 'Enter fare received' });

async function openApp(page: Page): Promise<TripPhone> {
  const phone = await tripPhone(page);
  await page.goto(DRIVER_URL);
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  return phone;
}

/** To the notice: Home → Start a manual trip → Start trip. */
async function tapStart(page: Page) {
  await page.getByRole('button', { name: 'Home' }).last().click();
  await page.getByRole('button', { name: 'Start a manual trip' }).click();
  await page.getByRole('button', { name: 'Start trip', exact: true }).click();
}

async function startRecorded(page: Page, phone: TripPhone): Promise<string> {
  await tapStart(page);
  await notice(page).getByRole('button', { name: 'Agree' }).click();
  await expect(inProgress(page)).toBeVisible();
  await expect.poll(async () => (await phone.state()).trip).toBeTruthy();
  return (await phone.state()).trip!;
}

/** What the server saved for this trip. */
const saved = (id: string) => JSON.parse(one(`select payload_json::text from fleet.trips where id = ${q(id)}`) ?? 'null') as Record<string, any>;
const savedKm = (id: string) => Number(saved(id)?.distance);

/** The waiting list looks once a minute, and at once when the app comes to the front: the check does the second. */
async function sent(page: Page, id: string) {
  await page.waitForTimeout(500);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitForState(page, id, ['sent']);
}

async function answerRoad(page: Page, km: (number | null)[] | 'fail' | 'dead') {
  const asked: any[] = [];
  await page.route(ROAD, async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    asked.push(r.request().postDataJSON());
    if (km === 'dead') return r.abort();
    const headers = { 'access-control-allow-origin': r.request().headers().origin ?? '*', 'access-control-allow-credentials': 'true' };
    await (km === 'fail' ? r.fulfill({ status: 500, headers, json: { error: 'x' } }) : r.fulfill({ headers, json: { km } }));
  });
  return asked;
}

test('notice: shown before the first trip only; Not now and Escape start nothing', async ({ page, net }, info) => {
  void net;
  const phone = await openApp(page);
  await tapStart(page);
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toContainText('even when the app is closed or not in use');
  await expect(notice(page).getByRole('button', { name: 'Agree' })).toBeFocused();
  await shot(page, 'recording notice', info);
  const box = (await notice(page).boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(853);
  for (const name of ['Agree', 'Not now']) {
    expect((await notice(page).getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }

  await notice(page).getByRole('button', { name: 'Not now' }).click();
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Start trip', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start trip', exact: true })).toBeVisible();
  expect(await phone.calls('start')).toHaveLength(0);

  await page.getByRole('button', { name: 'Start trip', exact: true }).click();
  await notice(page).getByRole('button', { name: 'Agree' }).click();
  await expect(page.getByText('Recording route')).toBeVisible();
  await shot(page, 'trip recording', info);
  await page.getByRole('button', { name: 'Cancel trip', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, cancel trip' }).click();
  await startTrip(page);
  await expect(notice(page)).toHaveCount(0);
});

test('40 minutes locked, app closed and opened again: same trip, whole route, real km', async ({ page, net }, info) => {
  void net;
  const phone = await openApp(page);
  const asked = await answerRoad(page, [1]);
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(40, drive(40));
  await expect(inProgress(page)).toBeVisible();
  await expect(page.getByText('Recording route')).toBeVisible();
  expect((await phone.state()).trip).toBe(id);
  await complete(page);
  await expect(fareSheet(page)).toContainText('24.0 km');
  await expect(fareSheet(page)).not.toContainText('About');
  await shot(page, 'fare with km', info);
  await page.locator('#trip-fare-amount').fill(newFare());
  await page.getByRole('button', { name: 'Save trip' }).click();
  await sent(page, id);
  const trip = saved(id);
  expect(savedKm(id)).toBeCloseTo(24, 0);
  expect(trip.distanceEstimated).toBe(false);
  expect(trip.distanceInfo.gapCount).toBe(0);
  const times = trip.route.map((p: any) => p.timestamp);
  expect(Math.max(...times.slice(1).map((t: number, i: number) => t - times[i]))).toBeLessThan(60_000);
  expect(asked).toHaveLength(0);
  // Recording has stopped and its file is gone.
  expect((await phone.state()).recording).toBe(false);
  expect((await phone.state()).points).toHaveLength(0);
});

test('a 10 minute hole: "About", the road km fill it, marked for Fleet', async ({ page, net, fleetDesktop }, info) => {
  void net;
  const phone = await openApp(page);
  const fare = newFare();
  const asked = await answerRoad(page, [7]);
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(40, drive(40, { hole: [15, 25] }));
  await expect(inProgress(page)).toBeVisible();
  await complete(page);
  // 18 km seen + 6 km straight × 1.3
  await expect(fareSheet(page)).toContainText('About 25.8 km');
  await shot(page, 'fare with estimated km', info);
  await page.locator('#trip-fare-amount').fill(fare);
  await page.getByRole('button', { name: 'Save trip' }).click();
  await sent(page, id);
  expect(asked).toHaveLength(1);
  expect(asked[0].legs).toHaveLength(1);
  expect(savedKm(id)).toBeCloseTo(25, 0);
  const trip = saved(id);
  expect(trip.distanceEstimated).toBe(true);
  expect(trip.distanceInfo).toMatchObject({ gapCount: 1, gapMethod: 'road', gapKm: 7 });
  expect(trip.roadGaps).toBeUndefined();

  await fleetDesktop.goto(`${FLEET_URL}/trip-analytics`);
  const listed = fleetDesktop.locator('tbody tr.cursor-pointer');
  const mine = listed.filter({ hasText: Number(fare).toLocaleString('en-US') }).first();
  await expect(listed.first()).toBeVisible();
  // Trips of earlier runs can push it to a later page.
  for (let i = 0; i < 10 && !(await mine.waitFor({ timeout: 3_000 }).then(() => true, () => false)); i++) {
    await fleetDesktop.getByRole('button', { name: 'Next', exact: true }).filter({ visible: true }).first().click();
  }
  await mine.click();
  const details = fleetDesktop.getByRole('dialog');
  await expect(details.getByText('25.0 km')).toBeVisible();
  await expect(details.getByText('Estimated', { exact: true })).toBeVisible();
  await shot(fleetDesktop, 'fleet trip details', info);

  // The Trip Ledger says it too, and drops the mark only when the fleet types the km.
  await fleetDesktop.goto(`${FLEET_URL}/ledgers?ledgerTab=trips`);
  const row = fleetDesktop.locator('tbody tr').filter({ hasText: Number(fare).toLocaleString('en-US') }).first();
  await expect(row).toContainText('About 25 km');
  await row.click();
  await expect(fleetDesktop.getByText('About 25', { exact: true })).toBeVisible();
  await shot(fleetDesktop, 'fleet ledger panel', info);
  await fleetDesktop.getByRole('button', { name: 'Edit trip' }).click();
  const form = fleetDesktop.getByRole('dialog').last();
  await form.locator('div:has(> label:text("Distance (km)")) input').fill('22');
  await form.getByRole('combobox').first().click();
  await fleetDesktop.getByRole('option', { name: new RegExp(saved(id).driverName, 'i') }).first().click();
  await form.locator('button[type="submit"]').click();
  await expect.poll(() => savedKm(id)).toBe(22);
  expect(saved(id).distanceEstimated).toBe(false);
  expect(saved(id).distanceInfo).toBeUndefined();
});

test('the road can not be found: the estimate stays and the trip still goes', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await answerRoad(page, 'fail');
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(40, drive(40, { hole: [15, 25] }));
  await expect(inProgress(page)).toBeVisible();
  await finishTrip(page, newFare());
  await sent(page, id);
  expect(savedKm(id)).toBeCloseTo(25.8, 0);
  expect(saved(id).distanceInfo.gapMethod).toBe('straight_line');
  expect(saved(id).distanceEstimated).toBe(true);
});

test('the real server answers the road question (no map key on the test copy: unknown, estimate kept)', async ({ page, net }) => {
  const phone = await openApp(page);
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(40, drive(40, { hole: [15, 25] }));
  await expect(inProgress(page)).toBeVisible();
  await finishTrip(page, newFare());
  await sent(page, id);
  expect(net.log.find((l) => l.method === 'POST' && /trips\/road-km$/.test(l.path))?.status).toBe(200);
  expect(saved(id).distanceEstimated).toBe(true);
  expect(savedKm(id)).toBeCloseTo(25.8, 0);
});

test('the road service is dead, the signal is not: the trip does not hold up the list', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  const asked = await answerRoad(page, 'dead');
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(40, drive(40, { hole: [15, 25] }));
  await expect(inProgress(page)).toBeVisible();
  await finishTrip(page, newFare());
  await expect(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(count(`select 1 from fleet.trips where id = ${q(id)}`)).toBe(1);
  }).toPass({ timeout: 60_000, intervals: [2_000] });
  expect(asked.length).toBe(2);
  expect(savedKm(id)).toBeCloseTo(25.8, 0);
  expect(saved(id).distanceEstimated).toBe(true);
});

test('a trip from before the recorder: the notice comes first, recording after Agree', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  const id = await startRecorded(page, phone);
  await phone.set({ trip: null, points: [], recording: false });
  await page.evaluate(() => localStorage.removeItem('roam:driver:trip-recording-disclosure:v1'));
  await page.reload();
  await expect(notice(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(4_000);
  expect((await phone.state()).recording).toBe(false);
  await notice(page).getByRole('button', { name: 'Agree' }).click();
  await expect(notice(page)).toBeHidden();
  await expect(inProgress(page)).toBeVisible();
  await expect.poll(async () => (await phone.state()).trip).toBe(id);
  expect((await phone.state()).recording).toBe(true);
});

test('while Complete looks for the location, Cancel can not be tapped', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await startRecorded(page, phone);
  await phone.set({ slowMs: 5_000 });
  await complete(page);
  await expect(page.getByRole('button', { name: 'Cancel trip', exact: true })).toBeDisabled();
  await expect(fareSheet(page)).toBeVisible({ timeout: 15_000 });
});

test('finished with no signal: waits, then asks the road and is saved once', async ({ page, net }) => {
  const phone = await openApp(page);
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(40, drive(40, { hole: [15, 25] }));
  await expect(inProgress(page)).toBeVisible();
  await net.off(page);
  await finishTrip(page, newFare());
  await expect(page.getByText('Saved on this phone').first()).toBeVisible();
  const waiting = (await outbox(page)).find((r) => r.id === id)!;
  expect(waiting.item.payload.trip.roadGaps).toHaveLength(1);
  const asked = await answerRoad(page, [7]);
  await net.on(page);
  await sent(page, id);
  expect(asked).toHaveLength(1);
  expect(count(`select 1 from fleet.trips where id = ${q(id)}`)).toBe(1);
  expect(savedKm(id)).toBeCloseTo(25, 0);
});

test('cut off after 16 seconds and no location at the end: no km at all, and marked', async ({ page, net }, info) => {
  void net;
  const phone = await openApp(page);
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(45, drive(45, { until: 0.27 }), null);
  await expect(inProgress(page)).toBeVisible();
  await complete(page);
  await expect(fareSheet(page)).toBeVisible();
  await expect(fareSheet(page)).not.toContainText(/\d km/);
  await shot(page, 'fare without km', info);
  await page.locator('#trip-fare-amount').fill(newFare());
  await page.getByRole('button', { name: 'Save trip' }).click();
  await sent(page, id);
  expect(saved(id).distanceEstimated).toBe(true);
  expect(saved(id).distance).toBeUndefined();
});

test('cut off after 16 seconds but found at the end: the road from there', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await answerRoad(page, [21]);
  const id = await startRecorded(page, phone);
  await phone.cameBackAfter(45, drive(45, { until: 0.27 }), { lat: 18.15, lon: -76.8 });
  await expect(inProgress(page)).toBeVisible();
  await finishTrip(page, newFare());
  await sent(page, id);
  expect(savedKm(id)).toBeGreaterThan(20);
  expect(saved(id).distanceEstimated).toBe(true);
});

test('location turned off during the trip: a button to turn it on, and recording goes on', async ({ page, net }, info) => {
  void net;
  const phone = await openApp(page);
  await startRecorded(page, phone);
  await expect(page.getByText('Recording route')).toBeVisible();
  await phone.set({ locationOn: false });
  const turnOn = button(page, 'Turn on location');
  await expect(turnOn).toBeVisible();
  expect((await turnOn.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await shot(page, 'location off', info);
  await turnOn.click();
  await expect.poll(async () => (await phone.phone.calls('NativeSettings', 'open')).at(-1)?.options.optionAndroid).toBe('location');
  await phone.set({ locationOn: true });
  await expect(page.getByText('Recording route')).toBeVisible();
});

test('location permission refused: the trip still runs and says so', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await phone.set({ allowed: false });
  await tapStart(page);
  await notice(page).getByRole('button', { name: 'Agree' }).click();
  await expect(inProgress(page)).toBeVisible();
  await expect(button(page, 'Turn on location')).toBeVisible();
  await button(page, 'Turn on location').click();
  await expect.poll(async () => (await phone.phone.calls('NativeSettings', 'open')).at(-1)?.options.optionAndroid).toBe('application_details');
  await phone.set({ allowed: true });
  await expect(page.getByText('Recording route')).toBeVisible({ timeout: 40_000 });
});

test('the phone stopped the recorder: the open app starts it again, same trip', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  const id = await startRecorded(page, phone);
  await page.waitForTimeout(16_000);
  await phone.set({ recording: false });
  await expect.poll(async () => (await phone.state()).recording, { timeout: 40_000 }).toBe(true);
  expect((await phone.state()).trip).toBe(id);
});

test('Cancel: Keep trip goes on recording, Yes deletes the route', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await startRecorded(page, phone);
  await page.getByRole('button', { name: 'Cancel trip', exact: true }).click();
  expect((await phone.state()).recording).toBe(true);
  await page.getByRole('button', { name: /keep/i }).last().click();
  await expect(inProgress(page)).toBeVisible();
  expect((await phone.state()).recording).toBe(true);
  await page.getByRole('button', { name: 'Cancel trip', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, cancel trip' }).click();
  await expect.poll(async () => (await phone.state()).recording).toBe(false);
  expect((await phone.state()).points).toHaveLength(0);
});

test('a recording left behind with no trip running is stopped when the app opens', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await phone.set({ trip: 'left-behind', recording: true, points: drive(5) });
  await page.reload();
  await expect.poll(async () => (await phone.state()).recording, { timeout: 40_000 }).toBe(false);
});

// Last: it ends the shared sign-in.
test('signing out deletes the recorded route', async ({ page, net }) => {
  void net;
  const phone = await openApp(page);
  await phone.set({ trip: 'someone', recording: true, points: drive(5) });
  await menu(page, 'Sign out');
  const sure = page.getByRole('button', { name: /sign out/i }).filter({ visible: true });
  await page.waitForTimeout(1_500);
  if (await sure.count()) await sure.last().click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect((await phone.calls('discard')).length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__trip().points.length)).toBe(0);
});

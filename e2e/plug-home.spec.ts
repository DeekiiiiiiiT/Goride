import { expect, test } from '@playwright/test';
import { standIn } from './plug-stand-in';

const TYPES = [['Taxi stand', 'taxi_stand'], ['Food', 'restaurant'], ['Restroom', 'public_restroom'], ['ATM', 'atm'], ['Pharmacy', 'pharmacy'], ['Shop', 'shop'], ['Gas station', 'gas_station'], ['Mechanic', 'mechanic_garage'], ['Parking', 'parking'], ['Hospital', 'hospital'], ['Police', 'police_station'], ['Something else', 'other_place']] as const;

test.beforeEach(async ({ page }) => {
  await standIn(page, { persist: true });
});

test('Nearby opens on what people on foot need, then on what drivers need', async ({ page }) => {
  await page.goto('/#/nearby');
  const rows = page.locator('[data-live-row=place]');
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: 'Driving' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('J$210.00');
  await page.getByRole('button', { name: 'Mechanic' }).click();
  await expect(page.getByText('Know a good one?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a place' }).last()).toBeVisible();
});

test('each kind of place is sent with its details', async ({ page }) => {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/explorer/pins', async (route) => {
    if (route.request().method() !== 'POST') { await route.fallback(); return; }
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ json: { placeId: 'pin-1', status: 'pending', photo: false } });
  });
  for (const [label, type] of TYPES) {
    await page.goto('/#/add');
    await page.getByRole('radio', { name: label, exact: true }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Move the map to place the pin')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill(`Test ${label}`);
    await page.getByRole('button', { name: 'All day' }).click();
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Thank you')).toBeVisible();
    const sent = bodies.at(-1)!;
    expect([sent.placeType, sent.name, sent.accuracyM, (sent.opening as Record<string, string[]>).sun]).toEqual([type, `Test ${label}`, 12, ['00:00', '24:00']]);
  }
  expect(new Set(bodies.map((x) => x.key)).size).toBe(TYPES.length);
});

test('signed-in sections answer with the person own data or an empty state', async ({ page }) => {
  const hits: string[] = [];
  await page.route('**/functions/v1/explorer/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/.*\/explorer/, '') || '/';
    hits.push(`${route.request().method()} ${path}`);
    await route.fallback();
  });
  await page.goto('/#/garage');
  await expect(page.getByText(/No cars yet|Add a car|Your garage|Garage/i).first()).toBeVisible();
  await page.goto('/#/parts');
  await expect(page.locator('[data-plug-screen]').first()).toBeVisible();
  await page.goto('/#/contributions');
  await expect(page.getByText(/No places yet|Pending|Approved|Waiting/i).first()).toBeVisible();
  expect(hits.some((hit) => hit.includes('/garage') || hit.includes('/contributions') || hit.includes('/flags'))).toBe(true);
});

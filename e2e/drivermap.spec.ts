import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInAs } from './dominionTestcopySignIn';
import { DRIVER_URL } from './driver-offline/support/accounts';
import { startTrip } from './driver-offline/support/flows';
import { menu } from './driver-offline/support/phone';
import { TESTCOPY_API, TESTCOPY_PORTS } from './testcopySlot';

/**
 * Roam Driver's maps on our own map background (docs/plans/plug-own-map.md §10). Needs the map files: node scripts/street-map-refresh.mjs
 *   $env:TESTCOPY_SLOT = "c"; node node_modules/@playwright/test/cli.js test -c playwright.drivermap.config.ts
 * The ride, the past trip and the drivers on the staff map are made up here; the screens are real.
 */
const LAND = { light: '#ffffff', dark: '#475878' } as const;
const MAPS = '**/roam-public/maps/**';
const JSON_HEADERS = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
/** The live site's own list of allowed addresses. The test copy's two addresses stand in for the live ones. */
const liveRules = (JSON.parse(readFileSync('apps/driver/vercel.json', 'utf8')).headers as { headers: { key: string; value: string }[] }[])
  .flatMap((h) => h.headers)
  .find((h) => h.key === 'Content-Security-Policy')!.value;

const watched: { asked: string[]; refused: string[] }[] = [];
async function watch(page: Page) {
  const seen = { asked: [] as string[], refused: [] as string[] };
  watched.push(seen);
  page.on('request', (r) => seen.asked.push(r.url()));
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text()) && !/mixkit/.test(m.text())) seen.refused.push(m.text()); }); // mixkit = the new-ride sound, nothing to do with maps
  await page.route((u) => u.origin === new URL(DRIVER_URL).origin, async (r) => {
    if (r.request().resourceType() !== 'document') return r.fallback();
    const files = `http://127.0.0.1:${TESTCOPY_PORTS.dominion + 9}`;
    const rules = liveRules
      .replace('https://media.roamfleet.co', files)
      .replace(/https:\/\/\*\.supabase\.co/g, TESTCOPY_API)
      .replace('wss://*.supabase.co', TESTCOPY_API.replace('http', 'ws'));
    const a = await r.fetch();
    await r.fulfill({ response: a, headers: { ...a.headers(), 'content-security-policy': rules } });
  });
}
test.beforeEach(async ({ page }) => { watched.length = 0; await watch(page); });
test.afterEach(() => {
  for (const w of watched) {
    expect(w.asked.filter((u) => /tile\.openstreetmap|cartocdn|unpkg|cdnjs|mapbox/.test(u))).toEqual([]);
    expect(w.refused).toEqual([]);
  }
});

const drawn = (map: Locator) => map.evaluate((el) => {
  const seen = new Set<string>();
  let blank = 0, all = 0;
  for (const c of el.querySelectorAll<HTMLCanvasElement>('canvas.leaflet-tile')) {
    all += 1;
    if (!c.width) { blank += 1; continue; }
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let any = false;
    for (let i = 0; i < d.length; i += 4 * 37) if (d[i + 3] === 255) { any = true; seen.add(`#${[d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`); }
    if (!any) blank += 1;
  }
  return { all, blank, colours: [...seen] };
});
const whole = (map: Locator, colour: string) =>
  expect.poll(async () => { const d = await drawn(map); return d.all > 0 && d.blank === 0 && d.colours.includes(colour); }, { timeout: 20_000 }).toBe(true);
const words = (map: Locator) => map.locator('.leaflet-control-attribution');
async function credited(map: Locator) {
  await map.scrollIntoViewIfNeeded();
  await expect(words(map)).toBeVisible();
  await expect(words(map)).toHaveText('© OpenStreetMap');
}
/** The pins come from inside the app and really have a picture. */
const pins = async (map: Locator, n: number) => {
  await expect(map.locator('img.leaflet-marker-icon')).toHaveCount(n);
  await expect.poll(() => map.locator('img.leaflet-marker-icon').evaluateAll((l) => l.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
};
const laidOut = async (map: Locator) => expect(await map.locator('.leaflet-map-pane').evaluate((e) => getComputedStyle(e).position)).toBe('absolute');
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/drivermap-look/${name}.png` });
const look = (page: Page, t: 'light' | 'dark') => page.addInitScript((v) => localStorage.setItem('roam-driver-theme', v), t);
const home = async (page: Page) => { await page.goto(DRIVER_URL); await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 }); };

const RIDE = {
  id: 'eeeeeeee-0000-4000-8000-000000000001', rider_user_id: 'eeeeeeee-0000-4000-8000-0000000000aa', status: 'on_trip',
  pickup_lat: 18.4712, pickup_lng: -77.9188, pickup_address: 'Sam Sharpe Square', dropoff_lat: 18.479, dropoff_lng: -77.906, dropoff_address: 'Sunset Boulevard',
  vehicle_option: 'standard', fare_estimate_minor: 145000, fare_final_minor: null as number | null, surge_multiplier: 1, currency: 'JMD', distance_estimate_km: 2.2,
  eta_pickup_seconds_estimate: 0, assigned_driver_user_id: null, cancel_reason: null, cancelled_by: null, driver_offer_timeout_seconds: 30, matching_wave: 1,
  payment_method: 'cash', trip_started_at: new Date(Date.now() - 600_000).toISOString(), pin_verification_pending: false, pin_verified_at: new Date().toISOString(), last_driver_lat: 18.468, last_driver_lng: -77.925,
};
async function ride(page: Page, status: string, name: string) {
  await page.route(/\/v1\/(drivers\/me\/active-ride|requests\/eeeeeeee-[^/?]+)(\/[^?]*)?(\?.*)?$/, (r) =>
    r.request().method() === 'OPTIONS' ? r.fallback() : r.request().method() === 'GET' ? r.fulfill({ headers: JSON_HEADERS, json: { ride: { ...RIDE, status } } }) : r.fulfill({ status: 409, headers: JSON_HEADERS, json: { error: 'test' } }));
  await page.goto(DRIVER_URL);
  const map = page.getByRole('region', { name }).or(page.getByRole('dialog', { name })).locator('.leaflet-container');
  await expect(map).toBeVisible({ timeout: 60_000 });
  return map;
}

const STAGES = [['driver_en_route_pickup', 'En route to pickup', 'en-route', 2], ['driver_arrived_pickup', 'Arrived at pickup', 'arrived', 2], ['on_trip', 'On trip', 'on-trip', 2]] as const;
for (const t of ['dark', 'light'] as const) for (const [status, name, file, n] of STAGES)
  test(`${name}, ${t}: streets, line, pins, credited`, async ({ page }) => {
    await look(page, t);
    const map = await ride(page, status, name);
    await credited(map); await whole(map, LAND[t]); await laidOut(map); await pins(map, n);
    await expect(map.locator('path.leaflet-interactive')).toHaveCount(1);
    if (file === 'en-route') {
      const gps = (await page.getByText(/^GPS/).first().boundingBox())!, zoom = (await map.locator('.leaflet-control-zoom').boundingBox())!;
      expect(gps.x).toBeGreaterThan(zoom.x + zoom.width);
    }
    await shot(page, `${file}-${t}`);
  });

test('on a trip: zooms in, dark to light at once, and the credit fades', async ({ page }) => {
  await look(page, 'dark');
  const map = await ride(page, 'on_trip', 'On trip');
  await whole(map, LAND.dark);
  await map.getByRole('button', { name: 'Zoom in' }).click(); await page.waitForTimeout(500); await whole(map, LAND.dark);
  await page.evaluate(() => document.documentElement.classList.remove('dark')); await whole(map, LAND.light);
  await expect(words(map)).toBeHidden({ timeout: 8_000 });
});
test('no signal for the map: line and pins stay, nobody else asked, then it draws itself', async ({ page }) => {
  await look(page, 'dark'); await page.route(MAPS, (r) => r.abort());
  const map = await ride(page, 'on_trip', 'On trip');
  await pins(map, 2); await expect(map.locator('path.leaflet-interactive')).toHaveCount(1);
  expect((await drawn(map)).colours).toEqual([]); await shot(page, 'plain');
  // At night an undrawn map is dark too, not a bright slab.
  const [r, g, b] = (await map.evaluate((e) => getComputedStyle(e).backgroundColor)).match(/\d+/g)!.map(Number); expect(r + g + b).toBeLessThan(250);
  await page.unroute(MAPS); await whole(map, LAND.dark);
});
for (const t of ['dark', 'light'] as const)
  test(`the trip recorder, ${t}: where the driver is, on the streets`, async ({ page }) => {
    await look(page, t); await home(page); await startTrip(page);
    const map = page.getByRole('img', { name: 'Live route map' }).locator('.leaflet-container');
    await credited(map); await whole(map, LAND[t]); await laidOut(map); await expect(map.locator('img.leaflet-marker-icon').first()).toBeVisible();
    await shot(page, `recorder-${t}`);
    await page.getByRole('button', { name: 'Cancel trip', exact: true }).click(); await page.getByRole('button', { name: 'Yes, cancel trip' }).click();
    await expect(map).toHaveCount(0);
  });
for (const t of ['dark', 'light'] as const)
  test(`a past trip, ${t}: both ends on the streets, closes and opens again`, async ({ page }) => {
    const done = new Date(Date.now() - 3 * 3600_000).toISOString();
    await page.route(/\/v1\/drivers\/me\/trips(\?.*)?$/, (r) => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ headers: JSON_HEADERS, json: { trips: [{ ...RIDE, status: 'completed', fare_final_minor: 145000, created_at: done, completed_at: done }], total: 1, page: 1, limit: 100 } }));
    await look(page, t); await home(page); await page.getByRole('button', { name: 'Trips', exact: true }).last().click();
    const card = page.getByRole('button', { name: /Sunset Boulevard/ }).first();
    const map = page.getByRole('img', { name: /^Route map:/ }).locator('.leaflet-container');
    await card.click(); await credited(map); await whole(map, LAND[t]); await laidOut(map); await pins(map, 2); await shot(page, `past-${t}`);
    await page.keyboard.press('Escape'); await expect(map).toHaveCount(0); await card.click(); await whole(map, LAND[t]);
  });
for (const t of ['dark', 'light'] as const)
  test(`Map data in Settings, ${t}: a real button to the licence`, async ({ page, context }) => {
    await context.route(/openstreetmap\.org/, (r) => r.fulfill({ body: 'licence' }));
    await look(page, t); await home(page); await menu(page, 'Settings');
    const link = page.getByRole('link', { name: /OpenStreetMap/ }); await expect(link).toBeVisible();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(48); await shot(page, `map-data-${t}`);
    const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]); expect(tab.url()).toContain('openstreetmap.org/copyright');
  });
test('staff: where drivers are, dots on the streets, one picked', async ({ browser }) => {
  const state = 'test-results/.drivermap-admin.json'; await signInAs('dominionOwner', `${DRIVER_URL}/admin`, state);
  const ctx = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage(); await watch(page);
  const row = (n: number, live_status: string) => ({ driver_id: `d${n}`, lat: 18.47 + n / 200, lng: -77.92 + n / 200, is_available: true, last_seen: new Date().toISOString(), live_status, display_name: `Test Driver ${n}` });
  await page.route(/\/admin\/presence\?/, (r) => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ headers: JSON_HEADERS, json: { drivers: [row(1, 'online'), row(2, 'on_trip'), row(3, 'offline')], total: 3 } }));
  await page.goto(`${DRIVER_URL}/admin/presence`); const map = page.locator('.leaflet-container');
  await credited(map); await expect.poll(async () => { const d = await drawn(map); return d.all > 0 && d.blank === 0 && d.colours.length > 2; }).toBe(true);
  await laidOut(map); await expect(map.locator('.leaflet-marker-icon, path.leaflet-interactive')).toHaveCount(3); await shot(page, 'staff'); await ctx.close();
});

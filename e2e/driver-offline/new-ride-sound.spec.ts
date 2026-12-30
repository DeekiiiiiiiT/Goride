/**
 * The new-ride sound plays on roamdriver.co: it comes from inside the app, with the live site's own list
 * of allowed addresses (apps/driver/vercel.json) on the page. The test driver isn't on the rides pilot and
 * the test copy has no ride feed, so the pilot switch and the ride requests are made up here.
 *   $env:TESTCOPY_SLOT = "b"; node node_modules/@playwright/test/cli.js test -c playwright.driver-offline.config.ts new-ride-sound
 * With only Roam Driver up on the slot, sign in first, then add --no-deps --output=test-results/new-ride-sound
 * (the usual output folder is emptied at the start, and the saved sign-in is in it):
 *   node node_modules/@playwright/test/cli.js test -c playwright.drivermap.config.ts --project=setup
 */
import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import { TESTCOPY_API } from '../testcopySlot';
import { DRIVER_URL } from './support/accounts';
import { expect, test } from './support/fixtures';

// The page is handed over with the live rules on it; without this the browser then keeps it from the test copy on this computer.
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests'] } });

const liveRules = (JSON.parse(readFileSync('apps/driver/vercel.json', 'utf8')).headers as { headers: { key: string; value: string }[] }[])
  .flatMap((h) => h.headers)
  .find((h) => h.key === 'Content-Security-Policy')!
  .value.replace(/https:\/\/\*\.supabase\.co/g, TESTCOPY_API)
  .replace(/wss:\/\/\*\.supabase\.co/g, TESTCOPY_API.replace('http', 'ws'));

type Ring = { src: string; endedAt: number | null; problem: string | null };
const rings = (page: Page) => page.evaluate(() => (window as unknown as { __rings: Ring[] }).__rings);

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const offer = (n: number) => ({
  id: `eeeeeeee-0000-4000-8000-00000000000${n}`,
  ride_request_id: `eeeeeeee-0000-4000-8000-0000000000a${n}`,
  driver_user_id: 'eeeeeeee-0000-4000-8000-0000000000bb',
  status: 'pending',
  wave: 1,
  rank_score: null,
  distance_km: 1.2,
  created_at: new Date(Date.now() + n * 1000).toISOString(),
  expires_at: new Date(Date.now() + 120_000).toISOString(),
  ride: {
    id: `eeeeeeee-0000-4000-8000-0000000000a${n}`,
    pickup_address: `Pickup ${n}`,
    dropoff_address: `Drop-off ${n}`,
    fare_estimate_minor: 145_000,
    currency: 'JMD',
    distance_estimate_km: 4,
    vehicle_option: 'standard',
    surge_multiplier: 1,
  },
});

test('a new ride request rings once, from inside the app, under the live site rules', async ({ page, net }) => {
  void net;
  const asked: string[] = [];
  const refused: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });

  await page.addInitScript(() => {
    localStorage.setItem('roam:driver:bg-location-disclosure:v1', 'accepted');
    const list: Ring[] = [];
    (window as unknown as { __rings: Ring[] }).__rings = list;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      const ring: Ring = { src: this.currentSrc || this.src, endedAt: null, problem: null };
      list.push(ring);
      this.addEventListener('ended', () => { ring.endedAt = this.currentTime; }, { once: true });
      const started = play.call(this);
      started.catch((e: Error) => { ring.problem = `${e.name}: ${e.message}`; });
      return started;
    };
  });
  await page.route((u) => u.origin === new URL(DRIVER_URL).origin, async (r) => {
    if (r.request().resourceType() !== 'document') return r.fallback();
    const a = await r.fetch();
    await r.fulfill({ response: a, headers: { ...a.headers(), 'content-security-policy': liveRules } });
  });

  const fake = (json: unknown) => (r: Route) => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ headers: CORS, json }));
  await page.route(/\/rest\/v1\/driver_profiles\?/, async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const a = await r.fetch();
    const body = await a.json();
    const on = (row: object) => ({ ...row, dispatch_pilot: true });
    await r.fulfill({ response: a, json: Array.isArray(body) ? body.map(on) : on(body) });
  });
  let offers: ReturnType<typeof offer>[] = [];
  let polls = 0;
  await page.route(/\/v1\/drivers\/presence$/, fake({ ok: true }));
  await page.route(/\/v1\/drivers\/offers(\?.*)?$/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    const rides = !r.request().url().includes('logistics');
    if (rides) polls += 1;
    return r.fulfill({ headers: CORS, json: { offers: rides ? offers : [] } });
  });

  const document = await page.goto(DRIVER_URL);
  expect(document!.headers()['content-security-policy'], 'the live rules are on the page').toBe(liveRules);

  const slider = page.getByRole('slider', { name: /slide right to go online/ });
  await expect(slider).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Passenger trips unavailable')).toHaveCount(0);
  // The gas card tile arrives late and pushes the slider down: wait for it, then for the slider to stand still.
  await expect(page.getByRole('button', { name: /gas card/i }).first()).toBeVisible();
  await slider.hover({ position: { x: 30, y: 20 } });
  const box = (await slider.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('slider', { name: /slide left to go offline/ })).toBeVisible();

  const polled = (more: number) => { const from = polls; return expect.poll(() => polls, { timeout: 30_000 }).toBeGreaterThanOrEqual(from + more); };
  await polled(1);
  expect(await rings(page), 'silent with no ride request').toEqual([]);

  offers = [offer(1)];
  const request = page.getByRole('dialog', { name: 'New ride request' });
  await expect(request).toContainText('Pickup 1');
  await expect.poll(async () => (await rings(page))[0]?.endedAt ?? (await rings(page))[0]?.problem, { message: 'the sound plays to its end' }).toBeGreaterThan(1);

  await polled(2);
  expect(await rings(page), 'the same request does not ring again').toHaveLength(1);

  offers = [offer(1), offer(2)];
  await expect.poll(async () => (await rings(page))[1]?.endedAt, { message: 'the next request rings too' }).toBeGreaterThan(1);

  for (const ring of await rings(page)) {
    expect(ring.problem).toBeNull();
    expect(new URL(ring.src).origin).toBe(new URL(DRIVER_URL).origin);
  }
  expect(asked.filter((u) => /^https?:/.test(u) && !/^(127\.0\.0\.1|localhost)$/.test(new URL(u).hostname) && /mixkit|\.(mp3|wav|ogg|m4a)/.test(u))).toEqual([]);
  expect(refused).toEqual([]);
});

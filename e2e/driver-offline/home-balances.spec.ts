/**
 * Home: the gas card and toll tag balances (docs/plans/driver-balances-update.md). Real server and
 * database on the test copy: what the driver sees is what fleet-ops/driver-balances says.
 */
import type { Page } from '@playwright/test';
import { DRIVER_URL, TC, login } from './support/accounts';
import { exec, one, q } from './support/db';
import { expect, test } from './support/fixtures';
import { menu, shot as snap } from './support/phone';

/** After a sheet has finished sliding in. */
const shot: typeof snap = async (page, name, info) => {
  await page.waitForTimeout(700);
  await snap(page, name, info);
};

const OWN = '00002920RN0001';
const OTHER = '00002920RN0002';
const tile = (page: Page, name: 'Gas card' | 'Toll tag') => page.getByTestId('home-balances').getByRole('button', { name: new RegExp(`^${name}`) });
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name });

type Card = { on?: boolean; limit?: number; left?: number; every?: string; account?: number; seen?: string };
/** What the last update from the card company left behind, for the driver's card and another car's. */
function card({ on = true, limit = 10000, left = 3370.5, every = 'MONTHLY', account = 50000, seen = 'now()' }: Card = {}) {
  exec(`
    delete from fleet.gas_card_limit where card_code in (${q(OWN)}, ${q(OTHER)});
    delete from fleet.gas_card_opening where organization_id = ${q(TC.org)};
    insert into fleet.gas_card_opening (organization_id, opened_on, amount, created_by) values (${q(TC.org)}, date_trunc('month', now() at time zone 'America/Jamaica')::date, ${account}, 'check');
    insert into fleet.gas_card_limit (card_code, active, total_limit, total_left, total_every, fuel_limit, fuel_left, fuel_every, seen_at) values
      (${q(OWN)}, ${on}, 0, 0, 'MONTHLY', ${limit}, ${left}, ${q(every)}, ${seen}),
      (${q(OTHER)}, true, 0, 0, 'MONTHLY', 9999, 7777, 'WEEKLY', now());`);
}
type Tag = { balance?: number | null; car?: string | null; at?: string; org?: string; low?: number };
function tag({ balance = 5059, car = TC.ownCar, at = '2026-12-24T09:13:00.000Z', low }: Tag = {}) {
  const row = (id: string, number: string, to: string | null, amount: number | null) => {
    const v = { id, organizationId: TC.org, tagNumber: number, status: 'Active', provider: 'T-Tag', assignedVehicleId: to, providerBalance: amount, providerBalanceDate: at, lowBalanceThreshold: low };
    return `insert into fleet.toll_tags (id, organization_id, legacy_kv_id, tag_number, vehicle_id, payload_json)
      values (${q(id)}, ${q(TC.org)}, ${q('toll_tag:' + id)}, ${q(number)}, ${to ? q(to) : 'null'}, ${q(JSON.stringify(v))}::jsonb);`;
  };
  exec(`delete from fleet.toll_tags where id in ('hb-tag-own', 'hb-tag-other');
    ${row('hb-tag-own', '212006450', car, balance)} ${row('hb-tag-other', '212009999', TC.otherCar, 8888)}`);
}
function clean() {
  exec(`delete from fleet.toll_tags where id in ('hb-tag-own', 'hb-tag-other');
    delete from fleet.gas_card_limit where card_code in (${q(OWN)}, ${q(OTHER)});
    delete from fleet.gas_card_opening where organization_id = ${q(TC.org)} and created_by = 'check';
    update fleet.fuel_cards set payload_json = payload_json || '{"status":"Active"}' where id = 'tc-jaa-card-a';`);
}
const fresh = async (page: Page) => {
  // A reply to the page being left can no longer be read: wait for the new page's own.
  const read = page.waitForResponse(async (r) => r.url().endsWith('/driver-balances') && r.request().method() === 'GET' && (await r.text().then(() => true, () => false)));
  await page.reload();
  const res = await read;
  return { status: res.status(), body: await res.json(), text: await res.text() };
};

test.beforeEach(() => {
  card();
  tag();
});
test.afterAll(clean);

test('both balances, their own times, and nothing about anyone else', async ({ driver }, info) => {
  const { status, body, text } = await fresh(driver);
  expect(status).toBe(200);
  expect(body.gasCard).toMatchObject({ left: 3370.5, limit: 10000, every: 'month', used: 6629.5, state: 'ok' });
  expect(body.tollTag).toEqual({ balance: 5059, ending: '6450', state: 'ok', updatedAt: '2026-12-24T09:13:00.000Z' });
  // Never the fleet's 50,000, another car's card or tag, or a whole card or tag number.
  for (const secret of ['50000', '7777', '8888', '9999', OWN, '212006450']) expect(text).not.toContain(secret);
  await expect(tile(driver, 'Gas card')).toContainText('J$3,370.50');
  await expect(tile(driver, 'Gas card')).toContainText(/\d{1,2}:\d{2} [AP]M/);
  await expect(tile(driver, 'Toll tag')).toContainText('J$5,059.00');
  await expect(tile(driver, 'Toll tag')).toContainText('24 Dec');
  await shot(driver, 'home-balances', info);
});

test("a weekly limit is the fleet's week: JAA's early refill never shows before Monday", async ({ driver }, info) => {
  const fill = (id: string, daysBack: number, amount: number) => exec(`
    insert into fleet.fuel_entries (id, organization_id, date, amount, liters, type, legacy_kv_id, payload_json)
    select ${q(id)}, ${q(TC.org)}, d, ${amount}, 30, 'Card_Transaction', ${q('fuel_entry:' + id)}, jsonb_build_object('id', ${q(id)}, 'organizationId', ${q(TC.org)}, 'date', d, 'amount', ${amount},
      'metadata', jsonb_build_object('importSource', 'jaa_raw', 'jaaRowKind', 'approved_fuel', 'jaaCardCode', ${q(OWN)}, 'jaaImportId', 'hb'))
    from (select date_trunc('week', now() at time zone 'America/Jamaica')::date - ${daysBack} as d) x`);
  try {
    card({ left: 10000, every: 'WEEKLY' });
    fill('hb-week', 0, 6629.5);
    fill('hb-before', 1, 2000);
    const { body } = await fresh(driver);
    expect(body.gasCard).toMatchObject({ left: 3370.5, limit: 10000, every: 'week', used: 6629.5, state: 'ok' });
    await expect(tile(driver, 'Gas card')).toContainText('J$3,370.50');
    await tile(driver, 'Gas card').click();
    await expect(sheet(driver, 'Gas card')).toContainText('Weekly limit');
    await shot(driver, 'gas-week', info);
    exec("delete from fleet.fuel_entries where id = 'hb-week'"); // Monday: nothing used in the new week yet
    expect((await fresh(driver)).body.gasCard).toMatchObject({ left: 10000, used: 0 });
  } finally {
    exec("delete from fleet.fuel_entries where id in ('hb-week', 'hb-before')");
  }
});

test('Expenses shows a gas card fill once, though the card company sent its charge too', async ({ driver }, info) => {
  const row = (id: string, type: string, amount: number, meta: object) => exec(`
    insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, amount, liters, odometer, type, payment_source, legacy_kv_id, payload_json)
    select ${q(id)}, ${q(TC.org)}, d, ${q(TC.ownCar)}, f.driver_id, ${amount}, 30.75, 205428, ${q(type)}, 'Gas_Card', ${q('fuel_entry:' + id)},
      jsonb_build_object('id', ${q(id)}, 'organizationId', ${q(TC.org)}, 'date', d, 'amount', ${amount}, 'liters', 30.75, 'odometer', 205428, 'type', ${q(type)}, 'paymentSource', 'Gas_Card',
        'vehicleId', ${q(TC.ownCar)}, 'driverId', f.driver_id, 'metadata', ${q(JSON.stringify(meta))}::jsonb)
    from (select (now() at time zone 'America/Jamaica')::date as d) x, (select driver_id from fleet.fuel_entries where vehicle_id = ${q(TC.ownCar)} and driver_id is not null limit 1) f`);
  const jaa = { importSource: 'jaa_raw', jaaRowKind: 'approved_fuel' };
  try {
    row('hb-log', 'Manual_Entry', 6629.55, { jaaMatchedStatementId: 'hb-charge' });
    row('hb-charge', 'Card_Transaction', 6629.55, { ...jaa, jaaMatchedDriverEntryId: 'hb-log' });
    row('hb-refused', 'Card_Transaction', 4111.55, { ...jaa, jaaRowKind: 'declined' });
    row('hb-new', 'Card_Transaction', 1234.55, jaa);
    const read = driver.waitForResponse((r) => /\/fuel-entries\?.*driverId=/.test(r.url()) && r.ok());
    await menu(driver, 'Expenses');
    const res = await read;
    const ids = ((await res.json()) as { id: string }[]).map((r) => r.id).filter((id) => id.startsWith('hb-'));
    expect(ids.sort()).toEqual(['hb-log', 'hb-new']);
    // Fills other checks logged today can push these below the first few.
    await expect(driver.getByLabel('Expense logs')).toBeVisible();
    const all = driver.getByRole('button', { name: /^Show all/ });
    if (await all.count()) await all.click();
    await expect(driver.getByText('J$6,629.55', { exact: true })).toHaveCount(1);
    await expect(driver.getByText('J$1,234.55', { exact: true })).toHaveCount(1);
    await expect(driver.getByText('J$4,111.55', { exact: true })).toHaveCount(0);
    await shot(driver, 'expenses-once', info);
  } finally {
    exec("delete from fleet.fuel_entries where id like 'hb-%'");
  }
});

test('Home fits the first view and nothing is cut, on an iPhone 16 and a small phone', async ({ driver }, info) => {
  // The longest a tile gets: five digits, a late time and a warning, with Start Trip there too.
  card({ limit: 90000, left: 10888.88, seen: `(now() at time zone 'America/Jamaica')::date + time '00:48' + interval '5 hours'` });
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toContainText('12:48 AM');
  await expect(tile(driver, 'Toll tag')).toBeVisible();
  // The owner took these off Home; the car stays in the menu.
  for (const gone of ['Accepted', 'Rating', TC.ownPlate]) await expect(driver.getByText(gone, { exact: true })).toHaveCount(0);
  for (const [width, height] of [[393, 852], [360, 740]]) {
    await driver.setViewportSize({ width, height });
    await driver.waitForTimeout(300);
    const m = await driver.evaluate(() => {
      const box = document.querySelector('[data-testid="home-balances"]')!;
      let s: HTMLElement | null = box as HTMLElement;
      while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
      return {
        over: s ? s.scrollHeight - s.clientHeight : 0,
        sideways: document.documentElement.scrollWidth - innerWidth,
        cut: [...box.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => `${b.innerText} ${b.scrollWidth}/${b.clientWidth}`),
        small: [...box.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height < 48).length,
        banner: document.querySelector('[data-test-copy] > *')!.getBoundingClientRect().height,
        slider: document.querySelector('[role="slider"], [role="switch"]')?.getBoundingClientRect().top ?? 0,
        gauges: document.querySelector('[aria-label="Instrument cluster"]')!.getBoundingClientRect().bottom,
        top: box.getBoundingClientRect().top,
        nav: document.querySelector('[data-frame="nav"]')!.getBoundingClientRect().top,
        bottom: box.getBoundingClientRect().bottom,
      };
    });
    await shot(driver, `home-${width}`, info);
    expect(m, `${width}x${height}`).toMatchObject({ sideways: 0, cut: [], small: 0 });
    expect(m.bottom, `${width}x${height} ${JSON.stringify(m)}`).toBeLessThanOrEqual(m.nav);
    expect(m.top, 'right under the gauges').toBeGreaterThanOrEqual(m.gauges);
    expect(m.bottom, 'above the online slider').toBeLessThanOrEqual(m.slider);
    // The orange TEST COPY bar takes room that a real phone has.
    expect(m.over - m.banner, JSON.stringify(m)).toBeLessThanOrEqual(0);
  }
});

test('the gas card opens its details; the (i) says why a fill may be missing; it closes', async ({ driver }, info) => {
  await fresh(driver);
  await tile(driver, 'Gas card').click();
  const s = sheet(driver, 'Gas card');
  await expect(s.getByRole('img', { name: 'J$3,370.50 left on this card' })).toBeVisible();
  await expect(s).toContainText('Monthly limit');
  await expect(s).toContainText('J$10,000.00');
  await expect(s).toContainText('J$6,629.50');
  await expect(s).toContainText(/Today, \d/);
  await shot(driver, 'gas-sheet', info);
  await s.getByRole('button', { name: 'About this time' }).click();
  await expect(driver.getByText('Your latest fill may not be in it yet.')).toBeVisible();
  await driver.keyboard.press('Escape');
  await s.getByRole('button', { name: 'Close' }).click();
  await expect(s).toHaveCount(0);
});

test('the toll tag opens its details', async ({ driver }) => {
  await fresh(driver);
  await tile(driver, 'Toll tag').click();
  const s = sheet(driver, 'Toll tag');
  await expect(s).toContainText('J$5,059.00');
  await expect(s).toContainText('ending 6450');
  await expect(s).toContainText('Thu 24 Dec, 4:13 AM');
  await driver.keyboard.press('Escape');
  await expect(s).toHaveCount(0);
});

test('low: both say Low, not only by colour', async ({ driver }, info) => {
  card({ left: 1500 });
  tag({ balance: 420 });
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toHaveAccessibleName(/J\$1,500\.00, Low/);
  await expect(tile(driver, 'Toll tag')).toHaveAccessibleName(/J\$420\.00, Low/);
  await shot(driver, 'low', info);
  await tile(driver, 'Toll tag').click();
  await expect(sheet(driver, 'Toll tag').getByText('Low', { exact: true })).toBeVisible();
  await shot(driver, 'toll-sheet-low', info);
});

test('the fleet has less than the card: the lower amount, and no "used" that would be wrong', async ({ driver }) => {
  card({ account: 900 });
  const { body } = await fresh(driver);
  expect(body.gasCard).toMatchObject({ left: 900, used: null, state: 'low' });
  await tile(driver, 'Gas card').click();
  await expect(sheet(driver, 'Gas card')).not.toContainText('Used');
});

test('empty, switched off, no limit, and not updated yet', async ({ driver }) => {
  card({ left: 0 });
  tag({ balance: 0 });
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toHaveAccessibleName(/J\$0\.00, Empty/);
  await expect(tile(driver, 'Toll tag')).toHaveAccessibleName(/J\$0\.00, Empty/);

  card({ on: false });
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toContainText('Off');

  card({ limit: 0, left: 0 });
  const { text } = await fresh(driver);
  expect(text).not.toContain('50000');
  await expect(tile(driver, 'Gas card')).toContainText('No limit');

  exec(`delete from fleet.gas_card_limit where card_code = ${q(OWN)}`);
  tag({ balance: null });
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toContainText('—');
  await expect(tile(driver, 'Toll tag')).toContainText('—');
  await tile(driver, 'Gas card').click();
  await expect(sheet(driver, 'Gas card')).toContainText('Not yet');
});

test('only one of the two, then neither', async ({ driver }) => {
  tag({ car: null });
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toBeVisible();
  await expect(tile(driver, 'Toll tag')).toHaveCount(0);

  tag();
  exec(`update fleet.fuel_cards set payload_json = payload_json || '{"status":"Inactive"}' where id = 'tc-jaa-card-a'`);
  await fresh(driver);
  await expect(tile(driver, 'Toll tag')).toBeVisible();
  await expect(tile(driver, 'Gas card')).toHaveCount(0);

  tag({ car: null });
  await fresh(driver);
  await expect(driver.getByText('Online time')).toBeVisible();
  await expect(driver.getByTestId('home-balances')).toHaveCount(0);
  exec(`update fleet.fuel_cards set payload_json = payload_json || '{"status":"Active"}' where id = 'tc-jaa-card-a'`);
});

test('no signal: the saved balances stay, with their own times', async ({ driver, net }) => {
  await fresh(driver);
  await expect(tile(driver, 'Toll tag')).toContainText('J$5,059.00');
  await net.off(driver);
  await driver.reload();
  await expect(tile(driver, 'Gas card')).toContainText('J$3,370.50', { timeout: 40_000 });
  await expect(tile(driver, 'Toll tag')).toContainText('24 Dec');
  await tile(driver, 'Gas card').click();
  await expect(sheet(driver, 'Gas card')).toContainText('Monthly limit');
});

test('the server fails: the last balances stay, never a zero', async ({ driver }) => {
  await fresh(driver);
  await expect(tile(driver, 'Gas card')).toContainText('J$3,370.50');
  card({ left: 100 });
  await driver.route('**/driver-balances', (r) => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await driver.reload();
  await expect(tile(driver, 'Gas card')).toContainText('J$3,370.50');
});

test('back in the app later: the new balance shows by itself', async ({ driver }) => {
  await fresh(driver);
  card({ left: 2000.25 });
  await driver.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 11 * 60_000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(tile(driver, 'Gas card')).toContainText('J$2,000.25');
});

test('light look', async ({ driver }, info) => {
  await fresh(driver);
  await driver.evaluate(() => document.documentElement.classList.remove('dark'));
  await shot(driver, 'light', info);
  await tile(driver, 'Gas card').click();
  await expect(sheet(driver, 'Gas card')).toBeVisible();
  await shot(driver, 'light-sheet', info);
});

test('who may ask: nobody signed out; another car in the address changes nothing; an independent driver has none', async ({ driver, playwright }) => {
  const first = driver.waitForRequest((r) => r.url().endsWith('/driver-balances') && r.method() === 'GET');
  await driver.reload();
  const asked = await first;
  const { authorization, apikey } = asked.headers();
  const api = await playwright.request.newContext();
  expect((await api.get(asked.url(), { headers: { apikey } })).status()).toBe(401);
  const hinted = await api.get(`${asked.url()}?vehicleId=${TC.otherCar}`, { headers: { apikey, authorization } });
  expect((await hinted.json()).tollTag.ending).toBe('6450');
  const other = login('independentDriver');
  const token = await api.post(new URL('/auth/v1/token?grant_type=password', asked.url()).href, { headers: { apikey }, data: { email: other.email, password: other.password } });
  const answer = await api.get(asked.url(), { headers: { apikey, authorization: `Bearer ${(await token.json()).access_token}` } });
  expect(answer.status()).toBeGreaterThanOrEqual(400);
  expect(await answer.text()).not.toContain('5059');
  await api.dispose();
});

test('an independent driver sees no balance tiles and the app never asks', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, storageState: { cookies: [], origins: [] }, timezoneId: 'America/Jamaica' });
  const page = await ctx.newPage();
  let asked = 0;
  page.on('request', (r) => (asked += r.url().includes('/driver-balances') ? 1 : 0));
  const a = login('independentDriver');
  await page.goto(DRIVER_URL);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email').fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('home-balances')).toHaveCount(0);
  expect(asked).toBe(0);
  await ctx.close();
});

test('the database keeps its own rule: app users cannot call it', () => {
  expect(one(`select has_function_privilege('authenticated', 'public.driver_gas_card(text, text)', 'execute')::text`)).toBe('false');
});

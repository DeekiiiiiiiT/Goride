/** Driver Admin > Platform Settings > App version, saved for real on the test copy, then read as a phone reads it. */
import { expect, test } from '@playwright/test';
import { signInAs } from '../dominionTestcopySignIn';
import { DRIVER_URL, STATE } from './support/accounts';
import { exec, one } from './support/db';

const ADMIN = 'test-results/driver-offline/.auth/driver-admin.json';
const saved = () => JSON.parse(one(`select coalesce((select (value -> 'appUpdate')::text from public.kv_store_37f42386 where key = 'platform:settings:driver'), 'null')`)!);
let before: string | null = null;

test.beforeAll(async () => {
  before = one(`select encode(convert_to(value::text, 'UTF8'), 'base64') from public.kv_store_37f42386 where key = 'platform:settings:driver'`);
  await signInAs('dominionOwner', `${DRIVER_URL}/admin`, ADMIN);
});
test.afterAll(() => {
  exec(`delete from public.kv_store_37f42386 where key = 'platform:settings:driver';`);
  if (before) exec(`insert into public.kv_store_37f42386 (key, value) values ('platform:settings:driver', convert_from(decode('${before.replace(/\s/g, '')}', 'base64'), 'UTF8')::jsonb)`);
});

test('staff set the oldest version and what is new; phones get it; clearing it lets everyone on', async ({ browser }, info) => {
  const ctx = await browser.newContext({ storageState: ADMIN, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const phoneRead = page.waitForRequest((r) => r.url().includes('/functions/v1/'));
  await page.goto(`${DRIVER_URL}/admin/settings`);
  const base = (await phoneRead).url().split('/functions/v1/')[0];
  await page.getByRole('button', { name: 'App version' }).click();
  const oldest = page.getByLabel(/Oldest version allowed/);
  await expect(oldest).toHaveValue('');
  await oldest.fill('41x');
  await expect(oldest).toHaveValue('41');
  await page.getByLabel("What's new, line 1").fill('Gas card balance');
  await page.getByLabel("What's new, line 3").fill('Toll tag balance');
  await page.getByLabel(/New in version code/).fill('42');
  await info.attach('admin', { body: await page.screenshot(), contentType: 'image/png' });
  const put = page.waitForResponse((r) => r.request().method() === 'PUT');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  expect((await put).status()).toBe(200);
  const rules = { minBuild: 41, whatsNew: ['Gas card balance', 'Toll tag balance'], whatsNewBuild: 42 };
  expect(saved()).toEqual(rules);
  const phone = async () => (await (await page.request.get(`${base}/functions/v1/fleet-core/platform-status?segment=driver`)).json()).appUpdate;
  await expect.poll(phone).toEqual(rules);

  await page.reload();
  await page.getByRole('button', { name: 'App version' }).click();
  await expect(oldest).toHaveValue('41');
  await oldest.fill('');
  const again = page.waitForResponse((r) => r.request().method() === 'PUT');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await again;
  expect(saved().minBuild).toBeNull();
  await ctx.close();
});

test('a driver cannot change it', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: STATE.driver });
  const page = await ctx.newPage();
  const ask = page.waitForRequest((r) => r.url().endsWith('/driver-balances') && r.method() === 'GET');
  await page.goto(DRIVER_URL);
  const { authorization, apikey } = (await ask).headers();
  const base = (await ask).url().split('/functions/v1/')[0];
  const res = await page.request.put(`${base}/functions/v1/fleet-core/admin/platform-settings`, {
    headers: { authorization, apikey, 'X-Roam-Settings-Segment': 'driver' }, data: { appUpdate: { minBuild: 9999 } },
  });
  expect(res.status()).toBeGreaterThanOrEqual(401);
  expect(saved()?.minBuild ?? null).toBeNull();
  await ctx.close();
});

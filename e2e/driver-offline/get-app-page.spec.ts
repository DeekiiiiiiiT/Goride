import { expect, test, type BrowserContext } from '@playwright/test';

/** roamdriver.co without going there: the same web address shape, answered by the local test copy. */
const SITE = 'http://roamdriver.test';
const PORT = { a: 5182, b: 5192, c: 5202 }[process.env.TESTCOPY_SLOT ?? 'a'];

async function website(context: BrowserContext) {
  await context.route(`${SITE}/**`, async (route) => {
    const url = new URL(route.request().url());
    const res = await fetch(`http://127.0.0.1:${PORT}${url.pathname}`);
    await route.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? '', body: Buffer.from(await res.arrayBuffer()) });
  });
}

test.use({ storageState: { cookies: [], origins: [] } });
const title = { name: 'Get the Roam Driver app' };

test.describe('roamdriver.co for drivers', () => {
  test.beforeEach(({ context }) => website(context));

  for (const [size, viewport] of Object.entries({ phone: { width: 393, height: 852 }, small: { width: 360, height: 640 }, desktop: { width: 1440, height: 900 } })) {
    test(`shows only the app page, fits and links to Google Play (${size})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const path of ['/', '/?view=login', '/?view=forgot', '/anything', '/get-app']) {
        await page.goto(SITE + path);
        await expect(page.getByRole('heading', title)).toBeVisible();
        await expect(page.getByRole('button', { name: /sign in|become a driver/i })).toHaveCount(0);
      }
      const get = page.getByRole('link', { name: 'Get it on Google Play' });
      await expect(get).toBeInViewport({ ratio: 1 });
      await expect(get).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=co.roamenterprise.driver');
      for (const n of ['Help', 'Privacy', 'Terms']) await expect(page.getByRole('link', { name: n })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Change theme' }).click();
      await expect(page.getByRole('heading', title)).toBeVisible();
    });
  }

  test('work saved in the browser keeps the driver screens until it is sent', async ({ page }) => {
    await page.goto(SITE);
    await page.evaluate(() => localStorage.setItem('roam_offline_queue', JSON.stringify([{ id: 'kept', type: 'X' }])));
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sign in' }).first()).toBeVisible();
    await expect(page.getByRole('heading', title)).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem('roam_offline_queue'));
  });

  test('the admin pages still open', async ({ page }) => {
    for (const path of ['/admin', '/admin/users']) {
      await page.goto(SITE + path);
      await expect(page.locator('input[type=password]').first()).toBeVisible();
      await expect(page.getByRole('heading', title)).toHaveCount(0);
    }
  });

  test('an expired reset link says to use the app', async ({ page }) => {
    await page.goto(`${SITE}/reset-password#error=access_denied&error_code=otp_expired`);
    await expect(page.getByRole('heading', { name: 'This reset link has expired' })).toBeVisible();
    await expect(page.getByText('tap Forgot password to get a new link')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Get it on Google Play' })).toBeVisible();
  });

  test('a good reset link sets the password, then sends the driver to the app', async ({ page }) => {
    // A made-up sign-in: no real test login changes its password.
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'reset@local.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.c2ln`;
    let saved = '';
    await page.route('**/auth/v1/**', async (route) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (route.request().method() === 'PUT') saved = route.request().postDataJSON().password;
      await route.fulfill({ status: 200, headers, json: user });
    });
    await page.goto(`${SITE}/reset-password#access_token=${token}&refresh_token=r&type=recovery`);
    await page.getByLabel('New password', { exact: true }).fill('a-made-up-pass-1');
    await page.getByLabel('Confirm new password').fill('a-made-up-pass-1');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
    expect(saved).toBe('a-made-up-pass-1');
    await expect(page.getByText('Open the Roam Driver app and sign in with your new password.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Get it on Google Play' })).toBeVisible();
  });
});

test('this PC and the test copy keep the driver screens; /get-app shows the page', async ({ page }) => {
  await page.goto(`http://localhost:${PORT}/`);
  await expect(page.getByRole('button', { name: 'Sign in' }).first()).toBeVisible();
  await page.goto(`http://localhost:${PORT}/get-app`);
  await expect(page.getByRole('heading', title)).toBeVisible();
});

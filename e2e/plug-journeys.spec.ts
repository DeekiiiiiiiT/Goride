import { expect, test, type Page } from '@playwright/test';
import { standIn } from './plug-stand-in';

async function wayOut(page: Page, timeout = 5000) {
  // Sign-out and other actions navigate before this runs; entry screens have no tab/way-out chrome.
  const path = await page.evaluate(() => {
    const hash = location.hash.replace(/^#/, '') || '/';
    return hash.startsWith('/') ? hash : `/${hash}`;
  });
  if (
    path === '/' || path === '/signin' || path.startsWith('/nearby') || path === '/me'
    || path === '/welcome'
    || path.startsWith('/welcome')
        || path === '/reset'
  ) return;
  await expect(page.locator('[data-plug-tabs], [data-way-out="back"], [data-way-out="primary"]').first()).toBeVisible({ timeout });
}

/** The way out, once the page has changed: a check that runs early looks at the page being left. */
async function press(page: Page, name: RegExp) {
  await page.getByRole('button', { name }).first().click();
  await expect(() => wayOut(page, 500)).toPass({ timeout: 8000 });
}

test.beforeEach(async ({ page }) => {
  await standIn(page);
});

async function signIn(page: Page) {
  await page.getByRole('textbox', { name: 'Email' }).fill('driver@example.com');
  await page.getByRole('textbox', { name: 'Password' }).fill('correct-horse');
  const tick = page.getByRole('checkbox');
  if (await tick.count()) await tick.click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('eight Plug journeys', async ({ page }) => {
  await page.goto('/#/me');
  await page.getByRole('button', { name: /Add a vehicle/ }).click();
  await signIn(page);
  await expect(page).toHaveURL(/#\/garage\/add/);
  await page.getByRole('button', { name: /Toyota/ }).first().click();
  await press(page, /Continue with Toyota/);
  await page.getByRole('button', { name: /Roomy/ }).first().click();
  await press(page, /^2019$/);
  await press(page, /Continue with Roomy/);
  await press(page, /Finish & Go to Radar/);
  await press(page, /Go to Home/);
  await expect(page).toHaveURL(/#\/nearby/);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Vehicle' })).toBeVisible();

  await page.getByRole('button', { name: 'Me', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signIn(page);
  await expect(page).toHaveURL(/#\/nearby/);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Vehicle' }).click();
  await page.getByRole('button', { name: /Log Fuel/ }).first().click();
  await expect(page).toHaveURL(/#\/fuel/);
  await wayOut(page);

  await press(page, /Type it instead/);
  await press(page, /Confirm & Continue/);
  await press(page, /Save Fuel Log/);
  await expect(page.getByText(/first log|Fuel Logged/i).first()).toBeVisible();
  await press(page, /Fuel History/);
  await expect(page).toHaveURL(/#\/garage\//);

  await press(page, /View All/);
  await press(page, /Log a Service/);
  await press(page, /Mark as Done/);
  await press(page, /Save Service Log/);
  await expect(page).toHaveURL(/schedule/);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Vehicle' }).click();
  await page.getByRole('button', { name: /Overview/ }).first().click();
  await wayOut(page);
  await page.getByRole('button', { name: /Docs/ }).click();
  await wayOut(page);
  await page.getByRole('heading', { name: 'Certificate of Fitness' }).click();
  await expect(page).toHaveURL(/documents\/edit/);
  await press(page, /Save Reminder/);

  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: /Find Parts/ }).click();
  await wayOut(page);
  await page.getByRole('link', { name: /Brakes/ }).click();
  await wayOut(page);
  await page.getByRole('button', { name: /Brake pads/ }).click();
  await wayOut(page);
  await page.getByRole('button', { name: /Parts stores/ }).click();
  await expect(page).toHaveURL(/#\/nearby\?show=parts/);

  await page.getByRole('button', { name: 'Add a place' }).first().click();
  await page.getByRole('radio', { name: 'Mechanic' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Move the map to place the pin')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Corner shop');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Me', exact: true }).click();
  await page.getByRole('button', { name: /My places/ }).click();
  await wayOut(page);
  await page.getByRole('button', { name: /Awaiting approval/ }).click();
  await expect(page).toHaveURL(/#\/pending/);
  await press(page, /Withdraw Pin/);
  await page.getByRole('dialog').getByRole('button', { name: /Withdraw Pin/ }).click();
  await expect(page).toHaveURL(/contributions$/);

  await page.goto('/#/search');
  await page.getByRole('textbox', { name: 'Search' }).fill('Total');
  await page.getByRole('button', { name: /Total Half Way Tree/ }).click();
  await expect(page.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', /google\.com\/maps\/dir/);
  await page.goto('/#/nearby');
  await page.getByRole('button', { name: 'Alerts' }).click();
  await expect(page).toHaveURL(/#\/inbox/);
  await page.getByRole('button', { name: /go back/i }).first().click();

  await page.getByRole('button', { name: 'Me', exact: true }).click();
  await page.getByRole('button', { name: /Privacy and data/ }).click();
  await wayOut(page);
  await press(page, /Download My Data/);
  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: /Settings/ }).click();
  await press(page, /Dark/);
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: /Support/ }).click();
  await expect(page).toHaveURL(/#\/help/);
  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

const SAMPLE_COPY = [
  '123 Hope Road',
  'Rubis Hope Road',
  'Rubis Ultra',
  'RUBIS ULTRA',
  '84,210',
  'Invoice_Dunrobin_8241.jpg',
  'Road Scouts',
  'community XP',
];

test('a passenger account reaches Nearby', async ({ page }) => {
  await standIn(page, { role: 'passenger', persist: true });
  await page.goto('/#/');
  await expect(page).toHaveURL(/#\/nearby/, { timeout: 20_000 });
  await page.goto('/#/garage');
  await expect(page).toHaveURL(/#\/garage/);
  await expect(page.getByRole('heading', { name: 'No vehicles yet' })).toBeVisible();
  const role = await page.evaluate(() => {
    const raw = localStorage.getItem('sb-example-auth-plug') || '{}';
    const session = JSON.parse(raw) as { user?: { app_metadata?: { role?: string } } };
    return session.user?.app_metadata?.role || '';
  });
  expect(role).toBe('passenger');
});

test('public screens stay free of sample people', async ({ page }) => {
  const routes = [
    '/nearby',
    '/places/st_live',
    '/signin',
    '/fuel',
    '/fuel/confirm',
    '/garage/added',
    '/garage/car-1/spend',
    '/garage/car-1/log-service',
  ];
  for (const route of routes) {
    await page.goto(`/#${route}`);
    await page.locator('body').waitFor({ state: 'visible' });
    const text = await page.locator('body').innerText();
    for (const phrase of SAMPLE_COPY) {
      expect(text, `${route} shows “${phrase}”`).not.toContain(phrase);
    }
  }
  await page.goto('/#/nearby');
  await expect(page.getByText('DEMO')).toHaveCount(0);
  await expect(page.getByText('Tariq Campbell')).toHaveCount(0);
  await expect(page.getByText('Total Half Way Tree').first()).toBeVisible();
  await page.goto('/#/me');
  await expect(page.getByText('DEMO')).toHaveCount(0);
  await expect(page.getByText('Tariq Campbell')).toHaveCount(0);
});

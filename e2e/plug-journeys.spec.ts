import { expect, test, type Page } from '@playwright/test';
import { standIn } from './plug-stand-in';

async function wayOut(page: Page, timeout = 5000) {
  // Sign-out and other actions navigate before this runs; entry screens have no tab/way-out chrome.
  const path = await page.evaluate(() => {
    const hash = location.hash.replace(/^#/, '') || '/';
    return hash.startsWith('/') ? hash : `/${hash}`;
  });
  if (
    path === '/' || path === '/signin' || path === '/home' || path.startsWith('/nearby') || path === '/me'
    || path === '/welcome'
    || path.startsWith('/welcome')
        || path === '/reset'
  ) return;
  await expect(page.locator('nav[aria-label="Main"], [data-way-out="back"], [data-way-out="primary"], button[aria-label="Go back"], button[aria-label="Close"]').first()).toBeVisible({ timeout });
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
  await page.addInitScript(() => { if (localStorage.getItem('plug-driving') === null) localStorage.setItem('plug-driving', 'false'); }); // said Pedestrian before
  await page.goto('/#/me');
  await page.getByRole('button', { name: /Add a vehicle/ }).click();
  await signIn(page);
  await expect(page).toHaveURL(/#\/garage\/add/);
  const paper = { name: 'paper.png', mimeType: 'image/png', buffer: Buffer.from('stand-in') };
  await page.getByLabel('Upload a file').setInputFiles(paper);
  await press(page, /Yes, next/);
  await expect(page.getByRole('heading', { name: 'Scan your registration' })).toBeVisible();
  await page.getByLabel('Upload a file').setInputFiles(paper);
  await expect(page.getByRole('article', { name: 'Registration' })).toBeVisible();
  await press(page, /Yes, next/);
  await press(page, /Yes, that's it/);
  await page.getByRole('textbox', { name: 'Odometer' }).fill('210');
  await press(page, /Add vehicle/);
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Vehicle' })).toBeVisible();

  await page.getByRole('button', { name: 'Me', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signIn(page);
  await expect(page).toHaveURL(/#\/home/);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Vehicle' }).click();
  await page.getByRole('button', { name: 'Log fuel' }).click();
  await expect(page).toHaveURL(/#\/fuel/);
  await press(page, /Type it instead/);
  await expect(page.getByText('The pump or the receipt')).toBeVisible();
  await press(page, /Type it instead/);
  await page.getByRole('textbox', { name: 'Odometer' }).fill('230');
  await page.getByRole('textbox', { name: 'You paid' }).fill('6244');
  await page.getByRole('textbox', { name: 'Litres' }).fill('35');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('J$6,244')).toBeVisible();
  await press(page, /Done/);
  await press(page, /Service plan/);
  await press(page, /Oil change/);
  await press(page, /I've done it/);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/#\/garage$/);
  await page.getByRole('button', { name: /^Papers/ }).click();
  await page.getByRole('button', { name: /^Fitness/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: /Find a part/ }).click();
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
  await page.getByRole('button', { name: /My reports/ }).click();
  await page.getByRole('button', { name: 'Take back Test place' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Take back' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing sent yet' })).toBeVisible();

  await page.goto('/#/search');
  await page.getByRole('textbox', { name: 'Search' }).fill('Total');
  await page.getByRole('button', { name: /Total Half Way Tree/ }).click();
  await expect(page.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', /google\.com\/maps\/dir/);
  await page.goto('/#/home');
  await page.getByRole('button', { name: 'Alerts' }).click();
  await expect(page).toHaveURL(/#\/me\/alerts/);
  await page.getByRole('button', { name: /go back/i }).first().click();

  await page.getByRole('button', { name: 'Me', exact: true }).click();
  await page.getByRole('button', { name: /Privacy/ }).click();
  await wayOut(page);
  await press(page, /Download my data/);
  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: /go back/i }).first().click();
  await page.getByRole('button', { name: /Support/ }).click();
  await expect(page).toHaveURL(/#\/me\/support/);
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

test('a passenger account reaches Home', async ({ page }) => {
  await page.addInitScript(() => { if (localStorage.getItem('plug-driving') === null) localStorage.setItem('plug-driving', 'false'); }); // said Pedestrian before
  await standIn(page, { role: 'passenger', persist: true });
  await page.goto('/#/');
  await expect(page).toHaveURL(/#\/home/, { timeout: 20_000 });
  await page.goto('/#/garage');
  await expect(page).toHaveURL(/#\/garage/);
  await expect(page.getByRole('button', { name: 'Add your vehicle' })).toBeVisible();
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
    '/fuel?step=2',
    '/garage',
    '/garage/spending',
    '/garage/service',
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

import { expect, test, type Page } from '@playwright/test';
import { androidPhone, googleSaysYes, type Phone } from '../phone-signin/androidApp';
import { DRIVER_URL, login } from './support/accounts';

/**
 * Continue with Google in the Android app (24 Dec 2026: App.openUrl does not exist on a phone).
 * Google itself is not opened: the test copy has no Google. Every way back into the app, for all the
 * phone apps, is in e2e/phone-signin.
 */
const RETURN = 'co.roamenterprise.driver://login';

async function openAsAndroid(page: Page): Promise<Phone> {
  const phone = await androidPhone(page);
  await page.goto(DRIVER_URL);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  return phone;
}
const noError = (page: Page) => expect(page.getByText(/couldn't (sign you in|finish)/i)).toHaveCount(0);

test.use({ storageState: { cookies: [], origins: [] } });

test('Google opens in the phone browser, with the right return link and no error', async ({ page }) => {
  const phone = await openAsAndroid(page);
  const url = await phone.tapGoogle();
  expect(url.pathname).toBe('/auth/v1/authorize');
  expect(url.searchParams.get('provider')).toBe('google');
  expect(url.searchParams.get('redirect_to')).toBe(RETURN);
  await noError(page);
  // Closed the browser without choosing an account: the button works again.
  await phone.tapGoogle();
});

test('Apple opens in the phone browser too', async ({ page }) => {
  const phone = await openAsAndroid(page);
  await page.getByRole('button', { name: 'Continue with Apple' }).click();
  await expect.poll(async () => (await phone.opened()).length).toBe(1);
  const url = new URL(String((await phone.opened())[0].options.url));
  expect(url.searchParams.get('provider')).toBe('apple');
  await noError(page);
});

test('a phone that cannot open a browser still gets the plain message', async ({ page }) => {
  const phone = await openAsAndroid(page);
  await phone.failBrowser();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText(/couldn't sign you in with Google/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
});

test('coming back from Google signs the driver in and closes the browser', async ({ page }) => {
  const phone = await openAsAndroid(page);
  const code = googleSaysYes(await phone.tapGoogle(), login('fleetDriver').email);
  await phone.open(`${RETURN}?code=${code}`);
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
  await expect.poll(phone.closed).toBeGreaterThan(0);
  await noError(page);
});

/**
 * `driver` = a phone (393 × 852) signed in as the test driver, with a clean outbox, the network under
 * the check's control (`net`) and a camera that answers with a fresh photo.
 * `fleet`  = the fleet owner in Roam Fleet at phone size; `fleetDesktop` at 1440 × 900.
 * The driver's sign-in comes from the project's storageState (auth.setup.ts).
 */
import { test as base, expect, type Page } from '@playwright/test';
import { DRIVER_URL, FLEET_URL, STATE } from './accounts';
import { Net } from './net';
import { autoCamera } from './phone';

type Fixtures = {
  net: Net;
  driver: Page;
  fleet: Page;
  fleetDesktop: Page;
};

export const test = base.extend<Fixtures>({
  net: async ({ context }, use) => {
    const net = new Net(context);
    await net.install();
    await use(net);
  },
  driver: async ({ page, net }, use) => {
    void net;
    autoCamera(page);
    await page.goto(DRIVER_URL);
    await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
    await use(page);
  },
  fleet: async ({ browser }, use) => {
    const ctx = await browser.newContext({
      storageState: STATE.fleet,
      viewport: { width: 393, height: 852 },
      isMobile: true,
      hasTouch: true,
      timezoneId: 'America/Jamaica',
    });
    const page = await ctx.newPage();
    await page.goto(FLEET_URL);
    await expect(page.getByRole('button', { name: 'Drivers' }).first()).toBeVisible({ timeout: 60_000 });
    await use(page);
    await ctx.close();
  },
  fleetDesktop: async ({ browser }, use) => {
    const ctx = await browser.newContext({ storageState: STATE.fleet, viewport: { width: 1440, height: 900 }, timezoneId: 'America/Jamaica' });
    const page = await ctx.newPage();
    await page.goto(FLEET_URL);
    await use(page);
    await ctx.close();
  },
});

export { expect };

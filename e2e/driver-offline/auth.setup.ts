/** Signs in the test driver and the test fleet owner once; every check starts from these. */
import { expect, test as setup } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DRIVER_URL, FLEET_URL, STATE, login } from './support/accounts';

setup.use({ viewport: { width: 393, height: 852 } });

setup('sign in the test driver', async ({ page }) => {
  const a = login('fleetDriver');
  await page.goto(DRIVER_URL);
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await expect(signIn.or(page.getByRole('button', { name: 'Earnings' })).first()).toBeVisible({ timeout: 60_000 });
  if (await signIn.isVisible()) {
    await signIn.click();
    await page.getByLabel('Email').fill(a.email);
    await page.locator('input[type="password"]').first().fill(a.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  // Home with the bottom bar.
  await expect(page.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  mkdirSync(dirname(STATE.driver), { recursive: true });
  // Like a phone that has opened before: wait until the app has saved this driver (and car) on the phone.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const db: IDBDatabase = await new Promise((res, rej) => {
            const r = indexedDB.open('roam_driver_offline_v1');
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
          for (const name of [...db.objectStoreNames]) {
            const keys: IDBValidKey[] = await new Promise((res) => {
              const g = db.transaction(name).objectStore(name).getAllKeys();
              g.onsuccess = () => res(g.result);
              g.onerror = () => res([]);
            });
            if (keys.some((k) => String(k).includes('current-driver'))) return true;
          }
          return false;
        }),
      { timeout: 60_000, message: 'the app saves the driver on the phone' },
    )
    .toBe(true);
  await page.context().storageState({ path: STATE.driver, indexedDB: true });
});

setup('sign in the test fleet owner', async ({ page }) => {
  const a = login('fleetOwner');
  await page.goto(FLEET_URL);
  const welcome = page.getByRole('heading', { name: /Welcome back/i });
  await expect(welcome.or(page.getByRole('button', { name: 'Drivers' }).first())).toBeVisible({ timeout: 60_000 });
  if (await welcome.isVisible()) {
    await page.getByLabel('Email').fill(a.email);
    await page.locator('input[type="password"]').first().fill(a.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'Drivers' }).first()).toBeVisible({ timeout: 60_000 });
  mkdirSync(dirname(STATE.fleet), { recursive: true });
  await page.context().storageState({ path: STATE.fleet });
});

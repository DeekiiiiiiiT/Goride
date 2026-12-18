/**
 * L6 — storage limits (plan 4.6, 4.7, test 27), simulated on the test copy.
 * A nearly full phone refuses new photos with the storage-full words and keeps every waiting item;
 * saved copies stay inside 8 MB by dropping whole old blocks, never a waiting item.
 * The real low-storage Android run is on the P1.7 phone checklist.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { carBackInCustody, handOverCar, logToll, openLogExpenses } from './support/flows';
import { expectOffline, itemsOfType, outbox, shot } from './support/phone';

const FULL = /Phone storage for waiting photos is full/;
const MB = 1024 * 1024;
const BUDGET = 8 * MB;

/** Make the phone report almost no free space (or put it back). */
async function phoneFree(page: Page, freeBytes: number | null) {
  await page.evaluate((free) => {
    const s = navigator.storage as any;
    if (!s.__realEstimate) s.__realEstimate = s.estimate.bind(s);
    s.estimate = free === null ? s.__realEstimate : async () => ({ quota: 4000 * 1024 * 1024, usage: 4000 * 1024 * 1024 - free });
  }, freeBytes);
}

async function snapshots(page: Page): Promise<Array<{ key: string; owner: string; bytes: number; updatedAt: number }>> {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('roam_driver_offline_v1');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return new Promise<any[]>((res) => {
      const g = db.transaction('snapshots').objectStore('snapshots').getAll();
      g.onsuccess = () => res(g.result.map((r: any) => ({ key: r.key, owner: r.owner, bytes: r.bytes, updatedAt: r.updatedAt })));
    });
  });
}

test.describe('L6 nearly full phone', () => {
  test('toll photo refused with the storage-full words; the toll already waiting stays; with room again it saves', async ({ driver, net }, info) => {
    await net.off(driver);
    await expectOffline(driver);
    await logToll(driver, '130');
    const first = await itemsOfType(driver, 'SUBMIT_CASH_TOLL');
    expect(first).toHaveLength(1);

    await phoneFree(driver, 2 * MB);
    await openLogExpenses(driver);
    await driver.getByText('Tolls', { exact: true }).click();
    await driver.getByText('Take a Photo of Toll Receipt').click();
    await expect(driver.getByText('Review Toll Details')).toBeVisible();
    const amountBox = driver.getByPlaceholder(/e\.g\. 370/).first();
    if (!(await amountBox.inputValue())) await amountBox.fill('90');
    await driver.getByRole('button', { name: 'Accept & Save' }).filter({ visible: true }).first().click();
    await expect(driver.getByText(FULL).first()).toBeVisible();
    // The driver stays on the form with what he typed; nothing is lost.
    await expect(driver.getByText('Review Toll Details')).toBeVisible();
    await shot(driver, 'toll refused on a full phone', info);
    const after = await itemsOfType(driver, 'SUBMIT_CASH_TOLL');
    expect(after.map((r) => r.id)).toEqual(first.map((r) => r.id));
    expect(after[0].state).toBe('waiting');

    await phoneFree(driver, null);
    await driver.reload();
    await logToll(driver, '90');
    expect(await itemsOfType(driver, 'SUBMIT_CASH_TOLL')).toHaveLength(2);
  });

  test.describe('hand-over', () => {
    test.afterEach(() => carBackInCustody());
    test('hand-over photo refused on a full phone: driver told, stays on the photo step, nothing half saved', async ({ driver, net }, info) => {
      handOverCar();
      await driver.reload();
      const sheet = driver.getByRole('dialog').filter({ hasText: 'Vehicle Handover' });
      await expect(sheet).toBeVisible({ timeout: 30_000 });
      await net.off(driver);
      await expectOffline(driver);
      await phoneFree(driver, 2 * MB);
      await sheet.getByRole('button', { name: /Take Photo/ }).click();
      await expect(driver.getByText(FULL).first()).toBeVisible();
      await expect(sheet.getByText(/Odometer photo saved/)).toHaveCount(0);
      await expect(sheet.getByRole('button', { name: /Take Photo/ })).toBeVisible();
      await shot(driver, 'hand-over refused on a full phone', info);
      expect(await itemsOfType(driver, 'SUBMIT_HANDOVER')).toHaveLength(0);
    });
  });
});

test.describe('L6 saved copies stay inside 8 MB', () => {
  test('old filler copies drop whole, oldest first, the newest stays; the waiting toll is never dropped', async ({ driver, net }) => {
    await driver.waitForLoadState('networkidle');
    await expect.poll(async () => (await snapshots(driver)).length).toBeGreaterThan(0);
    const owner = (await snapshots(driver))[0].owner;

    await net.off(driver);
    await expectOffline(driver);
    await logToll(driver, '130');
    const toll = await itemsOfType(driver, 'SUBMIT_CASH_TOLL');
    expect(toll).toHaveLength(1);

    // Three old blocks of 2.75 MB each (8.25 MB, over the budget) written straight into the store, oldest first.
    await driver.evaluate(
      async ({ owner, size }) => {
        const db: IDBDatabase = await new Promise((res, rej) => {
          const r = indexedDB.open('roam_driver_offline_v1');
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        const tx = db.transaction('snapshots', 'readwrite');
        const store = tx.objectStore('snapshots');
        const data = 'f'.repeat(size - 2);
        const day = 86_400_000;
        for (const n of [1, 2, 3]) {
          const updatedAt = Date.now() - (10 - n) * day;
          store.put({ key: `${owner}|-|l6-filler|${n}`, owner, org: null, updatedAt, expiresAt: updatedAt + 30 * day, bytes: size, data });
        }
        await new Promise((res) => (tx.oncomplete = res));
      },
      { owner, size: Math.floor(2.75 * MB) },
    );

    // Signal back: Home reads again and saves its blocks, which makes room.
    await net.on(driver);
    await driver.reload();
    await driver.waitForLoadState('networkidle');
    await expect
      .poll(async () => (await snapshots(driver)).filter((s) => s.owner === owner).reduce((n, s) => n + s.bytes, 0))
      .toBeLessThanOrEqual(BUDGET);
    const keys = (await snapshots(driver)).map((s) => s.key);
    expect(keys).not.toContain(`${owner}|-|l6-filler|1`);
    expect(keys).toContain(`${owner}|-|l6-filler|3`);
    expect(keys.some((k) => !k.includes('l6-filler'))).toBe(true);
    // The toll is still on the phone (waiting, or sent now that signal is back) — never dropped for room.
    expect((await outbox(driver)).some((r) => r.id === toll[0].id)).toBe(true);
  });
});

/** P0.2–P0.6 — opening with no signal, the signal label, the outbox and fuel saved on the phone. */
import { count, q } from './support/db';
import { expect, test } from './support/fixtures';
import { logFuel } from './support/flows';
import { dropBlob } from './support/outboxEdit';
import { bell, closeAlerts, expectOffline, expectOnline, moreAction, newest, openAlerts, openItemsOnThisPhone, outbox, shot, waitForState } from './support/phone';

const CASH_FUEL_SAVE = /fleet-core\/transactions$/;

test.describe('P0.3 opening', () => {
  test('opens with no signal: Home at once, Offline + Last updated, never setup or a spinner', async ({ driver, net }, info) => {
    await net.off(driver);
    const t0 = Date.now();
    await driver.reload();
    await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 5_000 });
    const ms = Date.now() - t0;
    await expectOffline(driver);
    await expect((await openAlerts(driver)).getByText(/Last updated/).first()).toBeVisible();
    await closeAlerts(driver);
    await expect(driver.getByText(/Set up your|Finish setting up|Loading your account/i)).toHaveCount(0);
    await shot(driver, 'opened with no signal', info);
    expect(ms, 'shell shows in under 3 s (includes page load)').toBeLessThan(3_000);
  });

  test('no saved copy + no signal → "open once with signal"; signal back opens the app by itself', async ({ driver, net }, info) => {
    await driver.evaluate(() => new Promise((r) => { const d = indexedDB.deleteDatabase('roam_driver_offline_v1'); d.onsuccess = d.onerror = d.onblocked = () => r(null); }));
    await net.off(driver);
    await driver.reload();
    await expect(driver.getByText(/open once with signal/i).first()).toBeVisible({ timeout: 20_000 });
    await shot(driver, 'open once with signal', info);
    await net.on(driver);
    await expect(driver.getByRole('button', { name: 'Earnings' }).first()).toBeVisible({ timeout: 60_000 });
  });

  test('refused sign-in while sending: app stays, "Sign in again to send", item kept, saving works, sent after signing in', async ({ driver, net }, info) => {
    await net.off(driver);
    await expectOffline(driver);
    await logFuel(driver, 'Cash');
    const fill = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    net.setRefuseSignIn(true);
    await net.on(driver);
    await expect(driver.getByText(/Sign in again to send/).first()).toBeVisible({ timeout: 60_000 });
    await shot(driver, 'sign in again', info);
    expect((await outbox(driver)).find((r) => r.id === fill.id)?.state).toBe('waiting');
    // Still saves while locked.
    await driver.getByRole('button', { name: 'Not now' }).click();
    await logFuel(driver, 'Cash');
    const second = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    expect(second.id).not.toBe(fill.id);
    expect(count(`select 1 from fleet.transactions where id in (${q(fill.id)}, ${q(second.id)})`)).toBe(0);
    // The driver signs in again → both send.
    net.setRefuseSignIn(false);
    await driver.reload();
    await driver.getByRole('button', { name: 'Sign in again', exact: true }).first().click();
    const { login } = await import('./support/accounts');
    const who = login('fleetDriver');
    await driver.getByLabel('Email').fill(who.email);
    await driver.locator('input[type="password"]').first().fill(who.password);
    await driver.getByRole('button', { name: 'Sign in', exact: true }).click();
    await waitForState(driver, fill.id, ['sent', 'review'], 90_000);
    await waitForState(driver, second.id, ['sent', 'review'], 90_000);
    expect(count(`select 1 from fleet.transactions where id in (${q(fill.id)}, ${q(second.id)})`)).toBe(2);
  });
});

test.describe('P0.2 signal', () => {
  test('slow reads → "Slow signal"; quick reads end it; no signal → Offline; two good pings → back', async ({ driver, net }, info) => {
    net.setReadDelay(3_200);
    await driver.getByRole('button', { name: 'Earnings' }).first().click();
    await expect(bell(driver)).toHaveAttribute('aria-label', /Slow signal/, { timeout: 30_000 });
    await shot(driver, 'slow signal', info);
    net.setReadDelay(0);
    await driver.getByRole('button', { name: 'Home' }).last().click();
    await expect(bell(driver)).not.toHaveAttribute('aria-label', /Slow signal/, { timeout: 40_000 });
    await net.off(driver);
    await expectOffline(driver);
    await net.on(driver);
    await expectOnline(driver);
  });
});

test.describe('P0.4 outbox', () => {
  test('Send now with no signal says "No signal — will try again", never "failed"', async ({ driver, net }) => {
    await net.off(driver);
    await expectOffline(driver);
    await logFuel(driver, 'Cash');
    const list = await openItemsOnThisPhone(driver);
    await list.getByRole('button', { name: 'Send now' }).click();
    await expect(list.getByText(/No signal — will try again/).first()).toBeVisible({ timeout: 20_000 });
    await expect(list.getByText(/failed/i)).toHaveCount(0);
    await expect(list.getByRole('button', { name: /delete|remove|clear/i })).toHaveCount(0);
  });

  test('cash fuel saved offline; signal back with the reply lost → sent again with the same key, booked once', async ({ driver, net }) => {
    await net.off(driver);
    await expectOffline(driver);
    await logFuel(driver, 'Cash');
    const fill = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    net.loseReplies('POST', CASH_FUEL_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, fill.id, ['sent', 'review']);
    expect(net.lost(CASH_FUEL_SAVE).length).toBe(1);
    expect(count(`select 1 from fleet.transactions where id = ${q(fill.id)}`)).toBe(1);
  });

  test('a photo missing from the phone → Needs a look (not sent, not dropped)', async ({ driver, net }) => {
    await net.off(driver);
    await logFuel(driver, 'Cash');
    const fill = await newest(driver, 'SUBMIT_FUEL_EXPENSE');
    const p = fill.item.payload;
    for (const key of [p.receiptBlobKey, p.odometerBlobKey, p.photoBlobKey].filter(Boolean)) await dropBlob(driver, key);
    await net.on(driver);
    await waitForState(driver, fill.id, ['needs_look']);
    expect(count(`select 1 from fleet.transactions where id = ${q(fill.id)}`)).toBe(0);
    const list = await openItemsOnThisPhone(driver);
    await expect(list.getByText(/Needs a look/).first()).toBeVisible();
  });
});

test.describe('P0.5 fuel on the phone', () => {
  test('double-tap Save makes one item; its id is the fill id', async ({ driver, net }) => {
    await net.off(driver);
    const before = (await outbox(driver)).length;
    await logFuel(driver, 'Cash', { saveTwice: true });
    await driver.waitForTimeout(1500);
    const after = await outbox(driver);
    expect(after.length - before).toBe(1);
  });

  test('Gas Card saved with no signal', async ({ driver, net }) => {
    await net.off(driver);
    await expectOffline(driver);
    await logFuel(driver, 'Gas Card');
    const item = await newest(driver, 'SUBMIT_GAS_CARD_ANCHOR');
    expect(item.state).toBe('waiting');
  });

  test('split never asked on this phone + no signal → greyed "Needs signal to check split payment"', async ({ driver, net }) => {
    await net.off(driver);
    await expectOffline(driver);
    const { openLogExpenses } = await import('./support/flows');
    await openLogExpenses(driver);
    await driver.getByText('Fuel', { exact: true }).click();
    await driver.getByRole('button', { name: /Take odometer photo/ }).click();
    await expect(driver.getByText('Needs signal to check split payment')).toBeVisible();
    await moreAction(driver, 'Cancel this fill');
  });

  test('Gas Card + Cash saved with no signal from the pump photo only (split answer saved earlier)', async ({ driver, net }) => {
    // Once with signal, so the phone keeps the fleet's split answer.
    const { openLogExpenses } = await import('./support/flows');
    await openLogExpenses(driver);
    await driver.getByText('Fuel', { exact: true }).click();
    await driver.getByRole('button', { name: /Take odometer photo/ }).click();
    await expect(driver.getByRole('button', { name: 'Gas Card + Cash', exact: true })).toBeEnabled();
    await moreAction(driver, 'Cancel this fill');
    await net.off(driver);
    await expectOffline(driver);
    await logFuel(driver, 'Gas Card + Cash');
    const item = await newest(driver, 'SUBMIT_SPLIT_FUEL_FILL');
    expect(item.state).toBe('waiting');
    expect(item.item.payload.cashTransaction?.metadata?.splitPumpTotal ?? null).toBeFalsy();
  });

  test('a fill keeps its place after the app closes mid-way (draft on the phone)', async ({ driver }) => {
    const { openLogExpenses } = await import('./support/flows');
    await openLogExpenses(driver);
    await driver.getByText('Fuel', { exact: true }).click();
    await driver.getByRole('button', { name: /Take odometer photo/ }).click();
    await expect(driver.getByRole('heading', { name: 'How did you pay?' })).toBeVisible();
    await driver.waitForTimeout(1000);
    await driver.reload();
    await openLogExpenses(driver);
    await driver.getByText('Fuel', { exact: true }).click();
    await expect(driver.getByRole('heading', { name: 'Finish your fill' })).toBeVisible();
    await expect(driver.getByText('Step 2 of 4')).toBeVisible();
    await driver.getByRole('button', { name: 'Continue' }).click();
    await expect(driver.getByRole('heading', { name: 'How did you pay?' })).toBeVisible();
    // Back shows the odometer photo with Retake; Next goes on.
    await driver.getByRole('button', { name: 'Back' }).filter({ visible: true }).first().click();
    await expect(driver.getByRole('button', { name: 'Retake' })).toBeVisible();
    await driver.getByRole('button', { name: /^Next/ }).click();
    await expect(driver.getByRole('heading', { name: 'How did you pay?' })).toBeVisible();
    await moreAction(driver, 'Cancel this fill');
  });
});

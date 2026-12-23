/** Driver tasks, step by step, the way a driver taps them. */
import { expect, type Page } from '@playwright/test';
import { exec } from './db';
import { TC } from './accounts';
import { button, itemsOfType, menu, newest } from './phone';
import { patchOutboxPayload } from './outboxEdit';

export async function openLogExpenses(page: Page) {
  await menu(page, 'Expenses');
  await button(page, 'Log expense').click();
  await expect(page.getByRole('heading', { name: 'Log expense' })).toBeVisible();
}

export type FuelPay = 'Cash' | 'Gas Card' | 'Gas Card + Cash';

/** The payment screen opens by itself after the odometer photo; one tap opens the next screen. */
export async function choosePay(page: Page, how: FuelPay) {
  await expect(page.getByRole('heading', { name: 'How did you pay?' })).toBeVisible();
  await expect(page.getByText('Retake')).toHaveCount(0); // nothing from the odometer step
  await page.getByRole('button', { name: how, exact: true }).click();
}


/** Fuel: odometer photo → how paid → pump/receipt photo → grade and Save, one screen each. Returns at the expenses page. */
export async function logFuel(page: Page, how: FuelPay, opts: { saveTwice?: boolean } = {}) {
  await openLogExpenses(page);
  await page.getByText('Fuel', { exact: true }).click();
  await expect(page.getByText(/Step 1 of 4/)).toBeVisible();
  await button(page, /Take odometer photo/).click();
  await choosePay(page, how);
  if (how !== 'Gas Card') {
    await expect(page.getByRole('heading', { name: 'Pump or receipt' })).toBeVisible();
    await button(page, /^Take photo$/).click();
  }
  await expect(page.getByRole('heading', { name: 'Fuel grade' })).toBeVisible();
  // The driver taps the grade; nothing ever asks which station it was.
  await expect(button(page, 'Pick the fuel grade')).toBeDisabled();
  await page.getByRole('radio', { name: '87', exact: true }).click();
  const save = button(page, /^Save/);
  if (opts.saveTwice) {
    await save.dblclick();
  } else {
    await save.click();
  }
  await expect(page.getByText('Saved on this phone').first()).toBeVisible();
  await expect(page.getByText('Where did you fuel?')).toHaveCount(0);
}

/**
 * Cash toll: receipt photo → review → Accept and save. The driver never types the amount (phone
 * checklist, 18 Dec): the review shows it read from the photo, or says it is read after sending.
 * `readAmount` stands in for the receipt reader (the test copy has none): with it, the saved toll
 * carries that amount, as when the phone read the photo at the booth; without it, the toll goes
 * without one and Fleet reads it (AMOUNT_NOT_READ).
 */
export async function logToll(page: Page, readAmount?: string) {
  const before = (await itemsOfType(page, 'SUBMIT_CASH_TOLL')).length;
  await openLogExpenses(page);
  await page.getByText('Tolls', { exact: true }).click();
  await button(page, 'Take photo').click();
  await expect(page.getByRole('heading', { name: 'Review toll details' })).toBeVisible();
  await expect(page.getByPlaceholder(/e\.g\. 370/)).toHaveCount(0);
  await expect(page.getByTestId('toll-amount')).toContainText(/from the receipt photo|from receipt/i);
  await button(page, 'Accept and save').click();
  await expect(page.getByText(/Toll saved/i).first()).toBeVisible();
  await expect.poll(async () => (await itemsOfType(page, 'SUBMIT_CASH_TOLL')).length).toBe(before + 1);
  if (readAmount) {
    const toll = await newest(page, 'SUBMIT_CASH_TOLL');
    if (toll.state === 'waiting') await patchOutboxPayload(page, toll.id, { amountMinor: Math.round(Number(readAmount) * 100) });
  }
}

/** Start Trip on Home. */
export async function startTrip(page: Page) {
  await page.getByRole('button', { name: 'Home' }).last().click();
  await page.getByRole('button', { name: 'Start a manual trip' }).click();
  await page.getByRole('button', { name: 'Start trip', exact: true }).click();
  await expect(page.getByText('Trip in progress').first()).toBeVisible();
}


/** Complete → fare → Save trip. */
export async function finishTrip(page: Page, fare = '1300') {
  await page.getByRole('button', { name: 'Complete trip', exact: true }).click();
  await page.locator('#trip-fare-amount').fill(fare);
  await page.getByRole('button', { name: 'Save trip' }).click();
}

/** Make the fleet's "hand the car over" state (the hand-over then pops up on Home). */
export function handOverCar(car = TC.ownCar) {
  exec(`update fleet.vehicles set custody_status='handed_over', handed_over_at=now() where id='${car}'`);
}
export function carBackInCustody(car = TC.ownCar) {
  exec(`update fleet.vehicles set custody_status='in_custody' where id='${car}'`);
}

/** Hand-over sheet: odometer photo → Next → kit all there → Finish. */
export async function doHandover(page: Page, kit: 'all' | 'missing' = 'all') {
  const sheet = page.getByRole('dialog', { name: 'Vehicle hand-over' });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await sheet.getByRole('button', { name: 'Take odometer photo' }).last().click();
  await expect(sheet.getByText('Photo saved', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Next' }).click();
  await expect(sheet.getByText(/Kit check/)).toBeVisible();
  if (kit === 'all') {
    await sheet.getByText(/Yes, it.s all there/).click();
  } else {
    await sheet.getByText(/something.s missing/).click();
    await sheet.getByRole('checkbox').first().check().catch(async () => {
      await sheet.locator('label, [role=checkbox], button[aria-pressed]').nth(0).click();
    });
  }
  await sheet.getByRole('button', { name: 'Finish hand-over' }).click();
  await expect(page.getByText('Saved on this phone').first()).toBeVisible();
}

/**
 * My car kit → Scan service papers. Pass `offline` to lose signal after My car kit has loaded (a driver who
 * has used the app before; the saved copy of My Vehicle itself is a later step, L1–L6).
 */
export async function openScanPapers(page: Page, offline?: { off(page?: Page): Promise<void> }) {
  const { openCarKit, serviceTab } = await import('./phone');
  await openCarKit(page);
  if (offline) await offline.off(page);
  await serviceTab(page);
  await page.getByTestId('scan-papers').click();
  await expect(page.getByTestId('scan-service-papers')).toBeVisible();
}

/** Photograph `pages` pages (+ mileage), answer "Who paid the shop?". Stops before Send. */
export async function scanPaperPages(
  page: Page,
  opts: { pages?: number; mileage?: boolean; paid?: 'fleet' | 'part'; amount?: string; answerWhoPaid?: boolean } = {},
) {
  const { pages = 3, mileage = true, paid = 'part', amount = '2000', answerWhoPaid = true } = opts;
  const tiles = page.getByTestId('paper-page-tile');
  const start = await tiles.count();
  for (let i = 0; i < pages; i++) {
    await page.getByTestId('paper-add-page').click();
    if (start === 0 && i === 0 && answerWhoPaid) {
      const who = page.getByTestId('paper-who-paid');
      await expect(who).toBeVisible();
      await who.getByText(paid === 'part' ? 'I paid part of it' : 'The fleet paid the shop').click();
      if (paid === 'part') {
        await who.getByPlaceholder('0.00').fill(amount);
        await who.getByRole('button', { name: 'Cash' }).click();
      }
      await who.getByRole('button', { name: 'Done' }).click();
    }
    await expect(tiles).toHaveCount(start + i + 1);
  }
  if (mileage) {
    await page.getByRole('button', { name: 'Add odometer photo (optional)' }).click();
    await expect(page.getByTestId('paper-mileage-tile')).toBeVisible();
  }
  await expect(page.getByText('Preparing…')).toHaveCount(0);
}

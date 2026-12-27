import { expect, test } from '@playwright/test';
import { standIn } from './plug-stand-in';

for (const signedIn of [false, true]) {
  test(`every switch off, signed ${signedIn ? 'in' : 'out'}: paused, with a way on`, async ({ page }) => {
    await standIn(page, { flagsOff: true, persist: signedIn });
    for (const path of ['/go', '/routes/x', '/add', '/garage']) {
      await page.goto(`/#${path}`);
      await expect(page.getByRole('heading', { name: 'Paused for now' })).toBeVisible();
    }
    // Looking around and Help never have a switch.
    for (const path of ['/nearby', '/sos']) { await page.goto(`/#${path}`); await expect(page.locator('h1').first()).toBeVisible(); await expect(page.getByRole('heading', { name: 'Paused for now' })).toHaveCount(0); }
    await page.goto('/#/garage');
    await page.getByRole('button', { name: 'Go to Me' }).click();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button')).toHaveText([/Nearby/, /Go/, /Help/, /Me/]);
  });
}

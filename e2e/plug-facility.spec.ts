import { expect, test } from '@playwright/test';
import { standIn } from './plug-stand-in';

test('looking for a restroom: the nearest first, and a gas station that has one says so', async ({ page }) => {
  await standIn(page);
  await page.goto('/#/nearby');
  await page.getByRole('button', { name: 'Restroom' }).click();
  const rows = page.locator('[data-live-row=place]');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Near Restroom');
  await expect(rows.nth(1)).toContainText('Restroom here');
  await rows.nth(1).click();
  await expect(page).toHaveURL(/places\/st_live/);
  await expect(page.getByRole('region', { name: 'Also here' })).toContainText('Restroom');
});

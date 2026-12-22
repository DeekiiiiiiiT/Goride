import { expect, test } from './support/fixtures';
import { startTrip } from './support/flows';

test('a manual trip survives the app closing; Cancel goes back to Home', async ({ driver }) => {
  await startTrip(driver);
  await driver.waitForTimeout(1_000);
  await driver.reload();
  await expect(driver.getByText('Trip in progress').first()).toBeVisible();
  await driver.getByRole('button', { name: 'Cancel trip', exact: true }).click();
  await driver.getByRole('button', { name: 'Yes, cancel trip' }).click();
  await expect(driver.getByText('Trip in progress')).toHaveCount(0);
  await expect(driver.getByRole('button', { name: 'Start trip', exact: true })).toHaveCount(0);
  await expect(driver.getByRole('button', { name: 'Start a manual trip' })).toBeVisible();
});

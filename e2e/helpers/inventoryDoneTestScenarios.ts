/**
 * Shared Playwright steps for inventory done-tests 1–18.
 */
import { expect, type Page } from '@playwright/test';
import {
  gotoDriverCarKit,
  gotoFleetInventory,
  saveLiveScreenshot,
  INV_DONE_ORG,
} from './inventoryDoneTestCore';
import {
  balanceQty,
  execInventoryDb,
  movementCount,
  movementQtySum,
  queryInventoryDb,
  stockValueJmd,
  latestMovementId,
  driverReportCount,
  approvalStatusForItem,
  roadClearanceBlockCount,
  itemId,
  kitTemplateLineCount,
  vestComplianceMissingCount,
  approvalIdForItem,
  latestIntegrityAlertId,
  INV_DONE_DT09_OFFER_ID,
} from './inventoryDoneTestDb';
import {
  INV_DONE_APPROVER_EMAIL,
  INV_DONE_OWNER_EMAIL,
  INV_DONE_VIEWER_EMAIL,
  INV_DONE_VEHICLE_1,
  INV_DONE_VEHICLE_2,
  seedInventoryDriverSession,
  seedInventoryFleetSession,
} from './inventoryDoneTestAuth';
import {
  acceptDeliveryOfferAsDriver,
  assertPhaseBlocked,
  driverKitCheckAllPresent,
  inventoryDoneTestFetch,
} from './inventoryDoneTestApi';

const VEH1 = INV_DONE_VEHICLE_1;
const VEH2 = INV_DONE_VEHICLE_2;

function receiveSku(org: string, sku: string, qty: number, unitCost: number, idem: string) {
  execInventoryDb(`
    SELECT fleet.inv_receive(
      '${org}',
      jsonb_build_object('location_id', (SELECT id FROM fleet.inv_location WHERE organization_id = '${org}' AND lower(code) = 'main')),
      jsonb_build_array(jsonb_build_object(
        'item_id', (SELECT id FROM fleet.inv_item WHERE organization_id = '${org}' AND sku = '${sku}'),
        'location_id', (SELECT id FROM fleet.inv_location WHERE organization_id = '${org}' AND lower(code) = 'main'),
        'qty', ${qty}, 'unit_price', ${unitCost}, 'unit_cost', ${unitCost}
      )),
      '[]'::jsonb,
      '${idem.replace(/'/g, "''")}'
    );
  `);
}

/** Puts stock in a car (receive into MAIN, then issue to the car) so the driver sees it "in the car". */
function putInCar(org: string, sku: string, vehicleId: string, idem: string) {
  receiveSku(org, sku, 1, 1200, `${idem}-rcv`);
  execInventoryDb(`
    SELECT fleet.inv_issue_to_vehicles(
      '${org}',
      (SELECT id FROM fleet.inv_location WHERE organization_id = '${org}' AND lower(code) = 'main'),
      jsonb_build_array(jsonb_build_object(
        'item_id', (SELECT id FROM fleet.inv_item WHERE organization_id = '${org}' AND sku = '${sku}'),
        'qty', 1
      )),
      ARRAY['${vehicleId}'],
      false,
      false,
      '${idem.replace(/'/g, "''")}-issue'
    );
  `);
}

async function waitPhaseFlag(path: string, wantOk: boolean) {
  await expect.poll(
    async () => {
      const res = await inventoryDoneTestFetch(path, { method: 'GET' });
      return wantOk ? res.status !== 403 : res.status === 403;
    },
    { timeout: 45_000, intervals: [2000, 3000, 5000] },
  ).toBe(true);
}

export async function runDoneTest01(page: Page) {
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page);
  await page.getByRole('button', { name: /^Receive$/i }).first().click();
  await expect(page.getByRole('heading', { name: /Receive stock/i })).toBeVisible({ timeout: 60_000 });
  await page.locator('#in4-receive-first-item').selectOption({ label: 'Tyre pump' });
  await page.locator('#receive-line-0-qty').fill('2');
  const priceInput = page.locator('#receive-line-0-price');
  await priceInput.fill('6500');
  await saveLiveScreenshot(page, 'inventory_asset_management_receive_dialog');
  await page.getByRole('button', { name: /^Receive$/i }).last().click();
  await expect.poll(() => balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP'), { timeout: 30_000 }).toBe(2);
  expect(stockValueJmd(INV_DONE_ORG, 'ZZ-TEST-PUMP')).toBeGreaterThanOrEqual(13000);
  expect(movementCount(INV_DONE_ORG, 'RECEIVE')).toBeGreaterThanOrEqual(1);
}

export async function runDoneTest02(page: Page) {
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-PUMP', 2, 6500, 'dt02-pre');
  const before = balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP');
  expect(before).toBe(2);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'vehicle-kits');
  await page.getByRole('tab', { name: /^Matrix$/i }).click();
  // Completion audit IV-09: a Missing cell opens the Issue dialog with that line ticked (it never posts by itself).
  await page.getByRole('button', { name: /^Missing: Tyre pump on / }).first().click();
  await expect(page.getByRole('heading', { name: /Issue to cars/i })).toBeVisible({ timeout: 30_000 });
  expect(balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP')).toBe(2);
  await saveLiveScreenshot(page, 'inventory_asset_management_issue_dialog');
  await page.getByRole('button', { name: /^Issue 1 line$/ }).click();
  await expect.poll(() => balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP'), { timeout: 30_000 }).toBe(1);
  expect(movementQtySum(INV_DONE_ORG, 'ISSUE')).toBeLessThanOrEqual(-1);
}

export async function runDoneTest03(page: Page) {
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-PUMP', 2, 6500, 'dt03-pre');
  execInventoryDb(`
    SELECT fleet.inv_issue_to_vehicles(
      '${INV_DONE_ORG}',
      (SELECT id FROM fleet.inv_location WHERE organization_id = '${INV_DONE_ORG}' AND lower(code) = 'main'),
      jsonb_build_array(jsonb_build_object(
        'item_id', (SELECT id FROM fleet.inv_item WHERE organization_id = '${INV_DONE_ORG}' AND sku = 'ZZ-TEST-PUMP'),
        'qty', 1
      )),
      ARRAY['${VEH1}']::text[],
      true,
      false,
      'dt03-issue'
    );
  `);
  expect(balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP')).toBe(1);
  const movId = latestMovementId(INV_DONE_ORG, 'ISSUE');
  expect(movId).not.toBe('');
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'movements');
  // Each movement row has its own Reverse button (completion audit IV-14 Movements rebuild).
  await page.locator('[data-testid="movement-row"][data-type="issue"]').first().getByRole('button', { name: 'Reverse' }).click();
  await page.locator('#reverse-reason').fill('Done-test 03 reversal reason');
  await page.locator('[data-stitch-data-stitch-id="confirm-reversal-btn"]').click();
  await expect.poll(() => movementCount(INV_DONE_ORG, 'REVERSE'), { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  await expect.poll(() => balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP'), { timeout: 30_000 }).toBe(2);
  expect(movementCount(INV_DONE_ORG, 'ISSUE')).toBeGreaterThanOrEqual(1);
  await saveLiveScreenshot(page, 'inventory_asset_management_movements_tab');
}

export async function runDoneTest04(page: Page) {
  // Write-off approvals were removed in the 5 Nov cut-down: a write-off posts straight away.
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-PUMP', 2, 6500, 'dt04-rcv');
  const stockBefore = balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP');
  expect(stockBefore).toBe(2);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'stock');
  await page.getByRole('button', { name: 'Tyre pump', exact: true }).first().click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await page.locator('[data-stitch-data-stitch-id="tab-writeoff"]').click();
  await expect(page.getByRole('heading', { name: /Write off stock/i })).toBeVisible({ timeout: 60_000 });
  await page.locator('#custody-reason').selectOption('damaged');
  await saveLiveScreenshot(page, 'inventory_asset_management_approval_review_drawer');
  await page.getByRole('button', { name: /^Write off \d/i }).click();
  await expect.poll(() => balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP'), { timeout: 30_000 }).toBe(stockBefore - 1);
}

export async function runDoneTest05(page: Page) {
  const before = driverReportCount(INV_DONE_ORG, 'missing');
  // Only items that are in the car offer "Report a problem" (missing ones are already known to the fleet).
  putInCar(INV_DONE_ORG, 'ZZ-TEST-TRI', VEH1, 'dt05-tri');
  await seedInventoryDriverSession(page);
  await gotoDriverCarKit(page);
  await page.getByRole('button', { name: /Report a problem/i }).first().click();
  await page.getByRole('radio', { name: /Missing/i }).click();
  // Cockpit redesign: the photo is optional and opens the camera, so this check sends without one.
  await page.getByRole('button', { name: /Send report/i }).click();
  await expect.poll(() => driverReportCount(INV_DONE_ORG, 'missing'), { timeout: 60_000 }).toBe(before + 1);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'alerts');
  await expect(page.locator('text=/driver reports Warning triangle missing/i >> visible=true').first()).toBeVisible({ timeout: 60_000 });
  await saveLiveScreenshot(page, 'inventory_asset_management_alerts_tab');
  await seedInventoryDriverSession(page);
  await gotoDriverCarKit(page);
  await expect(page.getByText(/Reported/i).first()).toBeVisible({ timeout: 30_000 });
}

/**
 * Waits until no request has been in flight for quietMs. waitForLoadState('networkidle') can't do this:
 * once the page has loaded it returns at once, even while the kit is still reloading for the driver's car.
 * Best effort: after timeoutMs it carries on (a slow poll must not fail the test by itself).
 */
function trackNetwork(page: Page) {
  let inFlight = 0;
  let lastChange = Date.now();
  const started = () => {
    inFlight++;
    lastChange = Date.now();
  };
  const ended = () => {
    inFlight = Math.max(0, inFlight - 1);
    lastChange = Date.now();
  };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return {
    async quiet(quietMs = 1_000, timeoutMs = 20_000) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end && (inFlight > 0 || Date.now() - lastChange < quietMs)) {
        await page.waitForTimeout(100);
      }
    },
    stop() {
      page.off('request', started);
      page.off('requestfinished', ended);
      page.off('requestfailed', ended);
    },
  };
}

export async function runDoneTest06(page: Page) {
  const before = driverReportCount(INV_DONE_ORG, 'missing');
  // Only items that are in the car offer "Report a problem" (missing ones are already known to the fleet).
  putInCar(INV_DONE_ORG, 'ZZ-TEST-TRI', VEH1, 'dt06-tri');
  await seedInventoryDriverSession(page);
  const network = trackNetwork(page);
  await gotoDriverCarKit(page);
  // Go offline only once the kit has loaded; cutting the network mid-load shows "Couldn't load your kit".
  const reportButton = page.getByRole('button', { name: /Report a problem/i }).first();
  await expect(reportButton).toBeVisible({ timeout: 60_000 });
  // The service card loads after the kit; wait for every request to finish so the kit isn't caught mid-refresh.
  // It has its own tab; the report button is back on the Kit tab.
  await page.getByRole('tab', { name: /^Service/ }).click();
  await expect(page.getByTestId('service-card')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('tab', { name: /^Kit/ }).click();
  // The kit loads once, then again for the driver's car when the check-in answer comes back.
  await network.quiet();
  network.stop();
  await expect(reportButton).toBeVisible({ timeout: 30_000 });
  await page.context().setOffline(true);
  await reportButton.click();
  await page.getByRole('radio', { name: /Missing/i }).click();
  // No signal: the report is saved on the phone (one item key) and sends by itself when signal is back.
  await page.getByRole('button', { name: /Save on this phone/i }).click();
  await expect(page.getByText(/Saved on this phone/i).first()).toBeVisible({ timeout: 30_000 });
  expect(driverReportCount(INV_DONE_ORG, 'missing')).toBe(before);
  await page.context().setOffline(false);
  await expect.poll(() => driverReportCount(INV_DONE_ORG, 'missing'), { timeout: 90_000 }).toBe(before + 1);
  expect(driverReportCount(INV_DONE_ORG, 'missing')).toBe(before + 1);
  await saveLiveScreenshot(page, 'report_sent_offline_queued', false);
}

export async function runDoneTest07(page: Page) {
  execInventoryDb(`
    INSERT INTO fleet.inv_driver_report (
      organization_id, report_no, vehicle_id, item_id, issue, status, photo_paths
    )
    SELECT
      '${INV_DONE_ORG}',
      'R-DT07-' || substr(md5(random()::text), 1, 6),
      '${VEH1}',
      (SELECT id FROM fleet.inv_item WHERE organization_id = '${INV_DONE_ORG}' AND sku = 'ZZ-TEST-TRI'),
      'missing', 'sent', ARRAY['e2e/photo.jpg']
    WHERE NOT EXISTS (
      SELECT 1 FROM fleet.inv_driver_report
      WHERE organization_id = '${INV_DONE_ORG}' AND status = 'sent' AND issue = 'missing'
    );
  `);
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-TRI', 1, 1200, 'dt07-fix');
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'alerts');
  // Driver reports show in Alerts (IV-11); the detail panel opens the report.
  await page.getByTestId('alert-card').filter({ hasText: /driver reports/i }).first().click();
  await page.getByRole('button', { name: 'Open record' }).last().click();
  await page.getByRole('radio', { name: /no stock used/i }).click();
  await page.locator('#driver-message-input').fill('Fixed during done-test 07');
  await page.getByRole('button', { name: /Send & mark fixed/i }).click();
  await expect.poll(
    () => queryInventoryDb(`SELECT count(*)::text FROM fleet.inv_driver_report WHERE organization_id = '${INV_DONE_ORG}' AND status = 'fixed'`),
    { timeout: 60_000 },
  ).not.toBe('0');
  await seedInventoryDriverSession(page);
  await gotoDriverCarKit(page);
  // The news waits in the bell; it never pushes the kit down.
  await expect(page.getByTestId('alerts-bell')).toHaveAttribute('aria-label', /[1-9]\d* new/, { timeout: 60_000 });
  await page.getByTestId('alerts-bell').click();
  await expect(page.getByTestId('alerts-list').getByText(/reports? fixed by the fleet/i)).toBeVisible({ timeout: 30_000 });
  await saveLiveScreenshot(page, 'my_car_kit_vehicle_checklist', false);
}

export async function runDoneTest08(page: Page) {
  const linesBefore = kitTemplateLineCount(INV_DONE_ORG);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'vehicle-kits');
  // The kit editor opens from "Open kit" in Your kits (inventory Rev 57, 3 Dec).
  await page.getByTestId('kit-open').first().click();
  await page.getByRole('button', { name: /^Add item$/i }).click();
  await page.getByTestId('kit-item-picker').getByText(/Reflective vest/i).first().click();
  await saveLiveScreenshot(page, 'inventory_asset_management_kit_template_editor');
  // Save kit saves the list and moves every car on the kit straight away (no "Move 2 cars" question since Rev 57).
  await page.getByRole('button', { name: /^Save kit$/i }).click();
  await expect(page.getByTestId('kit-saved')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => kitTemplateLineCount(INV_DONE_ORG), { timeout: 60_000 }).toBe(linesBefore + 1);
  await expect.poll(() => vestComplianceMissingCount(INV_DONE_ORG, VEH1), { timeout: 60_000 }).toBe(1);
  await expect.poll(() => vestComplianceMissingCount(INV_DONE_ORG, VEH2), { timeout: 60_000 }).toBe(1);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'vehicle-kits');
  await page.getByRole('tab', { name: /^Matrix$/i }).click();
  await expect(
    page.locator('[data-stitch-data-stitch-id="matrix-container"]').getByText(/Reflective vest|vest/i).first(),
  ).toBeVisible({ timeout: 60_000 });
  await seedInventoryDriverSession(page);
  await gotoDriverCarKit(page);
  await expect(page.getByText(/Reflective vest|vest/i).first()).toBeVisible({ timeout: 60_000 });
}

export async function runDoneTest09(page: Page) {
  expect(roadClearanceBlockCount(INV_DONE_ORG, VEH1)).toBeGreaterThan(0);
  const blocked = await acceptDeliveryOfferAsDriver(INV_DONE_DT09_OFFER_ID);
  expect(blocked.status).toBe(409);
  expect(JSON.stringify(blocked.body)).toMatch(/road_clearance_blocked/i);
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-TRI', 2, 1200, 'dt09-stock');
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-PUMP', 1, 6500, 'dt09-pump');
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-EXT', 2, 8000, 'dt09-ext');
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'vehicle-kits');
  // Cards view → car 1 → Issue missing ticks every missing item line the store covers (IV-07).
  await page.getByRole('tab', { name: /^Cards$/i }).click();
  await page.locator('div').filter({ hasText: /^TEST-001/ }).getByRole('button', { name: 'Issue missing' }).first().click();
  await page.getByRole('button', { name: /^Issue \d+ lines?$/ }).click();
  await expect.poll(() => roadClearanceBlockCount(INV_DONE_ORG, VEH1), { timeout: 60_000 }).toBe(0);
  const cleared = await acceptDeliveryOfferAsDriver(INV_DONE_DT09_OFFER_ID);
  expect(cleared.status).toBe(200);
  await saveLiveScreenshot(page, 'inventory_asset_management_vehicle_kits_tab');
}

export async function runDoneTest10(page: Page) {
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page);
  await expect(page.getByRole('button', { name: /^Purchasing$/i })).toHaveCount(0);
  // Purchase orders were removed in the 5 Nov cut-down (route gone); only the assets phase gate remains.
  // Since the cut-down, Assets is always on (no phase gate): the route answers for an owner.
  const onAssets = await inventoryDoneTestFetch('/assets');
  expect(onAssets.status).toBe(200);
  await saveLiveScreenshot(page, 'inventory_asset_management_overview');
}

export async function runDoneTest11(page: Page) {
  const before = movementCount(INV_DONE_ORG, 'RECEIVE');
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page);
  await page.getByRole('button', { name: /^Receive$/i }).first().click();
  await page.locator('#in4-receive-first-item').selectOption({ label: 'Tyre pump' });
  await page.locator('#receive-line-0-qty').fill('1');
  const submit = page.getByRole('button', { name: /^Receive$/i }).last();
  await submit.dblclick();
  await expect.poll(() => movementCount(INV_DONE_ORG, 'RECEIVE'), { timeout: 30_000 }).toBe(before + 1);

  let abortedOnce = false;
  await page.route('**/functions/v1/fleet-core/**/inventory/**', (route) => {
    if (!abortedOnce && route.request().method() === 'POST') {
      abortedOnce = true;
      return route.abort('failed');
    }
    return route.continue();
  });
  await page.getByRole('button', { name: /^Receive$/i }).first().click();
  await page.locator('#in4-receive-first-item').selectOption({ label: 'Tyre pump' });
  await page.locator('#receive-line-0-qty').fill('1');
  await page.getByRole('button', { name: /^Receive$/i }).last().click();
  await expect.poll(() => movementCount(INV_DONE_ORG, 'RECEIVE'), { timeout: 30_000 }).toBe(before + 1);
}

export async function runDoneTest12(page: Page) {
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-PUMP', 2, 6500, 'dt12-pre');
  const stockBefore = balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP');
  const countBefore = movementCount(INV_DONE_ORG, 'COUNT');
  expect(stockBefore).toBe(2);
  execInventoryDb(`UPDATE public.platform_feature_flags SET enabled = true WHERE name = 'fleet_inventory_phase7_counts'`);
  await waitPhaseFlag('/counts', true);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'counts');
  await page.getByRole('button', { name: /Start count|New count/i }).first().click();
  await saveLiveScreenshot(page, 'inventory_asset_management_counts_tab');
  const countedInput = page.locator('input[type="number"], input[inputmode="numeric"]').first();
  await countedInput.fill(String(stockBefore - 1));
  await page.getByRole('button', { name: /Submit Count/i }).click();
  await seedInventoryFleetSession(page, INV_DONE_APPROVER_EMAIL);
  await gotoFleetInventory(page, 'counts');
  await page.getByRole('button', { name: /Approve & update stock/i }).click();
  await expect.poll(() => balanceQty(INV_DONE_ORG, 'ZZ-TEST-PUMP'), { timeout: 60_000 }).toBe(stockBefore - 1);
  await expect.poll(() => movementCount(INV_DONE_ORG, 'COUNT'), { timeout: 60_000 }).toBe(countBefore + 1);
}

export async function runDoneTest13(page: Page) {
  receiveSku(INV_DONE_ORG, 'ZZ-TEST-DASH', 1, 45998.85, 'dt13-rcv');
  execInventoryDb(`UPDATE public.platform_feature_flags SET enabled = true WHERE name = 'fleet_inventory_phase4_assets'`);
  await waitPhaseFlag('/assets', true);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'assets');
  const registerOnce = async () => {
    await page.getByRole('button', { name: 'Register asset', exact: true }).first().click();
    await page.locator('#register-asset-form-root select').first().selectOption({ label: 'Dash camera' });
    await page.locator('#register-asset-serial').fill('ZZ-DT13-SN-001');
    await page.getByRole('button', { name: 'Register asset', exact: true }).last().click();
  };
  await registerOnce();
  await saveLiveScreenshot(page, 'inventory_asset_management_register_asset_dialog');
  await expect.poll(
    () => queryInventoryDb(`SELECT count(*)::text FROM fleet.inv_asset WHERE organization_id = '${INV_DONE_ORG}' AND serial_number = 'ZZ-DT13-SN-001'`),
    { timeout: 30_000 },
  ).toBe('1');
  await registerOnce();
  await expect(page.getByText(/already|duplicate|exists/i).first()).toBeVisible({ timeout: 30_000 });
}

export async function runDoneTest14(page: Page) {
  // The weekly kit check stamps the car's kit as inspected; the nightly job writes the daily summary.
  const inspectedAt = () =>
    queryInventoryDb(
      `SELECT coalesce(max(last_inspected_at)::text, '') FROM fleet.vehicle_kit WHERE organization_id = '${INV_DONE_ORG}' AND vehicle_id = '${VEH1}'`,
    );
  const before = inspectedAt();
  await seedInventoryDriverSession(page);
  const driverBase = (process.env.DRIVER_BASE_URL || 'http://127.0.0.1:5174').replace(/\/$/, '');
  await page.goto(`${driverBase}/?capture=weekly-kit`);
  await page.locator('#btn-confirm-all').waitFor({ state: 'visible', timeout: 120_000 });
  await page.locator('#btn-confirm-all').click();
  await expect.poll(inspectedAt, { timeout: 60_000 }).not.toBe(before);
  await saveLiveScreenshot(page, 'weekly_check_in_kit_step', false);
}

export async function runDoneTest15(page: Page) {
  await seedInventoryFleetSession(page, INV_DONE_VIEWER_EMAIL);
  await gotoFleetInventory(page);
  // For information only, so it is behind the bell.
  const bell = page.getByRole('button', { name: 'Alerts', exact: true });
  await expect(bell).toBeVisible({ timeout: 60_000 });
  await bell.click();
  await expect(page.getByText(/Read-only mode/i)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Receive$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Issue$/i })).toHaveCount(0);
  await saveLiveScreenshot(page, 'inventory_asset_management_states_edge_cases');
}

export async function runDoneTest16(page: Page) {
  await seedInventoryFleetSession(page);
  await page.route('**/functions/v1/fleet-core/**/inventory/**', (route) => route.abort('failed'));
  await gotoFleetInventory(page);
  await expect(page.getByText(/Couldn't load/i).first()).toBeVisible({ timeout: 60_000 });
  for (const tab of ['stock', 'vehicle-kits', 'movements', 'alerts'] as const) {
    await gotoFleetInventory(page, tab);
    await expect(page.getByText(/Couldn't load/i).first()).toBeVisible({ timeout: 60_000 });
  }
  await saveLiveScreenshot(page, 'inventory_asset_management_states_edge_cases');
}

export async function runDoneTest17(page: Page) {
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page, 'overview');
  // Setup guide only auto-opens for an empty inventory now; open it from the More menu.
  await page.getByRole('button', { name: /^More (options|actions)$/i }).filter({ visible: true }).first().click();
  await page.getByRole('menuitem', { name: /Setup guide/i }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: /Add location/i }).click();
  await page.getByRole('button', { name: /Finish setup/i }).click();
  await gotoFleetInventory(page);
  await page.getByRole('button', { name: /^Receive$/i }).first().click();
  await page.locator('#in4-receive-first-item').selectOption({ label: 'Tyre pump' });
  await page.locator('#receive-line-0-qty').fill('2');
  const priceInput = page.locator('#receive-line-0-price');
  await priceInput.fill('6500');
  const receiveSaved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /\/inventory\/receive/.test(r.url()),
    { timeout: 60_000 },
  );
  await page.getByRole('button', { name: /^Receive$/i }).last().click();
  expect((await receiveSaved).ok()).toBe(true);
  await gotoFleetInventory(page);
  const expectedQty = 2;
  // Setup may add a second store; count the pump in every store, not only MAIN.
  const storeQty = () =>
    Number(
      queryInventoryDb(`SELECT coalesce(sum(b.on_hand), 0)::text FROM fleet.inv_balance b JOIN fleet.inv_item i ON i.id = b.item_id JOIN fleet.inv_location l ON l.id = b.location_id WHERE b.organization_id = '${INV_DONE_ORG}' AND i.sku = 'ZZ-TEST-PUMP' AND l.kind = 'warehouse'`),
    ) || 0;
  await expect.poll(storeQty, { timeout: 30_000 }).toBe(expectedQty);
  await expect(page.locator('text=/13,000|13000/ >> visible=true').first()).toBeVisible({ timeout: 30_000 });
  await saveLiveScreenshot(page, 'inventory_asset_management_first_time_setup');
}

export async function runDoneTest18(page: Page) {
  execInventoryDb(`
    INSERT INTO fleet.inv_chain_check (organization_id, ok, checked_at, entries, checked_by)
    VALUES ('${INV_DONE_ORG}', false, now(), 0, 'done-test-18');
    INSERT INTO fleet.inv_alert (
      organization_id, type, severity, status, title, body, snoozed_until
    ) VALUES (
      '${INV_DONE_ORG}',
      'integrity',
      'critical',
      'open',
      'Stock ledger integrity check failed',
      'Nightly check found stock numbers that do not add up.',
      NULL
    );
  `);
  await seedInventoryFleetSession(page);
  await gotoFleetInventory(page);
  // The nightly line names the failure; snoozing is refused by the server (checked below).
  await page.getByTestId('page-alert').click({ timeout: 60_000 });
  await expect(page.getByTestId('page-alert-list')).toContainText(/do not add up/i, { timeout: 60_000 });
  await page.keyboard.press('Escape');
  const alertId = latestIntegrityAlertId(INV_DONE_ORG);
  expect(alertId).not.toBe('');
  const snooze = await inventoryDoneTestFetch(`/alerts/${alertId}/snooze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ days: 1 }),
  });
  expect(snooze.status).toBeGreaterThanOrEqual(400);
  await saveLiveScreenshot(page, 'inventory_asset_management_overview');
}

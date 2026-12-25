/** P1.4 — car problem reports, kit reports and report updates save on the phone first. */
import { FLEET_URL, TC } from './support/accounts';
import { openFleetAlert } from './support/phone';
import { count, exec, one, q, rows } from './support/db';
import { expect, test } from './support/fixtures';
import { patchOutboxPayload } from './support/outboxEdit';
import { button, expectOffline, newest, openCarKit, openItemsOnThisPhone, photo, serviceTab, shot, waitForState } from './support/phone';

const REPORT_SAVE = /fleet-ops\/maintenance-requests$/;
const KIT_REPORT_SAVE = /fleet-core\/inventory\/driver\/reports$/;
const KIT_UPDATE_SAVE = /fleet-core\/inventory\/driver\/reports\/[^/]+\/updates$/;

async function carProblem(driver: import('@playwright/test').Page, category: string, withPhoto = true) {
  await serviceTab(driver);
  await button(driver, 'Report a car problem').click();
  const sheet = driver.getByTestId('report-sheet');
  await sheet.getByRole('button', { name: category }).click();
  if (withPhoto) await sheet.locator('input[type=file]').setInputFiles(await photo(driver, category));
  return sheet;
}

async function kitReport(driver: import('@playwright/test').Page, issue: 'Missing' | 'Damaged' | 'Not working', withPhoto = true) {
  await driver.getByRole('tab', { name: /Kit/ }).filter({ visible: true }).last().click();
  await button(driver, /Report something else/).click();
  if (withPhoto) await driver.getByTestId('kit-report-photo').setInputFiles(await photo(driver, 'kit'));
  await driver.locator(`[data-option="${issue}"]`).click();
}

test.describe('P1.4 reports', () => {
  test('car problem saved with no signal; lost reply → one request, one work order, photo kept', async ({ driver, net }, info) => {
    await openCarKit(driver);
    await net.off(driver);
    await expectOffline(driver);
    const sheet = await carProblem(driver, 'Brakes');
    await expect(driver.getByTestId('report-send')).toHaveText('Save on this phone');
    await driver.getByTestId('report-send').click();
    await expect(driver.getByTestId('report-sent')).toContainText('Saved on this phone');
    await shot(driver, 'car problem saved offline', info);
    void sheet;

    const item = await newest(driver, 'SUBMIT_SERVICE_REPORT');
    expect(item.state).toBe('waiting');
    expect(item.item.payload).toMatchObject({ vehicleId: TC.ownCar, category: 'Brakes' });
    expect(item.item.payload.photoBlobKey).toBeTruthy();

    net.loseReplies('POST', REPORT_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, item.id, ['sent']);
    expect(net.lost(REPORT_SAVE).length).toBe(1);
    expect(net.sent('POST', REPORT_SAVE).length).toBeGreaterThanOrEqual(2);

    const rec = rows(`select vehicle_id, payload_json->>'category', payload_json->>'photoUrl' from public.maintenance_records where id = ${q(item.id)}`);
    expect(rec.length).toBe(1);
    expect(rec[0][0]).toBe(TC.ownCar);
    expect(rec[0][1]).toBe('Brakes');
    expect(rec[0][2]).toContain('fake.local');
    expect(count(`select 1 from public.maintenance_work_orders where maintenance_record_id = ${q(item.id)}`)).toBe(1);
  });

  test('kit report with a real photo saved offline; an update to it waits and both arrive once', async ({ driver, net }, info) => {
    await openCarKit(driver);
    await net.off(driver);
    await expectOffline(driver);
    await kitReport(driver, 'Missing');
    await expect(driver.locator('#submitReportBtn')).toContainText('Save on this phone');
    await driver.locator('#submitReportBtn').click();
    await expect(driver.getByRole('heading', { name: 'Saved on this phone' })).toBeVisible();
    await expect(driver.getByText(/On this phone/).first()).toBeVisible();
    await expect(driver.getByText('Delivered', { exact: true })).toHaveCount(0);
    await shot(driver, 'kit report saved offline', info);
    const report = await newest(driver, 'SUBMIT_KIT_REPORT');
    expect(report.item.payload.photoBlobKey).toBeTruthy();

    // The unsent report is listed and can be updated.
    await button(driver, 'Back to my kit').click();
    await button(driver, 'My reports').click();
    await expect(driver.getByText(/On this phone/).first()).toBeVisible();
    await button(driver, 'View update').click();
    await expect(driver.getByText('Your update is saved on this phone and sends by itself when you have signal.')).toBeVisible();
    await driver.getByText('I found it', { exact: true }).click();
    await button(driver, 'Save on this phone').click();
    await expect(driver.getByText('Saved on this phone').first()).toBeVisible();
    const update = await newest(driver, 'SUBMIT_DRIVER_REPORT_UPDATE');
    expect(update.item.dependsOn).toBe(`local:report:${report.id}`);

    net.loseReplies('POST', KIT_REPORT_SAVE, 2);
    await net.on(driver);
    await waitForState(driver, report.id, ['sent']);
    await waitForState(driver, update.id, ['sent']);
    const sends = net.log.filter((l) => KIT_REPORT_SAVE.test(l.path) || KIT_UPDATE_SAVE.test(l.path));
    const firstUpdate = sends.findIndex((l) => KIT_UPDATE_SAVE.test(l.path));
    const lastReport = sends.map((l) => KIT_REPORT_SAVE.test(l.path)).lastIndexOf(true);
    expect(lastReport, 'report goes before its update').toBeLessThan(firstUpdate);

    const r = rows(`select id, status, review_reason from fleet.inv_driver_report where client_key = ${q(report.id)}`);
    expect(r.length).toBe(1);
    expect(r[0][1]).toBe('fixed');
    expect(r[0][2] ?? '').toBe('');
    expect(count(`select 1 from fleet.inv_driver_report_update where report_id = ${q(r[0][0])} and client_key = ${q(update.id)}`)).toBe(1);
  });

  test('fleet closes a report while the update waits → held; Reopen the report adds it', async ({ driver, net, fleet }, info) => {
    const reportId = await openReportWithSignal(driver, net);
    // The driver opens the update with signal, then loses it; the fleet closes the report meanwhile.
    await button(driver, 'My reports').click();
    await button(driver, 'View update').click();
    await net.off(driver);
    await expectOffline(driver);
    await driver.getByText('Still missing', { exact: true }).click();
    await button(driver, 'Save on this phone').click();
    const update = await newest(driver, 'SUBMIT_DRIVER_REPORT_UPDATE');
    exec(`update fleet.inv_driver_report set status='fixed', fixed_at=now() where id = ${q(reportId)}`);
    await net.on(driver);
    await waitForState(driver, update.id, ['review']);
    expect(one(`select reason_code from fleet.driver_work_review where client_item_id = ${q(update.id)}`)).toBe('REPORT_CLOSED');

    await fleet.getByRole('button', { name: 'Drivers' }).first().click();
    await openFleetAlert(fleet, 'Driver work needing review');
    const card = fleet.locator('li').filter({ hasText: 'Kit report update' }).filter({ hasText: 'Still missing' }).first();
    await expect(card).toBeVisible();
    await shot(fleet, 'fleet card: report update', info);
    await card.getByRole('button', { name: 'Reopen the report' }).click();
    await expect(fleet.getByText('Report reopened and the update added.')).toBeVisible();
    expect(one(`select status from fleet.inv_driver_report where id = ${q(reportId)}`)).toBe('sent');
    expect(count(`select 1 from fleet.inv_driver_report_update where report_id = ${q(reportId)} and kind = 'still_missing'`)).toBeGreaterThan(0);
  });

  test('Keep closed leaves the report closed and adds nothing', async ({ driver, net, fleet }) => {
    const reportId = await openReportWithSignal(driver, net);
    await button(driver, 'My reports').click();
    await button(driver, 'View update').click();
    await net.off(driver);
    await expectOffline(driver);
    await driver.getByText('Still missing', { exact: true }).click();
    await button(driver, 'Save on this phone').click();
    const update = await newest(driver, 'SUBMIT_DRIVER_REPORT_UPDATE');
    exec(`update fleet.inv_driver_report set status='fixed', fixed_at=now() where id = ${q(reportId)}`);
    await net.on(driver);
    await waitForState(driver, update.id, ['review']);
    const before = count(`select 1 from fleet.inv_driver_report_update where report_id = ${q(reportId)}`);

    await fleet.getByRole('button', { name: 'Drivers' }).first().click();
    await openFleetAlert(fleet, 'Driver work needing review');
    const card = fleet.locator('li').filter({ hasText: 'Kit report update' }).first();
    await card.getByRole('button', { name: 'Keep closed' }).click();
    const reason = fleet.getByRole('textbox').filter({ visible: true }).last();
    await reason.fill('Already replaced at the depot');
    await fleet.getByRole('button', { name: /Keep closed|Save|Confirm/ }).filter({ visible: true }).last().click();
    await expect.poll(() => one(`select status from fleet.driver_work_review where client_item_id = ${q(update.id)}`)).toBe('resolved');
    expect(one(`select status from fleet.inv_driver_report where id = ${q(reportId)}`)).toBe('fixed');
    expect(count(`select 1 from fleet.inv_driver_report_update where report_id = ${q(reportId)}`)).toBe(before);
  });

  test('car problem for a car not his at the time → kept for the fleet, no work order, badge in Requests', async ({ driver, net, fleet }, info) => {
    await openCarKit(driver);
    await net.off(driver);
    await expectOffline(driver);
    await carProblem(driver, 'Lights', false);
    await driver.getByTestId('report-send').click();
    await expect(driver.getByTestId('report-sent')).toBeVisible();
    const item = await newest(driver, 'SUBMIT_SERVICE_REPORT');
    await patchOutboxPayload(driver, item.id, { vehicleId: TC.otherCar, vehiclePlate: TC.otherPlate });
    await net.on(driver);
    await waitForState(driver, item.id, ['review']);
    expect(one(`select payload_json->>'heldReason' from public.maintenance_records where id = ${q(item.id)}`)).toBe('VEHICLE_NOT_YOURS_AT_CAPTURE');
    expect(count(`select 1 from public.maintenance_work_orders where maintenance_record_id = ${q(item.id)}`)).toBe(0);

    await fleet.goto(`${FLEET_URL}/maintenance?tab=requests`);
    const badge = fleet.getByTestId('request-needs-check').filter({ visible: true }).first();
    await expect(badge).toBeVisible({ timeout: 30_000 });
    await badge.scrollIntoViewIfNeeded();
    await shot(fleet, 'fleet requests: check this', info);
  });

  test('kit report for a car not his at the time → kept with the reason, badge in Inventory', async ({ driver, net, fleetDesktop: fleet }) => {
    await openCarKit(driver);
    await net.off(driver);
    await expectOffline(driver);
    await kitReport(driver, 'Damaged', false);
    await driver.locator('#submitReportBtn').click();
    await expect(driver.getByRole('heading', { name: 'Saved on this phone' })).toBeVisible();
    const item = await newest(driver, 'SUBMIT_KIT_REPORT');
    await patchOutboxPayload(driver, item.id, { vehicleId: TC.otherCar });
    await net.on(driver);
    await waitForState(driver, item.id, ['review']);
    expect(one(`select review_reason from fleet.inv_driver_report where client_key = ${q(item.id)}`)).toBe('VEHICLE_NOT_YOURS_AT_CAPTURE');

    await fleet.goto(`${FLEET_URL}/vehicle-operations/inventory`);
    await expect(fleet.getByTestId('report-needs-check').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  });

  test('Items on this phone lists car problems, kit reports and updates', async ({ driver, net }) => {
    await openCarKit(driver);
    await net.off(driver);
    await expectOffline(driver);
    await carProblem(driver, 'Tires', false);
    await driver.getByTestId('report-send').click();
    await button(driver, 'Back to My car kit').click();
    await kitReport(driver, 'Missing', false);
    await driver.locator('#submitReportBtn').click();
    const list = await openItemsOnThisPhone(driver);
    await expect(list.getByText('Car problem').first()).toBeVisible();
    await expect(list.getByText('Kit report').first()).toBeVisible();
    await expect(list.getByText('Waiting to send').first()).toBeVisible();
    await expect(list.getByRole('button', { name: /delete|remove|clear/i })).toHaveCount(0);
  });
});

/** Makes a fresh kit report with signal and returns its server id. */
async function openReportWithSignal(driver: import('@playwright/test').Page, net: import('./support/net').Net) {
  await openCarKit(driver);
  await kitReport(driver, 'Missing', false);
  await driver.locator('#submitReportBtn').click();
  const item = await newest(driver, 'SUBMIT_KIT_REPORT');
  await waitForState(driver, item.id, ['sent']);
  void net;
  const id = one(`select id from fleet.inv_driver_report where client_key = ${q(item.id)}`);
  expect(id).toBeTruthy();
  await button(driver, /Back to my kit/i).click();
  // Make it the only open report so "View update" opens this one.
  exec(`update fleet.inv_driver_report set status='fixed', fixed_at=now() where organization_id = ${q(TC.org)} and vehicle_id = ${q(TC.ownCar)} and id <> ${q(id!)} and status <> 'fixed'`);
  await driver.reload();
  await openCarKit(driver);
  return id!;
}

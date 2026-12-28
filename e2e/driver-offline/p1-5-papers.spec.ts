/** P1.5 service papers — saved on the phone, paper + pages arrive once, add a page once. */
import type { Page } from '@playwright/test';
import { FLEET_URL, TC } from './support/accounts';
import { count, exec, one, q } from './support/db';
import { expect, test } from './support/fixtures';
import { openScanPapers, scanPaperPages } from './support/flows';
import { patchOutboxPayload } from './support/outboxEdit';
import { expectOffline, moreAction, newest, openItemsOnThisPhone, outbox, shot, waitForState } from './support/phone';

const PAPER_SAVE = /fleet-ops\/service-papers$/;
const PAGE_SAVE = /fleet-ops\/service-papers\/[^/]+\/pages$/;

const paperId = (captureId: string) => one(`select id from fleet.service_papers where capture_id = ${q(captureId)}`);
const pageRows = (captureId: string, kind?: 'page' | 'mileage') =>
  count(
    `select 1 from fleet.service_paper_pages pg join fleet.service_papers sp on sp.id = pg.paper_id
     where sp.capture_id = ${q(captureId)}${kind ? ` and pg.kind = ${q(kind)}` : ''}`,
  );

async function openMyPapers(page: Page) {
  const { openCarKit } = await import('./support/phone');
  await openCarKit(page);
  await page.getByTestId('paper-status-row').click();
  await expect(page.getByTestId('my-service-papers')).toBeVisible();
}

test.describe('P1.5 service papers', () => {
  test('offline: 3 pages + mileage + "I paid part" saved; list shows it with no signal; signal back + lost reply → 1 paper, 3 pages + 1 mileage, car + scan time kept', async ({ driver, net }, info) => {
    await openScanPapers(driver, net);
    await expectOffline(driver);
    await scanPaperPages(driver, { pages: 3, mileage: true, paid: 'part', amount: '2000' });
    await driver.getByTestId('paper-send').click();
    await expect(driver.getByTestId('paper-sent')).toBeVisible();
    await expect(driver.getByRole('heading', { name: 'Saved on this phone' })).toBeVisible();
    await shot(driver, 'paper saved offline', info);
    const paper = await newest(driver, 'SUBMIT_SERVICE_PAPER');
    expect(paper.id).toBe(paper.item.payload.captureId);
    expect(paper.item.payload.vehicleId).toBe(TC.ownCar);
    expect(paper.item.payload.capturedAt).toBeTruthy();

    // My service papers with no signal: the waiting paper still shows (the server list can't load).
    await driver.getByRole('button', { name: 'See my papers' }).click();
    const row = driver.getByTestId('my-paper-row').filter({ hasText: 'Waiting for signal' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('3 pages');
    await shot(driver, 'my papers offline', info);

    net.loseReplies('POST', PAPER_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, paper.id, ['sent', 'review']);
    expect(net.lost(PAPER_SAVE).length).toBe(1);
    expect(count(`select 1 from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe(1);
    expect(pageRows(paper.id, 'page')).toBe(3);
    expect(pageRows(paper.id, 'mileage')).toBe(1);
    expect(one(`select driver_answer || '|' || driver_paid_amount::int || '|' || driver_paid_method from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe('part|2000|cash');
    expect(one(`select vehicle_id from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe(TC.ownCar);
    expect(one(`select captured_at is not null from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe('t');
  });

  test('app closed mid-scan: the pages come back; Cancel then clears them', async ({ driver, net }, info) => {
    await openScanPapers(driver, net);
    await scanPaperPages(driver, { pages: 2, mileage: false, paid: 'fleet' });
    await driver.waitForTimeout(800);
    // The app is closed and opened again (with signal, so My Vehicle loads).
    await net.on(driver);
    await driver.reload();
    await openScanPapers(driver);
    await expect(driver.getByTestId('paper-restored')).toBeVisible();
    await expect(driver.getByTestId('paper-page-tile')).toHaveCount(2);
    await expect(driver.getByTestId('paper-page-tile').first().locator('img')).toBeVisible();
    await shot(driver, 'pages back after reload', info);
    await moreAction(driver, 'Cancel scan');
    await openScanPapers(driver);
    await expect(driver.getByTestId('paper-restored')).toHaveCount(0);
    await expect(driver.getByTestId('paper-page-tile')).toHaveCount(0);
  });

  test('a paper an older send left with no pages is repaired on the next send, not left blank', async ({ driver, net }) => {
    await openScanPapers(driver, net);
    await scanPaperPages(driver, { pages: 3, mileage: false, paid: 'fleet' });
    await driver.getByTestId('paper-send').click();
    await expect(driver.getByTestId('paper-sent')).toBeVisible();
    const paper = await newest(driver, 'SUBMIT_SERVICE_PAPER');
    // What a send that died after the paper row (before its pages) leaves behind.
    exec(
      `insert into fleet.service_papers (organization_id, vehicle_id, sent_by_driver_id, source, capture_id, driver_answer)
       values (${q(TC.org)}, ${q(TC.ownCar)}, ${q(TC.driverId)}, 'driver', ${q(paper.id)}, 'fleet')`,
    );
    expect(pageRows(paper.id)).toBe(0);
    await net.on(driver);
    await waitForState(driver, paper.id, ['sent', 'review']);
    expect(count(`select 1 from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe(1);
    expect(pageRows(paper.id, 'page')).toBe(3);
  });

  test('scanned for a car he did not have then → arrives flagged; Fleet Papers to check shows why and asks which car', async ({ driver, fleet, net }, info) => {
    await openScanPapers(driver, net);
    await scanPaperPages(driver, { pages: 1, mileage: false, paid: 'fleet' });
    await driver.getByTestId('paper-send').click();
    await expect(driver.getByTestId('paper-sent')).toBeVisible();
    const paper = await newest(driver, 'SUBMIT_SERVICE_PAPER');
    await patchOutboxPayload(driver, paper.id, { vehicleId: TC.otherCar, vehiclePlate: '4102TC' });
    await net.on(driver);
    await waitForState(driver, paper.id, ['review']);
    expect(one(`select vehicle_id from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe(TC.otherCar);
    expect(one(`select 'car_not_his_at_capture' = any(flagged) from fleet.service_papers where capture_id = ${q(paper.id)}`)).toBe('t');
    expect(pageRows(paper.id, 'page')).toBe(1);

    // Fleet: Maintenance → Papers to check shows the reason; Open asks which car first.
    await fleet.goto(FLEET_URL + '/maintenance');
    await fleet.getByRole('button', { name: /^Papers/ }).filter({ visible: true }).first().click();
    const row = fleet.getByTestId('paper-row').filter({ hasText: "Scanned for a car the driver didn't have then" }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText('4102TC');
    await row.scrollIntoViewIfNeeded();
    await fleet.waitForTimeout(400);
    await shot(fleet, 'fleet papers to check', info);
  });

  test('Add another page with no signal: saved, then sent once (lost reply); "Fix what I paid" says Needs signal', async ({ driver, net }, info) => {
    // A paper sent with signal, opened from My service papers.
    await openScanPapers(driver);
    await scanPaperPages(driver, { pages: 1, mileage: false, paid: 'fleet' });
    await driver.getByTestId('paper-send').click();
    await expect(driver.getByTestId('paper-sent')).toBeVisible();
    const paper = await newest(driver, 'SUBMIT_SERVICE_PAPER');
    await waitForState(driver, paper.id, ['sent', 'review']);
    const id = paperId(paper.id);
    // Keep it open for the driver (the photo reader may have moved it on).
    exec(`update fleet.service_papers set status = 'sent', checking_at = null where id = ${q(id)}`);
    // L4: the list opens on the saved copy and refreshes behind it; wait for the fresh list (it has this paper).
    const fresh = driver.waitForResponse(async (r) => /\/service-papers\/mine/.test(r.url()) && r.ok() && (await r.text()).includes(id!));
    await driver.getByRole('button', { name: 'See my papers' }).click();
    await fresh;
    await expect(driver.getByTestId('my-paper-row').first()).toBeVisible();
    await expect(driver.getByTestId('my-service-papers').getByText('Updating…')).toHaveCount(0);
    await driver.getByTestId('my-paper-row').first().click();
    await expect(driver.getByRole('button', { name: 'Add another page' })).toBeVisible();

    await net.off(driver);
    await expectOffline(driver);
    await expect(driver.getByRole('button', { name: /Fix what I paid/ })).toBeDisabled();
    await expect(driver.getByRole('button', { name: /Fix what I paid/ })).toContainText('Needs signal');
    await driver.getByRole('button', { name: 'Add another page' }).click();
    await expect(driver.getByText('Page saved on this phone. It sends when you have signal.')).toBeVisible();
    await shot(driver, 'page saved offline', info);
    const pageItem = await newest(driver, 'SUBMIT_SERVICE_PAPER_PAGE');
    expect(pageItem.item.payload.pageNo).toBe(2);

    net.loseReplies('POST', PAGE_SAVE, 1);
    await net.on(driver);
    await waitForState(driver, pageItem.id, ['sent', 'review']);
    expect(net.lost(PAGE_SAVE).length).toBe(1);
    expect(count(`select 1 from fleet.service_paper_pages where paper_id = ${q(id)}`)).toBe(2);
    expect(count(`select 1 from fleet.service_paper_pages where paper_id = ${q(id)} and page_no = 2 and added_after_send`)).toBe(1);
  });

  test('Items on this phone: the paper and an added page show, with no delete', async ({ driver, net }) => {
    await openScanPapers(driver, net);
    await scanPaperPages(driver, { pages: 2, mileage: false, paid: 'fleet' });
    await driver.getByTestId('paper-send').click();
    await expect(driver.getByTestId('paper-sent')).toBeVisible();
    const list = await openItemsOnThisPhone(driver);
    await expect(list.getByText('Service paper').first()).toBeVisible();
    await expect(list.getByText('2 pages').first()).toBeVisible();
    await expect(list.getByRole('button', { name: /delete|remove|clear/i })).toHaveCount(0);
    expect((await outbox(driver)).some((r) => r.item.type === 'SUBMIT_SERVICE_PAPER' && r.state === 'waiting')).toBe(true);
  });
});

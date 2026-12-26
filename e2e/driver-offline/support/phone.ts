/** What the phone has saved, photos for its camera, and getting around the Driver app. */
import { expect, type Locator, type Page } from '@playwright/test';

export type OutboxRecord = {
  id: string;
  state: 'waiting' | 'needs_look' | 'sent' | 'review' | string;
  item: { type: string; payload: Record<string, any>; dependsOn?: string; timestamp?: number };
  capturedAt?: number;
  tries?: number;
};

/** Every item in the phone's outbox (the app's own IndexedDB). */
export async function outbox(page: Page): Promise<OutboxRecord[]> {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('roam_driver_offline_v1');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    if (!db.objectStoreNames.contains('outbox')) return [];
    return new Promise<any[]>((res) => {
      const t = db.transaction('outbox').objectStore('outbox').getAll();
      t.onsuccess = () => res(t.result as any[]);
    });
  });
}

export async function itemsOfType(page: Page, type: string) {
  return (await outbox(page)).filter((r) => r.item?.type === type);
}

/** The newest outbox item of a type. */
export async function newest(page: Page, type: string): Promise<OutboxRecord> {
  const list = await itemsOfType(page, type);
  expect(list.length, `an outbox item of type ${type}`).toBeGreaterThan(0);
  return list.sort((a, b) => (b.capturedAt ?? b.item.timestamp ?? 0) - (a.capturedAt ?? a.item.timestamp ?? 0))[0];
}

/** Wait until an item reaches a state (the outbox sends by itself; this keeps nudging "online"). */
export async function waitForState(page: Page, id: string, states: string[], timeoutMs = 90_000) {
  const end = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < end) {
    const rec = (await outbox(page)).find((r) => r.id === id);
    last = rec?.state ?? 'gone';
    if (states.includes(last)) return last;
    await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => undefined);
    await page.waitForTimeout(3000);
  }
  throw new Error(`Item ${id} stayed "${last}", wanted ${states.join(' / ')}`);
}

/** A photo made on the page (a real JPEG with a label), ready for a file input. */
export async function photo(page: Page, label = 'photo') {
  const b64 = await page.evaluate(async (text) => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 640, 480);
    g.fillStyle = '#000';
    g.font = '40px sans-serif';
    g.fillText(`${text} ${Date.now()}`, 30, 240);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }, label);
  return { name: `${label}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

/** Answer every "take a photo" with a fresh labelled photo. */
export function autoCamera(page: Page, label = () => 'photo') {
  page.on('filechooser', async (chooser) => {
    await chooser.setFiles(await photo(page, label())).catch(() => undefined);
  });
}

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).filter({ visible: true }).first();

/** Open the side menu and pick an entry. */
export async function menu(page: Page, entry: string) {
  // A page opened from another page has Back where the main pages have the menu.
  const open = page.getByRole('button', { name: /menu/i }).filter({ visible: true });
  const back = page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true });
  await expect(open.or(back).first()).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < 4 && !(await open.count()); i++) {
    await back.last().click();
    await page.waitForTimeout(300);
  }
  await page.getByRole('button', { name: /menu/i }).first().click();
  // Inside the open menu only.
  const panel = page.getByRole('dialog', { name: 'Menu' });
  await panel.getByRole('button', { name: entry, exact: true }).or(panel.getByRole('link', { name: entry, exact: true })).filter({ visible: true }).first().click();
}

export async function openCarKit(page: Page) {
  await menu(page, 'My Vehicle');
  await button(page, 'My car kit').click();
  await expect(button(page, 'Check my kit')).toBeVisible();
}

/** The bell (or Offline icon) in the top bar of the screen on top. */
export const bell = (page: Page) => page.getByTestId('alerts-bell').filter({ visible: true }).last();

/** Opens the bell's list: alerts, Offline / Last updated and "Items on this phone" live here. */
export async function openAlerts(page: Page): Promise<Locator> {
  const list = page.getByTestId('alerts-list');
  if (!(await list.isVisible().catch(() => false))) await bell(page).click();
  await expect(list).toBeVisible();
  return list;
}
export async function closeAlerts(page: Page) {
  const list = page.getByTestId('alerts-list');
  if (await list.isVisible().catch(() => false)) await page.getByRole('dialog', { name: 'Alerts' }).getByRole('button', { name: 'Close' }).click();
  await expect(list).toHaveCount(0);
}

/** The saved-copy words of the open screen: on the page when it has nothing else to show, else in the bell. */
export async function expectSavedNote(page: Page, words: string[], timeout = 15_000) {
  await expect(async () => {
    const onPage = page.getByTestId('saved-copy-note').filter({ visible: true }).first();
    const inBell = !(await onPage.isVisible().catch(() => false));
    const where = inBell ? (await openAlerts(page)).getByTestId('saved-copy-note').first() : onPage;
    try {
      for (const w of words) await expect(where).toContainText(w, { timeout: 1_000 });
    } finally {
      if (inBell) await closeAlerts(page);
    }
  }).toPass({ timeout });
}
export async function expectNoSavedNote(page: Page, timeout = 20_000) {
  await expect(async () => {
    const list = await openAlerts(page);
    try {
      await expect(page.getByTestId('saved-copy-note')).toHaveCount(0, { timeout: 500 });
      await expect(list.getByText(/Last updated/)).toHaveCount(0, { timeout: 500 });
    } finally {
      await closeAlerts(page);
    }
  }).toPass({ timeout });
}
/** "Last updated Today, …" is in the bell, never on the page, and the same line is never shown twice. */
export async function expectLastUpdatedOnce(page: Page) {
  const line = /^Last updated Today, \d{1,2}:\d{2}\s?[AP]M$/;
  await expect(page.locator('main').getByText(line).filter({ visible: true })).toHaveCount(0);
  const list = await openAlerts(page);
  const lines = list.getByText(line);
  await expect(lines.first()).toBeVisible({ timeout: 10_000 });
  const texts = (await lines.allInnerTexts()).map((t) => t.trim());
  expect(new Set(texts).size).toBe(texts.length);
  await closeAlerts(page);
}

/** An action behind ⋯ in the top bar. */
export async function moreAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).last().click();
  await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name }).click();
}

/** The Service tab of My car kit: what is due, Report a car problem, Scan service papers. */
export async function serviceTab(page: Page) {
  await page.getByRole('tab', { name: /Service/ }).filter({ visible: true }).last().click();
}

/** "Items on this phone" opens from the bell. */
export async function openItemsOnThisPhone(page: Page): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: 'Items on this phone' });
  if (await dialog.isVisible().catch(() => false)) return dialog;
  await (await openAlerts(page)).getByRole('button', { name: /Items on this phone/ }).click();
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The app says Offline (the icon at the top). */
export async function expectOffline(page: Page) {
  await expect(bell(page)).toHaveAttribute('aria-label', /Offline/, { timeout: 15_000 });
}

/** Back online needs two good pings ~5 s apart. */
export async function expectOnline(page: Page) {
  await expect(bell(page)).not.toHaveAttribute('aria-label', /Offline/, { timeout: 40_000 });
}

/** A labelled screenshot in the report (never saved into the repo). */
export async function shot(page: Page, name: string, testInfo: { attach: (n: string, o: { body: Buffer; contentType: string }) => Promise<void> }) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

/** Fleet on a phone keeps its alerts behind the bell: open the bell, then the alert. */
export async function openFleetAlert(fleet: Page, title: string) {
  const bell = fleet.getByRole('button', { name: /^Alerts/ }).filter({ visible: true }).first();
  const alert = fleet.getByRole('dialog').getByText(title).first();
  // Tablet and desktop: the alert is a button in the page's header.
  const header = fleet.getByTestId('page-alert');
  if ((fleet.viewportSize()?.width ?? 1280) >= 768) {
    await header.click({ timeout: 40_000 });
    const list = fleet.getByTestId('page-alert-list');
    if (await list.isVisible()) await list.locator('div').filter({ hasText: title }).filter({ has: fleet.getByRole('button', { name: /^(Review|Open)$/ }) }).last().getByRole('button', { name: /^(Review|Open)$/ }).click();
    return;
  }
  await expect(async () => {
    if (!(await alert.isVisible())) await bell.click({ timeout: 2_000 });
    await expect(alert).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  const row = fleet.getByRole('dialog').locator('li, article, section, div').filter({ hasText: title }).filter({ has: fleet.getByRole('button', { name: /^(Review|Open)$/ }) }).last();
  await row.getByRole('button', { name: /^(Review|Open)$/ }).click();
}

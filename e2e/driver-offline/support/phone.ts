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
  await page.getByRole('button', { name: /menu/i }).first().click();
  // Inside the open menu only: Home's car panel is also named "My Vehicle: …".
  const panel = page.getByRole('dialog', { name: 'Menu' });
  await panel.getByRole('button', { name: entry, exact: true }).or(panel.getByRole('link', { name: entry, exact: true })).filter({ visible: true }).first().click();
}

export async function openCarKit(page: Page) {
  await menu(page, 'My Vehicle');
  await button(page, 'My car kit').click();
  await expect(button(page, 'Check my kit')).toBeVisible();
}

/** "Items on this phone" opens from the header's waiting badge / Offline chip. */
export async function openItemsOnThisPhone(page: Page): Promise<Locator> {
  const dialog = page.getByRole('dialog').filter({ hasText: 'Items on this phone' });
  if (await dialog.isVisible().catch(() => false)) return dialog;
  // The waiting badge sits in the Home header.
  await page.getByRole('button', { name: 'Home' }).last().click();
  const chip = page.getByRole('button', { name: /Items on this phone/ }).filter({ visible: true }).first();
  await chip.click();
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The app says Offline (chip at the top). */
export async function expectOffline(page: Page) {
  await expect(page.getByText('Offline', { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
}

/** Back online needs two good pings ~5 s apart. */
export async function expectOnline(page: Page) {
  await expect(page.getByText('Offline', { exact: true }).filter({ visible: true })).toHaveCount(0, { timeout: 40_000 });
}

/** A labelled screenshot in the report (never saved into the repo). */
export async function shot(page: Page, name: string, testInfo: { attach: (n: string, o: { body: Buffer; contentType: string }) => Promise<void> }) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

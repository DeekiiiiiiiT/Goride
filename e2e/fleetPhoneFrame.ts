import { expect, type Page } from "@playwright/test";

/** Phone screen rules: search is an icon in the top bar, the no-signal sign is on the bell, and Back is one icon. */
const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

/** The search box. On a phone, tap its icon first if it is still closed. */
export async function searchBox(page: Page, name: string | RegExp) {
  const box = page.getByRole("searchbox", { name }).or(page.getByRole("textbox", { name })).filter({ visible: true }).first();
  if (phone(page) && !(await box.isVisible().catch(() => false))) {
    await page.getByRole("button", { name }).filter({ visible: true }).first().click();
  }
  await expect(box).toBeVisible();
  return box;
}

/** The app says there is no signal: on the bell on a phone, in words on bigger screens. */
export async function expectNoSignalSign(page: Page) {
  const sign = phone(page) ? page.getByRole("button", { name: /no signal/ }) : page.getByText(/offline|no internet|connection/i).filter({ visible: true }).first();
  await expect(sign).toBeVisible({ timeout: 15_000 });
}

/** Phone: the sheet behind the screen's name (the pages beside it, and what the numbers mean). */
export async function openScreenName(page: Page) {
  await page.getByRole("heading", { level: 1 }).filter({ visible: true }).first().getByRole("button").first().click();
  await page.waitForTimeout(600);
  return page.locator('[role="dialog"]:visible').last();
}

export const topBarBack = (page: Page) => page.getByRole("button", { name: "Back", exact: true }).filter({ visible: true }).first();

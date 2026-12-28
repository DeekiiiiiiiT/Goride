import type { Page } from "@playwright/test";

/** Switches Dominion between light and dark. On a phone the switch is in the menu. */
export async function switchTheme(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: /Switch to (light|dark) mode/ });
  const menu = page.getByRole("button", { name: "Open menu" });
  if (await toggle.first().isVisible()) return toggle.first().click();
  await menu.click();
  await toggle.first().click();
  await page.getByRole("button", { name: "Close menu" }).click();
}

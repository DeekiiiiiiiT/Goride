import { expect, test, type Page } from "@playwright/test";
import { closeTop, expectGoodLook, isPhone, openAccountMenu, openDialog, openPart, openSettings, pickAccount, press } from "./fleetSettingsCheckHelpers";

/**
 * Settings scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing shared is changed: no ownership transfer is started, no account is deleted, no integration is connected.
 * The setup checklist is ticked and then reset (it lives only in this browser).
 * Run: pnpm check:settings
 */

const heading = (page: Page, t: RegExp) => page.getByRole("heading", { name: t }).filter({ visible: true }).first();

test.describe("Settings home and tabs", () => {
  test("1. Phone: Settings home lists General, Integrations, Help & Training", async ({ page }, ti) => {
    test.skip(!isPhone(page), "Desktop opens straight on General with tabs");
    await openSettings(page);
    for (const row of [/^General/, /^Integrations/, /^Help & Training/]) {
      await expect(page.getByRole("button", { name: row }).filter({ visible: true }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "home");
  });

  test("2. Phone: each row opens its page and Back returns to Settings", async ({ page }) => {
    test.skip(!isPhone(page), "Desktop uses tabs");
    for (const [tab, h] of [["general", /^General$/], ["integrations", /^Integrations$/], ["help", /^Help & Training$/]] as const) {
      await openSettings(page, tab);
      await expect(heading(page, h)).toBeVisible();
      await press(page, "Back");
      await expect(page).not.toHaveURL(/tab=/);
      await expect(page.getByRole("button", { name: /^Integrations/ }).filter({ visible: true }).first()).toBeVisible();
    }
  });

  test("3. Desktop: the three tabs switch the page and the address", async ({ page }, ti) => {
    test.skip(isPhone(page), "Phone uses the Settings home list");
    await openSettings(page);
    await expect(page.getByRole("tab", { name: /^General/ })).toHaveAttribute("aria-selected", "true");
    await openSettings(page, "integrations");
    await expect(heading(page, /^Platform integrations$/)).toBeVisible();
    await openSettings(page, "help");
    await expect(heading(page, /^Documentation & training$/)).toBeVisible();
    await expectGoodLook(page, ti, "tabs");
  });

  test("4. Reload keeps the open tab", async ({ page }) => {
    await openSettings(page, "integrations");
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await expect(page).toHaveURL(/tab=integrations/);
    await expect(heading(page, isPhone(page) ? /^Integrations$/ : /^Platform integrations$/)).toBeVisible();
  });
});

test.describe("General", () => {
  test("5. General shows driving, checklist, platforms and ownership", async ({ page }, ti) => {
    await openSettings(page, "general");
    const parts = [/^Drive with Roam Driver/, /^Setup checklist/, /^Your platforms/, /^Ownership/];
    for (const h of parts) await expect(isPhone(page) ? page.getByRole("button", { name: h }) : heading(page, h)).toBeVisible();
    if (isPhone(page)) {
      await expectGoodLook(page, ti, "general-list");
      for (const [i, h] of parts.entries()) {
        await press(page, h);
        await expect(heading(page, h)).toBeVisible();
        await expectGoodLook(page, ti, `general-part-${i}`);
        await press(page, "Back");
      }
      await press(page, parts[0]);
    }
    await expect(page.getByRole("button", { name: "Enable my driver account" }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Get the Roam Driver app" }).filter({ visible: true })).toHaveAttribute("href", /play\.google\.com.*co\.roamenterprise\.driver/);
    await expectGoodLook(page, ti, "general");
  });

  test("6. Ticking a checklist step crosses it out; Reset checklist clears it", async ({ page }) => {
    await openPart(page, /^Setup checklist/);
    const step = page.getByRole("checkbox", { name: /Add or invite drivers/ }).filter({ visible: true }).first();
    await step.scrollIntoViewIfNeeded();
    if ((await step.getAttribute("aria-checked")) === "true") await step.click();
    await step.click();
    await expect(step).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/\d+\/\d+ done/).first()).toBeVisible();
    await press(page, "Reset checklist");
    await expect(step).toHaveAttribute("aria-checked", "false");
  });

  test("7. Checklist ticks stay after a reload", async ({ page }) => {
    await openPart(page, /^Setup checklist/);
    const step = page.getByRole("checkbox", { name: /Configure earnings policy/ }).filter({ visible: true }).first();
    await step.scrollIntoViewIfNeeded();
    if ((await step.getAttribute("aria-checked")) !== "true") await step.click();
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await expect(page.getByRole("checkbox", { name: /Configure earnings policy/ }).filter({ visible: true }).first()).toHaveAttribute("aria-checked", "true");
    await press(page, "Reset checklist");
  });

  test("8. Preferences: phone opens its own step, desktop shows it on General", async ({ page }, ti) => {
    await openSettings(page, "general");
    if (isPhone(page)) {
      await press(page, /^Preferences/);
      await expect(page).toHaveURL(/tab=preferences/);
      await expect(heading(page, /^Preferences$/)).toBeVisible();
    }
    // Nothing on it can be changed on a phone, so there is nothing to save.
    await expect(page.getByRole("button", { name: "Save changes" }).filter({ visible: true })).toHaveCount(isPhone(page) ? 0 : 1);
    const dark = page.getByRole("switch", { name: /Dark mode/ }).or(page.getByRole("button", { name: /^Dark mode/ })).filter({ visible: true });
    // Fleet is light only on phones: no dark switch there.
    if (isPhone(page)) await expect(dark).toHaveCount(0);
    else await expect(dark.first()).toBeVisible();
    await expectGoodLook(page, ti, "preferences");
    if (isPhone(page)) {
      await press(page, "Back");
      await expect(page).toHaveURL(/tab=general/);
    }
  });

  test("9. Ownership: Start transfer waits until a team member is chosen", async ({ page }) => {
    await openPart(page, /^Ownership/);
    const start = page.getByRole("button", { name: "Start ownership transfer" }).filter({ visible: true }).first();
    await start.scrollIntoViewIfNeeded();
    await expect(start).toBeDisabled();
    await expect(page.getByText(/Choose a team member first|Invite someone in User Management first/).first()).toBeVisible();
  });
});

test.describe("Integrations and Help", () => {
  test("10. Connect opens the Uber Fleet setup; Close shuts it", async ({ page }, ti) => {
    await openSettings(page, "integrations");
    await press(page, "Connect");
    const d = openDialog(page);
    await expect(d.getByText("Uber Fleet setup").first()).toBeVisible();
    await expect(d.getByRole("button", { name: "Connect now" }).or(d.getByRole("link", { name: "Connect now" })).first()).toBeVisible();
    await expectGoodLook(page, ti, "uber-setup");
    await closeTop(page);
    await expect(page.getByText("Uber Fleet setup")).toHaveCount(0);
  });

  test("11. Setup guide opens the same steps", async ({ page }) => {
    await openSettings(page, "integrations");
    await press(page, "Setup guide");
    await expect(openDialog(page).getByText("Uber Fleet setup").first()).toBeVisible();
    await closeTop(page);
  });

  test("12. Help: guides, install help and a working Contact support email", async ({ page }, ti) => {
    await openSettings(page, "help");
    if (isPhone(page)) await expect(page.getByText(/^Install (on desktop|Roam Fleet)$/)).toBeVisible();
    else for (const h of [/^Documentation & training$/, /^Install on desktop$/]) await expect(heading(page, h)).toBeVisible();
    const contact = page.locator('a[href^="mailto:"]').filter({ hasText: /Contact support/ }).first();
    await expect(contact).toBeVisible();
    await expectGoodLook(page, ti, "help");
  });
});

test.describe("Account", () => {
  test("13. Account menu lists the account actions", async ({ page }, ti) => {
    await openSettings(page);
    await openAccountMenu(page);
    for (const n of ["User Management", "Settings", "Delete my account", "Log out"]) {
      await expect(page.getByRole("menuitem", { name: n }).or(page.getByRole("button", { name: n })).filter({ visible: true }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "account-menu");
    await page.keyboard.press("Escape");
  });

  test("14. Delete my account: a company owner is told to hand over first", async ({ page }, ti) => {
    await openSettings(page);
    await openAccountMenu(page);
    await pickAccount(page, "Delete my account");
    const d = openDialog(page);
    await expect(d.getByText("Hand over your company first").first()).toBeVisible();
    await expect(d.getByRole("button", { name: "Hand over ownership" })).toBeVisible();
    await expectGoodLook(page, ti, "delete-blocked");
    await closeTop(page);
    await expect(page.getByText("Hand over your company first")).toHaveCount(0);
  });

  test("15. Hand over ownership leads to the Ownership card", async ({ page }) => {
    await openSettings(page);
    await openAccountMenu(page);
    await pickAccount(page, "Delete my account");
    await openDialog(page).getByRole("button", { name: "Hand over ownership" }).click();
    await page.waitForTimeout(1500);
    await expect(heading(page, /^Ownership$/)).toBeVisible();
  });

  test("16. Offline: the page says so instead of going blank", async ({ page, context }) => {
    await openPart(page, /^Setup checklist/);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(isPhone(page) ? page.getByRole("button", { name: /no signal/ }) : page.getByText(/offline/i).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
    await expect(heading(page, /^Setup checklist$/)).toBeVisible();
    await context.setOffline(false);
  });
});

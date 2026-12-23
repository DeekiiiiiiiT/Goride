import { expect, test } from "@playwright/test";
import {
  CAR,
  carAction,
  menuItem,
  closeDialog,
  expectGoodLook,
  isPhone,
  openCarMenu,
  openCarPage,
  openCarTab,
  openDialog,
  openVehicles,
} from "./fleetVehiclesCheckHelpers";
import { expectNoSignalSign, searchBox, topBarBack } from "./fleetPhoneFrame";

/**
 * Vehicles scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing here saves: every pop-up is opened, checked and cancelled, so the fake data stays the same.
 * Run: pnpm check:vehicles
 */

test.describe("Vehicles list", () => {
  test("1. Vehicles opens with its cars and the Add vehicle button", async ({ page }, ti) => {
    await openVehicles(page);
    await expect(page.getByRole("button", { name: /Add vehicle/ }).first()).toBeVisible();
    await expect(page.getByText(CAR).first()).toBeVisible();
    await expectGoodLook(page, ti, "list");
  });

  test("2. Phone shows cards; desktop can switch Cards and Table", async ({ page }, ti) => {
    await openVehicles(page);
    if (isPhone(page)) {
      await expect(page.getByTestId("vehicle-grid")).toBeVisible();
      await expect(page.getByRole("group", { name: "View" })).toBeHidden();
      return;
    }
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: /Table/ }).click();
    await expect(page.locator("table").first()).toBeVisible();
    await expect(page.locator("tr").filter({ hasText: CAR }).first()).toBeVisible();
    await expectGoodLook(page, ti, "table");
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: /Cards/ }).click();
    await expect(page.getByTestId("vehicle-grid")).toBeVisible();
  });

  test("3. Search finds a car", async ({ page }) => {
    await openVehicles(page);
    await (await searchBox(page, "Search vehicles")).fill("Roomy");
    await page.waitForTimeout(700);
    await expect(page.getByText(CAR).first()).toBeVisible();
  });

  test("4. Search with no match says so, and Clear search brings the cars back", async ({ page }, ti) => {
    await openVehicles(page);
    await (await searchBox(page, "Search vehicles")).fill("zzzz-no-such-car");
    await page.waitForTimeout(700);
    await expect(page.getByText(/No vehicles match/).first()).toBeVisible();
    await expectGoodLook(page, ti, "no-match");
    await page.getByRole("button", { name: "Clear search" }).first().click();
    await expect(page.getByText(CAR).first()).toBeVisible();
  });

  test("5. Filters: phone opens a filter sheet, desktop has status and health boxes", async ({ page }, ti) => {
    await openVehicles(page);
    if (isPhone(page)) {
      await page.getByRole("button", { name: /^Filters/ }).first().click();
      await expect(openDialog(page)).toBeVisible();
      await expectGoodLook(page, ti, "filter-sheet");
      await closeDialog(page);
      await expect(openDialog(page)).toHaveCount(0);
      return;
    }
    await expect(page.getByRole("combobox", { name: "Filter by status" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Filter by health" })).toBeVisible();
  });

  test("6. A status filter narrows the list and shows a chip you can remove", async ({ page }) => {
    test.skip(isPhone(page), "desktop filter boxes; the phone sheet is test 5");
    await openVehicles(page);
    await page.getByRole("combobox", { name: "Filter by status" }).click();
    const options = page.getByRole("option");
    await expect(options.nth(1)).toBeVisible();
    await options.nth(1).click();
    await page.waitForTimeout(700);
    const remove = page.getByRole("button", { name: /^Remove / }).first();
    await expect(remove).toBeVisible();
    await remove.click();
    await expect(page.getByText(CAR).first()).toBeVisible();
  });

  test("7. A car's ⋯ menu lists every action", async ({ page }, ti) => {
    await openVehicles(page);
    await openCarMenu(page);
    for (const name of ["View details", /Assign (driver|courier)/, "Log service", "Log fuel", "Delete vehicle"]) {
      await expect(menuItem(page, name)).toBeVisible();
    }
    // The old Send alert item only showed a fake "sent" message; it is gone until drivers can really get alerts.
    await expect(page.getByText(/Send alert/)).toHaveCount(0);
    await expectGoodLook(page, ti, "car-menu");
    await page.keyboard.press("Escape");
  });

  test("8. Assign driver opens a driver list and closes", async ({ page }, ti) => {
    await openVehicles(page);
    await carAction(page, /Assign (driver|courier)/);
    await expect(openDialog(page)).toBeVisible();
    await expectGoodLook(page, ti, "assign-driver");
    await closeDialog(page);
    await expect(openDialog(page)).toHaveCount(0);
  });

  test("9. Log service opens the wizard at step 1 and closes", async ({ page }, ti) => {
    await openVehicles(page);
    await carAction(page, "Log service");
    const d = openDialog(page);
    await expect(d).toBeVisible();
    await expect(d.getByRole("button", { name: "Continue" }).first()).toBeVisible();
    await expectGoodLook(page, ti, "log-service");
    await closeDialog(page);
  });

  test("10. Log fuel opens the Fuel section's Log fuel pop-up for that car, and closes without saving", async ({ page }, ti) => {
    await openVehicles(page);
    await carAction(page, "Log fuel");
    const d = openDialog(page);
    await expect(d.getByRole("heading", { name: /Known fill|Log fuel/ })).toBeVisible({ timeout: 30_000 });
    await expect(d.getByRole("combobox").filter({ hasText: /Roomy/ }).first()).toBeVisible();
    // The pop-up itself belongs to Fuel; its look is checked in the Fuel round.
    await closeDialog(page);
    await expect(openDialog(page)).toHaveCount(0);
  });

  test("11. Delete vehicle asks first; Cancel keeps the car", async ({ page }, ti) => {
    await openVehicles(page);
    await carAction(page, "Delete vehicle");
    const d = page.getByRole("alertdialog");
    await expect(d.getByText("Delete this vehicle?")).toBeVisible();
    await expect(d.getByText(/can't be undone/)).toBeVisible();
    await expectGoodLook(page, ti, "delete-confirm");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(CAR).first()).toBeVisible();
  });

  test("12. Mark handed over (when a car offers it) asks first; Cancel changes nothing", async ({ page }, ti) => {
    await openVehicles(page);
    const menus = page.getByRole("button", { name: /More actions for/ });
    const n = Math.min(await menus.count(), 12);
    let found = false;
    for (let i = 0; i < n && !found; i++) {
      await menus.nth(i).scrollIntoViewIfNeeded();
      await menus.nth(i).click();
      await page.waitForTimeout(500);
      const item = menuItem(page, "Mark handed over");
      if (await item.isVisible().catch(() => false)) {
        await item.click();
        found = true;
      } else {
        await page.keyboard.press("Escape");
        await expect(openDialog(page)).toHaveCount(0);
      }
      await page.waitForTimeout(300);
    }
    test.skip(!found, "no car on the test copy is waiting for a hand-over");
    const d = page.getByRole("alertdialog");
    await expect(d.getByText("Mark vehicle handed over?")).toBeVisible();
    await expectGoodLook(page, ti, "handover-confirm");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toHaveCount(0);
  });

  test("13. Add vehicle opens step 1; Cancel asks first and Stop goes back to the list", async ({ page }, ti) => {
    await openVehicles(page);
    await page.getByRole("button", { name: /Add vehicle/ }).first().click();
    await page.waitForTimeout(900);
    await expect(page.getByText(/Step 1 of|Fitness/).first()).toBeVisible();
    await expectGoodLook(page, ti, "add-step-1");
    await page.getByRole("button", { name: "Cancel" }).first().click();
    await expect(page.getByText("Stop adding this vehicle?")).toBeVisible();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByRole("button", { name: /More actions for/ }).first()).toBeVisible();
  });

  test("14. Rows per page is there and every page button is big enough", async ({ page }, ti) => {
    test.skip(isPhone(page), "phone shows a pager only when there is more than one page");
    await openVehicles(page);
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(500);
    await expect(page.getByRole("combobox", { name: "Rows per page" }).or(page.getByLabel("Rows per page")).first()).toBeVisible();
    await expectGoodLook(page, ti, "pager");
  });
});

test.describe("A car's own page", () => {
  test("15. View details opens the car's page at the top, with 5 tabs", async ({ page }, ti) => {
    await openCarPage(page);
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(50);
    for (const t of ["Performance", "Where is it now", "Odometer", "Km tracking", "Profile"]) {
      await expect(page.getByRole("tab", { name: t, exact: true })).toBeVisible();
    }
    await expect(page.getByText("Lifetime earnings").first()).toBeVisible();
    await expectGoodLook(page, ti, "car-page");
  });

  for (const [i, tab] of ["Performance", "Where is it now", "Odometer", "Km tracking", "Profile"].entries()) {
    test(`${16 + i}. ${tab} tab opens without an error`, async ({ page }, ti) => {
      await openCarPage(page);
      await openCarTab(page, tab);
      await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText(/Something went wrong|is not a function/)).toHaveCount(0);
      await expectGoodLook(page, ti, `tab-${tab}`);
    });
  }

  test("21. Profile shows General Info, Documents, Maintenance and Equipment", async ({ page }, ti) => {
    await openCarPage(page);
    await openCarTab(page, "Profile");
    // Equipment only shows when Inventory is switched on for the company.
    for (const t of ["General Info", "Documents", "Maintenance", "Equipment"]) {
      const sub = page.getByRole("tab", { name: t }).first();
      if (t === "Equipment" && !(await sub.isVisible().catch(() => false))) continue;
      await expect(sub).toBeVisible();
      await sub.click();
      await page.waitForTimeout(700);
      await expect(page.getByText(/Something went wrong|is not a function/)).toHaveCount(0);
    }
    await expectGoodLook(page, ti, "profile-subtabs");
  });

  test("22. Odometer: Manual odometer entry opens and closes without saving", async ({ page }, ti) => {
    await openCarPage(page);
    await openCarTab(page, "Odometer");
    await page.getByRole("button", { name: /Manual odometer entry/ }).first().click();
    await expect(openDialog(page)).toBeVisible();
    await page.waitForTimeout(500); // let the pop-up finish growing in before measuring
    await expectGoodLook(page, ti, "update-odometer");
    await closeDialog(page);
    await expect(openDialog(page)).toHaveCount(0);
  });

  test("23. The car page's ⋯ menu works (no View details there)", async ({ page }) => {
    await openCarPage(page);
    await openCarMenu(page);
    await expect(menuItem(page, "Log service")).toBeVisible();
    await expect(menuItem(page, "View details")).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("24. Back to Vehicles returns to the list", async ({ page }) => {
    await openCarPage(page);
    await (isPhone(page) ? topBarBack(page) : page.getByRole("button", { name: /Back to Vehicles/ }).first()).click();
    await expect(page.getByRole("button", { name: /Add vehicle/ }).first()).toBeVisible();
    await expect(page.getByText(CAR).first()).toBeVisible();
  });
});

test.describe("Coming back", () => {
  test("25. Reload on Vehicles stays on Vehicles", async ({ page }) => {
    await openVehicles(page);
    await page.reload();
    await expect(page.getByRole("button", { name: /More actions for/ }).first()).toBeVisible({ timeout: 30_000 });
    expect(new URL(page.url()).pathname).toBe("/vehicles");
  });

  test("26. Offline: the app says it's offline and comes back", async ({ page, context }) => {
    await openVehicles(page);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expectNoSignalSign(page);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText(CAR).first()).toBeVisible();
  });
});

test("27. Signed out → Vehicles link goes to sign-in", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await page.goto(`${baseURL}/vehicles`);
  await expect(page.locator("#email")).toBeVisible({ timeout: 30_000 });
  await ctx.close();
});

import { expect, test } from "@playwright/test";
import {
  closeTop,
  expectGoodLook,
  isPhone,
  openDialog,
  openFromMenu,
  openInventory,
  openMoreMenu,
  pickMenu,
  press,
} from "./fleetInventoryCheckHelpers";
import { searchBox } from "./fleetPhoneFrame";

/**
 * Inventory scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing here saves: every pop-up is opened, checked and cancelled, so the fake data stays the same.
 * Run: pnpm check:inventory
 */

const dialogTitle = (page: import("@playwright/test").Page, t: RegExp) => openDialog(page).getByText(t).first();

test.describe("Overview", () => {
  test("1. Inventory opens on Overview with its sections and buttons", async ({ page }, ti) => {
    await openInventory(page);
    if (!isPhone(page)) {
      await expect(page.getByRole("tab", { name: /Overview/ }).first()).toBeVisible();
      await expect(page.getByRole("tab", { name: /Stock/ }).first()).toBeVisible();
      await expect(page.getByRole("tab", { name: /Vehicle kits/ }).first()).toBeVisible();
    }
    await expect(page.getByTestId("low-or-out-count").first()).toBeVisible();
    await expectGoodLook(page, ti, "overview");
  });

  test("2. The ⋯ menu lists Settings, Locations, Setup guide and Export", async ({ page }, ti) => {
    await openInventory(page);
    await openMoreMenu(page);
    for (const n of ["Settings", "Locations", "Setup guide", "Export"]) {
      await expect(page.getByRole("menuitem", { name: n }).or(openDialog(page).getByRole("button", { name: n })).filter({ visible: true }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "more-menu");
  });

  test("3. Receive opens and Close leaves it unsaved", async ({ page }, ti) => {
    await openInventory(page);
    await press(page, /^Receive$/);
    await expect(dialogTitle(page, /Receive stock/)).toBeVisible();
    await expect(openDialog(page).getByLabel("Into location")).toBeVisible();
    await expectGoodLook(page, ti, "receive");
    await closeTop(page);
    await expect(page.getByText("Receive stock")).toHaveCount(0);
  });

  test("4. Issue to cars opens and closes", async ({ page }, ti) => {
    await openInventory(page);
    if (isPhone(page)) {
      await openMoreMenu(page);
      await pickMenu(page, /^Issue$/);
    } else await press(page, /^Issue$/);
    await expect(dialogTitle(page, /Issue to cars/)).toBeVisible();
    await expectGoodLook(page, ti, "issue");
    await closeTop(page);
    await expect(page.getByText("Issue to cars")).toHaveCount(0);
  });
});

test.describe("Stock", () => {
  test("5. Stock lists items (cards on phone, table on desktop)", async ({ page }, ti) => {
    await openInventory(page, "stock");
    if (isPhone(page)) await expect(page.getByTestId("stock-card").first()).toBeVisible();
    else await expect(page.locator("table tbody tr").first()).toBeVisible();
    await expectGoodLook(page, ti, "stock");
  });

  test("6. Search with no match says so; Reset brings items back", async ({ page }, ti) => {
    await openInventory(page, "stock");
    await (await searchBox(page, /^Search (stock|name, code)/)).fill("zzzz-no-such-item");
    await page.waitForTimeout(900);
    if (isPhone(page)) await expect(page.getByTestId("stock-card")).toHaveCount(0);
    else await expect(page.locator("table tbody tr").filter({ hasText: /zzzz|No / }).or(page.getByText(/No (items|stock)/)).first()).toBeVisible();
    await expectGoodLook(page, ti, "stock-no-match");
    await (await searchBox(page, /^Search (stock|name, code)/)).fill("");
    await page.waitForTimeout(900);
    if (isPhone(page)) await expect(page.getByTestId("stock-card").first()).toBeVisible();
  });

  test("7. Filters: phone sheet, desktop Location / Status / Type boxes", async ({ page }, ti) => {
    await openInventory(page, "stock");
    if (isPhone(page)) {
      await press(page, "Filters");
      await expect(openDialog(page)).toBeVisible();
      await expectGoodLook(page, ti, "stock-filters");
      await press(page, /^Show \d+/);
      return;
    }
    for (const n of ["Location", "Status", "Type"]) await expect(page.getByLabel(n, { exact: true }).first()).toBeVisible();
  });

  test("8. An item's actions: Issue to car opens Issue", async ({ page }, ti) => {
    await openInventory(page, "stock");
    if (isPhone(page)) {
      await page.getByRole("button", { name: /^More for / }).first().click();
      await page.waitForTimeout(700);
      await expect(openDialog(page).getByRole("button", { name: "Move stock" })).toBeVisible();
      await expectGoodLook(page, ti, "stock-row-sheet");
      await pickMenu(page, "Issue to car");
    } else {
      await page.getByRole("button", { name: /^Issue / }).first().click();
      await page.waitForTimeout(900);
    }
    await expect(dialogTitle(page, /Issue to cars/)).toBeVisible();
    await closeTop(page);
  });

  test("9. Move stock opens from an item and closes", async ({ page }, ti) => {
    test.skip(!isPhone(page), "desktop reaches Move stock from the item page");
    await openInventory(page, "stock");
    await page.getByRole("button", { name: /^More for / }).first().click();
    await page.waitForTimeout(700);
    await pickMenu(page, "Move stock");
    await expect(openDialog(page).getByRole("tablist", { name: "Kind of change" })).toBeVisible();
    await expectGoodLook(page, ti, "move-stock");
    await closeTop(page);
  });

  test("10. Add item opens New item and Close leaves it", async ({ page }, ti) => {
    await openInventory(page, "stock");
    if (isPhone(page)) {
      await openMoreMenu(page);
      await pickMenu(page, "Add item");
    } else await page.getByTestId("stock-add-item").click();
    await page.waitForTimeout(900);
    await expect(page.getByRole("heading", { name: "New item" })).toBeVisible();
    await expectGoodLook(page, ti, "new-item");
    await page.locator("#close-drawer-btn").click();
    await expect(page.getByRole("heading", { name: "New item" })).toHaveCount(0);
  });

  test("11. Tapping an item opens its detail", async ({ page }, ti) => {
    await openInventory(page, "stock");
    if (isPhone(page)) await page.getByRole("button", { name: "Open item" }).first().click();
    else await page.locator("table tbody tr td button").first().click();
    await page.waitForTimeout(1200);
    await expect(page.getByText("Where it is").first()).toBeVisible();
    await expectGoodLook(page, ti, "item-detail");
  });
});

test.describe("Vehicle kits", () => {
  test("12. Vehicle kits shows cars and their kit state", async ({ page }, ti) => {
    await openInventory(page, "vehicle-kits");
    await expect(page.getByTestId("kit-car-card").or(page.getByTestId("kit-matrix")).first()).toBeVisible();
    await expectGoodLook(page, ti, "vehicle-kits");
  });

  test("13. Your kits list opens the kit editor", async ({ page }, ti) => {
    await openInventory(page, "vehicle-kits");
    const view = page.getByRole("group", { name: /Kit view|Vehicle kits view/ }).or(page.getByRole("tablist", { name: /Kit view|Vehicle kits view/ })).first();
    const kitsBtn = view.getByRole("button", { name: /kits/i }).or(view.getByRole("tab", { name: /kits/i })).first();
    if (await kitsBtn.isVisible().catch(() => false)) { await kitsBtn.click(); await page.waitForTimeout(900); }
    await expect(page.getByTestId("kit-list-panel")).toBeVisible();
    await expectGoodLook(page, ti, "kit-list");
    const open = page.getByTestId("kit-open").first();
    if (await open.isVisible().catch(() => false)) {
      await open.click();
      await page.waitForTimeout(1200);
      await expect(page.getByText("Edit kit").first()).toBeVisible();
      await expectGoodLook(page, ti, "kit-editor");
    }
  });
});

test.describe("Assets", () => {
  test("14. Serial-numbered assets list", async ({ page }, ti) => {
    await openInventory(page, "assets");
    await expect(page.getByTestId(isPhone(page) ? "asset-card" : "asset-row").first()).toBeVisible();
    await expectGoodLook(page, ti, "assets");
  });

  test("15. Register asset opens and closes", async ({ page }, ti) => {
    await openInventory(page, "assets");
    if (isPhone(page)) {
      const direct = page.getByRole("button", { name: /Register asset/ }).filter({ visible: true }).first();
      if (await direct.isVisible().catch(() => false)) await direct.click();
      else { await openMoreMenu(page); await pickMenu(page, /Register asset/); }
    } else await press(page, /Register asset/);
    await page.waitForTimeout(900);
    await expect(dialogTitle(page, /Register asset/)).toBeVisible();
    await expectGoodLook(page, ti, "register-asset");
    await closeTop(page);
  });

  for (const [n, action, title] of [
    [16, "Move", /Move/],
    [17, "Send to repair", /repair/i],
    [18, "Mark faulty", /condition|faulty/i],
  ] as const) {
    test(`${n}. Asset ⋯ ${action} opens its pop-up and closes`, async ({ page }, ti) => {
      await openInventory(page, "assets");
      await page.getByRole("button", { name: /^More for / }).first().click();
      await page.waitForTimeout(700);
      const item = page.getByRole("menuitem", { name: action, exact: true }).or(openDialog(page).getByRole("button", { name: action, exact: true })).filter({ visible: true }).first();
      test.skip(!(await item.isVisible().catch(() => false)), `${action} is not offered for this asset`);
      await item.click();
      await page.waitForTimeout(1000);
      await expect(dialogTitle(page, title)).toBeVisible();
      await expectGoodLook(page, ti, `asset-${action}`);
      await closeTop(page);
    });
  }

  test("19. An asset's own page shows its serial number", async ({ page }, ti) => {
    await openInventory(page, "assets");
    if (isPhone(page)) await page.getByRole("button", { name: "Open asset" }).first().click();
    else {
      await page.getByRole("button", { name: /^More for / }).first().click();
      await page.waitForTimeout(700);
      await pickMenu(page, /^Open$/);
    }
    await page.waitForTimeout(1200);
    await expect(page.getByText("Serial number").first()).toBeVisible();
    await expectGoodLook(page, ti, "asset-page");
  });
});

test.describe("History", () => {
  test("20. History lists movements and the type filter works", async ({ page }, ti) => {
    await openInventory(page, "movements");
    await expect(page.getByLabel("Search item, reference or place")).toBeVisible();
    await expectGoodLook(page, ti, "history");
    if (!isPhone(page)) {
      await page.getByRole("tab", { name: "Receive", exact: true }).or(page.getByRole("button", { name: "Receive", exact: true })).filter({ visible: true }).first().click();
      await page.waitForTimeout(900);
      await expectGoodLook(page, ti, "history-receive");
    }
  });

  test("21. Reverse movement asks for a reason and can be cancelled", async ({ page }, ti) => {
    await openInventory(page, "movements");
    if (isPhone(page)) {
      await expect(page.getByTestId("movement-row").first()).toBeVisible({ timeout: 30_000 });
      const more = page.getByRole("button", { name: /^More for / }).first();
      if (await more.isVisible().catch(() => false)) { await more.click(); await page.waitForTimeout(700); }
    }
    const rev = page.getByRole("button", { name: "Reverse", exact: true }).filter({ visible: true }).first();
    test.skip(!(await rev.isVisible().catch(() => false)), "no movement that can be reversed on the test copy");
    await rev.click();
    await page.waitForTimeout(900);
    await expect(page.locator("#reverse-reason")).toBeVisible();
    await expectGoodLook(page, ti, "reverse");
    await page.getByRole("dialog", { name: "Reverse movement" }).getByRole("button", { name: "Close" }).click();
    await expect(page.locator("#reverse-reason")).toHaveCount(0);
  });
});

test.describe("Alerts", () => {
  test("22. Alerts list with Open / Snoozed / Done", async ({ page }, ti) => {
    await openInventory(page, "alerts");
    await expect(page.getByTestId("alert-card").first()).toBeVisible();
    if (!isPhone(page)) for (const n of [/^Open/, /^Snoozed/, /^Done/]) await expect(page.getByRole("tab", { name: n }).first()).toBeVisible();
    await expectGoodLook(page, ti, "alerts");
  });

  test("23. Snooze on a stored alert opens the snooze pop-up and Cancel leaves it", async ({ page }, ti) => {
    await openInventory(page, "alerts");
    const card = page.getByTestId("alert-card").first();
    await card.getByRole("button", { name: /More|actions/i }).first().click();
    await page.waitForTimeout(700);
    const snooze = page.getByRole("menuitem", { name: "Snooze" }).or(openDialog(page).getByRole("button", { name: "Snooze", exact: true })).filter({ visible: true }).first();
    test.skip(!(await snooze.isVisible().catch(() => false)), "first alert works itself out (no snooze)");
    await snooze.click();
    await page.waitForTimeout(900);
    await expect(page.getByTestId("snooze-alert-save")).toBeVisible();
    await expectGoodLook(page, ti, "snooze-alert");
    await page.getByRole("button", { name: "Cancel" }).filter({ visible: true }).last().click();
    await expect(page.getByTestId("snooze-alert-save")).toHaveCount(0);
  });

  test("24. A driver report opens the Update reported item drawer", async ({ page }, ti) => {
    await openInventory(page, "alerts");
    const card = page.getByTestId("alert-card").filter({ hasText: /driver reports/i }).first();
    test.skip(!(await card.isVisible().catch(() => false)), "no driver report on the test copy");
    if (isPhone(page)) await card.getByRole("button", { name: "Open record" }).click();
    else { await card.click(); await page.waitForTimeout(600); await press(page, "Open record"); }
    await page.waitForTimeout(1200);
    await expect(page.getByText("Update reported item").first()).toBeVisible();
    await expect(page.locator("#driver-message-input")).toBeVisible();
    await expectGoodLook(page, ti, "driver-report");
    await page.locator("#btn-close-action").click();
    await expect(page.getByText("Update reported item")).toHaveCount(0);
  });
});

test.describe("Settings and setup", () => {
  test("25. Settings shows What drivers see and Item categories", async ({ page }, ti) => {
    await openFromMenu(page, "Settings");
    await expect(page.getByText("What drivers see").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Item categories").filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "settings");
  });

  test("26. Alerts & escalation: safety rules can't be snoozed", async ({ page }, ti) => {
    await openFromMenu(page, "Settings");
    await press(page, /Alerts & escalation/);
    await expect(page.getByText(/Never snoozed/).first()).toBeVisible();
    await expectGoodLook(page, ti, "alert-rules");
    const locked = page.getByRole("switch").filter({ visible: true });
    expect(await locked.count()).toBeGreaterThan(0);
    const disabled = await locked.evaluateAll((els) => els.filter((e) => (e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true").length);
    expect(disabled, "safety switches are locked").toBeGreaterThanOrEqual(2);
  });

  test("27. Locations lists stores and cars; New location opens and Cancel keeps the store", async ({ page }, ti) => {
    await openFromMenu(page, "Locations");
    await expect(page.getByText("Main store").first()).toBeVisible();
    await expect(page.getByText(/Supplier \(virtual\)/)).toHaveCount(0);
    await expectGoodLook(page, ti, "locations");
    const before = isPhone(page) ? null : await page.locator("#loc-name").inputValue();
    await press(page, /New location/);
    await expect(page.locator("#new-loc-name")).toBeVisible();
    await expectGoodLook(page, ti, "new-location");
    await page.getByRole("button", { name: "Cancel" }).filter({ visible: true }).last().click();
    await page.waitForTimeout(500);
    await expect(page.locator("#new-loc-name")).toHaveCount(0);
    if (before !== null) await expect(page.locator("#loc-name")).toHaveValue(before);
  });

  test("28. Setup guide shows 3 steps", async ({ page }, ti) => {
    await openFromMenu(page, "Setup guide");
    await expect(page.getByText(/of 3 steps done/).first()).toBeVisible();
    await expectGoodLook(page, ti, "setup");
  });

  test("29. Load starter list opens Import with the starter items filled in", async ({ page }, ti) => {
    await openFromMenu(page, "Setup guide");
    await press(page, /Load starter list/);
    await page.waitForTimeout(1500);
    await expect(page.getByText(/Step 2 of 3|Check the list/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Add \d+ items?$/ })).toBeVisible();
    await expectGoodLook(page, ti, "import-starter");
  });

  test("30. Import CSV opens on Choose your file", async ({ page }, ti) => {
    await openFromMenu(page, "Setup guide");
    await press(page, /Import CSV/);
    await expect(page.getByText(/Choose your file/).first()).toBeVisible();
    await expectGoodLook(page, ti, "import");
  });

  test("31. Opening balances opens on the main store", async ({ page }, ti) => {
    await openFromMenu(page, "Setup guide");
    await press(page, /Enter opening balances/);
    await page.waitForTimeout(1200);
    await expect(page.getByRole("tab", { selected: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.locator("#summary-total-cost")).toBeVisible();
    await expectGoodLook(page, ti, "opening-balances");
  });
});

test.describe("Review fixes", () => {
  test("32. Back from Alerts & escalation and Locations returns to Settings", async ({ page }) => {
    await openFromMenu(page, "Settings");
    for (const sub of [/Alerts & escalation/, /^Locations/]) {
      await press(page, sub);
      await press(page, /^Back$/);
      await expect(page.getByText("What drivers see").filter({ visible: true }).first()).toBeVisible();
    }
  });

  test("33. Opening balances: lines stay with their place, and a blank cost blocks Review", async ({ page }, ti) => {
    await openFromMenu(page, "Setup guide");
    await press(page, /Enter opening balances/);
    await page.waitForTimeout(1200);
    const pick = page.locator("#item-search-input");
    const value = await pick.locator("option").nth(1).getAttribute("value");
    await pick.selectOption(value!);
    await press(page, /^Add line$/);
    const cost = page.getByRole("textbox", { name: /^Unit cost of / }).first();
    await cost.fill("");
    await expect(page.getByText(/Every line needs a quantity and a cost/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Review/ })).toBeDisabled();
    await expectGoodLook(page, ti, "opening-missing-cost");
    const tabs = page.getByRole("tablist", { name: "Place" }).getByRole("tab");
    await tabs.nth(1).click();
    await page.waitForTimeout(500);
    await expect(page.getByRole("textbox", { name: /^Unit cost of / })).toHaveCount(0);
    await tabs.nth(0).click();
    await page.waitForTimeout(500);
    await expect(page.getByRole("textbox", { name: /^Unit cost of / })).toHaveCount(1);
  });

  test("34. Receive: removing the only line leaves the list empty", async ({ page }) => {
    await openInventory(page);
    await press(page, /^Receive$/);
    const remove = openDialog(page).getByRole("button", { name: /^Remove / }).first();
    await remove.click();
    await page.waitForTimeout(800);
    await expect(openDialog(page).getByRole("button", { name: /^Remove / })).toHaveCount(0);
  });
});

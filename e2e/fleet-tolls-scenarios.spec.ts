import { expect, test, type Page } from "@playwright/test";
import { addTestTag, closeTop, expectGoodLook, isPhone, openTolls, press, tagAction, top } from "./fleetTollsCheckHelpers";
import { expectNoSignalSign, searchBox } from "./fleetPhoneFrame";

/**
 * Toll Management scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * The test copy has no toll tags, so each size adds its own test tag (tag number ZZTEST99xxxx), uses it,
 * assigns it to a car without a tag and unassigns it again, then retires it. No other tag or car is changed.
 * Alert amounts are never saved. Run: pnpm check:tolls
 */

const tagCard = (page: Page, last4: string) =>
  isPhone(page)
    ? page.locator("li").filter({ has: page.getByRole("button", { name: `More actions for tag ending ${last4}` }) })
    : page.locator("tr").filter({ has: page.getByRole("button", { name: `Edit tag ending ${last4}` }) });

test.describe.serial("Tag Inventory", () => {
  let last4 = "";

  test("1. Page shows numbers, search and the right buttons for the size", async ({ page }, ti) => {
    await openTolls(page, "tags");
    for (const label of isPhone(page) ? ["Tags", "Unassigned", "Low balance"] : ["Total tags", "Assigned", "Unassigned", "Low balance", "Unknown balance"]) {
      await expect(page.getByText(label, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    }
    await expect((await searchBox(page, /^Search tags?\b/))).toBeVisible();
    if (isPhone(page)) {
      await expect(page.getByRole("button", { name: "More Tag Inventory actions" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Filter tags" })).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { name: "Alert settings" })).toBeVisible();
      for (const n of ["Export CSV", "Import tags"]) await expect(page.getByRole("button", { name: n })).toBeVisible();
    }
    await expectGoodLook(page, ti, "tag-inventory");
  });

  test("2. Add tag: empty tag number is caught; Cancel adds nothing", async ({ page }, ti) => {
    await openTolls(page, "tags");
    await press(page, /^Add tag$/);
    const d = top(page);
    await expect(d.getByText("Add toll tag").first()).toBeVisible();
    await expectGoodLook(page, ti, "add-tag");
    await d.getByRole("button", { name: /^Add tag$/ }).click();
    await expect(d.getByRole("alert")).toContainText("Enter the tag number");
    await closeTop(page);
    await expect(top(page)).toHaveCount(0);
  });

  test("2b. Choosing a date fills the Date added box", async ({ page }) => {
    await openTolls(page, "tags");
    await press(page, /^Add tag$/);
    await top(page).getByRole("button", { name: "Choose a date" }).click();
    await page.waitForTimeout(800);
    if (isPhone(page)) {
      await expect(top(page).getByRole("button", { name: "Choose date" })).toBeDisabled();
      await top(page).getByRole("gridcell", { name: "15" }).first().click();
      await top(page).getByRole("button", { name: "Choose date" }).click();
    } else {
      await page.getByRole("gridcell", { name: "15" }).first().click();
      await page.keyboard.press("Escape");
    }
    await page.waitForTimeout(600);
    await expect(top(page).getByText("Add toll tag").first()).toBeVisible();
    await expect(top(page).getByRole("button", { name: /^15 [A-Z][a-z]{2} \d{4}$/ })).toBeVisible();
    await closeTop(page);
  });

  test("3. Add tag saves a new tag and shows only its last 4 digits", async ({ page }) => {
    last4 = await addTestTag(page);
    const row = tagCard(page, last4);
    await expect(row).toBeVisible();
    await expect(row).toContainText("••••");
    await expect(row).toContainText(last4);
    await expect(row).not.toContainText(`ZZTEST99${last4}`);
    await expect(row).toContainText("Unassigned");
  });

  test("4. Search finds the tag; a search with no match says so and can be cleared", async ({ page }) => {
    await openTolls(page, "tags");
    const box = (await searchBox(page, /^Search tags?\b/));
    await box.fill(last4);
    await expect(tagCard(page, last4)).toBeVisible();
    await box.fill("no-such-tag-zz");
    await expect(page.getByText("No tags match")).toBeVisible();
    await press(page, "Clear search");
    await expect(box).toHaveValue("");
  });

  test("5. Provider filter (phone sheet, desktop dropdown)", async ({ page }, ti) => {
    await openTolls(page, "tags");
    if (isPhone(page)) {
      await press(page, "Filter tags");
      await expectGoodLook(page, ti, "filter-sheet");
      await top(page).getByRole("combobox", { name: "Provider" }).selectOption("JRC");
      await top(page).getByRole("button", { name: /^Show \d+ tags?$/ }).click();
      await expect(page.getByRole("button", { name: "Filter tags, 1 filter on" })).toBeVisible();
      await expect(tagCard(page, last4)).toBeVisible();
      await press(page, "Filter tags, 1 filter on");
      await top(page).getByRole("button", { name: "Clear filter" }).click();
      await expect(page.getByRole("button", { name: "Filter tags" })).toBeVisible();
    } else {
      const sel = page.getByRole("combobox", { name: "Provider" });
      await sel.selectOption("JRC");
      await expect(tagCard(page, last4)).toBeVisible();
      await sel.selectOption("all");
    }
  });

  test("6. Edit tag changes its status", async ({ page }, ti) => {
    await openTolls(page, "tags");
    await tagAction(page, last4, "edit");
    const d = top(page);
    await expect(d.getByText("Edit toll tag").first()).toBeVisible();
    await expectGoodLook(page, ti, "edit-tag");
    await d.getByLabel("Status").selectOption("Damaged");
    await d.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Toll tag updated/i).first()).toBeVisible();
    await expect(tagCard(page, last4)).toContainText("Damaged");
  });

  test("7. Assign to a car: button waits for a car; assign and see the history", async ({ page }, ti) => {
    await openTolls(page, "tags");
    await tagAction(page, last4, "assign");
    let d = top(page);
    await expect(d.getByText("Assign toll tag").first()).toBeVisible();
    await expect(top(page).getByRole("button", { name: "Assign tag" })).toBeDisabled();
    await top(page).getByRole("button", { name: "Car" }).click();
    await page.waitForTimeout(800);
    await expectGoodLook(page, ti, "choose-car");
    const free = top(page).getByRole("option").filter({ hasNotText: "Has a tag" });
    test.skip((await free.count()) === 0, "Every test-copy car already has a tag");
    await free.first().click();
    await page.waitForTimeout(600);
    d = top(page);
    await expect(d.getByRole("button", { name: "Assign tag" })).toBeEnabled();
    await d.getByRole("button", { name: "Assign tag" }).click();
    await expect(page.getByText(/Tag assigned/i).first()).toBeVisible();
    const row = tagCard(page, last4);
    await expect(row.getByText("Unassigned")).toHaveCount(0);

    await tagAction(page, last4, "history");
    if (isPhone(page)) await press(page, "Car history", "tab");
    else await expect(page.getByRole("heading", { name: "Car history" })).toBeVisible();
    await expect(page.getByText("Current").first()).toBeVisible();
    await expectGoodLook(page, ti, "tag-detail");
    await press(page, isPhone(page) ? /^Back$/ : "Back to Tag Inventory");

  });

  test("8. A car that already has a tag gets a warning before assigning", async ({ page }) => {
    // A second test tag, offered the car that now holds the first one; nothing is assigned.
    const other = await addTestTag(page);
    await tagAction(page, other, "assign");
    await top(page).getByRole("button", { name: "Car" }).click();
    await page.waitForTimeout(800);
    const taken = top(page).getByRole("option").filter({ hasText: "Has a tag" });
    test.skip((await taken.count()) === 0, "No test-copy car has a tag");
    await taken.first().click();
    await expect(top(page).getByText(/already has a tag ending \d{4}/)).toBeVisible();
    await closeTop(page);
    await tagAction(page, other, "retire");
    await top(page).getByLabel("Retire reason").fill("Playwright test tag");
    await top(page).getByRole("button", { name: "Retire tag" }).click();
    await expect(tagCard(page, other)).toHaveCount(0);
  });

  test("8b. Unassign asks first; Keep it keeps the car, Unassign takes it off", async ({ page }) => {
    await openTolls(page, "tags");
    await tagAction(page, last4, "unassign");
    await expect(top(page).getByText("Unassign this tag?")).toBeVisible();
    await top(page).getByRole("button", { name: "Keep it" }).click();
    await expect(tagCard(page, last4).getByText("Unassigned")).toHaveCount(0);
    await tagAction(page, last4, "unassign");
    await top(page).getByRole("button", { name: /^Unassign$/ }).click();
    await expect(page.getByText(/Tag unassigned/i).first()).toBeVisible();
    await expect(tagCard(page, last4)).toContainText("Unassigned");
  });

  test("9. Retire asks first, needs a reason, then removes the tag", async ({ page }, ti) => {
    await openTolls(page, "tags");
    await tagAction(page, last4, "retire");
    const d = top(page);
    await expect(d.getByText("Retire this tag?")).toBeVisible();
    await expectGoodLook(page, ti, "retire");
    await d.getByRole("button", { name: "Retire tag" }).click();
    await expect(page.getByText(/Add a reason/i).first()).toBeVisible();
    await expect(top(page).getByText("Retire this tag?")).toBeVisible();
    await top(page).getByRole("button", { name: "Keep it" }).click();
    await expect(tagCard(page, last4)).toBeVisible();
    await tagAction(page, last4, "retire");
    await top(page).getByLabel("Retire reason").fill("Playwright test tag");
    await top(page).getByRole("button", { name: "Retire tag" }).click();
    await expect(page.getByText(/Toll tag retired/i).first()).toBeVisible();
    await expect(tagCard(page, last4)).toHaveCount(0);
  });
});

test.describe("Tag Inventory · more", () => {
  test("10. Alert settings: desktop card, phone sheet from ⋯", async ({ page }, ti) => {
    await openTolls(page, "tags");
    if (isPhone(page)) {
      await press(page, "More Tag Inventory actions");
      for (const n of ["Alert settings", "Import tags", "Export CSV"]) await expect(top(page).getByRole("button", { name: n })).toBeVisible();
      await top(page).getByRole("button", { name: "Alert settings" }).click();
      await page.waitForTimeout(800);
    }
    await expect(page.getByLabel("Low-balance alert (J$)")).toBeVisible();
    await expect(page.getByLabel("Car off the road (J$ / day)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save alert" })).toBeVisible();
    await expectGoodLook(page, ti, "alert-settings");
    if (isPhone(page)) await closeTop(page);
  });

  test("11. Import tags opens its pop-up and closes", async ({ page }) => {
    await openTolls(page, "tags");
    if (isPhone(page)) {
      await press(page, "More Tag Inventory actions");
      await top(page).getByRole("button", { name: "Import tags" }).click();
    } else await press(page, "Import tags");
    await page.waitForTimeout(800);
    await expect(top(page)).toBeVisible();
    await closeTop(page);
  });

  test("12. Reload keeps Tag Inventory open", async ({ page }) => {
    await openTolls(page, "tags");
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await expect(page).toHaveURL(/\/toll-management\/tag-inventory/);
    await expect((await searchBox(page, /^Search tags?\b/))).toBeVisible();
  });

  test("13. Desktop menu: Fleet Operations › Toll Management has Tag Inventory and Tolls", async ({ page }) => {
    test.skip(isPhone(page), "Phone uses the More menu");
    await openTolls(page, "health");
    await page.getByRole("button", { name: /^Fleet Operations/ }).first().click();
    await page.waitForTimeout(500);
    await page.getByRole("menuitem", { name: /^Tag Inventory/ }).or(page.getByRole("link", { name: /^Tag Inventory/ })).or(page.getByRole("button", { name: /^Tag Inventory/ })).first().click();
    await expect(page).toHaveURL(/\/toll-management\/tag-inventory/);
  });

  test("14. Offline: the page says so instead of going blank", async ({ page, context }) => {
    await openTolls(page, "tags");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expectNoSignalSign(page);
    await expect((await searchBox(page, /^Search tags?\b/))).toBeVisible();
    await context.setOffline(false);
  });
});

test.describe("Tolls (Toll health)", () => {
  test("15. Tiles, nightly check and weeks show", async ({ page }, ti) => {
    await openTolls(page, "health");
    if (isPhone(page)) await expect(page.getByTestId("toll-health-stat-pending")).toBeVisible();
    else {
      await expect(page.getByTestId("toll-health-tile-pending")).toBeVisible();
      await expect(page.getByTestId("toll-health-nightly")).toContainText("Nightly money check");
    }
    if (isPhone(page)) await expect(page.getByText(/Account:Toll/i)).toHaveCount(0);
    await expect(page.getByTestId("toll-health-weeks")).toContainText(/Week of/);
    if (!isPhone(page)) {
      await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Toll Management");
      await expect(page.getByTestId("toll-health-tile-takebacks")).toBeVisible();
    }
    await expectGoodLook(page, ti, "toll-health");
  });

  test("16. Phone: All toll checks opens the six checks and the nightly one", async ({ page }, ti) => {
    test.skip(!isPhone(page), "Desktop shows all six checks");
    await openTolls(page, "health");
    await press(page, "All toll checks");
    await expect(top(page).getByTestId("toll-health-nightly")).toContainText("Nightly money check");
    for (const k of ["pending", "receipts", "paybacks", "after-seal", "dupes", "takebacks"]) await expect(top(page).getByTestId(`toll-health-tile-${k}`)).toBeVisible();
    await expectGoodLook(page, ti, "more-checks");
    await closeTop(page);
  });

  test("17. A week opens (phone: tap it; desktop: its Open button)", async ({ page }) => {
    await openTolls(page, "health");
    const open = page.getByTestId("toll-health-weeks").getByRole("button", { name: isPhone(page) ? /^Open Week of/ : "Open" }).first();
    test.skip((await open.count()) === 0, "No week can open yet");
    await open.click();
    await page.waitForTimeout(1500);
    await expect(page).not.toHaveURL(/\/toll-management\/tolls/);
  });

  test("18. Reload keeps Tolls open", async ({ page }) => {
    await openTolls(page, "health");
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await expect(page).toHaveURL(/\/toll-management\/tolls/);
    await expect(page.getByTestId("toll-health-page")).toBeVisible();
  });
});

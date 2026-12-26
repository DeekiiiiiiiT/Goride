import { expect, test } from "@playwright/test";
import {
  ensureAPolicy,
  TEST_TAG,
  addTestPolicy,
  closeTop,
  deleteTestPolicy,
  expectGoodLook,
  isPhone,
  openMoney,
  policyAction,
  policyCard,
  press,
  top,
} from "./fleetMoneyCheckHelpers";
import { searchBox } from "./fleetPhoneFrame";

/**
 * Money scenarios on the TEST COPY, phone (393×852) and desktop (1440×900): Earnings, Earnings Policy (Rules +
 * Schedule), Wallet (Balances, Payment methods, Payout) and Owed to drivers.
 * Everything a check makes is named "ZZ Check …" (a cloned policy, a card ending in 4 random digits, a bank account)
 * and is removed again at the end. Owed-to-drivers rows are never settled: confirms are opened and closed only.
 * Run: pnpm check:money
 */

const moneyText = /J\$[\d,]+\.\d{2}/;

// ───────────────────────── Earnings ─────────────────────────
test.describe("Earnings", () => {
  test("1. Page shows the summary, platform choice and drivers with J$ amounts", async ({ page }, ti) => {
    await openMoney(page, "earnings");
    await expect(page.getByTestId("earnings-page")).toBeVisible();
    await expect(isPhone(page) ? page.getByRole("region", { name: "Earnings", exact: true }) : page.getByTestId("earnings-summary")).toBeVisible();
    await expect(page.getByTestId("earnings-end-balance")).toContainText(moneyText);
    if (isPhone(page)) {
      await expect(page.getByTestId("earnings-period-line")).toBeVisible();
      await expect(page.getByTestId("earnings-filter-button")).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { name: "Earnings", level: 1 })).toBeVisible();
      for (const t of ["All", "Uber", "InDrive", "Roam"]) await expect(page.getByRole("tab", { name: t, exact: true })).toBeVisible();
    }
    await expect(page.getByTestId("earnings-page").getByText(/JMD|\$\d/).filter({ hasNotText: /J\$/ })).toHaveCount(0);
    await expectGoodLook(page, ti, "earnings");
  });

  test("2. Choosing a platform keeps it in the web address after a reload", async ({ page }) => {
    await openMoney(page, "earnings");
    if (isPhone(page)) {
      await press(page, "Filter earnings");
      await top(page).getByRole("button", { name: "Uber", exact: true }).click();
      await top(page).getByRole("button", { name: "Show earnings" }).click();
    } else {
      await press(page, "Uber", "tab");
    }
    await expect(page).toHaveURL(/platform=uber/);
    await page.reload();
    await page.waitForTimeout(1500);
    if (!isPhone(page)) await expect(page.getByRole("tab", { name: "Uber", exact: true })).toHaveAttribute("aria-selected", "true");
    else await expect(page.getByTestId("earnings-filter-button")).toBeVisible();
  });

  test("3. Period picker lists settlement windows and a custom range", async ({ page }, ti) => {
    await openMoney(page, "earnings");
    if (isPhone(page)) await press(page, "Filter earnings");
    else await page.getByTestId("period-button").click();
    await page.waitForTimeout(600);
    const picker = page.getByTestId("period-picker").filter({ visible: true }).first();
    await expect(picker).toBeVisible();
    await expect(picker.getByRole("tab", { name: "Settlement window" })).toBeVisible();
    await expectGoodLook(page, ti, "period-picker");
    await picker.getByRole("tab", { name: "Custom range" }).click();
    // The range starts on the period already showing, so Apply is ready straight away.
    await expect(picker.getByRole("button", { name: "Apply range" })).toBeEnabled();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  });

  test("4. Search with no match says so and can be cleared", async ({ page }) => {
    await openMoney(page, "earnings");
    const box = isPhone(page) ? await searchBox(page, /Search driver/i) : page.getByTestId("earnings-search");
    await box.fill("zz-no-such-driver");
    await page.waitForTimeout(600);
    await expect(page.getByText(/zz-no-such-driver/).first()).toBeVisible();
    await expect(page).toHaveURL(/q=zz-no-such-driver/);
    // Phone: closing the search clears it.
    await press(page, isPhone(page) ? "Close search" : "Clear search");
    if (isPhone(page)) await expect(page).not.toHaveURL(/q=/);
    else await expect(box).toHaveValue("");
  });

  test("5. A driver's earnings open in their own panel and close again", async ({ page }, ti) => {
    await openMoney(page, "earnings");
    const view = page.getByRole("button", { name: /^View earnings for / }).filter({ visible: true }).first();
    test.skip(!(await view.count()), "The test copy has no drivers with earnings in this period.");
    await view.click();
    await page.waitForTimeout(1000);
    const o = page.getByTestId("driver-earnings-overlay");
    await expect(o).toBeVisible();
    await expect(o.getByTestId("overlay-net")).toContainText(moneyText);
    await expectGoodLook(page, ti, "driver-earnings");
    await press(page, isPhone(page) ? "Back to Earnings" : "Close driver earnings");
    await expect(o).toBeHidden();
  });
});

// ───────────────────────── Earnings Policy ─────────────────────────
test.describe.serial("Earnings Policy", () => {
  let name = "";

  test("6. Rules tab shows the policies and the How policies work note", async ({ page }, ti) => {
    await ensureAPolicy(page);
    await expect(page.getByTestId("earnings-policy-page")).toBeVisible();
    if (isPhone(page)) {
      // The explanation is behind the screen's name.
      await press(page, "Earnings Policy");
      await expect(page.getByTestId("title-sheet")).toContainText("Rules hold the tiers");
      await closeTop(page);
    } else {
      // On a computer it opens from the (i).
      await page.getByRole("button", { name: "How policies work" }).click();
      await expect(page.getByText("Rules hold the tiers")).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await expect(page.getByRole("tab", { name: "Rules" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("policy-card").first()).toBeVisible();
    await expectGoodLook(page, ti, "policy-rules");
  });

  test("7. New policy: an empty name is caught; Cancel asks before throwing work away", async ({ page }, ti) => {
    await openMoney(page, "policy");
    await page.getByTestId("new-policy").click();
    await page.waitForTimeout(800);
    const d = top(page);
    await expect(d.getByText("Create Policy").first()).toBeVisible();
    await expectGoodLook(page, ti, "policy-editor");
    await d.getByLabel("Policy name").fill("");
    await d.getByTestId("policy-next").click();
    await expect(d.getByRole("alert").first()).toBeVisible();
    await d.getByLabel("Policy name").fill(`${TEST_TAG} never saved`);
    await d.getByRole("button", { name: isPhone(page) ? "Cancel" : "Close" }).first().click();
    await page.waitForTimeout(600);
    await expect(page.getByText("Discard changes?")).toBeVisible();
    await page.getByRole("button", { name: "Discard" }).click();
    await page.waitForTimeout(600);
    await expect(policyCard(page, `${TEST_TAG} never saved`)).toHaveCount(0);
  });

  test("8. Clone makes a new policy through all five steps", async ({ page }) => {
    name = await addTestPolicy(page);
    await expect(policyCard(page, name)).toContainText(/Weekly target|Top share|Personal allowance/);
  });

  test("9. Schedule tab: add a version to the test policy", async ({ page }, ti) => {
    await openMoney(page, "policy");
    await policyAction(page, name, "Schedule");
    await expect(page).toHaveURL(/tab=schedule/);
    await expect(page.getByTestId("schedule-panel")).toBeVisible();
    await page.getByTestId("add-version").click();
    await page.waitForTimeout(700);
    const d = top(page);
    await expect(d.getByText("Add version").first()).toBeVisible();
    await expectGoodLook(page, ti, "add-version");
    await d.getByLabel("Name (optional)").fill(`${TEST_TAG} version`);
    await d.getByTestId("version-save").click();
    await expect(page.getByText("Version added").first()).toBeVisible();
    await expect(page.getByTestId("version-card").filter({ hasText: `${TEST_TAG} version` })).toBeVisible();
  });

  test("10. Assign driver: Save waits for a driver; assign one, then remove them", async ({ page }, ti) => {
    await openMoney(page, "policy");
    await policyAction(page, name, "Schedule");
    const card = page.getByTestId("version-card").filter({ hasText: `${TEST_TAG} version` });
    if (isPhone(page)) {
      await card.getByRole("button", { name: `More for ${TEST_TAG} version` }).click();
      await top(page).getByRole("button", { name: "Assign driver" }).click();
    } else {
      await card.getByTestId("assign-driver").click();
    }
    await page.waitForTimeout(800);
    const d = top(page);
    await expect(d.getByText("Assign driver").first()).toBeVisible();
    await expect(d.getByTestId("assignment-save")).toBeDisabled();
    await expect(d.getByTestId("assignment-disabled-reason")).toBeVisible();
    await expectGoodLook(page, ti, "assign-driver");
    const free = d.getByTestId("assign-driver-option").filter({ hasNotText: "Already on" }).first();
    test.skip(!(await free.count()), "The test copy has no driver free for these weeks.");
    const driverName = (await free.locator("span.truncate").first().innerText()).trim();
    await free.click();
    await expect(d.getByTestId("assignment-save")).toBeEnabled();
    await d.getByTestId("assignment-save").click();
    await expect(page.getByText("Driver assigned").first()).toBeVisible();
    const row = card.getByTestId("assignment-row").filter({ hasText: driverName });
    await expect(row).toBeVisible();
    if (isPhone(page)) {
      await row.getByRole("button", { name: `More for ${driverName}` }).click();
      await top(page).getByRole("button", { name: "Remove driver" }).click();
    } else {
      await row.getByRole("button", { name: `Remove ${driverName} from ${TEST_TAG} version` }).click();
    }
    await page.waitForTimeout(700);
    await expect(top(page).getByText("Remove this driver?")).toBeVisible();
    await top(page).getByRole("button", { name: "Remove driver" }).click();
    await expect(page.getByText("Driver removed").first()).toBeVisible();
    await expect(card.getByTestId("assignment-row")).toHaveCount(0);
  });

  test("11. Delete the test policy (in-app confirm, no browser pop-up)", async ({ page }, ti) => {
    page.on("dialog", () => {
      throw new Error("A browser pop-up opened");
    });
    await openMoney(page, "policy");
    await policyAction(page, name, "Delete");
    await expect(top(page).getByText(`Delete ${name}?`)).toBeVisible();
    await expectGoodLook(page, ti, "delete-policy");
    await top(page).getByRole("button", { name: "Delete policy" }).click();
    await expect(page.getByText("Policy deleted").first()).toBeVisible();
    await expect(policyCard(page, name)).toHaveCount(0);
  });

  test.afterAll(async ({ browser }, ti) => {
    if (!name) return;
    const ctx = await browser.newContext(ti.project.use);
    const p = await ctx.newPage();
    await deleteTestPolicy(p, name).catch(() => {});
    await ctx.close();
  });
});

// ───────────────────────── Wallet ─────────────────────────
test.describe("Wallet · Balances", () => {
  test("12. Balances shows Balance, Cash in Hand, Debt and Roam Cash in J$", async ({ page }, ti) => {
    await openMoney(page, "wallet");
    await expect(page.getByTestId("wallet-page")).toBeVisible();
    for (const id of ["wallet-balance", "wallet-cash", "wallet-debt", "wallet-roam-cash"]) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId("wallet-balance")).toContainText(moneyText);
    await expect(page.getByTestId("wallet-roam-cash")).toContainText("Coming soon");
    await expect(page.getByText(/JMD \d/)).toHaveCount(0);
    await expectGoodLook(page, ti, "wallet-balances");
  });

  test("13. Phone: bank breakdown sheet; desktop: platform line on the card", async ({ page }, ti) => {
    await openMoney(page, "wallet");
    if (isPhone(page)) {
      await page.getByTestId("wallet-balance").getByRole("button").click();
      await page.waitForTimeout(600);
      await expect(page.getByTestId("wallet-bank-breakdown")).toBeVisible();
      await expectGoodLook(page, ti, "bank-breakdown");
      await closeTop(page);
    } else {
      await expect(page.getByTestId("wallet-balance")).toContainText("Expected by platform (Bank & Cards)");
    }
  });

  test("14. Collect cash opens Driver Settlements", async ({ page }) => {
    await openMoney(page, "wallet");
    await page.getByTestId("wallet-collect-cash").click();
    await expect(page).toHaveURL(/driver-settlements/);
  });

  test("15. Tabs keep their place in the web address", async ({ page }) => {
    await openMoney(page, "wallet");
    await press(page, "Payout", "tab");
    await expect(page).toHaveURL(/tab=payout/);
    await page.reload();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("wallet-payout")).toBeVisible();
  });
});

test.describe.serial("Wallet · Payment methods", () => {
  const last4 = String(1000 + Math.floor(Math.random() * 9000));

  test("16. Add card: Save waits for 4 digits and says why", async ({ page }, ti) => {
    await openMoney(page, "cards");
    await page.getByTestId("add-card").click();
    await page.waitForTimeout(700);
    const d = top(page);
    await expect(d.getByTestId("save-card")).toBeDisabled();
    await expect(d.getByTestId("save-card-reason")).toHaveText("Enter the last 4 digits to save this card.");
    await d.getByLabel("Last 4 digits").pressSequentially("12ab34567");
    await expect(d.getByLabel("Last 4 digits")).toHaveValue("1234");
    await expectGoodLook(page, ti, "add-card");
    await closeTop(page);
    if (await page.getByText("Discard changes?").isVisible().catch(() => false)) await page.getByRole("button", { name: "Discard" }).click();
  });

  test("17. Add a test card, see only its last 4 digits, then remove it in-app", async ({ page }) => {
    page.on("dialog", () => {
      throw new Error("A browser pop-up opened");
    });
    await openMoney(page, "cards");
    await page.getByTestId("add-card").click();
    const d = top(page);
    await d.getByLabel("Last 4 digits").fill(last4);
    await d.getByLabel("Nickname (optional)").fill(`${TEST_TAG} card`);
    await d.getByTestId("save-card").click();
    await expect(page.getByText("Card saved").first()).toBeVisible();
    const tile = page.getByTestId("card-tile").filter({ hasText: `${TEST_TAG} card` });
    await expect(tile).toContainText(`•••• ${last4}`);
    await expect(tile).toContainText(/Exp \d{2}\/\d{4}/);
    if (isPhone(page)) {
      await tile.getByRole("button", { name: `More for card ending ${last4}` }).click();
      await top(page).getByRole("button", { name: "Remove", exact: true }).click();
    } else await tile.getByRole("button", { name: `Remove card ending ${last4}` }).click();
    await expect(top(page).getByText("Remove this card?")).toBeVisible();
    await top(page).getByRole("button", { name: "Remove card" }).click();
    await expect(page.getByText("Card removed").first()).toBeVisible();
    await expect(page.getByTestId("card-tile").filter({ hasText: `${TEST_TAG} card` })).toHaveCount(0);
  });
});

test.describe.serial("Wallet · Payout", () => {
  const digits = String(10_000_000 + Math.floor(Math.random() * 89_999_999));

  test("18. Add bank account: Save waits for every field and says why", async ({ page }, ti) => {
    await openMoney(page, "payout");
    await page.getByTestId("add-bank").click();
    await page.waitForTimeout(700);
    const d = top(page);
    await expect(d.getByTestId("save-bank")).toBeDisabled();
    await expect(d.getByTestId("save-bank-reason")).toContainText("Enter the bank name, account holder");
    await expect(d.getByLabel("Account number")).toHaveAttribute("type", "password");
    await expectGoodLook(page, ti, "add-bank");
    await closeTop(page);
  });

  test("19. Add a test bank account, see only the last 4, then remove it", async ({ page }) => {
    await openMoney(page, "payout");
    await page.getByTestId("add-bank").click();
    const d = top(page);
    await d.getByLabel("Bank name").fill(`${TEST_TAG} Bank`);
    await d.getByLabel("Account holder").fill(`${TEST_TAG} Holder`);
    await d.getByLabel("Account number").fill(digits);
    await d.getByTestId("save-bank").click();
    await expect(page.getByText("Bank account saved").first()).toBeVisible();
    const tile = page.getByTestId("bank-tile").filter({ hasText: `${TEST_TAG} Bank` });
    await expect(tile).toContainText(`••••••••${digits.slice(-4)}`);
    await expect(tile).not.toContainText(digits);
    if (isPhone(page)) {
      await tile.getByRole("button", { name: /^More for / }).click();
      await top(page).getByRole("button", { name: "Remove", exact: true }).click();
    } else await tile.getByRole("button", { name: /^Remove / }).click();
    await expect(top(page).getByText("Remove this bank account?")).toBeVisible();
    await top(page).getByRole("button", { name: "Remove account" }).click();
    await expect(page.getByText("Bank account removed").first()).toBeVisible();
    await expect(page.getByTestId("bank-tile").filter({ hasText: `${TEST_TAG} Bank` })).toHaveCount(0);
  });
});

// ───────────────────────── Owed to drivers ─────────────────────────
test.describe("Owed to drivers", () => {
  test("20. Has its own web address with three tiles and both lists", async ({ page }, ti) => {
    await openMoney(page, "owed");
    await expect(page.getByTestId("owed-to-drivers")).toBeVisible();
    for (const id of ["owed-tile-owed", "owed-tile-return"]) await expect(page.getByTestId(id)).toBeVisible();
    // Phone: one list at a time, and Late only shows when something is late.
    if (!isPhone(page)) await expect(page.getByTestId("owed-tile-late")).toBeVisible();
    await expect(page.getByTestId("owed-section-owed")).toBeVisible();
    if (isPhone(page)) await press(page, "To return", "tab");
    await expect(page.getByTestId("owed-section-return")).toBeVisible();
    if (isPhone(page)) {
      await press(page, "Paid this month", "tab");
      await expect(page.getByTestId("owed-section-paid")).toBeVisible();
    }
    await expect(page.getByTestId("owed-tile-owed")).toContainText(moneyText);
    await expect(page.getByRole("button", { name: "Back to work orders" })).toHaveCount(0);
    await expectGoodLook(page, ti, "owed");
  });

  test("21. A row's confirm uses its own words and can be backed out of", async ({ page }, ti) => {
    await openMoney(page, "owed");
    const row = page.getByTestId("owed-row").first();
    test.skip(!(await row.count()), "Nothing is owed on the test copy.");
    if (isPhone(page)) await row.getByRole("button").click();
    const primary = (isPhone(page) ? top(page) : row).getByRole("button", { name: /^(Paid on settlement|Take from settlement)$/ });
    await primary.click();
    await page.waitForTimeout(600);
    await expect(top(page).getByText(/^(Pay on settlement\?|Take from settlement\?)$/)).toBeVisible();
    await expect(top(page).getByRole("button", { name: "Yes" })).toHaveCount(0);
    await expectGoodLook(page, ti, "owed-confirm");
    await closeTop(page);
    await expect(top(page)).toHaveCount(0);
  });

  test("22. The screen's name moves between all four Money pages (phone)", async ({ page }) => {
    test.skip(!isPhone(page), "Phone only: desktop uses the top menu.");
    await openMoney(page, "owed");
    let now = "Owed to drivers";
    for (const [label, url] of [["Earnings", /\/earnings/], ["Wallet", /\/wallet/], ["Earnings Policy", /\/earnings-policy/]] as const) {
      await press(page, now);
      await page.getByTestId("title-sheet").getByRole("button", { name: label, exact: true }).click();
      now = label;
      await expect(page).toHaveURL(url);
      await page.waitForTimeout(800);
    }
  });
});


import { expect, test } from "@playwright/test";
import {
  carAction,
  carButton,
  closeDialog,
  expectGoodLook,
  isPhone,
  openDialog,
  openMaintenance,
} from "./fleetMaintenanceCheckHelpers";
import { openScreenName, searchBox, topBarBack } from "./fleetPhoneFrame";

/**
 * Maintenance scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing here saves: every pop-up is opened, checked and cancelled, so the fake data stays the same.
 * Run: pnpm check:maintenance
 */

const TABS: Array<{ id: string; heading: RegExp }> = [
  { id: "by-vehicle", heading: /By vehicle|All vehicles/ },
  { id: "service-ledger", heading: /Service ledger|History/ },
  { id: "work-orders", heading: /Work orders?/ },
  { id: "find-parts", heading: /Find parts/ },
  { id: "requests", heading: /Requests?/ },
  { id: "papers", heading: /Papers?/ },
  { id: "schedule", heading: /Schedule/ },
];

test.describe("Maintenance home", () => {
  test("1. Maintenance opens with its number cards and sections", async ({ page }, ti) => {
    await openMaintenance(page);
    await expect(page.getByRole("heading", { name: "Maintenance" }).first()).toBeVisible();
    await expect(page.getByText(isPhone(page) ? "Overdue" : "Overdue service", { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("By vehicle").first()).toBeVisible();
    await expectGoodLook(page, ti, "home");
  });

  test("2. Refresh reloads without an error", async ({ page }) => {
    await openMaintenance(page);
    if (isPhone(page)) await page.mouse.wheel(0, -2000);
    await page.getByRole("button", { name: "Refresh" }).first().click();
    await openMaintenance(page);
    await expect(page.getByText(isPhone(page) ? "Overdue" : "Overdue service", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

  test("3. Phone: a section opens and Back returns home (desktop: tabs switch)", async ({ page }) => {
    await openMaintenance(page);
    if (isPhone(page)) {
      await page.getByTestId("maintenance-row-schedule").click();
      await expect(page).toHaveURL(/tab=schedule/);
      await topBarBack(page).click();
      await expect(page.getByTestId("maintenance-row-schedule")).toBeVisible();
    } else {
      await page.getByRole("tab", { name: /Schedule/ }).click();
      await expect(page).toHaveURL(/tab=schedule/);
      await page.getByRole("tab", { name: /Papers/ }).click();
      await expect(page).toHaveURL(/tab=papers/);
    }
  });
});

test.describe("Every tab opens and looks right", () => {
  for (const [i, t] of TABS.entries()) {
    test(`${4 + i}. ${t.id} opens`, async ({ page }, ti) => {
      await openMaintenance(page, t.id);
      await expect(page.getByText(t.heading).first()).toBeVisible();
      await expectGoodLook(page, ti, t.id);
    });
  }
});

/** The Honda Fit is the test copy's car with a service schedule; the usual test car has none. */
const CAR_WITH_SCHEDULE = /Honda Fit/;

test.describe("By vehicle", () => {
  test("11. Search finds one car and hides the others", async ({ page }) => {
    await openMaintenance(page, "by-vehicle");
    await (isPhone(page) ? await searchBox(page, /Search plate/) : page.getByPlaceholder(/Search plate/).first()).fill("Axio");
    await page.waitForTimeout(600);
    await expect(page.getByText(/Toyota Axio/).first()).toBeVisible();
    await expect(page.getByText(/Mazda Demio/)).toHaveCount(0);
  });

  test("12. Filters: 5 choices, Show N vehicles closes", async ({ page }, ti) => {
    await openMaintenance(page, "by-vehicle");
    if (!isPhone(page)) {
      await page.getByRole("button", { name: "Car maker's manual" }).first().click();
      await page.getByRole("button", { name: "All", exact: true }).first().click();
      return;
    }
    await page.getByRole("button", { name: "Filters" }).click();
    const d = openDialog(page);
    for (const n of ["All", "Roam's standard schedule", "Car maker's manual", "Needs checking", "Waiting for odometer"]) {
      await expect(d.getByText(n, { exact: true })).toBeVisible();
    }
    await expectGoodLook(page, ti, "filters");
    await d.getByRole("button", { name: /Show \d+ vehicles?/ }).click();
    await expect(openDialog(page)).toHaveCount(0);
  });

  test("13. Due items opens for a car and closes", async ({ page }, ti) => {
    await openMaintenance(page, "by-vehicle");
    await carButton(page, "View due items", CAR_WITH_SCHEDULE);
    const d = page.getByTestId("mm-due-drawer");
    await expect(d).toBeVisible();
    await expect(d.getByText(/Last done unknown/).first()).toBeVisible();
    await expectGoodLook(page, ti, "due-items");
    await page.keyboard.press("Escape");
    await expect(d).toBeHidden();
  });

  async function openDue(page: import("@playwright/test").Page, part = false) {
    await openMaintenance(page, "by-vehicle");
    await carButton(page, "View due items", CAR_WITH_SCHEDULE);
    await expect(page.getByTestId("mm-due-drawer")).toBeVisible();
    // Phone: a part's buttons show once its row is tapped.
    if (part && isPhone(page)) await page.getByTestId("mm-due-line").first().getByRole("button").first().click();
  }

  test("14. Change for this car: Save waits for a choice, Why? box appears", async ({ page }, ti) => {
    await openDue(page);
    await page.getByTestId("mm-due-drawer").getByRole("button", { name: "Change for this car" }).click();
    const d = page.getByTestId("mm-hard-use-dialog");
    await expect(d).toBeVisible();
    await expect(d.getByTestId("mm-hard-use-save")).toBeDisabled();
    await d.getByTestId("mm-hard-use-choice-keep_hard").click();
    await expect(d.getByTestId("mm-hard-use-reason")).toBeVisible();
    await expect(d.getByTestId("mm-hard-use-save")).toBeDisabled();
    await expectGoodLook(page, ti, "change-for-this-car");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toBeHidden();
  });

  test("15. Why this schedule? opens and closes", async ({ page }, ti) => {
    await openDue(page, true);
    await page.getByTestId("mm-due-drawer").getByRole("button", { name: "Why this schedule?" }).first().click();
    await expect(openDialog(page).getByText(/Source|schedule/i).first()).toBeVisible();
    await expectGoodLook(page, ti, "why-this-schedule");
    await closeDialog(page);
  });

  test("16. Set custom schedule opens and cancels", async ({ page }, ti) => {
    await openDue(page, true);
    await page.getByTestId("mm-due-drawer").getByRole("button", { name: "Set custom schedule" }).first().click();
    await expect(openDialog(page).getByRole("button", { name: "Cancel" })).toBeVisible();
    await expectGoodLook(page, ti, "set-custom-schedule");
    await closeDialog(page);
  });

  test("17. Fill in history opens and cancels", async ({ page }, ti) => {
    await openDue(page);
    await page.getByTestId("mm-due-drawer").getByRole("button", { name: "Fill in history" }).click();
    await expect(openDialog(page).getByText("Fill in service history")).toBeVisible();
    await expectGoodLook(page, ti, "fill-in-history");
    await closeDialog(page);
  });

  test("18. Log odometer opens and cancels", async ({ page }, ti) => {
    await openMaintenance(page, "by-vehicle");
    await carAction(page, "Log odometer");
    await expect(openDialog(page).getByText(/odometer/i).first()).toBeVisible();
    await expectGoodLook(page, ti, "log-odometer");
    await closeDialog(page);
  });

  test("19. Odometer history opens", async ({ page }, ti) => {
    await openMaintenance(page, "by-vehicle");
    await carAction(page, "Odometer history");
    await expect(openDialog(page).getByText(/Odometer|reading/i).first()).toBeVisible();
    await expectGoodLook(page, ti, "odometer-history");
    await page.keyboard.press("Escape");
  });
});

test.describe("Log service", () => {
  async function openLogService(page: import("@playwright/test").Page) {
    await openMaintenance(page, "by-vehicle");
    await carButton(page, "Log service");
    await expect(openDialog(page).getByText("How do you want to start?")).toBeVisible();
  }

  test("20. With the mileage box empty, Continue can't be pressed", async ({ page }, ti) => {
    await openLogService(page);
    const d = openDialog(page);
    await d.getByText("Type it in").click();
    await d.getByPlaceholder(/195,192/).fill(""); // the car's last reading is filled in for you
    await expect(d.getByRole("button", { name: "Continue" })).toBeDisabled();
    await expect(d.getByText("When and at what mileage?")).toBeVisible();
    await expectGoodLook(page, ti, "log-service-step-1");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(openDialog(page)).toHaveCount(0);
  });

  test("21. Mileage → Continue shows step 2 with its top in view", async ({ page }, ti) => {
    await openLogService(page);
    const d = openDialog(page);
    await d.getByText("Type it in").click();
    await d.getByPlaceholder(/195,192/).fill("250000");
    await d.getByRole("button", { name: "Continue" }).click();
    await expect(d.getByPlaceholder(/Search a job/)).toBeVisible();
    await expect(d.getByRole("heading", { name: "Log service" }).or(d.getByText("Log service", { exact: true })).first()).toBeInViewport();
    await expectGoodLook(page, ti, "log-service-step-2");
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  test("22. Log service from the header asks which car", async ({ page }) => {
    await openMaintenance(page);
    await page.getByRole("button", { name: "Log service" }).first().click();
    await expect(openDialog(page)).toBeVisible();
    await expect(openDialog(page).getByPlaceholder(/plate/i)).toBeVisible();
    await expect(openDialog(page).getByRole("radio").first()).toBeAttached();
    await closeDialog(page);
  });
});

test.describe("Work orders, parts, requests, papers, schedule", () => {
  test("23. New work order opens and cancels", async ({ page }, ti) => {
    await openMaintenance(page, "work-orders");
    await page.getByRole("button", { name: /New work order/ }).first().click();
    await expect(page.getByText(/New work order/).last()).toBeVisible();
    await expectGoodLook(page, ti, "new-work-order");
    await page.keyboard.press("Escape");
  });

  test("24. Owed to drivers opens and goes back", async ({ page }, ti) => {
    await openMaintenance(page, "work-orders");
    await page.getByRole("button", { name: /Owed to driver/ }).first().click();
    await expect(page.getByRole("heading", { name: /Owed to drivers/ }).first()).toBeVisible();
    await expectGoodLook(page, ti, "owed-to-drivers");
    await page.getByRole("button", { name: /Back/ }).first().click();
    await expect(page.getByRole("button", { name: /New work order/ }).first()).toBeVisible();
  });

  test("25. Find parts shows the car picker or search", async ({ page }) => {
    await openMaintenance(page, "find-parts");
    await expect(page.getByText(/Find parts/).first()).toBeVisible();
    await expect(page.getByText(/Which car|Search|Pick a car/i).first()).toBeAttached();
  });

  test("26. Requests shows requests or 'nothing waiting'", async ({ page }) => {
    await openMaintenance(page, "requests");
    await expect(page.getByText(/Approve|Nothing waiting|No open requests|No requests|waiting/i).filter({ visible: true }).first()).toBeVisible();
  });

  test("27. Papers shows papers or 'nothing to check'", async ({ page }) => {
    await openMaintenance(page, "papers");
    await expect(page.getByTestId("papers-empty").or(page.getByText(/to check|Open/i)).first()).toBeVisible();
  });

  test("28. Schedule: Create work order explains why it can't start yet", async ({ page }) => {
    await openMaintenance(page, "schedule");
    const create = page.getByRole("button", { name: /Create work order/ }).first();
    await expect(create).toBeVisible();
    if (isPhone(page)) {
      if (await create.isDisabled()) {
        await openScreenName(page);
        await expect(page.getByText(/Tick/).filter({ visible: true }).first()).toBeVisible();
      }
    } else if (await create.isDisabled()) await expect(page.getByText(/Pick|Tick|choose|select/i).first()).toBeVisible();
  });

  test("29. Service ledger shows services or an empty message", async ({ page }) => {
    await openMaintenance(page, "service-ledger");
    await expect(page.getByText(/km|No services|Nothing logged|logged/i).first()).toBeVisible();
  });
});

test("30. Signed out → Maintenance link goes to sign-in", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await page.goto(`${baseURL}/maintenance`);
  await expect(page.locator("#email")).toBeVisible({ timeout: 30_000 });
  await ctx.close();
});

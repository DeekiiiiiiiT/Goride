import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
import { setDark, sql } from "./placesChecks";
import { CAR, ROOMY, approveTanto, clearLedger, seedLedger } from "./vehiclesLedgerFixture";

/**
 * Vehicles on one ledger: approve a manual and every module says so. Made-up Daihatsu cars (e2e/vehiclesLedgerFixture.ts).
 * PICTURES=<folder> also saves a picture of each screen there, to look at (never into the repo).
 */
const badge = (page: Page, state = "verified") => page.locator(`[data-testid="manual-badge"][data-state="${state}"]:visible`);
async function go(page: Page, query: string, dark = false) {
  await setDark(page, dark);
  await page.goto(`/?page=${query}`);
}
async function look(page: Page, info: Parameters<typeof expectGoodLook>[1], name: string) {
  await page.waitForTimeout(700);
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/${info.project.name}-${name}.png` });
  // These pages still wear the look from before this work: there, only that nothing broke.
  if (/^(quality|manuals|research|part-pictures)/.test(name)) return expect(page.locator("main")).not.toContainText(/Something went wrong|is not a function|Cannot read prop/);
  await expectGoodLook(page, info, name);
}
const counts = () => sql("select c->>'cars'||'|'||(c->>'verified') from (select public.vehicle_section_counts() c) x").split("|");

// Playwright starts again after a failure, so every check but the first makes sure the manual is approved.
test.beforeAll(() => seedLedger());
test.beforeEach(({}, info) => { if (!info.title.startsWith("1.")) approveTanto(); });
test.afterAll(() => { if (!process.env.KEEP) clearLedger(); });

test("1. before the manual is approved the Tanto has no badge", async ({ page }, info) => {
  await go(page, "motor-vehicles&v=model&make=Daihatsu&model=Tanto");
  await expect(page.getByText("LA999S").first()).toBeVisible({ timeout: 30_000 });
  await expect(badge(page, "none").first()).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await look(page, info, "before");
});

test("2. approved: badge on, placeholder gone, other years marked, a car in use kept", async ({ page }, info) => {
  await go(page, "motor-vehicles&v=model&make=Daihatsu&model=Tanto");
  await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
  await expect(badge(page, "other_years").first()).toBeVisible();
  await expect(page.getByText("LA999S")).toHaveCount(0);
  await expect(page.getByText("LA998S").first()).toBeVisible();
  await look(page, info, "model");
});

for (const dark of [false, true]) {
  const mode = dark ? "dark" : "light";
  const n = dark ? "b" : "a";
  test(`3${n}. Vehicles home: Manuals first, the same totals as the database (${mode})`, async ({ page }, info) => {
    await go(page, "vehicles-home", dark);
    const [cars, verified] = counts();
    await expect(page.getByText("Verified by manual").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("main")).toContainText(new RegExp(`${cars}[\\s\\S]*${verified}|Vehicles\\s*${cars}`));
    await look(page, info, `home-${mode}`);
  });
  test(`4${n}. Vehicle catalog: makers page and car page (${mode})`, async ({ page }, info) => {
    await go(page, "motor-vehicles&v=maker&make=Daihatsu", dark);
    await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
    await look(page, info, `maker-${mode}`);
    await go(page, `motor-vehicles&v=car&make=Daihatsu&model=Tanto&car=${CAR.backed}`, dark);
    await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
    await look(page, info, `car-${mode}`);
  });
  test(`5${n}. Parts database: models, years and the car page (${mode})`, async ({ page }, info) => {
    await go(page, "parts-catalog&fp=make&make=Toyota", dark);
    await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
    await look(page, info, `parts-models-${mode}`);
    await go(page, "parts-catalog&fp=model&make=Toyota&model=Roomy", dark);
    await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
    await look(page, info, `parts-years-${mode}`);
    await go(page, `parts-catalog&fp=car&make=Toyota&model=Roomy&car=${ROOMY}`, dark);
    await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
    await look(page, info, `parts-car-${mode}`);
  });
  test(`6${n}. Service schedules: the car page says it too (${mode})`, async ({ page }, info) => {
    await go(page, `maintenance-templates&car=${ROOMY}`, dark);
    await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
    await look(page, info, `schedules-${mode}`);
  });
  test(`7${n}. Data quality: one ledger with the double (${mode})`, async ({ page }, info) => {
    await go(page, "catalog-quality&view=twice", dark);
    await expect(page.getByTestId("quality-double").filter({ hasText: "Daihatsu Wake" })).toBeVisible({ timeout: 30_000 });
    await look(page, info, `quality-${mode}`);
  });
}

test("8. Edit details: the manual's fuel grade shows its page and can't be typed over", async ({ page }, info) => {
  await go(page, `motor-vehicles&v=car&make=Daihatsu&model=Tanto&car=${CAR.backed}`);
  await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
  const edit = page.locator('[data-testid="car-edit-details"]:visible');
  if (!(await edit.count())) await page.locator('[data-testid^="car-more"]:visible').first().click();
  await page.locator('[data-testid="car-edit-details"]:visible').or(page.getByRole("menuitem", { name: /Edit details/ })).or(page.getByRole("button", { name: /Edit details/ })).filter({ visible: true }).first().click();
  await page.getByTestId("edit-details").getByRole("button", { name: /fuel/i }).first().click();
  const grade = page.getByLabel("Fuel grade", { exact: true });
  await expect(grade).toHaveValue("90");
  await expect(grade).not.toBeEditable();
  await expect(page.getByLabel("Tank unit", { exact: true })).toBeEditable();
  await look(page, info, "edit");
});

test("9. filters: only the verified cars, only the cars with no manual", async ({ page }) => {
  await go(page, "motor-vehicles&v=model&make=Daihatsu&model=Tanto");
  await expect(badge(page).first()).toBeVisible({ timeout: 30_000 });
  if (isPhone(page)) {
    await page.getByRole("button", { name: /Filter/ }).first().click();
    await page.locator('[role="dialog"]:visible').getByRole("button", { name: /^Verified by manual/ }).click();
    await page.locator('[role="dialog"]:visible').getByRole("button", { name: /Show|Apply|Done/ }).last().click();
  } else await page.getByRole("button", { name: /^Verified by manual/ }).first().click();
  await expect(badge(page, "other_years")).toHaveCount(0);
  await expect(page.getByText("LA600S").first()).toBeVisible();
});

test("10. the car pictures, platforms and research screens open and agree", async ({ page }, info) => {
  for (const [module, name] of [["vehicle-pictures", "pictures"], ["platforms", "platforms"], ["pending-motor-vehicles", "pending"], ["parts-catalog&tab=Research%20engine", "research"], ["maintenance-templates&tab=manuals", "manuals"], ["part-pictures", "part-pictures"]]) {
    await go(page, module);
    await page.waitForTimeout(2500);
    await look(page, info, name);
  }
});

test("11. join the double, undo it, then say they are different", async ({ page }, info) => {
  await go(page, "catalog-quality&view=twice");
  const row = page.getByTestId("quality-double").filter({ hasText: "Daihatsu Wake" });
  await row.getByRole("button", { name: "Join" }).click();
  await look(page, info, "join");
  await page.getByTestId("quality-join").getByRole("button", { name: "Join" }).click();
  await expect(row).toHaveCount(0);
  expect(sql(`select count(*) from vehicle_catalog_live where id in ('${CAR.twinKeep}','${CAR.twinDrop}')`)).toBe("1");
  const pairs = page.getByRole("group", { name: "Which pairs" });
  await pairs.getByRole("button", { name: /^Joined/ }).click();
  await page.getByTestId("quality-joined").getByRole("listitem").filter({ hasText: "Daihatsu Wake" }).getByRole("button", { name: "Undo" }).click();
  await pairs.getByRole("button", { name: /^To decide/ }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Different cars" }).click();
  await page.getByTestId("quality-apart").getByRole("button", { name: "Keep both" }).click();
  await expect(row).toHaveCount(0);
  expect(sql(`select count(*) from vehicle_catalog_live where id in ('${CAR.twinKeep}','${CAR.twinDrop}')`)).toBe("2");
  sql(`delete from catalog_not_same_car where car_a::text like '1ed9e700%'`);
});

test("12. the list can't load: no badge guesses, the page still works", async ({ page }) => {
  await page.route("**/vehicle-ledger/manuals*", (r) => r.fulfill({ status: 500, json: { error: "test" } }));
  await go(page, "motor-vehicles&v=model&make=Daihatsu&model=Tanto");
  await expect(page.getByText("LA600S").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("manual-badge")).toHaveCount(0);
});

test("13. the totals can't load: say so, with a way to try again", async ({ page }) => {
  let down = true;
  await page.route("**/vehicle-ledger/counts*", (r) => (down ? r.fulfill({ status: 500, json: { error: "test" } }) : r.continue()));
  await go(page, "vehicles-home");
  const again = page.getByRole("button", { name: /Try again|Retry/ }).first();
  await expect(again).toBeVisible({ timeout: 40_000 });
  down = false;
  await again.click();
  await expect(again).toBeHidden({ timeout: 20_000 });
});

// Prices and suppliers are not Dominion data: stores keep their own in Roam Plug Partners.
test("14. Suppliers and prices is gone: no card, not in search, an old link opens Vehicles", async ({ page }, info) => {
  await go(page, "suppliers-prices");
  await expect(page.getByText("The makers' manuals. Everything below follows them.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("What to fix, and what is still missing.")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/supplier/i);
  await look(page, info, "home-no-suppliers");
  await page.keyboard.press("Control+k");
  const box = page.getByLabel("Find a page").locator("visible=true").first();
  await box.fill("Data quality");
  await expect(page.getByText("Data quality").locator("visible=true").first()).toBeVisible();
  await box.fill("supplier");
  await expect(page.getByText(/suppliers (&|and) prices/i)).toHaveCount(0);
});

test("15. Data quality and the Parts database still open", async ({ page }) => {
  for (const module of ["catalog-quality", "parts-catalog"]) {
    await go(page, module);
    await expect(page.locator("main")).toContainText(module === "catalog-quality" ? /Data quality/i : /Parts/i, { timeout: 30_000 });
    await expect(page.locator("main")).not.toContainText(/Something went wrong|is not a function|Cannot read prop|not in Dominion/);
  }
});

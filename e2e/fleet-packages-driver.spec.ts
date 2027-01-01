import { expect, test, type Page } from "@playwright/test";
import { DRIVER_URL, login } from "./driver-offline/support/accounts";
import { HARBOUR, off, resetPlans, settle, sql } from "./planHelpers";

/** Roam Driver shows only what the driver's fleet uses (docs/plans/fleet-packages.md, section 9). TEST COPY only; all put back. */
const ALL = sql(`select string_agg(key, ',') from fleet.product_features where key<>'base'`).split(",");
const errors: string[] = [];
let page: Page;
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  resetPlans();
  sql(`update fleet.plan_settings set mode='on'`);
  page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, timezoneId: "America/Jamaica" })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const a = login("fleetDriver");
  await page.goto(DRIVER_URL);
  await page.getByRole("button", { name: "Sign in", exact: true }).click({ timeout: 60_000 });
  await page.getByLabel("Email").fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Earnings" }).first()).toBeVisible({ timeout: 60_000 });
});
test.afterAll(() => resetPlans());
test.afterEach(() => expect(errors).toEqual([]));

const menu = async () => {
  await page.reload();
  const answered = page.waitForResponse((r) => r.url().includes("/your-plan/state") && r.request().method() === "GET", { timeout: 15_000 }).catch(() => null);
  await page.getByRole("button", { name: "Open menu" }).click({ timeout: 40_000 });
  await answered;
  return page.getByRole("dialog", { name: "Menu" });
};
const kinds = async () => {
  await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Expenses" }).click();
  await page.getByRole("button", { name: "Log expense" }).first().click({ timeout: 20_000 });
  await expect(page.getByTestId("expense-category-Other Expenses")).toBeVisible();
  return page.locator('[data-testid^="expense-category-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.slice(17)));
};
const shot = async (name: string) => { if (process.env.PK_SHOTS) await page.screenshot({ path: `${process.env.PK_SHOTS}/driver-${name}.png` }); };

test("1. Everything in the plan: every button is there", async () => {
  const m = await menu();
  await expect(m.getByRole("button", { name: "Fleet Settlement" })).toBeVisible();
  await expect(m.getByRole("button", { name: "Tolls to dispute" })).toBeVisible();
  expect(await kinds()).toEqual(["Fuel", "Tolls", "Maintenance", "Other Expenses"]);
});
test("2. Only Base: the buttons for the rest are gone", async () => {
  off(HARBOUR, ...ALL);
  await settle();
  const m = await menu();
  await expect(m.getByRole("button", { name: "Tolls to dispute" })).toHaveCount(0);
  await shot("menu");
  expect(await kinds()).toEqual(["Other Expenses"]);
  await shot("expenses");
  const v = await menu();
  await v.getByRole("button", { name: "My Vehicle" }).click();
  await expect(page.getByText("Car service")).toHaveCount(0);
  await page.waitForTimeout(1500);
  await shot("vehicle");
  await page.getByRole("button", { name: "Home" }).first().click();
  await page.waitForTimeout(1500);
  await shot("home");
});
test("3. No signal: the last answer is kept", async () => {
  await page.context().route("**/your-plan/state", (r) => r.abort());
  const m = await menu();
  await expect(m.getByRole("button", { name: "Tolls to dispute" })).toHaveCount(0);
});
test("4. Never answered yet: every button stays, work sent is kept for the fleet", async () => {
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("roam:driver:fleet-plan:")).forEach((k) => localStorage.removeItem(k)));
  await menu();
  expect(await kinds()).toEqual(["Fuel", "Tolls", "Maintenance", "Other Expenses"]);
  await page.context().unroute("**/your-plan/state");
});

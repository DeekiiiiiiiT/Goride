import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { isPhone, openBf, tab } from "./fleetBfCheckHelpers";
import { ORG, button, caller, dialog, look, q, signIn, sql } from "./driverPayCheckHelpers";
import { TESTCOPY_LOGINS } from "./testcopySlot";

/**
 * F1 and F2: the account drivers pay into, one screen size at a time (there is one account per company).
 * Run: pnpm check:driver-pay-account
 */
let call: ReturnType<typeof caller>;
let a = { id: "", nickname: "" };
let b = { id: "", nickname: "" };
const clear = () => sql(`delete from fleet.driver_account_seen where organization_id=${q(ORG)}; delete from fleet.money_account_details where organization_id=${q(ORG)}`);
const saved = (id: string) => sql(`select account_number||'|'||drivers_pay_here from fleet.money_account_details where account_id=${q(id)}`);

test.beforeAll(async () => {
  call = caller(await signIn("fleetOwner", "testfleet-owner@local.test"));
  const make = async (nickname: string) => ({ nickname, id: (await call("POST", "/fleet-ops/bank-cards/accounts", { kind: "bank", bankName: "Test Bank", nickname, last4: "1111" })).j.id as string });
  const tail = Math.random().toString(36).slice(2, 7);
  a = await make(`Main ${tail}`);
  b = await make(`Second ${tail}`);
});
test.beforeEach(clear);
test.afterAll(async () => {
  clear();
  for (const x of [a, b]) if (x.id) await call("PATCH", `/fleet-ops/bank-cards/accounts/${x.id}`, { isActive: false });
});

const NO_ACCOUNT = "Drivers can't see where to send money";
/** The alert: a button in the page's header, or behind the bell on a phone. Opens its list. */
async function openAlert(page: Page) {
  await page.getByTestId(isPhone(page) ? "alerts-bell" : "page-alert").click();
  const list = page.getByTestId(isPhone(page) ? "alerts-list" : "page-alert-list");
  await expect(list).toContainText(NO_ACCOUNT);
  return list;
}
async function openAccounts(page: Page) {
  await openBf(page, "bank");
  await tab(page, "Accounts").click();
  await page.waitForTimeout(800);
}
const row = (page: Page, name: string) =>
  (isPhone(page) ? page.locator("div.flex.items-center").filter({ has: page.getByRole("button", { name: `More actions for ${name}` }) }).last() : page.locator("li").filter({ hasText: name })).filter({ visible: true }).first();
async function openDetails(page: Page, name: string) {
  if (await row(page, name).getByRole("button", { name: "Payment details" }).count()) await row(page, name).getByRole("button", { name: "Payment details" }).click();
  else {
    await row(page, name).getByRole("button", { name: /More/ }).click();
    await page.waitForTimeout(500);
    await button(page, "Payment details").click();
  }
  await expect(page.locator("#pay-accountName")).toBeVisible();
}
async function fill(page: Page, number: string, again = number) {
  await page.locator("#pay-accountName").fill("Check Fleet Ltd");
  await page.locator("#pay-branch").fill("Half Way Tree");
  await page.locator("#pay-accountNumber").fill(number);
  await page.locator("#pay-accountNumberAgain").pressSequentially(again);
  await dialog(page).getByRole("radio", { name: "Chequing" }).click();
}

test("F1 F2 first time: the reminder, the mistakes, the preview, saved, the chip", async ({ page }) => {
  await openAccounts(page);
  await openAlert(page);
  await look(page, "f1-none");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openDetails(page, a.nickname);
  await expect(page.getByTestId("pay-here-switch")).toHaveAttribute("aria-checked", "true");
  await fill(page, "12", "12");
  await button(page, "Save").click();
  await expect(dialog(page).getByRole("alert")).toContainText("Only digits, 5 to 20");
  await fill(page, "0012344821", "0012344822");
  await button(page, "Save").click();
  await expect(dialog(page).getByRole("alert")).toContainText("don't match");
  await look(page, "f2-mismatch");
  await page.locator("#pay-accountNumberAgain").fill("0012 344-821");
  if (isPhone(page)) await button(page, "See what drivers see").click();
  await expect(page.getByTestId("pay-details-preview")).toContainText("0012344821");
  await look(page, "f2-preview");
  if (isPhone(page)) await button(page, "Close").click();
  await page.waitForTimeout(500);
  await look(page, "f2-details");
  await button(page, "Save").click();
  await expect(page.getByText("Saved. Drivers see this account now.").first()).toBeVisible();
  expect(saved(a.id)).toBe("0012344821|true");
  await expect(row(page, a.nickname).getByTestId("pay-here-chip")).toBeVisible();
  await expect(page.getByText(NO_ACCOUNT)).toHaveCount(0);
  await look(page, "f1-chip");
});

test("F2 leaving with changes asks; switching off, and switching to another account", async ({ page }) => {
  await openAccounts(page);
  await openDetails(page, a.nickname);
  await fill(page, "0012344821");
  await dialog(page).getByRole("button", { name: /^(Close|Back)$/ }).first().click();
  await expect(dialog(page)).toContainText(/Discard|Leave/i);
  await dialog(page).getByRole("button", { name: /Keep/ }).click();
  await button(page, "Save").click();
  await expect(page.getByText("Saved. Drivers see this account now.").first()).toBeVisible();

  await openDetails(page, b.nickname);
  await expect(page.getByTestId("pay-here-switch")).toHaveAttribute("aria-checked", "false");
  await fill(page, "555666777");
  await page.getByTestId("pay-here-switch").click();
  await expect(page.getByTestId("pay-replaces")).toContainText(`This replaces ${a.nickname}`);
  await look(page, "f2-replaces");
  await button(page, "Save").click();
  await expect(page.getByText("Saved. Drivers see this account now.").first()).toBeVisible();
  expect(saved(a.id)).toBe("0012344821|false");
  expect(saved(b.id)).toBe("555666777|true");
  await expect(row(page, a.nickname).getByTestId("pay-here-chip")).toHaveCount(0);

  // The bell tells the owners and managers once.
  await page.reload();
  await page.getByTestId("recon-bell").or(page.getByTestId("alerts-bell")).filter({ visible: true }).first().click();
  const told = page.getByTestId("recon-bell-account");
  await expect(told).toContainText(`Drivers now pay into ${b.nickname} ••6777`);
  await look(page, "f16-account");
  await told.getByRole("button", { name: "Got it" }).click();
  await expect(told).toHaveCount(0);

  await openAccounts(page);
  await openDetails(page, b.nickname);
  await page.getByTestId("pay-here-switch").click();
  await expect(page.getByTestId("pay-off")).toBeVisible();
  await expect(page.locator("#pay-accountNumberAgain"), "switching off needs no number").toHaveCount(0);
  await button(page, "Save").click();
  await expect(page.getByText("Drivers no longer see an account").first()).toBeVisible();
  expect(saved(b.id)).toBe("555666777|false");
});

test("F2 an old sign-in: the password is asked, a wrong one is refused, then it saves", async ({ page }) => {
  await openAccounts(page);
  await openDetails(page, a.nickname);
  await fill(page, "0012344821");
  let first = true;
  await page.route("**/details", (r) => {
    if (r.request().method() !== "PUT" || !first) return r.continue();
    first = false;
    return r.fulfill({ status: 403, json: { error: "Sign in again to change this.", code: "SIGN_IN_AGAIN" } });
  });
  await button(page, "Save").click();
  await expect(page.locator("#pay-password")).toBeVisible();
  await look(page, "f2-sign-in");
  await page.locator("#pay-password").fill("not-the-password");
  await button(page, "Save details").click();
  await expect(dialog(page).getByRole("alert")).toContainText("isn't right");
  await page.locator("#pay-password").fill(JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts.fleetOwner.password);
  await button(page, "Save details").click();
  await expect(page.getByText("Saved. Drivers see this account now.").first()).toBeVisible();
  expect(saved(a.id)).toBe("0012344821|true");
});

test("F2 could not load; a manager can look but not change", async ({ page, browser }) => {
  let fail = true;
  await page.route("**/details", (r) => (fail ? r.fulfill({ status: 400, json: { error: "Down for a minute" } }) : r.continue()));
  await openAccounts(page);
  await (await openAlert(page)).getByRole("button", { name: "Add payment details" }).click();
  await expect(button(page, "Try again")).toBeVisible();
  await look(page, "f2-failed");
  fail = false;
  await button(page, "Try again").click();
  await expect(page.locator("#pay-accountName")).toBeVisible();

  await call("PUT", `/fleet-ops/bank-cards/accounts/${a.id}/details`, { accountName: "Check Fleet Ltd", branch: "Half Way Tree", accountNumber: "0012344821", accountNumberAgain: "0012344821", accountType: "savings", driversPayHere: true, version: 0 });
  const ctx = await browser.newContext({ viewport: page.viewportSize()!, storageState: { cookies: [], origins: [] } });
  const m = await ctx.newPage();
  await m.goto(new URL("/login", page.url()).href);
  await m.locator("#email").fill("testfleet-manager@local.test");
  await m.locator("#password").fill(JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts.fleetManager.password);
  await m.getByRole("button", { name: "Sign in" }).click();
  await m.locator("#password").waitFor({ state: "detached", timeout: 45_000 });
  await openAccounts(m);
  await openDetails(m, a.nickname);
  await expect(m.getByTestId("pay-owner-only")).toBeVisible();
  await expect(m.locator("#pay-accountNumber")).toBeDisabled();
  await expect(m.locator("#pay-accountNumber")).toHaveValue("0012344821");
  await expect(button(m, "Save")).toHaveCount(0);
  await look(m, "f2-manager");
  await ctx.close();

});

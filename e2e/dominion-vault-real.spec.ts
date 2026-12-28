import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { totp } from "./dominionTestcopySignIn";
import { TESTCOPY_LOGINS } from "./testcopySlot";

/** The same doors against the test copy's real server and fake people. One at a time: a second sign-in ends the first. */
const logins = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8"));
test.describe.configure({ mode: "serial" });

test("R01 wrong password, then right, code, Home, reload, sign out", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { email, password } = logins.accounts.dominionAnalyst;
  await page.goto("/");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toContainText("Incorrect credentials");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.getByPlaceholder("6-digit code").fill(totp(logins.dominionTotpSecret));
    await page.getByRole("button", { name: "Unlock" }).click();
    if (await page.getByTestId("dominion-home").waitFor({ timeout: 8000 }).then(() => true, () => false)) break;
  }
  await expect(page.getByTestId("dominion-home")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("dominion-home")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(errors).toEqual([]);
});
test("R02 the owner signs in", async ({ page }) => {
  const { email, password } = logins.accounts.dominionOwner;
  await page.goto("/");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(page.getByTestId("dominion-home")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("home-waiting")).toHaveAccessibleName(/^\d+ waiting/);
});

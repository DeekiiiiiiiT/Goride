import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { expect, type Browser, type Page } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { isPhone, setDark, sql } from "./placesChecks";
import { TESTCOPY_SLOT } from "./testcopySlot";

/** Shared by the Dominion Service schedules checks. TEST COPY (fake data) only. Ids come from e2e/fixtures/dominion-schedules.sql. */
export const ROOMY = "5c4ed003-0000-4000-8000-000000000001";
export const ROOMY_TURBO = "a7e5ca70-0000-4000-8000-000000000101";
export const HIACE = "5c4ed003-0000-4000-8000-000000000002";
export const HILUX = "5c4ed003-0000-4000-8000-000000000003";
export const FIT = "a7e5ca70-0000-4000-8000-000000000004";
export const rule = (n: number) => `5c4ed005-0000-4000-8000-000000000${n}`;
export const partId = (code: string) => sql(`select id from maintenance_service_categories where code='${code}' and kind='component'`);
export const API = "**/functions/v1/fleet-ops/admin/maintenance/";
export const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
export const top = (page: Page) => page.locator(".pm-pop").last();
export const inTop = (page: Page, name: string | RegExp) => top(page).getByRole("button", { name, exact: typeof name === "string" });
export const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float")).toContainText(text);
export const card = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}: \\d+$`) });
export const countOf = async (page: Page, label: string) => Number((await card(page, label).getAttribute("aria-label"))!.split(": ")[1]);

export async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.goto(`/?page=maintenance-templates${query}`);
  await settled(page);
}
export async function settled(page: Page) {
  await expect(page.getByRole("navigation", { name: "Service schedules" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".ss [aria-label='Loading']")).toHaveCount(0, { timeout: 25_000 });
  await page.waitForTimeout(250);
}
/** The one "Add a schedule" of the page: in the header on a wide screen, pinned at the bottom on a phone. */
export const add = (page: Page) => page.locator(".pm-page").getByRole("button", { name: "Add a schedule" }).first().click();

/** Walks the car picker. A step with one answer is skipped by the app itself. */
export async function pickCar(page: Page, make: string, model?: string, years?: string, version?: RegExp) {
  const pop = page.getByRole("dialog", { name: "Pick a car" });
  await pop.getByRole("button", { name: make, exact: true }).click();
  if (model) await pop.locator(".ss-choices").getByRole("button", { name: model, exact: true }).click();
  if (years) await pop.locator(".ss-choices").getByRole("button", { name: years, exact: true }).click();
  if (version) await pop.getByRole("radio", { name: version }).first().click();
}

/** On the phone the form goes one question at a time. */
export const step = async (page: Page) => { if (isPhone(page)) await inTop(page, "Next").click(); };

/** Signs in as someone other than the owner. "support" is the test analyst given that role for the check, then put back. */
export async function asStaff(browser: Browser, baseURL: string, viewport: { width: number; height: number } | null, role: "platform_analyst" | "platform_support", work: (page: Page) => Promise<void>) {
  const state = `test-results/.dominion-testcopy-${role}-${TESTCOPY_SLOT}.json`;
  const give = (r: string) => sql(`update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role','${r}','roles',jsonb_build_array('${r}')) where email='testdominion-analyst@local.test'`);
  if (role === "platform_support") give(role);
  // The server remembers a person's role for a minute, so a different role has to wait that out.
  const last = `test-results/.dominion-testcopy-role-${TESTCOPY_SLOT}.txt`;
  if (existsSync(last) && readFileSync(last, "utf8") !== role) await new Promise((r) => setTimeout(r, Math.max(0, 62_000 - (Date.now() - statSync(last).mtimeMs))));
  try {
    if (role === "platform_support" || !existsSync(state) || Date.now() - statSync(state).mtimeMs > 30 * 60_000) await signInAs("dominionAnalyst", baseURL, state);
    const context = await browser.newContext({ storageState: state, baseURL, viewport });
    try { await work(await context.newPage()); } finally { await context.close(); }
  } finally { writeFileSync(last, role); if (role === "platform_support") give("platform_analyst"); }
}

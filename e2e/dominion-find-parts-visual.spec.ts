/**
 * Parts database screens with sample answers (no real database), so CI can check them.
 * 19 Dec 2026: rewritten for the Parts database revamp (docs/plans/dominion-parts-revamp.md).
 * The full scenario run on the test copy is `pnpm check:parts`.
 * Run: npx playwright test -c playwright.dominion.config.ts e2e/dominion-find-parts-visual.spec.ts
 */
import { expect, test, type Page } from "@playwright/test";
import fit from "./fixtures/find-parts/fit-2018.json" with { type: "json" };
import fullDatabase from "./fixtures/find-parts/full-database.json" with { type: "json" };

function token() {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode({
    aal: "aal2",
    sub: "11111111-1111-4111-8111-111111111111",
    role: "authenticated",
    exp: 4_000_000_000,
    app_metadata: { role: "platform_owner" },
  })}.sig`;
}

async function signIn(page: Page) {
  const user = {
    id: "11111111-1111-4111-8111-111111111111",
    aud: "authenticated",
    role: "authenticated",
    email: "owner@example.com",
    app_metadata: { role: "platform_owner" },
    user_metadata: {},
  };
  const session = {
    access_token: token(),
    refresh_token: "refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user,
  };
  await page.addInitScript((stored) => {
    localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
  }, session);
  await page.route("**/auth/v1/**", async (route) => {
    await route.fulfill({ json: session });
  });
}

const OVERVIEW = { vehicles: 1, partsOnFile: 4, fitmentsOnFile: 18, vehiclesWithParts: 1, waiting: 2, matchTypesOff: false, families: [], items: [], batches: [], rows: [] };
/** Old design words that must never come back. */
const OLD_WORDS = /INDEX:|FITMENTS|OWNER_RW|LATENCY|Catalog notice|records matched/;

async function mockCatalog(page: Page) {
  await page.route("**/functions/v1/**", async (route) => {
    const url = route.request().url();
    if (url.includes("parts/master")) return route.fulfill({ json: fullDatabase });
    if (url.includes("vehicle-options")) return route.fulfill({ json: { makes: ["Honda", "Toyota"], models: ["Fit"], years: [2018] } });
    if (url.includes("find-parts/coverage")) return route.fulfill({ json: { variantId: fit.candidates[0].id, areas: [] } });
    if (url.includes("parts/browse")) return route.fulfill({ json: { systems: [], common: [{ id: fit.part.id, plainName: fit.part.plainName }] } });
    return route.fulfill({ json: OVERVIEW });
  });
}

test("Find parts home: search box and makers, no old design words", async ({ page }) => {
  await signIn(page);
  await mockCatalog(page);
  await page.goto("/?page=parts-catalog");
  await expect(page.getByTestId("fp-home")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("fp-search")).toBeVisible();
  await expect(page.getByTestId("fp-maker").filter({ hasText: "Honda" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(OLD_WORDS);
});

test("old Parts database links open the right new tab", async ({ page }) => {
  await signIn(page);
  await mockCatalog(page);
  const tab = (name: string) => page.getByTestId(`parts-tab-${name}`);
  await page.goto("/?page=parts-catalog&tab=import");
  await expect(tab("add-parts")).toHaveAttribute("aria-current", "page", { timeout: 60_000 });
  await page.goto("/?page=parts-catalog&tab=advanced");
  await expect(tab("problems")).toHaveAttribute("aria-current", "page");
  await page.goto("/?page=parts-catalog&tab=vehicle");
  await expect(tab("all-parts")).toHaveAttribute("aria-current", "page");
  await page.goto("/?page=parts-catalog&tab=verify");
  await expect(tab("all-parts")).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/status=needs_checking/);
  await page.goto("/?page=2&tab=database&match=oem");
  await expect(page).toHaveURL(/page=parts-catalog/);
  await expect(page).toHaveURL(/[?&]p=2/);
});

test("All parts: groups, filters on desktop, filter sheet on phone, no sideways scroll", async ({ page }) => {
  await signIn(page);
  await mockCatalog(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/?page=parts-catalog&tab=database");
  await expect(page.getByTestId("all-parts")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("all-parts-groups")).toBeVisible();
  await expect(page.getByTestId("all-parts-filters")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(OLD_WORDS);

  await page.setViewportSize({ width: 393, height: 852 });
  await expect(page.getByRole("button", { name: /^Filter/ }).first()).toBeVisible();
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wider).toBeLessThanOrEqual(1);
});

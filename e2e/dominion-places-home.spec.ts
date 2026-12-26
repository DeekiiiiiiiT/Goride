import { expect, test, type Page } from "@playwright/test";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";

/** Dominion → Places and Maps → Home and the section's tabs. Run: see playwright.places.config.ts */
const overview = () => JSON.parse(sql("select places.places_overview()"));
const API = "**/admin/places/overview";
const needs = (page: Page) => page.getByRole("region", { name: "Needs you" });
const tabs = (page: Page) => page.getByRole("navigation", { name: "Places and Maps" });

async function open(page: Page, dark = false) {
  await setDark(page, dark);
  await page.goto("/?page=places-home");
  await expect(needs(page)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800); // the numbers count up once
}

for (const dark of [false, true]) {
  test(`1. Opens ${dark ? "dark" : "light"}: real numbers, pictures load, readable, nothing cut off`, async ({ page }) => {
    await open(page, dark);
    const o = overview();
    const totals = page.getByRole("group", { name: "Totals" });
    await expect(totals).toContainText(`${o.places.total}Places`);
    await expect(totals).toContainText(`${o.places.on_plug}On Roam Plug`);
    await expect(totals).toContainText("33Areas on the map");
    await expect(needs(page).getByRole("button", { name: /^To review/ })).toContainText(String(o.review.to_review));
    await expect(page.getByRole("img", { name: "Jamaica, 14 parishes" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Places by type" }).getByRole("button")).toHaveCount(o.places.by_type.length);
    await expect(page.getByRole("region", { name: "Latest changes" }).getByRole("listitem")).toHaveCount(5);
    expect(await page.locator(".pm .pm-tile-none").count()).toBe(0);
    await healthy(page);
    await contrast(page);
  });
}

test("2. Nine tabs, the open one is marked, Review shows its count, Back returns", async ({ page }) => {
  await open(page);
  const names = ["Home", "Places", "Routes", "Review", "Categories", "Map", "Pins", "Map files", "Countries"];
  await expect(tabs(page).getByRole("button")).toHaveCount(9);
  await expect(tabs(page).getByRole("button", { name: /^Review/ })).toContainText(String(overview().review.to_review));
  for (const name of names.slice(1)) {
    await tabs(page).getByRole("button", { name: new RegExp(`^${name}( ?\\d|$)`) }).click();
    await expect(tabs(page).locator('[aria-current="page"]')).toContainText(name);
    await expect(tabs(page).locator('[aria-current="page"]')).toBeInViewport();
  }
  for (const name of names.slice(0, -1).reverse()) {
    await page.goBack();
    await expect(tabs(page).locator('[aria-current="page"]')).toContainText(name);
  }
});

test("3. Every Needs-you row opens the right list, with that filter on", async ({ page }) => {
  for (const [name, wanted] of [
    [/^To review/, "page=places-review"],
    [/^Verified, pin never checked/, "page=places-register&issue=verified_pin_unchecked"],
    [/^Waiting to be verified/, "page=places-register&status=pending"],
    [/^Pins to check/, "page=places-register&issue=pin_unchecked"],
    [/^Gas stations with no brand/, "page=places-register&issue=no_brand"],
    [/^Only a parish set/, "page=places-register&issue=area_parish_only"],
    [/^Border draft to publish/, "page=world-jamaica&edit=JM0605"],
  ] as const) {
    await open(page);
    await needs(page).getByRole("button", { name }).click();
    await expect(needs(page)).toHaveCount(0);
    for (const part of wanted.split("&")) expect(page.url()).toContain(part);
    await page.goBack();
    await expect(needs(page)).toBeVisible();
  }
});

test("4. A place type opens Places on that type; Open map opens the map", async ({ page }) => {
  await open(page);
  await page.getByRole("region", { name: "Places by type" }).getByRole("button", { name: /^Supermarket/ }).click();
  await expect(needs(page)).toHaveCount(0);
  expect(page.url()).toContain("type=supermarket");
  await page.goBack();
  await page.getByRole("button", { name: "Open map" }).click();
  await expect(tabs(page).locator('[aria-current="page"]')).toContainText("Map");
});

test("5. Refresh picks up a new place @writes", async ({ page }) => {
  await open(page);
  const before = overview().places.total;
  sql("insert into places.place (id, place_type, name, lat, lng, status, pcode) values ('tcp-new', 'pharmacy', 'Seaview Pharmacy', 18.4, -77.1, 'pending', 'JM07')");
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("group", { name: "Totals" })).toContainText(`${before + 1}Places`);
  await expect(page.getByRole("region", { name: "Latest changes" })).toContainText("Seaview Pharmacy added");
  sql("delete from places.place where id = 'tcp-new'");
});

test("6. Nothing waiting: All caught up", async ({ page }) => {
  const o = overview();
  await page.route(API, (route) => route.fulfill({ json: { ...o, review: { to_review: 0, review_oldest_at: null, waiting: 0 }, issues: { pin_unchecked: 0, verified_pin_unchecked: 0, no_brand: 0, area_parish_only: 0 }, map: { ...o.map, drafts: 0, open_checks: 0 } } }));
  await open(page);
  await expect(needs(page)).toContainText("All caught up");
  await expect(needs(page).getByRole("button")).toHaveCount(0);
  await healthy(page);
  await contrast(page);
});

test("7. Loading shows shapes; a failed first load says so and Try again works", async ({ page }) => {
  let ok = false;
  await page.route(API, async (route) => {
    if (ok) return route.continue();
    await new Promise((r) => setTimeout(r, 700));
    return route.fulfill({ status: 500, json: { error: "no" } });
  });
  await page.goto("/?page=places-home");
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible({ timeout: 30_000 });
  await healthy(page);
  await expect(page.getByRole("alert")).toContainText("Couldn't load Places and Maps", { timeout: 20_000 });
  await healthy(page);
  await contrast(page);
  ok = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(needs(page)).toBeVisible();
});

test("8. Going offline keeps the numbers and floats a note; Retry clears it", async ({ page, context }) => {
  await open(page);
  const top = async () => (await needs(page).boundingBox())!.y;
  const was = await top();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Refresh" }).click();
  const note = page.locator(".pm-float");
  await expect(note).toContainText(/Offline · showing \d+:\d\d [AP]M/, { timeout: 15_000 });
  expect(await top()).toBe(was);
  await expect(needs(page)).toBeVisible();
  await healthy(page);
  await contrast(page);
  await context.setOffline(false);
  await note.getByRole("button", { name: "Retry" }).click();
  await expect(note).toHaveCount(0);
});

test("9. Old link to Places Review opens Review", async ({ page }) => {
  await page.goto("/?page=plug-places");
  await expect(tabs(page).locator('[aria-current="page"]')).toContainText("Review", { timeout: 30_000 });
});

test("10. Phone: the work list fits the first view, one line per job", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await open(page);
  await expect(needs(page).getByRole("button", { name: /^To review/ })).toBeInViewport();
  for (const row of await needs(page).getByRole("button").all()) expect((await row.boundingBox())!.height).toBeLessThan(76);
});

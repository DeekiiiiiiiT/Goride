import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, openBf, tab } from "./fleetBfCheckHelpers";

/** Dominion's logos in Roam Fleet (docs/plans/dominion-logos.md). The logos are made up here; nothing is saved. */
const LOGOS = "**/catalog/v1/logos";
const ACCOUNTS = "**/fleet-ops/bank-cards/accounts*";
const pic = (colour: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${colour}"/></svg>`)}`;
const RED = pic("red"), BLUE = pic("blue");
const ITEMS = [
  { group: "bank", name: "Scotiabank", aliases: ["BNS"], logo: RED }, { group: "bank", name: "Sagicor Bank", aliases: ["Sagicor"], logo: BLUE },
  { group: "ride_app", name: "Uber", aliases: [], logo: RED }, { group: "ride_app", name: "inDrive", aliases: [], logo: BLUE },
  { group: "car_maker", name: "Toyota", aliases: [], logo: RED },
];
const give = (page: Page, items: unknown[], status = 200) => page.route(LOGOS, (r) => r.fulfill({ status, json: { items } }));
/** Three accounts at the top of the real answer: two banks with a logo, however their name was typed, and one without. */
const accounts = (page: Page) => page.route(ACCOUNTS, async (r) => {
  if (r.request().method() !== "GET") return r.continue();
  const answer = await r.fetch(), body = await answer.json(), list = (body.accounts ?? body.data ?? body.items) as Record<string, unknown>[];
  const make = (nickname: string, bankName: string) => ({ ...list[0], id: `00000000-0000-4000-8000-${nickname.length.toString().padStart(12, "0")}`, nickname, bankName, isActive: true, driversPayHere: false });
  list.unshift(make("Logo one", "Scotia bank "), make("Logo second", "Sagicor"), make("No logo here", "Corner Credit Union"));
  return r.fulfill({ json: body });
});
const line = (page: Page, name: string) => page.locator("li, div.flex.items-center").filter({ hasText: name }).filter({ visible: true }).last();
const look = async (page: Page, name: string) => { await page.waitForTimeout(500); if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/fleet-${test.info().project.name}-${name}.png` }); await expectGoodLook(page, test.info(), name); };

test("bank accounts show their bank's logo, or the bank icon", async ({ page }) => {
  await give(page, ITEMS); await accounts(page);
  await openBf(page, "bank");
  await tab(page, "Accounts").click();
  await expect(page.locator(`img[src="${RED}"]`).filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator(`img[src="${BLUE}"]`).filter({ visible: true }).first()).toBeVisible();
  await expect(line(page, "No logo here").locator("img")).toHaveCount(0);
  await look(page, "accounts");
  await page.getByRole("button", { name: /Add account/ }).filter({ visible: true }).first().click();
  const banks = page.getByRole("group", { name: "Bank" });
  await expect(banks.getByRole("button", { name: "Scotiabank" }).locator("img")).toBeVisible();
  await expect(banks.getByRole("button", { name: "NCB" }).locator("img")).toHaveCount(0);
  await look(page, "add-account");
});

for (const [name, set] of [["the list can't load", (p: Page) => give(p, [], 500)], ["a picture can't load", (p: Page) => give(p, [{ group: "bank", name: "Scotiabank", aliases: [], logo: "http://127.0.0.1:9/none.png" }])]] as const) {
  test(`when ${name}, screens show their own icon`, async ({ page }) => {
    await set(page); await accounts(page);
    await openBf(page, "bank");
    await tab(page, "Accounts").click();
    await expect(line(page, "Logo one").locator("svg").first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(line(page, "Logo one").locator("img")).toHaveCount(0);
  });
}

test("Earnings shows Uber and InDrive with their logos", async ({ page }) => {
  await give(page, ITEMS);
  await page.goto("/earnings");
  const filter = page.getByTestId("earnings-filter-button");
  const uber = page.getByRole("tab", { name: "Uber" }).or(page.getByRole("button", { name: "Uber", exact: true })).filter({ visible: true }).first();
  await expect(filter.or(uber).first()).toBeVisible({ timeout: 30_000 });
  if (await filter.isVisible()) await filter.click();
  await expect(uber.locator("img")).toBeVisible();
  await look(page, "earnings");
});

test("cars show their maker's logo", async ({ page }) => {
  await give(page, ITEMS);
  await page.goto("/vehicles");
  // The phone's list shows the cars' photos; the maker's logo is on the car's own page.
  if ((page.viewportSize()?.width ?? 1440) < 768) await page.getByRole("button", { name: /Toyota/ }).filter({ visible: true }).first().click({ timeout: 30_000 });
  await expect(page.locator(`img[src="${RED}"]`).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await look(page, "vehicles");
});

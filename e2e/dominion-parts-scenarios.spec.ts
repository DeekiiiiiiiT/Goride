import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";

/**
 * Dominion Parts database: every screen, pop-up and state from docs/plans/dominion-parts-revamp.md §14,
 * on the test copy's fake parts (supabase/seeds/testcopy_parts.sql: Toyota Roomy brakes, oil filter, …).
 * Nothing is saved. Each scenario also runs the automatic look check (small buttons, page too wide,
 * capitals, typewriter text, error text).
 */
const ROOMY = "a7e5ca70-0000-4000-8000-000000000001";
const PADS = "a1000000-0000-4000-8000-00000000000a";

const tab = (page: Page, name: string) => page.getByTestId(`parts-tab-${name.toLowerCase().replace(/\s+/g, "-")}`);
const sheet = (page: Page) => page.locator('[role="dialog"]:visible').last();
const toyota = (page: Page) => page.getByTestId("fp-maker").filter({ has: page.getByText("Toyota", { exact: true }) }).first(); // also under "Makers with parts"

async function open(page: Page, query: string) {
  await page.goto(`/?page=parts-catalog&${query}`);
  await expect(page.getByTestId("parts-db-frame")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pdb-loading").first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
}

async function close(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

async function openPartsPage(page: Page) {
  await open(page, `fp=part&make=Toyota&model=Roomy&car=${ROOMY}&part=${PADS}`);
  await expect(page.getByTestId("fp-part-page")).toBeVisible();
}

async function openPartSheet(page: Page) {
  await openPartsPage(page);
  await page.getByRole("button", { name: /Details/ }).first().click();
  await expect(page.getByTestId("part-sheet")).toBeVisible();
}

test.describe("Frame", () => {
  test("five tabs and the need-checking button", async ({ page }, info) => {
    await open(page, "tab=find-parts");
    for (const name of ["Find parts", "All parts", "Add parts", "Problems", "Trusted sources"]) await expect(tab(page, name)).toBeVisible();
    await expect(page.getByTestId("parts-need-checking")).toBeVisible();
    await expectGoodLook(page, info, "frame");
  });

  test("need-checking button opens All parts filtered", async ({ page }) => {
    await open(page, "tab=find-parts");
    await page.getByTestId("parts-need-checking").click();
    await expect(page.getByTestId("all-parts")).toBeVisible();
    await expect(tab(page, "All parts")).toHaveAttribute("aria-current", "page");
  });

  test("old links: advanced → Problems, verify → All parts", async ({ page }) => {
    await open(page, "tab=advanced");
    await expect(page.getByTestId("problems-tab")).toBeVisible();
    await open(page, "tab=verify");
    await expect(page.getByTestId("all-parts")).toBeVisible();
  });
});

test.describe("Find parts", () => {
  test("home shows makers", async ({ page }, info) => {
    await open(page, "tab=find-parts");
    await expect(page.getByTestId("fp-home")).toBeVisible();
    await expect(toyota(page)).toBeVisible();
    await expectGoodLook(page, info, "find-home");
  });

  test("maker → model → versions", async ({ page }, info) => {
    await open(page, "tab=find-parts");
    await toyota(page).click();
    await expect(page.getByTestId("fp-maker-page")).toBeVisible();
    await page.getByTestId("fp-model-card").filter({ hasText: "Roomy" }).click();
    await expect(page.getByTestId("fp-model-page")).toBeVisible();
    // The test copy has live's six Roomy versions: FWD, 2WD turbo and 4WD (19 Dec 2026).
    await expect(page.getByTestId("fp-version-card")).toHaveCount(6);
    await expectGoodLook(page, info, "model-page");
  });

  test("Roomy: one drive name per kind, turbo versions show their engine", async ({ page }) => {
    await open(page, "fp=model&make=Toyota&model=Roomy");
    await expect(page.getByTestId("fp-model-page")).toBeVisible();
    const main = page.locator("main");
    await expect(main.getByRole("button", { name: "2WD", exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "4WD", exact: true })).toBeVisible();
    for (const raw of ["FWD", "FF"]) await expect(main.getByRole("button", { name: raw, exact: true })).toHaveCount(0);
    await expect(page.getByTestId("fp-version-card").filter({ hasText: /turbo petrol · 1KR-VET/ })).toHaveCount(2);
    await main.getByRole("button", { name: "4WD", exact: true }).click();
    await expect(page.getByTestId("fp-version-card").first()).toContainText("4WD");
  });

  test("search 'roomy' offers the Roomy", async ({ page }) => {
    await open(page, "tab=find-parts");
    await page.getByTestId("fp-search").fill("roomy");
    await page.waitForTimeout(1200);
    await expect(page.getByText(/Toyota Roomy/).first()).toBeVisible();
  });

  test("search finds a part number", async ({ page }) => {
    await open(page, "tab=find-parts");
    await page.getByTestId("fp-search").fill("04465");
    await page.waitForTimeout(1200);
    await expect(page.getByTestId("fp-suggestions").or(page.getByText(/04465/)).first()).toBeVisible();
  });

  test("car page: all chapters with area picture cards", async ({ page }, info) => {
    await open(page, `fp=car&make=Toyota&model=Roomy&car=${ROOMY}`);
    await expect(page.getByTestId("fp-car-page")).toBeVisible();
    await expect(page.getByTestId("fp-chapter-chassis")).toBeVisible();
    await expect(page.getByTestId("fp-chapter-engine")).toBeVisible();
    const brakes = page.getByTestId("fp-chapter-chassis").getByTestId("fp-area-card").filter({ hasText: "Brakes" });
    await expect(brakes).toBeVisible();
    await expect(brakes).toContainText(/\d+ parts?/);
    const iconTexts = await page.getByTestId("fp-area-card").locator(".material-symbols-outlined").allInnerTexts();
    for (const t of iconTexts) expect(["brakes", "oil", "droplet", "wind", "tires", "gears", "belt", "suspension", "filter"], `icon name printed as text: ${t}`).not.toContain(t.trim());
    if (isPhone(page)) await expect(page.getByTestId("fp-add-part-car-phone")).toBeVisible();
    else await expect(page.getByTestId("fp-chapters")).toBeVisible();
    await expectGoodLook(page, info, "car-page-chapters");
  });

  test("car page: open a chapter, then an area, then a part", async ({ page }, info) => {
    await open(page, `fp=car&make=Toyota&model=Roomy&car=${ROOMY}`);
    await page.getByRole("button", { name: "Open chapter Power train & chassis" }).click();
    await expect(page.getByTestId("fp-chapter")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Power train & chassis" })).toBeVisible();
    await expect(page.getByTestId("fp-area-card").filter({ hasText: "Brakes" })).toBeVisible();
    await expect(page).toHaveURL(/area=ch%3Achassis|area=ch:chassis/);
    await expectGoodLook(page, info, "car-page-chapter");
    await page.getByTestId("fp-area-card").filter({ hasText: "Brakes" }).click();
    await expect(page.getByTestId("fp-area")).toBeVisible();
    await expect(page.getByTestId("fp-part-tile").filter({ hasText: /pads/i })).toBeVisible();
    if (isPhone(page)) await expect(page.getByTestId("fp-car-line")).toBeVisible();
    await expectGoodLook(page, info, "car-page-area");
    await page.getByTestId("fp-part-tile").filter({ hasText: /pads/i }).click();
    await expect(page.getByTestId("fp-part-page")).toBeVisible();
  });

  test("car page: area filters, search inside, back to all chapters", async ({ page }) => {
    await open(page, `fp=car&make=Toyota&model=Roomy&car=${ROOMY}`);
    await page.getByTestId("fp-area-card").filter({ hasText: "Brakes" }).click();
    await expect(page.getByTestId("fp-area")).toBeVisible();
    const all = await page.getByTestId("fp-part-tile").count();
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /^Rear/ }).click();
    await expect(page.getByTestId("fp-part-tile")).not.toHaveCount(all);
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /^All/ }).click();
    await page.getByTestId("fp-area-search").fill("zzzz");
    await expect(page.getByText("Nothing matches")).toBeVisible();
    await page.getByRole("button", { name: "Clear search and filters" }).click();
    await expect(page.getByTestId("fp-part-tile")).toHaveCount(all);
    await page.getByTestId("fp-trail").getByRole("button", { name: "All chapters" }).click();
    await expect(page.getByTestId("fp-chapter-chassis")).toBeVisible();
  });

  test("car page: search the whole car", async ({ page }) => {
    await open(page, `fp=car&make=Toyota&model=Roomy&car=${ROOMY}`);
    await page.getByTestId("fp-car-search").fill("pads");
    await page.waitForTimeout(800);
    await expect(page.getByTestId("fp-part-tile").filter({ hasText: /pads/i }).first()).toBeVisible();
    await page.getByTestId("fp-car-search").fill("zzzzqq");
    await page.waitForTimeout(1200);
    await expect(page.getByText(/No part on this car matches/)).toBeVisible();
  });

  test("car page: By problem shows that problem's parts", async ({ page }) => {
    await open(page, `fp=car&make=Toyota&model=Roomy&car=${ROOMY}`);
    await page.getByRole("button", { name: /By problem/ }).filter({ visible: true }).first().click();
    await expect(page.getByTestId("fp-problems")).toBeVisible();
    await page.getByTestId("fp-problems").getByRole("button", { name: /Squealing when braking/ }).click();
    await expect(page.getByTestId("fp-part-tile").filter({ hasText: /pads/i }).first()).toBeVisible();
  });

  test("part page: groups and filter", async ({ page }, info) => {
    await openPartsPage(page);
    await expect(page.getByText("Made for this car")).toBeVisible();
    await expect(page.getByText("Other brands")).toBeVisible();
    await page.getByRole("button", { name: /^Filter/ }).first().click();
    await expect(sheet(page)).toBeVisible();
    await close(page);
    await expectGoodLook(page, info, "part-page");
  });

  test("part page: drawing spot (no drawing kept → area icon, no error)", async ({ page }) => {
    await openPartsPage(page);
    const spot = page.getByTestId("fp-drawing");
    await expect(spot).toBeVisible();
    await expect(spot.getByTestId("fp-drawing-loading")).toBeHidden({ timeout: 15_000 });
    await expect(spot.getByTestId("fp-drawing-error")).toHaveCount(0);
  });

  test("part page: Select mode on and off", async ({ page }) => {
    await openPartsPage(page);
    const select = page.getByTestId("fp-select");
    test.skip((await select.count()) === 0, "Select shows only when there are found-by-Roam rows");
    await select.click();
    await expect(page.getByTestId("fp-select-bar")).toBeVisible();
  });
});

test.describe("Part sheet", () => {
  test("opens with why it fits and cars", async ({ page }, info) => {
    await openPartSheet(page);
    await expect(page.getByTestId("part-sheet-why")).toBeVisible();
    await expect(page.getByTestId("part-sheet-cars")).toBeVisible();
    await expectGoodLook(page, info, "part-sheet");
  });

  test("car ⋯ → Remove from this car needs a reason and a link", async ({ page }) => {
    await openPartSheet(page);
    await page.getByTestId("part-sheet-car").first().getByRole("button", { name: "Car actions" }).first().click();
    await page.getByRole("menuitem", { name: /Remove from this car/ }).click();
    const d = page.getByTestId("remove-from-car");
    await expect(d).toBeVisible();
    await expect(d.getByRole("button", { name: /^Remove$/ })).toBeDisabled();
    await d.getByRole("button", { name: /Keep it/ }).click();
    await expect(d).toBeHidden();
  });

  test("Edit opens the Edit a part dialog, Cancel closes it", async ({ page }, info) => {
    await openPartSheet(page);
    await page.getByTestId("part-sheet-edit").click();
    const d = page.getByTestId("edit-part-dialog");
    await expect(d).toBeVisible();
    await expect(d.getByTestId("edit-part-review")).toContainText(/Saves \d+ numbers? to \d+ versions?/);
    await expectGoodLook(page, info, "edit-part");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toBeHidden();
  });

  test("See all parts in this group goes to All parts", async ({ page }) => {
    await openPartSheet(page);
    await page.getByTestId("part-sheet-see-group").click();
    await expect(page.getByTestId("all-parts")).toBeVisible();
  });
});

test.describe("All parts", () => {
  test("list, groups and quick chips", async ({ page }, info) => {
    await open(page, "tab=database");
    await expect(page.getByTestId("all-parts-groups")).toBeVisible();
    await expect(page.getByTestId("all-parts-row").first()).toBeVisible();
    await expect(page.getByTestId("all-parts-quick")).toBeVisible();
    await expectGoodLook(page, info, "all-parts");
  });

  test("search with no match shows Clear", async ({ page }) => {
    await open(page, "tab=database");
    await page.getByTestId("all-parts-search").fill("zzzz-no-such-part");
    await page.waitForTimeout(1200);
    await expect(page.getByTestId("pdb-no-match")).toBeVisible();
    await page.getByTestId("pdb-no-match").getByRole("button").first().click();
    await expect(page.getByTestId("all-parts-row").first()).toBeVisible();
  });

  test("filters (sheet on phone, panel on desktop)", async ({ page }) => {
    await open(page, "tab=database");
    if (isPhone(page)) {
      await page.getByRole("button", { name: /^Filter/ }).first().click();
      await expect(sheet(page)).toBeVisible();
      await close(page);
    } else {
      await expect(page.getByTestId("all-parts-filters")).toBeVisible();
    }
  });

  test("⋯ → Raw tables", async ({ page }, info) => {
    await open(page, "tab=database");
    await page.getByRole("button", { name: "More actions" }).first().click();
    await page.getByRole("menuitem", { name: "Raw tables" }).click();
    await expect(page.getByTestId("raw-tables")).toBeVisible();
    await expectGoodLook(page, info, "raw-tables");
  });
});

test.describe("Add parts", () => {
  test("home: four choices and recently added", async ({ page }, info) => {
    await open(page, "tab=add-parts");
    await expect(page.getByTestId("add-parts-home")).toBeVisible();
    for (const id of ["ap-choice-catalog", "ap-choice-extend", "ap-choice-fluid", "ap-choice-bulk"]) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId("ap-recent")).toBeVisible();
    await expectGoodLook(page, info, "add-parts-home");
  });

  test("catalogue page: step 1 and leave asks first", async ({ page }, info) => {
    await open(page, "tab=add-parts");
    await page.getByTestId("ap-choice-catalog").getByRole("button").click();
    await expect(page.getByRole("navigation", { name: "Steps" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Steps" })).toContainText("Check and save");
    await expectGoodLook(page, info, "catalog-step1");
    await page.getByRole("button", { name: "Cancel" }).first().click();
    await expect(page.getByTestId("add-parts-home").or(page.getByTestId("pdb-confirm")).first()).toBeVisible();
  });

  test("Just one part opens the one-part flow", async ({ page }) => {
    await open(page, "tab=add-parts");
    await page.getByTestId("ap-just-one").click();
    await expect(page.getByRole("navigation", { name: "Steps" })).toContainText("The part");
  });

  test("add cars to a part: empty brand, maker chips, Find waits for both", async ({ page }, info) => {
    await open(page, "tab=add-parts");
    await page.getByTestId("ap-choice-extend").getByRole("button").click();
    const brand = page.getByRole("textbox", { name: "Brand" });
    await expect(brand).toHaveValue("");
    const find = page.locator("main").getByRole("button", { name: "Find the part", exact: true }).last();
    await expect(find).toBeDisabled();
    await page.getByRole("button", { name: "Toyota", exact: true }).click();
    await expect(brand).toHaveValue("Toyota");
    await page.getByRole("textbox", { name: "Part number" }).fill("TC-04465-B1010");
    await expect(find).toBeEnabled();
    await expectGoodLook(page, info, "extend");
  });

  test("fluid part opens with one save button", async ({ page }, info) => {
    await open(page, "tab=add-parts");
    await page.getByTestId("ap-choice-fluid").getByRole("button").click();
    await expect(page.getByTestId("fluid-save")).toHaveCount(1);
    await expectGoodLook(page, info, "fluid");
  });

  test("bulk upload: areas and import history", async ({ page }, info) => {
    await open(page, "tab=add-parts");
    await page.getByTestId("ap-choice-bulk").getByRole("button").click();
    await expect(page.getByText(/Choose an area/).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, info, "bulk-areas");
    await page.getByRole("button", { name: /Import history/ }).first().click();
    await expect(page.getByText(/Import history/).filter({ visible: true }).first()).toBeVisible();
    const body = await page.locator("main").innerText();
    for (const fake of ["PARSER ENGINE", "LEDGER HASH", "ROLLBACK WINDOW", "SANDBOX"]) expect(body).not.toContain(fake);
  });

  test("part types (owner)", async ({ page }, info) => {
    await open(page, "tab=add-parts");
    await page.getByTestId("ap-part-types").click();
    await expect(page.getByRole("heading", { name: "Part types" }).first()).toBeVisible();
    await expectGoodLook(page, info, "part-types");
  });
});

test.describe("Problems", () => {
  test("list, pills and search", async ({ page }, info) => {
    await open(page, "tab=problems");
    await expect(page.getByTestId("problems-tab")).toBeVisible();
    await expect(page.getByRole("button", { name: /^All \d+/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Showing \d+/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Hidden \d+/ })).toBeVisible();
    await expectGoodLook(page, info, "problems");
  });

  test("Add a problem: Save waits for a name and a reason", async ({ page }, info) => {
    await open(page, "tab=problems");
    await page.getByTestId("problems-add").click();
    const s = page.getByTestId("problem-sheet");
    await expect(s).toBeVisible();
    await expect(page.getByTestId("problem-save")).toBeDisabled();
    await s.getByRole("textbox").first().fill("Squeal when braking (check only)");
    await expect(page.getByTestId("problem-save")).toBeDisabled();
    await expect(page.getByTestId("problem-show")).toBeChecked();
    await expectGoodLook(page, info, "problem-sheet");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(s).toBeHidden();
  });

  test("open an existing problem", async ({ page }) => {
    await open(page, "tab=problems");
    const row = page.getByTestId("problem-row").first();
    test.skip((await row.count()) === 0, "The test copy has no problems yet");
    await row.click();
    await expect(page.getByTestId("problem-sheet")).toBeVisible();
    await close(page);
  });
});

test.describe("Trusted sources", () => {
  test("page with sites and the rule card", async ({ page }, info) => {
    await open(page, "tab=trusted-sources");
    await expect(page.getByTestId("trusted-sites")).toBeVisible();
    await expect(page.getByTestId("trusted-loading")).toBeHidden({ timeout: 30_000 }).catch(() => {});
    await expectGoodLook(page, info, "trusted");
  });

  test("Add a site opens and cancels", async ({ page }) => {
    await open(page, "tab=trusted-sources");
    await page.getByTestId("add-site").click();
    const d = page.getByTestId("add-site-dialog");
    await expect(d).toBeVisible();
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toBeHidden();
  });

  test("site ⋯ menu has Remove maker, which asks first", async ({ page }) => {
    await open(page, "tab=trusted-sources");
    const menu = page.getByTestId("site-menu").first();
    test.skip((await menu.count()) === 0, "The test copy has no trusted sites");
    await menu.click();
    const removeMaker = page.getByRole("menuitem", { name: /Remove maker/ }).first();
    test.skip((await removeMaker.count()) === 0, "This site has no makers");
    await removeMaker.click();
    await expect(page.getByRole("dialog").filter({ hasText: /Remove/ }).last()).toBeVisible();
    await close(page);
  });

  test("Lookup rules sheet and Test on a car", async ({ page }, info) => {
    await open(page, "tab=trusted-sources");
    const rules = page.getByTestId("site-recipes").first();
    test.skip((await rules.count()) === 0, "No site shows Lookup rules on the test copy");
    await rules.click();
    await expect(page.getByTestId("recipes-drawer")).toBeVisible();
    await expect(page.getByTestId("recipes-drawer")).toContainText("How Roam looks things up");
    await expectGoodLook(page, info, "lookup-rules");
    const testBtn = page.getByTestId("recipe-test").first();
    if (await testBtn.count()) {
      await testBtn.click();
      await expect(page.getByTestId("recipe-test-panel")).toBeVisible();
      await page.getByTestId("recipe-test-panel").getByRole("button", { name: "Close" }).click();
    }
  });
});

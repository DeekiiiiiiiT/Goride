import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { sql } from "./placesChecks";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";

/**
 * Dominion Vehicles (Stitch: docs/stitch/vehicles-dominion-web-prompt.txt / -phone-prompt.txt) on the local TEST COPY,
 * phone (393×852) + desktop (1440×900). Nothing is saved: every write call (POST/PATCH/PUT/DELETE) is stopped before it
 * leaves the browser; scenarios that need a failure answer only the read calls with an error. Each scenario also runs
 * the automatic look check (overflow, tiny buttons, text that runs off the screen).
 *
 *   pnpm check:dominion-vehicles                (DOMINION_URL=http://127.0.0.1:3002 for a worktree test-copy build)
 * VEHICLES_SHOTS=<folder outside the repo> also saves a picture of each screen, for the side-by-side with Stitch.
 */
async function shot(page: Page, info: TestInfo, name: string) {
  const dir = process.env.VEHICLES_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${info.project.name}-${name}.png`), fullPage: true });
}

/** Stops every write; optional read failures. Returns the list of writes the screen tried. */
async function guard(page: Page, fail: { catalog?: boolean; dashboard?: boolean } = {}) {
  const writes: string[] = [];
  await page.route(/\/functions\/v1\//, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const vehiclesWrite = /vehicle|catalog|maker|picture|powertrain|spec|research/i.test(path) && !/mfa|auth|session|audit/i.test(path);
    if (req.method() !== "GET" && vehiclesWrite) {
      writes.push(`${req.method()} ${path}`);
      return route.fulfill({ status: 500, json: { error: "Stopped by the check: nothing is saved." } });
    }
    if (fail.catalog && /\/admin\/vehicle-catalog\/?$/.test(path)) return route.fulfill({ status: 500, json: { error: "test" } });
    if (fail.dashboard && path.includes("vehicles-dashboard")) return route.fulfill({ status: 500, json: { error: "test" } });
    return route.continue();
  });
  return writes;
}

async function open(page: Page, query = "") {
  await page.goto(`/?page=motor-vehicles${query}`);
  await expect(page.locator('[data-testid$="-screen"], [data-testid="vehicles-frame"], [data-testid="add-car"], [data-testid="powertrain-check"]').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("vehicles-loading")).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(600);
}

const vis = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`).first();
const visibleDialog = (page: Page) => page.locator('[role="dialog"]:visible').last();

async function roomyCarId(page: Page): Promise<string> {
  await open(page, "&v=model&make=Toyota&model=Roomy");
  await page.getByTestId("model-version-open").first().click();
  await expect(page.getByTestId("car-hero")).toBeVisible({ timeout: 20_000 });
  return new URL(page.url()).searchParams.get("car") ?? "";
}

test.describe("Home", () => {
  test("loads the fake catalogue with counts and makers, no error", async ({ page }, info) => {
    await guard(page);
    await open(page);
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await expect(page.getByTestId("home-counts")).toBeVisible();
    await expect(page.getByTestId("home-maker-tile").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("home-dashboard-error")).toHaveCount(0);
    await expect(page.getByText(/car models/i)).toHaveCount(0);
    await expectGoodLook(page, info, "home");
    await shot(page, info, "01-home");
  });

  test("search finds Roomy and opens the car", async ({ page }, info) => {
    await guard(page);
    await open(page);
    await page.getByTestId("home-search").fill("roomy");
    await expect(page.getByTestId("home-result-row").first()).toBeVisible({ timeout: 15_000 });
    await expectGoodLook(page, info, "home-search");
    await shot(page, info, "02-home-searching");
    await page.getByTestId("home-result-row").first().click();
    await expect(page.getByTestId("car-hero")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/v=car/);
    await expect(page).toHaveURL(/car=/);
  });

  test("search with no match shows No match + Clear search", async ({ page }, info) => {
    await guard(page);
    await open(page);
    await page.getByTestId("home-search").fill("zzqx nothing");
    await expect(page.getByText(/No car matches/i)).toBeVisible({ timeout: 15_000 });
    await expectGoodLook(page, info, "home-no-match");
    await shot(page, info, "41-no-match");
    await page.getByRole("button", { name: "Clear search" }).first().click();
    await expect(page.getByTestId("home-search")).toHaveValue("");
  });

  test("Import and tools + Car pictures: desktop buttons, phone ⋯ sheet", async ({ page }, info) => {
    await guard(page);
    await open(page);
    if (isPhone(page)) {
      await expect(page.getByTestId("home-add-car-phone")).toBeVisible();
      await page.getByTestId("vehicles-more").getByRole("button").click();
      const s = page.getByTestId("home-menu");
      await expect(s.getByTestId("home-menu-import")).toBeVisible();
      await expect(s.getByTestId("home-menu-pictures")).toBeVisible();
      await expectGoodLook(page, info, "home-menu");
      await page.keyboard.press("Escape");
      await expect(s).toBeHidden();
    } else {
      await expect(page.getByTestId("home-import-tools")).toBeVisible();
      await expect(page.getByTestId("home-add-car")).toBeVisible();
    }
  });

  test("catalogue fails to load: Couldn't load + Try again", async ({ page }, info) => {
    await guard(page, { catalog: true });
    await page.goto("/?page=motor-vehicles");
    await expect(page.getByRole("button", { name: "Try again" }).first()).toBeVisible({ timeout: 30_000 });
    await expectGoodLook(page, info, "couldnt-load");
    await shot(page, info, "40-couldnt-load");
  });

  test("dashboard fails: the list still works and the card offers Try again", async ({ page }, info) => {
    await guard(page, { dashboard: true });
    await open(page);
    await expect(page.getByRole("button", { name: "Try again" }).first()).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("home-search").fill("roomy");
    await expect(page.getByTestId("home-result-row").first()).toBeVisible({ timeout: 15_000 });
    await expectGoodLook(page, info, "home-dashboard-error");
  });
});

test.describe("Maker and model", () => {
  test("Toyota maker page lists its models; search with no match", async ({ page }, info) => {
    await guard(page);
    await open(page, "&v=maker&make=Toyota");
    await expect(page.getByTestId("maker-screen")).toBeVisible();
    await expect(vis(page, "maker-model-card")).toBeVisible();
    await expectGoodLook(page, info, "maker");
    await shot(page, info, "03-maker");
    await page.getByTestId("maker-search").fill("zzqx");
    await expect(page.locator("[data-testid=maker-model-card]:visible")).toHaveCount(0);
    await expectGoodLook(page, info, "maker-no-match");
  });

  test("Edit maker opens and Escape closes it, nothing saved", async ({ page }, info) => {
    const writes = await guard(page);
    await open(page, "&v=maker&make=Toyota");
    if (isPhone(page)) {
      await page.getByTestId("vehicles-more").getByRole("button").click();
      await page.getByTestId("maker-menu-edit").click();
    } else {
      await page.getByTestId("maker-edit").click();
    }
    const d = page.getByTestId("edit-maker-dialog");
    await expect(d).toBeVisible();
    await expect(page.getByTestId("edit-maker-name")).toBeVisible();
    await expectGoodLook(page, info, "edit-maker");
    await shot(page, info, "04-edit-maker");
    await page.keyboard.press("Escape");
    await expect(d).toBeHidden();
    expect(writes).toEqual([]);
  });

  test("Toyota Roomy model page: version cards with real spec counts", async ({ page }, info) => {
    await guard(page);
    await open(page, "&v=model&make=Toyota&model=Roomy");
    await expect(page.getByTestId("model-screen")).toBeVisible();
    await expect(page.getByTestId("model-version-card")).toHaveCount(6, { timeout: 20_000 });
    await expect(page.getByText(/\b4 specs\b/)).toHaveCount(0);
    await expectGoodLook(page, info, "model");
    await shot(page, info, "05-model");
  });

  test("filters: phone sheet / desktop pills; Clear brings all back", async ({ page }, info) => {
    await guard(page);
    await open(page, "&v=model&make=Toyota&model=Roomy");
    if (isPhone(page)) {
      await page.getByRole("button", { name: /^Filter/ }).click();
      const s = page.getByTestId("model-filter-sheet");
      await expect(s).toBeVisible();
      await expectGoodLook(page, info, "model-filter-sheet");
      await shot(page, info, "06-filter-sheet");
      await page.getByTestId("model-filter-clear").click();
      await page.keyboard.press("Escape");
      await expect(s).toBeHidden();
    } else {
      await expect(page.getByTestId("model-pills")).toBeVisible();
    }
    await expect(page.getByTestId("model-version-card")).toHaveCount(6);
  });

  test("quick look opens as a sheet, Escape closes, Open car page goes to the car", async ({ page }, info) => {
    await guard(page);
    await open(page, "&v=model&make=Toyota&model=Roomy");
    await page.getByTestId("model-version-card").first().getByRole("button", { name: /quick look/i }).click();
    const s = page.getByTestId("quick-look-sheet");
    await expect(s).toBeVisible();
    await expect(s.getByText(/SYS_ID|MASTER DATA/)).toHaveCount(0);
    await expectGoodLook(page, info, "quick-look");
    await shot(page, info, "07-quick-look");
    await page.keyboard.press("Escape");
    await expect(s).toBeHidden();
    await page.getByTestId("model-version-card").first().getByRole("button", { name: /quick look/i }).click();
    await page.getByTestId("quick-look-open-car").click();
    await expect(page.getByTestId("car-hero")).toBeVisible({ timeout: 20_000 });
  });
});

const TABS = ["overview", "specs", "schedule", "parts", "coverage", "sisters", "history"] as const;

test.describe("Car page", () => {
  test("every tab opens with no error and the address keeps the tab", async ({ page }, info) => {
    await guard(page);
    await roomyCarId(page);
    for (const t of TABS) {
      await page.getByTestId(`car-tab-${t}`).click();
      await expect(page.getByTestId(`car-panel-${t}`)).toBeVisible();
      if (t !== "overview") await expect(page).toHaveURL(new RegExp(`tab=${t}`));
      await expect(page.getByTestId("vehicles-loading")).toBeHidden({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await expect(page.getByTestId(`car-panel-${t}`).getByRole("button", { name: "Try again" })).toHaveCount(0);
      await expectGoodLook(page, info, `car-${t}`);
      await shot(page, info, `car-${t}`);
    }
  });

  test("reload keeps the car and tab; browser back goes to the model page", async ({ page }) => {
    await guard(page);
    const id = await roomyCarId(page);
    await page.getByTestId("car-tab-parts").click();
    await page.reload();
    await expect(page.getByTestId("car-hero")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("car-panel-parts")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("car")).toBe(id);
    await page.goBack();
    await page.goBack();
    await expect(page.getByTestId("model-screen")).toBeVisible({ timeout: 20_000 });
  });

  test("a stray car= from another page (Find parts) opens Vehicles home, not a car", async ({ page }) => {
    await guard(page);
    const id = await roomyCarId(page);
    await open(page, `&car=${id}&make=Toyota&model=Roomy`);
    await expect(page.getByTestId("home-screen")).toBeVisible();
    await expect(page.getByTestId("car-hero")).toHaveCount(0);
  });

  test("a car that isn't there says so, with a way back", async ({ page }, info) => {
    await guard(page);
    await open(page, "&v=car&car=00000000-0000-4000-8000-000000000000");
    await expect(page.getByText("We couldn't find that car.")).toBeVisible();
    await expectGoodLook(page, info, "car-not-found");
    await page.getByRole("button", { name: /Back to Vehicles/ }).last().click();
    await expect(page.getByTestId("home-screen")).toBeVisible({ timeout: 20_000 });
  });

  test("⋯ menu: Retire asks first; Keep it closes, nothing saved", async ({ page }, info) => {
    const writes = await guard(page);
    await roomyCarId(page);
    await page.getByTestId(isPhone(page) ? "car-more" : "car-more-desktop").getByRole("button").first().click();
    const s = page.getByTestId("car-menu-sheet");
    await expect(s).toBeVisible();
    await expectGoodLook(page, info, "car-menu");
    await page.getByTestId("menu-retire").click();
    const d = visibleDialog(page);
    await expect(d).toContainText(/Retire/);
    await expectGoodLook(page, info, "retire");
    await shot(page, info, "28-retire");
    await d.getByRole("button", { name: "Keep it" }).click();
    await expect(page.getByTestId("car-hero")).toBeVisible();
    expect(writes).toEqual([]);
  });

  test("Retire that fails stays open and says why", async ({ page }) => {
    const writes = await guard(page);
    await roomyCarId(page);
    await page.getByTestId(isPhone(page) ? "car-more" : "car-more-desktop").getByRole("button").first().click();
    await page.getByTestId("menu-retire").click();
    const d = visibleDialog(page);
    await d.getByRole("button", { name: /^Retire/ }).last().click();
    await expect(page.getByText(/Couldn't retire|nothing was changed|Stopped by the check/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(d).toBeVisible();
    expect(writes.some((w) => w.startsWith("DELETE"))).toBe(true);
  });

  test("Parts: Open on an area goes to Find parts on that car and area", async ({ page }) => {
    await guard(page);
    // The fake Roomy has no parts sorted into areas: add one area to the read answers (nothing is saved).
    await page.route(/\/parts\/browse(\?|$)/, (route) =>
      route.fulfill({ json: { systems: [{ id: "sys-brakes-check", name: "Brakes", plainName: "Brakes", components: [] }], common: [] } }));
    await page.route(/\/variants\/[^/]+\/checklist/, async (route) => {
      const res = await route.fetch();
      const body = await res.json().catch(() => ({}));
      await route.fulfill({ response: res, json: { ...body, otherParts: [{ category: "Brakes", parts: [{ name: "Front brake pads", partNumber: "TC-1" }] }] } });
    });
    const id = await roomyCarId(page);
    await page.getByTestId("car-tab-parts").click();
    const open = page.getByTestId("parts-area-open").first();
    await expect(open).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await open.click();
    await expect(page).toHaveURL(/page=parts-catalog/);
    const u = new URL(page.url()).searchParams;
    expect(u.get("car")).toBe(id);
    expect(u.get("area")).toBe("sys-brakes-check");
  });

  test("Add spec opens empty (no sample values) and Cancel closes", async ({ page }, info) => {
    await guard(page);
    await roomyCarId(page);
    await page.getByTestId("car-tab-specs").click();
    await page.getByTestId("specs-add-spec").click();
    const d = visibleDialog(page);
    await expect(d).toContainText("Add a spec");
    await expect(d.getByText(/example\.com|2500H-A|0W-20/)).toHaveCount(0);
    await expectGoodLook(page, info, "add-spec");
    await shot(page, info, "22-add-spec");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toBeHidden();
  });

  test("Edit on a spec row opens that spec (not a blank Add)", async ({ page }) => {
    test.skip(isPhone(page), "phone cards: same handler, covered on desktop");
    await guard(page);
    await roomyCarId(page);
    await page.getByTestId("car-tab-specs").click();
    await page.getByTestId("spec-edit").first().click();
    await expect(visibleDialog(page)).toContainText("Edit a spec");
  });

  test("phone: Specs and Coverage put Fill this car in the bottom bar", async ({ page }) => {
    test.skip(!isPhone(page), "phone only");
    await guard(page);
    await roomyCarId(page);
    await page.getByTestId("car-tab-specs").click();
    await expect(page.getByTestId("specs-fill-this-car-phone")).toBeVisible();
    await page.getByTestId("car-tab-coverage").click();
    await expect(page.getByTestId("fill-this-car-phone")).toBeVisible({ timeout: 20_000 });
  });

  test("Edit details opens with the car's values; Escape closes, nothing saved", async ({ page }, info) => {
    const writes = await guard(page);
    await roomyCarId(page);
    if (isPhone(page)) {
      await page.getByTestId("car-more").getByRole("button").first().click();
      await page.getByTestId("menu-edit-details").click();
    } else {
      await page.getByTestId("car-edit-details").click();
    }
    await expect(page.getByText("The car").first()).toBeVisible({ timeout: 15_000 });
    await expectGoodLook(page, info, "edit-details");
    await shot(page, info, "23-edit-details");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("car-hero")).toBeVisible();
    expect(writes).toEqual([]);
  });

  test("dark mode: car overview", async ({ page }, info) => {
    await guard(page);
    await page.addInitScript(() => {
      try { localStorage.setItem("theme", "dark"); } catch { /* ignore */ }
    });
    await roomyCarId(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(400);
    await expectGoodLook(page, info, "dark-overview");
    await shot(page, info, "42-dark");
  });
});

test.describe("Add a car", () => {
  test("starts empty; years check; reaches Check; a failed save shows why and keeps the form", async ({ page }, info) => {
    const writes = await guard(page);
    await open(page, "&v=add");
    await expect(page.getByTestId("add-step-maker")).toBeVisible();
    await expectGoodLook(page, info, "add-maker");
    await shot(page, info, "07-add-maker");
    await page.getByTestId("add-maker-tile").filter({ hasText: "Toyota" }).first().click();
    await expect(page.getByTestId("add-step-model")).toBeVisible();
    await page.getByTestId("add-model-input").fill("Checkcar");
    await vis(page, "add-next").click();
    await expect(page.getByTestId("add-step-years")).toBeVisible();
    await expect(page.getByTestId("add-year-from")).toHaveValue("");
    await page.getByTestId("add-year-from").fill("2018");
    await page.getByTestId("add-year-to").fill("2015");
    await expect(vis(page, "add-next")).toBeDisabled();
    await expectGoodLook(page, info, "add-years-wrong");
    await page.getByTestId("add-year-to").fill("2021");
    await vis(page, "add-next").click();
    await expect(page.getByTestId("add-step-different")).toBeVisible();
    await page.getByTestId("add-drive-2wd").click();
    await page.getByTestId("add-update-after").click();
    await vis(page, "add-next").click();
    await expect(page.getByTestId("add-step-codes")).toBeVisible();
    await vis(page, "add-skip").click();
    await expect(page.getByTestId("add-step-check")).toBeVisible();
    await expectGoodLook(page, info, "add-check");
    await shot(page, info, "12-add-check");
    await vis(page, "add-submit").click();
    await expect(page.getByText(/Couldn't add the car/).locator("visible=true").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("add-step-check")).toBeVisible();
    expect(writes.length).toBeGreaterThan(0);
  });

  test("Another maker lets a new maker name be typed", async ({ page }) => {
    await guard(page);
    await open(page, "&v=add");
    await vis(page, "add-another-maker").click();
    await page.getByTestId("add-other-maker-input").fill("Proton");
    await expect(vis(page, "add-next")).toBeEnabled();
  });
});

test.describe("Powertrain to check", () => {
  test("opens with rows or the all-done state, no error", async ({ page }, info) => {
    await guard(page);
    await open(page, "&v=powertrain");
    await expect(page.getByTestId("pt-list").or(page.getByTestId("pt-empty"))).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/RAW DATA|Data disagrees/)).toHaveCount(0);
    await expectGoodLook(page, info, "powertrain");
    await shot(page, info, "13-powertrain");
  });
});

test.describe("Car pictures", () => {
  test("opens with the count cards and no service-key words", async ({ page }, info) => {
    await guard(page);
    await page.goto("/?page=vehicle-pictures");
    await expect(page.getByRole("heading", { name: "Car pictures" }).first()).toBeAttached({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await expect(page.getByText(/GEMINI_API_KEY/)).toHaveCount(0);
    await expectGoodLook(page, info, "pictures");
    await shot(page, info, "35-pictures");
  });
});

async function openTools(page: Page) {
  await open(page);
  if (isPhone(page)) {
    await page.getByTestId("vehicles-more").getByRole("button").click();
    await page.getByTestId("home-menu-import").click();
  } else {
    await page.getByTestId("home-import-tools").click();
  }
  await expect(page.getByTestId("import-and-tools")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("tools-loading")).toBeHidden({ timeout: 30_000 });
}

test.describe("Import and tools", () => {
  test("lists every car version with no error; back goes to Vehicles", async ({ page }, info) => {
    await guard(page);
    await openTools(page);
    await expect(page.getByTestId("tools-count")).toHaveText(new RegExp(`^${sql("select count(*) from public.vehicle_catalog where merged_into_id is null")} car versions`));
    await expect(page.locator('[data-testid="tools-row"]:visible, [data-testid="tools-card"]:visible').first()).toBeVisible();
    await expect(page.getByTestId("tools-list-warning")).toHaveCount(0);
    await expectGoodLook(page, info, "tools");
    await shot(page, info, "29-tools");
  });

  test("search with no match shows No match + Clear search", async ({ page }, info) => {
    await guard(page);
    await openTools(page);
    await page.getByTestId("tools-search").fill("zzqx nothing");
    await expect(page.getByText(/No car matches/i).first()).toBeVisible();
    await expectGoodLook(page, info, "tools-no-match");
    await page.getByRole("button", { name: "Clear search" }).first().click();
    await expect(page.getByTestId("tools-search")).toHaveValue("");
  });

  test("Delete asks first; Keep it closes, nothing deleted", async ({ page }, info) => {
    const writes = await guard(page);
    await openTools(page);
    if (isPhone(page)) {
      await page.getByTestId("tools-card").first().getByRole("button", { name: /^More for/ }).click();
      await page.getByTestId("tools-menu-delete").click();
    } else {
      await page.getByTestId("tools-row").first().getByRole("button", { name: "Delete" }).click();
    }
    await expect(page.getByTestId("delete-car")).toBeVisible();
    await expect(page.getByTestId("linked-card")).toBeVisible({ timeout: 15_000 });
    await expectGoodLook(page, info, "delete-car");
    await shot(page, info, "33-delete");
    await page.getByTestId("delete-keep").click();
    await expect(page.getByTestId("delete-car")).toBeHidden();
    expect(writes).toEqual([]);
  });

  test("Import CSV: picking a file shows the check step; Cancel closes, nothing imported", async ({ page }, info) => {
    const writes = await guard(page);
    await openTools(page);
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "cars.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("make,model,production_start_year,production_end_year\nCheckmaker,Checkcar,2018,2020\n"),
    });
    await expect(page.getByTestId("import-dialog")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("import-check").or(page.getByTestId("import-run")).first()).toBeVisible({ timeout: 20_000 });
    await expectGoodLook(page, info, "import-check");
    await shot(page, info, "30-import-check");
    await page.getByTestId("import-cancel").click();
    await expect(page.getByTestId("import-dialog")).toBeHidden();
    expect(writes.filter((w) => !w.includes("dry"))).toEqual([]);
  });
});

test.describe("Car pictures (open)", () => {
  test("a picture opens in its side sheet; Escape closes it", async ({ page }, info) => {
    await guard(page);
    await page.goto("/?page=vehicle-pictures");
    const card = page.locator('[data-testid="pictures-card"]:visible').first();
    const any = await card.waitFor({ timeout: 20_000 }).then(() => true, () => false);
    test.skip(!any, "the test copy has no car pictures yet");
    if (isPhone(page)) await card.click();
    else await card.getByRole("button", { name: "Open" }).first().click();
    const sheet = page.getByTestId("pictures-sheet");
    await expect(sheet).toBeVisible();
    await expectGoodLook(page, info, "picture-sheet");
    await shot(page, info, "36-picture-sheet");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });
});

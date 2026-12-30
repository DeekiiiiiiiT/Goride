import { readFileSync } from "node:fs";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
import { setDark, sql } from "./placesChecks";
import { BODY, FAMILY, SHARED, SOURCE, clearPlatforms, groupsNow, seedPlatforms } from "./platformsFixture";

/** Every path on the Platforms page: plan §5, §9 and §10. Made-up cars on the test copy (e2e/platformsFixture.ts). */
const LIST = "**/admin/auto-match/platforms";
const [NOAH, WAGON, FLAIR, THOR, JUSTY] = [BODY["Toyota ZRR80G"], BODY["Suzuki MH34S"], BODY["Mazda MJ34S"], BODY["Daihatsu M900S"], BODY["Subaru M900F"]];
const familyOf = (id: string) => sql(`select coalesce(parent_id::text,'') from public.vehicle_platform where id='${id}'`);

async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.goto(`/?page=platforms${query}`);
  await expect(page.getByTestId("platforms-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("platforms-loading")).toHaveCount(0, { timeout: 30_000 });
}
async function look(page: Page, info: TestInfo, name: string) {
  await page.waitForTimeout(process.env.PICTURES && name.startsWith("home") ? 4000 : 500);
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/${info.project.name}-${name}.png` });
  await expectGoodLook(page, info, name);
}
const b = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).and(page.locator(":visible"));
const dialog = (page: Page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();
const cards = (page: Page) => page.getByTestId("platforms-card");
const search = async (page: Page, text: string) => {
  if (isPhone(page) && !(await page.getByTestId("platforms-search").and(page.locator(":visible")).count())) await b(page, "Search").click();
  await page.getByTestId("platforms-search").and(page.locator(":visible")).fill(text);
};
const list = (page: Page, name: "With sisters" | "No sisters yet") => page.getByRole("group", { name: "Which cars" }).getByRole("button", { name: new RegExp(`^${name}`) });
const menu = async (page: Page, label: string, item: string) => { await b(page, label).click(); await page.getByRole("menuitem", { name: item }).click(); };
const back = (page: Page) => b(page, /^Back( to Platforms)?$/).first();

// Looking-only scenarios can run side by side; the ones that save, or sign someone else in, run one at a time:
//   PLATFORMS_LOADED=1 ... --grep-invert "@saves" --workers=3     then     ... --grep "@saves" --workers=1
const loaded = Boolean(process.env.PLATFORMS_LOADED);
test.beforeAll(() => { if (!loaded) seedPlatforms(); });
test.afterAll(() => { if (!loaded) clearPlatforms(); });

for (const dark of [false, true]) {
  const mode = dark ? "dark" : "light";
  test(`1${mode === "dark" ? "b" : "a"}. every screen looks right (${mode})`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await open(page, "", dark);
    await expect(cards(page).first()).toBeVisible();
    await look(page, info, `home-${mode}`);
    await b(page, isPhone(page) ? /^Makers:/ : /All makers/).click();
    await look(page, info, `makers-${mode}`);
    await open(page, "&list=alone", dark);
    await look(page, info, `alone-${mode}`);
    await b(page, isPhone(page) ? "Choose cars" : "Select").click();
    await page.getByTestId("platforms-row").nth(0).click();
    await page.getByTestId("platforms-row").nth(2).click();
    await look(page, info, `choosing-${mode}`);
    await open(page, `&platform=${FAMILY[0]}`, dark);
    await expect(page.getByTestId("platforms-body")).toHaveCount(3);
    await look(page, info, `family-${mode}`);
    await b(page, "More for Subaru M900F").click();
    await look(page, info, `family-menu-${mode}`);
    await page.getByRole("menuitem", { name: "Take out of this family" }).click();
    await look(page, info, `take-out-${mode}`);
    await open(page, `&platform=${NOAH}&tab=shared`, dark);
    await expect(page.getByTestId("platforms-shared-card")).toHaveCount(3);
    await look(page, info, `shared-${mode}`);
    await open(page, `&platform=${FAMILY[0]}&tab=shared`, dark);
    await look(page, info, `shared-empty-${mode}`);
    await open(page, "&do=family", dark);
    await look(page, info, `pick-${mode}`);
    await open(page, `&platform=${NOAH}&tab=shared&do=share`, dark);
    await look(page, info, `share-${mode}`);
  });
}

test("2. the home shows what the database has, and nothing made up", async ({ page }) => {
  await open(page);
  const [sisters, alone] = groupsNow();
  await expect(list(page, "With sisters")).toContainText(String(sisters));
  await expect(list(page, "No sisters yet")).toContainText(String(alone));
  await expect(cards(page)).toHaveCount(sisters);
  await expect(cards(page).first()).toContainText("Roomy / Tank / Thor / Justy");
  await expect(cards(page).first()).toContainText("7 cars");
  await expect(cards(page).first()).toContainText("161 parts");
  await expect(page.locator("main")).not.toContainText(/Index|Schema|latency|Inheritance|Matrix|Inline-3/i);
});

test("3. search by model, maker and frame code, in both lists", async ({ page }) => {
  await open(page);
  await search(page, "noah");
  await expect(cards(page)).toHaveCount(2);
  await search(page, "zrr80g");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("Esquire, Noah, Voxy");
  await search(page, "NISSAN");
  await expect(cards(page).filter({ hasText: "Dualis, Qashqai" })).toBeVisible();
  await search(page, "wagon r");
  await expect(cards(page)).toHaveCount(0);
  await b(page, "1 in No sisters yet").click();
  await expect(page.getByTestId("platforms-row")).toHaveCount(1);
  await expect(page.getByTestId("platforms-row")).toContainText("Suzuki Wagon R");
  await page.reload();
  await expect(page.getByTestId("platforms-row")).toHaveCount(1); // the link keeps the search
  await search(page, "zzzz");
  await expect(page.getByText('Nothing matches "zzzz"')).toBeVisible();
  await page.getByTestId("pdb-no-match").getByRole("button", { name: "Clear" }).click();
  await expect(page.getByTestId("platforms-row").first()).toBeVisible();
});

test("4. makers: pick, count, show, clear", async ({ page }) => {
  await open(page);
  await b(page, isPhone(page) ? /^Makers:/ : /All makers/).click();
  await dialog(page).getByRole("checkbox", { name: /Abarth/ }).click();
  await dialog(page).getByRole("checkbox", { name: /Nissan/ }).click();
  await dialog(page).getByRole("button", { name: "Show 3" }).click();
  await expect(cards(page)).toHaveCount(3);
  await b(page, "Clear Nissan").click();
  await expect(cards(page)).toHaveCount(2);
  await b(page, isPhone(page) ? /^Makers:/ : /^Abarth/).click();
  await dialog(page).getByLabel("Search makers").fill("qq");
  await expect(dialog(page)).toContainText('No maker called "qq"');
  await dialog(page).getByRole("button", { name: "Clear" }).click();
  await dialog(page).getByRole("button", { name: /^Show / }).click();
  await expect(cards(page)).toHaveCount(groupsNow()[0]);
});

test("5. Back returns to the same list, search and place; more loads on the way down", async ({ page }) => {
  await open(page, "&list=alone");
  await expect(page.getByTestId("platforms-row")).toHaveCount(60);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByTestId("platforms-row").nth(100)).toBeAttached();
  const row = page.getByTestId("platforms-row").nth(90);
  await row.scrollIntoViewIfNeeded();
  const name = await row.locator(".pdb-head").innerText();
  await page.waitForTimeout(400);
  await row.hover();
  const top = async (at: typeof row) => Math.round((await at.boundingBox())!.y);
  const before = await top(row);
  await row.click();
  await expect(page.getByTestId("platforms-hero")).toBeVisible();
  await back(page).click();
  await expect(page.getByTestId("platforms-row").filter({ hasText: name })).toBeInViewport();
  await page.waitForTimeout(400);
  expect(Math.abs((await top(page.getByTestId("platforms-row").filter({ hasText: name }))) - before)).toBeLessThan(60);
  await expect(page).toHaveURL(/list=alone/);
});

test("6. an old link to one body opens its whole family; a car opens in the catalog", async ({ page }) => {
  await open(page, `&platform=${BODY["Toyota M900A"]}`);
  const hero = page.getByTestId("platforms-hero");
  for (const model of ["Roomy", "Tank", "Thor", "Justy"]) await expect(hero).toContainText(model);
  await expect(hero).toContainText("7 cars");
  await expect(hero).toContainText("161 parts");
  await page.getByTestId("platforms-body").filter({ hasText: "M900S" }).getByTestId("platforms-car").first().click();
  await expect(page).toHaveURL(/page=motor-vehicles.*car=b1a7f0/);
  await expect(page.locator("main")).toContainText("Thor");
  await page.goBack();
  await expect(hero).toBeVisible();
});

test("7. make a family from Select: a source is a must, both cars land on one page", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  const [sisters, alone] = groupsNow();
  await open(page, "&list=alone&q=34s");
  await b(page, isPhone(page) ? "Choose cars" : "Select").click();
  await expect(b(page, "Pick 2 cars").first()).toBeDisabled();
  await page.getByTestId("platforms-row").filter({ hasText: "Wagon R" }).click();
  await expect(b(page, "Pick one more").first()).toBeDisabled();
  await page.getByTestId("platforms-row").filter({ hasText: "Flair" }).click();
  await b(page, "Make a family (2)").first().click();
  await expect(dialog(page).getByLabel("Name")).toHaveValue("Wagon R / Flair");
  await expect(dialog(page).getByLabel("Source link", { exact: true })).toHaveValue("");
  const next = () => dialog(page).getByRole("button", { name: isPhone(page) ? "Next" : "Save family" }).click();
  await next();
  await expect(dialog(page)).toContainText("Paste a web link");
  await dialog(page).getByLabel("Source link", { exact: true }).fill("a friend told me");
  await next();
  await expect(dialog(page)).toContainText("Paste a web link");
  await dialog(page).getByLabel("Source link", { exact: true }).fill("https://www.mazda.com/flair");
  await next();
  if (isPhone(page)) { await expect(dialog(page)).toContainText("Check the family"); await dialog(page).getByRole("button", { name: "Save family" }).click(); }
  await expect(page.getByTestId("platforms-body")).toHaveCount(2);
  await expect(page.getByTestId("platforms-hero")).toContainText("Wagon R / Flair");
  expect(groupsNow()).toEqual([sisters + 1, alone - 2]);
  expect(familyOf(WAGON)).toBe(familyOf(FLAIR));
  await back(page).click();
  await expect(list(page, "With sisters")).toContainText(String(sisters + 1));
});

test("8. add a car from another family: it says who loses it, and moves it", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  await open(page, `&platform=${FAMILY[1]}`);
  await b(page, "Add cars").click();
  await dialog(page).getByTestId("platforms-pick-search").fill("justy");
  await expect(dialog(page).getByTestId("platforms-pick")).toHaveCount(1); // its own Justy is not offered again
  await expect(dialog(page).getByTestId("platforms-pick")).toContainText("In another family");
  await dialog(page).getByTestId("platforms-pick").click();
  await dialog(page).getByRole("button", { name: "Next" }).click();
  await expect(dialog(page).getByLabel("Source link", { exact: true })).toHaveValue(SOURCE);
  if (isPhone(page)) await dialog(page).getByRole("button", { name: "Next" }).click();
  await expect(dialog(page)).toContainText("Subaru Justy leaves Roomy / Tank / Thor / Justy · 2WD.");
  await dialog(page).getByRole("button", { name: "Move and save" }).click();
  await expect(page.getByTestId("platforms-body")).toHaveCount(4);
  expect(familyOf(JUSTY)).toBe(FAMILY[1]);
});

test("21. after Add cars is saved, one Back shows the list", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  await open(page);
  await cards(page).filter({ hasText: "4WD" }).click();
  await b(page, "Add cars").click();
  await dialog(page).getByTestId("platforms-pick-search").fill("wagon r");
  await dialog(page).getByTestId("platforms-pick").first().click();
  await dialog(page).getByRole("button", { name: "Next" }).click();
  if (isPhone(page)) await dialog(page).getByRole("button", { name: "Next" }).click();
  await dialog(page).getByRole("button", { name: "Save family" }).click();
  await expect(page.getByTestId("platforms-body").filter({ hasText: "MH34S" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await back(page).click();
  await expect(cards(page).first()).toBeVisible();
});

test("22. a form that needs the list says so when the list didn't load, and works on Try again", async ({ page }) => {
  await page.route(LIST, (r) => r.fulfill({ status: 500, json: { error: "Broken" } }));
  await open(page, `&platform=${FAMILY[0]}`);
  await b(page, "Add cars").click();
  await expect(dialog(page).getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 });
  await page.unroute(LIST);
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await expect(dialog(page).getByTestId("platforms-picked")).toContainText("Roomy");
});

test("23. choosing cars and searching for one that is in the other list never shows an empty page", async ({ page }) => {
  await open(page, "&list=alone");
  await b(page, isPhone(page) ? "Choose cars" : "Select").click();
  await search(page, "esquire");
  await expect(page.getByText('Nothing matches "esquire"')).toBeVisible();
});

test("24. the keyboard: ⋯ opens on its first item, arrows move, Esc and closing give the button back", async ({ page }) => {
  await open(page, `&platform=${NOAH}&tab=shared`);
  const more = b(page, "More for Brake pads");
  await more.press("Enter");
  await expect(page.getByRole("menuitem", { name: (page.viewportSize()?.width ?? 0) < 1024 ? "See the source" : "Change" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem", { name: "Remove" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toContainText("Remove Brake pads?");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

test("9. take out: keep, take out, and the second-last one ends the family", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  await open(page, `&platform=${FAMILY[0]}`);
  const takeOut = async (label: string) => menu(page, `More for ${label}`, "Take out of this family");
  await takeOut("Subaru M900F");
  await expect(dialog(page)).toContainText("Take Subaru Justy out?");
  await dialog(page).getByRole("button", { name: "Keep it" }).click();
  expect(familyOf(JUSTY)).toBe(FAMILY[0]);
  await takeOut("Subaru M900F");
  await expect(dialog(page)).not.toContainText("This family ends");
  await dialog(page).getByRole("button", { name: "Take out" }).click();
  await expect(page.getByTestId("platforms-body")).toHaveCount(2);
  expect(familyOf(JUSTY)).toBe("");
  await takeOut("Daihatsu M900S");
  await expect(dialog(page)).toContainText("This family ends, because one car is left.");
  await dialog(page).getByRole("button", { name: "Take out" }).click();
  await expect(cards(page).first()).toBeVisible();
  expect(sql(`select count(*) from public.vehicle_platform where id='${FAMILY[0]}'`)).toBe("0");
  expect(familyOf(THOR)).toBe("");
});

test("10. a family that is still used cannot end, and says why", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  sql(`update public.vehicle_platform set parent_id=null where id='${JUSTY}'`);
  sql(`insert into public.maintenance_manual (title,make,model,model_codes,market,year_from,year_to,status,platform_id,doc_type,file_sha256,file_key,page_count,page_from,page_to) values ('Made up','Toyota','Roomy','{M900A}','JP',2016,2020,'checked','${FAMILY[0]}','owners_manual',encode(sha256('platforms'),'hex'),'test/platforms-1',10,1,10)`);
  await open(page, `&platform=${FAMILY[0]}`);
  await menu(page, "More for Daihatsu M900S", "Take out of this family");
  await expect(dialog(page)).toContainText(/is still used by 1 manual/);
  await expect(dialog(page).getByRole("button", { name: "Take out" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Close" }).click();
  expect(familyOf(THOR)).toBe(FAMILY[0]);
});

test("11. rename, see changes, the source, and the download", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  await open(page, `&platform=${FAMILY[0]}`);
  if (isPhone(page)) {
    await b(page, "More").click();
    await expect(page.getByRole("menuitem", { name: "See the source" })).toHaveAttribute("href", SOURCE);
    await page.keyboard.press("Escape");
  } else await expect(page.getByRole("link", { name: "See the source" })).toHaveAttribute("href", SOURCE);
  await menu(page, "More", "Rename");
  await dialog(page).getByLabel("Name").fill(" ");
  await dialog(page).getByRole("button", { name: "Save name" }).click();
  await expect(dialog(page)).toContainText("Give it a name.");
  await dialog(page).getByLabel("Name").fill("Roomy sisters");
  await dialog(page).getByRole("button", { name: "Save name" }).click();
  await expect(page.getByTestId("platforms-hero")).toContainText("Roomy sisters");
  await open(page, `&platform=${NOAH}&tab=shared`);
  const [file] = await Promise.all([page.waitForEvent("download"), menu(page, "More", "Download shared parts")]);
  const csv = readFileSync((await file.path())!, "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(4);
  expect(csv).toContain("Brake pads");
  await menu(page, "More", "See changes");
  await expect(page).toHaveURL(/page=activity-log.*platform_revision/);
});

test("12. shared parts: what is saved, and what each one needs", async ({ page }) => {
  await open(page, `&platform=${NOAH}&tab=shared`);
  const all = page.getByTestId("platforms-shared-card");
  await expect(all).toHaveCount(3);
  await expect(all.filter({ hasText: "Brake pads" })).toContainText(/Here 2016–2021[\s\S]*There all years[\s\S]*Confirmed/);
  await expect(all.filter({ hasText: "Brake caliper" })).toContainText(/The whole system[\s\S]*Needs checking[\s\S]*Same bracket and bolts/);
  await expect(all.filter({ hasText: "Cabin filter" })).toContainText("Needs a source");
  await page.getByRole("group", { name: "What to see" }).getByRole("button", { name: /Sister cars/ }).click();
  await expect(page.getByTestId("platforms-body")).toHaveCount(1);
});

test("13. add a shared part: opens empty, checks as you go, refuses a double, saves", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  await open(page, `&platform=${NOAH}&tab=shared`);
  await b(page, "Add a shared part").click();
  const d = dialog(page);
  await expect(d.getByLabel("Part", { exact: true })).toHaveValue("");
  await d.getByRole("button", { name: isPhone(page) ? "Next" : "Save shared part" }).click();
  await expect(d).toContainText("Choose the other car.");
  await expect(d).toContainText("Choose a part from the list.");
  await d.getByRole("button", { name: "Choose the other car" }).click();
  await dialog(page).getByTestId("platforms-pick-search").fill("ZWR90W");
  await expect(dialog(page).getByTestId("platforms-pick")).toHaveCount(1);
  await dialog(page).getByTestId("platforms-pick").click();
  await d.getByLabel("Part", { exact: true }).fill("brake pa");
  await d.getByTestId("platforms-part-list").getByRole("button", { name: /^Brake pads/ }).first().click();
  await expect(d.getByRole("group", { name: "Side" })).toHaveCount(0); // a side needs front or rear first
  await d.getByRole("button", { name: "Front", exact: true }).click();
  await expect(d).toContainText("This shared part is already saved.");
  await d.getByRole("button", { name: "Rear", exact: true }).click();
  await expect(d).not.toContainText("already saved");
  await d.getByRole("button", { name: "Both", exact: true }).click();
  if (isPhone(page)) await d.getByRole("button", { name: "Next" }).click();
  await dialog(page).getByLabel("Built here from").fill("2016");
  await dialog(page).getByLabel("Built there to").fill("2010");
  await expect(dialog(page)).toContainText("Here 2016 on, there"); // years that never meet are fine: an older car and its successor
  await dialog(page).getByLabel("Built there to").fill("2020");
  await expect(dialog(page)).toContainText("Here 2016 on, there");
  await dialog(page).getByRole("button", { name: "Save shared part" }).click();
  await expect(dialog(page)).toContainText("Paste a web link");
  await dialog(page).getByLabel("Source link", { exact: true }).fill("https://www.brembo.com/rear");
  await dialog(page).getByRole("button", { name: "Save shared part" }).click();
  await expect(page.getByTestId("platforms-shared-card")).toHaveCount(4);
  expect(sql(`select position||'|'||side||'|'||platform_a_year_from||'|'||platform_b_year_to from public.platform_component_link where evidence_url='https://www.brembo.com/rear'`)).toBe("rear|both|2016|2020");
});

test("14. change and remove a shared part, with no browser pop-up", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  let popups = 0;
  page.on("dialog", (x) => { popups += 1; void x.dismiss(); });
  await open(page, `&platform=${NOAH}&tab=shared`);
  await menu(page, "More for Cabin filter", "Change");
  if (isPhone(page)) await dialog(page).getByRole("button", { name: "Next" }).click();
  await dialog(page).getByLabel("Source link", { exact: true }).fill("https://parts.example.com/cabin");
  await dialog(page).getByLabel("Note (optional)").fill("Same clip");
  await dialog(page).getByRole("button", { name: "Save shared part" }).click();
  const card = page.getByTestId("platforms-shared-card").filter({ hasText: "Cabin filter" });
  await expect(card).toContainText("Confirmed");
  await expect(card).toContainText("Same clip");
  await menu(page, "More for Brake pads", "Remove");
  await dialog(page).getByRole("button", { name: "Keep it" }).click();
  await menu(page, "More for Brake pads", "Remove");
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("platforms-shared-card")).toHaveCount(2);
  expect(sql(`select count(*) from public.platform_component_link where id='${SHARED[0]}'`)).toBe("0");
  expect(popups).toBe(0);
});

test("15. leaving a half-filled form asks first: its ✕, and the browser's Back", async ({ page }) => {
  await open(page);
  await b(page, "Make a family").click();
  await dialog(page).getByRole("button", { name: "Close" }).click(); // nothing typed: closes at once
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await b(page, "Make a family").click();
  await dialog(page).getByTestId("platforms-pick").first().click();
  await dialog(page).getByRole("button", { name: "Close" }).click();
  await expect(dialog(page)).toContainText("Leave without saving?");
  await dialog(page).getByRole("button", { name: "Keep going" }).click();
  await expect(dialog(page).getByTestId("platforms-picked")).toBeVisible();
  await page.goBack();
  await expect(dialog(page)).toContainText("Leave without saving?");
  await dialog(page).getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(cards(page).first()).toBeVisible();
});

test("16. a save that fails keeps everything typed, and works the second time", { tag: "@saves" }, async ({ page }) => {
  seedPlatforms();
  await open(page, `&platform=${NOAH}&tab=shared&do=change&link=${SHARED[0]}`);
  if (isPhone(page)) await dialog(page).getByRole("button", { name: "Next" }).click();
  await dialog(page).getByLabel("Note (optional)").fill("Kept");
  await page.route("**/links/**", (r) => r.abort());
  await dialog(page).getByRole("button", { name: "Save shared part" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("No connection. Nothing was saved.");
  await expect(dialog(page).getByLabel("Note (optional)")).toHaveValue("Kept");
  await page.unroute("**/links/**");
  await dialog(page).getByRole("button", { name: "Save shared part" }).click();
  await expect(page.getByTestId("platforms-shared-card").filter({ hasText: "Kept" })).toBeVisible();
});

test("17. loading, couldn't load, empty and gone", async ({ page }, info) => {
  await page.route(LIST, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ status: 500, json: { error: "Broken" } }); });
  await page.goto("/?page=platforms");
  await expect(page.getByTestId("platforms-loading")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 });
  await look(page, info, "error");
  await page.unroute(LIST);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(cards(page).first()).toBeVisible();
  await page.route(LIST, (r) => r.fulfill({ json: { groups: [] } }));
  await page.reload();
  await expect(page.getByText("No sister cars yet.")).toBeVisible({ timeout: 30_000 });
  await expect(cards(page)).toHaveCount(0);
  await page.unroute(LIST);
  await open(page, "&platform=b1a7f009-0000-4000-8000-000000000001");
  await expect(page.getByText("This one is gone.")).toBeVisible();
  await look(page, info, "gone");
  await page.getByTestId("pdb-empty").getByRole("button", { name: "Back to Platforms" }).click();
  await expect(cards(page).first()).toBeVisible();
});

test("18. staff who aren't the owner can look, not change", { tag: "@saves" }, async ({ browser, baseURL }, info) => {
  const state = `test-results/.dominion-testcopy-analyst-${info.project.name}.json`;
  await signInAs("dominionAnalyst", baseURL!, state);
  const context = await browser.newContext({ storageState: state, viewport: info.project.use.viewport, baseURL });
  const page = await context.newPage();
  await open(page);
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Make a family|Select|Choose cars/ })).toHaveCount(0);
  await open(page, `&platform=${FAMILY[0]}&do=add`);
  await expect(page.getByTestId("platforms-body")).toHaveCount(3);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Add cars|More for/ })).toHaveCount(0);
  await open(page, `&platform=${NOAH}&tab=shared`);
  await expect(page.getByTestId("platforms-shared-card")).toHaveCount(3);
  await expect(page.getByRole("button", { name: /Add a shared part/ })).toHaveCount(0);
  await context.close();
});

test("19. All parts opens this page for a new family", async ({ page }) => {
  await page.goto("/?page=parts-catalog&tab=database&match=sister");
  await b(page, "New family").first().click();
  await expect(page).toHaveURL(/page=platforms&do=family/);
  await expect(dialog(page)).toContainText(/Pick the cars|Which cars are sisters/);
});

test("20. a car with no sister: one panel, and Add cars starts from it", async ({ page }) => {
  await open(page, `&platform=${WAGON}`);
  await expect(page.getByTestId("platforms-hero")).toContainText("No sister cars yet");
  await b(page, "Add cars").click();
  await expect(dialog(page).getByTestId("platforms-picked")).toContainText("Wagon R");
  await expect(dialog(page).getByRole("button", { name: "Pick one more" })).toBeDisabled();
});

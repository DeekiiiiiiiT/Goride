import { readFileSync } from "node:fs";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { ANALYST } from "./dominionLogosSignIn";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { contrast, setDark, sql } from "./placesChecks";
import { TESTCOPY_API, TESTCOPY_LOGINS } from "./testcopySlot";

/** Every path on Dominion → Logos (docs/plans/dominion-logos.md, scenario list). TEST COPY only. */
const LIST = "**/admin/catalog/logos";

/** This screen size's own made-up companies. */
const size = () => test.info().project.name;
const BANK = () => `Zed ${size()} Bank`, GAS = () => `Zed ${size()} Gas`, CAR = () => `Zed${size()} Motors`, SHORT = () => `ZB${size()}`;
const clear = () => sql(`
  delete from public.catalog_maker where make='${CAR()}';
  delete from public.vehicle_catalog where make='${CAR()}';
  delete from places.brand where slug in ('zed-${size()}-bank','zed-${size()}-gas');`);
const logoOf = (name: string) => sql(`select coalesce((select e->>'logo' from jsonb_array_elements(public.company_logo_list()) e where e->>'name'='${name}'),'')`);
const counts = () => JSON.parse(sql("select jsonb_build_object('all',count(*),'done',count(e->>'logo')) from jsonb_array_elements(public.company_logo_list()) e")) as { all: number; done: number };

test.beforeAll(() => {
  clear();
  sql(`insert into places.brand(slug,name,aliases,place_types) values ('zed-${size()}-bank','${BANK()}','{${SHORT()}}','{atm}'),('zed-${size()}-gas','${GAS()}','{}','{gas_station}');
    insert into public.vehicle_catalog(make,model,status,powertrain_status) values ('${CAR()}','One','active','needs_check');`);
});
test.afterAll(clear);

const svg = (body: string, w = 600, h = 200) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
const red = svg('<rect x="40" y="60" width="520" height="80" rx="40" fill="#d2122e"/>');
const blue = svg('<circle cx="300" cy="100" r="80" fill="#1d4ed8"/>');
const white = svg('<rect x="40" y="60" width="520" height="80" fill="#ffffff"/>');
const file = (name: string, buffer: Buffer = red) => ({ name, mimeType: "image/svg+xml", buffer });
/** A small PNG drawn in the browser, so PNG files are tried as well as SVG. */
const png = async (page: Page, side: number) => Buffer.from((await page.evaluate((n) => { const c = document.createElement("canvas"); c.width = c.height = n; const x = c.getContext("2d")!; x.fillStyle = "#0a7d33"; x.fillRect(0, 0, n, n); return c.toDataURL("image/png").split(",")[1]; }, side)), "base64");

async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.goto(`/?page=logos${query}`);
  await expect(page.getByTestId("logos-page")).toBeVisible({ timeout: 30_000 });
}
async function look(page: Page, info: TestInfo, name: string) {
  await page.waitForTimeout(450);
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/${info.project.name}-${name}.png` });
  await expectGoodLook(page, info, name);
  await contrast(page);
}
const b = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).and(page.locator(":visible"));
const dialog = (page: Page) => page.getByRole("dialog").last();
const card = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}, `) });
const row = (page: Page, name: string) => page.getByTestId("logo-file").filter({ hasText: name });
const show = (page: Page, name: string) => page.getByRole("group", { name: "Show" }).getByRole("button", { name: new RegExp(`^${name}`) });
const add = async (page: Page, files: ReturnType<typeof file>[]) => { await b(page, "Add logos").first().click(); await page.getByLabel("Logo files").setInputFiles(files); };
/** One screen's answer, made up: for states the database isn't in. */
const answer = (page: Page, items: unknown[]) => page.route(LIST, (r) => (r.request().method() === "GET" ? r.fulfill({ json: { items } }) : r.continue()));
const made = (group: string, name: string, logo: string | null = null) => ({ group, id: name, name, aliases: [], logo, uses: 1 });

for (const dark of [false, true]) {
  const mode = dark ? "dark" : "light";
  test(`1. every screen looks right (${mode})`, async ({ page }, info) => {
    await open(page, "", dark);
    await look(page, info, `home-${mode}`);
    await b(page, "Add logos").first().click();
    await look(page, info, `add-empty-${mode}`);
    await page.getByLabel("Logo files").setInputFiles([file(`${BANK()}.svg`), file("who-knows.svg", blue), file("all-white.svg", white)]);
    await expect(row(page, "all-white.svg")).toContainText("all white");
    await look(page, info, `add-files-${mode}`);
    await b(page, "Close").click();
    await look(page, info, `leave-${mode}`);
    await b(page, "Leave").click();
    await card(page, BANK()).click();
    await look(page, info, `one-${mode}`);
  });
}

test("2. counts are the database's, and a group and filter stay after a reload", async ({ page }) => {
  await open(page);
  const head = page.locator(".lg-head p");
  await expect(async () => { const now = counts(); await page.reload(); await expect(head).toHaveText(`${now.done} of ${now.all} done`, { timeout: 5_000 }); }).toPass({ timeout: 40_000 });
  await page.getByRole("group", { name: "Groups" }).getByRole("button", { name: /^Banks/ }).click();
  await show(page, "Missing").click();
  await expect(card(page, BANK())).toBeVisible();
  await expect(card(page, GAS())).toHaveCount(0);
  await expect(page).toHaveURL(/group=bank.*show=missing/);
  await page.reload();
  await expect(card(page, BANK())).toBeVisible();
  await expect(card(page, GAS())).toHaveCount(0);
  await show(page, "Done").click();
  await expect(card(page, BANK())).toHaveCount(0);
});

test("3. search finds a company by any of its names, in every group", async ({ page }) => {
  await open(page, "&group=car_maker");
  const box = page.getByLabel("Search companies");
  await box.fill(SHORT().toLowerCase());
  await expect(card(page, BANK())).toBeVisible();
  await box.fill("nobody at all");
  await expect(page.getByText('No company called "nobody at all"')).toBeVisible();
  await b(page, "Clear").click();
  await expect(card(page, CAR())).toBeVisible();
});

test("4. loading, a failed load, and trying again", async ({ page }) => {
  let fail = true;
  await page.route(LIST, async (r) => { await new Promise((d) => setTimeout(d, 600)); return fail ? r.fulfill({ status: 500, json: { error: "x" } }) : r.continue(); });
  await page.goto("/?page=logos");
  await expect(page.getByLabel("Loading logos")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Couldn't load logos")).toBeVisible({ timeout: 20_000 });
  fail = false;
  await b(page, "Try again").click();
  await expect(card(page, BANK())).toBeVisible();
});

test("5. nothing left to do, and nothing done yet, each say so", async ({ page }) => {
  await answer(page, [made("bank", "One", "data:image/gif;base64,R0lGODlhAQABAAAAACw=")]);
  await open(page, "&show=missing");
  await expect(page.getByText("Every one has a logo")).toBeVisible();
  await page.unrouteAll();
  await answer(page, [made("bank", "One")]);
  await open(page, "&show=done");
  await expect(page.getByText("No logos yet")).toBeVisible();
});

test("6. many files: matched by name, checked, then saved", async ({ page }) => {
  await open(page);
  await add(page, [file(`${BANK().replaceAll(" ", "-").toLowerCase()}-logo.svg`), file(`${CAR()}.svg`, blue), file("mystery.svg"), file(`${SHORT()}.svg`, blue), file("blank.svg", white), { name: "notes.png", mimeType: "image/png", buffer: Buffer.from("hello") }]);
  await expect(row(page, "blank.svg")).toContainText("all white");
  await expect(row(page, "notes.png")).toContainText("Can't be opened");
  await expect(row(page, `${CAR()}.svg`).getByRole("combobox")).toHaveValue(`car_maker:${CAR()}`);
  // Two files for one company: neither is saved until one goes.
  await expect(page.getByText("Two files for this company. Keep one.")).toHaveCount(2);
  await expect(b(page, "Save 1 logo")).toBeEnabled();
  await b(page, `Leave out ${SHORT()}.svg`).click();
  await expect(b(page, "Save 2 logos")).toBeEnabled();
  await row(page, "mystery.svg").getByRole("combobox").selectOption({ label: GAS() });
  await b(page, "Save 3 logos").click();
  // The two that can't be used stay, with their reason.
  await expect(page.getByTestId("logo-file")).toHaveCount(2, { timeout: 30_000 });
  for (const name of [BANK(), CAR(), GAS()]) expect(logoOf(name), name).not.toBe("");
  await b(page, "Leave out blank.svg").click();
  await b(page, "Leave out notes.png").click();
  await expect(page.getByText("3 logos saved")).toBeVisible();
  await b(page, "Done").click();
  const picture = card(page, BANK()).locator("img");
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([512, 512]);
});

test("7. one company: look, change, then take away", async ({ page, request }) => {
  await open(page);
  const before = logoOf(BANK());
  await card(page, BANK()).click();
  await dialog(page).getByLabel("Logo file").setInputFiles(file("new.svg", blue));
  await b(page, "Save logo").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = logoOf(BANK());
  expect(after).not.toBe(before);
  expect((await request.get(before)).status(), "the old file is deleted").toBe(404);
  expect((await request.get(after)).ok()).toBe(true);
  await card(page, BANK()).click();
  await b(page, "Remove").click();
  await b(page, "Keep it").click();
  expect(logoOf(BANK())).toBe(after);
  await b(page, "Remove").click();
  await b(page, "Remove logo").click();
  await expect(page.getByRole("button", { name: `${BANK()}, no logo yet` })).toBeVisible();
  expect(logoOf(BANK())).toBe("");
});

test("8. a file that can't be used on one company says why, and a small one is warned about", async ({ page }) => {
  await open(page);
  await card(page, BANK()).click();
  await dialog(page).getByLabel("Logo file").setInputFiles(file("white.svg", white));
  await expect(page.getByRole("alert")).toContainText("all white");
  await dialog(page).getByLabel("Logo file").setInputFiles({ name: "s.png", mimeType: "image/png", buffer: await png(page, 60) });
  await expect(page.getByText("Small picture, so it may look soft")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("9. a save that fails, or no internet, keeps the file to try again", async ({ page, context }) => {
  await open(page);
  let fail = true;
  await page.route(LIST, (r) => (r.request().method() === "POST" && fail ? r.fulfill({ status: 500, json: { error: "Couldn't save. Nothing was changed." } }) : r.continue()));
  await add(page, [file(`${BANK()}.svg`)]);
  await b(page, "Save 1 logo").click();
  await expect(row(page, BANK())).toContainText("Couldn't save. Nothing was changed.");
  fail = false;
  await context.setOffline(true);
  await b(page, "Save 1 logo").click();
  await expect(row(page, BANK())).toContainText("No internet");
  await context.setOffline(false);
  await b(page, "Save 1 logo").click();
  await expect(page.getByText("1 logo saved")).toBeVisible({ timeout: 30_000 });
  expect(logoOf(BANK())).not.toBe("");
  await b(page, "Add more").click();
  await expect(b(page, /^Choose files/)).toBeVisible();
});

test("10. closing with files not saved asks first", async ({ page }) => {
  await open(page);
  await add(page, [file(`${GAS()}.svg`)]);
  await expect(row(page, GAS())).toContainText("Replaces the logo it has");
  await page.keyboard.press("Escape");
  await b(page, "Keep going").click();
  await expect(row(page, GAS())).toBeVisible();
  await b(page, "Close").click();
  await b(page, "Leave").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("11. files dropped anywhere on the page open the same check", async ({ page }) => {
  await open(page);
  const data = await page.evaluateHandle(({ name, text }) => { const d = new DataTransfer(); d.items.add(new File([text], name, { type: "image/svg+xml" })); return d; }, { name: `${CAR()}.svg`, text: red.toString() });
  await page.getByTestId("logos-page").dispatchEvent("dragover", { dataTransfer: data });
  await expect(page.getByText("Drop your logos")).toBeVisible();
  await page.getByTestId("logos-page").dispatchEvent("drop", { dataTransfer: data });
  await expect(row(page, `${CAR()}.svg`).getByRole("combobox")).toHaveValue(`car_maker:${CAR()}`);
  // More files dropped on the open list join it, and one with no type is still opened. The page never leaves.
  const more = await page.evaluateHandle((text) => { const d = new DataTransfer(); d.items.add(new File([text], "no-type.svg")); return d; }, blue.toString());
  const unhandled = await page.getByRole("dialog").evaluate((el, d) => el.dispatchEvent(new DragEvent("drop", { dataTransfer: d as DataTransfer, bubbles: true, cancelable: true })), more);
  expect(unhandled, "the browser must not open the file").toBe(false);
  await expect(row(page, "no-type.svg").getByRole("img", { includeHidden: true }).or(row(page, "no-type.svg").locator("img"))).toHaveCount(1);
  await expect(page.getByTestId("logo-file")).toHaveCount(2);
});

test("12. the apps are given the logo, and only companies that have one", async ({ request }) => {
  const logins = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")), anon = logins.anonKey ?? sqlKey();
  const signed = await request.post(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { headers: { apikey: anon }, data: { email: logins.accounts.fleetOwner.email, password: logins.accounts.fleetOwner.password } });
  const { access_token } = await signed.json();
  const headers = { apikey: anon, Authorization: `Bearer ${access_token}` };
  const items = (await (await request.get(`${TESTCOPY_API}/functions/v1/fleet-core/catalog/v1/logos`, { headers })).json()).items as { name: string; logo: string | null }[];
  expect(items.find((one) => one.name === GAS())?.logo).toBeTruthy();
  expect(items.every((one) => one.logo)).toBe(true);
  expect((await request.get(`${TESTCOPY_API}/functions/v1/fleet-core/admin/catalog/logos`, { headers })).status()).toBe(403);
  expect((await request.post(`${TESTCOPY_API}/functions/v1/fleet-core/admin/catalog/logos`, { headers, data: { group: "car_maker", id: CAR(), picture: null } })).status()).toBe(403);
});
/** The test copy's public key, from the built app's own settings. */
function sqlKey() { return /VITE_SUPABASE_ANON_KEY=["']?([^"'\r\n]+)/.exec(readFileSync("apps/fleet/.env.testcopy", "utf8"))?.[1] ?? ""; }

test("13. a teammate who isn't the owner can look but not change", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, storageState: ANALYST, viewport: test.info().project.use.viewport });
  const page = await context.newPage();
  await open(page);
  await expect(page.getByText("View only")).toBeVisible();
  await expect(b(page, "Add logos")).toHaveCount(0);
  await card(page, GAS()).click();
  await expect(dialog(page)).toBeVisible();
  await expect(b(page, /Change logo|Choose logo|^Remove/)).toHaveCount(0);
  await context.close();
});

test("14. the menu opens the page, and Back leaves it", async ({ page }) => {
  await page.goto("/?page=vehicles-home");
  const opener = b(page, /open menu/i);
  await expect(page.getByRole("navigation", { name: "Dominion" }).or(opener).first()).toBeVisible({ timeout: 30_000 });
  if (await opener.count()) await opener.first().click();
  await page.getByRole("navigation", { name: "Dominion" }).getByRole("button", { name: "Logos" }).click();
  await expect(page.getByTestId("logos-page")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("logos-page")).toHaveCount(0);
});

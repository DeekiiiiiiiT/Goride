import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { encodePlusCode } from "../packages/platform-ops-ui/src/utils/plusCode";
import { FakeJaa, ours, resetJaa, sql, undoAll, upload } from "./jaaTestcopy";
import { TESTCOPY_API, testcopyUrl } from "./testcopySlot";

/**
 * Dominion JAA list and the JAA price in Roam Plug, on the TEST COPY (fake data) only; plan §10.
 * Run: $env:TESTCOPY_SLOT = "b"; pnpm check:jaa
 */
// One browser at a time (one fake page, one database), but each scenario sets up its own start.
test.describe.configure({ mode: "default" });

const OWNER = "a7e50001-0000-4000-8000-000000000005";
const API = `${TESTCOPY_API}/functions/v1/explorer`;
const jaa = new FakeJaa();
let tag = "";

const width = (page: Page) => page.viewportSize()?.width ?? 1440;
const isPhone = (page: Page) => width(page) < 768;
const sheet = (page: Page) => page.getByRole("dialog").last();
const row = (page: Page, name: string) => page.locator(".jl-row").filter({ hasText: name });
const tile = (page: Page, label: string) => page.locator(".jl-tile:visible").filter({ hasText: label });
const n = async (page: Page, label: string) => Number(await tile(page, label).locator(".jl-n").innerText());
const toast = (page: Page) => page.getByRole("status").last();

async function open(page: Page, query = "") {
  await page.goto(`/?page=fuel-jaa${query}`);
  await expect(page.getByRole("heading", { name: "JAA list", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Loading the JAA list")).toBeHidden({ timeout: 30_000 });
}
async function search(page: Page, text: string) {
  if (isPhone(page) && !(await page.locator(".jl-bar-top input").isVisible())) await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByLabel(/^Search (name|stations)/).filter({ visible: true }).fill(text);
  await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(text).replace(/%20/g, "\\+")}`));
}
async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
}
async function check(page: Page) {
  await page.getByRole("button", { name: "Check JAA now" }).filter({ visible: true }).first().click();
}
async function token(page: Page) {
  await page.goto("/?page=fuel-jaa");
  return page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-") && k.endsWith("-auth-token")) return JSON.parse(localStorage.getItem(k) || "{}").access_token || "";
    return "";
  });
}
const siteId = (name: string) => sql(`select id from places.jaa_site where station_name = '${tag} ${name}'`);
const link = (name: string, place: string) => sql(`select places.jaa_decide('${siteId(name)}', 'link', '${place}', null, null, 'testcopy')`);
const plugStation = async (page: Page, id: string) => (await (await page.request.get(`${TESTCOPY_API}/functions/v1/platform-catalog/v1/stations/${id}`)).json()).station;

test.beforeAll(async ({}, info) => {
  tag = `T${info.project.name[0].toUpperCase()}${Date.now().toString().slice(-6)}`;
  resetJaa();
  await jaa.start();
});
/** This run's upload is the current one and nothing is answered yet. */
test.beforeEach(() => {
  jaa.mode = "ok";
  undoAll();
  const now = sql("select batch_id from places.jaa_batch order by read_at desc limit 1");
  if (test.info().title.startsWith("1.")) return;
  if (!now.startsWith(tag)) {
    jaa.rows = upload(tag, `${tag}-1`);
    const rows = jaa.rows.map((r) => ({ id: r.id, company: r.company_name, station: r.station_name, address: r.address, parish: r.region_name, fuel: r.fuel_type, price: Number(r.fuel_price), price_date: r.price_date }));
    sql(`select places.jaa_save_upload(places.jaa_start_run('testcopy'), '${tag}-1', now(), $j$${JSON.stringify(rows)}$j$::jsonb);`);
  } else jaa.rows = upload(tag, now);
});
test.afterAll(async () => {
  await jaa.stop();
  undoAll();
  sql("delete from places.place where name like 'TC JAA Added%';");
});

test("1. Check JAA now reads the new upload; every row is saved and nothing of ours changes", async ({ page }) => {
  jaa.rows = upload(tag, `${tag}-1`);
  const before = ours();
  await open(page);
  await check(page);
  await expect(page.getByText("New upload: 56 new stations, 62 prices.")).toBeVisible({ timeout: 40_000 });
  await expect(tile(page, "To answer").locator(".jl-n")).toHaveText("56");
  await expect(page.locator(".jl-status:visible")).toContainText("Newest price");
  expect([...jaa.agents]).toEqual(["RoamDominion"]);
  expect(sql(`select count(*) from places.jaa_price where batch_id = '${tag}-1'`)).toBe("62");
  expect(ours()).toBe(before);
  await noSideScroll(page);
});

test("2. Checking again says Nothing new and adds nothing", async ({ page }) => {
  const count = sql("select count(*) from places.jaa_price");
  await open(page);
  const asked = jaa.asked;
  await check(page);
  await expect(page.getByText(/^Nothing new since/)).toBeVisible();
  expect(jaa.asked - asked).toBe(2);
  expect(sql("select count(*) from places.jaa_price")).toBe(count);
});

test("3. List: badges, 50 a page, sort, search, filters; the address keeps them after a reload", async ({ page }) => {
  await open(page);
  await expect(page.locator(".jl-row")).toHaveCount(50);
  await expect(page.getByText("Showing 1–50 of 56")).toBeVisible();
  await expect(page.locator(".jl-row").first()).toContainText("Looks like yours");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator(".jl-row")).toHaveCount(6);
  await expect(page).toHaveURL(/p=2/);
  await search(page, "KEW");
  await expect(page.locator(".jl-row")).toHaveCount(2);
  await expect(page).not.toHaveURL(/p=2/);
  await expect(page.locator(".jl-row").first()).toContainText("Shared address");
  await page.reload();
  await expect(page.locator(".jl-row")).toHaveCount(2);
  await search(page, "NOTHING LIKE THIS");
  await page.getByRole("button", { name: /Reset|Clear filters/ }).first().click();
  await expect(page.locator(".jl-row")).toHaveCount(50);
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Filters/ }).click();
    await sheet(page).getByLabel("Parish").selectOption({ label: "Portland" });
    await sheet(page).getByRole("button", { name: "Show 1 station" }).click();
  } else await page.getByLabel("Parish").selectOption({ label: "Portland" });
  await expect(page.locator(".jl-row")).toHaveCount(1);
  await expect(page).toHaveURL(/parish=Portland/);
  await open(page);
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Filters/ }).click();
    await sheet(page).getByRole("button", { name: "Shared address" }).click();
    await sheet(page).getByRole("button", { name: "Show 2 stations" }).click();
  } else await page.getByLabel("Match").selectOption({ label: "Shared address" });
  await expect(page.locator(".jl-row")).toHaveCount(2);
  await expect(page).toHaveURL(/match=shared/);
  await noSideScroll(page);
});

test("4. Looks like yours: the reason shows, nothing is saved until the tap, then it links and opens the next one", async ({ page }) => {
  const before = ours();
  await open(page);
  await row(page, "TOTAL SPANISH TOWN").click();
  const s = sheet(page);
  await expect(s.getByText("Same street number, street and parish")).toBeVisible();
  await expect(s.getByText(/^\d+ of 56$/)).toBeVisible();
  await expect(s.getByText("J$200.10")).toBeVisible();
  await expect(s.getByText("Octane 93")).toBeVisible();
  expect(sql(`select coalesce(place_id, 'none') from places.jaa_site where id = '${siteId("TOTAL SPANISH TOWN")}'`)).toBe("none");
  await s.getByRole("button", { name: "I already have it" }).click();
  await expect(page.getByText("Linked to TC JAA Total Old Harbour. 55 left.")).toBeVisible();
  await expect(s.getByRole("heading", { name: `${tag} TOTAL SPANISH TOWN` })).toBeHidden();
  await expect(s.getByRole("heading", { level: 2 })).toContainText(tag);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tile(page, "Already have").locator(".jl-n")).toHaveText("1");
  expect(ours()).toBe(before);
});

test("5. Answered station: who and when, Open station shows its prices, Undo brings it back", async ({ page }) => {
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  await open(page, "&status=have");
  await row(page, "TOTAL SPANISH TOWN").click();
  await expect(sheet(page).locator(".jl-answer")).toContainText("TC JAA Total Old Harbour");
  await expect(sheet(page).locator(".jl-answer")).toContainText("today");
  await expect(sheet(page).getByRole("button", { name: "I already have it" })).toHaveCount(0);
  await sheet(page).getByRole("button", { name: "Open station" }).click();
  await expect(page).toHaveURL(/page=fuel-stations.*station=tc-jaa-old/);
  await expect(sheet(page).getByText("J$210.20").first()).toBeVisible();
  await expect(sheet(page).getByText(/JAA/).first()).toBeVisible();
  await sheet(page).getByRole("button", { name: "See in JAA list" }).click();
  await expect(sheet(page).locator(".jl-answer")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone. It's back in To answer.")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "I already have it" })).toBeVisible();
  expect(sql("select status from places.place where id = 'tc-jaa-old'")).toBe("verified");
});

test("6. Prices: filling, old, not used and not linked are told apart", async ({ page }) => {
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  await open(page, "&view=prices");
  await expect(tile(page, "Filling a gap").locator(".jl-n")).toHaveText("1");
  await tile(page, "Filling a gap").click();
  const r = page.locator(".jl-prow:visible, .jl-pcard:visible");
  await expect(r).toHaveCount(1);
  await expect(r).toContainText("Filling the gap");
  await expect(r).toContainText("J$200.10");
  await page.getByRole("button", { name: "Auto diesel" }).click();
  await expect(r).toHaveCount(1);
  await expect(r).toContainText("Old");
  await page.getByRole("button", { name: "Octane 93" }).click();
  await expect(r).toContainText("Not used");
  await expect(tile(page, "Not used").locator(".jl-n")).toHaveText("1");
  await r.click();
  await expect(sheet(page).locator(".jl-answer")).toBeVisible();
  await noSideScroll(page);
});

test("7. A real live price wins; 87 dearer than 90 goes to Check with the reason", async ({ page }) => {
  link("NOWHERE SERVICE CENTRE", "tc-jaa-far");
  link("TOTAL GILMOUR DRIVE", "tc-jaa-gil");
  await open(page, "&view=prices&state=real");
  const r = page.locator(".jl-prow:visible, .jl-pcard:visible");
  await expect(r).toHaveCount(1);
  await expect(r).toContainText("J$207.50");
  await expect(r).toContainText("Real price used");
  await tile(page, "Check").click();
  await expect(r).toHaveCount(1);
  await expect(r).toContainText("87 costs more than 90 here");
});

test("8. Export gives a spreadsheet with the date and the source", async ({ page }) => {
  await open(page, "&view=prices");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).filter({ visible: true }).click()]);
  expect(file.suggestedFilename()).toBe("jaa-prices-e10_87.csv");
  const text = (await (await file.createReadStream()).toArray()).join("");
  expect(text).toContain("JAA");
  expect(text.trim().split("\n").length).toBe(57);
});

test("9. Shared address: both names show, one links, the second is refused for the same station", async ({ page }) => {
  await open(page, "&q=KEW");
  await row(page, "KEW ONE").click();
  await expect(sheet(page).getByText(`Also at this address on JAA's list: ${tag} KEW TWO LIMITED.`)).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "I already have it" })).toHaveCount(0);
  await sheet(page).getByRole("button", { name: /TC JAA Total Kew Road/ }).click();
  await sheet(page).getByRole("button", { name: "I already have it" }).click();
  await expect(page.getByText(/^Linked to TC JAA Total Kew Road/)).toBeVisible();
  await expect(sheet(page).getByRole("heading", { level: 2 })).toContainText("KEW TWO");
  await expect(sheet(page).getByText(`Already linked to ${tag} KEW ONE LIMITED`)).toBeVisible();
  const t = await token(page);
  const res = await page.request.post(`${API}/admin/jaa/stations/${siteId("KEW TWO LIMITED")}/link`, { headers: { Authorization: `Bearer ${t}` }, data: { placeId: "tc-jaa-kew" } });
  expect(res.status()).toBe(409);
});

test("10. Skip: a reason is needed, Other needs a note, Undo works", async ({ page }) => {
  await open(page, "&q=KEW");
  await row(page, "KEW TWO").click();
  await sheet(page).getByRole("button", { name: "Skip", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Skip this station" });
  await expect(d.getByRole("button", { name: "Skip station" })).toBeDisabled();
  await d.getByText("Other", { exact: true }).click();
  await expect(d.getByRole("button", { name: "Skip station" })).toBeDisabled();
  await d.getByLabel("Why?").fill("Test note");
  await expect(d.getByRole("button", { name: "Skip station" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(d).toBeHidden();
  await expect(sheet(page).getByRole("heading", { level: 2 })).toContainText("KEW TWO");
  await sheet(page).getByRole("button", { name: "Skip", exact: true }).click();
  await d.getByText("Same station listed twice").click();
  await d.getByRole("button", { name: "Skip station" }).click();
  await expect(page.getByText(/^Skipped\. \d+ left\.$/)).toBeVisible();
  await open(page, "&status=skipped");
  await row(page, "KEW TWO").click();
  await expect(sheet(page).locator(".jl-answer")).toContainText("Same station listed twice");
  await sheet(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone. It's back in To answer.")).toBeVisible();
});

test("11. Find another station links one Roam didn't suggest", async ({ page }) => {
  await open(page, "&q=BULK+01");
  await row(page, "BULK 01").click();
  await expect(sheet(page).getByText("None of your stations look like this one.")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Find another station" }).click();
  await sheet(page).getByLabel("Find one of your stations").fill("TC JAA Rubis");
  await sheet(page).getByRole("button", { name: /TC JAA Rubis Nowhere Lane/ }).click();
  await sheet(page).getByRole("button", { name: "I already have it" }).click();
  await expect(page.getByText(/^Linked to TC JAA Rubis Nowhere Lane/)).toBeVisible();
});

test("12. Add this station: filled in from JAA, needs the pin and a brand, makes one verified station and links it", async ({ page }) => {
  await open(page, "&q=FAR+AWAY");
  await row(page, "FAR AWAY").click();
  await sheet(page).getByRole("button", { name: "Add this station" }).click();
  const f = page.getByRole("dialog", { name: "Add station" });
  await expect(f.getByText("From JAA")).toBeVisible();
  await expect(f.getByText("JAA gives no exact address. Put the pin on the pumps.")).toBeVisible();
  await expect(f.getByRole("button", { name: "Save as pending" })).toHaveCount(0);
  await expect(f.getByRole("button", { name: "Find", exact: true })).toBeEnabled();
  // A clear spot of its own, by plus code.
  await f.getByLabel("Plus code").fill(encodePlusCode(18.0611, -76.6211, 11));
  await f.getByRole("button", { name: "Move pin" }).click();
  await expect(f.getByText(/No (other )?station/i).first()).toBeVisible();
  await f.getByRole("button", { name: "Next" }).click();
  await expect(f.getByLabel("Brand")).toHaveValue("");
  await f.getByLabel("Name").fill(`TC JAA Added ${tag}`);
  await f.getByLabel("Brand").selectOption({ label: "Independent" });
  await f.getByRole("button", { name: "Next" }).click();
  await expect(f.getByLabel("Reason")).toHaveValue(/^From the JAA list/);
  await expect(f.getByRole("button", { name: "Save and verify" })).toBeDisabled();
  await f.getByRole("button", { name: "Mark pin checked" }).click();
  await f.getByRole("button", { name: "Save and verify" }).click();
  await expect(page.getByText(`TC JAA Added ${tag} added and verified. 55 left.`)).toBeVisible();
  expect(sql(`select status || '|' || pin_state from places.place where name = 'TC JAA Added ${tag}'`)).toBe("verified|confirmed");
  expect(sql(`select place_was_added from places.jaa_site where id = '${siteId("FAR AWAY HOLDINGS")}'`)).toBe("t");
  await open(page, "&status=added");
  await row(page, "FAR AWAY").click();
  await sheet(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone. The station you added stays in Stations.")).toBeVisible();
  expect(sql(`select status from places.place where name = 'TC JAA Added ${tag}'`)).toBe("verified");
});

test("13. A new upload keeps every answer", async ({ page }) => {
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  jaa.rows = upload(tag, `${tag}-2`);
  await open(page);
  await check(page);
  await expect(page.getByText("New upload: 0 new stations, 62 prices.")).toBeVisible({ timeout: 40_000 });
  await expect(tile(page, "Already have").locator(".jl-n")).toHaveText("1");
});

for (const [mode, words] of [
  ["changed", "JAA's page has changed. Nothing was saved."],
  ["mixed", "JAA was updating its list. Try again later."],
  ["short", "JAA's list was cut short. Nothing was saved."],
  ["down", "JAA's page had a problem (500)."],
] as const) {
  test(`14. Bad read (${mode}): nothing saved, the last upload still shows and the reason is on screen`, async ({ page }) => {
    jaa.rows = upload(tag, `${tag}-3`);
    jaa.mode = mode;
    const before = sql("select count(*) from places.jaa_price");
    await open(page);
    await check(page);
    await expect(page.getByText(words).first()).toBeVisible({ timeout: 40_000 });
    await expect(page.locator(".jl-status:visible")).toContainText(/Couldn't read JAA today .* Showing the upload of/);
    await expect(page.locator(".jl-row").first()).toBeVisible();
    expect(sql("select count(*) from places.jaa_price")).toBe(before);
    jaa.mode = "ok";
  });
}

test("15. Far fewer stations than last time: refused", async ({ page }) => {
  jaa.rows = upload(tag, `${tag}-4`).filter((r) => !r.station_name.includes("BULK"));
  await open(page);
  await check(page);
  await expect(page.getByText(/JAA sent only 6 stations; the last upload had 56/).first()).toBeVisible({ timeout: 40_000 });
  expect(sql(`select count(*) from places.jaa_batch where batch_id = '${tag}-4'`)).toBe("0");
});

test("16. JAA blocks us: the check stops and the daily job waits", async ({ page }) => {
  jaa.mode = "blocked";
  await open(page);
  await check(page);
  await expect(page.getByText("JAA's page refused the check.").first()).toBeVisible();
  expect(sql("select places.jaa_start_run('schedule') is null")).toBe("t");
  jaa.mode = "ok";
  await check(page);
  await expect(page.getByText(/^Nothing new since/)).toBeVisible();
});

test("17. Plug: a filling price shows as JAA with its date; old, unlinked and Octane 93 never do; a real price wins", async ({ page }) => {
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  link("NOWHERE SERVICE CENTRE", "tc-jaa-far");
  const old = await plugStation(page, "tc-jaa-old");
  expect(Object.keys(old.jaa_prices).sort()).toEqual(["e10_87", "e10_90"]);
  expect(old.jaa_prices.e10_90.price).toBe(210.2);
  expect(JSON.stringify(old.prices ?? {})).not.toContain("210.2");
  expect(Object.keys((await plugStation(page, "tc-jaa-far")).jaa_prices)).toEqual(["e10_90"]);
  expect((await plugStation(page, "tc-jaa-kew")).jaa_prices).toEqual({});
  await page.goto(`${testcopyUrl("plug")}/#/stations/tc-jaa-old`);
  const prices = page.locator('[data-slot="prices"]').filter({ hasText: "J$200.10" });
  await expect(prices).toBeVisible({ timeout: 20_000 });
  await expect(prices.getByText(/^JAA · \d+ \w+$/)).toHaveCount(2);
  await expect(prices).not.toContainText("205.30");
  await page.goto(`${testcopyUrl("plug")}/#/explore/list`);
  await expect(page.locator('[data-live-list="stations"] [data-live-name="TC JAA Total Old Harbour"]').first()).toContainText(/JAA · \d+ \w+/);
});

test("18. Only Dominion's own server and Plug's station list read JAA's tables; Fleet, Driver and Partners never do", () => {
  const found = execFileSync("git", ["grep", "--untracked", "-lE", "jaa_(site|price|gap|batch|run|overview|matches)", "--", "supabase/functions", "apps", "packages"], { encoding: "utf8" }).trim().split("\n");
  const allowed = /^(supabase\/functions\/(explorer\/jaa_|platform-catalog\/index\.ts)|apps\/plug\/src\/|apps\/admin\/src\/components\/admin\/jaa-list\/)/;
  expect(found.filter((f) => !allowed.test(f))).toEqual([]);
});

test("19. The server refuses someone without the right, and anyone signed out", async ({ page }) => {
  const t = await token(page);
  const id = siteId("BULK 02");
  const role = (name: string) =>
    sql(`delete from platform.user_roles where user_id = '${OWNER}' and scope_type = 'global';
      insert into platform.user_roles (user_id, role_id, scope_type, status) select '${OWNER}', id, 'global', 'active' from platform.roles where name = '${name}';`);
  role("platform_analyst");
  try {
    for (const path of [`stations/${id}/skip`, `stations/${id}/link`, `stations/${id}/undo`, `stations/${id}/add`, "check"]) {
      const res = await page.request.post(`${API}/admin/jaa/${path}`, { headers: { Authorization: `Bearer ${t}` }, data: { reason: "closed", placeId: "tc-jaa-kew" } });
      expect(res.status(), path).toBe(403);
    }
  } finally {
    role("platform_owner");
  }
  expect((await page.request.get(`${API}/admin/jaa/overview`)).status()).toBe(401);
  expect(sql(`select skipped_reason is null and place_id is null from places.jaa_site where id = '${id}'`)).toBe("t");
});

test("20. Load failure, never read, all answered and offline each say so", async ({ page }) => {
  const base = "**/admin/jaa/";
  await page.route(`${base}stations?*`, (r) => r.fulfill({ status: 500, json: { error: "x" } }));
  await page.goto("/?page=fuel-jaa");
  await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible({ timeout: 30_000 });
  await page.unroute(`${base}stations?*`);
  await page.getByRole("button", { name: /Try again/ }).click();
  await expect(page.locator(".jl-row").first()).toBeVisible();

  const none = { rows: [], ids: [], total: 0, pageSize: 50, parishes: [], companies: [] };
  await page.route(`${base}stations?*`, (r) => r.fulfill({ json: none }));
  await page.route(`${base}overview`, (r) => r.fulfill({ json: { counts: { todo: 0, have: 3, added: 0, skipped: 0 }, batch: { uploaded_at: new Date().toISOString(), read_at: new Date().toISOString(), newest_price_date: "2026-12-18" }, last_run: null, last_good_at: null } }));
  await page.reload();
  await expect(page.getByText("Every JAA station is answered.")).toBeVisible();
  await page.unroute(`${base}overview`);
  await page.route(`${base}overview`, (r) => r.fulfill({ json: { counts: { todo: 0, have: 0, added: 0, skipped: 0 }, batch: null, last_run: null, last_good_at: null } }));
  await page.reload();
  await expect(page.getByText("JAA hasn't been read yet", { exact: true })).toBeVisible();
  await page.unroute(`${base}overview`);
  await page.unroute(`${base}stations?*`);

  await open(page);
  await expect(page.locator(".jl-row").first()).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText(/offline/i).first()).toBeVisible();
  await expect(page.locator(".jl-row").first()).toBeVisible();
  await page.context().setOffline(false);
});

test("21. Previous / Next in the sheet, Back keeps the filters, tiles toggle", async ({ page }) => {
  await open(page, "&q=BULK");
  await page.locator(".jl-row").first().click();
  await expect(sheet(page).getByText("1 of 50")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Previous station" })).toBeDisabled();
  await sheet(page).getByRole("button", { name: "Next station" }).click();
  await expect(sheet(page).getByText("2 of 50")).toBeVisible();
  await expect(sheet(page).getByRole("heading", { level: 2 })).toContainText("BULK 02");
  await sheet(page).getByRole("button", { name: isPhone(page) ? "Back" : "Close" }).click();
  await expect(page).toHaveURL(/q=BULK/);
  await tile(page, "To answer").click();
  await expect(page).toHaveURL(/status=all/);
  await tile(page, "To answer").click();
  await expect(page).not.toHaveURL(/status=/);
  await tile(page, "Skipped").click();
  await expect(page).toHaveURL(/status=skipped/);
});

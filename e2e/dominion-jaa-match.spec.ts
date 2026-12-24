import { expect, test, type Page } from "@playwright/test";
import { ours, report, resetJaa, saveReport, sql, undoAll } from "./jaaTestcopy";
import { TESTCOPY_API } from "./testcopySlot";

/**
 * Dominion JAA list → Match up, on the TEST COPY (fake data) only; plan docs/plans/dominion-jaa.md §18.
 * Run: $env:TESTCOPY_SLOT = "b"; pnpm check:jaa dominion-jaa-match
 * Fake stations: Old Harbour and Nowhere Lane have the same address as JAA's, Gilmour is a maybe, Kew has two to pick from.
 */
test.describe.configure({ mode: "default" });

const OWNER = "a7e50001-0000-4000-8000-000000000005";
const OLD = "TC JAA Total Old Harbour";
const FAR = "TC JAA Rubis Nowhere Lane";
const GIL = "TotalEnergies Gilmour Drive";
const KEW = "TC JAA Total Kew Road";
let tag = "";

const width = (page: Page) => page.viewportSize()?.width ?? 1440;
const isPhone = (page: Page) => width(page) < 768;
const seen = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true });
const tile = (page: Page, label: string) => page.locator(".jl-tile:visible").filter({ hasText: label });
const count = (page: Page, label: string, n: number | string) => expect(tile(page, label).locator(".jl-n")).toHaveText(String(n));
const pair = (page: Page, name: string) => page.locator(".mu-pair").filter({ hasText: name });
const bench = (page: Page) => (isPhone(page) ? page.getByRole("dialog", { name: /^Match / }) : page.locator(".mu-bench"));
const benchIs = (page: Page, name: string) => expect(bench(page).getByRole("heading", { level: 2 }).first()).toHaveText(name);
const pick = (page: Page, name: string) => bench(page).locator(".mu-choice").filter({ hasText: name });
const total = () => Number(sql("select count(*) from places.place where place_type = 'gas_station' and status = 'verified' and duplicate_of is null"));
const siteId = (name: string) => sql(`select id from places.jaa_site where station_name = '${tag} ${name}'`);
const linkedTo = (name: string) => sql(`select coalesce(place_id, 'none') from places.jaa_site where station_name = '${tag} ${name}'`);
const link = (name: string, place: string) => sql(`select places.jaa_decide('${siteId(name)}', 'link', '${place}', null, null, '${OWNER}')`);
const clearNo = () => sql("delete from places.jaa_not_match; delete from places.jaa_not_listed;");

async function open(page: Page, query = "") {
  await page.goto(`/?page=fuel-jaa${query}`);
  await expect(page.getByRole("heading", { name: "JAA list", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Loading the JAA list")).toBeHidden({ timeout: 30_000 });
}
/** Opens one station from its list, whatever the screen size. */
async function station(page: Page, name: string) {
  await (isPhone(page) ? page.locator(".mu-card") : page.locator(".mu-railrow")).filter({ hasText: name }).click();
  await benchIs(page, name);
}
async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "page scrolls sideways").toBeLessThanOrEqual(1);
}
async function bigEnough(page: Page, scope: string) {
  const min = isPhone(page) ? 48 : 44;
  const small = await page.locator(`${scope} :is(button, a.fd-btn, a.fd-icon-btn, .mu-tick):visible`).evaluateAll(
    (els, m) => els.map((e) => ({ r: e.getBoundingClientRect(), t: e.getAttribute("aria-label") || e.textContent })).filter((x) => x.r.height < m - 0.5 || x.r.width < m - 0.5).map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
    min,
  );
  expect(small, "too small to tap").toEqual([]);
}

test.beforeAll(async ({}, info) => {
  tag = `M${info.project.name[0].toUpperCase()}${Date.now().toString().slice(-6)}`;
  resetJaa();
});
test.beforeEach(() => {
  undoAll();
  clearNo();
  sql("delete from places.jaa_site; delete from places.jaa_batch;");
  expect(saveReport(report(tag))).toBe("saved");
});
test.afterAll(() => {
  undoAll();
  clearNo();
  sql("delete from places.place where name like 'TC JAA Added%';");
});

test("1. Opens on Match up: my stations beside JAA's, in four groups, and nothing is saved by looking", async ({ page }) => {
  const all = total();
  await open(page);
  await count(page, "Same", 2);
  await count(page, "Maybe", 2);
  await count(page, "No match", all - 4);
  await count(page, "Done", 0);
  await expect(page.getByRole("tab", { name: "Match up" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".mu-pair")).toHaveCount(2);
  const r = pair(page, OLD);
  await expect(r).toContainText(`${tag} TOTAL SPANISH TOWN`);
  await expect(r.locator('.mu-mark[data-same="yes"]')).toHaveCount(2);
  if (!isPhone(page)) await expect(page.getByRole("img", { name: `0 of ${all} done` }).first()).toBeAttached();
  expect(sql("select count(*) from places.jaa_site where place_id is not null")).toBe("0");
  await noSideScroll(page);
  await bigEnough(page, ".mu-pair");
});

test("2. Match all with the same address: asks once, saves, moves on to Maybe, and my stations don't change", async ({ page }) => {
  const before = ours();
  await open(page);
  await seen(page, "Match 2 stations").click();
  const d = page.getByRole("dialog", { name: "Match 2 stations?" });
  await expect(d).toContainText("Your stations' names, pins and details stay as they are.");
  await d.getByRole("button", { name: "Cancel" }).click();
  await expect(d).toBeHidden();
  expect(linkedTo("TOTAL SPANISH TOWN")).toBe("none");
  await seen(page, "Match 2 stations").click();
  await page.keyboard.press("Escape");
  await expect(d).toBeHidden();
  await seen(page, "Match 2 stations").click();
  await d.getByRole("button", { name: "Match 2 stations" }).dblclick();
  await expect(page.getByText("Matched 2 stations.")).toBeVisible();
  await count(page, "Done", 2);
  await count(page, "Same", 0);
  await expect(tile(page, "Maybe")).toHaveAttribute("aria-pressed", "true");
  expect([linkedTo("TOTAL SPANISH TOWN"), linkedTo("NOWHERE SERVICE CENTRE")]).toEqual(["tc-jaa-old", "tc-jaa-far"]);
  expect(ours()).toBe(before);
});

test("3. Ticks: one can be left out, All works both ways, and a different brand starts unticked", async ({ page }) => {
  sql(`update places.jaa_site set company = 'INDEPENDENT' where id = '${siteId("NOWHERE SERVICE CENTRE")}'`);
  await open(page);
  await expect(page.getByLabel(`Match ${OLD}`)).toBeChecked();
  await expect(page.getByLabel(`Match ${FAR}`)).not.toBeChecked();
  await expect(pair(page, FAR).locator('.mu-mark[data-same="no"]')).toHaveText("Independent");
  await expect(seen(page, "Match 1 station")).toBeVisible();
  await page.getByLabel("All 2").check();
  await expect(seen(page, "Match 2 stations")).toBeVisible();
  await page.getByLabel("All 2").uncheck();
  await expect(seen(page, "Tick a station")).toBeDisabled();
  await page.getByLabel(`Match ${FAR}`).check();
  await seen(page, "Match 1 station").click();
  await page.getByRole("dialog").getByRole("button", { name: "Match 1 station" }).click();
  await expect(page.getByText("Matched 1 station.")).toBeVisible();
  expect([linkedTo("TOTAL SPANISH TOWN"), linkedTo("NOWHERE SERVICE CENTRE")]).toEqual(["none", "tc-jaa-far"]);
  await expect(page.locator(".mu-pair")).toHaveCount(1);
});

test("4. Someone else answers while the question is open: the rest still go through, and it says so", async ({ page }) => {
  await open(page);
  await seen(page, "Match 2 stations").click();
  link("NOWHERE SERVICE CENTRE", "tc-jaa-far");
  await page.getByRole("dialog").getByRole("button", { name: "Match 2 stations" }).click();
  await expect(page.getByText("Matched 1 station. 1 station changed and wasn't matched.")).toBeVisible();
  await count(page, "Done", 2);
});

test("4b. Someone else answered them all: the question closes and the reason shows", async ({ page }) => {
  await open(page);
  await seen(page, "Match 2 stations").click();
  link("NOWHERE SERVICE CENTRE", "tc-jaa-far");
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  await page.getByRole("dialog").getByRole("button", { name: "Match 2 stations" }).click();
  await expect(page.getByText("These changed while you were looking. Nothing was matched.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: /^Match \d/ })).toHaveCount(0);
  // ...and the same for one station at a time.
  await open(page, "&group=maybe&station=tc-jaa-gil");
  await benchIs(page, GIL);
  link("TOTAL GILMOUR DRIVE", "tc-jaa-gil");
  await bench(page).getByRole("button", { name: "Same station" }).click();
  await expect(page.getByText(/That station is already matched to|Someone already answered this station/)).toBeVisible();
  await count(page, "Maybe", 1);
});

test("5. The save fails: it says so, the question stays, and trying again works", async ({ page }) => {
  await open(page);
  await seen(page, "Match 2 stations").click();
  await page.route("**/admin/jaa/match", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Match 2 stations" }).click();
  await expect(d.getByRole("alert")).toContainText("Couldn't save");
  await page.unroute("**/admin/jaa/match");
  await d.getByRole("button", { name: "Match 2 stations" }).click();
  await expect(page.getByText("Matched 2 stations.")).toBeVisible();
});

test("6. Compare one from the list: both sides, prices, maps, and back again", async ({ page }) => {
  await open(page);
  await seen(page, `Compare ${OLD}`).click();
  await benchIs(page, OLD);
  await expect(page).toHaveURL(/station=tc-jaa-old/);
  const b = bench(page);
  await expect(b.getByText(`${tag} TOTAL SPANISH TOWN`)).toBeVisible();
  await expect(b.getByText("J$200.10")).toBeVisible();
  const num = b.getByRole("row").filter({ hasText: "umber" });
  await expect(num).toContainText("77A");
  await expect(num.locator('.mu-mark[data-same="yes"]')).toHaveCount(2);
  const maps = await b.locator('a[href*="google.com/maps"]').evaluateAll((a) => a.map((x) => [(x as HTMLAnchorElement).href, (x as HTMLAnchorElement).target]));
  expect(maps.at(-1)![0]).toContain("Old+Harbour+Road");
  expect(maps.every((m) => m[1] === "_blank")).toBe(true);
  if (isPhone(page)) expect(maps[0][0]).toContain("17.9971%2C-76.9601");
  else await expect(b.getByRole("img", { name: "Map with your pin" })).toBeVisible();
  await noSideScroll(page);
  await bigEnough(page, isPhone(page) ? ".fd-sheet" : ".mu-bench > :not(.mu-two)");
  await b.getByRole("button", { name: isPhone(page) ? "Back" : "Back to the list" }).click();
  await expect(page.locator(".mu-pair")).toHaveCount(2);
  await seen(page, `Compare ${OLD}`).click();
  await bench(page).getByRole("button", { name: "Same station" }).click();
  await expect(page.getByText(`${OLD} is matched.`)).toBeVisible();
  await benchIs(page, FAR);
  expect(linkedTo("TOTAL SPANISH TOWN")).toBe("tc-jaa-old");
});

test("7. Two to pick from: nothing can be saved until one is picked", async ({ page }) => {
  await open(page, "&group=maybe");
  await station(page, KEW);
  const b = bench(page);
  await expect(b.getByText("Which one is it?")).toBeVisible();
  await expect(b.locator(".mu-choice")).toHaveCount(2);
  await expect(b.getByRole("button", { name: "Same station" })).toBeDisabled();
  await pick(page, "KEW TWO").click();
  await noSideScroll(page);
  await b.getByRole("button", { name: "Same station" }).click();
  await expect(page.getByText(`${KEW} is matched.`)).toBeVisible();
  expect([linkedTo("KEW ONE LIMITED"), linkedTo("KEW TWO LIMITED")]).toEqual(["none", "tc-jaa-kew"]);
  await benchIs(page, GIL);
});

test("8. Not this one: it's never suggested again, unless I ask for it", async ({ page }) => {
  await open(page, "&group=maybe");
  await station(page, GIL);
  await bench(page).getByRole("button", { name: "Not this one" }).click();
  await expect(page.getByText(`Noted. ${GIL} isn't that one.`)).toBeVisible();
  await count(page, "Maybe", 1);
  await open(page, "&group=none");
  await station(page, GIL);
  await expect(bench(page).getByText("Find it in JAA's list")).toBeVisible();
  await seen(page, "Suggest the one you said no to again").click();
  await expect(page.getByText("They're back as suggestions.")).toBeVisible();
  await count(page, "Maybe", 2);
  await expect(bench(page).getByRole("button", { name: "Not this one" })).toBeVisible();
});

test("9. None of these: both are ruled out at once", async ({ page }) => {
  await open(page, "&group=maybe&station=tc-jaa-kew");
  await benchIs(page, KEW);
  await bench(page).getByRole("button", { name: "None of these" }).click();
  await expect(page.getByText(`Noted. ${KEW} isn't any of those.`)).toBeVisible();
  expect(sql("select count(*) from places.jaa_not_match where place_id = 'tc-jaa-kew'")).toBe("2");
  await count(page, "Maybe", 1);
});

test("10. Find it in JAA's list: filters come off, nothing found says so, and the one I pick is saved", async ({ page }) => {
  sql(`insert into places.jaa_not_match (place_id, site_id) select 'tc-jaa-far', id from places.jaa_site where station_name = '${tag} NOWHERE SERVICE CENTRE'`);
  await open(page, "&group=none&station=tc-jaa-far");
  await benchIs(page, FAR);
  const b = bench(page);
  await expect(b.locator(".mu-choice")).toHaveCount(1);
  await expect(b.getByRole("button", { name: "Same station" })).toBeDisabled();
  await b.getByLabel("Search JAA's list").fill("BULK 07");
  await expect(b.getByText("Nothing found. Remove a filter to look wider.")).toBeVisible();
  await b.getByRole("button", { name: "Remove Portland" }).click();
  await b.getByRole("button", { name: /^Remove Rubis/i }).click();
  await expect(b.locator(".mu-choice")).toHaveCount(1);
  await pick(page, "BULK 07").click();
  await expect(b.getByRole("button", { name: "Same station" })).toBeEnabled();
  // Changing the search drops a pick that is no longer on screen.
  await b.getByLabel("Search JAA's list").fill("BULK 08");
  await expect(pick(page, "BULK 08")).toBeVisible();
  await expect(b.getByRole("button", { name: "Same station" })).toBeDisabled();
  await b.getByLabel("Search JAA's list").fill("BULK");
  await expect(b.getByText("Showing 30 of 50. Type to narrow it down.")).toBeVisible();
  await noSideScroll(page);
  await pick(page, "BULK 08").click();
  await b.getByRole("button", { name: "Same station" }).click();
  await expect(page.getByText(`${FAR} is matched.`)).toBeVisible();
  expect(linkedTo("BULK 08")).toBe("tc-jaa-far");
});

test("11. The suggestion is wrong, but I can find the right one from there", async ({ page }) => {
  await open(page, "&group=maybe&station=tc-jaa-gil");
  await benchIs(page, GIL);
  const b = bench(page);
  await b.getByRole("button", { name: "Search JAA's list", exact: true }).click();
  await expect(b.getByText("Find it in JAA's list")).toBeVisible();
  await b.getByRole("button", { name: "Back to the suggestions" }).click();
  await expect(b.getByRole("button", { name: "Not this one" })).toBeVisible();
});

test("12. Not on JAA: it's done, shows in Done, and Undo brings it back", async ({ page }) => {
  const other = sql(`select name from places.place where place_type = 'gas_station' and status = 'verified' and duplicate_of is null and id not like 'tc-jaa-%' order by name limit 1`);
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  await open(page, "&group=none");
  await station(page, other);
  await bench(page).getByRole("button", { name: "Not on JAA" }).click();
  await expect(page.getByText(`${other} isn't on JAA.`)).toBeVisible();
  await count(page, "Done", 2);
  if (isPhone(page) && (await bench(page).isVisible())) await bench(page).getByRole("button", { name: "Back" }).click();
  await tile(page, "Done").click();
  await expect(page.locator(".mu-pair")).toHaveCount(2);
  if (width(page) > 1180) await expect(pair(page, OLD).locator(".mu-who")).toContainText("today");
  await noSideScroll(page);
  await bigEnough(page, ".mu-pair");
  await seen(page, "Not on JAA 1").click();
  await expect(page.locator(".mu-pair")).toHaveCount(1);
  await expect(page).toHaveURL(/show=not/);
  await seen(page, `Undo ${other}`).click();
  await expect(page.getByText(`Undone. ${other} is waiting again.`)).toBeVisible();
  await expect(page.getByText("No stations match these filters.")).toBeVisible();
  await seen(page, "All 1").click();
  await seen(page, `Undo ${OLD}`).click();
  await expect(page.getByText("Nothing matched yet")).toBeVisible();
  expect(linkedTo("TOTAL SPANISH TOWN")).toBe("none");
  await seen(page, "Go to Same address").click();
  await expect(page.locator(".mu-pair")).toHaveCount(2);
});

test("13. Skip for now, previous and next save nothing", async ({ page }) => {
  await open(page, "&group=maybe&station=tc-jaa-kew");
  await benchIs(page, KEW);
  await expect(bench(page).getByText("1 of 2")).toBeVisible();
  await expect(seen(page, "Previous station")).toBeDisabled();
  await bench(page).getByRole("button", { name: "Skip for now" }).click();
  await benchIs(page, GIL);
  await expect(seen(page, "Next station")).toBeDisabled();
  await seen(page, "Previous station").click();
  await benchIs(page, KEW);
  await seen(page, "Next station").click();
  await benchIs(page, GIL);
  expect(sql("select (select count(*) from places.jaa_not_match) + (select count(*) from places.jaa_not_listed) + (select count(*) from places.jaa_site where place_id is not null)")).toBe("0");
});

test("14. Everything done: a clear end, with the numbers and where to go next", async ({ page }) => {
  sql("insert into places.jaa_not_listed (place_id) select id from places.place where place_type = 'gas_station' and status = 'verified' and duplicate_of is null and id <> 'tc-jaa-old'");
  await open(page);
  await count(page, "Same", 1);
  await seen(page, "Match 1 station").click();
  await page.getByRole("dialog").getByRole("button", { name: "Match 1 station" }).click();
  await expect(page.getByText("All your stations are done")).toBeVisible();
  await expect(page.locator(".mu-sum")).toContainText(`1Matched${total() - 1}Not on JAA55Other JAA stations`);
  await noSideScroll(page);
  await seen(page, "See what's matched").click();
  await expect(pair(page, OLD)).toBeVisible();
  await page.goBack().catch(() => null);
  await open(page);
  await seen(page, "See JAA's other stations").click();
  await expect(page).toHaveURL(/view=stations/);
  await expect(page.locator(".jl-row").first()).toBeVisible();
});

test("15. Search my stations, and clear it", async ({ page }) => {
  await open(page);
  if (isPhone(page)) await seen(page, "Search").click();
  const box = page.getByLabel("Search your stations").filter({ visible: true });
  await box.fill("rubis nowhere");
  await expect(page.locator(".mu-pair")).toHaveCount(1);
  await expect(seen(page, "Match 1 station")).toBeVisible();
  await expect(page).toHaveURL(/q=rubis/);
  await box.fill("nothing like this");
  await expect(page.locator(".mu-pair")).toHaveCount(0);
  await seen(page, /Reset|Clear/).first().click();
  await expect(page.locator(".mu-pair")).toHaveCount(2);
});

test("16. A reload keeps my place; the switch and older links still work", async ({ page }) => {
  await open(page, "&group=maybe&station=tc-jaa-gil");
  await benchIs(page, GIL);
  await page.reload();
  await benchIs(page, GIL);
  // Answered since: the saved address opens it where it is now.
  await open(page, "&group=same&station=tc-jaa-gil");
  await benchIs(page, GIL);
  await open(page);
  await page.getByRole("tab", { name: "JAA's other stations" }).click();
  await expect(page.locator(".jl-row").first()).toBeVisible();
  await page.getByRole("tab", { name: "Prices" }).click();
  await expect(page).toHaveURL(/view=prices/);
  await page.getByRole("tab", { name: "Match up" }).click();
  await expect(page.locator(".mu-pair")).toHaveCount(2);
  await open(page, `&status=all&site=${siteId("BULK 02")}`);
  await expect(page.getByRole("dialog").getByRole("heading", { level: 2 })).toContainText("BULK 02");
});

test("17. JAA drops a station I matched: it waits again and says what it was", async ({ page }) => {
  link("TOTAL SPANISH TOWN", "tc-jaa-old");
  const next = report(tag, 1).filter((r) => !r.station.includes("SPANISH TOWN"));
  next.push({ ...next[0], station: `${tag} BRAND NEW`, address: "1 NEW ROAD" }, { ...report(tag, 1)[2], station: `${tag} BRAND NEW`, address: "1 NEW ROAD" });
  expect(saveReport(next)).toBe("saved");
  await open(page, "&group=none&station=tc-jaa-old");
  await benchIs(page, OLD);
  await expect(bench(page).getByText(`JAA no longer lists ${tag} TOTAL SPANISH TOWN, which this was matched to.`)).toBeVisible();
  await bench(page).getByRole("button", { name: "Not on JAA" }).click();
  await expect(page.getByText(`${OLD} isn't on JAA.`)).toBeVisible();
  expect(linkedTo("TOTAL SPANISH TOWN")).toBe("none");
});

test("18. Loading, can't load, no file yet, no stations and offline each say so", async ({ page }) => {
  const url = "**/admin/jaa/match";
  await page.route(url, async (r) => {
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.fulfill({ status: 500, json: { error: "x" } });
  });
  await page.goto("/?page=fuel-jaa");
  await expect(page.getByLabel("Loading the JAA list")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Couldn't load your stations")).toBeVisible({ timeout: 40_000 });
  await page.unroute(url);
  await seen(page, "Try again").click();
  await expect(page.locator(".mu-pair")).toHaveCount(2);

  await page.route(url, (r) => r.fulfill({ json: { read: false, others: 0, rows: [] } }));
  await page.reload();
  await expect(page.getByText("No JAA prices yet", { exact: true })).toBeVisible();
  await expect(seen(page, "Upload prices").last()).toBeVisible();
  await page.unroute(url);
  await page.route(url, (r) => r.fulfill({ json: { read: true, others: 3, rows: [] } }));
  await page.reload();
  await expect(page.getByText("No verified stations yet")).toBeVisible();
  await page.unroute(url);

  await open(page);
  await expect(page.locator(".mu-pair")).toHaveCount(2);
  await page.context().setOffline(true);
  await expect(page.getByText(/offline/i).first()).toBeVisible();
  await seen(page, "Match 2 stations").click();
  await page.getByRole("dialog").getByRole("button", { name: "Match 2 stations" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.context().setOffline(false);
  await page.getByRole("dialog").getByRole("button", { name: "Match 2 stations" }).click();
  await expect(page.getByText("Matched 2 stations.")).toBeVisible();
});

test("19. A failed answer and a failed search stay on the station", async ({ page }) => {
  await open(page, "&group=maybe&station=tc-jaa-gil");
  await benchIs(page, GIL);
  const b = bench(page);
  await page.route("**/admin/jaa/match/**", (r) => r.fulfill({ status: 500, json: { error: "Couldn't save. Nothing was changed." } }));
  await b.getByRole("button", { name: "Not this one" }).click();
  await expect(b.getByRole("alert")).toContainText("Nothing was changed");
  await benchIs(page, GIL);
  await b.getByRole("button", { name: "Search JAA's list", exact: true }).click();
  await expect(b.getByText("Couldn't search JAA's list.")).toBeVisible();
  await page.unroute("**/admin/jaa/match/**");
  await b.getByRole("button", { name: "Try again" }).click();
  await expect(b.locator(".mu-choice").first()).toBeVisible();
});

test("20. Someone who can only look: the server refuses every answer", async ({ page }) => {
  await page.goto("/?page=fuel-jaa");
  const t = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-") && k.endsWith("-auth-token")) return JSON.parse(localStorage.getItem(k) || "{}").access_token || "";
    return "";
  });
  const role = (name: string) =>
    sql(`delete from platform.user_roles where user_id = '${OWNER}' and scope_type = 'global';
      insert into platform.user_roles (user_id, role_id, scope_type, status) select '${OWNER}', id, 'global', 'active' from platform.roles where name = '${name}';`);
  const post = (path: string, data: object) => page.request.post(`${TESTCOPY_API}/functions/v1/explorer/admin/jaa/${path}`, { headers: { Authorization: `Bearer ${t}` }, data });
  role("platform_analyst");
  try {
    expect((await post("match", { pairs: [{ place: "tc-jaa-old", site: siteId("TOTAL SPANISH TOWN") }] })).status()).toBe(403);
    for (const a of ["no", "again", "not-listed", "undo"]) expect((await post(`match/tc-jaa-old/${a}`, {})).status(), a).toBe(403);
  } finally {
    role("platform_owner");
  }
  expect((await page.request.get(`${TESTCOPY_API}/functions/v1/explorer/admin/jaa/match`)).status()).toBe(401);
  expect((await post("match/not-a-station/not-listed", {})).status()).toBe(409);
  expect(linkedTo("TOTAL SPANISH TOWN")).toBe("none");
});

test("20b. ...and on screen: both sides show, with nothing to tick or answer", async ({ page }) => {
  // The server lets no analyst in yet (see dominion-fuel-server-rules.spec.ts), so only the screen is told the role.
  await page.addInitScript(() => {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith("sb-") || !k.endsWith("-auth-token")) continue;
      const s = JSON.parse(localStorage.getItem(k)!);
      s.user.app_metadata = { provider: "email", role: "platform_analyst" };
      s.user.user_metadata = {};
      localStorage.setItem(k, JSON.stringify(s));
    }
  });
  await open(page);
  await expect(page.locator(".mu-pair")).toHaveCount(2);
  await expect(page.locator(".mu-tick")).toHaveCount(0);
  await expect(seen(page, /^Match \d|Tick a station/)).toHaveCount(0);
  await seen(page, `Compare ${OLD}`).click();
  await benchIs(page, OLD);
  await expect(bench(page).getByRole("button", { name: /Same station|Not this one|Skip|Search/ })).toHaveCount(0);
  await noSideScroll(page);
});

test("21. A long list: pages on a wide screen, one list on phone, and All ticks every page", async ({ page }) => {
  const many = Array.from({ length: 28 }, (_x, i) => i + 1);
  sql(`insert into places.place (id, place_type, name, brand_id, address, parish, lat, lng, status, pin_state, geofence_m, verified_at)
    select 'tc-jaa-pg-' || n, 'gas_station', 'TC JAA Added Page ' || lpad(n::text, 2, '0'), (select id from places.brand where slug = 'rubis'), n || ' Pager Road', 'Trelawny', 18.3 + n * 0.005, -77.6, 'verified', 'confirmed', 60, now() from generate_series(1, 28) n;`);
  const rows = report(tag, 1);
  for (const n of many) rows.push({ company: "RUBIS", station: `${tag} PAGE ${n}`, address: `${n} PAGER ROAD`, parish: "Trelawny", fuel: "E10 - 87", price: 200, date: rows[0].date });
  expect(saveReport(rows)).toBe("saved");
  try {
    await open(page);
    await count(page, "Same", 30);
    if (isPhone(page)) await expect(page.locator(".mu-pair")).toHaveCount(30);
    else {
      await expect(page.locator(".mu-pair")).toHaveCount(25);
      await expect(page.getByText("Showing 1–25 of 30")).toBeVisible();
      await seen(page, "Next").click();
      await expect(page.locator(".mu-pair")).toHaveCount(5);
    }
    await expect(seen(page, "Match 30 stations")).toBeInViewport();
    await seen(page, "Match 30 stations").click();
    await page.getByRole("dialog").getByRole("button", { name: "Match 30 stations" }).click();
    await expect(page.getByText("Matched 30 stations.")).toBeVisible({ timeout: 15_000 });
    expect(sql("select count(*) from places.jaa_site where place_id is not null")).toBe("30");
  } finally {
    undoAll();
    sql("delete from places.place where id like 'tc-jaa-pg-%';");
  }
});

test("22. Phone: the menu holds Upload prices, and the main button stays in reach", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await open(page);
  await expect(seen(page, "Match 2 stations")).toBeInViewport();
  await seen(page, "More JAA actions").click();
  await page.getByRole("menuitem", { name: "Upload prices" }).click();
  await expect(page.getByRole("dialog", { name: "Upload JAA prices" })).toBeVisible();
});

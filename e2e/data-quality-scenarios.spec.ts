import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
import { setDark, sql } from "./placesChecks";
import { CAR, GONE, NOTE, PART, TWINS, clearQuality, fitsOf, overview, seedQuality, trustOf } from "./dataQualityFixture";

/** Every path on the Data quality page. Made-up cars and parts on the test copy (e2e/dataQualityFixture.ts). */
const API = "**/admin/catalog/vehicle-quality";
async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.goto(`/?page=catalog-quality${query}`);
  await expect(page.getByTestId("quality-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("quality-loading")).toHaveCount(0, { timeout: 30_000 });
}
async function look(page: Page, info: TestInfo, name: string) {
  await page.waitForTimeout(500);
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/${info.project.name}-${name}.png`, fullPage: !name.startsWith("w-") });
  await expectGoodLook(page, info, name);
}
const b = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).and(page.locator(":visible"));
const back = (page: Page) => b(page, /^Back( to Vehicles)?$/).first();
const card = (page: Page, text: string) => page.getByTestId("quality-part").filter({ hasText: text });
const tab = (page: Page, name: RegExp) => page.getByRole("group", { name: "What to show" }).getByRole("button", { name });
const search = async (page: Page, text: string) => {
  const box = page.getByTestId("quality-search").and(page.locator(":visible"));
  if (isPhone(page) && !(await box.count())) await b(page, "Search").click();
  await box.fill(text);
};
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const undo = (page: Page, text: string | RegExp) => toast(page, text).getByRole("button", { name: "Undo" }).click();

// Looking only can run side by side; "@saves" one at a time (QUALITY_LOADED=load leaves the data in at the end; =1 skips loading and clearing).
const loaded = process.env.QUALITY_LOADED;
test.beforeAll(() => { if (loaded !== "1") seedQuality(); });
test.afterAll(() => { if (!loaded) clearQuality(); });

for (const dark of [false, true]) {
  const mode = dark ? "dark" : "light";
  test(`1${dark ? "b" : "a"}. every screen looks right (${mode})`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await open(page, "", dark);
    await expect(page.getByTestId("quality-problem-parts")).toBeVisible();
    await look(page, info, `home-${mode}`);
    await b(page, /checks? passed/).click();
    await look(page, info, `w-passed-${mode}`);
    await open(page, "&tab=missing", dark);
    await look(page, info, `missing-${mode}`);
    await open(page, "&view=parts", dark);
    await look(page, info, `parts-${mode}`);
    await open(page, `&view=parts&open=${PART.together}`, dark);
    await look(page, info, `w-confirm-${mode}`);
    await open(page, `&view=parts&open=${PART.mixed}`, dark);
    await look(page, info, `w-confirm-mixed-${mode}`);
    await open(page, "&view=gone", dark);
    await look(page, info, `gone-${mode}`);
    await b(page, /^Remove all/).click();
    await look(page, info, `w-remove-${mode}`);
    await open(page, "&view=twice", dark);
    await look(page, info, `twice-${mode}`);
    await open(page, `&view=twice&open=${TWINS.differ[1]}`, dark);
    await look(page, info, `w-join-${mode}`);
    await open(page, "&view=gap&gap=manual", dark);
    await look(page, info, `gap-${mode}`);
    await open(page, "&view=gap&gap=manual&make=Toyota", dark);
    await look(page, info, `maker-${mode}`);
    await open(page, "&view=in-use", dark);
    await look(page, info, `in-use-${mode}`);
    await open(page, "&view=makers", dark);
    await look(page, info, `makers-${mode}`);
  });
}

test("2. the home says what the database says, in plain words", async ({ page }) => {
  await open(page);
  const { fix, gaps } = overview();
  for (const [id, n] of [["parts", fix.parts], ["gone", fix.gone], ["twice", fix.twice], ["in-use", fix.inUse], ["makers", fix.makers]] as const) await expect(page.getByTestId(`quality-problem-${id}`)).toContainText(String(n));
  await expect(page.getByTestId("quality-problem-parts")).toContainText(`On ${fix.partCars} cars`);
  await expect(page.getByTestId("quality-problem-gone")).toContainText("9 fits point at nothing");
  const wrong = await page.getByTestId("quality-problems").getByRole("listitem").count();
  await expect(tab(page, /^To fix/)).toContainText(String(wrong));
  await expect(b(page, `${8 - wrong} checks passed`).or(b(page, /1 check passed/))).toBeVisible();
  await tab(page, /^Missing/).click();
  await expect(page).toHaveURL(/tab=missing/);
  for (const id of ["manual", "years", "frame", "parts", "numbers"]) await expect(page.getByTestId(`quality-gap-${id}`)).toContainText(`${gaps[id].have} of ${gaps[id].of} cars`);
  await expect(page.locator("main")).not.toContainText(/engine|version|normali|heatmap|cron|UTC|telemetry|audit/i);
});

test("3. each card opens its list and Back returns", async ({ page }) => {
  await open(page);
  for (const [id, title] of [["parts", "Parts to check"], ["gone", "Parts that are gone"], ["twice", "Same car twice"], ["in-use", "Cars not in their manual"], ["makers", "Makers not updated"]]) {
    await page.getByTestId(`quality-problem-${id}`).getByRole("button").click();
    await expect(page.getByRole("heading", { level: 1, name: title }).and(page.locator(":visible"))).toBeVisible();
    await back(page).click();
    await expect(page.getByTestId("quality-problems")).toBeVisible();
  }
  await back(page).click();
  await expect(page).toHaveURL(/page=vehicles-home/);
});

test("4. opened from a link, Back still goes up one level; the browser's Back works too", async ({ page }) => {
  await open(page, `&view=parts&open=${PART.together}`);
  await b(page, "Cancel").click();
  await expect(page.getByTestId("quality-confirm")).toHaveCount(0);
  await back(page).click();
  await expect(page.getByTestId("quality-problems")).toBeVisible();
  await page.getByTestId("quality-problem-parts").getByRole("button").click();
  await card(page, "Zq front brake pad set").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("quality-confirm")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("quality-confirm")).toHaveCount(0);
  await expect(page.getByTestId("quality-parts")).toBeVisible();
});

test("5. search a part, a number or a car; nothing found; clear", async ({ page }) => {
  await open(page, "&view=parts");
  await search(page, "ZQ04495");
  await expect(page.getByTestId("quality-part")).toHaveCount(1);
  await search(page, "materia pad");
  await expect(card(page, "Zq front brake pad set")).toBeVisible();
  await search(page, "zzzz");
  await expect(page.getByTestId("pdb-no-match")).toBeVisible();
  await page.getByTestId("pdb-no-match").getByRole("button").click();
  await expect(card(page, "Zq front brake pad set")).toBeVisible();
});

test("6. a long list keeps coming", async ({ page }) => {
  await open(page, "&view=parts");
  await expect.poll(async () => { await page.mouse.wheel(0, 6000); await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); return page.getByTestId("quality-part").count(); }, { timeout: 20_000 }).toBe(overview().fix.parts);
});

test("7. one reason: all ticked. Different reasons: none ticked, each says why", async ({ page }) => {
  await open(page, `&view=parts&open=${PART.together}`);
  const win = page.getByTestId("quality-confirm");
  await expect(win.getByRole("checkbox", { checked: true })).toHaveCount(7);
  await win.getByRole("button", { name: "Clear" }).click();
  await expect(win.getByRole("button", { name: "Tick the right cars" })).toBeDisabled();
  await win.getByRole("button", { name: "Tick all" }).click();
  await expect(win.getByRole("button", { name: "Confirm 7 cars" })).toBeEnabled();
  await expect(win.getByLabel("Your note", { exact: true })).toHaveValue(NOTE);
  await open(page, `&view=parts&open=${PART.mixed}`);
  await expect(win.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(win).toContainText("Custom G only.");
  await expect(win).toContainText("The website is not on your trusted list");
  await expect(win.getByLabel("Your note", { exact: true })).toHaveCount(0);
});

test("8. the pencil opens this part on that car, and Back returns to the window", async ({ page }) => {
  await open(page, `&view=parts&open=${PART.together}`);
  await b(page, "Change or remove it on Toyota Zq Roomy M900A").click();
  await expect(page).toHaveURL(new RegExp(`page=parts-catalog.*car=${CAR[5]}`));
  await expect(page.getByTestId("fp-part-page")).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(page.getByTestId("quality-confirm")).toBeVisible();
});

test("9. confirm some cars, keep the note, then undo", { tag: "@saves" }, async ({ page }) => {
  await open(page, "&view=parts");
  await card(page, "Zq front brake pad set").getByRole("button", { name: "Confirm" }).click();
  const win = page.getByTestId("quality-confirm");
  await win.getByRole("checkbox", { name: /Tank/ }).click();
  await win.getByRole("button", { name: "Confirm 6 cars" }).click();
  await expect(win).toHaveCount(0);
  await expect(toast(page, "Confirmed for 6 cars")).toBeVisible();
  expect(trustOf(PART.together)).toBe(`confirmed:${NOTE} | needs_checking:${NOTE}`);
  await expect(card(page, "Zq front brake pad set")).toContainText("Zq Tank");
  await expect(card(page, "Zq front brake pad set")).not.toContainText("Demio");
  await undo(page, "Confirmed for 6 cars");
  await expect(toast(page, "Back in Parts to check")).toBeVisible();
  await expect(card(page, "Zq front brake pad set")).toContainText("Demio");
  expect(trustOf(PART.together)).toBe(`needs_checking:${NOTE}`);
});

test("10. empty the note while confirming; the part leaves the list and the count drops", { tag: "@saves" }, async ({ page }) => {
  const before = overview().fix.parts;
  await open(page, `&view=parts&open=${PART.together}`);
  await page.getByLabel("Your note", { exact: true }).fill("");
  await b(page, "Confirm 7 cars").click();
  await expect(card(page, "Zq front brake pad set")).toHaveCount(0);
  expect(trustOf(PART.together)).toBe("confirmed:");
  await back(page).click();
  await expect(page.getByTestId("quality-problem-parts")).toContainText(String(before - 1));
  await undo(page, "Confirmed for 7 cars");
  await expect(page.getByTestId("quality-problem-parts")).toContainText(String(before));
  expect(trustOf(PART.together)).toBe(`needs_checking:${NOTE}`);
});

test("11. confirming fails: the window stays, says so, and nothing changed", { tag: "@saves" }, async ({ page, context }, info) => {
  await open(page, `&view=parts&open=${PART.together}`);
  await page.route(`${API}/fits/confirm`, (r) => r.fulfill({ status: 500, json: { error: "Could not confirm. Nothing was changed." } }));
  await b(page, "Confirm 7 cars").click();
  await expect(page.getByTestId("quality-confirm").getByRole("alert")).toContainText("Nothing was changed");
  await look(page, info, "w-confirm-failed");
  await page.unroute(`${API}/fits/confirm`);
  await context.setOffline(true);
  await b(page, "Confirm 7 cars").click();
  await expect(page.getByTestId("quality-confirm").getByRole("alert")).toContainText("No connection");
  await context.setOffline(false);
  expect(trustOf(PART.together)).toBe(`needs_checking:${NOTE}`);
});

test("12. someone else confirmed it first: no error, no double", { tag: "@saves" }, async ({ page }) => {
  await open(page, `&view=parts&open=${PART.site}`);
  sql(`update part_listing set trust='confirmed', trust_set_by='owner', trust_reason=null where interchange_group_id='${PART.site}'`);
  await b(page, "Confirm 1 car").click();
  await expect(toast(page, "Already confirmed")).toBeVisible();
  await expect(card(page, "Zq oil filter")).toHaveCount(0);
  sql(`update part_listing set trust_set_by='auto' where interchange_group_id='${PART.site}'`);
});

test("12b. some were confirmed by someone else meanwhile: the message gives the real number", { tag: "@saves" }, async ({ page }) => {
  await open(page, `&view=parts&open=${PART.together}`);
  await expect(b(page, "Confirm 7 cars")).toBeEnabled();
  sql(`update part_listing set trust='confirmed' where interchange_group_id='${PART.together}' and vehicle_catalog_id in ('${CAR[0]}','${CAR[1]}')`);
  await b(page, "Confirm 7 cars").click();
  await undo(page, "Confirmed for 5 cars");
  await expect(toast(page, "Back in Parts to check")).toBeVisible();
  sql(`update part_listing set trust='needs_checking', trust_set_by='owner', trust_reason='${NOTE}' where interchange_group_id='${PART.together}'`);
});

test("12c. taken off a car on its own page: back here the car is gone at once", { tag: "@saves" }, async ({ page }) => {
  await open(page, `&view=parts&open=${PART.together}`);
  await b(page, "Change or remove it on Toyota Zq Roomy M900A").click();
  await expect(page.getByTestId("fp-part-page")).toBeVisible({ timeout: 30_000 });
  sql(`update part_listing set trust='confirmed' where interchange_group_id='${PART.together}' and vehicle_catalog_id='${CAR[5]}'`);
  await page.goBack();
  await expect(b(page, "Confirm 6 cars")).toBeVisible();
  await expect(page.getByTestId("quality-confirm")).not.toContainText("Zq Roomy");
  sql(`update part_listing set trust='needs_checking', trust_set_by='owner', trust_reason='${NOTE}' where interchange_group_id='${PART.together}'`);
});

test("12d. no connection while joining or matching: plain words, nothing changed", { tag: "@saves" }, async ({ page, context }) => {
  await open(page, `&view=twice&open=${TWINS.differ[1]}`);
  await context.setOffline(true);
  await page.getByTestId("quality-join").getByRole("button", { name: "Join" }).click();
  await expect(page.getByTestId("quality-join")).toContainText("No connection. Nothing was changed.");
  await context.setOffline(false);
  await page.route("**/admin/auto-match/run-audit", (r) => r.fulfill({ status: 500, json: { error: "canceling statement due to statement timeout" } }));
  await open(page);
  await page.locator("main [aria-haspopup=\"menu\"]:visible, header [aria-haspopup=\"menu\"]:visible").last().click();
  await page.getByRole("menuitem", { name: "Match parts now" }).or(b(page, "Match parts now")).first().click();
  await expect(page.getByText("The parts were not matched. Try again.").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("statement");
});

test("13. remove one lost part, undo it, then remove all", { tag: "@saves" }, async ({ page }) => {
  await open(page, "&view=gone");
  await expect(page.getByTestId("quality-gone-part")).toHaveCount(3);
  await page.getByTestId("quality-gone-part").first().getByRole("button", { name: "Remove" }).click();
  const ask = page.getByTestId("quality-remove");
  await expect(ask).toContainText("Remove 4 fits?");
  await ask.getByRole("button", { name: "Keep" }).click();
  expect(fitsOf(GONE[0])).toBe(4);
  await page.getByTestId("quality-gone-part").first().getByRole("button", { name: "Remove" }).click();
  await ask.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("quality-gone-part")).toHaveCount(2);
  expect(fitsOf(GONE[0])).toBe(0);
  await undo(page, "4 fits removed");
  await expect(page.getByTestId("quality-gone-part")).toHaveCount(3);
  expect(fitsOf(GONE[0])).toBe(4);
  await b(page, "Remove all 3").click();
  await expect(ask).toContainText("Remove 9 fits?");
  await ask.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("pdb-empty")).toContainText("Every fit has its part.");
  expect(GONE.map(fitsOf)).toEqual([0, 0, 0]);
  await undo(page, "9 fits removed");
  await expect(page.getByTestId("quality-gone-part")).toHaveCount(3);
});

test("14. join two cars, undo from the message and from Joined, then keep both", { tag: "@saves" }, async ({ page }) => {
  const live = () => sql(`select count(*) from vehicle_catalog_live where id in ('${TWINS.differ.join("','")}')`);
  await open(page, "&view=twice");
  const pair = page.getByTestId("quality-double").filter({ hasText: "Zq Prius" });
  await expect(pair.getByTestId("quality-differs")).toContainText("195/60R17");
  await expect(pair.getByTestId("quality-differs")).toContainText("Blank");
  await expect(page.getByTestId("quality-double").filter({ hasText: "Zq Dyna" })).toContainText("Everything is the same");
  await pair.getByRole("button", { name: "Join" }).click();
  await page.getByTestId("quality-join").getByRole("button", { name: "Cancel" }).click();
  expect(live()).toBe("2");
  await pair.getByRole("button", { name: "Join" }).click();
  await page.getByTestId("quality-join").getByRole("button", { name: "Join" }).click();
  await expect(pair).toHaveCount(0);
  expect(live()).toBe("1");
  await undo(page, "Joined into one car");
  await expect(pair).toBeVisible();
  await pair.getByRole("button", { name: "Join" }).click();
  await page.getByTestId("quality-join").getByRole("button", { name: "Join" }).click();
  await expect(pair).toHaveCount(0);
  const which = page.getByRole("group", { name: "Which pairs" });
  await which.getByRole("button", { name: /^Joined/ }).click();
  await page.getByTestId("quality-joined").getByRole("listitem").filter({ hasText: "Zq Prius" }).getByRole("button", { name: "Undo" }).click();
  await which.getByRole("button", { name: /^To decide/ }).click();
  await expect(pair).toBeVisible();
  expect(live()).toBe("2");
  await pair.getByRole("button", { name: "Different cars" }).click();
  await page.getByTestId("quality-apart").getByRole("button", { name: "Keep both" }).click();
  await expect(pair).toHaveCount(0);
  expect(live()).toBe("2");
  sql(`delete from catalog_not_same_car where car_a::text like 'da7a00%'`);
});

test("15. a gap: makers, one maker's models, the model's page, and back", async ({ page }) => {
  await open(page, "&tab=missing");
  await page.getByTestId("quality-gap-manual").click();
  await expect(page.getByTestId("quality-makers")).toBeVisible();
  await expect(page.getByTestId("quality-gap-top")).toContainText("cars have a manual");
  await search(page, "merc");
  await expect(page.getByTestId("quality-maker")).toHaveCount(1);
  await search(page, "suzuk");
  await page.getByTestId("quality-maker").click();
  await page.getByTestId("quality-model").filter({ hasText: "Zq Swift" }).click();
  await expect(page).toHaveURL(/page=motor-vehicles&v=model&make=Suzuki&model=Zq\+Swift/);
  await expect(page.getByText("ZC72S").first()).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(page.getByTestId("quality-models")).toBeVisible();
  await back(page).click();
  await expect(page.getByTestId("quality-makers")).toBeVisible();
  await back(page).click();
  await expect(page.getByTestId("quality-gaps")).toBeVisible();
});

test("16. what fills a gap is one tap away", async ({ page }) => {
  for (const [gap, name, url] of [["manual", "Open Manuals", /maintenance-templates&tab=manuals/], ["frame", "Open Manuals", /maintenance-templates/], ["parts", "Add parts", /parts-catalog&tab=add-parts/]] as const) {
    await open(page, `&view=gap&gap=${gap}`);
    await b(page, name).click();
    await expect(page).toHaveURL(url);
  }
  await open(page, "&view=gap&gap=numbers");
  await expect(page.getByTestId("quality-makers")).toBeVisible();
});

test("17. a maker that didn't update: try again, and no technical text", { tag: "@saves" }, async ({ page }) => {
  await open(page, "&view=makers");
  await expect(page.getByTestId("quality-late")).toContainText("Zqmaker");
  await expect(page.locator("main")).not.toContainText("secret technical text");
  await page.getByTestId("quality-late").getByRole("listitem").filter({ hasText: "Zqmaker" }).getByRole("button", { name: "Try again" }).click();
  await expect(toast(page, "Zqmaker is first in line")).toBeVisible();
  await expect(page.getByTestId("quality-late").filter({ hasText: "Zqmaker" })).toHaveCount(0);
  sql("insert into catalog_sync_job (make_key,why,attempts,last_error,run_after) values ('zqmaker','test',4,'secret technical text',now()+interval '1 hour') on conflict (make_key) do update set attempts=4, waiting=true, run_after=excluded.run_after");
});

test("18. part matching: off can be turned on, late can be run again", async ({ page }) => {
  let state = "off";
  await page.route(`${API}/overview`, async (r) => { const res = await r.fetch(); const j = await res.json(); j.matching = { state, lastAt: null }; await r.fulfill({ response: res, json: j }); });
  await page.route("**/platform-feature-flags/parts_auto_match_enabled", async (r) => { state = "late"; await r.fulfill({ json: { ok: true } }); });
  await page.route("**/admin/auto-match/run-audit", async (r) => { state = "ok"; await r.fulfill({ json: { ok: true } }); });
  await open(page);
  const box = page.getByTestId("quality-problem-matching");
  await expect(box).toContainText("Part matching is off");
  await box.getByRole("button", { name: "Turn on" }).click();
  await expect(box).toContainText("Part matching didn't run");
  await box.getByRole("button", { name: "Run again" }).click();
  await expect(box).toHaveCount(0);
});

test("19. nothing wrong at all, and every empty list", async ({ page }, info) => {
  await page.route(`${API}/overview`, async (r) => { const res = await r.fetch(); const j = await res.json(); for (const k of Object.keys(j.fix)) j.fix[k] = 0; j.matching.state = "ok"; for (const k of Object.keys(j.gaps)) j.gaps[k] = { have: 13, of: 13, missing: 0 }; await r.fulfill({ response: res, json: j }); });
  for (const path of ["fits", "gone", "in-use", "makers"]) await page.route(`${API}/${path}`, (r) => r.fulfill({ json: [] }));
  await page.route(`${API}/gap?*`, (r) => r.fulfill({ json: [] }));
  await page.route("**/vehicle-ledger/doubles", (r) => r.fulfill({ json: { doubles: [], joined: [] } }));
  await open(page);
  await expect(page.getByTestId("quality-all-good")).toContainText("Nothing to fix");
  await expect(b(page, "8 checks passed")).toBeVisible();
  await look(page, info, "all-good");
  await tab(page, /^Missing/).click();
  await expect(page.getByTestId("quality-gap-manual")).toContainText("Nothing missing");
  for (const view of ["parts", "gone", "twice", "twice&joined=1", "in-use", "makers", "gap&gap=years"]) {
    await open(page, `&view=${view}`);
    await expect(page.getByTestId("pdb-empty")).toBeVisible();
    await look(page, info, `empty-${view.replace(/\W/g, "-")}`);
  }
});

test("20. loading, then failed, then Try again works on every screen", async ({ page }, info) => {
  for (const [view, path] of [["", "vehicle-quality/overview"], ["parts", "vehicle-quality/fits"], ["gone", "vehicle-quality/gone"], ["twice", "vehicle-ledger/doubles"], ["gap", "vehicle-quality/gap?*"], ["makers", "vehicle-quality/makers"], ["in-use", "vehicle-quality/in-use"]]) {
    let down = true;
    await page.route(`**/${path}`, async (r) => { if (down) { await new Promise((ok) => setTimeout(ok, 300)); await r.fulfill({ status: 500, json: { error: "test" } }); } else await r.continue(); });
    await page.goto(`/?page=catalog-quality${view ? `&view=${view}` : ""}`);
    await expect(page.getByTestId("quality-loading")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("pdb-error")).toBeVisible({ timeout: 40_000 });
    if (!view) await look(page, info, "failed");
    down = false;
    await page.getByTestId("pdb-error").getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("pdb-error")).toHaveCount(0);
    await page.unroute(`**/${path}`);
  }
});

test("21. staff who aren't the owner can look, not change", { tag: "@saves" }, async ({ browser, baseURL }, info) => {
  const state = `test-results/.dominion-testcopy-analyst-${info.project.name}.json`;
  await signInAs("dominionAnalyst", baseURL!, state);
  const context = await browser.newContext({ storageState: state, viewport: info.project.use.viewport, baseURL });
  const page = await context.newPage();
  await open(page, `&view=parts&open=${PART.together}`);
  await expect(page.getByTestId("quality-confirm").getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByTestId("quality-confirm").getByRole("button", { name: /Confirm/ })).toHaveCount(0);
  await open(page, "&view=gone");
  await expect(page.getByTestId("quality-gone-part")).toHaveCount(3);
  await expect(page.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await open(page, `&view=twice&open=${TWINS.differ[1]}`);
  await expect(page.getByTestId("quality-twice")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Join$|Different/ })).toHaveCount(0);
  await expect(page.getByTestId("quality-join")).toHaveCount(0);
  await open(page, "&view=makers");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await context.close();
});

test("22. the doors in: Vehicles home, and signed out and back", async ({ page, browser, baseURL }) => {
  await page.goto("/?page=vehicles-home");
  await page.getByRole("button", { name: /Data quality/ }).and(page.locator("main *")).first().click();
  await expect(page.getByTestId("quality-page")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId("quality-problems")).toBeVisible({ timeout: 30_000 });
  const out = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const stranger = await out.newPage();
  await stranger.goto("/?page=catalog-quality");
  await stranger.waitForTimeout(3000);
  await expect(stranger.getByTestId("quality-page")).toHaveCount(0);
  await out.close();
});

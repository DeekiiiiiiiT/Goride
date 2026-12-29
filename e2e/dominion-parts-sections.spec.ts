import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
import { CAR_URL, ROOMY, SECTIONS, amayamaPage, clearCatalogue, readBrakesPage, sectionId, yoshiPage } from "./partsCatalogueFixture";
import { sql } from "./placesChecks";
import { TESTCOPY_API, TESTCOPY_PORTS } from "./testcopySlot";

/**
 * Dominion car page by catalogue section, like Amayama and YoshiParts (docs/plans/parts-catalogue-layout.md §11).
 * Made-up pages on the fake Roomy; drawings go to the test copy's own file store. The car is put back at the end.
 */
test.describe.configure({ mode: "serial" });
const FILES = `http://127.0.0.1:${TESTCOPY_PORTS.dominion + 9}`;
const broken = (page: Page, on: boolean) => page.request.post(`${FILES}/${on ? "fail" : "ok"}`, { data: "catalogue-drawings" });

const main = (page: Page) => page.getByTestId("fp-car-main").or(page.getByTestId("fp-car-main-phone")).or(page.getByTestId("fp-set-up-add")).or(page.getByTestId("fp-section-add")).filter({ visible: true }).first();
const card = (page: Page, name: string) => page.getByTestId("fp-section-card").filter({ hasText: name }).first();
const dialog = (page: Page) => page.locator('[role="dialog"]:visible').last();
async function open(page: Page, more = "") {
  await page.goto(`${CAR_URL}${more}`);
  await expect(page.getByTestId("fp-car-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pdb-loading").first()).toBeHidden({ timeout: 30_000 });
}
type Upload = Awaited<ReturnType<typeof amayamaPage>>;
async function add(page: Page, file: Upload) {
  await main(page).click();
  await page.getByTestId("fp-page-file").setInputFiles(file);
  await expect(page.getByTestId("fp-page-chosen")).toBeVisible();
  await page.getByTestId("fp-read-page").click();
}
async function search(page: Page, text: string) {
  if (isPhone(page) && !(await page.getByTestId("fp-section-search").isVisible())) await page.getByTestId("fp-phone-bar").getByRole("button", { name: "Search" }).click();
  await page.getByTestId("fp-section-search").fill(text);
}
/** The bigger pill row on a computer, the filter sheet on a phone. */
async function show(page: Page, what: string) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Filter" }).click();
    await dialog(page).getByRole("button", { name: new RegExp(`^${what}`) }).click();
  } else await page.getByRole("group", { name: "Show" }).getByRole("button", { name: new RegExp(`^${what}`) }).click();
}

test.beforeAll(() => clearCatalogue());
test.afterAll(async ({ request }) => {
  clearCatalogue();
  await request.post(`${FILES}/ok`, { data: "catalogue-drawings" });
});

test("1. a car with no sections yet: set it up first, its parts stay below", async ({ page }, info) => {
  await open(page);
  await expect(page.getByTestId("fp-set-up")).toBeVisible();
  await expect(page.getByTestId("fp-area-card").first()).toBeVisible();
  await expect(main(page)).toHaveText(/Add a catalogue page/);
  await expectGoodLook(page, info, "no-sections");
});

test("2. files that can't be used say why, and nothing is saved", async ({ page }, info) => {
  await open(page);
  const again = () => page.getByRole("button", { name: "Choose another file" }).click();
  const tryFile = async (file: Upload) => {
    await page.getByTestId("fp-page-file").setInputFiles(file);
    await page.getByTestId("fp-read-page").click();
  };
  await main(page).click();
  await expect(page.getByTestId("fp-read-page")).toBeDisabled();
  await expectGoodLook(page, info, "add-page");
  await tryFile({ name: "e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await expect(page.getByTestId("fp-page-stop")).toContainText("That isn't a saved web page");
  await again();
  await tryFile(await amayamaPage(page, { frame: "M910A" }));
  await expect(page.getByTestId("fp-page-stop")).toContainText("This page is for a different car");
  await expect(page.getByTestId("fp-page-stop")).toContainText("M900A");
  await again();
  await tryFile(await yoshiPage(page));
  await expect(page.getByTestId("fp-page-stop")).toContainText("Add the Amayama page first");
  await expectGoodLook(page, info, "page-stop");
  expect(sql(`select count(*) from car_catalogue_page where vehicle_catalog_id='${ROOMY}'`)).toBe("0");
});

test("3. Amayama's page saved without pictures still sets up the sections", async ({ page }) => {
  await open(page);
  await add(page, await amayamaPage(page, { pictures: false }));
  const done = page.getByTestId("fp-page-added");
  await expect(done).toContainText("catalogue is set up");
  await expect(done).toContainText("This file has no drawings in it");
  await page.getByTestId("fp-see-sections").click();
  await expect(page.getByTestId("fp-section-card")).toHaveCount(SECTIONS.length);
});

test("4. the drawings store is down: say so, try again, then every drawing is there", async ({ page }, info) => {
  await open(page);
  await broken(page, true);
  await add(page, await amayamaPage(page));
  const reading = page.getByTestId("fp-page-reading");
  await expect(reading).toContainText("Some drawings weren't saved", { timeout: 40_000 });
  await expectGoodLook(page, info, "drawings-failed");
  await broken(page, false);
  await reading.getByRole("button", { name: "Try again" }).click();
  const done = page.getByTestId("fp-page-added");
  await expect(done).toBeVisible({ timeout: 30_000 });
  await expect(done).toContainText(`${SECTIONS.length}`);
  await expectGoodLook(page, info, "page-added");
  await page.getByTestId("fp-see-sections").click();
  expect(sql(`select count(*) from car_catalogue_section where vehicle_catalog_id='${ROOMY}' and drawing_id is null`)).toBe("0");
  await expect(card(page, "Cylinder head").locator("img")).toHaveJSProperty("complete", true);
  expect(await card(page, "Cylinder head").locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(320);
});

test("5. the same page again says there is nothing new", async ({ page }) => {
  await open(page);
  await add(page, await amayamaPage(page));
  await expect(page.getByTestId("fp-page-added")).toContainText("You've added this page before");
});

test("6. YoshiParts' page: matched by name, one not listed, one name to answer", async ({ page }, info) => {
  await open(page);
  await add(page, await yoshiPage(page));
  const done = page.getByTestId("fp-page-added");
  await expect(done).toContainText("Added from yoshiparts.com", { timeout: 30_000 });
  await expect(done).toContainText("1 section not listed for this version");
  await expect(done).toContainText("Caution plate for testing");
  await expectGoodLook(page, info, "second-site");
  await done.getByRole("button", { name: "Same as…" }).click();
  const picker = page.getByTestId("fp-section-picker");
  await picker.getByTestId("fp-picker-search").fill("7101");
  await picker.getByText("Seat & seat track").first().click();
  await picker.getByRole("button", { name: "It's this one" }).click();
  await expect(page.getByTestId("fp-names")).toBeHidden();
  await page.getByTestId("fp-see-sections").click();
  await expect(page.getByTestId("fp-section-card")).toHaveCount(SECTIONS.length - 1);
  await page.getByTestId("fp-not-listed").getByRole("button").first().click();
  await expect(page.getByTestId("fp-not-listed")).toContainText("Heating & air conditioning");
});

test("7. chapters, with parts / no parts yet, search by name, number and part number", async ({ page }, info) => {
  readBrakesPage();
  await open(page);
  await expectGoodLook(page, info, "sections");
  await page.getByRole("navigation", { name: "Chapters" }).filter({ visible: true }).getByRole("button", { name: /Power train & chassis/ }).click();
  await expect(page.getByTestId("fp-section-card")).toHaveCount(6);
  await show(page, "With parts");
  await expect(page.getByTestId("fp-section-card")).toHaveCount(1);
  await expect(card(page, "Front disc brake")).toContainText(/4705 · \d+ parts/);
  await show(page, "No parts yet");
  await expect(page.getByTestId("fp-section-card")).toHaveCount(5);
  await show(page, "All");
  await search(page, "1104x");
  await expect(page.getByText("Nothing matches '1104x'")).toBeVisible();
  await page.getByRole("button", { name: /Clear/ }).filter({ visible: true }).last().click();
  await search(page, "spring");
  await expect(page.getByTestId("fp-section-card")).toHaveCount(2);
  await search(page, "4803");
  await expect(page.getByTestId("fp-section-card")).toHaveCount(1);
  await search(page, "04465b1010");
  await expect(card(page, "Front disc brake")).toBeVisible();
  await search(page, "TC-04495");
  await expect(page.getByText("Not placed yet").filter({ visible: true }).last()).toBeVisible();
});

test("8. a section: drawing, codes, grade, filters, sheet, not kept", async ({ page }, info) => {
  await open(page);
  await card(page, "Front disc brake").click();
  const parts = page.getByTestId("fp-section-parts");
  await expect(parts).toContainText("04465");
  await expect(parts).toContainText("TC-04465-B1010");
  await expect(parts).toContainText("Front, both sides");
  await expect(page.getByTestId("fp-section-drawing")).toContainText("From amayama.com");
  // Nothing in a row runs past the card's edge.
  expect(await parts.evaluate((ul) => { const edge = ul.getBoundingClientRect().right; return [...ul.querySelectorAll("span, button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > edge - 8; }).map((e) => e.textContent); })).toEqual([]);
  await expectGoodLook(page, info, "section");
  await page.getByRole("button", { name: "Next drawing" }).click();
  await expect(page.getByTestId("fp-section-drawing")).toContainText("2 of 2");
  await page.getByTestId("fp-make-bigger").click();
  await expect(page.getByTestId("fp-drawing-viewer")).toContainText("2 of 2");
  await expectGoodLook(page, info, "drawing-big");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fp-drawing-viewer")).toBeHidden();
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Needs checking" }).click();
  await expect(parts).toContainText("Needs checking");
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "All", exact: true }).click();
  await page.getByTestId("fp-not-kept").getByRole("button").first().click();
  await expect(page.getByTestId("fp-not-kept")).toContainText("TC-90105-12001");
  await page.getByTestId("fp-section-number").first().click();
  await expect(page.getByTestId("part-sheet")).toBeVisible();
  await expect(page.getByTestId("part-sheet-section")).toBeVisible();
  await expectGoodLook(page, info, "sheet");
});

test("9. next, back to the same place in the list, and to the part and back", async ({ page }) => {
  await open(page);
  await card(page, "Front disc brake").scrollIntoViewIfNeeded();
  await card(page, "Front disc brake").click();
  await expect(page.getByTestId("fp-section-page")).toBeVisible();
  await page.getByRole("button", { name: "Next section" }).filter({ visible: true }).click();
  await expect(page.getByTestId("fp-section-page")).toContainText("4803");
  await page.goBack();
  await expect(page.getByTestId("fp-section-card").first()).toBeVisible();
  await expect(card(page, "Front disc brake")).toBeInViewport();
  await card(page, "Front disc brake").click();
  await page.getByRole("button", { name: /^Open Brake pads/ }).first().click();
  await expect(page.getByTestId("fp-part-page")).toBeVisible();
  await page.getByRole("button", { name: /^Front disc brake/ }).filter({ visible: true }).first().click();
  await expect(page.getByTestId("fp-section-parts")).toBeVisible();
  if (isPhone(page)) {
    await page.getByTestId("fp-phone-bar").getByRole("button", { name: "Back" }).click();
    await expect(page.getByTestId("fp-section-card").first()).toBeVisible();
  } else {
    await page.getByTestId("fp-trail").getByRole("button", { name: "All sections" }).click();
    await expect(page.getByTestId("fp-sections")).toBeVisible();
  }
});

test("10. an empty section: no parts yet, and its page on the catalogue", async ({ page }, info) => {
  await open(page, `&area=sec:${sectionId("1103")}`);
  await expect(page.getByTestId("fp-section-empty")).toContainText("No parts yet");
  await expect(page.getByTestId("fp-section-empty").getByRole("link", { name: /Open the catalogue page/ })).toHaveAttribute("href", /^https:\/\/(www\.amayama|yoshiparts)\.com\//);
  await expect(main(page)).toHaveText(/Add this section's page/);
  await expectGoodLook(page, info, "empty-section");
});

test("11. a section's own page goes to the page reader, for this car", async ({ page }) => {
  await open(page, `&area=sec:${sectionId("1103")}`);
  const sent = page.waitForRequest((r) => r.method() === "POST" && /saved-page/.test(r.url()), { timeout: 30_000 });
  await add(page, await amayamaPage(page, { sections: SECTIONS.slice(1, 3) }));
  await sent;
});

test("12. not placed yet: one, then several, then moved from the part's sheet", async ({ page }, info) => {
  await open(page, "&area=unplaced");
  const rows = page.getByTestId("fp-not-placed-row");
  const before = await rows.count();
  await expectGoodLook(page, info, "not-placed");
  await rows.filter({ hasText: "TC-04495-B1050" }).getByRole("button", { name: "Put in a section" }).click();
  const picker = page.getByTestId("fp-section-picker");
  await expect(picker.getByRole("button", { name: "Put here" })).toBeDisabled();
  await expectGoodLook(page, info, "picker");
  await picker.getByText("Rear drum brake shoe").first().click();
  await picker.getByRole("button", { name: "Put here" }).click();
  await expect(rows).toHaveCount(before - 1);
  await page.getByTestId("fp-not-placed-select").click();
  await page.getByRole("checkbox").filter({ hasText: "TC-15601-B2030" }).click();
  await page.getByRole("checkbox").filter({ hasText: "TC-C-932" }).click();
  await expectGoodLook(page, info, "select");
  await page.getByRole("button", { name: "Put 2 in a section" }).filter({ visible: true }).click();
  await picker.getByText("Oil filter").first().click();
  await picker.getByRole("button", { name: "Put here" }).click();
  await expect(rows).toHaveCount(before - 3);
  await open(page, `&area=sec:${sectionId("4603")}`);
  await page.getByTestId("fp-section-number").first().click();
  await page.getByTestId("part-sheet-section").click();
  await picker.getByTestId("fp-picker-search").fill("4702");
  await picker.getByText("Brake master cylinder").first().click();
  await picker.getByRole("button", { name: "Put here" }).click();
  await expect(page.getByTestId("fp-section-empty")).toBeVisible();
  await open(page, `&area=sec:${sectionId("4702")}`);
  await expect(page.getByTestId("fp-section-parts")).toContainText("TC-04495-B1050");
});

test("13. by problem: the parts under their section", async ({ page }) => {
  await open(page, "&area=problems");
  await page.getByTestId("fp-problems").getByRole("button", { name: /Squealing when braking/ }).click();
  await expect(page.getByText("4705 · Front disc brake caliper & dust cover")).toBeVisible();
  await page.getByTestId("fp-part-tile").filter({ hasText: /pads/i }).first().click();
  await expect(page.getByTestId("fp-part-page")).toBeVisible();
});

test("14. a drawing that won't load says so and comes back", async ({ page }) => {
  await broken(page, true);
  await open(page, `&area=sec:${sectionId("1103")}`);
  await expect(page.getByTestId("fp-drawing-broken")).toBeVisible();
  await broken(page, false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("fp-drawing-broken")).toBeHidden();
});

test("15. the server can't be reached: say so, then Try again works", async ({ page }) => {
  const url = /\/admin\/catalogue\/cars\//;
  await page.route(url, (r) => r.abort());
  await page.goto(CAR_URL);
  await expect(page.getByText(/Couldn't load/i).first()).toBeVisible({ timeout: 40_000 });
  await page.unroute(url);
  await page.getByRole("button", { name: /Try again/ }).first().click();
  await expect(page.getByTestId("fp-section-card").first()).toBeVisible();
});

test("16. an old area link opens all sections; every version keeps its areas", async ({ page }) => {
  await open(page, "&area=brakes");
  await expect(page.getByTestId("fp-section-card").first()).toBeVisible();
  await page.goto(CAR_URL.replace(ROOMY, "any"));
  await expect(page.getByTestId("fp-area-card").first()).toBeVisible();
  await expect(page.getByTestId("fp-set-up")).toHaveCount(0);
});

test("17. staff who aren't the owner can look, not change", async ({ browser, baseURL }) => {
  const state = "test-results/.dominion-testcopy-analyst.json";
  await signInAs("dominionAnalyst", baseURL!, state);
  const context = await browser.newContext({ storageState: state, viewport: test.info().project.use.viewport, baseURL });
  const page = await context.newPage();
  await open(page);
  await expect(page.getByTestId("fp-section-card").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Add a catalogue page/ })).toHaveCount(0);
  await open(page, "&area=unplaced");
  await expect(page.getByTestId("fp-not-placed-row").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Put in a section" })).toHaveCount(0);
  const key = await page.evaluate(() => Object.entries(localStorage).map(([, v]) => { try { return JSON.parse(v)?.access_token; } catch { return null; } }).find(Boolean));
  const res = await page.request.post(`${TESTCOPY_API}/functions/v1/platform-catalog/make-server-37f42386/admin/catalogue/placements`, {
    headers: { Authorization: `Bearer ${key}` }, data: { carId: ROOMY, sectionId: sectionId("4702"), parts: [{ number: "TC-04495-B1050" }] },
  });
  expect(res.status()).toBe(403);
  await context.close();
});

test("18. a drawing that can't be used is said once and never asked for again", async ({ page }) => {
  await open(page);
  await add(page, await amayamaPage(page, { brokenFirst: true }));
  await expect(page.getByTestId("fp-page-added")).toContainText("1 drawing on this page can't be used", { timeout: 30_000 });
  await page.getByTestId("fp-see-sections").click();
  await expect(page.getByTestId("fp-section-card").first()).toBeVisible();
  await expect(page.getByTestId("fp-finish-drawings")).toHaveCount(0);
  // The drawing it had before stays.
  expect(sql(`select count(*) from car_catalogue_section where vehicle_catalog_id='${ROOMY}' and drawing_ref is not null and drawing_id is null`)).toBe("0");
  await expect(card(page, "Partial engine assembly").locator("img")).toBeVisible();
});

test("19. the last part to check is confirmed: the list goes back to all, never blank", async ({ page }) => {
  await page.clock.install();
  await open(page, `&area=sec:${sectionId("4705")}`);
  const parts = page.getByTestId("fp-section-part");
  const all = await parts.count();
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Needs checking" }).click();
  await expect(parts.first()).toBeVisible();
  let asked = 0;
  await page.route(/\/admin\/catalogue\/cars\/[^/]+\/sections\//, async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    for (const p of body.parts) for (const n of p.numbers) n.checking = false;
    asked += 1;
    await r.fulfill({ response: res, json: body });
  });
  await page.clock.fastForward("26:00");
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Needs checking", exact: true })).toHaveCount(0);
  await expect(parts).toHaveCount(all);
});

test("20. a refresh that fails in the background leaves the page and the picked parts alone", async ({ page }) => {
  await page.clock.install();
  await open(page, "&area=unplaced");
  await page.getByTestId("fp-not-placed-select").click();
  await page.getByRole("checkbox").first().click();
  let failed = 0;
  await page.route(/\/admin\/catalogue\/cars\//, (r) => { failed += 1; return r.abort(); });
  await page.clock.fastForward("26:00");
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.clock.fastForward("00:10");
  await expect.poll(() => failed).toBeGreaterThan(1);
  await page.clock.fastForward("00:10");
  await expect(page.getByRole("checkbox").first()).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/Couldn't load/i)).toHaveCount(0);
});

test("21. saving an edit from the part's sheet asks for the sections again", async ({ page }) => {
  await open(page, `&area=sec:${sectionId("4705")}`);
  await page.getByTestId("fp-section-number").first().click();
  await page.getByTestId("part-sheet-edit").click();
  await expect(page.getByTestId("edit-part-dialog")).toBeVisible();
  // The save itself is answered here, so the fake part stays as it is.
  await page.route(/functions\/v1/, (r) => (r.request().method() === "GET" ? r.fallback() : r.fulfill({ json: { ok: true, success: true } })));
  const save = page.getByTestId("edit-part-save");
  await expect(save).toBeEnabled();
  const again = page.waitForRequest((r) => r.method() === "GET" && /\/admin\/catalogue\/cars\//.test(r.url()), { timeout: 15_000 });
  await save.click();
  await again;
});

test("22. dark: sections and a section", async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem("preference_dark_mode", "true"));
  await open(page);
  await expectGoodLook(page, info, "dark-sections");
  await open(page, `&area=sec:${sectionId("4705")}`);
  await expect(page.getByTestId("fp-section-parts")).toBeVisible();
  await expectGoodLook(page, info, "dark-section");
});

test("23. a part from the maker's page says Confirmed, and this car's old number is no other version", async ({ page }) => {
  const pads = "oem_part_number = 'TC-04465-B1010'";
  const listing = `vehicle_catalog_id = '${ROOMY}' and interchange_group_id = (select interchange_group_id from public.part_master where ${pads})`;
  const pageRow = { number: "TC-04491-B1032", groupLine: "04491 - PAD KIT, DISC BRAKE, FRONT", lineNo: 9, group: "not_saved", place: "front", reason: "Roam already has a different number here (TC-43512-B1070)" };
  // The pads again, for the years after: one stretch of dates on the screen.
  const later = { number: "TC-04465-B1010", groupLine: "04465 - PAD KIT, DISC BRAKE, FRONT", lineNo: 10, group: "already", place: "front", dates: "10.2020 – 12.2020" };
  const line = () => page.getByTestId("fp-section-part").filter({ hasText: "TC-04465-B1010" });
  // Other brands of it keep their own label.
  const own = () => line().getByRole("listitem").filter({ hasText: "TC-04465-B1010" });
  try {
    sql(`update public.part_master set catalog_decision = 'pending' where ${pads}`);
    await open(page, `&area=sec:${sectionId("4705")}`);
    await expect(own()).toContainText("Needs checking");

    sql(`update public.part_listing set trust_route = 'owner_browser' where ${listing}`);
    // The disc is taken off the page, so its number is only named by the row that was not saved.
    sql(`update public.research_saved_page set result = jsonb_build_object('rows', (select jsonb_agg(r) from jsonb_array_elements(result->'rows') r where r->>'number' <> 'TC-43512-B1070') || '${JSON.stringify([pageRow, later])}'::jsonb) where file_name = 'e2e-brakes.mhtml'`);
    await open(page, `&area=sec:${sectionId("4705")}`);
    await expect(own()).toContainText("Confirmed");
    await expect(own()).not.toContainText("Needs checking");
    await expect(own()).toContainText("11.2016 – 12.2020");
    await expect(page.getByTestId("fp-section-parts")).not.toContainText(" uses ");
    await page.getByTestId("fp-not-kept").getByRole("button").first().click();
    await expect(page.getByTestId("fp-not-kept")).toContainText("TC-04491-B1032");

    // The part's own page says the same, and the part is still not approved for the other apps.
    await line().getByRole("button", { name: /^Open / }).click();
    const row = page.getByTestId("fp-number-row").filter({ hasText: "TC-04465-B1010" }).first();
    await expect(row).toContainText("Confirmed", { timeout: 20_000 });
    expect(sql(`select catalog_decision from public.part_master where ${pads}`)).toContain("pending");
  } finally {
    sql(`update public.part_master set catalog_decision = 'confirmed' where ${pads}`);
    sql(`update public.part_listing set trust_route = null where ${listing}`);
    readBrakesPage();
  }
});

test("24. the car shows its exact version, and a page for another version says so", async ({ page }) => {
  const grade = (g: string) => sql(`update public.research_saved_page set grade = '${g}' where file_name = 'e2e-brakes.mhtml'`);
  const note = page.getByTestId("fp-other-version");
  const drawing = page.getByTestId("fp-section-drawing");
  readBrakesPage();
  try {
    await open(page);
    await expect(page.getByTestId("fp-car-hero")).toContainText("M900A-AGBGE");
    await open(page, `&area=sec:${sectionId("4705")}`);
    await expect(drawing).toContainText("From amayama.com · AGBGE");
    await expect(note).toHaveCount(0);
    grade("M900A-AGBVE");
    await open(page, `&area=sec:${sectionId("4705")}`);
    await expect(note).toHaveText("Page is for AGBVE. This car is AGBGE.");
    await expect(drawing).toContainText("From amayama.com · AGBVE");
    await expectGoodLook(page, test.info(), "other-version");
  } finally {
    grade("M900A-AGBGE");
  }
});

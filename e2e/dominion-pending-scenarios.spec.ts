import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { isPhone, setDark, sql } from "./placesChecks";
import { ask, clearCars, gapsOf, jobOf, partOf, seedCars, setFor, type Set_ } from "./carJobsFixture";
import { clear, fleetCar, letters } from "./fleetCarHelpers";

/** Dominion → Vehicles → Pending catalog: one job per car (docs/plans/dominion-pending-catalog.md). Run: see playwright.dominion-pending-check.config.ts */
let s: Set_;
const API = /\/admin\/car-jobs/;
const seen = (page: Page, id: string) => page.getByTestId(id).and(page.locator(":visible"));
const b = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).and(page.locator(":visible"));
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text }).first();
const stop = (page: Page, id: "car" | "book" | "page" | "parts") => page.getByTestId(`stop-${id}`);
const card = (page: Page, name: string) => page.getByTestId("job-card").filter({ has: page.getByRole("heading", { name, exact: true }) });
const tile = (page: Page, code: string) => page.locator(`[data-testid="job-part"][data-code="${code}"]`);

async function list(page: Page, query = "") {
  await page.goto(`/?page=pending-motor-vehicles${query}`);
  await expect(page.getByTestId("pending-catalog")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("jobs-loading")).toHaveCount(0, { timeout: 30_000 });
}
async function car(page: Page, name: Parameters<Set_["car"]>[0], more = "") {
  await page.goto(`/?page=pending-motor-vehicles&job=${s.car(name)}${more}`);
  await expect(page.getByTestId("job-face")).toBeVisible({ timeout: 30_000 });
}
async function look(page: Page, info: TestInfo, name: string) {
  await page.waitForTimeout(450);
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/${info.project.name}-${name}.png`, fullPage: !name.startsWith("w-") });
  await expectGoodLook(page, info, name);
  if (name.startsWith("w-")) expect(await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"]')].pop()!; let trap = false; for (let e = d.parentElement; e; e = e.parentElement) { const c = getComputedStyle(e); if (c.position === "fixed") { const r = e.getBoundingClientRect(); trap = r.width < innerWidth - 20 || r.height < innerHeight - 20; break; } } const r = d.getBoundingClientRect(); return { trap, off: r.top < 0 || Math.round(r.bottom) > innerHeight }; }), `${name}: covers the whole screen`).toEqual({ trap: false, off: false });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: no side scroll`).toBeLessThanOrEqual(0);
}
async function search(page: Page, text: string) {
  if (isPhone(page) && !(await seen(page, "jobs-search").count())) await b(page, "Search").click();
  await seen(page, "jobs-search").fill(text);
}
const more = async (page: Page, item: string) => { await b(page, /^More/).first().click(); await page.getByRole("menuitem", { name: item }).click(); };

test.beforeEach(({}, info) => { s = setFor(info.project.name); seedCars(s); });
test.afterAll(({}, info) => clearCars(setFor(info.project.name)));

for (const dark of [false, true]) {
  const mode = dark ? "dark" : "light";
  test(`01 every screen looks right (${mode})`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await setDark(page, dark);
    ask(s, "Parts", "ENG-SPARK");
    await list(page); await search(page, s.tag); await expect(page.getByTestId("job-card")).toHaveCount(7); await look(page, info, `home-${mode}`);
    await list(page, `&list=history&q=${s.tag}`); await expect(page.getByTestId("job-past")).toHaveCount(1); await look(page, info, `history-${mode}`);
    await car(page, "Unknown"); await look(page, info, `kind-${mode}`);
    await car(page, "Manual"); await look(page, info, `book-none-${mode}`);
    await b(page, "I can't find it").first().click(); await look(page, info, `w-cant-${mode}`);
    await car(page, "Halfway"); await look(page, info, `book-half-${mode}`);
    await car(page, "Page"); await look(page, info, `page-none-${mode}`);
    await car(page, "Parts"); await look(page, info, `parts-${mode}`);
    await tile(page, "LGT-WIPER").click(); await look(page, info, `w-missing-${mode}`);
    await seen(page, "missing-not-on-car").click(); await look(page, info, `w-not-on-car-${mode}`);
    await car(page, "Parts", "&stop=page"); await look(page, info, `page-${mode}`);
    await car(page, "Gaps"); await look(page, info, `gaps-${mode}`);
    await list(page); await seen(page, isPhone(page) ? "jobs-start-phone" : "jobs-start").click(); await page.getByTestId("start-car-search").fill(`${s.tag} nob`); await expect(page.getByTestId("start-car-pick")).toHaveCount(1); await look(page, info, `w-start-${mode}`);
    await page.goto(`/?page=pending-motor-vehicles&job=${s.car("Parts")}&view=versions`); await expect(page.getByTestId("versions-none")).toBeVisible(); await look(page, info, `versions-${mode}`);
    await car(page, "Parts"); await page.goto(`/?page=pending-motor-vehicles&job=${s.car("Parts")}&view=questions`); await expect(page.getByTestId("jobs-view-questions")).toBeVisible(); await look(page, info, `questions-${mode}`);
    await list(page, "&view=settings"); await expect(page.getByTestId("jobs-view-settings")).toBeVisible(); await look(page, info, `settings-${mode}`);
  });
}

test("02 one card a car, each with its next step, and never whose it is", async ({ page }) => {
  await list(page, `&q=${s.tag}`);
  const button: Record<string, string> = { Manual: "Add manual", Schedule: "Find the schedule", Page: "Add main page", Parts: "Add parts", Unknown: "What powers it?", Electric: "Add manual", Halfway: "Add manual" };
  for (const [name, words] of Object.entries(button)) await expect(card(page, `Toyota ${s.model(name as "Manual")}`).getByTestId("job-next"), name).toContainText(words === "What powers it?" ? /./ : words);
  await expect(card(page, `Toyota ${s.model("Manual")}`)).toContainText("2016 – 2020 · 1.0 petrol · ZQ");
  await expect(card(page, `Toyota ${s.model("Nobody")}`)).toHaveCount(0);
  const said = await page.locator("body").innerText();
  for (const own of ["zq-company", `${s.tag.toLowerCase()}-1`]) expect(said).not.toContain(own);
  await card(page, `Toyota ${s.model("Schedule")}`).getByTestId("job-next").click();
  await expect(page.getByTestId("job-face")).toHaveAttribute("data-next", "schedule");
  await page.goBack(); await expect(page.getByTestId("job-card")).toHaveCount(7);
});

test("03 search, find nothing, clear, and the link keeps it", async ({ page }) => {
  await list(page); await search(page, `ZQ${s.n}03A`); await expect(page.getByTestId("job-card")).toHaveCount(1);
  await page.reload(); await expect(page.getByTestId("job-card")).toHaveCount(1); await expect(seen(page, "jobs-search")).toHaveValue(`ZQ${s.n}03A`);
  await search(page, "zzz nothing"); await expect(page.getByText('No car matches "zzz nothing"')).toBeVisible();
  await b(page, /clear/i).last().click(); await expect(page.getByTestId("job-card").first()).toBeVisible();
});

test("04 the kind comes first: say it, and the car asks for its own parts", async ({ page }) => {
  await car(page, "Unknown"); await expect(stop(page, "car")).toHaveAttribute("data-open", "true"); await expect(page.getByTestId("job-kind")).toHaveCount(6);
  await page.getByTestId("job-kind").filter({ hasText: /^.*Hybrid$/ }).first().click();
  await expect(toast(page, "hybrid")).toBeVisible(); await expect(page.getByTestId("job-face")).toHaveAttribute("data-next", "manual");
  const j = jobOf(s.car("Unknown")); expect(j.kind).toBe("hybrid"); expect(j.parts.some((p: { code: string }) => p.code === "BELT-SERP")).toBe(false);
  await car(page, "Electric", "&stop=parts"); await expect(page.getByTestId("job-part")).toHaveCount(5); await expect(tile(page, "ENG-OIL")).toHaveCount(0);
});

test("05 the books: what to look for, Find it, and half a book says what is missing", async ({ page }) => {
  await car(page, "Manual"); const box = page.getByTestId("job-manual");
  for (const t of [s.model("Manual"), "1KR-FE", "Nov 2016 – Aug 2020"]) await expect(box).toContainText(t);
  const find = page.getByTestId("job-find-manual"); await expect(find).toHaveAttribute("target", "_blank"); await expect(find).toHaveAttribute("href", /google\.com\/search\?q=/);
  await expect(page.getByText("Using Roam's general schedule for now")).toBeVisible();
  await car(page, "Halfway"); await expect(box).toHaveAttribute("data-state", "open"); await expect(box).toContainText("Still needs"); await expect(box).toContainText("Jan 2018 – Aug 2020"); await expect(box.getByTestId("job-book")).toHaveCount(1);
  await car(page, "Schedule"); await expect(page.getByTestId("job-manual")).toHaveAttribute("data-state", "done"); await expect(page.getByTestId("job-schedule")).toHaveAttribute("data-state", "open");
  await page.getByTestId("job-book").getByRole("button").click(); await expect(page).toHaveURL(/page=maintenance-templates.*book=/);
});

test("06 I can't find it: closed, undone, looked for again", async ({ page }) => {
  const id = s.car("Manual"); await car(page, "Manual"); await page.getByTestId("job-cant-manual").click(); await b(page, "Keep looking").click(); expect(gapsOf(id)).toBe("");
  await page.getByTestId("job-cant-manual").click(); await page.getByTestId("cant-find-yes").click(); await expect(page.getByTestId("cant-find")).toHaveCount(0);
  await expect(page.getByTestId("job-manual")).toHaveAttribute("data-state", "closed"); await expect(page.getByTestId("job-face")).toHaveAttribute("data-next", "schedule"); expect(gapsOf(id)).toBe("manual");
  await toast(page, "Closed the manual for now").getByRole("button", { name: "Undo" }).click(); await expect(page.getByTestId("job-manual")).toHaveAttribute("data-state", "open"); expect(gapsOf(id)).toBe("");
  await page.getByTestId("job-cant-manual").click(); await page.getByTestId("cant-find-yes").click(); await page.getByTestId("job-look-manual").click(); await expect(page.getByTestId("job-manual")).toHaveAttribute("data-state", "open");
});

test("07 the last open thing goes: the car moves to History with gaps, and comes back", async ({ page }) => {
  const id = s.car("Gaps"); sql(`select public.open_car_job_gap('${id}', 'LGT-WIPER', null)`);
  await car(page, "Gaps"); await expect(page.getByTestId("job-ready")).toHaveCount(0); await tile(page, "LGT-WIPER").click(); await page.getByTestId("missing-cant-find").click(); await page.getByTestId("cant-find-yes").click();
  await expect(page.getByTestId("job-ready")).toHaveText(/Ready, with gaps/);
  await list(page, `&list=history&q=${s.tag}`); const past = page.getByTestId("job-past"); await expect(past).toHaveCount(1); await expect(past).toContainText("Ready, with gaps"); await expect(past).toContainText("11 parts not found");
  await past.click(); await tile(page, "FILT-OF").or(stop(page, "parts").getByRole("button").first()).first().click(); if (!(await page.getByTestId("missing-part").count())) await tile(page, "FILT-OF").click();
  await page.getByTestId("missing-part").getByRole("button", { name: "Look again" }).click(); await expect(page.getByTestId("job-face")).toHaveAttribute("data-next", "parts"); expect(gapsOf(id)).not.toContain("FILT-OF");
});

test("08 the parts: ready, to check, missing with its section, and a new number turns its tile ready", async ({ page }) => {
  const id = s.car("Parts"); await car(page, "Parts");
  await expect(tile(page, "FILT-OF")).toHaveAttribute("data-state", "ready"); await expect(tile(page, "FILT-OF")).toContainText(`90915-ZQ${s.n}01`); await expect(tile(page, "ENG-OIL")).toContainText("0W-20"); await expect(tile(page, "BRK-PADS")).toHaveAttribute("data-state", "checking"); await expect(tile(page, "LGT-WIPER")).toContainText("Section 8401");
  await tile(page, "LGT-WIPER").click(); await expect(page.getByTestId("missing-section")).toContainText("Wiper blade"); await expect(page.getByTestId("missing-open")).toHaveAttribute("href", /zq\/wiper$/);
  await page.getByTestId("missing-add").click(); await expect(page.getByRole("dialog").last()).toContainText("8401"); await page.keyboard.press("Escape");
  sql(`update public.part_listing set trust = 'confirmed' where vehicle_catalog_id = '${id}' and trust = 'needs_checking'; update public.part_master set catalog_decision = 'confirmed' where id::text like '${s.like}'`);
  await page.reload(); await expect(tile(page, "BRK-PADS")).toHaveAttribute("data-state", "ready");
  await tile(page, "FILT-OF").click(); await expect(page).toHaveURL(/page=parts-catalog.*part=/);
});

test("09 not on this car: needs a reason, refused when one is listed, undone, and back for every car", async ({ page }) => {
  const id = s.car("Parts"); await car(page, "Parts"); await tile(page, "HVAC-CABIN").click(); await page.getByTestId("missing-not-on-car").click();
  await page.getByTestId("not-on-car-save").click(); await expect(page.getByRole("alert")).toContainText("Pick one"); await b(page, "Other").click(); await page.getByTestId("not-on-car-save").click(); await expect(page.getByRole("alert")).toContainText("Say how you know");
  await b(page, "Checked the car").click(); await page.getByTestId("not-on-car-save").click(); await expect(tile(page, "HVAC-CABIN")).toHaveAttribute("data-state", "not_on_car"); expect(partOf(id, "HVAC-CABIN")).toBe("not_on_car");
  await toast(page, "not on this car").getByRole("button", { name: "Undo" }).click(); await expect(tile(page, "HVAC-CABIN")).toHaveAttribute("data-state", "missing");
  sql(`insert into public.catalog_component_applicability (scope, platform_id, component_id, applicable, reason) select 'platform', '${s.u(204)}', id, false, 'whole body' from public.maintenance_service_categories where op_code = 'HVAC-CABIN' limit 1`);
  await page.reload(); await tile(page, "HVAC-CABIN").click(); await expect(page.getByTestId("on-car")).toContainText("whole body"); await page.getByTestId("on-car-undo").click(); await expect(page.getByTestId("on-car-all")).toContainText("more cars than this one"); await b(page, "Every car").click();
  await expect(tile(page, "HVAC-CABIN")).toHaveAttribute("data-state", "missing");
});

test("10 a question waits on its own car, and one on no job's car waits under Other questions", async ({ page }) => {
  ask(s, "Parts", "ENG-SPARK"); await car(page, "Parts"); await expect(page.getByTestId("job-face")).toHaveAttribute("data-next", "answer"); await expect(tile(page, "ENG-SPARK")).toHaveAttribute("data-state", "question");
  await tile(page, "ENG-SPARK").click(); await expect(page.getByRole("dialog").last()).toBeVisible(); await page.keyboard.press("Escape");
  await page.getByTestId("job-answer").click(); await expect(page.getByTestId("jobs-view-questions")).toBeVisible(); await expect(page.getByText(/spark plug/i).and(page.locator(":visible")).first()).toBeVisible(); await b(page, "Back").first().click(); await expect(page.getByTestId("job-face")).toBeVisible();
  ask(s, "Nobody", "BRK-PADS"); await list(page); await page.getByTestId("jobs-other").click(); await expect(page.getByTestId("jobs-view-other")).toBeVisible(); await expect(page.getByText(s.model("Nobody")).and(page.locator(":visible")).first()).toBeVisible(); await expect(page.getByText(s.model("Parts")).and(page.locator(":visible"))).toHaveCount(0);
});

test("11 start a car nobody has: find it, start it, twice adds nothing, and a car that isn't there", async ({ page }) => {
  await list(page); const open = () => seen(page, isPhone(page) ? "jobs-start-phone" : "jobs-start").click(); await open();
  await expect(page.getByTestId("start-car-go")).toBeDisabled(); await page.getByTestId("start-car-search").fill("zzznothing"); await expect(page.getByTestId("start-car-none")).toBeVisible(); await expect(page.getByTestId("start-car-new")).toBeVisible();
  await page.getByTestId("start-car-search").fill(s.model("Nobody")); await page.getByTestId("start-car-pick").click(); await page.getByTestId("start-car-go").click();
  await expect(page.getByTestId("job-face")).toContainText(s.model("Nobody")); await expect(page.getByTestId("job-face")).toHaveAttribute("data-next", "manual"); expect(sql(`select count(*) from public.car_job where vehicle_catalog_id = '${s.car("Nobody")}'`)).toBe("1");
  await list(page); await open(); await page.getByTestId("start-car-search").fill(s.model("Nobody")); await expect(page.getByTestId("start-car-pick")).toContainText("Started"); await page.getByTestId("start-car-pick").click(); await page.getByTestId("start-car-go").click(); await expect(page.getByTestId("job-face")).toBeVisible(); expect(sql(`select count(*) from public.car_job where vehicle_catalog_id = '${s.car("Nobody")}'`)).toBe("1");
});

test("12 a car in Fleet we can't match comes first, says it can't be used, and answering it clears it", async ({ page }) => {
  const t = letters(), model = `ZQF${t}`, plate = `ZQ${t}`;
  try {
    sql(`insert into public.vehicle_catalog (make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year, production_end_year, catalog_trim) values ('Toyota','Zqf${t.toLowerCase()}','ZQ900A','1KR-FE',996,'Petrol','CVT','2WD','Wagon',2016,2024,'G')`);
    fleetCar(plate, model); await list(page); await search(page, model); const c = page.getByTestId("job-card"); await expect(c).toHaveCount(1); await expect(c).toContainText("Can't be used yet"); await expect(c).toContainText("Roam Fleet"); await expect(c).not.toContainText(plate);
    await c.getByTestId("job-next").click(); await expect(page.getByRole("heading", { name: "Which car is this?" })).toBeVisible(); await page.getByRole("radio").first().click(); await b(page, "It's this car").click(); await b(page, "Yes, it's this car").click();
    await expect(page.getByTestId("research-toast")).toContainText("1 car is ready"); await expect(seen(page, "jobs-needs")).toBeVisible(); const after = page.getByTestId("job-card").filter({ hasText: new RegExp(model, "i") }); await expect(after).toHaveCount(1); await expect(after).not.toContainText("Can't be used yet"); await expect(after).toContainText("Needs its manual and schedule");
  } finally { clear(model); }
});

// Adding up is checked in supabase/tests/car_jobs_checks.sql; here the numbers are pinned, because the other sizes add and remove cars meanwhile.
test("13 the same number on the page, the menu, both homes; and Back to Vehicles", async ({ page }) => {
  await page.route(/\/admin\/car-jobs(\?|\/count)/, async (r) => { if (r.request().url().includes("/count")) return r.fulfill({ json: { waiting: 47 } }); return r.fulfill({ json: { items: [], needs: 45, other: 2 } }); });
  await list(page); await expect(seen(page, "jobs-needs-count")).toHaveText("45"); await expect(page.getByTestId("jobs-other")).toContainText("2");
  await b(page, "Back to Vehicles").click(); await expect(page).toHaveURL(/page=vehicles-home/); await expect(page.locator("main").getByText(/\b47\b/).and(page.locator(":visible")).first()).toBeVisible();
  await page.goto("/"); await expect(page.locator("main").getByText(/\b47\b/).and(page.locator(":visible")).first()).toBeVisible({ timeout: 30_000 });
  await page.goto("/?page=change-requests"); await expect(page.locator("main").getByText(/\b47\b/).and(page.locator(":visible")).first()).toBeVisible({ timeout: 30_000 });
});

test("14 every old address lands in the right place", async ({ page }) => {
  await list(page, "&tab=settings"); await expect(page.getByTestId("jobs-view-settings")).toBeVisible();
  await list(page, "&tab=parts"); await expect(page.getByTestId("jobs-view-research")).toBeVisible();
  await list(page, "&tab=vehicles"); await expect(seen(page, "jobs-needs")).toBeVisible();
  await page.goto("/?page=pending-motor-vehicles&tab=conflicts"); await expect(page).toHaveURL(/page=catalog-quality.*view=matches/); await expect(page.getByTestId("quality-page")).toBeVisible({ timeout: 30_000 });
});

test("15 the ⋯ menus: research, settings, versions, history, and Open the car", async ({ page }) => {
  await list(page); await more(page, "All research"); await expect(page.getByTestId("jobs-view-research")).toBeVisible(); await page.getByTestId("jobs-rows-cars").click(); await expect(page.getByTestId("research-vehicles-tab")).toBeVisible(); await b(page, "Back").first().click(); await expect(seen(page, "jobs-needs")).toBeVisible();
  await car(page, "Parts"); await more(page, "Every version"); await expect(page.getByTestId("versions-none")).toBeVisible(); await page.goBack(); await more(page, "See its history"); await expect(page.getByTestId("jobs-view-history")).toBeVisible(); await b(page, "Back").first().click();
  if (isPhone(page)) await more(page, "Open the car"); else await b(page, "Open the car").click(); await expect(page).toHaveURL(/page=motor-vehicles/); await expect(b(page, "Finish this car").first()).toBeVisible({ timeout: 30_000 }); await b(page, "Finish this car").first().click(); await expect(page.getByTestId("job-face")).toContainText(s.model("Parts"));
});

test("16 loading, failed, try again, and offline while saving keeps everything", async ({ page }) => {
  let mode: "slow" | "down" | "ok" = "slow";
  await page.route(API, async (r) => { if (mode === "down") return r.abort(); if (mode === "slow") await new Promise((x) => setTimeout(x, 1500)); return r.continue(); });
  await page.goto("/?page=pending-motor-vehicles"); await expect(page.getByTestId("jobs-loading")).toBeVisible({ timeout: 30_000 }); await expect(page.getByTestId("job-card").first()).toBeVisible();
  mode = "down"; await page.goto("/?page=pending-motor-vehicles"); await expect(page.getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 }); mode = "ok"; await b(page, "Try again").click(); await expect(page.getByTestId("job-card").first()).toBeVisible();
  mode = "down"; await page.goto(`/?page=pending-motor-vehicles&job=${s.car("Manual")}`); await expect(page.getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 }); mode = "ok"; await b(page, "Try again").click(); await expect(page.getByTestId("job-face")).toBeVisible();
  mode = "down"; await page.getByTestId("job-cant-manual").click(); await page.getByTestId("cant-find-yes").click(); await expect(page.getByTestId("cant-find").getByRole("alert")).toBeVisible(); expect(gapsOf(s.car("Manual"))).toBe(""); mode = "ok"; await page.getByTestId("cant-find-yes").click(); await expect(page.getByTestId("cant-find")).toHaveCount(0); expect(gapsOf(s.car("Manual"))).toBe("manual");
});

test("17 nothing to do, no history, a car that's gone, and a car joined to another", async ({ page }) => {
  await page.route(/\/admin\/car-jobs\?list=/, (r) => r.fulfill({ json: { items: [], needs: 0, other: 0 } }));
  await list(page); await expect(page.getByTestId("jobs-empty")).toContainText("Every car is ready"); await seen(page, "jobs-history").click(); await expect(page.getByTestId("jobs-empty")).toContainText("No finished cars yet");
  await page.unrouteAll(); await page.goto("/?page=pending-motor-vehicles&job=c4a90009-0000-4000-8000-000000000999"); await expect(page.getByTestId("job-gone")).toBeVisible({ timeout: 30_000 }); await b(page, "Back to the list").click(); await expect(seen(page, "jobs-needs")).toBeVisible();
  await page.goto("/?page=pending-motor-vehicles&job=nonsense"); await expect(page.getByTestId("job-gone").or(page.getByTestId("pdb-error"))).toBeVisible({ timeout: 30_000 });
  sql(`update public.vehicle_catalog set merged_into_id = '${s.car("Manual")}' where id = '${s.car("Nobody")}'`); await page.goto(`/?page=pending-motor-vehicles&job=${s.car("Nobody")}`); await expect(page.getByTestId("job-face")).toContainText(s.model("Manual")); await expect(page).toHaveURL(new RegExp(s.car("Manual"))); sql(`update public.vehicle_catalog set merged_into_id = null where id = '${s.car("Nobody")}'`);
});

test("18 research off says so and opens settings", async ({ page }) => {
  await page.route(/catalog-research\/summary/, async (r) => { const res = await r.fetch(); return r.fulfill({ json: { ...(await res.json()), enabled: false } }); });
  await list(page); await expect(page.getByTestId("jobs-notice")).toContainText("Research is off"); await page.getByTestId("jobs-notice").getByRole("button", { name: "Open settings" }).click(); await expect(page.getByTestId("jobs-view-settings")).toBeVisible(); await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("19 fold and unfold the stops, by hand and from the road, with the keyboard too", async ({ page }) => {
  await car(page, "Parts"); await expect(stop(page, "parts")).toHaveAttribute("data-open", "true"); await stop(page, "book").getByRole("button").first().click(); await expect(stop(page, "book")).toHaveAttribute("data-open", "true"); await expect(stop(page, "parts")).toHaveAttribute("data-open", "false");
  await stop(page, "book").getByRole("button").first().click(); await expect(stop(page, "book")).toHaveAttribute("data-open", "false");
  await stop(page, "page").getByRole("button").first().focus(); await page.keyboard.press("Enter"); await expect(stop(page, "page")).toHaveAttribute("data-open", "true"); await expect(page.getByTestId("job-page")).toContainText("2 sections"); await page.reload(); await expect(stop(page, "page")).toHaveAttribute("data-open", "true");
  if (isPhone(page)) { await page.getByTestId("job-foot").click(); await expect(stop(page, "parts")).toHaveAttribute("data-open", "true"); await expect(page.getByTestId("job-foot")).toContainText("Add the next part"); await page.getByTestId("job-foot").click(); await expect(page.getByTestId("missing-part")).toBeVisible(); }
});

test("20 staff who only look see everything and can change nothing, on the server too", async ({ browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const state = `test-results/.dominion-testcopy-analyst-${info.project.name}.json`;
  // The same code can't be used twice in 30 seconds: each size waits its turn.
  await new Promise((r) => setTimeout(r, ["phone", "tablet", "desktop"].indexOf(info.project.name) * 31_000));
  await signInAs("dominionAnalyst", baseURL!, state);
  const context = await browser.newContext({ storageState: state, viewport: info.project.use.viewport, baseURL }); const page = await context.newPage();
  const calls: string[] = []; page.on("request", (r) => { if (API.test(r.url())) calls.push(JSON.stringify([r.url(), r.headers()])); });
  await list(page, `&q=${s.tag}`); await expect(page.getByTestId("job-card")).toHaveCount(7); await expect(seen(page, "jobs-start")).toHaveCount(0); await expect(seen(page, "jobs-start-phone")).toHaveCount(0);
  await car(page, "Manual"); for (const id of ["job-add-manual", "job-cant-manual", "job-foot"]) await expect(page.getByTestId(id)).toHaveCount(0);
  await car(page, "Page"); await expect(page.getByTestId("job-add-page")).toHaveCount(0); await car(page, "Parts"); await tile(page, "LGT-WIPER").click(); await expect(page.getByTestId("missing-part")).toBeVisible(); for (const id of ["missing-add", "missing-not-on-car", "missing-cant-find"]) await expect(page.getByTestId(id)).toHaveCount(0);
  const [url, headers] = JSON.parse(calls[0]) as [string, Record<string, string>]; const root = url.replace(/\/car-jobs.*/, "/car-jobs");
  const keep = Object.fromEntries(Object.entries(headers).filter(([k]) => ["authorization", "apikey", "content-type"].includes(k)));
  const tried = await Promise.all([context.request.post(root, { headers: keep, data: { carId: s.car("Nobody") } }), context.request.post(`${root}/${s.car("Manual")}/gaps/manual`, { headers: keep }), context.request.post(`${root}/${s.car("Parts")}/not-on-car/HVAC-CABIN`, { headers: keep, data: { reason: "Checked" } })]);
  expect(tried.map((r) => r.status())).toEqual([403, 403, 403]); expect(gapsOf(s.car("Manual"))).toBe(""); await context.close();
});

test("21 signed out sees nothing", async ({ browser, baseURL }) => {
  const out = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } }); const page = await out.newPage(); await page.goto(`/?page=pending-motor-vehicles&job=${s.car("Parts")}`); await expect(page.locator('input[type="email"]').first()).toBeVisible({ timeout: 30_000 }); await expect(page.getByTestId("pending-catalog")).toHaveCount(0); await out.close();
});

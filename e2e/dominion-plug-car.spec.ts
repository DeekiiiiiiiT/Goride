import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
import { lit, person, sql } from "./partnersCheckHelpers";

/**
 * Dominion → Pending catalog → Vehicles → a Roam Plug car: "Which car is this?" (docs/plans/plug-vehicle-verify.md §7).
 * On the TEST COPY, with cars and people made up for each run. PLUG_CAR_SHOTS=<folder outside the repo> keeps a picture of each screen.
 */
const letters = () => Array.from({ length: 5 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
let model = "", code = "", people: string[] = [];
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const choice = (page: Page, trim: string) => page.getByRole("radio", { name: new RegExp(`${model} ${trim}\\b`, "i") });
const dlg = (page: Page, id: string) => page.getByTestId(id);
async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), name.endsWith("dark"));
  await page.waitForTimeout(250); await expectGoodLook(page, info, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "no side scroll").toBeLessThanOrEqual(0);
  if (process.env.PLUG_CAR_SHOTS) { mkdirSync(process.env.PLUG_CAR_SHOTS, { recursive: true }); await page.screenshot({ path: join(process.env.PLUG_CAR_SHOTS, `${info.project.name}-${name}.png`), fullPage: !/save|version|clearer|bigger/.test(name) }); }
}
/** Somebody's car on the list. With a label, or only its papers. */
async function waiting(label: boolean, o: { serial?: string; photo?: boolean; engine?: string; start?: string } = {}): Promise<string> {
  const p = await person("Dana Secret"), v = randomUUID(); people.push(p.id);
  sql(`insert into explorer.profile (user_id) values (${lit(p.id)}) on conflict do nothing;
    insert into explorer.user_vehicle (id, user_id, year, make, model, plate, chassis, starting_odometer, fuel, cc, fitness_scanned_at, registration_scanned_at, label_state, label_code, label_engine, label_gearbox, label_colour, label_trim)
    values (${lit(v)}, ${lit(p.id)}, 2020, 'TOYOTA', ${lit(model)}, '7421 KP', '${o.start ?? "ZQ900A"}-${o.serial ?? "0612345"}', 1000, 'PETROL', 996, now(), now(), ${label ? `'waiting', ${lit(code)}, ${lit(o.engine ?? "1KR-FE")}, 'K410', 'B79', 'FB20'` : "'later', null, null, null, null, null"});
    ${o.photo ? `insert into explorer.label_photo (path, vehicle_id) values ('explorer/label/${v}.jpg', ${lit(v)});` : ""}`);
  return sql(`select explorer.wait_for_car(${lit(v)})`);
}
const state = () => sql(`select string_agg(v.label_state || ' ' || coalesce(c.catalog_trim, '-'), ', ' order by v.created_at) from explorer.user_vehicle v left join public.vehicle_catalog c on c.id = v.catalog_variant_id where v.user_id in (${people.map(lit).join(",")})`);
const open = async (page: Page, job: string) => { await page.goto(`/?page=pending-motor-vehicles&tab=vehicles&car=${job}`); await expect(page.getByRole("heading", { name: "Which car is this?" })).toBeVisible(); };
const toast = (page: Page, text: string) => expect(page.getByTestId("research-toast")).toContainText(text);

test.beforeEach(() => {
  const t = letters(); model = `ZQD${t}`; code = `DBA-ZQ900A-${t.slice(0, 4)}`; people = [];
  sql(`insert into public.vehicle_catalog (make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year, production_end_year, catalog_trim) values
    ('Toyota', ${lit(`Zqd${t.toLowerCase()}`)}, 'ZQ900A', '1KR-FE', 996, 'Petrol', 'CVT', '2WD', 'Wagon', 2016, 2020, 'X'), ('Toyota', ${lit(`Zqd${t.toLowerCase()}`)}, 'ZQ900A', '1KR-FE', 996, 'Petrol', 'CVT', '2WD', 'Wagon', 2016, 2020, 'Custom G'), ('Toyota', ${lit(`Zqd${t.toLowerCase()}`)}, 'ZQ900A', '1KR-VET', 996, 'Petrol', 'CVT', '2WD', 'Wagon', 2016, 2020, 'Custom G-T')`);
});
test.afterEach(() => {
  sql(`delete from explorer.user_vehicle where user_id in (${people.map(lit).join(",") || "null"}); delete from public.vehicle_catalog where upper(model) = ${lit(model)}; delete from public.catalog_research_job where origin = 'plug' and group_key like ${lit(`plug:TOYOTA:${model}:%`)};`);
});

test("Car pictures: the cars people have on Roam Plug with no picture, and the way to say which car it is", async ({ page }, info) => {
  await waiting(false); await waiting(false);
  await page.goto("/?page=vehicle-pictures"); const box = page.getByTestId("pictures-plug-cars"); await expect(box).toBeVisible();
  if (await btn(page, /^Show all/).count()) await btn(page, /^Show all/).click();
  const row = box.getByRole("listitem").filter({ hasText: new RegExp(model, "i") }); await expect(row).toContainText("2 cars"); expect(await box.innerText()).not.toMatch(/Dana|7421|@local/);
  await shot(page, info, "pictures"); await shot(page, info, "pictures-dark");
  await row.getByRole("button", { name: "Which car is this?" }).click(); await expect(page).toHaveURL(/pending-motor-vehicles/);
});
test("the list: a Roam Plug mark and how many wait, open it, and Back returns", async ({ page }, info) => {
  await waiting(true); await waiting(true, { serial: "0612346" }); await page.goto("/?page=pending-motor-vehicles");
  if (isPhone(page)) await btn(page, "Search").click(); await page.getByTestId("jobs-search").and(page.locator(":visible")).fill(model); const row = page.getByTestId("job-card"); await expect(row).toHaveCount(1); await expect(row).toContainText("Roam Plug"); await expect(row).toContainText("2 waiting"); await shot(page, info, "list");
  await row.getByTestId("job-next").click(); await expect(page.getByRole("heading", { name: "Which car is this?" })).toBeVisible(); await expect(page).toHaveURL(/car=/); await page.reload(); await expect(page.getByRole("heading", { name: "Which car is this?" })).toBeVisible();
  await btn(page, "Back").click(); await expect(page.getByTestId("jobs-needs").and(page.locator(":visible"))).toBeVisible(); await expect(page).not.toHaveURL(/car=/);
});
test("the label's car: what was read, what agrees, and never who", async ({ page }, info) => {
  await waiting(true); await waiting(true, { serial: "0612346" }); const job = await waiting(true, { serial: "0612347" });
  await open(page, job); const facts = page.getByTestId("plug-facts"); await expect(facts).toContainText(code); await expect(facts).toContainText("996 cc"); await expect(facts).toContainText("Frame matches the papers"); await expect(page.getByTestId("plug-waiting-count").locator("visible=true")).toHaveText(/3 waiting/);
  if (isPhone(page)) { await expect(facts).not.toContainText("Frame ZQ900A"); await btn(page, "See all 5").click(); await expect(btn(page, "See less")).toBeVisible(); await btn(page, "See less").click(); }
  await expect(page.getByRole("radio")).toHaveCount(3); await expect(choice(page, "Custom G-T")).toContainText("Different engine"); await expect(choice(page, "X")).toContainText("No code yet"); await btn(page, "It's this car").click(); await expect(page.getByRole("alert")).toHaveText("Choose the car first");
  await choice(page, "X").click(); await expect(choice(page, "X")).toBeChecked(); await expect(page.getByRole("alert")).toHaveCount(0); await shot(page, info, "which");
  expect(await page.locator("body").innerText()).not.toMatch(/Dana|Secret|7421|0612345|@local/); await shot(page, info, "which-dark");
});
test("save the code: it needs a source, then everyone waiting is ready, and Undo takes it back", async ({ page }, info) => {
  await waiting(true); const job = await waiting(true, { serial: "0612346" }); await open(page, job); await choice(page, "X").click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await expect(d).toContainText(code); await expect(d).toContainText("2 cars will be ready");
  await d.getByRole("button", { name: "Save", exact: true }).click(); await expect(d).toContainText("Choose what you checked it against"); await d.getByLabel("Checked against").selectOption("parts_catalogue"); await d.getByRole("button", { name: "Save", exact: true }).click(); await expect(d).toContainText("Type the page or paste the link"); await d.getByLabel("Page or link").fill("ZQ900A, page 14"); await shot(page, info, "save");
  await d.getByRole("button", { name: "Save", exact: true }).click(); await toast(page, "2 cars are ready"); expect(state()).toBe("confirmed X, confirmed X"); expect(sql(`select source_kind || ' ' || source_note from public.vehicle_catalog_code where code = ${lit(code.replace(/-/g, ""))}`)).toBe("parts_catalogue ZQ900A, page 14"); await expect(page).not.toHaveURL(/car=/);
  await btn(page, "Undo").click(); await toast(page, "Taken back. 2 cars were checked again"); expect(state()).toBe("waiting -, waiting -");
});
test("owner's label only: kept to be checked, and nobody's car changes", async ({ page }) => {
  const job = await waiting(true); await open(page, job); await choice(page, "Custom G").first().click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await d.getByLabel("Checked against").selectOption("owner_label"); await expect(d.getByLabel("Page or link")).toHaveCount(0); await expect(d).toContainText("The car keeps waiting"); await d.getByRole("button", { name: "Save", exact: true }).click();
  await expect(d).toHaveCount(0); await expect(page.getByText("Code saved to be checked")).toBeVisible(); await expect(choice(page, "Custom G").first()).toContainText("Code needs checking"); expect(state()).toBe("waiting -");
});
test("the wrong car is refused, and nothing is saved", async ({ page }) => {
  const job = await waiting(true); await open(page, job); await choice(page, "Custom G-T").click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await d.getByLabel("Checked against").selectOption("manual"); await d.getByLabel("Page or link").fill("p. 3"); await d.getByRole("button", { name: "Save", exact: true }).click(); await expect(d.getByRole("alert")).toContainText("Nothing was saved"); await d.getByRole("button", { name: "Cancel" }).click(); expect(state()).toBe("waiting -"); expect(sql(`select count(*) from public.vehicle_catalog_code where code = ${lit(code.replace(/-/g, ""))}`)).toBe("0");
});
test("new version: filled in from the label, mistakes shown, then the car is ready and marked to check", async ({ page }, info) => {
  const job = await waiting(true); await open(page, job); await btn(page, "New version").click(); const d = dlg(page, "plug-version"); await expect(d.getByLabel("Code")).toHaveValue(code); await expect(d.getByLabel("Engine")).toHaveValue("1KR-FE"); await expect(d.getByLabel("Size in cc")).toHaveValue("996"); await expect(d.getByLabel("Made from")).toHaveValue("2016"); await expect(d).toContainText("Specs and parts still need checking"); await shot(page, info, "version");
  await d.getByLabel("Made from").fill("16"); await d.getByLabel("Model").fill(""); await btn(page, "Add version").click(); await expect(d).toContainText("Check the first year"); await expect(d).toContainText("Type the model"); await d.getByLabel("Model").fill(model); await d.getByLabel("Made from").fill("2018"); await d.getByLabel("Version name").fill("Premium"); await d.getByLabel("Drive").selectOption("FWD"); await d.getByLabel("Gearbox").selectOption("CVT"); await btn(page, "Add version").click();
  await toast(page, "1 car is ready"); expect(state()).toBe("confirmed Premium"); expect(sql(`select concat_ws(' ', make, full_model_code, powertrain_status, production_start_year, drivetrain) from public.vehicle_catalog where upper(model) = ${lit(model)} and catalog_trim = 'Premium'`)).toBe(`Toyota ${code} needs_check 2018 FWD`);
});
test("papers only: no photo, no code asked for, and the car keeps its label row", async ({ page }, info) => {
  const job = await waiting(false, { start: "ZQ977A" }); await open(page, job); await expect(page.getByTestId("plug-facts")).toContainText("From the papers"); await expect(page.getByTestId("plug-photo")).toHaveCount(0); await expect(page.getByText("Frame matches the papers")).toHaveCount(0); await expect(page.getByText("No code yet")).toHaveCount(0); await expect(btn(page, "Ask for a clearer photo")).toHaveCount(0); await shot(page, info, "papers");
  await choice(page, "Custom G-T").click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await expect(d).toContainText("Is it this car?"); await expect(d.getByLabel("Checked against")).toHaveCount(0); await d.getByRole("button", { name: "Yes, it's this car" }).click(); await toast(page, "1 car is ready"); expect(state()).toBe("later Custom G-T");
});
test("papers that fit several versions: nobody guesses, only the label can say", async ({ page }) => {
  const job = await waiting(false); await open(page, job); await choice(page, "X").click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await d.getByRole("button", { name: "Yes, it's this car" }).click(); await expect(d.getByRole("alert")).toContainText("the papers fit another version too"); expect(state()).toBe("later -");
});
test("ask for a clearer photo: our own question, one alert, and it leaves the list", async ({ page }, info) => {
  const job = await waiting(true); await open(page, job); if (isPhone(page)) { await btn(page, "More").click(); await page.getByRole("menuitem", { name: "Ask for a clearer photo" }).click(); } else await btn(page, "Ask for a clearer photo").click();
  const d = dlg(page, "plug-clearer"); await shot(page, info, "clearer"); await d.getByRole("button", { name: "Cancel" }).click(); await expect(d).toHaveCount(0); expect(state()).toBe("waiting -"); if (isPhone(page)) { await btn(page, "More").click(); await page.getByRole("menuitem", { name: "Ask for a clearer photo" }).click(); } else await btn(page, "Ask for a clearer photo").click(); await d.getByRole("button", { name: "Ask", exact: true }).click(); await toast(page, "Asked them for a clearer photo"); expect(state()).toBe("unreadable -");
});
test("find another car, and nothing found", async ({ page }) => {
  const job = await waiting(true); await open(page, job); await choice(page, "X").click(); if (isPhone(page)) await btn(page, "Find another car").click(); const find = page.getByTestId("plug-find"); await find.fill(`${model.toLowerCase()} custom g-t`); await expect(choice(page, "Custom G-T")).toBeVisible(); await expect(choice(page, "X")).toBeChecked(); await expect(page.getByRole("radio")).toHaveCount(2); await find.fill("nothing like this"); await expect(page.getByTestId("plug-find-none")).toHaveText('No Toyota matches "nothing like this"'); await find.fill(""); await expect(page.getByRole("radio")).toHaveCount(3);
});
test("the photo: shown, made bigger, and when it won't load", async ({ page }, info) => {
  const job = await waiting(true, { photo: true }); let fail = false;
  await page.route("**/plug-waiting/*/photo", (r) => (fail ? r.fulfill({ status: 500, json: { error: "x" } }) : r.fulfill({ json: { url: "http://127.0.0.1:5180/made-up-label.svg" } }))); await page.route("**/made-up-label.svg", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" width="400" height="240"><rect width="400" height="240" fill="#cbd5e1"/><g fill="#334155"><rect x="40" y="50" width="240" height="22"/><rect x="40" y="100" width="180" height="22"/><rect x="40" y="150" width="280" height="22"/></g></svg>' }));
  await open(page, job); await expect(page.getByRole("img", { name: "The ID label" })).toBeVisible(); await shot(page, info, "photo"); await btn(page, "Make bigger").click(); await expect(dlg(page, "plug-photo-big")).toBeVisible(); await shot(page, info, "bigger"); await btn(page, "Close").last().click();
  fail = true; await page.reload(); await expect(page.getByText("Couldn't load the photo")).toBeVisible(); fail = false; await btn(page, "Try again").click(); await expect(page.getByRole("img", { name: "The ID label" })).toBeVisible();
});
test("somebody answered first: said plainly, before and during", async ({ page }, info) => {
  const job = await waiting(true); await open(page, job); await choice(page, "X").click(); await btn(page, "It's this car").click(); sql(`update public.catalog_research_job set state = 'added' where id = ${lit(job)}`); const d = dlg(page, "plug-save"); await d.getByLabel("Checked against").selectOption("manual"); await d.getByLabel("Page or link").fill("p. 3"); await d.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("plug-car-gone")).toBeVisible(); await shot(page, info, "gone"); await btn(page, "Back to the list").click(); await expect(page.getByTestId("jobs-needs").and(page.locator(":visible"))).toBeVisible();
});
test("someone who may only look: their answer is refused in plain words, and nothing is saved", async ({ page }) => {
  await page.route("**/plug-waiting/*/this-car", (r) => r.fulfill({ status: 403, json: { error: "Forbidden" } })); const job = await waiting(true); await open(page, job); await choice(page, "X").click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await d.getByLabel("Checked against").selectOption("manual"); await d.getByLabel("Page or link").fill("p. 3"); await d.getByRole("button", { name: "Save", exact: true }).click(); await expect(d.getByRole("alert")).toHaveText(/Your role can't answer this/); expect(state()).toBe("waiting -");
});
test("check again: still nothing, then the catalogue is put right and the car is ready", async ({ page }) => {
  const job = await waiting(false); await open(page, job); const again = async () => { await btn(page, "More").click(); await page.getByRole("menuitem", { name: "Check again" }).click(); }; await again(); await expect(page.getByText("Still no car that fits by itself")).toBeVisible();
  sql(`delete from public.vehicle_catalog where upper(model) = ${lit(model)} and catalog_trim <> 'X'`); await again(); await toast(page, "1 car is ready"); expect(state()).toBe("later X");
});
test("no connection: opening and saving both say so, and nothing is lost", async ({ page, context }) => {
  const job = await waiting(true); await page.route("**/plug-waiting/**", (r) => r.abort()); await open(page, job); await expect(page.getByTestId("research-error")).toBeVisible(); await page.unroute("**/plug-waiting/**"); await btn(page, "Try again").click(); await choice(page, "X").click(); await btn(page, "It's this car").click(); const d = dlg(page, "plug-save"); await d.getByLabel("Checked against").selectOption("manual"); await d.getByLabel("Page or link").fill("p. 3"); await context.setOffline(true); await d.getByRole("button", { name: "Save", exact: true }).click(); await expect(d.getByRole("alert")).toContainText("No connection"); await context.setOffline(false); await expect(d.getByLabel("Page or link")).toHaveValue("p. 3"); await d.getByRole("button", { name: "Save", exact: true }).click(); await toast(page, "1 car is ready");
});
test("a car sold with a 17-character VIN: a new version needs its frame code typed", async ({ page }) => {
  const v = randomUUID(), p = await person("Dana Secret"); people.push(p.id); sql(`insert into explorer.profile (user_id) values (${lit(p.id)}) on conflict do nothing; insert into explorer.user_vehicle (id, user_id, year, make, model, plate, chassis, starting_odometer, fuel, cc, label_state) values (${lit(v)}, ${lit(p.id)}, 2019, 'TOYOTA', ${lit(model)}, '1 A', 'JTDKARFU6K3123456', 1, 'PETROL', 1798, 'no_code')`); const job = sql(`select explorer.wait_for_car(${lit(v)})`);
  await open(page, job); await expect(page.getByTestId("plug-facts")).toContainText("VIN starts with"); await expect(page.locator("body")).not.toContainText("123456"); await btn(page, "New version").click(); const d = dlg(page, "plug-version"); await d.getByLabel("Made from").fill("2018"); await btn(page, "Add version").click(); await expect(d).toContainText("Type the frame code"); await d.getByLabel("Frame code").fill("ZQW50"); await btn(page, "Add version").click(); await toast(page, "1 car is ready");
});

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { carNow, clear, fleetCar, jobOf, letters, requestsOf, testOrg } from "./fleetCarHelpers";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";
import { lit, sql } from "./partnersCheckHelpers";

/** Dominion → Pending catalog → Vehicles → a Fleet car: "Which car is this?". FLEET_CAR_SHOTS=<folder outside the repo> keeps a picture of each screen. */
let model = "", plate = "";
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const choice = (page: Page, trim: string) => page.getByRole("radio", { name: new RegExp(`${model} ${trim}\\b`, "i") });
const toast = (page: Page, text: string) => expect(page.getByTestId("research-toast")).toContainText(text);
async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), name.endsWith("dark"));
  await page.waitForTimeout(250); await expectGoodLook(page, info, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "no side scroll").toBeLessThanOrEqual(0);
  if (process.env.FLEET_CAR_SHOTS) { mkdirSync(process.env.FLEET_CAR_SHOTS, { recursive: true }); await page.screenshot({ path: join(process.env.FLEET_CAR_SHOTS, `dominion-${info.project.name}-${name}.png`) }); }
}
const open = async (page: Page, job: string) => { await page.goto(`/?page=pending-motor-vehicles&tab=vehicles&car=${job}&app=fleet`); await expect(page.getByRole("heading", { name: "Which car is this?" })).toBeVisible(); await expect(page.getByTestId("fleet-facts")).toBeVisible(); };
const version = (trim: string, frame = "ZQ900A", cc = 996) => sql(`insert into public.vehicle_catalog (make, model, chassis_code, engine_code, engine_displacement_cc, fuel_type, transmission, drivetrain, body_type, production_start_year, production_end_year, catalog_trim)
  values ('Toyota', ${lit(model[0] + model.slice(1).toLowerCase())}, ${lit(frame)}, '1KR-FE', ${cc}, 'Petrol', 'CVT', '2WD', 'Wagon', 2016, 2024, ${lit(trim)})`);

test.beforeEach(() => { const t = letters(); model = `ZQF${t}`; plate = `ZQ${t}`; });
test.afterEach(() => clear(model));

test("the list: marked Roam Fleet, open it, reload, Back returns", async ({ page }, info) => {
  fleetCar(plate, model); await page.goto("/?page=pending-motor-vehicles"); if (isPhone(page)) await btn(page, "Search").click(); await page.getByTestId("jobs-search").and(page.locator(":visible")).fill(model);
  const row = page.getByTestId("job-card"); await expect(row).toHaveCount(1); await expect(row).toContainText("Roam Fleet"); await expect(row).toContainText("Can't be used yet"); await expect(row).toContainText("Toyota");
  await shot(page, info, "list"); await row.getByTestId("job-next").click(); await expect(page.getByRole("heading", { name: "Which car is this?" })).toBeVisible(); await expect(page).toHaveURL(/app=fleet/);
  await page.reload(); await expect(page.getByTestId("fleet-facts")).toBeVisible(); await btn(page, "Back").click(); await expect(page.getByTestId("jobs-needs").and(page.locator(":visible"))).toBeVisible(); await expect(page).not.toHaveURL(/car=|app=/);
});
test("what the fleet sent, what's missing, what fits, and never whose it is", async ({ page }, info) => {
  version("G"); version("X", "ZQ910A", 1496); await open(page, jobOf(fleetCar(plate, model)));
  const facts = page.getByTestId("fleet-facts"); await expect(facts).toContainText("ZQ900A"); await expect(facts).toContainText("996 cc"); await expect(facts).toContainText("2020"); await expect(facts).toContainText("Not given"); await expect(facts).toContainText("1 detail is missing");
  await expect(choice(page, "G")).toContainText("Frame"); await expect(choice(page, "X")).toContainText("Different frame"); await expect(choice(page, "X")).toBeDisabled();
  const said = await page.locator("body").innerText(); for (const own of [plate, testOrg(), "0612345"]) expect(said).not.toContain(own);
  await shot(page, info, "car"); await shot(page, info, "car-dark");
});
test("it's this car: choose first, then the fleet's car is ready", async ({ page }, info) => {
  version("G"); await open(page, jobOf(fleetCar(plate, model))); await btn(page, "It's this car").click(); await expect(page.getByRole("alert")).toContainText("Choose the car first");
  await choice(page, "G").click(); await btn(page, "It's this car").click(); await expect(page.getByTestId("plug-save")).toBeVisible(); await shot(page, info, "sure"); await btn(page, "Cancel").click(); expect(carNow(plate)).toContain("pending_catalog");
  await btn(page, "It's this car").click(); await btn(page, "Yes, it's this car").click(); await toast(page, "1 car is ready");
  expect(carNow(plate)).toBe("matched Toyota G Inactive"); expect(requestsOf(plate)).toBe("approved");
});
test("another waiting car that can only be this one goes with it; one that could be another waits", async ({ page }) => {
  version("G"); version("X"); fleetCar(`${plate}2`, model, { trim: "G" }); fleetCar(`${plate}3`, model); await open(page, jobOf(fleetCar(plate, model)));
  await choice(page, "G").click(); await btn(page, "It's this car").click(); await btn(page, "Yes, it's this car").click(); await toast(page, "2 cars are ready");
  expect([carNow(`${plate}2`), carNow(`${plate}3`)]).toEqual(["matched Toyota G Inactive", "pending_catalog Inactive"]);
});
test("not in the catalogue: new version, with what's known filled in and the years left to type", async ({ page }, info) => {
  await open(page, jobOf(fleetCar(plate, model, { trim: "G", facts: { frame: "ZQ900A", cc: 996, gearbox: "CVT", drive: "AWD", fuel: "Petrol" } }))); await expect(page.getByTestId("fleet-no-choices")).toBeVisible();
  await btn(page, "New version").click(); const box = page.getByTestId("plug-version"); await expect(box.getByLabel("Size in cc")).toHaveValue("996"); await expect(box.getByLabel("Gearbox")).toHaveValue("CVT"); await expect(box.getByLabel("Drive")).toHaveValue("4WD"); await expect(box.getByLabel("Version name")).toHaveValue("G"); await expect(box.getByLabel("Made from")).toHaveValue("");
  await btn(page, "Add version").click(); await expect(box).toContainText("Check the first year"); await shot(page, info, "version");
  await box.getByLabel("Made from").fill("2021"); await btn(page, "Add version").click(); await expect(box.getByRole("alert")).toContainText("different year"); expect(carNow(plate)).toContain("pending_catalog");
  await box.getByLabel("Made from").fill("2016"); await btn(page, "Add version").click(); await toast(page, "1 car is ready"); expect(carNow(plate)).toBe("matched Toyota G Inactive");
});
test("a car with no year and no frame says so, and its frame is typed", async ({ page }) => {
  await open(page, jobOf(fleetCar(plate, model, { year: null, facts: {} }))); await expect(page.getByTestId("fleet-facts")).toContainText("4 details are missing"); await btn(page, "New version").click(); await expect(page.getByTestId("plug-version").getByLabel("Frame code")).toHaveValue("");
});
test("send back: it needs a reason, and the reason reaches the request", async ({ page }, info) => {
  await open(page, jobOf(fleetCar(plate, model))); await btn(page, "Send back").click(); const box = page.getByTestId("fleet-back"); await box.getByRole("button", { name: "Send back" }).click(); await expect(box).toContainText("Say what they need to check");
  await box.getByRole("button", { name: "Check the chassis number" }).click(); await expect(box.getByLabel("What should they check?")).toHaveValue("Check the chassis number"); await shot(page, info, "back"); await box.getByRole("button", { name: "Send back" }).click(); await toast(page, "Sent back to the fleet");
  expect(requestsOf(plate)).toBe("rejected"); expect(sql(`select rejection_reason from public.vehicle_catalog_pending_requests where fleet_vehicle_id = ${lit(plate)}`)).toBe("Check the chassis number"); expect(carNow(plate)).toBe("pending_catalog Inactive");
});
test("somebody else answered, or the car was deleted, while it was open", async ({ page }, info) => {
  version("G"); const q = fleetCar(plate, model); await open(page, jobOf(q)); await choice(page, "G").click(); sql(`delete from fleet.vehicles where id = ${lit(plate)}`);
  await btn(page, "It's this car").click(); await btn(page, "Yes, it's this car").click(); await expect(page.getByTestId("fleet-car-gone")).toBeVisible(); expect(requestsOf(plate)).toBe("superseded"); await shot(page, info, "gone"); await btn(page, "Back to the list").click(); await expect(page.getByTestId("jobs-needs").and(page.locator(":visible"))).toBeVisible();
});
test("find another car, find nothing, and no connection", async ({ page }) => {
  version("G"); await open(page, jobOf(fleetCar(plate, model))); if (isPhone(page)) await btn(page, "Find another car").click();
  const find = page.getByTestId("fleet-find").locator("input").or(page.locator("input[data-testid=fleet-find]")).first(); await find.fill("zzznothing"); await expect(page.getByTestId("fleet-find-none")).toBeVisible(); await find.fill(`${model} g`); await expect(choice(page, "G")).toBeVisible(); await choice(page, "G").click();
  await page.route(/fleet-waiting/, (r) => r.abort()); await btn(page, "It's this car").click(); await btn(page, "Yes, it's this car").click(); await expect(page.getByTestId("plug-save").getByRole("alert")).toContainText("No connection. Nothing was saved"); expect(carNow(plate)).toContain("pending_catalog");
  await page.reload(); await expect(page.getByText("Couldn't load this car")).toBeVisible(); await page.unroute(/fleet-waiting/); await btn(page, /try again|retry/i).click(); await expect(page.getByTestId("fleet-facts")).toBeVisible();
});

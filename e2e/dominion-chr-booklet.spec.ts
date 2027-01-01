import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql, sqlFile } from "./placesChecks";

/**
 * Toyota's C-HR maintenance note, June 2020: one list for the petrol turbo and the hybrid, full of notes about electric
 * and fuel-cell cars it is not for. Run: see playwright.two-car-booklets.config.ts
 * CHR_PDF = Toyota's maintenancelist_2006_c-hr_passenger.pdf, saved on this computer (not in the repo).
 */
const REAL = process.env.CHR_PDF ?? join(homedir(), ".roam-testcopy", "c-hr-2020-06.pdf");
const book = () => ({ name: "maintenancelist_2006_c-hr_passenger.pdf", mimeType: "application/pdf", buffer: readFileSync(REAL) });
const load = () => sqlFile(readFileSync("e2e/fixtures/dominion-chr-booklet.sql", "utf8"));
const row = (page: Page) => page.getByTestId("mm-batch-row").first();

test.beforeEach(() => load());
test.afterAll(() => load());
test.skip(!existsSync(REAL), "The real PDF is not on this computer");

async function add(page: Page) {
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  await page.getByTestId("mm-batch").locator('input[type="file"]').setInputFiles([book()]);
  await expect(row(page)).not.toHaveAttribute("data-status", /reading|waiting/, { timeout: 30_000 });
}

test("01 it is ready with no question: not a fuel-cell car, not an electric one, and for every engine", async ({ page }) => {
  await add(page);
  await expect(row(page)).toHaveAttribute("data-status", "ready", { timeout: 30_000 });
  await expect(row(page)).toContainText("Every engine");
  await expect(row(page)).not.toContainText(/fuel-cell|battery car|electric car|which engine|can fill: none|different kind of car/i);
});

test("02 uploaded: the petrol turbo and the hybrid each get their own numbers", async ({ page }) => {
  test.setTimeout(150_000);
  await add(page);
  await page.getByRole("button", { name: "Upload this one" }).click();
  await expect(row(page)).toHaveAttribute("data-status", "uploaded", { timeout: 30_000 });
  const saved = JSON.parse(sql("select json_agg(m) from maintenance_manual m where make='Toyota' and model='C-HR'"));
  expect(saved).toHaveLength(1);
  expect(saved[0].powertrain).toBeNull();
  expect(saved[0].engine_codes).toEqual([]);
  sql("select private.invoke_maintenance_manual_worker()");
  await expect.poll(() => sql(`select count(*) from maintenance_task_templates where manual_id='${saved[0].id}'`), { timeout: 90_000 }).toBe("9");
  const cars = sql(`begin;
    update maintenance_task_templates set status='active' where manual_id='${saved[0].id}';
    select maintenance_manual_share_rules('${saved[0].id}');
    select 'CAR '||c.chassis_code||' '||c.market||' '||c.production_start_year||': '||coalesce((select string_agg(s.component_name||' '||coalesce(s.interval_km::text,'-'), ', ' order by s.component_name) from mm_car_schedule(c.id) s where s.manual_id='${saved[0].id}'),'none')
    from vehicle_catalog c where c.model='C-HR' and c.make='Toyota' order by 1;
    rollback;`).split("\n").filter((line) => line.startsWith("CAR "));
  console.log(cars.join("\n"));
  const of = (start: string) => cars.find((line) => line.startsWith(`CAR ${start}`)) ?? "";
  for (const turbo of ["NGX10 JP 2016", "NGX10 JP 2019", "NGX50 JP 2016", "NGX50 JP 2019"]) {
    expect(of(turbo)).toMatch(/[Ss]park plug[^,]* 100000/);
    expect(of(turbo)).not.toMatch(/[Ss]park plug[^,]* 200000|[Ii]nverter/);
  }
  for (const hybrid of ["ZYX11 JP 2019", "ZYX11 JP 2020"]) {
    expect(of(hybrid)).toMatch(/[Ss]park plug[^,]* 200000/);
    expect(of(hybrid)).toMatch(/[Ii]nverter/);
  }
  expect(of("NGX10 EU 2016")).toContain("none");
});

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
const load = () => {
  sqlFile(readFileSync("e2e/fixtures/dominion-chr-booklet.sql", "utf8"));
  // The list's two wordings start unexplained, as on live.
  sql("delete from condition_phrase where printed in ('Except turbocharger','Inverter') and source='book'; delete from condition_phrase_try where key in (private.mm_phrase_key('Except turbocharger'), private.mm_phrase_key('Inverter'))");
};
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
  // Toyota's own list of cars for this note: the hybrid that ended before it was printed is in, the two hidden namesakes are not.
  // The European C-HR has years and no months: the note's own months come from the Japanese cars.
  expect([saved[0].year_from, saved[0].month_from, saved[0].year_to, saved[0].month_to]).toEqual([2016, 11, 2020, 9]);
  expect(saved[0].model_codes).toEqual(["NGX10", "NGX50", "ZYX10", "ZYX11"]);
  expect(sql(`select string_agg(code, ', ' order by code) from vehicle_platform where id in ('${[saved[0].platform_id, ...(saved[0].extra_platform_ids ?? [])].join("','")}')`)).toBe("NGX10, NGX50, ZYX10, ZYX11");
  sql("select private.invoke_maintenance_manual_worker()");
  await expect.poll(() => sql(`select count(*) from maintenance_task_templates where manual_id='${saved[0].id}'`), { timeout: 90_000 }).toBe("9");
  // A line whose wording nobody has explained reaches no car. On live two paid readers explain it; here the same answer is saved.
  const waiting = () => sql(`select string_agg(distinct n, ', ' order by n) from maintenance_task_templates t, vehicle_catalog c, private.mm_rule_verdict(t.task_name, t.manual_id, c.id) v, unnest(v.needs) n
    where t.manual_id='${saved[0].id}' and c.make='Toyota' and c.model='C-HR' and c.market='JP'`);
  expect(waiting()).toBe("phrase:Except turbocharger, phrase:Inverter");
  sql(`select condition_phrase_set('Except turbocharger','car','[{"fact":"induction","is":["none","supercharger"]}]','book'), condition_phrase_set('Inverter','car','[{"fact":"powertrain","is":["hev","phev"]}]','book')`);
  expect(waiting()).toBe("");
  const cars = sql(`begin;
    update maintenance_task_templates set status='active' where manual_id='${saved[0].id}';
    select maintenance_manual_share_rules('${saved[0].id}');
    select 'CAR '||c.chassis_code||' '||c.market||' '||c.production_start_year||': '||coalesce((select string_agg(s.component_name||' '||coalesce(s.interval_km::text,'-')||coalesce(' ('||s.only_for||')',''), ', ' order by s.component_name) from mm_car_schedule(c.id) s where s.manual_id='${saved[0].id}'),'none')
    from vehicle_catalog c where c.model='C-HR' and c.make='Toyota' order by 1;
    rollback;`).split("\n").filter((line) => line.startsWith("CAR "));
  console.log(cars.join("\n"));
  const of = (start: string) => cars.find((line) => line.startsWith(`CAR ${start}`)) ?? "";
  for (const turbo of ["NGX10 JP 2016", "NGX10 JP 2019", "NGX50 JP 2016", "NGX50 JP 2019"]) expect(of(turbo)).toMatch(/Spark Plugs 100000/);
  for (const hybrid of ["ZYX10 JP 2016", "ZYX11 JP 2019"]) {
    expect(of(hybrid)).toMatch(/Spark Plugs 200000/);
    // The engine's coolant and the inverter's, each on its own line.
    expect(of(hybrid)).toMatch(/(^|, |: )Coolant 80000/);
    expect(of(hybrid)).toMatch(/Inverter Coolant Service 80000/);
  }
  for (const other of ["MAXH10 JP 2019", "ZGX10 JP 2016"]) expect(of(other)).toContain("none");
  expect(sql("select count(*) from vehicle_catalog where chassis_code in ('MAXH10','ZGX10') and make='Toyota' and model='C-HR' and status='retired'")).toBe("2");
  // Only the hybrids have an inverter to cool.
  expect(sql(`select string_agg(distinct c.chassis_code||' '||v.verdict, ', ' order by c.chassis_code||' '||v.verdict) from maintenance_task_templates t, vehicle_catalog c, private.mm_rule_verdict(t.task_name, t.manual_id, c.id) v
    where t.manual_id='${saved[0].id}' and t.applies_to='Inverter' and c.make='Toyota' and c.model='C-HR' and c.market='JP' and c.status is distinct from 'retired'`)).toBe("NGX10 no, NGX50 no, ZYX10 fits, ZYX11 fits");
  expect(of("NGX10 EU 2016")).toContain("none");
});

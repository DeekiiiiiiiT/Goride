import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { isPhone, sql, sqlFile } from "./placesChecks";

/** Dominion → Manuals → Add a document: Honda's booklets, which name no car. Run: see playwright.two-car-booklets.config.ts */
const DIR = process.env.HONDA_BOOKLETS_DIR ?? join(homedir(), ".roam-testcopy", "honda-booklets");
const pdf = (name: string) => ({ name: `${name}.pdf`, mimeType: "application/pdf", buffer: readFileSync(join(DIR, `${name}.pdf`)) });
const loadHondas = () => sqlFile(readFileSync("e2e/fixtures/dominion-many-model-booklets.sql", "utf8"));

const row = (page: Page) => page.getByTestId("mm-batch-row");
const versions = (page: Page) => page.getByTestId("mm-batch-version");
const keep = (page: Page) => page.getByTestId("mm-batch-keep");
const status = (page: Page, want: string) => expect(row(page).first()).toHaveAttribute("data-status", want, { timeout: 30_000 });
const tick = (page: Page, ...names: string[]) => names.reduce((before, name) => before.then(() => versions(page).filter({ hasText: name }).click()), Promise.resolve());
const titles = async (page: Page) => (await versions(page).locator("span span:first-child").allInnerTexts()).map((one) => one.split(" · ")[0]);

async function openBooklet(page: Page, name: string) {
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  await page.getByTestId("mm-batch").locator('input[type="file"]').setInputFiles(pdf(name));
  await status(page, "needs_you");
}
async function fix(page: Page) {
  await page.getByTestId("mm-batch-fix").click();
  await expect(page.getByTestId("mm-batch-panel")).toBeVisible();
}
async function save(page: Page) {
  await keep(page).click();
  await status(page, "ready");
  await page.getByRole("button", { name: "Upload this one" }).click();
  await status(page, "uploaded");
}
const saved = () => JSON.parse(sql("select coalesce(json_agg(m order by created_at),'[]') from maintenance_manual m where make='Honda' and doc_type='schedule'")) as Array<Record<string, any>>;
const covered = (id: string) => sql(`select coalesce(string_agg(model||' '||chassis_code, ', ' order by model, chassis_code),'') from vehicle_catalog c where merged_into_id is null and mm_manual_covers_car('${id}', c.id) is null`);

test.skip(!existsSync(join(DIR, "MLA-G001.pdf")), "Honda's PDFs are not on this computer");
test.beforeEach(() => loadHondas());
test.afterAll(() => loadHondas());

test("01 the petrol booklet: the petrol cars with an owner's manual are listed, none ticked", async ({ page }) => {
  await openBooklet(page, "MLA-G001");
  await expect(row(page)).toContainText("This booklet names no car. Tick the cars it goes with.");
  await expect(row(page)).not.toContainText("not in your catalogue");
  await expect(page.getByTestId("mm-batch").getByRole("button", { name: /Add (this )?car/ })).toHaveCount(0);
  await fix(page);
  await expect(page.getByTestId("mm-batch-versions")).toContainText("Tick the cars whose owner's manual goes with it.");
  expect(await titles(page)).toEqual(["Fit GS4", "Stepwgn RP6", "Vezel RV3", "Vezel RV4", "WR-V DG5"]);
  for (const one of await versions(page).all()) await expect(one).toHaveAttribute("aria-checked", "false");
  await expect(keep(page)).toBeDisabled();
  await expect(page.getByTestId("mm-batch-panel")).toContainText("Tick at least one version.");
  await expect(page.getByTestId("mm-batch-engine")).toHaveCount(0);
  await expect(page.getByTestId("mm-batch-version-built")).toHaveCount(0);
  await page.getByTestId("mm-batch-version-others").click();
  await expect(page.locator('[data-testid="mm-batch-version"][data-state="ended_before"]')).toContainText("Ended January 2020, before the booklet (September 2025).");
  const bad = await page.evaluate((min) => {
    const scroll = document.querySelector('[data-testid="mm-batch-scroll"]')!;
    const out = scroll.scrollWidth > scroll.clientWidth + 1 ? ["the window scrolls sideways"] : [];
    for (const e of scroll.querySelectorAll<HTMLElement>('[data-testid="mm-batch-version"], [data-testid="mm-batch-keep"]')) {
      const r = e.getBoundingClientRect();
      if (r.height < min - 0.5 || r.right > innerWidth + 1) out.push(`${e.textContent} ${r.height} ${r.right}`);
    }
    return out;
  }, isPhone(page) ? 48 : 44);
  expect(bad).toEqual([]);
});

test("02 saved for the ticked cars only; its figures reach their schedules and nobody else's", async ({ page }) => {
  test.setTimeout(150_000);
  await openBooklet(page, "MLA-G001");
  await fix(page);
  await tick(page, "Fit GS4", "Vezel RV3", "Vezel RV4", "WR-V DG5");
  await expect(keep(page)).toHaveText("Confirm 4 versions");
  await save(page);
  const [book] = saved();
  expect([book.year_from, book.year_to, book.powertrain, book.models, book.printed_date]).toEqual([null, null, "ice", ["Fit", "Vezel", "WR-V"], "2025-09-01"]);
  expect([book.car_scope.basis, book.car_scope.note, book.car_scope.owners_manuals.length]).toEqual(["owners_manuals", "Chosen by you: the booklet names no car", 3]);
  expect(covered(book.id)).toBe("Fit GS4, Vezel RV3, Vezel RV4, WR-V DG5");

  sql("select private.invoke_maintenance_manual_worker()");
  await expect.poll(() => sql(`select count(*) from maintenance_task_templates where manual_id='${book.id}'`), { timeout: 90_000 }).toBe("3");
  const lines = sql(`begin;
    select count(*) from maintenance_manual_approve('${book.id}', array(select id from maintenance_task_templates where manual_id='${book.id}'), null);
    select 'CAR '||c.model||' '||c.chassis_code||': '||(select count(*) from mm_car_schedule(c.id) s where s.manual_id='${book.id}' and s.status='active') from vehicle_catalog c where c.id::text like '7a4d0002%' order by 1;
    rollback;`).split("\n").map((one) => one.trim()).filter((one) => one.startsWith("CAR "));
  expect(lines.sort()).toEqual(["CAR CR-V RS5: 0", "CAR Civic FL4: 0", "CAR Fit GK3: 0", "CAR Fit GR3: 0", "CAR Fit GS4: 3", "CAR Freed GT1: 0", "CAR Stepwgn RP6: 0", "CAR Vezel RV3: 3", "CAR Vezel RV4: 3", "CAR WR-V DG5: 3"]);
});

test("03 the hybrid booklet: hybrids only, and a car that came out later can be ticked", async ({ page }) => {
  await openBooklet(page, "MLA-H001");
  await fix(page);
  expect(await titles(page)).toEqual(["Civic FL4", "CR-V RS5", "Fit GR3"]);
  await expect(versions(page).filter({ hasText: "CR-V RS5" })).toContainText("Started February 2026, after the booklet was printed (September 2025).");
  await tick(page, "CR-V RS5", "Civic FL4");
  await save(page);
  const [book] = saved();
  expect(book.powertrain).toBe("hev");
  expect(covered(book.id)).toBe("Civic FL4, CR-V RS5");
});

test("03b a car whose fuel is not known is listed, locked, and says what to do", async ({ page }) => {
  sql("update vehicle_catalog set fuel_type='Electric/Hybrid' where id='7a4d0002-0000-4000-8000-000000000003'; update maintenance_manual set powertrain=null where id='7a4d0003-0000-4000-8000-000000000002'");
  await openBooklet(page, "MLA-H001");
  await fix(page);
  await page.getByTestId("mm-batch-version-others").click();
  const fit = versions(page).filter({ hasText: "Fit GR3" });
  await expect(fit).toBeDisabled();
  await expect(fit).toContainText("The catalogue doesn't say if this version is petrol or hybrid.");
});

test("04 the older printing cannot go on a car that has the newer one; it can go on the others", async ({ page }) => {
  await openBooklet(page, "MLA-G001");
  await fix(page);
  await tick(page, "Fit GS4", "WR-V DG5");
  await save(page);
  await openBooklet(page, "MLA-G000_web");
  await fix(page);
  expect(await titles(page)).toEqual(["Stepwgn RP6", "Vezel RV3", "Vezel RV4"]);
  await page.getByTestId("mm-batch-version-others").click();
  const fit = versions(page).filter({ hasText: "Fit GS4" });
  await expect(fit).toBeDisabled();
  await expect(fit).toContainText("It already has the schedule printed September 2025.");
  await tick(page, "Stepwgn RP6");
  await save(page);
  expect(saved().map((book) => covered(book.id))).toEqual(["Fit GS4, WR-V DG5", "Stepwgn RP6"]);
});

test("05 the newer printing after the older one: the older is said, and the car can be ticked", async ({ page }) => {
  await openBooklet(page, "MLA-H000_web");
  await fix(page);
  await tick(page, "Fit GR3");
  await save(page);
  await openBooklet(page, "MLA-H001");
  await fix(page);
  const fit = versions(page).filter({ hasText: "Fit GR3" });
  await expect(fit).toContainText("It already has an older schedule (December 2024): where both give a figure, you choose.");
  await fit.click();
  await expect(keep(page)).toHaveText("Confirm 1 version");
});

test("06 no owner's manual on file: it says what to add first, and nothing can be sent", async ({ page }) => {
  sql("update maintenance_manual set status='rejected', reject_reason='Not this car, a check' where id::text like '7a4d0003%'");
  await openBooklet(page, "MLA-G001");
  await expect(row(page)).toContainText("no owner's manual on file fits it. Add the cars' owner's manuals first.");
  await fix(page);
  await expect(versions(page)).toHaveCount(0);
  await expect(keep(page)).toBeDisabled();
});

test("07 offline: the check fails with a plain line, the ticks stay, and it works again when back", async ({ page, context }) => {
  await openBooklet(page, "MLA-G001");
  await fix(page);
  await tick(page, "Fit GS4");
  await context.setOffline(true);
  await keep(page).click();
  await expect(row(page)).toContainText("Roam couldn't check these cars. Press Fix, then confirm them again.");
  await context.setOffline(false);
  await fix(page);
  await expect(keep(page)).toHaveText("Confirm 1 version");
  await keep(page).click();
  await status(page, "ready");
});

test("08 called an owner's manual by mistake: refused with the reason, nothing saved", async ({ page }) => {
  await openBooklet(page, "MLA-G001");
  await fix(page);
  await tick(page, "Fit GS4");
  await page.getByTestId("mm-batch-panel").getByRole("button", { name: /Owner's manual/ }).click();
  await keep(page).click();
  await expect(row(page)).toContainText("Only a service schedule can be added for cars it does not name.");
  await status(page, "needs_you");
  expect(saved()).toHaveLength(0);
});

test("09 the same file twice is one book, and its page says how the cars were chosen", async ({ page }) => {
  await openBooklet(page, "MLA-G001");
  await fix(page);
  await tick(page, "Fit GS4", "Vezel RV3");
  await save(page);
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  await page.getByTestId("mm-batch").locator('input[type="file"]').setInputFiles(pdf("MLA-G001"));
  await status(page, "already");
  expect(saved()).toHaveLength(1);
  sql(`update maintenance_manual set status='stopped' where id='${saved()[0].id}'`);
  await page.goto(`/?page=maintenance-templates&tab=manuals&book=${saved()[0].id}`);
  await expect(page.getByText("Chosen by you: the booklet names no car")).toBeVisible();
  await expect(page.getByText("2 car versions")).toBeVisible();
});

test("10 another country has none of these cars: it says so, and nothing can be sent", async ({ page }) => {
  await openBooklet(page, "MLA-G001");
  await fix(page);
  await page.getByRole("button", { name: "Change country" }).click();
  await page.getByRole("group", { name: "Country" }).getByRole("button", { name: /Australia/ }).click();
  await expect(row(page)).toContainText("no owner's manual on file fits it");
  await expect(versions(page)).toHaveCount(0);
  await expect(keep(page)).toBeDisabled();
});

test("11 the reader's daily limit is used up: it says when it starts again, and the file reads once it does", async ({ page }) => {
  let paused = true;
  await page.route("**/maintenance-manuals/identify**", (route) => paused && route.request().method() === "POST"
    ? route.fulfill({ status: 429, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "Roam's reader has used today's limit. It starts again at 7:00 pm.", code: "READER_PAUSED" }) })
    : route.continue());
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  await page.getByTestId("mm-batch").locator('input[type="file"]').setInputFiles(pdf("MLA-G001"));
  const notice = page.getByTestId("mm-batch-reader-off");
  await expect(notice).toContainText("Roam's reader has used today's limit. It starts again at 7:00 pm.");
  await expect(row(page)).toHaveCount(1);
  paused = false;
  await page.getByTestId("mm-batch").getByRole("button", { name: /try again/i }).first().click();
  await status(page, "needs_you");
  await expect(notice).toHaveCount(0);
});

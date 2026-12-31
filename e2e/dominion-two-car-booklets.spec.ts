import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { isPhone, sql } from "./placesChecks";
import { ANALYST, booklet, loadCars } from "./twoCarBookletsFixture";

/** Dominion → Manuals → Add a document: booklets that name two cars. Run: see playwright.two-car-booklets.config.ts */
const REAL = process.env.TANK_ROOMY_PDF ?? join(homedir(), ".roam-testcopy", "tank-roomy-2020-06.pdf");
const realBook = () => ({ name: "maintenancelist_2006_tank_roomy_passenger.pdf", mimeType: "application/pdf", buffer: readFileSync(REAL) });
type File = ReturnType<typeof realBook>;

const row = (page: Page) => page.getByTestId("mm-batch-row");
const versions = (page: Page) => page.getByTestId("mm-batch-version");
const keep = (page: Page) => page.getByTestId("mm-batch-keep");
const status = (page: Page, want: string) => expect(row(page).first()).toHaveAttribute("data-status", want, { timeout: 30_000 });

async function openWindow(page: Page) {
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  await expect(page.getByTestId("mm-batch")).toBeVisible();
}
async function add(page: Page, ...files: File[]) {
  await openWindow(page);
  await page.getByTestId("mm-batch").locator('input[type="file"]').setInputFiles(files);
}
async function fix(page: Page) {
  await page.getByTestId("mm-batch-fix").click();
  await expect(page.getByTestId("mm-batch-panel")).toBeVisible();
}
const saved = () => JSON.parse(sql("select coalesce(json_agg(m order by created_at),'[]') from maintenance_manual m where make='Toyota' and (car_scope is not null or title like '%Tank%')")) as Array<Record<string, any>>;
const nameOf = (ids: string[]) => sql(`select string_agg(model||' '||chassis_code||' '||engine_code||' '||production_start_year, ', ' order by model, chassis_code, engine_code) from vehicle_catalog where id in (${ids.map((one) => `'${one}'`).join(",")})`);

/** Nothing wider than the screen, and nothing too small to press. */
async function fits(page: Page) {
  const bad = await page.evaluate((min) => {
    const box = document.querySelector('[data-testid="mm-batch"]')!;
    const out: string[] = [];
    const scroll = document.querySelector('[data-testid="mm-batch-scroll"]')!;
    if (scroll.scrollWidth > scroll.clientWidth + 1) out.push("the window scrolls sideways");
    for (const e of box.querySelectorAll<HTMLElement>('[data-testid="mm-batch-version"], [data-testid="mm-batch-version-others"], [data-testid="mm-batch-keep"], [data-testid="mm-batch-fix"], [data-testid="mm-batch-upload-all"], [data-testid="mm-batch-filters"] button')) {
      const r = e.getBoundingClientRect();
      if (r.height < min - 0.5) out.push(`small: ${e.textContent} ${r.height}`);
      if (r.right > innerWidth + 1 && !e.closest('[data-testid="mm-batch-filters"]')) out.push(`off the screen: ${e.textContent}`);
    }
    return out;
  }, isPhone(page) ? 48 : 44);
  expect(bad).toEqual([]);
}

test.beforeEach(() => loadCars());
test.afterAll(() => loadCars());

test.describe("Toyota's own booklet, June 2020", () => {
  test.skip(!existsSync(REAL), "The real PDF is not on this computer");

  test("01 the right versions are ticked and the September 2020 Roomys cannot be", async ({ page }) => {
    await add(page, realBook());
    await status(page, "needs_you");
    await expect(row(page)).toContainText("This booklet names two cars: Tank and Roomy. Check the versions it is for.");
    await expect(row(page)).not.toContainText("not in your catalogue");
    await expect(row(page)).not.toContainText("now");
    await expect(page.getByTestId("mm-batch").getByRole("button", { name: /Add (this )?car/ })).toHaveCount(0);
    await fix(page);
    await expect(page.getByTestId("mm-batch-versions")).toContainText("Ticked: the versions on sale when the booklet was printed, June 2020.");
    await expect(versions(page)).toHaveCount(5);
    for (const one of await versions(page).all()) await expect(one).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("mm-batch-version-others").click();
    await expect(versions(page)).toHaveCount(8);
    const late = page.locator('[data-testid="mm-batch-version"][data-state="started_after"]');
    await expect(late).toHaveCount(3);
    for (const one of await late.all()) {
      await expect(one).toBeDisabled();
      await expect(one).toContainText("Started September 2020, after the booklet was printed (June 2020).");
    }
    await expect(page.getByTestId("mm-batch-version-built")).toHaveText("These versions were built November 2016 – August 2020.");
    await expect(page.getByTestId("mm-batch-engine")).toHaveCount(0);
    await fits(page);
  });

  test("02 confirmed, sent and saved for exactly those versions; its numbers wait for approval on the right engines", async ({ page }) => {
    test.setTimeout(150_000);
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    await expect(keep(page)).toHaveText("Confirm 5 versions");
    await keep(page).click();
    await status(page, "ready");
    await expect(page.getByTestId("mm-batch").getByRole("button", { name: "Can't add a car" })).toHaveCount(0);
    await page.getByRole("button", { name: "Upload this one" }).click();
    await status(page, "uploaded");
    const [book] = saved();
    expect([book.year_from, book.month_from, book.year_to, book.month_to]).toEqual([2016, 11, 2020, 8]);
    expect(nameOf(book.car_scope.confirmed)).toBe("Roomy M900A 1KR-FE 2016, Roomy M900A 1KR-VET 2018, Roomy M910A 1KR-FE 2016, Tank M900A 1KR-FE 2016, Tank M910A 1KR-FE 2016");
    expect(nameOf(book.car_scope.left_out)).toBe("Roomy M900A 1KR-FE 2020, Roomy M900A 1KR-VET 2020, Roomy M910A 1KR-FE 2020");
    expect(book.car_scope.note).toBe("Matched by print date, confirmed by you");
    // The database's own gate agrees, car by car.
    expect(sql(`select count(*) from vehicle_catalog c where mm_manual_covers_car('${book.id}', c.id) is null`)).toBe("5");
    expect(sql(`select distinct mm_manual_covers_car('${book.id}', id) from vehicle_catalog where id in (${book.car_scope.left_out.map((one: string) => `'${one}'`)})`)).toBe("you left this version out when you added the book");

    sql("select private.invoke_maintenance_manual_worker()");
    const rules = () => sql(`select coalesce(string_agg(coalesce(applies_to,'-')||' '||coalesce(interval_km::text,'-')||'/'||coalesce(severe_interval_km::text,'-')||' '||status, '; ' order by interval_km desc nulls last),'') from maintenance_task_templates where manual_id='${book.id}' and task_name ilike 'Engine oil%'`);
    await expect.poll(rules, { timeout: 90_000 }).toContain("15000/7500");
    expect(rules()).toContain("10000/5000");
    expect(sql(`select count(*) from maintenance_task_templates where manual_id='${book.id}' and status='active'`)).toBe("0");

    // Once approved (tried and undone here), each car's own schedule: turbo numbers on the turbo only, nothing on the
    // versions from September 2020, and the 4WD family gets its copy.
    const schedule = sql(`begin;
      update maintenance_task_templates set status='active' where manual_id='${book.id}';
      select maintenance_manual_share_rules('${book.id}');
      select 'CAR '||c.model||' '||c.chassis_code||' '||c.engine_code||' '||c.production_start_year||': '||coalesce((select string_agg(coalesce(s.interval_km::text,'-')||'/'||coalesce(s.hard_km::text,'-'), ' ' order by s.component_code) from mm_car_schedule(c.id) s where s.manual_id='${book.id}' and s.component_code in ('engine_oil_part','transmission')),'none')
      from vehicle_catalog c where c.model in ('Tank','Roomy') order by 1;
      rollback;`);
    expect(schedule.split("\n").filter((line) => line.startsWith("CAR ")).map((line) => line.trim())).toEqual([
      "CAR Roomy M900A 1KR-FE 2016: 15000/7500 50000/50000",
      "CAR Roomy M900A 1KR-FE 2020: none",
      "CAR Roomy M900A 1KR-VET 2018: 10000/5000 -/100000",
      "CAR Roomy M900A 1KR-VET 2020: none",
      "CAR Roomy M910A 1KR-FE 2016: 15000/7500 50000/50000",
      "CAR Roomy M910A 1KR-FE 2020: none",
      "CAR Tank M900A 1KR-FE 2016: 15000/7500 50000/50000",
      "CAR Tank M910A 1KR-FE 2016: 15000/7500 50000/50000",
    ]);
  });

  test("02b a second look at an empty page that fails never freezes the book", async ({ page }) => {
    test.setTimeout(150_000);
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    await keep(page).click();
    await status(page, "ready");
    await page.getByRole("button", { name: "Upload this one" }).click();
    await status(page, "uploaded");
    const [book] = saved();
    const pages = (where: string) => sql(`select count(*) from maintenance_manual_page_job where manual_id='${book.id}' and ${where}`);
    const work = () => sql("select private.invoke_maintenance_manual_worker()");
    work();
    await expect.poll(() => pages("page_no=5 and status='done'"), { timeout: 40_000 }).toBe("1");
    // As live had it on 31 Dec 2026: page 3 (an inspection list, no intervals) was read by Gemini and found empty. The
    // second look is DeepSeek's, whose stand-in answers with no rows, as it did on live: that read fails.
    sql(`update maintenance_manual set pages='{3,5}', page_from=3 where id='${book.id}'`);
    sql(`insert into maintenance_manual_page_job (manual_id, page_no, status, attempts, reader, rows_found, figure_words, finished_at) values ('${book.id}', 3, 'done', 1, 'gemini', 0, true, now())`);
    await expect.poll(() => {
      work();
      return pages("page_no=3 and empty_reread_at is not null");
    }, { timeout: 40_000, intervals: [5_000] }).toBe("1");
    await page.waitForTimeout(3_000); // the last second look is recorded before it is made
    expect(pages("status='done'")).toBe("2");
    expect(sql(`select status from maintenance_manual where id='${book.id}'`)).toBe("waiting_check");
    // The final checker takes the book: it is not waiting for a page nobody reads.
    expect(sql(`select count(*) from mm_final_rule_books_next(20) where manual_id='${book.id}'`)).toBe("1");
  });

  test("03 the same file twice: once in the list, and once already in the library", async ({ page }) => {
    await add(page, realBook(), { ...realBook(), name: "again.pdf" });
    // Both are read at once, so either one can be the copy.
    const statuses = () => row(page).evaluateAll((all) => all.map((one) => one.getAttribute("data-status")).sort());
    await expect.poll(statuses, { timeout: 30_000 }).toEqual(["copy", "needs_you"]);
    await fix(page);
    await keep(page).click();
    await expect.poll(statuses).toEqual(["copy", "ready"]);
    await page.getByRole("button", { name: "Upload this one" }).click();
    await expect.poll(() => saved().length, { timeout: 30_000 }).toBe(1);
    await expect.poll(statuses, { timeout: 30_000 }).toContain("uploaded");
    await add(page, realBook());
    await status(page, "already");
    expect(saved()).toHaveLength(1);
  });

  test("04 a version unticked by the owner is left out of the book", async ({ page }) => {
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    await versions(page).filter({ hasText: "Tank M910A" }).click();
    await expect(page.getByTestId("mm-batch-version-built")).toHaveCount(0);
    await expect(keep(page)).toHaveText("Confirm 4 versions");
    await keep(page).click();
    await status(page, "ready");
    await page.getByRole("button", { name: "Upload this one" }).click();
    await status(page, "uploaded");
    const [book] = saved();
    expect(nameOf(book.car_scope.confirmed)).not.toContain("Tank M910A");
    expect(nameOf(book.car_scope.left_out)).toContain("Tank M910A");
  });

  test("05 nothing ticked: the button is off and says why", async ({ page }) => {
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    for (const name of ["Tank M900A", "Tank M910A", "Roomy M910A", "1KR-VET", "Roomy M900A"]) await versions(page).filter({ hasText: name }).first().click();
    await expect(keep(page)).toBeDisabled();
    await expect(page.getByTestId("mm-batch-panel")).toContainText("Tick at least one version.");
  });

  test("06 only the Roomy is in the catalogue: the Tank is said to be missing, not dropped", async ({ page }) => {
    sql("update vehicle_catalog set model='Tanker' where model='Tank' and id::text like '7a4c%'");
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    await expect(page.getByTestId("mm-batch-version-missing")).toHaveText(/The booklet also names the Tank, which is not in your catalogue\. It will be added for the Roomy only\./);
    await expect(versions(page)).toHaveCount(3);
    await keep(page).click();
    await status(page, "ready");
  });

  test("07 offline: the check fails with a plain line, and works again when back", async ({ page, context }) => {
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    await context.setOffline(true);
    await keep(page).click();
    await expect(row(page)).toContainText("Roam couldn't check these cars. Press Fix, then confirm them again.");
    await status(page, "needs_you");
    await context.setOffline(false);
    await fix(page);
    await expect(keep(page)).toHaveText("Confirm 5 versions");
    await keep(page).click();
    await status(page, "ready");
  });

  test("08 a failed save keeps the row and can be sent again, as one book", async ({ page }) => {
    await add(page, realBook());
    await status(page, "needs_you");
    await fix(page);
    await keep(page).click();
    await status(page, "ready");
    let failed = 0;
    await page.route("**/maintenance-manuals/upload-url", (route) => (failed++ ? route.continue() : route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"The server is busy. Try again."}' })));
    await page.getByRole("button", { name: "Upload this one" }).click();
    await status(page, "not_sent");
    await expect(row(page)).toContainText("The server is busy. Try again.");
    expect(saved()).toHaveLength(0);
    await row(page).getByRole("button", { name: "Try again" }).click();
    await status(page, "uploaded");
    expect(saved()).toHaveLength(1);
  });

  test("09 closing or removing the file saves nothing", async ({ page }) => {
    await add(page, realBook());
    await status(page, "needs_you");
    await page.getByTestId("mm-batch").getByRole("button", { name: "Close", exact: true }).first().click();
    await page.getByTestId("mm-batch-keep-them").click();
    await fix(page);
    await page.getByRole("button", { name: "Remove file" }).click();
    await expect(page.getByTestId("mm-batch-drop")).toBeVisible();
    await page.getByTestId("mm-batch-cancel").click();
    await expect(page.getByTestId("mm-batch")).toHaveCount(0);
    expect(saved()).toHaveLength(0);
  });
});

test("10 no printed date: nothing is ticked and the owner chooses", async ({ page }) => {
  await add(page, await booklet({ model: "Tank/Roomy", printed_date: null, model_year: null }));
  await status(page, "needs_you");
  await expect(row(page)).not.toContainText("Built");
  await fix(page);
  await expect(page.getByTestId("mm-batch-versions")).toContainText("The booklet prints no date");
  await expect(keep(page)).toBeDisabled();
  if (await page.getByTestId("mm-batch-version-others").isVisible()) await page.getByTestId("mm-batch-version-others").click();
  await versions(page).filter({ hasText: "Tank M900A" }).click();
  await expect(keep(page)).toHaveText("Confirm 1 version");
  await keep(page).click();
  await status(page, "ready");
});

test("11 a one-name book works as before", async ({ page }) => {
  await add(page, await booklet({ model: "Roomy", printed_date: "2020-06-01" }));
  await status(page, "needs_you");
  await expect(row(page)).toContainText("engine");
  await fix(page);
  await expect(page.getByTestId("mm-batch-versions")).toHaveCount(0);
  await expect(page.getByTestId("mm-batch-engine")).toBeVisible();
  await page.getByRole("button", { name: "It covers every engine" }).click();
  await expect(keep(page)).toHaveText("Keep");
  await keep(page).click();
  await status(page, "ready");
});

test("12 a car that really is missing still offers Add car", async ({ page }) => {
  await add(page, await booklet({ model: "Porte", printed_date: "2020-06-01" }));
  await status(page, "not_in_catalogue");
});

test("13 a book for another country shows no Japanese versions", async ({ page }) => {
  await add(page, await booklet({ model: "Tank/Roomy", printed_date: "2020-06-01", market: null, country: null }));
  await status(page, "needs_you");
  await expect(row(page)).toContainText("Choose the country");
  await fix(page);
  await expect(page.getByTestId("mm-batch-panel")).toContainText("Choose the country below first.");
  await page.getByRole("button", { name: "Change country" }).click();
  await page.getByRole("group", { name: "Country" }).getByRole("button", { name: /Japan/ }).click();
  await expect(versions(page)).toHaveCount(5);
  await page.getByRole("button", { name: "Change country" }).click();
  await page.getByRole("group", { name: "Country" }).getByRole("button", { name: /Australia/ }).click();
  await expect(versions(page)).toHaveCount(0);
  await expect(keep(page)).toBeDisabled();
});

test.describe("look-only staff", () => {
  test.use({ storageState: ANALYST });
  test("14 cannot add a document", async ({ page }) => {
    await page.goto("/?page=maintenance-templates&tab=manuals");
    await expect(page.getByRole("button", { name: "Sign out" }).first()).toBeAttached();
    await page.waitForTimeout(2500);
    await expect(page.getByRole("button", { name: "Add a document" })).toHaveCount(0);
  });
});

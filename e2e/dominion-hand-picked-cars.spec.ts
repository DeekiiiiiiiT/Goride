import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { testcopyBook } from "../scripts/testcopy-reader.mjs";
import { isPhone, sql, sqlFile } from "./placesChecks";
import { booklet } from "./twoCarBookletsFixture";

/** Dominion → Manuals → Add a document: "Choose the cars myself", and the real Nissan books Roam once read wrong. Run: see playwright.two-car-booklets.config.ts */
const DIR = process.env.NISSAN_BOOKS_DIR ?? join(homedir(), ".roam-testcopy", "nissan-books");
const { PDFDocument, StandardFonts } = createRequire(`${process.cwd()}/apps/admin/package.json`)("@cantoo/pdf-lib");
const loadCars = () => sqlFile(readFileSync("e2e/fixtures/dominion-hand-picked-cars.sql", "utf8"));
type File = { name: string; mimeType: string; buffer: Buffer };

const ANSWER = { make: "Nissan", printed_date: null, model_year: null, doc_type: "owners_manual", fields: {} };
/** A real owner's manual, with the stand-in reader's answer in small print on its first page. Its own text and dates stay. */
async function realBook(name: string, model: string): Promise<File> {
  const pdf = await PDFDocument.load(readFileSync(join(DIR, name)), { ignoreEncryption: true, updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const full = { model_codes: [], first_edition_date: null, country: "Japan", market: "JP", engine_codes: [], engine: null, title: `TC hand ${model}`, page_offset: 0, pages: [{ pdf_page: 1, reason: "intervals" }], ...ANSWER, model };
  const box = pdf.getPage(0).getCropBox();
  testcopyBook(full).match(/.{1,110}/g)!.forEach((line, i, all) => pdf.getPage(0).drawText(line, { x: box.x + 30, y: box.y + 30 + (all.length - i) * 4, size: 3, font }));
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
}
/** A small made-up owner's manual Roam reads as this car. */
const madeUp = (model: string, more: Record<string, unknown> = {}) => booklet({ ...ANSWER, model, title: `TC hand ${model}`, ...more }) as Promise<File>;

const row = (page: Page) => page.getByTestId("mm-batch-row").first();
const versions = (page: Page) => page.getByTestId("mm-batch-version");
const keep = (page: Page) => page.getByTestId("mm-batch-keep");
const status = (page: Page, want: string) => expect(row(page)).toHaveAttribute("data-status", want, { timeout: 40_000 });
const codes = async (page: Page) => (await versions(page).locator("span span:first-child").allInnerTexts()).map((one) => one.split(" · ")[0]);
const saved = () => JSON.parse(sql("select coalesce(json_agg(m order by created_at),'[]') from maintenance_manual m where make in ('Nissan', 'Lexus') and identified::text like '%TC hand%'")) as Array<Record<string, any>>;
const covered = (id: string) => sql(`select coalesce(string_agg(chassis_code, ' ' order by chassis_code),'') from vehicle_catalog c where merged_into_id is null and mm_manual_covers_car('${id}', c.id) is null`);

async function add(page: Page, file: File, want: string) {
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByRole("button", { name: "Add a document" }).first().click();
  await page.getByTestId("mm-batch").locator('input[type="file"]').setInputFiles(file);
  await status(page, want);
}
const openRow = (page: Page) => row(page).getByRole("button", { name: "Open", exact: true }).click();
async function pick(page: Page, model: string, make = "Nissan") {
  const start = page.getByTestId("mm-batch-hand-pick");
  if (await start.isVisible()) await start.click();
  await page.getByTestId("mm-batch-hand-make").selectOption(make);
  await page.getByTestId("mm-batch-hand-model").selectOption(model);
}
async function upload(page: Page) {
  await page.getByRole("button", { name: "Upload this one" }).click();
  await status(page, "uploaded");
}

test.beforeEach(() => loadCars());
test.afterAll(() => loadCars());

test.describe("real Nissan books", () => {
  test.skip(!existsSync(DIR), "the Nissan PDFs are not on this computer");
  test.describe.configure({ timeout: 120_000 });
  for (const [what, file, model, kind, cars] of [
    ["01 a petrol Note is no longer read as a hybrid", "note-e12-petrol.pdf", "Note", "ice", "E12"],
    ["02 a Note e-POWER is the hybrid Note, by name and by kind", "note-e12-epower.pdf", "Note e-POWER", "hev", "HE12"],
  ]) {
    test(what, async ({ page }) => {
      await add(page, await realBook(file, model), "ready");
      await upload(page);
      const [book] = saved();
      expect([book.make, book.model, book.powertrain, covered(book.id)]).toEqual(["Nissan", "Note", kind, cars]);
    });
  }

  test("03 a later printing Roam puts on the next Serena: the right versions are chosen by hand, and only they get it", async ({ page }) => {
    await add(page, await realBook("serena-c26-reprint.pdf", "Serena"), "ready");
    await openRow(page);
    await pick(page, "Serena");
    await status(page, "needs_you");
    await expect(row(page)).toContainText("Tick the Nissan Serena versions this book is for.");
    expect(await codes(page)).toEqual(expect.arrayContaining([expect.stringContaining("C26"), expect.stringContaining("NC26"), expect.stringContaining("C27")]));
    await expect(keep(page)).toBeDisabled();
    for (const code of [/Serena C26/, /Serena NC26/]) await versions(page).filter({ hasText: code }).click();
    await expect(keep(page)).toHaveText("Confirm 2 versions");
    await keep(page).click();
    await status(page, "ready");
    await upload(page);
    const [book] = saved();
    expect([book.car_scope.basis, book.year_from, book.year_to, covered(book.id)]).toEqual(["picked", 2010, 2016, "C26 NC26"]);
  });
});

test("04 a Lexus RX450h is the catalogue's RX", async ({ page }) => {
  await add(page, await madeUp("RX450h", { make: "Lexus", model_codes: ["GYL20W"] }), "ready");
  await expect(row(page)).not.toContainText("not in your catalogue");
});

test("05 a car that is not in the catalogue: the choice is right there, and it uploads", async ({ page }) => {
  await add(page, await madeUp("Elgrand"), "not_in_catalogue");
  await page.getByTestId("mm-batch-choose-cars").click();
  await expect(page.getByTestId("mm-batch-hand-pick-panel")).toBeVisible();
  await expect(page.getByTestId("mm-batch-hand-make")).toHaveValue("Nissan");
  await pick(page, "Murano");
  await versions(page).filter({ hasText: "TZ51" }).first().click();
  await keep(page).click();
  await status(page, "ready");
  await expect(row(page)).toContainText("Nissan Murano");
  await expect(row(page)).not.toContainText("Elgrand");
  await upload(page);
  const [book] = saved();
  expect([book.model, covered(book.id)]).toEqual(["Murano", "TZ51"]);
  sql(`update maintenance_manual set status='stopped' where id='${book.id}'`);
  await page.goto(`/?page=maintenance-templates&tab=manuals&book=${book.id}`);
  await expect(page.getByText("Chosen by you")).toBeVisible();
});

test("06 tick all, untick all, and a changed tick is confirmed again", async ({ page }) => {
  await add(page, await madeUp("Elgrand"), "not_in_catalogue");
  await page.getByTestId("mm-batch-choose-cars").click();
  await pick(page, "Murano");
  const all = page.getByTestId("mm-batch-version-all");
  await expect(all).toHaveText(/Tick all 2/);
  await all.click();
  await expect(keep(page)).toHaveText("Confirm 2 versions");
  await keep(page).click();
  await status(page, "ready");
  await openRow(page);
  await versions(page).filter({ hasText: "PNZ51" }).click();
  await status(page, "needs_you");
  await all.click();
  await all.click();
  await expect(all).toHaveText(/Tick all 2/);
  await expect(keep(page)).toBeDisabled();
});

test("07 Cancel changes nothing, and one press brings Roam's answer back", async ({ page }) => {
  await add(page, await madeUp("Serena", { model_codes: ["C27"] }), "ready");
  await openRow(page);
  await page.getByTestId("mm-batch-hand-pick").click();
  await page.getByTestId("mm-batch-hand-cancel").click();
  await status(page, "ready");
  await pick(page, "Note");
  await status(page, "needs_you");
  await page.getByTestId("mm-batch-hand-undo").click();
  await status(page, "ready");
  await expect(row(page)).toContainText("Serena");
});

test("08 offline: a plain line and Try again, and it works when back", async ({ page, context }) => {
  await add(page, await madeUp("Elgrand"), "not_in_catalogue");
  await page.getByTestId("mm-batch-choose-cars").click();
  await context.setOffline(true);
  await pick(page, "Note");
  const panel = page.getByTestId("mm-batch-hand-pick-panel");
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(panel.getByRole("alert")).not.toContainText(/fetch|TypeError|undefined/i);
  await context.setOffline(false);
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(versions(page).first()).toBeVisible();
});

test("09 a country that sells none of it says so, and nothing can be sent", async ({ page }) => {
  await add(page, await madeUp("Elgrand"), "not_in_catalogue");
  await page.getByTestId("mm-batch-choose-cars").click();
  await pick(page, "Note");
  await page.getByRole("button", { name: "Change country" }).click();
  await page.getByRole("group", { name: "Country" }).getByRole("button", { name: /Australia/ }).click();
  await expect(page.getByTestId("mm-batch-version-none")).toContainText("Your catalogue has no Nissan Note sold in this country.");
  await expect(keep(page)).toBeDisabled();
});

test("10 fits the screen: nothing sideways, and every control is big enough to press", async ({ page }) => {
  await add(page, await madeUp("Elgrand"), "not_in_catalogue");
  await page.getByTestId("mm-batch-choose-cars").click();
  const check = () => page.evaluate((min) => {
    const scroll = document.querySelector('[data-testid="mm-batch-scroll"]')!;
    const out = scroll.scrollWidth > scroll.clientWidth + 1 ? ["the window scrolls sideways"] : [];
    for (const e of scroll.querySelectorAll<HTMLElement>("button, select")) {
      const r = e.getBoundingClientRect();
      // The row of filters is its own sideways list on a phone: reaching past the edge is how it works.
      const strip = e.parentElement!.scrollWidth > e.parentElement!.clientWidth + 1 && getComputedStyle(e.parentElement!).overflowX === "auto";
      if (r.width && (r.height < min - 0.5 || (r.right > innerWidth + 1 && !strip))) out.push(`${e.textContent?.slice(0, 40)} ${r.height} ${r.right}`);
      if (e.tagName === "SELECT" && parseFloat(getComputedStyle(e).fontSize) < 16) out.push("a list with small letters");
    }
    return out;
  }, isPhone(page) ? 48 : 44);
  expect(await check()).toEqual([]);
  await pick(page, "Note");
  await expect(versions(page).first()).toBeVisible();
  expect(await check()).toEqual([]);
});

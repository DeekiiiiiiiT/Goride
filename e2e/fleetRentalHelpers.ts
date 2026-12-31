import { expect, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { TESTCOPY_DB_CONTAINER } from "./testcopySlot";

export const ORG = "a7e50000-0000-4000-8000-0000000000a1";
export const HARBOUR = "a7e50000-0000-4000-8000-000000000001";

/** Reads or sets up fake data in this slot's own database. */
export function sql(text: string): string {
  return execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-At", "-q", "-v", "ON_ERROR_STOP=1"], { input: text, encoding: "utf8" }).trim();
}
/** Does something the way the app's server does, to get a rental ready for a check. */
export function act(action: string, data: Record<string, unknown>): Record<string, unknown> {
  const json = JSON.stringify(data).replaceAll("'", "''");
  return JSON.parse(sql(`select public.svc_rental_command('${ORG}', 'a7e50001-0000-4000-8000-0000000000a1', gen_random_uuid(), '${action}', '${json}'::jsonb, array['rentals.view','rentals.manage','rentals.money','rentals.licence','rentals.override','rentals.settings'])`));
}
export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
export const button = (at: Page | Locator, name: string | RegExp) => at.getByRole("button", { name }).first();
export const dialog = (page: Page) => page.locator('[role="dialog"]:visible').last();
/** A car of this check's own, so the phone, tablet and desktop runs never meet. */
export function newCar(id: string, plate: string, priced = true) {
  sql(`insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, year, status, vehicle_catalog_id, custody_status, service_lines, payload_json)
    values ('${id}', '${ORG}', 'vehicle:${id}', '${plate}', 'Toyota', 'Axio', 2018, 'Active', 'a7e5ca70-0000-4000-8000-000000000002', 'none', '{rental}',
      jsonb_build_object('id', '${id}', 'organizationId', '${ORG}', 'licensePlate', '${plate}', 'make', 'Toyota', 'model', 'Axio', 'year', 2018, 'status', 'Active', 'serviceLines', jsonb_build_array('rental'), 'vehicle_catalog_id', 'a7e5ca70-0000-4000-8000-000000000002', 'catalogStatus', 'matched', 'fitnessExpiry', (current_date + 300)::text, 'registrationExpiry', (current_date + 300)::text, 'insuranceExpiry', (current_date + 300)::text)) on conflict (id) do nothing`);
  if (priced) act("prices_save", { vehicleId: id, offered: true, dayMinor: 950000, weekMinor: 5600000, monthMinor: 20500000, depositMinor: 2000000, kmPerDay: 200, extraKmMinor: 3000, tankLitres: 40, insuranceCoversHire: true });
}
export const inDays = (n: number) => new Date(Math.ceil(Date.now() / 1_800_000) * 1_800_000 + n * 86_400_000).toISOString();
export function newRenter(name: string): string {
  return String(act("renter_save", { name, phone: "876-555-0177", birthDate: "1988-05-05", licenceExpiry: "2030-01-01", licenceMark: `m-${name}`, licenceCode: "testcopy", licenceLast3: "771" }).id);
}
/** Gives every photo box on this step a picture. */
export async function sixPhotos(page: Page) {
  const buffer = await page.screenshot({ type: "jpeg", quality: 40 });
  for (const side of ["Front", "Back", "Left", "Right", "Inside", "Dashboard"]) {
    const box = page.getByRole("button", { name: new RegExp(`^Take photo: ${side}`) }).first();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), box.click()]);
    await chooser.setFiles({ name: `${side}.jpg`, mimeType: "image/jpeg", buffer });
    await expect(page.getByRole("button", { name: new RegExp(`^${side}, taken`) })).toBeVisible();
  }
}
export async function onePhoto(page: Page, name: string | RegExp, at: Page | Locator = page) {
  const buffer = await page.screenshot({ type: "jpeg", quality: 40 });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(at, name).click()]);
  await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer });
}
export async function sign(page: Page) {
  const pad = page.getByRole("img", { name: /^Where .* signs$/ }).first();
  await pad.scrollIntoViewIfNeeded();
  const b = (await pad.boundingBox())!;
  await page.mouse.move(b.x + 30, b.y + 60);
  await page.mouse.down();
  for (const [x, y] of [[60, 90], [100, 40], [140, 100], [190, 50]] as const) await page.mouse.move(b.x + x, b.y + y, { steps: 4 });
  await page.mouse.up();
}
export const SHOTS = "playwright-report/rental-side-by-side";
/** A picture of the screen as it is, kept beside the drawings' check (never in the repo). */
export async function snap(page: Page, phone: string, web = phone): Promise<Buffer> {
  const size = isPhone(page) ? "phone" : page.viewportSize()!.width === 820 ? "tablet" : "desktop";
  await page.waitForTimeout(900);
  mkdirSync(`${SHOTS}/${size}`, { recursive: true });
  const app = await page.screenshot({ type: "jpeg", quality: 70 });
  writeFileSync(`${SHOTS}/${size}/${isPhone(page) ? phone : web}.jpg`, app);
  return app;
}
export async function openRental(page: Page, id: string, more = "") {
  await page.goto(`/rentals?rental=${id}${more}`);
  await expect(page.getByTestId("rental-page")).toBeVisible({ timeout: 30_000 });
}
/** An action from the rental's More list (a menu on big screens, a sheet on phones). */
export async function more(page: Page, name: string) {
  // The bottom bar has a More of its own: wait for the page's.
  await expect(page.getByTestId("rental-page").or(page.getByTestId("renter-page")).first()).toBeVisible({ timeout: 30_000 });
  await button(page, /^More$/).click();
  await page.getByRole("menuitem", { name }).or(dialog(page).getByRole("button", { name, exact: true })).first().click();
}
/** Nothing past the edge of the screen, and no button too small to tap. */
export async function looks(page: Page) {
  // Sheets grow into place: measure once they have stopped moving.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity), undefined, { timeout: 5_000 });
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page is ${document.documentElement.scrollWidth} wide on a ${window.innerWidth} screen`);
    for (const el of document.querySelectorAll<HTMLElement>("[data-testid] button, [role=dialog] button")) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(el).visibility !== "hidden" && r.height < 43 && !el.closest("header, nav") && el.getAttribute("role") !== "switch") out.push(`"${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" is ${Math.round(r.height)} tall`);
    }
    return [...new Set(out)];
  });
  expect(bad).toEqual([]);
}

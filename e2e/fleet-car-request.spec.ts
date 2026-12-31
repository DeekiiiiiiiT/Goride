import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { carNow, clear, fleetCar, letters, requestsOf } from "./fleetCarHelpers";
import { expectGoodLook, isPhone, openCarPage, openVehicles } from "./fleetVehiclesCheckHelpers";
import { lit, sql } from "./partnersCheckHelpers";
import { searchBox } from "./fleetPhoneFrame";
import { TESTCOPY_API } from "./testcopySlot";

/** A car Roam doesn't have, in Fleet: saving it sends it to Roam, and the screen says what really happened. FLEET_CAR_SHOTS=<folder outside the repo> keeps a picture of each screen. */
let model = "", plate = "";
const name = () => new RegExp(model, "i");
async function shot(page: Page, info: TestInfo, what: string) {
  await page.waitForTimeout(300); await expectGoodLook(page, info, what);
  if (process.env.FLEET_CAR_SHOTS) { mkdirSync(process.env.FLEET_CAR_SHOTS, { recursive: true }); await page.screenshot({ path: join(process.env.FLEET_CAR_SHOTS, `fleet-${info.project.name}-${what}.png`) }); }
}
/** The app's own save, with the signed-in person's key: the papers scan before it costs money, so it is left out. */
async function ask(page: Page, method: string, path: string, body?: unknown) {
  if (!page.url().startsWith("http")) await openVehicles(page);
  return page.evaluate(async ({ api, method, path, body }) => {
    const kept = Object.keys(localStorage).map((k) => localStorage.getItem(k) ?? "").find((v) => v.includes("access_token")) ?? "{}";
    const r = await fetch(`${api}/functions/v1/fleet-core${path}`, { method, headers: { Authorization: `Bearer ${JSON.parse(kept).access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }, { api: TESTCOPY_API, method, path, body });
}
const car = (more: Record<string, unknown> = {}) => ({ id: plate, licensePlate: plate, make: "Toyota", model, year: "2020", vin: "ZQ900A-0612345", ccRating: "996", status: "Inactive", color: "White", bodyType: "Wagon", serviceLines: ["rideshare"], ...more });
/** The notice on the car's page: in the page on a computer, behind the bell on a phone. */
async function notice(page: Page) {
  if (!isPhone(page)) return page.getByTestId("car-request");
  await page.getByRole("button", { name: /^Alerts/ }).first().click(); await page.waitForTimeout(500); return page.locator('[role="dialog"]:visible, main:visible').last();
}
/** The database refuses this run's requests, the way it did on live. */
const breakSave = () => sql(`create or replace function public.zq_refuse() returns trigger language plpgsql as $$ begin if upper(new.proposed_model) = '${model.toUpperCase()}' then raise exception 'refused for a check'; end if; return new; end $$; drop trigger if exists zq_refuse on public.vehicle_catalog_pending_requests; create trigger zq_refuse before insert on public.vehicle_catalog_pending_requests for each row execute function public.zq_refuse()`);
const mendSave = () => sql(`drop trigger if exists zq_refuse on public.vehicle_catalog_pending_requests; drop function if exists public.zq_refuse()`);

test.beforeEach(() => { const t = letters(); model = `ZQF${t}`; plate = `ZQ${t}`; });
test.afterEach(() => { mendSave(); clear(model); });

test("saving a car Roam doesn't have sends it, once, with its details and nothing private", async ({ page }) => {
  const first = await ask(page, "POST", "/vehicles", car()); expect([first.status, first.body.catalogRequest]).toEqual([200, "sent"]); expect((await ask(page, "POST", "/vehicles", car())).body.catalogRequest).toBe("sent"); expect(requestsOf(plate)).toBe("pending");
  const kept = sql(`select concat_ws(' ', proposed_make, proposed_model, proposed_year, proposed_facts) from public.vehicle_catalog_pending_requests where fleet_vehicle_id = ${lit(plate)}`); expect(kept).toContain('"frame": "ZQ900A"'); expect(kept).toContain('"cc": 996'); expect(kept).not.toContain("0612345");
  expect(sql(`select j.state || ' ' || j.group_key from public.catalog_research_job j join public.vehicle_catalog_pending_requests q on q.id = j.pending_request_id where q.fleet_vehicle_id = ${lit(plate)}`)).toMatch(/^needs_review vehicle:Toyota:/);
});
test("waiting: the list and the car's page say so", async ({ page }, info) => {
  fleetCar(plate, model); await openVehicles(page); await (await searchBox(page, "Search vehicles")).fill(model); await expect(page.getByText("Waiting for Roam to check").first()).toBeVisible(); await shot(page, info, "list-waiting");
  await openCarPage(page, name()); const box = await notice(page); await expect(box).toContainText("Waiting for Roam to check this car"); await expect(box).not.toContainText("couldn't send"); await shot(page, info, "waiting");
});
test("sent back: the reason is shown, and the list of cars with Roam has it", async ({ page }, info) => {
  fleetCar(plate, model); sql(`update public.vehicle_catalog_pending_requests set status = 'rejected', rejection_reason = 'Check the chassis number', resolved_at = now() where fleet_vehicle_id = ${lit(plate)}`);
  await openCarPage(page, name()); if (!isPhone(page)) { await page.getByRole("button", { name: "View pending requests" }).click(); const list = page.getByRole("dialog"); await expect(list).toContainText("Sent back"); await expect(list).toContainText("Check the chassis number"); await expect.poll(async () => { const b = await list.boundingBox(); return Math.round(b!.x + b!.width); }).toBe(page.viewportSize()!.width); await shot(page, info, "with-roam"); await list.getByRole("button", { name: "Close" }).first().click(); }
  const box = await notice(page); await expect(box).toContainText("Roam sent this car back"); await expect(box).toContainText("Check the chassis number"); await shot(page, info, "sent-back");
});
test("a car sent back: saved again the same it stays back, corrected it goes again", async ({ page }) => {
  await ask(page, "POST", "/vehicles", car()); sql(`update public.vehicle_catalog_pending_requests set status = 'rejected', rejection_reason = 'Check the year' where fleet_vehicle_id = ${lit(plate)}`);
  expect((await ask(page, "POST", "/vehicles", car())).body.catalogRequest).toBe("sent_back"); expect(requestsOf(plate)).toBe("rejected");
  expect((await ask(page, "POST", "/vehicles", car({ year: "2019" }))).body.catalogRequest).toBe("sent"); expect(requestsOf(plate)).toBe("rejected,pending");
});
test("not sent: the car is saved, the screen says so, Try again fails, then works", async ({ page }, info) => {
  breakSave(); const r = await ask(page, "POST", "/vehicles", car()); expect([r.status, r.body.catalogRequest]).toEqual([200, "failed"]); expect(carNow(plate)).toBe("pending_catalog Inactive"); expect(requestsOf(plate)).toBe("");
  await openCarPage(page, name()); let box = await notice(page); await expect(box).toContainText("We couldn't send this car"); await shot(page, info, "not-sent");
  await box.getByRole("button", { name: "Try again" }).first().click(); await expect(page.getByText("We couldn't send this car. Try again").first()).toBeVisible(); expect(requestsOf(plate)).toBe("");
  mendSave(); if (isPhone(page)) { await page.keyboard.press("Escape"); await openCarPage(page, name()); box = await notice(page); }
  await box.getByRole("button", { name: "Try again" }).first().click(); await expect(page.getByText("Sent to Roam").first()).toBeVisible(); expect(requestsOf(plate)).toBe("pending");
});
test("deleting the car closes its request, and an answer shows in Fleet by itself", async ({ page }) => {
  await ask(page, "POST", "/vehicles", car()); expect((await ask(page, "DELETE", `/vehicles/${plate}`)).status).toBe(200); expect(requestsOf(plate)).toBe("superseded");
  expect(sql(`select j.state from public.catalog_research_job j join public.vehicle_catalog_pending_requests q on q.id = j.pending_request_id where q.fleet_vehicle_id = ${lit(plate)}`)).toBe("not_found");
});
test("another company's car can't be sent", async ({ page }) => {
  fleetCar(plate, model, { sent: false }); sql(`update fleet.vehicles set organization_id = ${lit("00000000-0000-4000-8000-0000000000ff")}, payload_json = payload_json || '{"organizationId":"00000000-0000-4000-8000-0000000000ff"}' where id = ${lit(plate)}`);
  expect((await ask(page, "POST", `/vehicles/${plate}/catalog-request`)).status).toBe(404); expect(requestsOf(plate)).toBe("");
});

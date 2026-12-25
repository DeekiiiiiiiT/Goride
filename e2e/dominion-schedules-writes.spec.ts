import { expect, test, type Page } from "@playwright/test";
import loadSchedules from "./dominionSchedulesFixture";
import { isPhone, sql } from "./placesChecks";
import { FIT, HIACE, ROOMY, add, asStaff, card, countOf, inTop, open, param, partId, pickCar, rule, settled, step, told, top } from "./schedulesChecks";

/** Dominion → Service schedules: everything that changes the fake data. One at a time, each from fresh data. */
test.beforeEach(() => loadSchedules());
test.afterAll(() => loadSchedules());

const one = (id: string, what: string) => sql(`select ${what} from maintenance_task_templates where id='${id}'`);
const newest = (part: string, what: string) => sql(`select ${what} from maintenance_task_templates where component_id='${partId(part)}' order by created_at desc, id desc limit 1`);
const useCar = async (page: Page, make: string, model?: string) => {
  await inTop(page, /Pick a car/).click();
  await pickCar(page, make, model);
  if (await inTop(page, "Use this car").isDisabled()) await top(page).getByRole("radio").first().click();
  await inTop(page, "Use this car").click();
};
const toCheck = async (page: Page) => { await top(page).getByRole("button", { name: "Next: check" }).click(); await expect(page.getByRole("dialog", { name: /^Check (this change|and save)$/ })).toBeVisible(); };
/** Fills the form from the part's page: which cars, the number, then Roam or a part maker. */
async function fill(page: Page, who: string, make: string | null, model: string | undefined, km: string, months: string) {
  await add(page);
  await top(page).getByRole("radio", { name: who }).click();
  if (make) { await useCar(page, make, model); await expect(top(page)).toContainText(`${make} ${model ?? "Fit"}`); }
  await expect(top(page)).not.toContainText("Looking it up");
  await step(page);
  await top(page).getByLabel("Normal km").fill(km);
  await top(page).getByLabel("Normal months").fill(months);
  await step(page);
}

for (const [who, make, model, scope, part] of [["Every car", null, undefined, "global", "water_pump"], ["One model", "Toyota", "Hiace", "platform", "water_pump"], ["One engine", "Honda", undefined, "engine_family", "water_pump"], ["One version", "Honda", undefined, "variant", "water_pump"]] as const) {
  test(`31 add for ${who.toLowerCase()} and see it on the car @writes`, async ({ page }) => {
    await open(page, `&part=${partId(part)}`);
    await fill(page, who, make, model, "70000", "36");
    await toCheck(page);
    await expect(top(page)).toContainText("No schedule"); await expect(top(page)).toContainText("70,000 km or 36 months");
    await inTop(page, "Save schedule").click();
    await told(page, "Schedule saved");
    expect(newest(part, "template_scope||','||status||','||interval_km||','||interval_months||','||source_type")).toBe(`${scope},active,70000,36,roam_policy`);
    await expect(top(page)).toContainText("70,000 km"); // opens what was saved
    await open(page, `&car=${model === "Hiace" ? HIACE : make ? FIT : ROOMY}`);
    await expect(page.locator(".ss-row", { hasText: /water pump/i })).toContainText("70,000 km or 36 months");
  });
}

test("32 a car maker's number, with its book, page and hard use @writes", async ({ page }) => {
  await open(page, `&car=${HIACE}`);
  await add(page);
  await inTop(page, "Choose a part").click();
  await top(page).getByRole("textbox", { name: "Search a part" }).fill("fuel filter");
  await top(page).locator(".ss-parttiles button").first().click();
  await inTop(page, "Use this part").click();
  await expect(top(page).getByRole("radio", { name: "One model" })).toBeChecked(); // adding from a car keeps the car
  await expect(top(page)).toContainText("Toyota Hiace");
  await step(page);
  await top(page).getByLabel("Normal km").fill("40000");
  await top(page).getByLabel("Hard use km").fill("20000");
  await step(page);
  await top(page).getByRole("radio", { name: "Car maker" }).click();
  await top(page).getByRole("combobox").selectOption({ index: 1 });
  await top(page).getByLabel("Page", { exact: true }).fill("486");
  await top(page).getByRole("radio", { name: "Checked" }).click();
  await toCheck(page);
  await inTop(page, "Save schedule").click();
  await told(page, "Schedule saved");
  expect(newest("fuel_filter", "template_scope||','||status||','||interval_km||','||severe_interval_km||','||source_type||','||confidence||','||(manual_id is not null)||','||(evidence_page - (select page_offset from maintenance_manual m where m.id=manual_id))")).toBe("platform,active,40000,20000,maker_manual,confirmed,true,486");
});

test("33 save a draft: it is on no car, then finish it @writes", async ({ page }) => {
  await open(page, `&part=${partId("water_pump")}`);
  await fill(page, "Every car", null, undefined, "90000", "");
  await inTop(page, "Save as draft").click();
  await told(page, "Draft saved");
  expect(newest("water_pump", "status")).toBe("draft");
  await expect(top(page)).toContainText("Draft");
  await open(page, `&car=${ROOMY}`);
  await expect(page.locator(".ss-row", { hasText: /water pump/i })).toHaveCount(0);
  await open(page, `&part=${partId("water_pump")}&schedule=${newest("water_pump", "id")}`);
  await inTop(page, "Edit").click();
  await inTop(page, "Next: check").click();
  await inTop(page, "Save schedule").click();
  await told(page, "Schedule saved");
  expect(newest("water_pump", "status")).toBe("active");
});

test("34 edit a number: now and new, every other field kept @writes", async ({ page }) => {
  const kept = "applies_to||'|'||severe_interval_km||'|'||manual_id||'|'||evidence_page||'|'||platform_id||'|'||confidence||'|'||coalesce(year_from::text,'')";
  const before = one(rule(101), kept);
  await open(page, `&part=${partId("oil")}&schedule=${rule(101)}`);
  await inTop(page, "Edit").click();
  if (isPhone(page)) await inTop(page, /^How often/).click();
  await expect(top(page).getByLabel("Normal km")).toHaveValue("15,000");
  await top(page).getByLabel("Normal km").fill("12000");
  if (isPhone(page)) await inTop(page, "Done").click();
  await toCheck(page);
  await expect(top(page)).toContainText("15,000 km or 12 months"); await expect(top(page)).toContainText("12,000 km or 12 months");
  await inTop(page, "Save schedule").click();
  await told(page, "Schedule saved");
  expect(one(rule(101), "interval_km")).toBe("12000");
  expect(one(rule(101), kept)).toBe(before);
  await open(page, "&tab=history&kind=schedules");
  await page.locator(".ss-history .pm-row").first().click();
  await expect(top(page)).toContainText("15,000"); await expect(top(page)).toContainText("12,000");
});

test("35 edit a one-version schedule opened from a cold link keeps its car @writes", async ({ page }) => {
  await open(page, `&part=${partId("wipers")}&schedule=${rule(502)}`);
  await inTop(page, "Edit").click();
  if (isPhone(page)) await inTop(page, /^How often/).click();
  await top(page).getByLabel("Normal km").fill("13000");
  if (isPhone(page)) await inTop(page, "Done").click();
  await toCheck(page);
  await inTop(page, "Save schedule").click();
  await told(page, "Schedule saved");
  expect(one(rule(502), "interval_km||','||vehicle_catalog_id||','||template_scope")).toBe(`13000,${FIT},variant`);
});

test("36 retire: gone from every list, the car falls back @writes", async ({ page }) => {
  await open(page, `&part=${partId("oil")}&schedule=${rule(301)}`);
  if (isPhone(page)) await inTop(page, "More").click();
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await inTop(page, "Retire").click();
  await told(page, "Schedule retired");
  await expect(page.locator(".pm-pop")).toHaveCount(0);
  await expect(page.locator(".ss-box", { hasText: "Toyota Hiace" })).toHaveCount(0);
  expect(one(rule(301), "status||','||(archived_at is not null)")).toBe("retired,true");
  await open(page, `&car=${HIACE}`);
  await expect(page.locator(".ss-row", { hasText: "Engine oil" })).toContainText("5,000 km or 3 months");
});

test("37 same cars twice: keep one, the other is gone everywhere @writes", async ({ page }) => {
  await open(page, "&tab=review&wait=pair");
  const before = await countOf(page, "All").catch(() => 2);
  if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click();
  await page.getByRole("button", { name: /^Keep 24 months/ }).click();
  await told(page, "Kept");
  await expect(card(page, "All")).toHaveAttribute("aria-label", `All: ${before - 1}`);
  expect(one(rule(701), "status")).toBe("active");
  expect(one(rule(702), "status")).toBe("retired");
  await open(page, `&part=${partId("brake_fluid")}`);
  await expect(page.locator(".ss-box", { hasText: "Toyota Hiace" })).not.toContainText("40,000");
});

test("38 same cars twice: retire both asks first @writes", async ({ page }) => {
  await open(page, "&tab=review&wait=pair");
  if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click();
  await page.getByRole("button", { name: "Open the page" }).first().click();
  await expect(page.getByRole("dialog", { name: /page \d+/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Retire both" }).click();
  await inTop(page, "Back").click();
  expect(one(rule(701), "status")).toBe("active");
  await page.getByRole("button", { name: "Retire both" }).click();
  await inTop(page, "Retire both").click();
  await told(page, "Both retired");
  expect([one(rule(701), "status"), one(rule(702), "status")]).toEqual(["retired", "retired"]);
});

test("39 approve a waiting change: it is live @writes", async ({ page }) => {
  await open(page, "&tab=review&wait=request");
  if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click();
  await expect(page.locator(".pm-reviewcard")).toContainText("20,000 km or 12 months");
  await expect(page.locator(".pm-reviewcard")).toContainText("15,000 km or 12 months");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await told(page, "Approved. It's live");
  expect(one(rule(301), "interval_km||','||status")).toBe("15000,active");
  await expect(page.getByRole("heading", { name: /None of these waiting|All caught up/ })).toBeVisible();
});

test("40 turn a change down: a reason is needed @writes", async ({ page }) => {
  await open(page, "&tab=review&wait=request");
  if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click();
  await page.getByRole("button", { name: "Turn down" }).click();
  await expect(inTop(page, "Turn down")).toBeDisabled();
  await top(page).getByRole("textbox").fill("The book says 20,000");
  await inTop(page, "Turn down").click();
  await told(page, "Turned down");
  expect(one(rule(301), "interval_km")).toBe("20000");
  expect(sql("select status from catalog_governance_proposal where entity_table='maintenance_task_templates' order by created_at desc limit 1")).toBe("rejected");
});

test("41 support asks, the owner approves @writes", async ({ page, browser, baseURL, viewport }) => {
  test.setTimeout(200_000);
  await asStaff(browser, baseURL!, viewport, "platform_support", async (staff) => {
    await open(staff, `&part=${partId("oil")}&schedule=${rule(401)}`);
    await inTop(staff, "Edit").click();
    if (isPhone(staff)) await inTop(staff, /^How often/).click();
    await top(staff).getByLabel("Normal km").fill("18000");
    if (isPhone(staff)) await inTop(staff, "Done").click();
    await toCheck(staff);
    await expect(top(staff)).toContainText("Goes live when the owner approves it");
    await inTop(staff, "Send to the owner").click();
    await told(staff, "Sent to the owner");
    expect(one(rule(401), "interval_km")).toBe("20000");
    await open(staff, "&tab=review&wait=request");
    if (isPhone(staff)) await staff.locator(".pm-reviewrows button", { hasText: "Toyota Hilux" }).click(); else await staff.locator(".pm-reviewrows button", { hasText: "Toyota Hilux" }).click();
    await expect(staff.locator(".pm-reviewcard")).toContainText("Waiting for the owner");
    await expect(staff.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  });
  await open(page, "&tab=review&wait=request");
  await page.locator(".pm-reviewrows button", { hasText: "Toyota Hilux" }).click();
  await expect(page.locator(".pm-reviewcard")).toContainText("Test Platform Analyst");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await told(page, "Approved. It's live");
  expect(one(rule(401), "interval_km")).toBe("18000");
});

test("42 view only: no change button, and the server refuses @writes", async ({ browser, baseURL, viewport }) => {
  test.setTimeout(200_000);
  await asStaff(browser, baseURL!, viewport, "platform_analyst", async (page) => {
    for (const q of ["", "&view=part", `&car=${ROOMY}`, `&part=${partId("oil")}`, `&part=${partId("oil")}&schedule=${rule(101)}`, "&tab=review", "&tab=history", "&tab=manuals", "&tab=jobs", "&tab=supplies"]) {
      await open(page, q);
      await expect(page.locator(".ss").getByRole("alert"), q).toHaveCount(0);
      for (const name of ["Add a schedule", "Edit", "Retire", "Approve", "Turn down", "Retire both"]) await expect(page.locator(".ss").getByRole("button", { name, exact: true }), `${q} ${name}`).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Keep / })).toHaveCount(0);
    }
    const auth = await new Promise<string>((done) => { page.on("request", (r) => { const a = r.headers().authorization; if (a && r.url().includes("/admin/maintenance/")) done(a); }); void page.reload(); });
    for (const [method, path, data] of [["post", "rules", { task_name: "x" }], ["patch", `rules/${rule(101)}`, { interval_km: 1 }], ["post", `rules/${rule(101)}/retire`, {}], ["put", "hard-use-policy", { window_days: 1 }]] as const) {
      const res = await page.request[method](`http://127.0.0.1:54521/functions/v1/fleet-ops/admin/maintenance/${path}`, { headers: { authorization: auth }, data });
      expect(res.status(), `${method} ${path}`).toBe(403);
    }
    expect(one(rule(101), "interval_km||','||status")).toBe("15000,active");
  });
});

test("43 hard use rule: a wrong number is caught, a change is kept with who and when @writes", async ({ page }) => {
  const was = sql("select window_days from mm_hard_use_policy limit 1");
  try {
    await open(page);
    const openRule = async () => { if (isPhone(page)) await page.locator(".pm-headside").getByRole("button", { name: "More" }).click(); await page.getByRole("button", { name: "Hard use rule" }).click(); await expect(top(page).locator(".ss-gauge")).toBeVisible(); };
    await openRule();
    await expect(inTop(page, "Save")).toBeDisabled();
    const box = top(page).getByLabel(/^Measured over/);
    await box.fill("0"); await inTop(page, "Save").click();
    await expect(top(page).getByRole("alert")).toContainText("Measured over");
    await box.fill(String(Number(was) + 5));
    await inTop(page, "Close").click(); await inTop(page, "Keep editing").click();
    await inTop(page, "Save").click();
    await told(page, "Hard use rule saved");
    expect(sql("select window_days from mm_hard_use_policy limit 1")).toBe(String(Number(was) + 5));
    await openRule();
    await expect(top(page).locator(".pm-latest li").first()).toContainText("Test Platform Owner");
  } finally { sql(`update mm_hard_use_policy set window_days=${was}`); }
});

test("44 the starter set leaves what is there alone @writes", async ({ page }) => {
  const before = sql("select count(*) from maintenance_task_templates where status='active' and template_scope='platform'");
  await open(page);
  await page.locator(".pm-headside").getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Add Roam's starter set" }).click();
  await inTop(page, "Add them").click();
  await told(page, /Added \d+/);
  expect(sql("select count(*) from maintenance_task_templates where status='active' and template_scope='platform'")).toBe(before);
  await page.locator(".pm-headside").getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Add Roam's starter set" }).click();
  await inTop(page, "Add them").click();
  await told(page, "Added 0");
});

test("45 a double tap on Save adds one @writes", async ({ page }) => {
  await open(page, `&part=${partId("water_pump")}`);
  await fill(page, "Every car", null, undefined, "71000", "");
  await toCheck(page);
  await inTop(page, "Save schedule").dblclick().catch(() => {});
  await told(page, "Schedule saved");
  expect(sql(`select count(*) from maintenance_task_templates where component_id='${partId("water_pump")}' and interval_km=71000`)).toBe("1");
  expect(param(page, "schedule")).toBeTruthy();
  await settled(page);
});

test("46 a second schedule for the same cars is held, and the screen says so @writes", async ({ page }) => {
  await open(page, `&part=${partId("oil")}`);
  await fill(page, "One model", "Toyota", "Hiace", "18000", "12");
  await toCheck(page);
  await expect(top(page)).toContainText("This one will wait in Review");
  await expect(top(page)).not.toContainText("Goes live now");
  await inTop(page, "Save schedule").click();
  await told(page, "It waits in Review");
  expect(newest("oil", "status||','||interval_km")).toBe("needs_checking,18000");
  await open(page, `&car=${HIACE}`);
  await expect(page.locator(".ss-row", { hasText: "Engine oil" })).toContainText("20,000 km");
});

test("47 a needs-checking number a car uses: marked on the car, and Retire says what changes @writes", async ({ page }) => {
  sql(`update maintenance_task_templates set status='needs_checking' where id='${rule(302)}'`);
  await open(page, `&car=${HIACE}`);
  await expect(page.locator(".ss-row", { hasText: "Oil filter" })).toContainText("Needs checking");
  await open(page, "&tab=review&wait=check");
  if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click();
  await page.locator(".pm-reviewcard").getByRole("button", { name: "Retire", exact: true }).click();
  await expect(top(page)).toContainText("These cars will");
  await expect(top(page)).not.toContainText("no car changes");
  await inTop(page, "Retire").click();
  await told(page, "Schedule retired");
  expect(one(rule(302), "status")).toBe("retired");
});

test("48 approving a request that clashes says it waits @writes", async ({ page }) => {
  sql(`update catalog_governance_proposal set action='create_active_rule', entity_id=gen_random_uuid(), payload=jsonb_build_object('task_name','Engine oil','component_id','${partId("oil")}','template_scope','platform','platform_id','5c4ed001-0000-4000-8000-000000000003','interval_km',18000,'status','active','source_type','roam_policy','applicable_vehicle_classes',jsonb_build_array('car')) where status='pending'`);
  await open(page, "&tab=review&wait=request");
  if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await told(page, "it waits here");
  expect(newest("oil", "status")).toBe("needs_checking");
});

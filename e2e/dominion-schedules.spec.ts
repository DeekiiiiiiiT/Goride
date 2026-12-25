import { expect, test } from "@playwright/test";
import { contrast, healthy, isPhone, sql } from "./placesChecks";
import { API, FIT, HIACE, HILUX, ROOMY, ROOMY_TURBO, add, card, countOf, inTop, open, param, partId, pickCar, rule, settled, top } from "./schedulesChecks";

/** Dominion → Service schedules: everything that only reads. Run: see playwright.schedules.config.ts */
const rows = (page: import("@playwright/test").Page) => page.locator(isPhone(page) ? ".pm-placecards > li" : ".pm-table tbody tr, .ss-partgrid > li");

test("01 every number card opens exactly that many", async ({ page }) => {
  await open(page);
  const [scheduled, every, models, review] = [await countOf(page, isPhone(page) ? "On a schedule" : "Parts on a schedule"), await countOf(page, "For every car"), await countOf(page, isPhone(page) ? "Models" : "Models with their own numbers"), await countOf(page, "To review")];
  expect([scheduled, every, models, review]).toEqual(sql("with o as (select mm_schedule_overview() o) select (select count(*) from o, jsonb_array_elements(o->'parts') p where p->>'group'='scheduled')||','||(select count(*) from o, jsonb_array_elements(o->'parts') p where p->'everyone' is not null and jsonb_typeof(p->'everyone')='object')||','||(select jsonb_array_length(o->'models') from o)||','||(select (o->'review'->>'pairs')::int+(o->'review'->>'requests')::int+(o->'review'->>'checking')::int from o)").split(",").map(Number));
  await card(page, isPhone(page) ? "Models" : "Models with their own numbers").click();
  await expect(page.locator(".ss-models > li")).toHaveCount(models);
  await card(page, "For every car").click();
  await expect(rows(page)).toHaveCount(every);
  await expect(page.getByRole("button", { name: "Remove For every car" })).toBeVisible();
  await page.goBack(); await settled(page);
  await card(page, isPhone(page) ? "On a schedule" : "Parts on a schedule").click();
  await expect(rows(page)).toHaveCount(scheduled);
  await page.goBack(); await settled(page);
  await card(page, "To review").click();
  await settled(page);
  await expect(page.locator(".pm-reviewrows > li")).toHaveCount(review);
});

test("02 by part: the three groups add up, and each opens its own list", async ({ page }) => {
  await open(page, "&view=part");
  let sum = 0;
  for (const label of ["On a schedule", "Done when needed", "No schedule yet"]) {
    const n = await countOf(page, label); sum += n;
    await card(page, label).click();
    const more = page.getByRole("button", { name: "Show more" });
    while (await more.isVisible()) await more.click();
    await expect(rows(page)).toHaveCount(n);
  }
  expect(sum).toBe(Number(sql("select count(*) from maintenance_service_categories where kind='component' and status='active'")));
});

test("03 the car page shows the same numbers the app uses, normal and hard", async ({ page }) => {
  for (const car of [ROOMY, ROOMY_TURBO, HIACE, HILUX, FIT]) {
    const want = JSON.parse(sql(`select coalesce(jsonb_object_agg(component_id, jsonb_build_array(rule_id, interval_km, interval_months, hard_km, hard_months)),'{}') from mm_car_schedule('${car}') where rule_id is not null`));
    const got = page.waitForResponse((r) => r.url().includes("/admin/maintenance/preview") && r.url().includes(car) && r.ok());
    await open(page, `&car=${car}`);
    const items = (await (await got).json()).items as Array<Record<string, unknown>>;
    expect(Object.fromEntries(items.map((i) => [i.component_id, [i.rule_id, i.interval_km, i.interval_months, i.hard_km, i.hard_months]]))).toEqual(want);
    await expect(page.locator(".ss-list .ss-row")).toHaveCount(items.length);
    await page.getByRole("button", { name: "Hard use", exact: true }).click();
    await expect(page.locator(".ss-list .ss-row")).toHaveCount(items.length);
    expect((await page.locator(".ss-list").allTextContents()).join(" ")).not.toContain("—");
  }
});

test("04 every car in the catalogue follows the one picking rule", () => {
  expect(sql(`with c as (select vc.*, p.parent_id fam from vehicle_catalog vc left join vehicle_platform p on p.id=vc.platform_id),
    want as (select c.id car, k.id part, (mm_pick_part_rule(k.id,c.id,c.platform_id,c.fam,c.engine_family_id,lower(btrim(coalesce(c.vehicle_class,'car'))),c.production_start_year,array['active'])).id live from c cross join maintenance_service_categories k where k.kind='component' and k.status='active'),
    got as (select c.id car, s.component_id part, s.rule_id, s.not_on_car_reason why, s.status from c cross join lateral mm_car_schedule(c.id) s)
    select count(*) from want left join got using (car, part) where got.why is null and coalesce(got.status,'active')='active' and want.live is distinct from got.rule_id`)).toBe("0");
});

test("05 the car page is quick and asks the server little", async ({ page }) => {
  await open(page);
  const calls: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/functions/v1/") && r.method() !== "OPTIONS" && !r.url().includes("settings/preferences")) calls.push(r.url()); });
  await page.goto(`/?page=maintenance-templates&car=${ROOMY}`);
  const from = await page.evaluate(() => performance.now());
  await expect(page.locator(".ss-row").first()).toBeVisible();
  const ms = await page.evaluate(() => performance.now());
  console.log(`car page: ${Math.round(ms)} ms (${Math.round(from)} at start), ${calls.filter((u) => u.includes("/maintenance/")).length} schedule calls of ${calls.length}`);
  expect(ms).toBeLessThan(2000);
  expect(calls.filter((u) => u.includes("/maintenance/")).length).toBeLessThanOrEqual(3);
});

test("06 turbo and non-turbo show their own oil number, each labelled", async ({ page }) => {
  await open(page, `&part=${partId("oil")}`);
  const box = page.locator(".ss-box", { hasText: "Toyota Roomy · 2WD" });
  await expect(box).toContainText("Without turbo"); await expect(box).toContainText("15,000 km or 12 months");
  await expect(box).toContainText("Turbo"); await expect(box).toContainText("10,000 km or 12 months");
  await box.click();
  await inTop(page, "Turbo").click();
  await expect(top(page)).toContainText("10,000 km");
  await inTop(page, "Without turbo").click();
  await expect(top(page)).toContainText("15,000 km");
});

test("07 a hard-use-only number says so, never a dash", async ({ page }) => {
  await open(page, `&part=${partId("transmission")}`);
  await expect(page.locator(".ss-box", { hasText: "Toyota Roomy" })).toContainText("Hard use only");
  await open(page, `&schedule=${rule(106)}`);
  await expect(top(page)).toContainText("Not given in the book");
  await expect(top(page)).toContainText("100,000 km");
});

test("08 by distance shows every part once", async ({ page }) => {
  for (const use of ["", "&use=hard"]) {
    await open(page, `&car=${ROOMY}${use}`);
    const list = (await page.locator(".ss-row strong").allTextContents()).sort();
    await page.getByRole("button", { name: "By distance" }).click();
    await expect(page.locator(".ss-roadpart").first()).toBeVisible();
    expect((await page.locator(".ss-roadpart > span:not(.pm-tile)").allTextContents()).sort()).toEqual(list);
  }
});

test("09 no ids, codes or system words anywhere", async ({ page }) => {
  for (const q of ["", "&view=part", `&car=${ROOMY}`, `&car=${HILUX}`, `&part=${partId("oil")}`, `&part=${partId("oil")}&schedule=${rule(101)}`, "&tab=review", "&tab=history&days=0"]) {
    await open(page, q);
    const text = await page.locator(".ss").innerText();
    expect(text, q).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}|TC-[A-Z]|maker_manual|roam_policy|part_maker|needs_checking|as_needed|platform_|engine_family|template_|undefined|\bnull\b|NaN|\bsevere\b/);
  }
});

test("10 search finds cars and parts; nothing found can be cleared", async ({ page }) => {
  await open(page);
  if (isPhone(page)) await page.getByRole("button", { name: "Search cars and parts" }).click();
  const box = isPhone(page) ? top(page).getByRole("textbox") : page.getByRole("textbox", { name: "Search a car" });
  await box.fill("zzzz");
  await expect(page.getByRole("heading", { name: "Nothing matches" })).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).last().click();
  await expect(box).toHaveValue("");
  await box.fill("roomy 2020");
  await page.locator(".ss-hits .pm-row").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Toyota Roomy" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Service schedules" }).click();
  await expect(page.getByText("Opened lately")).toBeVisible();
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Search cars and parts" }).click();
    await top(page).getByRole("textbox").fill("engine oil");
    await page.locator(".ss-hits .pm-row").first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Engine oil" })).toBeVisible();
  }
});

test("11 pick a car: make, model, years, version, and Back a step", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Pick a car", exact: true }).click();
  await pickCar(page, "Toyota", "Roomy");
  await expect(top(page).getByRole("heading", { name: "Which years?" })).toBeVisible();
  await inTop(page, "Back").click();
  await expect(top(page).getByRole("heading", { name: "Which model?" })).toBeVisible();
  await top(page).locator(".ss-choices").getByRole("button", { name: "Roomy", exact: true }).click();
  await top(page).locator(".ss-choices").getByRole("button", { name: /2020/ }).first().click();
  if (await inTop(page, "See its schedule").isDisabled()) await top(page).getByRole("radio").first().click();
  await inTop(page, "See its schedule").click();
  await expect(page.getByRole("heading", { level: 1, name: "Toyota Roomy" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("12 car page: ⋯, another car, Vehicles, export, not on this car", async ({ page }) => {
  await open(page, `&car=${HILUX}`);
  const away = page.getByRole("button", { name: /Not on this car/ });
  await expect(away).toHaveAttribute("aria-expanded", "false");
  await away.click();
  await expect(page.locator(".ss-away")).toContainText("Timing chain, no belt");
  await page.locator(".ss-carhead").getByRole("button", { name: "More" }).click();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export this schedule" }).click();
  const text = await (await (await file).createReadStream()).toArray();
  expect(Buffer.concat(text).toString("utf8")).toContain("Engine oil");
  await page.locator(".ss-carhead").getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Open in Vehicles" }).click();
  await expect.poll(() => param(page, "page")).toBe("motor-vehicles");
  expect(param(page, "car")).toBe(HILUX);
});

test("13 filters: count on the button equals the list, chips clear one by one", async ({ page }) => {
  await open(page, "&view=part");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await top(page).getByRole("checkbox", { name: /Car maker/ }).click();
  await inTop(page, "Own numbers").click();
  const label = (await top(page).getByRole("button", { name: /^Show \d+/ }).textContent())!;
  await top(page).getByRole("button", { name: /^Show \d+/ }).click();
  await expect(rows(page)).toHaveCount(Number(label.match(/\d+/)![0]));
  expect(param(page, "src")).toBe("maker_manual");
  await page.reload(); await settled(page);
  await expect(rows(page)).toHaveCount(Number(label.match(/\d+/)![0]));
  await page.getByRole("button", { name: "Remove Car maker" }).click();
  await page.getByRole("button", { name: "Remove Own numbers" }).click();
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
  for (const [word, code] of [["Draft", "draft"], ["Needs checking", "needs_checking"]] as const) {
    await page.locator(".pm-findrow").getByRole("button", { name: /^Filters/ }).click();
    await inTop(page, word).click();
    await top(page).getByRole("button", { name: /^Show \d+/ }).click();
    await expect(rows(page)).toHaveCount(Number(sql(`select count(distinct component_id) from maintenance_task_templates where status='${code}' and archived_at is null and component_id in (select id from maintenance_service_categories where status='active')`)));
  }
});

test("14 part search, area, no match, clear", async ({ page }) => {
  await open(page, "&view=part");
  await page.getByRole("textbox", { name: "Search a part" }).fill("brake");
  const shown = await rows(page).allTextContents();
  expect(shown.length).toBeGreaterThan(0);
  for (const t of shown) expect(t.toLowerCase()).toContain("brake");
  await page.getByRole("textbox", { name: "Search a part" }).fill("qqqq");
  await expect(page.getByRole("heading", { name: "No parts match" })).toBeVisible();
  await page.locator(".pm-empty").getByRole("button", { name: "Clear search" }).click();
  const area = page.getByRole("group", { name: "Area" }).getByRole("button", { name: /Brakes/ });
  const n = Number((await area.locator("small").textContent())!);
  await area.click();
  await expect(rows(page)).toHaveCount(n);
});

test("15 a part without a schedule, and one done when needed", async ({ page }) => {
  await open(page, `&part=${partId("water_pump")}`);
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(/No schedule yet|Done when needed/);
  await open(page, "&part=00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "This part isn't here any more" })).toBeVisible();
});

test("16 one schedule: source, covers, and what it replaces", async ({ page }) => {
  await open(page, `&part=${partId("oil")}&schedule=${rule(101)}`);
  for (const words of ["15,000 km", "or 12 months", "7,500 km", "Toyota Roomy maintenance list (Japan, June 2021)", "Car maker", "Checked", "Without turbo", "Used in place of every car's 5,000 km or 3 months"]) await expect(top(page)).toContainText(words);
  await inTop(page, "Open the page").click();
  await expect(page.getByRole("dialog", { name: /page \d+/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await inTop(page, "More").click();
  await page.getByRole("button", { name: "See its history" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
  expect(param(page, "kind")).toBe("schedules");
});

test("17 a retired schedule's old link says so", async ({ page }) => {
  await open(page, "&schedule=00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "This schedule was retired" })).toBeVisible();
  await inTop(page, "Close").click();
  await expect(page.locator(".pm-pop")).toHaveCount(0);
});

test("18 back, reload and a copied link", async ({ page }) => {
  await open(page, "&view=part");
  await page.getByRole("textbox", { name: "Search a part" }).fill("engine oil");
  if (isPhone(page)) await rows(page).getByRole("button").first().click(); else await page.locator(".pm-namecell").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Engine oil" })).toBeVisible();
  await page.locator(".ss-box", { hasText: "Toyota Hilux" }).click();
  await expect(top(page)).toBeVisible();
  const link = page.url();
  await page.reload(); await settled(page);
  await expect(top(page)).toContainText("Toyota Hilux");
  await page.goBack();
  await expect(page.locator(".pm-pop")).toHaveCount(0);
  await page.goBack(); await settled(page);
  await expect(page.getByRole("textbox", { name: "Search a part" })).toHaveValue("engine oil");
  await page.goto(link); await settled(page);
  await expect(top(page)).toContainText("20,000 km");
});

test("19 the form says what is missing, one thing at a time", async ({ page }) => {
  await open(page, `&part=${partId("fuel_filter")}`);
  await add(page);
  const phone = isPhone(page);
  const next = () => (phone ? top(page).getByRole("button", { name: /^Next/ }) : inTop(page, "Next: check")).click();
  const alert = top(page).getByRole("alert");
  await top(page).getByRole("radio", { name: "One model" }).click();
  await next(); await expect(alert).toContainText(/car/i);
  await inTop(page, /Pick a car/).click();
  await pickCar(page, "Toyota", "Hiace");
  if (await inTop(page, "Use this car").isDisabled()) await top(page).getByRole("radio").first().click();
  await inTop(page, "Use this car").click();
  await expect(top(page)).toContainText("Toyota Hiace");
  await next(); if (phone) await next();
  await expect(alert).toContainText(/km or the months/);
  await top(page).getByLabel("Normal km").fill("40000");
  await expect(top(page).getByLabel("Normal km")).toHaveValue("40,000");
  if (phone) await next();
  await top(page).getByRole("radio", { name: "Car maker" }).click();
  await expect(top(page).getByRole("combobox")).toBeVisible();
  await next(); await expect(alert).toBeVisible();
  await top(page).getByRole("combobox").selectOption({ index: 1 });
  await next(); await expect(alert).toContainText(/page/i);
  await top(page).getByLabel("Page", { exact: true }).fill("486");
  await next(); await expect(alert).toContainText(/hard/i); // on a phone this goes back to the numbers
  await top(page).getByRole("checkbox").check();
  if (phone) await next();
  await next();
  await expect(page.getByRole("dialog", { name: phone ? "Check and save" : "Check this change" })).toContainText("40,000 km");
  await inTop(page, "Back").click();
  await inTop(page, "Close").click();
  await expect(top(page)).toContainText("What you typed will be lost");
  await inTop(page, "Keep editing").click();
  await inTop(page, "Close").click();
  await inTop(page, "Leave").click();
  await expect(page.locator(".pm-pop")).toHaveCount(0);
});

test("20 upload a manual from the form and come back: nothing is lost", async ({ page }) => {
  await open(page, `&part=${partId("fuel_filter")}`);
  await add(page);
  const phone = isPhone(page);
  await top(page).getByRole("radio", { name: "One model" }).click();
  await inTop(page, /Pick a car/).click();
  await pickCar(page, "Honda");
  if (await inTop(page, "Use this car").isDisabled()) await top(page).getByRole("radio").first().click();
  await inTop(page, "Use this car").click();
  await expect(top(page)).toContainText("Honda Fit");
  if (phone) await inTop(page, "Next").click();
  await top(page).getByLabel("Normal km").fill("60000");
  await top(page).getByRole("checkbox").check();
  if (phone) await inTop(page, "Next").click();
  await top(page).getByRole("radio", { name: "Car maker" }).click();
  await inTop(page, "Upload a manual").click();
  await expect(page.getByRole("navigation", { name: "Service schedules" }).getByRole("button", { name: "Manuals" })).toHaveAttribute("aria-current", "page");
  const other = page.getByRole("dialog");
  await expect(page.getByText("Your schedule is kept")).toBeAttached();
  if (await other.count()) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Back to the schedule" }).click();
  await expect(top(page).getByRole("radio", { name: "Car maker" })).toBeChecked();
  if (phone) await inTop(page, "Back").click();
  await expect(top(page).getByLabel("Normal km")).toHaveValue("60,000");
  await expect(top(page)).toContainText("Honda Fit");
});

test("21 retire asks first; Keep it changes nothing", async ({ page }) => {
  await open(page, `&part=${partId("oil")}&schedule=${rule(301)}`);
  if (isPhone(page)) await inTop(page, "More").click();
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await expect(top(page)).toContainText("These cars will use every car's number: 5,000 km or 3 months");
  await inTop(page, "Keep it").click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(sql(`select status from maintenance_task_templates where id='${rule(301)}'`)).toBe("active");
});

test("22 history: kinds, search, dates, one change, export", async ({ page }) => {
  await open(page, "&tab=history&days=0");
  await expect(page.locator(".ss-history .pm-row").first()).toBeVisible();
  await page.getByRole("button", { name: "Schedules", exact: true }).last().click();
  await settled(page);
  for (const t of await page.locator(".ss-history .pm-row small").allTextContents()) expect(t).toContain("Schedule");
  await page.getByRole("textbox", { name: "Search history" }).fill("qqqq");
  await expect(page.getByRole("heading", { name: "No changes match" })).toBeVisible();
  await page.locator(".pm-empty").getByRole("button", { name: "Clear search" }).click();
  await page.locator(".ss-history .pm-row").first().click();
  await expect(top(page)).toContainText("Roam setup");
  await inTop(page, "Close").click();
  await page.getByRole("button", { name: /^Dates/ }).click();
  await top(page).getByRole("radio", { name: "Last 7 days" }).click();
  expect(param(page, "days")).toBe("7");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  await file;
});

test("23 the tabs are the same on every page; the old tabs still open", async ({ page }) => {
  await open(page);
  const nav = page.getByRole("navigation", { name: "Service schedules" });
  for (const tab of ["Manuals", "Jobs", "Supplies", "Review", "History", "Schedules"]) {
    await nav.getByRole("button", { name: new RegExp(`^${tab}`) }).click();
    await settled(page);
    await expect(nav.getByRole("button", { name: new RegExp(`^${tab}`) })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("button")).toHaveCount(6);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
  }
});

test("24 loading, a server fault, then Try again", async ({ page }) => {
  let broken = true;
  for (const [match, query, title] of [["overview*", "", "Couldn't load the schedules"], ["preview*", `&car=${ROOMY}`, "Couldn't load this car"], ["review-list*", "&tab=review", "Couldn't load Review"], ["history*", "&tab=history", "Couldn't load history"]] as const) {
    broken = true;
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route(`${API}${match}`, async (route) => { if (route.request().method() === "OPTIONS" || !broken) return route.fallback(); return route.fulfill({ status: 500, json: { error: "x" } }); });
    await page.goto(`/?page=maintenance-templates${query}`);
    await expect(page.locator(".ss [aria-label='Loading']").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 20_000 });
    broken = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0, { timeout: 20_000 });
  }
});

test("25 offline: what is on screen stays, and saving says nothing changed", async ({ page, context }) => {
  await open(page, `&part=${partId("oil")}&schedule=${rule(301)}`);
  await context.setOffline(true);
  if (isPhone(page)) await inTop(page, "More").click();
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await inTop(page, "Retire").click();
  await expect(top(page).getByRole("alert")).toHaveText("You're offline. Nothing was changed.");
  await expect(inTop(page, "Retire")).toBeEnabled();
  await context.setOffline(false);
});

test("26 nothing waiting: no badge, All caught up", async ({ page }) => {
  await page.route(`${API}overview*`, async (route) => { if (route.request().method() === "OPTIONS") return route.fallback(); const r = await route.fetch(); const j = await r.json(); return route.fulfill({ response: r, json: { ...j, review: { ...j.review, pairs: 0, requests: 0, checking: 0 } } }); });
  await page.route(`${API}review-list*`, async (route) => { if (route.request().method() === "OPTIONS") return route.fallback(); const r = await route.fetch(); const j = await r.json(); return route.fulfill({ response: r, json: Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Array.isArray(v) ? [] : v])) }); });
  await open(page, "&tab=review");
  await expect(page.getByRole("heading", { name: "All caught up" })).toBeVisible();
  await expect(page.locator(".pm-navcount")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to Schedules" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Service schedules" })).toBeVisible();
});

test("27 the keyboard: Escape closes the top pop-up only, focus stays inside", async ({ page }) => {
  await open(page, `&part=${partId("oil")}&schedule=${rule(101)}`);
  for (let i = 0; i < 14; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".pm-pop")))).toBe(true);
  await inTop(page, "More").click();
  await page.keyboard.press("Escape");
  await expect(top(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".pm-pop")).toHaveCount(0);
});

const LOOK: Array<[string, () => string, ((page: import("@playwright/test").Page) => Promise<void>)?]> = [
  ["by car", () => ""], ["by part", () => "&view=part"], ["done when needed", () => "&view=part&group=as_needed"], ["no match", () => "&view=part&q=qqqq"],
  ["car", () => `&car=${ROOMY}`], ["car, hard use", () => `&car=${ROOMY}&use=hard`], ["car, by distance", () => `&car=${ROOMY}&show=road`],
  ["part", () => `&part=${partId("oil")}`], ["schedule", () => `&part=${partId("oil")}&schedule=${rule(101)}`],
  ["add", () => `&part=${partId("oil")}`, add],
  ["choose a part", () => "&view=part", async (page) => { await add(page); await inTop(page, "Choose a part").click(); }],
  ["edit", () => `&part=${partId("oil")}&schedule=${rule(101)}`, async (page) => { await inTop(page, "Edit").click(); }],
  ["pick a car", () => "", async (page) => { await page.getByRole("button", { name: "Pick a car", exact: true }).click(); }],
  ["filters", () => "&view=part", async (page) => { await page.getByRole("button", { name: "Filters", exact: true }).click(); }],
  ["hard use rule", () => "", async (page) => { if (isPhone(page)) await page.getByRole("button", { name: "More" }).click(); await page.getByRole("button", { name: "Hard use rule" }).click(); await expect(top(page).locator(".ss-gauge")).toBeVisible(); }],
  ["review", () => "&tab=review"], ["review, an approval", () => "&tab=review&wait=request", async (page) => { if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click(); }],
  ["review, a pair", () => "&tab=review&wait=pair", async (page) => { if (isPhone(page)) await page.locator(".pm-reviewrows button").first().click(); }],
  ["history", () => "&tab=history&days=0"],
];
for (const dark of [false, true]) for (const [name, query, act] of LOOK) test(`look ${dark ? "dark" : "light"}: ${name}`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, query(), dark);
  await act?.(page);
  await healthy(page, (await page.locator(".pm-pop").count()) ? ".pm-popwrap:last-of-type .pm-pop" : ".pm");
  await contrast(page);
  expect(errors).toEqual([]);
});

test("28 the form tells the truth: books that won't load, a limit that stays, no draft while looking up", async ({ page }) => {
  const phone = isPhone(page);
  let slow = false;
  await page.route(`${API}car-scope*`, async (route) => { if (slow && route.request().method() !== "OPTIONS") await new Promise((r) => setTimeout(r, 2500)); await route.fallback(); });
  await page.route("**/maintenance-manuals?*platform_id=*", async (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 500, json: { error: "x" } })));
  await open(page, `&part=${partId("oil")}&schedule=${rule(101)}`);
  await inTop(page, "Edit").click();
  const section = async (name: RegExp) => { if (phone) await inTop(page, name).click(); };
  await section(/^Which cars/);
  await expect(top(page)).toContainText("Only for: Without turbo");
  slow = true;
  await inTop(page, /Toyota Roomy/).click();
  await pickCar(page, "Toyota", "Hiace");
  if (await inTop(page, "Use this car").isDisabled()) await top(page).getByRole("radio").first().click();
  await inTop(page, "Use this car").click();
  await expect(top(page)).toContainText("Only for: Without turbo");
  if (phone) { await expect(inTop(page, "Done")).toBeEnabled({ timeout: 20_000 }); await inTop(page, "Done").click(); }
  await expect(inTop(page, "Next: check")).toBeEnabled({ timeout: 20_000 });
  await inTop(page, "Next: check").click();
  await expect(top(page).locator("[role=alert]").last()).toContainText("Couldn't load the books");
  await expect(top(page)).not.toContainText("No book for this car yet");
});

test("29 a save the server never answers says so in plain words, and keeps what was typed", async ({ page }) => {
  await page.route(`${API}rules/*`, async (route) => (route.request().method() === "PATCH" ? route.fulfill({ status: 502, body: "bad gateway" }) : route.fallback()));
  await open(page, `&part=${partId("wipers")}&schedule=${rule(502)}`);
  await inTop(page, "Edit").click();
  if (isPhone(page)) await inTop(page, /^How often/).click();
  await top(page).getByLabel("Normal km").fill("13000");
  if (isPhone(page)) await inTop(page, "Done").click();
  await inTop(page, "Next: check").click();
  await inTop(page, "Save schedule").click();
  await expect(top(page)).toContainText("The server didn't answer");
  await expect(top(page)).not.toContainText("HTTP");
  await expect(top(page)).toContainText("13,000 km");
});

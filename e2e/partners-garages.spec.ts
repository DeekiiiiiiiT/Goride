import { randomUUID } from "node:crypto";
import { as, btn, expect, isPhone, lit, look, open, person, putPin, sBtn, sheet, sql, store, test, toast, type Person, type Store } from "./partnersCheckHelpers";

/** Garages join (docs/plans/plug-mechanics.md §12, tests 1 to 4, 43 and 44). The server's side: supabase/tests/partners_mechanics_sections_checks.sql. */
type Page = Parameters<typeof btn>[0];
const garage = (status = "approved", name?: string) => store(status, name, ["mechanics"]);
const both = (status = "approved") => store(status, undefined, ["auto_parts", "mechanics"]);
const card = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const step = (page: Page, key: string) => page.locator(`[data-step=${key}]`);
const states = (page: Page) => page.locator("[data-step]").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute("data-step"), e.getAttribute("data-state")])));
const section = (s: Store, key: string, q: string) => sql(`update partners.business_section set ${q} where business_id = ${lit(s.id)} and section = ${lit(key)}`);
const nav = (page: Page) => page.getByRole("navigation", { name: isPhone(page) ? "Main" : "Mechanics" });
/** Everything a garage needs, with Roam's yes to each. */
function ready(s: Store, by: Person) {
  const id = randomUUID(); const key = `partner-parts/${s.id}/${id}`;
  sql(`update partners.location set address = '5 Garage Road', phone = '876-555-0101', on_plug = true, lat = ${17.95 + Math.random() * 0.4}, lng = ${-77.8 + Math.random()} where id = ${lit(s.shop)};
    insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at) values (${lit(id)}, ${lit(s.id)}, ${lit(`${key}.webp`)}, ${lit(`${key}-s.webp`)}, 1600, 1200, 9000, ${lit(id)}, 'x', ${lit(s.owner.id)}, now(), 'yes', now());
    insert into partners.shop_photo (location_id, photo_id, business_id) values (${lit(s.shop)}, ${lit(id)}, ${lit(s.id)});
    select partners.admin_check_shop(${lit(by.id)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${id}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
}
const roam = async () => { const p = await person("Roam Staff"); sql(`insert into explorer.staff (user_id, access) values (${lit(p.id)}, 'owner')`); return p; };

test("a mechanic joins: pick, business, shop, finish; closed halfway it keeps the pick (1)", async ({ page }) => {
  const p = await person("Gary Garage"); await open(page, p); await expect(page.getByRole("heading", { name: "What do you do?" })).toBeVisible();
  const pick = page.getByRole("checkbox", { name: "Mechanic or tyre shop" }); await page.getByText("Mechanic or tyre shop").click(); await expect(pick).toBeChecked(); await look(page, "g-pick"); await page.reload(); await expect(pick).toBeChecked();
  await page.getByText("Mechanic or tyre shop").click(); await expect(pick).not.toBeChecked(); await btn(page, "Next").click(); await expect(page.getByText("Pick what you do.")).toBeVisible(); await page.getByText("Mechanic or tyre shop").click(); await btn(page, "Next").click();
  await page.getByLabel("Business name").fill("Gary's Garage"); await page.getByLabel("Phone").fill("876-555-0111"); await page.getByLabel("Parish").selectOption("Portland"); await btn(page, "Next").click();
  await btn(page, "Back").click(); await btn(page, "Back").click(); await expect(pick).toBeChecked(); await btn(page, "Next").click(); await expect(page.getByLabel("Business name")).toHaveValue("Gary's Garage"); await btn(page, "Next").click();
  await expect(page.getByText(/stock/i)).toHaveCount(0); await page.getByLabel("Address").fill("1 Harbour Street"); await putPin(page); await look(page, "g-shop");
  let sent = 0; page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/join")) sent++; }); await btn(page, "Finish").dblclick(); await expect(page.getByRole("heading", { name: "You're in" })).toBeVisible(); expect(sent).toBe(1); await expect(page.getByText(/stock/i)).toHaveCount(0); await look(page, "g-joined");
  expect(sql(`select string_agg(section, ',' order by section) from partners.business_section s join partners.member m using (business_id) where m.user_id = ${lit(p.id)} and is_on`)).toBe("mechanics");
  await btn(page, /Finish your shop/).click(); await expect(page).toHaveURL(/\/shops\//); await page.goto("/");
  await expect(page.getByRole("heading", { name: "Get your first order" })).toBeVisible(); expect(await states(page)).toMatchObject({ business: "waiting", map: "waiting", photo: "todo", mechanics: "waiting" }); await look(page, "g-home-waiting");
});

test("join while the signal is down, then again: nothing is lost (1)", async ({ page }) => {
  const p = await person("Gary Garage"); await open(page, p); await page.getByText("Mechanic or tyre shop").click(); await btn(page, "Next").click(); await page.getByLabel("Business name").fill("Gary's Garage"); await page.getByLabel("Phone").fill("876-555-0111"); await page.getByLabel("Parish").selectOption("Portland"); await btn(page, "Next").click(); await page.getByLabel("Address").fill("1 Harbour Street"); await putPin(page);
  await page.route("**/partners/join", (r) => r.abort()); await btn(page, "Finish").click(); await expect(page.getByRole("alert").first()).toBeVisible(); await look(page, "g-join-failed"); await page.unroute("**/partners/join"); await btn(page, "Finish").click(); await expect(page.getByRole("heading", { name: "You're in" })).toBeVisible();
});

test("an older half-filled form: asked what they do, the rest still there", async ({ page }) => {
  const p = await person("Old Draft"); await open(page, p); await expect(page.getByRole("heading", { name: "What do you do?" })).toBeVisible(); await page.getByText("Auto parts store").click(); await btn(page, "Next").click(); await page.getByLabel("Business name").fill("Old Parts");
  await page.waitForTimeout(400); expect(await page.evaluate(() => { let n = 0; for (const box of [localStorage, sessionStorage]) for (const k of Object.keys(box)) { const v = box.getItem(k) ?? ""; if (v.includes("Old Parts")) { box.setItem(k, v.replace(/"sections":\[[^\]]*\],?/, "")); n++; } } return n; })).toBeGreaterThan(0);
  await page.reload(); await expect(page.getByRole("heading", { name: "What do you do?" })).toBeVisible(); await page.getByText("Auto parts store").click(); await btn(page, "Next").click(); await expect(page.getByLabel("Business name")).toHaveValue("Old Parts");
});

test("a mechanic sees no stock, sales or moves anywhere (1)", async ({ page }) => {
  const s = await garage(); await open(page, s.owner); await expect(nav(page)).toBeVisible(); await expect(nav(page).getByText(/Stock|Sell|Moves|Sales|Uploads/)).toHaveCount(0); await expect(page.getByLabel(/Part name or number|Search/)).toHaveCount(0); await expect(btn(page, "Sell")).toHaveCount(0);
  for (const p of ["/stock", "/stock/new", "/moves", "/holds", "/asked", "/labels", "/prices", "/counts", "/sales", "/reorder", "/suppliers", "/uploads", "/uploads/new"]) { await page.goto(p); await expect(page.getByRole("heading", { name: "Get your first order" })).toBeVisible(); await expect(page).toHaveURL(/:\d+\/$/); }
  if (isPhone(page)) { await page.goto("/more"); await expect(page.getByText("Staff").first()).toBeVisible(); await expect(page.getByText(/Uploads|Print labels|Shelf count|Reorder/)).toHaveCount(0); await look(page, "g-more"); }
  await page.goto("/shops"); await expect(page.getByText("Main shop")).toBeVisible(); await expect(page.getByText(/items?$/)).toHaveCount(0); await look(page, "g-shops"); await page.goto(`/shops/${s.shop}`); await expect(page.getByLabel("Shop name")).toHaveValue("Main shop"); await expect(page.getByText(/Parts and prices|In stock/)).toHaveCount(0); await look(page, "g-shop-page");
  await page.goto("/roam-plug"); await expect(page.getByRole("heading", { name: "Roam Plug" }).first()).toBeVisible(); await expect(page.getByText(/wanted|holds?\b/i)).toHaveCount(0); await look(page, "g-roam-plug");
  await page.goto("/staff"); await btn(page, "Invite").click(); await expect(sheet(page).getByText(/stock/i)).toHaveCount(0); await look(page, "g-invite");
});

test("first day: each missing thing is named, fixed, and all done says so (4)", async ({ page }) => {
  const s = await garage(); sql(`update partners.location set hours = '{}', phone = null, on_plug = false where id = ${lit(s.shop)}`); await open(page, s.owner); await expect(step(page, "map")).toHaveAttribute("data-state", "todo"); expect(await states(page)).toEqual({ business: "done", map: "todo", hours: "todo", phone: "todo", photo: "todo", mechanics: "done", services: "todo", orders: "todo" }); await look(page, "g-first-day");
  await step(page, "hours").getByRole("link").click(); await expect(page).toHaveURL(new RegExp(`/shops/${s.shop}`)); await page.goBack(); await expect(step(page, "hours")).toBeVisible();
  ready(s, await roam()); sql(`update partners.location set hours = '{"mon":["08:00","17:00"]}' where id = ${lit(s.shop)}; update partners.photo set plug_answer = 'no', plug_why = 'Too dark' where business_id = ${lit(s.id)}`); await page.reload(); await expect(step(page, "photo")).toContainText("Too dark"); expect(await states(page)).toEqual({ business: "done", map: "done", hours: "done", phone: "done", photo: "no", mechanics: "done", services: "todo", orders: "todo" }); await look(page, "g-photo-refused");
  sql(`update partners.photo set plug_answer = 'yes', plug_why = null where business_id = ${lit(s.id)}`); await s.must("PUT", `/shops/${s.shop}/services`, { services: [{ service: "brakes", on: true, mode: "look", note: null }] }); await s.must("PUT", `/shops/${s.shop}/orders`, { on: true }); await page.reload(); await expect(page.getByText("No new orders")).toBeVisible(); await expect(page.locator("[data-step]")).toHaveCount(0); await look(page, "g-all-done"); await page.locator("[data-tile=Ready]").click(); await expect(page).toHaveURL(/jobs\?lane=ready/);
});

test("staff and managers of a garage: what each can see", async ({ page }) => {
  const s = await garage(); const [k, m] = [await s.join("Kerry Staff", "staff"), await s.join("Mary Manager", "manager")]; await open(page, k); await expect(page.getByText("No new orders")).toBeVisible(); await expect(page.locator("[data-step]")).toHaveCount(0); await look(page, "g-staff-home"); await page.goto("/sections"); await expect(btn(page, /Turn|Ask again/)).toHaveCount(0);
  const mary = await as(page, m); await expect(mary.getByRole("heading", { name: "Get your first order" })).toBeVisible(); await expect(mary.locator("[data-step] a")).toHaveCount(2); await mary.goto("/sections"); await expect(card(mary, "Mechanics")).toContainText("On"); await expect(btn(mary, /Turn|Ask again/)).toHaveCount(0); await look(mary, "g-manager-sections"); await mary.context().close();
});

test("a parts store turns Mechanics on, Roam says yes, then off again (3, 43)", async ({ page }) => {
  const s = await store(); await s.item({}); await open(page, s.owner, "/sections"); await expect(card(page, "Auto parts")).toContainText("On"); await expect(card(page, "Mechanics")).toContainText("Off"); await expect(card(page, "Auto parts").getByRole("button", { name: "Turn off" })).toHaveCount(0); await look(page, "g-sections-off");
  await card(page, "Mechanics").getByRole("button", { name: "Turn on" }).click(); await toast(page, "Sent. Roam is checking."); await expect(card(page, "Mechanics")).toContainText("Roam is checking"); await look(page, "g-sections-checking"); expect(sql(`select count(*) from partners.on_plug_garage where business_id = ${lit(s.id)}`)).toBe("0");
  await page.goto("/"); await expect(page.getByRole("heading", { name: "Get your first order" })).toBeVisible(); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await expect(step(page, "mechanics")).toHaveAttribute("data-state", "waiting"); await look(page, "g-both-home");
  section(s, "mechanics", "approved_at = now()"); await page.goto("/sections"); await expect(card(page, "Mechanics").getByText("On", { exact: true })).toBeVisible(); await look(page, "g-sections-both");
  await card(page, "Auto parts").getByRole("button", { name: "Turn off" }).click(); await expect(sheet(page)).toContainText("It is all kept"); await look(page, "g-turn-off"); await sBtn(page, "Turn off").click(); await toast(page, "Auto parts is off"); await expect(card(page, "Auto parts").getByText("Off", { exact: true })).toBeVisible(); await expect(card(page, "Mechanics").getByRole("button", { name: "Turn off" })).toHaveCount(0);
  await page.goto("/stock"); await expect(page).toHaveURL(/:\d+\/$/); await page.goto("/sections"); await card(page, "Auto parts").getByRole("button", { name: "Turn on" }).click(); await expect(card(page, "Auto parts")).toContainText(/Roam is checking|On/); await page.goto("/stock"); await expect(page.getByText("Oil filter")).toBeVisible();
});

test("refused: the reason shows, Ask again works, a garage loses nothing (44)", async ({ page }) => {
  const s = await garage(); section(s, "mechanics", "approved_at = null, refused_at = now(), refused_why = 'We could not find a workshop at this address'"); await open(page, s.owner); await expect(step(page, "mechanics")).toContainText("We could not find a workshop"); await look(page, "g-refused-home"); await step(page, "mechanics").getByRole("link").click();
  await expect(card(page, "Mechanics")).toContainText("Not approved"); await expect(card(page, "Mechanics")).toContainText("We could not find a workshop at this address"); await look(page, "g-refused"); await btn(page, "Ask again").click(); await toast(page, "Sent. Roam is checking."); await expect(card(page, "Mechanics")).toContainText("Roam is checking"); await page.goto("/shops"); await expect(page.getByText("Main shop")).toBeVisible();
});

test("a section can't be turned off while a customer's part is held", async ({ page }) => {
  const s = await both(); const id = await s.item({}); await s.must("POST", "/holds", { itemId: id, qty: 1, name: "Andre Brown", phone: "876 555 0142", hours: 2 });
  await open(page, s.owner, "/sections"); await card(page, "Auto parts").getByRole("button", { name: "Turn off" }).click(); await sBtn(page, "Turn off").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await look(page, "g-parts-held"); await sBtn(page, "Cancel").click(); await expect(card(page, "Auto parts").getByText("On", { exact: true })).toBeVisible();
});

test("paused, closed and offline garage", async ({ page }) => {
  const s = await garage("suspended"); await open(page, s.owner); await expect(page.getByText(/Paused by Roam/)).toBeVisible(); await expect(page.getByText(/view your stock/)).toHaveCount(0); await look(page, "g-paused"); await page.goto("/sections"); await expect(card(page, "Mechanics")).toBeVisible();
  sql(`update partners.business set status = 'approved', status_reason = null where id = ${lit(s.id)}`); await page.goto("/"); await expect(page.getByRole("heading", { name: "Get your first order" })).toBeVisible(); await page.context().setOffline(true); await expect(page.getByText(/You're offline/).first()).toBeVisible(); await expect(page.getByText(/Connect to sell/)).toHaveCount(0); await look(page, "g-offline"); await page.context().setOffline(false); await expect(page.getByText(/You're offline/)).toHaveCount(0);
  await page.route("**/home*", (r) => r.fulfill({ status: 500, json: { message: "x" } })); await page.goto("/"); await expect(page.getByText(/couldn't load/i)).toBeVisible(); await look(page, "g-failed");
});

test("no open shop: the owner is sent to Shops, where one can be added", async ({ page }) => {
  const s = await garage(); sql(`update partners.location set status = 'closed' where id = ${lit(s.shop)}`); await open(page, s.owner); await expect(page.getByText("No open shop")).toBeVisible(); await look(page, "g-no-shop"); await btn(page, "Go to Shops").click(); await expect(page).toHaveURL(/\/shops$/); await expect(page.getByRole("button", { name: /Add shop/ }).first()).toBeEnabled();
});

test("very long names fit", async ({ page }) => {
  const s = await garage("approved", "The Longest Mechanical Repair And Tyre Business Name In All Of Kingston"); section(s, "mechanics", `approved_at = null, refused_at = now(), refused_why = ${lit("Longwordwithoutanyspaces".repeat(8))}`); await open(page, s.owner); await expect(step(page, "mechanics")).toHaveAttribute("data-state", "no"); await look(page, "g-long-home"); await page.goto("/sections"); await expect(btn(page, "Ask again")).toBeVisible(); await look(page, "g-long-sections");
});

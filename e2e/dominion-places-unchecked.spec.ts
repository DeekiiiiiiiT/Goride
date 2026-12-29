import { expect, test, type Page } from "@playwright/test";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";

/** Places nobody has checked: live or for later, hidden, and a better spot from the street (docs/plans/places-architecture.md §11). Run: see playwright.places.config.ts */
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAN/s6wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
const AT = { lat: 18.21, lng: -77.61 };
const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float").first()).toContainText(text);
const at = (name: string) => sql(`select p.status || '/' || p.pin_state || '/' || (select count(*) from places.public_place v where v.id = p.id) from places.place p where p.name = '${name}'`);
const wipe = () => sql("delete from places.place where name like 'TCU %'");
function put(id: string, type: string, name: string, more: { status?: string; pin?: string; north?: number } = {}) {
  sql(`insert into places.place (id, place_type, name, lat, lng, status, pin_state) values ('tcu-${id}', '${type}', '${name}', ${AT.lat + (more.north || 0) / 111_195}, ${AT.lng}, '${more.status || "verified"}', '${more.pin || "unchecked"}'); select places.refresh_public_place('tcu-${id}')`);
}
async function open(page: Page, query: string, dark = false) {
  await setDark(page, dark);
  await page.route(/tile|basemaps|cartocdn/, (route) => (route.request().resourceType() === "image" ? route.fulfill({ contentType: "image/gif", body: PIXEL }) : route.fallback()));
  await page.route(/^https:\/\/photon\.komoot\.io\//, (route) => route.fulfill({ json: { features: [] } }));
  await page.goto(`/?page=${query}`);
}
async function add(page: Page, kind: string, name: string) {
  await open(page, "places-register"); await page.getByRole("button", { name: "Add a place" }).click();
  const form = pop(page, "Add a place"), kinds = form.getByRole("group", { name: "Type" });
  if (!(await kinds.getByRole("button", { name: kind, exact: true }).count())) await kinds.getByRole("button", { name: "More types" }).click();
  await kinds.getByRole("button", { name: kind, exact: true }).click();
  if (isPhone(page)) await form.getByRole("button", { name: "Next" }).click();
  await form.getByRole("combobox", { name: "Search a place" }).fill(`${AT.lat}, ${AT.lng}`); await form.getByRole("button", { name: "Find" }).click();
  if (isPhone(page)) await form.getByRole("button", { name: "Pin is here" }).click();
  await form.getByLabel("Name *").fill(name);
  return form;
}
const sheet = async (page: Page, id: string, name: string, dark = false) => { await open(page, `places-register&place=tcu-${id}`, dark); const box = pop(page, name); await expect(box.getByRole("tablist", { name: "Place" })).toBeVisible({ timeout: 20_000 }); return box; };
const more = async (page: Page, name: string, choice: string) => { await pop(page, name).getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("button", { name: choice, exact: true }).last().click(); };
/** Two people say it isn't there. */
const gone = (id: string) => sql(`insert into explorer.place_report (id, user_id, place_id, what) select gen_random_uuid(), user_id, 'tcu-${id}', 'not_here' from explorer.profile order by user_id limit 2`);

test.beforeEach(() => { wipe(); });
test.afterAll(() => { wipe(); });

test("1. Save and show: on Roam Plug at once, unchecked here, with its plus code @writes", async ({ page }) => {
  const form = await add(page, "Restaurant", "TCU Grill"); await healthy(page, ".pm-pop"); await contrast(page);
  await form.getByRole("button", { name: "Save and show" }).click(); await told(page, "It's on Roam Plug");
  expect(at("TCU Grill")).toBe("verified/unchecked/1");
  const box = pop(page, "TCU Grill"); await expect(box).toContainText("Live"); await expect(box).toContainText("Unchecked"); await expect(box).toContainText(sql("select plus_code from places.place where name = 'TCU Grill'"));
  await healthy(page, ".pm-pop");
});
test("2. Save for later: kept off Roam Plug, then shown from its page @writes", async ({ page }) => {
  const form = await add(page, "Restaurant", "TCU Later");
  if (isPhone(page)) { await form.getByRole("button", { name: "More ways to save" }).click(); await healthy(page, ".pm-pop"); }
  await form.getByRole("button", { name: "Save for later" }).click(); await told(page, "Saved for later"); expect(at("TCU Later")).toBe("pending/unchecked/0");
  await pop(page, "TCU Later").getByRole("button", { name: "Show on Roam Plug" }).click(); await told(page, "It's on Roam Plug"); expect(at("TCU Later")).toBe("verified/unchecked/1");
});
test("3. Save as checked @writes", async ({ page }) => {
  const form = await add(page, "Restaurant", "TCU Seen");
  if (isPhone(page)) await form.getByRole("button", { name: "More ways to save" }).click();
  await form.getByRole("button", { name: "Save as checked" }).click(); await told(page, "Saved as checked"); expect(at("TCU Seen")).toBe("verified/confirmed/1");
});
test("4. A gas station keeps its own two buttons @writes", async ({ page }) => {
  const form = await add(page, "Gas station", "TCU Gas");
  await expect(form.getByRole("button", { name: "Save and show" })).toHaveCount(0); await expect(form.getByRole("button", { name: "More ways to save" })).toHaveCount(0); await expect(form.getByRole("button", { name: "Save and verify" })).toBeVisible();
  await form.getByRole("button", { name: "Save for later" }).click(); await told(page, "waiting to be verified"); expect(at("TCU Gas")).toBe("pending/unchecked/0");
});
test("5. The Unchecked card, and Mark as checked @writes", async ({ page }) => {
  put("a", "restaurant", "TCU Alpha"); await open(page, "places-register&q=TCU");
  const card = page.getByRole("group", { name: "Show" }).getByRole("button", { name: /Unchecked$/ }); await expect(card).toContainText(sql("select count(*) from places.place_list_row where pin_unchecked")); await card.click(); await expect(page).toHaveURL(/pin=unchecked/); await healthy(page);
  await sheet(page, "a", "TCU Alpha"); await more(page, "TCU Alpha", "Mark as checked"); await told(page, "Marked as checked"); expect(at("TCU Alpha")).toBe("verified/confirmed/1");
});
test("6. Hide it, and show it again @writes", async ({ page }) => {
  put("b", "restaurant", "TCU Bravo"); await sheet(page, "b", "TCU Bravo"); await more(page, "TCU Bravo", "Hide from Roam Plug"); await told(page, "Hidden from Roam Plug"); expect(at("TCU Bravo")).toBe("verified/unchecked/0");
  await expect(pop(page, "TCU Bravo")).toContainText("Hidden"); await healthy(page, ".pm-pop"); await more(page, "TCU Bravo", "Show on Roam Plug"); await told(page, "on Roam Plug again"); expect(at("TCU Bravo")).toBe("verified/unchecked/1");
});
for (const dark of [false, true]) test(`7. Two people said it isn't there, ${dark ? "dark, and it's gone" : "and it is"} @writes`, async ({ page }) => {
  put("c", "restaurant", "TCU Cafe"); gone("c"); expect(at("TCU Cafe")).toBe("verified/unchecked/0");
  const box = await sheet(page, "c", "TCU Cafe", dark); await expect(box).toContainText("People said it isn't there"); await healthy(page, ".pm-pop"); await contrast(page);
  if (dark) { await box.getByRole("button", { name: "It's gone" }).click(); const ask = pop(page, "Close TCU Cafe?"); await healthy(page, ".pm-popwrap:last-of-type .pm-pop"); await ask.getByRole("button", { name: "It's gone" }).click(); await told(page, "Closed"); expect(at("TCU Cafe")).toBe("closed/unchecked/0"); expect(sql("select string_agg(distinct status, ',') from explorer.place_report where place_id = 'tcu-c'")).toBe("used"); }
  else { await box.getByRole("button", { name: "It's there" }).click(); await told(page, "on Roam Plug again"); expect(at("TCU Cafe")).toBe("verified/unchecked/1"); expect(sql("select string_agg(distinct status, ',') from explorer.place_report where place_id = 'tcu-c'")).toBe("not_used"); }
});
for (const yes of [true, false]) test(`8. A better spot from the street: ${yes ? "move the pin" : "keep it"} @writes`, async ({ page }) => {
  put("d", "restaurant", "TCU Diner"); sql(`select places.capture_place('tcu-d', 'tcu-one', ${AT.lat + 80 / 111_195}, ${AT.lng}, 8, false, null)`);
  await open(page, `places-review&item=${sql("select id from places.place_change_proposal where place_id = 'tcu-d'")}`); const body = page.locator(".pm-reviewbody");
  await expect(body).toContainText("80 m from the pin"); await expect(page.getByRole("button", { name: "Join" })).toHaveCount(0); await healthy(page); await contrast(page);
  if (yes) { await page.getByRole("button", { name: "Move the pin" }).click(); await told(page, "Pin moved"); expect(sql("select pin_state || '/' || round((lat - 18.21) * 111195) from places.place where id = 'tcu-d'")).toBe("confirmed/80"); expect(sql("select v.plus_code = places.encode_plus_code(p.lat, p.lng) from places.place p join places.public_place v on v.id = p.id where p.id = 'tcu-d'")).toBe("t"); }
  else { await page.getByRole("button", { name: "Keep the pin" }).click(); await page.getByRole("dialog").last().getByRole("button", { name: "Keep the pin" }).click(); await told(page, "Pin kept where it is"); expect(sql("select pin_state || '/' || round((lat - 18.21) * 111195) from places.place where id = 'tcu-d'")).toBe("unchecked/0"); }
});
test("9. Moving a checked pin makes it unchecked, unless they say they checked it @writes", async ({ page }) => {
  for (const seen of [false, true]) {
    wipe(); put("e", "restaurant", "TCU Echo", { pin: "confirmed" }); await sheet(page, "e", "TCU Echo"); await more(page, "TCU Echo", "Edit"); const form = pop(page, "Edit place");
    await form.getByRole("combobox", { name: "Search a place" }).fill(`${AT.lat + 0.001}, ${AT.lng}`); await form.getByRole("button", { name: "Find" }).click();
    const tick = form.getByRole("checkbox", { name: "I checked this new spot" }); await expect(tick).not.toBeChecked(); if (seen) await tick.check(); await form.getByLabel(/Reason/).fill("Across the road"); await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
    await form.getByRole("button", { name: "Save", exact: true }).click(); await told(page, "Saved"); expect(at("TCU Echo")).toBe(`verified/${seen ? "confirmed" : "unchecked"}/1`);
  }
});
test("10. It's there answers only those who said it isn't: wrong hours still wait @writes", async ({ page }) => {
  put("f", "restaurant", "TCU Foxtrot"); gone("f"); sql("insert into explorer.place_report (id, user_id, place_id, what) select gen_random_uuid(), user_id, 'tcu-f', 'hours' from explorer.profile order by user_id limit 1");
  const box = await sheet(page, "f", "TCU Foxtrot"); await box.getByRole("button", { name: "It's there" }).click(); await told(page, "on Roam Plug again"); expect(at("TCU Foxtrot")).toBe("verified/unchecked/1");
  expect(sql("select string_agg(distinct what || ':' || status, ',' order by what || ':' || status) from explorer.place_report where place_id = 'tcu-f'")).toBe("hours:pending,not_here:not_used");
});
test("11. Turned into a gas station: only once its pin is checked @writes", async ({ page }) => {
  put("g", "mechanic_garage", "TCU Garage"); const type = async () => {
    await sheet(page, "g", "TCU Garage"); await more(page, "TCU Garage", "Edit"); const form = pop(page, "Edit place"), kinds = form.getByRole("group", { name: "Type" }), gas = kinds.getByRole("button", { name: "Gas station", exact: true });
    if (!(await gas.count())) await kinds.getByRole("button", { name: "More types" }).click(); await gas.click(); await form.getByLabel(/Reason/).fill("It sells gas"); await form.getByRole("button", { name: "Save", exact: true }).click(); return form;
  };
  const form = await type(); await expect(form.getByRole("alert")).toHaveText("A gas station needs a checked pin. Mark it as checked first"); await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  expect(sql("select place_type from places.place where id = 'tcu-g'")).toBe("mechanic_garage");
  sql("update places.place set pin_state = 'confirmed' where id = 'tcu-g'"); await type(); await told(page, "Saved"); expect(sql("select place_type || '/' || status from places.place where id = 'tcu-g'")).toBe("gas_station/verified");
});
test("12. A place saved for later with an ATM: shown together @writes", async ({ page }) => {
  put("h", "restaurant", "TCU Hotel Grill", { status: "pending" });
  sql("select places.save_links('tcu-h', jsonb_build_object('new', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'place_type', 'atm', 'name', 'TCU Machine', 'brand_id', (select id from places.brand where slug = 'ncb')))), null, 'test')"); expect(at("TCU Machine")).toBe("pending/unchecked/0");
  await sheet(page, "h", "TCU Hotel Grill"); await pop(page, "TCU Hotel Grill").getByRole("button", { name: "Show on Roam Plug" }).click(); await told(page, "It's on Roam Plug"); expect(at("TCU Hotel Grill")).toBe("verified/unchecked/1"); expect(at("TCU Machine")).toBe("verified/unchecked/1");
});

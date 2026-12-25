import { btn, call, expect, isPhone, lit, look, open, person, roamPerson, sBtn, secondStep, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** On Roam Plug, the store's side and Roam's (docs/plans/plug-store-stock.md §8 K5, §9). Each test puts its shop somewhere of its own. */
const spot = (s: Store) => { const lat = 17.95 + Math.random() * 0.4, lng = -77.8 + Math.random() * 1.2; sql(`update partners.location set lat = ${lat}, lng = ${lng}, address = '5 Chk Road', phone = '876-555-0101' where id = ${lit(s.shop)}`); return { lat, lng }; };
const placeOf = (s: Store) => sql(`select place_id from partners.location where id = ${lit(s.shop)}`);
const onPlug = async (place: string) => { const r = await fetch(`${TESTCOPY_API}/functions/v1/platform-catalog/v1/shops/${place}`, { headers: { "cf-connecting-ip": `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.9` } }); return { status: r.status, ...(await r.json()) }; };
const card = (page: any) => page.getByRole("region", { name: "On Roam Plug" });
const admin = async (page: any, role: string, path: string) => { const p = await roamPerson(role); await open(page, p, path); await expect(page.getByRole("heading", { name: "One more step" })).toBeVisible(); await secondStep(page); return p; };
const check = (page: any, name = "Main shop") => page.getByRole("region", { name: `Check ${name}` });

test("the owner's card: waiting, then showing; off and on; WhatsApp (6, 24)", async ({ page }) => {
  const s = await store(); spot(s); await open(page, s.owner, "/shops"); await expect(page.getByText("Roam Plug: waiting")).toBeVisible(); await look(page, "u-shops");
  await page.goto(`/shops/${s.shop}`); await expect(card(page)).toContainText("Waiting for Roam's check"); for (const t of ["Name, address and hours", "Parts and prices", "In stock, never how many"]) await expect(card(page)).toContainText(t); await look(page, "u-card");
  await page.getByLabel("WhatsApp number", { exact: true }).fill("305-555-0100"); await btn(page, "Save").click(); await expect(page.getByText("Enter a Jamaican number, like 876-555-0100")).toBeVisible(); await look(page, "u-card-error");
  await page.getByLabel("WhatsApp number", { exact: true }).fill("658 555 0100"); await btn(page, "Save").click(); await toast(page, "Saved"); await page.goto(`/shops/${s.shop}`); await expect(page.getByLabel("WhatsApp number", { exact: true })).toHaveValue("658-555-0100");
  // Roam says yes, then the owner turns it off and on again.
  const roam = await roamPerson("platform_owner"); expect((await call(roam, "GET", "/admin/shops-to-check")).body.code).toBe("mfa_required");
  sql(`select partners.admin_check_shop(${lit(roam.id)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${s.shop}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  await page.reload(); await expect(card(page)).toContainText("Showing"); const place = placeOf(s); expect((await onPlug(place)).shop).toMatchObject({ name: "Main shop", whatsapp: "6585550100", phone: "876-555-0101" });
  await page.getByRole("switch", { name: "On Roam Plug" }).click(); await btn(page, "Save").click(); await toast(page, "Saved"); expect((await onPlug(`${place}?x=1`)).status).toBe(404); await page.goto(`/shops/${s.shop}`); await expect(card(page)).toContainText("Off"); await look(page, "u-card-off");
  // The switch and the form in one Save.
  await page.getByRole("switch", { name: "On Roam Plug" }).click(); await page.getByLabel("Phone").fill("876-555-0177"); await btn(page, "Save").click(); await toast(page, "Saved"); expect((await onPlug(`${place}?x=2`)).shop).toMatchObject({ phone: "876-555-0177" });
});

test("a new name waits, and a no says why (7)", async ({ page }) => {
  const s = await store(); spot(s); const roam = await roamPerson("platform_owner"); const say = (a: string, why: string | null, k: string) => sql(`select partners.admin_check_shop(${lit(roam.id)}, l.id, ${lit(a)}, null, partners.plug_print(l), ${why ? lit(why) : "null"}, ${lit(k + s.shop)}) from partners.location l where l.id = ${lit(s.shop)}`);
  say("ok", null, "a-"); await open(page, s.owner, `/shops/${s.shop}`); await expect(card(page)).toContainText("Showing"); await page.getByLabel("Shop name").fill("Best in Jamaica"); await btn(page, "Save").click(); await toast(page, "Saved");
  await page.goto(`/shops/${s.shop}`); await expect(card(page)).toContainText("Waiting for Roam's check"); await expect(card(page)).toContainText("Customers still see “Main shop”"); await look(page, "u-card-waiting"); expect((await onPlug(placeOf(s))).shop.name).toBe("Main shop");
  say("no", "That isn't the name on the sign", "b-"); await page.reload(); await expect(card(page)).toContainText("Roam said no"); await expect(card(page)).toContainText("That isn't the name on the sign"); await look(page, "u-card-no");
});

test("staff look, only an owner changes it; a new shop says it first (20)", async ({ page }) => {
  const s = await store(); spot(s); const p = await s.join("Cora Counter", isPhone(page) ? "staff" : "manager");
  await open(page, p, `/shops/${s.shop}`); await expect(card(page)).toContainText("Waiting for Roam's check"); await expect(page.getByRole("switch", { name: "On Roam Plug" })).toHaveCount(0); await expect(btn(page, "Save")).toHaveCount(0); await look(page, "u-staff");
  expect((await call(p, "PUT", `/b/${s.id}/shops/${s.shop}/plug`, { on: false })).status).toBe(403); expect((await call(await person("Other Owner"), "PUT", `/b/${s.id}/shops/${s.shop}/plug`, { on: false })).status).toBe(404);
  await open(page, s.owner, "/shops/new"); await expect(page.getByText("Customers see this shop, its prices and what's in stock on Roam Plug. You can turn it off.")).toBeVisible(); await look(page, "u-new-shop");
});

test("Roam's check: the pin, the store already there, same or different (8)", async ({ page }) => {
  const s = await store("waiting"); const at = spot(s); const old = `Old store ${s.name}`; const near = sql(`insert into places.place (place_type, name, lat, lng, status, origin_app) values ('parts_store', ${lit(old)}, ${at.lat + 0.0002}, ${at.lng}, 'verified', 'manual') returning id`).split("\n")[0];
  await admin(page, "platform_owner", `/admin/businesses/${s.id}`); await expect(btn(page, "Approve")).toBeVisible(); await expect(check(page)).toHaveCount(0); await expect(page.locator(".leaflet-tooltip", { hasText: old })).toBeVisible(); await look(page, "u-admin-waiting");
  await btn(page, "Approve").click(); await toast(page, "Approved"); await expect(check(page)).toContainText("22 m away"); await look(page, "u-admin-check");
  await btn(page, "Looks right").click(); await expect(check(page).getByRole("alert")).toHaveText("Pick one."); await check(page).getByText(`Same shop: ${old}`).click(); await btn(page, "Looks right").click(); await toast(page, "Main shop is on Roam Plug"); await expect(check(page)).toHaveCount(0); await expect(page.getByText("Roam Plug: Showing")).toBeVisible();
  expect(placeOf(s)).toBe(near); expect(sql(`select name || origin_app from places.place where id = ${lit(near)}`)).toBe("Main shopplug_partners");
  // The store changes its name and pin: Roam sees what's different, and says no.
  sql(`update partners.location set name = 'Chk <b>bold</b>', lat = lat + 0.01 where id = ${lit(s.shop)}`); await page.reload(); const c = check(page, "Chk <b>bold</b>"); await expect(c).toContainText("Name was “Main shop”"); await expect(c).toContainText("Pin moved 1.1 km"); await look(page, "u-admin-change");
  await btn(page, "Say no").click(); await sBtn(page, "Say no").click(); await expect(sheet(page).getByText("Say why.")).toBeVisible(); await look(page, "u-admin-no"); await sheet(page).getByLabel(/Reason/).fill("Not the sign's name"); await sBtn(page, "Say no").click(); await toast(page, "The store sees why"); await expect(c).toHaveCount(0); await expect(page.getByText("Roam Plug: Roam said no")).toBeVisible();
  await page.goto("/admin/log"); await expect(page.getByText(`Checked a shop of ${s.name}`)).toBeVisible(); await expect(page.getByText(`Said no to a shop of ${s.name} · Not the sign's name`)).toBeVisible(); await look(page, "u-admin-log");
});

test("the list of shops to check; two people at once; an analyst only looks (9)", async ({ page }) => {
  const s = await store(); spot(s); await page.route("**/admin/shops-to-check", async (r) => { if (r.request().method() !== "GET") return r.fallback(); const j = await (await r.fetch()).json(); await r.fulfill({ json: { shops: j.shops.length ? [...(mine ? [mine] : []), ...j.shops.slice(0, 3)] : [] } }); });
  let mine: unknown = null; const roam = await roamPerson("platform_owner"); mine = JSON.parse(sql(`select partners.admin_shops_to_check(${lit(roam.id)}, ${lit(s.id)}) -> 0`));
  await admin(page, isPhone(page) ? "platform_analyst" : "platform_owner", "/admin?status=check"); await expect(check(page).first()).toContainText(s.name); await look(page, "u-to-check");
  if (isPhone(page)) { await expect(btn(page, "Looks right")).toHaveCount(0); await page.unrouteAll({ behavior: "ignoreErrors" }); return; }
  sql(`select partners.admin_check_shop(${lit(roam.id)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${s.shop}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  await check(page).first().getByRole("button", { name: "Looks right" }).click(); await toast(page, "Someone already checked this shop."); await page.unrouteAll({ behavior: "ignoreErrors" });
});

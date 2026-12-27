import { btn, call, expect, isPhone, lit, look, open, person, roamPerson, sql, store, test, toast, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** On Roam Plug, the store's side and Roam's (docs/plans/plug-store-stock.md §8 K5, §9). Each test puts its shop somewhere of its own. */
const spot = (s: Store) => { const lat = 17.95 + Math.random() * 0.4, lng = -77.8 + Math.random() * 1.2; sql(`update partners.location set lat = ${lat}, lng = ${lng}, address = '5 Chk Road', phone = '876-555-0101' where id = ${lit(s.shop)}`); return { lat, lng }; };
const placeOf = (s: Store) => sql(`select place_id from partners.location where id = ${lit(s.shop)}`);
const onPlug = async (place: string) => { const r = await fetch(`${TESTCOPY_API}/functions/v1/platform-catalog/v1/shops/${place}`, { headers: { "cf-connecting-ip": `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.9` } }); return { status: r.status, ...(await r.json()) }; };
const card = (page: any) => page.getByRole("region", { name: "On Roam Plug" });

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


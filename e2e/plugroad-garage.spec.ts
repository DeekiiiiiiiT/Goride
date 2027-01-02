import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { driver, forTheCar } from "./plugCarKit";
import { expect, lit, look, roamPerson, sql, store, test } from "./partnersCheckHelpers";

/** Garages on the map (docs/plans/plug-mechanics.md §12, test 5): today's Roam Plug finds them and shows a plain page with Call. */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
let roam: Promise<string> | null = null;
async function shop(sections: ("auto_parts" | "mechanics")[], by?: { lat: number; lng: number }) {
  const name = `Garage ${randomUUID().slice(0, 5)}`, s = await store("approved", name, sections), lat = by ? by.lat + 0.002 : 17.62 + Math.random() * 0.02, lng = by?.lng ?? -78.5 + Math.random() * 2.4; roam ??= roamPerson("platform_owner").then((p) => p.id);
  sql(`update partners.location set name = ${lit(name)}, address = '5 Garage Road', phone = '876-555-0101', lat = ${lat}, lng = ${lng}, on_plug = true where id = ${lit(s.shop)}; select partners.admin_check_shop(${lit(await roam)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  return { ...s, name, lat, lng, place: sql(`select place_id from partners.location where id = ${lit(s.shop)}`) };
}
// A page that closed before the answer came has nothing left to change.
test.beforeEach(async ({ page }) => { const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; await page.route("**/functions/v1/**", (r) => r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined)); });
const near = async (page: Page, s: { lat: number; lng: number }, kind: string) => { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: s.lat + 0.001, longitude: s.lng, accuracy: 10 }); await page.goto("about:blank"); await page.goto(`/#/nearby?show=${kind}`); await expect(page.locator("[data-plug-screen]").first()).toBeVisible(); };
const row = (page: Page, name: string) => page.locator(`[data-live-row=place][data-live-name="${name}"]`);

test("look: a garage is under Mechanic, not Parts store, and its page has Call", async ({ page }) => {
  const s = await shop(["mechanics"]), parts = await shop(["auto_parts"], s); await near(page, s, "mechanic"); await expect(row(page, s.name)).toBeVisible(); await near(page, s, "parts"); await expect(row(page, parts.name)).toBeVisible(); await expect(row(page, s.name)).toHaveCount(0);
  await page.goto(`/#/places/${s.place}`); await expect(page.getByRole("heading", { level: 1 })).toHaveText(s.name); await expect(page.getByRole("link", { name: /Call/ }).first()).toHaveAttribute("href", "tel:+18765550101"); await expect(page.getByRole("tab", { name: "In stock" })).toHaveCount(0); await look(page, "garage-page");
  // The garage sees the look and the call among its visits.
  await page.evaluate(() => { document.addEventListener("click", (e) => { if ((e.target as Element).closest("a[href^=tel]")) e.preventDefault(); }, true); }); await page.getByRole("link", { name: /Call/ }).first().click(); await expect.poll(() => sql(`select string_agg(kind || count, ',' order by kind) from partners.plug_week where location_id = ${lit(s.shop)}`)).toBe("call1,look1");
});
test("look: one that does both is found under each, with its stock", async ({ page }) => {
  const s = await shop(["auto_parts", "mechanics"]); forTheCar(await s.item({})); await driver(page); for (const k of ["mechanic", "parts"]) { await near(page, s, k); await expect(row(page, s.name), k).toBeVisible(); }
  await page.goto(`/#/places/${s.place}`); await page.getByRole("tab", { name: "Parts" }).click(); await expect(page.getByText("Oil filter").first()).toBeVisible();
});
test("a tyre shop already on the map stays a tyre shop: under Mechanic", async ({ page }) => {
  const at = { lat: 17.62 + Math.random() * 0.02, lng: -78.5 + Math.random() * 2.4 }, id = `e2e-${randomUUID()}`, name = `Tyres ${randomUUID().slice(0, 5)}`; sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) values (${lit(id)}, 'tyre_shop', 'Old tyres', ${at.lat}, ${at.lng}, 'JM', 'verified', 'confirmed')`);
  const s = await store("approved", name, ["mechanics"]); roam ??= roamPerson("platform_owner").then((p) => p.id); sql(`update partners.location set name = ${lit(name)}, address = '5 Garage Road', lat = ${at.lat}, lng = ${at.lng}, on_plug = true where id = ${lit(s.shop)}; select partners.admin_check_shop(${lit(await roam)}, l.id, 'same', ${lit(id)}, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  for (const k of ["mechanic"]) { await near(page, at, k); await expect(row(page, name), k).toBeVisible(); }
});
test("Mechanics off, refused or paused takes the garage off the map; on again puts it back", async () => {
  const s = await shop(["mechanics"]); const shown = () => sql(`select count(*) from partners.on_plug_garage where shop_id = ${lit(s.shop)}`) + sql(`select count(*) from places.place where id = ${lit(s.place)} and status = 'verified'`); expect(shown()).toBe("11");
  sql(`update partners.business_section set approved_at = null, refused_at = now(), refused_why = 'x' where business_id = ${lit(s.id)} and is_on`); expect(shown()).toBe("00"); sql(`update partners.business_section set approved_at = now(), refused_at = null, refused_why = null where business_id = ${lit(s.id)} and is_on`); expect(shown()).toBe("11");
  sql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${lit(s.id)}`); expect(shown()).toBe("00");
});

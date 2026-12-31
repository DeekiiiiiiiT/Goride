import { btn, expect, lit, look, open, sql, test } from "./partnersCheckHelpers";
import { driver, garage, go, order, ownIp, putAway, shopDoes, finish, signedIn, stand, type Garage } from "./mechanicsHelpers";
import { testcopyUrl } from "./testcopySlot";

/** A shop in a second country: its own money, clock and phone numbers, also in the car's history (docs/plans/plug-mechanics.md §11 test 31). The made-up country is off the maps. */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
const ZONE = "Pacific/Auckland", ABROAD = { country: "ZZ", area: "North County", phone: "1512 3456789" }, AT = { lat: 20.5, lng: -59.5 };
let g: Garage;
const clock = (at: string) => new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" }).format(new Date(at)).replace(/\u202f/g, " ");
test.beforeAll(async () => {
  sql(`insert into geo.country (code, name, status, min_lat, max_lat, min_lng, max_lng, has_land_border, currency, money_sign, time_zone, week_starts_on, area_name, area_name_plural, areas, dial_code, phone_pattern, phone_example)
    values ('ZZ', 'Testland', 'live', 20, 21, -60, -59, false, 'EUR', '€', ${lit(ZONE)}, 7, 'County', 'Counties', array['North County', 'South County'], '49', '^1[0-9]{9,10}$', '1512 3456789') on conflict (code) do update set status = 'live'`);
  g = await garage({ at: AT, abroad: ABROAD, anHour: 9, services: { oil_filter: { car: 80, suv: 90.5, parts: "included" } } });
});
test.afterAll(() => { if (g) putAway([g]); sql("update geo.country set status = 'off' where code = 'ZZ'"); });

test("in Roam Plug: its money, its clock, its phone numbers, and the car's history says which money", async ({ page }) => {
  await ownIp(page); const { p } = await driver(); await stand(page, AT); await signedIn(page, p, `/places/${g.place}`); const oil = page.locator("[data-live-row=service][data-live-name=oil_filter]"); await expect(oil).toContainText("€90.50"); await expect(page.locator("body")).not.toContainText("J$90"); await oil.click(); await btn(page, /^Book €90\.50/).click();
  await page.getByLabel("Phone").fill("876-555-0118"); await btn(page, "Send order").click(); await expect(page.getByRole("alert")).toHaveText(/Enter a number like 1512 3456789/); await page.getByLabel("Phone").fill("1512 3456780"); await look(page, "c-order"); await btn(page, "Send order").click(); await expect(page.getByText("Waiting for the shop")).toBeVisible();
  const [id, at, money] = sql(`select id || '|' || to_char(come_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' || agreed_jmd from partners.job_order where user_id = ${lit(p.id)}`).split("|"); expect(money).toBe("90.50"); await expect(page.locator("main, body").first()).toContainText(new RegExp(clock(at), "i")); await expect(page.locator(".rp-ticket .total")).toContainText("€90.50"); await look(page, "c-asked");
  await finish(g, id); await shopDoes(g, id, "paid", { how: "cash" }); await page.reload(); await expect(page.getByText("€90.50").first()).toBeVisible(); expect(sql(`select money || cost from explorer.service_log where order_id = ${lit(id)}`)).toBe("€90.50");
  await go(page, "/garage/history"); await expect(page.getByText("€90.50").first()).toBeVisible(); await look(page, "c-history");
  // Home again: still what they paid there, and not in J$.
  await stand(page, { lat: 18.01, lng: -76.79 }); await page.evaluate(() => localStorage.clear()); await signedIn(page, p, "/garage/history"); await expect(page.getByText("€90.50").first()).toBeVisible(); await expect(page.locator(".rp-month").first()).toContainText("J$0"); await look(page, "c-home-again");
});
test.describe("in Partners", () => {
  test.use({ baseURL: testcopyUrl("partners") });
  test("the shop sees its own money and clock", async ({ page }) => {
    const { p } = await driver({ car: false }), s = await order(g, p, { phone: "1512 3456780", services: [{ service: "oil_filter", price: 80 }] }); await open(page, g.owner, `/jobs/${s.id}`); await expect(page.locator("main")).toContainText("€80"); await expect(page.locator("main")).not.toContainText("J$"); await expect(page.locator("main")).toContainText(new RegExp(clock(s.at), "i")); await look(page, "c-job");
    await finish(g, s.id); await page.reload(); await expect(page.locator("main")).toContainText("€80"); await page.goto("/services"); await expect(page.locator("[data-service=oil_filter]")).toContainText("€80"); await look(page, "c-services"); await page.goto("/jobs?show=done"); await expect(page.locator("main")).not.toContainText("J$"); await page.goto("/"); await expect(page.locator("main")).toBeVisible(); await expect(page.locator("main")).not.toContainText("J$");
  });
});

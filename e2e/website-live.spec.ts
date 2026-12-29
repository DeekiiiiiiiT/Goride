/** roamplug.app against the test copy: the real password reset, published routes and contacts. Makes its own person and routes, and takes them away. */
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { lit, person, resetToken, sql, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";
import { websiteEnv } from "./websiteEnv";

const KEY = websiteEnv(TESTCOPY_API).VITE_SUPABASE_PUBLISHABLE_KEY, tag = randomUUID().slice(0, 6), town = [`JMW${tag}A`, `JMW${tag}B`], route = randomUUID(); let who: Person;
const signIn = async (password: string) => (await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ email: who.email, password }) })).status;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  who = await person("Website Check");
  sql(`insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values (${lit(town[0])}, 3, 'Webside ${tag}', ${lit(town[0].toLowerCase())}, 17.65, -76.1), (${lit(town[1])}, 3, 'Farside ${tag}', ${lit(town[1].toLowerCase())}, 17.7, -76.3);
    insert into places.route (id, country, type, town_a, town_b, anywhere_a) values (${lit(route)}, 'JM', 'route_taxi', ${lit(town[0])}, ${lit(town[1])}, true);
    insert into places.route_way (route_id, way, state, checked_at, published_at) values (${lit(route)}, 'ab', 'published', now(), now());
    insert into places.route_fare (route_id, way, amount, currency, checked_on) values (${lit(route)}, 'ab', 260, 'JMD', current_date);`);
});
test.afterAll(() => { sql(`delete from places.route where id = ${lit(route)}; delete from geo.boundaries where pcode in (${town.map(lit).join(",")}); ${who ? `delete from auth.users where id = ${lit(who.id)};` : ""}`); });

test("a published route has its own page, and it goes when it's taken off", async ({ page, request }) => {
  await page.goto("/routes?show=taxis"); await page.getByRole("searchbox").fill(`webside ${tag}`); const card = page.locator(".cards li:visible"); await expect(card).toHaveCount(1); await expect(card).toContainText("J$260"); await card.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Webside ${tag} to Farside ${tag}`); await expect(page.locator(".slip")).toContainText("Usual fare"); const at = new URL(page.url()).pathname; expect(await (await request.get("/sitemap.xml")).text()).toContain(at);
  sql(`update places.route_way set state = 'taken_down' where route_id = ${lit(route)}`); expect((await page.goto(at))?.status()).toBe(404);
});
test("Help shows the country's own contacts", async ({ page }) => {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/platform-catalog/v1/countries/JM`, { headers: { apikey: KEY, authorization: `Bearer ${KEY}` } }), { support } = (await r.json()).country; await page.goto("/help"); await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: "Email" })).toBeVisible({ visible: Boolean(support?.email) }); await expect(page.getByRole("link", { name: "WhatsApp" })).toBeVisible({ visible: Boolean(support?.whatsapp) });
});
test("a new password from the email's link works, once", async ({ page }) => {
  const token = await resetToken(who.email), next = `Bb2${randomUUID()}`; await page.goto(`/#reset=${token}`); await expect(page).toHaveURL(/\/password$/); await page.getByLabel("New password").fill(next); await page.getByRole("button", { name: "Save password" }).click(); await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  expect([await signIn(next), await signIn(who.password)]).toEqual([200, 400]);
  await page.goto("about:blank"); await page.goto(`/password#reset=${token}`); await page.getByLabel("New password").fill(`Cc3${randomUUID()}`); await page.getByRole("button", { name: "Save password" }).click(); await expect(page.getByRole("heading", { name: "Open the link in your email again" })).toBeVisible(); expect(await signIn(next)).toBe(200);
});
test("the same password again: says so, and the link still works", async ({ page }) => {
  const now = `Dd4${randomUUID()}`; await page.goto(`/password#reset=${await resetToken(who.email)}`); const box = page.getByLabel("New password"), go = page.getByRole("button", { name: "Save password" }); await box.fill(now); await go.click(); await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  await page.goto("about:blank"); await page.goto(`/password#reset=${await resetToken(who.email)}`); await box.fill(now); await go.click(); await expect(page.getByRole("alert")).toHaveText("Use a different password from the old one"); await box.fill(`Ee5${randomUUID()}`); await go.click(); await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
});

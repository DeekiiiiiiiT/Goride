import { PHONE } from "./plugPhone";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";

/** "I'm here", plus codes, and a place that isn't there (docs/plans/places-architecture.md §11). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Here = { lat: number; lng: number };
const spot = (): Here => ({ lat: 17.62 + Math.random() * 0.02, lng: -78.5 + Math.random() * 2.4 });
let mine: string[] = [];
test.afterEach(() => { if (mine.length) sql(`delete from places.place where id in (${mine.map(lit).join(",")})`); mine = []; });
function place(at: Here, name: string, type = "restaurant") {
  const id = `e2e-${randomUUID()}`; mine.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${at.lat}, ${at.lng}, 'JM', 'verified', 'unchecked'); select places.refresh_public_place(${lit(id)})`);
  return id;
}
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.route("**/functions/v1/**", (r) => r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined));
});
const stand = async (page: Page, at: Here, north = 0, accuracy = 8) => { await page.context().grantPermissions(["geolocation", "clipboard-read", "clipboard-write"]); await page.context().setGeolocation({ latitude: at.lat + north / 111_195, longitude: at.lng, accuracy }); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
async function signedIn(page: Page, who: Person, path: string) { await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto(`/#${path}`); }
/** The sheet is still open after a reload. */
const door = async (page: Page) => { await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Place"); if (!(await page.getByRole("dialog").count())) { await btn(page, "More").click(); await btn(page, "I'm here, send this spot").click(); } return page.getByRole("dialog", { name: "I'm here" }); };
const pin = (id: string) => sql(`select pin_state from places.place where id = ${lit(id)}`), spots = (id: string) => sql(`select count(*) from places.place_evidence where place_id = ${lit(id)} and at_place`);

test("look: an unchecked place looks like any other: its plus code, copied and found by search", async ({ page }) => {
  const at = spot(), name = `Grill ${randomUUID().slice(0, 4)}`, id = place(at, name), code = sql(`select plus_code from places.place where id = ${lit(id)}`); await stand(page, at, 100);
  await page.goto(`/#/places/${id}`); await expect(page.getByRole("heading", { level: 1 })).toHaveText(name); await expect(page.getByText(code)).toBeVisible(); expect(await page.locator("body").innerText()).not.toMatch(/check|confirm|verif|approx/i); await look(page, "r-code");
  await btn(page, "Copy the plus code").click(); await said(page, "Copied"); if (!PHONE) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await page.goto("/#/nearby"); await btn(page, "Search").click(); await page.getByRole("textbox", { name: "Search" }).fill(code.slice(4).toLowerCase()); await expect(page.locator(`[data-live-row=place][data-live-name="${name}"]`)).toBeVisible();
});
test("look: I'm here: two people check the pin, the first alone doesn't, and nothing says so", async ({ page }) => {
  const at = spot(), id = place(at, "Two People Cafe"), one = await person("Una One"), two = await person("Tom Two"); await stand(page, at, 6);
  await signedIn(page, one, `/places/${id}`); let sheet = await door(page); await expect(sheet.getByText("Stand at the door, then send")).toBeVisible(); await look(page, "r-here"); await sheet.getByRole("button", { name: "Send this spot" }).click(); await said(page, "Thank you"); await expect(sheet).toHaveCount(0); expect(pin(id)).toBe("unchecked"); expect(spots(id)).toBe("1");
  expect(sql(`select plus_code is not null from places.place_evidence where place_id = ${lit(id)}`)).toBe("t");
  await signedIn(page, two, `/places/${id}`); sheet = await door(page); await sheet.getByRole("button", { name: "Send this spot" }).click(); await said(page, "Thank you"); await expect.poll(() => pin(id)).toBe("confirmed");
});
test("I'm here: a weak signal, too far, location off, and no signal", async ({ page }) => {
  const browser = page.context().browser()!, at = spot(), id = place(at, "Edge Cafe"), who = await person("Eve Edge"); await stand(page, at, 0, 200); await signedIn(page, who, `/places/${id}`); let sheet = await door(page); await expect(sheet.getByText("Move outside, then try again")).toBeVisible(); await expect(sheet.getByRole("button", { name: "Send this spot" })).toHaveCount(0); await look(page, "r-here-weak");
  await stand(page, at, 3000); await page.reload(); sheet = await door(page); await expect(sheet.getByText("You're too far from it")).toBeVisible();
  await stand(page, at, 4); await page.reload(); sheet = await door(page); await expect(sheet.getByRole("button", { name: "Send this spot" })).toBeVisible(); await page.context().setOffline(true); await sheet.getByRole("button", { name: "Send this spot" }).click(); await said(page, "It will send by itself"); expect(spots(id)).toBe("0"); await page.context().setOffline(false); await expect.poll(() => spots(id)).toBe("1");
  const q = await browser.newContext({ viewport: { width: 393, height: 852 }, baseURL: new URL(page.url()).origin, serviceWorkers: "block" }), p = await q.newPage(); await p.goto(`/#/places/${id}`); sheet = await door(p); await expect(sheet.getByText("Couldn't find where you are")).toBeVisible(); await q.close();
});
test("I'm here, not signed in: asked to sign in, then it's sent", async ({ page }) => {
  const at = spot(), id = place(at, "Guest Cafe"), who = await person("Gus Guest"); await stand(page, at, 5); await page.goto(`/#/places/${id}`); const sheet = await door(page); await sheet.getByRole("button", { name: "Send this spot" }).click(); await expect(page.getByText("Sign in to send where Guest Cafe is")).toBeVisible();
  await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password); const tick = page.getByRole("checkbox"); if (await tick.count() && await tick.getAttribute("aria-checked") === "false") await tick.click(); await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click(); await expect.poll(() => spots(id)).toBe("1");
});
test("It isn't here: one person changes nothing, a second takes it off the map", async ({ page }) => {
  const at = spot(), id = place(at, "Gone Cafe"); await stand(page, at);
  for (const [n, name] of ["Ray One", "Sue Two"].entries()) {
    await signedIn(page, await person(name), `/places/${id}`); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gone Cafe"); await btn(page, "More").click(); await btn(page, "Something's wrong").click(); const sheet = page.getByRole("dialog"); await sheet.getByRole("button", { name: "It isn't here" }).click(); await sheet.getByRole("button", { name: "Send" }).click(); await said(page, "Thank you");
    await expect.poll(() => sql(`select count(*) from places.public_place where id = ${lit(id)}`)).toBe(n ? "0" : "1");
  }
  await page.reload(); await expect(page.getByText("This place isn't on Roam Plug")).toBeVisible();
});

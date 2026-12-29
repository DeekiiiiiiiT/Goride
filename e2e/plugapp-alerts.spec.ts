import type { Page } from "@playwright/test";
import { expect, lit, look, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { HOME, phoneApp, PLUG_APP, type Phone } from "./partnersPhone";
import { ask, customer, shop } from "./plugHoldsKit";
import { testcopyUrl } from "./testcopySlot";

/** Roam Plug's phone alerts, in the Android app's own files with a stand-in for the phone (docs/plans/plug-website.md §17). */
test.use({ baseURL: HOME, launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessForWorkers"] } });
test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name === "desktop", "the app is for phones and tablets");
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.context().route("**/functions/v1/**", async (r) => { await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
});
const app = (page: Page, o: Partial<Phone> = {}) => phoneApp(page, o, PLUG_APP);
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const card = (page: Page) => page.getByRole("group", { name: "Alerts on this phone" });
const said = (page: Page, text: string) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
const go = async (page: Page, path: string) => { await page.goto("about:blank"); await page.goto(`/#${path}`); };
const as = async (page: Page, who: Person, path: string) => { await page.goto("/#/welcome"); await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(who.session)]); await go(page, path); };
/** Whose phone it is, as the server has it. */
const whose = (phone: Phone) => sql(`select coalesce(string_agg(user_id::text, ' '), 'nobody') from explorer.phone where token = ${lit(phone.token)}`);
const settings = (page: Page) => expect(page.getByRole("switch", { name: "Papers ending" })).toBeVisible();
const tapped = (phone: Phone, url?: string) => phone.tell("pushNotificationActionPerformed", { actionId: "tap", notification: { data: { url } } }, "PushNotifications");
const signOut = async (page: Page) => { await go(page, "/me"); await btn(page, "Sign out").first().click(); };

test("look p1: asked where it helps, while a shop is asked: turned on, saved, never asked again", async ({ page }) => {
  const s = await shop(), c = await customer(), id = await ask(c, s), phone = await app(page); await as(page, c, `/me/holds/${id}`);
  await expect(card(page)).toContainText("Alert me when they answer"); expect(phone.of("PushNotifications", "requestPermissions").length).toBe(0); await look(page, "alerts-hold");
  await btn(page, "Turn on").click(); await said(page, "Alerts are on"); await expect(card(page)).toHaveCount(0); expect(whose(phone)).toBe(c.id);
  expect(phone.of("PushNotifications", "createChannel").map((x) => x.id).sort()).toEqual(["alerts", "holds"]);
  await go(page, "/me/alert-settings"); await settings(page); await expect(card(page)).toHaveCount(0); await go(page, "/me/alerts"); await expect(page.getByText("No alerts yet")).toBeVisible(); await expect(card(page)).toHaveCount(0);
  expect(phone.of("PushNotifications", "requestPermissions").length).toBe(1); expect(sql(`select count(*) from explorer.phone where user_id = ${lit(c.id)}`)).toBe("1");
});

test("look p2: said no: not asked again, and the way back is in Alert settings", async ({ page }) => {
  const s = await shop(), c = await customer(), id = await ask(c, s), phone = await app(page, { says: "denied" }); await as(page, c, `/me/holds/${id}`);
  await btn(page, "Turn on").click(); await said(page, "Alerts stay off"); await expect(card(page)).toHaveCount(0); expect(whose(phone)).toBe("nobody");
  await go(page, "/me/alert-settings"); await expect(card(page)).toContainText("Alerts are off for this app"); await look(page, "alerts-off"); await btn(page, "Phone settings").click(); await expect.poll(() => phone.of("PhoneBars", "openAlertSettings").length).toBe(1);
  // Turned on there: saved by itself on coming back.
  phone.allowed = "granted"; await phone.away(); await expect(card(page)).toHaveCount(0); await expect.poll(() => whose(phone)).toBe(c.id);
});

test("p12: said no once, when Android would let it ask again: put away, but Alert settings can still ask", async ({ page }) => {
  const s = await shop(), c = await customer(), id = await ask(c, s), phone = await app(page, { says: "prompt-with-rationale" }); await as(page, c, `/me/holds/${id}`);
  await btn(page, "Turn on").click(); await said(page, "Alerts stay off"); await expect(card(page)).toHaveCount(0); await go(page, "/me/alerts"); await expect(card(page)).toHaveCount(0);
  await go(page, "/me/alert-settings"); await expect(btn(page, "Turn on")).toBeVisible(); expect(whose(phone)).toBe("nobody");
});

test("look p3: Not now puts it away for good, but not in Alert settings", async ({ page }) => {
  const c = await customer(); await app(page); await as(page, c, "/me/alerts"); await expect(card(page)).toContainText("See alerts on this phone"); await look(page, "alerts-list"); await btn(page, "Not now").click(); await expect(card(page)).toHaveCount(0);
  await go(page, "/me/alerts"); await expect(page.getByText("No alerts yet")).toBeVisible(); await expect(card(page)).toHaveCount(0); await go(page, "/me/alert-settings"); await expect(btn(page, "Turn on")).toBeVisible(); await expect(btn(page, "Not now")).toHaveCount(0); await look(page, "alerts-settings");
});

test("p4: allowed, but switched off in the phone's settings", async ({ page }) => {
  const c = await customer(), phone = await app(page, { allowed: "granted", on: false }); await as(page, c, "/me/alert-settings"); await expect(card(page)).toContainText("Alerts are off for this app"); expect(whose(phone)).toBe("nobody");
  phone.on = true; await phone.away(); await expect(card(page)).toHaveCount(0); await expect.poll(() => whose(phone)).toBe(c.id);
});

test("p5: a tapped alert opens its page: open, closed and signed out; any other link goes nowhere", async ({ page }) => {
  const s = await shop(), c = await customer(), id = await ask(c, s), phone = await app(page, { allowed: "granted" }), to = `https://roamplug.app/open/me/holds/${id}`; await as(page, c, "/me/alert-settings"); await settings(page);
  await tapped(phone, to); await expect(page.locator("article[data-live-row=hold]")).toContainText("Waiting for the shop");
  // The same one again, from another page.
  await go(page, "/me/alert-settings"); await settings(page); await tapped(phone, to); await expect(page).toHaveURL(new RegExp(`#/me/holds/${id}`));
  await go(page, "/me/alert-settings"); await settings(page);
  for (const url of ["https://evil.test/open/me/holds/1", "https://roamplug.app/admin", "javascript:alert(1)", "http://roamplug.app/open/me", "", undefined]) { await tapped(phone, url); await page.waitForTimeout(80); await expect(page).toHaveURL(/#\/me\/alert-settings$/); }
  // The app was closed: the tap starts it.
  await page.goto("about:blank"); await page.goto("/"); await tapped(phone, to); await expect(page.locator("article[data-live-row=hold]")).toContainText("Waiting for the shop");
  await signOut(page); await expect.poll(() => whose(phone)).toBe("nobody"); await tapped(phone, to); await expect(page.getByText("Sign in to see your hold")).toBeVisible();
});

test("p6: one that comes while the app is open: the bell counts it, and opening Alerts clears the phone's list", async ({ page }) => {
  const c = await customer(), phone = await app(page, { allowed: "granted" }); await as(page, c, "/me"); await expect(btn(page, "Alerts")).toBeVisible();
  sql(`insert into explorer.notification (user_id, title, body, kind, link) values (${lit(c.id)}, 'Fitness ends soon', '14 Jan', 'papers', '/garage/papers')`); await phone.tell("pushNotificationReceived", {}, "PushNotifications");
  await expect(btn(page, "Alerts, 1 new")).toBeVisible(); expect(phone.of("PushNotifications", "removeAllDeliveredNotifications").length).toBe(0); await btn(page, "Alerts, 1 new").click(); await expect(page.getByText("Fitness ends soon")).toBeVisible(); await expect.poll(() => phone.of("PushNotifications", "removeAllDeliveredNotifications").length).toBe(1);
});

test("p10: tapped on the phone: not new in the app any more; the others stay new", async ({ page }) => {
  const c = await customer(), phone = await app(page, { allowed: "granted" }); await as(page, c, "/me");
  sql(`insert into explorer.notification (user_id, title, body, kind, link) values (${lit(c.id)}, 'Fitness ends soon', '14 Jan', 'papers', '/garage/papers'), (${lit(c.id)}, 'Service due soon', 'Oil', 'service', '/garage/plan')`);
  await tapped(phone, "https://roamplug.app/open/garage/papers"); await expect(page).toHaveURL(/#\/garage\/papers/); await expect.poll(() => sql(`select string_agg(title, ',') from explorer.notification where user_id = ${lit(c.id)} and read_at is null`)).toBe("Service due soon"); await go(page, "/me"); await expect(btn(page, "Alerts, 1 new")).toBeVisible();
});

test("p11: opened from a shared link, then an alert, then the pages load again: the old link stays put", async ({ page }) => {
  const c = await customer(), phone = await app(page, { allowed: "granted", launch: "https://roamplug.app/open/me/support" }); await as(page, c, "/me"); await expect(page).toHaveURL(/#\/me\/support/);
  await tapped(phone, "https://roamplug.app/open/me/alerts"); await expect(page.getByText("No alerts yet")).toBeVisible(); await page.reload(); await expect(page.getByText("No alerts yet")).toBeVisible(); await page.waitForTimeout(600); await expect(page).toHaveURL(/#\/me\/alerts/);
});

test("p7: signing out stops them, also with no signal; the next person's are theirs only", async ({ page }) => {
  test.setTimeout(75_000);
  const one = await customer("First Person"), two = await customer("Second Person"), phone = await app(page, { allowed: "granted" }); await as(page, one, "/me"); await expect.poll(() => whose(phone)).toBe(one.id);
  const cleared = () => phone.of("PushNotifications", "removeAllDeliveredNotifications").length; expect(cleared()).toBe(0);
  await signOut(page); await expect.poll(() => whose(phone)).toBe("nobody"); expect(cleared()).toBe(1);
  await as(page, two, "/me"); await expect.poll(() => whose(phone)).toBe(two.id); await page.context().setOffline(true); await btn(page, "Sign out").first().click(); await expect(btn(page, "Sign in").first()).toBeVisible(); await expect.poll(() => page.evaluate(() => localStorage.getItem("plug-phone-leaving"))).toBe(phone.token); expect(whose(phone)).toBe(two.id);
  await page.context().setOffline(false); await expect.poll(() => whose(phone), { timeout: 30_000 }).toBe("nobody"); await expect.poll(() => page.evaluate(() => localStorage.getItem("plug-phone-leaving"))).toBeNull();
  // Signed out with no signal, and someone else signs in before it's told.
  const three = await customer("Third Person"), four = await customer("Fourth Person"); await as(page, three, "/me"); await expect.poll(() => whose(phone)).toBe(three.id); await page.evaluate((t) => { localStorage.setItem("plug-phone-leaving", t!); }, phone.token); await as(page, four, "/me"); await expect.poll(() => whose(phone)).toBe(four.id); await expect.poll(() => page.evaluate(() => localStorage.getItem("plug-phone-leaving"))).toBeNull();
});

test("p8: a phone Google gives nothing, and a server that fails once", async ({ page }) => {
  const c = await customer(), phone = await app(page, { token: null }); await as(page, c, "/me/alert-settings"); await btn(page, "Turn on").click(); await said(page, "Alerts don't work on this phone"); expect(whose(phone)).toBe("nobody");
  phone.token = `phone-again-${"t".repeat(30)}-${c.id}`; let failed = 0; await page.context().route("**/explorer/phones", async (r) => { if (r.request().method() === "POST" && !failed++) await r.fulfill({ status: 500, json: { error: "Couldn't save it" }, headers: { "access-control-allow-origin": "*" } }); else await r.fallback(); });
  await phone.away(); await expect.poll(() => failed).toBe(1); expect(whose(phone)).toBe("nobody"); await phone.away(); await expect.poll(() => whose(phone)).toBe(c.id);
});

test("p9: signed out: nothing is asked or saved; the browser never offers phone alerts", async ({ page }) => {
  const phone = await app(page); await page.goto("/#/me/alerts"); await expect(page.getByText("Sign in to get alerts")).toBeVisible(); await expect(card(page)).toHaveCount(0); expect(phone.of("PushNotifications", "requestPermissions").length + phone.of("PushNotifications", "register").length).toBe(0);
  const c = await customer(), web = await page.context().newPage(); await web.goto(`${testcopyUrl("plug")}/#/welcome`); await web.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(c.session)]); await web.goto("about:blank"); await web.goto(`${testcopyUrl("plug")}/#/me/alert-settings`); await settings(web); await web.waitForTimeout(500); await expect(card(web)).toHaveCount(0);
});

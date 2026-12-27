import type { Page } from "@playwright/test";
import { as, call, expect, isPhone, lit, look, open, person, PLUG_KEY, roamPerson, sBtn, sheet, sql, store, test, toast, type Person, type Store } from "./partnersCheckHelpers";
import { randomUUID } from "node:crypto";
import { TESTCOPY_API, testcopyUrl } from "./testcopySlot";

/** Ask a shop to hold a part, on the screens of both apps (docs/plans/plug-store-stock.md §16.6). "s4" is scenario 4 in §16.7. */
const PARTNERS = testcopyUrl("partners"), PLUG = testcopyUrl("plug");
/** Hours from now, by Jamaica's clock, every day. A shop is open all day unless a check says so. Asking stops 30 minutes before closing, so don't run these from 11:30 pm to midnight in Jamaica. */
const hoursNow = (from: number, to: number) => { const c = (h: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.now() + h * 3_600_000); return JSON.stringify(Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [c(from), c(to)]]))); };
const ALLDAY = JSON.stringify(Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, ["00:00", "24:00"]])));
let roam: Promise<string> | null = null;
type Shop = Store & { place: string; tag: string; pads: string; oil: string };
async function shop(o: { hours?: string | null; pads?: number; price?: number | null } = {}): Promise<Shop> {
  const s = await store(); const tag = randomUUID().slice(0, 5); roam ??= roamPerson("platform_owner").then((p) => p.id);
  sql(`update partners.location set name = 'Hilltop ${tag}', address = '14 Main Street', phone = '876-555-0101', whatsapp = '18765550101', lat = ${18.02 + Math.random() / 1e3}, lng = -76.79, asks_since = now() - interval '2 hours', hours = ${o.hours === null ? "'{}'" : lit(o.hours ?? ALLDAY)}::jsonb where id = ${lit(s.shop)};
    select partners.admin_check_shop(${lit(await roam)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  const pads = await s.item({ name: `Front brake pads ${tag}`, brand: "Toyota", price: o.price === undefined ? 4500 : o.price, count: o.pads ?? 3 }), oil = await s.item({ name: `Oil filter ${tag}`, brand: "Bosch", price: 1450, count: 5 });
  return { ...s, tag, pads, oil, place: sql(`select place_id from partners.location where id = ${lit(s.shop)}`) };
}
async function customer(name = "Andre Brown"): Promise<Person> {
  const p = await person(name); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: "{}" }); if (!r.ok) throw new Error(await r.text());
  sql(`update explorer.profile set display_name = ${lit(name)} where user_id = ${lit(p.id)}`); return p;
}
/** Asked through the server, as the app does. */
async function ask(p: Person, s: Shop, item = s.pads, o: Record<string, unknown> = {}): Promise<string> {
  const price = Number(sql(`select price_jmd from partners.stock_item where id = ${lit(item)}`)); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/holds`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ place: s.place, item, qty: 1, price, name: "Andre Brown", phone: "876 555 0142", day: "today", ...o }) });
  const b = await r.json() as { id: string }; if (!r.ok) throw new Error(JSON.stringify(b)); return b.id;
}
const answer = (s: Shop, id: string, how: "yes" | "no", body: Record<string, unknown> = {}) => s.must("POST", `/asks/${id}/${how}`, body);
const late = (id: string) => sql(`update partners.hold_ask set created_at = now() - interval '31 minutes', answer_by = now() - interval '1 minute' where id = ${lit(id)}`);
const only = (...p: string[]) => test.skip(!p.includes(test.info().project.name), `for ${p.join(" and ")}`);
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const said = (page: Page, text: string | RegExp) => expect(page.locator(".rp-toast").filter({ hasText: text })).toBeVisible();
const state = (page: Page) => page.locator("article[data-live-row=hold]");
const plug = async (page: Page, who: Person | null, path: string) => { if (who) { await page.goto(`${PLUG}/#/welcome`); await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); } await page.goto(`${PLUG}/#${path}`); };
const askFor = async (page: Page, s: Shop, name = "Front brake pads") => { await btn(page, `Ask to hold ${name} ${s.tag}`).click(); await expect(sheet(page).getByRole("heading", { name: "Ask to hold" })).toBeVisible(); };
/** Partners in its own window. */
const partners = async (page: Page, who: Person, path = "/") => { const v = page.viewportSize()!; const ctx = await page.context().browser()!.newContext({ viewport: v, hasTouch: v.width < 1000, isMobile: v.width < 500, serviceWorkers: "block", baseURL: PARTNERS }); const p = await ctx.newPage(); await open(p, who, path); return p; };
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.context().route("**/functions/v1/**", async (r) => { await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
});
test.setTimeout(75_000);

test("look s1: ask, yes, held, sold from the hold, picked up", async ({ page }) => {
  const s = await shop(), c = await customer(); await plug(page, c, `/places/${s.place}`); await expect(btn(page, `Ask to hold Front brake pads ${s.tag}`)).toBeVisible(); await look(page, "hold-shop");
  await askFor(page, s); await expect(sheet(page).getByLabel("Name")).toHaveValue("Andre Brown"); await btn(page, "One more").click(); await expect(sheet(page)).toContainText("J$9,000"); await expect(sheet(page)).toContainText("J$4,500 each"); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await look(page, "hold-k1");
  await sBtn(page, "Ask").click(); await expect(state(page)).toContainText("Waiting for the shop"); await expect(state(page)).toContainText(/(30|29) min left to answer/); await expect(page.getByRole("link", { name: "Directions" })).toBeVisible(); await look(page, "hold-k2-waiting"); const url = page.url();
  const w = await partners(page, s.owner); await expect(w.getByRole("link", { name: "1 asking to hold" })).toBeVisible(); await look(w, "hold-home"); await w.getByRole("link", { name: "1 asking to hold" }).click();
  const group = w.getByRole("region", { name: "Asking" }); await expect(group).toContainText("2 for Andre Brown"); await expect(group).toContainText("Coming today"); await expect(group.getByRole("img", { name: /minutes left/ })).toBeVisible(); await look(w, "hold-k4");
  await btn(w, /^Open Front brake pads/).click(); await expect(sheet(w)).toContainText("Free now"); await expect(sheet(w).getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+18765550142"); expect(await sheet(w).getByRole("link", { name: "WhatsApp" }).getAttribute("href")).not.toContain("Andre"); await look(w, "hold-ask-open");
  await sBtn(w, "Yes, hold 2").click(); await toast(w, "2 held for Andre Brown"); await expect(group).toHaveCount(0); await expect(w.locator("main")).toContainText("Andre Brown");
  // The customer's page turns by itself, without a tap.
  await expect(state(page)).toContainText("Held for you", { timeout: 25_000 }); await expect(state(page)).toContainText(/Until .+/); await expect(state(page)).toContainText("J$9,000"); await look(page, "hold-k2-held");
  await plug(page, null, "/me/holds"); await expect(page.locator("[data-live-row=hold]")).toContainText(/Held until/); await look(page, "hold-k3"); 
  const hold = sql(`select h.id from partners.hold h where h.business_id = ${lit(s.id)}`); await s.must("POST", "/sales", { shopId: s.shop, lines: [{ itemId: s.pads, qty: 2, price: 4500, holdId: hold }] }); await page.goto(url); await expect(state(page)).toContainText("Picked up"); await expect(btn(page, "Cancel the hold")).toHaveCount(0); await look(page, "hold-k2-picked"); await w.context().close();
});

for (const [reason, label, words] of [["sold", "Just sold", "Just sold"], ["not_enough", "Not that many", "Not that many"], ["cant_hold", "Can't hold it", "They can't hold it"], ["not_sure", "Not sure it's the right part", "Not sure it's the right part"]] as const) test(`${reason === "sold" ? "look " : ""}s2: no, ${reason}`, async ({ page }) => {
  const s = await shop(), c = await customer(); const id = await ask(c, s); const w = await partners(page, s.owner, "/holds"); await btn(w, "No to Andre Brown").click(); await expect(sheet(w)).toContainText("Why not?"); if (reason === "sold") await look(w, "hold-k5");
  await sBtn(w, label).click(); await toast(w, "The customer was told"); await expect(w.getByRole("region", { name: "Asking" })).toHaveCount(0); expect(sql(`select status || ' ' || reason || ' ' || (customer_name is null)::text from partners.hold_ask where id = ${lit(id)}`)).toBe(`no ${reason} true`);
  await plug(page, c, `/me/holds/${id}`); await expect(state(page)).toContainText("They said no"); await expect(state(page)).toContainText(words); if (reason === "sold") await look(page, "hold-k2-no"); await btn(page, "Other shops that have it").click(); await expect(page).toHaveURL(/parts\/find\?q=Front/); await w.context().close();
});

test("look s3: nobody answers in 30 minutes: ended for both", async ({ page }) => {
  const s = await shop(), c = await customer(); const id = await ask(c, s); await plug(page, c, `/me/holds/${id}`); await expect(state(page)).toContainText("Waiting"); const w = await partners(page, s.owner, "/holds"); await expect(w.getByRole("region", { name: "Asking" })).toBeVisible(); late(id);
  await w.reload(); await expect(w.getByText("Nothing is on hold")).toBeVisible(); await expect(w.getByText("Andre Brown")).toHaveCount(0); await page.reload(); await expect(state(page)).toContainText("The shop didn't answer"); await expect(page.getByRole("link", { name: "Call", exact: true })).toHaveAttribute("href", "tel:+18765550101"); await look(page, "hold-k2-noanswer"); await w.context().close();
});

test("s4: cancel while waiting, then a hold: free again at once", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await plug(page, c, `/me/holds/${id}`); await btn(page, "Cancel").click(); await sBtn(page, "Keep it").click(); await expect(sheet(page)).toHaveCount(0); await expect(state(page)).toContainText("Waiting"); await btn(page, "Cancel").click(); await look(page, "hold-cancel"); await sBtn(page, "Cancel it").click(); await said(page, "Cancelled"); await expect(state(page)).toContainText("Cancelled");
  const two = await ask(c, s, s.pads, { qty: 3 }); await answer(s, two, "yes"); await plug(page, null, `/me/holds/${two}`); await expect(state(page)).toContainText("Held for you"); await btn(page, "Cancel the hold").click(); await sBtn(page, "Cancel it").click(); await expect(state(page)).toContainText("Cancelled"); expect(sql(`select partners.held_qty(${lit(s.pads)})`)).toBe("0");
});

test("s6: sent twice, or again after the answer was lost: one ask", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); await plug(page, c, `/places/${s.place}`); let lost = 0;
  await page.route("**/explorer/holds", async (r) => { if (r.request().method() === "POST" && lost++ === 0) { await r.fetch(); await r.abort(); } else await r.fallback(); });
  await askFor(page, s); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("No signal"); await expect(sheet(page).getByLabel("Phone")).toHaveValue("876 555 0142"); await sBtn(page, "Ask").dblclick(); await expect(state(page)).toContainText("Waiting"); expect(sql(`select count(*) from partners.hold_ask where business_id = ${lit(s.id)}`)).toBe("1");
});

test("look s7: asked for 3, only 2 free: yes can't be tapped, 'Not that many' works", async ({ page }) => {
  only("phone", "desktop"); const s = await shop({ pads: 2 }), c = await customer(); await ask(c, s, s.pads, { qty: 3 }); const w = await partners(page, s.owner, "/holds"); await expect(w.getByRole("region", { name: "Asking" })).toContainText("Only 2 free"); await expect(btn(w, "Yes to Andre Brown")).toBeDisabled(); await look(w, "hold-few");
  await btn(w, /^Open Front/).click(); await expect(sBtn(w, "Yes, hold 3")).toBeDisabled(); await expect(sheet(w)).toContainText("Only 2 free to hold."); await sBtn(w, "No").click(); await sBtn(w, "Not that many").click(); await toast(w, "The customer was told"); await w.context().close();
});

for (const which of ["asked", "now"] as const) test(`s8: the price changed since they asked: ${which}`, async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await s.must("PATCH", `/stock/${s.pads}`, { price: 4860 }); const w = await partners(page, s.owner, "/holds"); await expect(w.getByText("Price changed")).toBeVisible(); await btn(w, "Yes to Andre Brown").click(); await expect(sheet(w)).toContainText("The price changed. Which one?"); await sBtn(w, "Yes, hold 1").click(); await expect(sheet(w).getByRole("alert")).toContainText("Pick a price."); await look(w, "hold-price");
  await sheet(w).getByText(which === "now" ? "J$4,860" : "J$4,500", { exact: true }).click(); await sBtn(w, "Yes, hold 1").click(); await toast(w, "1 held for Andre Brown"); await plug(page, c, `/me/holds/${id}`); await expect(state(page)).toContainText(which === "now" ? "J$4,860" : "J$4,500"); await w.context().close();
});
test("s8: the price changed while the sheet was open", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); await plug(page, c, `/places/${s.place}`); await askFor(page, s); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await s.must("PATCH", `/stock/${s.pads}`, { price: 4860 }); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("The price just changed to J$4,860."); await expect(sheet(page).locator(".sum")).toContainText("J$4,860"); await look(page, "hold-newprice"); await sBtn(page, "Ask").click(); await expect(state(page)).toContainText("J$4,860");
});

test("s9: closed, closing soon, no hours: no button, and from when", async ({ page }) => {
  only("phone"); const c = await customer(); const shut = await shop({ hours: hoursNow(3, 8) }), soon = await shop({ hours: hoursNow(-5, 0.33) }), none = await shop({ hours: null });
  await plug(page, c, `/places/${shut.place}`); await expect(page.getByText(/Ask to hold from \d+(:\d\d)? [AP]M/)).toBeVisible(); await expect(btn(page, /^Ask to hold/)).toHaveCount(0); await look(page, "hold-shut");
  await page.goto(`${PLUG}/#/places/${soon.place}`); await expect(page.locator(`[data-live-name="Oil filter ${soon.tag}"]`)).toBeVisible(); await expect(btn(page, /^Ask to hold/)).toHaveCount(0); await page.goto(`${PLUG}/#/places/${none.place}`); await expect(page.locator(`[data-live-name="Oil filter ${none.tag}"]`)).toBeVisible(); await expect(page.getByText(/Ask to hold/)).toHaveCount(0);
});
test("s9: it closes while the sheet is open", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); await plug(page, c, `/places/${s.place}`); await askFor(page, s); await sheet(page).getByLabel("Phone").fill("876 555 0142"); sql(`update partners.location set hours = ${lit(hoursNow(3, 8))}::jsonb where id = ${lit(s.shop)}`); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText(/They can answer from \d/); await sBtn(page, "OK").click(); await expect(sheet(page)).toHaveCount(0); await expect(btn(page, /^Ask to hold/)).toHaveCount(0);
});

test("s10: signed out: sign in, and the filled sheet is back", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer("Simone Grant"); await plug(page, null, `/places/${s.place}`); await askFor(page, s); await expect(sheet(page).getByLabel("Name")).toHaveValue(""); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("Type your name"); await sheet(page).getByLabel("Name").fill("Simone G"); await sheet(page).getByLabel("Phone").fill("12"); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("Type a number like"); await look(page, "hold-problems"); await sheet(page).getByLabel("Phone").fill("876 555 0177"); await btn(page, "Tomorrow").click(); await btn(page, "One more").click(); await sBtn(page, "Ask").click();
  await expect(page).toHaveURL(/signin/); await expect(page.getByText(`Sign in to ask Hilltop ${s.tag}`)).toBeVisible(); await look(page, "hold-signin"); const mail = page.getByRole("button", { name: /email/i }); if (await mail.count()) await mail.first().click(); await page.getByRole("textbox", { name: "Email" }).fill(c.email); await page.getByLabel("Password", { exact: true }).fill(c.password); const agree = page.getByRole("checkbox"); if (await agree.count()) await agree.first().check(); await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await expect(sheet(page).getByLabel("Name")).toHaveValue("Simone G", { timeout: 15_000 }); await expect(sheet(page).getByLabel("Phone")).toHaveValue("876 555 0177"); await expect(btn(page, "Tomorrow")).toHaveAttribute("aria-pressed", "true"); await sBtn(page, "Ask").click(); await expect(state(page)).toContainText("Waiting"); await btn(page, "Go back").click(); await expect(btn(page, `Ask to hold Oil filter ${s.tag}`)).toBeVisible(); await expect(sheet(page)).toHaveCount(0);
  await askFor(page, s, "Oil filter"); await expect(sheet(page).getByLabel("Phone")).toHaveValue("876 555 0177"); expect(await page.evaluate(() => sessionStorage.getItem("plug-ask-draft"))).toContain("Oil filter"); await btn(page, "Close").click(); await expect(sheet(page)).toHaveCount(0); expect(await page.evaluate(() => sessionStorage.getItem("plug-ask-draft"))).toBeNull();
});

test("s11: the same part again, and a 4th at once", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await plug(page, c, `/places/${s.place}`); await askFor(page, s); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("You already asked for this one."); await sBtn(page, "See it").click(); await expect(page).toHaveURL(new RegExp(id));
  for (const n of [1, 2]) await ask(c, s, await s.item({ name: `Extra ${n}`, count: 2, price: 10 })); await page.goto(`${PLUG}/#/places/${s.place}`); await askFor(page, s, "Oil filter"); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("You can have 3 at a time."); await look(page, "hold-limit"); await sBtn(page, "My holds").click(); await expect(page.locator("[data-live-row=hold]")).toHaveCount(3);
});

test("look s12: three without an answer: asking goes off; the owner turns it on again", async ({ page }) => {
  const s = await shop(), c = await customer(); for (const n of [1, 2, 3]) late(await ask(c, s, await s.item({ name: `Belt ${n}`, count: 2, price: 10 }))); sql("select partners.run_hold_asks()"); expect(sql(`select asks_on from partners.location where id = ${lit(s.shop)}`)).toBe("f");
  const w = await partners(page, s.owner, "/roam-plug"); const card = w.getByRole("region", { name: "Asks to hold" }); await expect(card).toContainText("It turned off by itself"); await expect(card).toContainText(/3\s*Not answered|Not answered\s*3/); await look(w, "hold-off"); const sw = card.getByRole("switch", { name: "Customers can ask to hold" }); await expect(sw).toHaveAttribute("aria-checked", "false"); await sw.click(); await toast(w, "Customers can ask again"); await expect(sw).toHaveAttribute("aria-checked", "true"); await w.locator("[data-toast]").waitFor({ state: "hidden" }); await look(w, "hold-on");
  await plug(page, c, `/places/${s.place}`); await expect(btn(page, `Ask to hold Oil filter ${s.tag}`)).toBeVisible(); await sw.click(); await toast(w, "Customers can't ask now"); await expect(sw).toHaveAttribute("aria-checked", "false"); await page.reload(); await expect(page.locator(`[data-live-name="Oil filter ${s.tag}"]`)).toBeVisible(); await expect(page.getByText(/Ask to hold/)).toHaveCount(0); await w.context().close();
});
test("look s23: counter staff answer, but can't turn asking off", async ({ page }) => {
  only("phone", "desktop"); const s = await shop(), c = await customer(); await ask(c, s); const st = await s.join("Sam Staff", "staff"), m = await s.join("Mia Manager", "manager"); const w = await partners(page, st, "/holds"); await btn(w, "Yes to Andre Brown").click(); await toast(w, "1 held for Andre Brown"); await w.goto("/roam-plug"); await expect(w.getByText("This page is for owners and managers")).toBeVisible(); expect((await call(st, "PUT", `/b/${s.id}/shops/${s.shop}/plug`, { asksOn: false })).status).toBe(403);
  const w2 = await as(w, m, "/roam-plug"); const card = w2.getByRole("region", { name: "Asks to hold" }); await expect(card).toContainText("On"); await expect(card.getByRole("switch")).toHaveCount(0); await w2.context().close(); await w.context().close();
});

test("s13: the shop leaves Roam Plug with one waiting and one held; a part sold while asked for", async ({ page }) => {
  only("phone"); const s = await shop({ pads: 1 }), c = await customer(); const a = await ask(c, s), b = await ask(c, s, s.oil); await answer(s, b, "yes"); await s.sell([[s.pads, 1]]); const w = await partners(page, s.owner, "/holds"); await expect(w.getByText("None free")).toBeVisible(); await expect(btn(w, "Yes to Andre Brown")).toBeDisabled(); await s.must("PUT", `/shops/${s.shop}/plug`, { on: false }); await w.reload(); await expect(w.getByRole("region", { name: "Asking" })).toHaveCount(0); await expect(w.locator("main")).toContainText("Andre Brown");
  await plug(page, c, `/me/holds/${a}`); await expect(state(page)).toContainText("The shop isn't on Roam Plug now"); await page.goto(`${PLUG}/#/me/holds/${b}`); await expect(state(page)).toContainText("Held for you"); await w.context().close();
});
test("s13: sold while the sheet is open", async ({ page }) => {
  only("phone"); const s = await shop({ pads: 1 }), c = await customer(); await plug(page, c, `/places/${s.place}`); await askFor(page, s); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await s.sell([[s.pads, 1]]); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("This just sold out."); await look(page, "hold-soldout"); await sBtn(page, "OK").click(); await expect(btn(page, `Ask to hold Front brake pads ${s.tag}`)).toHaveCount(0); await expect(btn(page, `Ask to hold Oil filter ${s.tag}`)).toBeVisible();
});

test("s14, s22: the shop changes it and lets it go: told in Alerts, which opens it", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await answer(s, id, "yes"); const hold = sql(`select hold_id from partners.hold_ask where id = ${lit(id)}`); await s.must("PATCH", `/holds/${hold}`, { qty: 2, name: "Andre Brown", phone: "876 555 0142" }); const w = await partners(page, s.owner, "/holds"); await w.locator("main li").filter({ hasText: "Andre Brown" }).getByRole("button").first().click(); await expect(sheet(w)).toContainText("Roam Plug"); await sBtn(w, "More actions").click(); await w.getByRole("menuitem", { name: "Let it go" }).click(); await expect(sheet(w)).toContainText("and they are told"); await sBtn(w, "Let it go").click(); await toast(w, "Let go");
  await plug(page, c, "/me/alerts"); await expect(page.locator("[data-live-row]")).toHaveCount(3); await look(page, "hold-alerts"); await btn(page, /Your hold has ended/).click(); await expect(page).toHaveURL(new RegExp(id)); await expect(state(page)).toContainText("The shop let it go"); await w.context().close();
});
test("s22: the alert's page, signed out; and someone else's hold", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(), other = await customer("Bob Test"); const id = await ask(c, s); await plug(page, null, `/me/holds/${id}`); await expect(page.getByRole("heading", { name: "Sign in to see your hold" })).toBeVisible(); await look(page, "hold-out"); await page.goto(`${PLUG}/#/me/holds`); await expect(page.getByRole("heading", { name: "Sign in to see your holds" })).toBeVisible();
  await plug(page, other, `/me/holds/${id}`); await expect(page.getByRole("heading", { name: "We couldn't find that hold" })).toBeVisible(); await btn(page, "My holds").click(); await expect(page.getByRole("heading", { name: "Nothing asked for yet" })).toBeVisible(); await look(page, "hold-none"); await btn(page, "Find a part").click(); await expect(page).toHaveURL(/parts\/find/);
});

test("look s24: no signal: ask, the list and its age, answering", async ({ page }) => {
  only("phone", "desktop"); const s = await shop(), c = await customer(); const id = await ask(c, s); await plug(page, c, "/me/holds"); await expect(page.locator("[data-live-row=hold]")).toHaveCount(1); await page.goto(`${PLUG}/#/places/${s.place}`); await askFor(page, s, "Oil filter"); await sheet(page).getByLabel("Phone").fill("876 555 0142"); await page.context().setOffline(true); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toContainText("No signal"); await expect(sheet(page).getByLabel("Phone")).toHaveValue("876 555 0142"); await btn(page, "Close").click();
  await page.evaluate((x) => { window.location.hash = `/me/holds/${x}`; }, id); await expect(state(page)).toContainText("Waiting"); await page.context().setOffline(false);
  const w = await partners(page, s.owner, "/holds"); await expect(btn(w, "Yes to Andre Brown")).toBeEnabled(); await w.context().setOffline(true); await expect(btn(w, "Yes to Andre Brown")).toBeDisabled(); await expect(btn(w, "No to Andre Brown")).toBeDisabled(); await look(w, "hold-offline"); await w.context().setOffline(false); await expect(btn(w, "Yes to Andre Brown")).toBeEnabled(); await w.context().close();
});
test("s24: the list couldn't load, then does", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); await ask(c, s); let bad = true; await page.route("**/explorer/holds", (r) => (bad ? r.fulfill({ status: 500, body: '{"error":"x"}' }) : r.fallback())); await plug(page, c, "/me/holds"); await expect(page.getByRole("heading", { name: "Couldn't load your holds" })).toBeVisible(); await look(page, "hold-failed"); bad = false; await btn(page, "Try again").click(); await expect(page.locator("[data-live-row=hold]")).toHaveCount(1);
});

test("look s25: an ask during a sale slides over; nothing moves or is lost", async ({ page }) => {
  only("phone", "desktop"); const s = await shop(), c = await customer(); const w = await partners(page, s.owner, `/stock/${s.oil}`); await btn(w, "Sell").first().click(); await sheet(w).getByLabel("Price each").fill("1400"); const field = sheet(w).getByLabel("Price each"); await w.waitForTimeout(500); const before = await field.boundingBox(); await ask(c, s); const bar = w.locator("[data-over]"); await expect(bar).toContainText("Asking to hold", { timeout: 40_000 }); await w.waitForTimeout(400); await look(w, "hold-bar"); expect(await field.boundingBox()).toEqual(before); await expect(field).toHaveValue("1400");
  await bar.getByRole("button", { name: "Hide" }).click(); await expect(bar).toHaveCount(0); await expect(field).toHaveValue("1400"); await ask(c, s, s.oil); await expect(bar).toBeVisible({ timeout: 40_000 }); await bar.getByRole("button", { name: "See it" }).click(); await expect(w).toHaveURL(/\/holds$/); await expect(btn(w, "Yes to Andre Brown")).toHaveCount(2); await expect(bar).toHaveCount(0); await w.goBack(); await expect(field).toHaveValue("1400"); await w.context().close();
});

test("a yes in the last seconds, on a phone whose clock is fast: Held for you, not 'no answer'", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await page.clock.install({ time: Date.now() + 40 * 60_000 }); await plug(page, c, `/me/holds/${id}`); await expect(state(page)).toContainText("Waiting"); await answer(s, id, "yes"); await page.clock.runFor(16_000); await expect(state(page)).toContainText("Held for you");
});

test("signal lost with the page open: says so, and never 'no answer'; a new hold that can't load says try again", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await plug(page, c, `/me/holds/${id}`); await expect(state(page)).toContainText("Waiting"); await page.context().setOffline(true); await expect(btn(page, "No signal")).toBeVisible({ timeout: 20_000 }); await expect(state(page)).toContainText("Waiting");
  await page.evaluate(() => { window.location.hash = "/me/holds/00000000-0000-4000-8000-000000000009"; }); await expect(page.getByRole("heading", { name: "No signal" })).toBeVisible({ timeout: 20_000 }); await expect(btn(page, "Try again")).toBeVisible(); await expect(page.getByText("We couldn't find that hold")).toHaveCount(0); await page.context().setOffline(false);
});

test("Partners: a till an hour fast still shows the ask; Home's row comes and goes by itself", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const w = await partners(page, s.owner); await expect(w.getByRole("link", { name: /asking to hold/ })).toHaveCount(0); await w.clock.install({ time: Date.now() + 60 * 60_000 }); const id = await ask(c, s); await w.goto("/"); const row = w.getByRole("link", { name: "1 asking to hold" }); await expect(row).toBeVisible(); await answer(s, id, "yes"); await w.clock.runFor(31_000); await expect(row).toHaveCount(0); await w.context().close();
});

test("two shops: an ask at the one that isn't picked is told on Home and on Holds", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const two = await s.addShop("Second shop"); await ask(c, s); const w = await partners(page, s.owner); await expect(w.getByRole("link", { name: "1 asking to hold" })).toBeVisible(); await expect(w.locator("[data-over]")).toHaveCount(0);
  await w.evaluate(([k, id]) => localStorage.setItem(k, id), [`partners-shop:${s.owner.id}:${s.id}`, two]); await w.goto("/"); const bar = w.locator("[data-over]"); await expect(bar).toContainText("Asking to hold"); await expect(w.getByRole("link", { name: /asking to hold/ })).toHaveCount(0);
  await w.goto("/holds"); await expect(bar).toBeVisible(); await bar.getByRole("button", { name: "See it" }).click(); await expect(w).toHaveURL(/shop=all/); await expect(btn(w, "Yes to Andre Brown")).toBeVisible(); await expect(bar).toHaveCount(0); await w.context().close();
});

test("s5: someone else answered first", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); const w = await partners(page, s.owner, "/holds"); await expect(btn(w, "Yes to Andre Brown")).toBeVisible(); const st = await s.join("Sam Staff", "staff"); expect((await call(st, "POST", `/b/${s.id}/asks/${id}/no`, { reason: "sold" })).status).toBe(200); await btn(w, "Yes to Andre Brown").click(); await toast(w, "Sam Staff already said no."); await expect(w.getByRole("region", { name: "Asking" })).toHaveCount(0);
  const two = await ask(c, s, s.oil); await w.reload(); await btn(w, "No to Andre Brown").click(); await answer(s, two, "yes"); await sBtn(w, "Just sold").click(); await expect(sheet(w)).toContainText("answered or has ended"); await sBtn(w, "OK").click(); await expect(sheet(w)).toHaveCount(0); await w.context().close();
});

test("look s30: long names, light and dark, the past ones", async ({ page }) => {
  const s = await shop(), c = await customer("Marie-Antoinette Wellington-Featherstonehaugh"); const long = await s.item({ name: `Front suspension lower control arm ball joint and bushing kit, left and right ${s.tag}`, brand: "Mitsubishi Motors Genuine Parts", price: 1234567.5, count: 9 });
  const [a, b, d] = [await ask(c, s, s.pads), await ask(c, s, s.oil), await ask(c, s, long, { qty: 9, name: "Marie-Antoinette Wellington-Featherstonehaugh", day: "tomorrow" })]; await answer(s, a, "no", { reason: "not_sure" }); await answer(s, b, "yes"); const w = await partners(page, s.owner, "/holds"); await expect(w.getByRole("region", { name: "Asking" })).toContainText("Coming tomorrow"); await look(w, "hold-long"); await w.evaluate(() => { localStorage.setItem("partners-theme", "light"); }); await w.reload(); await look(w, "hold-light"); await btn(w, "No to Marie-Antoinette Wellington-Featherstonehaugh").click(); await look(w, "hold-light-no"); await w.context().close();
  await plug(page, c, "/me/holds"); await expect(page.locator("[data-live-row=hold]")).toHaveCount(3); await look(page, "hold-list-long"); await page.goto(`${PLUG}/#/me/holds/${d}`); await expect(state(page)).toContainText("J$11,111,107.50"); await look(page, "hold-page-long"); await page.evaluate(() => localStorage.setItem("plug-theme", "dark")); await page.reload(); await expect(state(page)).toContainText("Waiting"); await look(page, "hold-page-dark"); await page.goto(`${PLUG}/#/me/holds/${b}`); await expect(state(page)).toContainText("Held for you"); await look(page, "hold-held-dark"); await page.goto(`${PLUG}/#/me/holds`); await look(page, "hold-list-dark");
});

/** Turns Parts off for the whole test copy, so it runs on its own: $env:HOLDS_ALONE = "1". */
test("s34: parts turned off in Settings: no Ask to hold; My holds still opens, and a hold can still be cancelled", async ({ page }) => {
  only("phone"); test.skip(!process.env.HOLDS_ALONE, "on its own"); const s = await shop(), c = await customer(); const id = await ask(c, s); await answer(s, id, "yes"); const flag = (v: boolean) => sql(`update public.platform_feature_flags set enabled = ${v} where name = 'plug.parts'`); flag(false);
  try { await plug(page, c, `/places/${s.place}`); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await page.waitForTimeout(1500); await expect(btn(page, /^Ask to hold/)).toHaveCount(0); await look(page, "hold-parts-off"); await page.goto(`${PLUG}/#/me`); await btn(page, "My holds").click(); await page.locator("[data-live-row=hold]").click(); await expect(state(page)).toContainText("Held for you"); await btn(page, "Cancel the hold").click(); await sBtn(page, "Cancel it").click(); await expect(state(page)).toContainText("Cancelled"); await btn(page, "Go back").click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("My holds"); } finally { flag(true); }
});

test("s19: deleting the account ends the ask and lets the hold go", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); await ask(c, s); const b = await ask(c, s, s.oil, { qty: 2 }); await answer(s, b, "yes"); await plug(page, c, "/me/privacy"); await btn(page, "Delete my account").click(); await expect(sheet(page)).toContainText("Your holds at shops"); await sBtn(page, "Continue").click(); await sheet(page).getByRole("textbox").fill("DELETE"); await sheet(page).getByRole("button", { name: /Delete/ }).last().click(); await expect.poll(() => sql(`select count(*) from explorer.profile where user_id = ${lit(c.id)}`), { timeout: 15_000 }).toBe("0");
  const w = await partners(page, s.owner, "/holds"); await expect(w.getByText("Nothing is on hold")).toBeVisible(); expect(sql(`select partners.held_qty(${lit(s.oil)})`)).toBe("0"); await w.context().close();
});

test("s22: from an alert, signed out: sign in, and that hold opens; signing out forgets the number", async ({ page }) => {
  only("phone"); const s = await shop(), c = await customer(); const id = await ask(c, s); await plug(page, null, `/me/holds/${id}`); await page.getByRole("main").getByRole("button", { name: "Sign in" }).click(); await page.getByRole("textbox", { name: "Email" }).fill(c.email); await page.getByLabel("Password", { exact: true }).fill(c.password); await page.getByRole("checkbox").first().click(); await page.getByRole("button", { name: "Sign in", exact: true }).last().click(); await expect(state(page)).toContainText("Waiting", { timeout: 15_000 }); await expect(page).toHaveURL(new RegExp(id));
  await page.goto(`${PLUG}/#/places/${s.place}`); await askFor(page, s, "Oil filter"); await sheet(page).getByLabel("Phone").fill("876 555 0199"); await sBtn(page, "Ask").click(); await expect(state(page)).toContainText("Waiting"); expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain("0199"); await page.goto(`${PLUG}/#/me`); await btn(page, "Sign out").click(); const sure = sheet(page).getByRole("button", { name: "Sign out" }); if (await sure.isVisible({ timeout: 1500 }).catch(() => false)) await sure.click(); await expect(btn(page, "Sign in")).toBeVisible(); expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain("0199");
});

test("look s25: an ask during a count and an upload", async ({ page }) => {
  only("phone", "desktop"); const s = await shop(), c = await customer(); await s.must("POST", "/counts", { shopId: s.shop }); const w = await partners(page, s.owner, "/counts"); await w.locator("main li button, main tbody tr button").first().click(); await expect(w.getByText("0 of 2 counted").first()).toBeVisible();
  const box = isPhone(w) ? null : w.locator("main").getByRole("textbox").or(w.locator("main").getByRole("spinbutton")).last(); if (box) await box.fill("4"); else await w.locator("main li").filter({ hasText: "Oil filter" }).getByRole("button").first().click(); const field = box ?? sheet(w).getByRole("textbox").first(); if (!box) await field.fill("4"); await w.waitForTimeout(500); const before = await field.boundingBox(); await ask(c, s); const bar = w.locator("[data-over]"); await expect(bar).toBeVisible({ timeout: 40_000 }); expect(await field.boundingBox()).toEqual(before); await expect(field).toHaveValue("4"); await look(w, "hold-bar-count"); await bar.getByRole("button", { name: "Hide" }).click(); /* Leaving the box saves it, as always. */ if (box) await expect(w.getByText("1 of 2 counted").first()).toBeVisible(); else await expect(field).toHaveValue("4");
  await w.goto("/uploads/new"); await w.getByLabel("Stock list file").setInputFiles({ name: "stock.csv", mimeType: "text/csv", buffer: Buffer.from("Item,Maker,Part No,Qty,Price\nFan belt,Gates,FB-1,3,900\n") }); await btn(w, "Next").click(); await expect(w.getByRole("heading", { name: "Match your columns" })).toBeVisible(); const at = await btn(w, "Next").boundingBox(); await ask(c, s, s.oil); await expect(bar).toBeVisible({ timeout: 40_000 }); expect(await btn(w, "Next").boundingBox()).toEqual(at); await look(w, "hold-bar-upload"); await btn(w, "Next").click(); await btn(w, "Load 1 item").click(); await expect(w.getByText("Loaded 1 item")).toBeVisible({ timeout: 20_000 }); await w.context().close();
});

test("s27: sold offline while the last one was asked for and held", async ({ page }) => {
  only("phone"); const s = await shop({ pads: 1 }), c = await customer(); const w = await partners(page, s.owner); await expect.poll(() => w.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("partners-kept:")).length), { timeout: 20_000 }).toBeGreaterThan(0); await w.context().setOffline(true); await expect(w.getByText("You're offline. You can still sell.")).toBeVisible(); await w.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first().fill("brake"); await btn(w, `Sell Front brake pads ${s.tag}`).click(); await sBtn(w, "Save sale").click(); await toast(w, /Saved on this/); const id = await ask(c, s); await answer(s, id, "yes"); await w.context().setOffline(false);
  await expect.poll(() => sql(`select count(*) from partners.late_sale where business_id = ${lit(s.id)} and status = 'waiting'`), { timeout: 20_000 }).toBe("1"); await plug(page, c, `/me/holds/${id}`); await expect(state(page)).toContainText("Held for you"); await w.goto("/offline-sales"); await expect(w.locator("main")).toContainText(`Front brake pads ${s.tag}`); await look(w, "hold-late"); await w.context().close();
});

test("s33: a shop in a second country: its own clock, phone rule and money", async ({ page }) => {
  only("phone"); const code = "QQ"; const clean = () => sql(`set session_replication_role = replica; update partners.business set country = 'JM' where country = '${code}'; delete from places.place where country = '${code}'; delete from geo.country where code = '${code}'`); clean();
  sql(`insert into geo.country (code, name, status, min_lat, max_lat, min_lng, max_lng, currency, money_sign, time_zone, week_starts_on, area_name, area_name_plural, dial_code, phone_pattern, phone_example) values ('${code}', 'Testland', 'live', -10, -8, 158, 160, 'EUR', '€', 'Pacific/Guadalcanal', 1, 'County', 'Counties', '49', '^1[0-9]{9,10}$', '1512 3456789')`);
  try {
    const s = await shop(), c = await customer(); sql(`set session_replication_role = replica; update partners.business set country = '${code}' where id = ${lit(s.id)}; update partners.location set lat = -9, lng = 159, phone = '1512 3456789', whatsapp = '4915123456789' where id = ${lit(s.shop)}; update places.place set country = '${code}', lat = -9, lng = 159 where id = ${lit(s.place)}; reset session_replication_role`);
    await plug(page, c, `/places/${s.place}`); await expect(page.getByText("€4,500")).toBeVisible(); await askFor(page, s); await expect(sheet(page)).toContainText("€4,500"); await sheet(page).getByLabel("Phone").fill("12345678"); await sBtn(page, "Ask").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await sheet(page).getByLabel("Phone").fill("1512 3456780"); await sBtn(page, "Ask").click(); await expect(state(page)).toContainText("€4,500"); await expect(page.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+4915123456789"); await look(page, "hold-abroad");
    expect(sql(`select customer_phone from partners.hold_ask where business_id = ${lit(s.id)}`)).toContain("1512"); expect(sql(`select come_on = (now() at time zone 'Pacific/Guadalcanal')::date from partners.hold_ask where business_id = ${lit(s.id)}`)).toBe("t");
  } finally { clean(); }
});

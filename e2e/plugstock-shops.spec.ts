import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, lit, look, person, PLUG_KEY, roamPerson, sql, store, test, type Store } from "./partnersCheckHelpers";
import { noKeyboard, PHONE, shareShut } from "./plugPhone";
import { TESTCOPY_API } from "./testcopySlot";

/** Stores' stock in Roam Plug (docs/plans/plug-store-stock.md §8 K1–K4, §9). */
const HERE = { latitude: 18.012377, longitude: -76.797713, accuracy: 20 };
type Where = { lat: number; lng: number };
const near: Where = { lat: 18.0214, lng: -76.7977 }, mid: Where = { lat: 18.0424, lng: -76.7977 }, far: Where = { lat: 17.95, lng: -76.9 };

/** A made-up part, its swap, and a car they fit from 2016 to 2018. */
function parts() {
  const w = `zq${randomUUID().slice(0, 6)}`, group = randomUUID(), car = randomUUID(), pads = randomUUID(), swap = randomUUID(), nope = randomUUID();
  sql(`insert into public.part_interchange_group (id, code, fit_scope) values (${lit(group)}, ${lit(`E2E-${w}`)}, 'body');
    insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select x.id::uuid, (select id from public.part_category limit 1), x.name, x.number, x.maker, 'https://example.test/x', x.ok, ${lit(group)}::uuid
      from (values (${lit(pads)}, ${lit(`Front pads ${w}`)}, ${lit(`04-${w}-1`)}, 'Toyota', 'confirmed'), (${lit(swap)}, ${lit(`Akebono pads ${w}`)}, ${lit(`AN-${w}`)}, 'Akebono', 'confirmed'), (${lit(nope)}, ${lit(`Unchecked pads ${w}`)}, ${lit(`UN-${w}`)}, 'Nobody', 'pending')) x (id, name, number, maker, ok);
    insert into public.vehicle_catalog (id, make, model, production_start_year, production_end_year) values (${lit(car)}, 'Toyota', ${lit(`Roomy ${w}`)}, 2012, 2022);
    insert into public.part_listing (interchange_group_id, vehicle_catalog_id, year_from, year_to, evidence_url) values (${lit(group)}, ${lit(car)}, 2016, 2018, 'https://example.test/x');
    select public.set_part_swap_check(${lit(randomUUID())}, ${lit(group)}, array[${lit(pads)}, ${lit(swap)}]::uuid[], 'Same drawing', public.swap_group_version(${lit(group)}));`);
  return { w, car, pads, swap, nope };
}
/** An approved store whose shop Roam has checked. */
async function shop(at: Where, name: string, more: Record<string, string> = {}): Promise<Store & { place: string }> {
  const s = await store(); const lat = at.lat + Math.random() / 1e4;
  const set = { name, address: "12 Hagley Park Road", phone: "876-555-0101", ...more };
  sql(`update partners.location set lat = ${lat}, lng = ${at.lng}, ${Object.entries(set).map(([k, v]) => `${k} = ${v === "null" ? "null" : lit(v)}`).join(", ")} where id = ${lit(s.shop)}`);
  await checked(s); return { ...s, place: sql(`select place_id from partners.location where id = ${lit(s.shop)}`) };
}
let roam: Promise<string> | null = null;
async function checked(s: Store) { roam ??= roamPerson("platform_owner").then((p) => p.id); sql(`select partners.admin_check_shop(${lit(await roam)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`); }
const link = (item: string, part: string) => sql(`update partners.stock_item set part_master_id = ${lit(part)} where id = ${lit(item)}`);
/** The last change was this many days ago. */
const age = (s: Store, days: number) => sql(`set session_replication_role = replica; update partners.stock_move set created_at = now() - interval '${days} days' where business_id = ${lit(s.id)}; update partners.stock_item set created_at = now() - interval '${days} days', updated_at = now() - interval '${days} days' where business_id = ${lit(s.id)}`);

/** Each test asks from its own address, with nothing kept, so the 30-a-minute limit never mixes them up. */
const asks: string[] = [];
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`; asks.length = 0;
  await page.route("**/functions/v1/**", async (r) => { asks.push(`${r.request().method()} ${r.request().url()} ${r.request().postData() ?? ""}`); await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
});
/** Someone signed in, with this car as their vehicle. */
async function owner(page: Page, car: string, year: number, label = "confirmed") {
  const me = await person("Cara Customer"); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${me.session.access_token}`, "Content-Type": "application/json" } }); if (!r.ok) throw new Error(await r.text());
  sql(`insert into explorer.user_vehicle (user_id, year, make, model, nickname, catalog_variant_id, label_state) values (${lit(me.id)}, ${year}, 'Toyota', 'Roomy', 'Blue Roomy', ${lit(car)}, ${lit(label)})`);
  await page.addInitScript(([k, s]) => { if (location.protocol !== "about:" && !localStorage.getItem(k)) localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(me.session)]);
}
const swapTab = (page: Page) => page.getByRole("tab", { name: "Fits in its place" });
const at = async (page: Page, path: string, o: { car?: string; year?: number; here?: typeof HERE | null } = {}) => {
  if (o.here !== null) { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation(o.here ?? HERE); }
  if (o.car) await owner(page, o.car, o.year ?? 2018);
  await page.goto(`/#${path}`); await expect(page.locator("[data-plug-screen]").first()).toBeVisible();
};
const list = (page: Page, name: string) => page.getByRole("region", { name });
const names = (page: Page, name: string) => list(page, name).locator("[data-live-row=stock]").evaluateAll((els) => els.map((e) => e.getAttribute("data-live-name")));
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const search = (page: Page) => page.getByRole("textbox", { name: "Part name or number" });
const row = (page: Page, text: string) => page.locator("[data-live-row=stock]").filter({ hasText: text });

test("look: a part in 3 shops, nearest first; its swap; call (1, 10, 12, 17, 24, 31)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Half Way Tree shop"), b = await shop(mid, "Cross Roads Auto Parts", { phone: "(658) 555-0102" }), c = await shop(far, "Portmore Parts Centre", { phone: "null" });
  link(await a.item({ name: "Pads", brand: "Toyota", partType: "genuine", price: 4500 }), p.pads); link(await b.item({ name: "Pads", price: 3200, partType: "aftermarket" }), p.pads); link(await c.item({ name: "Pads", condition: "used", price: null }), p.pads);
  link(await a.item({ name: `Akebono pads ${p.w}`, brand: "Akebono", partNumber: "AN-754WK", price: 3800, condition: "rebuilt" }), p.swap); await a.item({ name: `Never seen ${p.w}`, price: 9 }); age(c, 20);
  await at(page, `/parts/${p.pads}`, { car: p.car });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Front pads ${p.w}`); await expect(list(page, "Part").getByText("Fits your car")).toBeVisible();
  await expect.poll(() => names(page, "Shops that have it")).toEqual(["Half Way Tree shop", "Cross Roads Auto Parts", "Portmore Parts Centre"]);
  await expect(row(page, "Half Way Tree shop").first()).toContainText(/1\.0 km · Updated today.*\$4,500.*New.*Genuine/s); await expect(row(page, "Cross Roads")).toContainText(/3\.3 km.*\$3,200.*Aftermarket/s); await expect(row(page, "Portmore")).toContainText(/km · Call first.*Ask for the price.*Used/s);
  await expect(page.getByRole("link", { name: "Call Half Way Tree shop" }).first()).toHaveAttribute("href", "tel:+18765550101"); await expect(page.getByRole("link", { name: "Call Cross Roads Auto Parts" })).toHaveAttribute("href", "tel:+16585550102"); await expect(page.getByRole("link", { name: "Call Portmore Parts Centre" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "In 3 shops" })).toHaveAttribute("aria-selected", "true"); await expect(page.getByText("Call before you drive")).toHaveCount(1); await look(page, "k1-part");
  await page.getByRole("button", { name: "About these shops" }).click(); await expect(page.getByText("Call first” means")).toBeVisible();
  await swapTab(page).click(); await expect.poll(() => names(page, "These fit in its place")).toEqual([`Akebono pads ${p.w}`]); await expect(page.getByText("Checked by Roam to fit the same way")).toBeVisible(); await expect(page.getByText("Never seen")).toHaveCount(0); await expect(row(page, "Akebono")).toContainText(/Akebono · AN-754WK.*Half Way Tree shop.*1\.0 km.*\$3,800.*Rebuilt/s); await look(page, "k1-swap");
  // Back from the shop returns to the same tab, and one more Back leaves the part.
  await row(page, "Akebono").getByRole("button").click(); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible(); await btn(page, "Go back").click(); await expect(swapTab(page)).toHaveAttribute("aria-selected", "true");
  // Where the phone is never leaves it.
  expect(asks.length).toBeGreaterThan(2); expect(asks.filter((x) => /18\.0123|76\.7977/.test(x))).toEqual([]);
  // The map place's own call may carry no phone; the shop call does.
  expect(sql(`select details from places.public_place where id = ${lit(a.place)}`)).not.toContain("555");
});

test("done test: the last one sold leaves the list, its swap stays; undoing the sale brings it back (2)", async ({ page }) => {
  test.setTimeout(110_000);
  const p = parts(); const a = await shop(near, "Sell Out Shop"); const id = await a.item({ name: `Pads ${p.w}`, price: 4500, count: 1 }); link(id, p.pads); link(await a.item({ name: `Akebono pads ${p.w}`, price: 3800 }), p.swap);
  await at(page, `/parts/${p.pads}`, { car: p.car }); await expect.poll(() => names(page, "Shops that have it")).toEqual(["Sell Out Shop"]);
  const sale = await a.sell([[id, 1]]); await page.waitForTimeout(31_000); await page.reload();
  await expect(page.getByText("No shop has this right now")).toBeVisible(); await look(page, "k1-none"); await btn(page, "See what fits in its place").click(); await expect.poll(() => names(page, "These fit in its place")).toEqual([`Akebono pads ${p.w}`]);
  // An old row's link says so, and the rest of the shop is one tap away.
  await page.goto(`/#/places/${a.place}?item=${id}&q=${encodeURIComponent(`Pads ${p.w}`)}`); await expect(page.getByText("Just sold out")).toBeVisible(); await look(page, "k4-sold"); await btn(page, "See what's in stock").click(); await expect(row(page, "Akebono")).toBeVisible(); await expect(page.getByText("Just sold out")).toHaveCount(0);
  await a.must("POST", `/sales/${sale.saleId}/undo`, { reason: "Wrong part" }); await page.waitForTimeout(31_000); await page.goto(`/#/parts/${p.pads}`); await page.reload(); await expect.poll(() => names(page, "Shops that have it")).toEqual(["Sell Out Shop"]);
});

test("look: the parts list, In stock only, the car's year (11)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "List Shop"), b = await shop(mid, "List Shop Two"); link(await a.item({ price: 4500 }), p.pads); link(await b.item({ price: 3200 }), p.pads);
  await at(page, "/parts/results", { car: p.car }); await expect(page).toHaveURL(/#\/parts$/); await expect(page.getByText("Blue Roomy")).toBeVisible(); await expect(page.getByText("2018 Toyota Roomy")).toBeVisible(); const pads = page.locator("[data-live-row=part]").filter({ hasText: `Front pads ${p.w}` }), swap = page.locator("[data-live-row=part]").filter({ hasText: `Akebono pads ${p.w}` });
  await expect(pads).toContainText("In 2 shops · from $3,200"); await expect(page.getByRole("heading", { name: "Not in a shop right now" })).toHaveCount(1); await expect(swap).toBeVisible(); await look(page, "k2-list");
  await page.getByRole("switch", { name: "In stock only" }).click(); await expect(swap).toHaveCount(0); await expect(pads).toBeVisible(); await look(page, "k2-in-stock"); await pads.click(); await expect(page).toHaveURL(new RegExp(p.pads)); await btn(page, "Go back").click(); await expect(page).toHaveURL(/#\/parts$/); await expect(page.getByRole("switch", { name: "In stock only" })).toBeChecked();
  await expect(page.getByRole("tab")).toHaveCount(0); await expect(page.getByText(/all shops|every shop/i)).toHaveCount(0);
});
test("a part for 2016 to 2018 isn't in a 2020 car's list, and says ask (11)", async ({ page }) => {
  const p = parts(); await at(page, "/parts/results", { car: p.car, year: 2020 }); await expect(page.getByText("No parts listed for this car yet")).toBeVisible(); await look(page, "k2-empty");
  await expect(btn(page, "Search your car's parts")).toHaveCount(0);
  await page.goto(`/#/parts/${p.pads}`); await expect(list(page, "Part").getByText("Ask the shop if it fits")).toBeVisible(); await expect(page.getByText("Fits your car")).toHaveCount(0);
});

test("look: before its ID label is in, a part is never said to fit; once it is, it does", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Label Shop"); link(await a.item({ name: `Pads ${p.w}`, price: 4500 }), p.pads); await owner(page, p.car, 2017, "later");
  await at(page, "/parts"); const listed = page.locator('[data-live-row="part"]').filter({ hasText: `Front pads ${p.w}` }); await expect(listed).toContainText("Ask the shop if it fits"); await look(page, "k4-no-label"); await listed.click();
  await expect(list(page, "Part").getByText("Not checked for your car")).toBeVisible(); await expect(list(page, "ID label").getByRole("button", { name: "Take a photo" })).toBeVisible(); await expect(page.getByText("Fits your car")).toHaveCount(0); await expect(page.getByText("Label Shop")).toBeVisible();
  sql(`update explorer.user_vehicle set label_state = 'confirmed' where catalog_variant_id = ${lit(p.car)}`); await page.goto(`/#/parts/${p.pads}`); await page.reload(); await expect(list(page, "Part").getByText("Fits your car")).toBeVisible(); await page.goto("/#/parts"); await expect(listed).toBeVisible(); await expect(listed).not.toContainText("Ask the shop");
});

test("look: search only my car's parts, by name, maker or number (13, 14, 27)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "<b>Bold</b> & Shop"); link(await a.item({ name: `Brake pads ${p.w}`, price: 4500 }), p.pads); await a.item({ name: `Civic bumper ${p.w}`, price: 3200 }); const part = page.locator("[data-live-row=part]"); const filter = another(p.car, `Oil filter ${p.w}`, "engine-components");
  await at(page, "/parts", { car: p.car }); await expect(part).toHaveCount(4); await btn(page, "Search your car's parts").click(); await expect(search(page)).toBeFocused(); await look(page, "k3-start");
  for (const [q, n] of [["front PAD", 1], ["pads", 3], ["akebono pads", 1], [`04${p.w}1`, 1], [`04-${p.w}-1`, 1], [filter.slice(0, 8), 1], ["toyota", 2]] as const) { await search(page).fill(q); await expect(part, q).toHaveCount(n); } await search(page).fill("front pads"); await expect(part).toHaveCount(1); await expect(part).toContainText("In 1 shop · $4,500"); await look(page, "k3-found");
  // What the same shop has for another car never comes up.
  await search(page).fill("bumper"); await expect(page.getByText("Nothing like that for your car")).toBeVisible(); await expect(page.getByText("Civic")).toHaveCount(0); expect(asks.filter((x) => x.includes("/find-parts"))).toEqual([]); await look(page, "k3-none"); await btn(page, "See all parts").click(); await expect(part).toHaveCount(4);
  // Sent here from a service or a hold, with its own words for the part: the closest ones, and nobody is told it wasn't there.
  await at(page, "/parts?near=1&q=Inspect%20oil%20filter", { car: p.car }); await page.reload(); await expect(part).toHaveCount(1); await expect(part).toContainText("Oil filter"); await btn(page, "Clear search").click(); await btn(page, "Clear search").click(); await expect(part).toHaveCount(4);
  await btn(page, "Search your car's parts").click(); await search(page).fill("filter"); await expect(part).toHaveCount(1); await part.click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Oil filter ${p.w}`); await btn(page, "Go back").click(); await expect(search(page)).toHaveValue("filter"); await expect(part).toHaveCount(1); await btn(page, "Clear search").click(); await expect(search(page)).toBeFocused(); await expect(part).toHaveCount(4); await btn(page, "Clear search").click(); await expect(search(page)).toHaveCount(0); await expect(page.getByRole("heading", { name: "Find a part" })).toBeVisible();
});
test("a page opens at its top, and back returns to where the list was", async ({ page }) => {
  const p = parts(); for (let i = 0; i < 9; i++) another(p.car, `Bolt ${i} ${p.w}`, "elec"); const last = page.locator("[data-live-row=part]").last();
  const area = page.locator(".rp-body"), top = () => area.evaluate((e) => Math.round(e.scrollTop));
  await at(page, "/parts", { car: p.car }); await last.scrollIntoViewIfNeeded(); await expect.poll(top).toBeGreaterThan(200); const was = await top(); await last.click();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Find a part"); await expect.poll(top).toBe(0); await btn(page, "Go back").click(); await expect(last).toBeVisible(); await expect.poll(top).toBe(was);
});
test("nobody had it: kept once the person stops, once a week, without who (14)", async ({ page }) => {
  const p = parts(), w = `nohave${randomUUID().slice(0, 6)}`, kept = () => sql(`select count(*) from places.demand_search where lower(query) = ${lit(w)}`); await at(page, "/search", { car: p.car }); await page.getByRole("textbox", { name: "Search" }).fill(w); await expect(page.getByText("Nothing found near you")).toBeVisible(); await btn(page, new RegExp(w)).click();
  await expect(search(page)).toHaveValue(w); await expect(page.getByText("Nothing like that for your car")).toBeVisible(); await expect.poll(kept, { timeout: 10_000 }).toBe("1"); await search(page).fill(w.toUpperCase()); await page.waitForTimeout(3_500); expect(kept()).toBe("1");
  await btn(page, "Go back").click(); await expect(page.getByRole("textbox", { name: "Search" })).toHaveValue(w);
});

test("look: a shop's page, open or closed, and its parts (23, 24)", async ({ page }) => {
  const day = (h: [string, string] | null) => JSON.stringify(Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, h])));
  const p = parts(); const a = await shop(near, "Half Way Tree shop", { whatsapp: "6585550100", hours: day(["00:00", "23:59"]) }), bare = await shop(mid, "Bare shop", { phone: "null", hours: day(null), address: "null" });
  link(await a.item({ name: `Front pads ${p.w}`, brand: "Toyota", partNumber: "04465-B1190", partType: "genuine", price: 4500 }), p.pads); await a.item({ name: "Engine oil 5W-30, 4 L", brand: "Castrol", price: 6900 }); await a.item({ name: "Side mirror, left", condition: "used", price: null }); await bare.item({ name: "Horn" });
  await at(page, `/places/${a.place}?tab=about`, { car: p.car }); await expect(page.getByText("Checked by Roam")).toBeVisible(); await expect(page.getByText("Open now")).toBeVisible(); await expect(page.getByText("Stock updated today")).toBeVisible(); await expect(page.getByText("12 Hagley Park Road, Kingston")).toBeVisible(); await expect(page.getByText("1.0 km")).toBeVisible(); await look(page, "k4-about");
  await expect(page.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+18765550101"); await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/16585550100"); await expect(page.getByRole("link", { name: "Directions" })).toHaveAttribute("href", /destination=18\.02\d+,-76\.7977/);
  await page.getByRole("tab", { name: "In stock" }).click(); await expect(page.getByRole("heading", { name: /Fits your car/ })).toBeVisible(); await expect(row(page, "Front pads")).toBeVisible(); await expect(page.locator("[data-live-row=stock]")).toHaveCount(1); await expect(page.getByText(/Engine oil|Side mirror/)).toHaveCount(0); await look(page, "k4-shop");
  await btn(page, "Search this shop").click(); await page.getByRole("textbox", { name: "Search this shop's parts" }).fill("oil"); await expect(page.getByText("Nothing like that for your car")).toBeVisible(); await expect(row(page, "Engine oil")).toHaveCount(0); await page.getByRole("textbox", { name: "Search this shop's parts" }).fill("04465 b"); await expect(row(page, "Front pads")).toBeVisible(); await page.getByRole("textbox", { name: "Search this shop's parts" }).fill("zzzz"); await expect(page.getByText("Nothing like that for your car")).toBeVisible(); await page.goto(`/#/places/${bare.place}`); await expect(page.getByText("Nothing for your car here right now")).toBeVisible(); await expect(row(page, "Horn")).toHaveCount(0); await look(page, "k4-none-fit");
  await page.goto(`/#/places/${bare.place}?tab=about`); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bare shop"); await expect(page.getByRole("link", { name: "Directions" })).toBeVisible(); await expect(page.getByRole("link", { name: /^Call|WhatsApp/ })).toHaveCount(0); await expect(page.getByText(/Open now|Closed/)).toHaveCount(0); await look(page, "k4-bare");
  sql(`update partners.location set hours = '{"${["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(Date.now() + 19 * 3600_000).getUTCDay()]}":["08:30","17:00"]}' where id = ${lit(a.shop)}`); await page.goto(`/#/places/${a.place}?tab=about&x=2`); await page.waitForTimeout(31_000); await page.reload(); await expect(page.getByText(/Closed, opens \w{3} 8:30 AM/)).toBeVisible();
});

test("look: a shop's page shows only what's for the person's car, and never tells of the rest", async ({ page }) => {
  const p = parts(), other = parts(); const a = await shop(near, "Only Yours Shop"); const pads = await a.item({ name: `Pads ${p.w}`, price: 4500 }), swap = await a.item({ name: `Swap ${p.w}`, price: 3800 }), civic = await a.item({ name: `Civic pads ${p.w}`, price: 10 }); link(pads, p.pads); link(swap, p.swap); link(civic, other.pads); await a.item({ name: `Loose bulb ${p.w}`, price: 5 });
  const heard: string[] = []; page.on("response", async (r) => { if (/\/shops\/[^/]+\/parts\?/.test(r.url())) heard.push(await r.text().catch(() => "" /* left the page first */)); });
  // No vehicle: nothing to look through. Only the part they tapped, from its own page.
  await at(page, `/places/${a.place}`); await expect(page.getByText("Add your vehicle to see its parts")).toBeVisible(); await expect(page.locator("[data-live-row=stock]")).toHaveCount(0); await expect(btn(page, "Search this shop")).toHaveCount(0); await look(page, "k4-no-car");
  await page.goto(`/#/parts/${other.pads}`); await row(page, "Only Yours Shop").getByRole("button").first().click(); await expect(row(page, "Civic pads")).toBeVisible(); await expect(page.locator("[data-live-row=stock]")).toHaveCount(1); await expect(page.getByText("Just sold out")).toHaveCount(0); await expect(page.getByText("Add your vehicle to see its parts")).toBeVisible(); await look(page, "k4-tapped");
  expect(heard.join()).not.toMatch(/Loose bulb|Swap/); heard.length = 0;
  // With one: what fits. Without its ID label the same parts, never said to fit.
  await owner(page, p.car, 2018); await page.goto("about:blank"); await page.goto(`/#/places/${a.place}`); await expect(page.getByRole("heading", { name: /Fits your car/ })).toBeVisible(); await expect.poll(() => names(page, "In stock here")).toEqual([`Pads ${p.w}`, `Swap ${p.w}`]);
  sql(`update explorer.user_vehicle set label_state = 'waiting' where catalog_variant_id = ${lit(p.car)}`); await page.reload(); await expect(page.getByRole("heading", { name: "Ask the shop if it fits" })).toBeVisible(); await expect(page.getByRole("heading", { name: /Fits your car/ })).toHaveCount(0); await expect.poll(() => names(page, "In stock here")).toEqual([`Pads ${p.w}`, `Swap ${p.w}`]); await look(page, "k4-ask");
  // A year the parts aren't for.
  sql(`update explorer.user_vehicle set year = 2021 where catalog_variant_id = ${lit(p.car)}`); await page.reload(); await expect(page.getByText("Nothing for your car here right now")).toBeVisible(); await expect.poll(() => heard.length).toBeGreaterThan(2); expect(heard.join()).not.toMatch(/Loose bulb|Civic/);
});

test("a shared link to a shop that's off, or never was (5, 6, 25)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Off Shop"), b = await shop(mid, "Closed Business"); link(await a.item({ price: 1 }), p.pads); link(await b.item({ price: 2 }), p.pads); await a.must("PUT", `/shops/${a.shop}/plug`, { on: false }); sql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${lit(b.id)}`);
  for (const place of [a.place, b.place, "never-was"]) { await at(page, `/places/${place}?item=x`); await expect(page.getByText("This shop isn't on Roam Plug")).toBeVisible(); await expect(page.getByText(/Off Shop|Closed Business/)).toHaveCount(0); }
  await look(page, "k4-gone"); await btn(page, "See parts stores").click(); await expect(page).toHaveURL(/show=parts/);
  await page.goto(`/#/parts/${p.pads}`); await expect(page.getByText("No shop has this right now")).toBeVisible();
  await a.must("PUT", `/shops/${a.shop}/plug`, { on: true }); await page.goto(`/#/places/${a.place}?back=1`); await page.waitForTimeout(31_000); await page.reload(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Off Shop");
});

test("the map: the shop's pin opens its page, and back returns (27)", async ({ page }) => {
  const a = await shop({ lat: 18.0128, lng: -76.7967 }, `Pin <b>& Shop ${randomUUID().slice(0, 4)}`); const name = sql(`select name from partners.location where id = ${lit(a.shop)}`);
  await at(page, "/nearby?show=parts"); const line = page.getByRole("button", { name: name }); await expect(line.first()).toBeVisible(); expect(await page.locator("b", { hasText: "Shop" }).count()).toBe(0);
  await line.last().click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText(name); await btn(page, "Go back").click(); await expect(page).toHaveURL(/nearby/);
});

test("where the phone is: refused or abroad shows the parish, cheapest first (16)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Dear shop"), b = await shop(far, "Cheap shop"); link(await a.item({ price: 900 }), p.pads); link(await b.item({ price: 100 }), p.pads);
  await at(page, `/parts/${p.pads}`, { here: null }); await expect.poll(() => names(page, "Shops that have it")).toEqual(["Cheap shop", "Dear shop"]); await expect(row(page, "Cheap shop")).toContainText("Kingston · Updated today"); await look(page, "k1-no-location");
  const q = await page.context().newPage(); await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: 25.76, longitude: -80.19, accuracy: 10 }); await q.goto(`${new URL(page.url()).origin}/#/parts/${p.pads}`); await expect.poll(() => names(q, "Shops that have it")).toEqual(["Cheap shop", "Dear shop"]); await q.close();
});

test("failed, too many, offline, back online (15, 22)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Net Shop"); link(await a.item({ price: 900 }), p.pads); let mode = "wait"; await page.route(`**/parts/${p.pads}/shops**`, async (r) => { if (mode === "wait") { await page.waitForTimeout(1200); mode = "fail"; } if (mode === "fail") return r.fulfill({ status: 500, json: { error: "x" } }); if (mode === "many") return r.fulfill({ status: 429, json: { error: "rate_limited" } }); return r.fallback(); });
  await at(page, `/parts/${p.pads}`); await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Front pads ${p.w}`); await expect(page.getByRole("status", { name: "Loading shops" })).toBeVisible(); await expect(page.getByText("Couldn't load shops")).toBeVisible(); await look(page, "k1-failed");
  mode = "many"; await btn(page, "Try again").click(); await expect(page.getByText("Wait a minute, then try again")).toBeVisible(); mode = "ok"; await btn(page, "Try again").click(); await expect.poll(() => names(page, "Shops that have it")).toEqual(["Net Shop"]);
  await expect(btn(page, "Add your vehicle")).toBeVisible(); // no car, from a shared link
  await page.context().setOffline(true); await btn(page, "Go back").click(); await page.evaluate((id) => { location.hash = `/parts/${id}`; }, p.swap); await expect(page.getByText("Couldn't load shops")).toBeVisible(); await expect(row(page, "Net Shop")).toHaveCount(0); await page.context().setOffline(false); await expect(page.getByText("Couldn't load shops")).toHaveCount(0);
});

test("signed in: the saved car and its year; a wrong part number page (11, 15, 31)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Signed In Shop"); link(await a.item({ name: `Pads ${p.w}`, price: 900 }), p.pads); const me = await person("Cara Customer");
  await page.goto("/#/welcome"); await page.evaluate(([s, k]) => localStorage.setItem(k, s), [JSON.stringify(me.session), PLUG_KEY]); await page.goto("/#/nearby"); await page.reload();
  await expect.poll(() => sql(`select count(*) from explorer.profile where user_id = ${lit(me.id)}`)).toBe("1");
  sql(`insert into explorer.user_vehicle (user_id, year, nickname, catalog_variant_id, label_state) values (${lit(me.id)}, 2017, 'My Roomy', ${lit(p.car)}, 'confirmed')`);
  await page.goto("/#/parts"); await expect(page.locator("[data-live-row=part]").filter({ hasText: `Front pads ${p.w}` })).toContainText("In 1 shop · $900"); await expect(page.getByText("My Roomy")).toBeVisible(); expect(asks.some((x) => /car-stock.*year=2017/.test(x))).toBe(true);
  // An unchecked part is never said to fit, from the car's list or from a link.
  await page.goto(`/#/parts/${p.nope}`); await expect(list(page, "Part").getByText("Ask the shop if it fits")).toBeVisible(); await expect(page.getByText("No shop has this right now")).toBeVisible(); await expect(page.getByText("Fits your car")).toHaveCount(0);
  await page.goto(`/#/parts/${randomUUID()}`); await expect(page.getByText("This part isn't listed yet")).toBeVisible(); await btn(page, "See other parts").click(); await expect(page.locator("[data-live-row=part]").filter({ hasText: `Front pads ${p.w}` })).toContainText("In 1 shop");
});

test("look: long names and big text (32)", async ({ page }) => {
  const p = parts(); const long = "The Very Long Named Half Way Tree Auto Supplies And Spare Parts Centre Limited"; const a = await shop(near, long.slice(0, 80)); link(await a.item({ name: `Reconditioned front suspension lower control arm assembly with bushings ${p.w}`, brand: "Manufacturerwithoutspaces", partNumber: "48068-B1040-48069-B1040", price: 1234567 }), p.pads);
  await at(page, `/places/${a.place}`, { car: p.car }); await page.addStyleTag({ content: "html{font-size:130%}" }); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible(); await expect(row(page, "Reconditioned")).toBeVisible(); await look(page, "long-shop"); await page.goto(`/#/parts/${p.pads}`); await expect.poll(() => names(page, "Shops that have it")).toHaveLength(1); await look(page, "long-part");
});

/** Another part for this car, in one of Roam's areas. */
function another(car: string, name: string, slug: string) {
  const group = randomUUID(), id = randomUUID();
  sql(`insert into public.part_interchange_group (id, code, fit_scope) values (${lit(group)}, ${lit(`E2E-${group.slice(0, 8)}`)}, 'body');
    insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select ${lit(id)}, id, ${lit(name)}, ${lit(id.slice(0, 8))}, 'Toyota', 'https://example.test/x', 'confirmed', ${lit(group)}::uuid from public.part_category where slug = ${lit(slug)};
    insert into public.part_listing (interchange_group_id, vehicle_catalog_id, year_from, year_to, evidence_url) values (${lit(group)}, ${lit(car)}, 2016, 2018, 'https://example.test/x');`);
  return id;
}
const chips = (page: Page) => page.getByRole("group", { name: "Part of the car" }).getByRole("button");
test("look: the car's parts by picture; in stock first; the choice stays after Back", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Chip Shop"); const filter = another(p.car, `Oil filter ${p.w}`, "engine-components"); another(p.car, `Tyre 175/65R14 ${p.w}`, "tire"); another(p.car, `Zed thing ${p.w}`, "elec"); another(p.car, `Spark plugs ${p.w}`, "engine-components"); link(await a.item({ price: 1850 }), filter);
  await at(page, "/parts", { car: p.car }); await expect(chips(page)).toHaveText(["All", "Engine", "Filters", "Brakes", "Tyres", "Electrical"]); const part = page.locator("[data-live-row=part]"); await expect(part.first()).toContainText(/Oil filter.*In 1 shop · \$1,850/s); await expect.poll(() => page.locator(".rp-body img").evaluateAll((l) => l.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true); await look(page, "p1-chips");
  // The word Roam gave it decides when its name says nothing.
  await chips(page).filter({ hasText: "Electrical" }).click(); await expect(part).toHaveCount(1); await expect(part).toContainText("Zed thing"); await expect(page).toHaveURL(/cat=electrical/);
  await part.click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Zed thing ${p.w}`); await btn(page, "Go back").click(); await expect(chips(page).filter({ hasText: "Electrical" })).toHaveAttribute("aria-pressed", "true"); await expect(part).toHaveCount(1);
  await page.getByRole("switch", { name: "In stock only" }).click(); await expect(page.getByText("No shop has any of these right now")).toBeVisible(); await chips(page).filter({ hasText: "Electrical" }).click(); await expect(part).toHaveCount(1); await expect(part).toContainText("Oil filter");
  // A search is no step: one Back leaves the page.
  await page.goto("/#/garage"); await btn(page, /^Parts/).click(); await btn(page, "Search your car's parts").click(); await search(page).fill("oil"); await expect(part).toHaveCount(1); await btn(page, "Go back").click(); await expect(page).toHaveURL(/#\/garage$/);
  await page.emulateMedia({ colorScheme: "dark" }); await page.evaluate(() => document.documentElement.classList.add("dark")); await page.evaluate(() => { location.hash = "/parts"; }); await expect(part.first()).toBeVisible(); await look(page, "p1-dark");
});
test("look: my car's parts signed out, and with a car that Roam doesn't know yet", async ({ page }) => {
  await at(page, "/parts"); await expect(page.getByText("Add your vehicle to see its parts")).toBeVisible(); await look(page, "p2-no-car"); await btn(page, "Add your vehicle").click(); await expect(page).toHaveURL(/garage\/add/); await page.goto("/#/parts/find?q=horn"); await expect(page).toHaveURL(/#\/parts$/); await expect(page.getByText("Add your vehicle to see its parts")).toBeVisible(); await expect(search(page)).toHaveCount(0);
  const p = parts(); await at(page, "/me", { car: p.car }); sql(`update explorer.user_vehicle set catalog_variant_id = null where catalog_variant_id = ${lit(p.car)}`); await at(page, "/parts"); await page.reload(); await expect(page.getByText("Blue Roomy")).toBeVisible(); await expect(page.getByText("No parts listed for this car yet")).toBeVisible();
});
test("look: my car's parts when something couldn't load, then again (15)", async ({ page }) => {
  const p = parts(); const a = await shop(near, "Again Shop"); link(await a.item({ price: 900 }), p.pads); let bad = "my-vehicle"; await page.route(/\/(my-vehicle|parts\?|car-stock)/, (r) => (bad && r.request().url().includes(bad) ? r.fulfill({ status: 500, json: { error: "x" } }) : r.fallback()));
  await at(page, "/parts", { car: p.car }); await expect(page.getByText("Couldn't load your vehicle")).toBeVisible(); await expect(page.getByText("Add your vehicle")).toHaveCount(0); await look(page, "p3-car");
  bad = "/parts?"; await btn(page, "Try again").click().catch(() => undefined /* it may have tried again by itself */); await expect(page.getByText("Couldn't load parts")).toBeVisible();
  bad = "car-stock"; await btn(page, "Try again").first().click(); const part = page.locator("[data-live-row=part]").filter({ hasText: "Front pads" }); await page.reload(); await expect(part).toBeVisible(); await expect(page.getByText("Couldn't load shops")).toBeVisible(); await expect(page.getByText(/No shop has it|In 1 shop/)).toHaveCount(0); await expect(page.getByRole("switch")).toHaveCount(0); await look(page, "p3-stock");
  bad = ""; await btn(page, "Try again").click(); await expect(part).toContainText("In 1 shop · $900");
});
test("a part: copy its number, share it, and a long list of shops", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: async (d: unknown) => { (window as any).shared = d; } }); Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as any).copied = t; } } }); });
  const p = parts(); const a = await shop(near, "Many Shop"); for (let i = 0; i < 12; i++) link(await a.item({ name: `Pads ${i}`, price: 100 + i }), p.pads);
  await at(page, `/parts/${p.pads}`); await expect(page.locator("[data-live-row=stock]")).toHaveCount(10); await expect(page.getByRole("heading", { name: "In 1 shop" })).toBeVisible(); await expect(page.getByRole("tab")).toHaveCount(0); await btn(page, "Show more").click(); await expect(page.locator("[data-live-row=stock]")).toHaveCount(12); await expect(btn(page, "Show more")).toHaveCount(0);
  await btn(page, "Copy part number").click(); await expect(page.locator(".rp-toast")).toHaveText("Part number copied"); expect(await page.evaluate(() => (window as any).copied)).toBe(`04-${p.w}-1`); await btn(page, "Share").click(); if (PHONE) await shareShut(); else expect(await page.evaluate(() => (window as any).shared)).toEqual({ title: `Front pads ${p.w}`, url: expect.stringMatching(new RegExp(`/(#|open)/parts/${p.pads}$`)) });
  await btn(page, "Go back").click(); await expect(page.getByRole("heading", { name: "Find a part" })).toBeVisible(); // opened from a link
});

import { test as base, type Page } from "@playwright/test";
import { btn, call, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Person, type Store } from "./partnersCheckHelpers";
import { ean, fakeCamera, hold as show } from "./partnersCamera";

/** Offline sales: plan §16.20. "q4" is scenario 4 there. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const CODE = ean("490000000999");
const off = async (page: Page) => { await page.context().setOffline(true); await expect(page.getByText("You're offline. You can still sell.")).toBeVisible(); };
const on = (page: Page) => page.context().setOffline(false);
/** The device has its list. */
const kept = (page: Page) => expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("partners-kept:")).length), { timeout: 20_000 }).toBeGreaterThan(0);
const waiting = (page: Page) => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("partners-sales:")).flatMap(([, v]) => JSON.parse(v) as { key: string }[]).length);
const box = (page: Page) => page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first();
const row = (page: Page, text: string | RegExp) => page.locator("main li, main tbody tr").filter({ hasText: text });
const sales = (s: Store) => Number(sql(`select count(*) from partners.sale where business_id = ${lit(s.id)}`));
const late = (s: Store) => Number(sql(`select count(*) from partners.late_sale where business_id = ${lit(s.id)} and status = 'waiting'`));
const saved = (page: Page) => toast(page, /Saved on this (phone|device)/);
/** Opened on Home with its list kept. */
async function ready(page: Page, who: Person, path = "/") { await open(page, who, path); await expect(page.locator("main")).toBeVisible(); await kept(page); }
/** Finds a part in the box on Home or the top bar and sells one. */
async function sellHere(page: Page, words: string, name: string) { await box(page).fill(words); await btn(page, `Sell ${name}`).click(); await sBtn(page, "Save sale").click(); await saved(page); }
/** A sale made a while ago on another device, that arrives now. */
async function lateSale(s: Store, who: Person, lines: [string, number, number?][], ago = 600, shop = s.shop) { const r = await call(who, "POST", `/b/${s.id}/sales?ago=${ago}`, { shopId: shop, lines: lines.map(([itemId, qty, price]) => ({ itemId, qty, price: price ?? 1500 })), note: null }); expect(r.status).toBe(201); return r.body as { saleId: string | null; lateId?: string }; }
const openLate = async (page: Page, name: string) => { await (isPhone(page) ? row(page, name).getByRole("button") : row(page, name).getByRole("button").first()).click(); await expect(sheet(page).getByRole("heading", { name: "Needs attention" })).toBeVisible(); };
const record = async (page: Page, name: string) => { if (isPhone(page)) { await openLate(page, name); await sBtn(page, "Record sale").click(); } else await btn(page, `Record sale: ${name}`).click(); await toast(page, "Sale recorded"); };

test("q1, q4: sell offline by typing, several parts, own price and a note, receipt; then it sends itself", async ({ page }) => {
  const s = await store("approved", "Half Way Tree Auto Supplies"); const oil = await s.item({ name: "Oil filter", brand: "Denso", partNumber: "150-2009" }); const plug = await s.item({ name: "Spark plug", price: 800, count: 9 });
  await ready(page, s.owner); await off(page); await expect(page.getByRole("heading", { name: "Keep selling" })).toBeVisible(); await expect(page.getByText(/^Parts list from /)).toBeVisible(); await look(page, "q-home");
  await box(page).fill("1502"); await expect(page.getByText("Denso · 150-2009 · 4 in stock")).toBeVisible(); await look(page, "q-search"); await btn(page, "Sell Oil filter").click(); await sheet(page).getByLabel("Price each").fill("1400.50");
  await sBtn(page, "Add another part").click(); await sheet(page).getByRole("searchbox").fill("spark"); await sBtn(page, "Add Spark plug").click(); await sBtn(page, "How many Spark plug: more").click(); await sheet(page).getByLabel("Note").fill("For Mr Brown"); await look(page, "q-sell"); await sBtn(page, "Save sale").click(); await saved(page);
  await btn(page, "Receipt").click(); const paper = page.locator("[data-receipt]").first(); await expect(paper).toContainText("Half Way Tree Auto Supplies"); await expect(paper).toContainText("150-2009 · 1 × J$1,400.50"); await expect(paper).toContainText("J$3,000.50"); await look(page, "q-receipt"); await sBtn(page, "Close").click();
  await sellHere(page, "oil", "Oil filter"); await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("2 to send"); await look(page, "q-home-waiting"); await box(page).fill("oil"); await expect(page.getByText("2 in stock")).toBeVisible(); await btn(page, "Clear search").click(); expect(s.count(oil)).toBe(4);
  await page.getByRole("link", { name: /Offline sales/ }).click(); await expect(row(page, "Oil filter and 1 more")).toContainText("3 in all"); await expect(page.getByText("These send by themselves when you're connected.")).toBeVisible(); await look(page, "q-to-send");
  await on(page); await toast(page, "2 sales sent"); await expect(page.getByText("Nothing is waiting")).toBeVisible(); await look(page, "q-empty"); expect([s.count(oil), s.count(plug), sales(s), await waiting(page)]).toEqual([2, 7, 2, 0]);
  expect(sql(`select string_agg(distinct note, ',') || '|' || bool_and(sent_at > created_at) || '|' || (select sum(unit_price_jmd * -qty_change) from partners.stock_move m where m.business_id = ${lit(s.id)} and kind = 'sold') from partners.sale where business_id = ${lit(s.id)}`)).toBe("For Mr Brown|true|4500.50");
  await page.goto("/moves"); await row(page, "Spark plug").filter({ hasText: "Sold" }).getByRole("button", { name: "Options for this move" }).click(); await page.getByRole("menuitem", { name: "See sale" }).click(); await expect(sheet(page)).toContainText(/Made offline\. Sent /); await expect(sheet(page)).toContainText("For Mr Brown"); await look(page, "q-sale");
});

test("q2: scan the code offline; one that isn't known", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Spark plug", barcode: CODE, count: 1 }); await fakeCamera(page); await ready(page, s.owner); const layer = page.locator("[data-camera]");
  await btn(page, "Scan with the camera").first().click(); await expect(layer.getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 }); await page.goBack(); await off(page);
  await btn(page, "Scan with the camera").first().click(); await expect(layer.getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 }); await show(page, ean("490250516312")); await expect(layer.getByText("No match")).toBeVisible(); await look(page, "q-scan-none"); await expect(layer.getByRole("button", { name: "Add item" })).toHaveCount(0); await show(page); await sBtn(page, "Scan again").click(); await page.waitForTimeout(400); await show(page, CODE);
  await expect(sheet(page).getByText("Spark plug")).toBeVisible(); await expect(layer).toHaveCount(0); await sBtn(page, "Save sale").click(); await saved(page);
  // From Sell itself; it shows 0 now, and it's still in their hand.
  await btn(page, "Sell").last().click(); await show(page); await sBtn(page, "Scan with the camera").click(); await expect(layer.getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 }); await show(page, CODE); await expect(layer.getByText("Spark plug added")).toBeVisible(); await sBtn(page, "Done").click(); await expect(sBtn(page, "Save sale")).toBeEnabled(); await sBtn(page, "Save sale").click(); await saved(page);
  await on(page); await toast(page, "1 sent, 1 needs attention"); expect([s.count(id), sales(s), late(s)]).toEqual([0, 1, 1]);
});

test("q5: a reload, another business and signing out all keep waiting sales", async ({ page }) => {
  only("phone", "desktop"); const s = await store("approved", "First Parts"); const id = await s.item({ name: "Oil filter" }); const two = await store("approved", "Second Parts"); await two.item({ name: "Belt" }); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(two.id)}, ${lit(s.owner.id)}, 'manager', ${lit(two.owner.id)})`);
  await page.route("**/sales?ago=*", (r) => r.abort()); await ready(page, s.owner); const first = await page.getByRole("button", { name: "Business: Second Parts" }).count(); if (first) { await btn(page, /^Business: /).click(); await sheet(page).getByText("First Parts").click(); await expect(btn(page, "Business: First Parts")).toBeVisible(); await page.waitForTimeout(2500); }
  await off(page); await sellHere(page, "oil", "Oil filter"); await on(page); await page.reload(); await expect(page.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send");
  await btn(page, /^Business: /).click(); await sheet(page).getByText("Second Parts").click(); await expect(btn(page, "Business: Second Parts")).toBeVisible(); await expect(page.getByRole("link", { name: /Offline sales/ })).toHaveCount(0); expect(await waiting(page)).toBe(1);
  await page.goto("/account"); await expect(page.getByText("1 sale is still on this device. If you sign out, it's sent when you sign in here again.")).toBeVisible(); await look(page, "q-sign-out"); await btn(page, "Sign out").first().click(); await expect(page).toHaveURL(/sign-in/); expect(await waiting(page)).toBe(1);
  // The parts and the kept name are gone at once.
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^partners-(kept|me):/.test(k)))).toEqual([]);
  await expect.poll(() => page.evaluate(() => new Promise<number>((done) => { const r = indexedDB.open("partners-kept"); r.onsuccess = () => { const c = r.result.transaction("lists").objectStore("lists").count(); c.onsuccess = () => { r.result.close(); done(c.result); }; }; }))).toBe(0);
  // Someone else signs in: it isn't sent as them.
  await page.unroute("**/sales?ago=*"); await open(page, two.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await page.waitForTimeout(3000); expect([sales(s), await waiting(page)]).toEqual([0, 1]);
  await page.goto("/account"); await btn(page, "Sign out").first().click(); await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").click(); await expect.poll(() => sales(s), { timeout: 20_000 }).toBe(1); await expect.poll(() => waiting(page)).toBe(0); expect([s.count(id), await waiting(page)]).toEqual([3, 0]);
});

test("q6: the connection is lost while saving: saved once", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await ready(page, s.owner); let n = 0;
  await page.route("**/sales", async (r) => { n++; await r.fetch(); await r.abort(); }); await btn(page, "Sell").first().click(); await sheet(page).getByRole("searchbox").fill("oil"); await sBtn(page, "Add Oil filter").click(); await sBtn(page, "Record sale").click(); await saved(page);
  await toast(page, "1 sale sent"); expect([n, s.count(id), sales(s), late(s), await waiting(page)]).toEqual([1, 3, 1, 0, 0]); expect(sql(`select sent_at is null from partners.sale where business_id = ${lit(s.id)}`)).toBe("t");
});
test("q6: connected but nothing answers: kept after 12 seconds", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Oil filter" }); await ready(page, s.owner); await page.route("**/sales", () => undefined);
  await btn(page, "Sell").first().click(); await sheet(page).getByRole("searchbox").fill("oil"); await sBtn(page, "Add Oil filter").click(); await sBtn(page, "Record sale").click(); await expect(page.locator("[data-toast]").filter({ hasText: "Saved on this phone" })).toBeVisible({ timeout: 16_000 }); await toast(page, "1 sale sent"); expect([s.count(id), sales(s)]).toEqual([3, 1]);
});

test("q8, q9, q16: two phones sell the last one; Record sale adds the missing one; undoing takes both back", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter", brand: "Denso", partNumber: "150-2009", count: 1 }); await ready(page, s.owner); await off(page); await sellHere(page, "oil", "Oil filter"); await s.sell([[id, 1]]); await on(page);
  await toast(page, "1 needs attention"); expect([s.count(id), sales(s), late(s)]).toEqual([0, 1, 1]); await btn(page, "Look").click(); await expect(page).toHaveURL(/\/offline-sales$/); await expect(page.getByRole("heading", { name: "Offline sales" })).toBeVisible(); await expect(row(page, "Oil filter")).toContainText("1 sold · 0 in stock"); await look(page, "q-attention");
  await openLate(page, "Oil filter"); await expect(sheet(page)).toContainText("Recording it adds the 1 missing part to the count first."); await expect(sheet(page)).toContainText("Sold by Olive Owner · Today"); await look(page, "q-attention-open"); await sBtn(page, "Close").click(); await page.goto("/"); const link = page.getByRole("link", { name: /Offline sales/ }); await expect(link).toContainText("1 needs attention"); await look(page, "q-home-late"); await link.click();
  await record(page, "Oil filter"); await expect(page.getByText("Nothing is waiting")).toBeVisible(); expect([s.count(id), sales(s), late(s)]).toEqual([0, 2, 0]);
  await page.goto(`/moves`); const fix = row(page, isPhone(page) ? /Oil filter · \+1/ : /^.*Correct.*\+1(?!\d)/s); await expect(fix).toHaveCount(1); await fix.getByRole("button", { name: "Options for this move" }).click(); await expect(page.getByRole("menuitem", { name: "Undo this move" })).toHaveCount(0); await look(page, "q-moves"); await page.getByRole("menuitem", { name: "See sale" }).click(); await expect(sheet(page)).toContainText("Made offline");
  await sBtn(page, "More actions").click(); await page.getByRole("menuitem", { name: "Undo sale" }).click(); await sheet(page).getByLabel("Why").fill("Wrong part"); await sBtn(page, "Undo sale").click(); await toast(page, "Sale undone"); expect(s.count(id)).toBe(0);
});

test("q10, q11, q12, q13: a delivery first; not a sale; held for a customer; archived", async ({ page }) => {
  const s = await store(); const kerry = await s.join("Kerry Staff", "staff"); const oil = await s.item({ name: "Oil filter", count: 0 }); const plug = await s.item({ name: "Spark plug", count: 0 }); const pads = await s.item({ name: "Front brake pads", count: 1 }); const old = await s.item({ name: "Old belt", count: 0 });
  await s.must("POST", "/holds", { itemId: pads, qty: 1, name: "Andre Brown", phone: null, hours: 5 }); await lateSale(s, kerry, [[oil, 1]]); await lateSale(s, kerry, [[plug, 2]]); await lateSale(s, kerry, [[pads, 1]]); await lateSale(s, kerry, [[old, 1]]); await s.must("POST", `/stock/${old}/archive`, {}); await s.must("POST", "/moves", { kind: "received", itemId: oil, qty: 5 });
  await open(page, s.owner, "/offline-sales"); await expect(row(page, "Oil filter")).toContainText("Fits now"); await expect(row(page, "Front brake pads")).toContainText("Held for a customer"); await expect(row(page, "Old belt")).toContainText("Archived"); await look(page, "q-four");
  await openLate(page, "Oil filter"); await expect(sheet(page)).toContainText("There's enough in stock now."); await sBtn(page, "Record sale").click(); await toast(page, "Sale recorded"); expect(s.count(oil)).toBe(4);
  await openLate(page, "Front brake pads"); await expect(sheet(page)).toContainText("The hold will show as missing."); await expect(sheet(page)).not.toContainText("Andre"); await look(page, "q-held"); await sBtn(page, "Record sale").click(); await toast(page, "Sale recorded"); expect(s.count(pads)).toBe(0);
  if (isPhone(page)) { await openLate(page, "Spark plug"); await sBtn(page, "Not a sale").click(); } else await btn(page, "Not a sale: Spark plug").click(); await sheet(page).getByRole("button", { name: "Not a sale" }).click(); await expect(sheet(page).getByText("Say why.")).toBeVisible(); await look(page, "q-not-a-sale"); await sheet(page).getByLabel("Why").fill("Typed twice"); await sheet(page).getByRole("button", { name: "Not a sale" }).click(); await toast(page, "Taken off the list"); await expect(row(page, "Spark plug")).toHaveCount(0); expect(s.count(plug)).toBe(0);
  await record(page, "Old belt"); await expect(page.getByText("Nothing is waiting")).toBeVisible(); expect([s.count(old), sales(s), late(s)]).toEqual([0, 3, 0]); await page.goto("/holds"); await expect(page.locator("main")).toContainText(/missing/i);
});

test("q14, q22: a shop with one can't close; for a closed shop only Not a sale; sorted out by someone else", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const far = await s.addShop("Second shop"); const id = await s.item({ name: "Far belt", shopId: far, count: 0 }); await lateSale(s, s.owner, [[id, 1]], 600, far);
  const no = await call(s.owner, "POST", `/b/${s.id}/shops/${far}/close`, {}); expect([no.status, no.body.code]).toEqual([409, "late_sales"]); await open(page, s.owner, `/shops/${far}`); await menu(page, "Close shop"); await sBtn(page, "Close shop").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await look(page, "q-shop-no");
  sql(`update partners.location set status = 'closed' where id = ${lit(far)}`); await page.goto("/offline-sales"); await expect(row(page, "Far belt")).toContainText("Shop closed"); await openLate(page, "Far belt"); await expect(sBtn(page, "Record sale")).toHaveCount(0); await expect(sBtn(page, "Not a sale")).toBeEnabled(); await expect(sheet(page)).toContainText("This shop is closed"); await look(page, "q-closed-shop"); await sBtn(page, "Close").click();
  const oil = await s.item({ name: "Oil filter", count: 0 }); const w = await lateSale(s, s.owner, [[oil, 1]]); await page.reload(); await openLate(page, "Oil filter"); await call(s.owner, "POST", `/b/${s.id}/late-sales/${w.lateId}/record`, {}); await sBtn(page, "Record sale").click(); await expect(sheet(page).getByText(/already sorted this out/)).toBeVisible(); await look(page, "q-sorted"); expect([s.count(oil), sales(s)]).toEqual([0, 1]);
});

test("q15: counted by hand after the sale: the count stays right", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const id = await s.item({ name: "Oil filter" }); await ready(page, s.owner); await off(page); await sellHere(page, "oil", "Oil filter"); await page.waitForTimeout(1500); await s.must("POST", "/moves", { kind: "correction", itemId: id, qty: 3, expected: 4, reason: "Counted the shelf" }); await on(page); await toast(page, "1 sale sent"); expect([s.count(id), sales(s)]).toEqual([3, 1]);
});

test("q17: moves and the receipt show the day it was made", async ({ page }) => {
  only("desktop"); const s = await store(); const id = await s.item({ name: "Oil filter" }); const a = await lateSale(s, s.owner, [[id, 1]], 3 * 86400); expect(a.saleId).toBeTruthy(); const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(Date.now() - 3 * 86400000)); const day = `${parts.find((p) => p.type === "day")!.value} ${parts.find((p) => p.type === "month")!.value.slice(0, 3)}`;
  await open(page, s.owner, "/moves?range=all"); const sold = row(page, "Oil filter").filter({ hasText: "Sold" }); await expect(sold).toContainText(day); await sold.getByRole("button", { name: "Options for this move" }).click(); await page.getByRole("menuitem", { name: "See sale" }).click(); await expect(sheet(page)).toContainText(day); await sBtn(page, "Receipt").click(); await expect(page.locator("[data-receipt]").first()).toContainText(day);
});

test("q18: staff see the list without the buttons; another business gets nothing", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const kerry = await s.join("Kerry Staff", "staff"); const id = await s.item({ name: "Oil filter", count: 0 }); await lateSale(s, kerry, [[id, 1]]); await ready(page, kerry, "/offline-sales"); await expect(row(page, "Oil filter")).toContainText("Kerry Staff"); await expect(btn(page, /^(Record sale|Not a sale)/)).toHaveCount(0); await openLate(page, "Oil filter"); await expect(sheet(page)).toContainText("An owner or manager can record it."); await expect(sBtn(page, /Record|Not a/)).toHaveCount(0); await look(page, "q-staff");
  const other = await store(); expect((await call(other.owner, "GET", `/b/${s.id}/late-sales`)).status).toBe(404);
});

test("q19: suspended or removed meanwhile: the sale stays on the device", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const kerry = await s.join("Kerry Staff", "staff"); const id = await s.item({ name: "Oil filter" }); await ready(page, kerry); await off(page); await sellHere(page, "oil", "Oil filter"); sql(`update partners.business set status = 'suspended', status_reason = 'Checking stock' where id = ${lit(s.id)}`); await on(page);
  await expect(page.getByText(/Paused by Roam/)).toBeVisible({ timeout: 20_000 }); expect([await waiting(page), sales(s)]).toEqual([1, 0]); await expect(btn(page, "Sell").first()).toBeDisabled(); await page.goto("/offline-sales"); await expect(row(page, "Oil filter")).toBeVisible(); await look(page, "q-paused");
  sql(`update partners.business set status = 'approved', status_reason = null where id = ${lit(s.id)}`); await page.reload(); await toast(page, "1 sale sent"); expect([s.count(id), await waiting(page)]).toEqual([3, 0]);
  await page.goto("/"); await kept(page); await off(page); await sellHere(page, "oil", "Oil filter"); sql(`update partners.member set status = 'removed', removed_at = now() where business_id = ${lit(s.id)} and user_id = ${lit(kerry.id)}`); await on(page); await expect(page).toHaveURL(/\/join/, { timeout: 20_000 }); expect([await waiting(page), sales(s)]).toEqual([1, 1]); expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^partners-(kept|me):/.test(k)))).toEqual([]);
});

test("q20: no list kept, a full device, a sale the server refuses", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const id = await s.item({ name: "Oil filter" }); await page.route("**/kept-parts*", (r) => r.abort()); await open(page, s.owner); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await page.context().setOffline(true); await expect(page.getByText("You're offline. Connect to sell.")).toBeVisible(); await expect(btn(page, "Sell").first()).toBeDisabled(); await look(page, "q-no-list"); await on(page);
  await page.unroute("**/kept-parts*"); await page.reload(); await kept(page); await off(page); await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("partners-sales:")) throw new DOMException("full", "QuotaExceededError"); set.call(this, k, v); }; });
  await box(page).fill("oil"); await btn(page, "Sell Oil filter").click(); await sBtn(page, "Save sale").click(); await expect(sheet(page).getByText("This device is full. The sale wasn't saved.")).toBeVisible(); await expect(sheet(page).getByText("Oil filter")).toBeVisible(); await look(page, "q-full"); expect(await waiting(page)).toBe(0);
  await on(page); await page.reload(); await expect(sheet(page).getByText("Oil filter")).toBeVisible(); await kept(page); await sBtn(page, "Close").click(); await off(page); await btn(page, "Sell").first().click(); await sBtn(page, "Save sale").click(); await saved(page); const keys: string[] = []; await page.route("**/sales?ago=*", (r) => { keys.push(r.request().headers()["idempotency-key"]); return keys.length === 1 ? r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ code: "bad", message: "That price is too high." }) }) : keys.length === 2 ? r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ code: "request_changed", message: "Your last try did save. Check it before you save again." }) }) : r.continue(); }); await on(page);
  await page.goto("/offline-sales"); await expect(page.getByText("That price is too high.")).toBeVisible(); await look(page, "q-refused"); await btn(page, "Try again").click(); await expect(page.getByText(/last try did save/)).toBeVisible(); await btn(page, "Try again").click(); await toast(page, "1 sale sent"); expect([s.count(id), sales(s)]).toEqual([3, 1]); expect([keys[1] === keys[0], keys[2] === keys[1]]).toEqual([true, false]);
});

test("q21: what's kept has no cost, supplier or customer, and only changes are asked for", async ({ page }) => {
  only("desktop"); const s = await store(); const id = await s.item({ name: "Oil filter", cost: 731.9 }); const sup = await s.must("POST", "/suppliers", { name: "Secret Supplier" }); await s.must("POST", "/moves", { kind: "received", itemId: id, qty: 1, cost: 731.9, supplierId: sup.id ?? sup.supplierId ?? null }); await s.must("POST", "/holds", { itemId: id, qty: 1, name: "Andre Brown", phone: null, hours: 5 });
  const asked: string[] = []; page.on("request", (r) => { if (r.url().includes("/kept-parts")) asked.push(r.url()); }); await ready(page, s.owner); const all = await page.evaluate(() => new Promise<string>((done) => { const r = indexedDB.open("partners-kept"); r.onsuccess = () => { const c = r.result.transaction("lists").objectStore("lists").getAll(); c.onsuccess = () => { r.result.close(); done(JSON.stringify(c.result)); }; }; }));
  expect(all).toContain("Oil filter"); expect(all).toContain('"held":1'); expect(all).not.toMatch(/731|Secret|Andre|cost|supplier/i); expect(asked).toHaveLength(1); expect(asked[0]).not.toContain("since"); await s.must("PATCH", `/stock/${id}`, { price: 1999 }); await page.reload(); await expect.poll(() => asked.length).toBe(2); expect(asked[1]).toContain("since="); await page.waitForTimeout(800); await off(page); await box(page).fill("oil"); await btn(page, "Sell Oil filter").click(); await expect(sheet(page).getByLabel("Price each")).toHaveValue("1999");
});

test("q23: long words, two shops, light, couldn't load; a customer's part needs a connection", async ({ page }) => {
  const s = await store("approved", "The Longest Auto Parts And Accessories Business Name In Kingston"); const far = await s.addShop("Montego Bay Fairview Shopping Centre"); const long = `${"Suspensioncontrolarmbushing".repeat(3)} left front lower`; const id = await s.item({ name: long, count: 0 }); const b = await s.item({ name: "Belt", shopId: far, count: 0 }); await lateSale(s, s.owner, [[id, 12, 1234567.5], [b === id ? id : id, 1]].slice(0, 1) as [string, number, number][]); await lateSale(s, s.owner, [[b, 1]], 3 * 86400, far);
  await ready(page, s.owner, "/offline-sales"); await expect(row(page, "left front lower")).toBeVisible(); await look(page, "q-long"); await openLate(page, "left front lower"); await look(page, "q-long-open"); await sBtn(page, "Close").click(); await page.goto("/account"); await page.getByRole("switch", { name: "Dark mode" }).click(); await page.goto("/offline-sales"); await expect(row(page, "Belt")).toBeVisible(); await look(page, "q-light");
  await page.route("**/late-sales", (r) => r.abort()); await page.reload(); await expect(btn(page, "Try again")).toBeVisible({ timeout: 20_000 }); await look(page, "q-failed"); await page.unroute("**/late-sales"); await btn(page, "Try again").click(); await expect(row(page, "Belt")).toBeVisible();
  const pads = await s.item({ name: "Front brake pads", count: 3 }); const h = (await s.must("POST", "/holds", { itemId: pads, qty: 1, name: "Andre Brown", phone: null, hours: 5 })).holdId; expect(h).toBeTruthy(); await page.goto("/holds"); await expect(row(page, "Andre Brown")).toBeVisible(); await kept(page); await page.waitForTimeout(1200); await (isPhone(page) ? (async () => { await row(page, "Andre Brown").getByRole("button").first().click(); await sBtn(page, "Sell").click(); })() : btn(page, /^Sell Front brake pads to/).click()); await expect(sheet(page).getByLabel("Take from")).toHaveValue(h); await page.context().setOffline(true); await expect(sheet(page).getByText("Held for a customer. Connect to sell it.")).toBeVisible(); await expect(sBtn(page, "Save sale")).toBeDisabled(); await look(page, "q-hold-off"); await sheet(page).getByLabel("Take from").selectOption(""); await expect(sBtn(page, "Save sale")).toBeEnabled();
});

base.describe("the app itself is kept", () => {
  test.use({ serviceWorkers: "allow" });
  const appKept = (page: Page) => expect.poll(() => page.evaluate(async () => !!navigator.serviceWorker.controller && (await caches.keys()).length > 0 && !!(await caches.match("/"))), { timeout: 30_000 }).toBe(true);
  test("q3: opened with no connection, sold, closed and opened again: still there", async ({ page, context }) => {
    const s = await store(); const id = await s.item({ name: "Oil filter" }); await ready(page, s.owner); await appKept(page); await context.setOffline(true); await page.reload(); await expect(page.getByRole("heading", { name: "Keep selling" })).toBeVisible();
    // Letters and icons are kept as well.
    await page.evaluate(() => document.fonts.ready); expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll<HTMLElement>(".icon")].map((e) => e.getBoundingClientRect().width)))).toBeLessThan(70); await look(page, "q-reopened");
    await sellHere(page, "oil", "Oil filter"); await page.close(); const again = await context.newPage(); await again.goto("/"); await expect(again.getByRole("link", { name: /Offline sales/ })).toContainText("1 to send"); await sellHere(again, "oil", "Oil filter"); await again.goto("/stock"); await expect(again.getByText("You're offline. You can still sell.")).toBeVisible();
    await context.setOffline(false); await toast(again, "2 sales sent"); expect([s.count(id), sales(s)]).toEqual([2, 2]);
  });
  test("q3: the sign-in has run out: still open offline, and it renews by itself", async ({ page, context }) => {
    only("phone"); const s = await store(); const id = await s.item({ name: "Oil filter" }); await ready(page, s.owner); await appKept(page); await context.setOffline(true); await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/-auth-partners$/.test(k)) { const v = JSON.parse(localStorage.getItem(k)!); v.expires_at = Math.floor(Date.now() / 1000) - 3600; localStorage.setItem(k, JSON.stringify(v)); } });
    await page.reload(); await expect(page.getByRole("heading", { name: "Keep selling" })).toBeVisible({ timeout: 15_000 }); await sellHere(page, "oil", "Oil filter"); await context.setOffline(false); await expect.poll(() => s.count(id), { timeout: 40_000 }).toBe(3); await expect(page).not.toHaveURL(/sign-in/);
  });
  test("q20: a list 8 days old: connect first", async ({ page, context }) => {
    only("phone", "desktop"); const s = await store(); await s.item({ name: "Oil filter" }); await ready(page, s.owner); await appKept(page); await page.waitForTimeout(800); await context.setOffline(true); await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("partners-kept:")) { const v = JSON.parse(localStorage.getItem(k)!); v.got -= 8 * 86400000; localStorage.setItem(k, JSON.stringify(v)); } }); await page.reload(); await expect(page.getByText("You're offline. Connect to sell.")).toBeVisible(); if (isPhone(page)) await expect(btn(page, "Sell").first()).toBeDisabled(); else await expect(btn(page, "Sell")).toHaveCount(0); await look(page, "q-old-list");
  });
  test("q24: a new version isn't held back by the kept one", async ({ page, context }) => {
    only("desktop"); const s = await store(); await s.item({ name: "Oil filter" }); await ready(page, s.owner); await appKept(page);
    await page.evaluate(async () => { const [name] = await caches.keys(); const c = await caches.open(name); const old = await (await c.match("/"))!.text(); await c.put("/", new Response(old.replace("<title>", '<meta name="kept" content="1"><title>'), { headers: { "content-type": "text/html" } })); });
    await page.reload(); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await expect(page.locator('meta[name="kept"]')).toHaveCount(0); await context.setOffline(true); await page.reload(); await expect(page.locator('meta[name="kept"]')).toHaveCount(1); await context.setOffline(false);
    // Nothing from the server, and no photo, is ever in it.
    expect(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))).flat().filter((u) => /functions|rest\/|auth\/|roam-public/.test(u)))).toEqual([]);
  });
});

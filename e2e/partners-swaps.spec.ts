import { randomUUID } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import { btn, call, expect, lit, look, menu, open, roamPerson, sBtn, secondStep, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** Swaps and the 12-month cleanup: docs/plans/plug-partners-auto-parts.md §16.26. "w3" is scenario 3 there. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
type Part = { id: string; maker: string; number: string };
/** A group of confirmed parts in Roam's list; the first `checked` of them were checked by a person. */
function group(checked: number, n = 3): { id: string; parts: Part[]; add: () => Part; check: (k: number) => void } {
  const t = randomUUID().slice(0, 6).toUpperCase(), id = randomUUID(); const parts: Part[] = [];
  sql(`insert into public.part_interchange_group (id, code, fit_scope) values (${lit(id)}, ${lit(`SWP-${t}`)}, 'body')`);
  const add = () => { const p = { id: randomUUID(), maker: ["Brembo", "NiBK", "Toyota", "Bosch"][parts.length % 4] + t, number: `S${parts.length + 1}-${t}` }; sql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select ${lit(p.id)}, category_id, 'Front brake pads', ${lit(p.number)}, ${lit(p.maker)}, 'https://example.test/x', 'confirmed', ${lit(id)} from public.part_master limit 1`); parts.push(p); return p; };
  const check = (k: number) => { sql(`select public.set_part_swap_check(${lit(randomUUID())}, ${lit(id)}, array[${parts.slice(0, k).map((p) => lit(p.id)).join()}]::uuid[], 'Same drawing', public.swap_group_version(${lit(id)}))`); };
  for (let i = 0; i < n; i++) add(); if (checked) check(checked); return { id, parts, add, check };
}
const stock = (s: Store, p: Part, o: Record<string, unknown> = {}) => s.item({ name: "Front brake pads", brand: p.maker, partNumber: p.number, partMasterId: p.id, price: 3200, count: 3, ...o });
const box = (page: Page) => page.getByTestId("swaps");
const row = (page: Page, text: string) => box(page).locator("li").filter({ hasText: text });
/** Types in the box that sells: on Home on a phone, in the top bar elsewhere. */
const find = async (page: Page, q: string) => { await page.goto("/"); await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).first().fill(q); };

test("w1: out, with a checked swap in this shop: on its page, tap, sell it", async ({ page }) => {
  const g = group(2); const s = await store(); const out = await stock(s, g.parts[0], { count: 0 }), there = await stock(s, g.parts[1], { shelfSpot: "Shelf B4", lowStockAt: 3 }); await stock(s, g.parts[2]);
  await open(page, s.owner, `/stock/${out}`); await expect(box(page)).toContainText("This one fits too"); await expect(box(page).locator("li")).toHaveCount(1); await expect(row(page, g.parts[1].number)).toContainText("J$3,200"); await expect(row(page, g.parts[1].number)).toContainText("Shelf B4");
  const above = await page.evaluate(() => { const y = (t: string) => [...document.querySelectorAll("main h2")].find((h) => h.textContent === t)!.getBoundingClientRect().top; return y("This one fits too") < y("Fits these cars"); }); expect(above).toBe(true); await look(page, "swaps-part");
  await row(page, g.parts[1].number).getByRole("link").click(); await expect(page).toHaveURL(new RegExp(there)); await btn(page, "Sell").click(); await sBtn(page, "Record sale").click(); await toast(page, /Sold 1/); expect(s.count(there)).toBe(2); expect(s.count(out)).toBe(0);
  await expect(box(page)).toContainText(g.parts[0].number); await expect(box(page)).toContainText("Out"); await page.reload(); await expect(box(page)).toContainText("Out"); await look(page, "swaps-all-out");
});

test("w2: while selling: others fit, Add, the sale records the part that was added", async ({ page }) => {
  const g = group(3); const s = await store(); const out = await stock(s, g.parts[0], { count: 0 }), b = await stock(s, g.parts[1]); await stock(s, g.parts[2], { count: 1 }); const oil = await s.item({ name: "Engine oil", count: 5 });
  await open(page, s.owner); await find(page, g.parts[0].number); await expect(btn(page, "2 others fit")).toBeVisible(); await look(page, "swaps-search"); await btn(page, "2 others fit").click(); await expect(sheet(page)).toContainText(`In place of Front brake pads · ${g.parts[0].maker}`); await expect(sheet(page).locator("li")).toHaveCount(2); await look(page, "swaps-sheet");
  await sBtn(page, `Add ${g.parts[1].maker} · ${g.parts[1].number}`).click(); await expect(sheet(page)).toContainText("Record sale"); await sBtn(page, "Record sale").click(); await toast(page, /Sold 1/); expect([s.count(out), s.count(b)]).toEqual([0, 2]);
  // From inside a sale that already has a part: it's kept.
  await page.goto(`/stock/${oil}`); await btn(page, "Sell").click(); await sBtn(page, "Add another part").click(); await sheet(page).getByRole("searchbox").fill(g.parts[0].number); await expect(sBtn(page, "2 others fit")).toBeVisible(); await look(page, "swaps-in-sale");
  await sBtn(page, "2 others fit").click(); await sBtn(page, "Back to the sale").click(); await expect(sheet(page)).toContainText("Engine oil"); await sBtn(page, "Add another part").click(); await sheet(page).getByRole("searchbox").fill(g.parts[0].number); await sBtn(page, "2 others fit").click(); await sBtn(page, `Add ${g.parts[2].maker} · ${g.parts[2].number}`).click();
  await expect(sheet(page)).toContainText("Engine oil"); await sBtn(page, "Record sale").click(); await toast(page, /Sold 2 parts/); expect([s.count(oil), s.count(b)]).toEqual([4, 2]);
});

test("w2: a sale in the shop that isn't in the top bar comes back after looking at what fits", async ({ page }) => {
  only("phone", "desktop"); const g = group(2); const s = await store(); const far = await s.addShop("Montego Bay shop"); const oil = await s.item({ name: "Engine oil", count: 5, shopId: far }); await stock(s, g.parts[0], { count: 0, shopId: far }); await stock(s, g.parts[1], { shopId: far });
  await open(page, s.owner, `/stock/${oil}`); await btn(page, "Sell").click(); await expect(sheet(page)).toContainText("Montego Bay shop"); await sBtn(page, "Add another part").click(); await sheet(page).getByRole("searchbox").fill(g.parts[0].number); await sBtn(page, "1 other fits").click(); await sBtn(page, "Back to the sale").click();
  await expect(sheet(page)).toContainText("Montego Bay shop"); await expect(sheet(page)).toContainText("Engine oil"); await sBtn(page, "Record sale").click(); await toast(page, /Sold 1/); expect(s.count(oil)).toBe(4);
});

test("w3: only in another shop: named, can't be added here", async ({ page }) => {
  const g = group(2); const s = await store(); const far = await s.addShop("Montego Bay shop"); const out = await stock(s, g.parts[0], { count: 0 }), b = await stock(s, g.parts[1], { shopId: far, count: 8 });
  await open(page, s.owner, `/stock/${out}`); await expect(row(page, g.parts[1].number)).toContainText("Montego Bay shop"); await look(page, "swaps-other-shop"); await find(page, g.parts[0].number); await btn(page, "1 other fits").click(); await expect(sheet(page)).toContainText("Montego Bay shop"); await expect(sheet(page).getByRole("button", { name: /^Add/ })).toHaveCount(0); await look(page, "swaps-sheet-other-shop"); await sBtn(page, "Close").last().click(); await expect(sheet(page)).toHaveCount(0); expect(s.count(b)).toBe(8);
});

test("w4, w5, w6: the same part used; not checked shows nothing; one that joins later isn't in", async ({ page }) => {
  only("phone", "desktop"); const g = group(0, 2); const s = await store(); const out = await stock(s, g.parts[0], { count: 0 }), b = await stock(s, g.parts[1]);
  await open(page, s.owner, `/stock/${out}`); await expect(page.locator("main")).toContainText("Fits these cars"); await page.waitForLoadState("networkidle"); await expect(box(page)).toHaveCount(0); await find(page, g.parts[0].number); await expect(page.getByText("0 in stock")).toBeVisible(); await expect(page.getByText(/others? fit/)).toHaveCount(0);
  await stock(s, g.parts[0], { condition: "used", count: 1, price: 2000 }); await page.goto(`/stock/${out}`); await expect(box(page).locator("li")).toHaveCount(1); await expect(box(page)).toContainText("Used"); await look(page, "swaps-used");
  g.check(2); await page.reload(); await expect(box(page).locator("li")).toHaveCount(2); await stock(s, g.add(), { count: 9 }); await page.reload(); await expect(box(page).locator("li")).toHaveCount(2); await expect(box(page)).not.toContainText(g.parts[2].number);
  g.check(3); await page.reload(); await expect(box(page).locator("li")).toHaveCount(3); sql(`update public.part_master set catalog_decision = 'pending' where id = ${lit(g.parts[1].id)}`); await page.reload(); await expect(box(page).locator("li")).toHaveCount(2); await page.goto(`/stock/${b}`); await expect(page.locator("main")).toContainText("Not linked to cars yet"); await expect(box(page)).toHaveCount(0);
});

test("w8, w9: held, archived, another business; staff see no cost", async ({ page }) => {
  only("phone", "desktop"); const g = group(3); const s = await store(), other = await store(); const out = await stock(s, g.parts[0], { count: 0 }), b = await stock(s, g.parts[1], { cost: 1777 }), old = await stock(s, g.parts[2], { count: 0 }); await stock(other, g.parts[2], { count: 7 }); const clerk = await s.join("Sam Staff", "staff");
  await s.must("POST", "/holds", { itemId: b, qty: 3, customerName: "Devon Grant", customerPhone: "876-555-0111", until: new Date(Date.now() + 864e5).toISOString() }).catch(() => sql(`insert into partners.hold (business_id, location_id, stock_item_id, qty, price_jmd, customer_name, customer_phone, until, created_by) values (${lit(s.id)}, ${lit(s.shop)}, ${lit(b)}, 3, 3200, 'Devon Grant', '876-555-0111', now() + interval '1 day', ${lit(s.owner.id)})`));
  await s.must("POST", `/stock/${old}/archive`, {}); const answer = page.waitForResponse((r) => r.url().endsWith(`/stock/${out}/swaps`)); await open(page, clerk, `/stock/${out}`); const text = await (await answer).text(); expect(text).not.toMatch(/1777|"cost"|Devon/); await expect(box(page).locator("li")).toHaveCount(1); await expect(box(page)).toContainText("All held"); await look(page, "swaps-held");
  await find(page, g.parts[0].number); await expect(page.getByText("0 in stock")).toBeVisible(); await expect(page.getByText(/others? fit/)).toHaveCount(0); expect((await call(other.owner, "GET", `/b/${s.id}/stock/${out}/swaps`)).status).toBe(404);
});

test("w10, w11: couldn't load, offline, suspended, long words, the other colours", async ({ page }) => {
  const g = group(2); const s = await store(); const out = await stock(s, g.parts[0], { count: 0 }); const long = "Left front upper control arm with ball joint and bushings, heavy duty, for lifted suspensions"; await stock(s, g.parts[1], { name: long, brand: "AMakerWithAVeryLongNameThatHasNoSpacesInItAnywhere", shelfSpot: "Behind the blue rack, third bin, on left" });
  await open(page, s.owner, `/stock/${out}`); await expect(box(page)).toContainText(long); await look(page, "swaps-long"); await find(page, g.parts[0].number); await btn(page, "1 other fits").click(); await expect(sheet(page)).toContainText(long); await look(page, "swaps-sheet-long");
  await page.emulateMedia({ colorScheme: "light" }); await page.goto(`/stock/${out}`); await expect(box(page)).toBeVisible(); await look(page, "swaps-light"); await page.emulateMedia({ colorScheme: "dark" });
  await page.route("**/stock/*/swaps", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" })); await page.reload(); await expect(page.getByText("Couldn't load what fits too")).toBeVisible({ timeout: 20_000 }); await look(page, "swaps-failed"); await page.unroute("**/stock/*/swaps"); await btn(page, "Try again").click(); await expect(box(page)).toBeVisible();
  await page.context().setOffline(true); await expect(box(page)).toBeVisible(); await look(page, "swaps-offline"); await page.context().setOffline(false);
  sql(`update partners.business set status = 'suspended', status_reason = 'Checking' where id = ${lit(s.id)}`); await page.reload(); await expect(box(page)).toBeVisible(); await find(page, g.parts[0].number); await btn(page, "1 other fits").click(); await expect(sheet(page).getByRole("button", { name: /^Add/ })).toBeDisabled(); await look(page, "swaps-suspended");
});

test("w27: closing: the date, both downloads, then close", async ({ page }) => {
  const s = await store(); await s.addShop("Montego Bay shop"); const i = await s.item({ count: 4 }); await s.sell([[i, 1]]); await open(page, s.owner, "/business"); await menu(page, "Close business"); const next = new Date().getFullYear() + 1; await expect(sheet(page)).toContainText(new RegExp(`Everything is deleted on .*${next}`)); await look(page, "close-dates");
  const [a] = await Promise.all([page.waitForEvent("download"), sBtn(page, "Download stock").click()]); expect(a.suggestedFilename()).toMatch(/^stock-all-shops-/); await expect(sBtn(page, "Close business")).toBeVisible(); const [m] = await Promise.all([page.waitForEvent("download"), sBtn(page, "Download moves").click()]); expect(m.suggestedFilename()).toBe("moves-all-dates.xlsx");
  await sheet(page).getByLabel(/^Type/).fill(s.name); await sBtn(page, "Close business").click(); await expect(page.getByText("This business is closed")).toBeVisible(); expect(sql(`select status from partners.business where id = ${lit(s.id)}`)).toBe("closed");
});

test("w23, w28, w29: Roam's page: will be deleted, reopened, didn't finish, deleted; the owner after it", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); await s.item({ count: 4 }); const at = `/admin/businesses/${s.id}`; const set = (q: string) => sql(`update partners.business set ${q} where id = ${lit(s.id)}`);
  set("status = 'closed', closed_at = now() - interval '11 months 5 days'"); sql(`insert into partners.cleanup_notice (business_id, member_id, sent_at) select business_id, id, now() from partners.member where business_id = ${lit(s.id)}`);
  const p = await roamPerson("platform_owner"); await open(page, p, "/admin"); await expect(page.getByRole("heading", { name: "One more step" })).toBeVisible(); await secondStep(page); await expect(page.getByRole("heading", { name: "One more step" })).toHaveCount(0); await page.goto(at); await expect(page.getByText(/^Will be deleted \w{3} \d/)).toBeVisible(); await look(page, "admin-will-be-deleted");
  await page.goto(`/admin?status=closed&q=${encodeURIComponent(s.name)}`); await expect(page.getByText(/Will be deleted/)).toBeVisible(); await look(page, "admin-closed-list"); await page.goto(at); await btn(page, "Reopen").click(); await sheet(page).getByLabel("Reason").fill("They asked"); await sBtn(page, "Reopen business").click(); await toast(page, "Open again"); await expect(page.getByText(/Will be deleted/)).toHaveCount(0); expect(sql(`select count(*) from partners.cleanup_notice where business_id = ${lit(s.id)}`)).toBe("0");
  // Reopen pressed after it started, in a page that's still open.
  set("status = 'closed', closed_at = now() - interval '13 months'"); await page.reload(); await btn(page, "Reopen").click(); await sheet(page).getByLabel("Reason").fill("Late"); set("cleanup_started_at = now() - interval '8 days'"); await sBtn(page, "Reopen business").click(); await expect(sheet(page)).toContainText("This business was deleted."); await look(page, "admin-too-late");
  await page.goto(at); await expect(page.getByText("Deleting didn't finish")).toBeVisible(); await expect(sheet(page)).toHaveCount(0); await expect(btn(page, "Reopen")).toHaveCount(0); await look(page, "admin-stuck");
  sql(`select partners.clean_business(${lit(s.id)}, 5000)`); set("name = 'Deleted business', phone = null, email = null, created_by = null, closed_by = null, approved_by = null, cleaned_at = now()"); await page.reload(); await expect(page.getByText(/^Deleted \w{3} \d/)).toBeVisible(); await expect(btn(page, "View stock")).toHaveCount(0); await expect(page.locator("main")).not.toContainText("876-555"); await look(page, "admin-deleted");
  const me = await call(s.owner, "GET", "/me"); expect(me.status).toBe(200); expect(JSON.stringify(me.body)).not.toContain(s.id); await open(page, s.owner, "/"); await expect(page.locator("body")).not.toContainText(s.name); await expect(page.locator("body")).not.toContainText("Deleted business");
});

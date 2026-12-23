import { test as base, type Page } from "@playwright/test";
import { as, btn, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** Change prices: plan §16.12. "n4" is scenario 4 there. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const SIX = [["Front brake pads", "Toyota", 4500, 3000], ["Spark plug", "NGK", 850, 550], ["Car battery", "Yuasa", 17000, 13600], ["Engine oil", "Castrol", 6200, 4700], ["Wiper blade", "Bosch", 900, 980], ["Fuse 10A", "Bosch", 40, 25]] as const;
async function six(name?: string) {
  const s = await store("approved", name); const shaw = (await s.must("POST", "/suppliers", { name: "Shaw Imports" })).supplierId as string;
  const ids = await Promise.all(SIX.map(([n, brand, price, cost]) => s.item({ name: n, brand, price, cost, count: 5, supplierId: shaw }))); const belt = await s.item({ name: "Timing belt kit", brand: "Gates", price: 9800, cost: null });
  return { s, shaw, ids, belt, pads: ids[0], plug: ids[1], oil: ids[3], wiper: ids[4], fuse: ids[5] };
}
const price = (id: string) => sql(`select coalesce(price_jmd::text, '-') from partners.stock_item where id = ${lit(id)}`);
const row = (page: Page, name: string) => page.locator("main li, main tbody tr").filter({ hasText: name });
const tick = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(name) });
const picked = (page: Page) => page.getByTestId("picked"); const total = (page: Page) => page.getByTestId("price-total");
const by = (page: Page) => page.getByRole("textbox", { name: "By how much" }); const all = (page: Page) => btn(page, /^Pick all/);
const go = (page: Page) => btn(page, /^Change (\d[\d,]* )?prices?$/);
/** Straight to N2 with these parts, as if just picked. */
async function changing(page: Page, s: Store, ids: string[], who = s.owner) {
  await open(page, who, "/stock"); await expect(page.locator("main").getByText("Spark plug").first()).toBeVisible();
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [`partners-draft:${who.id}:${s.id}:prices`, JSON.stringify({ at: Date.now(), ids, picked: Date.now(), how: "raise", unit: "%", by: "", round: 10, typed: {} })]);
  await page.goto("/prices"); await expect(by(page)).toBeVisible();
}
/** A new price by hand, on either layout. */
async function type(page: Page, name: string, v: string) {
  if (isPhone(page)) { await row(page, name).getByRole("button").click(); await sheet(page).getByLabel("New price").fill(v); await sBtn(page, "Done").click(); await expect(sheet(page)).toHaveCount(0); }
  else { await page.getByRole("textbox", { name: `New price for ${name}` }).fill(v); await page.keyboard.press("Enter"); }
}
const shows = async (page: Page, name: string, v: string) => isPhone(page) ? expect(row(page, name)).toContainText(v) : expect(page.getByRole("textbox", { name: `New price for ${name}` })).toHaveValue(v.replace(/[J$]/g, ""));

test("n1, n14, n24: from Stock, one supplier up 8%: seen first, saved, labels, put back", async ({ page }) => {
  const { s, ids, belt } = await six(); await open(page, s.owner, "/stock"); await menu(page, "Change prices"); await expect(page).toHaveURL(/pick=prices/); await expect(page.getByRole("heading", { name: "Pick parts" })).toBeVisible(); await expect(go(page)).toBeDisabled(); await expect(all(page)).toHaveText(/Pick all 7/);
  if (isPhone(page)) { await btn(page, "Filters").click(); await sheet(page).getByLabel("Supplier").selectOption({ label: "Shaw Imports" }); await look(page, "stock-filter-supplier"); await sBtn(page, "Show parts").click(); } else { await btn(page, /^Supplier/).click(); await page.getByRole("menuitem", { name: "Shaw Imports" }).click(); }
  await expect(all(page)).toHaveText(/Pick all 6/); await expect(row(page, "Timing belt kit")).toHaveCount(0); await tick(page, "Spark plug").click(); await expect(picked(page)).toHaveText("1 picked"); await tick(page, "Spark plug").click(); await expect(picked(page)).toHaveText("0 picked");
  await all(page).click(); await expect(picked(page)).toHaveText("6 picked"); await expect(btn(page, "Unpick all")).toBeVisible(); await look(page, "prices-pick"); await go(page).click();
  await expect(total(page)).toHaveText("6 parts"); await expect(go(page)).toBeDisabled(); await look(page, "prices-start"); await by(page).fill("8"); await expect(total(page)).toHaveText("5 go up · 1 stays the same");
  for (const [n, v] of [["Front brake pads", "J$4,860"], ["Spark plug", "J$920"], ["Car battery", "J$18,360"], ["Engine oil", "J$6,700"], ["Wiper blade", "J$970"]]) await shows(page, n, v);
  await expect(row(page, "Fuse 10A")).toContainText("No change"); await expect(row(page, "Wiper blade")).toContainText("Below cost"); await expect(go(page)).toHaveText(/Change 5 prices/); await look(page, "prices-change");
  await page.evaluate(() => document.documentElement.classList.remove("dark")); await look(page, "prices-change-light"); await page.evaluate(() => document.documentElement.classList.add("dark"));
  await go(page).click(); await toast(page, "5 prices changed"); await expect(page).toHaveURL(/\/prices\/changes\/[0-9a-f-]{36}$/); await expect(page.getByRole("heading", { name: "Raised 8%" })).toBeVisible(); await expect(page.locator("main")).toContainText("to the nearest J$10"); await expect(row(page, "Fuse 10A")).toHaveCount(0);
  expect(ids.map(price)).toEqual(["4860.00", "920.00", "18360.00", "6700.00", "970.00", "40.00"]); expect(price(belt)).toBe("9800.00"); await page.locator("[data-toast]").waitFor({ state: "hidden" }); await look(page, "prices-saved"); const at = page.url();
  await btn(page, "Print labels").click(); await expect(page).toHaveURL(/\/labels$/); await toast(page, "5 parts added"); await expect(page.getByRole("textbox", { name: "Labels for Car battery" })).toHaveValue("1"); await expect(page.locator("main").getByText("Fuse 10A")).toHaveCount(0);
  await page.goto(at); await btn(page, "Undo").click(); await look(page, "prices-undo"); await sBtn(page, "Put back").click(); await toast(page, "5 prices put back"); await expect(btn(page, "Undo")).toHaveCount(0); await expect(page.locator("main")).toContainText(/Put back .* by Olive Owner/); await look(page, "prices-undone");
  expect(ids.map(price)).toEqual(["4500.00", "850.00", "17000.00", "6200.00", "900.00", "40.00"]);
});

test("n2, n4: search and chips keep what's picked; unpick all; ✕, Back and reload", async ({ page }) => {
  only("phone", "desktop"); const { s, belt } = await six(); await open(page, s.owner, "/stock"); await menu(page, "Change prices"); await tick(page, "Timing belt").click();
  const find = page.getByRole("searchbox", { name: "Search your stock" }); await find.fill("wiper"); await expect(all(page)).toHaveText(/Pick all 1/); await all(page).click(); await expect(picked(page)).toHaveText("2 picked"); await btn(page, "Unpick all").click(); await expect(picked(page)).toHaveText("1 picked"); await tick(page, "Wiper").click();
  await page.getByRole("searchbox", { name: "Search your stock" }).fill(""); await expect(tick(page, "Timing belt")).toBeChecked(); await expect(tick(page, "Wiper")).toBeChecked(); await expect(btn(page, "Archived")).toHaveCount(0);
  await btn(page, "Out").or(btn(page, "Out 0")).first().click(); await expect(page.getByText("No out parts")).toBeVisible(); await expect(all(page)).toHaveCount(0); await expect(picked(page)).toHaveText("2 picked"); await btn(page, "All").click();
  await page.reload(); await expect(picked(page)).toHaveText("2 picked"); await expect(tick(page, "Timing belt")).toBeChecked(); await go(page).click(); await by(page).fill("10"); await page.reload(); await expect(by(page)).toHaveValue("10"); await expect(total(page)).toHaveText("2 go up");
  await btn(page, isPhone(page) ? "Back to Pick parts" : "Pick parts").click(); await expect(picked(page)).toHaveText("2 picked"); await btn(page, "Close").click(); await expect(page).toHaveURL(/\/stock$/); await expect(page.getByRole("heading", { name: "Stock" })).toBeVisible(); await expect(page.getByRole("checkbox")).toHaveCount(0);
  await menu(page, "Change prices"); await expect(picked(page)).toHaveText("2 picked"); await page.goBack(); await expect(page).toHaveURL(/\/stock$/); await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.goto("/prices"); await menu(page, "Clear the list"); await expect(page.getByText("Pick the parts first")).toBeVisible(); await look(page, "prices-none"); await btn(page, "Pick parts").click(); await expect(picked(page)).toHaveText("0 picked"); expect(price(belt)).toBe("9800.00");
});

test("n3, n22: pick all with more than are loaded, 5,000 in one change, and over 5,000", async ({ page }) => {
  only("phone", "desktop"); test.setTimeout(120_000); const { s } = await six();
  const more = (from: number, to: number) => sql(`set session_replication_role = replica; insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, cost_jmd, sku, on_hand, created_by) select ${lit(s.id)}, ${lit(s.shop)}, 'Speed ' || lpad(g::text, 5, '0'), 'new', 100, 50, 'PS-' || g, 1, ${lit(s.owner.id)} from generate_series(${from}, ${to}) g`);
  more(1, 4993); await open(page, s.owner, "/stock?pick=prices"); await expect(all(page)).toHaveText(/Pick all 5,000/); await all(page).click(); await expect(picked(page)).toHaveText("5,000 picked"); await go(page).click(); await expect(total(page)).toHaveText("5,000 parts"); await by(page).fill("8");
  await expect(total(page)).toHaveText("4,999 go up · 1 stays the same"); await expect(page.locator("main ul > li, main tbody tr")).toHaveCount(100); await btn(page, "Show more").click(); await expect(page.locator("main ul > li, main tbody tr")).toHaveCount(200);
  const t = Date.now(); await by(page).fill("9"); await expect(total(page)).toContainText("go up"); expect(Date.now() - t).toBeLessThan(1500); const u = Date.now(); await go(page).click(); await expect(page.getByRole("heading", { name: "Raised 9%" })).toBeVisible({ timeout: 15_000 }); expect(Date.now() - u).toBeLessThan(6000);
  expect(sql(`select count(*) from partners.stock_item where business_id = ${lit(s.id)} and price_jmd = 110 and sku like 'PS-%'`)).toBe("4993"); more(5001, 5010); await page.goto("/stock?pick=prices"); await expect(all(page)).toHaveText(/Pick all 5,010/); await all(page).click(); await expect(page.getByText("5,000 at a time. Use a filter to pick fewer.")).toBeVisible(); await expect(picked(page)).toHaveText("0 picked"); await look(page, "prices-too-many");
});

test("n5, n6, n8: lower, J$, rounding, no change, too low, no price, below cost", async ({ page }) => {
  only("phone", "desktop"); const { s, ids, belt } = await six(); const none = await s.item({ name: "Priceless", price: null, cost: 5 }); await changing(page, s, [...ids, belt, none]);
  await btn(page, "Lower").click(); await by(page).fill("50"); await btn(page, "J$", ).click(); await expect(row(page, "Fuse 10A")).toContainText("Too low to cut"); await expect(row(page, "Priceless")).toContainText("No price"); await shows(page, "Spark plug", "J$800"); await expect(total(page)).toHaveText("6 go down · 2 stay the same");
  await btn(page, "J$100").click(); await shows(page, "Wiper blade", "J$900"); await expect(row(page, "Wiper blade")).toContainText("No change"); await btn(page, "J$1").click(); await btn(page, "%").click(); await by(page).fill("12.5"); await shows(page, "Spark plug", "J$744");
  await by(page).fill("99.5"); await expect(page.getByText("99% at most")).toBeVisible(); await expect(go(page)).toBeDisabled(); await look(page, "prices-problem"); await by(page).fill("0"); await expect(page.getByText("Enter more than 0")).toBeVisible(); await by(page).fill("-1x2.505"); await expect(by(page)).toHaveValue("12.50");
  await btn(page, "Raise").click(); await btn(page, "J$10").click(); await by(page).fill("8"); await btn(page, "Below cost 1").click(); await expect(page.locator("main ul > li, main tbody tr")).toHaveCount(1); await btn(page, "Not changing 2").click(); await expect(row(page, "Fuse 10A")).toBeVisible(); await expect(row(page, "Spark plug")).toHaveCount(0); await btn(page, "All 8").click();
  await go(page).click(); await toast(page, "6 prices changed"); expect(price(ids[4])).toBe("970.00"); expect(price(none)).toBe("-");
});

test("n7: a price by hand: it stays, resets, 0, decimals, off the list", async ({ page }) => {
  only("phone", "desktop"); const { s, ids, plug, oil, pads } = await six(); await changing(page, s, ids); await by(page).fill("8"); await type(page, "Spark plug", "913.255"); await by(page).fill("10"); await shows(page, "Spark plug", "J$913.25"); await shows(page, "Front brake pads", "J$4,950");
  await type(page, "Engine oil", "0"); await type(page, "Fuse 10A", "abc"); if (isPhone(page)) { await row(page, "Spark plug").getByRole("button").click(); await look(page, "prices-new"); await expect(sheet(page)).toContainText("J$550"); await sBtn(page, "Use J$940").click(); } else { await look(page, "prices-typed"); await btn(page, "Reset the price of Spark plug").click(); }
  await shows(page, "Spark plug", "J$940"); await expect(row(page, "Engine oil")).toContainText("Below cost"); if (isPhone(page)) { await row(page, "Wiper blade").getByRole("button").click(); await sBtn(page, "Take off the list").click(); } else await btn(page, "Take Wiper blade off the list").click(); await expect(row(page, "Wiper blade")).toHaveCount(0);
  await expect(total(page)).toHaveText("3 go up · 1 goes down · 1 stays the same"); await page.reload(); await expect(total(page)).toHaveText("3 go up · 1 goes down · 1 stays the same"); await go(page).click(); await toast(page, "4 prices changed"); expect([pads, plug, oil, ids[4]].map(price)).toEqual(["4950.00", "940.00", "0.00", "900.00"]);
  // Only typed ones: no percent at all.
  await changing(page, s, [plug]); await type(page, "Spark plug", "1000"); await expect(total(page)).toHaveText("1 goes up"); await go(page).click(); await expect(page.getByRole("heading", { name: "Typed by hand" })).toBeVisible(); expect(price(plug)).toBe("1000.00");
});

test("n9: someone changed a price, archived a part, meanwhile", async ({ page }) => {
  only("phone"); const { s, ids, plug, pads, fuse } = await six(); await changing(page, s, ids); await by(page).fill("8"); await expect(total(page)).toContainText("5 go up"); await s.must("PATCH", `/stock/${plug}`, { price: 1000 }); await s.must("POST", "/moves", { kind: "correction", itemId: fuse, qty: 0, expected: 5, reason: "Lost" }); await s.must("POST", `/stock/${fuse}/archive`, {}); await s.must("PATCH", `/stock/${pads}`, { price: 5000 });
  await go(page).click(); await expect(page.getByText("2 prices changed since you opened this. Check the list.")).toBeVisible(); expect(price(plug)).toBe("1000.00"); await expect(row(page, "Spark plug")).toContainText("Was J$850"); await expect(row(page, "Fuse 10A")).toHaveCount(0); await expect(row(page, "Spark plug")).toContainText("J$1,080"); await look(page, "prices-moved");
  await go(page).click(); await toast(page, "5 prices changed"); expect([plug, pads].map(price)).toEqual(["1080.00", "5400.00"]);
});

test("n10: a double tap, and an answer that got lost, change prices once", async ({ page }) => {
  only("phone"); const { s, ids, plug } = await six(); await changing(page, s, ids); await by(page).fill("8"); await expect(total(page)).toContainText("5 go up"); let n = 0; await page.route(/\/prices$/, async (r) => { if (r.request().method() === "POST" && !n++) { await r.fetch(); await r.abort(); } else await r.continue(); });
  await go(page).dblclick(); await expect(page.getByText("Roam didn't answer. Try again.")).toBeVisible(); expect(price(plug)).toBe("920.00"); await go(page).click(); await toast(page, "5 prices changed"); expect(price(plug)).toBe("920.00"); expect(sql(`select count(*) from partners.price_change where business_id = ${lit(s.id)}`)).toBe("1");
  // Lost again, and the app closed before trying again: it says so, and never raises twice.
  await changing(page, s, ids); await by(page).fill("10"); await expect(total(page)).toContainText("go up"); n = 0; await go(page).click(); await expect(page.getByText("Roam didn't answer. Try again.")).toBeVisible(); const now = price(plug); await page.reload(); await expect(total(page)).toContainText("go up"); await go(page).click(); await toast(page, "already saved"); await expect(page).toHaveURL(/\/prices\/changes$/); expect(price(plug)).toBe(now); await expect(row(page, "Raised 10%")).toHaveCount(1);
});

test("n11, n12, n13, n15: undo with some changed since, past changes, history, two shops", async ({ page }) => {
  only("phone", "desktop"); const { s, ids, plug, pads } = await six(); const two = await s.addShop("Spanish Town shop"); const far = await s.item({ name: "Far fan belt", brand: "Gates", price: 1000, cost: null, shopId: two });
  await open(page, s.owner, "/prices/changes"); await expect(page.getByText("No price changes yet")).toBeVisible(); await look(page, "prices-past-none"); await open(page, s.owner, `/stock/${plug}`); await menu(page, "Price history"); await expect(sheet(page)).toContainText("No price changes yet"); await sBtn(page, "Close").click();
  await changing(page, s, [...ids, far]); await expect(row(page, "Far fan belt")).toContainText("Spanish Town shop"); await by(page).fill("8"); await go(page).click(); await toast(page, "6 prices changed"); const at = page.url(); await btn(page, "Print labels").click(); await page.getByRole("menuitem", { name: "Spanish Town shop" }).click(); await toast(page, "1 part added"); await expect(page.getByRole("textbox", { name: "Labels for Far fan belt" })).toBeVisible();
  await s.must("PATCH", `/stock/${plug}`, { price: 999 }); await page.goto(at); await expect(row(page, "Spark plug")).toContainText("J$999 now"); await btn(page, "Undo").click(); await sBtn(page, "Put back").click(); await toast(page, "5 put back, 1 changed since"); expect([plug, pads, far].map(price)).toEqual(["999.00", "4500.00", "1000.00"]);
  await page.goto("/prices/changes"); await expect(row(page, "Raised 8%")).toContainText("6 parts"); await expect(row(page, "Raised 8%").getByText("Put back")).toBeVisible(); await look(page, "prices-past"); await page.getByRole("link", { name: /^\S*\s*Put back/ }).first().click(); await expect(page.getByRole("heading", { name: "Put back" })).toBeVisible(); await expect(btn(page, "Undo")).toHaveCount(0); await btn(page, "See the first change").click(); await expect(page.getByRole("heading", { name: "Raised 8%" })).toBeVisible();
  await page.goto(`/stock/${plug}`); await menu(page, "Price history"); await expect(sheet(page).locator("li")).toHaveCount(2); await expect(sheet(page).locator("li").first()).toContainText("J$920 → J$999"); await expect(sheet(page).locator("li").first()).toContainText("By hand"); await expect(sheet(page).locator("li").last()).toContainText("with 5 others"); await look(page, "prices-history");
});

test("n11: all changed since: nothing is put back", async ({ page }) => {
  only("desktop"); const { s, plug } = await six(); await changing(page, s, [plug]); await by(page).fill("8"); await go(page).click(); await toast(page, "1 price changed"); await s.must("PATCH", `/stock/${plug}`, { price: 5 }); await btn(page, "Undo").click(); await sBtn(page, "Put back").click(); await expect(sheet(page)).toContainText("All of these were changed since."); expect(price(plug)).toBe("5.00");
});

test("n3, n15: Pick all can't be counted: try again; a closed shop's parts aren't there", async ({ page }) => {
  only("phone", "desktop"); const { s } = await six(); const [two] = await Promise.all([s.addShop("Spanish Town shop"), s.addShop("Portmore shop")]); const far = await s.item({ name: "Far fan belt", price: 1000, shopId: two });
  await page.route("**/prices/parts", (r) => r.abort()); await open(page, s.owner, "/stock?pick=prices&shop=all"); await expect(page.getByText("Couldn't count these parts")).toBeVisible({ timeout: 20_000 }); await expect(row(page, "Far fan belt")).toBeVisible(); await look(page, "prices-no-count");
  await page.unroute("**/prices/parts"); await btn(page, "Try again").click(); await expect(all(page)).toHaveText(/Pick all 8/); await s.must("POST", "/moves", { kind: "correction", itemId: far, qty: 0, expected: Number(sql(`select on_hand from partners.stock_item where id = ${lit(far)}`)), reason: "Closing" }); await s.must("POST", `/shops/${two}/close`, {});
  await page.reload(); await expect(all(page)).toHaveText(/Pick all 7/); await expect(row(page, "Spark plug")).toBeVisible(); await expect(row(page, "Far fan belt")).toHaveCount(0);
});

test("n14: more labels than fit: the next ones come next time, with their prices", async ({ page }) => {
  only("desktop"); const { s } = await six();
  sql(`set session_replication_role = replica; insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, sku, on_hand, created_by) select ${lit(s.id)}, ${lit(s.shop)}, 'Lots ' || lpad(g::text, 4, '0'), 'new', 100, 'LT-' || g, 1, ${lit(s.owner.id)} from generate_series(1, 620) g`);
  await open(page, s.owner, "/stock?pick=prices&q=lots"); await all(page).click(); await go(page).click(); await by(page).fill("10"); await go(page).click(); await toast(page, "620 prices changed"); const at = page.url();
  await btn(page, "Print labels").click(); await toast(page, "500 added. 120 didn't fit"); await expect(page.getByRole("switch", { name: "Show the price" })).toBeChecked(); await expect(page.getByRole("table").getByText("Lots 0500")).toBeVisible();
  await menu(page, "Clear the list"); await page.goto(at); await btn(page, "Print labels").click(); await toast(page, "120 parts added"); await expect(page.getByRole("table").getByText("Lots 0501")).toBeVisible(); await expect(page.getByRole("table").getByText("Lots 0620")).toBeVisible(); await expect(page.getByRole("table").getByText("Lots 0500")).toHaveCount(0);
  await menu(page, "Clear the list"); await page.goto(at); await btn(page, "Print labels").click(); await toast(page, "500 added. 120 didn't fit"); await expect(page.getByRole("table").getByText("Lots 0001")).toBeVisible();
});

test("n10: a list from days ago goes, and its last save doesn't take the new list with it", async ({ page }) => {
  only("phone"); const { s, ids, plug, oil } = await six(); await changing(page, s, ids); await by(page).fill("8"); await expect(total(page)).toContainText("5 go up"); let n = 0; await page.route(/\/prices$/, async (r) => { if (r.request().method() === "POST" && !n++) { await r.fetch(); await r.abort(); } else await r.continue(); });
  await go(page).click(); await expect(page.getByText("Roam didn't answer. Try again.")).toBeVisible(); expect(price(plug)).toBe("920.00");
  await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)!); localStorage.setItem(k, JSON.stringify({ ...d, at: Date.now() - 2 * 86400_000 })); }, `partners-draft:${s.owner.id}:${s.id}:prices`);
  await page.goto("/stock?pick=prices"); await expect(picked(page)).toHaveText("0 picked"); await tick(page, "Engine oil").click(); await go(page).click(); await by(page).fill("10"); await go(page).click(); await toast(page, "1 price changed"); expect(price(oil)).toBe("7370.00");
});

test("n16, n17: staff, made staff while open, suspended", async ({ page }) => {
  only("phone"); const { s, ids, plug } = await six(); const [kay, max] = await Promise.all([s.join("Kay Staff", "staff"), s.join("Max Manager", "manager")]); await open(page, kay, "/stock?pick=prices"); await expect(page.getByRole("heading", { name: "Stock" })).toBeVisible(); await expect(page.getByRole("checkbox")).toHaveCount(0); await btn(page, "More actions").first().click(); await expect(page.getByRole("menuitem", { name: "Change prices" })).toHaveCount(0); await page.keyboard.press("Escape");
  for (const p of ["/prices", "/prices/changes"]) { await page.goto(p); await expect(page.getByText("This page is for owners and managers")).toBeVisible(); } await page.goto(`/stock/${plug}`); await btn(page, "More actions").first().click(); await expect(page.getByRole("menuitem", { name: "Price history" })).toHaveCount(0);
  const two = await as(page, max, "/stock"); await changing(two, s, ids, max); await by(two).fill("8"); await expect(total(two)).toContainText("go up"); sql(`update partners.member set role = 'staff' where business_id = ${lit(s.id)} and user_id = ${lit(max.id)}`); await go(two).click(); await expect(two.getByText("This page is for owners and managers")).toBeVisible(); expect(price(plug)).toBe("850.00"); await two.close();
  await changing(page, s, ids, s.owner); await by(page).fill("8"); await go(page).click(); await toast(page, "5 prices changed"); const at = page.url(); sql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${lit(s.id)}`); await page.goto(at); await expect(btn(page, "Undo")).toBeDisabled(); await page.goto("/stock"); await menu(page, "Price changes"); await expect(row(page, "Raised 8%")).toBeVisible(); await page.goto("/prices"); await expect(page.getByText("Pick the parts first")).toBeVisible();
});

test("n19: loading, couldn't load, offline", async ({ page, context }) => {
  only("phone", "desktop"); const { s, ids } = await six(); await changing(page, s, ids); await by(page).fill("8"); await expect(total(page)).toContainText("5 go up"); await context.setOffline(true); await expect(page.getByText(/You're offline/).first()).toBeVisible(); await expect(go(page)).toBeDisabled(); await expect(row(page, "Spark plug")).toBeVisible(); await look(page, "prices-offline"); await context.setOffline(false); await expect(go(page)).toBeEnabled();
  await page.route("**/prices/parts", (r) => r.abort()); await page.reload(); await expect(btn(page, "Try again")).toBeVisible({ timeout: 20_000 }); await page.unroute("**/prices/parts"); await btn(page, "Try again").click(); await expect(total(page)).toContainText("5 go up");
  await page.route("**/b/*/prices", (r) => r.abort()); await page.goto("/prices/changes"); await expect(page.getByText("Couldn't load past changes")).toBeVisible({ timeout: 20_000 }); await page.goto(`/prices/changes/${ids[0]}`); await expect(page.getByText("We couldn't find that price change.")).toBeVisible({ timeout: 20_000 });
});

test("n21: another business, and signing out, leave nothing over", async ({ page }) => {
  only("phone"); const { s, ids } = await six("Aaa parts"); await s.must("GET", ""); await changing(page, s, ids); await by(page).fill("8"); const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(":prices"))); expect((await kept()).length).toBe(1);
  await page.goto("/account"); await btn(page, "Sign out").first().click(); if (await sheet(page).isVisible().catch(() => false)) await sBtn(page, "Sign out").click(); await expect(page).toHaveURL(/sign-in/); expect(await kept()).toEqual([]);
});

test("n24: long names and big amounts", async ({ page }) => {
  const { s } = await six(); const long = await s.item({ name: "Front suspension lower control arm assembly with ball joint and bushings, left hand side", brand: "A Very Long Manufacturer Name Limited", price: 9876543.21, cost: 9999999.99 }); const w = await s.item({ name: "Supercalifragilisticexpialidocioussupercalifragilistic", price: 1234567 });
  await changing(page, s, [long, w]); await by(page).fill("0.75"); await btn(page, "J$1").click(); await shows(page, "Front suspension lower control arm assembly with ball joint and bushings, left hand side", "J$9,950,617"); await look(page, "prices-long"); await go(page).click(); await toast(page, "2 prices changed"); await look(page, "prices-saved-long"); await page.goto("/stock?pick=prices"); await tick(page, "Front suspension").click(); await look(page, "prices-pick-long");
});

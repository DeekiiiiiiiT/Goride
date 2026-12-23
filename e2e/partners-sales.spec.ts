import { readFileSync } from "node:fs";
import { test as base, type Download, type Page } from "@playwright/test";
import * as XLSX from "../apps/partners/node_modules/xlsx"; // the app's own copy
import { as, btn, call, expect, isPhone, lit, look, menu, open, sheet, sBtn, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** Sales report, Not selling and downloads: plan §16.6. "s4" is scenario 4 there. The figures themselves are proved in scripts/partners-api-checks.mjs. */
const day = (n = 0) => new Date(Date.now() - 5 * 3600000 - n * 86400000).toISOString().slice(0, 10); // Jamaica
const noon = (n: number) => `${day(n)}T17:00:00Z`;
const putOn = (where: string, at: string) => sql(`set session_replication_role = replica; update partners.stock_move set created_at = ${lit(at)} where ${where};`);
async function sellOn(s: Store, n: number, lines: [string, number, number][], shopId = s.shop) {
  const r = await s.must("POST", "/sales", { shopId, lines: lines.map(([itemId, qty, price]) => ({ itemId, qty, price })) }); putOn(`sale_id = ${lit(r.saleId)}`, noon(n)); return r.saleId as string;
}
const from = (a: number, b: number) => `/sales?from=${day(a)}&to=${day(b)}`;
const figure = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const has = (page: Page, name: string, text: string) => expect(figure(page, name)).toContainText(text);
const only = (...p: string[]) => test.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const table = async (d: Download) => { const b = XLSX.read(readFileSync(await d.path()), { cellNF: true }); return { name: d.suggestedFilename(), sheet: b.Sheets[b.SheetNames[0]], rows: XLSX.utils.sheet_to_json<string[]>(b.Sheets[b.SheetNames[0]], { header: 1, raw: true }) }; };
/** A store with sales on several days: the worked example of done test 1, on the days 9 and 8 days ago. */
async function busy() {
  const s = await store(); const pads = await s.item({ name: "Front brake pads", brand: "Toyota", price: 4500, cost: 3000, count: 40 }); const bulb = await s.item({ name: "Headlight bulb H4", brand: "Philips", price: 1250.5, count: 40 });
  const sale = await sellOn(s, 9, [[pads, 2, 4500], [bulb, 1, 1250.5]]); const line = sql(`select id from partners.stock_move where sale_id = ${lit(sale)} and stock_item_id = ${lit(pads)}`);
  const r = await s.must("POST", "/moves", { kind: "returned", itemId: pads, qty: 1, reason: "Wrong part", sellable: true, returnsMoveId: line }); putOn(`id = ${lit(r.moveId)}`, noon(8));
  return { s, pads, bulb, sale };
}

test("s1, s4, s7, s8, s35: open it, the worked example, the part with no cost", async ({ page }) => {
  const { s } = await busy();
  if (isPhone(page)) { await open(page, s.owner, "/more"); await expect(page.locator("main section.card button").nth(1)).toContainText("Sales"); await page.getByRole("button", { name: "Sales" }).click(); } else { await open(page, s.owner); await page.getByRole("link", { name: "Sales", exact: true }).click(); }
  await expect(page).toHaveURL(/\/sales$/); await expect(btn(page, /^Dates: This month · /)).toBeVisible(); await expect(btn(page, /^Shop:/)).toHaveCount(0); // s12: one shop
  await page.goto(from(9, 3));
  await has(page, "Sales", "J$5,750.50"); await has(page, "Profit on parts", "J$1,500"); await has(page, "Parts sold", "2"); await has(page, "Parts sold", "1 returned"); await has(page, "Sales made", "1");
  await expect(page.getByText(/[▲▼]/)).toHaveCount(0); // s9
  await expect(page.getByRole("button", { name: /: J\$10,250\.50$/ })).toHaveAttribute("aria-pressed", "true"); await expect(page.getByRole("button", { name: /: −J\$4,500$/ })).toHaveCount(1);
  await look(page, "sales-example");
  await btn(page, "About Profit on parts").click(); await expect(page.getByText("Rent, wages, faulty and lost stock aren't taken off.")).toBeVisible(); await page.keyboard.press("Escape");
  await btn(page, /Cost missing on 1 part/).click(); await expect(sheet(page)).toContainText("Costs you add count from the next sale."); await look(page, "sales-no-cost");
  await sheet(page).getByRole("link", { name: /Headlight bulb H4/ }).click(); await expect(page).toHaveURL(/\/edit$/); await page.goBack();
  await expect(page).toHaveURL(/\/sales\?from=/); await sBtn(page, "Close").click(); await has(page, "Sales", "J$5,750.50");
});

test("s2, s3, s30: every date choice, picked dates, and the address keeps them", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const a = await s.item({ name: "Oil", cost: 1, count: 90 });
  await sellOn(s, 0, [[a, 3, 100]]); await sellOn(s, 1, [[a, 2, 100]]); await sellOn(s, 35, [[a, 1, 100]]);
  await open(page, s.owner, "/sales");
  for (const [name, range] of [["Today", "today"], ["This week", "week"], ["Last month", "last-month"], ["Last 30 days", "30-days"]]) {
    await btn(page, /^Dates:/).click(); await page.getByRole("menuitem", { name, exact: true }).click(); await expect(page).toHaveURL(new RegExp(`range=${range}`)); await expect(btn(page, new RegExp(`^Dates: ${name} · `))).toBeFocused(); // the menu gives focus back just after it closes
    if (range === "today") { await has(page, "Sales", "J$300"); await has(page, "Sales", "50%"); await expect(page.getByRole("heading", { name: /^Each / })).toHaveCount(0); }
    if (range === "30-days") { await has(page, "Sales", "J$500"); await has(page, "Sales", "400%"); await expect(figure(page, "Sales").getByText("Up")).toHaveCount(1); }
  }
  await page.reload(); await has(page, "Sales", "J$500");
  await btn(page, /^Dates:/).click(); await page.getByRole("menuitem", { name: "Pick dates" }).click(); const f = sheet(page).getByLabel("From"), t = sheet(page).getByLabel("To");
  await look(page, "sales-dates");
  await f.fill(day(1)); await t.fill(day(3)); await expect(sheet(page)).toContainText("This is before the first day."); await expect(sBtn(page, "Show sales")).toBeDisabled();
  await f.fill(day(400)); await t.fill(day(0)); await expect(sheet(page)).toContainText("Pick 366 days or fewer."); await expect(sBtn(page, "Show sales")).toBeDisabled();
  await f.fill(day(1)); await t.fill(day(1)); await sBtn(page, "Show sales").click(); await expect(sheet(page)).toHaveCount(0); await has(page, "Sales", "J$200"); await expect(page).toHaveURL(new RegExp(`from=${day(1)}`));
  await page.getByRole("link", { name: /Oil/ }).first().click(); await expect(page).toHaveURL(/\/stock\//); await page.goBack(); await has(page, "Sales", "J$200");
  const two = await as(page, s.owner, `/sales?from=${day(35)}&to=${day(35)}`); await has(two, "Sales", "J$100"); await two.close();
  await page.goto("/sales?from=2026-02-31&to=2026-01-01"); await expect(btn(page, /^Dates: This month/)).toBeVisible();
});

test("s10: bars by day, week and month, picked by touch and by keyboard", async ({ page }) => {
  only("phone", "desktop"); const { s } = await busy(); await open(page, s.owner, from(29, 0));
  await expect(page.getByRole("heading", { name: "Each day" })).toBeVisible(); const bars = page.getByRole("group", { name: "Sales each day" }).getByRole("button"); await expect(bars).toHaveCount(30);
  const label = page.locator("main .rounded-full.border-primary.absolute"); await expect(label).toContainText("J$10,250.50");
  const box = (await bars.nth(21).boundingBox())!; if (isPhone(page)) await page.touchscreen.tap(box.x + box.width / 2, box.y + 40); else await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await expect(label).toContainText("−J$4,500"); await bars.nth(21).focus(); await page.keyboard.press("ArrowRight"); await expect(label).toContainText("· J$0"); await page.keyboard.press("Home"); await expect(bars.first()).toBeFocused();
  await expect(bars.first()).toHaveAttribute("aria-pressed", "true"); await look(page, "sales-bars-first");
  await page.goto(from(60, 0)); await expect(page.getByRole("heading", { name: "Each week" })).toBeVisible(); await look(page, "sales-weeks");
  await page.goto(from(300, 0)); await expect(page.getByRole("heading", { name: "Each month" })).toBeVisible(); await look(page, "sales-months");
});

test("s11, s12: best sellers by money and count, archived, and two shops", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const two = await s.addShop("Spanish Town shop");
  const a = await s.item({ name: "Alternator", brand: "Denso", count: 3 }); const b = await s.item({ name: "Alternator", brand: "Denso", count: 3, shopId: two }); const c = await s.item({ name: "Spark plug", brand: "NGK", count: 8 });
  await sellOn(s, 2, [[a, 1, 9000], [c, 8, 100]]); await sellOn(s, 2, [[b, 1, 9000]], two); await s.must("POST", `/stock/${c}/archive`, {});
  await open(page, s.owner, from(3, 0)); const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Best sellers" }) }).last(); const rows = card.locator("li, tbody tr");
  await expect(rows).toHaveCount(3); await expect(rows.nth(0)).toContainText("Alternator"); await expect(rows.nth(2)).toContainText("Archived"); await expect(page.locator("main [aria-hidden=true]").filter({ hasText: new RegExp(`${Number(day(0).slice(8))} \\w{3}$`) }).first()).toBeVisible(); await expect(card).toContainText("Main shop"); await expect(card).toContainText("Spanish Town shop"); await look(page, "sales-best");
  await btn(page, "By count").click(); await expect(rows.nth(0)).toContainText("Spark plug"); await rows.nth(0).getByRole("link").click(); await expect(page.getByRole("heading", { name: "Spark plug" }).first()).toBeVisible(); await page.goBack();
  await btn(page, "Shop: All shops").click(); await page.getByRole("menuitem", { name: "Spanish Town shop" }).click(); await has(page, "Sales", "J$9,000"); await expect(rows).toHaveCount(1); await expect(page).toHaveURL(/shop=/);
  if (isPhone(page)) await btn(page, /^Not selling/).click(); else await btn(page, "See all").click(); await expect(btn(page, "Shop: Spanish Town shop")).toBeVisible();
});

test("s15: nothing sold, and only returns", async ({ page }) => {
  only("phone", "desktop"); const { s } = await busy(); await open(page, s.owner, from(4, 3)); await expect(page.getByText("No sales in these dates")).toBeVisible(); await look(page, "sales-none");
  await btn(page, "See last 30 days").click(); await has(page, "Sales", "J$5,750.50");
  await page.goto(from(8, 7)); await has(page, "Sales", "−J$4,500"); await has(page, "Profit on parts", "−J$1,500"); await has(page, "Parts sold", "−1"); await has(page, "Parts sold", "1 returned"); await look(page, "sales-returns-only");
  const fresh = await store(); await open(page, fresh.owner, "/sales?range=30-days"); await expect(page.getByText("No sales in these dates")).toBeVisible(); await expect(btn(page, "See last 30 days")).toHaveCount(0);
  await page.goto("/sales/not-selling"); await expect(page.getByText("No parts in stock")).toBeVisible();
});

test("s16, s19: not selling, its choices, Load more", async ({ page }) => {
  const s = await store(); const kit = await s.item({ name: "Timing belt kit", brand: "Gates", cost: 8200, count: 4 }); const pads = await s.item({ name: "Front brake pads", brand: "NiBK", cost: 2100, count: 4 }); const bare = await s.item({ name: "Radiator cap", count: 2 });
  putOn(`stock_item_id in (${[kit, pads, bare].map(lit)})`, noon(200)); await sellOn(s, 70, [[pads, 1, 3000]]);
  await open(page, s.owner, "/sales"); await expect(page.getByText("3 parts · J$39,100 on the shelf")).toBeVisible();
  if (isPhone(page)) await btn(page, /^Not selling/).click(); else await btn(page, /^Not selling/).click(); // nothing sold this month, so the row stands alone
  await expect(btn(page, "60 days")).toHaveAttribute("aria-pressed", "true"); const rows = page.locator("main li, main tbody tr"); await expect(rows).toHaveCount(3); await expect(rows.nth(0)).toContainText("Never sold"); await expect(rows.nth(0)).toContainText("J$32,800"); await expect(rows.nth(1)).toContainText(new RegExp(`${Number(day(70).slice(8))} \\w{3} \\d{4}`)); await expect(rows.nth(2)).toContainText("—"); await expect(page.getByText("1 with no cost")).toBeVisible(); await look(page, "not-selling");
  await btn(page, "90 days").click(); await expect(rows).toHaveCount(2); await expect(page).toHaveURL(/days=90/); await page.reload(); await expect(rows).toHaveCount(2);
  await rows.nth(0).getByRole("link").click(); await expect(page).toHaveURL(new RegExp(kit)); await page.goBack(); await btn(page, isPhone(page) ? "Back to Sales" : "Sales").click(); await expect(page).toHaveURL(/\/sales$/);
  sql(`set session_replication_role = replica; insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, cost_jmd, sku, on_hand, created_by, created_at) select ${lit(s.id)}, ${lit(s.shop)}, 'Shelf part ' || g, 'new', 10, 1, 'SH-' || g, 1, ${lit(s.owner.id)}, now() - interval '200 days' from generate_series(1, 60) g`);
  await page.goto("/sales/not-selling"); await expect(rows).toHaveCount(50); await btn(page, "Load more").click(); await expect(rows).toHaveCount(63); expect(new Set(await rows.locator("a").evaluateAll((a) => a.map((x) => x.getAttribute("href")))).size).toBe(63); await expect(btn(page, "Load more")).toHaveCount(0);
  await sellOn(s, 1, [[kit, 1, 1]]); await sellOn(s, 1, [[pads, 1, 1]]);
});

test("s20, s22: staff see none of it; a paused business still can", async ({ page }) => {
  const { s } = await busy(); const staff = await s.join("Sam Staff", "staff"); await open(page, staff, isPhone(page) ? "/more" : "/");
  await expect(page.getByRole("button", { name: "Sales", exact: true })).toHaveCount(0); await expect(page.getByRole("link", { name: "Sales", exact: true })).toHaveCount(0);
  for (const p of ["/sales", "/sales/not-selling"]) { await page.goto(p); await expect(page.getByText("This page is for owners and managers")).toBeVisible(); }
  for (const p of ["/stock", "/moves"]) { await page.goto(p); await expect(page.getByRole("heading", { name: p === "/stock" ? "Stock" : "Moves" })).toBeVisible(); await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0); if (p === "/moves") await expect(btn(page, "More actions")).toHaveCount(0); else { await btn(page, "More actions").click(); await expect(page.getByRole("menuitem")).toHaveText([/Print labels/, /Holds/, /Shelf count/]); await page.keyboard.press("Escape"); } }
  // Made staff while the report is open.
  const m = await s.join("Mia Manager", "manager"); await open(page, m, from(9, 3)); await has(page, "Sales", "J$5,750.50"); sql(`update partners.member set role = 'staff' where user_id = ${lit(m.id)} and business_id = ${lit(s.id)}`);
  await btn(page, /^Dates:/).click(); await page.getByRole("menuitem", { name: "Last month" }).click(); await expect(page.getByText("This page is for owners and managers")).toBeVisible();
  sql(`update partners.business set status = 'suspended', status_reason = 'Checking' where id = ${lit(s.id)}`); await open(page, s.owner, from(9, 3)); await has(page, "Sales", "J$5,750.50");
  await btn(page, /Cost missing/).click(); await expect(sheet(page).getByText("Add cost")).toHaveCount(0); await sBtn(page, "Close").click();
  await page.goto("/stock"); const [d] = await Promise.all([page.waitForEvent("download"), menu(page, "Download")]); expect(d.suggestedFilename()).toBe(`stock-main-shop-${day()}.xlsx`);
});

test("s23, s24: the stock file loads straight back in", async ({ page }) => {
  only("desktop"); const s = await store();
  const names = ["=1+1", "+Plus part", "-Minus part", "@At part", 'Bolt, "big" 1/2"', "Plain filter"]; const made: string[] = []; for (const [i, name] of names.entries()) made.push(await s.item({ name, brand: "KYB", partNumber: `00${i}-9`, barcode: `00123456789${i}`, price: 1500.5, cost: i ? 900.25 : undefined, count: i, shelfSpot: "A1", lowStockAt: 2, partType: "genuine" }));
  sql(`update partners.stock_item set name = E'Two\\nlines' where id = ${lit(made[5])}`); const snap = () => sql(`select sku, name, brand, part_number, barcode, price_jmd, cost_jmd, on_hand, shelf_spot, low_stock_at, condition, part_type from partners.stock_item where business_id = ${lit(s.id)} order by sku`); const old = snap();
  await open(page, s.owner, "/stock"); const [d] = await Promise.all([page.waitForEvent("download"), menu(page, "Download")]); await toast(page, "Saved stock-main-shop-"); await expect(sheet(page)).toHaveCount(0);
  const t = await table(d); expect(t.rows[0]).toEqual(["Name", "Brand", "Part number", "Condition", "Price", "Count", "SKU", "Barcode", "Low-stock level", "Shelf spot", "Genuine or aftermarket", "Cost"]); expect(t.rows).toHaveLength(7);
  for (const [k, c] of Object.entries(t.sheet)) if (!k.startsWith("!")) expect((c as XLSX.CellObject).f, k).toBeUndefined();
  const eq = t.rows.find((r) => r[0] === "=1+1")!; expect(eq[7]).toBe("001234567890"); expect(eq[4]).toBe(1500.5); expect(eq[5]).toBe(0); expect(eq[11]).toBeUndefined();
  await page.goto("/uploads/new"); await page.locator('input[type="file"]').setInputFiles({ name: t.name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: readFileSync(await d.path()) });
  await btn(page, "Next").click(); await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible(); await btn(page, "Next").click(); await btn(page, "Load 6 items").click(); await expect(page.getByText("Loaded 6 items")).toBeVisible({ timeout: 20000 });
  expect(sql(`select status, rows_loaded, rows_skipped from partners.upload_batch where business_id = ${lit(s.id)}`)).toBe("loaded|6|0"); expect(snap()).toBe(old.replace("Two\nlines", "Two lines"));
});

test("s25: the moves file matches the filters on screen", async ({ page }) => {
  only("phone", "desktop"); const { s, sale, bulb } = await busy(); const gone = await sellOn(s, 7, [[bulb, 1, 777]]); await s.must("POST", `/sales/${gone}/undo`, { reason: "Mistake" }); await open(page, s.owner, `/moves?from=${day(9)}&to=${day(3)}`); await expect(page.getByText("Headlight bulb H4").first()).toBeVisible();
  await look(page, "moves-menu"); const [d] = await Promise.all([page.waitForEvent("download"), menu(page, "Download")]); const t = await table(d); expect(t.name).toBe(`moves-${day(9)}-to-${day(3)}.xlsx`);
  expect(t.rows[0]).toHaveLength(17); expect(t.rows).toHaveLength(5); const undone = t.rows.splice(1, 1)[0]; expect([undone[7], undone[8]]).toEqual([777, undefined]); expect(undone[15]).toBeTruthy(); const [back, ...sold] = t.rows.slice(1) as unknown as (string | number)[][]; expect([back[2], back[6], back[8], back[9]]).toEqual(["Returned", 1, -4500, 3000]); expect(sold.map((r) => Number(r[8])).sort()).toEqual([1250.5, 9000]);
  const cell = t.sheet.A3 as XLSX.CellObject; expect(XLSX.SSF.format("yyyy-mm-dd", cell.v as number)).toBe(day(8)); expect(XLSX.SSF.format("h:mm am/pm", Number(t.sheet.B3.v)).toLowerCase()).toBe("12:00 pm"); expect(t.rows[1].length).toBeGreaterThan(12); expect(sale).toBeTruthy();
  // The same week on the report, added up from the file.
  await page.goto(from(9, 3)); await has(page, "Sales", "J$5,750.50"); expect((t.rows.slice(1) as unknown as number[][]).reduce((a, r) => a + Number(r[8] ?? 0), 0)).toBe(5750.5);
  await page.goto(`/moves?from=${day(9)}&to=${day(3)}&kind=received`); await expect(page.getByText("No match")).toBeVisible(); await menu(page, "Download"); await expect(sheet(page)).toContainText("Nothing to download"); await look(page, "download-none");
});

test("s28: cancel, leave or lose the connection: no file", async ({ page }) => {
  only("phone"); const { s } = await busy(); let saved = 0; page.on("download", () => saved++); await open(page, s.owner, "/stock"); await expect(page.getByText("Front brake pads")).toBeVisible();
  let hold = true; let pagesAsked = 0; const url = /\/partners\/b\/[^/]+\/download/;
  const item = (await s.must("GET", "/stock")).items[0];
  await page.route(url, async (r) => { pagesAsked++; if (!r.request().url().includes("afterId")) return r.fulfill({ json: { rows: Array(3000).fill(item), next: { afterKey: "a", afterId: item.id }, upTo: null, total: 12400 } }); if (hold) { await new Promise((ok) => setTimeout(ok, 2500)); return r.abort().catch(() => undefined); } return r.fulfill({ json: { rows: [item], next: null, upTo: null, total: null } }); });
  await menu(page, "Download"); await expect(sheet(page)).toContainText("3,000 of 12,400"); await look(page, "download-going"); await sBtn(page, "Cancel").click(); await expect(sheet(page)).toHaveCount(0);
  await menu(page, "Download"); await expect(sheet(page)).toContainText("3,000 of 12,400"); await page.goBack(); await expect(sheet(page)).toHaveCount(0); expect(saved).toBe(0);
  await menu(page, "Download"); await expect(sheet(page)).toContainText("We couldn't finish your file."); await look(page, "download-failed"); expect(saved).toBe(0); hold = false; const asked = pagesAsked;
  const [d] = await Promise.all([page.waitForEvent("download"), sBtn(page, "Try again").click()]); expect((await table(d)).rows).toHaveLength(3002); expect(pagesAsked - asked).toBe(2);
  // The server says slow down: it waits and carries on.
  await page.unroute(url); let slow = 0; await page.route(url, (r) => (slow++ === 0 ? r.fulfill({ status: 429, json: { code: "too_many", message: "You're going very fast. Wait a minute.", retryAfter: 1 } }) : r.continue()));
  await Promise.all([page.waitForEvent("download"), menu(page, "Download")]); expect(slow).toBe(2);
  await page.unroute(url); await page.route(url, (r) => r.fulfill({ status: 422, json: { code: "too_many_rows", message: "Too many moves for one file. Pick fewer dates." } })); await page.goto("/moves"); await menu(page, "Download"); await expect(sheet(page)).toContainText("Pick fewer dates."); await expect(sBtn(page, "Try again")).toHaveCount(0);
});

test("s29: loading, couldn't load, Try again, offline", async ({ page, context }) => {
  only("phone", "desktop"); const { s } = await busy(); const url = /\/reports\/sales/; let bad = true; await page.route(url, async (r) => { await new Promise((ok) => setTimeout(ok, 400)); return bad ? r.fulfill({ status: 500, json: { code: "server_error", message: "Something went wrong. Try again." } }) : r.continue(); });
  await open(page, s.owner, from(9, 3)); await expect(page.getByRole("status", { name: "Loading" }).first()).toBeVisible(); await expect(page.getByText("Couldn't load your sales")).toBeVisible(); await expect(page.getByText("J$0")).toHaveCount(0); await look(page, "sales-failed");
  bad = false; await btn(page, "Try again").first().click(); await has(page, "Sales", "J$5,750.50");
  // New dates: the old figures stay, dimmed, until the new ones are here.
  await btn(page, /^Dates:/).click(); await page.getByRole("menuitem", { name: "Last 30 days" }).click(); await expect(page.locator('main [aria-busy="true"]')).toBeVisible(); await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  await context.setOffline(true); await expect(page.getByText(/^You're offline\./)).toBeVisible(); await has(page, "Sales", "J$5,750.50");
  await btn(page, /^Dates:/).click(); await page.getByRole("menuitem", { name: "Last month" }).click(); await expect(page.getByText("This opens when you're connected again.").first()).toBeVisible(); await expect(figure(page, "Sales")).toHaveCount(0);
  if (!isPhone(page)) { await page.getByRole("link", { name: "Moves", exact: true }).click(); await btn(page, "More actions").first().click(); await expect(page.getByRole("menuitem", { name: "Download" })).toHaveAttribute("aria-disabled", "true"); await page.keyboard.press("Escape"); }
  await context.setOffline(false);
});

test("s31: another business or person never sees the last figures", async ({ page }) => {
  only("phone"); const { s } = await busy(); const other = await store("approved", "Second store"); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(other.id)}, ${lit(s.owner.id)}, 'owner', ${lit(s.owner.id)})`);
  await open(page, s.owner, "/sales?range=30-days"); await page.evaluate(([k, v]) => localStorage.setItem(k, v), [`partners-business:${s.owner.id}`, s.id]); await page.reload(); await has(page, "Sales", "J$5,750.50");
  await page.getByRole("button", { name: "Back to More" }).click(); await btn(page, "Switch").click(); await sheet(page).getByRole("button", { name: /Second store/ }).or(sheet(page).getByText("Second store")).first().click(); await expect(btn(page, /^Business: Second store/)).toBeVisible(); await page.getByRole("link", { name: "More", exact: true }).click(); await btn(page, "Sales").click(); await expect(page.getByText("J$5,750.50")).toHaveCount(0); await expect(page.getByText("No sales in these dates")).toBeVisible();
  const stranger = await store(); await open(page, stranger.owner, "/sales?range=30-days"); await expect(page.getByText("No sales in these dates")).toBeVisible();
});

test("s32: a sale and an undo refresh the open report", async ({ page }) => {
  only("desktop"); const s = await store(); const a = await s.item({ name: "Wiper blade", price: 1500, cost: 500, count: 9 }); await sellOn(s, 0, [[a, 1, 1000]]); await open(page, s.owner, "/sales?range=30-days"); await has(page, "Sales", "J$1,000"); await has(page, "Profit on parts", "J$500");
  await page.getByRole("link", { name: /Wiper blade/ }).first().click(); await btn(page, "Sell").first().click(); await sBtn(page, "Record sale").click(); await expect(page.locator("[data-toast]")).toBeVisible();
  await page.getByRole("link", { name: "Sales", exact: true }).click(); await has(page, "Sales made", "2"); await has(page, "Sales", "J$2,500");
  const moves = (await call(s.owner, "GET", `/b/${s.id}/moves?kinds=sold`)).body.moves; await s.must("POST", `/sales/${moves.find((m: { price: number }) => m.price === 1500).saleId}/undo`, { reason: "Mistake" }); await page.goto("/sales?range=30-days"); await has(page, "Sales", "J$1,000");
});

test("s35: long names, amounts in the millions, light and dark", async ({ page }) => {
  const s = await store("approved", "Half Way Tree Auto Supplies and Accessories Limited"); await s.addShop("Spanish Town Road Industrial Estate shop"); const long = "Front brake pad set with wear sensors and anti-squeal shims for wide body models";
  const a = await s.item({ name: long, brand: "Toyota Genuine Parts Division", cost: 1200000.25, count: 90 }); const b = await s.item({ name: "Spark plug", brand: "NGK", count: 90 }); putOn(`stock_item_id = ${lit(b)}`, noon(100));
  for (let i = 1; i < 21; i += 3) await sellOn(s, i, [[a, 1 + (i % 4), 1987654.75]]); await sellOn(s, 35, [[a, 3, 1987654.75]]); const c = await s.item({ name: "Radiator", brand: "Koyo", cost: 1, count: 3 }); putOn(`stock_item_id = ${lit(c)}`, noon(100));
  await open(page, s.owner, "/sales?range=30-days"); await expect(page.getByText(/[▲▼]/).first()).toBeVisible(); expect((await page.getByText("J$13,390,126.50").first().boundingBox())!.height, "one line").toBeLessThan(44); await look(page, "sales-dark"); await page.goto("/sales/not-selling"); await look(page, "not-selling-dark");
  await page.evaluate(() => localStorage.setItem("partners-theme", "light")); await page.goto("/sales?range=30-days"); await expect(figure(page, "Sales")).toBeVisible(); await look(page, "sales-light"); await page.goto("/sales/not-selling"); await look(page, "not-selling-light");
});

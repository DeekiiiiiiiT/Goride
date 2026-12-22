import type { Page } from "@playwright/test";
import { btn, call, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Person, type Store } from "./partnersCheckHelpers";

// Plan §16.3, scenarios 25–35. The numbers in the names are its scenario numbers.
const only = (...sizes: string[]) => test.skip(!sizes.includes(test.info().project.name), "not this size");
const paper = (page: Page) => sheet(page).locator("[data-receipt]");
const wa = (page: Page) => sheet(page).getByRole("link", { name: "WhatsApp" });
const text = async (page: Page) => { const u = new URL((await wa(page).getAttribute("href"))!); expect(u.origin + u.pathname).toBe("https://wa.me/"); return u.searchParams.get("text")!; };
async function sale(s: Store, lines: [string, number, number][], who: Person = s.owner, note?: string) { const r = await call(who, "POST", `/b/${s.id}/sales`, { shopId: s.shop, lines: lines.map(([itemId, qty, price]) => ({ itemId, qty, price })), ...(note ? { note } : {}) }); expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body as { saleId: string; items: { moveId: string }[] }; }
/** The sale is the oldest move there: its date was put back. */
async function seeSale(page: Page) { await btn(page, "Options for this move").last().click(); await page.getByRole("menuitem", { name: "See sale" }).click(); }
/** Opens the Sale sheet from Moves, then its receipt. */
async function fromMoves(page: Page, part: RegExp) { if (await sheet(page).count()) { await sBtn(page, "Close").click(); await expect(sheet(page)).toHaveCount(0); } await page.goto("/moves"); await expect(page.getByText(part).first()).toBeVisible(); await menu(page, "See sale", "Options for this move"); await sBtn(page, "Receipt").click(); await expect(paper(page)).toBeVisible(); }

test("straight after a sale: one part, then three (25)", async ({ page }) => {
  const s = await store(); const a = await s.item({ name: "Alpha part", partNumber: "04465-B1190", price: 4500 }); await s.item({ name: "Bravo part", price: 1250.5 }); await s.item({ name: "Charlie part", price: 950 });
  await s.must("PATCH", `/shops/${s.shop}`, { address: "22 Hagley Park Road", phone: "876-555-0142" }); await open(page, s.owner, `/stock/${a}`);
  await btn(page, "Sell").first().click(); await sBtn(page, "Record sale").click(); await toast(page, "Sold 1 · 3 left"); await page.waitForTimeout(5000); await look(page, "toast-receipt"); await page.locator("[data-toast]").getByRole("button", { name: "Receipt" }).click();
  for (const t of [s.name, "Main shop", "22 Hagley Park Road, Kingston", "876-555-0142", "Alpha part", "04465-B1190 · 1 × J$4,500", "Not a tax invoice"]) await expect(paper(page).getByText(t, { exact: true })).toBeVisible();
  await expect(page.locator("[data-toast]")).toHaveCount(0); await look(page, "receipt-1"); const main = isPhone(page) || page.viewportSize()!.width < 1024 ? wa(page) : sBtn(page, "Print"); await expect(main).toHaveClass(/btn-primary/); await expect(sheet(page).locator("footer .btn-primary")).toHaveCount(1);
  await page.goBack(); await expect(sheet(page)).toHaveCount(0);
  await btn(page, "Sell").first().click(); for (const n of ["Bravo", "Charlie"]) { await sBtn(page, "Add another part").click(); await sheet(page).getByLabel("Scan a barcode or search parts").fill(n); await sBtn(page, new RegExp(`Add ${n} part`)).click(); }
  await sBtn(page, "Record sale").click(); await page.locator("[data-toast]").getByRole("button", { name: "Receipt" }).click(); await expect(paper(page).getByText("Total").locator("xpath=..")).toContainText("J$6,700.50"); await look(page, "receipt-3");
});

test("days later from the Sale sheet, as manager and as staff; nothing private on it (26, 31, 32)", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Alpha part", sku: "SECRET-SKU", shelfSpot: "Aisle 99", cost: 7319.42 }); const boss = await s.join("Mandy Manager", "manager"), staff = await s.join("Kerry Staff", "staff");
  const r = await sale(s, [[id, 2, 1500]], s.owner, "private words"); sql(`set session_replication_role = replica; update partners.sale set created_at = '2026-12-14T19:40:00Z' where id = ${lit(r.saleId)}; update partners.stock_move set created_at = '2026-12-14T19:40:00Z' where sale_id = ${lit(r.saleId)}`);
  for (const [who, manager] of [[s.owner, true], [boss, true], [staff, false]] as const) {
    await open(page, who, `/stock/${id}`); await seeSale(page); await expect(sBtn(page, "Receipt")).toBeVisible(); await look(page, `sale-${manager ? "manager" : "staff"}`);
    if (manager) { await sBtn(page, "More actions").click(); await expect(page.getByRole("menuitem", { name: "Undo sale" })).toBeVisible(); await page.waitForTimeout(300); await page.keyboard.press("Escape"); await expect(page.getByRole("menuitem")).toHaveCount(0); await expect(sBtn(page, "Receipt")).toBeVisible(); } else await expect(sBtn(page, "More actions")).toHaveCount(0);
    await sBtn(page, "Receipt").click(); await expect(paper(page).getByText("Mon 14 Dec 2026, 2:40 pm")).toBeVisible(); expect(`${await paper(page).innerText()}${await text(page)}`).not.toMatch(/SECRET|Aisle|7,?319|Olive|Mandy|Kerry|private/);
  }
  await open(page, s.owner, `/stock/${id}`); await seeSale(page); await sBtn(page, "More actions").click(); await page.getByRole("menuitem", { name: "Undo sale" }).click(); await sheet(page).getByLabel("Why").fill("Customer left"); await sBtn(page, "Undo sale").click(); await toast(page, "Sale undone"); expect(s.count(id)).toBe(4);
});

test("after a return, after one part is undone, after all are undone (27, done test 7)", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const a = await s.item({ name: "Alpha part" }), b = await s.item({ name: "Bravo part" }); await open(page, s.owner);
  const one = await sale(s, [[a, 2, 4500], [b, 1, 1250.5]]); await call(s.owner, "POST", `/b/${s.id}/moves`, { kind: "returned", itemId: a, qty: 1, reason: "Wrong part", sellable: true, returnsMoveId: one.items[0].moveId, note: null });
  await page.goto(`/stock/${b}`); await menu(page, "See sale", "Options for this move"); await sBtn(page, "Receipt").click(); const row = (t: string) => paper(page).getByText(t, { exact: true }).locator("xpath=..");
  await expect(row("Total")).toContainText("J$10,250.50"); await expect(paper(page).getByText("−J$4,500")).toBeVisible(); await expect(row("Total after returns")).toContainText("J$5,750.50"); expect(await text(page)).toContain("Total after returns: J$5,750.50"); await look(page, "receipt-returned");
  const two = await sale(s, [[a, 1, 100], [b, 1, 200]]); expect((await call(s.owner, "POST", `/b/${s.id}/moves/${two.items[0].moveId}/undo`, { reason: "Mistake" })).status).toBeLessThan(300); await sBtn(page, "Close").click(); await expect(sheet(page)).toHaveCount(0);
  await page.goto(`/stock/${b}`); await menu(page, "See sale", "Options for this move"); await sBtn(page, "Receipt").click(); await expect(paper(page).getByText("Bravo part")).toBeVisible(); await expect(paper(page).getByText("Alpha part")).toHaveCount(0); await expect(row("Total")).toContainText("J$200");
  await call(s.owner, "POST", `/b/${s.id}/sales/${two.saleId}/undo`, { reason: "All of it" }); await page.reload(); await expect(sheet(page).getByText("This sale was undone")).toBeVisible(); await expect(wa(page)).toHaveCount(0); await expect(sBtn(page, "Print")).toHaveCount(0); await look(page, "receipt-undone");
});

test("WhatsApp words: odd names stay whole, 30 parts are shortened, the total isn't (28)", async ({ page }) => {
  only("phone", "desktop"); const s = await store("approved", `Bits & Bobs #1 + Co`); const odd = await s.item({ name: "Nut & bolt #5 + washer", partNumber: "A&B#1" }); await open(page, s.owner); await sale(s, [[odd, 1, 100]]); await fromMoves(page, /Nut & bolt/); const t = await text(page); expect(t).toContain("Bits & Bobs #1 + Co"); expect(t).toContain("Nut & bolt #5 + washer\nA&B#1 · 1 × J$100 = J$100"); expect(t).toContain("Total: J$100");
  const ids = await Promise.all(Array.from({ length: 30 }, (_, i) => s.item({ name: `Bulk ${i}` }))); await sale(s, ids.map((id) => [id, 1, 10])); await fromMoves(page, /Bulk/); const l = await text(page); expect(l.match(/Bulk \d+/g)).toHaveLength(25); expect(l).toContain("and 5 more parts"); expect(l).toContain("Total: J$300"); await expect(paper(page).getByText(/^Bulk \d+$/)).toHaveCount(30);
  await expect(wa(page)).toHaveAttribute("target", "_blank"); await expect(wa(page)).toHaveAttribute("rel", /noopener/);
});

test("print: only the receipt, black on white, no part cut in two (29)", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const ids = await Promise.all(Array.from({ length: 50 }, (_, i) => s.item({ name: `Bulk ${i}` }))); await sale(s, ids.map((id) => [id, 1, 10]));
  await page.addInitScript(() => { window.print = () => { (window as any).__printed = ((window as any).__printed ?? 0) + 1; }; });
  for (const theme of ["dark", "light"]) {
    await open(page, s.owner); await page.evaluate((t) => localStorage.setItem("partners-theme", t), theme); await fromMoves(page, /Bulk/); await sBtn(page, "Print").click(); expect(await page.evaluate(() => (window as any).__printed)).toBe(1);
    await page.emulateMedia({ media: "print" });
    const seen = await page.evaluate(() => { const p = document.querySelector(".receipt-print")!; const kids = [...document.body.children].filter((e) => getComputedStyle(e).display !== "none" && !/SCRIPT|STYLE/.test(e.tagName)); return { alone: kids.length === 1 && kids[0] === p, width: Math.round(p.getBoundingClientRect().width), ink: [...new Set([...p.querySelectorAll("*")].map((e) => getComputedStyle(e).color))], back: getComputedStyle(document.body).backgroundColor, whole: [...p.querySelectorAll("li")].every((e) => getComputedStyle(e).breakInside === "avoid"), parts: p.querySelectorAll("li").length }; });
    expect(seen).toEqual({ alone: true, width: 272, ink: ["rgb(0, 0, 0)"], back: "rgb(255, 255, 255)", whole: true, parts: 50 });
    const pdf = (await page.pdf({ format: "A4" })).toString("latin1"); const pages = (pdf.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length; expect(pages).toBeGreaterThan(1); expect(pages).toBeLessThan(6); await page.emulateMedia({ media: null });
  }
});

test("loading, failed, offline, not found, another store's sale (30, 33)", async ({ page, context }) => {
  only("phone", "desktop"); const s = await store(), other = await store(); const id = await s.item({ name: "Alpha part" }); const theirs = await other.item({ name: "Their part" }); const mine = await sale(s, [[id, 1, 100]]), foreign = await sale(other, [[theirs, 1, 100]]); await open(page, s.owner);
  const go = (sid: string) => page.evaluate((x) => { history.pushState({ ...history.state, usr: { action: { do: "receipt", sale: x } } }, ""); dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }, sid);
  let fail = true; await page.route(/\/sales\/[^/]+$/, async (r) => { await new Promise((ok) => setTimeout(ok, 700)); if (fail) await r.fulfill({ status: 400, contentType: "application/json", body: "{}" }); else await r.continue(); });
  await go(mine.saleId); await expect(sheet(page).getByRole("status", { name: "Loading" })).toBeVisible(); await expect(sheet(page).getByText("Couldn't load this receipt")).toBeVisible({ timeout: 20_000 }); await look(page, "receipt-failed"); fail = false; await sBtn(page, "Try again").click(); await expect(paper(page)).toBeVisible(); await page.goBack();
  for (const x of [foreign.saleId, "00000000-0000-4000-8000-000000000000"]) { await go(x); await expect(sheet(page).getByText("We couldn't find that sale.")).toBeVisible(); await expect(sheet(page).getByText("Their part")).toHaveCount(0); await page.goBack(); }
  await context.setOffline(true); await go(mine.saleId); await expect(paper(page)).toBeVisible(); await page.goBack(); await go("00000000-0000-4000-8000-000000000001"); await expect(sheet(page).getByText(/You're offline/)).toBeVisible(); await context.setOffline(false);
});

test("a closed shop's receipt, and no old receipt in another business or after signing in again (34)", async ({ page }) => {
  only("phone"); const s = await store(); await s.addShop("Second shop"); const id = await s.item({ name: "Alpha part", count: 1 }); await open(page, s.owner, `/stock/${id}`); await btn(page, "Sell").first().click(); await sBtn(page, "Record sale").click(); await toast(page, "0 left"); await expect(page.locator("[data-toast]").getByRole("button", { name: "Receipt" })).toBeVisible();
  const j = await call(s.owner, "POST", "/join", { business: { name: "Other store", phone: "876-555-0100", email: s.owner.email, parish: "Kingston" }, shop: { name: "Main shop", parish: "Kingston", lat: 18.01, lng: -76.79, hours: {} } }); expect(j.status).toBeLessThan(300); await page.evaluate((x) => dispatchEvent(new CustomEvent("partners-open", { detail: x })), j.body.businessId);
  await s.must("POST", `/shops/${s.shop}/close`, {}); await page.goto("/"); await expect(page.locator("[data-toast]")).toHaveCount(0); await expect(sheet(page)).toHaveCount(0);
  await page.evaluate(([u, b]) => localStorage.setItem(`partners-business:${u}`, b), [s.owner.id, s.id]); await page.goto(`/stock/${id}`); await menu(page, "See sale", "Options for this move"); await sBtn(page, "Receipt").click(); await expect(paper(page).getByText("Main shop")).toBeVisible();
});

test("light theme look (35)", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Alpha part" }); await sale(s, [[id, 2, 1500]]); await page.addInitScript(() => localStorage.setItem("partners-theme", "light")); await open(page, s.owner, `/stock/${id}`); await menu(page, "See sale", "Options for this move"); await look(page, "light-sale"); await sBtn(page, "Receipt").click(); await expect(paper(page)).toBeVisible(); await look(page, "light-receipt");
});

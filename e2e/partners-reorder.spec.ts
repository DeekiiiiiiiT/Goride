import { readFileSync } from "node:fs";
import { test as base, type Page } from "@playwright/test";
import * as XLSX from "../apps/partners/node_modules/xlsx"; // the app's own copy
import { as, btn, call, expect, isPhone, lit, look, menu, open, sheet, sBtn, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** Time to reorder: plan §16.8. "o2" is scenario 2 there. The figures and the morning email are proved in scripts/partners-api-checks.mjs. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const ago = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const raw = (q: string) => sql(`set session_replication_role = replica; ${q}`);
/** A part first delivered 200 days ago that sold `sold` in the last 90, with `left` on the shelf. */
async function part(s: Store, o: Record<string, unknown>, left = 0, sold = 0) {
  const id = await s.item({ ...o, count: left + sold }); raw(`update partners.stock_move set created_at = ${lit(ago(200))} where stock_item_id = ${lit(id)}; update partners.stock_item set created_at = ${lit(ago(200))} where id = ${lit(id)};`);
  if (sold) { const r = await s.must("POST", "/sales", { shopId: o.shopId ?? s.shop, lines: [{ itemId: id, qty: sold, price: 1500 }] }); raw(`update partners.stock_move set created_at = ${lit(ago(9))} where sale_id = ${lit(r.saleId)};`); }
  return id;
}
const supplier = async (s: Store, name: string, phone: string | null = null) => (await s.must("POST", "/suppliers", { name, phone })).supplierId as string;
/** Done test 1: five parts, two suppliers and one part without. */
async function five() {
  const s = await store(); const kai = await supplier(s, "Kingston Auto Imports", "876-555-0142"); const yard = await supplier(s, "Yard Battery and Oil", "876-555-0119");
  const pads = await part(s, { name: "Front brake pads", brand: "Toyota", partNumber: "04465-52260", cost: 3000, lowStockAt: 5, supplierId: kai }, 3, 45); const plug = await part(s, { name: "Spark plug", brand: "NGK", partNumber: "BKR6E", cost: 550, lowStockAt: 8, supplierId: kai }, 4, 90);
  const batt = await part(s, { name: "Car battery 55B24L", brand: "Yuasa", cost: 13600, lowStockAt: 2, supplierId: yard }, 0, 9); const oil = await part(s, { name: "Engine oil 5W-30, 4 L", brand: "Castrol", cost: 4700, lowStockAt: 4, supplierId: yard }, 2, 27); const wiper = await part(s, { name: "Wiper blade 22 in", brand: "Bosch", cost: 900 }, 0, 18);
  return { s, kai, yard, pads, plug, batt, oil, wiper };
}
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const row = (page: Page, name: string | RegExp) => page.locator("main li, main tbody tr").filter({ hasText: name });
const total = (page: Page) => page.getByTestId("reorder-total");
const amount = (page: Page, name: string) => page.getByRole("textbox", { name: `Order ${name}`, exact: true });
const sendTo = (page: Page, name: string) => btn(page, `Send list to ${name}`).click();
const wa = (page: Page) => sheet(page).getByRole("link", { name: "Open WhatsApp" });
const text = (page: Page) => page.getByTestId("order-text").innerText();
/** Nothing leaves this computer: WhatsApp's page is answered here. */
const noWhatsApp = (page: Page) => page.context().route("https://wa.me/**", (r) => r.fulfill({ contentType: "text/html", body: "chat" }));
const goWhatsApp = async (page: Page) => { const [p] = await Promise.all([page.waitForEvent("popup"), wa(page).click()]); await p.close(); };
const orderedQty = (id: string) => sql(`select ordered_qty from partners.stock_item where id = ${lit(id)}`);

test("o1, o2, o33: every way in, and the worked example", async ({ page }) => {
  const { s } = await five(); await open(page, s.owner);
  if (isPhone(page)) {
    await look(page, "reorder-home"); await page.getByRole("link", { name: /Time to reorder · 5 parts/ }).click(); await expect(page).toHaveURL(/\/reorder$/); await page.goto("/more"); await btn(page, "Reorder").click();
  } else {
    const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Needs restocking" }) }).last(); await expect(card.getByRole("listitem")).toHaveCount(5); await expect(card).toContainText("Out"); await look(page, "reorder-home");
    await card.getByRole("button", { name: "See all" }).click(); await expect(page).toHaveURL(/\/reorder$/); await page.goBack(); await page.getByRole("link", { name: "Reorder", exact: true }).click();
  }
  await expect(total(page)).toHaveText("5 parts · about J$194,800"); await expect(btn(page, "To order 5")).toHaveAttribute("aria-pressed", "true"); await expect(btn(page, "Ordered 0")).toBeVisible(); await expect(btn(page, /^Shop:/)).toHaveCount(0);
  await expect(group(page, "Kingston Auto Imports")).toContainText("2 parts · J$69,700"); await expect(group(page, "Yard Battery and Oil")).toContainText("2 parts · J$119,700"); await expect(group(page, "No supplier yet")).toContainText("1 part · J$5,400");
  await expect(page.locator("main section h2")).toHaveText(["Kingston Auto Imports", "Yard Battery and Oil", "No supplier yet"]);
  for (const [n, q, lasts] of [["Front brake pads", "17", /about 6 days/i], ["Spark plug", "34", /about 4 days/i], ["Car battery 55B24L", "5", /Out/], ["Engine oil 5W-30, 4 L", "11", /about 6 days/i], ["Wiper blade 22 in", "6", /Out/]] as const) { await expect(amount(page, n)).toHaveValue(q); await expect(row(page, n)).toContainText(lasts); }
  if (!isPhone(page)) await expect(row(page, "Front brake pads").locator("td")).toHaveText([/Front brake pads/, "3", "About 6 days", "45", /./, "J$51,000", /./]);
  await look(page, "reorder"); await btn(page, "About these amounts").click(); await expect(page.getByText("Based on what you sold in the last 90 days")).toBeVisible(); await page.keyboard.press("Escape");
  await btn(page, "Options for Front brake pads").click(); await expect(page.getByRole("menuitem")).toHaveText([/Open part$/, /Mark as ordered$/, /Change supplier$/, /Don't reorder this part$/]); await look(page, "reorder-row-menu"); await page.getByRole("menuitem", { name: "Open part" }).click(); await expect(page).toHaveURL(/\/stock\//); await expect(page.getByText("Kingston Auto Imports", { exact: true })).toBeVisible();
  // The morning email's two links.
  const more = await store(); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(more.id)}, ${lit(s.owner.id)}, 'manager', ${lit(more.owner.id)})`);
  await page.goto(`/reorder?business=${more.id}`); await expect(page.getByText("Nothing to reorder yet")).toBeVisible(); await expect(page).toHaveURL(/\/reorder$/);
  await page.goto(`/reorder?business=${s.id}&morning=1`); await expect(sheet(page).getByRole("switch", { name: "Morning email" })).toBeVisible(); await sBtn(page, "Done").click(); await expect(total(page)).toContainText("5 parts");
  await page.goto(`/reorder?business=${s.id}&morning=1`); await expect(sheet(page).getByRole("switch", { name: "Morning email" })).toBeVisible(); await expect(page).toHaveURL(/\/reorder$/); await page.waitForTimeout(300); await expect(sheet(page)).toHaveCount(1); // already in that business
});

test("o6, o7: how long it should last, and amounts", async ({ page }) => {
  only("phone", "desktop"); const { s } = await five(); await open(page, s.owner, "/reorder"); await expect(amount(page, "Front brake pads")).toHaveValue("17");
  const pick = async (n: string) => { await btn(page, /Enough for/).click(); await page.getByRole("menuitem", { name: n }).click(); };
  await pick("Enough for 2 weeks"); await expect(amount(page, "Front brake pads")).toHaveValue("9"); await expect(page).toHaveURL(/cover=14/); await page.reload(); await expect(amount(page, "Front brake pads")).toHaveValue("9");
  await pick("Enough for 2 months"); await expect(amount(page, "Front brake pads")).toHaveValue("32"); await row(page, "Front brake pads").first().scrollIntoViewIfNeeded(); await menu(page, "Open part", "Options for Front brake pads"); await expect(page).toHaveURL(/\/stock\//); await page.goBack(); await expect(amount(page, "Front brake pads")).toHaveValue("32"); await pick("Enough for 1 month"); await expect(amount(page, "Front brake pads")).toHaveValue("17");
  const r = row(page, "Front brake pads"); await r.getByRole("button", { name: /less|minus|fewer|remove one/i }).click(); await expect(amount(page, "Front brake pads")).toHaveValue("16"); await expect(total(page)).toHaveText("5 parts · about J$191,800");
  await r.getByRole("button", { name: /more|plus|add one/i }).first().click(); await expect(amount(page, "Front brake pads")).toHaveValue("17"); await amount(page, "Front brake pads").fill("20"); await amount(page, "Front brake pads").blur(); await expect(group(page, "Kingston Auto Imports")).toContainText("2 parts · J$78,700");
  await amount(page, "Spark plug").fill("0"); await amount(page, "Spark plug").blur(); await expect(total(page)).toHaveText("4 parts · about J$185,100"); await sendTo(page, "Kingston Auto Imports"); expect(await text(page)).not.toContain("Spark plug"); await sBtn(page, "Close").click();
  await amount(page, "Front brake pads").fill("0"); await amount(page, "Front brake pads").blur(); await expect(btn(page, "Send list to Kingston Auto Imports")).toBeDisabled(); await look(page, "reorder-zero");
  await page.goto("/stock"); await page.goto("/reorder"); await expect(amount(page, "Front brake pads")).toHaveValue("0"); await expect(amount(page, "Spark plug")).toHaveValue("0");
  // Kept for a day only.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k)!; if (v.includes('"amounts"')) localStorage.setItem(k, v.replace(/"at":(\d+)/g, (_m, n) => `"at":${Number(n) - 25 * 3600000}`)); } });
  await page.reload(); await expect(amount(page, "Front brake pads")).toHaveValue("17"); await expect(total(page)).toHaveText("5 parts · about J$194,800");
});

test("o8, o10, o11, o13: WhatsApp, did you send it, ordered, not coming", async ({ page }) => {
  only("phone", "desktop"); await noWhatsApp(page); const { s, pads, plug, wiper } = await five(); await open(page, s.owner, "/reorder"); await amount(page, "Spark plug").fill("30"); await amount(page, "Spark plug").blur(); await amount(page, "Spark plug").fill("34"); await amount(page, "Spark plug").blur(); await amount(page, "Front brake pads").fill("18"); await amount(page, "Front brake pads").blur(); await sendTo(page, "Kingston Auto Imports");
  const want = `Hi Kingston Auto Imports, ${s.name} would like to order:\n34 × Spark plug, NGK, BKR6E\n18 × Front brake pads, Toyota, 04465-52260\nDeliver to: Main shop`; expect(await text(page)).toBe(want); await expect(sheet(page)).toContainText("876-555-0142"); await expect(sheet(page)).not.toContainText("J$");
  const u = new URL((await wa(page).getAttribute("href"))!); expect(u.origin + u.pathname).toBe("https://wa.me/18765550142"); expect(u.searchParams.get("text")).toBe(want); await look(page, "send-list");
  await goWhatsApp(page); await expect(sheet(page)).toContainText("Did you send it?"); await look(page, "send-list-sent"); await page.reload(); await expect(sheet(page)).toContainText("Did you send it?"); await sBtn(page, "Not yet").click(); await expect(wa(page)).toBeVisible(); expect(orderedQty(pads)).toBe("");
  await goWhatsApp(page); await sBtn(page, "Close").click(); await sendTo(page, "Kingston Auto Imports"); await expect(sheet(page)).toContainText("Did you send it?"); // still waiting for the answer
  await sBtn(page, "Mark 2 parts as ordered").click(); await toast(page, "2 parts marked as ordered"); await expect(sheet(page)).toHaveCount(0); await expect(total(page)).toHaveText("3 parts · about J$125,100"); expect([orderedQty(pads), orderedQty(plug)]).toEqual(["18", "34"]); await expect(group(page, "Kingston Auto Imports")).toHaveCount(0); expect(await page.evaluate(() => Object.values(localStorage).filter((v) => String(v).includes('"amounts"')).join())).toContain('"amounts":{}'); // no old amount waits for next time
  await menu(page, "Mark as ordered", "Options for Wiper blade 22 in"); await toast(page, "1 part marked as ordered"); expect(orderedQty(wiper)).toBe("6");
  await btn(page, "Ordered 3").click(); await expect(page).toHaveURL(/tab=ordered/); await expect(row(page, "Front brake pads")).toContainText(/18 ordered \d+ \w{3} · Kingston Auto Imports/); raw(`update partners.stock_item set ordered_at = ${lit(ago(30))} where id = ${lit(plug)};`); await page.reload(); await expect(row(page, "Spark plug")).toContainText("34 ordered 30 days ago"); await look(page, "ordered");
  await menu(page, "Not coming", "Options for Spark plug"); await toast(page, "Back on the list"); await expect(btn(page, "Ordered 2")).toBeVisible(); await btn(page, "To order 3").click(); await expect(row(page, "Spark plug")).toHaveCount(1);
});

test("o8, o15: no phone, symbols, long lists, nothing sent to a wrong chat", async ({ page }) => {
  only("phone", "desktop"); const s = await store("approved", `R&D #1 100% ${Date.now() % 1000}`); const id = await supplier(s, "Señor & Co 🔧"); const odd = await part(s, { name: 'Bolt & nut #4, 50% "big"', cost: 1, lowStockAt: 5, supplierId: id }, 1);
  await open(page, s.owner, "/reorder"); await sendTo(page, "Señor & Co 🔧"); await expect(sheet(page)).toContainText("No phone saved"); const u = new URL((await wa(page).getAttribute("href"))!); expect(u.pathname).toBe("/"); expect(u.searchParams.get("text")).toBe(`Hi Señor & Co 🔧, ${s.name} would like to order:\n4 × Bolt & nut #4, 50% "big"\nDeliver to: Main shop`); await look(page, "send-list-no-phone");
  await sBtn(page, "Add phone").click(); await sheet(page).getByLabel("Phone (WhatsApp)").fill("12345"); await sBtn(page, "Save").click(); await expect(sheet(page)).toContainText("Check this phone number."); await sheet(page).getByLabel("Phone (WhatsApp)").fill("(876) 555 0142"); await sBtn(page, "Save").click();
  await expect(wa(page)).toHaveAttribute("href", /wa\.me\/18765550142\?/); await sBtn(page, "Close").click(); expect(odd).toBeTruthy();
  raw(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, sku, on_hand, low_stock_at, supplier_id, created_by, created_at) select ${lit(s.id)}, ${lit(s.shop)}, 'Long list part ' || g, 'new', 10, 'LL-' || g, 1, 5, ${lit(id)}, ${lit(s.owner.id)}, now() - interval '200 days' from generate_series(1, 311) g`);
  await page.reload(); await expect(page.getByText("Showing the 200 most urgent of 312")).toBeVisible(); await expect(total(page)).toContainText("200 parts"); await sendTo(page, "Señor & Co 🔧"); await expect(sheet(page)).toContainText("too long for a WhatsApp link"); await expect(wa(page)).toHaveCount(0); await expect(sBtn(page, "Copy")).toBeEnabled();
});

test("o9: copy, and a browser that won't", async ({ page, context }) => {
  only("phone", "desktop"); await context.grantPermissions(["clipboard-read", "clipboard-write"]); const { s } = await five(); await open(page, s.owner, "/reorder"); await sendTo(page, "Yard Battery and Oil"); const want = await text(page);
  await sBtn(page, "Copy").click(); await expect(sheet(page)).toContainText("Did you send it?"); expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "")).toBe(want); await sBtn(page, "Not yet").click();
  await page.evaluate(() => { Object.defineProperty(navigator.clipboard, "writeText", { value: () => Promise.reject(new Error("no")) }); }); await sBtn(page, "Copy").click(); await expect(sheet(page)).toContainText("Your browser didn't let us copy."); expect((await page.evaluate(() => getSelection()!.toString())).trim()).toBe(want); await look(page, "send-list-no-copy");
});

test("o11: someone else ordered first", async ({ page }) => {
  only("phone", "desktop"); await noWhatsApp(page); const { s, pads, plug } = await five(); const m = await s.join("Mia Manager", "manager"); await open(page, m, "/reorder"); await sendTo(page, "Kingston Auto Imports"); await goWhatsApp(page);
  await s.must("POST", "/reorder/ordered", { items: [{ itemId: pads, qty: 5 }] }); await sBtn(page, "Mark 2 parts as ordered").click(); await expect(sheet(page)).toContainText("1 part was already ordered by someone else."); expect([orderedQty(pads), orderedQty(plug)]).toEqual(["5", ""]);
  await sBtn(page, "Mark 1 part as ordered").click(); await expect(sheet(page)).toHaveCount(0); expect([orderedQty(pads), orderedQty(plug)]).toEqual(["5", "34"]);
});

test("o12, o17, o29: receive what was ordered, suppliers in Receive, staff, moves and its file", async ({ page }) => {
  only("phone", "desktop"); const { s, pads, kai } = await five(); const staff = await s.join("Sam Staff", "staff"); await s.must("POST", "/reorder/ordered", { items: [{ itemId: pads, qty: 17 }] });
  await open(page, s.owner, "/reorder?tab=ordered"); await btn(page, "Receive Front brake pads").click(); await expect(sheet(page).getByRole("textbox", { name: "How many arrived" })).toHaveValue("17"); await expect(sheet(page).getByLabel("Supplier")).toHaveValue(kai); await expect(sheet(page).getByPlaceholder("Invoice number")).toBeVisible(); await look(page, "receive-supplier");
  await sheet(page).getByRole("textbox", { name: "How many arrived" }).fill("10"); await sheet(page).locator('button[type="submit"]').click(); await expect(sheet(page)).toHaveCount(0); await expect(row(page, "Front brake pads")).toContainText("7 ordered"); expect(s.count(pads)).toBe(13);
  // A new supplier without leaving Receive; the name already there will do.
  await btn(page, "Receive Front brake pads").click(); await sheet(page).getByLabel("Supplier").selectOption("+"); const add = sheet(page).last(); await add.getByLabel("Name").fill("yard battery AND oil"); await add.getByRole("button", { name: "Save" }).click(); await expect(add).toContainText("You already have this supplier."); await look(page, "supplier-twin"); await add.getByRole("button", { name: "Use that one" }).click(); await expect(sheet(page).getByLabel("Supplier").locator("option:checked")).toHaveText("Yard Battery and Oil");
  await sheet(page).getByLabel("Supplier").selectOption("+"); await sheet(page).last().getByLabel("Name").fill("Brand New Parts"); await sheet(page).last().getByRole("button", { name: "Save" }).click(); await expect(sheet(page)).toHaveCount(1); await expect(sheet(page).getByLabel("Supplier").locator("option:checked")).toHaveText("Brand New Parts"); await expect(sheet(page).getByRole("textbox", { name: "How many arrived" })).toHaveValue("7");
  await sheet(page).locator('button[type="submit"]').click(); await expect(page.getByText("Nothing on order")).toBeVisible(); await look(page, "ordered-empty"); expect(s.count(pads)).toBe(20); expect(sql(`select s.name from partners.stock_item i join partners.supplier s on s.id = i.supplier_id where i.id = ${lit(pads)}`)).toBe("Brand New Parts");
  await page.goto("/moves?kind=received"); await expect(page.getByText(/From Brand New Parts/).first()).toBeVisible(); await look(page, "moves-supplier"); const [d] = await Promise.all([page.waitForEvent("download"), menu(page, "Download")]); const b = XLSX.read(readFileSync(await d.path())); const rows = XLSX.utils.sheet_to_json<string[]>(b.Sheets[b.SheetNames[0]], { header: 1 }); expect(rows[0].at(-1)).toBe("Supplier"); expect(rows[1][16]).toBe("Brand New Parts"); expect(rows[2][16]).toBe("Kingston Auto Imports");
  // Staff pick from the list, and can't add to it.
  await open(page, staff, `/stock/${pads}`); await expect(page.getByText("Brand New Parts").first()).toBeVisible(); await btn(page, "Receive").first().click(); await expect(sheet(page).getByLabel("Supplier").locator("option")).toHaveText(["No supplier", "Brand New Parts", "Kingston Auto Imports", "Yard Battery and Oil"]); await sheet(page).getByLabel("Supplier").selectOption(""); await sheet(page).locator('button[type="submit"]').click(); await expect(sheet(page)).toHaveCount(0); expect(s.count(pads)).toBe(21);
  expect(sql(`select supplier_id is null from partners.stock_move where stock_item_id = ${lit(pads)} order by created_at desc limit 1`)).toBe("t"); expect(sql(`select s.name from partners.stock_item i join partners.supplier s on s.id = i.supplier_id where i.id = ${lit(pads)}`)).toBe("Brand New Parts");
});

test("o14, o16: don't reorder, back on in Edit item, pick suppliers", async ({ page }) => {
  only("phone", "desktop"); const { s, yard, wiper, pads } = await five(); const bare = await part(s, { name: "Radiator cap", lowStockAt: 3 }, 1); await open(page, s.owner, "/reorder"); await expect(total(page)).toHaveText("6 parts · about J$194,800 · 1 with no cost");
  await menu(page, "Don't reorder this part", "Options for Front brake pads"); await toast(page, "Front brake pads won't be listed again"); await expect(row(page, "Front brake pads")).toHaveCount(0); await btn(page, "Undo").click(); await expect(row(page, "Front brake pads")).toHaveCount(1);
  await menu(page, "Don't reorder this part", "Options for Front brake pads"); await expect(row(page, "Front brake pads")).toHaveCount(0); await page.goto(`/stock/${pads}/edit`); const sw = page.getByRole("switch", { name: "Remind me to reorder" }); await expect(sw).toHaveAttribute("aria-checked", "false"); await sw.click(); await page.getByLabel("Supplier").selectOption(""); await look(page, "edit-reorder"); await btn(page, "Save").click(); await expect(page).toHaveURL(new RegExp(`${pads}$`));
  await page.goto("/reorder"); await expect(group(page, "No supplier yet")).toContainText("Front brake pads"); await btn(page, "Pick supplier").click(); await expect(sheet(page).getByRole("checkbox")).toHaveCount(3); await look(page, "pick-supplier"); await page.reload(); await expect(sheet(page).getByRole("checkbox")).toHaveCount(3); await sBtn(page, "Save").click(); await expect(sheet(page)).toContainText("Pick a supplier.");
  await sheet(page).getByRole("checkbox", { name: /Radiator cap/ }).uncheck(); await sheet(page).getByLabel("Supplier").selectOption({ label: "Yard Battery and Oil" }); await sBtn(page, "Save").click(); await toast(page, "Supplier saved"); await expect(group(page, "Yard Battery and Oil")).toContainText("Wiper blade 22 in"); await expect(group(page, "No supplier yet")).toContainText("Radiator cap");
  expect(sql(`select string_agg(coalesce(supplier_id::text, '-'), ',' order by name) from partners.stock_item where id in (${[wiper, pads, bare].map(lit)})`)).toBe(`${yard},-,${yard}`);
  await menu(page, "Change supplier", "Options for Wiper blade 22 in"); await expect(sheet(page).getByLabel("Supplier")).toHaveValue(yard); await sheet(page).getByLabel("Supplier").selectOption({ label: "Kingston Auto Imports" }); await sBtn(page, "Save").click(); await expect(group(page, "Kingston Auto Imports")).toContainText("Wiper blade 22 in");
  // Add item has both too.
  await page.goto("/stock/new"); await btn(page, "Not in the list, add without linking").click(); await page.getByLabel("Name", { exact: true }).fill("Odd clip"); await page.getByLabel("Price", { exact: true }).fill("200"); await page.getByLabel("Supplier").selectOption({ label: "Yard Battery and Oil" }); await page.getByRole("switch", { name: "Remind me to reorder" }).click(); await btn(page, "Next").click(); await btn(page, "Save item").click();
  await expect(page.getByText("Not linked to cars yet")).toBeVisible(); expect(sql(`select supplier_id || '|' || reorder_off from partners.stock_item where business_id = ${lit(s.id)} and name = 'Odd clip'`)).toBe(`${yard}|true`);
});

test("o15: suppliers: none, add, change, remove", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const cap = await part(s, { name: "Radiator cap", lowStockAt: 3 }, 1); await open(page, s.owner, "/reorder"); await menu(page, "Suppliers", "More actions"); await expect(page.getByText("No suppliers yet")).toBeVisible(); await look(page, "suppliers-none");
  await btn(page, "Add supplier").last().click(); await sBtn(page, "Save").click(); await expect(sheet(page)).toContainText("Enter a name."); await sheet(page).getByLabel("Name").fill("Kingston Auto Imports"); await sheet(page).getByLabel("Phone (WhatsApp)").fill("876-555-0142"); await sheet(page).getByLabel("Note").fill("Closed Saturdays"); await look(page, "supplier-new"); await sBtn(page, "Save").click(); await toast(page, "Supplier added");
  const id = sql(`select id from partners.supplier where business_id = ${lit(s.id)}`); await s.must("POST", "/moves", { kind: "received", itemId: cap, qty: 1, supplierId: id }); await page.reload(); await expect(page.locator("main")).toContainText(isPhone(page) ? /1 part · last delivery \d+ \w{3}/ : /876-555-0142/); await look(page, "suppliers");
  await btn(page, /Kingston Auto Imports/).click(); await expect(sheet(page).getByLabel("Note")).toHaveValue("Closed Saturdays"); await sheet(page).getByLabel("Note").fill("Closed Sundays"); await sBtn(page, "Save").click(); await toast(page, "Saved"); expect(sql(`select note from partners.supplier where id = ${lit(id)}`)).toBe("Closed Sundays");
  await btn(page, /Kingston Auto Imports/).click(); await sheet(page).getByRole("button", { name: "More actions" }).click(); await page.getByRole("menuitem", { name: "Remove supplier" }).click(); await expect(sheet(page)).toContainText("comes off 1 part"); await look(page, "supplier-remove"); await sBtn(page, "Remove supplier").click(); await toast(page, "Supplier removed"); await expect(page.getByText("No suppliers yet")).toBeVisible();
  await page.goto(`/stock/${cap}`); await expect(page.getByText(/From Kingston Auto Imports/).first()).toBeVisible();
});

test("o19: two shops: the list split by shop", async ({ page }) => {
  only("phone", "desktop"); const s = await store(); const two = await s.addShop("Spanish Town"); const id = await supplier(s, "Kingston Auto Imports", "876-555-0142"); await part(s, { name: "Spark plug", brand: "NGK", lowStockAt: 5, supplierId: id }, 1); await part(s, { name: "Spark plug", brand: "NGK", lowStockAt: 9, supplierId: id, shopId: two }, 1);
  await open(page, s.owner, "/reorder"); await expect(row(page, "Spark plug")).toHaveCount(2); await expect(row(page, "Spanish Town")).toHaveCount(1); await look(page, "reorder-two-shops"); await sendTo(page, "Kingston Auto Imports");
  expect(await text(page)).toBe(`Hi Kingston Auto Imports, ${s.name} would like to order:\n4 × Spark plug, NGK\nDeliver to: Main shop\n\n8 × Spark plug, NGK\nDeliver to: Spanish Town`); await sBtn(page, "Close").click();
  await btn(page, "Shop: All shops").click(); await page.getByRole("menuitem", { name: "Spanish Town" }).click(); await expect(row(page, "Spark plug")).toHaveCount(1); await expect(btn(page, "To order 1")).toBeVisible(); await expect(page).toHaveURL(/shop=/); await sendTo(page, "Kingston Auto Imports"); expect(await text(page)).not.toContain("Main shop");
});

test("o20, o22, o28: staff, made staff, paused, the morning switch", async ({ page }) => {
  only("phone", "desktop"); const { s } = await five(); const staff = await s.join("Sam Staff", "staff"); await open(page, staff, isPhone(page) ? "/more" : "/"); await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0); await expect(page.getByRole("button", { name: "Reorder", exact: true })).toHaveCount(0); await expect(page.getByRole("link", { name: "Reorder", exact: true })).toHaveCount(0); await page.goto("/"); await expect(page.getByText("Time to reorder")).toHaveCount(0);
  if (!isPhone(page)) await expect(page.getByRole("heading", { name: "Needs restocking" })).toBeVisible(); for (const p of ["/reorder", "/suppliers"]) { await page.goto(p); await expect(page.getByText("This page is for owners and managers")).toBeVisible(); }
  const m = await s.join("Mia Manager", "manager"); await open(page, m, "/reorder"); await menu(page, "Morning alerts"); const sw = sheet(page).getByRole("switch", { name: "Morning email" }); await expect(sw).toHaveAttribute("aria-checked", "false"); await look(page, "morning-email"); await sw.click(); await toast(page, "Morning email is on"); await expect(sw).toHaveAttribute("aria-checked", "true"); await page.reload(); await expect(sw).toHaveAttribute("aria-checked", "true"); await sw.click(); await toast(page, "Morning email is off"); await sBtn(page, "Done").click();
  sql(`update partners.member set role = 'staff' where user_id = ${lit(m.id)} and business_id = ${lit(s.id)}`); await btn(page, /^Ordered/).click(); await expect(page.getByText("This page is for owners and managers")).toBeVisible();
  sql(`update partners.business set status = 'suspended', status_reason = 'Checking' where id = ${lit(s.id)}`); await open(page, s.owner, "/reorder"); await expect(total(page)).toContainText("5 parts"); await expect(btn(page, "Send list to Kingston Auto Imports")).toBeDisabled(); await expect(btn(page, "Pick supplier")).toBeDisabled(); await look(page, "reorder-paused"); await page.goto("/suppliers"); await expect(btn(page, "Add supplier")).toBeDisabled();
});

test("o23: empty, couldn't load, offline", async ({ page, context }) => {
  only("phone", "desktop"); const s = await store(); await open(page, s.owner, "/reorder"); await expect(page.getByText("Nothing to reorder yet")).toBeVisible(); await look(page, "reorder-nothing-yet"); await btn(page, "Set low-stock levels").click(); await expect(page).toHaveURL(/\/stock/);
  const f = await five(); await open(page, f.s.owner, "/reorder"); await expect(total(page)).toContainText("5 parts"); await context.setOffline(true); await expect(btn(page, "Send list to Kingston Auto Imports")).toBeDisabled(); await expect(total(page)).toContainText("5 parts"); await look(page, "reorder-offline"); await context.setOffline(false); await expect(btn(page, "Send list to Kingston Auto Imports")).toBeEnabled();
  let fail = true; await page.route("**/functions/v1/partners/b/*/reorder?*", (r) => (fail ? r.fulfill({ status: 500, contentType: "application/json", body: '{"code":"server"}' }) : r.continue())); await page.goto("/reorder?cover=14"); const again = btn(page, "Try again"); await expect(again).toBeVisible({ timeout: 20000 }); await look(page, "reorder-failed"); fail = false; await again.click(); await expect(total(page)).toContainText("5 parts");
  await part(s, { name: "Plenty", lowStockAt: 1 }, 50); await open(page, s.owner, "/reorder"); await expect(page.getByText("Parts show here when they run low.")).toBeVisible();
});

test("o31: another business and signing out leave nothing behind", async ({ page }) => {
  only("phone"); const { s } = await five(); const two = await store(); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(two.id)}, ${lit(s.owner.id)}, 'manager', ${lit(two.owner.id)})`); await open(page, s.owner, `/reorder?business=${s.id}`); await amount(page, "Front brake pads").fill("99"); await amount(page, "Front brake pads").blur(); await expect(total(page)).toContainText("5 parts");
  await page.goto(`/reorder?business=${two.id}`); await expect(page.getByText("Nothing to reorder yet")).toBeVisible(); await expect(page.getByText("Front brake pads")).toHaveCount(0); expect(await page.evaluate(() => JSON.stringify(localStorage).includes("amounts"))).toBe(false);
});

test("o33: long names, large amounts, light", async ({ page }) => {
  const s = await store(); const id = await supplier(s, "The Very Long Named Importers and Distributors of Kingston Limited", "+44 20 7946 0958"); await part(s, { name: "Suspension control arm lower front left with ball joint and bushings", brand: "Mitsubishi Genuine Parts", partNumber: "MR-448-120-LONG-9", cost: 999999.99, lowStockAt: 5, supplierId: id }, 0, 4000); const cheap = await part(s, { name: "Fuse", lowStockAt: 5 }, 0);
  await page.emulateMedia({ colorScheme: "light" }); await open(page, s.owner, "/reorder"); await expect(total(page)).toContainText("2 parts"); await look(page, "reorder-long"); await sendTo(page, "The Very Long Named Importers and Distributors of Kingston Limited"); await look(page, "send-list-long"); await sBtn(page, "Close").click(); await page.goto("/suppliers"); await look(page, "suppliers-long");
  await s.must("POST", "/reorder/ordered", { items: [{ itemId: cheap, qty: 100000 }] }); await page.goto("/reorder?tab=ordered"); await expect(row(page, "Fuse")).toContainText("100,000 ordered"); await look(page, "ordered-long");
});

test("a18: Morning alerts on the website: no phone, then one; the switch works from here", async ({ page }) => {
  only("phone", "desktop"); const { s } = await five(); await open(page, s.owner, "/reorder"); await page.waitForTimeout(1000); await expect(sheet(page)).toHaveCount(0); await menu(page, "Morning alerts"); await expect(sheet(page).getByText("Sign in on the Android app to use this.")).toBeVisible(); const sw = sheet(page).getByRole("switch", { name: "Alert my phone" }); await expect(sw).toHaveCount(0); await expect(sBtn(page, "Send a test")).toHaveCount(0); await look(page, "morning-alerts-no-phone");
  expect((await call(s.owner, "POST", "/phones", { token: "web-check-" + s.id + "-".repeat(20), version: 5 })).status).toBe(200); await page.reload(); await expect(sw).toHaveAttribute("aria-checked", "false"); await sw.click(); await toast(page, "Phone alerts are on"); await expect(sw).toHaveAttribute("aria-checked", "true"); await expect(sBtn(page, "Send a test")).toHaveCount(0); await look(page, "morning-alerts-website"); expect(sql(`select morning_push from partners.member where user_id = ${lit(s.owner.id)}`)).toBe("t"); await page.context().setOffline(true); await expect(sw).toBeDisabled();
});

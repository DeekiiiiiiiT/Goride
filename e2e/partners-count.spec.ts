import { randomUUID } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import { as, btn, call, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Person, type Store } from "./partnersCheckHelpers";
import { camerasOn, ean, fakeCamera, hold } from "./partnersCamera";

/** Shelf count: plan §16.10. "c14" is scenario 14 there. Its figures, roles and races are proved in scripts/partners-api-checks.mjs. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const layer = (page: Page) => page.locator("[data-camera]");
const row = (page: Page, name: string | RegExp) => page.locator("main li, main tbody tr").filter({ hasText: name });
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const box = (page: Page) => sheet(page).getByRole("textbox");
const begin = async (s: Store, shop = s.shop) => (await s.must("POST", "/counts", { shopId: shop })).countId as string;
async function put(s: Store, who: Person, count: string, item: string, body: object) { const r = await call(who, "PUT", `/b/${s.id}/counts/${count}/parts/${item}`, { was: null, ...body }); if (r.status >= 300) throw new Error(JSON.stringify(r)); }
const qty = (count: string, item: string) => sql(`select qty from partners.stock_count_line where count_id = ${lit(count)} and stock_item_id = ${lit(item)}`);
const shelf = (id: string, name: string) => `/counts/${id}/shelf?name=${encodeURIComponent(name)}`;
/** No count of this business is out of step with its moves. */
const adds = (s: Store) => expect(sql(`select count(*) from partners.stock_item i where business_id = ${lit(s.id)} and on_hand <> (select coalesce(sum(qty_change), 0) from partners.stock_move m where m.stock_item_id = i.id and bucket = 'for_sale')`)).toBe("0");
const A = "Aisle 1, Bin 2";
/** Three parts on one shelf, one on another, one nowhere. */
async function few() {
  const s = await store(); const [pads, plug, filter, belt, clip] = await Promise.all([
    s.item({ name: "Front brake pads", brand: "Toyota", partNumber: "04465-52260", count: 14, cost: 3000, shelfSpot: A, barcode: ean("490000000999") }), s.item({ name: "Spark plug", brand: "NGK", count: 44, cost: 550, shelfSpot: "aisle 1,  bin 2", barcode: ean("490250516312") }),
    s.item({ name: "Oil filter", brand: "Denso", count: 9, cost: 700, shelfSpot: A }), s.item({ name: "Fan belt", brand: "Bando", count: 3, shelfSpot: "Aisle 1, Bin 10", sku: "BELT-3" }), s.item({ name: "Door clip", count: 5 })]);
  return { s, pads, plug, filter, belt, clip };
}
/** Done test 1: 48 parts, 43 counted. */
async function worked() {
  const s = await store(); const team = await s.join("Marcia Brown", "staff"); const mk = (o: Record<string, unknown>) => s.item(o);
  const [pads, plug, wiper, bulb, filter, ...rest] = await Promise.all([
    mk({ name: "Front brake pads", brand: "Toyota", count: 14, cost: 3000, shelfSpot: A }), mk({ name: "Spark plug", brand: "NGK", count: 44, cost: 550, shelfSpot: A }), mk({ name: "Wiper blade 22 in", brand: "Bosch", count: 2, cost: 900, shelfSpot: A }), mk({ name: "Headlight bulb H4", brand: "Philips", count: 5, cost: 800, shelfSpot: A }), mk({ name: "Oil filter", brand: "Denso", count: 9, cost: 700, shelfSpot: A }),
    ...Array.from({ length: 43 }, (_, i) => mk({ name: `Part ${String(i + 1).padStart(2, "0")}`, brand: "Gates", count: 3, cost: 500, shelfSpot: i < 3 ? A : i < 15 ? "Aisle 1, Bin 1" : i < 30 ? "Aisle 2, Bin 1" : null }))]);
  const id = await begin(s);
  await Promise.all([put(s, team, id, pads, { set: 12 }), put(s, team, id, plug, { set: 40 }), put(s, team, id, wiper, { set: 0 }), put(s, team, id, bulb, { set: 6 }), put(s, team, id, filter, { set: 8 }), ...rest.slice(0, 38).map((i) => put(s, team, id, i, { set: 3 }))]);
  await s.sell([[pads, 1]]); await s.must("POST", "/moves", { kind: "correction", itemId: filter, expected: 9, qty: 8, reason: "Counted again" });
  return { s, team, id, pads, plug, wiper, bulb, filter, rest };
}

test("c11, c12, c13: start one, find it again from every way in, and the shelves in order", async ({ page }) => {
  const { s } = await few(); await open(page, s.owner);
  if (isPhone(page)) { await page.goto("/more"); await look(page, "count-more"); await btn(page, "Shelf count").click(); } else { await page.goto("/stock"); await btn(page, "More actions").first().click(); await look(page, "count-stock-menu"); await page.getByRole("menuitem", { name: "Shelf count" }).click(); }
  await expect(page).toHaveURL(/\/counts$/); await expect(page.getByText("No count running")).toBeVisible(); await look(page, "count-none");
  await btn(page, "About Before you start").or(btn(page, "Before you start")).first().click(); await expect(page.getByText("Put away deliveries and record every sale before you start.")).toBeVisible(); await page.keyboard.press("Escape");
  await btn(page, "Start a count").click(); await expect(page.getByText("5 left to count")).toBeVisible(); await expect(page.getByText(/Started .* by Olive/)).toBeVisible();
  await expect(page.locator("main li button, main tbody tr button")).toHaveCount(3); const names = await page.locator("main li button, main tbody tr button").allInnerTexts(); expect(names.map((n) => /Aisle 1, Bin 2|Aisle 1, Bin 10|No shelf spot/.exec(n)?.[0])).toEqual([A, "Aisle 1, Bin 10", "No shelf spot"]); await look(page, "count-running");
  await page.goto("/"); const home = page.getByRole("link", { name: /Shelf count · 0 of 5 parts/ }); await expect(home).toBeVisible(); await look(page, "count-home"); await home.click(); await expect(page).toHaveURL(/\/counts$/);
  // Someone else started one meanwhile: this screen shows theirs.
  const other = await store(); await other.item({}); const p2 = await as(page, other.owner, "/counts"); await expect(p2.getByText("No count running")).toBeVisible(); await begin(other); await btn(p2, "Start a count").click(); await toast(p2, /already/i); await expect(p2.getByText("1 left to count")).toBeVisible(); await p2.context().close();
});

test("c11: a count in each of two shops", async ({ page }) => {
  only("phone", "desktop"); const { s } = await few(); const two = await s.addShop("Second shop"); await s.item({ shopId: two, name: "Tail lamp" }); await begin(s); await begin(s, two); await open(page, s.owner, "/counts"); await expect(page.getByText("5 left to count")).toBeVisible();
  if (isPhone(page)) { await expect(page.getByText("Main shop")).toBeVisible(); await page.goto("/stock"); } await btn(page, /^Shop:/).first().click(); await page.getByRole("menuitem", { name: "Second shop" }).click(); if (isPhone(page)) await page.goto("/counts"); await expect(page.getByText("1 left to count")).toBeVisible(); await expect(row(page, "All parts")).toBeVisible();
});

test("c14: count a shelf by tapping: 0, change, add more, back to not counted, shelf done", async ({ page }) => {
  const { s, pads, plug, filter } = await few(); sql(`update partners.stock_item set faulty_on_hand = 1 where id = ${lit(pads)}`); const id = await begin(s); await open(page, s.owner, "/counts"); await row(page, A).getByRole("button").first().click();
  await expect(page).toHaveURL(/shelf\?name=/); await expect(page.getByText("0 of 3 counted").first()).toBeVisible(); await expect(page.locator("main")).not.toContainText(/\b44\b/); await expect(row(page, "Front brake pads")).toContainText("1 faulty. Don't count it."); await look(page, "count-shelf-start");
  if (isPhone(page)) {
    await row(page, "Front brake pads").getByRole("button").click(); await expect(sBtn(page, "Save")).toBeDisabled(); await expect(sheet(page)).toContainText("1 faulty. Don't count it."); await expect(sheet(page)).not.toContainText("14"); await look(page, "count-part"); await box(page).fill("12"); await sBtn(page, "Save").click();
    await expect(group(page, "Counted 1")).toContainText("Front brake pads"); await row(page, "Spark plug").getByRole("button").click(); await sBtn(page, /more$/).click(); await sBtn(page, /less$/).click(); await expect(box(page)).toHaveValue("0"); await sBtn(page, "Save").click();
  } else {
    await page.getByLabel("How many Front brake pads").fill("12"); await page.keyboard.press("Enter"); await expect(group(page, "Counted 1")).toContainText("Front brake pads"); await expect(page.locator("[data-count-box]:focus")).toHaveCount(1);
    await page.getByLabel("How many Spark plug").fill("0"); await page.keyboard.press("Tab");
  }
  await expect(group(page, "Counted 2")).toContainText("Spark plug"); await expect(group(page, "To count 1")).toContainText("Oil filter"); await expect.poll(() => [qty(id, pads), qty(id, plug)]).toEqual(["12", "0"]); await expect(row(page, "Front brake pads")).toContainText(/Olive/); await look(page, "count-shelf");
  const again = async () => { const r = row(page, "Front brake pads"); await r.getByRole("button").last().click(); await expect(sheet(page)).toContainText("Counted 12"); };
  await again(); await look(page, "count-part-again"); await box(page).fill("3"); await expect(sheet(page)).toContainText("That makes 15"); await sBtn(page, "Save").click(); await expect(row(page, "Front brake pads")).toContainText("15");
  await row(page, "Front brake pads").getByRole("button").last().click(); await sBtn(page, "Change it").click(); await box(page).fill("12"); await sBtn(page, "Save").click(); await expect(row(page, "Front brake pads")).toContainText("12");
  await again(); await btn(page, "More actions").last().click(); await page.getByRole("menuitem", { name: "Back to not counted" }).click(); await toast(page, "Back to not counted"); await expect(group(page, "To count 2")).toContainText("Front brake pads"); expect(qty(id, pads)).toBe("");
  // None left: names them, then the shelf is done.
  await btn(page, "None left: 2 parts").click(); await expect(sheet(page)).toContainText("Set these 2 to 0?"); await expect(sheet(page)).toContainText("Oil filter"); await look(page, "count-none-left");
  await put(s, s.owner, id, filter, { set: 9 }); await sBtn(page, "Set to 0").click(); await toast(page, "1 set to 0. 1 counted meanwhile stays."); expect(qty(id, filter)).toBe("9"); expect(qty(id, pads)).toBe("0");
  await expect(page.getByText("Shelf done")).toBeVisible(); await look(page, "count-shelf-done"); await btn(page, "Next shelf").click(); await expect(page).toHaveURL(/Bin%2010|Bin\+10/); await expect(row(page, "Fan belt")).toBeVisible();
  await page.goto("/counts"); await expect(row(page, A)).toContainText(isPhone(page) ? "3 of 3" : "check_circle"); await expect(row(page, A).getByText("check_circle")).toBeVisible();
});

test("c15: counting with the camera", async ({ page }) => {
  only("phone"); test.setTimeout(90_000); const { s, pads, plug, belt } = await few(); const id = await begin(s); await fakeCamera(page); await open(page, s.owner, shelf(id, A)); await btn(page, "Scan a part").click(); await expect(layer(page).getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 });
  const n = (name: string) => layer(page).getByRole("textbox", { name: `Count ${name}` }); const away = async () => { await hold(page); await page.waitForTimeout(2700); };
  await hold(page, ean("490000000999")); await expect(n("Front brake pads")).toHaveValue("1"); await look(page, "count-camera"); await away(); await hold(page, ean("490000000999")); await expect(n("Front brake pads")).toHaveValue("2"); await away(); await hold(page, ean("490000000999")); await expect(n("Front brake pads")).toHaveValue("3");
  await hold(page, ean("490250516312")); await expect(n("Spark plug")).toHaveValue("1"); await expect.poll(() => qty(id, pads)).toBe("3"); await n("Spark plug").fill("44"); await expect.poll(() => qty(id, plug)).toBe("44");
  await hold(page, "BELT-3"); await expect(n("Fan belt")).toHaveValue("1"); await expect(layer(page)).toContainText("Kept on Aisle 1, Bin 10"); await expect(layer(page)).not.toContainText("44");
  // Already counted: asks before anything is added.
  await hold(page, ean("490000000999")); await expect(layer(page).getByText("Counted already: 3")).toBeVisible(); await look(page, "count-camera-again"); await layer(page).getByRole("button", { name: "Add to 3" }).click(); await expect(layer(page)).toContainText("1 more makes 4"); await expect.poll(() => qty(id, pads)).toBe("4"); expect(qty(id, belt)).toBe("1");
  await hold(page, ean("999999999999")); await expect(layer(page).getByText("No match")).toBeVisible(); await expect(layer(page).getByRole("button", { name: "Add item" })).toBeVisible(); await layer(page).getByRole("button", { name: "Search stock" }).click(); await expect(sheet(page).getByRole("searchbox")).toHaveValue(ean("999999999999")); await expect.poll(() => camerasOn(page)).toBe(0);
  await sheet(page).getByRole("searchbox").fill("belt"); await sheet(page).getByText("Fan belt").click(); await expect(sheet(page)).toContainText("Counted 1"); await box(page).fill("2"); await sBtn(page, "Save").click(); await expect(sheet(page)).toContainText("Fan belt: 3"); await sBtn(page, "Done").click(); await expect.poll(() => qty(id, belt)).toBe("3");
  // Closing straight after a scan still saves it; a new part comes back to the count.
  await btn(page, "Scan a part").click(); await hold(page, ean("490000000999")); await layer(page).getByRole("button", { name: "Start again" }).click(); await layer(page).getByRole("button", { name: "Done" }).click(); await expect.poll(() => qty(id, pads)).toBe("1");
  await btn(page, "Scan a part").click(); await hold(page, ean("999999999999")); await layer(page).getByRole("button", { name: "Add item" }).click(); await expect(page).toHaveURL(/\/stock\/new/); await page.goBack(); await expect(page).toHaveURL(/\/counts\/.*shelf/);
});

test("c15: a computer counts with a USB scanner or by typing", async ({ page }) => {
  only("desktop"); const { s, belt } = await few(); const id = await begin(s); await open(page, s.owner, "/counts"); await btn(page, "Scan a part").click(); await expect(sheet(page).getByRole("searchbox")).toBeFocused(); await page.keyboard.type("BELT-3"); await page.keyboard.press("Enter");
  await expect(sheet(page)).toContainText("Kept on Aisle 1, Bin 10"); await expect(box(page)).toBeFocused(); await page.keyboard.type("3"); await page.keyboard.press("Enter"); await expect(sheet(page)).toContainText("Fan belt: 3"); await expect(sheet(page).getByRole("searchbox")).toBeFocused(); expect(qty(id, belt)).toBe("3"); await look(page, "count-usb");
});

test("c16, c18: adding after a sale asks for all of them; two people on the same part are asked, never added", async ({ page }) => {
  only("phone", "desktop"); const { s, pads, plug } = await few(); const team = await s.join("Marcia Brown", "staff"); const id = await begin(s); await put(s, s.owner, id, pads, { set: 12 }); await open(page, s.owner, shelf(id, A)); await expect(group(page, "Counted 1")).toBeVisible();
  await s.sell([[pads, 1]]); await row(page, "Front brake pads").getByRole("button").last().click(); await box(page).fill("2"); await sBtn(page, "Save").click(); await expect(sheet(page)).toContainText("This part's stock changed since you counted it. Count all of them again."); await sBtn(page, "Count again").click(); await box(page).fill("13"); await sBtn(page, "Save").click(); await expect.poll(() => qty(id, pads)).toBe("13");
  const type = async (v: string) => { if (isPhone(page)) { await row(page, "Spark plug").getByRole("button").click(); await expect(box(page)).toBeVisible(); await put(s, team, id, plug, { set: 12 }); await box(page).fill(v); await sBtn(page, "Save").click(); } else { await put(s, team, id, plug, { set: 12 }); await page.getByLabel("How many Spark plug").fill(v); await page.keyboard.press("Enter"); } };
  await type("10"); await expect(sheet(page)).toContainText("Someone counted this one already: 12."); await look(page, "count-conflict"); expect(qty(id, plug)).toBe("12"); await sBtn(page, "Replace with 10").click(); await expect.poll(() => qty(id, plug)).toBe("10");
  await expect(row(page, "Spark plug")).toContainText("Olive"); await put(s, team, id, plug, { set: 15, was: 10 }); await row(page, "Spark plug").getByRole("button").last().click(); await expect(sheet(page)).toContainText(/Counted 1[05]/); await sBtn(page, "Cancel").click();
});

test("c19, c20: kept for the next day, and through a dropped connection", async ({ page, context }) => {
  only("phone"); const { s, pads, plug, filter } = await few(); const id = await begin(s); await open(page, s.owner, shelf(id, A)); await expect(group(page, "To count 3")).toBeVisible();
  const save = async (name: string, v: string) => { await row(page, name).getByRole("button").click(); await box(page).fill(v); await sBtn(page, "Save").click(); };
  await row(page, "Front brake pads").getByRole("button").click(); await expect(box(page)).toBeVisible(); await context.setOffline(true); await box(page).fill("12"); await sBtn(page, "Save").click(); await toast(page, /Kept on this device/); await expect(row(page, "Front brake pads")).toContainText("Not saved yet"); await look(page, "count-not-saved"); expect(qty(id, pads)).toBe("");
  await context.setOffline(false); await expect.poll(() => qty(id, pads), { timeout: 20_000 }).toBe("12"); await expect(row(page, "Front brake pads")).not.toContainText("Not saved yet");
  // Sent, but the answer got lost: the same number again, never twice.
  await save("Spark plug", "40"); await expect.poll(() => qty(id, plug)).toBe("40"); let lost = 0; await page.route("**/parts/*", async (r) => { if (r.request().method() === "PUT" && !lost++) { await r.fetch(); await r.abort(); } else await r.continue(); });
  await row(page, "Spark plug").getByRole("button").click(); await box(page).fill("4"); await sBtn(page, "Save").click(); await toast(page, /Kept on this device/); await expect(row(page, "Spark plug")).not.toContainText("Not saved yet", { timeout: 20_000 }); expect(qty(id, plug)).toBe("44"); await page.unroute("**/parts/*");
  // Someone counted it while this phone was cut off.
  await row(page, "Oil filter").getByRole("button").click(); await expect(box(page)).toBeVisible(); await context.setOffline(true); await box(page).fill("8"); await sBtn(page, "Save").click(); await expect(row(page, "Oil filter")).toContainText("Not saved yet"); await put(s, s.owner, id, filter, { set: 9 });
  await page.goto("about:blank").catch(() => undefined); await context.setOffline(false); await page.goto(shelf(id, A)); await expect(row(page, "Oil filter")).toContainText("Someone counted this one already: 9.", { timeout: 20_000 }); await row(page, "Oil filter").getByRole("button").click(); await sBtn(page, "Use 9").click(); await expect(group(page, "Counted 3")).toContainText("Oil filter"); expect(qty(id, filter)).toBe("9");
  // Another business in between, or signing out, keeps what wasn't sent; it goes out on coming back.
  await row(page, "Oil filter").getByRole("button").click(); await expect(sheet(page)).toContainText("Counted 9"); await context.setOffline(true); await box(page).fill("1"); await sBtn(page, "Save").click(); await expect(row(page, "Oil filter")).toContainText("Not saved yet"); await page.goto("about:blank").catch(() => undefined); await context.setOffline(false); const o = await store(); await open(page, o.owner); await expect(page.getByText(o.name).first()).toBeVisible(); expect(qty(id, filter)).toBe("9"); await open(page, s.owner); await expect.poll(() => qty(id, filter), { timeout: 20_000 }).toBe("10");
  sql(`update partners.stock_count set started_at = now() - interval '1 day' where id = ${lit(id)}; update partners.stock_count_line set counted_at = now() - interval '1 day' where count_id = ${lit(id)}`); await page.goto("/counts"); await expect(page.getByText("2 left to count")).toBeVisible();
});

test("c21, c24, c27, c29: the worked example, finished, undone and opened later", async ({ page }) => {
  test.setTimeout(90_000); const { s, id, pads, plug, wiper, bulb, filter } = await worked(); await open(page, s.owner, "/counts"); await expect(page.getByText("5 left to count")).toBeVisible(); await look(page, "count-ring"); await btn(page, "Check and finish").click();
  const missing = group(page, "Missing"), extra = group(page, "Extra"); await expect(missing).toContainText("8"); await expect(missing).toContainText("about J$10,000"); await expect(extra).toContainText("1"); await expect(extra).toContainText("about J$800"); await expect(page.getByText("38 the same · 5 not counted")).toBeVisible();
  await expect(btn(page, "Different 4")).toHaveAttribute("aria-pressed", "true"); await expect(btn(page, "Count again 1")).toBeVisible(); await expect(btn(page, "Not counted 5")).toBeVisible();
  await expect(row(page, /brake|Spark|Wiper|bulb/)).toHaveCount(4); await expect(row(page, "Front brake pads")).toContainText("1 sold since. Will be 11."); await expect(row(page, "Front brake pads")).toContainText("−2"); await expect(row(page, "Headlight bulb")).toContainText("+1"); await expect(row(page, "Spark plug")).toContainText("J$2,200"); await look(page, "count-check");
  await btn(page, "Count again 1").click(); await expect(row(page, "Oil filter")).toContainText("corrected"); await look(page, "count-check-again"); await btn(page, "Not counted 5").click(); await expect(row(page, /^.*Part \d\d/)).toHaveCount(5); await page.reload(); await expect(btn(page, "Not counted 5")).toHaveAttribute("aria-pressed", "true"); await look(page, "count-check-left");
  await btn(page, "Finish count").click(); await expect(sheet(page)).toContainText("Change 4 counts? 1 part to count again and 5 not counted stay as they are."); await look(page, "count-finish"); await sBtn(page, "Finish count").click(); await toast(page, "Count finished · 4 changed"); await expect(btn(page, "Finish count")).toHaveCount(0); await expect(page.getByText(/Finished .* by Olive/)).toBeVisible();
  expect([pads, plug, wiper, bulb, filter].map(s.count)).toEqual([11, 40, 0, 6, 8]); expect(sql(`select count(*) from partners.stock_move where count_id = ${lit(id)}`)).toBe("4"); adds(s);
  await page.goto("/counts"); await expect(row(page, /43 counted · 4 different/)).toBeVisible(); await look(page, "count-earlier"); await row(page, /43 counted/).getByRole("button").click(); await expect(row(page, "Spark plug")).toContainText("−4"); await expect(row(page, "Spark plug").getByRole("button")).toHaveCount(0); await look(page, "count-finished");
  await page.goto("/moves"); const m = page.locator("main").getByText(/Shelf count/).first(); await expect(m).toBeVisible(); await look(page, "count-moves");
  await page.locator("main li, main tbody tr").filter({ hasText: "Spark plug" }).filter({ hasText: "Shelf count" }).getByRole("button").last().click(); await page.getByRole("menuitem", { name: "Undo this move" }).click(); await sheet(page).getByRole("textbox").fill("Found four more"); await sBtn(page, "Undo move").click(); await expect.poll(() => s.count(plug)).toBe(44); adds(s);
  await page.locator("main li, main tbody tr").filter({ hasText: "Front brake pads" }).filter({ hasText: "Shelf count" }).getByRole("button").last().click(); await page.getByRole("menuitem", { name: "See the shelf count" }).click(); await expect(group(page, "Missing")).toBeVisible(); await expect(row(page, "Spark plug")).toContainText("Undone");
});

test("c23, c26, c33: count it again from the check page; someone counts meanwhile; no cost", async ({ page }) => {
  only("phone", "desktop"); const { s, pads, plug, filter, belt, clip } = await few(); const id = await begin(s); for (const [i, n] of [[pads, 10], [belt, 1], [clip, 2], [plug, 0]] as const) await put(s, s.owner, id, i, { set: n }); await s.sell([[pads, 5]]); await open(page, s.owner, `/counts/${id}/check`);
  await expect(group(page, "Missing")).toContainText("2 with no cost"); await expect(row(page, "Fan belt")).toContainText("No cost"); await btn(page, "Finish count").click(); await expect(sheet(page)).toContainText("Change 4 counts? 1 not counted stays as it is."); await put(s, s.owner, id, filter, { set: 9 }); await sBtn(page, "Finish count").click(); await toast(page, "Someone counted more parts. Check again."); await expect(btn(page, "Not counted 0")).toBeVisible(); expect(s.count(plug)).toBe(44);
  await btn(page, "Different 4").click(); await row(page, "Fan belt").getByRole("button").last().click(); await sBtn(page, "Change it").click(); await box(page).fill("3"); await sBtn(page, "Save").click(); await expect(btn(page, "Different 3")).toBeVisible();
  // It would go below 0: left alone.
  await s.sell([[clip, 4]]); await page.reload(); await btn(page, "Count again 1").click(); await expect(row(page, "Door clip")).toContainText("It would go below 0."); await btn(page, "Finish count").click(); await sBtn(page, "Finish count").click(); await toast(page, "Count finished · 2 changed"); expect(s.count(clip)).toBe(1); adds(s);
});

test("c28, c29: throwing a count away changes nothing; an open screen is told", async ({ page }) => {
  const { s, pads } = await few(); const id = await begin(s); await put(s, s.owner, id, pads, { set: 1 }); await open(page, s.owner, "/counts"); const p2 = await as(page, s.owner, shelf(id, A)); await expect(group(p2, "To count 2")).toBeVisible();
  await menu(page, "Throw away this count"); await expect(sheet(page)).toContainText("1 counted part will be lost. Your stock won't change."); await look(page, "count-throw-away"); await sBtn(page, "Throw away").click(); await toast(page, "Count thrown away"); await expect(page.getByText("No count running")).toBeVisible(); await expect(row(page, /Thrown away by Olive/)).toBeVisible(); expect(s.count(pads)).toBe(14); expect(sql(`select count(*) from partners.stock_move where business_id = ${lit(s.id)} and kind = 'correction'`)).toBe("0");
  if (isPhone(p2)) { await row(p2, "Spark plug").getByRole("button").click(); await box(p2).fill("4"); await sBtn(p2, "Save").click(); } else { await p2.getByLabel("How many Spark plug").fill("4"); await p2.keyboard.press("Enter"); }
  await toast(p2, "This count was thrown away."); await expect(p2.getByText("This count was thrown away").first()).toBeVisible(); await btn(p2, "Go to Shelf count").click(); await expect(p2.getByText("No count running")).toBeVisible(); await p2.context().close();
});

test("c30: staff count, and see nothing of the app's numbers", async ({ page }) => {
  const { s, id } = await worked(); const staff = await s.join("Sam Staff", "staff"); const bodies: string[] = []; page.on("response", async (r) => { if (/\/counts|\/shelves|\/labels/.test(r.url())) bodies.push(await r.text().catch(() => "")); });
  await open(page, staff, "/counts"); await expect(page.getByText("5 left to count")).toBeVisible(); await expect(btn(page, "Check and finish")).toHaveCount(0); await expect(page.locator("header, main").getByRole("button", { name: "More actions" })).toHaveCount(0); await look(page, "count-staff"); await row(page, "No shelf spot").getByRole("button").first().click(); await expect(page.getByRole("heading", { name: /To count 5/ })).toBeVisible();
  await page.goto(`/counts/${id}/check`); await expect(btn(page, "Finish count")).toHaveCount(0); await expect(page.getByText("about J$")).toHaveCount(0); expect(bodies.length).toBeGreaterThan(1); expect(bodies.join()).not.toMatch(/"(expected|had|diff|different|cost|missing|onHand)"/);
});

test("c32: the worker's screens while suspended, correcting and closing during a count", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await few(); const id = await begin(s); await open(page, s.owner, `/stock/${pads}`); await btn(page, /Correct count|Correct the count/).first().or(btn(page, "More actions").first()).first().click(); const m = page.getByRole("menuitem", { name: /Correct/ }); if (await m.count()) await m.click(); await expect(sheet(page)).toContainText("This shop is being counted."); await look(page, "count-correct"); await page.keyboard.press("Escape");
  sql(`update partners.business set status = 'suspended', status_reason = 'Checking stock' where id = ${lit(s.id)}`); await page.goto(shelf(id, A)); await expect(btn(page, "Scan a part")).toBeDisabled(); await expect(btn(page, /None left/)).toBeDisabled(); if (isPhone(page)) { await row(page, "Oil filter").getByRole("button").click(); await box(page).fill("9"); await expect(sBtn(page, "Save")).toBeDisabled(); } else await expect(page.getByLabel("How many Oil filter")).toBeDisabled();
  await page.goto(`/counts/${id}/check`); await expect(btn(page, "Finish count")).toBeDisabled(); sql(`update partners.business set status = 'approved', status_reason = null where id = ${lit(s.id)}`);
  const two = await s.addShop("Second shop"); const t = await s.item({ shopId: two, count: 1 }); await begin(s, two); await s.must("POST", "/sales", { shopId: two, lines: [{ itemId: t, qty: 1, price: 1500 }] }); await page.goto(`/shops/${two}`); await btn(page, /Close (this )?shop/).or(btn(page, "More actions")).first().click(); const c = page.getByRole("menuitem", { name: /Close/ }); if (await c.count()) await c.click(); await expect(sheet(page)).toContainText("The count that's running will be thrown away."); await sBtn(page, /^Close/).last().click(); await expect.poll(() => sql(`select status from partners.stock_count where location_id = ${lit(two)}`)).toBe("thrown_away");
});

test("c34: empty, couldn't load, offline", async ({ page, context }) => {
  only("phone", "desktop"); const s = await store(); await open(page, s.owner, "/counts"); await btn(page, "Start a count").click(); await expect(page.getByText("No stock to count")).toBeVisible(); await look(page, "count-no-stock");
  await s.item({ count: 4 }); await btn(page, "Start a count").click(); await row(page, "All parts").getByRole("button").first().click(); await expect(page.getByRole("heading", { name: "All parts" })).toBeVisible(); await page.goto("/counts"); await btn(page, "Check and finish").click(); await expect(page.getByText("Nothing counted yet")).toBeVisible(); await expect(btn(page, "Finish count")).toBeDisabled(); await look(page, "count-nothing-yet");
  const id = /counts\/([^/]+)/.exec(page.url())![1]; const it = sql(`select id from partners.stock_item where business_id = ${lit(s.id)}`); await put(s, s.owner, id, it, { set: 4 }); await page.reload(); await expect(page.getByText("Everything matches")).toBeVisible(); await look(page, "count-matches"); await btn(page, "Finish count").click(); await expect(sheet(page)).toContainText("No counts to change."); await sBtn(page, "Finish count").click(); await toast(page, "Count finished · nothing changed");
  await page.goto(`/counts/${randomUUID()}/check`); await expect(page.locator("main")).toContainText(/find|gone|isn't/i); await page.goto("/counts/nonsense/shelf"); await expect(page.locator("main")).toContainText(/find|gone|isn't|load/i);
  await page.route("**/counts?**", (r) => r.abort()); await page.goto("/counts"); await expect(btn(page, "Try again")).toBeVisible({ timeout: 20_000 }); await look(page, "count-failed"); await page.unroute("**/counts?**"); await btn(page, "Try again").click(); await expect(page.getByText("No count running")).toBeVisible(); await context.setOffline(true); await expect(page.getByText(/You're offline/).first()).toBeVisible(); await expect(btn(page, "Start a count")).toBeDisabled();
});

test("c37: long names, large amounts, light", async ({ page }) => {
  const s = await store(); const long = "Heavy duty front suspension lower control arm bushing and ball joint kit for Toyota Hiace"; const a = await s.item({ name: long, brand: "Original Equipment Manufacturing Company of Japan", partNumber: "48069-29225-XX-LEFT-HAND", count: 0, cost: 99999, shelfSpot: "Back store room, long shelf, bin 20000" }); await s.must("POST", "/moves", { kind: "received", itemId: a, qty: 90000, cost: 99999 }); const b = await s.item({ name: "Wheel nut", count: 500, cost: 20000, shelfSpot: "A1" }); const id = await begin(s); await put(s, s.owner, id, a, { set: 5 }); await put(s, s.owner, id, b, { set: 1 });
  await open(page, s.owner); await page.evaluate(() => localStorage.setItem("partners-theme", "light")); await page.goto("/counts"); await expect(page.getByText("Every part is counted")).toBeVisible(); await look(page, "count-long"); await page.goto(`/counts/${id}/check`); await expect(page.getByText("Big difference").first()).toBeVisible(); await look(page, "count-check-long"); await page.goto(shelf(id, "Back store room, long shelf, bin 20000")); await expect(page.getByText("Shelf done")).toBeVisible(); await look(page, "count-shelf-long");
});

test("c16, c18, c20: a refused \"add more\" keeps the whole number; a late number isn't held against stock that moved", async ({ page, context }) => {
  only("phone"); const { s, pads, plug } = await few(); const team = await s.join("Marcia Brown", "staff"); const id = await begin(s); await put(s, s.owner, id, plug, { set: 40 }); await open(page, s.owner, shelf(id, A)); await expect(group(page, "Counted 1")).toBeVisible();
  await row(page, "Spark plug").getByRole("button").click(); await expect(sheet(page)).toContainText("Counted 40"); await put(s, team, id, plug, { set: 44, was: 40 }); await box(page).fill("5"); await sBtn(page, "Save").click(); await expect(sheet(page)).toContainText("You counted 45."); await sBtn(page, "Replace with 45").click(); await expect.poll(() => qty(id, plug)).toBe("45");
  await row(page, "Front brake pads").getByRole("button").click(); await expect(box(page)).toBeVisible(); await context.setOffline(true); await box(page).fill("14"); await sBtn(page, "Save").click(); await toast(page, /Kept on this device/); await s.sell([[pads, 1]]); await page.waitForTimeout(300); await context.setOffline(false);
  await expect(row(page, "Front brake pads")).toContainText("This part's stock changed since you counted it.", { timeout: 20_000 }); expect(qty(id, pads)).toBe(""); await page.goto("/counts"); await expect(page.getByText("1 number not saved yet")).toBeVisible(); await look(page, "count-unsaved"); await page.goto(`/counts/${id}/check`); await btn(page, "Sort out Front brake pads").click();
  await sBtn(page, "Count again").click(); await box(page).fill("13"); await sBtn(page, "Save").click(); await expect.poll(() => qty(id, pads)).toBe("13"); await expect(page.getByText("not saved yet")).toHaveCount(0);
});

test("c20, c21, c24: a count that ends while numbers wait says so; finishing from Not counted shows what changed", async ({ page, context }) => {
  const { s, pads } = await few(); const id = await begin(s); await put(s, s.owner, id, pads, { set: 12 });
  if (isPhone(page)) {
    await open(page, s.owner, shelf(id, A)); await row(page, "Spark plug").getByRole("button").click(); await expect(box(page)).toBeVisible(); await context.setOffline(true); await box(page).fill("4"); await sBtn(page, "Save").click(); await toast(page, /Kept on this device/); await s.must("DELETE", `/counts/${id}`); await context.setOffline(false);
    await toast(page, "This count was thrown away. 1 number you counted wasn't saved."); return;
  }
  await open(page, s.owner, `/counts/${id}/check`); await btn(page, "Not counted 4").click(); await btn(page, "Finish count").click(); await sBtn(page, "Finish count").click(); await toast(page, "Count finished · 1 changed"); await expect(btn(page, "Different 1")).toHaveAttribute("aria-pressed", "true"); await expect(row(page, "Front brake pads")).toContainText("−2"); await expect(page.getByText("Every part is counted")).toHaveCount(0);
});

test("c17: none left on a shelf with more than 200 parts", async ({ page }) => {
  only("desktop"); const { s } = await few(); sql(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, sku, created_by) select ${lit(s.id)}, ${lit(s.shop)}, 'Extra ' || lpad(g::text, 3, '0'), 'new', 10, 'EX-' || g, ${lit(s.owner.id)} from generate_series(1, 230) g`);
  const id = await begin(s); await open(page, s.owner, `/counts/${id}/shelf`); const more = btn(page, /^(Show|Load) more/); await more.click(); await expect(btn(page, "None left: 200 parts")).toBeVisible(); await more.click(); await expect(more).toHaveCount(0); await btn(page, "None left: 200 parts").click(); await sBtn(page, "Set to 0").click(); await toast(page, "200 set to 0"); await expect(group(page, "To count 31")).toBeVisible();
});

test("c15, c18: a scan refused after the camera closed says so; scanned again, it starts from the saved number", async ({ page }) => {
  only("phone"); test.setTimeout(90_000); const { s, pads } = await few(); const team = await s.join("Marcia Brown", "staff"); const id = await begin(s); await fakeCamera(page); await open(page, s.owner, "/counts"); await btn(page, "Scan a part").click(); await expect(layer(page).getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 });
  await page.route("**/counts/*/parts/*", async (r) => { if (r.request().method() === "PUT") await new Promise((ok) => setTimeout(ok, 2500)); await r.continue(); });
  await hold(page, ean("490000000999")); await expect(layer(page).getByRole("textbox", { name: "Count Front brake pads" })).toHaveValue("1"); await layer(page).getByRole("button", { name: "Done" }).click(); await put(s, team, id, pads, { set: 9 }); await toast(page, "Front brake pads: Someone counted this one already: 9."); await page.unroute("**/counts/*/parts/*"); await expect(btn(page, "Sort out Front brake pads")).toBeVisible();
  await hold(page); await btn(page, "Scan a part").click(); await hold(page, ean("490000000999")); await expect(layer(page).getByText("Counted already: 9")).toBeVisible({ timeout: 15_000 }); await layer(page).getByRole("button", { name: "Add to 9" }).click(); await layer(page).getByRole("button", { name: "Done" }).click(); await expect.poll(() => qty(id, pads)).toBe("10"); await expect(btn(page, "Sort out Front brake pads")).toHaveCount(0);
});

test("c15: the camera closed while it still says Checking counts nothing", async ({ page }) => {
  only("phone"); test.setTimeout(90_000); const { s, pads } = await few(); const id = await begin(s); await fakeCamera(page);
  let asked = 0; let answered = 0; let release = () => {}; const gate = new Promise<void>((r) => { release = r; });
  await page.route(new RegExp(`/counts/${id}/parts\\?item=`), async (r) => { asked++; await gate; await r.continue(); answered++; });
  await open(page, s.owner, "/counts"); await btn(page, "Scan a part").click(); await expect(layer(page).getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 });
  await hold(page, ean("490000000999")); await expect.poll(() => asked).toBe(1); await expect(layer(page).getByText("Checking")).toBeVisible();
  await layer(page).getByRole("button", { name: "Close" }).click(); await expect(layer(page)).toHaveCount(0);
  release(); await expect.poll(() => answered).toBe(1); await page.waitForTimeout(4000); // longer than the 2 seconds a number waits before it is saved
  expect(qty(id, pads)).toBe("");
});

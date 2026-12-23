import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { btn, expect, lit, look, menu, open, sBtn, sheet, sql, store, test, toast } from "./partnersCheckHelpers";
import { cam, camerasOn, ean, fakeCamera, film, hold, setCam } from "./partnersCamera";

// Plan §16.3, scenarios 1–24 and 34. The numbers in the names are its scenario numbers.
const SCAN = "Scan with the camera"; const A = ean("490000000999"), B = ean("490250516312");
const layer = (page: Page) => page.locator("[data-camera]");
const size = () => test.info().project.name;
const only = (...sizes: string[]) => test.skip(!sizes.includes(size()), `not a ${size()} scenario`);
/** The camera button of the box on this page: on a tablet the top bar has one too. */
const pic = (page: Page) => (/\/(edit|new)$/.test(new URL(page.url()).pathname) ? btn(page, SCAN).last() : btn(page, SCAN).first());
const ready = (page: Page) => expect(layer(page).getByText("Point at the barcode")).toBeVisible({ timeout: 15_000 });
const start = async (page: Page) => { await pic(page).click(); await ready(page); };
const sell = async (page: Page) => { await btn(page, /^Sell$/).first().click(); await expect(sheet(page).getByRole("searchbox")).toBeVisible(); };
const qty = (page: Page, name: string) => page.getByRole("dialog", { name: "Sell", includeHidden: true }).getByRole("textbox", { name: `How many ${name}`, includeHidden: true });

test("Home: a barcode and a SKU label open their part; Back goes Home (1, 2)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); const a = await s.item({ name: "Front brake pads", barcode: A }); const b = await s.item({ name: "Spark plug", sku: "PLUG-10" });
  await fakeCamera(page); await open(page, s.owner); await look(page, "home-camera-button"); await start(page); await look(page, "scan-looking"); await hold(page, A);
  await expect(page).toHaveURL(new RegExp(`/stock/${a}$`)); await expect(layer(page)).toHaveCount(0); await expect.poll(() => camerasOn(page)).toBe(0); expect(await cam(page, "buzz")).toBe(1);
  await page.goBack(); await expect(page).toHaveURL(/\/$/); await expect(layer(page)).toHaveCount(0);
  await hold(page); await start(page); await hold(page, { text: "PLUG-10", format: "Code128" }); await expect(page).toHaveURL(new RegExp(`/stock/${b}$`));
});

test("a short SKU that many part names hold still opens its own part (1)", async ({ page }) => {
  only("phone"); const s = await store(); for (let i = 0; i < 9; i++) await s.item({ name: `A${i} fits HX7 cars` }); const id = await s.item({ name: "Zinc clip", sku: "HX7" });
  await fakeCamera(page); await open(page, s.owner); await start(page); await hold(page, "HX7"); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`));
});

test("QR and Data Matrix labels are read (2)", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Fuse", sku: "FUSE-7" }); await fakeCamera(page);
  for (const format of ["QRCode", "DataMatrix"] as const) { await open(page, s.owner); await start(page); await hold(page, { text: "FUSE-7", format, wide: 260 }); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`)); }
});

test("Sell: two parts one after another, Done, Record sale, Receipt (3, 7, 20)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); const a = await s.item({ name: "Front brake pads", brand: "Toyota", barcode: A, count: 1 }); const b = await s.item({ name: "Spark plug", barcode: B });
  await fakeCamera(page); await open(page, s.owner); await sell(page); await look(page, "sell-camera-button"); await start(page); await hold(page, A);
  await expect(layer(page).getByText("Front brake pads added")).toBeVisible(); await expect(layer(page).getByText("Toyota · 1 in this sale")).toBeVisible(); await look(page, "scan-added");
  await hold(page, B); await expect(layer(page).getByText("Spark plug added")).toBeVisible();
  await page.goBack(); await expect(layer(page)).toHaveCount(0); await expect(sheet(page).getByText("Front brake pads").first()).toBeVisible(); await expect(sheet(page).getByText("Spark plug").first()).toBeVisible(); expect(await camerasOn(page)).toBe(0);
  await hold(page); await sBtn(page, "Add another part").click(); await start(page); await hold(page, A); await expect(layer(page).getByText("Toyota · 2 in this sale")).toBeVisible(); await sBtn(page, "Done").click();
  await expect(sheet(page).getByText("Only 1 in stock")).toBeVisible(); await expect(sBtn(page, "Add another part")).toBeVisible(); await sheet(page).getByRole("button", { name: "How many Front brake pads: less" }).click();
  await sBtn(page, "Record sale").click(); await toast(page, "Sold 2 parts"); expect([s.count(a), s.count(b)]).toEqual([0, 3]);
});

test("Sell: one look counts once, again after looking away (4)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner); await sell(page); await start(page);
  await hold(page, A); await expect(layer(page).getByText("1 in this sale")).toBeVisible(); await page.waitForTimeout(5000); await expect(qty(page, "Spark plug")).toHaveValue("1");
  await hold(page); await page.waitForTimeout(2600); await hold(page, A); await expect(layer(page).getByText("2 in this sale")).toBeVisible(); await expect(qty(page, "Spark plug")).toHaveValue("2");
});

test("Sell: a slow answer doesn't count the same look twice (4)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner); await sell(page); await start(page);
  await page.route(/\/stock\?q=/, async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); }); await hold(page, A); await expect(layer(page).getByText("Checking…")).toBeVisible(); await expect(layer(page).getByText("1 in this sale")).toBeVisible(); await page.waitForTimeout(1500); await expect(qty(page, "Spark plug")).toHaveValue("1");
});

test("Sell: held in view through a failed search or no connection, it still counts once (4, 18, 19)", async ({ page, context }) => {
  only("phone"); const s = await store(); await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); /* no list kept: see partners-offline */ await page.route("**/kept-parts*", (r) => r.abort()); await open(page, s.owner); await sell(page); let fail = true;
  await page.route(/\/stock\?q=/, (r) => (fail ? r.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ message: "Slow down." }) }) : r.continue()));
  await start(page); await hold(page, A); await expect(layer(page).getByText("Slow down.")).toBeVisible(); await page.waitForTimeout(3000); fail = false; await sBtn(page, "Try again").click(); await expect(layer(page).getByText("1 in this sale")).toBeVisible(); await page.waitForTimeout(1500); await expect(qty(page, "Spark plug")).toHaveValue("1");
  await context.setOffline(true); await expect(layer(page).getByText("You're offline")).toBeVisible(); await page.waitForTimeout(3000); await context.setOffline(false); await ready(page); await page.waitForTimeout(1500); await expect(qty(page, "Spark plug")).toHaveValue("1");
});

test("turning the phone while scanning from Home leaves no dead Back step (20, 21)", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Spark plug" }); await fakeCamera(page); await open(page, s.owner, `/stock/${id}`); await btn(page, "Back to Stock").click(); await page.getByRole("link", { name: "Home" }).first().click(); await expect(page).toHaveURL(/\/$/); await start(page);
  await page.setViewportSize({ width: 852, height: 393 }); await expect(layer(page)).toHaveCount(0); await expect.poll(() => camerasOn(page)).toBe(0); await page.waitForTimeout(300); await page.goBack(); await expect(page).toHaveURL(/\/stock/);
});

test("a small 8-digit code, and a label with bracketed parts, match what a USB scanner saved (14)", async ({ page }) => {
  only("phone"); const s = await store(); const small = await s.item({ name: "Small pack", barcode: "01234565" }); const label = await s.item({ name: "Box label", barcode: "010490250516312810AB12" }); await fakeCamera(page); await open(page, s.owner);
  await start(page); await hold(page, { text: "01234565", format: "UPCE" }); await expect(page).toHaveURL(new RegExp(`/stock/${small}$`)); await page.goBack();
  await hold(page, { text: "(01)04902505163128(10)AB12", gs1: true, wide: 640 }); await start(page); await expect(page).toHaveURL(new RegExp(`/stock/${label}$`));
});

test("Scan again gives time to move to the right code (10)", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner); await start(page); await hold(page, B);
  await sBtn(page, "Scan again").click(); await page.waitForTimeout(1500); await expect(layer(page).getByText("Point at the barcode")).toBeVisible(); await expect(sBtn(page, "Scan again")).toHaveCount(0);
  await hold(page); await page.waitForTimeout(2300); await hold(page, B); await expect(sBtn(page, "Scan again")).toBeVisible(); await sBtn(page, "Scan again").click(); await hold(page, A); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`));
});

test("Sell: none in stock is not added, and the 51st part is refused (5, 6)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({ name: "Empty box", barcode: A, count: 0 }); await s.item({ name: "Spark plug", barcode: B }); const ids = await Promise.all(Array.from({ length: 50 }, (_, i) => s.item({ name: `Part ${i}`, sku: `P-${i}-X` })));
  await fakeCamera(page); await open(page, s.owner); await sell(page); await start(page); await hold(page, A); await expect(layer(page).getByText("Empty box: none in stock")).toBeVisible(); await look(page, "scan-none-left"); expect(await camerasOn(page)).toBe(1); await sBtn(page, "Done").click(); await expect(sheet(page).getByRole("searchbox")).toBeVisible();
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [`partners-draft:${s.owner.id}:${s.id}:sell:${s.shop}`, JSON.stringify({ note: "", lines: ids.slice(0, 49).map((id, i) => ({ id, name: `Part ${i}`, qty: 1, price: "10" })) })]);
  await page.reload(); await sBtn(page, "Add another part").click(); await start(page); await hold(page, "P-49-X"); await expect(layer(page).getByText("Part 49 added")).toBeVisible(); await hold(page, B); await expect(layer(page).getByText("This sale is full (50 parts)")).toBeVisible();
  await hold(page, "P-7-X"); await expect(layer(page).getByText("Part 7 added")).toBeVisible(); await expect(layer(page).getByText("2 in this sale")).toBeVisible();
});

test("Receive, return and move to another shop choose the scanned part (8)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); await s.addShop("Mobay shop"); await s.item({ name: "Fan belt", barcode: A, count: 3 }); await s.item({ name: "Empty box", barcode: B, count: 0 }); await fakeCamera(page); await open(page, s.owner);
  const go: [string, () => Promise<unknown>, string][] = [["Receive stock", () => btn(page, "Receive").first().click(), "Record delivery"], ["Customer return", () => menu(page, "Customer return"), "Record return"], ["Move to another shop", () => menu(page, "Move to another shop"), "Move stock"]];
  for (const [title, press, save] of go) {
    await press(); await expect(page.getByRole("dialog", { name: title })).toBeVisible(); await start(page);
    if (title.startsWith("Move")) { await hold(page, B); await expect(layer(page).getByText("Empty box: none in stock")).toBeVisible(); }
    await hold(page, A); await expect(sBtn(page, save)).toBeVisible(); await expect(layer(page)).toHaveCount(0); await expect(sheet(page).getByText("Fan belt").first()).toBeVisible(); expect(await camerasOn(page)).toBe(0); await hold(page); await sBtn(page, "Close").click(); await expect(sheet(page)).toHaveCount(0);
  }
});

test("Barcode box: fills in Add and Edit; a used one is caught on Save (9)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); await s.item({ name: "One", barcode: A }); const two = await s.item({ name: "Two" }); await fakeCamera(page);
  await open(page, s.owner, `/stock/${two}/edit`); await page.getByLabel("Name", { exact: true }).fill("Two b"); await look(page, "edit-camera-button"); await start(page); await hold(page, B); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(B); await expect(layer(page)).toHaveCount(0); await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Two b");
  await hold(page); await start(page); await hold(page, A); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(A); await btn(page, "Save").click(); await expect(page.getByRole("alert").first()).toBeVisible();
  await page.goto("/stock/new"); await btn(page, "Not in the list, add without linking").click(); await start(page); await hold(page, B); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(B);
});

test("no match: Scan again, Search stock, Add item with the code in it (10)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner); await start(page); await hold(page, B);
  await expect(layer(page).getByRole("heading", { name: "No match" })).toBeVisible(); await expect(layer(page).getByText(B)).toBeVisible(); await look(page, "scan-no-match"); await hold(page); await sBtn(page, "Scan again").click(); await ready(page); await page.waitForTimeout(2300); /* away long enough to count again */
  await hold(page, B); await sBtn(page, "Search stock").click(); await expect(page).toHaveURL(new RegExp(`/stock\\?q=${B}`)); await expect(layer(page)).toHaveCount(0); await page.goBack(); await expect(page).toHaveURL(/\/$/);
  await start(page); await hold(page, B); await sBtn(page, "Add item").click(); await expect(page).toHaveURL(/\/stock\/new$/); await btn(page, "Not in the list, add without linking").click(); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(B);
  await page.goto("/"); await sell(page); await start(page); await hold(page, B); await expect(sBtn(page, "Search stock")).toBeVisible(); await expect(sBtn(page, "Add item")).toHaveCount(0); await sBtn(page, "Search stock").click(); await expect(layer(page)).toHaveCount(0); await expect(sheet(page).getByRole("searchbox")).toHaveValue(B);
});

test("no match as staff: no Add item (11)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({}); const staff = await s.join("Kerry Staff", "staff"); await fakeCamera(page); await open(page, staff); await start(page); await hold(page, B); await expect(sBtn(page, "Search stock")).toBeVisible(); await expect(sBtn(page, "Add item")).toHaveCount(0);
});

test("Add item keeps the part being added; Start over takes the scanned code (12)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({}); await fakeCamera(page); await open(page, s.owner, "/stock/new"); await btn(page, "Not in the list, add without linking").click(); await page.getByLabel("Name", { exact: true }).fill("Half done"); await page.getByLabel("Barcode", { exact: true }).fill("OLD-1");
  await page.goto("/"); await start(page); await hold(page, B); await sBtn(page, "Add item").click(); await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Half done"); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue("OLD-1");
  await btn(page, "Start over").click(); await btn(page, "Not in the list, add without linking").click(); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(B); await expect(page.getByLabel("Name", { exact: true })).toHaveValue("");
});

test("a close match, an archived part or two parts with one code are no match (13)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({ name: "Pad", partNumber: "04465-B1190" }); const old = await s.item({ name: "Old", sku: "OLD-9", count: 0 }); await s.must("POST", `/stock/${old}/archive`, {}); await s.item({ name: "X", sku: "SAME-1" }); await s.item({ name: "Y", barcode: "SAME-1" });
  await fakeCamera(page); await open(page, s.owner);
  for (const c of ["04465-B11", "OLD-9", "SAME-1"]) { await hold(page); await start(page); await hold(page, c); await expect(layer(page).getByRole("heading", { name: "No match" }), c).toBeVisible(); await expect(layer(page).getByText(c)).toBeVisible(); await sBtn(page, "Close").click(); }
});

test("a UPC code is found in either spelling (14)", async ({ page }) => {
  only("phone"); const s = await store(); const u = "012345678905", v = "036000291452"; const a = await s.item({ name: "Twelve", barcode: u }); const b = await s.item({ name: "Thirteen", barcode: `0${v}` }); await fakeCamera(page);
  for (const [code, id] of [[u, a], [v, b]]) for (const [text, format] of [[code, "UPCA"], [`0${code}`, "EAN13"], [code, "Code128"], [`0${code}`, "Code128"]] as const) { await open(page, s.owner); await start(page); await hold(page, { text, format }); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`)); }
});

test("camera refused: says so, and Type the code lands in its box (15)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); const id = await s.item({ name: "Two" }); await fakeCamera(page, { fail: "NotAllowedError" }); await open(page, s.owner);
  await pic(page).click(); await expect(layer(page).getByText("The camera is blocked")).toBeVisible(); await look(page, "scan-blocked"); await sBtn(page, "Type the code").click(); await expect(layer(page)).toHaveCount(0); await expect(page.getByRole("searchbox", { name: "Scan a barcode or search parts" })).toBeFocused();
  await sell(page); await pic(page).click(); await sBtn(page, "Type the code").click(); await expect(layer(page)).toHaveCount(0); await expect(sheet(page).getByRole("searchbox")).toBeFocused();
  await page.goto(`/stock/${id}/edit`); await expect(page.getByLabel("Barcode", { exact: true })).toBeVisible(); await pic(page).click(); await sBtn(page, "Type the code").click(); await expect(page.getByLabel("Barcode", { exact: true })).toBeFocused();
});

test("no camera, or a busy one: Try again works; the light (16)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({}); await fakeCamera(page, { fail: "NotReadableError", torch: true }); await open(page, s.owner); await pic(page).click(); await expect(layer(page).getByText("We couldn't start the camera")).toBeVisible(); await look(page, "scan-no-camera");
  await setCam(page, "fail", "NotFoundError"); await sBtn(page, "Try again").click(); await expect(layer(page).getByText("We couldn't start the camera")).toBeVisible(); await setCam(page, "fail", ""); await sBtn(page, "Try again").click(); await ready(page);
  await sBtn(page, "Turn the light on").click(); await expect(sBtn(page, "Turn the light off")).toBeVisible(); expect(await cam(page, "light")).toBe(true); await look(page, "scan-light");
});

test("the reader doesn't load: Try again works (17)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({}); await fakeCamera(page); await open(page, s.owner); await page.route(/zxing_reader.*\.wasm/, (r) => r.abort()); await pic(page).click(); await expect(layer(page).getByText("The scanner didn't load")).toBeVisible(); await look(page, "scan-no-reader");
  await page.unroute(/zxing_reader.*\.wasm/); await sBtn(page, "Try again").click(); await ready(page);
});

test("offline before and during a scan; the Barcode box still works (18)", async ({ page, context }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); /* no list kept: see partners-offline */ await page.route("**/kept-parts*", (r) => r.abort()); await open(page, s.owner); await expect(pic(page)).toBeVisible(); await context.setOffline(true);
  await pic(page).click(); await expect(layer(page).getByText("You're offline")).toBeVisible(); await look(page, "scan-offline"); await context.setOffline(false); await ready(page);
  await context.setOffline(true); await expect(layer(page).getByText("You're offline")).toBeVisible(); await hold(page, A); await page.waitForTimeout(600); await expect(page).toHaveURL(/\/$/); await context.setOffline(false); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`));
  await btn(page, "More actions").first().click(); await page.getByRole("menuitem", { name: "Edit" }).click(); await hold(page); await page.getByLabel("Barcode", { exact: true }).fill(""); await context.setOffline(true); await start(page); await hold(page, B); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(B);
});

test("a failed search keeps the code for Try again (19)", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner); let n = 0;
  await page.route(/\/stock\?q=/, (r) => (n++ < 3 ? r.fulfill({ status: n < 3 ? 500 : 429, contentType: "application/json", body: JSON.stringify({ message: n < 3 ? "Something broke." : "Slow down a little." }) }) : r.continue()));
  await start(page); await hold(page, A); await expect(layer(page).getByText("Something broke.")).toBeVisible(); await look(page, "scan-failed"); await hold(page); await sBtn(page, "Try again").click(); await expect(layer(page).getByText("Slow down a little.")).toBeVisible(); await sBtn(page, "Try again").click(); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`));
});

test("the camera is off after Close, Back, a hidden tab and sign-out; a late answer is dropped (21, 34)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner);
  await start(page); expect(await camerasOn(page)).toBe(1); await sBtn(page, "Close").click(); await expect.poll(() => camerasOn(page)).toBe(0); await start(page); await page.goBack(); await expect.poll(() => camerasOn(page)).toBe(0);
  const hide = (h: boolean) => page.evaluate((x) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => x }); document.dispatchEvent(new Event("visibilitychange")); }, h);
  await start(page); await hide(true); await expect.poll(() => camerasOn(page)).toBe(0); await hide(false); await expect.poll(() => camerasOn(page)).toBe(1); await ready(page);
  await page.route(/\/stock\?q=/, async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue().catch(() => undefined); }); await hold(page, A); await expect(layer(page).getByText("Checking…")).toBeVisible(); await sBtn(page, "Close").click(); await page.waitForTimeout(1800); await expect(page).toHaveURL(/\/$/); await expect(layer(page)).toHaveCount(0);
  await hold(page); await start(page); await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes("-auth-")) { localStorage.removeItem(k); new BroadcastChannel(k).postMessage({ event: "SIGNED_OUT", session: null }); } }); await expect(page).toHaveURL(/sign-in/); expect(await camerasOn(page)).toBe(0);
  await open(page, s.owner); await expect(pic(page)).toBeVisible(); await expect(layer(page)).toHaveCount(0); expect(await cam(page, "asked")).toBe(0);
});

test("reload with the camera open: it stays off, the Sell list is kept (22)", async ({ page }) => {
  only("phone"); const s = await store(); await s.item({ name: "Spark plug", barcode: A }); await fakeCamera(page); await open(page, s.owner); await sell(page); await start(page); await hold(page, A); await expect(layer(page).getByText("Spark plug added")).toBeVisible();
  await page.reload(); await expect(sheet(page).getByText("Spark plug").first()).toBeVisible(); await expect(layer(page)).toHaveCount(0); expect(await cam(page, "asked")).toBe(0); await page.goBack(); await expect(sheet(page)).toHaveCount(0);
});

test("a computer has no camera button (23)", async ({ page }) => {
  only("desktop"); const s = await store(); const id = await s.item({ name: "Spark plug", barcode: A }); await open(page, s.owner); await expect(page.getByRole("searchbox").first()).toBeVisible(); await expect(btn(page, SCAN)).toHaveCount(0);
  await page.getByRole("searchbox").first().fill(A); await page.keyboard.press("Enter"); await expect(page).toHaveURL(new RegExp(id)); await page.goto(`/stock/${id}/edit`); await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue(A); await expect(btn(page, SCAN)).toHaveCount(0);
});

test("suspended: scanning finds, selling is off, no Add item (24)", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Spark plug", barcode: A }); sql(`update partners.business set status = 'suspended', status_reason = 'Checking stock' where id = ${lit(s.id)}`); await fakeCamera(page); await open(page, s.owner); await expect(btn(page, /^Sell$/).first()).toBeDisabled(); await expect(btn(page, "Receive").first()).toBeDisabled();
  await start(page); await hold(page, B); await expect(sBtn(page, "Search stock")).toBeVisible(); await expect(sBtn(page, "Add item")).toHaveCount(0); await sBtn(page, "Scan again").click(); await hold(page, A); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`));
});

test("two codes: the middle one; too long a code; the 10-second hint; clear button (edge cases)", async ({ page }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Middle", barcode: A }); await s.item({ name: "Edge", barcode: B }); await fakeCamera(page); await open(page, s.owner);
  await start(page); await expect(layer(page).getByText("Hold still, move closer, or type the code")).toBeVisible({ timeout: 14_000 }); await look(page, "scan-slow"); await hold(page, { text: "https://example.test/" + "x".repeat(80), format: "QRCode", wide: 300 }); await expect(layer(page).getByRole("heading", { name: "No match" })).toBeVisible(); await expect(sBtn(page, "Add item")).toHaveCount(0); await sBtn(page, "Close").click();
  await hold(page, { text: B, y: -260 }, { text: A, y: 20 }); await pic(page).click(); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`)); await page.goBack();
  await page.getByRole("searchbox").first().fill("zz"); await expect(btn(page, SCAN)).toHaveCount(0); await btn(page, "Clear search").click(); await expect(pic(page)).toBeVisible();
});

test("light theme look (35)", async ({ page }) => {
  only("phone", "tablet"); const s = await store(); await s.item({ name: "Front brake pads", brand: "Toyota", barcode: A }); await fakeCamera(page); await page.addInitScript(() => localStorage.setItem("partners-theme", "light")); await open(page, s.owner); await look(page, "light-home"); await sell(page); await start(page); await hold(page, A); await expect(layer(page).getByText("Front brake pads added")).toBeVisible(); await look(page, "light-scan-added"); await hold(page, B); await expect(sBtn(page, "Search stock")).toBeVisible(); await look(page, "light-scan-no-match");
});

test("Chrome's own camera and a filmed barcode; only our addresses; nothing loaded before (done tests 3, 4, 5)", async ({ baseURL }) => {
  only("phone"); const s = await store(); const id = await s.item({ name: "Filmed part", barcode: A }); const dir = mkdtempSync(join(tmpdir(), "partners-film-")); const file = join(dir, "a.y4m"); writeFileSync(file, await film(A));
  const browser = await chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${file}`] });
  try {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, permissions: ["camera"], serviceWorkers: "block" }); const page = await ctx.newPage(); const asked: string[] = []; page.on("request", (r) => asked.push(r.url()));
    await page.addInitScript(() => { const w = window as any; w.__tracks = []; const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const st = await real(c); w.__tracks.push(...st.getTracks()); return st; }; });
    await open(page, s.owner); await expect(pic(page)).toBeVisible(); await page.waitForLoadState("networkidle"); expect(asked.filter((u) => /zxing|\.wasm/.test(u))).toEqual([]); const before = asked.length;
    await pic(page).click(); await expect(page).toHaveURL(new RegExp(`/stock/${id}$`), { timeout: 20_000 }); await expect.poll(() => camerasOn(page)).toBe(0); expect(await page.evaluate(() => (window as any).__tracks.length)).toBeGreaterThan(0);
    const hosts = new Set(asked.slice(before).filter((u) => u.startsWith("http")).map((u) => new URL(u).hostname)); expect([...hosts].filter((h) => !["127.0.0.1", "localhost", "fonts.gstatic.com", "fonts.googleapis.com"].includes(h))).toEqual([]); expect(asked.some((u) => u.includes("zxing_reader") && u.startsWith(baseURL!))).toBe(true);
  } finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
});

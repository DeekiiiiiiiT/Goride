/**
 * Makes docs/store/plug-partners/*.png from the app's own files and the local test copy:
 *   node apps/partners/scripts/build-phone-web.mjs --testcopy=b --with-alerts
 *   TESTCOPY_SLOT=b node node_modules/@playwright/test/cli.js test -c scripts/partners-store-pictures.config.ts
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { btn, lit, open, sBtn, sheet, sql, store } from "../e2e/partnersCheckHelpers";
import { HOME, phoneApp } from "../e2e/partnersPhone";

const OUT = join(__dirname, "../docs/store/plug-partners"); mkdirSync(OUT, { recursive: true });
const PARTS = [["Front brake pads", "Bosch", "BP-1184", 6500, 12, 4, "A2"], ["Oil filter", "Toyota", "90915-YZZD4", 1800, 24, 6, "A1"], ["Spark plug", "NGK", "BKR6E", 950, 40, 12, "B3"], ["Fan belt", "Gates", "6PK1230", 3200, 2, 4, "C1"], ["Air filter", "Denso", "17801-21050", 2400, 9, 3, "A3"], ["Shock absorber, front left", "KYB", "339114", 14500, 3, 4, "D2"], ["Wiper blade 24 in", "Bosch", "AR24U", 2100, 16, 5, "B1"], ["Head lamp bulb H4", "Philips", "12342", 1200, 1, 6, "B2"]] as const;
async function made() {
  const s = await store("approved", "City Auto Parts"); const ids: string[] = [];
  for (const [name, brand, partNumber, price, count, lowStockAt, shelfSpot] of PARTS) ids.push(await s.item({ name, brand, partNumber, price, cost: Math.round(price * 0.6), count, lowStockAt, shelfSpot }));
  // At their own prices, over the last days.
  const days: [number, [number, number][]][] = [[9, [[1, 3], [4, 1]]], [7, [[0, 1]]], [6, [[2, 4], [6, 1]]], [4, [[1, 2], [0, 1]]], [3, [[4, 2]]], [1, [[0, 2], [1, 1]]], [0, [[2, 4], [6, 2]]]];
  for (const [ago, lines] of days) {
    const { saleId } = await s.must("POST", "/sales", { shopId: s.shop, lines: lines.map(([i, qty]) => ({ itemId: ids[i], qty, price: PARTS[i][3] })) });
    if (ago) sql(`set session_replication_role = replica; update partners.sale set created_at = now() - interval '${ago} days' where id = ${lit(saleId)}; update partners.stock_move set created_at = now() - interval '${ago} days' where sale_id = ${lit(saleId)};`);
  }
  sql(`update partners.member set morning_push = true where user_id = ${lit(s.owner.id)}`); return { s, ids };
}
/** The pictures are for every country: a plain $, whatever the made-up store's own money is. */
const plain = (page: Page) => page.route(/\/functions\/v1\//, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replaceAll("J$", "$") }); });
const LOCAL = { args: ["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessForWorkers"] };
test.use({ baseURL: HOME, launchOptions: LOCAL, serviceWorkers: "block", colorScheme: "dark", hasTouch: true });

test.describe("phone", () => {
  // Play takes nothing longer than twice its width.
  test.use({ viewport: { width: 393, height: 780 }, isMobile: true, deviceScaleFactor: 2.75 });
  test("phone pictures", async ({ page }) => {
    const { s, ids } = await made(); await phoneApp(page, { allowed: "granted" }); await plain(page); await open(page, s.owner, "/"); let n = 0;
    const shot = async () => { await page.waitForTimeout(900); await page.screenshot({ path: join(OUT, `phone-${++n}.png`) }); };
    await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await shot();
    await btn(page, "Sell").last().click(); await sheet(page).getByRole("searchbox").fill("brake"); await sheet(page).getByText("Front brake pads").first().click(); await expect(sBtn(page, "Record sale")).toBeVisible(); await shot();
    await page.goto("/stock"); await expect(page.getByText("Fan belt").first()).toBeVisible(); await shot();
    await page.goto("/reorder"); await expect(page.getByText("Fan belt").first()).toBeVisible(); await shot();
    await page.goto(`/labels?item=${ids[0]}`); await expect(page.getByText("Front brake pads").first()).toBeVisible(); await shot();
    await page.goto("/sales?range=30-days"); await expect(page.getByText("Each day")).toBeVisible(); await shot();
  });
});
test.describe("tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2 });
  test("tablet pictures", async ({ page }) => {
    const { s } = await made(); await phoneApp(page, { allowed: "granted" }); await plain(page); await open(page, s.owner, "/"); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); await page.waitForTimeout(900); await page.screenshot({ path: join(OUT, "tablet-1.png") });
    await page.goto("/reorder"); await expect(page.getByText("Fan belt").first()).toBeVisible(); await page.waitForTimeout(900); await page.screenshot({ path: join(OUT, "tablet-2.png") });
  });
});
test("icon and banner", async ({ page }) => {
  const icon = readFileSync(join(__dirname, "../apps/partners/public/icons/icon.svg"), "utf8"); const src = `data:image/svg+xml;base64,${Buffer.from(icon).toString("base64")}`;
  const font = (f: string) => `data:font/woff2;base64,${readFileSync(join(__dirname, `../apps/partners/phone/fonts/${f}`)).toString("base64")}`;
  await page.setViewportSize({ width: 512, height: 512 }); await page.setContent(`<body style="margin:0"><img src="${src}" width="512" height="512" style="display:block">`); await page.waitForTimeout(200); await page.screenshot({ path: join(OUT, "icon-512.png") });
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.setContent(`<style>@font-face{font-family:G;src:url(${font("space-grotesk.woff2")});font-weight:300 700}@font-face{font-family:I;src:url(${font("inter.woff2")});font-weight:100 900}body{margin:0;height:500px;display:flex;align-items:center;gap:56px;padding:0 88px;box-sizing:border-box;background:radial-gradient(900px 500px at 15% 20%,#14305c,#0a1220 70%);color:#fff}h1{font:700 62px/1.05 G;margin:0 0 18px}p{font:500 28px/1.35 I;margin:0;color:#b9c7dd}img{border-radius:52px;box-shadow:0 24px 60px #0008}</style><img src="${src}" width="230" height="230"><div><h1>Roam Plug Partners</h1><p>Stock, sales and job orders<br>for parts stores and mechanics</p></div>`);
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300); await page.screenshot({ path: join(OUT, "banner-1024x500.png") });
});

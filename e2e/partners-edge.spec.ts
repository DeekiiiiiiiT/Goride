import { btn, expect, isPhone, look, menu, open, person, putPin, roamPerson, sBtn, secondStep, sheet, sql, store, test, toast } from "./partnersCheckHelpers";

// Things that go wrong half way: a lost answer, no connection, typing while something else happens.

test("changed after a lost answer: nothing is thrown away or counted twice", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter", count: 4 }); await open(page, s.owner, `/stock/${id}`); let lose: boolean | 'gateway' = true;
  await page.route(/\/(moves|sales)$/, async (r) => { if (lose && r.request().method() === "POST") { const how = lose; lose = false; await r.fetch(); await (how === "gateway" ? r.fulfill({ status: 502, body: "" }) : r.abort()); } else await r.continue(); });
  await btn(page, "Receive").first().click(); const n = sheet(page).getByRole("textbox", { name: "How many arrived" }); await n.fill("3"); await sBtn(page, "Record delivery").click(); await expect(sheet(page).getByText(/didn't answer/)).toBeVisible();
  await n.fill("5"); await sBtn(page, "Record delivery").click(); await expect(sheet(page).getByText(/last try did save/)).toBeVisible(); expect(s.count(id)).toBe(7); await expect(sheet(page).getByText("After this: 12 in stock")).toBeVisible(); await look(page, "last-try-saved");
  await sBtn(page, "Cancel").click(); await expect(sheet(page)).toHaveCount(0);
  lose = "gateway"; await btn(page, "Sell").first().click(); await sBtn(page, "Record sale").click(); await expect(sheet(page).getByText(/went wrong/)).toBeVisible(); await page.reload();
  await sheet(page).getByRole("textbox", { name: "How many Oil filter" }).fill("2"); await sBtn(page, "Record sale").click(); await expect(sheet(page).getByText(/last try did save/)).toBeVisible(); expect(s.count(id)).toBe(6);
  expect(await page.evaluate(() => Object.entries(localStorage).filter(([k, v]) => k.startsWith("partners-key:") && v.length > 100).length)).toBe(0);
});

test("sign out works with no connection, and the next person starts at Home", async ({ page, context }) => {
  const s = await store(); await s.item({}); const staff = await s.join("Kerry Staff", "staff"); await open(page, s.owner, "/account"); await expect(page.getByLabel("Your name")).toHaveValue("Olive Owner");
  await context.setOffline(true); await btn(page, "Sign out").first().click(); await expect(page).toHaveURL(/sign-in/, { timeout: 20_000 }); await context.setOffline(false);
  await page.goto("/stock"); await expect(page).toHaveURL(/sign-in/); await page.goto("/sign-in");
  await page.evaluate(() => sessionStorage.clear()); await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").click(); await expect(page).not.toHaveURL(/sign-in/);
  await page.goto("/account"); await btn(page, "Sign out").first().click(); await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel("Email").fill(staff.email); await page.getByLabel("Password", { exact: true }).fill(staff.password); await btn(page, "Sign in").click(); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); expect(new URL(page.url()).pathname).toBe("/");
});

test("offline, another filter or shop never shows the last one's parts", async ({ page, context }) => {
  const s = await store(); await s.item({ name: "Oil filter" }); await s.addShop("Second shop"); await open(page, s.owner, "/stock"); await expect(page.getByText("Oil filter")).toBeVisible();
  await context.setOffline(true); await expect(page.getByText(/You're offline/).first()).toBeVisible(); await btn(page, /^Out/).first().click(); await expect(page.getByText("Oil filter")).toHaveCount(0); await look(page, "offline-filter");
  await btn(page, "All").click(); await expect(page.getByText("Oil filter")).toBeVisible(); await btn(page, /^Shop: /).first().click(); await page.getByRole("menuitem", { name: "Second shop" }).click(); await expect(page.getByText("Oil filter")).toHaveCount(0);
  await context.setOffline(false); await expect(page.getByText("No stock yet")).toBeVisible();
});

test("search keeps a space while you type, on Stock and Moves", async ({ page }) => {
  const s = await store(); await s.item({ name: "Brake pad set" }); await s.item({ name: "Oil filter" }); await open(page, s.owner, "/stock"); await expect(page.getByText("Oil filter")).toBeVisible();
  const box = page.getByRole("searchbox", { name: "Search your stock" }); await box.click(); await page.keyboard.type("brake "); await page.waitForTimeout(700); await page.keyboard.type("pad"); await expect(box).toHaveValue("brake pad"); await expect(page.getByText("Oil filter")).toHaveCount(0); await expect(page.getByText("Brake pad set")).toBeVisible();
  await page.goto("/moves"); const m = page.getByRole("searchbox", { name: "Search a part" }); await m.click(); await page.keyboard.type("brake "); await page.waitForTimeout(700); await page.keyboard.type("pad"); await expect(m).toHaveValue("brake pad"); await expect(page.getByText("Brake pad set").first()).toBeVisible();
});

test("a new shop needs its pin; the location arriving keeps what was typed", async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok) => { (window as any).found = () => ok({ coords: { latitude: 18.47, longitude: -77.92 } } as GeolocationPosition); }; });
  const s = await store(); await open(page, s.owner, "/shops/new"); await page.getByLabel("Shop name").fill("Mobay"); await page.getByLabel("Phone").fill("876-555-0133"); await page.getByLabel("Parish").selectOption("St James");
  await btn(page, "Use my location").click(); await page.getByLabel("Address").fill("9 Bay Street"); await btn(page, /Save|Add shop/).last().click(); await expect(page.getByText("Put the pin on the shop.")).toBeInViewport(); await look(page, "shop-no-pin");
  await page.evaluate(() => (window as any).found()); await expect(page.getByText("Put the pin on the shop.")).toHaveCount(0); await expect(page.getByLabel("Address")).toHaveValue("9 Bay Street"); await look(page, "shop-found");
  await btn(page, /Save|Add shop/).last().click(); await expect(page.getByText("Mobay").first()).toBeVisible(); await expect.poll(() => sql(`select round(lat::numeric, 2) from partners.location where business_id = '${s.id}' and name = 'Mobay'`)).toBe("18.47");
  await page.goto("/shops/new"); await putPin(page);
});

test("moves up to a date, with no From", async ({ page }) => {
  const s = await store(); await s.item({ name: "Old part" }); await open(page, s.owner, "/moves"); await expect(page.getByText("Old part").first()).toBeVisible();
  const to = new Date(Date.now() + 86400000).toISOString().slice(0, 10); const asked: string[] = []; page.on("request", (r) => { if (r.url().includes("/moves?")) asked.push(r.url()); });
  await page.goto(`/moves?to=${to}`); await expect(page.getByText("Old part").first()).toBeVisible(); await expect(page.getByText(/^Up to /).first()).toBeVisible(); expect(asked.at(-1)).toContain(`to=${to}`); expect(asked.at(-1)).not.toContain("from="); await look(page, "moves-to-only");
});

test("a return opened from an older sale keeps that sale and its limit", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Spark plug", count: 60 }); await s.sell([[id, 2]]); for (let i = 0; i < 21; i++) await s.sell([[id, 1]]);
  await open(page, s.owner, "/moves?kind=sold"); await expect(page.getByText(/Spark plug/).first()).toBeVisible(); await btn(page, "Options for this move").last().click(); await page.getByRole("menuitem", { name: "Customer return" }).click();
  const sale = sheet(page).getByRole("combobox", { name: "From sale" }); await expect(sale).not.toHaveValue(""); await expect(sale.locator("option:checked")).toContainText("2 at J$1,500"); const n = sheet(page).getByRole("textbox", { name: "How many" }); await n.fill("9"); await n.blur(); await expect(n).toHaveValue("2"); await look(page, "return-old-sale");
  await sBtn(page, "Not needed").click(); await sBtn(page, "Record return").click(); await toast(page, "Back in stock"); expect(s.count(id)).toBe(39);
});

test("Enter in an empty quantity box saves nothing until the number shows", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter", count: 9 }); await open(page, s.owner, `/stock/${id}`); await btn(page, "Sell").first().click(); const n = sheet(page).getByRole("textbox", { name: "How many Oil filter" });
  await n.fill("5"); await n.fill(""); await n.press("Enter"); await expect(n).toHaveValue("5"); await page.waitForTimeout(400); expect(s.count(id)).toBe(9); await n.press("Enter"); await toast(page, "4 left"); expect(s.count(id)).toBe(4);
});

test("a loaded list is finished: the next one starts at the file, and a file too big to keep never brings back the last", async ({ page }) => {
  const s = await store(); await open(page, s.owner, "/uploads/new"); const file = async (name: string, rows: string) => { await page.getByLabel("Stock list file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(`Item,Qty,Price\n${rows}`) }); await expect(page.getByText(name)).toBeVisible(); };
  await file("first.csv", "Alpha,2,100\nBravo,3,200"); await btn(page, "Next").click(); await btn(page, "Next").click(); await btn(page, /^Load \d/).click(); await expect(page.getByText("Loaded 2 items")).toBeVisible({ timeout: 20_000 }); await look(page, "load-done");
  await page.goto("/stock"); await expect(page.getByText("Alpha")).toBeVisible(); await page.goto("/uploads/new"); await expect(page.getByText("Loaded 2 items")).toHaveCount(0); await expect(page.getByLabel("Stock list file")).toBeAttached();
  await file("small.csv", "Charlie,1,100"); await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (v.includes("Delta")) throw new DOMException("full", "QuotaExceededError"); set.call(this, k, v); }; });
  await file("big.csv", "Delta,1,100"); await btn(page, "Next").click(); await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible(); await page.reload(); await expect(page.getByLabel("Stock list file")).toBeAttached(); expect(await page.evaluate(() => Object.values(localStorage).some((v) => v.includes("Charlie")))).toBe(false);
});

test("Admin: the top search keeps the cursor when it opens Businesses", async ({ page }) => {
  const s = await store("waiting", `Zeta ${Date.now()}`); const p = await roamPerson("platform_support"); await open(page, p, "/admin/stock"); await secondStep(page); await expect(page.getByRole("heading", { name: "Find stock" }).first()).toBeVisible();
  const box = page.getByRole("searchbox", { name: "Search businesses" }); test.skip(!(await box.isVisible()), "this size has the search on Businesses only");
  await box.click(); await page.keyboard.type("Ze"); await expect(page).toHaveURL(/\/admin\?q=Ze/); await page.waitForTimeout(300); await page.keyboard.type(s.name.slice(2)); await expect(page.getByRole("searchbox", { name: "Search businesses" })).toHaveValue(s.name); await expect(page.getByText(s.name).first()).toBeVisible();
});

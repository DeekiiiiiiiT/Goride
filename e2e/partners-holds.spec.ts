import { test as base, type Page } from "@playwright/test";
import { as, btn, call, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** Hold a part: plan §16.14. "h4" is scenario 4 there. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Jamaica" }).format(Date.now() + n * 86400000);
const words = (n: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" }).formatToParts(Date.now() + n * 86400000).map((x) => [x.type, x.value])); return `${p.weekday} ${p.day} ${p.month}`; };
async function parts(name?: string) { const s = await store("approved", name); const pads = await s.item({ name: "Front brake pads", brand: "Toyota", price: 4500, count: 3 }); return { s, pads }; }
const hold = async (s: Store, itemId: string, qty = 1, name = "Andre Brown", o: Record<string, unknown> = {}) => (await s.must("POST", "/holds", { itemId, qty, name, phone: "876 555 0142", ...("hours" in o ? {} : { day: day(1) }), ...o })).holdId as string;
const back = (id: string, hours: number) => sql(`update partners.hold set until = now() - interval '${hours} hours' where id = ${lit(id)}`);
const status = (id: string) => sql(`select status || coalesce(' ' || customer_name, '') from partners.hold where id = ${lit(id)}`);
const row = (page: Page, text: string | RegExp) => page.locator("main li, main tbody tr").filter({ hasText: text });
/** Opens a hold's own sheet from the Holds page. */
const openHold = async (page: Page, who: string) => { await (isPhone(page) ? row(page, who).getByRole("button").first() : row(page, who).getByRole("button").first()).click(); await expect(sheet(page).getByRole("heading", { name: who })).toBeVisible(); };
/** Change or Let it go: on the row on a computer, in the hold's sheet on a phone. */
const more = async (page: Page, who: string, item: string) => { if (isPhone(page)) { await openHold(page, who); await sBtn(page, "More actions").click(); } else await btn(page, `More for ${who}`).click(); await page.getByRole("menuitem", { name: item, exact: true }).click(); };
const startHold = async (page: Page) => (isPhone(page) ? menu(page, "Hold for a customer") : btn(page, "Hold").click());
const fill = async (page: Page, name: string, phone = "") => { await sheet(page).getByLabel("Customer's name").fill(name); if (phone) await sheet(page).getByLabel("Phone").fill(phone); };
const until = (page: Page, label: string) => sheet(page).getByRole("group", { name: "Until" }).getByRole("button", { name: label });

test("h1, h6, h26: hold from the part's page, seen everywhere, sold at the price kept", async ({ page }) => {
  const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); await startHold(page);
  await expect(sheet(page)).toContainText("3 in stock"); await expect(until(page, "Tomorrow")).toHaveAttribute("aria-pressed", "true"); await expect(sheet(page)).toContainText(`Until the end of ${words(1)}`);
  await fill(page, "Andre Brown", "876 555 0142"); await sBtn(page, "How many: more").click(); await look(page, "hold-new"); await sBtn(page, "Hold 2").click(); await toast(page, "2 held for Andre Brown");
  await expect(page.locator("main")).toContainText("2 held"); await expect(page.locator("main")).toContainText("Held for customers"); await expect(page.locator("main")).toContainText(`Until ${words(1)}`); await page.locator("[data-toast]").waitFor({ state: "hidden" }); await look(page, "hold-part-page"); expect(s.count(pads)).toBe(3);
  await page.goto("/stock"); await expect(row(page, "Front brake pads")).toContainText("2 held"); await look(page, "hold-stock"); await page.goto("/"); const link = page.getByRole("link", { name: /Held for customers · 1/ }); await expect(link).toBeVisible(); await look(page, "hold-home");
  await s.must("PATCH", `/stock/${pads}`, { price: 4860 }); await link.click(); await expect(page).toHaveURL(/\/holds$/); await expect(row(page, "Andre Brown")).toContainText(words(1)); await openHold(page, "Andre Brown"); await expect(sheet(page)).toContainText("J$4,500"); await expect(sheet(page)).toContainText("Olive Owner"); await look(page, "hold-open");
  await sBtn(page, "Sell").click(); await expect(sheet(page).getByLabel("Take from")).toHaveValue(/.{36}/); await expect(sheet(page).getByLabel("How many Front brake pads", { exact: true }).last()).toHaveValue("2"); await expect(page.getByTestId("sale-total")).toHaveText("J$9,000"); await look(page, "hold-sell");
  await sheet(page).getByLabel("Price each").fill("4000"); await page.reload(); await expect(page.getByTestId("sale-total")).toHaveText("J$8,000"); await sheet(page).getByLabel("Price each").fill("4500"); // an edit survives a reload
  await sBtn(page, "Record sale").click(); await toast(page, "Sold 2 · 1 left"); await expect(page.getByText("Nothing is on hold")).toBeVisible(); expect(s.count(pads)).toBe(1); expect(sql(`select count(*) from partners.hold where business_id = ${lit(s.id)} and customer_name is not null`)).toBe("0");
  await page.goto("/"); await expect(page.getByText("Live feed")).toBeVisible(); await expect(page.getByText("Held for customers")).toHaveCount(0);
});

test("h2, h3: every end, and what the form asks for", async ({ page }) => {
  only("phone"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); await startHold(page);
  await sBtn(page, "Hold 1").click(); await expect(sheet(page)).toContainText("Enter the customer's name."); await fill(page, "   ", "call me"); await expect(sheet(page)).toContainText("Check this phone number."); await expect(sheet(page)).toContainText("Enter the customer's name."); await look(page, "hold-problems");
  await until(page, "2 hours").click(); await expect(sheet(page).getByText(/Until .*[ap]m$/)).toBeVisible(); await until(page, "Today").click(); await expect(sheet(page)).toContainText(`Until the end of ${words(0)}`); await until(page, "3 days").click(); await expect(sheet(page)).toContainText(`Until the end of ${words(3)}`);
  await until(page, "Pick a date").click(); const box = sheet(page).getByLabel("Day", { exact: true }); await expect(sheet(page)).toContainText("Pick a day."); await box.fill(day(-1)); await expect(sheet(page)).toContainText("This day has passed."); await box.fill(day(31)); await expect(sheet(page)).toContainText("30 days at most."); await box.fill(day(30)); await expect(sheet(page)).toContainText(`Until the end of ${words(30)}`); await look(page, "hold-date");
  await sheet(page).getByLabel("Phone").fill(""); await sheet(page).getByLabel("Customer's name").fill("Marie-Antoinette Wellington-Featherstonehaugh of Upper Constant Spring Road West"); await sBtn(page, "Hold 1").click(); await toast(page, /1 held for Marie/); await page.goto("/holds"); await expect(row(page, "Featherstonehaugh")).toContainText(words(30)); await look(page, "hold-long-name");
  expect(sql(`select customer_phone is null from partners.hold where business_id = ${lit(s.id)}`)).toBe("t");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("Featherstonehaugh");
});

test("h4: no more than are free, and the last one taken meanwhile", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); await startHold(page); for (let i = 0; i < 2; i++) await sBtn(page, "How many: more").click(); await expect(sBtn(page, "How many: more")).toBeDisabled(); await fill(page, "Devon Clarke");
  const other = await hold(s, pads, 2); await sBtn(page, "Hold 3").click(); await expect(sheet(page)).toContainText("Only 1 free to hold."); await expect(sBtn(page, "Hold 3")).toBeDisabled(); await expect(sheet(page)).toContainText("2 held"); await look(page, "hold-taken");
  await sBtn(page, "How many: less").click(); await sBtn(page, "Hold 1").click(); await toast(page, "1 held for Devon Clarke"); expect(status(other)).toBe("held Andre Brown");
  if (isPhone(page)) { await btn(page, "More actions").first().click(); await expect(page.getByRole("menuitem", { name: "Hold for a customer" })).toHaveAttribute("aria-disabled", "true"); await page.keyboard.press("Escape"); } else await expect(btn(page, "Hold")).toBeDisabled();
  await page.goto("/holds"); await btn(page, "Hold a part").click(); await sheet(page).getByRole("searchbox").fill("brake"); await sBtn(page, /Choose Front brake pads/).click(); await expect(sheet(page)).toContainText("None are free to hold."); await expect(sBtn(page, "Hold 1")).toBeDisabled(); await look(page, "hold-none-free");
});

test("h5, h7: someone else can't buy it; take from free or from a hold", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const a = await hold(s, pads, 1); const b = await hold(s, pads, 1, "Kerry-Ann Hall"); await open(page, s.owner, `/stock/${pads}`); await btn(page, "Sell").first().click();
  const from = sheet(page).getByLabel("Take from"); await expect(from).toHaveValue(""); await expect(from.locator("option")).toHaveText(["Free (1)", "Andre Brown · 1", "Kerry-Ann Hall · 1"]); await sBtn(page, "How many Front brake pads: more").click(); await expect(sheet(page).getByRole("alert")).toHaveText(/1 free to sell. 2 held./); await look(page, "hold-sell-held");
  await sBtn(page, "Record sale").click(); await expect(sheet(page).getByRole("alert")).toContainText("1 free to sell. 2 held."); expect(s.count(pads)).toBe(3);
  await from.selectOption({ label: "Kerry-Ann Hall · 1" }); await expect(sheet(page).getByRole("alert")).toHaveCount(0); await sBtn(page, "How many Front brake pads: more").click(); await expect(sheet(page).getByRole("alert")).toHaveCount(0); expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain("Kerry");
  await page.reload(); await expect(from).toHaveValue(b); await sBtn(page, "Record sale").click(); await toast(page, "Sold 2 · 1 left"); expect([status(a), status(b)]).toEqual(["held Andre Brown", "sold"]); expect(s.count(pads)).toBe(1);
});

test("h7, h10: a hold someone else ended while it's being sold", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const a = await hold(s, pads, 1); await open(page, s.owner, "/holds"); if (isPhone(page)) { await openHold(page, "Andre Brown"); await sBtn(page, "Sell").click(); } else await btn(page, "Sell Front brake pads to Andre Brown").click(); await expect(sheet(page).getByLabel("Take from")).toHaveValue(a);
  await s.must("DELETE", `/holds/${a}`); await sBtn(page, "Record sale").click(); await expect(sheet(page)).toContainText("This hold has ended"); await expect(sheet(page)).toContainText("Pick who it's for."); await look(page, "hold-ended"); await sheet(page).getByLabel("Take from").selectOption({ label: "Free (3)" }); await sBtn(page, "Record sale").click(); await toast(page, "Sold 1 · 2 left");
});

test("h8: ran out: free, held again, sold, gone after a day", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const a = await hold(s, pads, 2); back(a, 1); await open(page, s.owner, "/"); await expect(page.getByRole("link", { name: /Held for customers · 0.*1 ran out/ })).toBeVisible(); await page.goto("/holds"); await expect(row(page, "Andre Brown")).toContainText("Ran out"); await look(page, "hold-ran-out");
  await more(page, "Andre Brown", "Hold again"); await expect(sheet(page)).toContainText("Hold it again"); await sBtn(page, "Hold 2").click(); await toast(page, "2 held for Andre Brown"); await expect(row(page, "Andre Brown")).toContainText(words(1)); expect(status(a)).toBe("held Andre Brown");
  back(a, 1); await page.reload(); await openHold(page, "Andre Brown"); await sBtn(page, "Sell").click(); await sBtn(page, "Record sale").click(); await toast(page, "Sold 2 · 1 left"); const b = await hold(s, pads, 1, "Paul Reid"); back(b, 25); await page.goto("/holds"); await expect(page.getByText("Nothing is on hold")).toBeVisible();
});

test("h9, h10: change it, let it go, and one that's already gone", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const a = await hold(s, pads, 1); await open(page, s.owner, "/holds"); await more(page, "Andre Brown", "Change"); await expect(sheet(page)).toContainText(`Until ${words(1)}`); await look(page, "hold-change");
  await sBtn(page, "How many: more").click(); await sheet(page).getByLabel("Customer's name").fill("Simone Grant"); await sheet(page).getByLabel("Phone").fill(""); await until(page, "3 days").click(); await sBtn(page, "Save").click(); await toast(page, "Hold saved"); await expect(row(page, "Simone Grant")).toContainText(words(3)); expect(sql(`select qty || coalesce(customer_phone, '-') from partners.hold where id = ${lit(a)}`)).toBe("2-");
  await openHold(page, "Simone Grant"); await expect(sheet(page).getByRole("link", { name: "Call" })).toHaveCount(0); await sBtn(page, "Close").click(); await more(page, "Simone Grant", "Let it go"); await expect(sheet(page)).toContainText("2 Front brake pads can be sold to anyone again."); await look(page, "hold-let-go"); await sBtn(page, "Let it go").click(); await toast(page, "Let go"); await expect(page.getByText("Nothing is on hold")).toBeVisible(); await look(page, "hold-empty"); expect(status(a)).toBe("let_go");
  const b = await hold(s, pads, 1, "Paul Reid"); await page.reload(); await more(page, "Paul Reid", "Let it go"); await s.must("DELETE", `/holds/${b}`); await sBtn(page, "Let it go").click(); await expect(sheet(page)).toContainText("This hold has ended.");
});

test("h12: a count lower than what's held: missing, and Home says so", async ({ page }) => {
  const { s, pads } = await parts(); await hold(s, pads, 1); await hold(s, pads, 1, "Kerry-Ann Hall"); await open(page, s.owner, `/stock/${pads}`); await menu(page, "Correct the count"); await expect(sheet(page)).toContainText("2 are held. Count them too."); await sheet(page).getByLabel("On the shelf").fill("1"); await expect(sheet(page)).toContainText("Fewer than the 2 held for customers."); await look(page, "hold-correct"); await sBtn(page, "Save count").click(); await toast(page, "Count saved");
  await expect(page.locator("main")).toContainText("Only 1 in stock"); await page.goto("/"); await page.getByRole("link", { name: /Held for customers.*2 missing/ }).click(); await expect(page.getByRole("heading", { name: "Missing" })).toBeVisible(); await expect(row(page, "Kerry-Ann Hall")).toContainText("Only 1 in stock"); await look(page, "hold-missing");
  if (!isPhone(page)) return; await openHold(page, "Kerry-Ann Hall"); await expect(sheet(page)).toContainText("Only 1 in stock, and 2 are held."); await look(page, "hold-open-missing"); await sBtn(page, "Sell").click(); await sBtn(page, "Record sale").click(); await toast(page, "Sold 1 · 0 left"); await expect(row(page, "Andre Brown")).toContainText("Only 0 in stock");
});

test("h11, h12: move to another shop, and a shelf count", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); await s.addShop("Second shop"); const a = await hold(s, pads, 2); await open(page, s.owner, `/stock/${pads}`); await menu(page, "Move to another shop"); await expect(sheet(page)).toContainText("1 free"); await expect(sBtn(page, "How many: more")).toBeDisabled(); await sBtn(page, "Move stock").click(); await toast(page, /^Moved 1|check_circle.*Moved 1/); expect(s.count(pads)).toBe(2);
  if (!isPhone(page)) return; const id = (await s.must("POST", "/counts", { shopId: s.shop })).countId; await page.goto(`/counts/${id}/shelf?shelf=`); await row(page, "Front brake pads").getByRole("button").first().click(); await expect(sheet(page)).toContainText("2 are held. Count them too."); await sheet(page).getByRole("textbox", { name: "How many on the shelf" }).fill("1"); await expect(sheet(page)).toContainText("Fewer than the 2 held for customers."); await look(page, "hold-count"); expect(status(a)).toBe("held Andre Brown");
});

test("h13, h14, h15: call, WhatsApp, search, and shops", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts("Half Way Tree Auto"); const two = await s.addShop("Second shop"); const plug = await s.item({ name: "Spark plug", brand: "NGK", partNumber: "BKR6E", price: 850, count: 20 }); const far = await s.item({ shopId: two, name: "Far away part", price: 1234567.5, count: 5 });
  await hold(s, pads, 2); await hold(s, plug, 4, "Devon Clarke", { hours: 2, phone: "876 555 0163" }); for (const n of ["Simone Grant", "Paul Reid", "Tanya Lee", "Omar Bent"]) await hold(s, plug, 1, n, { phone: null }); await hold(s, far, 1, "Far Customer"); await open(page, s.owner, "/holds");
  await expect(page.getByRole("heading", { name: "Later" })).toBeVisible(); await expect(row(page, "Devon Clarke")).toContainText(/[ap]m/); await expect(row(page, "Far Customer")).toHaveCount(0); await look(page, "holds"); const find = page.getByRole("searchbox", { name: "Search holds" });
  await find.fill("devon"); await expect(row(page, /for|Clarke/).filter({ hasText: "Clarke" })).toHaveCount(1); await expect(row(page, "Andre Brown")).toHaveCount(0); await find.fill("555 0142"); await expect(row(page, "Andre Brown")).toHaveCount(1); await find.fill("bkr6e"); await expect(row(page, "Tanya Lee")).toBeVisible(); await expect(row(page, "Andre Brown")).toHaveCount(0); await find.fill("zzz"); await expect(page.getByText("No match")).toBeVisible(); await btn(page, "Clear search").last().click(); expect(page.url()).not.toMatch(/devon|0142/i);
  await btn(page, "All shops").click(); await expect(row(page, "Far Customer")).toContainText("Second shop"); await look(page, "holds-all"); await openHold(page, "Andre Brown"); await expect(sheet(page).getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+18765550142"); const wa = (await sheet(page).getByRole("link", { name: "WhatsApp" }).getAttribute("href"))!; expect(wa).toContain("https://wa.me/18765550142?text="); expect(decodeURIComponent(wa)).toContain(`We're holding 2 × Front brake pads, Toyota at J$4,500 each for you until the end of ${words(1)}.`); expect(decodeURIComponent(wa)).not.toContain("Andre"); await sBtn(page, "Close").click();
  await page.evaluate(() => document.documentElement.classList.remove("dark")); await look(page, "holds-light");
});

test("h18, h21: staff can do all of it; suspended only looks; a double tap and a lost answer", async ({ page }) => {
  only("phone"); const { s, pads } = await parts(); const clerk = await s.join("Sam Staff", "staff"); await open(page, clerk, `/stock/${pads}`); await startHold(page); await fill(page, "Andre Brown");
  let lost = true; await page.route("**/partners/b/*/holds", async (r) => { if (r.request().method() === "POST" && lost) { lost = false; await r.fetch(); return r.abort(); } return r.continue(); }); await sBtn(page, "Hold 1").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await sBtn(page, "Hold 1").dblclick(); await toast(page, "1 held for Andre Brown"); expect(sql(`select count(*) from partners.hold where business_id = ${lit(s.id)}`)).toBe("1");
  await page.goto("/holds"); await more(page, "Andre Brown", "Let it go"); await sBtn(page, "Let it go").click(); await toast(page, "Let go"); await hold(s, pads, 1); sql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${lit(s.id)}`); await page.reload(); await expect(btn(page, "Hold a part")).toBeDisabled(); await openHold(page, "Andre Brown"); await expect(sBtn(page, "Sell")).toBeDisabled(); await expect(sheet(page).getByRole("link", { name: "Call" })).toBeVisible(); await look(page, "hold-suspended");
  expect((await call(clerk, "POST", `/b/${s.id}/holds`, { itemId: pads, qty: 1, name: "A", phone: null, hours: 2 })).status).toBe(423);
});

test("h22, h23: two people, couldn't load, offline", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const clerk = await s.join("Sam Staff", "staff"); const a = await hold(s, pads, 3); await open(page, s.owner, "/holds"); await expect(row(page, "Andre Brown")).toBeVisible(); const p2 = await as(page, clerk, "/holds"); await more(p2, "Andre Brown", "Let it go"); await sBtn(p2, "Let it go").click(); await toast(p2, "Let go"); await p2.context().close(); await openHold(page, "Andre Brown"); await sBtn(page, "Sell").click(); await sBtn(page, "Record sale").click(); await expect(sheet(page)).toContainText("This hold has ended"); expect(status(a)).toBe("let_go"); await sBtn(page, "Clear list").click(); await sBtn(page, "Close").click();
  await hold(s, pads, 1, "Paul Reid"); await page.reload(); await expect(row(page, "Paul Reid")).toBeVisible(); await page.context().setOffline(true); await expect(btn(page, "Hold a part")).toBeDisabled(); await expect(row(page, "Paul Reid")).toBeVisible(); await look(page, "holds-offline"); await page.context().setOffline(false);
  await page.route("**/partners/b/*/holds", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" })); await page.goto("/holds"); await expect(page.getByText("Couldn't load the holds")).toBeVisible({ timeout: 20_000 }); await look(page, "holds-failed"); await page.unroute("**/partners/b/*/holds"); await btn(page, "Try again").click(); await expect(row(page, "Paul Reid")).toBeVisible();
});

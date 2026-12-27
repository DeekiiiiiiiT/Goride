import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { fakeJaa } from "./fakeJaaSite.mjs";
import { A, balance, everyday, FILLS, limits, openBooks, transactions } from "./gasCardFake";
import { apiJson, BASE, DESKTOP, FIXTURES, logins, look, num, ORG, ORG2, PHONE, refreshAdminState, resetJaa, snapshotSeedEntries, sql, statePath, tab, TABLET } from "./jaaPullHelpers";

/** Gas card money on the screens: Fleet Admin and the fleet's own Fuel Cards. LOCAL TEST COPY and a pretend JAA only. */
const LOGIN = { username: "tc-gas", password: "tc-made-up-gas" };
let site: Awaited<ReturnType<typeof fakeJaa>>;
let browser: Browser;
let fleetState: Awaited<ReturnType<Awaited<ReturnType<Browser["newContext"]>>["storageState"]>>;

test.beforeAll(async () => {
  await refreshAdminState(); resetJaa(); snapshotSeedEntries();
  site = await fakeJaa(5187);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: DESKTOP });
  await page.goto(`${BASE}/login`);
  await page.locator("#email").fill(logins.accounts.fleetOwner.email);
  await page.locator("#password").fill(logins.accounts.fleetOwner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator("#password").waitFor({ state: "detached", timeout: 45_000 });
  await page.waitForTimeout(1500);
  fleetState = await page.context().storageState();
  await page.close();
});
test.afterAll(async () => { sql(`delete from fleet.gas_card_holder where card_code = '00002920RN0003'`); resetJaa(); await browser?.close(); await site?.close(); });
test.beforeEach(() => {
  sql(`delete from fleet.gas_card_holder where card_code = '00002920RN0003'`);
  resetJaa();
  Object.assign(site.jaa, { mode: "ok", tries: 0, hits: [], breaks: {}, asked: {}, login: { user: LOGIN.username, pass: LOGIN.password } });
  everyday(site.jaa);
  openBooks(ORG);
});
test.afterEach(async () => { for (const c of browser.contexts()) await c.close(); });

const again = () => sql("update fleet.jaa_auto_run set started_at = started_at - interval '1 hour', finished_at = finished_at - interval '1 hour'");
const signIn = () => apiJson("/jaa-auto/login", { method: "PUT", body: LOGIN });
async function update() {
  again();
  expect((await apiJson("/jaa-auto/run", { method: "POST" })).status).toBe(200);
  await expect.poll(async () => (await apiJson("/jaa-auto")).json.running, { timeout: 40_000 }).toBe(false);
}
async function staff(size = DESKTOP, path = "/admin/gas-cards"): Promise<Page> {
  const ctx = await browser.newContext({ viewport: size, storageState: statePath(), deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(BASE + path);
  await page.getByTestId("jaa-page").waitFor({ timeout: 30_000 });
  return page;
}
async function fleet(size = DESKTOP): Promise<Page> {
  const ctx = await browser.newContext({ viewport: size, storageState: fleetState, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/fuel-cards`);
  return page;
}
/** How far the page, or a table on it, runs past what is on screen. */
const wide = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth,
  ...[...document.querySelectorAll("table")].map((t) => Math.round(t.getBoundingClientRect().right - (t.parentElement as HTMLElement).getBoundingClientRect().right))));

test("S1. First time: no login, a clear next step, one Save, then Update now", async ({}, ti) => {
  const page = await staff();
  await expect(page.getByTestId("gc-updated")).toHaveText("Not updated yet");
  await expect(page.getByTestId("gc-update-reason")).toHaveText("Save the JAA login first.");
  await page.getByTestId("gc-set-up").click();
  await page.getByTestId("gc-username").fill(LOGIN.username);
  await page.getByTestId("gc-login-save").click();
  await expect(page.getByTestId("gc-login").getByRole("alert")).toHaveText("Type both the JAA username and password.");
  await page.getByTestId("gc-password").fill(LOGIN.password);
  await page.getByTestId("gc-schedule").click();
  await page.getByTestId("gc-add-time").click();
  await page.getByTestId("gc-login-save").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Login saved. Press Update now to try it.");
  await expect(page.getByTestId("gc-saved-name")).toHaveText(LOGIN.username);
  await expect(page.getByTestId("gc-time")).toHaveCount(2);
  expect(await page.content()).not.toContain(LOGIN.password);
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-plan")).toHaveText("By itself every day at 6:00 AM, 2:00 PM");
  await page.getByTestId("gc-update").click();
  await expect(page.getByTestId("gc-update")).toHaveText(/Updating/);
  await expect(page.getByTestId("jaa-note")).toContainText("Updated: 3 new fills · 1 declined · 1 waiting for you.", { timeout: 40_000 });
  const money = page.getByTestId("gc-money");
  for (const t of ["Adds up", "J$31,026.95", "J$30,646.15", "J$380.80"]) await expect(money).toContainText(t);
  await expect(page.getByTestId("gc-update")).toBeDisabled();
  await expect(page.getByTestId("gc-update-reason")).toContainText("Works again at");
  await look(page, ti, "gc-admin-desktop");
  await tab(page, "Settings");
  await expect(page.getByTestId("gc-login")).toContainText("Working");
  await look(page, ti, "gc-admin-desktop-settings");
  await tab(page, "Overview");
  await page.reload();
  await expect(money).toContainText("J$30,646.15");
});

test("S2. A failed update warns on the page, keeps the last numbers, and can be switched off", async ({}, ti) => {
  await signIn(); await update();
  site.jaa.breaks = { "Company Balance": "down" };
  await update();
  const page = await staff();
  await expect(page.getByTestId("gc-failed")).toContainText("JAA's website isn't answering. Try again later. The numbers here are from the last good update.");
  await expect(page.getByTestId("gc-money")).toContainText("J$30,646.15");
  await look(page, ti, "gc-admin-failed");
  await tab(page, "History");
  await expect(page.getByTestId("gc-update-row").first()).toContainText("Failed");
  await look(page, ti, "gc-admin-desktop-history");
  await tab(page, "Settings");
  await page.getByTestId("gc-tell").click();
  await page.getByTestId("gc-login-save").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Saved.");
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-money")).toBeVisible();
  await expect(page.getByTestId("gc-failed")).toHaveCount(0);
});

test("S2b. A failed update Roam will try again says when, on the page, in History and on a phone", async ({}, ti) => {
  await signIn(); await update();
  site.jaa.breaks = { "Company Balance": "down" };
  await update();
  sql("update fleet.jaa_auto set retry_at = date_trunc('minute', now()) + interval '20 minutes' where id");
  const words = /JAA's website isn't answering\. Roam tries again at \d+:\d\d [AP]M\./;
  const page = await staff();
  await expect(page.getByTestId("gc-failed")).toContainText(words);
  await expect(page.getByTestId("gc-failed")).not.toContainText("Try again later");
  await tab(page, "History");
  await expect(page.getByTestId("gc-update-row").first()).toContainText(words);
  await look(page, ti, "gc-admin-retry-history");
  await page.setViewportSize({ width: 393, height: 852 });
  await page.reload();
  await expect(page.getByTestId("gc-update-row").first()).toContainText(words);
  await look(page, ti, "gc-admin-retry-phone");
});

test("S3. JAA refuses the login: says so and asks for it again", async () => {
  await apiJson("/jaa-auto/login", { method: "PUT", body: { ...LOGIN, password: "wrong" } });
  await update();
  const page = await staff();
  await expect(page.getByTestId("gc-set-up")).toHaveText(/Save login again/);
  await page.getByTestId("gc-set-up").click();
  await expect(page.getByTestId("gc-login")).toContainText("JAA said no");
  await page.getByTestId("gc-password").fill(LOGIN.password);
  await page.getByTestId("gc-login-save").click();
  await expect(page.getByTestId("gc-login")).toContainText("Saved, not tried yet");
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-update")).toBeVisible();
});

test("S4. Two fleets: a payment waits, is shared out, can be changed; it must add up", async ({}, ti) => {
  sql(`insert into fleet.gas_card_holder (card_code, organization_id, from_at) values ('00002920RN0003', '${ORG2}', '2026-10-01T05:00:00Z')`);
  await signIn(); await update();
  const page = await staff();
  await expect(page.getByTestId("gc-money")).toContainText("J$50,000");
  await expect(page.getByTestId("gc-payments")).toContainText("2 to share");
  await expect(page.getByTestId("gc-fleet")).toHaveCount(2);
  await page.locator('[data-receipt="90002-1"]').getByTestId("gc-share").click();
  const box = page.getByRole("dialog");
  await box.getByTestId("gc-share-amount").first().fill("10,000");
  await expect(box.getByTestId("gc-share-left")).toHaveText("J$20,000 left to share");
  await expect(box.getByTestId("gc-share-save")).toBeDisabled();
  await box.getByTestId("gc-share-amount").nth(1).fill("25000");
  await expect(box.getByTestId("gc-share-left")).toHaveText("J$5,000 too much");
  await box.getByTestId("gc-share-amount").nth(1).fill("20000");
  await expect(box.getByTestId("gc-share-left")).toHaveText("All shared");
  await look(page, ti, "gc-admin-share");
  await box.getByTestId("gc-share-save").click();
  await expect(page.getByTestId("jaa-note")).toHaveText(/Payment shared/);
  await expect(page.getByTestId("gc-payments")).toContainText("1 to share");
  expect(num(`select sum(amount) from fleet.gas_card_payment_share where receipt = '90002-1'`)).toBe(30000);
  await page.locator('[data-receipt="90002-1"]').getByTestId("gc-share").click();
  await box.getByRole("button", { name: /^All to/ }).first().click();
  await box.getByTestId("gc-share-save").click();
  await expect(box).toHaveCount(0);
  expect(num(`select count(*) from fleet.gas_card_payment_share where receipt = '90002-1'`)).toBe(1);
  expect((await apiJson("/jaa-auto")).json.check.difference).toBe(0);
});

test("S5. Lines waiting for staff: save as fuel or leave out; money back can only be left out", async ({}, ti) => {
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: A, at: "2026-12-18 07:00:00", receipt: "ZZ9000000013", amount: -300 }]);
  await signIn(); await update();
  const page = await staff();
  const rows = page.getByTestId("jaa-unmatched-row");
  await expect(rows).toHaveCount(2);
  const back = rows.filter({ hasText: "Money back from JAA" }), odd = rows.filter({ hasText: "JAA's answer isn't clear" });
  await expect(back.getByTestId("jaa-held-fuel")).toHaveCount(0);
  await look(page, ti, "gc-admin-waiting");
  await odd.getByTestId("jaa-held-fuel").click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();
  await expect(rows).toHaveCount(2);
  await odd.getByTestId("jaa-held-fuel").click();
  await page.getByTestId("gc-line-confirm").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Saved as fuel.");
  await expect(page.getByTestId("gc-money")).toContainText("J$29,646.15");
  await back.getByTestId("jaa-held-leave").click();
  await page.getByTestId("gc-line-confirm").click();
  await expect(rows).toHaveCount(0);
});

test("S6. Card fee: a wrong amount is refused; a new fee from this month moves the money; a loss is pointed out", async () => {
  await signIn(); await update();
  const page = await staff(DESKTOP, "/admin/gas-cards/fee");
  await expect(page.getByTestId("gc-fee-now")).toHaveText("J$500");
  await page.getByTestId("gc-fee-amount").fill("-5");
  await page.getByTestId("gc-fee-save").click();
  await expect(page.getByTestId("gc-fee").getByRole("alert")).toHaveText("Enter an amount from 0 to 100,000.");
  await page.getByTestId("gc-fee-amount").fill("300");
  await page.getByTestId("gc-fee-save").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Card fee saved: J$300 from Dec 2026.");
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-money")).toContainText("J$31,046.15");
  await expect(page.getByTestId("gc-note")).toContainText("JAA charges J$404.80 a card. Fleets pay J$300.");
});

test("S7. Doesn't add up is said plainly, with the likely reason", async () => {
  site.jaa.reports["Company Balance"] = balance(30026.95);
  await signIn(); await update();
  const page = await staff();
  await expect(page.getByTestId("gc-money")).toContainText("Doesn't add up");
  await expect(page.getByTestId("gc-note").first()).toHaveText(/J\$1,000 doesn't add up with JAA\. 1 line waiting for you may be why\./);
});

test("S8. Remove login asks first; typing is kept while the page refreshes", async () => {
  await signIn(); await update();
  const page = await staff(DESKTOP, "/admin/gas-cards/login");
  await page.getByTestId("gc-login").getByRole("button", { name: "Change" }).click();
  await page.getByTestId("gc-username").fill("someone-else");
  await page.getByRole("button", { name: "Keep the old one" }).click();
  await expect(page.getByTestId("gc-saved-name")).toHaveText(LOGIN.username);
  await page.getByTestId("gc-login").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByTestId("gc-saved-name")).toBeVisible();
  await page.getByTestId("gc-login").getByRole("button", { name: "Remove" }).click();
  await page.getByTestId("gc-login-remove").click();
  await expect(page.getByTestId("gc-login")).toContainText("Not saved");
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-set-up")).toBeVisible();
});

test("S9. The money can't load: the rest of the page works, Try again brings it back", async () => {
  const ctx = await browser.newContext({ viewport: DESKTOP, storageState: statePath() });
  const page = await ctx.newPage();
  await page.route("**/jaa-auto", (r) => r.fulfill({ status: 500, body: "{}" }));
  await page.goto(`${BASE}/admin/gas-cards`);
  await expect(page.getByText("Couldn't load the JAA money")).toBeVisible({ timeout: 30_000 });
  await tab(page, "By hand");
  await expect(page.getByTestId("jaa-status")).toBeVisible();
  await tab(page, "Overview");
  await page.unroute("**/jaa-auto");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("gc-money")).toBeVisible();
});

test("S10. Phone: the money first, one main button, every part one tap away, nothing wider than the screen", async ({}, ti) => {
  await signIn(); await update(); again();
  const page = await staff(PHONE);
  await expect(page.getByTestId("gc-money")).toContainText("J$30,646.15");
  await expect(page.getByTestId("gc-update")).toBeEnabled();
  await look(page, ti, "gc-admin-phone");
  expect(await wide(page)).toBeLessThanOrEqual(0);
  for (const [go, part] of [["gc-go-fleets", "gc-fleets"], ["gc-go-payments", "gc-payments"], ["gc-go-updates", "gc-updates"]]) {
    await page.getByTestId(go).click();
    await expect(page.getByTestId(part)).toBeVisible();
    await page.getByRole("button", { name: "Back" }).waitFor();
    await look(page, ti, `${part}-phone`);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByTestId("gc-money")).toBeVisible();
  }
  for (const [name, part] of [["JAA login", "gc-login"], ["Card fee", "gc-fee"], ["Upload statement", "jaa-upload-kind"], ["Pull log", "jaa-log"]]) {
    await page.getByTestId("jaa-more").click();
    await page.getByRole("dialog").getByText(name, { exact: true }).click();
    await expect(page.getByTestId(part)).toBeVisible();
    await look(page, ti, `${part}-phone`);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Back" }).click();
  }
  await page.getByTestId("gc-update").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Updated: 0 new fills", { timeout: 40_000 });
});

test("S11. Tablet: the desktop layout, nothing cut off", async ({}, ti) => {
  await signIn(); await update();
  const page = await staff(TABLET);
  await expect(page.getByTestId("gc-money")).toContainText("Adds up");
  for (const name of ["Overview", "History", "By hand", "Settings"] as const) {
    await tab(page, name);
    await page.waitForTimeout(400);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await look(page, ti, `gc-admin-tablet-${name}`);
  }
});

test("S12. A fleet sees its money, what it spent, and what is left on each card", async ({}, ti) => {
  await signIn(); await update();
  const page = await fleet();
  const box = page.getByLabel("Roam fuel card money");
  await expect(box).toContainText("J$30,646.15", { timeout: 40_000 });
  for (const t of ["Updated today", "Spent today", "Spent this week", "Spent this month"]) await expect(box).toContainText(t);
  await expect(page.getByTestId("fuel-money-low")).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: "RN0001" });
  await expect(row).toContainText("J$5,000.00");
  await expect(row).toContainText("of J$10,000.00 a week");
  await expect(page.getByRole("row").filter({ hasText: "RN0002" })).toContainText("All that’s on the account");
  await expect(page.getByLabel("Fuel card statements")).toContainText("Last top-up: J$30,000.00 on 14 Dec · Card charge: J$500.00 a card each month");
  // Nothing of Roam's own account reaches a fleet.
  const mine = await page.content();
  for (const secret of ["31,026.95", "404.8", "380.80"]) expect(mine).not.toContain(secret);
  await look(page, ti, "gc-fleet-desktop");
  await row.getByRole("button", { name: "View transactions" }).click();
  await expect(page.getByRole("dialog")).toContainText("Card details");
});

test("S13. A fleet running low or owing is told, in amber or red", async ({}, ti) => {
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: A, at: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) + " 08:00:00", receipt: "ZZ9000000014", amount: 25000 }]);
  await signIn(); await update();
  let page = await fleet();
  await expect(page.getByTestId("fuel-money-low")).toContainText("Fuel money is low", { timeout: 40_000 });
  await look(page, ti, "gc-fleet-low");
  site.jaa.reports["Company Transactions"] = transactions([...FILLS, { card: A, at: "2026-12-20 08:00:00", receipt: "ZZ9000000014", amount: 25000 }, { card: A, at: "2026-12-20 09:00:00", receipt: "ZZ9000000015", amount: 10000 }]);
  resetJaa(); openBooks(ORG); await signIn(); await update();
  page = await fleet();
  await expect(page.getByLabel("Roam fuel card money")).toContainText("You owe Roam J$4,353.85", { timeout: 40_000 });
});

test("S14. Fuel Cards on a phone and a tablet", async ({}, ti) => {
  await signIn(); await update();
  const page = await fleet(PHONE);
  const stats = page.getByTestId("phone-stats");
  await expect(stats).toContainText("J$30,646.15", { timeout: 40_000 });
  for (const t of ["Fuel money left", "Spent today", "This week", "This month"]) await expect(stats).toContainText(t);
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await look(page, ti, "gc-fleet-phone");
  await page.getByRole("button", { name: "Account and months" }).click();
  await expect(page.getByRole("dialog")).toContainText("Updated today");
  await look(page, ti, "gc-fleet-phone-more");
  await page.keyboard.press("Escape");
  await page.getByText(/RN0001/).first().click();
  await expect(page.getByRole("dialog")).toContainText("Left on card");
  await look(page, ti, "gc-fleet-phone-card");
  const t = await fleet(TABLET);
  await expect(t.getByLabel("Roam fuel card money")).toContainText("J$30,646.15", { timeout: 40_000 });
  expect(await wide(t)).toBeLessThanOrEqual(0);
  await look(t, ti, "gc-fleet-tablet");
});

test("S15. Fuel Cards can't load the money: says so, Try again works, the cards still show", async () => {
  await signIn(); await update();
  const ctx = await browser.newContext({ viewport: DESKTOP, storageState: fleetState });
  const page = await ctx.newPage();
  await page.route("**/fuel/card-account", (r) => r.fulfill({ status: 400, body: "{}" }));
  await page.goto(`${BASE}/fuel-cards`);
  await expect(page.getByText(/Couldn’t load your fuel money/)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("row").filter({ hasText: "RN0001" })).toBeVisible();
  await page.unroute("**/fuel/card-account");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Roam fuel card money")).toContainText("J$30,646.15", { timeout: 40_000 });
});

test("S16. Tabs: each has its own link, Back and reload keep it, old links still open the right place", async ({}, ti) => {
  await signIn(); await update();
  const page = await staff();
  const on = (name: string) => expect(page.getByTestId(`gc-tab-${name}`)).toBeVisible();
  for (const [name, id, parts] of [["History", "history", ["gc-updates", "jaa-imports"]], ["By hand", "by-hand", ["jaa-status", "jaa-log", "jaa-settings"]], ["Settings", "setup", ["gc-login", "gc-fee"]]] as const) {
    await tab(page, name);
    await expect(page).toHaveURL(new RegExp(`/admin/gas-cards/${id}$`));
    for (const p of parts) await expect(page.getByTestId(p)).toBeVisible();
    await expect(page.getByTestId("gc-money")).toHaveCount(0);
    await page.reload();
    await on(id);
    await look(page, ti, `gc-admin-tab-${id}`);
  }
  await page.goBack(); await on("by-hand");
  await page.goForward(); await on("setup");
  for (const [old, id] of [["login", "setup"], ["fee", "setup"], ["imports", "history"], ["updates", "history"], ["log", "by-hand"], ["settings", "by-hand"], ["payments", "overview"], ["fleets", "overview"]]) {
    await page.goto(`${BASE}/admin/gas-cards/${old}`);
    await on(id);
  }
  await page.goto(`${BASE}/admin/gas-cards/upload`);
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await on("by-hand");
  // A tab's link opened on a phone lands on that part's own screen.
  for (const [link, part] of [["setup", "gc-login"], ["history", "gc-updates"], ["by-hand", "jaa-log"]]) {
    const p = await staff(PHONE, `/admin/gas-cards/${link}`);
    await expect(p.getByTestId(part)).toBeVisible();
  }
});

test("S17. The wait is staff's to choose: no wait means Update now again at once", async () => {
  await signIn(); await update();
  const page = await staff();
  await expect(page.getByTestId("gc-update-reason")).toContainText("Works again at");
  await tab(page, "Settings");
  await expect(page.getByTestId("gc-wait")).toHaveValue("30");
  await page.getByTestId("gc-wait").selectOption({ label: "No wait" });
  await page.getByTestId("gc-login-save").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Saved.");
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-update")).toBeEnabled();
  await expect(page.getByTestId("gc-update-reason")).toHaveCount(0);
  await page.getByTestId("gc-update").click();
  await expect(page.getByTestId("jaa-note")).toContainText("Updated:", { timeout: 40_000 });
  await expect(page.getByTestId("gc-update")).toBeEnabled();
  await page.reload();
  await tab(page, "Settings");
  await expect(page.getByTestId("gc-wait")).toHaveValue("0");
});

test("S18. Changing tab keeps what is typed, and says when something waits on By hand", async () => {
  await signIn(); await update();
  const page = await staff(DESKTOP, "/admin/gas-cards/setup");
  await page.getByTestId("gc-wait").selectOption({ label: "5 minutes" });
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-login")).toBeHidden();
  await expect(page.getByTestId("gc-pull-elsewhere")).toHaveCount(0);
  await tab(page, "Settings");
  await expect(page.getByTestId("gc-wait")).toHaveValue("5");
  await expect(page.getByTestId("gc-login-save")).toBeEnabled();
  await tab(page, "By hand");
  await page.getByTestId("jaa-upload-button").click();
  await page.locator('input[type="file"]').setInputFiles(`${FIXTURES}/basic.csv`);
  await page.getByRole("button", { name: "Check file" }).click();
  await page.getByTestId("jaa-upload-preview").waitFor();
  await tab(page, "History");
  await expect(page.getByTestId("gc-pull-elsewhere")).toContainText("An upload is waiting to be saved.");
  await page.route("**/jaa-import", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.getByTestId("gc-pull-elsewhere").getByRole("button", { name: "See it" }).click();
  await page.getByTestId("jaa-upload-save").click();
  await expect(page.getByTestId("jaa-page").getByRole("alert")).toBeVisible();
  await tab(page, "History");
  await expect(page.getByTestId("gc-pull-elsewhere")).toContainText("The upload wasn't saved.");
  await page.unroute("**/jaa-import");
  await tab(page, "By hand");
  await page.getByTestId("jaa-upload-save").click();
  await page.getByTestId("jaa-summary").waitFor();
  await tab(page, "Overview");
  await expect(page.getByTestId("gc-pull-elsewhere")).toContainText("The upload is saved.");
});

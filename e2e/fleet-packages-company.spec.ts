import { randomUUID } from "node:crypto";
import { chromium, expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { receiptLink, runtime } from "./driverPayCheckHelpers";
import { ANDRE, as, asStaff, change, email, HARBOUR, off, backOn, resetPlans, settle, signIn, sql } from "./planHelpers";
import { TESTCOPY_API, TESTCOPY_LOGINS, testcopyUrl } from "./testcopySlot";

/** What a company sees of its plan (docs/plans/fleet-packages.md, screens 1 to 12), packages really on. TEST COPY only; all put back. */
const BASE = testcopyUrl("fleet", "localhost");
const state = (who: string) => `test-results/.fleet-packages-${who}.json`;
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const pop = (page: Page) => page.getByRole("dialog").last();
const errors: string[] = [], misfits: string[] = [];
const ALL = sql(`select string_agg(key, ',') from fleet.product_features where key<>'base'`).split(",");
const today = new Date(Date.now() - 5 * 36e5);
const day = (back = 0) => new Date(today.getTime() - back * 864e5).toISOString().slice(0, 10);
const lastWeek = (today.getUTCDay() + 6) % 7 + 5; // a day in the week before this one
const mondayOf = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };

async function signInPage(who: "fleetOwner" | "fleetManager") {
  if (existsSync(state(who)) && Date.now() - statSync(state(who)).mtimeMs < 30 * 60_000) return;
  mkdirSync("test-results", { recursive: true });
  const a = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts[who];
  const b = await chromium.launch(), page = await b.newPage({ storageState: { cookies: [], origins: [] } });
  await page.goto(`${BASE}/login`);
  await page.locator("#email").fill(a.email);
  await page.locator("#password").fill(a.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator("#password").waitFor({ state: "detached", timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.context().storageState({ path: state(who) });
  await b.close();
}
/** Nothing wider than the screen; in pop-ups and plan pages, nothing too small to press. */
async function fits(page: Page, what: string, root?: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => null)))); // a pop-up still growing measures small
  const bad = await page.evaluate(({ least, root }) => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`wider than the screen by ${document.documentElement.scrollWidth - window.innerWidth}`);
    const box = [...document.querySelectorAll('[role="dialog"]')].pop() ?? (root ? document.querySelector(root) : null);
    for (const b of box?.querySelectorAll<HTMLElement>("button, input:not([type=checkbox])") ?? []) {
      const r = b.getBoundingClientRect();
      if (r.width && r.height && r.height < least - 0.5) out.push(`${b.getAttribute("aria-label") ?? b.textContent?.trim().slice(0, 30)}: ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  }, { least: phone(page) ? 48 : 44, root });
  misfits.push(...bad.map((b) => `${what}: ${b}`));
  if (process.env.PK_SHOTS) await page.screenshot({ path: `${process.env.PK_SHOTS}/co-${test.info().project.name}-${what.replace(/\W+/g, "-")}.png` });
}
const go = (page: Page, path: string) => page.goto(`${BASE}/${path}`);
let staff: ReturnType<typeof change>, driverToken = "", ownerCall: Awaited<ReturnType<typeof as>>;
const sendFill = async (more: Record<string, unknown> = {}) => {
  const id = `plan-check-${randomUUID()}`;
  const body = { id, date: day(), time: "10:15", driverId: ANDRE, vehicleId: "tc_car_01", amount: 4200, liters: 21, odometer: 0, type: "Reimbursement", paymentSource: "RideShare_Cash", receiptUrl: receiptLink(), ...more };
  const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel/fuel-entries`, { method: "POST", headers: { apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${driverToken}`, "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify(body) });
  const j = await r.json();
  expect([r.status, j.acceptedForReview]).toEqual([200, true]);
  return { id, review: j.reviewId as string };
};
/** The company's plan is everything except these, from now. Each check sets its own, so one failure doesn't hide the rest. */
const without = async (...features: string[]) => { backOn(HARBOUR, ...ALL); if (features.length) off(HARBOUR, ...features); await settle(); };
const CARE = ["maintenance", "service_papers", "find_parts", "inspections", "warranty_claims"];
/** A fill waits as a transaction until its station is checked, or goes straight in. */
const fills = (id: string) => Number(sql(`select (select count(*) from fleet.fuel_entries where id='${id}') + (select count(*) from fleet.transactions where id='${id}')`));

test.beforeAll(async ({}, info) => {
  info.setTimeout(150_000);
  resetPlans();
  sql(`update fleet.vehicles set left_fleet_on=null, left_fleet_why=null where organization_id='${HARBOUR}'; update fleet.plan_settings set mode='on'`);
  await signInPage("fleetOwner");
  await signInPage("fleetManager");
  [staff, driverToken, ownerCall] = [change(await asStaff("dominionOwner")), await signIn("fleetDriver", email("fleetDriver")), await as("fleetOwner")];
  await settle();
});
test.afterAll(() => {
  resetPlans();
  sql(`delete from fleet.fuel_entries where id like 'plan-check-%'; delete from fleet.transactions where id like 'plan-check-%'; update fleet.vehicles set left_fleet_on=null, left_fleet_why=null where organization_id='${HARBOUR}'`);
});
test.use({ storageState: async ({}, use) => use(existsSync(state("fleetOwner")) ? state("fleetOwner") : undefined) });
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`browser pop-up: ${d.message()}`); void d.dismiss(); });
});
test.afterEach(() => expect(errors).toEqual([]));
const notIn = (page: Page) => page.getByTestId("not-in-plan");

test("1. Everything on: pages open, no View only, plain Profit", async ({ page }) => {
  await go(page, "business-finance");
  await expect(page.getByTestId("bf-kpi-profit")).toContainText("Profit", { timeout: 40_000 });
  await expect(page.getByTestId("bf-kpi-profit")).not.toContainText("before");
  await expect(page.getByRole("button", { name: "View only" })).toHaveCount(0);
  await expect(notIn(page)).toHaveCount(0);
});
test("2. Your plan: what they have, and the bill without a price", async ({ page }) => {
  await without("rental", "tracking", ...CARE);
  await go(page, "settings?tab=plan");
  const plan = page.getByTestId("your-plan");
  await expect(plan.getByRole("list", { name: "In your plan" })).toContainText("Fuel", { timeout: 40_000 });
  await expect(plan.getByRole("list", { name: "You can add" })).toContainText("Rental");
  await expect(plan).not.toContainText("J$0");
  await fits(page, "your plan", '[data-testid="your-plan"]');
});
test("3. The owner asks for a feature, once", async ({ page }) => {
  await without("rental", ...CARE);
  await go(page, "settings?tab=plan");
  await page.getByRole("button", { name: "Ask for Rental" }).click({ timeout: 40_000 });
  await fits(page, "ask for rental");
  await pop(page).getByLabel("Anything we should know?").fill("Two cars to start");
  await pop(page).getByRole("button", { name: "Send" }).click();
  await expect(pop(page)).toContainText("We have your request");
  await pop(page).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Ask for Rental" })).toHaveCount(0);
  expect(sql(`select count(*) from fleet.plan_requests where feature_key='rental' and state='asked'`)).toBe("1");
});
test("4. A feature they never had: gone from the menu, and its page says so", async ({ page }) => {
  await without("rental", ...CARE);
  await go(page, "maintenance");
  await expect(notIn(page)).toContainText("isn’t in your plan", { timeout: 40_000 });
  if (!phone(page)) await expect(page.getByRole("link", { name: /^Maintenance/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ask for this" })).toBeVisible();
  await fits(page, "not in plan", '[data-testid="not-in-plan"]');
  await page.getByRole("button", { name: "Back to dashboard" }).click();
  await expect(notIn(page)).toHaveCount(0);
});
test("5. A manager asks the owner; the owner passes it to Roam", async ({ browser, page }, info) => {
  await without("rental", ...CARE);
  const c = await browser.newContext({ storageState: state("fleetManager"), viewport: info.project.use.viewport });
  const m = await c.newPage();
  await m.goto(`${BASE}/maintenance`);
  await m.getByRole("button", { name: "Ask your owner" }).click({ timeout: 40_000 });
  await pop(m).getByRole("button", { name: "Ask your owner" }).click();
  await expect(pop(m)).toContainText("Your owner will see this");
  await c.close();
  await go(page, "settings?tab=plan");
  await page.getByRole("list", { name: "Your team asked for" }).getByRole("button", { name: "Ask Roam" }).click({ timeout: 40_000 });
  await expect(page.getByRole("list", { name: "Your team asked for" })).toHaveCount(0);
  expect(sql(`select count(*) from fleet.plan_requests where feature_key='maintenance' and state='asked'`)).toBe("1");
});
test("6. Profit says which cost isn't counted, on the page and in the spreadsheet", async ({ page }) => {
  await without("rental", ...CARE);
  await go(page, "business-finance");
  await expect(page.getByTestId("bf-kpi-profit")).toContainText("Profit before maintenance", { timeout: 40_000 });
  await fits(page, "profit before maintenance");
  await go(page, "reports");
  await expect(page.getByText("Profit before maintenance").first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("tab", { name: "Maintenance" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Fuel" })).toHaveCount(1);
  const csv = await csvOf("business,cars,maintenance,year");
  expect(csv).toContain("Profit before maintenance");
  expect(csv).not.toMatch(/^Profit,/m);
  expect(csv).not.toContain("MAINTENANCE");
});
const csvOf = async (tabs: string) => {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-ops/reports/export?format=csv&kind=month&from=${day().slice(0, 8)}01&to=${day()}&tabs=${tabs}`, { headers: { apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${await signIn("fleetOwner", email("fleetOwner"))}` } });
  const t = await r.text();
  expect(r.status, t.slice(0, 200)).toBe(200);
  return t;
};
test("7. Without Driver pay there is no profit, only money in and out", async ({ page }) => {
  await without("driver_pay", "rental", ...CARE);
  await go(page, "business-finance");
  await expect(page.getByTestId("bf-kpi-money-in")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("bf-kpi-money-in")).toContainText("J$", { timeout: 30_000 });
  await expect(page.getByTestId("bf-kpi-profit")).toHaveCount(0);
  await expect(page.getByText(/margin/i)).toHaveCount(0);
  await go(page, "reports");
  await expect(page.getByText("Money in").first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/Not counted here/).first()).toBeVisible();
  await expect(page.locator("main").getByText(/^Profit/)).toHaveCount(0);
  await fits(page, "no profit");
  const csv = await csvOf("business,cars,drivers,year");
  expect(csv).not.toMatch(/Profit/);
  expect(csv).toContain("Not counted here");
});
test("8. Old records stay to look at, with View only saying what it means", async ({ page }) => {
  await without(...ALL);
  await go(page, "fuel-logs");
  const chip = page.getByRole("button", { name: "View only" });
  await expect(chip).toBeVisible({ timeout: 40_000 });
  await chip.click();
  await expect(pop(page)).toContainText("See and export old");
  await fits(page, "view only");
  await pop(page).getByRole("button", { name: "Close" }).last().click();
  await go(page, "toll-tags");
  await expect(notIn(page)).toContainText("Tolls isn’t in your plan", { timeout: 40_000 });
});
test("9. Only Base left: dashboard, cars, drivers and trips still open", async ({ page }) => {
  await without(...ALL);
  for (const path of ["", "vehicles", "drivers", "reports", "settings"]) {
    await go(page, path);
    await expect(page.locator("main")).toBeVisible({ timeout: 40_000 });
    await page.waitForTimeout(1500);
    await expect(notIn(page), path).toHaveCount(0);
    await expect(page.getByText(/something went wrong/i), path).toHaveCount(0);
    await expect(page.locator('[data-sonner-toast][data-type="error"]'), path).toHaveCount(0);
    await fits(page, `base ${path || "dashboard"}`);
  }
});
test("10. A kept fill: keep as a note, and it shows on the driver's notes", async ({ page }) => {
  await without(...ALL);
  const { review } = await sendFill();
  await go(page, "drivers");
  const card = page.getByTestId("kept-work").first();
  await openHeld(page);
  await expect(card).toContainText("Fuel fill", { timeout: 40_000 });
  await expect(card).toContainText("isn’t in your plan");
  await fits(page, "kept note", '[data-testid="kept-work"]');
  await card.getByRole("button", { name: "Keep as a note" }).click();
  await expect(page.getByTestId("kept-work")).toHaveCount(0);
  expect(sql(`select status||'|'||resolution_reason from fleet.driver_work_review where id='${review}'`)).toBe("resolved|Kept as a note");
  await go(page, `drivers/${ANDRE}/profile`);
  await page.getByRole("tab", { name: "Profile" }).click({ timeout: 40_000 });
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(page.getByRole("list", { name: "Sent from the driver app" })).toContainText("Fuel fill");
});
/** On a phone an alert waits behind the bell. */
async function bell(page: Page, title: string, button: string) {
  await expect(page.getByTestId("alerts-bell")).toHaveAttribute("data-tone", /warning|danger/, { timeout: 40_000 });
  await page.getByTestId("alerts-bell").click();
  await page.getByTestId("alerts-list").locator("div, li").filter({ hasText: title }).filter({ has: page.getByRole("button", { name: button }) }).last().getByRole("button", { name: button }).click();
}
/** Held work sits in a pop-up (desktop) or its own screen (phone), behind one button. */
async function openHeld(page: Page) {
  if (phone(page)) return bell(page, "Driver work needing review", "Review");
  const b = page.getByRole("button", { name: /driver work|to check/i }).first();
  await expect(b.or(page.getByTestId("kept-work").first()).first()).toBeVisible({ timeout: 40_000 });
  if (!(await page.getByTestId("kept-work").count())) await b.click();
}
test("11. Feature back on: Add now puts the fill in, once; missing numbers are typed", async ({ page }) => {
  await without(...ALL);
  const a = await sendFill(), b = await sendFill({ amount: 0, liters: 0 });
  await without();
  await go(page, "drivers");
  await openHeld(page);
  const cards = page.getByTestId("kept-work");
  await expect(cards).toHaveCount(2, { timeout: 40_000 });
  await cards.filter({ hasText: "4,200" }).or(cards.first()).first().scrollIntoViewIfNeeded();
  for (let i = 0; i < 2; i++) {
    const n = await cards.count();
    await cards.first().getByRole("button", { name: "Add now" }).click();
    const form = page.getByRole("dialog", { name: "Add this fill" });
    await page.waitForTimeout(600);
    if (await form.count()) {
      await fits(page, "add this fill");
      await expect(form.getByRole("button", { name: "Add fill" })).toBeDisabled();
      await form.getByLabel("Litres").fill("18");
      await form.getByLabel("Total").fill("3,600");
      await form.getByRole("button", { name: "Add fill" }).click();
    }
    await expect(cards).toHaveCount(n - 1, { timeout: 20_000 });
  }
  expect([fills(a.id), fills(b.id)]).toEqual([1, 1]);
  expect(sql(`select abs(amount)::numeric::int from fleet.transactions where id='${b.id}' union all select amount::numeric::int from fleet.fuel_entries where id='${b.id}'`)).toBe("3600");
});
test("12. Closing a week: each waiting thing is added or moved first", async ({ page }) => {
  await without();
  expect((await staff("feature_pause", { feature: "fuel", why: "check" })).status).toBe(200); await settle();
  const when = day(lastWeek), week = mondayOf(when);
  const one = await sendFill({ date: when }), two = await sendFill({ date: when });
  sql(`update fleet.driver_work_review set captured_at='${when}T15:00:00Z' where id in ('${one.review}','${two.review}')`);
  if (phone(page)) {
    await go(page, `week-reconciliation?line=rideshare&step=sources&week=${week}`);
    await bell(page, "2 things to settle first", "See them");
    await expect(pop(page).getByRole("button", { name: "Next week" })).toHaveCount(2);
  }
  await go(page, `week-reconciliation?line=rideshare&step=${phone(page) ? "close" : "sources"}&week=${week}`);
  const bar = page.getByTestId("waiting-week");
  await expect(bar).toContainText("2 things to settle first", { timeout: 60_000 });
  await bar.getByRole("button", { name: "See them" }).click();
  await expect(pop(page)).toContainText("Andre Campbell, ");
  await fits(page, "two to settle");
  await pop(page).getByRole("button", { name: "Next week" }).first().click();
  await expect(pop(page).getByRole("button", { name: "Next week" })).toHaveCount(1);
  await pop(page).getByRole("button", { name: "Add now" }).click();
  await expect(bar).toHaveCount(0, { timeout: 20_000 });
  expect(fills(one.id) + fills(two.id)).toBe(1);
  expect((await staff("feature_resume", { feature: "fuel", why: "check" })).status).toBe(200); await settle();
});
test("13. A car leaves the fleet with its records, and comes back", async ({ page }) => {
  await without();
  await go(page, "vehicles");
  const menu = async () => {
    await page.getByRole("button", { name: /4109TC/ }).filter({ hasNotText: "4109TC" }).last().click({ timeout: 40_000 });
    await page.getByRole("menuitem", { name: "Left the fleet" }).or(page.getByRole("button", { name: "Left the fleet" })).first().click();
  };
  await menu();
  await expect(pop(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await pop(page).getByRole("button", { name: "Sold" }).click();
  await expect(pop(page)).toContainText("All its records stay");
  await fits(page, "left the fleet");
  await pop(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const gone = sql(`select id||'|'||left_fleet_why from fleet.vehicles where organization_id='${HARBOUR}' and left_fleet_on is not null`);
  expect(gone).toContain("|sold");
  const list = (await ownerCall("GET", "/fleet-core/vehicles")).j;
  expect(JSON.stringify(list)).toContain('"leftFleetWhy":"sold"');
  await expect(page.getByText("Left the fleet").first()).toBeVisible();
  await page.reload();
  await menu();
  await pop(page).getByRole("button", { name: "Back in the fleet" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sql(`select count(*) from fleet.vehicles where organization_id='${HARBOUR}' and left_fleet_on is not null`)).toBe("0");
});
test("14. No signal: the last plan stays; a failed Your plan can be tried again", async ({ page, context }) => {
  await without(...CARE);
  await go(page, "maintenance");
  await expect(notIn(page)).toBeVisible({ timeout: 40_000 });
  await context.route("**/your-plan**", (r) => r.abort());
  await page.reload();
  await expect(notIn(page)).toBeVisible({ timeout: 40_000 });
  await go(page, "settings?tab=plan");
  await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible({ timeout: 40_000 });
  await context.unroute("**/your-plan**");
  await page.getByRole("button", { name: /Try again/ }).click();
  await expect(page.getByTestId("your-plan")).toBeVisible({ timeout: 20_000 });
});
test("15. Only watching: nothing is taken away", async ({ page }) => {
  sql(`update fleet.plan_settings set mode='watch'`); await settle();
  await go(page, "maintenance");
  await page.waitForTimeout(4000);
  await expect(notIn(page)).toHaveCount(0);
});
test("16. View only on everything: no page offers to add or change", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/your-plan/state", (r) => r.fulfill({ json: { mode: "on", sure: true, from: "live", features: Object.fromEntries(["base", ...ALL].map((k) => [k, { state: k === "base" ? "on" : "view", why: "package", paused: false }])) } }));
  const adds = /(^|[a-z_])\s*(Add (fuel|card|tag)|New policy|Create default policy|Import tags|Save alert|Save daily cost|Log service|Log odometer|Receive|Issue( kit)?|Reject|Approve|Upload.*|Record.*)$/i;
  const left: string[] = [];
  for (const p of ["fuel-logs", "fuel-reimbursements", "fuel-cards", "fuel-configuration", "toll-management/tag-inventory", "maintenance", "maintenance?tab=papers", "maintenance?tab=requests", "vehicle-operations/inventory", "earnings-policy", "expense-hub", "bank-cards"]) {
    await go(page, p);
    await expect(page.getByRole("button", { name: "View only" }).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    const names = await page.locator("button:visible:not([disabled])").evaluateAll((e) => e.map((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim()));
    left.push(...names.filter((n) => adds.test(n)).map((n) => `${p}: ${n}`));
  }
  expect(left).toEqual([]);
});
test("17. Everything fits and every button is big enough", () => expect(misfits).toEqual([]));

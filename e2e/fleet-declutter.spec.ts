import { expect, test, type Page } from "@playwright/test";
import { isPhone } from "./fleetMaintenanceCheckHelpers";

/** The five cleaned screens: the clutter is gone, alerts sit in the page's header, and the page never moves. */
const ANDRE = "/drivers/a7e50001-0000-4000-8000-000000000003";
const SCREENS: Record<string, string> = {
  dashboard: "/", logs: "/fuel-logs",
  driver: ANDRE, "driver-financial": `${ANDRE}/financial`, "driver-activity": `${ANDRE}/activity`, "driver-quality": `${ANDRE}/quality`, "driver-wallet": `${ANDRE}/wallet`, "driver-profile": `${ANDRE}/profile`,
  maintenance: "/maintenance", "maintenance-cars": "/maintenance?tab=by-vehicle", "work-orders": "/maintenance?tab=work-orders", schedule: "/maintenance?tab=schedule", requests: "/maintenance?tab=requests", papers: "/maintenance?tab=papers",
  bank: "/bank-cards",
};
const GONE = [
  /at a glance: who is on the road/i, /^Fleet today/i, /^\d+ drivers?$/, /Track consumption, reconcile/i, /from phones ·/i, /\(0\)/, /^Local totals$/i, /All fills add up/i, /Nothing to check$/i,
  /Keep every car safe/i, /^\d+ cars?$/, /Sorted by urgency/i, /Fleet register in step/i, /^Jobs? on \d+ cars?/i, /Every payment in and out/i, /Roam knows what these are/i, /How the driver's online time/i, /Distance on this driver's trips/i, /Every service you've logged/i, /Cars sent to the shop/i, /Parts that fit each car/i, /^Nothing waiting$/i,
];
const drift = (findings: object[]) => ({ checkedAt: "2026-12-26T05:35:00Z", findings, mismatchCount: findings.length, error: null });
const DEC = { kind: "month_mismatch", month: "2026-12", booked: 59000, countable: 65629.5 };
const WEEK = { kind: "week_mismatch", weekStart: "2026-12-14", weekEnd: "2026-12-20", report: 10, books: 12, wallet: 10 };
const mockDrift = async (page: Page, body: object) => page.route("**/rpc/fuel_drift_status", (r) => r.fulfill({ json: body }));

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.getByText(/^Loading/).filter({ visible: true }).first().waitFor({ state: "hidden", timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(900);
}
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` }) : null);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
/** Where the first number card or row sits, to prove the page didn't move. */
const top = (page: Page) => page.getByRole("button", { name: isPhone(page) ? /^All numbers|^Filters|^Open filters/ : /^Refresh Data$/ }).filter({ visible: true }).first().evaluate((e) => {
  const main = e.closest("main") ?? document.body;
  return [...main.querySelectorAll("table, ul, [data-testid]:not([data-testid^=page-alert])")].map((x) => Math.round(x.getBoundingClientRect().top)).filter((y) => y > 0).slice(0, 6);
});

for (const [name, path] of Object.entries(SCREENS)) {
  test(`clean: ${name}`, async ({ page }) => {
    await open(page, path);
    for (const words of GONE) await expect(page.locator("main").getByText(words).filter({ visible: true }), String(words)).toHaveCount(0);
    await expect(page.getByText(/Component Integrity Failure/)).toHaveCount(0);
    await fits(page);
    await shot(page, name);
  });
}

test("alert: one problem says how much, opens over the page, and the page doesn't move", async ({ page }) => {
  await mockDrift(page, drift([]));
  await open(page, "/fuel-logs");
  await expect(page.getByTestId("page-alert")).toHaveCount(0);
  const before = await top(page);
  await mockDrift(page, drift([DEC]));
  await open(page, "/fuel-logs");
  if (isPhone(page)) {
    await expect(page.getByTestId("alerts-bell")).toHaveAttribute("data-tone", "warning");
    await expect(page.getByTestId("alerts-bell")).toHaveAttribute("aria-label", /important/);
    expect(await top(page)).toEqual(before);
    await page.getByTestId("alerts-bell").click();
    await page.getByTestId("alerts-list").getByRole("button", { name: "Open", exact: true }).click();
  } else {
    await expect(page.getByTestId("page-alert")).toHaveText("Fuel is off by J$6,629.50");
    expect(await top(page)).toEqual(before);
    await shot(page, "alert-one");
    await page.getByTestId("page-alert").click();
  }
  await expect(page.getByRole("dialog")).toContainText("Fuel is off by J$6,629.50");
  await expect(page.getByRole("dialog")).toContainText("Dec 2026");
  await shot(page, "alert-open");
  if (!isPhone(page)) await fits(page);
});

test("alert: several problems are counted, not added up", async ({ page }) => {
  await mockDrift(page, drift([DEC, WEEK]));
  await open(page, "/fuel-logs");
  if (isPhone(page)) await page.getByTestId("alerts-bell").click();
  await expect(page.getByTestId(isPhone(page) ? "alerts-list" : "page-alert")).toContainText("Fuel numbers don't match (2)");
});

test("alert: Check again clears it when fixed, and says so when it can't run", async ({ page }) => {
  await mockDrift(page, drift([DEC]));
  let ok = false;
  await page.route("**/rpc/fuel_drift_run_now", (r) => (ok ? r.fulfill({ json: drift([]) }) : r.fulfill({ status: 500, json: { message: "down" } })));
  await open(page, "/fuel-logs");
  if (isPhone(page)) {
    await page.getByTestId("alerts-bell").click();
    await page.getByTestId("alerts-list").getByRole("button", { name: "Open", exact: true }).click();
  } else await page.getByTestId("page-alert").click();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("The check could not run. Try again in a minute.")).toBeVisible();
  ok = true;
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("page-alert")).toHaveCount(0);
});

/** Changes one part of the real answers, so an alert can be switched on and off without touching the data. */
async function change(page: Page, key: string, set: (json: any) => void) {
  await page.route(key === "items" ? /\/bank-cards\/accounts$/ : /\/functions\/v1\//, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const res = await r.fetch().catch(() => null);
    if (!res) return r.abort();
    const text = await res.text().catch(() => "");
    if (!text.includes(`"${key}"`)) return r.fulfill({ response: res, body: text });
    const json = JSON.parse(text);
    set(json);
    return r.fulfill({ response: res, json });
  });
}
const walk = (o: any, f: (x: any) => void) => { if (o && typeof o === "object") { f(o); Object.values(o).forEach((v) => walk(v, f)); } };
const bank = (j: any, driversPayHere: boolean) => { j.items = [{ id: "made-up", kind: "bank", bankName: "Test Bank", nickname: "Main", last4: "1111", isActive: true, detailsSet: driversPayHere, driversPayHere }]; };
const HEADER_ALERTS = {
  maintenance: { path: "/maintenance", key: "nightlyRun", on: (j: any) => walk(j, (x) => { if ("nightlyRun" in x) x.nightlyRun = null; }), off: (j: any) => walk(j, (x) => { if ("nightlyRun" in x) x.nightlyRun = { success: true }; }), text: "Last night's check didn't run" },
  driver: { path: ANDRE, key: "completeness", on: (j: any) => walk(j, (x) => { if (x.completeness) Object.assign(x.completeness, { isComplete: false, missingCount: 2 }); }), off: (j: any) => walk(j, (x) => { if (x.completeness) x.completeness.isComplete = true; }), text: "2 completed trips have no money recorded" },
  // The fake company may have no bank account, so this one is made up.
  bank: { path: "/bank-cards", key: "items", on: (j: any) => bank(j, false), off: (j: any) => bank(j, true), text: "Drivers can't see where to send money" },
};
for (const [name, a] of Object.entries(HEADER_ALERTS)) {
  test(`alert on ${name}: sits in the header and nothing moves`, async ({ page }) => {
    const spots = () => page.evaluate(() => [...document.querySelectorAll("main h2, main h3, main table, main ul, main [role=tablist]")].map((x) => Math.round(x.getBoundingClientRect().top + (x.closest("[data-frame=scroll]")?.scrollTop ?? scrollY))).filter((y) => y > 0).slice(0, 5));
    const go = async () => { await open(page, a.path); if (name === "bank") { await page.getByRole("tab", { name: "Accounts" }).or(page.getByRole("button", { name: "Accounts", exact: true })).filter({ visible: true }).first().click(); await page.waitForTimeout(900); } };
    await change(page, a.key, a.off);
    await go();
    await expect(page.getByText(a.text)).toHaveCount(0);
    const before = await spots();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await change(page, a.key, a.on);
    await go();
    if (isPhone(page)) await expect(page.getByTestId("alerts-bell")).toHaveAttribute("data-tone", "warning");
    else await expect(page.getByTestId("page-alert")).toContainText(a.text);
    // Bank: the account row itself changes with the switch, so only what is above it counts.
    const n = name === "bank" ? 2 : 5;
    expect((await spots()).slice(0, n)).toEqual(before.slice(0, n));
    await fits(page);
    await shot(page, `alert-${name}`);
    await page.getByTestId(isPhone(page) ? "alerts-bell" : "page-alert").click();
    await expect(page.locator('[data-testid="alerts-list"], [data-testid="page-alert-list"], [role="dialog"]').filter({ visible: true }).last()).toContainText(a.text);
    await shot(page, `alert-${name}-open`);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}

test("fill details: Total has its own row, no locked words", async ({ page }) => {
  await open(page, "/fuel-logs");
  test.skip(isPhone(page), "The phone's own fill screen is in check:fuel");
  await page.getByRole("button", { name: /^Row actions/ }).filter({ visible: true }).first().click();
  await page.getByRole("menuitem", { name: /View|Details|Open/ }).first().click();
  const box = page.getByRole("dialog");
  await expect(box).toBeVisible();
  const total = await box.getByText(/^(Pump total|Total)$/).first().boundingBox();
  const litres = await box.getByText("Litres", { exact: true }).first().boundingBox();
  expect(litres!.y).toBeGreaterThan(total!.y + 20);
  await expect(box.getByText("Manual Entry")).toHaveCount(0);
  await shot(page, "fill");
});

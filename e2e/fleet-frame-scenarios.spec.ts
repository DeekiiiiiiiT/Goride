import { expect, test, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expectNoSignalSign, searchBox, topBarBack } from "./fleetPhoneFrame";
import { isPhone, openMaintenance } from "./fleetMaintenanceCheckHelpers";
import { openInventory, press } from "./fleetInventoryCheckHelpers";

/**
 * Fleet's phone frame: one top bar, one bell, one bottom bar, and the Android Back button.
 * Test copy only; every answer that has to go wrong is made up here, and nothing is saved.
 *   pnpm check:fleet-frame
 */
const BACK_CODE = ts.transpileModule(readFileSync("apps/fleet/src/components/phone/pressPhoneBack.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2020 },
}).outputText;
/** What the app runs when the phone's own Back is pressed. False: the app would step aside. */
async function phoneBack(page: Page): Promise<boolean> {
  const left = await page.evaluate((code) => new Function("exports", `${code}; return exports.pressPhoneBack();`)({}) as boolean, BACK_CODE);
  await page.waitForTimeout(700);
  return left;
}
const popUp = (page: Page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible');
const scroller = (page: Page) => page.locator('[data-frame="scroll"]').last();
const bell = (page: Page) => page.getByRole("button", { name: /^Alerts/ }).filter({ visible: true }).first();
const go = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1000);
};
const answer = (r: Route, body: unknown, status = 200) =>
  r.fulfill({ status, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(body) });
const HELD = {
  id: "zz-held-1", workType: "handover", driverId: "zz", driverName: "Andre Campbell", vehicleId: null, vehiclePlate: null, vehicleInCompany: false,
  capturedAt: "2026-12-20T15:00:00Z", reason: "MODULE_DISABLED", allowed: ["add", "dont_add"], status: "held", summary: { odometer: 50100 },
};

test.describe("Phone", () => {
  test.beforeEach(({ page }) => test.skip(!isPhone(page), "phone only"));

  for (const [n, name, path] of [[1, "Dashboard", "/"], [2, "Drivers", "/drivers"], [3, "Fleet Vehicles", "/vehicles"], [4, "Statements", "/statements"], [5, "Settings", "/settings"]] as const)
    test(`${n}. ${name}: one name, one bell, and only the list moves`, async ({ page }) => {
      await go(page, path);
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(name);
      await expect(bell(page)).toHaveCount(1);
      await scroller(page).evaluate((e) => e.scrollTo(0, 99_999));
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeInViewport();
      expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
    });

  // The phone's own buttons take 48px at the bottom, as on a real Android phone. The TEST COPY strip stays on.
  const BUTTONS = 48;
  for (const [n, name, path, cards] of [
    [1, "Drivers", "/drivers", /Earned this month/], [2, "By vehicle", "/maintenance?tab=by-vehicle", /^Overdue$/],
    [3, "Work orders", "/maintenance?tab=work-orders", /Needs your OK/], [4, "Fuel logs", "/fuel-logs", /^Spend$/],
    [5, "Review queue", "/fuel-reimbursements", /^To approve$/], [6, "InDrive Wallet", "/indrive-wallet", /InDrive fees/],
    [7, "Ledgers", "/ledgers", /Cash collected/i], [8, "Driver Settlements", "/driver-settlements", /Cash held/i],
  ] as const)
    test(`23.${n} ${name}: the bar clears the phone's buttons and the number cards stay still`, async ({ page }) => {
      await page.addInitScript((px) => {
        document.addEventListener("DOMContentLoaded", () => {
          document.documentElement.style.setProperty("--android-safe-b", `${px}px`);
          document.documentElement.style.setProperty("--android-safe-t", "32px");
        });
      }, BUTTONS);
      await go(page, path);
      const high = page.viewportSize()!.height;
      const more = (await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).last().boundingBox())!;
      expect(more.y + more.height).toBeLessThanOrEqual(high - BUTTONS + 0.5);
      const card = page.getByText(cards).filter({ visible: true }).first();
      await expect(card).toBeVisible({ timeout: 15_000 });
      const fixed = page.locator('[data-frame="fixed"]');
      const still = (await fixed.getByText(cards).count()) > 0;
      // Room enough on a normal phone; on a tiny one the cards may scroll, but the list keeps its room.
      if (high >= 800) expect(still).toBe(true);
      const at = (await card.boundingBox())!.y;
      await scroller(page).evaluate((e) => e.scrollTo(0, 400));
      if (still) expect((await card.boundingBox())!.y).toBe(at);
      expect((await scroller(page).boundingBox())!.height).toBeGreaterThan(high * 0.25);
      expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
    });

  test("24. The number cards settle at every screen height, from tiny to tall", async ({ page }) => {
    test.setTimeout(120_000);
    const broken: string[] = [];
    page.on("pageerror", (e) => broken.push(e.message));
    for (const [path, cards] of [["/indrive-wallet", /InDrive fees/], ["/driver-settlements", /Cash held/i], ["/ledgers", /Cash collected/i]] as const) {
      await go(page, path);
      await expect(page.getByText(cards).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
      for (let h = 400; h <= 900; h += 10) {
        await page.setViewportSize({ width: 360, height: h });
        await page.waitForTimeout(30);
      }
      await expect(page.getByText(cards).filter({ visible: true }).first()).toBeVisible();
      await expect(page.getByText("Component Integrity Failure")).toHaveCount(0);
    }
    expect(broken).toEqual([]);
  });

  test("6. The bell opens and closes, and the page behind has not moved", async ({ page }) => {
    await go(page, "/vehicles");
    await scroller(page).evaluate((e) => e.scrollTo(0, 200));
    const at = await scroller(page).evaluate((e) => e.scrollTop);
    await bell(page).click();
    await expect(page.getByTestId("alerts-list")).toBeVisible();
    await page.getByTestId("alerts-list").getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByTestId("alerts-list")).toBeHidden();
    expect(await scroller(page).evaluate((e) => e.scrollTop)).toBe(at);
  });

  test("7. No signal shows on the bell, moves nothing, and goes away when the signal is back", async ({ page, context }) => {
    await go(page, "/drivers");
    const top = async () => (await scroller(page).boundingBox())!.y;
    const before = await top();
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expectNoSignalSign(page);
    expect(await top()).toBe(before);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByRole("button", { name: /no signal/ })).toHaveCount(0);
  });

  test("8. Search is an icon; typing filters; closing it brings everything back", async ({ page }) => {
    await go(page, "/vehicles");
    await expect(page.getByRole("searchbox").filter({ visible: true })).toHaveCount(0);
    await (await searchBox(page, "Search vehicles")).fill("zzzz");
    await expect(page.getByText(/No vehicles match/).first()).toBeVisible();
    await press(page, "Close search");
    await expect(page.getByText(/No vehicles match/)).toHaveCount(0);
  });

  test("9. Phone Back: a car's page, then the list, then Dashboard, then the app steps aside", async ({ page }) => {
    await go(page, "/vehicles");
    await page.getByText(/Toyota Roomy/).first().click();
    await expect(topBarBack(page)).toBeVisible();
    expect(await phoneBack(page)).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: "Vehicles" })).toBeVisible();
    expect(await phoneBack(page)).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    expect(await phoneBack(page)).toBe(false);
  });

  test("10. Phone Back closes the bell, the menu and a filter sheet, and stays on the page", async ({ page }) => {
    await go(page, "/drivers");
    for (const name of [/^Alerts/, /^More$/, /^Filters/]) {
      await press(page, name);
      await expect(popUp(page).or(page.getByRole("menu")).first()).toBeVisible();
      await phoneBack(page);
      await expect(popUp(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1, name: "Drivers" })).toBeVisible();
    }
  });

  test("11. Phone Back closes Receive stock", async ({ page }) => {
    await openInventory(page);
    await press(page, /^Receive$/);
    await expect(popUp(page).first()).toBeVisible();
    await phoneBack(page);
    await expect(popUp(page)).toHaveCount(0);
  });

  test("12. Phone Back closes a driver report", async ({ page }) => {
    await openInventory(page, "alerts");
    await page.getByTestId("alert-card").filter({ hasText: /driver reports/i }).first().getByRole("button", { name: "Open record" }).click();
    await expect(page.getByRole("dialog", { name: "Driver report" })).toBeVisible();
    await page.waitForTimeout(800);
    await phoneBack(page);
    await expect(page.getByRole("dialog", { name: "Driver report" })).toHaveCount(0);
  });

  test("13. Phone Back answers 'Keep it' to 'Retire for good?'", async ({ page }) => {
    await openInventory(page, "assets");
    await page.getByRole("button", { name: "Open asset" }).first().click();
    await page.waitForTimeout(1000);
    // The page sits over the list, which has its own "More for …" buttons: use the page's.
    await popUp(page).last().getByRole("button", { name: /^More for/ }).click();
    await page.waitForTimeout(800);
    await press(page, /^Retire/);
    const ask = page.getByRole("alertdialog", { name: "Confirm retire" });
    await expect(ask).toBeVisible();
    await phoneBack(page);
    await expect(ask).toHaveCount(0);
    await expect(topBarBack(page)).toBeVisible();
  });

  test("14. Driver filters: nothing shows under the fixed button", async ({ page }) => {
    await go(page, "/drivers");
    await press(page, /^Filters/);
    const gap = await popUp(page).last().evaluate((d) => {
      const b = [...d.querySelectorAll("button")].filter((x) => /^Show /.test(x.innerText)).pop()!;
      let bar: HTMLElement = b;
      while (getComputedStyle(bar).position !== "sticky" && bar.parentElement !== d) bar = bar.parentElement!;
      return Math.round(d.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom);
    });
    expect(gap).toBeLessThanOrEqual(1);
  });

  test("15. A work order that can't load has a Back arrow to the list", async ({ page }) => {
    const card = { id: "zz-wo", status: "sent", stageLabel: "Sent", section: "in_progress", vehicleId: "v", plate: "1234ZZ", carName: "Toyota Roomy", driverName: "Andre Campbell", jobs: ["Engine oil"], inspection: false, when: null, approvedTotal: null, cancelReason: null };
    await page.route(/\/service-work-orders(\/zz-wo)?$/, (r) => (r.request().url().endsWith("zz-wo") ? answer(r, { error: "check" }, 422) : answer(r, { tiles: { needsOk: 0, atShop: 0, atShopCar: null, sent: 1, owedToDrivers: 0, owedLate: 0, toReturn: 0 }, needsOk: [], inProgress: [card], drafts: [], doneThisWeek: [], done: [], cancelled: [] })));
    await openMaintenance(page, "work-orders");
    await page.getByTestId("swo-row").first().getByRole("button").first().click();
    await expect(page.getByText("Couldn't load this work order")).toBeVisible({ timeout: 30_000 });
    await topBarBack(page).click();
    await expect(page.getByTestId("swo-row").first()).toBeVisible();
  });

  test("16. Driver work review: when it can't reload, the drivers come back", async ({ page }) => {
    let broken = false;
    await page.route(/\/driver-work-review$/, (r) => (broken ? answer(r, { error: "check" }, 422) : answer(r, { items: [HELD] })));
    await page.route(/\/driver-work-review\/.+\/actions$/, (r) => { broken = true; return answer(r, { error: "Someone decided it", code: "ALREADY_DECIDED" }, 409); });
    await go(page, "/drivers");
    await bell(page).click();
    await page.getByTestId("alerts-list").getByRole("button", { name: "Review" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: /^Driver work/ })).toBeVisible();
    await page.getByTestId("held-driver-work").getByRole("button").filter({ hasText: /add/i }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Drivers", exact: true })).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("Andre Campbell").filter({ visible: true }).first()).toBeVisible();
  });

  test("17. Service logs can be refreshed from the filter sheet", async ({ page }) => {
    await openMaintenance(page, "service-ledger");
    await press(page, "Filters");
    const again = page.waitForRequest((r) => r.method() === "GET" && /\/functions\/v1\//.test(r.url()) && /maint|service|ledger|work/i.test(r.url()), { timeout: 10_000 });
    await press(page, "Refresh the list");
    await again;
    await expect(popUp(page)).toHaveCount(0);
  });

  test("18. An offer to become the owner waits behind the bell with both answers", async ({ page }) => {
    await page.route(/\/team\/access/, async (r) => {
      const res = await r.fetch();
      return answer(r, { ...(await res.json()), pendingTransfer: { id: "zz", organizationName: "Test Fleet", fromName: "Pat" } });
    });
    await go(page, "/");
    await expect(page.getByText(/wants you to become the owner/)).toHaveCount(0);
    await bell(page).click();
    await page.getByRole("button", { name: "Answer" }).click();
    for (const name of ["Accept", "Decline"]) await expect(popUp(page).last().getByRole("button", { name })).toBeVisible();
  });
});

const alertRow = { id: "zz-al", vehicle_id: "zz-v", license_plate: "1234ZZ", category_name: "Engine oil", severity: "overdue" };
for (const [n, name, what] of [[28, "a maintenance alert", /Engine oil/], [29, "Open Maintenance", /^Open Maintenance$/]] as const) {
  test(`${n}. The bell: ${name} opens Maintenance, on every size`, async ({ page }) => {
    await page.route(/\/maintenance-alerts(\?|$)/, (r) => answer(r, { items: [alertRow] }));
    await go(page, "/drivers");
    const desktop = page.getByRole("button", { name: "Maintenance alerts" }).filter({ visible: true });
    await ((await desktop.count()) ? desktop.first() : bell(page)).click();
    await page.waitForTimeout(500);
    await page.locator('[role="menuitem"]:visible, button:visible').filter({ hasText: what }).first().click();
    await expect(page.getByRole("heading", { name: /^(Maintenance|Home)$/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/maintenance/);
  });
}

test.describe("Phone Back on the import and delete pages", () => {
  test.beforeEach(({ page }) => test.skip(!isPhone(page), "phone only"));

  test("30. Check import goes back to the files; from there it asks before dropping them", async ({ page }) => {
    await page.route(/\/analyze-fleet$/, (r) => answer(r, { success: true, data: { drivers: [], vehicles: [], financials: null, insights: { alerts: [], trends: [], recommendations: [] } } }));
    await page.route(/\/ai\/map-csv$/, (r) => answer(r, { success: true, mapping: {} }));
    await go(page, "/imports");
    await press(page, /^Platform Imports/);
    await press(page, /Upload Uber Trip Activity/);
    const csv = ["Trip UUID,Driver UUID,Driver first name,Driver surname,Vehicle UUID,Number plate,Service type,Trip request time,Trip drop off time,Trip status", "zz-1,zz-d,Andre,Campbell,zz-v,1234ZZ,UberX,2026-12-14 10:00:00,2026-12-14 10:20:00,completed"].join("\n");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "trip_activity_zz.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    const files = page.getByRole("heading", { level: 1, name: "Check files" });
    await expect(files).toBeVisible();
    await press(page, /Analyze Fleet with AI/);
    await expect(page.getByRole("heading", { level: 1, name: "Check import" })).toBeVisible({ timeout: 30_000 });
    await phoneBack(page);
    await expect(files).toBeVisible();
    await expect(page.getByText("trip_activity_zz.csv").first()).toBeVisible();
    await phoneBack(page);
    const ask = page.getByTestId("import-drop-files");
    await expect(ask).toBeVisible();
    await press(page, "Keep files");
    await expect(ask).toHaveCount(0);
    await expect(page.getByText("trip_activity_zz.csv").first()).toBeVisible();
    await topBarBack(page).click();
    await page.getByTestId("import-drop-files-confirm").click();
    await expect(files).toHaveCount(0);
  });

  test("31. Uploads ticked for deletion are forgotten when you go Back", async ({ page }) => {
    const batch = (n: number) => ({ id: `zz-${n}`, fileName: `zz-file-${n}.csv`, type: "uber_trip", status: "completed", recordCount: 3, uploadDate: "2026-12-14T10:00:00Z" });
    await page.route(/\/batches$/, (r) => (r.request().method() === "GET" ? answer(r, [batch(1), batch(2)]) : r.abort()));
    await go(page, "/imports");
    await press(page, /^Delete/);
    const open = () => press(page, /^Import History/);
    await open();
    await press(page, /^Select/);
    await press(page, /^Select zz-file-1/);
    await expect(page.getByRole("button", { name: "Delete selected (1)" })).toBeVisible();
    await phoneBack(page);
    await open();
    await press(page, /^Select/);
    await expect(page.getByRole("button", { name: "Delete selected (0)" })).toBeDisabled();
  });
});

test("19. Dark mode saved earlier: light on phones, still dark on bigger screens", async ({ page }) => {
  await page.route(/settings\/preferences/, (r) => (r.request().method() === "GET" ? answer(r, { darkMode: true }) : r.abort()));
  await page.addInitScript(() => localStorage.setItem("preference_dark_mode", "true"));
  for (const path of ["/", "/settings?tab=general"]) {
    await go(page, path);
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(!isPhone(page));
  }
});

const press2 = async (page: Page, tab: string) => { await page.getByRole("tab", { name: tab }).click(); await page.waitForTimeout(800); };

test("20. Vehicle Analytics: picking a car keeps the place on big screens, opens Health on a phone", async ({ page }) => {
  await go(page, "/");
  if ((page.viewportSize()!.width) < 1024) { await press(page, /^More$/); await press(page, "Analytics"); await press(page, "Vehicle Analytics"); }
  else { await press(page, /^Analytics/); await page.getByRole("menuitem", { name: "Vehicle Analytics" }).or(page.getByRole("button", { name: "Vehicle Analytics" })).filter({ visible: true }).first().click(); }
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(2500);
  if (isPhone(page)) await press2(page, "Activity");
  const pick = page.locator("button, tr, [role=button]").filter({ hasText: /\d{4}\s?TC/ }).filter({ visible: true }).last();
  await pick.scrollIntoViewIfNeeded();
  const at = await scroller(page).evaluate((e) => e.scrollTop);
  await pick.click();
  await page.waitForTimeout(800);
  if (isPhone(page)) await expect(page.getByRole("tab", { name: "Health" })).toHaveAttribute("aria-selected", "true");
  else if (at > 50) expect(await scroller(page).evaluate((e) => e.scrollTop)).toBeGreaterThan(at / 2);
});

test("21. Business Finance on a tablet keeps the dates and the ⋯ button side by side", async ({ page }) => {
  test.skip(page.viewportSize()!.width !== 820, "tablet only");
  await go(page, "/business-finance");
  const more = (await page.getByRole("button", { name: "More Business Finance actions" }).filter({ visible: true }).first().boundingBox())!;
  const row = await page.getByRole("button", { name: "More Business Finance actions" }).filter({ visible: true }).first().evaluate((e) => e.parentElement!.firstElementChild!.getBoundingClientRect().top);
  expect(Math.abs(row - more.y)).toBeLessThan(12);
  expect(more.x).toBeGreaterThan(200);
});

test("22. Tablet and desktop have no phone bars, and Escape closes Issue stock", async ({ page }) => {
  test.skip(isPhone(page), "bigger screens only");
  await go(page, "/vehicles");
  await expect(page.locator('[data-frame="fixed"], [data-frame="footer"]')).toHaveCount(0);
  await openInventory(page);
  await press(page, /^Issue( stock)?$/);
  await expect(popUp(page).first()).toBeVisible();
  await popUp(page).last().getByRole("textbox").or(popUp(page).last().getByRole("button")).first().focus();
  await page.keyboard.press("Escape");
  await expect(popUp(page)).toHaveCount(0);
});

/** The pages beside this one. Tablet: a row of buttons (not on Fuel). Phone: they open from the screen's name. */
const pageRow = (page: Page) => page.locator('nav[aria-label="Business Finance pages"], nav[aria-label="Money pages"]').filter({ visible: true }).first();
const title = (page: Page) => page.getByRole("heading", { level: 1 }).filter({ visible: true }).first();
async function openPages(page: Page) {
  if (!isPhone(page)) return pageRow(page);
  await title(page).getByRole("button").click();
  return popUp(page).getByRole("navigation", { name: "Pages" });
}
async function closePages(page: Page) {
  if (!isPhone(page)) return;
  await page.waitForTimeout(400); // the sheet slides in
  await page.keyboard.press("Escape");
  await expect(popUp(page)).toHaveCount(0);
}
const hasPages = (page: Page, path: string) => isPhone(page) || (page.viewportSize()!.width < 1024 && !path.startsWith("/fuel"));

for (const [n, path] of ["/business-finance", "/week-reconciliation", "/driver-settlements", "/statements", "/expense-hub", "/bank-cards", "/indrive-wallet", "/ledgers",
  "/earnings", "/wallet", "/owed-to-drivers", "/earnings-policy", "/fuel-reimbursements", "/fuel-cards", "/fuel-logs", "/fuel-integrity", "/fuel-configuration"].entries())
  test(`25.${n + 1} ${path}: the page you are on is marked and in view`, async ({ page }) => {
    test.skip(!hasPages(page, path), "no page buttons at this size");
    await go(page, path);
    if (isPhone(page)) await expect(pageRow(page), "no row on the page itself").toHaveCount(0);
    const on = (await openPages(page)).locator('[aria-current="page"]');
    await expect(on).toHaveCount(1);
    const box = (await on.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

for (const [n, path] of ["/business-finance", "/earnings", "/fuel-reimbursements"].entries())
  test(`26.${n + 1} ${path}: every page beside it opens and is marked`, async ({ page }) => {
    test.skip(!hasPages(page, path), "no page buttons at this size");
    await go(page, path);
    const names = await (await openPages(page)).getByRole("button").allInnerTexts();
    expect(names.length).toBeGreaterThan(2);
    await closePages(page);
    for (const name of names) {
      await (await openPages(page)).getByRole("button", { name, exact: true }).click();
      await expect(popUp(page)).toHaveCount(0);
      await page.waitForTimeout(1000);
      const pages = await openPages(page);
      await expect(pages.locator('[aria-current="page"]')).toHaveText(name);
      await closePages(page);
    }
  });

test("27. The phone's Back closes the list of pages and stays on the page", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await go(page, "/statements");
  await openPages(page);
  await expect(popUp(page)).toHaveCount(1);
  await phoneBack(page);
  await expect(popUp(page)).toHaveCount(0);
  await expect(page).toHaveURL(/statements/);
});

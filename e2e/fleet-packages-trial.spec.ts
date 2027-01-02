import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync, statSync } from "node:fs";
import { androidPhone } from "./phone-signin/androidApp";
import { HARBOUR, keepPackages, putOn, putPackagesBack, q, resetPlans, sell, settle, sql, trialDay } from "./planHelpers";
import { BASE, desktop, errors, fits, inDays, misfits, open, phone, plain, pop, signInPage, state } from "./planScreens";

/** Free days, choosing a package and look only (docs/plans/fleet-packages-by-line.md, screens F1 to F8 and A4). TEST COPY only; all put back. */
const plan = (col: string) => sql(`select ${col} from fleet.company_plans where organization_id=${q(HARBOUR)} and state='current'`);
/** The phone and the computer have a title bar each; only one shows. */
const chipOf = (page: Page) => page.getByTestId("look-only").filter({ visible: true });
const where = (page: Page) => page.getByTestId("plan-where");
const yours = async (page: Page) => { await open(page, "settings?tab=plan"); await expect(where(page)).toBeVisible({ timeout: 30_000 }); };
const choose = async (page: Page) => { await open(page, "settings?tab=choose"); await expect(page.getByTestId("choose-plan").getByRole("list", { name: "Packages" })).toBeVisible({ timeout: 30_000 }); };
const card = (page: Page, name: string) => page.getByRole("list", { name: "Packages" }).getByRole("listitem", { name, exact: true });
const more = async (page: Page, item: string) => { await where(page).getByRole("button", { name: "More" }).click(); await page.getByText(item, { exact: true }).click(); };

test.beforeAll(async ({}, info) => {
  info.setTimeout(150_000);
  keepPackages();
  putPackagesBack();
  await signInPage("fleetOwner");
  await signInPage("fleetManager");

});
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push(`browser pop-up: ${d.message()}`); void d.dismiss(); });
  resetPlans(); sell();
});
test.afterEach(() => expect(errors).toEqual([]));
test.afterAll(() => { putPackagesBack(true); });
test.use({ storageState: async ({}, use) => use(existsSync(state("fleetOwner")) ? state("fleetOwner") : undefined) });

/** Names wider than the box they sit in. */
const spills = (list: Locator) => list.locator("li").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));

test("1. Free days: how many are left, choose, check the sum, and it starts after them", async ({ page }) => {
  trialDay(HARBOUR, 10, "rideshare"); await settle();
  await yours(page);
  await expect(where(page)).toContainText(`21 free days left, until ${plain(inDays(20))}`);
  await expect(page.getByTestId("your-plan")).toContainText("Nothing to pay now");
  await expect(chipOf(page)).toHaveCount(0);
  await fits(page, "plan free days");
  if (phone(page)) {
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await spills(page.getByRole("list", { name: "In your plan" }))).toEqual([]);
    await fits(page, "plan narrow");
    await page.setViewportSize({ width: 393, height: 852 });
  }
  await where(page).getByRole("button", { name: "Choose a package" }).click();
  await expect(card(page, "Starter")).toBeVisible();
  await expect(card(page, "Standard")).toContainText("Best value");
  await expect(card(page, "Starter")).toContainText(/J\$[\d,]+ a month/);
  await fits(page, "choose");
  const monthly = await card(page, "Starter").innerText();
  await page.getByRole("group", { name: "How you pay" }).getByRole("button", { name: /^Yearly/ }).click();
  await expect(card(page, "Starter")).toContainText(/J\$[\d,]+ a year/);
  expect(await card(page, "Starter").innerText()).not.toBe(monthly);
  await fits(page, "choose yearly");
  await page.getByRole("button", { name: "Monthly", exact: true }).click();
  await card(page, "Starter").getByRole("button", { name: "Choose Starter" }).click();
  await expect(pop(page).getByRole("region", { name: "What it comes to" })).toBeVisible();
  await expect(pop(page).getByRole("list", { name: "You lose" })).toBeVisible();
  await expect(pop(page).getByRole("list", { name: "First bills" })).toContainText(plain(inDays(21)));
  await fits(page, "check");
  if (phone(page)) {
    // A narrow phone: no name runs into the next one.
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await spills(pop(page).getByRole("list", { name: "You lose" }))).toEqual([]);
    await fits(page, "check narrow");
    await page.setViewportSize({ width: 393, height: 852 });
  }
  await pop(page).getByRole("button", { name: /^Start Starter, J\$[\d,]+ a month$/ }).click();
  await expect(pop(page)).toContainText(`Starter starts on ${plain(inDays(21))}`);
  await fits(page, "check done");
  await pop(page).getByRole("button", { name: "Done" }).click();
  await expect(where(page)).toContainText(`Starter starts on ${plain(inDays(21))}`);
  await expect(where(page).getByRole("button", { name: "Change package" })).toBeVisible();
  await fits(page, "plan picked");
  await more(page, "Take back my pick");
  await expect(pop(page)).toContainText("Nothing starts until you choose again.");
  await fits(page, "take back");
  await pop(page).getByRole("button", { name: "Take it back" }).click();
  await expect(where(page)).toContainText("free days left");
});

test("2. Look only: the title bar says so, why, and picking opens everything", async ({ page }) => {
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  await open(page, "drivers");
  const chip = chipOf(page);
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await fits(page, "look only page", "[data-testid=look-only]"); // the Drivers page itself has its own checks
  if (phone(page)) {
    const t = await page.evaluate(() => { const h = document.querySelector("h1"), c = [...document.querySelectorAll("[data-testid=look-only]")].find((x) => x.getBoundingClientRect().width)!.getBoundingClientRect(); const r = h?.getBoundingClientRect(); return h && r ? { cut: h.scrollWidth > h.clientWidth + 1, over: r.right > c.left + 1 && r.left < c.right } : null; });
    expect(t).toEqual({ cut: false, over: false });
  }
  await chip.click();
  await expect(pop(page)).toContainText("Your free days are over.");
  await expect(pop(page)).toContainText("Finish weeks that had already begun");
  await fits(page, "look only why");
  await pop(page).getByRole("button", { name: "Choose a package" }).click();
  await expect(card(page, "Standard")).toBeVisible({ timeout: 30_000 });
  await card(page, "Standard").getByRole("button", { name: "Choose Standard" }).click();
  await expect(pop(page).getByRole("list", { name: "First bills" })).toContainText(plain(inDays(0)));
  await fits(page, "check look only");
  await pop(page).getByRole("button", { name: /^Start Standard/ }).click();
  await expect(pop(page)).toContainText("You’re on Standard");
  await pop(page).getByRole("button", { name: "Done" }).click();
  await expect(chip).toHaveCount(0);
  await expect(where(page).getByRole("button", { name: "Change package" })).toBeVisible();
  await expect(page.getByTestId("your-plan")).toContainText("Next bill 1 ");
  await fits(page, "plan paying");
});

test("3. Look only: a change is refused in plain words and nothing typed is lost; a manager is told to ask", async ({ page, browser }) => {
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  await yours(page);
  await expect(where(page)).toContainText("Look only. Your free days are over");
  await expect(where(page).getByRole("button", { name: /^Add / })).toHaveCount(0);
  await fits(page, "plan look only");
  const ctx = await browser.newContext({ storageState: state("fleetManager"), viewport: page.viewportSize()!, reducedMotion: "reduce" }), theirs = await ctx.newPage();
  await open(theirs, "drivers");
  await chipOf(theirs).click({ timeout: 30_000 });
  await expect(pop(theirs)).toContainText("Ask your owner.");
  await expect(pop(theirs).getByRole("button", { name: "Choose a package" })).toHaveCount(0);
  await fits(theirs, "look only manager");
  await open(theirs, "settings?tab=choose");
  // Settings is the owner's: a manager never gets as far as the packages.
  await expect(theirs.getByRole("heading", { name: "Access Denied" })).toBeVisible({ timeout: 30_000 });
  await expect(theirs.getByTestId("choose-plan")).toHaveCount(0);
  await expect(theirs.locator("main").last()).not.toContainText("J$");
  await ctx.close();
});

test("4. Reminders: 7 days before, the last day, and 7 days after", async ({ page }) => {
  for (const [day, says] of [[10, null], [24, `Your free days end on ${plain(inDays(6))}`], [31, `Your free days are over. Choose by ${plain(inDays(13))}`]] as const) {
    trialDay(HARBOUR, day, "rideshare"); await settle();
    await open(page, "drivers");
    await expect(page.getByRole("navigation").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2500);
    if (desktop(page)) {
      if (!says) { await expect(page.getByTestId("free-days")).toHaveCount(0); continue; }
      await page.getByTestId("free-days").click();
      await expect(pop(page)).toContainText(says);
      await fits(page, `reminder ${day}`);
      await pop(page).getByRole("button", { name: "Choose a package" }).click();
    } else {
      const bell = page.getByRole("button", { name: /alert|notification/i }).first();
      if (await bell.count()) await bell.click(); else expect(says).toBeNull();
      if (!says) { await expect(page.getByText(/free days/i)).toHaveCount(0); continue; }
      await expect(page.getByTestId("alerts-list").getByText(says)).toBeVisible();
      await fits(page, `reminder ${day}`);
      await page.getByRole("button", { name: "Choose a package" }).click();
    }
    await expect(page.getByTestId("choose-plan")).toBeVisible({ timeout: 30_000 });
  }
});

test("5. Paying: yearly, another package, stop and keep", async ({ page }) => {
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  await choose(page);
  await page.getByRole("button", { name: /^Yearly/ }).click();
  await card(page, "Standard").getByRole("button", { name: "Choose Standard" }).click();
  await expect(pop(page)).toContainText("Paid for a year");
  await fits(page, "check yearly");
  await pop(page).getByRole("button", { name: /a year$/ }).click();
  await pop(page).getByRole("button", { name: "Done" }).click();
  await expect(where(page)).toContainText(/Yearly, until \d/);
  expect(plan("paid_by||'|'||(year_to is not null)")).toBe("year|true");
  await where(page).getByRole("button", { name: "Change package" }).click();
  await expect(card(page, "Standard").getByText("Your package")).toBeVisible();
  await card(page, "Complete").getByRole("button").click();
  await expect(pop(page).getByRole("list", { name: "You get" })).toBeVisible();
  await fits(page, "check up");
  await pop(page).getByRole("button", { name: "Not now" }).click();
  if (phone(page)) await page.goBack(); else await page.getByRole("button", { name: "Your plan", exact: true }).click();
  await more(page, "Stop my plan");
  await expect(pop(page)).toContainText("Last day:");
  await fits(page, "stop");
  await pop(page).getByRole("button", { name: "Stop", exact: true }).click();
  await expect(where(page)).toContainText("Stops on");
  await fits(page, "plan stopping");
  await where(page).getByRole("button", { name: "Keep my plan" }).click();
  await expect(where(page)).toContainText("Yearly, until");
  expect(plan("coalesce(stops_on::text,'none')")).toBe("none");
});

test("6. Service lines: Add Rental shows its price, and asks about GCT first", async ({ page }) => {
  trialDay(HARBOUR, 10, "rideshare"); await settle();
  await open(page, "settings?tab=services");
  const add = page.getByRole("button", { name: "Add Rental" });
  if (!(await add.first().isVisible({ timeout: 15_000 }).catch(() => false))) await yours(page);
  await add.first().click();
  await expect(pop(page).getByRole("region", { name: "What it comes to" })).toHaveCount(0);
  await expect(pop(page).getByRole("button", { name: "Add Rental" })).toBeDisabled();
  await fits(page, "add rental gct");
  await pop(page).getByRole("radio", { name: "Yes" }).or(pop(page).getByRole("button", { name: "Yes", exact: true })).first().click();
  await expect(pop(page).getByRole("alert")).toContainText("Bills with GCT aren't ready yet");
  await pop(page).getByRole("radio", { name: "No" }).or(pop(page).getByRole("button", { name: "No", exact: true })).first().click();
  await expect(pop(page).getByRole("region", { name: "What it comes to" })).toContainText(/Rental, \d+ cars? × J\$/);
  await fits(page, "add rental");
  await pop(page).getByRole("button", { name: "Add Rental" }).click();
  await expect(pop(page)).toContainText("Rental is on");
  await pop(page).getByRole("button", { name: "Done" }).click();
  expect(sql(`select service_lines::text from public.organizations where id=${q(HARBOUR)}`)).toBe("{rideshare,rental}");
  await choose(page);
  await expect(card(page, "Standard")).toContainText("Rental, J$");
  await fits(page, "choose two services");
});

test("7. An old screen, no signal and a failed load: told plainly, nothing charged twice", async ({ page }) => {
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  await page.route("**/your-plan/choices", (r) => r.fulfill({ status: 500, json: { error: "Something went wrong" } }));
  await open(page, "settings?tab=choose");
  await expect(page.getByRole("button", { name: /try again|retry/i })).toBeVisible({ timeout: 45_000 });
  await fits(page, "choose failed");
  await expect(page.getByRole("heading", { name: "Choose a package" })).toBeVisible();
  await expect(page.getByRole("button", { name: phone(page) ? /back/i : "Your plan" }).first()).toBeVisible();
  expect((await page.getByRole("button", { name: /try again|retry/i }).boundingBox())!.height).toBeGreaterThanOrEqual(phone(page) ? 48 : 44);
  await page.unroute("**/your-plan/choices");
  await page.getByRole("button", { name: /try again|retry/i }).click();
  await expect(card(page, "Starter")).toBeVisible({ timeout: 30_000 });
  // Roam changed something since this screen was opened: it reads again by itself.
  sql(`begin; set local session_replication_role=replica; update fleet.company_plans set row_version=row_version+1 where organization_id=${q(HARBOUR)} and state='current'; commit`);
  await card(page, "Starter").getByRole("button").click();
  const start = pop(page).getByRole("button", { name: /^Start Starter, J/ });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  // No signal: the same press is sent again, and only one change is made.
  let sent = 0;
  await page.route("**/your-plan/change", async (r) => { if (sent++ === 0) { await r.fetch(); await r.abort(); } else await r.continue(); });
  await start.click();
  await expect(pop(page).getByRole("alert")).toBeVisible({ timeout: 30_000 });
  await fits(page, "check no signal");
  await start.click();
  await expect(pop(page)).toContainText("You’re on Starter", { timeout: 30_000 });
  expect(sql(`select count(*) from fleet.plan_commands where action='choose'`)).toBe("1");
});

test("8. Off, watching, or the staff package: nothing new anywhere", async ({ page }) => {
  sql("update fleet.plan_settings set selling=false"); await settle();
  await open(page, "settings?tab=plan");
  await expect(page.getByTestId("your-plan")).toBeVisible({ timeout: 30_000 });
  await expect(where(page)).toHaveCount(0);
  await expect(chipOf(page)).toHaveCount(0);
  await expect(page.getByTestId("free-days")).toHaveCount(0);
  await fits(page, "plan staff");
  trialDay(HARBOUR, 45, "rideshare");
  sql("update fleet.plan_settings set mode='watch'"); await settle();
  await open(page, "drivers");
  await expect(page.getByRole("navigation").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(chipOf(page)).toHaveCount(0);
});

test("9. Installed app: no price, no buying, no free-days words anywhere", async ({ page }) => {
  test.skip(!phone(page), "The installed app is a phone");
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  const asked: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/your-plan")) asked.push(new URL(r.url()).pathname.replace(/^.*\/your-plan/, "")); });
  await androidPhone(page);
  await open(page, "settings?tab=plan");
  await expect(page.getByTestId("your-plan")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("your-plan")).not.toContainText("J$");
  await expect(page.getByRole("button", { name: /Choose a package|Change package|^Add / })).toHaveCount(0);
  await fits(page, "app plan");
  await chipOf(page).click();
  await expect(pop(page).getByRole("button", { name: "Choose a package" })).toHaveCount(0);
  await fits(page, "app look only");
  await open(page, "settings?tab=choose");
  await expect(page.getByTestId("your-plan")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("choose-plan")).toHaveCount(0);
  expect(asked).not.toContain("/choices");
  await page.evaluate(() => localStorage.clear());
  await open(page, "signup");
  await expect(page.getByRole("heading", { name: "What do you run?" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/30 days free/)).toHaveCount(0);
});

test("10. Sign-up says 30 days free only while packages are for sale", async ({ browser, page: sized }) => {
  const ctx = await browser.newContext({ viewport: sized.viewportSize()!, storageState: { cookies: [], origins: [] }, reducedMotion: "reduce" }), page = await ctx.newPage();
  await open(page, "signup");
  await expect(page.getByText("30 days free. No card.").first()).toBeVisible({ timeout: 30_000 });
  await fits(page, "signup", "main");
  sql("update fleet.plan_settings set selling=false");
  await page.reload();
  await expect(page.getByRole("heading", { name: "What do you run?" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByText(/30 days free/)).toHaveCount(0);
  await ctx.close();
});

test("11. Roam Fleet Admin: where a company stands, and more time", async ({ browser, page: sized }) => {
  test.setTimeout(150_000);
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  const file = "test-results/.fleet-packages-owner.json";
  const { signInAs } = await import("./dominionTestcopySignIn");
  if (!existsSync(file) || Date.now() - statSync(file).mtimeMs > 30 * 60_000) await signInAs("dominionOwner", `${BASE}/admin`, file);
  const ctx = await browser.newContext({ storageState: file, viewport: sized.viewportSize()!, reducedMotion: "reduce" }), page = await ctx.newPage();
  await open(page, `admin/companies/${HARBOUR}/plan`);
  const button = page.getByRole("button", { name: /more time/i }).first();
  await expect(button).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/look only/i).first()).toBeVisible();
  await fits(page, "admin standing", "main");
  await button.click();
  const top = page.locator("[data-pk-pop], [role=dialog]").last();
  await expect(top).toBeVisible();
  await fits(page, "admin more time", "[data-pk-pop]");
  const date = top.locator("input[type=date]"), why = top.locator("textarea, input[type=text]").last();
  if (await date.count()) await date.fill(inDays(5));
  await why.fill("Paying on Friday");
  await top.getByRole("button", { name: /give|more time/i }).last().click();
  await expect.poll(() => sql(`select count(*) from fleet.more_time m join fleet.company_trials t on t.id=m.trial_id where t.organization_id=${q(HARBOUR)}`), { timeout: 20_000 }).toBe("1");
  await fits(page, "admin more time given", "main");
  await ctx.close();
});

test("12. A stop that has come: look only says the plan stopped", async ({ page }) => {
  putOn(HARBOUR, "standard", "rideshare");
  sql(`begin; set local session_replication_role=replica; update fleet.company_plans set stops_on=fleet.plan_today()-1 where organization_id=${q(HARBOUR)} and state='current'; commit; select fleet.plan_hourly_one(${q(HARBOUR)}, fleet.plan_today())`);
  await settle();
  await yours(page);
  await expect(where(page)).toContainText("Look only. Your plan has stopped");
  await fits(page, "plan stopped");
});
test("13. The last day has passed and the hourly run hasn't come by: they can choose", async ({ page }) => {
  trialDay(HARBOUR, 45, "rideshare"); await settle();
  await choose(page);
  await card(page, "Starter").getByRole("button").click();
  await pop(page).getByRole("button", { name: /^Start Starter/ }).click();
  await pop(page).getByRole("button", { name: "Done" }).click();
  sql(`update fleet.company_plans set stops_on = fleet.plan_today() - 1 where organization_id = '${HARBOUR}' and state = 'current'`); await settle();
  await yours(page);
  await expect(where(page)).toContainText("Your plan has stopped");
  await expect(where(page).getByRole("button", { name: "Keep my plan" })).toHaveCount(0);
  await where(page).getByRole("button", { name: "Choose a package" }).click();
  await expect(card(page, "Starter").getByRole("button", { name: "Choose Starter" })).toBeVisible({ timeout: 30_000 });
});
test("99. Everything fits", () => { expect(misfits).toEqual([]); });

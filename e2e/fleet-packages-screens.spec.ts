import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { signInAs } from "./dominionTestcopySignIn";
import { asStaff, change, HARBOUR, keepPackages, PALM, putPackagesBack, q, sql, stampOf } from "./planHelpers";
import { testcopyUrl } from "./testcopySlot";

/** Roam Fleet Admin, Packages (docs/plans/fleet-packages.md, screens A1 to A8) at the three device sizes. TEST COPY only. */
const BASE = testcopyUrl("fleet", "localhost");
const STATE = "test-results/.fleet-packages-owner.json";
const LOOK = "test-results/.fleet-packages-look.json";
test.describe.configure({ mode: "serial" });
let staff: ReturnType<typeof change>;
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const top = (page: Page) => page.locator("[data-pk-pop]").last();
const press = (page: Page, name: string | RegExp) => top(page).getByRole("button", { name, exact: typeof name === "string" }).click();
const ident = (name: string) => sql(`select id from fleet.packages where name=${q(name)} and state<>'retired'`);
const errors: string[] = [];
const misfits: string[] = [];

/** Nothing wider than the screen, nothing too small to press, no browser pop-ups. */
async function fits(page: Page, what: string) {
  const bad = await page.evaluate((least) => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`wider than the screen by ${document.documentElement.scrollWidth - window.innerWidth}`);
    const root = [...document.querySelectorAll("[data-pk-pop]")].pop() ?? document.querySelector("main") ?? document.body;
    for (const b of root.querySelectorAll<HTMLElement>("button, a[href], input:not([type=checkbox]), select")) {
      const r = b.getBoundingClientRect();
      if (r.width && r.height && (r.height < least - 0.5 || r.width < 40)) out.push(`${b.getAttribute("aria-label") ?? b.textContent?.trim().slice(0, 30)}: ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (b.tagName === "BUTTON" && !(b.getAttribute("aria-label") || b.textContent?.trim())) out.push("a button with no name");
    }
    for (const t of root.querySelectorAll<HTMLElement>("h1, h2, h3, button span")) if (t.scrollWidth > t.clientWidth + 2 && getComputedStyle(t).overflow === "hidden" && !t.classList.contains("material-symbols-outlined") && !t.classList.contains("truncate") && !t.classList.contains("sr-only")) out.push(`cut: ${t.textContent?.slice(0, 30)}`);
    return out;
  }, phone(page) ? 48 : 44);
  misfits.push(...bad.map((b) => `${what}: ${b}`)); // all told at the end, so one small thing doesn't hide the rest
  if (process.env.PK_SHOTS) await page.screenshot({ path: `${process.env.PK_SHOTS}/${test.info().project.name}-${what.replace(/\W+/g, "-")}.png`, fullPage: !(await page.locator("[data-pk-pop]").count()) });
}
const open = async (page: Page, path: string) => { await page.goto(`${BASE}/admin/${path}`); };
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();

test.beforeAll(async ({}, info) => {
  info.setTimeout(120_000);
  keepPackages();
  putPackagesBack();
  if (!existsSync(STATE) || process.env.PK_FRESH) await signInAs("dominionOwner", `${BASE}/admin`, STATE);
  staff = change(await asStaff("dominionOwner"));
});
test.afterAll(() => putPackagesBack(true));
test.use({ storageState: async ({}, use) => use(existsSync(STATE) ? STATE : undefined) });
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("load", () => console.log("loaded", page.url())); // a page that reloads by itself would lose what was typed
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => {
    if (d.type() === "beforeunload") return void d.accept(); // closing the tab with something half typed: the browser's own warning is right
    errors.push(`browser pop-up: ${d.message()}`);
    void d.dismiss();
  });
});
test.afterEach(() => expect(errors).toEqual([]));

const ready = (page: Page) => expect(page.getByRole("list", { name: "Packages" })).toBeVisible({ timeout: 30_000 });

test("1. Packages: the menu, every toolbox, prices blank to start", async ({ page }) => {
  await open(page, "");
  if (phone(page)) await page.getByRole("button", { name: "Open the menu" }).click();
  await page.getByRole("button", { name: "Packages", exact: true }).click();
  await ready(page);
  for (const n of ["Starter", "Standard", "Complete", "Everything"]) await expect(page.getByRole("button", { name: `Open ${n}` })).toBeVisible();
  await expect(page.getByText("No price yet").first()).toBeVisible();
  await expect(page.getByText("4 companies").first()).toBeVisible();
  await fits(page, "packages");
});

test("2. A new package: needs come along, parts, a name is needed, save as a draft", async ({ page }) => {
  await open(page, "packages");
  await ready(page);
  await page.getByRole("button", { name: "New package" }).first().click();
  await page.getByRole("button", { name: "Add Driver pay" }).click();
  await expect(page.getByText("Driver pay comes with Fuel and Tolls")).toBeVisible();
  await expect(page.getByText("go together")).toBeVisible();
  await page.getByRole("button", { name: /^Fuel/, expanded: false }).click();
  const part = phone(page) ? top(page) : page;
  await expect(part.getByRole("switch", { name: "Split fill" })).toHaveAttribute("aria-checked", "false");
  await part.getByRole("switch", { name: "Fuel Analytics" }).click();
  await expect(part.getByRole("switch", { name: "Fuel Analytics" })).toHaveAttribute("aria-checked", "false");
  await fits(page, "inside-fuel");
  if (phone(page)) await press(page, "Done");
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText("Give it a name.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Check Plus");
  await page.getByLabel("What customers read").fill("Everything to pay drivers");
  await page.getByLabel("Price for each car, a month").fill("abc");
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText("Type an amount, like 1,000.")).toBeVisible();
  await page.getByLabel("Price for each car, a month").fill("1250");
  await page.getByLabel("Smallest monthly charge").fill("5,000");
  await fits(page, "new-package-price");
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width < 768 ? 852 : 393, height: size.width < 768 ? 393 : 852 }); // turn the phone: nothing typed is lost
  await expect(page.getByRole("button", { name: "Add Maintenance" })).toBeVisible();
  await page.setViewportSize(size);
  await expect(page.getByRole("button", { name: "Add Fuel" })).toHaveCount(0);
  if (phone(page)) {
    await page.getByRole("button", { name: "Make live" }).click();
    await expect(page.getByText("Check Plus is live")).toBeVisible();
  } else {
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Check Plus is saved")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(ident("Check Plus")));
    await page.getByRole("button", { name: "Make live" }).click();
    await expect(page.getByText("Check Plus is live")).toBeVisible();
  }
  expect(sql(`select p.state, v.price_minor, v.min_charge_minor from fleet.packages p join fleet.package_versions v on v.id=p.current_version_id where p.name='Check Plus'`)).toBe("live|125000|500000");
  expect(sql(`select count(*) from fleet.package_version_features x join fleet.packages p on p.current_version_id=x.version_id where p.name='Check Plus' and x.feature_key in ('split_fill','fuel_analytics')`)).toBe("0");
});

test("3. Leaving with unsaved changes asks first, from the page and from Back", async ({ page }) => {
  await open(page, "packages");
  await ready(page);
  await page.getByRole("button", { name: "Open Standard" }).click();
  await page.getByRole("button", { name: "Add Inventory" }).click();
  await page.getByRole("button", { name: phone(page) ? "Back" : "Back to Packages", exact: true }).click();
  await expect(top(page)).toContainText("Leave without saving?");
  await fits(page, "leave");
  await press(page, "Keep editing");
  await page.goBack();
  await expect(top(page)).toContainText("Leave without saving?");
  await press(page, "Leave");
  await ready(page);
  expect(sql(`select count(*) from fleet.package_version_features x join fleet.packages p on p.current_version_id=x.version_id where p.name='Standard' and x.feature_key='inventory'`)).toBe("0");
});

test("4. Copy, delete a draft, retire, and the start package can't be retired", async ({ page }) => {
  await staff("package_live", { packageId: ident("Starter") });
  await open(page, `packages/${ident("Starter")}`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  if (phone(page)) await fits(page, "more");
  await page.getByRole("menuitem", { name: "Copy this package" }).click();
  await expect(page.getByText("Starter copy is ready to change")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Starter copy" }).first()).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete this draft" }).click();
  await press(page, "Delete");
  await expect(page.getByText("Starter copy is deleted")).toBeVisible();
  await ready(page);
  await page.getByRole("button", { name: "Open Starter", exact: true }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Retire this package" }).click();
  await expect(top(page)).toContainText("No new company can join.");
  await fits(page, "retire");
  await press(page, "Retire");
  await expect(page.getByRole("heading", { name: "Retired" })).toBeVisible();
  await open(page, `packages/${ident("Everything")}`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Copy this package" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Retire/ })).toHaveCount(0);
});

test("5. New companies start on another package", async ({ page }) => {
  await staff("package_live", { packageId: ident("Complete") });
  await open(page, "packages");
  await ready(page);
  await page.getByRole("button", { name: phone(page) ? /New companies start on/ : "Change" }).first().click();
  await top(page).getByRole("radio", { name: /Complete/ }).click();
  await fits(page, "start-on");
  await press(page, "Use Complete");
  await expect(page.getByText("New companies start on Complete")).toBeVisible();
  expect(sql("select name from fleet.packages where is_start")).toBe("Complete");
  await staff("package_start", { packageId: ident("Everything") });
});

test("6. Change package: what they lose, what must finish, own price needs a reason", async ({ page }) => {
  await open(page, `companies/${HARBOUR}/plan`);
  await expect(page.getByTestId("bill-total")).toHaveText("No price yet", { timeout: 30_000 });
  await fits(page, "company-plan");
  await page.getByRole("button", { name: "Change package" }).click();
  await fits(page, "change-1");
  await top(page).getByRole("radio", { name: /Check Plus/ }).click();
  await press(page, "Next");
  await expect(top(page)).toContainText("They lose");
  await expect(top(page)).toContainText("Inventory");
  await expect(top(page).getByTestId("soonest")).toContainText("Soonest: Monday");
  await expect(top(page)).toContainText("Old records stay and can be seen");
  await fits(page, "change-2");
  await press(page, "Next");
  await expect(top(page)).toContainText("Package price J$1,250 a car");
  await expect(top(page).getByTestId("bill-total")).toHaveText("J$11,250");
  await top(page).getByLabel("Price for each car, a month").fill("1,100");
  await expect(top(page).getByTestId("bill-total")).toHaveText("J$9,900");
  await press(page, "Put on Check Plus");
  await expect(top(page)).toContainText("Say why it’s different.");
  await top(page).getByLabel("Why a different price?").fill("First year offer");
  await fits(page, "change-3");
  await press(page, "Put on Check Plus");
  await expect(page.getByText(/moves to Check Plus from Mon/)).toBeVisible();
  const card = page.getByRole("region", { name: "Change waiting" });
  await expect(card).toContainText("Old price stays until then");
  await expect(page.getByText("Then J$9,900")).toBeVisible();
  await fits(page, "plan-waiting");
});

test("7. Cancel the waiting change", async ({ page }) => {
  await open(page, `companies/${HARBOUR}/plan`);
  await page.getByRole("button", { name: "Cancel this change" }).click({ timeout: 30_000 });
  await expect(top(page)).toContainText("stays on Everything");
  await press(page, "Cancel the change");
  await expect(page.getByText("The change is cancelled")).toBeVisible();
  await expect(page.getByRole("region", { name: "Change waiting" })).toHaveCount(0);
  expect(sql(`select count(*) from fleet.company_feature_changes where organization_id=${q(HARBOUR)} and state='waiting'`)).toBe("0");
});

test("8. Turn a feature off and back on; parts need a reason", async ({ page }) => {
  await open(page, `companies/${HARBOUR}/plan`);
  await page.getByRole("button", { name: /^Inventory/ }).click({ timeout: 30_000 });
  await expect(top(page)).toContainText("In package");
  await top(page).getByRole("switch", { name: "Driver's car kit" }).click();
  await press(page, "Save");
  await expect(top(page)).toContainText("Say why.");
  await top(page).getByLabel("Why?").fill("They asked to hide it");
  await fits(page, "one-feature");
  await press(page, "Save");
  await expect(page.getByText("Inventory is saved")).toBeVisible();
  await page.getByRole("button", { name: /^Tolls/ }).click();
  await press(page, "Turn off Tolls");
  await expect(top(page)).toContainText("These go too");
  await expect(top(page)).toContainText("Driver pay");
  await press(page, /^Turn off all/);
  await expect(top(page)).toContainText("Say why.");
  await top(page).getByLabel("Why?").fill("They asked");
  await fits(page, "turn-off");
  await press(page, /^Turn off all/);
  await expect(page.getByText(/Tolls goes from Mon/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel: Tolls turns off" }).click();
  await press(page, "Cancel the change");
  await expect(page.getByRole("region", { name: "Change waiting" }).filter({ hasText: "Tolls" })).toHaveCount(0);
});

test("9. Add an extra with what it needs, give one free, and more photo reads", async ({ page }) => {
  sql(`update fleet.company_plans set version_id=(select current_version_id from fleet.packages where name='Check Plus'), price_minor=125000, min_charge_minor=500000 where organization_id=${q(PALM)} and state='current'; delete from fleet.company_feature_changes where organization_id=${q(PALM)}; select fleet.plan_write_copy(${q(PALM)})`);
  await open(page, `companies/${PALM}/plan`);
  await page.getByRole("button", { name: "Add a feature" }).click({ timeout: 30_000 });
  await top(page).getByRole("radio", { name: /Bank & Cards/ }).click();
  await expect(top(page)).toContainText("Comes with it");
  await top(page).getByLabel("Bank & Cards, a month").fill("2000");
  await top(page).getByLabel(/^Expenses/).fill("300");
  await fits(page, "add-extra");
  await press(page, "Add both");
  await expect(page.getByText("Bank & Cards and Expenses added")).toBeVisible();
  expect(sql(`select string_agg(feature_key||':'||kind||':'||price_minor, ',' order by feature_key) from fleet.company_plan_features where organization_id=${q(PALM)} and ended_at is null`)).toBe("bank_cards:extra:200000,expenses:extra:30000");
  await page.getByRole("button", { name: "Add a feature" }).click();
  await top(page).getByRole("radio", { name: /Tracking/ }).click();
  await top(page).getByRole("radio", { name: "Give free" }).click();
  await press(page, "Add");
  await expect(top(page)).toContainText("Pick the last day.");
  await top(page).locator('input[type="date"]').fill("2027-06-30");
  await top(page).getByLabel("Why?").fill("To try it");
  await fits(page, "add-free");
  await press(page, "Add");
  await expect(page.getByText("Tracking added")).toBeVisible();
  await expect(page.getByText(/Free Tracking ends Wed 30 Jun/)).toBeVisible();
  await page.getByRole("button", { name: "Add a feature" }).click();
  await press(page, "Photo reads");
  await top(page).getByRole("radio", { name: "500", exact: true }).click();
  await top(page).getByLabel("Price a month").fill("500");
  await fits(page, "more-reads");
  await press(page, "Save");
  await expect(page.getByText("Photo reads saved")).toBeVisible();
  await expect(page.getByRole("button", { name: /500 more photo reads/ })).toBeVisible();
  await expect(page.getByTestId("bill-total")).toHaveText(/^J\$/);
  await fits(page, "plan-with-extras");
});

test("10. Companies: totals, filters, no match, the list to download, open one", async ({ page }) => {
  await open(page, "packages/companies");
  const list = page.getByRole("list", { name: "Companies" });
  await expect(list).toContainText("Palm Coast Rentals", { timeout: 30_000 });
  await expect(list).toContainText("No price yet");
  await fits(page, "companies");
  if (phone(page)) {
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await top(page).getByRole("switch", { name: "Has an extra" }).click();
    await expect(top(page).getByRole("button", { name: "Show 1 company" })).toBeVisible();
    await fits(page, "filter");
    await press(page, "Show 1 company");
  } else {
    await page.getByRole("button", { name: "Has an extra" }).click();
  }
  await expect(list).not.toContainText("Harbour Test Fleet");
  await expect(list).toContainText("+500");
  if (phone(page)) await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByPlaceholder("Search company").fill("zzzz");
  await expect(page.getByText("No company matches")).toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(list).toContainText("Harbour Test Fleet");
  const got = page.waitForEvent("download");
  if (phone(page)) { await page.getByRole("button", { name: "Filter", exact: true }).click(); await press(page, "Download list"); } else await page.getByRole("button", { name: "Download list" }).click();
  expect((await got).suggestedFilename()).toMatch(/^fleet-packages-.*\.csv$/);
  await list.getByRole("button", { name: /Palm Coast Rentals/ }).click();
  await expect(page).toHaveURL(/\/companies\/.*\/plan$/);
});

test("11. Features: search, price as an extra, pause, resume, take away, bring back", async ({ page }) => {
  await open(page, "packages/features");
  const list = page.getByRole("list", { name: "Features" });
  await expect(list).toContainText("Emailed reports", { timeout: 30_000 });
  await fits(page, "features");
  await page.getByPlaceholder("Search features").fill("track");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByPlaceholder("Search features").fill("");
  await list.getByRole("button", { name: /^Fuel/ }).click();
  const at = phone(page) ? page.locator("main") : top(page);
  await at.getByLabel("Price as an extra, a month").fill("4,000");
  await at.getByRole("radio", { name: "Company", exact: true }).click();
  await fits(page, "one-feature-all");
  await at.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Fuel is saved")).toBeVisible();
  await expect.poll(() => sql("select extra_price_minor||charged_by from fleet.product_features where key='fuel'")).toBe("400000company");
  await expect(at.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await at.getByRole("button", { name: "Pause", exact: true }).click();
  await press(page, "Pause now");
  await expect(top(page)).toContainText("Say why");
  await top(page).getByLabel("Why?").fill("Photo reading is down");
  await fits(page, "pause");
  await press(page, "Pause now");
  await expect(page.getByText("Fuel is paused")).toBeVisible();
  await expect(at).toContainText("Photo reading is down");
  await at.getByRole("button", { name: "Resume" }).click();
  await press(page, "Resume");
  await expect(page.getByText("Fuel is on again")).toBeVisible();
  await at.getByRole("button", { name: "Take away from everyone" }).click();
  await expect(top(page)).toContainText("These go with it");
  await expect(top(page)).toContainText("Harbour Test Fleet");
  await expect(top(page).getByRole("button", { name: "Take away", exact: true })).toBeDisabled();
  await top(page).getByLabel("Why?").fill("Check only");
  await top(page).getByLabel("Type FUEL to confirm").fill("fuel");
  await fits(page, "take-away");
  await press(page, "Take away");
  await expect(page.getByText("Fuel is being taken away")).toBeVisible();
  await expect(at).toContainText("still have it until their Monday");
  await at.getByRole("button", { name: "Bring back" }).click();
  await press(page, "Bring back");
  await expect(page.getByText("Fuel is back")).toBeVisible();
  await expect.poll(() => sql("select count(*) from fleet.company_feature_changes where kind='take_away' and state='waiting'")).toBe("0");
});

test("12. Requests: add one, say no to one, both are answered", async ({ page }) => {
  sql(`insert into fleet.plan_requests (organization_id, kind, feature_key, note, state, asked_by, asked_by_name) select ${q(PALM)}, 'feature', k, 'We have 6 cars due for service', 'asked', (select id from auth.users limit 1), 'Check' from unnest(array['maintenance','inventory']) k`);
  await open(page, "packages/requests");
  const card = page.getByRole("listitem").filter({ hasText: "We have 6 cars" });
  await expect(card).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /Requests/ })).toContainText("2");
  await fits(page, "requests");
  await card.filter({ hasText: "Maintenance" }).getByRole("button", { name: "Add it" }).click();
  await expect(top(page).getByRole("radio", { name: /Maintenance/ })).toHaveAttribute("aria-checked", "true");
  await press(page, "Add");
  await expect(page.getByText("Maintenance added")).toBeVisible();
  await expect(card).toHaveCount(1);
  await card.getByRole("button", { name: "Say no" }).click();
  await press(page, "Send answer");
  await expect(top(page)).toContainText("Give them a reason.");
  await top(page).getByLabel("Reason").fill("Ask again in March.");
  await fits(page, "say-no");
  await press(page, "Send answer");
  await expect(page.getByText("Nothing is waiting")).toBeVisible();
  await expect(page.getByText("Ask again in March.")).toBeVisible();
  await expect(page.getByText("Not this time")).toBeVisible();
});

test("13. Changing a live package shows each company first, and the price only on a tick", async ({ page }) => {
  await open(page, `packages/${ident("Check Plus")}`);
  await page.getByRole("button", { name: "Add Inventory" }).click({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Tolls/, expanded: false }).click();
  if (phone(page)) await top(page).getByRole("switch", { name: /Tolls in/ }).click(); else await page.getByRole("button", { name: "Take out of package" }).click();
  await expect(page.getByText("Tolls takes out Driver pay")).toBeVisible();
  if (phone(page)) await page.getByRole("tab", { name: "Price" }).click();
  await page.getByLabel("Price for each car, a month").fill("1,300");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(top(page)).toContainText("Check before saving");
  await expect(top(page)).toContainText("Palm Coast Rentals");
  await expect(top(page)).toContainText("J$1,250");
  await fits(page, "check-first");
  await top(page).getByRole("checkbox").check();
  await press(page, "Save changes");
  await expect(page.getByText("Check Plus is saved")).toBeVisible();
  expect(sql(`select next_price_minor from fleet.company_plans where organization_id=${q(PALM)} and state='current'`)).toBe("130000");
  await open(page, `companies/${PALM}/plan`);
  await expect(page.getByRole("region", { name: "Change waiting" }).first()).toBeVisible({ timeout: 30_000 });
});

test("14. Someone else changed it first; no signal; couldn't load", async ({ page, context }) => {
  await open(page, `packages/${ident("Standard")}`);
  await page.getByRole("button", { name: "Add Inventory" }).click({ timeout: 30_000 });
  sql("update fleet.packages set row_version=row_version+1 where name='Standard'");
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText(/Someone else changed this package first/)).toBeVisible();
  await page.getByRole("button", { name: "See the newest version" }).click();
  await page.getByRole("button", { name: "Add Inventory" }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText("No signal. Check your internet and try again.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText(/Standard is (saved|live)/)).toBeVisible();
  await page.route("**/fleet-admin/packages/packages", (r) => r.fulfill({ status: 500, json: { error: "We couldn't load that. Try again." } }));
  await open(page, "packages");
  await expect(page.getByText("We couldn't load that. Try again.")).toBeVisible({ timeout: 30_000 });
  await page.unroute("**/fleet-admin/packages/packages");
  await page.getByRole("button", { name: /Try again/ }).click();
  await ready(page);
});

test("15. Settings, Features shows the same list", async ({ page }) => {
  await open(page, "settings/features");
  await page.getByRole("list", { name: "Features" }).getByRole("button", { name: /^Tolls/ }).click({ timeout: 30_000 });
  await expect(page.getByText("Automatic tag pull")).toBeVisible();
});

test("16. Keyboard: a pop-up takes the focus, Escape closes it and gives it back", async ({ page }) => {
  test.skip(phone(page), "keyboards are for the bigger screens");
  await open(page, "packages");
  await ready(page);
  const b = page.getByRole("button", { name: "Change", exact: true });
  await b.focus();
  await page.keyboard.press("Enter");
  await expect(top(page)).toBeVisible();
  for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("[data-pk-pop]"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-pk-pop]")).toHaveCount(0);
  await expect(b).toBeFocused();
});

test("17. Staff who can only look see everything and change nothing", async ({ browser }, info) => {
  if (!existsSync(LOOK)) await signInAs("dominionAnalyst", `${BASE}/admin`, LOOK);
  const size = info.project.use.viewport!;
  const c = await browser.newContext({ storageState: LOOK, viewport: size });
  const page = await c.newPage();
  await open(page, "packages");
  await ready(page);
  await expect(page.getByRole("button", { name: "New package" })).toHaveCount(0);
  await open(page, `companies/${PALM}/plan`);
  await expect(page.getByTestId("bill-total")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /Change package|Add a feature|^Cancel/ })).toHaveCount(0);
  await c.close();
});

test("18. Every page and pop-up fits, and every button is big enough", () => expect(misfits).toEqual([]));

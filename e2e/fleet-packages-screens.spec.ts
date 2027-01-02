import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { signInAs } from "./dominionTestcopySignIn";
import { asStaff, change, dropCustom, HARBOUR, keepPackages, PALM, putOn, putPackagesBack, q, sql, stampOf } from "./planHelpers";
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
/** "Rideshare Starter", or the staff package. */
const ident = (name: string) => sql(`select id from fleet.packages where fleet.plan_package_label(service_line, name)=${q(name)} and level<>'custom'`);
const STAFF = sql("select name from fleet.packages where level='staff'");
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
test.afterAll(() => { sql("delete from fleet.vehicles where id like 'plan-check-car-%'"); putPackagesBack(true); });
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

const ready = (page: Page, service = "Rideshare") => expect(page.getByRole("region", { name: service, exact: true })).toBeVisible({ timeout: 30_000 });
const service = async (page: Page, name: string) => { await page.getByRole("tablist", { name: "Service" }).getByRole("tab", { name: new RegExp(`^${name}`) }).click(); await ready(page, name); };
const side = async (page: Page, name: "Tools" | "Price" | "Bill") => { if (phone(page)) await page.getByRole("tab", { name, exact: true }).click(); };
/** Made for Palm Coast Rentals, put in by hand so a check can start from it. */
function makeCustom(name: string, state: "draft" | "live", charged: "vehicle" | "flat", minor: number) {
  const [p, v] = sql(`with p as (insert into fleet.packages (name, level, for_org, state) values (${q(name)}, 'custom', ${q(PALM)}, '${state}') returning id), v as (insert into fleet.package_versions (package_id, number, price_minor, charged) select id, 1, ${minor}, '${charged}' from p returning id, package_id), f as (insert into fleet.package_version_features select id, x from v, unnest(array['base','fuel','tolls','driver_pay','expenses','bank_cards','emailed_reports','gas_card_updates']) x) select package_id||' '||id from v`).split(" ");
  sql(`update fleet.packages set current_version_id='${v}' where id='${p}'`);
  return p;
}

test("1. Packages: the menu, every toolbox, prices blank to start", async ({ page }) => {
  await open(page, "");
  if (phone(page)) await page.getByRole("button", { name: "Open the menu" }).click();
  await page.getByRole("button", { name: "Packages", exact: true }).click();
  await ready(page);
  await expect(page.getByRole("region", { name: "Rideshare" })).toContainText("J$1,200 a vehicle");
  await expect(page.getByRole("region", { name: "Rideshare" }).getByText("Best value")).toHaveCount(1);
  for (const g of ["Rideshare", "Rental"]) {
    await service(page, g);
    for (const n of ["Starter", "Standard", "Complete"]) await expect(page.getByRole("button", { name: `Open ${g} ${n}` })).toBeVisible();
    await expect(page.getByRole("region", { name: g, exact: true }).getByRole("button", { name: /^Open / })).toHaveCount(3);
    await fits(page, `packages-${g}`);
  }
  await service(page, "Custom");
  await expect(page.getByText("No custom packages yet")).toBeVisible();
  await fits(page, "packages-custom-none");
  await service(page, "Staff");
  await expect(page.getByRole("button", { name: `Open ${STAFF}` })).toBeVisible();
  await expect(page.getByRole("region", { name: "Staff" })).toContainText("No price yet");
  await expect(page.getByText("4 companies").first()).toBeVisible();
  await fits(page, "packages-staff");
});

test("2. Filling a draft: needs come along, parts, a name is needed, save, make live", async ({ page }) => {
  await open(page, "packages");
  await ready(page);
  await page.getByRole("button", { name: "Open Rideshare Starter" }).click();
  await expect(page.getByRole("button", { name: "Add Rental" })).toHaveCount(0); // Rental is never in a Rideshare package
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
  if (phone(page)) await page.getByRole("tab", { name: "Price" }).click();
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText("Give it a name.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Starter");
  await page.getByLabel("What customers read").fill("Everything to pay drivers");
  await page.getByLabel("Price for each vehicle, a month").fill("abc");
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText("Type an amount, like 1,000.")).toBeVisible();
  await page.getByLabel("Price for each vehicle, a month").fill("1250");
  await page.getByLabel("Smallest monthly bill").fill("5,000");
  await fits(page, "new-package-price");
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width < 768 ? 852 : 393, height: size.width < 768 ? 393 : 852 }); // turn the phone: nothing typed is lost
  await expect(page.getByRole("button", { name: "Add Maintenance" })).toBeVisible();
  await page.setViewportSize(size);
  await expect(page.getByRole("button", { name: "Add Fuel" })).toHaveCount(0);
  if (phone(page)) {
    await page.getByRole("button", { name: "Make live" }).click();
    await expect(page.getByText("Rideshare Starter is live")).toBeVisible();
  } else {
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Rideshare Starter is saved")).toBeVisible();
    await page.getByRole("button", { name: "Make live" }).click();
    await expect(page.getByText("Rideshare Starter is live")).toBeVisible();
  }
  expect(sql(`select p.state, v.price_minor, v.min_charge_minor from fleet.packages p join fleet.package_versions v on v.id=p.current_version_id where p.id='${ident("Rideshare Starter")}'`)).toBe("live|125000|500000");
  expect(sql(`select count(*) from fleet.package_version_features x join fleet.packages p on p.current_version_id=x.version_id where p.id='${ident("Rideshare Starter")}' and x.feature_key in ('split_fill','fuel_analytics')`)).toBe("0");
});

test("3. Leaving with unsaved changes asks first, from the page and from Back", async ({ page }) => {
  await open(page, "packages");
  await ready(page);
  await page.getByRole("button", { name: "Open Rideshare Standard" }).click();
  await page.getByRole("button", { name: "Add Inventory" }).click();
  await page.getByRole("button", { name: phone(page) ? "Back" : "Back to Packages", exact: true }).click();
  await expect(top(page)).toContainText("Leave without saving?");
  await fits(page, "leave");
  await press(page, "Keep editing");
  await page.goBack();
  await expect(top(page)).toContainText("Leave without saving?");
  await press(page, "Leave");
  await ready(page);
  expect(sql(`select count(*) from fleet.package_version_features x join fleet.packages p on p.current_version_id=x.version_id where p.id='${ident("Rideshare Standard")}' and x.feature_key='inventory'`)).toBe("0");
});

test("4. Retire a package and bring it back; the staff package has neither; a custom draft can be deleted", async ({ page }) => {
  await staff("package_live", { packageId: ident("Rental Starter") });
  await open(page, `packages/${ident("Rental Starter")}`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  if (phone(page)) await fits(page, "more");
  await page.getByRole("menuitem", { name: "Retire this package" }).click();
  await expect(top(page)).toContainText("Retire Rental Starter?");
  await expect(top(page)).toContainText("No new company can join.");
  await fits(page, "retire");
  await press(page, "Retire");
  await expect(page.getByText("Rental Starter is retired")).toBeVisible();
  await ready(page, "Rental"); // back to the service it is in
  await fits(page, "one-retired");
  await page.getByRole("button", { name: "Open Rental Starter" }).click();
  await expect(page.getByRole("button", { name: "More", exact: true })).toHaveCount(0);
  await fits(page, "retired");
  await page.getByRole("button", { name: "Make live" }).click();
  await expect(page.getByText("Rental Starter is live")).toBeVisible();
  expect(sql(`select state from fleet.packages where id='${ident("Rental Starter")}'`)).toBe("live");
  await open(page, `packages/${ident(STAFF)}`);
  await expect(page.getByRole("button", { name: /^Fuel/ }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "More", exact: true })).toHaveCount(0);
  const custom = sql(`with p as (insert into fleet.packages (name, level, for_org) values ('Made for Palm', 'custom', ${q(PALM)}) returning id), v as (insert into fleet.package_versions (package_id, number, price_minor) select id, 1, 100 from p returning id, package_id), f as (insert into fleet.package_version_features select id, 'base' from v) select package_id||' '||id from v`).split(" ");
  sql(`update fleet.packages set current_version_id='${custom[1]}' where id='${custom[0]}'`);
  await open(page, "packages");
  await ready(page);
  await service(page, "Custom");
  await page.getByRole("button", { name: "Open Made for Palm" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete this draft" }).click();
  await press(page, "Delete");
  await expect(page.getByText("Made for Palm is deleted")).toBeVisible();
  await expect(page.getByText("No custom packages yet")).toBeVisible();
});

test("5. A Rental package always has Rental, and Statements there needs no Driver pay", async ({ page }) => {
  await open(page, `packages/${ident("Rental Standard")}`);
  await page.getByRole("button", { name: /^Rental/, expanded: false }).click({ timeout: 30_000 });
  if (phone(page)) { await expect(top(page)).toContainText("Every Rental package has Rental."); await fits(page, "rental-fixed"); await press(page, "Done"); }
  else await expect(page.getByRole("button", { name: "Take out of package" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add Statements" }).click();
  await expect(page.getByText("Statements comes with Bank & Cards")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Driver pay" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Rental Standard is saved")).toBeVisible();
});

test("6. Change package: what they lose, what must finish, own price needs a reason", async ({ page }) => {
  sql(`update public.organizations set service_lines='{rideshare}' where id=${q(HARBOUR)}`);
  await open(page, `companies/${HARBOUR}/plan`);
  await expect(page.getByTestId("bill-total")).toHaveText("No price yet", { timeout: 30_000 });
  await fits(page, "company-plan");
  await page.getByRole("button", { name: "Change package" }).click();
  await fits(page, "change-1");
  await top(page).getByRole("radio", { name: /Rideshare Starter/ }).click();
  await press(page, "Next");
  await expect(top(page)).toContainText("They lose");
  await expect(top(page)).toContainText("Inventory");
  await expect(top(page).getByTestId("soonest")).toContainText("Soonest: Monday");
  await expect(top(page)).toContainText("Old records stay and can be seen");
  await fits(page, "change-2");
  await press(page, "Next");
  await expect(top(page)).toContainText("Package price J$1,250 a vehicle");
  await expect(top(page).getByTestId("bill-total")).toHaveText("J$11,250");
  await top(page).getByLabel("Price for each vehicle, a month").fill("1,100");
  await expect(top(page).getByTestId("bill-total")).toHaveText("J$9,900");
  await press(page, "Put on Rideshare Starter");
  await expect(top(page)).toContainText("Say why it’s different.");
  await top(page).getByLabel("Why a different price?").fill("First year offer");
  await fits(page, "change-3");
  await press(page, "Put on Rideshare Starter");
  await expect(page.getByText(/moves to Rideshare Starter from Mon/)).toBeVisible();
  const card = page.getByRole("region", { name: "Change waiting" });
  await expect(card).toContainText("Old price stays until then");
  await expect(page.getByText("Then J$9,900")).toBeVisible();
  await fits(page, "plan-waiting");
});

test("7. Cancel the waiting change", async ({ page }) => {
  await open(page, `companies/${HARBOUR}/plan`);
  await page.getByRole("button", { name: "Cancel this change" }).click({ timeout: 30_000 });
  await expect(top(page)).toContainText("stays as it is now");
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
  putOn(PALM, "starter", "rental");
  await open(page, `companies/${PALM}/plan`);
  await page.getByRole("button", { name: "Add a feature" }).click({ timeout: 30_000 });
  await top(page).getByRole("radio", { name: /Bank & Cards/ }).click();
  await expect(top(page)).toContainText("Comes with it");
  await top(page).getByLabel("Bank & Cards, each vehicle, a month").fill("2000");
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
  putOn(PALM, "starter", "rental");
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

test("12b. Requests: a company asking to move up shows that package's lid, and what was answered reads across", async ({ page }) => {
  putOn(PALM, "starter", "rental");
  sql(`insert into fleet.plan_requests (organization_id, kind, package_id, state, asked_by, asked_by_name) select ${q(PALM)}, 'package', ${q(ident("Rental Complete"))}, 'asked', (select id from auth.users limit 1), 'Check'`);
  await open(page, "packages/requests");
  const card = page.getByRole("listitem").filter({ hasText: "Move to Rental Complete" });
  await expect(card.getByText("Rental Complete", { exact: true })).toBeVisible({ timeout: 30_000 });
  await fits(page, "requests-package");
  await card.getByRole("button", { name: "Say no" }).click();
  await top(page).getByLabel("Reason").fill("After June.");
  await press(page, "Send answer");
  await expect(page.getByText("Nothing is waiting")).toBeVisible();
  await expect(page.getByText("After June.")).toBeVisible();
  await fits(page, "requests-answered");
});

test("13. Changing a live package shows each company first, and the price only on a tick", async ({ page }) => {
  putOn(HARBOUR, "starter", "rideshare");
  await open(page, `packages/${ident("Rideshare Starter")}`);
  await page.getByRole("button", { name: "Add Inventory" }).click({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Tolls/, expanded: false }).click();
  if (phone(page)) await top(page).getByRole("switch", { name: /Tolls in/ }).click(); else await page.getByRole("button", { name: "Take out of package" }).click();
  await expect(page.getByText("Tolls takes out Driver pay")).toBeVisible();
  if (phone(page)) await page.getByRole("tab", { name: "Price" }).click();
  await page.getByLabel("Price for each vehicle, a month").fill("1,300");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(top(page)).toContainText("Check before saving");
  await expect(top(page)).toContainText("Harbour Test Fleet");
  await expect(top(page)).not.toContainText("Palm Coast Rentals"); // on Rental Starter
  await expect(top(page)).toContainText("J$1,250");
  await fits(page, "check-first");
  await top(page).getByRole("checkbox").check();
  await press(page, "Save changes");
  await expect(page.getByText("Rideshare Starter is saved")).toBeVisible();
  expect(sql(`select l.next_price_minor from fleet.company_plan_lines l join fleet.company_plans c on c.id=l.plan_id where c.organization_id=${q(HARBOUR)} and c.state='current'`)).toBe("130000");
  await open(page, `companies/${HARBOUR}/plan`);
  await expect(page.getByRole("region", { name: "Change waiting" }).first()).toBeVisible({ timeout: 30_000 });
});

test("14. Someone else changed it first; no signal; couldn't load", async ({ page, context }) => {
  await open(page, `packages/${ident("Rideshare Standard")}`);
  await page.getByRole("button", { name: "Add Inventory" }).click({ timeout: 30_000 });
  sql("update fleet.packages set row_version=row_version+1 where service_line='rideshare' and level='standard'");
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText(/Someone else changed this package first/)).toBeVisible();
  await page.getByRole("button", { name: "See the newest version" }).click();
  await page.getByRole("button", { name: "Add Inventory" }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText("No signal. Check your internet and try again.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: phone(page) ? "Make live" : "Save", exact: true }).click();
  await expect(page.getByText(/Rideshare Standard is (saved|live)/)).toBeVisible();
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
  await open(page, `companies/${PALM}/plan`);
  const b = page.getByRole("button", { name: "Change package", exact: true });
  await expect(b).toBeVisible({ timeout: 30_000 });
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
  await service(page, "Rental");
  await page.getByRole("button", { name: "Open Rental Starter" }).click();
  await expect(page.getByText("In this package").or(page.getByRole("group", { name: "In this package" })).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Save|Make live|More)$/ }).and(page.locator(":enabled"))).toHaveCount(0);
  await open(page, "packages");
  await ready(page);
  await service(page, "Custom");
  await expect(page.getByRole("button", { name: "New custom package" }).and(page.locator(":enabled"))).toHaveCount(0);
  await open(page, `packages/new:${PALM}`);
  await expect(page.getByRole("region", { name: "Made for" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /^(Save|Put them on it)$/ }).and(page.locator(":enabled"))).toHaveCount(0);
  callUs(PALM);
  await open(page, "packages/requests");
  await expect(page.getByText("Ann Lee")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /^(Say no|Mark as talked to|Make a custom package)$/ }).and(page.locator(":enabled"))).toHaveCount(0);
  sql("delete from fleet.plan_requests where kind='custom'");
  await open(page, `companies/${PALM}/plan`);
  await expect(page.getByTestId("bill-total")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /Change package|Add a feature|^Cancel|Take off|^Add Rideshare/ })).toHaveCount(0);
  await c.close();
});

test("18. A second service: the sum first, both change together, and what holds it back", async ({ page }) => {
  for (const n of ["Rideshare Standard", "Rental Standard"]) if (sql(`select state from fleet.packages where id='${ident(n)}'`) === "draft") await staff("package_live", { packageId: ident(n) });
  putOn(HARBOUR, "standard", "rideshare");
  await open(page, `companies/${HARBOUR}/plan`);
  const services = page.getByRole("region", { name: "Services" });
  await expect(services).toContainText("Rideshare Standard", { timeout: 30_000 });
  await expect(services).toContainText("J$1,200 a vehicle");
  await expect(services.getByRole("button", { name: "Take off Rideshare" })).toHaveCount(0);
  await services.getByRole("button", { name: "Add Rental" }).click();
  await expect(top(page)).toContainText("What it will come to");
  await expect(top(page).getByTestId("bill-total")).toHaveText(/^J\$/);
  await expect(top(page)).toContainText("Starts now");
  await fits(page, "add-rental");
  await press(page, "Add Rental");
  await expect(page.getByText("Rental is added")).toBeVisible();
  await expect(services).toContainText("Rental Standard");
  expect(sql(`select service_lines::text from public.organizations where id=${q(HARBOUR)}`)).toBe("{rideshare,rental}");
  await fits(page, "two-services");
  const car = sql(`select id from fleet.vehicles where organization_id=${q(HARBOUR)} order by id limit 1`), was = sql(`select coalesce(service_lines::text, '{}') from fleet.vehicles where id=${q(car)}`);
  sql(`update fleet.vehicles set service_lines='{rental}' where id=${q(car)}`);
  await services.getByRole("button", { name: "Take off Rental" }).click();
  await expect(top(page)).toContainText("1 vehicle is only in Rental. Change that first.");
  await fits(page, "rental-held");
  await press(page, "Keep Rental");
  sql(`update fleet.vehicles set service_lines=${q(was)} where id=${q(car)}`);
  await services.getByRole("button", { name: "Take off Rental" }).click();
  await expect(top(page).getByTestId("soonest")).toContainText("Soonest: Monday");
  await press(page, "Take it off");
  await expect(page.getByText(/Rental comes off from Mon/)).toBeVisible();
  const waiting = page.getByRole("region", { name: "Change waiting" });
  await expect(waiting).toContainText("Rental comes off");
  await expect(services.getByRole("button")).toHaveCount(0); // one change of services at a time
  await fits(page, "rental-leaving");
  await page.getByRole("button", { name: "Cancel this change" }).click();
  await press(page, "Cancel the change");
  await expect(waiting).toHaveCount(0);
  await expect(services).toContainText("Rental Standard");
});

test("19. Change package for two services: one level, a price each, the server's sum", async ({ page }) => {
  for (const n of ["Rideshare Complete", "Rental Complete"]) if (sql(`select state from fleet.packages where id='${ident(n)}'`) === "draft") await staff("package_live", { packageId: ident(n) });
  putOn(HARBOUR, "standard", "rideshare", "rental");
  await open(page, `companies/${HARBOUR}/plan`);
  await page.getByRole("button", { name: "Change package" }).click({ timeout: 30_000 });
  await expect(top(page).getByRole("radio", { name: /^Standard/ })).toBeDisabled();
  await top(page).getByRole("radio", { name: /^Complete/ }).click();
  await fits(page, "change-two-1");
  await press(page, "Next");
  await expect(top(page)).toContainText("They gain");
  await press(page, "Next");
  await expect(top(page).getByLabel("Price for each vehicle, a month")).toHaveCount(2);
  await fits(page, "change-two-3");
  await top(page).getByRole("group", { name: "Rideshare" }).getByLabel("Price for each vehicle, a month").fill("100");
  await top(page).getByRole("group", { name: "Rideshare" }).getByLabel("Smallest monthly bill").fill("0");
  await top(page).getByRole("group", { name: "Rental" }).getByLabel("Price for each vehicle, a month").fill("50");
  await top(page).getByRole("group", { name: "Rental" }).getByLabel("Smallest monthly bill").fill("0");
  const cars = Number(sql(`select count(*) from fleet.plan_in_fleet(${q(HARBOUR)}, fleet.plan_today())`));
  await expect(top(page).getByTestId("bill-total")).toHaveText(`J$${(cars * 100).toLocaleString("en-US")}`);
  await top(page).getByLabel("Why a different price?").fill("Check");
  await press(page, "Put on Complete");
  await expect(page.getByText("Harbour Test Fleet is on Complete")).toBeVisible();
  expect(sql(`select string_agg(l.service_line||':'||l.price_minor, ',' order by l.service_line) from fleet.company_plan_lines l join fleet.company_plans c on c.id=l.plan_id where c.organization_id=${q(HARBOUR)} and c.state='current'`)).toBe("rental:5000,rideshare:10000");
  await open(page, `companies/${HARBOUR}`);
  await page.getByRole("button", { name: /Change service lines|Service lines/ }).first().click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/plan$/); // it pays for each service, so they change where the price shows
});

test("20. 50 vehicles: offer Custom; 50 at each step adds up", async ({ page }) => {
  putOn(HARBOUR, "standard", "rideshare");
  const have = Number(sql(`select count(*) from fleet.plan_in_fleet(${q(HARBOUR)}, fleet.plan_today())`));
  sql(`delete from fleet.company_counts where organization_id='${HARBOUR}'`);
  sql(`insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, created_at) select 'plan-check-car-'||i, ${q(HARBOUR)}, 'plan-check-car-'||i, 'PC'||i, '2026-01-01' from generate_series(1, ${50 - have}) i`);
  await open(page, `companies/${HARBOUR}/plan`);
  await expect(page.getByText("50 or more vehicles: offer Custom")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("bill-total")).toHaveText("J$52,200");
  await fits(page, "fifty");
  sql("delete from fleet.vehicles where id like 'plan-check-car-%'");
});

test("21. Lower price for more vehicles, months and photo reads: wrong ones are said, right ones are saved", async ({ page }) => {
  const id = ident("Rideshare Standard");
  putOn(HARBOUR, "standard", "rideshare");
  await open(page, `packages/${id}`);
  await expect(page.getByText("Best value")).toBeVisible({ timeout: 30_000 });
  await fits(page, "one-tools");
  await side(page, "Price");
  await expect(page.getByText("2 months free")).toBeVisible();
  const steps = page.getByRole("group", { name: "Lower price for more vehicles" });
  const step = async (n: number, from: string, less: string) => {
    if (phone(page)) {
      await steps.getByRole("button", { name: /^From /, exact: false }).nth(n - 1).click();
      await top(page).getByLabel("From how many").fill(from);
      await top(page).getByLabel("How much less").fill(less);
    } else {
      await steps.getByLabel(`Step ${n}: from`).fill(from);
      await steps.getByLabel(`Step ${n}: how much`).fill(less);
    }
  };
  await fits(page, "one-price");
  await step(2, "8", "20"); // starts before the first one
  if (phone(page)) await press(page, "Done"); else await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Each step has to start at more vehicles and take more off than the one before.")).toBeVisible();
  await fits(page, "step-wrong");
  if (phone(page)) {
    await top(page).getByLabel("From how many").fill("21");
    await expect(top(page)).toContainText("Each of these vehicles: J$960");
    await fits(page, "step");
    await press(page, "Done");
  } else await step(2, "21", "20");
  await steps.getByRole("button", { name: "Add a step" }).click();
  if (phone(page)) {
    await top(page).getByLabel("From how many").fill("40");
    await press(page, "Done");
    await expect(top(page)).toContainText("Fill in both numbers");
    await top(page).getByLabel("How much less").fill("25");
    await press(page, "Done");
    await expect(steps).toContainText("From 40 vehicles");
    await steps.getByRole("button", { name: /^From 40/ }).click();
    await press(page, "Take this step out");
    await expect(steps).not.toContainText("From 40 vehicles");
  } else {
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Fill in both numbers, or take the step out.")).toBeVisible();
    await steps.getByRole("button", { name: "Take step 3 out" }).click();
  }
  await page.getByLabel("Months paid in a year").fill("13");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("From 1 to 12.")).toBeVisible();
  await page.getByLabel("Months paid in a year").fill("11");
  await expect(page.getByText("1 month free")).toBeVisible();
  await page.getByLabel("Photo reads for each driver, a month").fill("250");
  await page.getByLabel("At least").fill("600");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(top(page)).toContainText("Harbour Test Fleet keeps the steps, months and photo reads they agreed.");
  await fits(page, "terms-kept");
  await press(page, "Save changes");
  await expect(page.getByText("Rideshare Standard is saved")).toBeVisible();
  expect(sql(`select v.bands::text, v.months_paid, v.reads_per_driver, v.reads_min from fleet.packages p join fleet.package_versions v on v.id=p.current_version_id where p.id='${id}'`)).toBe('[{"from": 11, "percent": 10}, {"from": 21, "percent": 20}]|11|250|600');
  expect(sql(`select l.bands -> 1 ->> 'from', l.months_paid, l.reads_min from fleet.company_plan_lines l join fleet.company_plans c on c.id=l.plan_id where c.organization_id=${q(HARBOUR)} and c.state='current'`)).toBe("26|10|500");
  await page.getByRole("button", { name: phone(page) ? "Back" : "Back to Packages", exact: true }).click(); // saved: nothing to ask
  await ready(page);
});

test("22. What it comes to: the server's sum while the price is typed, and when it can't", async ({ page }) => {
  await open(page, `packages/${ident("Rental Standard")}`);
  const bill = page.getByRole("region", { name: "What it comes to" });
  const sum = (n: number) => bill.getByTestId(`sum-${n}`);
  await expect(page.getByRole("group", { name: "In this package" })).toBeVisible({ timeout: 30_000 });
  await side(page, "Bill");
  for (const [n, j] of [[1, "J$3,600"], [5, "J$6,000"], [10, "J$12,000"], [30, "J$33,000"], [50, "J$52,200"]] as const) await expect(sum(n)).toContainText(j);
  await expect(sum(1)).toContainText("Smallest bill");
  await expect(sum(5)).not.toContainText("Smallest bill");
  await fits(page, "one-bill");
  await side(page, "Price");
  await page.getByLabel("Price for each vehicle, a month").fill("1,000");
  await page.getByLabel("Smallest monthly bill").fill("4,000");
  await side(page, "Bill");
  await expect(sum(1)).toContainText("J$4,000");
  await expect(sum(5)).toContainText("J$5,000");
  await expect(sum(50)).toContainText("J$43,500"); // 10 at 1,000, 15 at 900, 25 at 800
  await side(page, "Price");
  await page.getByLabel("Price for each vehicle, a month").fill("900,000");
  await side(page, "Bill");
  await expect(sum(50)).toContainText("J$39,150,000");
  await fits(page, "bill-big");
  await side(page, "Price");
  await page.getByLabel("Price for each vehicle, a month").fill("");
  await side(page, "Bill");
  await expect(bill).toContainText("Type a price to see it.");
  await side(page, "Price");
  await page.route("**/fleet-admin/packages/sums*", (r) => r.fulfill({ status: 500, json: { error: "We couldn't load that. Try again." } }));
  await page.getByLabel("Price for each vehicle, a month").fill("1,100");
  await side(page, "Bill");
  await expect(bill).toContainText("We couldn't load that.");
  await page.unroute("**/fleet-admin/packages/sums*");
  await bill.getByRole("button", { name: "Try again" }).click();
  await expect(sum(10)).toContainText("J$11,000");
});

test("23. Custom packages: whose it is, one amount a month, and back to the same list", async ({ page }) => {
  makeCustom("Palm Coast", "live", "flat", 8500000);
  makeCustom("Palm 60", "draft", "vehicle", 90000);
  await open(page, "packages");
  await ready(page);
  await service(page, "Custom");
  const list = page.getByRole("region", { name: "Custom" });
  await expect(list).toContainText("Palm Coast Rentals");
  await expect(list).toContainText("J$85,000 a month");
  await expect(list).toContainText("J$900 a vehicle");
  await fits(page, "packages-custom");
  await page.getByRole("button", { name: "Open Palm Coast" }).click();
  await side(page, "Price");
  await expect(page.getByLabel("Price, a month")).toHaveValue("85,000");
  await expect(page.getByRole("button", { name: "Add a step" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Bill" })).toHaveCount(0);
  await fits(page, "custom-flat");
  await page.getByRole("button", { name: phone(page) ? "Back" : "Back to Packages", exact: true }).click();
  await ready(page, "Custom");
  dropCustom();
});

test("24. The companies on a package, and opening one", async ({ page }) => {
  putOn(HARBOUR, "standard", "rideshare");
  await open(page, `packages/${ident("Rideshare Standard")}`);
  await expect(page.getByRole("group", { name: "In this package" })).toBeVisible({ timeout: 30_000 });
  await side(page, "Bill");
  if (phone(page)) { await page.getByRole("button", { name: "1 company is on this" }).click(); await fits(page, "on-it"); }
  await page.getByRole("button", { name: /Harbour Test Fleet/ }).click();
  await expect(page).toHaveURL(/\/companies\/.*\/plan$/);
});

test("25. On a small laptop or a tablet on its side, the steps stay inside their card", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "only wider screens");
  for (const width of [1024, 1180, 1280, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, `packages/${ident("Rideshare Complete")}`);
    const steps = page.getByRole("group", { name: "Lower price for more vehicles" });
    await expect(steps.getByRole("button", { name: "Take step 1 out" })).toBeVisible({ timeout: 30_000 });
    expect(await steps.evaluate((e) => [...e.querySelectorAll("button, input, span")].filter((x) => x.getBoundingClientRect().right > e.getBoundingClientRect().right + 1).length), `${width} wide`).toBe(0);
    await fits(page, `one-${width}`);
  }
});

/** What a company's owner sends from Contact sales. */
const callUs = (org: string) => sql(`insert into fleet.plan_requests (organization_id, kind, note, state, asked_by, asked_by_name, contact_name, phone, vehicles, lines) select ${q(org)}, 'custom', 'Two branches and our own tags', 'asked', (select id from auth.users limit 1), 'Check', 'Ann Lee', '876 555 0142', 60, '{rideshare}'`);
const noCustom = () => { putPackagesBack(); dropCustom(); };
const put = (page: Page) => page.getByRole("button", { name: "Put them on it" }).click();

test("26. Contact sales: talked to, then the custom package opens filled in, is saved, and they are on it", async ({ page }) => {
  noCustom(); callUs(HARBOUR);
  await open(page, "packages/requests");
  const card = page.getByRole("listitem").filter({ hasText: "Ann Lee" });
  await expect(card).toContainText("Contact sales", { timeout: 30_000 });
  for (const t of ["876 555 0142", "60 vehicles, Rideshare", "Two branches and our own tags"]) await expect(card).toContainText(t);
  await expect(card.getByRole("link", { name: "Call Ann Lee" })).toHaveAttribute("href", "tel:8765550142");
  await fits(page, "contact-sales");
  await card.getByRole("button", { name: "Mark as talked to" }).click();
  await expect(card).toContainText("Talked to,");
  await expect(card.getByRole("button", { name: "Mark as talked to" })).toHaveCount(0);
  await card.getByRole("button", { name: "Make a custom package" }).click();
  const whose = page.getByRole("region", { name: "Made for" });
  await expect(whose).toContainText("Harbour Test Fleet", { timeout: 30_000 });
  await expect(whose).toContainText("876 555 0142");
  await fits(page, "custom-new");
  await expect(page.getByRole("group", { name: "In this package" })).toContainText("Statements"); // from their Complete
  await side(page, "Price");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Harbour Test Fleet");
  await expect(page.getByLabel("Note for Roam")).toHaveValue("Two branches and our own tags");
  await put(page); // no price yet
  await expect(page.getByText("Type a price first.")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click(); // saved without one: the request leads back to it, never to a second
  await expect(page.getByText("Harbour Test Fleet is saved")).toBeVisible();
  await open(page, "packages/requests");
  await page.getByRole("listitem").filter({ hasText: "Ann Lee" }).getByRole("button", { name: "Open their custom package" }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/packages\/[0-9a-f-]{36}$/);
  await expect(whose).toContainText("876 555 0142", { timeout: 30_000 });
  await side(page, "Price");
  await page.getByRole("radio", { name: "One amount a month" }).click();
  await expect(page.getByLabel("Smallest monthly bill")).toHaveCount(0);
  await page.getByLabel("Price, a month").fill("85,000");
  await fits(page, "custom-new-price");
  await put(page);
  await expect(top(page)).toContainText("They gain", { timeout: 30_000 });
  await fits(page, "custom-put");
  await press(page, "Next");
  await expect(top(page)).toContainText("J$85,000");
  await press(page, /^Put on Harbour/);
  await expect(page.getByText(/Harbour Test Fleet (is on|moves to)/)).toBeVisible();
  expect(sql(`select state from fleet.plan_requests where organization_id=${q(HARBOUR)} and kind='custom'`)).toBe("added");
  await expect(page.getByRole("button", { name: "Put them on it" })).toHaveCount(0);
  await open(page, "packages/requests");
  await expect(page.getByText("Nothing is waiting")).toBeVisible({ timeout: 30_000 });
});

test("27. A new custom package: pick the company, a price for each vehicle, a later day", async ({ page }) => {
  noCustom();
  await open(page, "packages");
  await ready(page);
  await expect(page.getByRole("button", { name: "New custom package" })).toHaveCount(0);
  await service(page, "Custom");
  await expect(page.getByText("No custom packages yet")).toBeVisible();
  await page.getByRole("button", { name: "New custom package" }).click();
  await expect(page.getByRole("region", { name: "Who is it for?" })).toBeVisible();
  await page.getByRole("region", { name: "Who is it for?" }).getByPlaceholder("Search companies").fill("zzzz");
  await expect(page.getByText("No company matches")).toBeVisible();
  await page.getByRole("region", { name: "Who is it for?" }).getByPlaceholder("Search companies").fill("palm");
  await expect(page.getByRole("button", { name: /Palm Coast Rentals/ })).toBeVisible();
  await fits(page, "custom-who");
  await page.getByRole("button", { name: /Palm Coast Rentals/ }).click();
  await expect(page.getByRole("region", { name: "Made for" })).toContainText("Palm Coast Rentals", { timeout: 30_000 });
  await side(page, "Price");
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Give it a name.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Palm 60");
  await page.getByLabel("Price for each vehicle, a month").fill("900");
  await page.getByLabel("Smallest monthly bill").fill("45,000");
  const soon = new Date(Date.now() + 20 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Jamaica" });
  await page.getByLabel("They start on").fill(soon);
  await page.getByRole("button", { name: phone(page) ? "Back" : "Back to Packages", exact: true }).click();
  await expect(top(page)).toContainText("Leave without saving?");
  await press(page, "Keep editing");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Palm 60 is saved")).toBeVisible();
  await expect(page).toHaveURL(/packages\/[0-9a-f-]{36}$/);
  await side(page, "Bill");
  await expect(page.getByTestId("sum-50")).toContainText("J$45,000"); // the smallest bill is the same as 50 at J$900
  await expect(page.getByTestId("sum-10")).toContainText("J$45,000");
  await put(page);
  await expect(top(page).getByTestId("soonest")).toContainText("Soonest:", { timeout: 30_000 });
  await press(page, "Next");
  await expect(top(page)).toContainText("J$45,000");
  await press(page, "Put on Palm 60");
  await expect(page.getByText(/Palm Coast Rentals moves to Palm 60 from/)).toBeVisible();
  await expect(page.getByText(/Starts \w{3} \d/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Put them on it" })).toHaveCount(0);
  await fits(page, "custom-coming");
  expect(sql(`select due_on >= ${q(soon)} from fleet.company_feature_changes where organization_id=${q(PALM)} and kind='package' and state='waiting'`)).toBe("t");
  await page.goBack();
  await ready(page, "Custom");
  await expect(page.getByRole("region", { name: "Custom" })).toContainText("Palm 60");
});

test("27b. Live with nobody on it: a changed day is saved and the company comes next; before its day the price follows, and it can't be retired", async ({ page }) => {
  noCustom();
  const id = makeCustom("Palm Coast", "live", "flat", 8_500_000);
  await open(page, `packages/${id}`);
  await expect(page.getByRole("region", { name: "Made for" })).toContainText("Palm Coast Rentals", { timeout: 30_000 });
  await side(page, "Price");
  const soon = new Date(Date.now() + 20 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Jamaica" });
  await page.getByLabel("They start on").fill(soon);
  await put(page);
  await expect(top(page).getByTestId("soonest")).toContainText("Soonest:", { timeout: 30_000 });
  await press(page, "Next");
  await press(page, "Put on Palm Coast");
  await expect(page.getByText(/Starts \w{3} \d/)).toBeVisible({ timeout: 30_000 });
  await side(page, "Price");
  await page.getByLabel("Price, a month").fill("90,000");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(top(page)).toContainText("Price, a month", { timeout: 30_000 });
  await expect(top(page)).not.toContainText("for each vehicle");
  await expect(top(page)).toContainText("Palm Coast Rentals starts on this price.");
  await fits(page, "custom-starting");
  await press(page, "Save changes");
  await expect(page.getByText("Palm Coast is saved").first()).toBeVisible();
  expect(sql(`select l.price_minor from fleet.company_plans p join fleet.company_plan_lines l on l.plan_id=p.id where p.organization_id=${q(PALM)} and p.state='waiting'`)).toBe("9000000");
  const retire = page.getByRole("menuitem", { name: "Retire this package" });
  await expect(async () => { // the saved version is still coming in, and closes what was open
    if (!(await retire.isVisible())) await page.getByRole("button", { name: "More", exact: true }).click({ timeout: 2000 });
    await retire.click({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(top(page)).toContainText("is set to start on it");
  await press(page, "Retire");
  await expect(top(page)).toContainText("Cancel that on the Plan tab first.");
  await expect(top(page).getByRole("alert")).toBeVisible();
  await fits(page, "custom-no-retire");
  await press(page, "Keep it");
});

test("28. The company's plan shows who to call, and saying no answers it", async ({ page }) => {
  noCustom(); callUs(PALM);
  await open(page, `companies/${PALM}/plan`);
  const ask = page.getByRole("region", { name: "Contact sales" });
  await expect(ask).toContainText("Ann Lee", { timeout: 30_000 });
  await fits(page, "plan-contact");
  await ask.getByRole("button", { name: "Make a custom package" }).click();
  await expect(page.getByRole("region", { name: "Made for" })).toContainText("Ann Lee", { timeout: 30_000 });
  await open(page, "packages/requests");
  await page.getByRole("listitem").filter({ hasText: "Ann Lee" }).getByRole("button", { name: "Say no" }).click({ timeout: 30_000 });
  await press(page, "Send answer");
  await expect(top(page)).toContainText("Give them a reason.");
  await top(page).getByLabel("Reason").fill("Let's talk in March.");
  await press(page, "Send answer");
  await expect(page.getByText("Nothing is waiting")).toBeVisible();
  await expect(page.getByText("Let's talk in March.")).toBeVisible();
});

test("29. No signal while saving a custom package: what was typed stays, and one is made", async ({ page, context }) => {
  noCustom();
  await open(page, `packages/new:${PALM}`);
  await expect(page.getByRole("region", { name: "Made for" })).toBeVisible({ timeout: 30_000 });
  await side(page, "Price");
  await page.getByLabel("Name", { exact: true }).fill("Palm offline");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("No signal. Check your internet and try again.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Palm offline");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Palm offline is saved")).toBeVisible();
  expect(sql("select count(*) from fleet.packages where level='custom'")).toBe("1");
  noCustom();
});

test("30. Every page and pop-up fits, and every button is big enough", () => expect(misfits).toEqual([]));

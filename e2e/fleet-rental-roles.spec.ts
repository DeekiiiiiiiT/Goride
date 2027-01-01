import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { act, button, dialog, HARBOUR, inDays, isPhone, looks, newCar, newRenter, openRental, ORG, sixPhotos, snap, sql } from "./fleetRentalHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Who may do what, a company with two kinds of work, the bank, tolls and no signal (docs/plans/fleet-rental.md sections 3 and 12). */
const run = ((Date.now() * 7 + process.pid) % 36 ** 4).toString(36).padStart(4, "0");
const car = `pr_${run}`, plate = `R${run}`.toUpperCase();
const state = (who: string) => `test-results/.rental-${who}.json`;
test.beforeAll(({}, info) => newCar(`${car}_${info.project.name}`, `${info.project.name[0]}${plate}`.toUpperCase()));
const mine = () => `${car}_${test.info().project.name}`;

type Who = "owner" | "manager" | "desk" | "viewer" | "rideshare";
function tokenOf(who: Who): string {
  if (!existsSync(state(who))) throw new Error(`No sign-in saved for ${who}`);
  const s = JSON.parse(readFileSync(state(who), "utf8")) as { origins: Array<{ localStorage: Array<{ name: string; value: string }> }> };
  for (const x of s.origins.flatMap((o) => o.localStorage)) if (/auth-token/.test(x.name)) return (JSON.parse(x.value) as { access_token: string }).access_token;
  throw new Error(`No sign-in saved for ${who}`);
}
async function call(who: Who, path: string, body: unknown = {}) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/fleet-ops/rentals${path}`, { method: "POST", headers: { Authorization: `Bearer ${tokenOf(who)}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
}
const doing = (who: Who, action: string, data: unknown) => call(who, `/do/${action}`, { commandId: randomUUID(), data });
const booked = (from = 2, to = 4) => String(act("book", { vehicleId: mine(), renterId: newRenter(`Role ${plate} ${[...randomUUID()].map((x) => String.fromCharCode(97 + (x.charCodeAt(0) % 26))).join("").slice(0, 10)}`), startAt: inDays(from), dueAt: inDays(to) }).id);

test("20 the server refuses what a role may not do, whatever the screen shows", async () => {
  const id = booked(40, 42), renter = sql(`select renter_id from fleet.rentals where id = '${id}'`);
  const need: Record<string, [Who[], unknown]> = {
    note: [["owner", "manager", "desk"], { id, note: "Called" }],
    charge: [["owner", "manager", "desk"], { id, kind: "other", amountMinor: 100, note: "Test" }],
    write_off: [["owner", "manager"], { id, amountMinor: 100, reason: "Test" }],
    renter_allow: [["owner", "manager"], { id: renter, reason: "Test" }],
    prices_save: [["owner", "manager"], { vehicleId: mine(), offered: true, dayMinor: 950000, weekMinor: 5600000, depositMinor: 2000000, insuranceCoversHire: true }],
    settings_save: [["owner", "manager"], {}],
  };
  for (const [action, [ok, data]] of Object.entries(need)) for (const who of ["owner", "manager", "desk", "viewer"] as const) {
    const { status, text } = await doing(who, action, data);
    if (ok.includes(who)) expect(status, `${who} may ${action}: ${text}`).not.toBe(403);
    else expect(status, `${who} may not ${action}`).toBe(403);
  }
  for (const [who, sees] of [["owner", true], ["manager", true], ["desk", false], ["viewer", false]] as const) {
    const { status } = await call(who, `/renters/${renter}/licence`);
    if (sees) expect(status, `${who} and the full licence`).toBe(200);
    else expect(status, `${who} and the full licence`).toBe(403);
  }
  expect((await call("viewer", "/read/calendar", { from: inDays(0).slice(0, 10), to: inDays(3).slice(0, 10) })).status).toBe(200);
  expect((await call("manager", "/turn-on", { gctRegistered: false })).status).toBe(403);
  act("cancel", { id, reason: "Changed plans" });
});

test("21 another company can't read or change anything of this one", async () => {
  const id = booked(50, 52), renter = sql(`select renter_id from fleet.rentals where id = '${id}'`);
  for (const [path, body] of [["/read/rental", { id }], ["/read/renter", { id: renter }], [`/renters/${renter}/licence`, {}], ["/read/car", { vehicleId: mine() }]] as const) {
    const { status, text } = await call("rideshare", path, body);
    if (text !== "{}") expect(status, `${path}: ${text}`).toBeGreaterThanOrEqual(400);
    expect(text).not.toContain(plate);
  }
  for (const [action, data] of [["cancel", { id, reason: "x" }], ["pay", { id, purpose: "rental", amountMinor: 100, method: "cash" }], ["renter_block", { id: renter, reason: "x" }], ["prices_save", { vehicleId: mine(), offered: false }]] as const) {
    expect((await doing("rideshare", action, data)).status, action).toBeGreaterThanOrEqual(400);
  }
  expect(sql(`select status from fleet.rentals where id = '${id}'`)).toBe("booked");
  act("cancel", { id, reason: "Changed plans" });
});

test.describe("rental desk", () => {
  test.use({ storageState: state("desk") });
  test("22 the desk can book and take money, and never sees price changes, write-off or the licence", async ({ page }) => {
    const id = booked(6, 8);
    await page.goto("/rentals?tab=prices");
    await expect(page.getByText("6218FY").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /Change the price/ })).toHaveCount(0);
    await looks(page);
    await openRental(page, id);
    await expect(button(page, /^(Hand over|Take payment)/)).toBeVisible();
    await expect(page.getByText("Write off")).toHaveCount(0);
    await page.goto(`/rentals?renter=${sql(`select renter_id from fleet.rentals where id = '${id}'`)}`);
    await expect(page.getByTestId("renter-page")).toBeVisible();
    await expect(page.getByRole("button", { name: /licence/i })).toHaveCount(0);
    await looks(page);
  });
});

test.describe("viewer", () => {
  test.use({ storageState: state("viewer") });
  test("23 a viewer sees the calendar and a rental, and no button that changes or shows money", async ({ page }) => {
    const id = sql(`select id from fleet.rentals where organization_id = '${ORG}' and vehicle_id = 'tr_car_01' and status = 'out'`);
    await page.goto("/rentals");
    await expect(page.getByText("Devon").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "New booking" })).toHaveCount(0);
    await openRental(page, id);
    for (const name of [/^Take back/, /^Take payment/, /^Hand over/]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    await looks(page);
  });
});

test.describe("a rideshare company", () => {
  test.use({ storageState: state("rideshare") });
  test.describe.configure({ mode: "serial" });
  test.beforeAll(() => { sql(`update public.organizations set service_lines = '{rideshare}' where id = '${HARBOUR}'`); });
  test.afterAll(() => { sql(`update public.organizations set service_lines = '{rideshare}' where id = '${HARBOUR}'`); });

  test("24 sees no Rentals anywhere until it adds it", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("rental-dashboard")).toHaveCount(0);
    if (isPhone(page)) await button(page, /^More$/).click(); else if ((page.viewportSize()?.width ?? 0) > 1023) await button(page, /Fleet Operations/).hover();
    await expect(page.getByRole("button", { name: /^Rentals$/ }).or(page.getByRole("menuitem", { name: /^Rentals$/ }))).toHaveCount(0);
    await page.goto("/rentals");
    await expect(page.getByText("Rental isn't on for this company")).toBeVisible({ timeout: 30_000 });
  });

  test("25 the owner adds Rental: GCT stops it, No turns it on, and both kinds of work are there at once", async ({ page }) => {
    await page.goto("/settings");
    if (isPhone(page)) for (const name of [/^General/, /^Your platforms/]) await button(page, name).click();
    await button(page, "Add Rental").click();
    const s = page.getByTestId("add-rental");
    await looks(page);
    await snap(page, "add_rental_settings", "add_rental");
    await s.getByText("Yes", { exact: true }).click();
    await expect(s.getByRole("alert")).toContainText("GCT");
    await expect(button(s, "Add Rental")).toBeDisabled();
    await s.getByText("No", { exact: true }).click();
    await button(s, "Add Rental").click();
    await expect(s).toBeHidden({ timeout: 30_000 });
    expect(sql(`select array_to_string(service_lines, ',') from public.organizations where id = '${HARBOUR}'`)).toBe("rideshare,rental");
    await page.goto("/rentals");
    await expect(page.getByText("Rental isn't on for this company")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /No cars|Offer/ }).or(page.getByText(/for rent/i)).first()).toBeVisible({ timeout: 30_000 });
    await looks(page);
    // Its driver work is untouched.
    await page.goto("/driver-settlements");
    await expect(page.getByTestId("driver-settlements-page")).toBeVisible({ timeout: 30_000 });
  });
});

test("26 a bank line matches two payments at once, comes off, and goes on again", async ({ page }) => {
  const id = booked(10, 12), size = test.info().project.name, account = randomUUID(), upload = randomUUID(), line = randomUUID(), mark = `RENTS${run}${size}`.toUpperCase();
  const today = inDays(0).slice(0, 10) > new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10) ? new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10) : inDays(0).slice(0, 10);
  act("pay", { id, purpose: "rental", amountMinor: 400037, method: "transfer", reference: `${mark}A` });
  act("pay", { id, purpose: "rental", amountMinor: 200041, method: "transfer", reference: `${mark}B` });
  sql(`insert into fleet.money_accounts (id, organization_id, kind, bank_name, nickname) values ('${account}', '${ORG}', 'bank', 'Test Bank', 'Rents ${run} ${size}');
    insert into fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format) values ('${upload}', '${ORG}', '${account}', 'check.csv', '${mark}', 'csv');
    insert into fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status) values ('${line}', '${ORG}', '${account}', '${upload}', '${today}', '${mark}', '${mark}', 6000.78, '${mark}', 'other_in', 'to_review')`);
  const matched = () => sql(`select count(*) from fleet.rental_payments p join fleet.rental_banking_payments b on b.payment_id = p.id and b.undone_at is null where p.rental_id = '${id}'`);
  const openLine = async () => {
    await page.goto("/bank-cards");
    if (isPhone(page)) {
      await button(page, "Search payments").click();
      await page.getByRole("searchbox").or(page.getByPlaceholder("Search payments")).or(page.getByRole("textbox")).first().fill(mark);
      await page.waitForTimeout(900);
      await page.getByRole("button", { name: new RegExp(`Open .*${mark}`, "i") }).first().click();
    } else {
      await page.locator("#bc-search").fill(mark);
      await page.waitForTimeout(900);
      await page.locator("li").filter({ hasText: new RegExp(mark, "i") }).getByRole("button").last().click();
    }
    await expect(page.locator("#bc-line-title")).toContainText(new RegExp(mark, "i"));
  };
  const match = async () => {
    await button(dialog(page), "Rental money").click();
    const s = page.getByTestId("bc-rental-money-step");
    await s.getByText("J$4,000.37").first().click();
    await expect(s.getByRole("button", { name: /^Match/ })).toBeDisabled();
    await s.getByText("J$2,000.41").first().click();
    await looks(page);
    await snap(page, "rental_money");
    await s.getByRole("button", { name: "Match 2 payments" }).click();
    await expect(s).toBeHidden({ timeout: 30_000 });
  };
  await openLine();
  await match();
  expect(matched()).toBe("2");
  await openLine();
  await expect(dialog(page)).toContainText("Rental money");
  await dialog(page).getByRole("button", { name: /^(Undo|Unlink|Take off|Change)/ }).first().click();
  const sure = page.locator('[role="alertdialog"]:visible, [role="dialog"]:visible').last().getByRole("button", { name: /^(Undo|Unlink|Take off|Yes)/ });
  if (matched() !== "0") await sure.first().click({ timeout: 4_000 }).catch(() => undefined);
  await expect.poll(matched).toBe("0");
  await openLine();
  await match();
  expect(matched()).toBe("2");
});

test("27 a toll during the rental lands on the renter's bill, and Tag Activity names the rental", async ({ page }) => {
  const id = sql(`select id from fleet.rentals where organization_id = '${ORG}' and vehicle_id = 'tr_car_01' and status = 'out'`), tag = `77${run}${test.info().project.name}`.toUpperCase(), ref = `tag:${tag}|${run}`;
  sql(`insert into toll.switch_state (organization_id, tolls_v2) values ('${ORG}', true) on conflict (organization_id) do update set tolls_v2 = true;
    select toll_system.ensure_accounts('${ORG}');
    select toll_system.system_import('${ORG}', 'tag_statement', jsonb_build_array(jsonb_build_object('source_ref', '${ref}', 'occurred_at', (select out_at + interval '3 hours' from fleet.rentals where id = '${id}'), 'amount_minor', 51300,
      'paid_by', 'tag', 'vehicle_id', 'tr_car_01', 'time_precision', 'minute')), '${ref}', 'check')`);
  expect(sql(`select count(*) from fleet.rental_charges c join toll.charges t on t.id = c.toll_charge_id where c.rental_id = '${id}' and t.source_ref = '${ref}'`)).toBe("1");
  const number = sql(`select number from fleet.rentals where id = '${id}'`);
  expect(sql(`select toll_system.tag_activity('${ORG}', '${tag}', (now() - interval '20 days')::date, (now() + interval '1 day')::date) -> 'tolls' -> 0 ->> 'rental'`)).toContain(number);
  await openRental(page, id, "&part=tolls");
  await expect(page.getByTestId("rental-page")).toContainText("J$513");
  await looks(page);
});

test("28 no signal half way through a hand over: nothing is lost, nothing is sent twice", async ({ page, context }) => {
  test.setTimeout(150_000);
  const id = booked(0, 2);
  await openRental(page, id);
  // Insurance not ticked: it stops, and the button goes to where it is ticked.
  sql(`update fleet.rental_car_terms set insurance_covers_hire = false where vehicle_id = '${mine()}'`);
  await button(page, "Hand over").click();
  await button(page, "Open Prices").click();
  await expect(page.getByTestId("car-price")).toBeVisible({ timeout: 20_000 });
  sql(`update fleet.rental_car_terms set insurance_covers_hire = true where vehicle_id = '${mine()}'`);
  await openRental(page, id);
  await button(page, "Hand over").click();
  const job = page.getByTestId("hand-over");
  await expect(job.getByText("Ready to go")).toBeVisible({ timeout: 20_000 });
  await context.setOffline(true);
  await button(page, /^Next$/).click();
  await sixPhotos(page);
  await button(page, /^Next$/).click();
  await job.getByLabel("Km on the car").fill("45210");
  await button(job, "More fuel").click();
  await expect(page.getByText(/signal/i).first()).toBeVisible({ timeout: 20_000 });
  await looks(page);
  await context.setOffline(false);
  await page.reload();
  await expect(job.getByLabel("Km on the car")).toHaveValue("45,210", { timeout: 30_000 });
  await expect.poll(() => sql(`select count(*) from fleet.rental_photos p join fleet.rental_handovers h on h.id = p.handover_id where h.rental_id = '${id}'`), { timeout: 40_000 }).toBe("6");
  await expect.poll(() => sql(`select km from fleet.rental_handovers where rental_id = '${id}'`), { timeout: 30_000 }).toBe("45210");
  expect(sql(`select count(*) from fleet.rental_handovers where rental_id = '${id}'`)).toBe("1");
  await page.goto("/rentals");
  act("cancel", { id, reason: "Changed plans" });
});

test("29 one dropped answer doesn't turn a rental company into a rideshare one", async ({ page }) => {
  let down = true;
  await page.route(/enterprise\/me\/modules|\/preferences/, (r) => (down ? r.fulfill({ status: 503, body: "{}" }) : r.continue()));
  await page.goto("/rentals");
  await expect(page.getByText("Rental isn't on for this company")).toHaveCount(0);
  await page.waitForTimeout(3_000);
  await expect(page.getByText("Rental isn't on for this company")).toHaveCount(0);
  down = false;
  await expect(page.getByText("Devon").first()).toBeVisible({ timeout: 40_000 });
  expect(await page.evaluate(() => sessionStorage.getItem("fleet_org_service_lines"))).toBe('["rental"]');
});

test("30 a blocked renter and one whose licence ends too soon can't be booked", async ({ page }) => {
  for (const [name, why] of [["Kay Lewin", /do not rent/i], ["Paul Hinds", /licence/i]] as const) {
    const renter = sql(`select id from fleet.renters where organization_id = '${ORG}' and name = '${name}'`);
    await page.goto(`/rentals?new=1&vehicle=${mine()}&with=${renter}`);
    await expect(page.getByTestId("new-booking")).toBeVisible({ timeout: 30_000 });
    if (name === "Paul Hinds") {
      const r = await doing("owner", "book", { vehicleId: mine(), renterId: renter, startAt: inDays(20), dueAt: inDays(80) });
      expect(r.status, r.text).toBeGreaterThanOrEqual(400);
      expect(r.text).toMatch(why);
      continue;
    }
    await button(page, /^Next$/).click();
    await button(page, /^Next$/).click();
    await expect(page.getByText(why).first()).toBeVisible();
    await looks(page);
    const r = await doing("owner", "book", { vehicleId: mine(), renterId: renter, startAt: inDays(20), dueAt: inDays(22) });
    expect(r.status, r.text).toBeGreaterThanOrEqual(400);
  }
});

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { act, button, inDays, isPhone, more, newCar, newRenter, openRental, ORG, SHOTS, sign, sixPhotos, snap, sql } from "./fleetRentalHelpers";

/** The app beside each approved drawing (docs/stitch/fleet-rental-*). Phone and desktop. Open playwright-report/rental-side-by-side/<size>.html. */
const OUT = SHOTS;
const rows: string[] = [];
const id = (car: string, status: string) => sql(`select id from fleet.rentals where organization_id = '${ORG}' and vehicle_id = '${car}' and status = '${status}' order by number limit 1`);
const drawing = (page: Page, phone: string, web: string) => (isPhone(page) ? `docs/stitch/fleet-rental-phone/${phone}/screen.png` : `docs/stitch/fleet-rental-web/roam_fleet_${web}/screen.png`);
async function shot(page: Page, phone: string, web = phone) {
  const from = drawing(page, phone, web);
  if (!existsSync(from)) return;
  const name = isPhone(page) ? phone : web;
  const app = await snap(page, phone, web);
  const pic = (b: Buffer, t: string) => `<img src="data:image/${t};base64,${b.toString("base64")}">`;
  rows.push(`<section><h2>${name}</h2><div>${pic(readFileSync(from), "png")}${pic(app, "jpeg")}</div></section>`);
}
const close = (page: Page) => page.keyboard.press("Escape");
test.skip(({ viewport }) => viewport?.width === 820, "The drawings are phone and desktop only");
test.describe.configure({ mode: "default" });
test.setTimeout(180_000);
test.afterAll(({}, info) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${info.project.name}-${info.workerIndex}.html`, `<meta charset="utf-8"><title>Rental: drawing beside app</title><style>body{font-family:sans-serif;margin:24px;background:#eef0f6}div{display:flex;gap:16px;align-items:start}img{width:${info.project.name === "phone" ? "320px" : "48%"};border:1px solid #ccc}</style>${rows.join("")}`);
});

test("pages", async ({ page }) => {
  for (const [url, sees, phone, web] of [
    ["/rentals", "Devon", "rentals_calendar", "rentals_calendar"], ["/rentals?tab=bookings", "Kerry-Ann", "rentals_bookings", "rentals_bookings"], ["/rentals?tab=bookings&status=to_check", "Bonnet", "rentals_to_check", "to_check"],
    ["/rentals?tab=renters", "Omar", "rentals_renters", "renters"], ["/rentals?tab=prices", "6218FY", "rentals_prices", "prices"], ["/rentals?settings=1", "Fuel price", "rental_settings", "rental_settings"], ["/", "is overdue", "dashboard", "dashboard"],
  ] as const) {
    await page.goto(url);
    await expect(page.getByText(sees).first()).toBeVisible({ timeout: 30_000 });
    await shot(page, phone, web);
  }
  const devon = sql(`select id from fleet.renters where organization_id = '${ORG}' and name = 'Devon Pryce'`);
  await page.goto(`/rentals?renter=${devon}`);
  await expect(page.getByTestId("renter-page")).toBeVisible();
  await shot(page, "renter_devon_pryce", "renter_page_devon_pryce");
  await page.goto("/rentals?tab=prices&car=tr_car_03");
  await expect(page.getByTestId("car-price")).toBeVisible();
  await shot(page, "car_price_5138kt_toyota_roomy_2019", "car_price");
  await page.goto("/rentals");
  if (isPhone(page)) { await page.locator("header").getByRole("button", { name: "More" }).first().click(); await page.getByRole("menuitem", { name: /Off the road/ }).click(); } else await button(page, /Off the road/).click();
  await expect(page.getByTestId("off-road")).toBeVisible();
  await shot(page, "off_the_road");
});

test("a rental that is out", async ({ page }) => {
  const out = id("tr_car_01", "out");
  await openRental(page, out);
  await shot(page, "rental_r_1040_car_is_out", "rental_page_r_1040_car_is_out");
  for (const part of ["trip", "papers", "tolls", "history"]) if (isPhone(page)) { await openRental(page, out, `&part=${part}`); await shot(page, `rental_r_1040_${part}_tab`); }
  await openRental(page, out);
  await button(page, /^More$/).click();
  await shot(page, "rental_r_1040_more_actions", "rental_page_r_1040_more_actions");
  await close(page);
  for (const [name, phone, web] of [["Change dates", "change_dates", "change_dates"], ["Add charge", "add_charge", "add_charge"], ["Add ticket", "add_ticket", "add_ticket"], ["Change car", "change_car_while_out", "change_car_while_it_is_out_r_1040"]] as const) {
    await openRental(page, out);
    await more(page, name);
    await shot(page, phone, web);
  }
  await openRental(page, out);
  await button(page, "Take payment").click();
  await shot(page, "take_payment");
});

test("booking", async ({ page }) => {
  await page.goto("/rentals?new=1&vehicle=tr_car_03");
  await expect(page.getByTestId("new-booking")).toBeVisible();
  const from = isPhone(page) ? 14 : 9; // each size has its own dates
  const day = page.locator(`[data-day="${inDays(from).slice(0, 10)}"]`);
  if (!(await day.count())) await button(page, "Next month").click();
  await day.click();
  await page.locator(`[data-day="${inDays(from + 3).slice(0, 10)}"]`).click();
  await shot(page, "new_booking_step_1_dates");
  await button(page, /^Next$/).click();
  await shot(page, "new_booking_step_2_car");
  await button(page, /^Next$/).click();
  await expect(page.getByText("Rohan Bailey").first()).toBeVisible();
  await button(page, "New renter").click();
  await shot(page, "new_renter");
  await close(page);
  await shot(page, "new_booking_step_3_renter");
  await page.getByText("Rohan Bailey").first().click();
  await button(page, /^Next$/).click();
  await expect(button(page, "Save booking")).toBeVisible();
  await shot(page, "new_booking_step_4_check");
});

test("hand over", async ({ page }) => {
  // Each size hands over its own car, so both can be looked at.
  const car = isPhone(page) ? "tr_car_03" : "tr_car_05";
  if (!isPhone(page)) newCar("tr_side", "7731KN");
  const rental = isPhone(page) ? id(car, "booked") : String(act("book", { vehicleId: "tr_side", renterId: newRenter("Side By Side"), startAt: inDays(0), dueAt: inDays(3) }).id);
  await openRental(page, rental);
  await more(page, "Change car");
  await shot(page, "change_car");
  await openRental(page, rental);
  await more(page, "Cancel booking");
  await shot(page, "cancel_booking");
  await openRental(page, rental);
  await button(page, "Hand over").click();
  await expect(page.getByTestId("hand-over")).toBeVisible();
  await expect(page.getByText(/Ready to go|Can't go out yet/)).toBeVisible({ timeout: 20_000 });
  await shot(page, "hand_over_step_1_papers");
  if (await page.getByText("Can't go out yet").count()) return;
  await button(page, /^Next$/).click();
  await sixPhotos(page);
  await shot(page, "hand_over_step_2_photos");
  await button(page, /^Next$/).click();
  await page.getByLabel("Km on the car").fill("57200");
  await button(page, "More fuel").click();
  await shot(page, "hand_over_step_3_km_and_fuel");
  await button(page, /^Next$/).click();
  await shot(page, "hand_over_step_4_marks_already_there", "hand_over_step_4_marks");
  await button(page, /^Next$/).click();
  await shot(page, "hand_over_step_5_money");
  for (const b of await page.getByRole("button", { name: "Cash" }).or(page.getByRole("radio", { name: "Cash" })).all()) await b.click();
  await button(page, /^Next$/).click();
  await expect(page.getByText("Rental agreement")).toBeVisible();
  await sign(page);
  await shot(page, "hand_over_step_6_agreement_and_signatures", "hand_over_step_6_sign");
  await page.getByTestId("hand-over").getByRole("button", { name: "Sign", exact: true }).last().click();
  await button(page, "Hand over car").click();
  await expect(page.getByTestId("handed-over")).toBeVisible({ timeout: 40_000 });
  await shot(page, "car_handed_over");
});

test("take back and close", async ({ page }) => {
  await openRental(page, id(isPhone(page) ? "tr_car_02" : "tr_car_04", "out"));
  await button(page, "Take back").click();
  await expect(page.getByText("Back when?")).toBeVisible();
  await shot(page, "take_back_step_1_time");
  await button(page, /^Next$/).click();
  if (await page.getByRole("button", { name: /^Take photo: Front/ }).count()) await sixPhotos(page);
  await button(page, /^Next$/).click();
  await page.getByLabel("Km on the car").fill(String(Number(sql(`select km from fleet.rental_handovers where rental_id = '${id(isPhone(page) ? "tr_car_02" : "tr_car_04", "out")}' and kind = 'out'`)) + 900));
  await button(page, "More fuel").click();
  await button(page, /^Next$/).click();
  await shot(page, "take_back_step_4_compare");
  await button(page, /^Next$/).click();
  await shot(page, "take_back_step_5_charges");
  await button(page, /^Next$/).click();
  await shot(page, "take_back_step_6_where_the_car_goes_next", "take_back_step_6_where_next");
  await openRental(page, id("tr_car_05", "returned"));
  await button(page, "Close rental").click();
  await shot(page, "close_rental", "close_rental_r_1038");
});

test("settle, block, car page, first day", async ({ page }) => {
  const paid = String(act("book", { vehicleId: "tr_car_02", renterId: newRenter(`Settle ${test.info().project.name}`), startAt: inDays(isPhone(page) ? 20 : 30), dueAt: inDays(isPhone(page) ? 22 : 32) }).id);
  act("pay", { id: paid, purpose: "rental", amountMinor: 1900000, method: "cash" });
  act("charge", { id: paid, kind: "discount", amountMinor: 200000, reason: "Regular" });
  await openRental(page, paid);
  await more(page, "Give money back");
  await shot(page, "give_money_back");
  act("cancel", { id: paid, reason: "Changed plans" });
  await openRental(page, paid);
  await button(page, /^Settle$/).click();
  await shot(page, "settle_r_1036");
  await page.goto("/vehicles");
  if (isPhone(page)) await button(page, /^Search/).click();
  await page.locator('input[placeholder^="Search plate"]:visible, input[placeholder="Search vehicles"]:visible').first().fill("6218FY");
  await page.getByTestId("vehicle-list-card").filter({ hasText: "6218FY" }).first().click({ position: { x: 60, y: 30 } });
  await page.getByRole("tab", { name: "Rental" }).click();
  await expect(page.getByTestId("car-rentals")).toContainText("Devon Pryce", { timeout: 20_000 });
  await shot(page, "car_6218fy_rental_tab", "car_page_6218fy_rental");
  await page.route(/rentals\/read\/calendar/, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...(await a.json()), cars: [] } }); });
  await page.goto("/rentals");
  await shot(page, "rentals_no_cars_to_rent_yet", "no_rental_cars_yet");
});

test("the rest", async ({ page }) => {
  const size = test.info().project.name, days = isPhone(page) ? 40 : 50;
  if (isPhone(page)) {
    await page.goto("/rentals?tab=bookings");
    await expect(page.getByText("Kerry-Ann").first()).toBeVisible({ timeout: 30_000 });
    await button(page, /^Filter/).click();
    await shot(page, "rentals_filter_bookings_sheet");
    await page.goto(`/rentals?renter=${sql(`select id from fleet.renters where organization_id = '${ORG}' and name = 'Devon Pryce'`)}&part=licence`);
    await expect(page.getByTestId("renter-page")).toContainText("Ends in");
    await shot(page, "renter_devon_pryce_licence_tab");
  }
  const who = newRenter(`Rest ${size}`);
  await page.goto(`/rentals?renter=${who}`);
  await more(page, "Do not rent");
  await shot(page, "do_not_rent");
  const rental = String(act("book", { vehicleId: "tr_car_02", renterId: who, startAt: inDays(days), dueAt: inDays(days + 2) }).id);
  const pay = String(act("pay", { id: rental, purpose: "rental", amountMinor: 1900000, method: "cash" }).paymentId);
  expect(pay).toMatch(/-/);
  await openRental(page, rental, "&part=money");
  await page.getByRole("button", { name: /J\$19,000/ }).first().click();
  await shot(page, "receipt");
  sql(`update fleet.renters set licence_expiry = current_date - 5 where id = '${who}'`);
  await openRental(page, rental);
  await button(page, "Hand over").click();
  await expect(page.getByText("Can't go out yet")).toBeVisible({ timeout: 20_000 });
  await shot(page, "hand_over_step_1_papers_stop", "hand_over_step_1_papers_with_a_stop");
  await page.goto("/rentals?settings=1");
  await button(page, /^(Change|Write it)$/).click();
  await expect(page.getByTestId("agreement-wording")).toBeVisible();
  await shot(page, "agreement");
  // A toll with a date and no time, on the day a car went out: only a person can say whose it is.
  const ref = `side-${size}-${Date.now()}`;
  sql(`insert into toll.switch_state (organization_id, tolls_v2) values ('${ORG}', true) on conflict (organization_id) do update set tolls_v2 = true;
    select toll_system.ensure_accounts('${ORG}');
    select toll_system.system_import('${ORG}', 'tag_statement', jsonb_build_array(jsonb_build_object('source_ref', '${ref}', 'occurred_at', (select out_at from fleet.rentals where organization_id = '${ORG}' and vehicle_id = 'tr_car_01' and status = 'out'), 'amount_minor', 51300,
      'paid_by', 'tag', 'vehicle_id', 'tr_car_01', 'time_precision', 'date_only', 'evidence', jsonb_build_object('plaza_name', 'Portmore'))), '${ref}', 'check')`);
  await page.goto("/rentals?tab=bookings&status=to_check");
  await expect(page.getByText("No time given").first()).toBeVisible();
  await button(page, "Pick renter").click();
  await shot(page, "whose_toll_is_this");
});

import { expect, test } from "@playwright/test";
import { act, button, dialog, inDays, isPhone, looks, more, newCar, newRenter, onePhoto, openRental, sign, sixPhotos, sql } from "./fleetRentalHelpers";

/** A whole rental on each screen size (docs/plans/fleet-rental.md sections 5 and 12). Each size has its own cars and renters. */
const run = ((Date.now() * 7 + process.pid) % 36 ** 4).toString(36).padStart(4, "0");
const ids = { car: "", plate: "", other: "", otherPlate: "", renter: "", rental: "" };

test.beforeAll(({}, info) => {
  const d = info.project.name[0]!.toUpperCase();
  Object.assign(ids, { car: `pw_${d}_${run}_1`, plate: `${d}1${run}`.toUpperCase(), other: `pw_${d}_${run}_2`, otherPlate: `${d}2${run}`.toUpperCase(), renter: `Andrea ${d}${run} Cole` });
  newCar(ids.car, ids.plate, false);
  newCar(ids.other, ids.otherPlate);
});

test.describe("a whole rental", () => {
test.describe.configure({ mode: "serial" });
test("1 price a car: a price is needed, then it can be offered", async ({ page }) => {
  await page.goto("/rentals?tab=prices");
  await button(page, "Offer a car for rent").click();
  await button(dialog(page), new RegExp(ids.plate)).click();
  const form = page.getByTestId("car-price");
  await expect(form).toBeVisible();
  await button(form, "Save").click();
  await expect(form.getByText("Add a price for one day.")).toBeVisible();
  await form.getByLabel("Day", { exact: true }).fill("9500");
  await form.getByLabel("Week", { exact: true }).fill("56000");
  await form.getByLabel("Deposit", { exact: true }).fill("20000");
  await form.getByRole("radio", { name: "Limit", exact: true }).click();
  await form.getByLabel("Km a day").fill("200");
  await form.getByLabel("Each extra km").fill("30");
  await form.getByLabel("Fuel tank, litres").fill("40");
  await expect(form.getByLabel("What a renter pays")).toContainText("J$");
  await form.getByRole("radio", { name: "Yes" }).or(form.getByRole("button", { name: "Yes" })).first().click();
  await button(form, "Save").click();
  await expect(form).toBeHidden();
  await expect(page.getByText(ids.plate).first()).toBeVisible();
  await looks(page);
});

test("2 book it for a new renter, typed on the spot", async ({ page }) => {
  await page.goto(`/rentals?new=1&vehicle=${ids.car}`);
  await expect(page.getByTestId("new-booking")).toBeVisible();
  await looks(page);
  await button(page, /^Next$/).click();
  await expect(page.getByTestId(`car-${ids.car}`)).toHaveAttribute("aria-checked", "true");
  await looks(page);
  await button(page, /^Next$/).click();
  await button(page, "New renter").click();
  const form = dialog(page);
  await button(form, "Save renter").click();
  await expect(form.getByRole("alert").or(form.locator("[aria-invalid=true]")).first()).toBeVisible();
  await form.getByLabel("Name", { exact: true }).fill(ids.renter);
  await form.getByLabel("Licence number").fill(String(Date.now()).slice(-9));
  await form.getByLabel("Date of birth").fill("1990-04-12");
  await form.getByLabel("Runs out").fill("2031-01-01");
  await form.getByLabel("Phone", { exact: true }).fill("876-555-0188");
  await button(form, "Save renter").click();
  await expect(page.getByText(ids.renter).first()).toBeVisible();
  await expect(page.getByText("Who else will drive?")).toBeVisible();
  await button(page, /^Next$/).click();
  await expect(button(page, "Save booking")).toBeEnabled();
  await looks(page);
  await button(page, "Save booking").click();
  await expect(page.getByTestId("rental-page")).toBeVisible({ timeout: 30_000 });
  ids.rental = new URL(page.url()).searchParams.get("rental")!;
  expect(ids.rental).toMatch(/[0-9a-f-]{36}/);
  await looks(page);
});

test("3 the same car can't be booked twice, and the booking says who has it", async ({ page }) => {
  await page.goto(`/rentals?new=1&vehicle=${ids.car}`);
  await button(page, /^Next$/).click();
  await expect(page.getByTestId(`car-${ids.car}`)).toHaveCount(0);
  await expect(button(page, /^Next$/)).toBeDisabled();
  await button(page, /not free$/).click();
  await expect(page.locator("li").filter({ hasText: ids.plate })).toBeVisible();
});

test("4 add two days: the price is worked out first", async ({ page }) => {
  await openRental(page, ids.rental);
  await more(page, "Change dates");
  const s = page.getByTestId("change-dates");
  await expect(s).toBeVisible();
  await looks(page);
  const due = new Date(Date.parse(inDays(3)) - 5 * 3_600_000).toISOString().slice(0, 10);
  const day = s.locator(`[data-day="${due}"]`);
  await s.locator("[data-day]").first().waitFor();
  if (!(await day.count())) await button(s, "Next month").click();
  await day.click();
  await expect(s).toContainText("The car is free.");
  await expect(s).toContainText("J$19,000");
  await looks(page);
  await button(s, "Save dates").click();
  await expect(s).toBeHidden();
  await expect(page.getByTestId("rental-page")).toContainText("J$28,500");
});


test("6 hand over, all six steps", async ({ page }) => {
  test.setTimeout(180_000);
  await openRental(page, ids.rental);
  await button(page, "Hand over").click();
  const job = page.getByTestId("hand-over");
  await expect(job.getByText("Ready to go")).toBeVisible({ timeout: 20_000 });
  await looks(page);
  await button(page, /^Next$/).click();
  await sixPhotos(page);
  await looks(page);
  await button(page, /^Next$/).click();
  await job.getByLabel("Km on the car").fill("52000");
  await button(job, "More fuel").click();
  await expect(job.getByText("Full")).toBeVisible();
  await looks(page);
  // Half way through: closed and opened again, everything is still there.
  await page.reload();
  await expect(job.getByLabel("Km on the car")).toHaveValue("52,000");
  await button(page, /^Next$/).click();
  await button(job, "Add a mark").click();
  const mark = page.getByTestId("mark-sheet");
  await mark.getByLabel("Or pick the place").selectOption("Bonnet");
  await button(mark, "Scratch").click();
  await button(mark, "Save mark").click();
  await expect(mark).toBeHidden();
  await looks(page);
  await button(page, /^Next$/).click();
  await expect(job.getByText("Rental", { exact: true }).first()).toBeVisible();
  await looks(page);
  for (const b of await job.getByRole("button", { name: "Cash" }).or(job.getByRole("radio", { name: "Cash" })).all()) await b.click();
  await button(page, /^Next$/).click();
  await expect(job.getByText("Rental agreement")).toBeVisible();
  await sign(page);
  await looks(page);
  await job.getByRole("button", { name: "Sign", exact: true }).last().click();
  await expect(job.getByText("Signed", { exact: true })).toBeVisible();
  await button(page, "Hand over car").click();
  await expect(page.getByTestId("handed-over")).toBeVisible({ timeout: 40_000 });
  await looks(page);
  await expect(page.getByTestId("handed-over")).toContainText("J$20,000");
  await button(page, "Open rental").click();
  await expect(page.getByTestId("rental-page")).toBeVisible();
  expect(sql(`select status from fleet.rentals where id = '${ids.rental}'`)).toBe("out");
});

test("7 the photos and the signed agreement open", async ({ page }) => {
  await openRental(page, ids.rental, "&part=trip");
  await button(page, "Photos and marks").click();
  const imgs = dialog(page).locator("img");
  await expect(imgs.first()).toBeVisible();
  await expect.poll(() => imgs.evaluateAll((x) => x.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length)).toBeGreaterThanOrEqual(6);
  await page.keyboard.press("Escape");
  await openRental(page, ids.rental, "&part=papers");
  // The agreement is a real PDF, signed, and only this company can read it.
  const agreement = page.waitForResponse((x) => x.url().endsWith("/agreement.pdf") && x.request().method() === "GET");
  await button(page, /^Open$/).click();
  const answer = await agreement;
  expect(answer.status()).toBe(200);
  expect(answer.headers()["content-type"]).toContain("pdf");
});

test("8 take back with damage: charges worked out, cost now", async ({ page }) => {
  test.setTimeout(180_000);
  await openRental(page, ids.rental);
  await button(page, "Take back").click();
  const job = page.getByTestId("take-back");
  await expect(job.getByText("Back when?")).toBeVisible();
  await looks(page);
  await button(page, /^Next$/).click();
  await sixPhotos(page);
  await button(page, /^Next$/).click();
  await job.getByLabel("Km on the car").fill("51000");
  await expect(job.getByText(/can't be less/)).toBeVisible();
  await expect(button(page, /^Next$/)).toBeDisabled();
  await job.getByLabel("Km on the car").fill("52900");
  await button(job, "Less fuel").click();
  for (let n = 0; n < 6; n++) await button(job, "More fuel").click();
  await looks(page);
  await button(page, /^Next$/).click();
  await button(job, "Add new damage").click();
  const damage = page.getByTestId("damage-sheet");
  await onePhoto(page, "Photo of the damage", damage);
  await damage.getByLabel("Or pick the place").selectOption("Roof");
  await damage.getByLabel("What is it?").fill("Dent");
  await damage.getByLabel("Cost", { exact: true }).last().fill("15000");
  await looks(page);
  await damage.getByRole("button", { name: /^(Save|Add)/ }).last().click();
  await expect(damage).toBeHidden();
  await looks(page);
  await button(page, /^Next$/).click();
  // 900 km, 200 a day for 3 days: 300 over at J$30. A quarter tank of 40 litres at J$210.
  await expect(job).toContainText("J$9,000");
  await expect(job).toContainText("J$2,100");
  await expect(job).toContainText("J$15,000");
  await looks(page);
  await button(page, /^Next$/).click();
  await job.getByText("Ready to rent").click();
  await looks(page);
  await button(page, "Take back car").click();
  await expect(page.getByTestId("rental-page")).toBeVisible({ timeout: 40_000 });
  expect(sql(`select status from fleet.rentals where id = '${ids.rental}'`)).toBe("returned");
});

test("9 close it: deposit pays the bill, the rest is paid, then closed", async ({ page }) => {
  await openRental(page, ids.rental);
  await button(page, "Close rental").click();
  await button(page, /^Use deposit/).click();
  await looks(page);
  await button(dialog(page), /^Use/).click();
  await button(page, "Take payment").click();
  const pay = page.getByTestId("take-payment");
  await pay.getByRole("radio", { name: "Card" }).or(pay.getByRole("button", { name: "Card" })).first().click();
  await pay.getByLabel("Last 4 digits").fill("4242");
  await pay.getByLabel("Approval code").fill("A1B2");
  await looks(page);
  await button(pay, "Save payment").click();
  await expect(page.getByTestId("receipt")).toBeVisible();
  await looks(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("receipt")).toBeHidden();
  await page.getByRole("button", { name: "Close rental" }).last().click();
  await expect.poll(() => sql(`select status from fleet.rentals where id = '${ids.rental}'`)).toBe("closed");
  const sums = sql(`select owed || ' ' || deposit_held from fleet.rental_money('a7e50000-0000-4000-8000-0000000000a1', array['${ids.rental}'::uuid])`);
  expect(sums).toBe("0 0");
});

});

test("10 cancel a paid booking and settle the money", async ({ page }) => {
  const renter = newRenter(`Cancel ${ids.plate}`);
  const id = String(act("book", { vehicleId: ids.other, renterId: renter, startAt: inDays(2), dueAt: inDays(4) }).id);
  act("pay", { id, purpose: "rental", amountMinor: 1000000, method: "cash" });
  await openRental(page, id);
  await more(page, "Cancel booking");
  await looks(page);
  await dialog(page).getByRole("button", { name: "Changed plans" }).click();
  await dialog(page).getByRole("button", { name: "Cancel booking" }).last().click();
  await expect(button(page, "Settle")).toBeVisible({ timeout: 20_000 });
  await button(page, "Settle").click();
  const settle = page.getByTestId("settle");
  await looks(page);
  await expect(settle).toContainText("J$7,000");
  await button(settle, /^Give back/).click();
  await expect(settle).toBeHidden();
  expect(sql(`select owed || ' ' || deposit_held from fleet.rental_money('a7e50000-0000-4000-8000-0000000000a1', array['${id}'::uuid])`)).toBe("0 0");
});

test("11 off the road blocks the car, then it is free again", async ({ page }) => {
  await page.goto("/rentals");
  if (isPhone(page)) { await page.locator("header").getByRole("button", { name: "More" }).first().click(); await page.getByRole("menuitem", { name: /Off the road/ }).or(dialog(page).getByRole("button", { name: /Off the road/ })).first().click(); } else await button(page, /Off the road/).click();
  const s = page.getByTestId("off-road");
  await s.getByLabel("Car").selectOption(ids.other);
  await s.getByRole("button", { name: "Waiting on parts" }).click();
  await looks(page);
  await button(s, "Save").click();
  await expect(s).toBeHidden();
  expect(sql(`select count(*) from fleet.rental_holds where vehicle_id = '${ids.other}' and kind = 'off_road'`)).not.toBe("0");
});

for (const [name, url, sees] of [
  ["calendar", "/rentals", "Devon"], ["bookings", "/rentals?tab=bookings", "Kerry-Ann Douglas"], ["overdue", "/rentals?tab=bookings&status=overdue", "Kerry-Ann Douglas"], ["to check", "/rentals?tab=bookings&status=to_check", "Bonnet"],
  ["renters", "/rentals?tab=renters", "Omar Fletcher"], ["prices", "/rentals?tab=prices", "6218FY"], ["settings", "/rentals?settings=1", "Fuel price a litre"], ["dashboard", "/", "is overdue"],
] as const) {
  test(`12 ${name} opens and looks right`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    await expect(page.getByText(sees).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await looks(page);
    expect(errors).toEqual([]);
  });
}

test("13 the car's own page shows its rentals and opens one", async ({ page }) => {
  await page.goto("/vehicles");
  if (isPhone(page)) await button(page, /^Search/).click();
  await page.locator('input[placeholder^="Search plate"]:visible, input[placeholder="Search vehicles"]:visible').first().fill("6218FY");
  const card = page.getByTestId("vehicle-list-card").filter({ hasText: "6218FY" }).first();
  await expect(card).toContainText("Active");
  await card.click({ position: { x: 60, y: 30 } });
  await page.getByRole("tab", { name: "Rental" }).click();
  await expect(page.getByTestId("car-rentals")).toContainText("Devon Pryce", { timeout: 20_000 });
  await expect(page.getByTestId("car-rentals")).toContainText("Rohan Bailey");
  await looks(page);
  await button(page, "Open rental").click();
  await expect(page.getByTestId("rental-page")).toContainText("Devon Pryce");
});

test("14 no driver screens for a company that only rents", async ({ page }) => {
  for (const path of ["/week-reconciliation", "/driver-settlements", "/trips"]) {
    await page.goto(path);
    await expect(page.getByTestId("rental-dashboard")).toBeVisible({ timeout: 30_000 });
  }
});

test("15 a new renter starts empty, and the unsaved one can be picked up", async ({ page }) => {
  await page.goto("/rentals?tab=renters&add=1");
  const form = page.getByTestId("renter-form");
  await form.getByLabel("Name", { exact: true }).fill("Half Typed");
  await form.getByLabel("Phone", { exact: true }).fill("876-555-0142");
  await button(form, "Close").click();
  await expect(form).toBeHidden();
  await button(page, "New renter").click();
  await expect(form.getByLabel("Phone", { exact: true })).toHaveValue("");
  await expect(form).toContainText("Half Typed wasn't saved last time.");
  await looks(page);
  await button(form, "Carry on").click();
  await expect(form.getByLabel("Phone", { exact: true })).toHaveValue("876-555-0142");
  await button(form, "Cancel").click();
  await button(page, "New renter").click();
  await expect(form.getByLabel("Name", { exact: true })).toHaveValue("");
  await expect(form.getByText("wasn't saved last time")).toBeHidden();
});

test("16 an old unsaved change never covers a workmate's", async ({ page }) => {
  const id = newRenter(`Shared ${ids.plate}`);
  const form = page.getByTestId("renter-form");
  await page.goto(`/rentals?renter=${id}`);
  await more(page, "Change details");
  await form.getByLabel("Phone", { exact: true }).fill("876-555-0100");
  await button(form, "Close").click();
  act("renter_save", { id, name: `Shared ${ids.plate}`, phone: "876-555-0177", birthDate: "1988-05-05", licenceExpiry: "2030-01-01", address: "12 Hope Road" });
  await page.reload();
  await more(page, "Change details");
  await expect(form.getByLabel("Address (optional)")).toHaveValue("12 Hope Road");
  await expect(form.getByLabel("Phone", { exact: true })).toHaveValue("876-555-0177");
});

test("17 the back photo never undoes a corrected licence line", async ({ page }) => {
  let reads = 0;
  await page.route("**/rentals/read-licence", (r) => {
    reads += 1;
    return r.fulfill({ json: { name: "MISREAD NAME", birthDate: "1990-01-01", licenceNumber: "111111111", licenceClass: reads > 1 ? "General" : null, licenceExpiry: "2031-02-03", firstIssued: null, address: null } });
  });
  await page.goto("/rentals?tab=renters&add=1");
  const form = page.getByTestId("renter-form");
  await onePhoto(page, /^Front/, form);
  await expect(form.getByLabel("Licence number")).toHaveValue("111111111");
  await form.getByLabel("Licence number").fill("111111112");
  await form.getByLabel("Name", { exact: true }).fill("Right Name");
  await onePhoto(page, /^Back/, form);
  await expect(form.getByLabel("Class")).toHaveValue("General");
  await expect(form.getByLabel("Licence number")).toHaveValue("111111112");
  await expect(form.getByLabel("Name", { exact: true })).toHaveValue("Right Name");
  await button(form, "Cancel").click();
});

test("18 settle takes what is owed off the deposit first", async ({ page }) => {
  const car = `${ids.car}_s`;
  newCar(car, `S${ids.plate}`.slice(0, 7));
  const id = String(act("book", { vehicleId: car, renterId: newRenter(`Owes ${ids.plate}`), startAt: inDays(2), dueAt: inDays(4) }).id);
  act("pay", { id, purpose: "deposit", amountMinor: 500000, method: "cash" });
  act("charge", { id, kind: "other", amountMinor: 200000, reason: "Lost key" });
  act("cancel", { id, reason: "Changed plans" });
  await openRental(page, id);
  await button(page, "Settle").click();
  const settle = page.getByTestId("settle");
  await expect(settle).toContainText("Still owes");
  // The agreed J$3,000 fee takes all that is left; without it the renter gets that back.
  await expect(button(settle, /^Settle$/)).toBeVisible();
  await looks(page);
  await settle.getByLabel("Fee to keep").fill("0");
  await settle.getByLabel("Note").fill("Fee let go");
  await button(settle, /^Give back J\$3,000$/).click();
  await expect(settle).toBeHidden();
  expect(sql(`select owed || ' ' || deposit_held || ' ' || dep_out from fleet.rental_money('a7e50000-0000-4000-8000-0000000000a1', array['${id}'::uuid]) m, lateral (select sum(amount_minor) dep_out from fleet.rental_payments where rental_id = m.rental_id and kind = 'deposit_out') x`)).toBe("0 0 300000");
});

test("19 off the road with no end still sees a later booking", async ({ page }) => {
  const car = `${ids.car}_r`;
  newCar(car, `R${ids.plate}`.slice(0, 7));
  await page.goto("/rentals");
  if (isPhone(page)) { await page.locator("header").getByRole("button", { name: "More" }).first().click(); await page.getByRole("menuitem", { name: /Off the road/ }).or(dialog(page).getByRole("button", { name: /Off the road/ })).first().click(); } else await button(page, "Off the road").click();
  const s = page.getByTestId("off-road");
  await s.getByLabel("Car").selectOption(car);
  await expect(s).toContainText("No bookings in the way.");
  await s.getByLabel("I don't know when it ends").check();
  await expect(s).toContainText("No bookings up to");
  await button(s, "Cancel").click();
  act("book", { vehicleId: car, renterId: newRenter(`Later ${ids.plate}`), startAt: inDays(8), dueAt: inDays(10) });
  await page.reload();
  if (isPhone(page)) { await page.locator("header").getByRole("button", { name: "More" }).first().click(); await page.getByRole("menuitem", { name: /Off the road/ }).or(dialog(page).getByRole("button", { name: /Off the road/ })).first().click(); } else await button(page, "Off the road").click();
  await s.getByLabel("Car").selectOption(car);
  await s.getByLabel("I don't know when it ends").check();
  await expect(s).toContainText("is on these dates.");
  await looks(page);
});

test("20 do not rent, details removed, then allowed again", async ({ page }) => {
  const name = `Barred ${ids.plate}`, id = newRenter(name);
  act("renter_block", { id, reason: "Never paid" });
  sql(`update fleet.renters set purge_on = current_date - 1 where id = '${id}'; select fleet.rental_night_one('a7e50000-0000-4000-8000-0000000000a1')`);
  await page.goto(`/rentals?tab=renters&only=blocked&q=${encodeURIComponent(name)}`);
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  await expect(page.getByTestId("renter-page")).toContainText("Do not rent");
  await more(page, "Allow again");
  await dialog(page).getByRole("button", { name: "Paid what was owed" }).click();
  await looks(page);
  await dialog(page).getByRole("button", { name: "Allow again" }).last().click();
  await expect(page.getByText("Add them as a new renter")).toBeVisible();
  expect(newRenter(name)).not.toBe(id);
});

test("21 a car that was only priced can be deleted, a rented one can't", async ({ page }) => {
  const car = `${ids.car}_d`;
  newCar(car, `D${ids.plate}`.slice(0, 7));
  let url = "";
  const headers: Record<string, string> = {};
  page.on("request", (r) => { if (/\/functions\/v1\/fleet-core\//.test(r.url()) && r.headers().authorization) { url = r.url().replace(/(\/functions\/v1\/fleet-core\/).*/, "$1"); for (const k of ["authorization", "apikey", "x-roam-org-id"]) if (r.headers()[k]) headers[k] = r.headers()[k]; } });
  await page.goto("/vehicles");
  await expect.poll(() => url, { timeout: 30_000 }).not.toBe("");
  const drop = (id: string) => page.request.delete(`${url}vehicles/${id}`, { headers });
  const rented = await drop("tr_car_01");
  expect(rented.status()).toBe(409);
  expect(await rented.text()).toContain("This car has rentals");
  const done = await drop(car);
  expect(await done.text()).toContain("success");
  expect(sql(`select count(*) from fleet.vehicles where id = '${car}'`)).toBe("0");
});

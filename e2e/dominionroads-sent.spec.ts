import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import * as XLSX from "xlsx";
import { contrast, expect, go, healthy, isPhone, lit, main, person, pop, shot, sql, test, word } from "./roadHelpers";

/** Dominion → Routes: what people send in and files; and Countries. */
const card = (page: import("@playwright/test").Page, text: string) => page.locator(".pr-card").filter({ hasText: text });
const reported = (route: string, amount: number, usual: number, far = false) => { const who = person(); sql(`insert into explorer.fare_report (user_id, route_id, way, day, amount, usual, far_off, paid) values ('${who}', '${route}', 'ab', current_date, ${amount}, ${usual}, ${far}, 'today')`); return who; };
const told = (who: string) => sql(`select count(*) from explorer.notification where user_id = '${who}'`);

test("20. Fares to check: use theirs, keep ours with a reason, and a big change asks once more", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), c = road.town(), d = road.town(), one = road.live(a, b, 260), two = road.live(a, c, 390), three = road.live(a, d, 100);
  const p1 = reported(one.id, 300, 260); reported(one.id, 300, 260); const p2 = reported(two.id, 400, 390); reported(three.id, 900, 100, true);
  await go(page, "&view=fares");
  await expect(card(page, `${a.name} → ${b.name}`)).toContainText("2 people this week");
  await healthy(page); await contrast(page); await shot(page, "fares", info);
  await card(page, `${a.name} → ${b.name}`).getByRole("button", { name: "Use this fare" }).click();
  await expect(card(page, `${a.name} → ${b.name}`)).toHaveCount(0);
  await card(page, `${a.name} → ${c.name}`).getByRole("button", { name: "Keep ours" }).click();
  const keep = pop(page, "Keep J$390?");
  await expect(keep.getByRole("button", { name: "Keep ours" })).toBeDisabled();
  await keep.getByRole("button", { name: "That was a special trip" }).click();
  await keep.getByRole("button", { name: "Keep ours" }).click();
  await expect(card(page, `${a.name} → ${c.name}`)).toHaveCount(0);
  await card(page, `${a.name} → ${d.name}`).getByRole("button", { name: "Use this fare" }).click();
  await pop(page, "Use J$900?").getByRole("button", { name: "Cancel" }).click();
  await expect(card(page, `${a.name} → ${d.name}`)).toHaveCount(1);
  expect(sql(`select status from explorer.fare_report where user_id = '${p1}'`)).toBe("used");
  expect(sql(`select status || ' ' || reason from explorer.fare_report where user_id = '${p2}'`)).toBe("not_used That was a special trip");
  expect(told(p1)).toBe("1"); expect(told(p2)).toBe("1");
});

test("21. Something's wrong with a place: fixed, or not used with a reason", async ({ page, road }, info) => {
  const a = road.town(), one = road.stand(a), two = road.stand(a), send = (place: string, what: string, note: string) => { const who = person(); sql(`insert into explorer.place_report (id, user_id, place_id, what, note) values ('${randomUUID()}', '${who}', ${lit(place)}, '${what}', ${lit(note)})`); return who; };
  const p1 = send(one.id, "moved", "Now by the bank"), p2 = send(two.id, "closed", "Shut");
  await go(page, "&view=reports");
  await expect(card(page, one.name)).toContainText("It moved");
  await expect(card(page, one.name)).toContainText("Now by the bank");
  await healthy(page); await contrast(page); await shot(page, "reports", info);
  await card(page, one.name).getByRole("button", { name: "I fixed it" }).click();
  await expect(card(page, one.name)).toHaveCount(0);
  await card(page, two.name).getByRole("button", { name: "Not used" }).click();
  const no = pop(page, `${two.name} is right?`);
  await no.getByLabel("Why not? They will see this").fill("It is open again");
  await no.getByRole("button", { name: "Not used" }).click();
  await expect(card(page, two.name)).toHaveCount(0);
  expect(sql(`select status from explorer.place_report where user_id = '${p1}'`)).toBe("used");
  expect(sql(`select reason from explorer.place_report where user_id = '${p2}'`)).toBe("It is open again");
  expect(told(p1)).toBe("1");
});

test("21b. Two people say it isn't there: hidden until staff decide, and a late \"It's gone\" closes nothing", async ({ page, road }, info) => {
  const a = road.town(), one = road.stand(a), two = road.stand(a), send = (place: string) => { const who = person(); sql(`insert into explorer.place_report (id, user_id, place_id, what) values ('${randomUUID()}', '${who}', ${lit(place)}, 'not_here')`); return who; };
  const state = (id: string) => sql(`select status || '/' || (select count(*) from places.public_place v where v.id = p.id) from places.place p where id = ${lit(id)}`);
  const p1 = send(one.id); send(one.id); send(two.id); send(two.id);
  await go(page, "&view=reports");
  await expect(card(page, one.name)).toContainText("Hidden until you decide"); await expect(card(page, one.name)).toContainText("2 people"); expect(state(one.id)).toBe("verified/0");
  await healthy(page); await contrast(page); await shot(page, "reports-hidden", info);
  await card(page, one.name).getByRole("button", { name: "It's gone" }).click();
  await healthy(page, ".pm-pop"); await pop(page, `Close ${one.name}?`).getByRole("button", { name: "It's gone" }).click();
  await expect(card(page, one.name)).toHaveCount(0); expect(state(one.id)).toBe("closed/0"); expect(sql(`select status from explorer.place_report where user_id = '${p1}'`)).toBe("used"); expect(told(p1)).toBe("1");
  // Somebody else kept this one a moment ago.
  sql(`update explorer.place_report set status = 'not_used' where place_id = ${lit(two.id)}`); expect(state(two.id)).toBe("verified/1");
  await card(page, two.name).getByRole("button", { name: "It's gone" }).click(); await pop(page, `Close ${two.name}?`).getByRole("button", { name: "It's gone" }).click();
  await expect(page.getByText("Someone already decided this one").first()).toBeVisible(); expect(state(two.id)).toBe("verified/1");
});

test("22. Suggested routes: add one from it, and don't add another", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), other = `Zz${word()}`, idea = (from: string, to: string) => { const who = person(); sql(`insert into explorer.route_suggestion (id, user_id, country, from_name, to_name, type, fare) values ('${randomUUID()}', '${who}', 'JM', ${lit(from)}, ${lit(to)}, 'route_taxi', 220)`); return who; };
  const p1 = idea(a.name, b.name), p2 = idea(a.name.toUpperCase(), b.name), p3 = idea(other, b.name);
  await go(page, "&view=ideas");
  await expect(card(page, `${a.name} → ${b.name}`)).toContainText("2 people");
  await healthy(page); await contrast(page); await shot(page, "ideas", info);
  await card(page, `${other} → ${b.name}`).getByRole("button", { name: "Not used" }).click();
  const no = pop(page, `Don't add ${other} → ${b.name}?`);
  await no.getByRole("button", { name: "We couldn't find that taxi" }).click();
  await no.getByRole("button", { name: "Don't add it" }).click();
  await expect(card(page, `${other} → ${b.name}`)).toHaveCount(0);
  await card(page, `${a.name} → ${b.name}`).getByRole("button", { name: "Add it" }).click();
  const add = pop(page, "Add a route");
  await add.getByRole("button", { name: /^From/ }).click();
  await expect(pop(page, "From").getByRole("textbox")).toHaveValue(a.name);
  await pop(page, "From").getByRole("button", { name: new RegExp(`^${a.name}`) }).click();
  await add.getByRole("button", { name: /^To/ }).click();
  await pop(page, "To").getByRole("button", { name: new RegExp(`^${b.name}`) }).click();
  await expect(add.getByRole("textbox", { name: "Usual fare" })).toHaveValue("220");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".pr-head h1")).toHaveText(`${a.name} – ${b.name}`);
  expect(sql(`select string_agg(status, ',' order by status) from explorer.route_suggestion where user_id in ('${p1}','${p2}','${p3}')`)).toBe("not_used,used,used");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(card(page, `${a.name} → ${b.name}`)).toHaveCount(0);
});

const book = (rows: unknown[][], sheet = "All Routes") => { const b = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["Read me"], ["Nothing here"]]), "Summary"); XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(rows), sheet); return XLSX.write(b, { type: "buffer", bookType: "xlsx" }) as Buffer; };
const xlsx = (name: string, buffer: Buffer) => ({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
const count = (page: import("@playwright/test").Page, label: string) => page.getByRole("group", { name: "What will change" }).locator(".pr-number").filter({ hasText: label }).locator("strong");

test("23. A file: new, changed, same and unreadable; answers, undo, load, and again adds nothing", async ({ page, road }, info) => {
  test.slow();
  const a = road.town(), b = road.town(), c = road.town(), live = road.live(a, b, 260), odd = `Zz${word()}q`, name = `e2e-${word()}.xlsx`, area = "Manchester";
  const file = xlsx(name, book([["Parish", "Origin", "Destination", "Fare"], [area, a.name, b.name, 300], [area, a.name, c.name, 180], [area, b.name, c.name, 90], [area, odd, c.name, 70], [area, c.name, a.name, ""]]));
  await go(page, "&view=upload");
  const pick = page.locator('input[type="file"]');
  await pick.setInputFiles(file);
  await expect(count(page, "New")).toHaveText("2");
  await expect(count(page, "Can't read")).toHaveText("1");
  const asks = page.getByRole("region", { name: "Look at these" }), answered = page.getByRole("region", { name: "Answered" });
  await healthy(page); await contrast(page); await shot(page, "upload", info);
  await expect(asks).toContainText("J$260 → J$300");
  await asks.getByRole("button", { name: "Use new" }).click();
  await expect(count(page, "Changed")).toHaveText("1");
  await answered.getByRole("button", { name: "Undo" }).click();
  await expect(count(page, "Changed")).toHaveText("0");
  await asks.getByRole("button", { name: "Use new" }).click();
  await expect(count(page, "Changed")).toHaveText("1");
  await asks.getByRole("button", { name: "Fix" }).click();
  await asks.getByRole("textbox", { name: /Fare for row/ }).fill("55");
  await asks.getByRole("button", { name: "Use it" }).click();
  await expect(count(page, "Can't read")).toHaveText("0");
  await asks.getByRole("button", { name: /Another town|Choose a town/ }).click();
  await pop(page, `Which town is ${odd}?`).getByRole("textbox").fill(b.name);
  await pop(page, `Which town is ${odd}?`).getByRole("button", { name: new RegExp(`^${b.name}`) }).click();
  await expect(asks).toHaveCount(1);
  await main(page, /^Load \d/).click();
  await expect(page.getByText("They wait for a person to check them. Nothing was published.")).toBeVisible();
  await healthy(page);
  expect(sql(`select amount from places.route_fare where route_id = '${live.id}' and ended_at is null`)).toBe("260.00");
  expect(sql(`select fare_next from places.route_way where route_id = '${live.id}' and way = 'ab'`)).toBe("300.00");
  expect(sql(`select count(*) from geo.town_name where pcode = '${b.id}'`)).toBe("1");
  await pick.setInputFiles(file);
  await expect(count(page, "New")).toHaveText("0");
  await expect(count(page, "Same")).not.toHaveText("0");
  sql(`delete from places.route_file where name = '${name}'`);
});

test("24. Files that can't be used say why", async ({ page }) => {
  await go(page, "&view=upload");
  const pick = page.locator('input[type="file"]'), alert = page.getByRole("alert");
  await pick.setInputFiles(xlsx("e2e-empty.xlsx", book([["Parish", "Origin", "Destination", "Fare"]])));
  await expect(alert).toBeVisible();
  await pick.setInputFiles(xlsx("e2e-other.xlsx", book([["Name", "Colour"], ["A", "Red"]])));
  await expect(alert).toContainText("From column");
  await pick.setInputFiles(xlsx("e2e-long.xlsx", book([["From", "To", "Fare"], ...Array.from({ length: 5001 }, (_, i) => [`A${i}`, `B${i}`, 5])])));
  await expect(alert).toContainText("5,000 rows");
  await pick.setInputFiles({ name: "e2e-big.csv", mimeType: "text/csv", buffer: Buffer.alloc(2 * 1024 * 1024 + 5, "a") });
  await expect(alert).toContainText("2 MB");
  await pick.setInputFiles({ name: "e2e-sheet.csv", mimeType: "text/csv", buffer: Buffer.from("From,To,Fare\nNowhereville,Elsewhereton,100\n") });
  await expect(page.getByRole("region", { name: "Look at these" })).toContainText("Nowhereville");
  await expect(main(page, "Nothing to load")).toBeDisabled();
});

const BOOKS = join(homedir(), "Documents/App and Web design/Roam/Roam Architecture/Roam Plug"), books = [["Jamaica_Parish_Route_Fares.xlsx", "903"], ["Jamaica_Parish_Route_Services.xlsx", "857"]];
test("25. The owner's two real workbooks are read whole", async ({ page }, info) => {
  test.skip(isPhone(page) || !books.every(([name]) => existsSync(join(BOOKS, name))), "once, where the files are");
  test.slow();
  await go(page, "&view=upload");
  for (const [name, rows] of books) {
    const start = Date.now();
    await page.locator('input[type="file"]').setInputFiles(join(BOOKS, name));
    await expect(page.locator(".pr-file")).toContainText(name, { timeout: 30_000 });
    await expect(page.locator(".pr-file")).toContainText(`${rows} rows`);
    await expect(page.getByRole("region", { name: "Look at these" })).toBeVisible({ timeout: 30_000 });
    console.log(name, Date.now() - start, "ms", (await page.getByRole("group", { name: "What will change" }).innerText()).replace(/\n/g, " "), await page.locator(".pr-asks h2").first().innerText());
    await shot(page, `real-${rows}`, info);
  }
});

test("30. A country from nothing to live, and off again", async ({ page }, info) => {
  test.slow();
  const [code, name] = isPhone(page) ? ["GY", "Guyana"] : ["BB", "Barbados"], who = person();
  const clean = () => sql(`delete from places.place where id = 'e2eroad-${code}'; delete from geo.boundaries where pcode like '${code}%'; delete from places.transport_type where country = '${code}'; delete from geo.country where code = '${code}'`);
  // People other checks made up may have asked for it already.
  sql(`delete from explorer.country_interest where country = '${code}'`);
  try {
    await page.goto("/?page=places-countries");
    await main(page, "Add a country").click();
    const add = pop(page, "Add a country");
    await add.getByRole("textbox").fill("jamai");
    await expect(add.getByText("That country is already here")).toBeVisible();
    await add.getByRole("textbox").fill(name);
    await add.getByRole("button", { name, exact: true }).click();
    await add.getByRole("button", { name: `Add ${name}` }).click();
    await expect(page.locator(".pr-head h1")).toHaveText(name);
    await expect(page.locator(".pr-head .pm-chip")).toHaveText("Building");
    await expect(main(page, "Switch on")).toBeDisabled();
    await healthy(page);
    if (isPhone(page)) await page.getByRole("tab", { name: "Details" }).click();
    const set = (label: string, value: string) => page.getByRole("textbox", { name: new RegExp(`^${label}`) }).fill(value);
    for (const [label, value] of [["Money sign", "B$"], ["Money code", "BBD"], ["Dialling code", "1"], ["A phone number looks like", "246 555 0100"], ["One area is called", "Parish"], ["Many are called", "Parishes"], ["Area names", "Christ Church\nSaint Michael"], ["Police", "211"], ["Ambulance", "511"], ["Fire", "311"], ["Top edge", "13.4"], ["Bottom edge", "13.9"], ["Left edge", "-59.7"], ["Right edge", "-59.4"]]) await set(label, value);
    await page.getByRole("combobox", { name: "Clock" }).selectOption("America/Barbados");
    await page.getByRole("checkbox", { name: "Fitness" }).check();
    await page.getByRole("checkbox", { name: "Registration" }).check();
    const save = page.locator(".pr-savebar").getByRole("button", { name: "Save" });
    await save.click();
    await expect(page.getByRole("alert")).toContainText("edges");
    await set("Bottom edge", "13.0");
    await page.getByRole("checkbox", { name: "It touches another country" }).uncheck();
    await save.click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Add a kind" }).click();
    await pop(page, "Add a kind of taxi").getByRole("textbox").fill("ZR van");
    await pop(page, "Add a kind of taxi").getByRole("button", { name: "A bus" }).click();
    await pop(page, "Add a kind of taxi").getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator(".pr-kindlist")).toContainText("ZR van");
    await expect(main(page, "Switch on")).toBeDisabled();
    sql(`insert into geo.boundaries (pcode, admin_level, name, slug, center_lat, center_lng) values ('${code}9501', 3, 'Zz Town', '${code.toLowerCase()}9501', 13.2, -59.5); insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at) values ('e2eroad-${code}', 'taxi_stand', 'Zz Stand', 13.2, -59.5, '${code}', 'verified', 'confirmed', now()); select places.refresh_public_place('e2eroad-${code}'); insert into explorer.country_interest (user_id, country) values ('${who}', '${code}');`);
    await page.reload();
    await main(page, "Switch on").click();
    await expect(pop(page, `Switch ${name} on?`)).toContainText("1 person who asked will be told");
    await shot(page, "switch-on", info);
    await pop(page, `Switch ${name} on?`).getByRole("button", { name: "Switch on" }).click();
    await expect(page.locator(".pr-head .pm-chip")).toHaveText("Live");
    await expect.poll(() => told(who)).toBe("1");
    expect(sql(`select count(*) from explorer.country_interest where country = '${code}'`)).toBe("0");
    await main(page, "Switch off").click();
    await pop(page, `Switch ${name} off?`).getByRole("button", { name: "Switch off" }).click();
    await expect(page.locator(".pr-head .pm-chip")).toHaveText("Off");
  } finally { clean(); }
});

test("31. Two people on one country: the second is told", async ({ page }) => {
  const code = isPhone(page) ? "SR" : "TT", name = isPhone(page) ? "Suriname" : "Trinidad and Tobago";
  sql(`delete from geo.country where code = '${code}'; insert into geo.country (code, name) values ('${code}', '${name}')`);
  try {
    await page.goto(`/?page=places-countries&country=${code}`);
    if (isPhone(page)) await page.getByRole("tab", { name: "Details" }).click();
    await page.getByRole("textbox", { name: /^Money sign/ }).fill("X$");
    sql(`update geo.country set money_sign = 'TT$', updated_at = clock_timestamp() where code = '${code}'`);
    await page.locator(".pr-savebar").getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toContainText("Someone else just changed this country");
    await expect(page.getByRole("textbox", { name: /^Money sign/ })).toHaveValue("TT$");
  } finally { sql(`delete from geo.country where code = '${code}'`); }
});

test("33. What a litre costs: both prices or neither", async ({ page }) => {
  const code = isPhone(page) ? "GY" : "GD", name = isPhone(page) ? "Guyana" : "Grenada";
  sql(`delete from geo.country where code = '${code}'; insert into geo.country (code, name) values ('${code}', '${name}')`);
  try {
    await page.goto(`/?page=places-countries&country=${code}`);
    if (isPhone(page)) await page.getByRole("tab", { name: "Details" }).click();
    const low = page.getByRole("textbox", { name: /^Lowest fuel price/ }), high = page.getByRole("textbox", { name: /^Highest fuel price/ }), save = page.locator(".pr-savebar").getByRole("button", { name: "Save" }), kept = () => sql(`select coalesce(fuel_low || '-' || fuel_high, 'none') from geo.country where code = '${code}'`);
    await low.fill("3"); await save.click(); await expect(page.getByRole("alert")).toContainText("Type both fuel prices, or leave both empty");
    await high.fill("2"); await save.click(); await expect(page.getByRole("alert")).toContainText("The lowest fuel price has to be under the highest"); expect(kept()).toBe("none");
    await high.fill("5.5"); await save.click(); await expect.poll(kept).toBe("3.00-5.50");
    await page.reload(); if (isPhone(page)) await page.getByRole("tab", { name: "Details" }).click();
    await expect(low).toHaveValue("3"); await expect(high).toHaveValue("5.5");
    await low.fill(""); await high.fill(""); await save.click(); await expect.poll(kept).toBe("none");
  } finally { sql(`delete from geo.country where code = '${code}'`); }
});

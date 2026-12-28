import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";
import { contrast, expect, go, healthy, isPhone, json, lit, main, plug, pop, setDark, shot, sql, test, word, type Town } from "./roadHelpers";

/** Dominion → Routes → Taxi stands: a stand on the roadside (docs/plans/plug-pin-a-stand.md). Inside a transport centre: dominionroads-centre.spec.ts. The numbers are the plan's scenarios. */
const PHOTO = async (page: Page) => page.screenshot({ type: "jpeg" });
const spot = (t: Town, north = 0) => ({ latitude: t.lat + 0.004 + north / 111_320, longitude: t.lng + 0.004 });
async function at(page: Page, t: Town, north = 0, accuracy = 6) { await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ ...spot(t, north), accuracy }); }
const h1 = (page: Page) => page.locator(".pr-head h1");
const mine = (page: Page) => page.getByRole("list", { name: "Stands on this phone" });
const next = (page: Page) => main(page, "Next").click();
const saved = (name: string) => json<{ id: string; address: string; park: string; photo: string; photo2: string; status: string; pin: string } | null>(`select row_to_json(x) from (select id, address, attributes ->> 'park' as park, attributes ->> 'photo_key' as photo, attributes ->> 'photo2_key' as photo2, status, pin_state as pin from places.place where name = ${lit(name)}) x`);
/** What the tests pinned goes with them. */
test.afterAll(() => { sql("delete from places.place where name like 'Zz% Sent' and origin_app = 'roam_plug' and created_at < now() - interval '2 minutes'"); });
/** Step 1: found by the phone, and the town chosen. */
async function where(page: Page, t: Town) {
  await main(page, "Roadside stand").click();
  await expect(page.getByText(/^Good to \d+ m$/)).toBeVisible();
  await page.getByRole("button", { name: /^Town it leaves from/ }).click();
  const list = pop(page, "Town it leaves from");
  await list.getByRole("textbox", { name: "Search a place" }).fill(t.name);
  await list.getByRole("button", { name: new RegExp(`^${t.name}`) }).click();
}
async function goes(page: Page, name: string, o: { fare?: string; kind?: boolean; back?: boolean; file?: boolean } = {}) {
  await page.getByRole("button", { name: "Add a place" }).click();
  const list = pop(page, "Where do they go?");
  await list.getByRole("textbox", { name: "Search a place" }).fill(name);
  await list.getByRole("button", { name: new RegExp(`^(Use “)?${name}`) }).first().click();
  const one = pop(page, name);
  if (o.kind) await one.getByRole("button", { name: "Route taxi" }).click();
  if (o.fare) await one.getByRole("textbox", { name: "Usual fare" }).fill(o.fare);
  if (o.file) await one.getByRole("button", { name: /^The file's/ }).click();
  if (o.back) await one.getByRole("switch", { name: "They come back here too" }).click();
  await one.getByRole("button", { name: "Add", exact: true }).click();
  await expect(one).toHaveCount(0);
}
/** All three steps for a plain stand. */
async function plain(page: Page, t: Town, to: Town, name: string) {
  await where(page, t); await next(page); await goes(page, to.name, { kind: true, fare: "120" }); await next(page); await page.getByLabel("Name", { exact: true }).fill(name);
}
test("1-3, 13. New stand: photos, landmark, park, hours, a route from the file, a new one, and a place not on the list", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), c = road.town(), scheme = `Zz${word()} City`, name = `${b.name} taxis`, file = road.route(b, a, { fare: 150, sure: false });
  await at(page, a); await go(page); await main(page, "Taxi stands").click();
  await expect(h1(page)).toHaveText("Taxi stands");
  await where(page, a); await shot(page, "pin1", info); await next(page);
  // The file's route is offered with its fare. The fare only counts once somebody says it's right.
  await page.getByRole("button", { name: "Add a place" }).click();
  await expect(pop(page, "Where do they go?").getByRole("list", { name: "Routes from here" })).toContainText(`${b.name}File says J$150`);
  await pop(page, "Where do they go?").getByRole("button", { name: "Close" }).click();
  await goes(page, b.name, { kind: true, file: true }); await goes(page, c.name, { fare: "200", back: true }); await goes(page, scheme, { fare: "90" });
  await expect(page.getByRole("list", { name: "Places" })).toContainText("Not on the town list"); await shot(page, "pin3", info); await next(page);
  // Each route keeps its own stand, on the same spot.
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0); await expect(page.getByRole("list", { name: "Stands to save" }).getByRole("listitem")).toHaveText([`${b.name} taxis`, `${c.name} taxis`, `${scheme} taxis`]);
  const photo = await PHOTO(page);
  await page.getByLabel("Photo: The stand").setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.getByLabel("Photo: Sign or landmark").setInputFiles({ name: "b.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.getByLabel("How to find it").fill("By the clock");
  await page.getByRole("button", { name: "Set hours" }).click(); await shot(page, "pin2", info);
  await main(page, "Save 3 stands").click();
  await expect(mine(page).getByText("Saved", { exact: true })).toHaveCount(3, { timeout: 25_000 });
  expect(sql(`select count(distinct (lat, lng)) || ' ' || count(*) from places.place where name in (${lit(name)}, ${lit(`${c.name} taxis`)}, ${lit(`${scheme} taxis`)})`)).toBe("1 3"); expect(sql(`select count(*) from places.route_stand where place_id = '${saved(name)!.id}'`)).toBe("1");
  const s = saved(name)!;
  expect([s.address, s.park, s.status, s.pin, s.photo.startsWith("plug/stands/"), s.photo2.startsWith("plug/stands/"), s.photo !== s.photo2]).toEqual(["By the clock", null, "verified", "confirmed", true, true, true]);
  // Used, not doubled: the way from here is ready with its fare, the way in keeps the file's.
  expect(json(`select jsonb_agg(jsonb_build_array(way, state, fare_next, fare_checked_at is not null) order by way) from places.route_way where route_id = '${file}'`)).toEqual([["ab", "to_check", 150, false], ["ba", "ready", 150, true]]);
  expect(sql(`select count(*) from places.route where town_a = '${a.id}' or town_b = '${a.id}'`)).toBe("2");
  expect(json(`select jsonb_agg(jsonb_build_array(w.way, w.state, w.fare_next) order by w.way) from places.route_way w join places.route r on r.id = w.route_id where r.town_a = '${a.id}' and r.town_b = '${c.id}'`)).toEqual([["ab", "ready", 200], ["ba", "to_check", null]]);
  await mine(page).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("region", { name: "Leaves from here" })).toContainText(b.name); await expect(page.getByRole("region", { name: "Leaves from here" })).not.toContainText(c.name);
  await expect(page.getByRole("button", { name: /^Transport centre/ })).toContainText("None. On the roadside"); await expect(page.getByRole("img", { name: /^(The stand|Sign or landmark) at/ })).toHaveCount(2);
  await page.getByLabel("How to find it").fill("By the red clock"); await main(page, "Save").click(); await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const after = saved(name)!; expect([after.address, after.photo, after.photo2]).toEqual(["By the red clock", s.photo, s.photo2]);
  expect(JSON.stringify(await plug(`/v1/place-page/${s.id}`))).toContain("By the red clock");
});

test("4. Another stand close by: a different one", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), old = `Zz${word()} First`, name = `Zz${word()} Second`, id = `e2eroad-${randomUUID()}`, s = spot(a, 20);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, address, attributes) values (${lit(id)}, 'taxi_stand', ${lit(old)}, ${s.latitude}, ${s.longitude}, 'JM', 'verified', 'confirmed', 'Red gate', '{"park": "Zz Park"}')`);
  await at(page, a); await go(page, "&view=pin"); await plain(page, a, b, name); await main(page, "Save stand").click();
  await mine(page).getByRole("button", { name: new RegExp(`${name}.*Same stand\\?`) }).click({ timeout: 20_000 });
  const ask = pop(page, "Is it the same stand?"); await expect(ask).toContainText(old); await expect(ask).toContainText("Red gate · In Zz Park · 20 m away"); await shot(page, "same", info);
  expect(saved(name)).toBeNull();
  // Not sure? It can still be changed, or deleted.
  await ask.getByRole("button", { name: "Change it" }).click(); await expect(h1(page)).toHaveText("Where it is"); await next(page); await next(page); await main(page, "Save stand").click(); await mine(page).getByRole("button", { name: new RegExp(`${name}.*Same stand`) }).click({ timeout: 20_000 });
  await ask.getByRole("button", { name: "It's a different stand" }).click();
  await expect(page.getByText(`${name}: Saved. 1 route, 1 ready`)).toBeVisible({ timeout: 20_000 });
  expect(sql(`select count(*) from places.place_not_duplicate where ${lit(id)} in (place_a, place_b)`)).toBe("1");
});

test("5. Another stand close by: the same one gets the routes", async ({ page, road }) => {
  const a = road.town(), b = road.town(), old = `Zz${word()} First`, name = `Zz${word()} Again`, id = `e2eroad-${randomUUID()}`, s = spot(a, 10);
  sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) values (${lit(id)}, 'taxi_stand', ${lit(old)}, ${s.latitude}, ${s.longitude}, 'JM', 'verified', 'confirmed')`);
  await at(page, a); await go(page, "&view=pin"); await plain(page, a, b, name); await main(page, "Save stand").click();
  await mine(page).getByRole("button", { name: new RegExp(`^${name}`) }).click({ timeout: 20_000 }); await pop(page, "Is it the same stand?").getByRole("button", { name: `Same stand as ${old}` }).click();
  await expect(page.getByText(`${name}: Saved. 1 route, 1 ready`)).toBeVisible({ timeout: 20_000 });
  expect(saved(name)).toBeNull(); expect(sql(`select count(*) from places.route_stand where place_id = ${lit(id)}`)).toBe("1");
});

test("6. No signal: kept, sent by itself when it's back, once; several at a time", async ({ page, road }) => {
  const a = road.town(), b = road.town(), one = `Zz${word()} One`, two = `Zz${word()} Two`; let sent = 0; page.on("request", (r) => { if (r.url().endsWith("/stands/pin")) sent++; });
  await at(page, a); await go(page, "&view=pin"); await main(page, "Roadside stand").click(); await expect(page.getByText(/^Good to/)).toBeVisible(); await page.getByRole("button", { name: "Delete this stand" }).click(); await pop(page, /^Delete/).getByRole("button", { name: "Delete" }).click();
  await page.context().setOffline(true);
  await plain(page, a, b, one); await main(page, "Save stand").click(); await expect(page.getByText("Kept on this phone. It sends itself when there's signal")).toBeVisible();
  await at(page, a, 300); await plain(page, a, b, two); await main(page, "Save stand").click();
  await expect(page.getByText("2 waiting for signal. Keep Dominion open")).toBeVisible(); await expect(mine(page).getByText("Waiting to send")).toHaveCount(2); expect(saved(one)).toBeNull();
  // The first answer is lost on the way back: the stand is there once all the same.
  let lose = true; await page.route("**/stands/pin", async (r) => { if (lose) { lose = false; await r.fetch(); await r.abort(); } else await r.continue(); });
  await page.context().setOffline(false);
  await expect.poll(() => sql(`select count(*) from places.place where name = ${lit(one)}`), { timeout: 15_000 }).toBe("1");
  const again = page.getByRole("button", { name: "Send now" }); if (await again.isVisible().catch(() => false)) await again.click().catch(() => undefined);
  await expect(mine(page).getByText("Saved", { exact: true })).toHaveCount(2, { timeout: 40_000 });
  expect(sql(`select count(*) from places.place where name in (${lit(one)}, ${lit(two)})`)).toBe("2"); expect(sent).toBeGreaterThan(2);
});

test("7. Half finished: still there after the page closes, photo too; deleting asks first", async ({ page, road }) => {
  const a = road.town(), name = `Zz${word()} Half`; await at(page, a); await go(page, "&view=pin"); await where(page, a); await next(page); await next(page);
  await page.getByLabel("Photo: The stand").setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await PHOTO(page) }); await page.getByLabel("Name", { exact: true }).fill(name); await expect(page.getByRole("img", { name: "The stand" })).toBeVisible();
  await page.reload(); await expect(page.getByLabel("Name", { exact: true })).toHaveValue(name, { timeout: 30_000 }); await expect(page.getByRole("img", { name: "The stand" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(mine(page)).toContainText("Not finished"); await mine(page).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "Delete this stand" }).click(); await pop(page, `Delete ${name}?`).getByRole("button", { name: "Cancel" }).click(); await expect(h1(page)).toHaveText("Where it is");
  await page.getByRole("button", { name: "Delete this stand" }).click(); await pop(page, `Delete ${name}?`).getByRole("button", { name: "Delete" }).click(); await expect(h1(page)).toHaveText("Taxi stands"); await expect(mine(page).getByText(name)).toHaveCount(0);
  await page.reload(); await expect(h1(page)).toHaveText("Taxi stands", { timeout: 30_000 }); await expect(mine(page).getByText(name)).toHaveCount(0);
});

test("8-10. Location off or weak, and what's missing is said", async ({ page, road }) => {
  const a = road.town(); await page.context().clearPermissions(); await go(page, "&view=pin"); await main(page, "Roadside stand").click();
  await expect(page.getByText("Location is off for Dominion. Turn it on, or tap the map")).toBeVisible(); await next(page); await expect(page.getByText("Put the pin on the map")).toBeVisible();
  await page.locator(".pm-mapbox").click({ position: { x: 120, y: 140 } }); await expect(page.getByText("Pin placed by hand")).toBeVisible(); await next(page); await expect(page.getByText("Choose the town")).toBeVisible();
  await at(page, a, 0, 60); await page.getByRole("button", { name: "I'm at the stand" }).click(); await expect(page.getByText("Good to 60 m").or(page.getByText("Finding you…"))).toBeVisible(); await expect(page.getByText("Your location is weak here. Move the pin if it's off")).toBeVisible({ timeout: 25_000 });
  await page.getByRole("button", { name: /^Town it leaves from/ }).click(); await pop(page, "Town it leaves from").getByRole("textbox").fill(a.name); await pop(page, "Town it leaves from").getByRole("button", { name: new RegExp(`^${a.name}`) }).click();
  await next(page); await next(page); await main(page, "Save stand").click(); await expect(page.getByText("Give the stand a name")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click(); await goes(page, "Somewhere New", { kind: true });
  await page.getByRole("button", { name: "Add a place" }).click(); await pop(page, "Where do they go?").getByRole("textbox").fill("somewhere new"); await expect(pop(page, "Where do they go?").getByRole("button", { name: /^Use/ })).toHaveCount(0);
});

test("11. The server says no: why, and nothing is lost", async ({ page, road }) => {
  const a = road.town(), b = road.town(), name = `Zz${word()} Refused`; await at(page, a); await go(page, "&view=pin"); let how: [number, string] = [422, "That photo could not be saved."];
  await page.route("**/stands/pin", (r) => (how[0] ? r.fulfill({ status: how[0], json: { error: how[1] } }) : r.continue()));
  await plain(page, a, b, name); await main(page, "Save stand").click(); await expect(mine(page)).toContainText("That photo could not be saved.", { timeout: 15_000 });
  how = [500, "Couldn't save the stand"]; await mine(page).getByRole("button", { name: new RegExp(`^${name}`) }).click(); await next(page); await next(page); await main(page, "Save stand").click(); await expect(page.locator(".pm-warn")).toContainText("Couldn't save the stand");
  how = [0, ""]; await page.getByRole("button", { name: "Send now" }).click(); await expect(page.getByText(`${name}: Saved. 1 route, 1 ready`)).toBeVisible({ timeout: 20_000 });
});

for (const dark of [false, true]) test(`19. look: every step fits, ${dark ? "dark" : "light"}`, async ({ page, road }, info) => {
  const a = road.town(), b = road.town(); road.route(a, b, { fare: 150 }); await setDark(page, dark); await at(page, a); await go(page, "&view=pin"); const see = async (name: string) => { await healthy(page); await contrast(page); await shot(page, `${dark ? "dark-" : ""}${name}`, info); };
  await see("p0"); await where(page, a); await see("p1"); await next(page); await see("p2");
  await page.getByRole("button", { name: "Add a place" }).click(); await see("places"); await pop(page, "Where do they go?").getByRole("button", { name: new RegExp(`^${b.name}`) }).click(); await see("one"); await pop(page, b.name).getByRole("button", { name: "Add", exact: true }).click(); await next(page);
  await page.getByLabel("Photo: The stand").setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await PHOTO(page) }); await page.getByLabel("Name", { exact: true }).fill("Zz Look"); await expect(page.getByLabel("Photo: Sign or landmark")).toBeAttached(); await see("p3");
  await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(h1(page)).toHaveText("Where they go"); await page.getByRole("button", { name: "Back", exact: true }).click(); await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(mine(page)).toContainText("Not finished"); await see("list"); expect(isPhone(page)).toBe(info.project.name === "phone");
});

test("15-16. A stand sent from Roam Plug 10 m from another is its own suggestion; approved, its note says how to find it", async ({ page, road }) => {
  const a = road.town(), old = road.stand(a), who = await person("Pia Pin"), name = `Zz${word()} Sent`;
  sql(`insert into explorer.profile (user_id) values (${lit(who.id)}) on conflict do nothing`);
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/pins`, { method: "POST", headers: { Authorization: `Bearer ${who.session.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ name, placeType: "taxi_stand", lat: a.lat + 0.00109, lng: a.lng, accuracyM: 8, note: "Beside the red gate", key: randomUUID() }) }), body = await r.json();
  expect(r.status, JSON.stringify(body)).toBe(200); expect(body.placeId).not.toBe(old.id);
  const asked = json<{ id: string; kind: string }>(`select row_to_json(x) from (select id, kind from places.place_change_proposal where place_id = ${lit(body.placeId)}) x`); expect(asked.kind).toBe("new");
  await page.goto(`/?page=places-review&item=${asked.id}`); const approve = page.getByRole("button", { name: "Approve", exact: true }).last(); await approve.click({ timeout: 30_000 });
  await pop(page, "Not ready to verify").getByRole("button", { name: "Compare" }).click(); const which = pop(page, "Which place is it?"); await which.getByRole("radio", { name: new RegExp(old.name) }).click(); await which.getByRole("button", { name: "Not the same place" }).click(); await expect(page.locator(".pm-float")).toContainText("Kept as two places");
  await page.getByRole("button", { name: "Approve", exact: true }).last().click();
  await expect.poll(() => saved(name)?.status, { timeout: 15_000 }).toBe("verified"); expect(saved(name)!.address).toBe("Beside the red gate"); sql(`delete from places.place where id = ${lit(body.placeId)}`);
});

test("6b. An answer lost, then a place added: both reach the same stand; one the server can't take doesn't hold up the rest", async ({ page, road }) => {
  const a = road.town(), b = road.town(), c = road.town(), d = road.town(), e = road.town(), one = `Zz${word()} Lost`, two = `Zz${word()} Next`; let lose = true;
  await page.route("**/stands/pin", async (r) => { if (lose && r.request().postData()!.includes(one)) { lose = false; await r.fetch(); await r.fulfill({ status: 500, json: { error: "Couldn't save the stand" } }); } else await r.continue(); });
  await at(page, a); await go(page, "&view=pin"); await plain(page, a, b, one); await main(page, "Save stand").click(); await expect(page.locator(".pm-warn")).toContainText("Couldn't save the stand"); await expect.poll(() => saved(one)?.status).toBe("verified");
  await mine(page).getByRole("button", { name: new RegExp(`^${one}`) }).click(); await next(page); await goes(page, c.name, { kind: true, fare: "300" }); await page.getByRole("button", { name: "Back", exact: true }).click(); await page.getByRole("button", { name: "Back", exact: true }).click(); await mine(page).getByRole("button", { name: new RegExp(`^${one}`) }).click(); await next(page); await next(page); await page.getByLabel("How to find it").fill("By the blue shop"); await main(page, "Save 2 stands").click();
  await expect(mine(page).getByText("Saved", { exact: true })).toHaveCount(2, { timeout: 20_000 }); expect(sql(`select count(*) from places.place where name = ${lit(one)}`)).toBe("1"); expect(sql(`select count(*) from places.route_stand where place_id = '${saved(`${c.name} taxis`)!.id}'`)).toBe("1");
  let bad = true; await page.route("**/stands/pin", (r) => (bad && r.request().postData()!.includes("Zzbad") ? r.fulfill({ status: 500, json: { error: "Couldn't save the stand" } }) : r.fallback()));
  await at(page, a, 200); await plain(page, a, d, "Zzbad Stand"); await main(page, "Save stand").click(); await at(page, a, 400); await plain(page, a, e, two); await main(page, "Save stand").click(); await expect.poll(() => saved(two)?.status, { timeout: 20_000 }).toBe("verified"); bad = false;
});

test("2b. A place in the file twice: the fare offered is the one from this town", async ({ page, road }) => {
  const a = road.town(), other = road.town(), scheme = `Zz${word()} City`; await page.route(/\/stand-kit/, async (r) => { const got = await r.fetch(), body = await got.json(); body.kit.loose = [[other.name, scheme, null, "Route taxi", 300], [a.name, scheme, null, "Route taxi", 120], ...body.kit.loose]; await r.fulfill({ response: got, json: body }); });
  await at(page, a); await go(page, "&view=pin"); await where(page, a); await next(page); await page.getByRole("button", { name: "Add a place" }).click();
  await pop(page, "Where do they go?").getByRole("button", { name: new RegExp(`^${scheme}`) }).click(); await expect(pop(page, scheme).getByRole("button", { name: "The file's J$120 is right" })).toBeVisible();
});

test("6c. Opened again while it is being sent: it can't be changed until the answer is there", async ({ page, road }) => {
  const a = road.town(), b = road.town(), name = `Zz${word()} Slow`; let free = () => {}; const wait = new Promise<void>((ok) => { free = ok; });
  await page.route("**/stands/pin", async (r) => { await wait; await r.continue(); });
  await at(page, a); await go(page, "&view=pin"); await plain(page, a, b, name); await main(page, "Save stand").click(); await expect(mine(page).getByText("Sending")).toBeVisible();
  await page.goBack(); await expect(h1(page)).toHaveText(name); await expect(page.getByText("Sending…")).toBeVisible(); await expect(page.getByRole("button", { name: "Add a place" })).toHaveCount(0); await expect(page.getByRole("button", { name: "Delete this stand" })).toHaveCount(0);
  free(); await expect(h1(page)).toHaveText("Taxi stands"); await expect.poll(() => saved(name)?.status).toBe("verified");
});

// The place search on the map. The outside service is faked: three made-up shops of one name, a clinic, and nothing else.
const SHOPS = [[18.1, -77.2, "First Street"], [18.11, -77.21, "Second Street"], [18.12, -77.22, "Third Street"]] as const;
async function shops(page: Page) {
  const asked: string[] = [], how = { status: 200, slow: 0 };
  await page.route(/^https:\/\/photon\.komoot\.io\//, async (r) => {
    const q = new URL(r.request().url()).searchParams.get("q")!; asked.push(q);
    const feature = (lat: number, lng: number, name: string, street: string) => ({ geometry: { coordinates: [lng, lat] }, properties: { countrycode: "JM", name, street, city: "Zz Town", county: "Saint Catherine" } });
    if (how.slow && q === "zz clinic") await new Promise((ok) => setTimeout(ok, how.slow));
    await r.fulfill({ status: how.status, json: { features: /^zz shop/i.test(q) ? SHOPS.map(([a, b, s]) => feature(a, b, "Zz Shop", s)) : /^zz clinic/i.test(q) ? [feature(18.13, -77.23, "Zz Clinic", "Clinic Road")] : [] } }).catch(() => {});
  });
  return { asked, how };
}
const search = (page: Page) => page.getByRole("combobox", { name: "Search a place" });
const found = (page: Page) => page.getByRole("listbox", { name: "Places found" });
/** Where Google Maps would open: the pin. */
const pinAt = async (page: Page) => new URL((await page.locator("a.pm-mapgoogle").getAttribute("href"))!).searchParams.get("query")!.split(",").map(Number);
/** The pin is in the middle of the map. */
const centred = (page: Page) => expect.poll(async () => { const m = (await page.locator(".pm-map").boundingBox())!, p = await page.locator(".pm-mappin").boundingBox(); return Boolean(p) && Math.hypot(p!.x + p!.width / 2 - m.x - m.width / 2, p!.y + p!.height / 2 - m.y - m.height / 2) < 4; }).toBe(true);
const newStand = async (page: Page, a: Town) => { await at(page, a, 0, 149); await go(page, "&view=pin"); await main(page, "Roadside stand").click(); await expect(page.getByText("Good to 149 m").or(page.getByText("Finding you…"))).toBeVisible(); };

test("search 1. Type a place, choose it, and the map goes there; then tap the exact spot", async ({ page, road }) => {
  const { asked } = await shops(page); await newStand(page, road.town());
  await search(page).pressSequentially("zz shop", { delay: 30 }); await expect(found(page).getByRole("option")).toHaveCount(3); expect(asked).toEqual(["zz shop"]);
  await expect(found(page).getByRole("option").nth(1)).toContainText("Second Street, Zz Town, Saint Catherine");
  await found(page).getByRole("option").nth(1).click(); await expect(found(page)).toBeHidden();
  expect(await pinAt(page)).toEqual([18.11, -77.21]); await centred(page); await expect(page.getByText("Now tap where the taxis wait")).toBeVisible();
  // The phone's own guess, still coming in, doesn't take the pin back.
  await page.waitForTimeout(1500); expect(await pinAt(page)).toEqual([18.11, -77.21]);
  const m = (await page.locator(".pm-map").boundingBox())!; await page.mouse.click(m.x + m.width / 2 + 70, m.y + m.height / 2 - 60);
  await expect(page.getByText("Pin placed by hand")).toBeVisible(); const [lat, lng] = await pinAt(page); expect(lat).toBeGreaterThan(18.11); expect(lng).toBeGreaterThan(-77.21); expect(lat).toBeLessThan(18.112);
  // The others are still there to choose, and the same one again brings the map back after dragging it away.
  await page.mouse.move(m.x + 60, m.y + 200); await page.mouse.down(); await page.mouse.move(m.x + 260, m.y + 90, { steps: 6 }); await page.mouse.up();
  await search(page).click(); await found(page).getByRole("option").nth(1).click(); expect(await pinAt(page)).toEqual([18.11, -77.21]); await centred(page);
  await page.mouse.move(m.x + 60, m.y + 200); await page.mouse.down(); await page.mouse.move(m.x + 260, m.y + 90, { steps: 6 }); await page.mouse.up();
  await search(page).click(); await found(page).getByRole("option").nth(1).click(); await centred(page);
});
test("search 2. By keyboard: arrows, Enter, Escape; one match goes straight there; numbers work", async ({ page, road }) => {
  await shops(page); await newStand(page, road.town());
  await search(page).fill("zz shop"); await expect(found(page)).toBeVisible(); await search(page).press("Escape"); await expect(found(page)).toBeHidden(); await expect(search(page)).toHaveValue("zz shop");
  await search(page).press("Enter"); await expect(found(page)).toBeVisible();
  await search(page).press("ArrowDown"); await search(page).press("ArrowDown"); await search(page).press("ArrowDown"); await expect(found(page).getByRole("option", { selected: true })).toContainText("Third Street"); await search(page).press("Enter"); await expect.poll(() => pinAt(page)).toEqual([18.12, -77.22]);
  await search(page).fill("zz clinic"); await page.getByRole("button", { name: "Find", exact: true }).click(); await expect.poll(() => pinAt(page)).toEqual([18.13, -77.23]); await centred(page);
  await search(page).fill("18.0190, -76.8130"); await search(page).press("Enter"); await expect.poll(() => pinAt(page)).toEqual([18.019, -76.813]);
  await search(page).fill("25.76, -80.19"); await search(page).press("Enter"); await expect(page.getByRole("alert")).toContainText("outside"); expect(await pinAt(page)).toEqual([18.019, -76.813]);
  await page.getByRole("button", { name: "Clear search" }).click(); await expect(search(page)).toHaveValue(""); await expect(search(page)).toBeFocused(); await expect(page.getByRole("button", { name: "Find", exact: true })).toBeDisabled();
});
test("search 3. Nothing found, not working, no signal, and a slow old answer", async ({ page, road }) => {
  const { how, asked } = await shops(page), find = page.getByRole("button", { name: "Find", exact: true }), told = page.locator(".pm-finder").getByRole("alert"); await newStand(page, road.town()); await expect(page.locator("a.pm-mapgoogle")).toBeVisible(); const was = await pinAt(page);
  await search(page).fill("zz nowhere"); await find.click(); await expect(told).toHaveText("Couldn't find “zz nowhere”. Tap the map instead");
  how.status = 503; await search(page).fill("zz broken"); await expect(told).toHaveCount(0); await find.click(); await expect(told).toHaveText("Search isn't working right now. Tap the map instead");
  how.status = 200; await find.click(); await expect(told).toContainText("Couldn't find");
  await page.context().setOffline(true); await page.unroute(/^https:\/\/photon\.komoot\.io\//); await page.route(/^https:\/\/photon\.komoot\.io\//, (r) => r.abort()); await search(page).fill("zz offline"); await find.click(); await expect(told).toHaveText("No signal to search. Tap the map instead"); await page.context().setOffline(false);
  expect(await pinAt(page)).toEqual(was);
  const again = await shops(page); again.how.slow = 1500; await search(page).fill("zz clinic"); await find.click(); await search(page).fill("zz shop"); await expect(found(page).getByRole("option")).toHaveCount(3); await page.waitForTimeout(1700);
  await expect(found(page).getByRole("option")).toHaveCount(3); expect(await pinAt(page)).toEqual(was); await expect(find).toBeEnabled(); expect(asked).not.toContain("zz");
});
test("search 6. A spot tapped while it is still looking is kept", async ({ page, road }) => {
  const { how } = await shops(page); how.slow = 1500; await newStand(page, road.town()); await search(page).fill("zz clinic"); await page.getByRole("button", { name: "Find", exact: true }).click(); await expect(page.getByLabel("Finding", { exact: true })).toBeVisible();
  const m = (await page.locator(".pm-map").boundingBox())!; await page.mouse.click(m.x + m.width / 2 + 60, m.y + m.height / 2 - 50); await expect(page.getByText("Pin placed by hand")).toBeVisible(); const mine = await pinAt(page);
  await page.waitForTimeout(2000); expect(await pinAt(page)).toEqual(mine); await expect(page.getByRole("button", { name: "Find", exact: true })).toBeEnabled();
});
for (const dark of [false, true]) test(`search 4. Look, ${dark ? "dark" : "light"}`, async ({ page, road }, info) => {
  await shops(page); await setDark(page, dark); await newStand(page, road.town()); await search(page).fill("zz shop"); await expect(found(page).getByRole("option")).toHaveCount(3); await search(page).press("ArrowDown");
  await healthy(page); await contrast(page); await shot(page, `search-list-${dark ? "dark" : "light"}`, info);
  const list = (await found(page).boundingBox())!; expect(list.x).toBeGreaterThanOrEqual(0); expect(list.x + list.width).toBeLessThanOrEqual(page.viewportSize()!.width); for (const row of await found(page).getByRole("option").all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await search(page).press("Enter"); await expect(page.getByText("Now tap where the taxis wait")).toBeVisible(); await shot(page, `search-done-${dark ? "dark" : "light"}`, info);
});
test("search 5. The same search when a stand's pin is moved", async ({ page, road }) => {
  await shops(page); const s = road.stand(road.town()); await go(page, `&view=stand&stand=${s.id}`); await page.getByRole("button", { name: "Move pin" }).click(); const box = pop(page, "Move pin");
  await box.getByRole("combobox").fill("zz shop"); await expect(found(page).getByRole("option")).toHaveCount(3); await box.getByRole("combobox").press("Escape"); await expect(box).toBeVisible();
  await box.getByRole("combobox").click(); await found(page).getByRole("option").first().click(); await expect.poll(async () => new URL((await box.locator("a.pm-mapgoogle").getAttribute("href"))!).searchParams.get("query")).toBe("18.1,-77.2"); await healthy(page, ".pm-pop");
});

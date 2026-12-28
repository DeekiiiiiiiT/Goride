import { addRoute, expect, go, isPhone, main, pickTown, plug, pop, shot, sql, test, word } from "./roadHelpers";

/** Dominion → Routes: adding, checking, publishing, taking down, stands. */
type Ways = { ways: { legs: { fare: number | null; from: { name: string } }[] }[] };
const seenBy = (a: string, b: string) => plug<Ways>(`/v1/ways?country=JM&from=${a}&to=${b}`);

test("10. Add a route, check it, publish it, and Roam Plug has it", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), s = road.stand(a), back = road.stand(b);
  await go(page);
  await addRoute(page);
  const add = pop(page, "Add a route");
  await pickTown(page, add.getByRole("button", { name: /^From/ }), a, "From");
  await pickTown(page, add.getByRole("button", { name: /^To/ }), a, "To");
  await expect(add.getByText("Choose two different towns")).toBeVisible();
  await expect(add.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await pickTown(page, add.getByRole("button", { name: /^To/ }), b, "To");
  await add.getByRole("button", { name: "Swap the towns" }).click();
  await expect(add.getByRole("button", { name: /^From/ })).toContainText(b.name);
  await add.getByRole("button", { name: "Swap the towns" }).click();
  await add.getByLabel("Via (if any)").fill("Hill Road");
  await add.getByRole("button", { name: "Route taxi" }).click();
  await add.getByRole("textbox", { name: "Usual fare" }).fill("260");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".pr-head h1")).toHaveText(`${a.name} – ${b.name}`);
  await expect(main(page, "Publish")).toBeDisabled();
  // What is missing is a button that opens the panel.
  await page.getByRole("region", { name: `${a.name} → ${b.name}` }).getByRole("button", { name: "Choose a stand" }).click();
  const panel = pop(page, `${a.name} → ${b.name}`);
  await panel.getByRole("button", { name: "Choose a stand" }).click();
  await pop(page, `Stands in ${a.name}`).getByRole("button", { name: new RegExp(s.name) }).click();
  await panel.getByRole("switch", { name: "It goes back too" }).click();
  await expect(panel.getByLabel(`Fare from ${b.name}`)).toHaveValue("");
  await panel.getByLabel(`Fare from ${b.name}`).fill("280");
  await shot(page, "ready", info);
  await panel.getByRole("button", { name: "Ready to publish" }).click();
  await expect(page.getByText("Ready. You can publish it")).toBeVisible();
  expect((await seenBy(a.id, b.id)).ways).toHaveLength(0);
  await main(page, "Publish").click();
  await expect(page.getByText("Published. People can see it now")).toBeVisible();
  await expect.poll(async () => (await seenBy(a.id, b.id)).ways[0]?.legs[0].fare).toBe(260);
  // The way back waits for its own stand.
  expect((await seenBy(b.id, a.id)).ways).toHaveLength(0);
  await page.getByRole("region", { name: `${b.name} → ${a.name}` }).getByRole("button", { name: "Choose a stand" }).click();
  const other = pop(page, `${b.name} → ${a.name}`);
  await other.getByRole("button", { name: "Choose a stand" }).click();
  await pop(page, `Stands in ${b.name}`).getByRole("button", { name: new RegExp(back.name) }).click();
  const right = other.getByRole("button", { name: "It's right" });
  if (await right.count()) await right.click();
  await other.getByRole("button", { name: "Ready to publish" }).click();
  await expect(other).toHaveCount(0);
  await main(page, "Publish").click();
  await expect.poll(async () => (await seenBy(b.id, a.id)).ways[0]?.legs[0].fare).toBe(280);
  if (isPhone(page)) await page.getByRole("button", { name: "History" }).click();
  await expect((isPhone(page) ? pop(page, "History") : page.getByRole("region", { name: "History" })).getByText("Published at J$280")).toBeVisible();
});

test("10b. A community has no stand: anywhere in it, live without a pin, and a stand can take over", async ({ page, road }, info) => {
  const a = road.town(), b = road.town(), s = road.stand(a), id = road.route(a, b); type Leg = { anywhere: boolean; stands: { name: string }[] };
  const leg = async () => (await plug<{ route: { legs: Leg[] } | null }>(`/v1/routes/${id}.ab`)).route?.legs[0], region = page.getByRole("region", { name: `${a.name} → ${b.name}` }), panel = pop(page, `${a.name} → ${b.name}`), any = panel.getByRole("button", { name: `Anywhere in ${a.name}` }), choose = panel.getByRole("button", { name: "Choose a stand" });
  await go(page, `&view=route&id=${id}`); await region.getByRole("button", { name: "Choose a stand" }).click();
  await any.click(); await expect(any).toHaveAttribute("aria-pressed", "true"); await expect(choose).toHaveCount(0); await any.click(); await expect(choose).toBeVisible(); await any.click();
  await panel.getByRole("textbox", { name: "Usual fare" }).fill("250"); await expect(panel.getByRole("button", { name: "I asked the driver" })).toBeVisible(); await shot(page, "anywhere", info);
  await panel.getByRole("button", { name: "Ready to publish" }).click(); await expect(region).toContainText(`Anywhere in ${a.name}`); await main(page, "Publish").click(); await expect(page.getByText("Published. People can see it now")).toBeVisible();
  await expect.poll(leg).toMatchObject({ anywhere: true, stands: [] }); await shot(page, "anywhere-live", info);
  // People see it now: it can't be saved with nowhere to get the taxi.
  await region.getByRole("button", { name: "Edit" }).click(); await any.click(); await panel.getByRole("button", { name: "Save", exact: true }).click(); await expect(panel.getByRole("alert")).toContainText("needs a stand on the map");
  await choose.click(); await pop(page, `Stands in ${a.name}`).getByRole("button", { name: new RegExp(s.name) }).click(); await expect(any).toHaveCount(0); await panel.getByRole("button", { name: "Save", exact: true }).click(); await expect(panel).toHaveCount(0);
  await expect.poll(leg).toMatchObject({ anywhere: false, stands: [{ name: s.name }] });
  if (isPhone(page)) await page.getByRole("button", { name: "History" }).click();
  await expect((isPhone(page) ? pop(page, "History") : page.getByRole("region", { name: "History" })).getByText(`Leaves from anywhere in ${a.name}`)).toBeVisible();
});

test("11. The same route again opens the one that is there", async ({ page, road }) => {
  const a = road.town(), b = road.town(); road.route(a, b);
  await go(page, "&view=list");
  await main(page, "Add a route").click();
  const add = pop(page, "Add a route");
  await pickTown(page, add.getByRole("button", { name: /^From/ }), a, "From");
  await pickTown(page, add.getByRole("button", { name: /^To/ }), b, "To");
  await add.getByRole("button", { name: "Route taxi" }).click();
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("That route was already here")).toBeVisible();
  await expect(page.locator(".pr-head h1")).toHaveText(`${a.name} – ${b.name}`);
  expect(sql(`select count(*) from places.route where town_a = '${a.id}' or town_b = '${a.id}'`)).toBe("1");
});

test("12. A new stand from the map", async ({ page, road }) => {
  const a = road.town(), b = road.town(), id = road.route(a, b, { fare: 100 }), name = `Zz${word()} Corner`;
  await go(page, `&view=route&id=${id}&way=ab`);
  const panel = pop(page, `${a.name} → ${b.name}`);
  await panel.getByRole("button", { name: "Choose a stand" }).click();
  await pop(page, `Stands in ${a.name}`).getByRole("button", { name: "New stand" }).click();
  const add = pop(page, "New stand");
  await expect(add.getByLabel("Name", { exact: true })).toHaveValue(`${b.name} taxis`); await add.getByLabel("Name", { exact: true }).fill(name);
  await add.getByLabel("How to find it").fill("Beside the clock tower");
  await add.getByRole("button", { name: /^Transport centre/ }).click(); await pop(page, "Transport centre").getByRole("button", { name: /^None/ }).click();
  await add.getByRole("button", { name: "Save stand" }).click(); await expect(add.getByRole("alert")).toHaveText("Tap the map where the taxis wait");
  await add.locator(".pm-mapbox").click({ position: { x: 120, y: 120 } });
  await add.getByRole("button", { name: "Save stand" }).click();
  await expect(panel.getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
  await expect(panel.getByText("Not on the map yet")).toHaveCount(0);
  await panel.getByRole("button", { name: "It's right" }).click();
  await panel.getByRole("button", { name: "Ready to publish" }).click();
  await expect(panel).toHaveCount(0);
  expect(sql(`select count(*) from places.public_place where name = '${name}'`)).toBe("1");
});

test("13. Two people on one route: the second is told and sees the newer one", async ({ page, road }) => {
  const a = road.town(), b = road.town(), id = road.route(a, b, { fare: 100 });
  await go(page, `&view=route&id=${id}&way=ab`);
  const panel = pop(page, `${a.name} → ${b.name}`);
  await panel.getByRole("textbox", { name: "Usual fare" }).fill("120");
  sql(`update places.route_way set fare_next = 150, fare_from = 'staff', fare_checked_at = now() where route_id = '${id}' and way = 'ab'; update places.route set via = 'New Road', updated_at = clock_timestamp() where id = '${id}'`);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Someone else");
  await expect(panel.getByRole("textbox", { name: "Usual fare" })).toHaveValue("150");
  await panel.getByRole("textbox", { name: "Usual fare" }).fill("160");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel).toHaveCount(0);
  expect(sql(`select fare_next from places.route_way where route_id = '${id}' and way = 'ab'`)).toBe("160.00");
});

test("14. Unsaved work asks first: the X, the tabs, and the browser's Back", async ({ page, road }) => {
  const a = road.town(), b = road.town(), id = road.route(a, b, { fare: 100 });
  await go(page, `&view=list&town=${a.id}`);
  await page.getByRole("list", { name: "Routes" }).getByRole("button").first().click();
  await page.getByRole("region", { name: `${a.name} → ${b.name}` }).getByRole("button", { name: "Edit" }).click();
  const panel = pop(page, `${a.name} → ${b.name}`), ask = pop(page, "Leave without saving?");
  await panel.getByRole("textbox", { name: "Usual fare" }).fill("120");
  await panel.getByRole("button", { name: "Close" }).click();
  await ask.getByRole("button", { name: "Keep going" }).click();
  await expect(panel.getByRole("textbox", { name: "Usual fare" })).toHaveValue("120");
  await page.goBack();
  await expect(ask).toBeVisible();
  await expect(page).toHaveURL(new RegExp(id));
  await ask.getByRole("button", { name: "Keep going" }).click();
  await panel.getByRole("button", { name: "Close" }).click();
  await ask.getByRole("button", { name: "Leave" }).click();
  await expect(panel).toHaveCount(0);
  expect(sql(`select fare_next from places.route_way where route_id = '${id}' and way = 'ab'`)).toBe("100.00");
});

test("15. A new fare on a live route waits for Publish; then take it down, with a reason", async ({ page, road }) => {
  const a = road.town(), b = road.town(), { id } = road.live(a, b, 260), names = `${a.name} → ${b.name}`;
  await go(page, `&view=route&id=${id}`);
  await page.getByRole("region", { name: names }).getByRole("button", { name: "Edit" }).click();
  await pop(page, names).getByRole("textbox", { name: "Usual fare" }).fill("300");
  await pop(page, names).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("region", { name: names })).toContainText("People see J$260 until it's published");
  expect((await seenBy(a.id, b.id)).ways[0].legs[0].fare).toBe(260);
  await main(page, "Publish").click();
  await expect.poll(async () => (await seenBy(a.id, b.id)).ways[0].legs[0].fare).toBe(300);
  await page.getByRole("button", { name: "More" }).click();
  await pop(page, "Take down").getByRole("button", { name: names }).click();
  const why = pop(page, `Take down ${names}?`);
  await expect(why.getByRole("button", { name: "Take down" })).toBeDisabled();
  await why.getByRole("button", { name: "Not running now" }).click();
  await why.getByRole("button", { name: "Take down" }).click();
  await expect(page.getByRole("region", { name: names })).toContainText("Taken down");
  await expect.poll(async () => (await seenBy(a.id, b.id)).ways.length).toBe(0);
  expect(sql(`select reason from places.route_change where route_id = '${id}' and what = 'taken_down'`)).toBe("Not running now");
});

test("16. A stand: words, hours, photo and pin; Roam Plug shows them", async ({ page, road }) => {
  const a = road.town(), b = road.town(), { stand } = road.live(a, b, 200);
  await go(page, `&view=stand&stand=${stand.id}`);
  const save = main(page, "Save");
  await expect(save).toBeDisabled();
  const photo = await page.screenshot({ type: "jpeg" });
  await page.getByLabel("Photo of the stand").setInputFiles({ name: "stand.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByText("Photo saved")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("How to find it").fill("Beside the clock tower");
  await page.getByRole("button", { name: "Set hours" }).click();
  await page.getByRole("button", { name: "Sun", exact: true }).click();
  await page.getByRole("button", { name: "Move pin" }).click();
  const pin = pop(page, "Move pin");
  await expect(pin.getByRole("link", { name: "Google Maps" })).toHaveAttribute("href", /maps\/search\/\?api=1&query=/);
  await pin.locator(".pm-mapbox").click({ position: { x: 90, y: 150 } });
  await pin.getByRole("button", { name: "Done" }).click();
  await save.click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const seen = await plug<{ place: { address: string; photo: string; hours: Record<string, unknown> } }>(`/v1/place-page/${stand.id}`), text = JSON.stringify(seen);
  expect(text).toContain("Beside the clock tower");
  expect(text).toContain("plug/stands/");
  expect(text).toContain("05:00");
  const saved = sql(`select attributes ->> 'photo_key' is not null and attributes -> 'opening' -> 'sun' = 'null'::jsonb and lat <> ${a.lat + 0.001} from places.place where id = '${stand.id}'`);
  expect(saved).toBe("t");
  const image = page.locator(".pr-photo > img");
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.goto(`${new URL(page.url()).origin.replace(/518\d|519\d|520\d/, (p) => String(Number(p) + 3))}/#/places/${stand.id}`);
  await page.getByRole("tab", { name: "About" }).click({ timeout: 20_000 });
  await expect.poll(() => page.locator(".rp-hero img[alt]:not([alt=''])").first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
});

test("17. A stand that isn't on the map yet is put there from its page", async ({ page, road }) => {
  const a = road.town(), s = road.stand(a, undefined, false);
  await go(page, `&view=stand&stand=${s.id}`);
  await expect(page.locator(".pr-head")).toContainText("Not on the map");
  await main(page, "Save and put on the map").click();
  await expect(page.locator(".pr-head .pm-chip")).toHaveText("On the map");
  expect(sql(`select count(*) from places.public_place where id = '${s.id}'`)).toBe("1");
});

import { existsSync, statSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { TESTCOPY_SLOT } from "./testcopySlot";
import loadPlaces from "./dominionPlacesFixture";
import { contrast, healthy, isPhone, setDark, sql, wide } from "./placesChecks";

/** Dominion → Places and Maps → Review and Coverage. Run: see playwright.places.config.ts */
const QUEUE = "**/admin/places";
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAN/s6wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
const TOP = ".pm-popwrap:last-of-type .pm-pop";
const waiting = () => sql("select places.places_overview()->'review'->>'to_review'");
const proposal = (place: string) => sql(`select id from places.place_change_proposal where place_id='${place}' and status='pending' limit 1`);
const list = (page: Page) => page.getByRole("region", { name: "Waiting list" });
const row = (page: Page, name: string) => list(page).getByRole("listitem").filter({ hasText: name });
/** The open item: the card beside the list on a wide screen, a sheet on smaller ones. */
const card = (page: Page) => (wide(page) ? page.getByRole("region", { name: "Open item" }) : page.getByRole("dialog").first());
const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float")).toContainText(text);
const status = (id: string) => sql(`select status from places.place where id='${id}'`);

async function open(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.route(/tile|basemaps|cartocdn/, (route) => (route.request().resourceType() === "image" ? route.fulfill({ contentType: "image/gif", body: PIXEL }) : route.fallback()));
  await page.goto(`/?page=places-review${query}`);
  await expect(page.locator(".pm-reviewrows li, .pm-review .pm-empty, .pm-coverrow").first()).toBeVisible({ timeout: 30_000 });
}
async function openItem(page: Page, place: string, dark = false) {
  await open(page, `&item=${proposal(place)}`, dark);
  await expect(card(page)).toBeVisible();
}
async function join(page: Page) {
  if (isPhone(page)) await card(page).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Join to another place" }).click();
}

for (const dark of [false, true]) {
  test(`1. Queue ${dark ? "dark" : "light"}: real numbers, found places in it, readable, nothing cut off`, async ({ page }) => {
    await open(page, "", dark);
    const cards = page.getByRole("group", { name: "Show" });
    await expect(cards.getByRole("button", { name: /All$/ })).toContainText(waiting());
    await expect(cards.getByRole("button", { name: /Found by apps$/ })).toContainText("1");
    await expect(cards.getByRole("button", { name: /Facility changes$/ })).toContainText("2");
    await expect(list(page).getByRole("listitem")).toHaveCount(Number(waiting()));
    await expect(row(page, "Sunrise Jerk Stop")).toContainText("Looks right");
    await expect(row(page, "Cedar Fresh Supermarket")).toContainText("Maybe a copy");
    await expect(row(page, "Palm Cove Beach")).toContainText("Check closely");
    await expect(row(page, "Linstead North Gas")).toContainText("Found by apps");
    expect(await page.locator(".pm .pm-tile-none").count()).toBe(0);
    await healthy(page);
    await contrast(page);
  });
  test(`2. New place ${dark ? "dark" : "light"}: what was sent, on the map, readable`, async ({ page }) => {
    await openItem(page, "tcp-sunrise", dark);
    const box = card(page);
    await expect(box).toContainText("Looks right: 4 people, best ±6 m");
    await expect(box).toContainText("1 of 6");
    await expect(box).toContainText("10 AM – 9 PM");
    await expect(box).toContainText("876-555-0119");
    await expect(box.getByRole("textbox", { name: "Name" })).toHaveValue("Sunrise Jerk Stop");
    await expect(box.getByRole("combobox", { name: "Type" })).toHaveValue("fast_food");
    await expect(box.getByRole("link", { name: "Street View" })).toHaveAttribute("href", /18\.408,-77\.105/);
    await healthy(page, wide(page) ? ".pm" : ".pm-pop");
    await contrast(page);
  });
  test(`3. Facility changes ${dark ? "dark" : "light"}: now and after, add and remove`, async ({ page }) => {
    await openItem(page, "tcp-harbour", dark);
    await expect(card(page).getByRole("region", { name: "After" }).locator('[data-state="add"]')).toBeVisible();
    await expect(card(page)).toContainText("2 people said this");
    await healthy(page, wide(page) ? ".pm" : ".pm-pop");
    await contrast(page);
    await openItem(page, "tcp-cedar", dark);
    await expect(card(page).getByRole("region", { name: "After" }).locator('[data-state="gone"]')).toBeVisible();
    await expect(card(page).getByRole("button", { name: /^Remove / })).toBeVisible();
    await contrast(page);
  });
  test(`4. Coverage ${dark ? "dark" : "light"}: real numbers, map, open a parish`, async ({ page }) => {
    await open(page, "&view=coverage", dark);
    const totals = page.getByRole("group", { name: "Totals" });
    const n = (where: string) => Number(sql(`select count(*) from places.place_list_row where parish_name is not null and ${where}`)).toLocaleString("en-US");
    await expect(totals).toContainText(`${n("status='verified'")}Verified`);
    await expect(totals).toContainText(`${n("status='pending'")}Waiting`);
    await expect(totals).toContainText(/\d+ of 14Parishes covered/);
    await expect(page.locator(".pm-coverrow")).toHaveCount(14);
    await expect(page.locator(".pm-island path")).toHaveCount(14, { timeout: 20_000 });
    await page.getByRole("button", { name: /^Saint Andrew:/ }).click();
    await expect(page.locator(".pm-coveropen")).toBeVisible();
    expect(param(page, "parish")).toBe("Saint Andrew");
    await healthy(page);
    await contrast(page);
  });
}

test("5. Number cards, search and Clear; the choice stays after a refresh", async ({ page }) => {
  await open(page);
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /Facility changes$/ }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await expect(list(page).getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /All$/ }).click();
  if (isPhone(page)) await page.getByRole("button", { name: "Search review" }).click();
  const box = page.getByRole("textbox", { name: "Search review" });
  await box.fill("555-0119");
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await box.fill("zzz");
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(6);
});

test("6. Filters: live count, apply, on badge, order, clear", async ({ page }) => {
  await open(page);
  const filters = async () => { if (isPhone(page)) await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("button", { name: /^Filters/ }).first().click(); };
  await filters();
  const panel = pop(page, "Filters");
  await panel.getByRole("group", { name: "sure" }).getByRole("button", { name: "Maybe a copy" }).click();
  await expect(panel.getByRole("button", { name: "Show 1" })).toBeVisible();
  await healthy(page, TOP);
  await contrast(page);
  await panel.getByRole("button", { name: "Show 1" }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  expect(param(page, "sure")).toBe("copy");
  await filters();
  await panel.getByRole("button", { name: "Clear" }).click();
  await panel.getByRole("group", { name: "sort" }).getByRole("button", { name: "Oldest first" }).click();
  await panel.getByRole("button", { name: "Show 6" }).click();
  await expect(list(page).getByRole("listitem").first()).toContainText("Sunrise Jerk Stop");
});

test("7. Skip to the next one; Back returns to the list", async ({ page }) => {
  await open(page);
  await row(page, "Sunrise Jerk Stop").getByRole("button").click();
  await expect(card(page)).toContainText("1 of 6");
  if (isPhone(page)) await card(page).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(card(page)).toContainText("2 of 6");
  if (wide(page)) {
    await page.keyboard.press("n");
    await expect(card(page)).toContainText("3 of 6");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.locator(".pm-keys")).toContainText("Approve");
  }
  await page.goBack();
  await expect.poll(() => param(page, "item")).toBeNull();
  if (!wide(page)) await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("8. Loading, couldn't load and Try again, nothing waiting", async ({ page }) => {
  let mode = "wait", release = () => {};
  await page.route(QUEUE, async (route) => {
    if (mode === "wait") await new Promise<void>((done) => { release = done; });
    return mode === "ok" ? route.fulfill({ json: { items: [] } }) : route.fulfill({ status: 500, json: { error: "x" } });
  });
  await page.goto("/?page=places-review");
  await expect(page.locator(".pm-review").getByRole("status", { name: "Loading" })).toBeVisible({ timeout: 30_000 });
  mode = "bad";
  release();
  await expect(page.getByRole("heading", { name: "Couldn't load Review" })).toBeVisible({ timeout: 40_000 });
  await healthy(page);
  mode = "ok";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "All caught up" })).toBeVisible();
  await healthy(page);
  await page.getByRole("button", { name: "Open Places" }).click();
  await expect.poll(() => param(page, "page")).toBe("places-register");
});

test("9. Losing the connection keeps the list; an already decided link says so", async ({ page }) => {
  await open(page, "&item=00000000-0000-0000-0000-000000000000");
  await told(page, "already decided");
  await page.route(QUEUE, (route) => route.abort());
  if (isPhone(page)) await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await told(page, "Couldn't refresh");
  await expect(list(page).getByRole("listitem")).toHaveCount(6);
});

test("10. Coverage: from Review and back, a type opens Places, couldn't load", async ({ page }) => {
  await open(page);
  if (isPhone(page)) await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Coverage" }).click();
  await expect(page.locator(".pm-coverrow")).toHaveCount(14);
  await page.getByRole("button", { name: "Review", exact: true }).last().click();
  await expect(list(page)).toBeVisible();
  await page.goBack();
  await expect(page.locator(".pm-coverrow")).toHaveCount(14);
  await page.getByRole("button", { name: /^Saint Andrew:/ }).click();
  await page.locator(".pm-coveropen").getByRole("button", { name: "Open places" }).click();
  await expect.poll(() => [param(page, "page"), param(page, "parish")]).toEqual(["places-register", "Saint Andrew"]);
  await expect(page.getByRole("region", { name: "Places list" })).toContainText("Saint Andrew");
  await page.route("**/admin/register/coverage", (route) => route.fulfill({ status: 500, json: { error: "x" } }));
  await page.goto("/?page=places-review&view=coverage");
  await expect(page.getByRole("heading", { name: "Couldn't load coverage" })).toBeVisible({ timeout: 40_000 });
});

test("11. View only: no decisions, no picking, can still read @writes", async ({ browser, baseURL, viewport }) => {
  const state = `test-results/.dominion-testcopy-analyst-${TESTCOPY_SLOT}.json`;
  if (!existsSync(state) || Date.now() - statSync(state).mtimeMs > 30 * 60_000) await signInAs("dominionAnalyst", String(baseURL), state);
  const context = await browser.newContext({ storageState: state, baseURL, viewport });
  try {
    const page = await context.newPage();
    // The server refuses the analyst role everywhere today (known, older), so the list is supplied here to see the screen.
    await page.route(QUEUE, (route) => route.fulfill({ json: { items: [{ id: "x", place_id: "p", kind: "new", suggestion: "Strong match", distinct_users: 4, best_accuracy_m: 6, created_at: new Date().toISOString(), payload: { name: "Sunrise Jerk Stop", lat: 18.4, lng: -77.1 }, place: { id: "p", name: "Sunrise Jerk Stop", place_type: "fast_food", status: "pending", lat: 18.4, lng: -77.1 }, spots: [], facilities: [] }] } }));
    await open(page);
    await expect(page.locator(".pm-review")).toContainText("View only");
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start reviewing" })).toHaveCount(0);
    await row(page, "Sunrise").getByRole("button").click();
    for (const name of ["Approve", "Reject", "Join to another place"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
    await expect(card(page).getByRole("textbox")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("12. Approve with a better name: verified, slides away, the next opens, Home agrees @writes", async ({ page }) => {
  loadPlaces();
  await openItem(page, "tcp-sunrise");
  await card(page).getByRole("textbox", { name: "Name" }).fill("Sunrise Jerk Centre");
  await card(page).getByRole("button", { name: "Approve" }).click();
  // Anything still missing is fixed in the pop-up.
  await told(page, "Sunrise Jerk Centre is verified");
  await expect(list(page).getByRole("listitem")).toHaveCount(5);
  await expect(card(page)).toContainText("of 5");
  expect(sql("select name||'|'||status||'|'||pin_state from places.place where id='tcp-sunrise'")).toBe("Sunrise Jerk Centre|verified|confirmed");
  await page.goto("/?page=places-home");
  await expect(page.locator(".pm")).toContainText("5", { timeout: 30_000 });
  expect(waiting()).toBe("5");
});

test("13. Not ready: a copy stops it, nothing is saved, say it is different, then it verifies @writes", async ({ page }) => {
  loadPlaces();
  await openItem(page, "tcp-cedar2");
  await card(page).getByRole("textbox", { name: "Name" }).fill("Cedar Fresh Annex");
  await card(page).getByRole("button", { name: "Approve" }).click();
  const box = pop(page, "Not ready to verify");
  await expect(box).toContainText("Looks like a copy");
  await healthy(page, TOP);
  await contrast(page);
  expect(sql("select name||'|'||status||'|'||pin_state from places.place where id='tcp-cedar2'")).toBe("Cedar Fresh Supermarket|pending|unchecked");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await card(page).getByRole("button", { name: "Approve" }).click();
  await box.getByRole("button", { name: "Compare" }).click();
  const which = pop(page, "Which place is it?");
  await which.getByRole("radio", { name: /Cedar Fresh Half Way Tree/ }).click();
  await healthy(page, TOP);
  await which.getByRole("button", { name: "Not the same place" }).click();
  await told(page, "Kept as two places");
  await card(page).getByRole("button", { name: "Approve" }).click();
  await told(page, "is verified");
  expect(sql("select name||'|'||status from places.place where id='tcp-cedar2'")).toBe("Cedar Fresh Annex|verified");
  expect(proposal("tcp-cedar2")).toBe("");
  sql("delete from places.place_not_duplicate where 'tcp-cedar2' in (place_a, place_b)");
});

test("14. Reject: Keep changes nothing, a failed save says so, then it is gone @writes", async ({ page }) => {
  loadPlaces();
  await openItem(page, "tcp-palm");
  await card(page).getByRole("button", { name: "Reject" }).click();
  const ask = pop(page, "Reject Palm Cove Beach?");
  await healthy(page, TOP);
  await ask.getByRole("button", { name: "Keep" }).click();
  await expect(ask).toHaveCount(0);
  await page.route("**/admin/places/*", (route) => route.fulfill({ status: 500, json: { error: "Could not save that decision" } }), { times: 1 });
  await card(page).getByRole("button", { name: "Reject" }).click();
  await ask.getByRole("button", { name: "Reject" }).click();
  await expect(ask.getByRole("alert")).toContainText("Could not save");
  expect(status("tcp-palm")).toBe("pending");
  await ask.getByRole("button", { name: "Reject" }).click();
  await told(page, "Rejected");
  await expect(row(page, "Palm Cove Beach")).toHaveCount(0);
  expect(status("tcp-palm")).toBe("rejected");
});

test("15. Join: nearby first, or search by name; the copy closes @writes", async ({ page }) => {
  loadPlaces();
  await openItem(page, "tcp-cedar2");
  await join(page);
  const box = pop(page, "Which place is it?");
  await expect(box.getByRole("radio").first()).toContainText("Cedar Fresh Half Way Tree");
  await expect(box.getByRole("button", { name: /^Join to/ })).toBeDisabled();
  await healthy(page, TOP);
  await contrast(page);
  await box.getByRole("textbox", { name: "Search places" }).fill("zzzz");
  await expect(box).toContainText("No places match");
  await box.getByRole("textbox", { name: "Search places" }).fill("bayview");
  await expect(box.getByRole("radio")).toHaveCount(1);
  await box.getByRole("textbox", { name: "Search places" }).fill("");
  await box.getByRole("radio", { name: /Cedar Fresh Half Way Tree/ }).click();
  await box.getByRole("button", { name: /^Join to/ }).click();
  await told(page, "Joined to Cedar Fresh Half Way Tree");
  expect(status("tcp-cedar2")).toBe("duplicate");
  await expect(row(page, "Cedar Fresh Supermarket")).toHaveCount(0);
});

test("16. Facility changes: add and remove are saved on the place @writes", async ({ page }) => {
  loadPlaces();
  const has = (place: string, slug: string) => sql(`select count(*) from places.place_facility where place_id='${place}' and facility_type='${slug}'`);
  await openItem(page, "tcp-harbour");
  await card(page).getByRole("button", { name: /^Add / }).click();
  await told(page, "done");
  expect(has("tcp-harbour", "restroom")).toBe("1");
  await openItem(page, "tcp-cedar");
  await card(page).getByRole("button", { name: /^Remove / }).click();
  await told(page, "done");
  expect(has("tcp-cedar", "parking")).toBe("0");
  expect(status("tcp-cedar")).toBe("verified");
});

test("17. A place the apps found can be decided here @writes", async ({ page }) => {
  loadPlaces();
  await open(page, "&item=place:tcp-linstead");
  await expect(card(page)).toContainText("Found by the apps");
  await card(page).getByRole("button", { name: "Reject" }).click();
  await pop(page, "Reject Linstead North Gas?").getByRole("button", { name: "Reject" }).click();
  await told(page, "Rejected");
  expect(status("tcp-linstead")).toBe("rejected");
});

test("18. Pick several: cancel, approve some, the ones not ready are listed @writes", async ({ page }) => {
  loadPlaces();
  await open(page);
  const names = ["Sunrise Jerk Stop", "Cedar Fresh Supermarket"];
  if (isPhone(page)) {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: "Select" }).click();
    for (const name of names) await page.getByRole("checkbox", { name: new RegExp(name) }).click();
  } else for (const name of names) await page.getByRole("checkbox", { name: `Pick ${name}` }).click();
  await healthy(page);
  const bar = page.getByRole("group", { name: "Decide picked" });
  await bar.getByRole("button", { name: "Approve" }).click();
  const ask = pop(page, "Approve 2 items?");
  await healthy(page, TOP);
  await ask.getByRole("button", { name: "Cancel" }).click();
  await bar.getByRole("button", { name: "Approve" }).click();
  await ask.getByRole("button", { name: "Approve" }).click();
  await expect(pop(page, "1 done, 1 not ready")).toContainText("Cedar Fresh Supermarket");
  await healthy(page, TOP);
  expect([status("tcp-sunrise"), status("tcp-cedar2")]).toEqual(["verified", "pending"]);
  loadPlaces();
});

test("19. Keyboard: A approves, R asks, M joins, typing a name never decides @writes", async ({ page }) => {
  test.skip(!wide(page), "Keyboard is for the desktop");
  loadPlaces();
  await openItem(page, "tcp-sunrise");
  await card(page).getByRole("textbox", { name: "Name" }).pressSequentially("arm");
  expect(status("tcp-sunrise")).toBe("pending");
  await page.getByRole("heading", { name: "Review", exact: true }).click();
  await page.keyboard.press("r");
  await expect(page.getByRole("dialog")).toContainText("Reject Sunrise");
  await page.keyboard.press("a");
  expect(status("tcp-sunrise")).toBe("pending");
  await page.keyboard.press("Escape");
  await page.keyboard.press("m");
  await expect(pop(page, "Which place is it?")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("a");
  await told(page, "is verified");
  expect(status("tcp-sunrise")).toBe("verified");
  loadPlaces();
});

/** The first answer to Approve is "not ready: name missing"; after that the real server answers. */
const nameMissingOnce = (page: Page, wait = 0) => page.route("**/admin/places/*", async (route) => {
  await new Promise((done) => setTimeout(done, wait));
  await route.fulfill({ status: 400, json: { error: "Not ready", missing: ["Name"] } });
}, { times: 1 });

test("20. A name put right in Edit stays when the item is then approved @writes", async ({ page }) => {
  loadPlaces();
  await openItem(page, "tcp-sunrise");
  await nameMissingOnce(page);
  await card(page).getByRole("button", { name: "Approve" }).click();
  await pop(page, "Not ready to verify").getByRole("button", { name: "Edit" }).click();
  const form = pop(page, "Edit place");
  await form.getByLabel("Name *").fill("Sunrise Jerk Garden");
  await form.getByRole("textbox", { name: /Reason/ }).fill("Name on the sign");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await told(page, "Saved");
  await expect(card(page).getByRole("textbox", { name: "Name" })).toHaveValue("Sunrise Jerk Garden");
  await card(page).getByRole("button", { name: "Approve" }).click();
  await told(page, "Sunrise Jerk Garden is verified");
  expect(sql("select name||'|'||status from places.place where id='tcp-sunrise'")).toBe("Sunrise Jerk Garden|verified");
  loadPlaces();
});

test("21. While Approve is saving, no other item opens; Not ready is about the same place @writes", async ({ page }) => {
  test.skip(!wide(page), "Only a wide screen shows the list and the item together");
  loadPlaces();
  await openItem(page, "tcp-sunrise");
  const here = param(page, "item");
  await nameMissingOnce(page, 1500);
  await page.keyboard.press("a");
  await page.keyboard.press("n");
  await row(page, "Palm Cove Beach").getByRole("button").click();
  expect(param(page, "item")).toBe(here);
  await expect(pop(page, "Not ready to verify")).toContainText("Sunrise Jerk Stop");
  expect(param(page, "item")).toBe(here);
});

test("22. A quick second A never decides the same item again @writes", async ({ page }) => {
  test.skip(!wide(page), "Keyboard is for the desktop");
  loadPlaces();
  await openItem(page, "tcp-sunrise");
  const id = param(page, "item");
  let sent = 0;
  await page.route("**/admin/places/*", (route) => { if (route.request().url().includes(id!)) sent += 1; return route.fallback(); });
  const answered = page.waitForResponse((answer) => answer.url().includes(`/admin/places/${id}`) && answer.request().method() === "POST");
  await page.keyboard.press("a");
  await page.keyboard.press("a");
  await answered;
  await page.keyboard.press("a");
  await told(page, "is verified");
  await expect(card(page).getByRole("alert")).toHaveCount(0);
  expect(sent).toBe(1);
  loadPlaces();
});

test("23. The last item: the result is shown, never 'already decided' @writes", async ({ page }) => {
  loadPlaces();
  const id = proposal("tcp-sunrise");
  await page.route(QUEUE, async (route) => {
    const answer = await route.fetch();
    const body = await answer.json() as { items: { id: string }[] };
    await route.fulfill({ response: answer, json: { items: body.items.filter((item) => item.id === id) } });
  });
  await open(page);
  await row(page, "Sunrise Jerk Stop").getByRole("button").click();
  await card(page).getByRole("button", { name: "Approve" }).click();
  await told(page, "Sunrise Jerk Stop is verified");
  await expect(page.getByRole("heading", { name: "All caught up" })).toBeVisible();
  await page.waitForTimeout(700);
  await told(page, "Sunrise Jerk Stop is verified");
  expect(param(page, "item")).toBeNull();
  loadPlaces();
});

test("24. A type the brand doesn't fit takes the brand off @writes", async ({ page }) => {
  loadPlaces();
  sql("update places.place set place_type='gas_station', brand_id=(select id from places.brand where slug='texaco') where id='tcp-sunrise'");
  await openItem(page, "tcp-sunrise");
  await expect(card(page).getByRole("combobox", { name: /^Brand/ })).not.toHaveValue("");
  await card(page).getByRole("combobox", { name: "Type" }).selectOption("restaurant");
  await card(page).getByRole("button", { name: "Approve" }).click();
  await told(page, "is verified");
  expect(sql("select place_type || '/' || coalesce(brand_id::text, 'none') from places.place where id='tcp-sunrise'")).toBe("restaurant/none");
  loadPlaces();
});

test("25. A brand put right in Edit stays when the item is then approved @writes", async ({ page }) => {
  loadPlaces();
  sql("update places.place set place_type='gas_station', brand_id=(select id from places.brand where slug='texaco') where id='tcp-sunrise'");
  await openItem(page, "tcp-sunrise");
  await nameMissingOnce(page);
  await card(page).getByRole("button", { name: "Approve" }).click();
  await pop(page, "Not ready to verify").getByRole("button", { name: "Edit" }).click();
  const edit = pop(page, "Edit place");
  await edit.getByLabel(/^Brand/).selectOption({ label: "Rubis" });
  await edit.getByRole("textbox", { name: /Reason/ }).fill("Wrong brand");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await told(page, "Saved");
  await card(page).getByRole("button", { name: "Approve" }).click();
  await told(page, "is verified");
  expect(sql("select b.slug from places.place p join places.brand b on b.id=p.brand_id where p.id='tcp-sunrise'")).toBe("rubis");
  loadPlaces();
});

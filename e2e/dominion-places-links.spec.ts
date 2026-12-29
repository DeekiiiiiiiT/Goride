import { existsSync, statSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";
import { TESTCOPY_SLOT } from "./testcopySlot";

/** A place at another place, ATMs with their bank, and lists to visit (docs/plans/places-architecture.md §10). Run: see playwright.places.config.ts */
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAN/s6wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
const AT = { lat: 18.31, lng: -77.51 };
const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const told = (page: Page, text: string | RegExp) => expect(page.locator(".pm-float").first()).toContainText(text);
/** On a phone it is behind the three dots. */
const asChecked = async (form: Locator) => { if (isPhone(form.page())) await form.getByRole("button", { name: "More ways to save" }).click(); await form.getByRole("button", { name: "Save as checked" }).click(); };
const forLater = async (form: Locator) => { if (isPhone(form.page())) await form.getByRole("button", { name: "More ways to save" }).click(); await form.getByRole("button", { name: "Save for later" }).click(); };
const link = (child: string) => sql(`select coalesce(string_agg(h.name, ','), '') from places.place_link l join places.place c on c.id = l.child_id join places.place h on h.id = l.host_id where c.name = '${child}' and l.state = 'confirmed'`);
const wipe = () => sql(`delete from places.place where name like 'TCL %' or (lat between 18.29 and 18.34 and lng between -77.54 and -77.48); delete from places.lead where source_id in (select id from places.source where name like 'TCL %'); delete from places.source where name like 'TCL %'; delete from places.brand where slug like 'tcl%'; delete from places.place_type where slug like 'tcl%'`);
function put(id: string, type: string, name: string, north = 0, more: { brand?: string; status?: string } = {}) {
  sql(`insert into places.place (id, place_type, name, lat, lng, status, pin_state, brand_id) values ('tcl-${id}', '${type}', '${name}', ${AT.lat + north / 111_000}, ${AT.lng}, '${more.status || "verified"}', 'confirmed', ${more.brand ? `(select id from places.brand where slug = '${more.brand}')` : "null"})`);
}
async function ready(page: Page, query = "", dark = false) {
  await setDark(page, dark);
  await page.route(/tile|basemaps|cartocdn/, (route) => (route.request().resourceType() === "image" ? route.fulfill({ contentType: "image/gif", body: PIXEL }) : route.fallback()));
  await page.route(/^https:\/\/photon\.komoot\.io\//, (route) => route.fulfill({ json: { features: [] } }));
  await page.goto(`/?page=places-register${query}`);
}
async function openPlace(page: Page, id: string, dark = false) { await ready(page, `&place=tcl-${id}`, dark); await expect(page.getByRole("tablist", { name: "Place" })).toBeVisible({ timeout: 20_000 }); }
/** The Add form, with the kind, the bank and the pin filled in. */
async function add(page: Page, kind: string, bank = "") {
  await ready(page);
  await page.getByRole("button", { name: "Add a place" }).click();
  const form = pop(page, "Add a place"), phone = isPhone(page);
  const kinds = form.getByRole("group", { name: "Type" });
  if (!(await kinds.getByRole("button", { name: kind, exact: true }).count())) await kinds.getByRole("button", { name: "More types" }).click();
  await kinds.getByRole("button", { name: kind, exact: true }).click();
  if (bank) await form.getByLabel(/^Bank/).selectOption({ label: bank });
  if (phone) await form.getByRole("button", { name: "Next" }).click();
  await form.getByRole("combobox", { name: "Search a place" }).fill(`${AT.lat}, ${AT.lng}`);
  await form.getByRole("button", { name: "Find" }).click();
  return { form, phone, on: async () => { if (phone) await form.getByRole("button", { name: "Pin is here" }).click(); } };
}

test.beforeEach(() => { wipe(); sql("insert into places.brand (slug, name, place_types) values ('tclone', 'TCL Bank One', '{atm}'), ('tcltwo', 'TCL Bank Two', '{atm}')"); });
test.afterAll(() => { wipe(); });

for (const dark of [false, true]) test(`1. Station, then ATM: it's at the station by itself${dark ? " (dark)" : ""} @writes`, async ({ page }) => {
  put("station", "gas_station", "TCL Texaco");
  const { form, on } = await add(page, "ATM", "TCL Bank One");
  await expect(form.getByRole("region", { name: "Where it is" })).toContainText("TCL Texaco");
  await setDark(page, dark);
  await healthy(page, ".pm-pop"); await contrast(page);
  await on();
  await expect(form.getByLabel("Name *")).toHaveValue("TCL Bank One ATM");
  await asChecked(form);
  await told(page, "Saved as checked");
  await expect(pop(page, "TCL Bank One ATM").getByRole("region", { name: "Where it is and what is here" })).toContainText("TCL Texaco");
  expect(link("TCL Bank One ATM")).toBe("TCL Texaco");
});

test("2. ATM, then station: Already here, and the ATM is the same one @writes", async ({ page }) => {
  put("atm", "atm", "TCL Bank One ATM", 5, { brand: "tclone" });
  const { form, on } = await add(page, "Supermarket");
  await expect(form.getByRole("checkbox", { name: /TCL Bank One ATM/ })).toBeChecked();
  await healthy(page, ".pm-pop"); await on();
  await form.getByLabel("Name *").fill("TCL Market");
  await forLater(form);
  await expect(pop(page, "TCL Market")).toBeVisible();
  expect(link("TCL Bank One ATM")).toBe("TCL Market");
  expect(sql("select count(*) from places.place where place_type = 'atm' and name like 'TCL %'")).toBe("1");
});

test("3. A market with two banks' ATMs added in one go @writes", async ({ page }) => {
  const { form, on } = await add(page, "Supermarket"); await on();
  await form.getByLabel("Name *").fill("TCL Market");
  for (const [word, bank, nth] of [["Something else here?", "TCL Bank One", 0], ["Add another", "TCL Bank Two", 1]] as const) {
    await form.getByLabel(word).selectOption({ label: "ATM" });
    await form.getByRole("group", { name: "ATM" }).nth(nth).getByLabel(/^Bank/).selectOption({ label: bank });
  }
  await healthy(page, ".pm-pop");
  await asChecked(form);
  await told(page, "Saved as checked");
  const here = pop(page, "TCL Market").getByRole("region", { name: "Where it is and what is here" });
  await expect(here).toContainText("TCL Bank One ATM"); await expect(here).toContainText("TCL Bank Two ATM"); await healthy(page, ".pm-pop");
  expect(sql("select string_agg(status, ',') from places.place where place_type = 'atm' and name like 'TCL %'")).toBe("verified,verified");
});

test("4. Two places fit: nothing is picked and Save waits @writes", async ({ page }) => {
  put("one", "gas_station", "TCL Station", 10); put("two", "supermarket", "TCL Market", -10);
  const { form, phone } = await add(page, "ATM", "TCL Bank One");
  const next = form.getByRole("button", { name: phone ? "Pin is here" : "Save as checked" });
  await expect(form.getByRole("group", { name: "Is it at one of these?" })).toBeVisible(); await expect(next).toBeDisabled(); await healthy(page, ".pm-pop");
  await form.getByRole("button", { name: /TCL Market/ }).click(); await expect(next).toBeEnabled();
  await form.getByRole("button", { name: "Change" }).click(); await form.getByRole("button", { name: "On its own" }).click(); await expect(next).toBeEnabled();
});

test("5. Same bank, same spot: shown, and It's another one saves it @writes", async ({ page }) => {
  put("atm", "atm", "TCL Bank One ATM", 5, { brand: "tclone" });
  const { form, phone, on } = await add(page, "ATM", "TCL Bank One");
  await expect(form).toContainText("TCL Bank One ATM is already here");
  await expect(form.getByRole("button", { name: phone ? "Pin is here" : "Save as checked" })).toBeDisabled(); await healthy(page, ".pm-pop");
  await form.getByRole("button", { name: "It's another one" }).click(); await on();
  await asChecked(form); await told(page, "Saved as checked");
  expect(sql("select count(*) from places.place where name = 'TCL Bank One ATM' and status = 'verified'")).toBe("2");
});

test("6. Another bank at the same spot is not a copy @writes", async ({ page }) => {
  put("atm", "atm", "TCL Bank One ATM", 2, { brand: "tclone" });
  const { form, phone } = await add(page, "ATM", "TCL Bank Two");
  await expect(form.getByRole("button", { name: phone ? "Pin is here" : "Save as checked" })).toBeEnabled(); await expect(form).not.toContainText("already here");
});

test("7. No bank: can't be verified, and the button to fix it says Bank @writes", async ({ page }) => {
  put("atm", "atm", "TCL Cash", 0, { status: "pending" });
  await openPlace(page, "atm");
  await pop(page, "TCL Cash").getByRole("button", { name: "Show on Roam Plug" }).click();
  const box = pop(page, "Not ready to verify"); await expect(box).toContainText("Bank missing"); await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await box.getByRole("button", { name: "Pick bank" }).click();
  const pick = page.getByRole("dialog").last(); await pick.getByRole("button", { name: /TCL Bank Two/ }).click(); await pick.getByRole("button", { name: /^Save/ }).click();
  await pop(page, "Ready to verify").getByRole("button", { name: "Verify" }).click(); await told(page, "Verified");
});

test("8. On the place page: Yes, take it off with a reason, put it back @writes", async ({ page }) => {
  put("station", "gas_station", "TCL Texaco"); put("atm", "atm", "TCL Bank One ATM", 5, { brand: "tclone" });
  await openPlace(page, "atm");
  const sheet = pop(page, "TCL Bank One ATM"), card = sheet.getByRole("region", { name: "Where it is and what is here" });
  await expect(card).toContainText("At TCL Texaco?"); await healthy(page, ".pm-pop"); await contrast(page);
  await card.getByRole("button", { name: "Yes" }).click(); await told(page, "At TCL Texaco"); expect(link("TCL Bank One ATM")).toBe("TCL Texaco");
  await card.getByRole("button", { name: "Change" }).click();
  const where = pop(page, "Where is it?"); await healthy(page, ".pm-popwrap:last-of-type .pm-pop");
  await where.getByRole("button", { name: /Not at TCL Texaco/ }).click(); await expect(where.getByRole("button", { name: "Save" })).toBeDisabled();
  await where.getByLabel(/Reason/).fill("Moved out"); await where.getByRole("button", { name: "Save" }).click(); await told(page, "On its own now"); expect(link("TCL Bank One ATM")).toBe(""); await expect(card).not.toContainText("At TCL Texaco?");
  await card.getByRole("button", { name: "It's at another place" }).click(); await where.getByLabel("Search places").fill("TCL Tex"); await where.getByRole("button", { name: /TCL Texaco/ }).click(); await where.getByRole("button", { name: "Save" }).click();
  await told(page, "At TCL Texaco"); expect(link("TCL Bank One ATM")).toBe("TCL Texaco");
});

test("9. A pharmacy in a supermarket in a mall: two links @writes", async ({ page }) => {
  sql("insert into places.place_type (slug, category_code, label, default_geofence_m) select 'tcl_mall', category_code, 'TCL Shopping mall', 250 from places.place_type where slug = 'supermarket'"); put("mall", "tcl_mall", "TCL Mall"); put("market", "supermarket", "TCL Market", 5); put("pharmacy", "pharmacy", "TCL Pharmacy", 8);
  await openPlace(page, "mall"); const card = page.getByRole("region", { name: "Where it is and what is here" });
  await card.getByRole("listitem").filter({ hasText: "TCL Market" }).getByRole("button", { name: "Yes" }).click(); await told(page, "TCL Market is here");
  await openPlace(page, "market"); await expect(card).toContainText("TCL Mall");
  await card.getByRole("listitem").filter({ hasText: "TCL Pharmacy" }).getByRole("button", { name: "Yes" }).click(); await told(page, "TCL Pharmacy is here");
  expect([link("TCL Market"), link("TCL Pharmacy")]).toEqual(["TCL Mall", "TCL Market"]);
});

test("10. The ATM's pin is moved away: Review asks, Not there ends it @writes", async ({ page }) => {
  put("station", "gas_station", "TCL Texaco"); put("atm", "atm", "TCL Bank One ATM", 5, { brand: "tclone" });
  await openPlace(page, "atm"); await page.getByRole("region", { name: "Where it is and what is here" }).getByRole("button", { name: "Yes" }).click(); await told(page, "At TCL Texaco");
  sql("update places.place set lat = 18.33 where id = 'tcl-atm'"); expect(link("TCL Bank One ATM")).toBe("TCL Texaco");
  await page.goto("/?page=places-review"); await page.getByRole("button", { name: /Pins moved/ }).click(); await page.getByRole("button", { name: /TCL Bank One ATM/ }).first().click();
  await healthy(page); await page.getByRole("button", { name: "Not there" }).click(); await page.getByRole("dialog").last().getByRole("button", { name: "Not there" }).click(); await expect.poll(() => link("TCL Bank One ATM")).toBe("");
});

test("11. A failed save says so, keeps the form, and trying again adds one @writes", async ({ page }) => {
  const { form, on } = await add(page, "ATM", "TCL Bank One"); await on(); let lost = true;
  await page.route("**/admin/register", async (route) => { if (route.request().method() !== "POST" || !lost) return route.fallback(); lost = false; await route.fetch(); await route.abort(); });
  await forLater(form); await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Name *").fill("TCL Lobby ATM");
  await forLater(form); await expect(pop(page, "TCL Lobby ATM")).toBeVisible();
  expect(sql("select string_agg(name, ',') from places.place where name like 'TCL %'")).toBe("TCL Lobby ATM");
});

test("12. View only staff see the link and no buttons @writes", async ({ browser, baseURL, viewport }) => {
  put("station", "gas_station", "TCL Texaco"); put("atm", "atm", "TCL Bank One ATM", 5, { brand: "tclone" }); sql("insert into places.place_link (child_id, host_id, state) values ('tcl-atm', 'tcl-station', 'confirmed')");
  const state = `test-results/.dominion-testcopy-analyst-${TESTCOPY_SLOT}.json`;
  if (!existsSync(state) || Date.now() - statSync(state).mtimeMs > 30 * 60_000) await signInAs("dominionAnalyst", String(baseURL), state);
  const role = (name: string) => sql(`update platform.user_roles set role_id = (select id from platform.roles where name = '${name}') where scope_type = 'global' and user_id = (select id from auth.users where email = 'testdominion-analyst@local.test')`);
  role("platform_support"); const context = await browser.newContext({ storageState: state, baseURL, viewport });
  try {
    const page = await context.newPage(); await openPlace(page, "atm");
    const card = page.getByRole("region", { name: "Where it is and what is here" }); await expect(card).toContainText("TCL Texaco"); await expect(card.getByRole("button", { name: /Change|Yes|Add something/ })).toHaveCount(0);
  } finally { role("platform_analyst"); await context.close(); }
});

test("13. A list to visit: load, load again, I'm here, Not here and Undo @writes", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]); await context.setGeolocation({ latitude: AT.lat, longitude: AT.lng });
  const load = async (again = false) => {
    await ready(page); await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("button", { name: "Add a list to visit" }).click();
    const box = pop(page, "Add a list to visit");
    await box.locator('input[type="file"]').setInputFiles({ name: "atms.csv", mimeType: "text/csv", buffer: Buffer.from(["place type,brand,name,address,lat,lng,ref", `atm,TCL Bank One,TCL First,1 Main St,${AT.lat + 0.001},${AT.lng},A1`, "atm,TCL Bank Two,TCL Second,2 Main St,,,A2"].join("\n")) });
    await expect(box).toContainText("2 ready"); await expect(box.getByRole("button", { name: /^Save/ })).toBeDisabled();
    if (again) await box.getByLabel(/Where is this list from/).selectOption({ label: "TCL List" }); else { await box.getByLabel("Its name *").fill("TCL List"); await box.getByLabel(/Who said/).fill("Email, 3 Jan"); }
    await healthy(page, ".pm-pop"); await contrast(page); await box.getByRole("button", { name: "Save 2 places" }).click(); await expect(box).toContainText(again ? "2 already on the list" : "2 places to visit"); return box;
  };
  await load(); const again = await load(true); expect(sql("select count(*) from places.lead l join places.source s on s.id = l.source_id where s.name = 'TCL List'")).toBe("2"); expect(sql("select count(*) from places.place where name in ('TCL First', 'TCL Second')")).toBe("0");
  await again.getByRole("button", { name: "Show To visit" }).click();
  const row = (name: string) => page.locator(".pm-lead").filter({ hasText: name }); await expect(row("TCL First")).toBeVisible(); await healthy(page); await contrast(page);
  await row("TCL Second").getByRole("button", { name: "Not here" }).click(); await expect(row("TCL Second")).toHaveCount(0); await page.getByRole("button", { name: "Undo" }).click(); await expect(row("TCL Second")).toBeVisible();
  await row("TCL First").getByRole("button", { name: "I'm here" }).click();
  const form = pop(page, "Add a place"); if (isPhone(page)) await form.getByRole("button", { name: "Pin is here" }).click();
  await expect(form.getByLabel("Name *")).toHaveValue("TCL Bank One ATM"); await asChecked(form); await told(page, "Saved as checked");
  expect(sql(`select lat = ${AT.lat} from places.place where name = 'TCL Bank One ATM'`)).toBe("t"); expect(sql("select state from places.lead where name = 'TCL First'")).not.toBe("to_visit");
});

test("14. A new kind with its own detail, and a logo, with no new release @writes", async ({ page }) => {
  await page.goto("/?page=places-categories"); await page.getByRole("button", { name: /^Add/ }).first().click();
  await page.getByRole("menuitem", { name: /type/i }).first().click();
  const form = page.getByRole("dialog").last(); await form.getByLabel(/^Name/).fill("TCL Car wash"); await form.getByRole("combobox").first().selectOption({ index: 1 });
  await form.getByRole("button", { name: "Add a detail" }).click(); await form.getByRole("textbox", { name: "Detail" }).fill("Bays"); await form.getByLabel("Kind of answer").selectOption("number"); await form.getByRole("switch", { name: "People can add one" }).click();
  await healthy(page, ".pm-popwrap:last-of-type .pm-pop"); await contrast(page);
  const reason = form.getByLabel(/Reason/); if (await reason.count()) await reason.fill("New kind of place"); await form.getByRole("button", { name: /^(Save|Add)$/ }).last().click();
  await expect.poll(() => sql("select plug_add::text || (attribute_schema #>> '{properties,bays,title}') from places.place_type where slug = 'tcl_car_wash'")).toBe("trueBays");
  const add2 = await add(page, "TCL Car wash"); await add2.on(); await add2.form.getByLabel("Name *").fill("TCL Wash"); await add2.form.getByLabel("Bays").fill("4"); await forLater(add2.form);
  await expect(pop(page, "TCL Wash")).toContainText("Bays"); expect(sql("select attributes ->> 'bays' from places.place where name = 'TCL Wash'")).toBe("4");
});

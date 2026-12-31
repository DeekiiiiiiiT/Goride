import { as, btn, expect, isPhone, lit, look, open, sBtn, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** What a garage does and costs (docs/plans/plug-mechanics.md §9.2 P15 and P16, tests 4 and 5). The server's side: supabase/tests/partners_mechanics_services_checks.sql. */
type Page = Parameters<typeof btn>[0];
const garage = (name?: string) => store("approved", name, ["mechanics"]);
const row = (page: Page, code: string) => page.locator(`[data-service=${code}]`);
const openRow = (page: Page, code: string) => row(page, code).getByRole("button").first().click();
const pick = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const nav = (page: Page) => page.getByRole("navigation", { name: isPhone(page) ? "Main" : "Mechanics" });
const saved = (s: Store, code: string) => sql(`select concat_ws('|', is_on, mode, car_jmd, suv_jmd, pickup_jmd, parts, note) from partners.shop_service where location_id = ${lit(s.shop)} and service = ${lit(code)}`);
const shopHas = (s: Store, what: string) => sql(`select ${what} from partners.location where id = ${lit(s.shop)}`);

test("first day: set services, turn orders on (4)", async ({ page }) => {
  const s = await garage(); await open(page, s.owner); const step = (k: string) => page.locator(`[data-step=${k}]`);
  await expect(step("services")).toHaveAttribute("data-state", "todo"); await expect(step("orders")).toHaveAttribute("data-state", "todo"); await step("services").getByRole("link").click(); await expect(page).toHaveURL(/\/services$/);
  await expect(row(page, "oil_filter")).toContainText("Off"); await look(page, "s-first"); await openRow(page, "oil_filter"); await look(page, "s-oil"); await sBtn(page, "Save").click(); await expect(sheet(page).getByText("Enter a price")).toBeVisible(); await expect(sheet(page).getByText("Say who brings the part")).toBeVisible(); await look(page, "s-oil-missing");
  await sheet(page).getByLabel("Price", { exact: true }).fill("8000"); await pick(page, "Parts included"); await sheet(page).getByLabel("Note", { exact: true }).fill("4 litres, 5W-30"); await look(page, "s-oil-same"); await sBtn(page, "Save").click(); await toast(page, "Oil and filter is on"); await expect(row(page, "oil_filter")).toContainText("J$8,000"); expect(saved(s, "oil_filter")).toBe("t|set|8000.00|8000.00|8000.00|included|4 litres, 5W-30");
  await page.getByRole("switch", { name: "Taking orders" }).click(); await toast(page, "Orders are on"); await expect(page.getByText(/No orders yet/)).toContainText("photo of the shop front"); await look(page, "s-on-not-ready"); expect(shopHas(s, "orders_on")).toBe("t");
  await btn(page, "See what's left").click(); await expect(step("services")).toHaveAttribute("data-state", "done"); await expect(step("orders")).toHaveAttribute("data-state", "done"); await expect(step("photo")).toHaveAttribute("data-state", "todo"); await look(page, "s-home");
});

test("one service: sizes, a size left out, look first, off and back on", async ({ page }) => {
  const s = await garage(); await open(page, s.owner, "/services"); await openRow(page, "tyre_repair"); await sheet(page).getByLabel("Price", { exact: true }).fill("1500"); await sheet(page).getByRole("switch").click(); await expect(sheet(page).getByLabel("SUV or van", { exact: true })).toHaveValue("1500"); await expect(sheet(page).getByLabel("Pickup or bus", { exact: true })).toHaveValue("1500");
  await sheet(page).getByLabel("SUV or van", { exact: true }).fill("1,800"); await sheet(page).getByLabel("Pickup or bus", { exact: true }).fill(""); await pick(page, "No part"); await look(page, "s-sizes"); await sBtn(page, "Save").click(); await toast(page, "Tyre repair is on"); expect(saved(s, "tyre_repair")).toBe("t|set|1500.00|1800.00|none");
  await expect(row(page, "tyre_repair")).toContainText(isPhone(page) ? "from J$1,500" : "J$1,800"); await openRow(page, "brakes"); await pick(page, "Look first"); await expect(sheet(page).getByText("Price after a look")).toBeVisible(); await look(page, "s-look"); await sBtn(page, "Save").click(); await expect(row(page, "brakes")).toContainText("Look first"); await look(page, "s-list");
  await openRow(page, "tyre_repair"); await expect(sheet(page).getByLabel("SUV or van", { exact: true })).toHaveValue("1800"); await pick(page, "Off"); await look(page, "s-off"); await sBtn(page, "Save").click(); await toast(page, "Tyre repair is off"); await expect(row(page, "tyre_repair")).toContainText("Off"); expect(saved(s, "tyre_repair")).toContain("f|set|1500.00");
  await openRow(page, "tyre_repair"); await pick(page, "Set price"); await expect(sheet(page).getByLabel("Car", { exact: true })).toHaveValue("1500"); await sBtn(page, "Save").click(); await expect(row(page, "tyre_repair")).toContainText("J$1,500");
  await openRow(page, "balancing"); await sheet(page).getByLabel("Price", { exact: true }).fill("0"); await pick(page, "No part"); await sBtn(page, "Save").click(); await expect(row(page, "balancing")).toContainText("Free");
});

test("a phone number or a link in the note is refused, and the rest stays", async ({ page }) => {
  const s = await garage(); await open(page, s.owner, "/services"); await openRow(page, "brakes"); await pick(page, "Look first");
  for (const t of ["Call 876-555-0142", "see garage.com", "me@garage.co"]) { await sheet(page).getByLabel("Note", { exact: true }).fill(t); await sBtn(page, "Save").click(); await expect(sheet(page).getByText("Leave out phone numbers and links")).toBeVisible(); }
  await look(page, "s-note-bad"); await sheet(page).getByLabel("Note", { exact: true }).fill("Pads and discs"); await expect(sheet(page).getByText("Leave out phone numbers and links")).toHaveCount(0); await sBtn(page, "Save").click(); await toast(page, "Brakes is on"); expect(saved(s, "brakes")).toBe("t|look|Pads and discs");
});

test("something's wrong: a fee, a free check, off if fixed", async ({ page }) => {
  const s = await garage(); await open(page, s.owner, "/services"); const tile = page.getByRole("button", { name: /^Something's wrong/ }); await expect(tile).toContainText("Off"); await tile.click(); await sheet(page).getByRole("switch", { name: "Look at a car with a problem" }).click(); await sBtn(page, "Save").click(); await expect(sheet(page).getByText(/Enter the fee/)).toBeVisible(); await look(page, "s-fee-missing");
  await sheet(page).getByLabel("Checking fee", { exact: true }).fill("2000"); await look(page, "s-fee"); await sBtn(page, "Save").click(); await expect(tile).toContainText("J$2,000 to check, off if you fix it"); expect(shopHas(s, "takes_problems || '|' || check_fee_jmd || '|' || fee_off_if_fixed")).toBe("true|2000.00|true"); await look(page, "s-fee-set");
  await tile.click(); await sheet(page).getByLabel("Checking fee", { exact: true }).fill("0"); await sBtn(page, "Save").click(); await expect(tile).toContainText("Free check"); await tile.click(); await sheet(page).getByRole("switch", { name: "Look at a car with a problem" }).click(); await sBtn(page, "Save").click(); await expect(tile).toContainText("Off");
});

test("cars an hour and closed days", async ({ page }) => {
  const s = await garage(); await open(page, s.owner, "/services"); let sent = 0; page.on("request", (r) => { if (r.method() === "PUT" && r.url().endsWith("/orders")) sent++; });
  const more = page.getByRole("button", { name: "Cars an hour: more" }); for (let i = 0; i < 3; i++) await more.click(); await expect.poll(() => shopHas(s, "cars_an_hour")).toBe("5"); expect(sent).toBe(1);
  await page.getByRole("button", { name: "Closed days" }).click(); const today = await sheet(page).getByLabel("Add a day").getAttribute("min"); const plus = (n: number) => new Date(new Date(`${today}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
  await expect(sBtn(page, "Save")).toBeDisabled(); await sheet(page).getByLabel("Add a day").fill(plus(-1)); await sBtn(page, "Add").click(); await expect(sheet(page).getByText("Pick today or later")).toBeVisible();
  for (const n of [3, 1, 3]) { await sheet(page).getByLabel("Add a day").fill(plus(n)); await sBtn(page, "Add").click(); } await expect(sheet(page).getByRole("listitem")).toHaveCount(2); await look(page, "s-closed"); await sBtn(page, "Save").click(); await toast(page, "Saved"); expect(shopHas(s, "closed_days::text")).toBe(`{${plus(1)},${plus(3)}}`);
  await page.getByRole("button", { name: "Closed days" }).click(); await sBtn(page, /^Open on/).first().click(); await sBtn(page, "Save").click(); await toast(page, "Saved"); expect(shopHas(s, "closed_days::text")).toBe(`{${plus(3)}}`);
});

test("turned off by itself after 3 unanswered: it says so", async ({ page }) => {
  const s = await garage(); sql(`update partners.location set orders_on = false, orders_off_at = now() where id = ${lit(s.shop)}`); await open(page, s.owner, "/services"); await expect(page.getByText(/3 in a row got no answer/)).toBeVisible(); await look(page, "s-off-by-itself");
  await page.goto("/"); await expect(page.locator("[data-step=orders]")).toHaveAttribute("data-state", "no"); await expect(page.locator("[data-step=orders]")).toContainText("Turned off"); await look(page, "s-off-home"); await page.goto("/services"); await page.getByRole("switch", { name: "Taking orders" }).click(); await toast(page, "Orders are on"); await expect(page.getByText(/3 in a row got no answer/)).toHaveCount(0);
});

test("a manager can change them, staff only look", async ({ page }) => {
  const s = await garage(); const [m, k] = [await s.join("Mary Manager", "manager"), await s.join("Kerry Staff", "staff")]; await s.must("PUT", `/shops/${s.shop}/services`, { services: [{ service: "battery", on: true, mode: "set", car: 1000, suv: 1000, pickup: 1500, parts: "bring", note: null }] });
  await open(page, m); await page.locator("[data-step=services]").getByRole("link").click(); await openRow(page, "battery"); await sheet(page).getByLabel("Car", { exact: true }).fill("1200"); await sBtn(page, "Save").click(); await toast(page, "Battery change is on");
  const kerry = await as(page, k, "/services"); await expect(row(kerry, "battery")).toContainText(isPhone(kerry) ? "from J$1,000" : "J$1,200"); await expect(row(kerry, "battery").getByRole("button")).toHaveCount(0); await expect(kerry.getByRole("switch")).toHaveCount(0); await expect(kerry.getByRole("button", { name: /Closed days|Something's wrong|Cars an hour/ })).toHaveCount(0); await look(kerry, "s-staff"); await kerry.context().close();
});

test("both sections: Services has its place, a parts store has none", async ({ page }) => {
  const s = await store("approved", undefined, ["auto_parts", "mechanics"]); await open(page, s.owner);
  if (isPhone(page)) { await page.goto("/more"); await btn(page, /Services/).click(); await expect(btn(page, "Back to More")).toBeVisible(); } else { await page.getByRole("navigation", { name: "Auto parts" }).getByRole("link", { name: "Services" }).click(); }
  await expect(page).toHaveURL(/\/services$/); await expect(row(page, "oil_filter")).toBeVisible(); await look(page, "s-both");
  const g = await garage(); const mech = await as(page, g.owner); await nav(mech).getByRole("link", { name: "Services" }).click(); await expect(row(mech, "oil_filter")).toBeVisible(); await look(mech, "s-bar"); await mech.context().close();
  const parts = await store(); const p = await as(page, parts.owner, "/services"); await expect(p).toHaveURL(/:\d+\/$/); await p.goto(isPhone(p) ? "/more" : "/"); await expect(p.getByText("Services", { exact: true })).toHaveCount(0); await p.context().close();
});

test("another shop: its own services", async ({ page }) => {
  const s = await garage(); await s.addShop("Ocho Rios bay"); await s.must("PUT", `/shops/${s.shop}/services`, { services: [{ service: "ac_gas", on: true, mode: "look", note: null }] }); await open(page, s.owner, "/services"); await expect(row(page, "ac_gas")).toContainText("Look first");
  if (isPhone(page)) { await page.goto("/"); } await btn(page, "Shop: Main shop").click(); await page.getByRole("menuitem", { name: "Ocho Rios bay" }).click(); await page.goto("/services"); await expect(row(page, "ac_gas")).toContainText("Off");
});

test("no signal, a failed save, a failed load", async ({ page }) => {
  const s = await garage(); await open(page, s.owner, "/services"); await openRow(page, "brakes"); await pick(page, "Look first"); await page.route("**/shops/*/services", (r) => (r.request().method() === "PUT" ? r.fulfill({ status: 500, json: { code: "error", message: "That didn't save. Try again." } }) : r.continue())); await sBtn(page, "Save").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await look(page, "s-save-failed");
  await page.unroute("**/shops/*/services"); await sBtn(page, "Save").click(); await toast(page, "Brakes is on"); await page.route("**/shops/*/orders", (r) => r.abort()); await page.getByRole("switch", { name: "Taking orders" }).click(); await expect(page.locator("[data-toast]")).toBeVisible(); await expect(page.getByRole("switch", { name: "Taking orders" })).toHaveAttribute("aria-checked", "false");
  await page.context().setOffline(true); await expect(page.getByText(/You're offline/).first()).toBeVisible(); await expect(page.getByRole("switch", { name: "Taking orders" })).toBeDisabled(); await page.context().setOffline(false);
  await page.route("**/shops/*/services", (r) => r.fulfill({ status: 500, json: { message: "x" } })); await page.goto("/services"); await expect(page.getByText(/couldn't load/i)).toBeVisible(); await look(page, "s-load-failed");
});

test("two people change the same shop: both changes are kept", async ({ page }) => {
  const s = await garage(); const m = await s.join("Mary Manager", "manager"); await open(page, s.owner, "/services"); const mary = await as(page, m, "/services"); await openRow(page, "brakes"); await openRow(mary, "battery"); await pick(page, "Look first"); await pick(mary, "Look first");
  await Promise.all([sBtn(page, "Save").click(), sBtn(mary, "Save").click()]); await toast(page, "Brakes is on"); await toast(mary, "Battery change is on"); await page.reload(); await expect(row(page, "brakes")).toContainText("Look first"); await expect(row(page, "battery")).toContainText("Look first"); await mary.context().close();
});

test("very long words fit", async ({ page }) => {
  const s = await garage("The Longest Mechanical Repair And Tyre Business Name In All Of Kingston"); await s.must("PUT", `/shops/${s.shop}/services`, { services: [{ service: "oil_filter", on: true, mode: "set", car: 9999999.99, suv: 9999999.5, pickup: 9999999, parts: "bring", note: "Longwordwithoutanyspaces".repeat(3) }] }); await open(page, s.owner, "/services"); await expect(row(page, "oil_filter")).toContainText("J$9,999,999"); await look(page, "s-long"); await openRow(page, "oil_filter"); await look(page, "s-long-one");
});

test("Roam turned orders off: it says so and the switch waits for Roam", async ({ page }) => {
  const s = await garage(); sql(`update partners.location set orders_on = false, orders_off_at = now(), orders_off_by_roam = true where id = ${lit(s.shop)}`); await open(page, s.owner, "/services"); await expect(page.getByText(/Roam turned orders off for this shop/)).toBeVisible(); await expect(page.getByRole("switch", { name: "Taking orders" })).toBeDisabled(); await look(page, "s-roam-off");
});
test("cars an hour: leaving at once still saves it, one more tap while it saves goes too, and a refused one goes back", async ({ page }) => {
  const s = await garage(); await open(page, s.owner, "/services"); const more = page.getByRole("button", { name: "Cars an hour: more" }), field = page.getByRole("region", { name: "Cars an hour" });
  await more.click(); await nav(page).getByRole("link", { name: "Jobs" }).first().click(); await expect.poll(() => shopHas(s, "cars_an_hour")).toBe("3");
  await page.goto("/services"); let slow = true; await page.route("**/shops/*/orders", async (r) => { if (slow && r.request().method() === "PUT") { slow = false; await new Promise((ok) => setTimeout(ok, 1500)); } await r.continue(); });
  await more.click(); await expect.poll(() => slow).toBe(false); await more.click(); await expect.poll(() => shopHas(s, "cars_an_hour"), { timeout: 10_000 }).toBe("5"); await page.unroute("**/shops/*/orders");
  await page.route("**/shops/*/orders", (r) => r.abort()); await more.click(); await expect(page.locator("[data-toast]")).toBeVisible(); await expect(field.getByRole("textbox").or(field.getByRole("spinbutton"))).toHaveValue("5"); expect(shopHas(s, "cars_an_hour")).toBe("5");
});

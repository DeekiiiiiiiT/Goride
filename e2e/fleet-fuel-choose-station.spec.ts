import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, isPhone, openDialog, openFuel, pickMenu } from "./fleetFuelCheckHelpers";
import { envKey, ORG2 } from "./jaaPullHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_LOGINS } from "./testcopySlot";

/**
 * Transaction Logs: "Choose station" on a gas card fill whose station Roam doesn't know. LOCAL TEST COPY only;
 * its two stations and its fills are added before each check and removed after.
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const CARD = "ZED PUMP COMPANY LTD -NORTH TEST ROAD";
const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const accounts = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts as Record<string, { email: string; password: string }>;

const sql = (query: string) => execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], { input: query, encoding: "utf8", timeout: 60_000 }).trim();
const lit = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

function addRow(id: string, type: string, metadata: object, more: object = {}, day = today) {
  const row = { id, date: day, time: "08:55:58", type, amount: 4321, liters: 20.1, odometer: 87500, location: CARD, vehicleId: "tc_car_03", driverId: "a7e50001-0000-4000-8000-000000000103", paymentSource: "Gas_Card", organizationId: ORG, ...more, metadata };
  sql(`insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, amount, liters, odometer, type, payment_source, legacy_kv_id, payload_json)
    values ('${id}', '${ORG}', '${day}', 'tc_car_03', '${row.driverId}', 4321, 20.1, 87500, '${type}', 'Gas_Card', 'fuel_entry:${id}', ${lit(row)})`);
}
/** A gas card fill and the card charge it is matched to, as Accept as a fill leaves them. */
function addPair(id: string, meta: object = {}, more: object = {}, day = today) {
  addRow(`${id}-card`, "Card_Transaction", { jaaRowKind: "approved_fuel", jaaMatchStatus: "matched", jaaMatchedDriverEntryId: id, jaaReceiptNumber: `R-${id}`, jaaStation: CARD, locationStatus: "statement_vendor" }, {}, day);
  addRow(id, "Manual_Entry", { jaaMatchStatus: "matched", jaaMatchedStatementId: `${id}-card`, fillOrigin: "statement_adopted", stationSource: "jaa_merchant", stationConfirmedAsJaa: true, locationStatus: "unknown", ...meta }, more, day);
}
const clean = () => sql(`delete from places.place_alias where place_id like 'tc-zed-%'; delete from fleet.fuel_entries where id like 'tc-zed-%'; delete from places.place where id like 'tc-zed-%';
  delete from public.fuel_reconciliation_period where id = '${ORG}:2026-08-03';`);
const saved = (id: string) => JSON.parse(sql(`select payload_json from fleet.fuel_entries where id = '${id}'`));
const stationOf = (id: string) => { const r = saved(id); return [r.matchedStationId ?? null, r.metadata.locationStatus, r.metadata.verificationMethod ?? null]; };
const NORTH = ["tc-zed-north", "verified", "operator_confirm"];
const alias = () => sql("select place_id || ' ' || source from places.place_alias where kind = 'merchant_name' and raw_value like 'ZED PUMP%'");

test.beforeEach(() => {
  clean();
  sql(`insert into places.place (id, place_type, name, address, parish, lat, lng, status, pin_state, geofence_m, verified_at)
    values ('tc-zed-north', 'gas_station', 'Zed Pump North', '1 Test Road', 'Saint Andrew', 18.01, -76.8, 'verified', 'confirmed', 60, now()),
           ('tc-zed-south', 'gas_station', 'Zed Pump South', '9 Sample Street', 'Clarendon', 17.96, -77.2, 'verified', 'confirmed', 60, now())`);
  addPair("tc-zed-1");
});
test.afterAll(() => clean());

const popup = (page: Page) => page.getByTestId("choose-station");
const option = (page: Page, name: string) => popup(page).getByRole("radio", { name: new RegExp(name) });
const save = (page: Page) => page.getByTestId("choose-station-save");
const row = (page: Page) => page.locator(isPhone(page) ? "article" : "tr").filter({ hasText: "4,321" }).filter({ visible: true });

async function openWindow(page: Page) {
  await openFuel(page, "logs");
  if (isPhone(page)) {
    await expect(row(page).first()).toContainText("No station yet");
    await row(page).first().getByRole("button", { name: /^More actions for/ }).click();
    await pickMenu(page, "Choose station");
  } else await page.getByTestId("choose-station-tag").first().click();
  await expect(popup(page)).toBeVisible();
  await expect(option(page, "Zed Pump North")).toBeVisible();
  await page.waitForTimeout(700);
}

test("1. Pick a station: the closest names come first, both sides are saved, the label goes, the money stays", async ({ page }, ti) => {
  addPair("tc-zed-2", {}, {}, new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)); // an older fill with the same name on the card
  const books = sql("select count(*) from ledger.entries");
  await openWindow(page);
  await expect(openDialog(page)).toContainText(`On the card: ${CARD}`);
  await expect(popup(page).getByRole("radio").first()).toContainText("Zed Pump");
  await expect(save(page)).toBeDisabled();
  await expectGoodLook(page, ti, "choose-station");
  await popup(page).getByTestId("choose-station-search").fill("test road");
  await expect(popup(page).getByRole("radio")).toHaveCount(1);
  await option(page, "Zed Pump North").click();
  await expectGoodLook(page, ti, "choose-station-picked");
  await save(page).click();
  await expect(page.getByText("Station saved. Roam will know this name next time.")).toBeVisible();
  await expect(popup(page)).toHaveCount(0);
  expect(stationOf("tc-zed-1")).toEqual(NORTH);
  expect(stationOf("tc-zed-1-card")).toEqual(NORTH);
  const r = saved("tc-zed-1");
  expect([r.amount, r.liters, r.odometer, r.metadata.stationSource, r.metadata.stationConfirmedAsJaa ?? null]).toEqual([4321, 20.1, 87500, "verified", null]);
  expect(r.metadata.stationAttestedBy).toMatch(/^[0-9a-f-]{36}$/);
  expect(alias()).toBe("tc-zed-north heal_auto");
  expect(stationOf("tc-zed-2")[0]).toBe("tc-zed-north");
  expect(sql("select count(*) from ledger.entries")).toBe(books);
  await expect(isPhone(page) ? row(page).filter({ hasText: "No station yet" }) : page.getByTestId("choose-station-tag")).toHaveCount(0);
  await expect(row(page).first()).toContainText("Zed Pump North");
  await expectGoodLook(page, ti, "after-save");
});

test("2. A wrong pick can be changed, and the name and the other fills follow", async ({ page }) => {
  addPair("tc-zed-2", {}, {}, new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10));
  await openWindow(page);
  await option(page, "Zed Pump South").click();
  await save(page).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(row(page).first()).toContainText("Zed Pump South");
  expect(stationOf("tc-zed-2")[0]).toBe("tc-zed-south");
  await row(page).first().getByRole("button", { name: /^(More actions for|Row actions)/ }).click();
  await pickMenu(page, "Change station");
  await expect(openDialog(page)).toContainText("Change station");
  await expect(option(page, "Zed Pump South")).toHaveAttribute("aria-checked", "true");
  await expect(save(page)).toBeDisabled();
  await option(page, "Zed Pump North").click();
  await save(page).click();
  await expect(popup(page)).toHaveCount(0);
  expect([stationOf("tc-zed-1"), stationOf("tc-zed-1-card"), alias()]).toEqual([NORTH, NORTH, "tc-zed-north heal_auto"]);
  expect([stationOf("tc-zed-2")[0], stationOf("tc-zed-2-card")[0]]).toEqual(["tc-zed-north", "tc-zed-north"]);
});

test("3. Nothing found, a save that fails, and closing without saving", async ({ page }, ti) => {
  await openWindow(page);
  await popup(page).getByTestId("choose-station-search").fill("qqqq");
  await expect(popup(page)).toContainText("No station found");
  await expectGoodLook(page, ti, "none-found");
  await popup(page).getByTestId("choose-station-search").fill("sample");
  await option(page, "Zed Pump South").click();
  await page.route("**/jaa/choose-station", (r) => r.fulfill({ status: 409, contentType: "application/json", body: '{"error":"The station didn\'t save. Try again."}' }));
  await save(page).click();
  await expect(popup(page).getByRole("alert")).toHaveText("The station didn't save. Try again.");
  await expect(option(page, "Zed Pump South")).toHaveAttribute("aria-checked", "true");
  await openDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(popup(page)).toHaveCount(0);
  expect(stationOf("tc-zed-1")).toEqual([null, "unknown", null]);
});

test("4. The stations don't load: says so, Try again works", async ({ page }, ti) => {
  await openFuel(page, "logs");
  let down = true;
  await page.route("**/fleet-fuel/stations*", (r) => (down ? r.fulfill({ status: 400, contentType: "application/json", body: '{"error":"no"}' }) : r.continue()));
  if (isPhone(page)) {
    await row(page).first().getByRole("button", { name: /^More actions for/ }).click();
    await pickMenu(page, "Choose station");
  } else await page.getByTestId("choose-station-tag").first().click();
  await expect(popup(page)).toContainText("The stations didn’t load.", { timeout: 40_000 });
  await page.waitForTimeout(700); // let the opening end before measuring
  await expectGoodLook(page, ti, "not-loaded");
  down = false;
  await popup(page).getByRole("button", { name: "Try again" }).click();
  await expect(option(page, "Zed Pump North")).toBeVisible();
});

test("5. The server decides: who may, which fills, which stations; a closed week can still be tidied", async ({ page }) => {
  test.skip(isPhone(page), "No screen");
  const key = envKey();
  const token = async (who: string) => String((await (await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ email: accounts[who].email, password: accounts[who].password }) })).json()).access_token || "");
  const ask = async (bearer: string, entryId: string, stationId = "tc-zed-north") => (await fetch(`${TESTCOPY_API}/functions/v1/fleet-fuel/jaa/choose-station`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" }, body: JSON.stringify({ entryId, stationId, organizationId: ORG }) })).status;
  const [owner, manager, driver] = await Promise.all(["fleetOwner", "fleetManager", "fleetDriver"].map(token));
  for (const t of [owner, manager, driver]) expect(t.length).toBeGreaterThan(20);

  expect(await ask(key, "tc-zed-1")).toBe(401);
  expect(await ask(driver, "tc-zed-1")).toBe(403);
  addPair("tc-zed-theirs");
  sql(`update fleet.fuel_entries set organization_id = '${ORG2}', payload_json = jsonb_set(payload_json, '{organizationId}', to_jsonb('${ORG2}'::text)) where id like 'tc-zed-theirs%'`);
  expect(await ask(owner, "tc-zed-theirs"), "another company's fill").toBe(404);
  expect(stationOf("tc-zed-theirs")[0]).toBeNull();
  expect(await ask(owner, "tc-zed-nothing")).toBe(404);
  expect(await ask(owner, "tc-zed-1", "tc-zed-nowhere")).toBe(400);
  expect(await ask(owner, "tc-zed-1", "")).toBe(400);
  sql("update places.place set status = 'pending' where id = 'tc-zed-south'");
  expect(await ask(owner, "tc-zed-1", "tc-zed-south")).toBe(400);
  addPair("tc-zed-gps", { locationStatus: "verified", verificationMethod: "gps_smart_matching" }, { matchedStationId: "tc-zed-south" });
  addPair("tc-zed-review", { handReview: { reason: "odd pair" } });
  addPair("tc-zed-expense", {}, { transactionId: "tc-zed-tx" });
  addRow("tc-zed-cash", "Manual_Entry", { locationStatus: "unknown" }, { paymentSource: "Personal" });
  for (const id of ["tc-zed-gps", "tc-zed-review", "tc-zed-expense", "tc-zed-cash"]) expect(await ask(owner, id), id).toBe(409);
  expect(stationOf("tc-zed-1")).toEqual([null, "unknown", null]);
  expect(alias()).toBe("");

  sql(`insert into public.fuel_reconciliation_period (id, org_id, week_start, week_end, status, locked_at) values ('${ORG}:2026-08-03', '${ORG}', '2026-08-03', '2026-08-09', 'locked', now())`);
  addPair("tc-zed-closed", { finalizedAt: "2026-08-10T12:00:00Z", splitApplied: { driver: 460, company: 3861 } }, { status: "Finalized", isLocked: true }, "2026-08-04");
  expect(await ask(manager, "tc-zed-closed")).toBe(200);
  const r = saved("tc-zed-closed");
  expect([stationOf("tc-zed-closed"), r.metadata.splitApplied, r.status, r.amount]).toEqual([NORTH, { driver: 460, company: 3861 }, "Finalized", 4321]);
  expect(await ask(manager, "tc-zed-closed"), "twice is still once").toBe(200);
  // The fills that were refused stay as they were, though the card's name is now known.
  expect(stationOf("tc-zed-review")[0]).toBeNull();
  expect(stationOf("tc-zed-1")[0], "a plain fill with the name is matched").toBe("tc-zed-north");
  for (const id of ["tc-zed-expense", "tc-zed-expense-card"]) expect(stationOf(id)[0], "a station would approve its expense").toBeNull();
  expect(stationOf("tc-zed-gps")[0]).toBe("tc-zed-south");
});

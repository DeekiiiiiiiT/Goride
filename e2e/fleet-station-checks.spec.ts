import { expect, test, type Locator, type Page } from "@playwright/test";
import { checkIdFor, fill, resetStationChecks, runJob, sql } from "./stationChecksTestcopy";

/**
 * Dominion Fuel S1 — what the company sees while Roam checks a station. TEST COPY only, phone + desktop.
 * Run: pnpm check:station-checks:fleet
 */
test.describe.configure({ mode: "serial" });
test.beforeEach(async () => {
  await resetStationChecks();
});

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function openQueue(page: Page) {
  await page.goto("/fuel-reimbursements");
  await expect(page.getByRole("heading", { name: /^Review Queue$/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
}

/** Take the hold off a fill but leave Roam's check open (what a screen opened earlier still shows). */
function makeUnheldOnly(id: string) {
  sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata}', (payload_json->'metadata') - 'stationGateHold'::text - 'stationCheckId'::text) where id = '${id}'`);
}

/** What a held fill says on its card: short on a phone, a sentence on a computer. */
const HELD = /Roam is reviewing this station|Waiting for station check/;

/** The card of one fake driver's fill. */
function card(page: Page, driver: string) {
  if (isPhone(page)) return page.getByRole("button", { name: new RegExp(`^(Check|Open) fill: ${driver}`) }).locator("..");
  return page.locator("div.flex.flex-col.gap-4 > div").filter({ hasText: driver }).filter({ visible: true }).first();
}

test("1. A held fill says Roam is reviewing, offers neither Reject nor Approve", async ({ page }) => {
  await openQueue(page);
  const c = card(page, "Andre Campbell");
  await expect(c.getByText(HELD).first()).toBeVisible();
  await expect(c.getByRole("button", { name: /^Approve$/ })).toHaveCount(0);
  await expect(c.getByText("Not at a verified station")).toHaveCount(0);
  await expect(c.getByRole("button", { name: "Reject" })).toHaveCount(0);
  if (isPhone(page)) {
    const more = c.getByRole("button", { name: /^More/ });
    if (await more.count()) {
      await more.first().click();
      await expect(page.getByRole("button", { name: "Reject" }).or(page.getByRole("menuitem", { name: "Reject" }))).toHaveCount(0);
    }
  }
});

test("2. Details of a held fill: plain words only, no Reject and no Approve", async ({ page }) => {
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  await expect(d.getByText(/Roam is reviewing the station for this fill/)).toBeVisible();
  await expect(d.getByText(/Station link state|What.s missing|learnt/i)).toHaveCount(0);
  await expect(d.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await expect(d.getByText("Approve and Reject come back when Roam has checked the station.")).toBeVisible();
  await expect(d.getByRole("button", { name: "Reject" })).toHaveCount(0);
});

test("3. A Reject from an old open screen is refused: the fill and Roam's check stay as they were", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  // The screen was opened before the hold, so it still shows Reject.
  const stale = fill("tc-fuel-held-3").metadata as Record<string, unknown>;
  makeUnheldOnly("tc-fuel-held-3");
  withOdometer("tc-fuel-held-3");
  await openQueue(page);
  const d = await openDetails(page, "Devon Williams");
  await d.getByRole("button", { name: "Reject" }).click();
  sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata}', '${JSON.stringify(stale).replace(/'/g, "''")}'::jsonb) where id = 'tc-fuel-held-3'`);
  const answered = page.waitForResponse((r) => r.url().includes("/expenses/reject") && r.request().method() === "POST");
  await d.getByRole("textbox").last().fill("Duplicate of another fill");
  await d.getByRole("button", { name: "Reject fill" }).click();
  const res = await answered;
  expect(res.status(), await res.text()).toBe(409);
  await expect(page.getByText(/Roam is checking this station/).first()).toBeVisible();
  expect(String(fill("tc-fuel-held-3").status)).toBe("Pending");
  expect(sql(`select status from places.station_check where id = '${id}'`)).toBe("open");
});

test("4. After Roam links the station, the fill comes back with Approve and no station line", async ({ page }) => {
  sql(`select places.resolve_station_check('${checkIdFor("tc-fuel-held-1")}', 'linked', 'tc-station-buds', 'Canopy matches', null, '{"add_alias": true}')`);
  await runJob("station-check-release");
  withOdometer("tc-fuel-held-1");
  await openQueue(page);
  const c = card(page, "Andre Campbell");
  await expect(c.getByText(HELD)).toHaveCount(0);
  await expect(c.getByText(/Not at a verified station|Waiting for Roam/)).toHaveCount(0);
  // The phone has Approve in the details; desktop shows it on the card.
  if (isPhone(page)) await c.getByRole("button").first().click();
  await expect(page.getByRole("button", { name: /Approve/ }).filter({ visible: true }).first()).toBeVisible();
});

test("5. The queue refreshes by itself: a release shows within 30 seconds, no reload", async ({ page }) => {
  test.skip(isPhone(page), "Same timer on phone; one run is enough");
  await openQueue(page);
  await expect(card(page, "Keisha Brown").getByText(HELD).first()).toBeVisible();
  sql(`update places.place set brand_id = (select id from places.brand where name = 'TotalEnergies'), pin_state = 'confirmed' where id = 'tc-station-total'`);
  sql(`select places.resolve_station_check('${checkIdFor("tc-fuel-held-2")}', 'verified', null, 'Visited', null)`);
  await runJob("station-check-release");
  await expect(card(page, "Keisha Brown").getByText(HELD)).toHaveCount(0, { timeout: 40_000 });
});

test("6. A held fill that needs a look: numbers can be fixed, but no Approve until Roam is done", async ({ page }) => {
  // Photos the app couldn't read: the fill lands in "Fills needing a look".
  sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata}', (payload_json->'metadata') || '{"captureId":"tc-capture-1","photoReadStatus":"needs_look"}'::jsonb) where id = 'tc-fuel-held-1'`);
  await openQueue(page);
  await expect(page.getByText(/Fills needing a look/).first()).toBeVisible();
  const c = card(page, "Andre Campbell");
  if (isPhone(page)) await c.getByRole("button", { name: /^Open/ }).click().catch(() => {});
  await expect(page.getByText(/Roam is reviewing this station/).filter({ visible: true }).first()).toBeVisible();
  await expect(c.getByRole("button", { name: /^(Approve|Save and approve)$/ })).toHaveCount(0);
});

/* ---------- 22 Dec 2026: Roam decides the station, never the company; photos never blank ---------- */

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** A driver's fill as it comes in now: nothing holds it. */
function makeUnheld(id: string, extra: Record<string, unknown> = {}, drop: string[] = []) {
  sql(`delete from places.station_check c where exists (select 1 from places.station_check_item i where i.check_id = c.id and i.ref_id = '${id}')`);
  const minus = ["stationGateHold", "stationCheckId", "holdReason", "holdTimestamp", "gateReason", ...drop].map((k) => `- '${k}'::text`).join(" ");
  sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata}', ((payload_json->'metadata') ${minus}) || '${JSON.stringify(extra).replace(/'/g, "''")}'::jsonb) where id = '${id}'`);
}
/** Keron's fill had its odometer read, so it sits in "Ready to approve", not "needing a look". */
function withOdometer(id: string) {
  sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata,odometerMethod}', '"photo_read"') || '{"odometer":204681}'::jsonb where id = '${id}'`);
}
const meta = (id: string) => (fill(id).metadata || {}) as Record<string, unknown>;

async function openDetails(page: Page, driver: string) {
  if (isPhone(page)) {
    await card(page, driver).getByRole("button", { name: /^(Check|Open) fill/ }).click();
  } else await card(page, driver).getByRole("button", { name: "View", exact: true }).click();
  const d = page.getByRole("dialog").last();
  await expect(d).toBeVisible();
  return d;
}

/** Press Approve in the details (it may ask to confirm) and return the server's answer. */
async function approve(page: Page, d: Locator) {
  const answered = page.waitForResponse((r) => r.url().includes("/expenses/approve") && r.request().method() === "POST");
  await d.getByRole("button", { name: /Approve/ }).click();
  const confirm = page.getByRole("dialog").last().getByRole("button", { name: /Approve/ });
  if (await confirm.isVisible().catch(() => false)) await confirm.click().catch(() => {});
  const res = await answered;
  return { status: res.status(), body: await res.text() };
}

test("7. A driver's fill with no station: no picker, the company is told Roam will check it", async ({ page }) => {
  makeUnheld("tc-fuel-held-1");
  withOdometer("tc-fuel-held-1");
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  await expect(d.getByText("Roam will check it")).toBeVisible();
  await expect(d.getByText(/Choose a brand|Choose a station|pick the station/i)).toHaveCount(0);
  await expect(d.getByRole("combobox")).toHaveCount(0);
});

test("8. Roam isn't sure of the station: it says so, holds nothing, and Approve works with none", async ({ page }) => {
  makeUnheld("tc-fuel-held-1", { verificationMethod: "gps_not_sure", locationStatus: "unknown", stationUnsure: { why: "apart" }, autoApproveCheck: { passed: false, problems: ["Roam isn't sure which station this was"] } });
  withOdometer("tc-fuel-held-1");
  await openQueue(page);
  await expect(card(page, "Andre Campbell").getByText(HELD)).toHaveCount(0);
  const d = await openDetails(page, "Andre Campbell");
  await expect(d.getByText("Station not known")).toBeVisible();
  await expect(d.getByText(/TC Buds/)).toHaveCount(0);
  const sent = await approve(page, d);
  expect(sent.status, sent.body).toBe(200);
  await expect.poll(() => fill("tc-fuel-held-1").status, { timeout: 30_000 }).toBe("Approved");
  expect(meta("tc-fuel-held-1").matchedStationId ?? null).toBeNull();
  expect(fill("tc-fuel-held-1").amount).toBe(-3500);
  expect(sql(`select count(*) from places.station_check_item where ref_id = 'tc-fuel-held-1'`)).toBe("0");

  // Transaction Logs: calm words, no "Review Required", no guessed station.
  await page.goto("/fuel-logs");
  const row = page.locator("tr, article").filter({ hasText: "Andre Campbell" }).filter({ hasText: "Station not known" }).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row.getByText(/Review Required/i)).toHaveCount(0);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
});

test("9. An old app that still sends a picked station: the pick is ignored", async ({ page }) => {
  makeUnheld("tc-fuel-held-1");
  withOdometer("tc-fuel-held-1");
  await page.route("**/expenses/approve", async (route) => {
    const body = { ...route.request().postDataJSON(), matchedStationId: "tc-station-buds", stationLocation: "Old Harbour Road" };
    const res = await route.fetch({ postData: JSON.stringify(body) });
    await route.fulfill({ response: res });
  });
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  const sent = await approve(page, d);
  expect(sent.status, sent.body).toBe(200);
  expect(meta("tc-fuel-held-1").matchedStationId ?? null).toBeNull();
  expect(meta("tc-fuel-held-1").verificationMethod).toBe("gps_not_sure");
});

test("10. A fill needing a look with no phone location: no Choose station button", async ({ page }) => {
  makeUnheld("tc-fuel-held-3", { captureId: "tc-capture-3", photoReadStatus: "needs_look" }, ["locationMetadata"]);
  await openQueue(page);
  const heading = page.getByText(/Fills needing a look/).first();
  await expect(heading).toBeVisible();
  if (isPhone(page)) await page.getByRole("button", { name: /^Open/ }).filter({ visible: true }).first().click();
  await expect(page.getByText("Roam will check it").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Choose station|Change station/ })).toHaveCount(0);
});

test("11. A fill the company typed in keeps its own station and still approves", async ({ page }) => {
  makeUnheld("tc-fuel-held-1", { source: "Manual", entrySource: "admin-manual", matchedStationId: "tc-station-buds" }, ["driverClaim", "locationMetadata"]);
  withOdometer("tc-fuel-held-1");
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  const sent = await approve(page, d);
  expect(sent.status, sent.body).toBe(200);
  await expect.poll(() => fill("tc-fuel-held-1").status, { timeout: 30_000 }).toBe("Approved");
  expect(meta("tc-fuel-held-1").matchedStationId).toBe("tc-station-buds");
});

test("12. After Roam links the station, its name shows and Approve works", async ({ page }) => {
  sql(`select places.resolve_station_check('${checkIdFor("tc-fuel-held-1")}', 'linked', 'tc-station-buds', 'Canopy matches', null, null)`);
  withOdometer("tc-fuel-held-1");
  await runJob("station-check-release");
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  await expect(d.getByText("TC Buds Old Harbour Road")).toBeVisible();
  const sent = await approve(page, d);
  expect(sent.status, sent.body).toBe(200);
  await expect.poll(() => fill("tc-fuel-held-1").status, { timeout: 30_000 }).toBe("Approved");
});

test("13. A photo that can't load says so, and Try again brings it back", async ({ page }) => {
  makeUnheld("tc-fuel-held-1", { odometerProofUrl: "https://photos.local.test/odo.png" });
  withOdometer("tc-fuel-held-1");
  sql(`update fleet.transactions set payload_json = payload_json || '{"receiptUrl":"https://photos.local.test/pump.png"}'::jsonb where id = 'tc-fuel-held-1'`);
  let broken = true;
  await page.route("https://photos.local.test/**", (r) => (broken ? r.abort() : r.fulfill({ contentType: "image/png", body: PIXEL })));
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  await expect(d.getByText("Photo didn't load")).toHaveCount(2);
  await expect(d.getByRole("button", { name: "View full size" })).toHaveCount(0);
  broken = false;
  await d.getByRole("button", { name: "Try again" }).first().click();
  await d.getByRole("button", { name: "Try again" }).first().click();
  await expect(d.getByText("Photo didn't load")).toHaveCount(0);
  await expect(d.getByRole("button", { name: "View full size" })).toHaveCount(2);
  await d.getByRole("button", { name: "View full size" }).first().click();
  await expect(page.getByRole("dialog", { name: "Odometer photo" })).toBeVisible();
});

test("14. After Roam says it's not a station: the screen says so and the company can approve", async ({ page }) => {
  sql(`select places.resolve_station_check('${checkIdFor("tc-fuel-held-3")}', 'not_a_station', null, 'Empty road', null, null)`);
  await runJob("station-check-release");
  withOdometer("tc-fuel-held-3");
  await openQueue(page);
  const d = await openDetails(page, "Devon Williams");
  await expect(d.getByText("Roam found no station here")).toBeVisible();
  const sent = await approve(page, d);
  expect(sent.status, sent.body).toBe(200);
  await expect.poll(() => fill("tc-fuel-held-3").status).toBe("Approved");
});

test("15. A loose GPS match on a driver's fill is not trusted: approved with no station", async ({ page }) => {
  makeUnheld("tc-fuel-held-1", { matchedStationId: "tc-station-buds", locationStatus: "verified", verificationMethod: "gps_smart_matching" });
  withOdometer("tc-fuel-held-1");
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  const sent = await approve(page, d);
  expect(sent.status, sent.body).toBe(200);
  expect(meta("tc-fuel-held-1").matchedStationId ?? null).toBeNull();
});

test("16. After Roam answers, Reject is back and Roam keeps the station it learned", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-1");
  sql(`select places.resolve_station_check('${id}', 'linked', 'tc-station-buds', 'Canopy matches', null, '{"add_alias": true}')`);
  await runJob("station-check-release");
  withOdometer("tc-fuel-held-1");
  await openQueue(page);
  const d = await openDetails(page, "Andre Campbell");
  await d.getByRole("button", { name: "Reject" }).click();
  await d.getByRole("textbox").last().fill("Duplicate of another fill");
  await d.getByRole("button", { name: "Reject fill" }).click();
  await expect.poll(() => String(fill("tc-fuel-held-1").status)).toBe("Rejected");
  expect(sql(`select status || '/' || resolution || '/' || resolved_place_id from places.station_check where id = '${id}'`)).toBe("closed/linked/tc-station-buds");
});

test("17. Saving a held fill as approved or failed another way is refused", async ({ page }) => {
  // The signed-in owner's own request (some early ones carry only the public key).
  const signedIn = (h?: string) => {
    try {
      return JSON.parse(Buffer.from((h || "").split(".")[1] || "", "base64").toString()).role === "authenticated";
    } catch {
      return false;
    }
  };
  const sent = page.waitForRequest((r) => /\/functions\/v1\//.test(r.url()) && signedIn(r.headers()["authorization"]));
  await openQueue(page);
  const req = await sent;
  const base = req.url().replace(/(\/functions\/v1\/).*/, "$1");
  for (const status of ["Approved", "Failed"]) {
    const r = await page.request.post(`${base}fleet-core/make-server-37f42386/transactions`, {
      headers: { authorization: req.headers()["authorization"], apikey: req.headers()["apikey"] || "", "content-type": "application/json" },
      data: { ...fill("tc-fuel-held-1"), status },
    });
    expect(r.status(), await r.text()).toBe(409);
  }
  expect(String(fill("tc-fuel-held-1").status)).toBe("Pending");
});

/* ---------- 28 Dec 2026: a fill missing only its station approves itself, nobody is asked ---------- */

/** Give the car three normal fills and make the held fill a clean one whose photos were all read. */
function makeCleanPhotoFill(id: string, amount = 2050) {
  sql(`
    -- Dated today: Transaction Logs opens on this week.
    update fleet.transactions set date = (now() at time zone 'America/Jamaica')::date, payload_json = payload_json || jsonb_build_object('date', ((now() at time zone 'America/Jamaica')::date)::text, 'time', '00:05') where id = '${id}';
    delete from fleet.fuel_entries where id::text like '5ca1ab1e-%' or transaction_id = '${id}';
    delete from fleet.fuel_entries e using fleet.transactions t where t.id = '${id}' and e.vehicle_id = t.vehicle_id and e.date >= (t.date::date - 45);
    insert into fleet.fuel_entries (id, legacy_kv_id, organization_id, date, vehicle_id, driver_id, amount, liters, odometer, type, payload_json)
    select ('5ca1ab1e-0000-4000-8000-00000000000' || n)::uuid, 'fuel_entry:5ca1ab1e-0000-4000-8000-00000000000' || n, t.organization_id, t.date::date - (n * 2), t.vehicle_id, t.driver_id, 2050, 10, 204681 - n * 100, 'Reimbursement',
      jsonb_build_object('id', '5ca1ab1e-0000-4000-8000-00000000000' || n, 'date', (t.date::date - (n * 2))::text, 'vehicleId', t.vehicle_id, 'driverId', t.driver_id, 'amount', 2050, 'liters', 10, 'odometer', 204681 - n * 100, 'organizationId', t.organization_id)
    from fleet.transactions t, generate_series(1, 3) n where t.id = '${id}';
    update fleet.transactions set amount = -${amount}, payload_json = jsonb_set(payload_json, '{metadata}', (payload_json->'metadata') ||
      '{"captureId":"7c000000-0000-4000-8000-000000000001","photoReadStatus":"read","decisionReason":"PHOTO_READ_REVIEW","readFromPhoto":["amount","liters"],"odometerMethod":"ai_verified","paymentSource":"rideshare_cash","fuelVolume":10}'::jsonb)
      || '{"amount":-${amount},"odometer":204681}'::jsonb where id = '${id}'`);
}

const notAStation = (id: string) =>
  sql(`select places.resolve_station_check('${checkIdFor(id)}', 'not_a_station', null, 'One location is not enough', null, null)`);
const logsFor = (id: string) => sql(`select count(*) from fleet.fuel_entries where transaction_id = '${id}'`);

test("18. Only the station is missing: the fill approves itself and leaves the queue", async ({ page }) => {
  const id = "tc-fuel-held-3";
  makeCleanPhotoFill(id);
  notAStation(id);
  await runJob("station-check-release");
  const saved = fill(id);
  expect([saved.status, saved.amount, saved.matchedStationId ?? null], JSON.stringify(meta(id).autoApproveCheck)).toEqual(["Approved", -2050, null]);
  expect(logsFor(id)).toBe("1");

  await openQueue(page);
  await expect(card(page, "Andre Campbell")).toBeVisible();
  await expect(card(page, "Devon Williams")).toHaveCount(0);
  await page.goto("/fuel-logs");
  const row = page.locator("tr, article").filter({ hasText: "Devon Williams" }).filter({ hasText: "Station not known" }).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });

  // The same release put back on the queue (how a fill already waiting is re-checked) posts nothing twice.
  sql(`update places.station_check_release r set done_at = null, next_attempt_at = now() from places.station_check_item i where i.id = r.item_id and i.ref_id = '${id}'`);
  await runJob("station-check-release");
  expect(logsFor(id)).toBe("1");
});

test("19. No station and an odd price: it waits for the price, not the station, and can still be approved", async ({ page }) => {
  const id = "tc-fuel-held-3";
  makeCleanPhotoFill(id, 2500);
  notAStation(id);
  await runJob("station-check-release");
  expect(fill(id).status).toBe("Pending");
  const { problems } = meta(id).autoApproveCheck as { problems: string[] };
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain("Price J$");
  await openQueue(page);
  await expect(card(page, "Devon Williams")).toBeVisible();
  await expect(page.getByText(/match this fill to a station|which station this was/)).toHaveCount(0);
  const d = await openDetails(page, "Devon Williams");
  await expect(d.getByText("Station not known")).toBeVisible();
  await expect(d.getByRole("button", { name: /Approve/ })).toBeVisible();
});

test("20. A fill waiting from before: re-checked once, it clears itself", async () => {
  const id = "tc-fuel-held-3";
  notAStation(id);
  await runJob("station-check-release"); // not a photo fill yet: goes back to the company, as before today
  expect(fill(id).status).toBe("Pending");
  makeCleanPhotoFill(id);
  sql(`update places.station_check_release r set done_at = null, next_attempt_at = now() from places.station_check_item i where i.id = r.item_id and i.ref_id = '${id}'`);
  await runJob("station-check-release");
  expect(fill(id).status, JSON.stringify(meta(id).autoApproveCheck)).toBe("Approved");
  expect(logsFor(id)).toBe("1");
});

test("21. Numbers read on the phone, no station: clean approves, odd price waits, one under review stays locked", async ({ page }) => {
  const id = "tc-fuel-held-3";
  const role = (h?: string) => {
    try {
      return JSON.parse(Buffer.from((h || "").split(".")[1] || "", "base64").toString()).role;
    } catch {
      return "";
    }
  };
  const sent = page.waitForRequest((r) => /\/functions\/v1\//.test(r.url()) && role(r.headers()["authorization"]) === "authenticated");
  await openQueue(page);
  const req = await sent;
  const base = req.url().replace(/(\/functions\/v1\/).*/, "$1");
  const send = async () => {
    const r = await page.request.post(`${base}fleet-core/make-server-37f42386/transactions`, {
      headers: { authorization: req.headers()["authorization"], apikey: req.headers()["apikey"] || "", "content-type": "application/json" },
      data: fill(id),
    });
    expect(r.status(), await r.text()).toBe(200);
    return fill(id);
  };
  makeCleanPhotoFill(id);
  expect((await send()).status).toBe("Pending");
  expect(meta(id).stationGateHold).toBe(true);

  const readOnPhone = (from: "photo" | "typed") =>
    sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata}', ((payload_json->'metadata') - 'photoReadStatus'::text - 'decisionReason'::text - 'readFromPhoto'::text - 'autoApproveCheck'::text) || '{"numbersFrom":"${from}"}'::jsonb) where id = '${id}'`);
  const problems = () => (meta(id).autoApproveCheck as { problems: string[] }).problems.join("; ");
  makeUnheld(id);
  makeCleanPhotoFill(id, 200);
  readOnPhone("photo");
  expect((await send()).status).toBe("Pending");
  expect(problems()).toContain("Price J$");

  makeCleanPhotoFill(id);
  readOnPhone("typed");
  expect((await send()).status).toBe("Pending");
  expect(problems()).toContain("not read from the photo");

  readOnPhone("photo");
  const ok = await send();
  expect([ok.status, ok.amount, ok.matchedStationId ?? null, meta(id).verificationMethod]).toEqual(["Approved", -2050, null, "gps_not_sure"]);
  expect(logsFor(id)).toBe("1");
});

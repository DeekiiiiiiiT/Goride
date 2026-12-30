import { expect, test, type Page } from "@playwright/test";
import { resetStationChecks, sql } from "./stationChecksTestcopy";
import { TESTCOPY_API } from "./testcopySlot";

/**
 * Dominion Fuel S2 — the server rules on the TEST COPY (fake data), against the slot's real explorer server:
 * one guard (role from the database), one verify gate, no customer data, one price per litre.
 * Run: $env:TESTCOPY_SLOT = "b"; pnpm check:fuel-server-rules
 */
test.describe.configure({ mode: "serial" });

const OWNER = "a7e50001-0000-4000-8000-000000000005";
const REPORT = "5e2a0000-0000-4000-8000-0000000000a1";
const ORG = "tc-org-s2";
const DRIVER = "a7e50001-0000-4000-8000-000000000003";
const API = `${TESTCOPY_API}/functions/v1/explorer`;

function putRole(role: string | null) {
  sql(`
    delete from platform.user_roles where user_id = '${OWNER}' and scope_type = 'global';
    ${role ? `insert into platform.user_roles (user_id, role_id, scope_type, status)
      select '${OWNER}', id, 'global', 'active' from platform.roles where name = '${role}';` : ""}
  `);
}

function resetPrice() {
  sql(`
    delete from places.price_report_check where report_id = '${REPORT}';
    delete from places.fleet_price_report where id = '${REPORT}';
    insert into places.fleet_price_report (id, fuel_entry_id, organization_id, driver_id, place_id, grade, grade_source, litres, amount, reported_at)
    values ('${REPORT}', 'tc-s2-fill-1', '${ORG}', '${DRIVER}', 'tc-station-buds', 'e10_87', 'fill', 30, 27000, now());
    update places.place set status = 'pending', brand_id = null, pin_state = 'unchecked', verified_at = null, verified_by = null
      where id = 'tc-station-total';
  `);
}

test.beforeAll(async () => {
  await resetStationChecks(); // the fake stations this check uses, also on a freshly reset copy
  putRole("platform_owner");
  resetPrice();
});
test.afterAll(() => {
  putRole("platform_owner");
  sql(`
    delete from places.price_report_check where report_id = '${REPORT}';
    delete from places.fleet_price_report where id = '${REPORT}';
  `);
});

let token = "";
async function signedIn(page: Page): Promise<string> {
  if (token) return token;
  await page.goto("/?page=fuel-price-engine");
  token = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (k.startsWith("sb-") && k.endsWith("-auth-token")) return JSON.parse(localStorage.getItem(k) || "{}").access_token || "";
    }
    return "";
  });
  expect(token, "Dominion owner is signed in on the test copy").not.toBe("");
  return token;
}

async function call(page: Page, path: string, method = "GET", body?: unknown) {
  const t = await signedIn(page);
  const res = await page.request.fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
    data: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status(), body: (await res.json().catch(() => ({}))) as Record<string, any> };
}

/** Rule 8: no fake company, driver, litres or amount anywhere in what Dominion receives. */
function noCustomerData(value: unknown) {
  const text = JSON.stringify(value);
  for (const w of [ORG, DRIVER, "fleet:", "27000", '"litres"', '"amount"', '"reporter_key"', "organization"]) {
    expect(text, `Dominion receives customer data: ${w}`).not.toContain(w);
  }
}

test("1 review list: the price is there, the fill's company, driver, litres and amount are not", async ({ page }) => {
  const r = await call(page, "/admin/prices/review");
  expect(r.status).toBe(200);
  const row = r.body.items.find((i: { report_id: string }) => i.report_id === REPORT);
  expect(row, "the fake out-of-range price is in review").toBeTruthy();
  expect(Number(row.price_per_litre)).toBe(900);
  expect(row.reporter_code).toMatch(/^R-[0-9A-F]{6}$/);
  noCustomerData(r.body);
});

test("2 reporters: a short code only", async ({ page }) => {
  const r = await call(page, "/admin/prices/reporters");
  expect(r.status).toBe(200);
  for (const row of r.body.items) expect(row.reporter_code).toMatch(/^R-[0-9A-F]{6}$/);
  noCustomerData(r.body);
});

test("3 a plain save can't mark a duplicate", async ({ page }) => {
  const r = await call(page, "/admin/register/tc-station-total", "PATCH", { status: "duplicate" });
  expect(r.status).toBe(400);
  expect(r.body.error).toContain("Use Merge");
  expect(sql(`select status from places.place where id = 'tc-station-total'`)).toBe("pending");
});

test("4 verify goes through the one gate and says what is missing", async ({ page }) => {
  const r = await call(page, "/admin/register/tc-station-total/verify", "POST", { reason: "Looked" });
  expect(r.status).toBe(400);
  expect(r.body.ok).toBe(false);
  expect(r.body.missing).toEqual(expect.arrayContaining(["Brand", "Pin checked"]));
  expect(sql(`select status from places.place where id = 'tc-station-total'`)).toBe("pending");
});

test("5 bulk verify lists the blocked station with why", async ({ page }) => {
  const r = await call(page, "/admin/register/bulk", "POST", { ids: ["tc-station-total"], action: "verify", reason: "Batch" });
  expect(r.status).toBe(200);
  expect(r.body.blocked).toEqual(["tc-station-total"]);
  expect(r.body.why["tc-station-total"]).toEqual(expect.arrayContaining(["Brand"]));
});

test("6 fixing a price needs the price per litre, never amount and litres", async ({ page }) => {
  const old = await call(page, `/admin/prices/review/fleet/${REPORT}/fix`, "POST", { litres: 30, amount: 6000 });
  expect(old.status).toBe(400);
  expect(old.body.error).toBe("Enter the price per litre");
  expect(sql(`select status from places.price_report_check where report_id = '${REPORT}'`)).toBe("review");
});

// An analyst can't open Dominion's server at all today: platform.is_platform_user lets in level 900+ only
// (support and owner), on live too. The fuel.view-for-analyst right is proven in fuel_guard.test.ts.
test("7 analyst: can't fix, verify, edit or change settings; nothing changes", async ({ page }) => {
  putRole("platform_analyst");
  try {
    for (const [path, method, body] of [
      [`/admin/prices/review/fleet/${REPORT}/fix`, "POST", { pricePerLitre: 205 }],
      ["/admin/register/tc-station-total/verify", "POST", {}],
      ["/admin/register/tc-station-total", "PATCH", { name: "Nope" }],
      ["/admin/prices/recalculate-all", "POST", {}],
    ] as const) {
      const r = await call(page, path, method, body);
      expect(r.status, path).toBe(403);
    }
  } finally {
    putRole("platform_owner");
  }
  expect(sql(`select status from places.price_report_check where report_id = '${REPORT}'`)).toBe("review");
  expect(sql(`select name || '|' || status from places.place where id = 'tc-station-total'`)).not.toContain("Nope");
});

test("8 support can clear a review but not change settings", async ({ page }) => {
  putRole("platform_support");
  try {
    expect((await call(page, "/admin/prices/recalculate-all", "POST", {})).status).toBe(403);
    const r = await call(page, `/admin/prices/review/fleet/${REPORT}/fix`, "POST", { pricePerLitre: 205.5, note: "Pump photo says 205.50" });
    expect(r.status).toBe(200);
  } finally {
    putRole("platform_owner");
  }
  const after = sql(`select status || '|' || ((detail #>> '{corrected,price_per_litre}')::numeric)::float8 from places.price_report_check where report_id = '${REPORT}'`);
  expect(after).toBe("approved|205.5");
  // The fill itself is never touched (Rule 10).
  expect(sql(`select litres::int || '|' || amount::int from places.fleet_price_report where id = '${REPORT}'`)).toBe("30|27000");
});

test("9 no Dominion role: refused in plain words", async ({ page }) => {
  putRole(null);
  try {
    const r = await call(page, "/admin/prices/review");
    expect(r.status).toBe(403);
  } finally {
    putRole("platform_owner");
  }
});

test("10 Prices screen: reporters by short code only, no company or amount", async ({ page }) => {
  resetPrice();
  await page.goto("/?page=fuel-price-engine");
  await expect(page.getByText(/reporter [0-9A-F]{6}/i).first()).toBeVisible({ timeout: 30_000 });
  const text = await page.locator("body").innerText();
  for (const w of [ORG, DRIVER, "27,000", "27000"]) expect(text).not.toContain(w);
});

function plugPin(id: string, type: string) {
  sql(`
    delete from places.place_change_proposal where place_id = '${id}';
    delete from places.public_place where id = '${id}';
    delete from places.place where id = '${id}';
    insert into places.place (id, place_type, name, lat, lng, status, pin_state, origin_app)
    values ('${id}', '${type}', 'TC Plug Pin', 18.0050, -76.7900, 'pending', 'unchecked', 'roam_plug');
    insert into places.place_change_proposal (place_id, kind, payload) values ('${id}', 'new', '{}');
  `);
  return sql(`select id from places.place_change_proposal where place_id = '${id}'`);
}

test("11 Plug pin approve: approving counts as the pin check, the place goes on the map", async ({ page }) => {
  const proposal = plugPin("tc-plug-shop", "supermarket");
  try {
    const r = await call(page, `/admin/places/${proposal}`, "POST", { action: "approve", name: "TC Plug Shop" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(sql(`select status || '|' || pin_state || '|' || name from places.place where id = 'tc-plug-shop'`)).toBe("verified|confirmed|TC Plug Shop");
    expect(sql(`select status from places.place_change_proposal where id = '${proposal}'`)).toBe("approved");
  } finally {
    sql(`delete from places.place_change_proposal where place_id = 'tc-plug-shop'; delete from places.public_place where id = 'tc-plug-shop'; delete from places.place where id = 'tc-plug-shop';`);
  }
});

test("12 Plug pin approve for a station with no brand: refused, nothing changed", async ({ page }) => {
  const proposal = plugPin("tc-plug-gas", "gas_station");
  try {
    const r = await call(page, `/admin/places/${proposal}`, "POST", { action: "approve", name: "Renamed Gas" });
    expect(r.status).toBe(400);
    expect(r.body.missing).toEqual(expect.arrayContaining(["Brand"]));
    expect(sql(`select status || '|' || pin_state || '|' || name from places.place where id = 'tc-plug-gas'`)).toBe("pending|unchecked|TC Plug Pin");
    expect(sql(`select status from places.place_change_proposal where id = '${proposal}'`)).toBe("pending");
  } finally {
    sql(`delete from places.place_change_proposal where place_id = 'tc-plug-gas'; delete from places.place where id = 'tc-plug-gas';`);
  }
});

test("13 Station drawer: choosing Verified runs the checklist", async ({ page }) => {
  const r = await call(page, "/admin/register/tc-station-total", "PATCH", { status: "verified", reason: "Looked" });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.ok).toBe(false);
  expect(r.body.missing).toEqual(expect.arrayContaining(["Brand", "Pin checked"]));
  expect(sql(`select status from places.place where id = 'tc-station-total'`)).toBe("pending");
});

test("14 an offset pin does not pass Verify", async ({ page }) => {
  sql(`update places.place set pin_state = 'offset' where id = 'tc-station-total'`);
  try {
    const r = await call(page, "/admin/register/tc-station-total/verify", "POST", { reason: "Looked" });
    expect(r.status).toBe(400);
    expect(r.body.missing).toContain("Pin checked");
  } finally {
    sql(`update places.place set pin_state = 'unchecked' where id = 'tc-station-total'`);
  }
});

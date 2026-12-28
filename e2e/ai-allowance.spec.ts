import { expect, test, type Browser, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { signInAs } from "./dominionTestcopySignIn";
import { runReader, sql } from "./stationChecksTestcopy";
import { TESTCOPY_API, TESTCOPY_LOGINS, testcopyUrl } from "./testcopySlot";

/**
 * AI allowance (docs/plans/ai-allowance.md) on the TEST COPY. Run: pnpm check:ai-allowance
 * Every count is put back to nothing before each check, and the limits to their first values.
 */

const ORG = "a7e50000-0000-4000-8000-000000000001";
const DRIVER = "a7e50001-0000-4000-8000-000000000003"; // Andre Campbell
const KEISHA = "a7e50001-0000-4000-8000-000000000102";
const PLUG = "a7e50001-0000-4000-8000-000000000006";
const DOMINION = testcopyUrl("dominion");
const FLEET = testcopyUrl("fleet", "localhost");
const CORE = `${TESTCOPY_API}/functions/v1/fleet-core`;
const DAY = "to_char(now() at time zone 'America/Jamaica', 'YYYY-MM-DD')";
const MONTH = "to_char(now() at time zone 'America/Jamaica', 'YYYY-MM')";
const PHOTO = "https://roamfleet.co/apple-touch-icon.png";
const DOMINION_STATE = "test-results/.ai-allowance-dominion.json";
const FLEET_STATE = "test-results/.ai-allowance-fleet.json";

const used = (kind: string, id: string, reads: number, period = MONTH, cost = 0) =>
  sql(`insert into private.ai_allowance_use (kind, subject_id, period, reads, cost_usd) values ('${kind}', '${id}', ${period}, ${reads}, ${cost})
       on conflict (kind, subject_id, period) do update set reads = excluded.reads, cost_usd = excluded.cost_usd`);
const reads = (kind: string, id: string, period = MONTH) =>
  Number(sql(`select coalesce((select reads from private.ai_allowance_use where kind = '${kind}' and subject_id = '${id}' and period = ${period}), 0)`));
const calls = () => Number(sql("select count(*) from private.api_usage_events where provider = 'gemini'"));

function clean() {
  sql(`
    truncate private.ai_allowance_use, private.ai_allowance_extra, private.ai_company_drivers, private.ai_allowance_notice_seen;
    update private.ai_allowance_limit l set per_day = v.d, per_month = v.m, per_driver = v.pd
      from (values ('person', 40, 400, null::int), ('plug', 20, 100, null), ('company', null, 500, 200)) v(k, d, m, pd) where l.kind = v.k;
    insert into private.ai_company_drivers values ('${ORG}', 5, (now() at time zone 'America/Jamaica')::date);
    delete from private.api_usage_totals where period like '%:%';
    update public.kv_store_37f42386 set value = value || '{"customerDailyUSD": 10, "roamDailyUSD": 5}' where key = 'api_budget:gemini';
  `);
}
test.beforeEach(clean);
test.afterAll(() => {
  clean();
  sql(`delete from fleet.fuel_photo_read_queue where transaction_id in (select id from fleet.transactions where payload_json ->> 'source' = 'ai_allowance_check');
       delete from fleet.transactions where payload_json ->> 'source' = 'ai_allowance_check';`);
});

// ---------------------------------------------------------------- server
const logins = () => JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts as Record<string, { email: string; password: string }>;
let apikey = "";
const tokens: Record<string, string> = {};

/** The app's own public key, as its sign-in page sends it. */
async function publicKey(browser: Browser) {
  if (apikey) return apikey;
  const page = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  page.on("request", (r) => { apikey ||= r.headers().apikey ?? ""; });
  await page.goto(`${FLEET}/login`);
  await page.locator("#email").fill("nobody@local.test");
  await page.locator("#password").fill("not-a-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(() => apikey, { timeout: 20_000 }).not.toBe("");
  await page.close();
  return apikey;
}
async function tokenOf(browser: Browser, who: string) {
  if (tokens[who]) return tokens[who];
  const { email, password } = logins()[who];
  const res = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: await publicKey(browser), "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  expect(res.status, `${who} signs in`).toBe(200);
  return (tokens[who] = (await res.json()).access_token);
}
/** A made-up dashboard: a plain picture with a number, drawn here. */
let picture: Buffer | null = null;
async function odometerPicture(browser: Browser) {
  if (picture) return picture;
  const page = await browser.newPage({ viewport: { width: 640, height: 320 } });
  await page.setContent('<body style="margin:0;background:#111;color:#fff;font:700 90px monospace;display:grid;place-items:center;height:320px"><div>200412<small style="font-size:30px"> km ODO</small></div>');
  picture = await page.screenshot({ type: "jpeg" });
  await page.close();
  return picture;
}
async function scan(browser: Browser, who: string, bytes?: Buffer) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes ?? (await odometerPicture(browser)))], { type: "image/jpeg" }), "odo.jpg");
  const url = who === "plugCustomer" ? `${TESTCOPY_API}/functions/v1/explorer/odometer-scan` : `${CORE}/scan-odometer`;
  const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${await tokenOf(browser, who)}`, apikey }, body: form });
  return { status: res.status, body: await res.json() };
}
/** A fill the driver sent, still waiting for its photos to be read. */
function waitingFill() {
  const id = randomUUID();
  const row = {
    id, date: new Date().toISOString().slice(0, 10), time: "09:00", type: "Expense", category: "Fuel", amount: 0, status: "Pending", source: "ai_allowance_check",
    driverId: DRIVER, driverName: "Andre Campbell", vehicleId: "tc_car_01", organizationId: ORG, paymentMethod: "Cash", receiptUrl: PHOTO,
    metadata: { captureId: id, photoReadStatus: "waiting", odometerProofUrl: PHOTO, source: "Driver App" },
  };
  sql(`insert into fleet.transactions (id, organization_id, date, driver_id, vehicle_id, type, category, amount, status, legacy_kv_id, payload_json)
       values ('${id}', '${ORG}', current_date, '${DRIVER}', 'tc_car_01', 'Expense', 'Fuel', 0, 'Pending', 'transaction:${id}', '${JSON.stringify(row)}'::jsonb);
       update fleet.fuel_photo_read_queue set done_at = now(), outcome = 'gone' where done_at is null;
       select public.fuel_photo_read_enqueue('${id}', '${ORG}', '${DRIVER}');`);
  return {
    id,
    meta: () => JSON.parse(sql(`select payload_json -> 'metadata' from fleet.transactions where id = '${id}'`)),
    queue: () => JSON.parse(sql(`select row_to_json(q) from fleet.fuel_photo_read_queue q where transaction_id = '${id}'`)),
  };
}

test.describe("@server", () => {
  test("a driver's photo is read, and counts once for them and their company", async ({ browser }) => {
    const r = await scan(browser, "fleetDriver");
    expect(r).toMatchObject({ status: 200, body: { success: true, data: { reading: 200412 } } });
    expect([reads("person", DRIVER), reads("person", DRIVER, DAY), reads("company", ORG)]).toEqual([1, 1, 1]);
    expect(Number(sql(`select cost_usd from private.ai_allowance_use where kind = 'person' and subject_id = '${DRIVER}' and period = ${MONTH}`))).toBeGreaterThan(0);
  });

  test("a photo the AI service refuses isn't counted", async ({ browser }) => {
    expect((await scan(browser, "fleetDriver", Buffer.from("not a picture"))).status).toBeGreaterThanOrEqual(400);
    expect([reads("person", DRIVER), reads("person", DRIVER, DAY), reads("company", ORG)]).toEqual([0, 0, 0]);
  });

  test("today's share used: plain words, nothing sent to AI, nobody else stopped; Give more works at once", async ({ browser }) => {
    used("person", DRIVER, 40, DAY);
    const before = calls();
    const r = await scan(browser, "fleetDriver");
    expect(r).toMatchObject({ status: 429, body: { error: "Today's reading is used up. Type it in, or try again tomorrow.", code: "AI_ALLOWANCE_DAY" } });
    expect(new Date(r.body.retryAt).getTime()).toBeGreaterThan(Date.now());
    expect(calls()).toBe(before);
    expect((await scan(browser, "fleetDriverKeisha")).status).toBe(200);
    sql(`select public.ai_allowance_set_extra('person', '${DRIVER}', 2, true, 'Check', 'check')`);
    expect((await scan(browser, "fleetDriver")).status).toBe(200);
  });

  test("the company's month used: every driver in it stops", async ({ browser }) => {
    used("company", ORG, 1000);
    for (const who of ["fleetDriver", "fleetDriverKeisha"]) {
      expect(await scan(browser, who)).toMatchObject({ status: 429, body: { error: "This month's photo reading is used up. Type it in.", code: "AI_ALLOWANCE_MONTH" } });
    }
    expect(reads("person", KEISHA)).toBe(0);
  });

  test("Roam Plug: its own limit and its own words", async ({ browser }) => {
    used("plug", PLUG, 20, DAY);
    expect(await scan(browser, "plugCustomer")).toMatchObject({ status: 429, body: { error: "That's today's photo limit. Type the reading." } });
  });

  test("customers' pot used for the day: photos stop with plain words, no price", async ({ browser }) => {
    sql(`insert into private.api_usage_totals (provider, period, calls, cost_usd) values ('gemini', to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ':customer', 1, 10)`);
    const r = await scan(browser, "fleetDriver");
    expect(r).toMatchObject({ status: 503, body: { error: "Photo reading isn't available right now. Type it in." } });
    expect(reads("person", DRIVER)).toBe(0);
  });

  test("a waiting fill waits for tomorrow without failing, then is read", async () => {
    used("person", DRIVER, 40, DAY);
    const fill = waitingFill();
    expect(await runReader()).toMatchObject({ claimed: 1, waiting: 1, needsLook: 0 });
    expect(fill.meta().photoReadStatus).toBe("waiting");
    expect(fill.queue()).toMatchObject({ attempts: 0, done_at: null, user_id: DRIVER });
    expect(new Date(fill.queue().next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    // Given more the same day: it is read on the next run, not after midnight.
    sql(`select public.ai_allowance_set_extra('person', '${DRIVER}', 2, true, 'Check', 'check')`);
    expect(new Date(fill.queue().next_attempt_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    sql(`delete from private.ai_allowance_extra; select public.fuel_photo_read_postpone('${fill.id}', now() + interval '9 hours', 'AI allowance_day used up')`);
    // Tomorrow: a new day's share, and its turn has come.
    sql(`delete from private.ai_allowance_use where period = ${DAY}; update fleet.fuel_photo_read_queue set next_attempt_at = now() where transaction_id = '${fill.id}'`);
    expect(await runReader()).toMatchObject({ claimed: 1, waiting: 0, retry: 0 });
    expect(fill.meta().photoReadStatus).not.toBe("waiting");
    expect(reads("person", DRIVER, DAY)).toBeGreaterThan(0);
  });

  test("the month used: a waiting fill goes to Needs a look, saying why", async () => {
    used("company", ORG, 1000);
    const fill = waitingFill();
    expect(await runReader()).toMatchObject({ claimed: 1, needsLook: 1 });
    expect(fill.meta()).toMatchObject({ photoReadStatus: "needs_look", needsLookReason: "This month's photo reading is used up. Type the numbers from the photo." });
    expect(fill.queue().outcome).toBe("needs_look");
  });

  test("who may see and change what", async ({ browser }) => {
    const get = async (path: string, who?: string) => (await fetch(`${CORE}/${path}`, { headers: { apikey: await publicKey(browser), ...(who ? { Authorization: `Bearer ${await tokenOf(browser, who)}` } : {}) } })).status;
    expect(await get("ai-allowance", "fleetOwner")).toBe(200);
    for (const who of [undefined, "fleetDriver", "fleetManager", "plugCustomer"]) expect([401, 403], `${who} Fleet line`).toContain(await get("ai-allowance", who));
    for (const who of [undefined, "fleetOwner", "fleetDriver"]) expect([401, 403], `${who} Dominion list`).toContain(await get("api-center/allowances", who));
    const put = await fetch(`${CORE}/api-center/allowances/extra`, { method: "PUT", headers: { apikey, Authorization: `Bearer ${await tokenOf(browser, "fleetOwner")}`, "Content-Type": "application/json" }, body: JSON.stringify({ kind: "company", id: ORG, times: 5, thisMonth: false, reason: "me" }) });
    expect([401, 403]).toContain(put.status);
    expect(sql("select count(*) from private.ai_allowance_extra")).toBe("0");
  });
});

// ---------------------------------------------------------------- screens
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
async function looksRight(page: Page, scope = "body") {
  const bad = await page.evaluate((s) => {
    const out: string[] = [];
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w + 1) out.push(`page is ${document.documentElement.scrollWidth} wide on ${w}`);
    for (const b of document.querySelectorAll<HTMLElement>(`${s} button, ${s} input`)) {
      const r = b.getBoundingClientRect();
      if (!r.width || getComputedStyle(b).visibility === "hidden") continue;
      const least = b.tagName === "INPUT" ? 40 : 44;
      if (r.height < least) out.push(`${b.textContent || b.getAttribute("aria-label")}: ${Math.round(r.height)} tall`);
      if (b.scrollWidth > b.clientWidth + 1 && b.tagName === "BUTTON") out.push(`${b.textContent}: words cut`);
    }
    return out;
  }, scope);
  expect(bad).toEqual([]);
}

test.describe("Dominion", () => {
  test.use({ baseURL: DOMINION, storageState: async ({}, use) => {
    if (!existsSync(DOMINION_STATE)) await signInAs("dominionOwner", DOMINION, DOMINION_STATE);
    await use(DOMINION_STATE);
  } });
  const open = async (page: Page) => {
    await page.goto("/?page=api-center-allowances");
    await expect(page.getByRole("heading", { name: "Biggest users this month" })).toBeVisible({ timeout: 30_000 });
  };
  const row = (page: Page, name: string) => page.locator(".al-list li").filter({ hasText: name });

  test("nobody yet, then the biggest users with search and filters", async ({ page }) => {
    await open(page);
    await expect(page.getByText("No photos read yet this month")).toBeVisible();
    await page.getByRole("button", { name: "Close to the limit" }).click();
    await expect(page.getByText("Nobody is close to the limit")).toBeVisible();

    used("person", DRIVER, 330, MONTH, 0.21);
    used("company", ORG, 1000, MONTH, 0.64);
    used("plug", PLUG, 4, MONTH, 0.01);
    await open(page);
    await expect(page.locator(".al-list li")).toHaveCount(3);
    await expect(page.locator(".al-list li").first()).toContainText("Harbour Test Fleet");
    await expect(row(page, "Andre Campbell")).toContainText("330 of 400 reads");
    await expect(page.locator(".al-pot")).toHaveCount(3);
    await expect(page.locator(".al-pot").first()).toContainText("of $10.00 today");
    await looksRight(page, ".al");
    await page.getByRole("button", { name: "Close to the limit" }).click();
    await expect(page.locator(".al-list li")).toHaveCount(1);
    await expect(row(page, "Andre Campbell")).toBeVisible();
    await page.getByRole("button", { name: "Over", exact: true }).click();
    await expect(row(page, "Harbour Test Fleet")).toBeVisible();
    await expect(page.locator(".al-list li")).toHaveCount(1);
    await page.getByRole("button", { name: "All", exact: true }).click();
    await page.getByLabel("Search a name").fill("jordan");
    await expect(page.locator(".al-list li")).toHaveCount(1);
    await expect(row(page, "Jordan Ellis")).toContainText("Roam Plug");
    await page.getByLabel("Search a name").fill("zzz");
    await expect(page.getByText("Nobody called “zzz”")).toBeVisible();
  });

  test("Give more needs a reason, works, and Put back ends it", async ({ page }) => {
    used("person", DRIVER, 400);
    await open(page);
    await page.getByRole("button", { name: "Give more to Andre Campbell" }).click();
    const box = page.getByRole("dialog", { name: "Andre Campbell" });
    await expect(box).toBeVisible();
    await page.waitForTimeout(400);
    await looksRight(page, "[role=dialog]");
    await box.getByRole("button", { name: "Give more" }).click();
    await expect(box.getByText("Say why")).toBeVisible();
    await box.getByRole("button", { name: "3 times" }).click();
    await box.getByRole("button", { name: "Always" }).click();
    await box.getByLabel("Why").fill("Airport contract");
    await box.getByRole("button", { name: "Give more" }).click();
    await expect(box).toBeHidden();
    await expect(row(page, "Andre Campbell")).toContainText("400 of 1,200 reads");
    await expect(row(page, "Andre Campbell")).toContainText("3 times always");
    await page.getByRole("button", { name: "Give more to Andre Campbell" }).click();
    await expect(box.getByLabel("Why")).toHaveValue("Airport contract");
    await box.getByRole("button", { name: "Put back" }).click();
    await expect(box).toBeHidden();
    await expect(row(page, "Andre Campbell")).toContainText("400 of 400 reads");
  });

  test("limits: wrong numbers are refused, right ones save for everyone", async ({ page }) => {
    await open(page);
    if (isPhone(page)) await page.getByRole("button", { name: "Change the limits" }).click();
    const form = page.getByRole("group", { name: "Driver or fleet user" });
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();
    await form.getByLabel("A day").fill("900");
    await expect(page.getByText("A day's limit can't be more than the month's")).toBeVisible();
    await expect(save).toBeDisabled();
    await form.getByLabel("A day").fill("");
    await expect(page.getByText("Each limit must be a whole number from 1 to 100,000")).toBeVisible();
    await form.getByLabel("A day").fill("55");
    await looksRight(page, isPhone(page) ? "[role=dialog]" : ".al");
    await save.click();
    await expect(page.getByText("Limits saved")).toBeVisible();
    expect(sql("select per_day || ' ' || per_month from private.ai_allowance_limit where kind = 'person'")).toBe("55 400");
  });

  test("couldn't load, and couldn't save: said plainly, and trying again works", async ({ page }) => {
    let broken = true;
    await page.route("**/api-center/allowances**", (r) => (broken ? r.fulfill({ status: 500, json: { error: "Couldn't save. Try again." } }) : r.continue()));
    await page.goto("/?page=api-center-allowances");
    await expect(page.locator(".al").getByText("Couldn't load")).toBeVisible({ timeout: 45_000 });
    broken = false;
    await page.locator(".al").getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "Biggest users this month" })).toBeVisible();
    broken = true;
    if (isPhone(page)) await page.getByRole("button", { name: "Change the limits" }).click();
    await page.getByRole("group", { name: "Company" }).getByLabel("A month, at least").fill("600");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Couldn't save. Try again.").first()).toBeVisible();
    await expect(page.getByRole("group", { name: "Company" }).getByLabel("A month, at least")).toHaveValue("600");
  });

  test("Budgets shows Google's two pots and keeps them", async ({ page }) => {
    test.skip(isPhone(page), "Same page, checked once on the bigger screens");
    await page.goto("/?page=api-center-budgets");
    const mine = page.getByText("Customers' photos, a day (USD)").locator("..").getByRole("spinbutton");
    await expect(mine).toHaveValue("10", { timeout: 30_000 });
    await mine.fill("9");
    await page.getByRole("button", { name: "Save changes" }).click();
    const pots = () => sql("select (value ->> 'customerDailyUSD') || ' ' || (value ->> 'roamDailyUSD') from public.kv_store_37f42386 where key = 'api_budget:gemini'");
    await expect.poll(pots).toBe("9 5");
  });
});

test.describe("Roam Fleet", () => {
  test.use({ baseURL: FLEET, storageState: async ({ browser }, use) => {
    if (!existsSync(FLEET_STATE)) {
      const page = await browser.newPage({ storageState: { cookies: [], origins: [] } });
      await page.goto(`${FLEET}/login`);
      await page.locator("#email").fill(logins().fleetOwner.email);
      await page.locator("#password").fill(logins().fleetOwner.password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.locator("#password").waitFor({ state: "detached", timeout: 45_000 });
      await page.waitForTimeout(2000);
      await page.context().storageState({ path: FLEET_STATE });
      await page.close();
    }
    await use(FLEET_STATE);
  } });
  const line = (page: Page) => page.getByTestId("ai-share").filter({ visible: true });
  const bell = (page: Page) => page.getByRole("button", { name: /^Alerts/ }).filter({ visible: true });
  const list = (page: Page) => page.getByTestId("alerts-list").or(page.getByTestId("mm-alerts-menu")).filter({ visible: true });

  test("Settings shows the month's photos of the limit, no price", async ({ page }) => {
    used("company", ORG, 212, MONTH, 0.13);
    await page.goto("/settings?tab=general");
    await expect(line(page)).toContainText("212 of 1,000", { timeout: 30_000 });
    await expect(line(page)).not.toContainText("$");
    await line(page).scrollIntoViewIfNeeded();
    await looksRight(page, "[data-testid=ai-share]");
  });

  test("couldn't load: said plainly, and trying again works", async ({ page }) => {
    let broken = true;
    await page.route("**/ai-allowance", (r) => (broken ? r.fulfill({ status: 500, json: {} }) : r.continue()));
    await page.goto("/settings?tab=general");
    await expect(line(page)).toContainText("Couldn't load", { timeout: 45_000 });
    broken = false;
    await line(page).getByRole("button", { name: "Try again" }).click();
    await expect(line(page)).toContainText("0 of 1,000");
  });

  test("the owner is told once at 80% and once at 100%", async ({ page }) => {
    const seeOnce = async (title: string) => {
      await page.goto("/settings?tab=general");
      await expect(line(page)).toBeVisible({ timeout: 30_000 });
      await bell(page).click();
      await expect(list(page).getByText(title)).toBeVisible();
      const saved = page.waitForResponse((r) => r.url().includes("/ai-allowance/notice-seen") && r.ok());
      await page.getByRole("button", { name: "Got it" }).click();
      await saved;
      await page.reload();
      await expect(line(page)).toContainText("of 1,000", { timeout: 30_000 });
      // Desktop calls it "Maintenance alerts" when there is no notice.
      await page.getByRole("button", { name: /^(Alerts|Maintenance alerts)/ }).filter({ visible: true }).click();
      await expect(list(page)).toBeVisible();
      await expect(list(page).getByText(title)).toHaveCount(0);
    };
    used("company", ORG, 800);
    await seeOnce("Most of this month's photo reading is used");
    used("company", ORG, 1000);
    await seeOnce("This month's photo reading is used up");
  });
});

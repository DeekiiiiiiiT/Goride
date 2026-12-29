import { chromium, expect, test, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_LOGINS, TESTCOPY_SLOT, testcopyUrl } from "./testcopySlot";

/**
 * The 35 T-Tag pull scenarios (plan docs/plans/ttag-pull.md, Screen 1-9, FOR CLAUDE notes).
 * Runs against the local-only test copy (5181), local functions (54321) and fake T-Tag (5185).
 * Passwords come only from %USERPROFILE%\.roam-testcopy\logins.json. Screenshots stay in TEMP.
 */

const BASE = testcopyUrl("fleet");
const FUNCTIONS = `${TESTCOPY_API}/functions/v1`;
const TAG_PATH = "/toll-management/tag-inventory";
/** Build it first: node apps/ttag-extension/scripts/build-extension.mjs */
const EXT_DIR = join(process.cwd(), "apps/ttag-extension/dist/dev");
const ORG = "a7e50000-0000-4000-8000-000000000001";
const OWNER = "a7e50001-0000-4000-8000-000000000001";
const MANAGER = "a7e50001-0000-4000-8000-000000000002";
const DB = TESTCOPY_DB_CONTAINER;
const LOGINS = TESTCOPY_LOGINS;
const AUTH_DIR = join(tmpdir(), "ttag-pull-auth");
const SHOTS = join(tmpdir(), "ttag-pull-screens");
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 393, height: 852 };
const FAKE_RUN = "11111111-2222-4333-8444-555555555555";
const FAKE_TICKET = "fake-ticket-0123456789abcdef0123456789abcdef";
const STATUS_GLOB = "**/functions/v1/fleet-toll/toll/ttag/pull/status";
const START_GLOB = "**/functions/v1/fleet-toll/toll/ttag/pull/start";
const STOP_RE = /\/toll\/ttag\/pull\/[^/]+\/stop(?:\?.*)?$/;
const POPUP = '[data-slot="dialog-content"]:visible, [data-slot="sheet-content"]:visible';

type Creds = { email: string; password: string };
type StateName = "owner" | "manager" | "accountant" | "viewer" | "admin";
type Session = { page: Page; ctx: BrowserContext; close: () => Promise<void> };

const logins = JSON.parse(readFileSync(LOGINS, "utf8")) as {
  accounts: Record<string, Creds>;
  dominionTotpSecret: string;
};
const roleCreds: Record<"accountant" | "viewer", Creds> = {
  accountant: { email: "ttag-accountant@local.test", password: "" },
  viewer: { email: "ttag-viewer@local.test", password: "" },
};

const topPopup = (page: Page) => page.locator(POPUP).last();
const popupCount = (page: Page) => page.locator(POPUP);

function stateFile(name: StateName): string {
  return join(AUTH_DIR, `${name}.json`);
}

function sql(query: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", DB, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"],
    { input: query, encoding: "utf8", timeout: 60_000 },
  ).trim();
}

function q(value: string): string {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function jamaicaToday(): string {
  return new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
}

function dayLabel(ymd: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${ymd}T12:00:00Z`));
}

function envKey(): string {
  const env = readFileSync(join(process.cwd(), "apps", "fleet", TESTCOPY_SLOT === "a" ? ".env.testcopy" : `.env.testcopy-${TESTCOPY_SLOT}`), "utf8");
  return /^VITE_SUPABASE_(?:ANON|PUBLISHABLE)_KEY=(.+)$/m.exec(env)![1].trim();
}

function apiHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, apikey: envKey(), "Content-Type": "application/json" };
}

function fakePnoFor(html: string, tagNumber: string): string {
  const options = [...html.matchAll(/<option value="([^"]+)"[^>]*>([^<]*)<\/option>/g)];
  const hit = options.find((m) => m[2].includes(tagNumber));
  expect(hit, `fake tag option ${tagNumber}`).toBeTruthy();
  return hit![1];
}

async function openAdminTolls(page: Page): Promise<void> {
  await page.goto(`${BASE}/admin`);
  await page.getByRole("button", { name: /Toll platforms/i }).click();
  await expect(page.getByRole("heading", { name: "Toll platforms" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("ttag-pull-settings")).toBeVisible();
}

function toastText(page: Page, text: string | RegExp) {
  return page.locator("[data-sonner-toaster]").getByText(text).last();
}

function base32(input: string): Buffer {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of input.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | abc.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function totp(secret: string): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const mac = createHmac("sha1", base32(secret)).update(buf).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function signInFleet(page: Page, creds: Creds): Promise<void> {
  await page.goto(`${BASE}/login`);
  await page.locator("#email").fill(creds.email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator("#password").waitFor({ state: "detached", timeout: 45_000 });
}

async function signInAdmin(page: Page): Promise<void> {
  await page.goto(`${BASE}/admin`);
  await page.locator('input[type="email"]').fill(logins.accounts.dominionOwner.email);
  await page.locator('input[type="password"]').fill(logins.accounts.dominionOwner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Authenticator code").waitFor({ timeout: 20_000 });
  await page.getByPlaceholder("6-digit code").fill(totp(logins.dominionTotpSecret));
  await page.getByRole("button", { name: "Continue" }).first().click();
  await page.getByRole("button", { name: /Toll platforms/i }).waitFor({ timeout: 30_000 });
}

async function saveState(browser: Awaited<ReturnType<typeof chromium.launch>>, name: StateName, signIn: (p: Page) => Promise<void>) {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await signIn(page);
  await ctx.storageState({ path: stateFile(name) });
  await ctx.close();
}

async function newSession(opts: {
  state?: StateName;
  extension?: boolean;
  /** Leave the extension's own "I agree" page unanswered. */
  notAgreed?: boolean;
  phone?: boolean;
  userAgent?: string;
} = {}): Promise<Session> {
  const viewport = opts.phone ? PHONE : DESKTOP;
  if (opts.extension) {
    const dir = mkdtempSync(join(tmpdir(), "ttag-profile-"));
    const ctx = await chromium.launchPersistentContext(dir, {
      channel: "chromium",
      headless: true,
      viewport,
      deviceScaleFactor: opts.phone ? 2 : 1,
      // The real T-Tag site is blocked: these tests may only ever reach the fake one
      // (the app must be built with VITE_TTAG_TEST_ORIGIN=http://localhost:5185).
      args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`, "--host-resolver-rules=MAP *.h2k-jio.com ~NOTFOUND"],
    });
    const page = ctx.pages()[0] ?? await ctx.newPage();
    // The extension opens its own page when it is added.
    await expect.poll(() => ctx.pages().some((p) => p.url().endsWith("/src/agree.html"))).toBe(true);
    const agree = ctx.pages().find((p) => p.url().endsWith("/src/agree.html"))!;
    if (!opts.notAgreed) {
      await agree.getByRole("button", { name: "I agree" }).click();
      await expect(agree.getByRole("heading", { name: "You're ready to pull" })).toBeVisible();
    }
    await agree.close();
    await page.bringToFront();
    return { page, ctx, close: async () => { await ctx.close(); rmSync(dir, { recursive: true, force: true }); } };
  }
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: opts.phone ? 2 : 1,
    userAgent: opts.userAgent,
    storageState: opts.state ? stateFile(opts.state) : undefined,
  });
  const page = await ctx.newPage();
  return { page, ctx, close: async () => { await ctx.close(); await browser.close(); } };
}

async function mockBridge(page: Page, opts: { busy?: boolean; failStart?: boolean } = {}): Promise<void> {
  await page.addInitScript(({ busy, failStart }) => {
    window.addEventListener("message", (event) => {
      if (event.source !== window || event.origin !== location.origin) return;
      const msg = event.data;
      if (!msg || msg.channel !== "roam-ttag") return;
      if (msg.type === "ROAM_TTAG_PING") {
        window.postMessage({
          channel: "roam-ttag", type: "ROAM_TTAG_PONG",
          requestId: msg.requestId, version: "1.0.0", extensionVersion: "1.0.0", busy: Boolean(busy),
        }, location.origin);
      }
      if (msg.type === "ROAM_TTAG_START" && failStart) {
        window.postMessage({
          channel: "roam-ttag", type: "ROAM_TTAG_RESPONSE",
          requestId: msg.requestId, response: { ok: false, code: "EXTENSION_ERROR" },
        }, location.origin);
      }
    });
  }, { busy: Boolean(opts.busy), failStart: Boolean(opts.failStart) });
}

async function mockStatus(page: Page, responder: unknown | ((route: unknown, call: number) => unknown)): Promise<() => number> {
  let calls = 0;
  await page.route(STATUS_GLOB, async (route) => {
    calls++;
    const out = typeof responder === "function" ? await (responder as (r: typeof route, c: number) => unknown)(route, calls) : responder;
    if (out === "continue") return route.continue();
    if (out && typeof out === "object" && "__status" in out) {
      const x = out as { __status: number; body?: unknown };
      return route.fulfill({ status: x.__status, contentType: "application/json", body: JSON.stringify(x.body ?? { message: "Status unavailable" }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(out ?? {}) });
  });
  return () => calls;
}

async function mockStart(page: Page, responder: unknown | ((route: unknown, call: number) => unknown)): Promise<() => number> {
  let calls = 0;
  await page.route(START_GLOB, async (route) => {
    calls++;
    const out = typeof responder === "function" ? await (responder as (r: typeof route, c: number) => unknown)(route, calls) : responder;
    if (out === "continue") return route.continue();
    if (out && typeof out === "object" && "__status" in out) {
      const x = out as { __status: number; body?: unknown };
      return route.fulfill({ status: x.__status, contentType: "application/json", body: JSON.stringify(x.body ?? {}) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(out ?? {}) });
  });
  return () => calls;
}

function statusPayload(over: Record<string, unknown> = {}) {
  return {
    ok: true, enabled: true, hasTags: true,
    tags: [
      { id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: 2179, providerBalanceDate: "2026-12-20T16:41:00Z", pulledUpTo: "2026-12-19" },
      { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", pulledUpTo: "2026-12-19" },
    ],
    fleetPulledUpTo: "2026-12-19", lastWeekReady: false, lastWeekStart: "2026-12-07", lastWeekEnd: "2026-12-13",
    weeklyOpenDay: 1, weeklyOpenTime: "06:00", nextAllowedAt: null, running: null, lastRun: null,
    buttonState: { canPull: true, hidden: false, disabledReason: null, nextAllowedAt: null, running: null },
    ...over,
  };
}

function fakeStart(over: Record<string, unknown> = {}) {
  return {
    ok: true, runId: FAKE_RUN, ticket: FAKE_TICKET, expiresAt: "2026-12-20T20:00:00Z", pageCap: 120, pagesRead: 0,
    tags: [
      { tagId: "ttag-e2e-demo101", tagNumber: "DEMO101", vehicleId: "tc_car_01", days: ["2026-12-17", "2026-12-18", "2026-12-19"] },
      { tagId: "ttag-e2e-demo102", tagNumber: "DEMO102", vehicleId: "tc_car_02", days: ["2026-12-17", "2026-12-18", "2026-12-19"] },
    ],
    ...over,
  };
}

function sumTag(over: Record<string, unknown> = {}) {
  return {
    tagId: "ttag-e2e-demo101", tagNumber: "DEMO101", tagLast4: "O101", tagName: "Demo Compact",
    providerBalance: 2179, providerBalanceDate: "2026-12-20T16:41:00Z",
    tollsNew: 6, topupsNew: 2, duplicates: 0, onAccount: true, ...over,
  };
}

function fakeSummary(over: Record<string, unknown> = {}) {
  return {
    runId: FAKE_RUN, status: "done", stopReason: null, pagesRead: 14, tollsNew: 9, topupsNew: 3, duplicates: 0,
    lateTolls: 0, lateWeeks: [], quotaRefunded: false,
    tags: [
      sumTag(),
      sumTag({ tagId: "ttag-e2e-demo102", tagNumber: "DEMO102", tagLast4: "O102", tagName: "Demo Wagon", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", tollsNew: 3, topupsNew: 1 }),
    ],
    unfinishedDays: [], accountOnly: [], inRoamMissing: [], problems: [], ...over,
  };
}

async function postEvent(page: Page, event: Record<string, unknown>) {
  await page.evaluate((e) => window.postMessage({ channel: "roam-ttag", type: "ROAM_TTAG_EVENT", event: e }, location.origin), event);
}

async function postResult(page: Page, summary: Record<string, unknown>) {
  await page.evaluate((summaryBody) => window.postMessage({
    channel: "roam-ttag", type: "ROAM_TTAG_RESULT",
    result: { ok: true, replay: false, summary: summaryBody },
  }, location.origin), summary);
}

async function openTagInventory(page: Page): Promise<void> {
  await page.goto(`${BASE}${TAG_PATH}`);
  await page.getByRole("heading", { name: "Tag Inventory" }).waitFor({ timeout: 30_000 });
}

async function startMockedPull(page: Page, summary?: Record<string, unknown>, opts: { status?: unknown; start?: unknown } = {}): Promise<void> {
  await mockBridge(page);
  await mockStatus(page, opts.status ?? statusPayload());
  await mockStart(page, opts.start ?? fakeStart());
  await openTagInventory(page);
  await page.getByRole("button", { name: "Pull from T-Tag" }).click();
  await topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last().waitFor();
  if (summary) await postResult(page, summary);
}

async function reopenMockedSummary(page: Page, summary: Record<string, unknown>): Promise<void> {
  await openTagInventory(page);
  await page.getByRole("button", { name: "Pull from T-Tag" }).click();
  await topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last().waitFor();
  await postResult(page, summary);
}

async function look(page: Page, testInfo: TestInfo, name: string, shot?: string) {
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => {
      const timing = a.effect?.getComputedTiming();
      return timing != null && Number.isFinite(timing.endTime);
    })
    .map((a) => a.finished.catch(() => {}))));
  await expectGoodLook(page, testInfo, name);
  if (shot) await page.screenshot({ path: join(SHOTS, `${shot}.png`) });
}

function tagRow(id: string, tagNumber: string, tagName: string, vehicleId: string | null, payload: Record<string, unknown>): string {
  return `(${q(id)}, ${q(ORG)}, ${q(tagNumber)}, ${vehicleId ? q(vehicleId) : "NULL"}, ${q(`ttag-e2e-legacy-${tagNumber}`)}, ${q(JSON.stringify(payload))}::jsonb)`;
}

function resetTtag(opts: {
  tags?: Array<"demo101" | "demo102" | "roam999">;
  seedDays?: boolean;
  balances?: boolean;
  seedDayOffset?: number;
} = {}): void {
  const tags = opts.tags ?? ["demo101", "demo102"];
  const seedDays = opts.seedDays ?? true;
  const balances = opts.balances ?? false;
  const today = jamaicaToday();
  const defs: Record<string, { id: string; num: string; name: string; car: string; balance: number; time: string }> = {
    demo101: { id: "ttag-e2e-demo101", num: "DEMO101", name: "Demo Compact", car: "tc_car_01", balance: 2179, time: "16:41" },
    demo102: { id: "ttag-e2e-demo102", num: "DEMO102", name: "Demo Wagon", car: "tc_car_02", balance: 845, time: "14:05" },
    roam999: { id: "ttag-e2e-roam999", num: "ROAM999", name: "Roam Only", car: "tc_car_03", balance: 0, time: "14:00" },
  };
  const values = tags.map((key) => {
    const d = defs[key];
    const payload: Record<string, unknown> = { provider: "T-Tag", status: "Active", tagNumber: d.num, name: d.name };
    if (balances && key !== "roam999") {
      payload.providerBalance = d.balance;
      payload.providerBalanceDate = `${today}T${d.time}:00-05:00`;
    }
    return tagRow(d.id, d.num, d.name, d.car, payload);
  });
  const accountTagIds = tags.filter((t) => t !== "roam999").map((t) => q(defs[t].id)).join(",");
  const offset = opts.seedDayOffset ?? 3;
  sql(`
    DELETE FROM fleet.ttag_pull_days;
    DELETE FROM fleet.ttag_pull_runs;
    DELETE FROM toll.charges WHERE organization_id = ${q(ORG)} AND source = 'ttag_portal';
    DELETE FROM toll.tag_rebates WHERE organization_id = ${q(ORG)};
    DELETE FROM toll.tag_topups WHERE organization_id = ${q(ORG)};
    DELETE FROM fleet.toll_tags WHERE id LIKE 'ttag-e2e-%';
    DELETE FROM fleet.toll_plazas WHERE id IN ('ttag-e2e-plaza-1','ttag-e2e-plaza-2');
    INSERT INTO fleet.toll_plazas (id, name, legacy_kv_id, payload_json, status, lat, lng) VALUES
      ('ttag-e2e-plaza-1','Sample Plaza One','ttag-e2e-plaza-legacy-1','{"id":"ttag-e2e-plaza-1","name":"Sample Plaza One","status":"active"}','active',18.0,-76.8),
      ('ttag-e2e-plaza-2','Sample Plaza Two','ttag-e2e-plaza-legacy-2','{"id":"ttag-e2e-plaza-2","name":"Sample Plaza Two","status":"active"}','active',18.1,-76.9);
    INSERT INTO fleet.toll_tags (id, organization_id, tag_number, vehicle_id, legacy_kv_id, payload_json) VALUES ${values.join(",\n")};
    SELECT recon.ensure_ended_week_runs(${q(ORG)});
    UPDATE toll.ttag_pull_settings SET enabled = true, weekly_open_day = 1, weekly_open_time = '06:00',
      min_gap_minutes = 60, max_per_day = 100, max_per_week = 100, max_per_month = 100,
      max_pages_per_pull = 120, max_starts_per_hour = 100, max_running = 10, min_extension_version = '1.0.0';
    ${seedDays && accountTagIds ? `
      INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, started_at, finished_at, status, extension_version, ticket_hash, ticket_expires_at, ticket_targets)
      VALUES ('e2e00000-0000-4000-8000-000000000001', ${q(ORG)}, ${q(OWNER)}, now() - interval '1 day', now() - interval '1 day', 'done', '1.0.0', 'e2e-seed-ticket-hash', now() + interval '1 day', '[]');
      INSERT INTO fleet.ttag_pull_days (organization_id, toll_tag_id, day, finished_at, run_id, rows_seen)
      SELECT ${q(ORG)}, id, ((now() AT TIME ZONE 'America/Jamaica')::date - ${offset}), now(), 'e2e00000-0000-4000-8000-000000000001', 0
      FROM fleet.toll_tags WHERE id IN (${accountTagIds});
    ` : ""}
  `);
}

function resetSettings(): void {
  sql(`
    UPDATE toll.ttag_pull_settings SET enabled = true, weekly_open_day = 1, weekly_open_time = '06:00',
      min_gap_minutes = 60, max_per_day = 3, max_per_week = 10, max_per_month = 25,
      max_pages_per_pull = 120, max_starts_per_hour = 10, max_running = 3, min_extension_version = '1.0.0';
  `);
}

async function firstOpenWeek(page: Page): Promise<string> {
  await page.goto(`${BASE}/week-reconciliation`);
  await expect(page.getByTestId("recon-week-list")).toBeVisible({ timeout: 30_000 });
  let card = page.locator('[data-testid^="recon-open-"]').first();
  if ((await card.count()) === 0) {
    await page.getByTestId("recon-tab-completed").click();
    card = page.locator('[data-testid^="recon-open-"]').first();
  }
  await expect(card).toBeVisible({ timeout: 45_000 });
  return String(await card.getAttribute("data-testid")).replace("recon-open-", "");
}

async function firstClosedWeek(page: Page): Promise<string> {
  await page.goto(`${BASE}/week-reconciliation`);
  await expect(page.getByTestId("recon-week-list")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("recon-tab-completed").click();
  const card = page.locator('[data-testid^="recon-open-"]').first();
  await expect(card).toBeVisible({ timeout: 45_000 });
  return String(await card.getAttribute("data-testid")).replace("recon-open-", "");
}

const RECON_STEPS = ["sources", "attribution", "tolls", "tag_account", "fuel", "trips_earnings", "settlement_preview", "close"];

async function mockRecon(page: Page, stateForWeek: (week: string) => string = () => "collecting"): Promise<void> {
  await page.route("**/fleet-core/recon/runs/rideshare/**", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const path = new URL(route.request().url()).pathname;
    const m = /\/recon\/runs\/rideshare\/([^/]+)(\/tag-account)?$/.exec(path);
    if (!m) return route.continue();
    const weekKey = m[1];
    if (m[2]) {
      return route.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify({
          weekKey, priorWeekKey: addDays(weekKey, -7), carriedWeekKeys: [],
          openingMinor: 100000, baselineOpeningMinor: 100000, topUpsMinor: 50000, tagUsageMinor: 20000,
          statementClosingMinor: null, statementConfirmedFromExpected: false, balanceUnknown: false,
          expectedClosingMinor: 130000, varianceMinor: null, ties: false, openingReset: null,
        }),
      });
    }
    const run = {
      id: `e2e-recon-${weekKey}`, organizationId: ORG, serviceLine: "rideshare", weekKey,
      state: stateForWeek(weekKey), version: 1, mainLine: null,
      openedBy: OWNER, openedAt: `${weekKey}T12:00:00Z`, closedAt: null, closedBy: null, closeRunId: null,
    };
    const evaluation = {
      stage: "collect",
      steps: RECON_STEPS.map((id) => ({ id, status: "ready", lockedBy: null, hidden: false })),
      nextAction: { kind: "step", targetId: "tag_account", label: "Tag account" },
    };
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        success: true, deskReady: true, calculator: null, run, evaluation, sources: [],
        steps: RECON_STEPS.map((id) => ({
          id, actionable: 0, informational: 0, completedAt: null, completedBy: null,
          inputsHashAtComplete: null, hidden: false, gateStatus: "ready",
        })),
      }),
    });
  });
}

async function openReconTagStep(page: Page, weekKey: string): Promise<void> {
  await page.goto(`${BASE}/week-reconciliation?line=rideshare&week=${encodeURIComponent(weekKey)}&step=tag_account`);
  await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("recon-ttag-row")).toBeVisible({ timeout: 30_000 });
}

test.describe("T-Tag pull", () => {
test.beforeAll(async () => {
  test.setTimeout(240_000);
  mkdirSync(AUTH_DIR, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  const accountantPassword = randomBytes(18).toString("base64url");
  const viewerPassword = randomBytes(18).toString("base64url");
  roleCreds.accountant.password = accountantPassword;
  roleCreds.viewer.password = viewerPassword;
  sql(`
    INSERT INTO platform.roles (name, display_name, description, level, product_key, is_system)
    VALUES ('fleet_accountant','Fleet Accountant','T-Tag E2E role',40,'fleet',true)
    ON CONFLICT (name) DO NOTHING;
    DO $$
    DECLARE
      r record;
      v_pw text;
    BEGIN
      FOR r IN SELECT * FROM (VALUES
        ('a7e50001-0000-4000-8000-000000000007'::uuid, 'ttag-accountant@local.test', ${q(accountantPassword)}, 'Tessa Accountant', 'fleet_accountant'),
        ('a7e50001-0000-4000-8000-000000000008'::uuid, 'ttag-viewer@local.test', ${q(viewerPassword)}, 'Victor Viewer', 'fleet_viewer')
      ) AS x(id, email, pw, name, role_name)
      LOOP
        INSERT INTO auth.users (
          instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
          confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
          email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
        ) VALUES (
          '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
          r.email, extensions.crypt(r.pw, extensions.gen_salt('bf')), now(), '', '', '', '', '',
          jsonb_strip_nulls(jsonb_build_object('provider','email','providers',jsonb_build_array('email'),'role',r.role_name,'roles',jsonb_build_array(r.role_name),'productLine','fleet','organizationId',${q(ORG)})),
          jsonb_build_object('full_name', r.name, 'productLine', 'fleet', 'organizationId', ${q(ORG)}),
          now(), now()
        )
        ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, encrypted_password = EXCLUDED.encrypted_password,
          raw_app_meta_data = EXCLUDED.raw_app_meta_data, raw_user_meta_data = EXCLUDED.raw_user_meta_data,
          email_confirmed_at = now();
        INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
        SELECT gen_random_uuid(), r.id, jsonb_build_object('sub', r.id::text, 'email', r.email), 'email', r.email, now(), now(), now()
        WHERE NOT EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = r.id AND i.provider = 'email');
        INSERT INTO platform.user_roles (user_id, role_id, scope_type, scope_id, status)
        SELECT r.id, ro.id, 'organization', ${q(ORG)}, 'active' FROM platform.roles ro WHERE ro.name = r.role_name
          AND NOT EXISTS (SELECT 1 FROM platform.user_roles ur WHERE ur.user_id = r.id AND ur.role_id = ro.id AND ur.scope_id = ${q(ORG)});
      END LOOP;
    END $$;
  `);
  const browser = await chromium.launch({ headless: true });
  try {
    await saveState(browser, "owner", (p) => signInFleet(p, logins.accounts.fleetOwner));
    await saveState(browser, "manager", (p) => signInFleet(p, logins.accounts.fleetManager));
    await saveState(browser, "accountant", (p) => signInFleet(p, roleCreds.accountant));
    await saveState(browser, "viewer", (p) => signInFleet(p, roleCreds.viewer));
    await saveState(browser, "admin", signInAdmin);
  } finally {
    await browser.close();
  }
});

test.afterAll(() => {
  resetSettings();
});

test("01 desktop status strip: grey loading bar, then Never pulled from T-Tag.", async ({}, ti) => {
  resetTtag({ seedDays: false });
  const s = await newSession({ state: "owner" });
  try {
    await mockStatus(s.page, async () => {
      await new Promise((r) => setTimeout(r, 700));
      return statusPayload({ tags: [{ id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: null, providerBalanceDate: null, pulledUpTo: null }, { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: null, providerBalanceDate: null, pulledUpTo: null }], fleetPulledUpTo: null });
    });
    await openTagInventory(s.page);
    await expect(s.page.locator('[aria-label="Loading T-Tag status"]')).toBeVisible();
    await expect(s.page.getByText("Never pulled from T-Tag.", { exact: true })).toBeVisible();
    await expect(s.page.locator('[aria-label="Loading T-Tag status"]')).toHaveCount(0);
    await look(s.page, ti, "01-tag-inventory-never", "01-never");
  } finally { await s.close(); }
});

test("02 status fails, Try again recovers, rest of page stays usable", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    let fail = true;
    await mockStatus(s.page, async () => {
      if (fail) return { __status: 500, body: { message: "Status unavailable" } };
      return "continue";
    });
    await openTagInventory(s.page);
    await expect(s.page.getByTestId("page-alert").getByText("Couldn't load T-Tag status")).toBeVisible();
    const search = s.page.getByRole("textbox", { name: "Search tags" });
    await search.fill("DEMO101");
    await expect(s.page.locator("tbody tr")).toHaveCount(1);
    await search.fill("");
    // The alert opens the alerts list, which holds Try again.
    await s.page.getByTestId("page-alert").click();
    const retry = s.page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    fail = false;
    await retry.click();
    await expect(s.page.getByText("Couldn't load T-Tag status")).toHaveCount(0);
    await expect(s.page.getByText(/T-Tag pulled up to/)).toBeVisible();
    await look(s.page, ti, "02-status-retry", "02-retry");
  } finally { await s.close(); }
});

test("03 pulled-up sentence and bold Last week is ready to pull from Monday 06:00", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    let ready = false;
    await mockStatus(s.page, () => statusPayload({ fleetPulledUpTo: "2026-12-13", lastWeekReady: ready, tags: [{ id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: null, providerBalanceDate: null, pulledUpTo: "2026-12-13" }] }));
    await openTagInventory(s.page);
    await expect(s.page.getByText("T-Tag pulled up to Sun 13 Dec.", { exact: true })).toBeVisible();
    await expect(s.page.getByText("Last week is ready to pull.", { exact: true })).toHaveCount(0);
    ready = true;
    await s.page.reload();
    await s.page.getByRole("heading", { name: "Tag Inventory" }).waitFor();
    const strong = s.page.locator("strong", { hasText: "Last week is ready to pull." });
    await expect(strong).toBeVisible();
    expect(await strong.evaluate((el) => getComputedStyle(el).fontWeight)).toMatch(/^(600|700|800|900)$/);
    await look(s.page, ti, "03-ready", "03-ready");
  } finally { await s.close(); }
});

test("04 information tip opens with exact text, keyboard and Escape work", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    await openTagInventory(s.page);
    const info = s.page.getByRole("button", { name: "Information about T-Tag pulls" });
    await info.click();
    await expect(s.page.getByText("Roam reads your tolls, top-ups and balance from your T-Tag account. Only tags added here are read.", { exact: true })).toBeVisible();
    await expect.poll(() => s.page.evaluate(() => document.activeElement?.getAttribute("data-slot"))).toBe("popover-content");
    await s.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await s.page.keyboard.press("Escape");
    await expect(s.page.getByText("Roam reads your tolls, top-ups and balance from your T-Tag account. Only tags added here are read.", { exact: true })).toHaveCount(0);
    await info.focus();
    await s.page.keyboard.press("Enter");
    await expect(s.page.getByText("Roam reads your tolls, top-ups and balance from your T-Tag account. Only tags added here are read.", { exact: true })).toBeVisible();
    await expect.poll(() => s.page.evaluate(() => document.activeElement?.getAttribute("data-slot"))).toBe("popover-content");
    await s.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await s.page.keyboard.press("Escape");
    await expect(s.page.getByText("Roam reads your tolls, top-ups and balance from your T-Tag account. Only tags added here are read.", { exact: true })).toHaveCount(0);
    await look(s.page, ti, "04-info-tip", "04-tip");
  } finally { await s.close(); }
});

test("05 disabled reasons: paused, running with name/time, no tags, server-side limit", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    let variant = 0;
    const variants = [
      statusPayload({ buttonState: { canPull: false, hidden: false, disabledReason: "paused", nextAllowedAt: null, running: null } }),
      statusPayload({ running: { runId: FAKE_RUN, startedAt: `${jamaicaToday()}T15:18:00Z`, startedBy: "Marcia" }, buttonState: { canPull: false, hidden: false, disabledReason: "running", nextAllowedAt: null, running: { runId: FAKE_RUN, startedAt: `${jamaicaToday()}T15:18:00Z`, startedBy: "Marcia" } } }),
      statusPayload({ hasTags: false, buttonState: { canPull: false, hidden: false, disabledReason: "no_tags", nextAllowedAt: null, running: null } }),
      statusPayload({ nextAllowedAt: `${jamaicaToday()}T16:40:00Z`, buttonState: { canPull: false, hidden: false, disabledReason: "limit", nextAllowedAt: `${jamaicaToday()}T16:40:00Z`, running: null } }),
    ];
    await mockStatus(s.page, () => variants[variant]);
    const expected = ["T-Tag pulls are paused", "Pull running, started by Marcia at 10:18 AM", "Add a T-Tag tag first.", "Next pull available at 11:40 AM"];
    for (variant = 0; variant < variants.length; variant++) {
      await openTagInventory(s.page);
      const pull = s.page.getByRole("button", { name: "Pull from T-Tag" });
      await expect(pull).toBeDisabled();
      await expect(s.page.getByText(expected[variant], { exact: true })).toBeVisible();
      if (variant === 3) await look(s.page, ti, "05-limit-reason", "05-limit");
    }
  } finally { await s.close(); }
});

test("06 accountant and viewer: no Pull button; strip, balances and columns visible", async ({}, ti) => {
  resetTtag({ balances: true });
  for (const role of ["accountant", "viewer"] as const) {
    const s = await newSession({ state: role });
    try {
      await openTagInventory(s.page);
      await expect(s.page.getByRole("button", { name: "Pull from T-Tag" })).toHaveCount(0);
      await expect(s.page.getByText(/T-Tag pulled up to/)).toBeVisible();
      await expect(s.page.locator("tbody tr")).toHaveCount(2, { timeout: 30_000 });
      await s.page.getByRole("columnheader", { name: "T-Tag balance" }).scrollIntoViewIfNeeded();
      await expect(s.page.getByRole("columnheader", { name: "T-Tag balance" })).toBeVisible();
      await expect(s.page.getByRole("columnheader", { name: "Pulled up to" })).toBeVisible();
      await expect(s.page.getByText("J$2,179", { exact: true })).toBeVisible();
      await expect(s.page.getByText("J$845", { exact: true })).toBeVisible();
      await look(s.page, ti, `06-${role}`, `06-${role}`);
    } finally { await s.close(); }
  }
});

test("07 no extension: Get the Roam extension, Still not found, Close", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    await openTagInventory(s.page);
    await s.page.getByRole("button", { name: "Pull from T-Tag" }).click();
    const dlg = topPopup(s.page);
    await expect(dlg.getByRole("heading", { name: "Get the Roam extension" }).last()).toBeVisible();
    await expect(dlg.getByText("To read your T-Tag account, add the free Roam extension to Chrome or Edge. Your T-Tag password stays in your browser; Roam never sees it.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("link", { name: "Add to Chrome" })).toBeVisible();
    await dlg.getByRole("button", { name: "I've added it" }).click();
    const amber = dlg.getByText("Still not found. Refresh this page after adding it.", { exact: true });
    await expect(amber).toBeVisible();
    expect(await amber.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(254, 243, 199)");
    await look(s.page, ti, "07-still-not-found", "07-not-found");
    await dlg.getByRole("button", { name: "Close" }).click();
    await expect(popupCount(s.page)).toHaveCount(0);
  } finally { await s.close(); }
});

test("08 Firefox/WebKit: use Chrome or Edge, only Close", async ({}, ti) => {
  resetTtag();
  const agents = [
    "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  ];
  for (const userAgent of agents) {
    const s = await newSession({ state: "owner", userAgent });
    try {
      await openTagInventory(s.page);
      await s.page.getByRole("button", { name: "Pull from T-Tag" }).click();
      const dlg = topPopup(s.page);
      await expect(dlg.getByText("Use Chrome or Edge on a computer for this.", { exact: true })).toBeVisible();
      await expect(dlg.getByRole("button", { name: "Close" })).toBeVisible();
      await expect(dlg.getByRole("button", { name: "I've added it" })).toHaveCount(0);
      await expect(dlg.getByRole("link", { name: /Add to/ })).toHaveCount(0);
      await dlg.getByRole("button", { name: "Close" }).click();
      await expect(popupCount(s.page)).toHaveCount(0);
    } finally { await s.close(); }
  }
});

test("09 happy path: start, T-Tag tab, sign in, progress 1→2→3, summary", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ extension: true });
  try {
    const page = s.page;
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    await pull.click();
    const dlg = topPopup(page);
    await expect(dlg.getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect(dlg.locator("p.font-semibold").filter({ hasText: "Sign in to T-Tag in the tab we opened." })).toBeVisible();
    const ttag = s.ctx.pages().find((p) => p.url().startsWith("http://localhost:5185"));
    await expect.poll(() => s.ctx.pages().some((p) => p.url().startsWith("http://localhost:5185"))).toBe(true);
    const tagPage = s.ctx.pages().find((p) => p.url().startsWith("http://localhost:5185"))!;
    await expect(tagPage).toHaveURL(/localhost:5185\/sign-in/);
    await tagPage.locator('input[name="email"]').fill("madeup@local.test");
    await tagPage.locator('input[name="password"]').fill("madeup-password");
    await tagPage.locator("#fake-robot").click();
    await tagPage.getByRole("button", { name: "Sign in" }).click();
    await expect(dlg.getByText(/DEMO101: day 1 of 3/)).toBeVisible({ timeout: 30_000 });
    await expect(dlg.locator("p.font-semibold").filter({ hasText: "Reading your tags" })).toBeVisible();
    const widths: string[] = [];
    widths.push(await dlg.evaluate((el) => [...el.querySelectorAll<HTMLElement>("div")].map((d) => d.style.width).find((w) => w.endsWith("%")) ?? ""));
    await expect(dlg.getByText(/DEMO101: day 2 of 3/)).toBeVisible({ timeout: 30_000 });
    widths.push(await dlg.evaluate((el) => [...el.querySelectorAll<HTMLElement>("div")].map((d) => d.style.width).find((w) => w.endsWith("%")) ?? ""));
    await expect(dlg.locator("p.font-semibold").filter({ hasText: "Saving to Roam." })).toBeVisible({ timeout: 60_000 });
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 120_000 });
    const summary = topPopup(page);
    await expect(summary.getByText(/6 new tolls · 2 top-ups · 2 rebates \(J\$117\) · 0 already in Roam · balance J\$2,179/, { exact: false })).toBeVisible();
    await expect(summary.getByText(/3 new tolls · 1 top-up · 0 already in Roam · balance J\$845/, { exact: false })).toBeVisible();
    await expect(summary.getByText("On your T-Tag account but not in Roam", { exact: true })).toBeVisible();
    await expect(summary.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(summary.getByRole("button", { name: "Go to week recon" })).toBeVisible();
    expect(new Set(widths).size).toBeGreaterThan(1);
    await look(page, ti, "09-summary", "09-summary");
    await summary.getByRole("button", { name: "Done" }).click();
    await expect(popupCount(page)).toHaveCount(0);
    // A real pull reads every day up to yesterday.
    const yesterday = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${addDays(jamaicaToday(), -1)}T12:00:00Z`)).replace(",", "");
    await expect(page.getByText(new RegExp(`T-Tag pulled up to ${yesterday}\\.`))).toBeVisible();
  } finally { await s.close(); }
});

test("10 summary sections and actions: Add, closed week, week recon, Done", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    const week = await firstOpenWeek(page);
    const closedWeek = await firstClosedWeek(page);
    await mockRecon(page, () => "closed");
    const summaryBody = fakeSummary({
      unfinishedDays: [{ tagNumber: "DEMO102", days: ["2026-12-18"] }],
      accountOnly: [{ tagNumber: "EXTRA303", name: "Demo Van" }],
      inRoamMissing: [{ tagNumber: "ROAM999" }],
      lateTolls: 2, lateWeeks: [closedWeek],
    });
    const status = statusPayload({ lastWeekStart: week, lastWeekReady: false });
    await startMockedPull(page, summaryBody, { status });
    const dlg = topPopup(page);
    await expect(dlg.getByText("Not finished", { exact: true })).toBeVisible();
    await expect(dlg.getByText("On your T-Tag account but not in Roam", { exact: true })).toBeVisible();
    await expect(dlg.getByText("In Roam but not on this T-Tag account", { exact: true })).toBeVisible();
    await expect(dlg.getByText(/2 tolls belong to a week already closed/)).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Open closed week" })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Go to week recon" })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Done" })).toBeVisible();
    await look(page, ti, "10-summary-sections", "10-summary");
    await dlg.getByRole("button", { name: /Add tag ending A303/ }).click();
    const add = topPopup(page);
    await expect(add.getByText("Add toll tag").first()).toBeVisible();
    await expect(add.locator("#toll-provider")).toHaveValue("T-Tag");
    await expect(add.locator("#tagNumber")).toHaveValue("EXTRA303");
    await page.keyboard.press("Escape");
    await expect(popupCount(page)).toHaveCount(0);
    await reopenMockedSummary(page, summaryBody);
    await expect(page.getByRole("button", { name: "Open closed week" })).toBeVisible();
    await page.getByRole("button", { name: "Open closed week" }).click();
    await expect(page).toHaveURL(new RegExp(`week=${closedWeek}`));
    await expect(page).toHaveURL(/step=tag_account/);
    await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("recon-ttag-row")).toBeVisible({ timeout: 30_000 });
    await openTagInventory(page);
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    await topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last().waitFor();
    await postResult(page, summaryBody);
    await page.getByRole("button", { name: "Go to week recon" }).click();
    await expect(page).toHaveURL(new RegExp(`week=${week}`));
    await expect(page).toHaveURL(/step=tag_account/);
    await expect(page.getByTestId("recon-week-desk")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("recon-ttag-row")).toBeVisible({ timeout: 30_000 });
  } finally { await s.close(); }
});

test("11 nothing new: single Done summary", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    const summaryBody = fakeSummary({ tollsNew: 0, topupsNew: 0, pagesRead: 2, tags: [sumTag({ tollsNew: 0, topupsNew: 0, duplicates: 0 }), sumTag({ tagId: "ttag-e2e-demo102", tagNumber: "DEMO102", tagLast4: "O102", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", tollsNew: 0, topupsNew: 0, duplicates: 0 })] });
    await startMockedPull(page, summaryBody, { status: statusPayload({ fleetPulledUpTo: "2026-12-19" }) });
    const dlg = topPopup(page);
    await expect(dlg.getByText("No new tolls since Sat 19 Dec. Balance J$2,179.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Done" })).toHaveCount(1);
    await expect(dlg.getByRole("button", { name: "Pull again" })).toHaveCount(0);
    await expect(dlg.getByRole("button", { name: "Go to week recon" })).toHaveCount(0);
    await look(page, ti, "11-nothing-new", "11-nothing-new");
    await dlg.getByRole("button", { name: "Done" }).click();
    await expect(popupCount(page)).toHaveCount(0);
  } finally { await s.close(); }
});

test("12 cancel during reading: stopped-early summary, days kept, Pull again works", async ({}, ti) => {
  resetTtag({ seedDayOffset: 2 });
  const s = await newSession({ extension: true });
  try {
    const page = s.page;
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    await pull.click();
    const dlg = topPopup(page);
    await expect(dlg.getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect.poll(() => s.ctx.pages().some((p) => p.url().startsWith("http://localhost:5185"))).toBe(true);
    const tagPage = s.ctx.pages().find((p) => p.url().startsWith("http://localhost:5185"))!;
    await tagPage.locator('input[name="email"]').fill("madeup@local.test");
    await tagPage.locator('input[name="password"]').fill("madeup-password");
    await tagPage.locator("#fake-robot").click();
    await tagPage.getByRole("button", { name: "Sign in" }).click();
    await expect(dlg.getByText(/DEMO101: day \d+ of \d+/)).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => Number(sql(`SELECT count(*) FROM fleet.ttag_pull_days WHERE run_id <> 'e2e00000-0000-4000-8000-000000000001'`))).toBeGreaterThan(0);
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 30_000 });
    const sum = topPopup(page);
    await expect(sum.getByText(/Pull stopped: You cancelled it\./)).toBeVisible();
    await expect(sum.getByText(/weren't finished\. Pull again to finish\./)).toBeVisible();
    await expect(sum.getByRole("button", { name: "Pull again" })).toBeVisible();
    const kept = Number(sql(`SELECT count(*) FROM fleet.ttag_pull_days WHERE run_id <> 'e2e00000-0000-4000-8000-000000000001'`));
    expect(kept).toBeGreaterThan(0);
    await look(page, ti, "12-cancelled-summary", "12-cancelled");
    sql(`UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours' WHERE status = 'stopped'`);
    await sum.getByRole("button", { name: "Pull again" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible({ timeout: 30_000 });
  } finally { await s.close(); }
});

test("13 sign-in timeout via server status poll shows the stopped summary", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ extension: true });
  try {
    const page = s.page;
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    await expect(page.getByRole("button", { name: "Pull from T-Tag" })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect.poll(() => Number(sql(`SELECT count(*) FROM fleet.ttag_pull_runs WHERE status = 'waiting_sign_in'`))).toBe(1);
    sql(`UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '11 minutes' WHERE status = 'waiting_sign_in'`);
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 35_000 });
    const dlg = topPopup(page);
    await expect(dlg.getByText("Pull stopped: T-Tag sign-in wasn't finished.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Pull again" })).toBeVisible();
    await look(page, ti, "13-sign-in-timeout", "13-timeout");
  } finally { await s.close(); }
});

test("14 problem wording and actions: signed out, site down, changed, old, paused, limits", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    await mockBridge(page);
    let start: unknown = fakeStart();
    const status = statusPayload();
    await mockStatus(page, status);
    await mockStart(page, () => start);
    const expectSummary = async (summary: Record<string, unknown>, title: string, body: string, action: string) => {
      await openTagInventory(page);
      await page.getByRole("button", { name: "Pull from T-Tag" }).click();
      await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
      await postResult(page, summary);
      const dlg = topPopup(page);
      await expect(dlg.getByRole("heading", { name: title }).last()).toBeVisible();
      await expect(dlg.getByText(body, { exact: true })).toBeVisible();
      if (action === "Pull again") {
        await expect(dlg.getByRole("button", { name: "Pull again" })).toBeVisible();
        start = fakeStart();
        await dlg.getByRole("button", { name: "Pull again" }).click();
        await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
      } else { await expect(dlg.getByRole("button", { name: action })).toBeVisible(); }
    };
    await expectSummary(fakeSummary({ status: "failed", stopReason: "signed_out", unfinishedDays: [{ tagNumber: "DEMO101", days: ["2026-12-19"] }] }), "Signed out of T-Tag", "T-Tag signed you out. Finished days are saved.", "Pull again");
    await expectSummary(fakeSummary({ status: "failed", stopReason: "site_down" }), "T-Tag isn't answering", "T-Tag isn't answering. Try again later.", "Close");
    await expectSummary(fakeSummary({ status: "failed", stopReason: "site_changed" }), "T-Tag website changed", "T-Tag has changed its website, so Roam can't read it right now. Use Import tags / statement CSV for now.", "Close");
    start = { __status: 426, body: { code: "TTAG_EXTENSION_TOO_OLD", message: "Update the Roam extension to keep pulling.", minExtensionVersion: "2.0.0" } };
    await openTagInventory(page);
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    let dlg = topPopup(page);
    await expect(dlg.getByRole("heading", { name: "Update the Roam extension" }).last()).toBeVisible();
    await expect(dlg.getByText("Update the Roam extension to keep pulling.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("link", { name: "Update" })).toHaveAttribute("href", /chromewebstore/);
    start = { __status: 409, body: { code: "TTAG_PULL_PAUSED", message: "T-Tag pulls are paused right now." } };
    await openTagInventory(page);
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    dlg = topPopup(page);
    await expect(dlg.getByRole("heading", { name: "T-Tag pulls are paused" }).last()).toBeVisible();
    await expect(dlg.getByText("T-Tag pulls are paused right now.", { exact: true })).toBeVisible();
    const limitCases: Array<[string, RegExp]> = [
      ["gap", /Pulls need a gap between them/],
      ["day", /You've used today's pulls/],
      ["week", /You've used this week's pulls/],
      ["month", /You've used this month's pulls/],
      ["global_hour", /Too many fleets are pulling right now/],
      ["global_running", /Too many fleets are pulling right now/],
    ];
    for (const [reason, text] of limitCases) {
      start = { __status: 429, body: { code: "TTAG_PULL_LIMIT", message: "limit", reason, nextAllowedAt: "2026-12-20T16:40:00Z" } };
      await openTagInventory(page);
      await page.getByRole("button", { name: "Pull from T-Tag" }).click();
      dlg = topPopup(page);
      await expect(dlg.getByRole("heading", { name: "Pull limit reached" }).last()).toBeVisible();
      await expect(dlg.getByText(text)).toBeVisible();
      await expect(dlg.getByText(/11:40 AM/)).toBeVisible();
    }
    await look(page, ti, "14-limit-problem", "14-limit");
  } finally { await s.close(); }
});

test("15 Escape/outside do not close progress; other pop-ups close and return focus", async ({}, ti) => {
  resetTtag();
  const noExt = await newSession({ state: "owner" });
  try {
    const page = noExt.page;
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await pull.click();
    await expect(topPopup(page).getByRole("heading", { name: "Get the Roam extension" }).last()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popupCount(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim())).toBe("Pull from T-Tag");
    await pull.click();
    await expect(topPopup(page).getByRole("heading", { name: "Get the Roam extension" }).last()).toBeVisible();
    await page.mouse.click(20, 200);
    await expect(popupCount(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim())).toBe("Pull from T-Tag");
  } finally { await noExt.close(); }
  const fake = await newSession({ state: "owner" });
  try {
    const page = fake.page;
    await startMockedPull(page);
    const dlg = topPopup(page);
    await page.keyboard.press("Escape");
    await expect(dlg).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dlg).toBeVisible();
    await look(page, ti, "15-progress-locked", "15-progress");
  } finally { await fake.close(); }
});

test("16 after a pull: balances, pulled-up-to, low/unknown counts, Export CSV columns", async ({}, ti) => {
  resetTtag({ balances: true });
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    await mockStatus(page, statusPayload({ tags: [
      { id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: 100, providerBalanceDate: "2026-12-20T16:41:00Z", pulledUpTo: "2026-12-19" },
      { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", pulledUpTo: "2026-12-19" },
    ] }));
    // Make DEMO101 low and DEMO102 fresh; both are T-Tag balances, so Unknown is 0.
    sql(`UPDATE fleet.toll_tags SET payload_json = jsonb_set(jsonb_set(payload_json, '{providerBalance}', '100'), '{providerBalanceDate}', '"2026-12-20T16:41:00-05:00"') WHERE id = 'ttag-e2e-demo101';
         UPDATE fleet.toll_tags SET payload_json = jsonb_set(jsonb_set(payload_json, '{providerBalance}', '845'), '{providerBalanceDate}', '"2026-12-20T14:05:00-05:00"') WHERE id = 'ttag-e2e-demo102';`);
    await openTagInventory(page);
    await expect(page.locator("tbody tr")).toHaveCount(2, { timeout: 30_000 });
    await page.getByRole("columnheader", { name: "T-Tag balance" }).scrollIntoViewIfNeeded();
    await expect(page.getByText("J$100", { exact: true })).toBeVisible();
    await expect(page.getByText("J$845", { exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "T-Tag balance" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Pulled up to" })).toBeVisible();
    await expect(page.getByText("Sat 19 Dec", { exact: true }).first()).toBeVisible();
    const cards = await page.evaluate(() => {
      const labels = [...document.querySelectorAll("p")];
      const read = (name: string) => {
        const p = labels.find((el) => el.textContent?.trim() === name);
        return p?.parentElement?.innerText.replace(/\s+/g, " ").trim() ?? "";
      };
      return { low: read("Low balance"), unknown: read("Unknown balance") };
    });
    expect(cards.low).toContain("1");
    expect(cards.unknown).toContain("0");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const path = await download.path();
    expect(path).toBeTruthy();
    const csv = readFileSync(path!, "utf8");
    const header = csv.split(/\r?\n/)[0];
    expect(header).toContain('"T-Tag balance","Pulled up to"');
    expect(csv).toContain('"DEMO101"');
    expect(csv).toContain('"100"');
    await look(page, ti, "16-balances-columns", "16-balances");
  } finally { await s.close(); }
});

test("17 two people at once: second sees Pull running, started by …", async ({}, ti) => {
  resetTtag();
  sql(`INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, started_at, last_activity_at, status, extension_version, ticket_hash, ticket_expires_at, ticket_targets)
       VALUES ('${FAKE_RUN}', ${q(ORG)}, ${q(OWNER)}, now(), now(), 'waiting_sign_in', '1.0.0', 'e2e-active-ticket-hash', now() + interval '30 minutes', '[]');`);
  const s = await newSession({ state: "manager" });
  try {
    await openTagInventory(s.page);
    await expect(s.page.getByRole("button", { name: "Pull from T-Tag" })).toBeDisabled();
    await expect(s.page.getByText(/Pull running, started by Marcia Henry \(Test Owner\) at /)).toBeVisible();
    await look(s.page, ti, "17-running", "17-running");
  } finally { await s.close(); }
});

test("18 only Roam tags are read; account-only tags are never saved", async ({}, ti) => {
  resetTtag();
  const started = new Date().toISOString();
  const s = await newSession({ extension: true });
  try {
    const page = s.page;
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    await expect(page.getByRole("button", { name: "Pull from T-Tag" })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    await expect.poll(() => s.ctx.pages().some((p) => p.url().startsWith("http://localhost:5185"))).toBe(true);
    const tagPage = s.ctx.pages().find((p) => p.url().startsWith("http://localhost:5185"))!;
    await tagPage.locator('input[name="email"]').fill("madeup@local.test");
    await tagPage.locator('input[name="password"]').fill("madeup-password");
    await tagPage.locator("#fake-robot").click();
    await tagPage.getByRole("button", { name: "Sign in" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 120_000 });
    const dlg = topPopup(page);
    await expect(dlg.getByText("On your T-Tag account but not in Roam", { exact: true })).toBeVisible();
    await expect(dlg.getByText(/••••A303/)).toBeVisible();
    const events = await (await fetch("http://localhost:5185/__events")).json() as { events: Array<{ at: string; path: string }> };
    const history = events.events.filter((e) => e.at >= started && typeof e.path === "string" && e.path.startsWith("/transaction-history?"));
    const decoded = history.map((e) => {
      const pno = new URL(`http://x${e.path}`).searchParams.get("pno") ?? "";
      try { return Buffer.from(pno, "base64url").toString().split(":")[0]; } catch { return ""; }
    });
    expect(decoded).not.toContain("EXTRA303");
    expect(decoded.every((t) => ["DEMO101", "DEMO102", ""].includes(t))).toBe(true);
    expect(Number(sql(`SELECT count(*) FROM fleet.toll_tags WHERE organization_id = ${q(ORG)} AND tag_number = 'EXTRA303'`))).toBe(0);
    await look(page, ti, "18-account-only", "18-account-only");
  } finally { await s.close(); }
});

test("19 phone status card wording and T-Tag card lines", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner", phone: true });
  try {
    const page = s.page;
    let mode: "loading" | "error" | "ready" = "loading";
    const never = statusPayload({
      tags: [
        { id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: null, providerBalanceDate: null, pulledUpTo: null },
        { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: null, providerBalanceDate: null, pulledUpTo: null },
      ],
      fleetPulledUpTo: null,
    });
    const ready = statusPayload({ lastWeekReady: true });
    await mockStatus(page, async () => {
      if (mode === "error") return { __status: 500, body: { message: "Status unavailable" } };
      if (mode === "loading") { await new Promise((r) => setTimeout(r, 700)); return never; }
      return ready;
    });
    await openTagInventory(page);
    const help = () => page.getByRole("heading", { level: 1 }).getByRole("button", { name: "Tag Inventory" }).click();
    const shut = () => page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    const bell = page.getByRole("button", { name: /^Alerts/ });
    await help();
    await expect(page.getByText("Never pulled from T-Tag.", { exact: true })).toBeVisible();
    await shut();
    await expect(page.getByText(/T-Tag — · not pulled yet/).first()).toBeVisible();
    mode = "error";
    await page.reload();
    await bell.click();
    await expect(page.getByTestId("alerts-list").getByText("Couldn't load T-Tag status")).toBeVisible();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    mode = "ready";
    await retry.click();
    if (!(await page.getByTestId("alerts-list").getByText("Last week is ready to pull").isVisible().catch(() => false))) await bell.click();
    await expect(page.getByTestId("alerts-list").getByText("Last week is ready to pull")).toBeVisible();
    await expect(page.getByText(/T-Tag pulled up to Sat 19 Dec\./).first()).toBeVisible();
    await page.waitForTimeout(800); // the sheet is still sliding up
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("alerts-list")).toBeHidden();
    const cardLine = page.getByText(/T-Tag J\$2,179 · pulled up to Sat 19 Dec/).first();
    await cardLine.scrollIntoViewIfNeeded();
    await expect(cardLine).toBeVisible();
    await look(page, ti, "19-phone-card", "19-phone");
  } finally { await s.close(); }
});

test("20 phone More → Pull from T-Tag sheet; OK, X, swipe down, outside tap close", async ({}, ti) => {
  resetTtag({ balances: true });
  const s = await newSession({ state: "owner", phone: true });
  try {
    const page = s.page;
    await mockStatus(page, statusPayload());
    await openTagInventory(page);
    const more = page.getByRole("button", { name: "More Tag Inventory actions" });
    const openSheet = async () => {
      await more.click();
      const menu = topPopup(page);
      const first = menu.locator("li button").first();
      await expect(first).toContainText("Pull from T-Tag");
      await first.click();
      const dlg = topPopup(page);
      await expect(dlg.getByText("Pulling from T-Tag needs Chrome or Edge on a computer.", { exact: true })).toBeVisible();
      await expect(dlg.getByText(/••••O101/).first()).toBeVisible();
      return dlg;
    };
    let dlg = await openSheet();
    await look(page, ti, "20-phone-sheet", "20-phone-sheet");
    await dlg.getByRole("button", { name: "OK" }).click();
    await expect(popupCount(page)).toHaveCount(0);
    dlg = await openSheet();
    await dlg.getByRole("button", { name: "Close" }).click();
    await expect(popupCount(page)).toHaveCount(0);
    dlg = await openSheet();
    const box = await dlg.boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 18);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 120, { steps: 8 });
    await page.mouse.up();
    await expect(popupCount(page)).toHaveCount(0);
    dlg = await openSheet();
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter((a) => {
        const timing = a.effect?.getComputedTiming();
        return timing != null && Number.isFinite(timing.endTime);
      })
      .map((a) => a.finished.catch(() => {}))));
    await page.mouse.click(10, 80);
    await expect(popupCount(page)).toHaveCount(0);
  } finally { await s.close(); }
});

test("21 phones never start a pull", async () => {
  resetTtag({ balances: true });
  const s = await newSession({ state: "owner", phone: true });
  try {
    const page = s.page;
    await mockBridge(page);
    await page.addInitScript(() => {
      (window as unknown as { __ttagStarts: number }).__ttagStarts = 0;
      window.addEventListener("message", (event) => {
        const msg = event.data;
        if (event.source === window && event.origin === location.origin && msg?.channel === "roam-ttag" && msg.type === "ROAM_TTAG_START") {
          (window as unknown as { __ttagStarts: number }).__ttagStarts++;
        }
      });
    });
    let startCalls = 0;
    page.on("request", (r) => { if (r.url().includes("/toll/ttag/pull/start") && r.method() === "POST") startCalls++; });
    await mockStatus(page, statusPayload());
    await openTagInventory(page);
    await page.getByRole("button", { name: "More Tag Inventory actions" }).click();
    await topPopup(page).getByRole("button", { name: "Pull from T-Tag" }).click();
    await expect(page.getByText("Pulling from T-Tag needs Chrome or Edge on a computer.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __ttagStarts: number }).__ttagStarts)).toBe(0);
    expect(startCalls).toBe(0);
  } finally { await s.close(); }
});

test("22 week recon Tag account: not fully pulled desktop pulls/refreshes, phone opens sheet", async ({}, ti) => {
  resetTtag();
  const desktop = await newSession({ state: "owner" });
  try {
    const page = desktop.page;
    await mockBridge(page);
    const week = await firstOpenWeek(page);
    await mockRecon(page);
    const status = statusPayload({
      fleetPulledUpTo: addDays(week, -1),
      lastWeekStart: week, lastWeekEnd: addDays(week, 6), lastWeekReady: false,
      tags: [
        { id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: 2179, providerBalanceDate: "2026-12-20T16:41:00Z", pulledUpTo: addDays(week, -1) },
        { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", pulledUpTo: addDays(week, -1) },
      ],
    });
    const statusCalls = await mockStatus(page, status);
    await mockStart(page, fakeStart());
    await openReconTagStep(page, week);
    const row = page.getByTestId("recon-ttag-row");
    await expect(row.getByText(`T-Tag pulled up to ${dayLabel(addDays(week, -1))}.`, { exact: true })).toBeVisible();
    const pull = row.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled();
    const before = statusCalls();
    await pull.click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await postResult(page, fakeSummary({ runId: FAKE_RUN }));
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible();
    await expect.poll(statusCalls).toBeGreaterThan(before);
    await topPopup(page).getByRole("button", { name: "Done" }).click();
    await expect(row).toBeVisible();
    await look(page, ti, "22-recon-desktop", "22-recon-desktop");
  } finally { await desktop.close(); }
  const phone = await newSession({ state: "owner", phone: true });
  try {
    const page = phone.page;
    const week = await firstOpenWeek(page);
    await mockRecon(page);
    await mockStatus(page, statusPayload({
      fleetPulledUpTo: addDays(week, -1), lastWeekStart: week, lastWeekEnd: addDays(week, 6), lastWeekReady: false,
      tags: [
        { id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: 2179, providerBalanceDate: "2026-12-20T16:41:00Z", pulledUpTo: addDays(week, -1) },
        { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", pulledUpTo: addDays(week, -1) },
      ],
    }));
    let starts = 0;
    page.on("request", (r) => { if (r.url().includes("/toll/ttag/pull/start")) starts++; });
    await openReconTagStep(page, week);
    const pull = page.getByTestId("recon-ttag-row").getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled();
    await pull.click();
    await expect(page.getByText("Pulling from T-Tag needs Chrome or Edge on a computer.", { exact: true })).toBeVisible();
    expect(starts).toBe(0);
    await look(page, ti, "22-recon-phone-sheet", "22-recon-phone");
  } finally { await phone.close(); }
});

test("23 week recon fully pulled: line only, no Pull button", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    const week = await firstOpenWeek(page);
    await mockRecon(page, () => "closed");
    const sunday = addDays(week, 6);
    await mockStatus(page, statusPayload({
      fleetPulledUpTo: sunday, lastWeekStart: week, lastWeekEnd: sunday, lastWeekReady: false,
      tags: [
        { id: "ttag-e2e-demo101", tagNumber: "DEMO101", tagName: "Demo Compact", providerBalance: 2179, providerBalanceDate: "2026-12-20T16:41:00Z", pulledUpTo: sunday },
        { id: "ttag-e2e-demo102", tagNumber: "DEMO102", tagName: "Demo Wagon", providerBalance: 845, providerBalanceDate: "2026-12-20T14:05:00Z", pulledUpTo: sunday },
      ],
      buttonState: { canPull: false, hidden: false, disabledReason: null, nextAllowedAt: null, running: null },
    }));
    await openReconTagStep(page, week);
    const row = page.getByTestId("recon-ttag-row");
    await expect(row.getByText(`T-Tag pulled up to ${dayLabel(sunday)}.`, { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Pull from T-Tag" })).toHaveCount(0);
    await look(page, ti, "23-fully-pulled", "23-fully-pulled");
  } finally { await s.close(); }
});

test("24 T-Tag balance beside the week: not Sunday's yet, matches, off, unknown", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    const week = await firstOpenWeek(page);
    await mockRecon(page, () => "closed");
    const sunday = addDays(week, 6);
    const monday = addDays(week, 7);
    await mockStatus(page, statusPayload({
      fleetPulledUpTo: sunday, lastWeekStart: week, lastWeekEnd: sunday, lastWeekReady: false,
      buttonState: { canPull: true, hidden: false, disabledReason: null, nextAllowedAt: null, running: null },
    }));
    // Roam's own worked-out balance, straight from the step, so the T-Tag figure can be set against it.
    let expected = 0;
    let hasPrior = false;
    page.on("response", async (r) => {
      if (!/tag-account/.test(r.url()) || !r.ok()) return;
      const j = await r.json().catch(() => null);
      const d = j?.data ?? j?.rollForward ?? j;
      if (typeof d?.expectedClosingMinor === "number") { expected = d.expectedClosingMinor; hasPrior = d.priorWeekKey != null || d.openingReset != null; }
    });
    const readAt = new Date(Date.parse(`${monday}T05:00:00Z`) + 22.9 * 3_600_000).toISOString();
    let answer: unknown = { balanceMinor: 243900, readAt, complete: false, missingFrom: monday, weekEndMinor: 243900 };
    let fail = false;
    await page.route("**/rest/v1/rpc/toll_v2_ttag_balance_at_week_end", (r) =>
      fail ? r.fulfill({ status: 500, json: { message: "down" } }) : r.fulfill({ json: answer }));
    const note = page.getByTestId("recon-ttag-says");
    const row = page.getByTestId("recon-ttag-row");

    await openReconTagStep(page, week);
    await expect(note).toContainText("T-Tag showed J$2,439 (");
    await expect(note).toContainText(`Tolls after ${dayLabel(sunday)} are already taken off that. Pull again`);
    await expect(row.getByRole("button", { name: "Pull from T-Tag" })).toBeVisible();
    await look(page, ti, "24a-recon-monday-balance", "24-recon-says");

    await expect.poll(() => expected).not.toBe(0);
    answer = { balanceMinor: 243900, readAt, complete: true, missingFrom: null, weekEndMinor: expected };
    await openReconTagStep(page, week);
    await expect(note).toContainText(hasPrior ? "T-Tag matches: " : "T-Tag had ");
    await expect(row.getByRole("button", { name: "Pull from T-Tag" })).toHaveCount(0);
    await look(page, ti, "24b-recon-matches", "24-recon-says");

    if (hasPrior) {
      answer = { balanceMinor: 243900, readAt, complete: true, missingFrom: null, weekEndMinor: expected - 95000 };
      await openReconTagStep(page, week);
      await expect(note).toContainText("That's J$950 less than Roam worked out.");
      await look(page, ti, "24c-recon-differs", "24-recon-says");
    }

    // The longest wording fits a phone and a tablet.
    answer = { balanceMinor: 243900, readAt, complete: false, missingFrom: monday, weekEndMinor: 243900 };
    for (const [name, size] of [["phone", PHONE], ["tablet", { width: 820, height: 1180 }]] as const) {
      await page.setViewportSize(size);
      await openReconTagStep(page, week);
      await expect(note).toContainText("T-Tag showed J$2,439 (");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await look(page, ti, `24d-recon-monday-${name}`, `24-recon-${name}`);
    }
    await page.setViewportSize(DESKTOP);

    answer = null;
    await openReconTagStep(page, week);
    await expect(row).toBeVisible();
    await expect(note).toHaveCount(0);
    fail = true;
    await openReconTagStep(page, week);
    await expect(row).toBeVisible();
    await expect(note).toHaveCount(0);
    await expect(page.locator("#tag-statement-closing, [data-testid='tag-confirm-card']").first()).toBeVisible();
    // The real read answers a signed-in owner.
    await page.unroute("**/rest/v1/rpc/toll_v2_ttag_balance_at_week_end");
    const real = page.waitForResponse("**/rest/v1/rpc/toll_v2_ttag_balance_at_week_end");
    await openReconTagStep(page, week);
    expect((await real).status()).toBe(200);
  } finally { await s.close(); }
});

test("25 Fleet Admin T-Tag pulls card loads saved numbers, switch, day, time, version", async ({}, ti) => {
  resetSettings();
  sql(`DELETE FROM fleet.ttag_pull_days; DELETE FROM fleet.ttag_pull_runs;`);
  const s = await newSession({ state: "admin" });
  try {
    const page = s.page;
    await openAdminTolls(page);
    const sw = page.getByRole("switch", { name: "Allow T-Tag pulls" });
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("combobox", { name: "Weekly pull opens on" })).toHaveValue("1");
    await expect(page.getByLabel("Weekly pull opens at")).toHaveValue("06:00");
    for (const [id, value] of Object.entries({
      "ttag-minGapMinutes": "60", "ttag-maxPerDay": "3", "ttag-maxPerWeek": "10", "ttag-maxPerMonth": "25",
      "ttag-maxPagesPerPull": "120", "ttag-maxStartsPerHour": "10", "ttag-maxRunning": "3", "ttag-min-version": "1.0.0",
    })) await expect(page.locator(`#${id}`)).toHaveValue(value);
    await expect(page.getByTestId("ttag-pull-log").getByText("No pulls yet.", { exact: true })).toBeVisible();
    await look(page, ti, "25-admin-card", "25-admin-card");
  } finally { await s.close(); }
});

test("26 admin validation: whole numbers, per-day/week/month order, time and version; typed values kept", async ({}, ti) => {
  resetSettings();
  sql(`DELETE FROM fleet.ttag_pull_days; DELETE FROM fleet.ttag_pull_runs;`);
  const s = await newSession({ state: "admin" });
  try {
    const page = s.page;
    await openAdminTolls(page);
    const save = page.getByRole("button", { name: "Save T-Tag pulls" });
    await page.locator("#ttag-maxPerDay").fill("0");
    await save.click();
    await expect(page.locator("#ttag-maxPerDay-err")).toHaveText("Enter a whole number above 0.");
    await expect(page.locator("#ttag-maxPerDay")).toHaveValue("0");
    await page.locator("#ttag-maxPerDay").fill("12");
    await save.click();
    await expect(page.locator("#ttag-maxPerWeek-err")).toHaveText("Per week must be at least 12.");
    await expect(page.locator("#ttag-maxPerDay")).toHaveValue("12");
    await expect(page.locator("#ttag-maxPerWeek")).toHaveValue("10");
    await page.locator("#ttag-maxPerWeek").fill("12");
    await page.locator("#ttag-maxPerMonth").fill("9");
    await save.click();
    await expect(page.locator("#ttag-maxPerMonth-err")).toHaveText("Per month must be at least 12.");
    await expect(page.locator("#ttag-maxPerMonth")).toHaveValue("9");
    await page.locator("#ttag-maxPerMonth").fill("25");
    await page.getByLabel("Weekly pull opens at").fill("");
    await save.click();
    await expect(page.getByText("Use a time like 06:00.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Weekly pull opens at")).toHaveValue("");
    await page.locator("#ttag-min-version").fill("1.2");
    await save.click();
    await expect(page.getByText("Use a version like 1.2.0.", { exact: true })).toBeVisible();
    await expect(page.locator("#ttag-min-version")).toHaveValue("1.2");
    await expect(page.locator("#ttag-maxPerDay")).toHaveValue("12");
    await expect(page.locator("#ttag-maxPerWeek")).toHaveValue("12");
    expect(Number(sql(`SELECT max_per_day FROM toll.ttag_pull_settings`))).toBe(3);
    await look(page, ti, "26-admin-validation", "26-validation");
  } finally { await s.close(); }
});

test("27 admin save: toast, audit entry, changed limit changes what fleets can do", async ({}, ti) => {
  resetTtag();
  sql(`UPDATE toll.ttag_pull_settings SET max_per_day = 3, max_per_week = 10, max_per_month = 25, min_gap_minutes = 60;`);
  const s = await newSession({ state: "admin" });
  try {
    const page = s.page;
    await openAdminTolls(page);
    await page.locator("#ttag-maxPerDay").fill("1");
    await page.getByRole("button", { name: "Save T-Tag pulls" }).click();
    await expect(page.getByText("T-Tag pulls saved", { exact: true })).toBeVisible();
    expect(Number(sql(`SELECT max_per_day FROM toll.ttag_pull_settings`))).toBe(1);
    const audit = Number(sql(`SELECT count(*) FROM platform.admin_audit_log WHERE action = 'toll_platform_ttag_pull_save'`));
    expect(audit).toBeGreaterThan(0);
    const first = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`));
    expect(first.ok).toBe(true);
    sql(`SELECT public.ttag_pull_stop(${q(first.runId)}::uuid, ${q(OWNER)}::uuid); UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours' WHERE id = ${q(first.runId)}::uuid;`);
    const second = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`));
    expect(second.ok).toBe(false);
    expect(second.code).toBe("LIMIT");
    expect(second.reason).toBe("day");
    await look(page, ti, "27-admin-save", "27-saved");
  } finally { await s.close(); }
});

test("28 admin save failure shows error toast with working Try again", async ({}, ti) => {
  resetSettings();
  const s = await newSession({ state: "admin" });
  try {
    const page = s.page;
    let fail = true;
    let puts = 0;
    await page.route("**/fleet-core/fleet-admin/ttag-pull", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      puts++;
      if (fail) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Save failed" }) });
      return route.continue();
    });
    await openAdminTolls(page);
    await page.locator("#ttag-maxPerDay").fill("4");
    await page.getByRole("button", { name: "Save T-Tag pulls" }).click();
    await expect(page.getByText("Couldn't save T-Tag pulls. Try again.", { exact: true })).toBeVisible();
    const retry = page.getByRole("button", { name: "Try again" }).last();
    await expect(retry).toBeVisible();
    expect(puts).toBe(1);
    fail = false;
    await retry.click();
    await expect(page.getByText("T-Tag pulls saved", { exact: true })).toBeVisible();
    expect(puts).toBe(2);
    expect(Number(sql(`SELECT max_per_day FROM toll.ttag_pull_settings`))).toBe(4);
  } finally { await s.close(); }
});

test("29 switch off stops new pulls and stops a running pull after its current page", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ state: "admin" });
  try {
    const page = s.page;
    await openAdminTolls(page);
    const sw = page.getByRole("switch", { name: "Allow T-Tag pulls" });
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "Save T-Tag pulls" }).click();
    await expect(page.getByText("T-Tag pulls saved", { exact: true })).toBeVisible();
    const refused = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`));
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe("PAUSED");
    sql(`UPDATE toll.ttag_pull_settings SET enabled = true WHERE id = 1`);
    const started = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`));
    expect(started.ok).toBe(true);
    sql(`UPDATE toll.ttag_pull_settings SET enabled = false WHERE id = 1`);
    const noted = JSON.parse(sql(`SELECT public.ttag_pull_note_page(${q(started.ticket)}, 'tags')::text`));
    expect(noted.ok).toBe(true);
    expect(noted.stop).toBe(true);
    expect(noted.stopReason).toBe("paused");
    expect(sql(`SELECT status || '|' || stop_reason FROM fleet.ttag_pull_runs WHERE id = ${q(started.runId)}::uuid`)).toBe("stopped|paused");
    await look(page, ti, "29-switch-off", "29-switch-off");
  } finally {
    resetSettings();
    await s.close();
  }
});

test("30 pull log: empty, couldn't load + retry, newest first, paging, result chips", async ({}, ti) => {
  resetSettings();
  sql(`DELETE FROM fleet.ttag_pull_days; DELETE FROM fleet.ttag_pull_runs;`);
  const s = await newSession({ state: "admin" });
  try {
    const page = s.page;
    await openAdminTolls(page);
    await expect(page.getByTestId("ttag-pull-log")).toContainText("No pulls yet.");
    let failLog = true;
    await page.route("**/fleet-core/fleet-admin/ttag-pull/log*", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      if (failLog) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Log failed" }) });
      return route.continue();
    });
    await openAdminTolls(page);
    await expect(page.getByTestId("ttag-pull-log").getByText("Couldn't load the pull log", { exact: true })).toBeVisible();
    failLog = false;
    await page.getByTestId("ttag-pull-log").getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("ttag-pull-log").getByText("No pulls yet.", { exact: true })).toBeVisible();
    const rows: string[] = [];
    for (let i = 1; i <= 12; i++) {
      const hour = 21 - i;
      const stamp = `2026-12-19T${String(hour).padStart(2, "0")}:00:00Z`;
      const status = i % 3 === 1 ? ["done", "NULL"] : i % 3 === 2 ? ["stopped", "'cancelled'"] : ["failed", "'site_down'"];
      rows.push(`('e2e10000-0000-4000-8000-${String(i).padStart(12, "0")}', ${q(ORG)}, ${q(OWNER)}, '${stamp}', '${stamp}'::timestamptz + interval '2 minutes', ${q(status[0])}, ${status[1]}, '1.0.0', 'e2e-log-ticket-${i}', now() + interval '1 day', '[]')`);
    }
    sql(`INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, started_at, finished_at, status, stop_reason, extension_version, ticket_hash, ticket_expires_at, ticket_targets) VALUES ${rows.join(",")};`);
    await openAdminTolls(page);
    const log = page.getByTestId("ttag-pull-log");
    await expect(log.getByRole("row").nth(1)).toContainText("3:00 PM");
    await expect(log.getByText(/^1–5( of \d+)?$/)).toBeVisible();
    await expect(log.getByRole("button", { name: "Previous" })).toBeDisabled();
    await expect(log.getByRole("button", { name: "Next" })).toBeEnabled();
    for (const chip of ["Done", "Stopped", "Failed"]) await expect(log.getByText(chip, { exact: true }).first()).toBeVisible();
    await log.getByRole("button", { name: "Next" }).click();
    await expect(log.getByText(/^6–10(?: of \d+)?$/)).toBeVisible();
    await expect(log.getByRole("button", { name: "Previous" })).toBeEnabled();
    await log.getByRole("button", { name: "Next" }).click();
    await expect(log.getByText(/^11–12(?: of \d+)?$/)).toBeVisible();
    await expect(log.getByRole("button", { name: "Next" })).toBeDisabled();
    await log.getByRole("button", { name: "Previous" }).click();
    await expect(log.getByText(/^6–10(?: of \d+)?$/)).toBeVisible();
    await look(page, ti, "30-pull-log", "30-pull-log");
  } finally { await s.close(); }
});

test("31 non-staff cannot open Fleet Admin T-Tag routes (403)", async () => {
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    await openTagInventory(page);
    const token = await page.evaluate(() => {
      const visit = (value: unknown): string | null => {
        if (!value || typeof value !== "object") return null;
        const obj = value as Record<string, unknown>;
        if (typeof obj.access_token === "string") return obj.access_token;
        for (const child of Object.values(obj)) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      for (const value of Object.values(localStorage)) {
        try { const found = visit(JSON.parse(value)); if (found) return found; } catch { /* not JSON */ }
      }
      return "";
    });
    expect(token.length).toBeGreaterThan(20);
    const headers = { Authorization: `Bearer ${token}`, apikey: envKey() };
    const settings = await fetch(`${FUNCTIONS}/fleet-core/fleet-admin/ttag-pull`, { headers });
    expect(settings.status).toBe(403);
    const log = await fetch(`${FUNCTIONS}/fleet-core/fleet-admin/ttag-pull/log?limit=5`, { headers });
    expect(log.status).toBe(403);
    const put = await fetch(`${FUNCTIONS}/fleet-core/fleet-admin/ttag-pull`, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({}) });
    expect(put.status).toBe(403);
  } finally { await s.close(); }
});

test("32 coming back: sign out/in, reopen, already signed in; mid-way run ends via status poll", async ({}, ti) => {
  resetTtag({ balances: true });
  const first = await newSession({ state: "owner" });
  try {
    const page = first.page;
    await openTagInventory(page);
    // The made-up pull ends three days ago.
    const pulledDay = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${addDays(jamaicaToday(), -3)}T12:00:00Z`)).replace(",", "");
    const check = async () => {
      await expect(page.getByText(new RegExp(`T-Tag pulled up to ${pulledDay}\\.`)).first()).toBeVisible();
      await expect(page.locator("tbody tr")).toHaveCount(2, { timeout: 30_000 });
      await page.getByRole("columnheader", { name: "T-Tag balance" }).scrollIntoViewIfNeeded();
      await expect(page.getByRole("columnheader", { name: "T-Tag balance" })).toBeVisible();
      await expect(page.getByText("J$2,179", { exact: true })).toBeVisible();
      await expect(page.getByText("J$845", { exact: true })).toBeVisible();
    };
    await check();
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await page.locator("#email").waitFor({ timeout: 30_000 });
    // The sign-in page shows before the server has answered the log out.
    await page.waitForFunction(() => !Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k)));
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    await check();
    await page.reload();
    await page.getByRole("heading", { name: "Tag Inventory" }).waitFor();
    await check();
    await look(page, ti, "32-returning", "32-returning");
  } finally { await first.close(); }

  resetTtag();
  const ext = await newSession({ extension: true });
  try {
    const page = ext.page;
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    await expect(page.getByRole("button", { name: "Pull from T-Tag" })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect.poll(() => Number(sql(`SELECT count(*) FROM fleet.ttag_pull_runs WHERE status = 'waiting_sign_in'`))).toBe(1);
    sql(`UPDATE fleet.ttag_pull_runs SET status = 'reading', started_at = now() - interval '16 minutes', last_activity_at = now() - interval '16 minutes' WHERE status = 'waiting_sign_in'`);
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 35_000 });
    const dlg = topPopup(page);
    await expect(dlg.getByText("Pull stopped: The T-Tag tab stopped answering.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Pull again" })).toBeVisible();
    await look(page, ti, "32-status-poll-summary", "32-poll");
  } finally { await ext.close(); }
});

test("33 ticket security: own run/org, 30-minute expiry, single use; no password/cookie leak", async ({}, ti) => {
  resetTtag();
  const start = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`));
  expect(start.ok).toBe(true);
  const lifetime = Date.parse(start.expiresAt) - Date.now();
  expect(lifetime).toBeGreaterThan(25 * 60_000);
  expect(lifetime).toBeLessThanOrEqual(31 * 60_000);
  const headers = { "Content-Type": "application/json", apikey: envKey(), "X-TTag-Pull-Ticket": start.ticket };
  const stateRes = await fetch(`${FUNCTIONS}/fleet-toll/toll/ttag/pull/state`, { headers });
  expect(stateRes.status).toBe(200);
  const stateBody = await stateRes.json();
  expect(stateBody.runId).toBe(start.runId);
  const pageRes = await fetch(`${FUNCTIONS}/fleet-toll/toll/ttag/pull/page`, { method: "POST", headers, body: JSON.stringify({ pageKey: "tags" }) });
  expect(pageRes.status).toBe(200);
  const outside = await fetch(`${FUNCTIONS}/fleet-toll/toll/ttag/pull/rows`, {
    method: "POST", headers,
    body: JSON.stringify({ kind: "day", tagNumber: "EXTRA303", day: start.tags[0].days[0], rows: [] }),
  });
  expect(outside.status).toBe(403);
  sql(`UPDATE fleet.ttag_pull_runs SET ticket_expires_at = now() - interval '1 minute' WHERE id = ${q(start.runId)}::uuid`);
  const expired = await fetch(`${FUNCTIONS}/fleet-toll/toll/ttag/pull/page`, { method: "POST", headers, body: JSON.stringify({ pageKey: "history-base" }) });
  expect(expired.status).toBe(403);
  expect((await expired.json()).code).toBe("TICKET_EXPIRED");
  expect(sql(`SELECT status || '|' || stop_reason FROM fleet.ttag_pull_runs WHERE id = ${q(start.runId)}::uuid`)).toBe("stopped|ticket_expired");
  sql(`UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours' WHERE id = ${q(start.runId)}::uuid`);
  const second = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`));
  expect(second.ok).toBe(true);
  const headers2 = { "Content-Type": "application/json", apikey: envKey(), "X-TTag-Pull-Ticket": second.ticket };
  const finished = await fetch(`${FUNCTIONS}/fleet-toll/toll/ttag/pull/finish`, {
    method: "POST", headers: headers2,
    body: JSON.stringify({ status: "stopped", reason: "cancelled", accountTags: null }),
  });
  expect(finished.status).toBe(200);
  const reused = await fetch(`${FUNCTIONS}/fleet-toll/toll/ttag/pull/page`, { method: "POST", headers: headers2, body: JSON.stringify({ pageKey: "tags" }) });
  expect(reused.status).toBe(403);
  expect((await reused.json()).code).toBe("TICKET_INVALID");

  // Real browser pull: Roam-bound traffic and extension storage contain no T-Tag password or cookie.
  resetTtag({ tags: ["demo101"], seedDayOffset: 2 });
  const s = await newSession({ extension: true });
  const roamRequests: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
  try {
    const page = s.page;
    s.ctx.on("request", (req) => {
      if (req.url().startsWith(`${FUNCTIONS}/fleet-toll/`)) {
        roamRequests.push({ url: req.url(), body: req.postData() ?? "", headers: req.headers() });
      }
    });
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    await expect(page.getByRole("button", { name: "Pull from T-Tag" })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole("button", { name: "Pull from T-Tag" }).click();
    await expect.poll(() => s.ctx.pages().some((p) => p.url().startsWith("http://localhost:5185"))).toBe(true);
    const tagPage = s.ctx.pages().find((p) => p.url().startsWith("http://localhost:5185"))!;
    await tagPage.locator('input[name="email"]').fill("madeup@local.test");
    await tagPage.locator('input[name="password"]').fill("madeup-password");
    await tagPage.locator("#fake-robot").click();
    await tagPage.getByRole("button", { name: "Sign in" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 120_000 });
    await expect.poll(() => roamRequests.some((r) => r.url.endsWith("/toll/ttag/pull/finish"))).toBe(true);
    const blob = roamRequests.map((r) => `${r.url}\n${r.body}\n${JSON.stringify(r.headers)}`).join("\n");
    expect(blob).not.toContain("madeup-password");
    expect(blob).not.toContain("fake_ttag_session");
    expect(blob).not.toContain("local-test-ok");
    const sw = s.ctx.serviceWorkers().find((w) => w.url().startsWith("chrome-extension://"));
    expect(sw).toBeTruthy();
    const stored = await sw!.evaluate(async () => ({
      session: await chrome.storage.session.get(null),
      local: await chrome.storage.local.get(null),
    }));
    expect(JSON.stringify(stored)).not.toContain("madeup-password");
    expect(JSON.stringify(stored)).not.toContain("fake_ttag_session");
    expect(JSON.stringify(stored)).not.toContain("local-test-ok");
    expect(Object.keys(stored.session)).toHaveLength(0);
    await look(page, ti, "33-extension-result", "33-extension");
  } finally { await s.close(); }
});

test("34 extension already mid-pull: says A pull is already running and creates no new run", async ({}, ti) => {
  resetTtag();
  const s = await newSession({ extension: true });
  let startRequests = 0;
  try {
    const page = s.page;
    page.on("request", (req) => {
      if (req.method() === "POST" && /\/toll\/ttag\/pull\/start(?:\?|$)/.test(req.url())) startRequests++;
    });
    await mockStatus(page, statusPayload());
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    await page.waitForFunction(() => Boolean(document.documentElement.dataset.roamTtagExtension));
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    const runCount = () => Number(sql(`SELECT count(*) FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)}`));
    const before = runCount();
    await pull.click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect.poll(() => s.ctx.pages().some((p) => p.url().startsWith("http://localhost:5185"))).toBe(true);
    await expect.poll(() => startRequests).toBe(1);
    expect(runCount()).toBe(before + 1);
    const runId = sql(`SELECT id FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`);
    expect(sql(`SELECT status FROM fleet.ttag_pull_runs WHERE id = ${q(runId)}::uuid`)).toBe("waiting_sign_in");

    // Leave the first pull waiting at T-Tag sign-in. Reloading Roam loses its local
    // progress pop-up, but the extension still owns that run.
    await openTagInventory(page);
    await page.waitForFunction(() => Boolean(document.documentElement.dataset.roamTtagExtension));
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    await pull.click();
    const dlg = topPopup(page);
    await expect(dlg.getByRole("heading", { name: "A pull is already running" }).last()).toBeVisible();
    await expect(dlg.getByText("The Roam extension is still busy with a pull in this browser. Finish it or stop it in the T-Tag tab, then pull again.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(popupCount(page).getByRole("heading", { name: "Pulling from T-Tag" })).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(startRequests).toBe(1);
    expect(runCount()).toBe(before + 1);
    expect(sql(`SELECT status FROM fleet.ttag_pull_runs WHERE id = ${q(runId)}::uuid`)).toBe("waiting_sign_in");
    await look(page, ti, "34-extension-busy", "34-extension-busy");
    await dlg.getByRole("button", { name: "Close" }).click();
    await expect(popupCount(page)).toHaveCount(0);
  } finally { await s.close(); }
});

test("35 extension refuses START: progress closes, The pull couldn't run, server run stopped", async ({}, ti) => {
  resetTtag();
  const s = await newSession();
  try {
    const page = s.page;
    await mockBridge(page, { failStart: true });
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    const runCount = () => Number(sql(`SELECT count(*) FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)}`));
    const before = runCount();
    await pull.click();
    const dlg = topPopup(page);
    await expect(dlg.getByRole("heading", { name: "The pull couldn't run" }).last()).toBeVisible({ timeout: 30_000 });
    await expect(dlg.getByText("The Roam extension couldn't run this pull. Finished days are saved. Try again.", { exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Pull again" })).toBeVisible();
    await expect(popupCount(page).getByRole("heading", { name: "Pulling from T-Tag" })).toHaveCount(0);
    expect(runCount()).toBe(before + 1);
    const runId = sql(`SELECT id FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`);
    expect(runId).toMatch(/^[0-9a-f-]{36}$/);
    await expect.poll(
      () => sql(`SELECT status || '|' || coalesce(stop_reason, '') FROM fleet.ttag_pull_runs WHERE id = ${q(runId)}::uuid`),
      { timeout: 15_000 },
    ).toBe("stopped|cancelled");
    await look(page, ti, "35-extension-failed", "35-extension-failed");
  } finally { await s.close(); }
});

test("36 real pull saves fleet rebates from page 1 and page 2, and reads an empty rebate page", async ({}, ti) => {
  test.setTimeout(300_000);
  resetTtag();
  const started = new Date().toISOString();
  const s = await newSession({ extension: true });
  try {
    const page = s.page;
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    await pull.click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect.poll(() => s.ctx.pages().some((p) => p.url().includes("localhost:5185/sign-in"))).toBe(true);
    const tagPage = s.ctx.pages().find((p) => p.url().includes("localhost:5185/sign-in"))!;
    await tagPage.locator('input[name="email"]').fill("madeup@local.test");
    await tagPage.locator('input[name="password"]').fill("madeup-password");
    await tagPage.locator("#fake-robot").click();
    await tagPage.getByRole("button", { name: "Sign in" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 180_000 });

    expect(sql(`SELECT count(*)::text || '|' || coalesce(sum(amount_minor),0)::text || '|' || count(*) FILTER (WHERE tag_account_id IS NOT NULL)::text FROM toll.tag_rebates WHERE organization_id = ${q(ORG)}`))
      .toBe("2|11700|2");
    expect(sql(`SELECT count(*)::text FROM toll.tag_rebates WHERE organization_id = ${q(ORG)} AND amount_minor = 7800 AND plaza_name = 'Virtual plaza' AND source_ref LIKE 'tagrebate:DEMO101|%|7800#%'`)).toBe("1");
    expect(sql(`SELECT rebates_new::text || '|' || rebates_duplicates::text || '|' || rebates_minor::text || '|' || topups_new::text FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`))
      .toBe("2|0|11700|3");

    const feed = await (await fetch("http://localhost:5185/__events")).json() as { events: Array<{ at: string; path: string }> };
    const rebatePaths = feed.events
      .filter((e) => e.at >= started && typeof e.path === "string" && e.path.startsWith("/transaction-history-rebate?"))
      .map((e) => e.path);
    const tagOf = (path: string) => {
      const pno = new URL(`http://x${path}`).searchParams.get("pno") ?? "";
      try { return Buffer.from(pno, "base64url").toString().split(":")[0]; } catch { return ""; }
    };
    const demo101 = rebatePaths.filter((p) => tagOf(p) === "DEMO101");
    const demo102 = rebatePaths.filter((p) => tagOf(p) === "DEMO102");
    expect(demo101.some((p) => !/[?&]page=/.test(p))).toBe(true);
    expect(demo101.some((p) => /[?&]page=2(?:&|$)/.test(p) && /[?&]trp=1(?:&|$)/.test(p))).toBe(true);
    expect(demo102.length).toBeGreaterThan(0);
    const cookie = { cookie: "fake_ttag_session=local-test-ok" };
    const emptyHtml = await (await fetch(`http://localhost:5185${demo102[0]}`, { headers: cookie })).text();
    expect(emptyHtml).toContain("No records found !");
    const page2Path = demo101.find((p) => /[?&]page=2(?:&|$)/.test(p))!;
    const page2Html = await (await fetch(`http://localhost:5185${page2Path}`, { headers: cookie })).text();
    expect(page2Html).toContain("JMD 78.00");
    await look(page, ti, "36-rebates-saved", "36-rebates-saved");
  } finally { await s.close(); }
});

test("37 second pull adds 0 new rebates; the same two are counted as duplicates", async ({}, ti) => {
  test.setTimeout(360_000);
  resetTtag();
  const s = await newSession({ extension: true });
  const runPull = async (first: boolean) => {
    const page = s.page;
    if (first) await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    await pull.click();
    await expect(topPopup(page).getByRole("heading", { name: "Pulling from T-Tag" }).last()).toBeVisible();
    await expect.poll(() => s.ctx.pages().some((p) => p.url().includes("localhost:5185/sign-in"))).toBe(true);
    const tagPage = s.ctx.pages().find((p) => p.url().includes("localhost:5185/sign-in"))!;
    await tagPage.locator('input[name="email"]').fill("madeup@local.test");
    await tagPage.locator('input[name="password"]').fill("madeup-password");
    await tagPage.locator("#fake-robot").click();
    await tagPage.getByRole("button", { name: "Sign in" }).click();
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 180_000 });
  };
  try {
    await runPull(true);
    expect(sql(`SELECT rebates_new::text FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`)).toBe("2");
    sql(`UPDATE fleet.ttag_pull_runs SET started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours' WHERE organization_id = ${q(ORG)}`);
    await topPopup(s.page).getByRole("button", { name: "Done" }).click();
    await expect(popupCount(s.page)).toHaveCount(0);
    await runPull(false);
    expect(sql(`SELECT rebates_new::text || '|' || rebates_duplicates::text || '|' || rebates_minor::text FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`))
      .toBe("0|2|0");
    expect(sql(`SELECT count(*)::text || '|' || coalesce(sum(amount_minor),0)::text FROM toll.tag_rebates WHERE organization_id = ${q(ORG)}`)).toBe("2|11700");
    await look(s.page, ti, "37-second-pull-rebate-duplicates", "37-rebate-dup");
  } finally { await s.close(); }
});

test("38 rebate page with no rows shows No records found !", async () => {
  const cookie = { cookie: "fake_ttag_session=local-test-ok" };
  const base = "http://localhost:5185/transaction-history-rebate";
  const html = await (await fetch(base, { headers: cookie })).text();
  expect(html).toContain("Product<br>Account Number");
  expect(html).toContain("Rebate Date &amp; Time");
  const pno = fakePnoFor(html, "DEMO102");
  const empty = await (await fetch(`${base}?pno=${encodeURIComponent(pno)}`, { headers: cookie })).text();
  expect(empty).toContain("No records found !");
  expect(empty).not.toContain("DEMO102</td><td>Virtual plaza");
});

test("39 rebate page 2 uses the select pager query and keeps the second row", async () => {
  const cookie = { cookie: "fake_ttag_session=local-test-ok" };
  const base = "http://localhost:5185/transaction-history-rebate";
  const html = await (await fetch(base, { headers: cookie })).text();
  const pno = fakePnoFor(html, "DEMO101");
  const first = await (await fetch(`${base}?pno=${encodeURIComponent(pno)}`, { headers: cookie })).text();
  expect(first).toContain("JMD 39.00");
  expect(first).toContain('id="rebateHistoryPaginations"');
  const second = await (await fetch(`${base}?pno=${encodeURIComponent(pno)}&trp=1&page=2`, { headers: cookie })).text();
  expect(second).toContain("JMD 78.00");
  expect(second).not.toContain("JMD 39.00");
});

test("40 recon tag-account roll ties when the weekly rebate is included", async () => {
  resetTtag();
  const s = await newSession({ state: "owner" });
  try {
    const page = s.page;
    await openTagInventory(page);
    const loginRes = await fetch(`${FUNCTIONS.replace(/\/functions\/v1$/, "")}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: envKey(), "Content-Type": "application/json" },
      body: JSON.stringify({
        email: logins.accounts.fleetOwner.email,
        password: logins.accounts.fleetOwner.password,
      }),
    });
    expect(loginRes.status).toBe(200);
    const token = String((await loginRes.json() as { access_token?: string }).access_token ?? "");
    expect(token.length).toBeGreaterThan(20);
    const week = sql(`SELECT week_key::text FROM recon.week_runs WHERE organization_id = ${q(ORG)} AND state <> 'closed' ORDER BY week_key DESC LIMIT 1`);
    expect(week).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    sql(`
      INSERT INTO toll.tag_accounts (organization_id, provider, account_ref, vehicle_id)
      VALUES (${q(ORG)}::uuid, 'transjam', 'DEMO101', 'tc_car_01')
      ON CONFLICT (organization_id, provider, account_ref) DO NOTHING;
      INSERT INTO toll.tag_rebates (
        organization_id, tag_account_id, amount_minor, rebated_at, week_key,
        plaza_name, source, source_ref
      )
      SELECT ${q(ORG)}::uuid, a.id, 3900,
             (${q(week)}::date + time '13:45') AT TIME ZONE 'America/Jamaica',
             ${q(week)}::date, 'Virtual plaza', 'ttag_portal', 'e2e-rebate-${week}'
      FROM toll.tag_accounts a
      WHERE a.organization_id = ${q(ORG)}::uuid AND a.provider = 'transjam' AND a.account_ref = 'DEMO101'
      LIMIT 1
      ON CONFLICT (organization_id, source_ref) DO NOTHING;
    `);
    const runRes = await fetch(`${FUNCTIONS}/fleet-core/recon/runs/rideshare/${week}`, { headers: apiHeaders(token) });
    expect(runRes.status).toBe(200);
    const runBody = await runRes.json() as { run?: { version?: number } };
    expect(runBody.run?.version).toBeGreaterThan(0);
    const rollUrl = `${FUNCTIONS}/fleet-core/recon/runs/rideshare/${week}/tag-account`;
    const before = await (await fetch(rollUrl, { headers: apiHeaders(token) })).json() as {
      rebatesMinor?: number; expectedClosingMinor?: number; topUpsMinor?: number; tagUsageMinor?: number; openingMinor?: number;
    };
    expect(before.rebatesMinor).toBe(3900);
    expect(before.expectedClosingMinor).toBe(
      Number(before.openingMinor) + Number(before.topUpsMinor) + 3900 - Number(before.tagUsageMinor),
    );
    const event = await fetch(`${FUNCTIONS}/fleet-core/recon/runs/rideshare/${week}/events`, {
      method: "POST", headers: apiHeaders(token),
      body: JSON.stringify({
        kind: "tag_account_statement_closing",
        payload: {
          statementClosingMinor: before.expectedClosingMinor,
          confirmedExpected: true,
          balanceUnknown: false,
        },
        expectedVersion: runBody.run?.version,
        reason: "E2E rebate roll tie",
      }),
    });
    expect(event.status).toBe(200);
    const after = await (await fetch(rollUrl, { headers: apiHeaders(token) })).json() as {
      rebatesMinor?: number; ties?: boolean; varianceMinor?: number | null;
    };
    expect(after.rebatesMinor).toBe(3900);
    expect(after.varianceMinor).toBe(0);
    expect(after.ties).toBe(true);
  } finally { await s.close(); }
});

test("41 saving a rebate changes no driver toll charge, driver allocation or settlement input", async () => {
  resetTtag();
  const tollDriverSql = `SELECT coalesce(sum(amount_minor),0)::text || '|' || count(*)::text FROM ledger.entries WHERE organization_id = ${q(ORG)} AND entry_type IN ('toll_charge','toll_charged_to_driver','toll_charge_reversed')`;
  const allocSql = `SELECT coalesce(sum(amount_minor),0)::text || '|' || count(*)::text FROM toll.allocations WHERE organization_id = ${q(ORG)} AND bearer = 'driver' AND reversed_by IS NULL`;
  const beforeDriver = sql(tollDriverSql);
  const beforeAlloc = sql(allocSql);
  const start = JSON.parse(sql(`SELECT public.ttag_pull_start(${q(ORG)}::uuid, ${q(OWNER)}::uuid, '1.0.0')::text`)) as { ok: boolean; ticket: string };
  expect(start.ok).toBe(true);
  sql(`
    SELECT public.ttag_pull_save_block(
      ${q(start.ticket)}, 'DEMO101', 217900, now(), '[]'::jsonb, '[]'::jsonb,
      '[{"source_ref":"tagrebate:DEMO101|2026-12-18T13:45|3900#e2e-driver","rebated_at":"2026-12-18T13:45:00-05:00","amount_minor":3900,"plaza_name":"Virtual plaza"}]'::jsonb
    );
    SELECT public.ttag_pull_finish(${q(start.ticket)}, 'stopped', 'cancelled', NULL);
  `);
  expect(sql(`SELECT count(*)::text FROM toll.tag_rebates WHERE organization_id = ${q(ORG)} AND source_ref = 'tagrebate:DEMO101|2026-12-18T13:45|3900#e2e-driver'`)).toBe("1");
  expect(sql(tollDriverSql)).toBe(beforeDriver);
  expect(sql(allocSql)).toBe(beforeAlloc);
});

const AGREE = /\/src\/agree\.html$/;
const onFakeTtag = (s: Session) => s.ctx.pages().find((p) => p.url().startsWith("http://localhost:5185"));
const agreePage = (s: Session) => s.ctx.pages().find((p) => AGREE.test(p.url()));

async function startPullOnTagPage(s: Session): Promise<void> {
  await signInFleet(s.page, logins.accounts.fleetOwner);
  await openTagInventory(s.page);
  const pull = s.page.getByRole("button", { name: "Pull from T-Tag" });
  await expect(pull).toBeEnabled({ timeout: 30_000 });
  await pull.click();
}

async function signInFakeTtag(s: Session): Promise<void> {
  await expect.poll(() => Boolean(onFakeTtag(s))).toBe(true);
  const tagPage = onFakeTtag(s)!;
  await tagPage.locator('input[name="email"]').fill("madeup@local.test");
  await tagPage.locator('input[name="password"]').fill("madeup-password");
  await tagPage.locator("#fake-robot").click();
  await tagPage.getByRole("button", { name: "Sign in" }).click();
}

test("42 not agreed yet: T-Tag stays closed until I agree, then the same pull finishes", async () => {
  resetTtag();
  const s = await newSession({ extension: true, notAgreed: true });
  try {
    await startPullOnTagPage(s);
    await expect.poll(() => Boolean(agreePage(s))).toBe(true);
    const agree = agreePage(s)!;
    await expect(agree.getByRole("heading", { name: "Let Roam read your T-Tag account?" })).toBeVisible();
    // Longer than Chrome lets an idle extension worker live.
    await s.page.waitForTimeout(35_000);
    expect(onFakeTtag(s)).toBeUndefined();
    await agree.getByRole("button", { name: "I agree" }).click();
    await signInFakeTtag(s);
    await expect(topPopup(s.page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 120_000 });
  } finally { await s.close(); }
});

test("43 No thanks: the pull ends, T-Tag never opens and nothing is saved", async () => {
  resetTtag();
  const s = await newSession({ extension: true, notAgreed: true });
  try {
    await startPullOnTagPage(s);
    await expect.poll(() => Boolean(agreePage(s))).toBe(true);
    const agree = agreePage(s)!;
    await agree.getByRole("button", { name: "No thanks" }).click();
    await expect(agree.getByRole("heading", { name: "Roam won't read your T-Tag account" })).toBeVisible();
    await expect.poll(() => sql(`SELECT status || '|' || pages_read FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`)).toBe("stopped|0");
    await expect(s.page.getByRole("heading", { name: "Pulling from T-Tag" })).toHaveCount(0);
    expect(onFakeTtag(s)).toBeUndefined();
    await agree.getByRole("button", { name: "See what Roam reads" }).click();
    await expect(agree.getByRole("button", { name: "I agree" })).toBeVisible();
  } finally { await s.close(); }
});

test("44 closed the question: Open T-Tag again brings the question back, not T-Tag", async () => {
  resetTtag();
  const s = await newSession({ extension: true, notAgreed: true });
  try {
    await startPullOnTagPage(s);
    await expect.poll(() => Boolean(agreePage(s))).toBe(true);
    await agreePage(s)!.close();
    await topPopup(s.page).getByRole("button", { name: "Open T-Tag again" }).click();
    await expect.poll(() => Boolean(agreePage(s))).toBe(true);
    expect(onFakeTtag(s)).toBeUndefined();
    await agreePage(s)!.getByRole("button", { name: "I agree" }).click();
    await expect.poll(() => Boolean(onFakeTtag(s))).toBe(true);
  } finally { await s.close(); }
});

test("45 Stop reading T-Tag: ends a pull under way and the next pull asks again", async () => {
  resetTtag();
  const s = await newSession({ extension: true });
  try {
    await startPullOnTagPage(s);
    await expect.poll(() => Boolean(onFakeTtag(s))).toBe(true);
    const sw = s.ctx.serviceWorkers().find((w) => w.url().startsWith("chrome-extension://"))!;
    const own = await s.ctx.newPage();
    await own.goto(new URL("/src/agree.html", sw.url()).href);
    await expect(own.getByRole("heading", { name: "You're ready to pull" })).toBeVisible();
    await own.getByRole("button", { name: "Stop reading T-Tag" }).click();
    await expect(own.getByRole("heading", { name: "Roam won't read your T-Tag account" })).toBeVisible();
    await expect.poll(() => sql(`SELECT status FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`)).toBe("stopped");
    await own.reload();
    await expect(own.getByRole("button", { name: "I agree" })).toBeVisible();
  } finally { await s.close(); }
});

test("46 the question page: fits a small window, works by keyboard, links to the privacy policy", async () => {
  const s = await newSession({ extension: true, notAgreed: true });
  try {
    const sw = s.ctx.serviceWorkers()[0] ?? await s.ctx.waitForEvent("serviceworker");
    const page = s.page;
    await page.goto(new URL("/src/agree.html", sw.url()).href);
    await expect(page.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "https://roamenterprise.co/privacy#ttag-reader");
    await page.setViewportSize(PHONE);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const b of await page.locator("button:visible").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "I agree" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "You're ready to pull" })).toBeFocused();
  } finally { await s.close(); }
});

test("47 stopped while reading: nothing more is sent, not even the tag list; the sign-in timer is off", async () => {
  resetTtag();
  const s = await newSession({ extension: true });
  try {
    await startPullOnTagPage(s);
    await signInFakeTtag(s);
    await expect(topPopup(s.page).getByText(/DEMO101: day 1 of 3/)).toBeVisible({ timeout: 30_000 });
    const sw = s.ctx.serviceWorkers().find((w) => w.url().startsWith("chrome-extension://"))!;
    expect(await sw.evaluate(async () => (await chrome.alarms.getAll()).length)).toBe(0);
    const own = await s.ctx.newPage();
    await own.goto(new URL("/src/agree.html", sw.url()).href);
    await own.getByRole("button", { name: "Stop reading T-Tag" }).click();
    const run = () => sql(`SELECT status || '|' || stop_reason || '|' || account_tags::text FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`);
    await expect.poll(run).toBe("stopped|cancelled|[]");
    const saved = () => sql(`SELECT tolls_new || '|' || topups_new FROM fleet.ttag_pull_runs WHERE organization_id = ${q(ORG)} ORDER BY started_at DESC LIMIT 1`);
    const before = saved();
    await s.page.waitForTimeout(6000);
    expect(saved()).toBe(before);
  } finally { await s.close(); }
});

/** Makes the Chrome Web Store pictures (made-up tags): TTAG_STORE_PICTURES=docs/store/ttag-reader */
test("store pictures", async () => {
  const out = process.env.TTAG_STORE_PICTURES;
  test.skip(!out, "only when asked for");
  resetTtag();
  const s = await newSession({ extension: true, notAgreed: true });
  try {
    const page = s.page;
    const size = { width: 1280, height: 800 };
    await page.setViewportSize(size);
    // No "Install Roam Fleet" offer in the pictures.
    await page.addInitScript(() => window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true));
    /** Takes away what only the test copy shows. */
    const shoot = async (name: string) => {
      await page.evaluate(() => {
        const hide = (text: string) => {
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            if (!n.textContent?.includes(text)) continue;
            let el = n.parentElement!;
            while (el.parentElement && !["fixed", "sticky"].includes(getComputedStyle(el).position) && el.parentElement !== document.body) el = el.parentElement;
            if (el.id !== "root") el.style.setProperty("display", "none", "important");
          }
        };
        hide("TEST COPY");
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (n.textContent?.includes("(Test Owner)")) n.textContent = n.textContent.replace(" (Test Owner)", "").replace(" · fleet_owner", "");
        }
      });
      await expect(page.getByText("TEST COPY")).toBeHidden();
      await expect(page.getByText("Install Roam Fleet")).toBeHidden();
      await page.screenshot({ path: join(out!, name) });
    };
    await signInFleet(page, logins.accounts.fleetOwner);
    await openTagInventory(page);
    const pull = page.getByRole("button", { name: "Pull from T-Tag" });
    await expect(pull).toBeEnabled({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await shoot("screen-1-tags.png");
    await pull.click();
    await expect.poll(() => Boolean(agreePage(s))).toBe(true);
    const agree = agreePage(s)!;
    await agree.setViewportSize(size);
    await agree.screenshot({ path: join(out!, "screen-2-agree.png") });
    await agree.getByRole("button", { name: "I agree" }).click();
    await signInFakeTtag(s);
    await page.bringToFront();
    await expect(topPopup(page).getByText(/DEMO101: day 2 of 3/)).toBeVisible({ timeout: 30_000 });
    await shoot("screen-3-pulling.png");
    await expect(topPopup(page).getByRole("heading", { name: "Pull summary" }).last()).toBeVisible({ timeout: 120_000 });
    await page.waitForTimeout(600);
    await shoot("screen-4-summary.png");
  } finally { await s.close(); }
});

});

import { chromium, expect, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lookProblems } from "./fleetMaintenanceCheckHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_LOGINS, TESTCOPY_SLOT, testcopyUrl } from "./testcopySlot";

/**
 * Shared pieces for the 49 "Pull from Advance Fleet Card" scenarios.
 * LOCAL ONLY: test copy 5181, local functions 54321, fake JAA 5186. Passwords come only from
 * %USERPROFILE%\.roam-testcopy\logins.json; nothing here ever calls advancefleetcard.com.
 */

export const BASE = testcopyUrl("fleet");
export const API = TESTCOPY_API;
export const FUNCTIONS = `${API}/functions/v1`;
export const FAKE = "http://127.0.0.1:5186";
export const ORG = "a7e50000-0000-4000-8000-000000000001";
export const ORG2 = "bbbbbbbb-bbbb-4bbb-8bbb-000000000001";
export const DB = TESTCOPY_DB_CONTAINER;
export const STAFF_ID = "a7e50001-0000-4000-8000-000000000005";
export const EXT_DIR = join(process.cwd(), "apps", "roam-staff-extension", "dist", "dev");
export const FIXTURES = join(process.cwd(), "apps", "roam-staff-extension", "test-site", "fixtures");
export const LOGINS = TESTCOPY_LOGINS;
/** Per slot: each slot has its own logins and fake data. */
export const AUTH_DIR = join(tmpdir(), `jaa-pull-auth${TESTCOPY_SLOT === "a" ? "" : `-${TESTCOPY_SLOT}`}`);
export const SHOTS = process.env.JAA_SHOTS || join(tmpdir(), "jaa-pull-screens");
export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 393, height: 852 };
export const TABLET = { width: 820, height: 1180 };
export const FAKE_PASSWORD = "madeup-jaa-password";
export const FAKE_USER = "madeup.staff@local.test";

export type Creds = { email: string; password: string };
export type StateName = "admin";
export type Session = { ctx: BrowserContext; page: Page; close: () => Promise<void>; phone?: boolean };

export const logins = JSON.parse(readFileSync(LOGINS, "utf8")) as {
  accounts: Record<string, Creds>;
  dominionTotpSecret: string;
};

export function ensureShots(): void {
  mkdirSync(SHOTS, { recursive: true });
  mkdirSync(AUTH_DIR, { recursive: true });
}

/* ── SQL on the test-copy container (same helper as the T-Tag spec) ────────── */

export function sql(query: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", DB, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"],
    { input: query, encoding: "utf8", timeout: 60_000 },
  ).trim();
}

export function q(value: string): string {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function num(query: string): number {
  return Number(sql(query) || "0");
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function jamaicaToday(): string {
  return new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
}

export function dayLabel(ymd: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${ymd}T12:00:00Z`));
}

/* ── The test copy is put back exactly as it was found ─────────────────────── */

export const JAA_IMPORT_SEED = "jaa_csv_import:tc-jaa-upload-1";

export const SEED_SNAPSHOT = join(AUTH_DIR, "fuel-entries-seed.json");

/**
 * The matcher writes its links onto the seeded driver logs too (jaaMatchedStatementId, jaaReceiptNumber,
 * amount/liters…). Keep a snapshot of the non-JAA fuel entries so resetJaa can put them back exactly.
 */
export function snapshotSeedEntries(): void {
  ensureShots();
  const dirty = num(`select count(*) from fleet.fuel_entries where payload_json->'metadata' ? 'jaaMatchedStatementId'`);
  if (existsSync(SEED_SNAPSHOT) && dirty > 0) return; // the copy is dirty — keep the clean snapshot
  const out = sql(`select coalesce(json_agg(row_to_json(e)), '[]'::json)::text from fleet.fuel_entries e
    where coalesce(e.payload_json->'metadata'->>'importSource', '') <> 'jaa_raw'`);
  writeFileSync(SEED_SNAPSHOT, out, "utf8");
}

export function restoreSeedEntries(): void {
  if (!existsSync(SEED_SNAPSHOT)) return;
  const rows = JSON.parse(readFileSync(SEED_SNAPSHOT, "utf8")) as Array<Record<string, unknown>>;
  if (!rows.length) return;
  const cols = ["organization_id", "date", "vehicle_id", "driver_id", "card_id", "amount", "liters", "type", "entry_mode",
    "payment_source", "legacy_kv_id", "payload_json", "odometer", "transaction_id", "service_line", "service_line_source",
    "service_line_set_at", "service_line_set_by", "source", "updated_at"];
  const statements = rows.map((r) =>
    `insert into fleet.fuel_entries select * from jsonb_populate_record(null::fleet.fuel_entries, ${q(JSON.stringify(r))}::jsonb) ` +
    `on conflict (id) do update set ${cols.map((c) => `${c} = excluded.${c}`).join(", ")};`);
  sql(`begin;\n${statements.join("\n")}\ncommit;`);
}

/** Remove everything the JAA pull tests create. Leaves the seed upload and the seeded entries alone. */
export function resetJaa(): void {
  // A reset test copy points at the real JAA again: always the pretend one here (e2e/fakeJaaSite.mjs), before anything signs in.
  sql(`create or replace function private.jaa_origin() returns text language sql immutable set search_path to '' as $$ select 'http://host.docker.internal:5187'::text $$;`);
  sql(`begin;
    select public.jaa_auto_login_forget('testcopy');
    update fleet.jaa_auto set times = '{06:00}', tell_failed = true, wait_minutes = 30;
    delete from fleet.jaa_auto_run; delete from fleet.gas_card_limit;
    delete from fleet.gas_card_payment; delete from fleet.gas_card_opening; delete from fleet.gas_card_fee;
    update places.gas_card_program set card_fee_to_fleet = null where code = '00002920';
    delete from public.kv_store_37f42386 where key like 'fleet_fuel_topup:%';
    delete from fleet.jaa_pull_parts;
    delete from fleet.jaa_pull_runs;
    delete from fleet.jaa_txn_keys where company_code = '00002920' or company_code = '00009999';
    update fleet.jaa_pull_settings set enabled = true, min_gap_minutes = 60, max_per_day = 4,
      max_days_per_pull = 92, min_extension_version = '1.0.0', first_pull_from = '2026-12-07' where id = 1;
    delete from fleet.fuel_entries e where
      (e.payload_json->'metadata'->>'jaaImportId' in (
        select key from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and key <> ${q(JAA_IMPORT_SEED)}))
      or (coalesce(e.payload_json->'metadata'->>'importSource', '') = 'jaa_raw' and (
        e.payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ7%'
        or e.payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8%'
        or e.payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ9%'
        or e.payload_json->'metadata'->>'jaaReceiptNumber' = '0'
        or e.payload_json->'metadata'->>'jaaReceiptNumber' like '202612%00002920RN%'));
    delete from public.kv_store_37f42386 where
      (key like 'jaa_csv_import:%' and key <> ${q(JAA_IMPORT_SEED)})
      or key like 'jaa_unmatched:%' or key like 'jaa_card_fee:%';
    delete from fleet.fuel_cards where payload_json->>'cardNumber' like '00002920RN%'
      and coalesce(payload_json->>'id', '') not in ('tc-jaa-card-a', 'tc-jaa-card-b');
    delete from fleet.gas_card_holder where card_code like '00002920RN%';
    insert into fleet.gas_card_holder (card_code, organization_id, from_at)
      select c, ${q(ORG)}, '2026-10-01T05:00:00Z' from unnest(array['00002920RN0001', '00002920RN0002']) c;
    delete from public.fuel_reconciliation_period where id like ${q(ORG + ":%")} and locked_at is not null
      and id in (${q(ORG + ":2026-12-07")}, ${q(ORG + ":2026-12-14")});
    commit;`);
  // put back seeded driver logs the matcher linked (and their amount/liters/metadata)
  if (num(`select count(*) from fleet.fuel_entries where payload_json->'metadata' ? 'jaaMatchedStatementId'`) > 0) {
    restoreSeedEntries();
  }
}

/* ── Fake JAA site switches ────────────────────────────────────────────────── */

export async function ctl(params: Record<string, string | number> = {}): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const res = await fetch(`${FAKE}/__ctl${qs ? `?${qs}` : ""}`);
  return (await res.json()) as Record<string, unknown>;
}

export async function ctlReset(): Promise<void> {
  await fetch(`${FAKE}/__ctl?reset=1`);
}

/* ── Admin sign-in state (password + 6-digit TOTP; saved in TEMP) ───────────── */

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

export function totp(secret: string): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const mac = createHmac("sha1", base32(secret)).update(buf).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export function statePath(): string {
  return join(AUTH_DIR, "admin.json");
}

export async function ensureAdminState(): Promise<void> {
  ensureShots();
  if (existsSync(statePath())) return;
  await refreshAdminState();
}

/** Sign the Fleet Admin in again (password + 6-digit TOTP) and save the state to TEMP. */
export async function refreshAdminState(): Promise<void> {
  ensureShots();
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/admin`);
  await page.locator('input[type="email"]').fill(logins.accounts.dominionOwner.email);
  await page.locator('input[type="password"]').fill(logins.accounts.dominionOwner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Authenticator code").waitFor({ timeout: 30_000 });
  await page.getByPlaceholder("6-digit code").fill(totp(logins.dominionTotpSecret));
  await page.getByRole("button", { name: "Continue" }).first().click();
  await page.getByRole("button", { name: /Gas cards/i }).waitFor({ timeout: 30_000 });
  await ctx.storageState({ path: statePath() });
  await ctx.close();
  await browser.close();
}

/** The aal2 staff access token from the saved admin sign-in (never printed). */
export function adminToken(): string {
  const state = JSON.parse(readFileSync(statePath(), "utf8")) as {
    origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
  };
  const visit = (value: unknown): string | null => {
    if (!value || typeof value !== "object") return null;
    const obj = value as Record<string, unknown>;
    if (typeof obj.access_token === "string" && obj.access_token.length > 20) return obj.access_token;
    for (const child of Object.values(obj)) {
      const found = visit(child);
      if (found) return found;
    }
    return null;
  };
  for (const origin of state.origins) {
    for (const item of origin.localStorage) {
      try {
        const found = visit(JSON.parse(item.value));
        if (found) return found;
      } catch { /* not JSON */ }
    }
  }
  throw new Error("No saved admin token — run ensureAdminState first");
}

export function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${adminToken()}`, apikey: envKey(), "Content-Type": "application/json", ...extra };
}

/** The publishable/anon key the local functions expect as apikey. */
export function envKey(): string {
  const candidates = [
    process.env.JAA_TEST_ANON_KEY,
    join(process.cwd(), "apps", "fleet", ".env.testcopy"),
    "C:/Roam/goride-jaa-pull/apps/fleet/.env.testcopy",
    "C:/Roam/Goride/apps/fleet/.env.testcopy",
  ].filter(Boolean) as string[];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const env = readFileSync(file, "utf8");
    const m = /^VITE_SUPABASE_ANON_KEY=(.+)$/m.exec(env) || /^VITE_SUPABASE_PUBLISHABLE_KEY=(.+)$/m.exec(env);
    if (m) return m[1].trim();
  }
  throw new Error("No Supabase anon key found (.env.testcopy missing)");
}

/* ── Browser sessions ─────────────────────────────────────────────────────── */

/**
 * The test copy's build has no VITE_JAA_TEST_ORIGIN, so the page posts START without jaaOrigin and the
 * dev extension would open the REAL site. Add the fake origin to the page's own START message at the
 * page boundary (the dev manifest accepts only http://127.0.0.1:5186).
 */
export async function addFakeJaaOrigin(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    const orig = window.postMessage.bind(window);
    window.postMessage = function (message: unknown, targetOrigin: unknown, transfer?: unknown) {
      try {
        const m = message as { channel?: string; type?: string; payload?: Record<string, unknown> } | null;
        if (m && m.channel === "roam-staff" && m.type === "ROAM_STAFF_JAA_START" && m.payload && !m.payload.jaaOrigin) {
          m.payload.jaaOrigin = "http://127.0.0.1:5186";
        }
      } catch { /* keep the page's own message */ }
      // @ts-expect-error the browser accepts the optional transfer list
      return orig(message, targetOrigin, transfer);
    };
  });
}

export async function newPlainSession(opts: { phone?: boolean; tablet?: boolean; userAgent?: string; viewport?: { width: number; height: number } } = {}): Promise<Session> {
  const browser = await chromium.launch({ headless: true });
  const viewport = opts.viewport ?? (opts.phone ? PHONE : opts.tablet ? TABLET : DESKTOP);
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: opts.phone ? 2 : 1,
    userAgent: opts.userAgent,
    storageState: statePath(),
  });
  await addFakeJaaOrigin(ctx);
  const page = await ctx.newPage();
  return {
    ctx, page, phone: opts.phone,
    close: async () => { await ctx.close(); await browser.close(); },
  };
}

export async function newExtSession(opts: { viewport?: { width: number; height: number } } = {}): Promise<Session> {
  const dir = mkdtempSync(join(tmpdir(), "jaa-profile-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: "chromium",
    headless: true,
    viewport: opts.viewport ?? DESKTOP,
    deviceScaleFactor: 1,
    storageState: statePath(),
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`],
  });
  await addFakeJaaOrigin(ctx);
  const page = ctx.pages()[0] ?? await ctx.newPage();
  // The persistent profile does not take the saved storageState: sign the Fleet Admin in here.
  await page.goto(`${BASE}/admin`);
  const sawLogin = await page.waitForFunction(
    () => Boolean(document.querySelector('input[type="email"]')) || /Gas cards/i.test(document.body?.innerText || ""),
    null, { timeout: 30_000 },
  ).then(() => page.locator('input[type="email"]').count()).then((c) => c > 0);
  if (sawLogin) {
    await page.locator('input[type="email"]').fill(logins.accounts.dominionOwner.email);
    await page.locator('input[type="password"]').fill(logins.accounts.dominionOwner.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Authenticator code").waitFor({ timeout: 30_000 });
    await page.getByPlaceholder("6-digit code").fill(totp(logins.dominionTotpSecret));
    await page.getByRole("button", { name: "Continue" }).first().click();
    await page.getByRole("button", { name: /Gas cards/i }).waitFor({ timeout: 30_000 });
  }
  return {
    ctx, page,
    close: async () => { await ctx.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); },
  };
}

/* ── Page helpers ─────────────────────────────────────────────────────────── */

/** A tab on the desktop Gas cards page. */
export const tab = (page: Page, name: "Overview" | "History" | "By hand" | "Settings") =>
  page.getByTestId("gc-tabs").getByRole("button", { name: new RegExp(`^${name}`) }).click();

export async function openGas(page: Page, path = "/admin/gas-cards/by-hand"): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await page.getByTestId("jaa-page").waitFor({ timeout: 30_000 });
  await page.getByTestId("jaa-status").waitFor({ timeout: 30_000 });
}

export async function text(page: Page, testId: string): Promise<string> {
  return ((await page.getByTestId(testId).first().innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
}

/** Wait for the fake JAA tab the extension opened. */
export async function waitJaaTab(ctx: BrowserContext, re: RegExp = /127\.0\.0\.1:5186/): Promise<Page> {
  await expect.poll(() => ctx.pages().filter((p) => re.test(p.url())).length, { timeout: 30_000 }).toBeGreaterThan(0);
  return ctx.pages().filter((p) => re.test(p.url())).slice(-1)[0];
}

/** Sign in on the FAKE JAA site only (the form the extension opened). */
export async function signInFakeJaa(ctx: BrowserContext): Promise<Page> {
  const jaa = await waitJaaTab(ctx, /127\.0\.0\.1:5186\/(login\.aspx|default\.aspx|reports)/);
  if (/login\.aspx/i.test(jaa.url())) {
    await jaa.locator("#username").fill(FAKE_USER);
    await jaa.locator("#password").fill(FAKE_PASSWORD);
    await jaa.getByRole("button", { name: "Log In" }).click();
  }
  return jaa;
}

/** Click Pull and, if the fake site asks, sign in there. */
export async function startPullAndSignIn(page: Page, ctx: BrowserContext): Promise<Page> {
  await expect(page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("jaa-pull-button").click();
  await page.getByTestId("jaa-progress").waitFor({ timeout: 30_000 });
  return await signInFakeJaa(ctx).catch(async () => {
    // Already signed in (session cookie kept): no login page appears.
    return await waitJaaTab(ctx, /127\.0\.0\.1:5186/);
  });
}

export async function waitSummary(page: Page, timeout = 150_000): Promise<void> {
  await page.getByTestId("jaa-summary").waitFor({ timeout });
}

export async function waitProblem(page: Page, timeout = 60_000): Promise<void> {
  await page.getByTestId("jaa-problem").waitFor({ timeout });
}

/** A screenshot + the shared look check. Screenshots go to TEMP only. */
export async function look(page: Page, ti: TestInfo, name: string): Promise<void> {
  ensureShots();
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => {
      const timing = a.effect?.getComputedTiming();
      return timing != null && Number.isFinite(timing.endTime);
    })
    .map((a) => a.finished.catch(() => {}))));
  const problems = await lookProblems(page);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  expect(problems, `${name}: look problems`).toEqual([]);
}

/** Screenshot only (used for the fake JAA site, whose look is not the app's). */
export async function snap(page: Page, name: string): Promise<void> {
  ensureShots();
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** Backdate every finished run by hours so the gap/limit no longer blocks a new pull. */
export function backdateRuns(hours = 3): void {
  sql(`update fleet.jaa_pull_runs set started_at = started_at - interval '${hours} hours',
         finished_at = case when finished_at is null then null else finished_at - interval '${hours} hours' end;`);
}

/* ── API helpers (staff token from the saved sign-in) ─────────────────────── */

export async function apiJson(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(`${FUNCTIONS}/fleet-fuel${path}`, {
    method: init.method ?? "GET",
    headers: adminHeaders(init.headers || {}),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

/** SQL-level start (the server function the route calls). Returns {runId, ticket, ...}. */
export function sqlStart(fromDate?: string): { runId: string; ticket: string; fromDate: string; toDate: string } {
  const from = fromDate ? `${q(fromDate)}::date` : "NULL::date";
  return JSON.parse(sql(`select public.jaa_pull_start(${q(STAFF_ID)}::uuid, '1.0.0', ${from})::text`));
}

export async function ticketRows(ticket: string, runId: string, part: number, csv: string) {
  const res = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/rows`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: envKey(), "X-JAA-Pull-Ticket": ticket },
    body: JSON.stringify({ runId, part, csv }),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

export async function ticketFinish(ticket: string, runId: string, status: string, reason?: string) {
  const res = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/finish`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: envKey(), "X-JAA-Pull-Ticket": ticket },
    body: JSON.stringify({ runId, status, ...(reason ? { reason } : {}) }),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

export const HEADER = "COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE";

export function csvLine(opts: { card: string; key: string; amount: string; trans: string; vendor: string; plate?: string; qty?: string; response?: string; fuelType?: string; company?: string }): string {
  const fuel = !/LIMIT EXCEEDED/i.test(opts.response || "") && (opts.fuelType || "E10-90") !== "(None)";
  return [
    opts.company || "00002920", "DIGITAL GOODYS", "UNKNOWN", opts.card, opts.plate || "5501HT", "2019 TOYOTA ROOMY",
    opts.key, opts.amount, opts.trans, "0", opts.fuelType || "E10-90",
    fuel ? opts.amount : "0", fuel ? (opts.qty || "10.00") : "0", "0", "0", "0.0000", "0.0000", "0.0000", "0.0000", "0",
    opts.vendor, "00000259", "MADEUP DRIVER ONE", opts.response || "APPR-NEAR GAS BUDGET LIMIT",
  ].join(",");
}

export function csvOf(lines: string[]): string {
  return [HEADER, ...lines].join("\r\n") + "\r\n";
}

/** Read the pull status straight from the database (same shape the page sees). */
export function pullStatus(): { pulledUpTo: string | null; running: unknown; lastRun: Record<string, unknown> | null } {
  return JSON.parse(sql("select public.jaa_pull_status()::text"));
}

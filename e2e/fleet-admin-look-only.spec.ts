import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signInAs, totp } from "./dominionTestcopySignIn";
import { caller, ORG, q, runtime, signIn, sql } from "./driverPayCheckHelpers";
import { TESTCOPY_API, TESTCOPY_LOGINS } from "./testcopySlot";

/** Fleet Admin staff who may only look (platform_analyst, fleet_admin_viewer), and the ones who may change things. */
const made: string[] = [];

async function auth(path: string, token: string, body?: unknown, method = body === undefined ? "GET" : "POST") {
  const key = token === runtime("SUPABASE_SERVICE_ROLE_KEY") ? token : runtime("SUPABASE_ANON_KEY");
  const res = await fetch(`${TESTCOPY_API}/auth/v1${path}`, {
    method, headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path.split("?")[0]}: ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  return data;
}

/** A throwaway login with this role; removed when the checks end. */
async function newLogin(role: string, user_metadata: Record<string, unknown> = {}) {
  const email = `look-only-${role.replace(/_/g, "-")}-${randomUUID().slice(0, 8)}@local.test`;
  const password = randomUUID();
  const user = await auth("/admin/users", runtime("SUPABASE_SERVICE_ROLE_KEY"), { email, password, email_confirm: true, app_metadata: { role, roles: [role] }, user_metadata });
  made.push(user.id);
  return { id: user.id as string, email, password };
}
const tokenOf = async (who: { email: string; password: string }) => (await auth("/token?grant_type=password", runtime("SUPABASE_ANON_KEY"), who)).access_token as string;

/** Roam platform staff also finish the two-step sign-in. */
async function twoStep(token: string, factor: string, secret: string) {
  const challenge = await auth(`/factors/${factor}/challenge`, token, {});
  return (await auth(`/factors/${factor}/verify`, token, { challenge_id: challenge.id, code: totp(secret) })).access_token as string;
}
// Never the shared test logins: finishing two-step ends that login's other half-done sign-ins, such as the screen checks'.
async function staffToken(role: string): Promise<string> {
  const first = await tokenOf(await newLogin(role));
  if (!role.startsWith("platform_")) return first;
  const factor = await auth("/factors", first, { factor_type: "totp", friendly_name: "check" });
  return twoStep(first, factor.id, factor.totp.secret);
}

test.afterAll(async () => {
  for (const id of made.splice(0)) await auth(`/admin/users/${id}`, runtime("SUPABASE_SERVICE_ROLE_KEY"), undefined, "DELETE");
});

const banned = (id: string) => sql(`select coalesce(banned_until > now(), false) from auth.users where id=${q(id)}`) === "t";

for (const role of ["platform_analyst", "fleet_admin_viewer"]) {
  test(`server: ${role} opens the pages and every change is refused`, async () => {
    const call = caller(await staffToken(role));
    const company = await newLogin("fleet_owner", { role: "admin", productLine: "fleet", businessType: "rideshare" });
    for (const page of ["customers", "staff", "trackers", "toll-platforms", "storage/overview", "recon-worker", "audit-log"]) {
      expect((await call("GET", `/fleet-core/fleet-admin/${page}`)).status, page).toBe(200);
    }
    const lines = () => sql(`select service_lines::text from public.organizations where id=${q(ORG)}`);
    const before = lines();
    for (const [method, path, body] of [
      ["POST", `/fleet-core/fleet-admin/customers/${company.id}/suspend`, { reason: "check" }],
      ["POST", `/fleet-core/fleet-admin/toggle-suspend`, { userId: company.id, suspend: true }],
      ["POST", `/fleet-core/fleet-admin/set-password`, { userId: company.id, password: "another-password" }],
      ["DELETE", `/fleet-core/fleet-admin/customers/${company.id}`, { reason: "check" }],
      ["PATCH", `/fleet-core/fleet-admin/organizations/${ORG}/service-lines`, { serviceLines: ["rental"] }],
      ["POST", `/fleet-core/fleet-admin/storage/cleanup`, { dryRun: true }],
      ["PUT", `/fleet-core/fleet-admin/toll-platforms`, { platforms: [] }],
      ["POST", `/fleet-fuel/jaa-csv-imports`, { fileName: "check.csv" }],
      ["POST", `/fleet-fuel/jaa-programs`, { companyCode: "99999" }],
    ] as const) expect((await call(method, path, body)).status, `${method} ${path}`).toBe(403);
    expect(banned(company.id)).toBe(false);
    expect(lines()).toBe(before);
    await tokenOf(company); // the old password still works
  });
}

for (const role of ["platform_owner", "platform_support", "fleet_admin", "fleet_ops"]) {
  test(`server: ${role} can still suspend and reactivate a company owner`, async () => {
    const call = caller(await staffToken(role));
    const company = await newLogin("fleet_owner", { role: "admin", productLine: "fleet", businessType: "rideshare" });
    expect((await call("POST", `/fleet-core/fleet-admin/customers/${company.id}/suspend`, { reason: "check" })).status).toBe(200);
    expect(banned(company.id)).toBe(true);
    expect((await call("POST", `/fleet-core/fleet-admin/customers/${company.id}/reactivate`, {})).status).toBe(200);
    expect(banned(company.id)).toBe(false);
  });
}

const UPKEEP = [
  "/fleet-fuel/admin/backfill-fuel-org", "/fleet-fuel/finalized-reports/migrate-driver-keys", "/fleet-fuel/fuel-pnl-offset-backfill/backfill",
  "/fleet-fuel/admin/purge-synthetic", "/fleet-fuel/admin/backfill-payment-sources", "/fleet-fuel/admin/reconcile-ledger-orphans",
  "/fleet-fuel/admin/confirm-provisional", "/fleet-fuel/admin/dismiss-hand-review", "/fleet-fuel/admin/backfill-hmac-signatures",
  "/fleet-fuel/stations/migrate-status", "/fleet-fuel/migrations/look-only-check", "/fleet-fuel/parent-companies",
  "/fleet-core/admin/fuel-audit/resolve", "/fleet-core/audit-config",
];
const flag = () => sql("select count(*) from public.kv_store_37f42386 where key='migration:look-only-check'");

test("server: the analyst is refused on every fuel upkeep tool and support is not", async () => {
  const analyst = caller(await staffToken("platform_analyst"));
  for (const path of UPKEEP) expect((await analyst("POST", path, {})).status, path).toBe(403);
  expect(flag()).toBe("0");
  const support = caller(await staffToken("platform_support"));
  try {
    expect((await support("POST", "/fleet-fuel/migrations/look-only-check", {})).status).toBe(200);
    expect(flag()).toBe("1");
  } finally {
    sql("delete from public.kv_store_37f42386 where key='migration:look-only-check'");
  }
  // No record named: these get past the role check and stop there, so nothing in the test copy changes.
  for (const path of ["/fleet-fuel/admin/confirm-provisional", "/fleet-fuel/admin/dismiss-hand-review", "/fleet-fuel/admin/backfill-fuel-org"]) {
    expect((await support("POST", path, {})).status, path).toBe(400);
  }
});

test("server: fleet ops may check a storage clean-up but not run it", async () => {
  const ops = caller(await staffToken("fleet_ops"));
  expect((await ops("GET", "/fleet-core/fleet-admin/storage/overview")).j.canPurge).toBe(false);
  expect((await ops("POST", "/fleet-core/fleet-admin/storage/cleanup", { dryRun: false })).status).toBe(403);
  expect((await ops("POST", "/fleet-core/fleet-admin/storage/cleanup", { dryRun: true })).status).not.toBe(403);
});

test("server: only the platform owner and support can change a feature switch", async () => {
  // A switch nothing reads, so no company in the test copy is affected.
  const path = "/fleet-core/admin/feature-flags/look_only_check";
  const saved = () => sql("select coalesce(md5(string_agg(key || value::text, '|' order by key)), '') from public.kv_store_37f42386 where key like 'feature_flag:%'");
  const { accounts } = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")) as { accounts: Record<string, { email: string }> };
  const company = (name: string) => {
    const [key, { email }] = Object.entries(accounts).find(([, a]) => a.email.startsWith(name))!;
    return signIn(key, email);
  };
  try {
    const before = saved();
    const refused = { analyst: await staffToken("platform_analyst"), owner: await company("testfleet-owner"), manager: await company("testfleet-manager") };
    for (const [who, token] of Object.entries(refused)) {
      for (const address of [path, path.replace("look_only_check", "initialize"), path.replace("look_only_check", "emergency-disable")]) {
        expect([who, address, (await caller(token)("POST", address, { enabled: true })).status]).toEqual([who, address, 403]);
      }
    }
    const signedOut = await fetch(`${TESTCOPY_API}/functions/v1${path}`, { method: "POST", headers: { apikey: runtime("SUPABASE_ANON_KEY"), "Content-Type": "application/json" }, body: '{"enabled":true}' });
    expect(signedOut.status).toBe(401);
    expect(saved()).toBe(before);
    expect((await caller(refused.owner)("GET", "/fleet-core/admin/feature-flags")).status).toBe(200);
    for (const role of ["platform_support", "platform_owner"]) {
      const call = caller(await staffToken(role));
      // The removed emergency address saves nothing, even for them.
      expect([role, (await call("POST", path.replace("look_only_check", "emergency-disable"), { enabled: true })).status]).toEqual([role, 410]);
      expect(sql("select count(*) from public.kv_store_37f42386 where key = 'feature_flag:emergency-disable'")).toBe("0");
      expect([role, (await call("POST", path, { enabled: true })).status]).toEqual([role, 200]);
    }
  } finally {
    sql("delete from public.kv_store_37f42386 where key like '%look_only_check%'");
  }
});

const PAGES = [
  "", "/companies", `/companies/${ORG}`, `/companies/${ORG}/people`, `/companies/${ORG}/cars`, "/sign-ups", "/sign-ups/rejected", "/people", "/toll-platforms", "/trackers",
  "/gas-cards", "/gas-cards/by-hand", "/gas-cards/setup", "/gas-cards/upload", "/health", "/health/storage", "/audit-log", "/staff",
  "/settings", "/settings/features", "/settings/sign-up", "/settings/security", "/settings/announcements", "/settings/app-version",
];
const CHANGES = /^(save|approve|reject|suspend|reactivate|reset|sign out of all|sign everyone|resend|invite|remove|delete|add|move|take off|put on|connect|check what|clean|update now|upload|pull|stop|resume|share|change)/i;

/** Every button a person could press in the page itself (not the menu). */
async function working(page: Page, path: string): Promise<string[]> {
  await page.goto(`/admin${path}`);
  await page.getByText("You have look-only access").or(page.locator("main")).first().waitFor();
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".animate-pulse, .animate-spin")).toHaveCount(0);
  return page.locator("main button:enabled, main input:enabled:not([type=search]), main textarea:enabled").evaluateAll((els) =>
    els.filter((e) => (e as HTMLElement).offsetParent).map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).replace(/^[a-z_]+(?=[A-Z])/, "").trim()));
}

/** The filter tabs on the lists: they only narrow what is shown. */
const FILTERS = /^(Suspended|Approved|Rejected|Invited)$/;
const SIZES = [["desktop", { width: 1440, height: 900 }], ["tablet", { width: 820, height: 1180 }], ["phone", { width: 393, height: 852 }]] as const;

// One sign-in for all three sizes, each in its own window at the same time.
test("screens: on desktop, tablet and phone the analyst finds no working change button", async ({ browser, baseURL }) => {
  const state = "test-results/.fleet-admin-analyst.json";
  await signInAs("dominionAnalyst", `${baseURL}/admin`, state);
  const wrong = await Promise.all(SIZES.map(async ([size, viewport]) => {
    const page = await (await browser.newContext({ baseURL, storageState: state, viewport })).newPage();
    const pressed: string[] = [];
    for (const path of PAGES) {
      const found = await working(page, path);
      await expect(page.getByText("You have look-only access"), `${size} ${path}`).toBeVisible();
      if (process.env.SHOW_BUTTONS) console.log(size, path || "/", JSON.stringify(found));
      pressed.push(...found.filter((b) => CHANGES.test(b) && !FILTERS.test(b)).map((b) => `${size} ${path || "/"}: ${b}`));
      if (path.startsWith("/settings")) expect(await page.locator("fieldset :enabled").count(), `${size} ${path}`).toBe(0);
    }
    return pressed;
  }));
  expect(wrong.flat()).toEqual([]);
});

test("screens: the owner still has the change buttons", async ({ browser, baseURL }) => {
  const state = "test-results/.fleet-admin-owner.json";
  await signInAs("dominionOwner", `${baseURL}/admin`, state);
  const page = await (await browser.newContext({ baseURL, storageState: state, viewport: { width: 1440, height: 900 } })).newPage();
  expect(await working(page, `/companies/${ORG}`)).toEqual(expect.arrayContaining(["Reset owner password", "Suspend"]));
  await expect(page.getByText("You have look-only access")).toHaveCount(0);
  await working(page, "/settings");
  const name = page.getByText("Name shown to companies").locator("..").locator("input");
  await name.fill("Roam Fleet check");
  await expect(page.getByRole("button", { name: "Save changes" })).toBeEnabled();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(name).not.toHaveValue("Roam Fleet check");
});

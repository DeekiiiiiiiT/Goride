import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { sql } from "./stationChecksTestcopy";
import { TESTCOPY_API, TESTCOPY_SLOT, testcopyUrl } from "./testcopySlot";

/**
 * Reset emails for Roam Fleet, on the TEST COPY only (fake people, removed again): asked for on the website, asked for
 * in the phone app, and sent by a manager, Fleet Admin or Dominion. The test copy itself makes each link; nothing is sent.
 * The phone app runs here on Capacitor's own Android bridge, with this file playing the phone.
 * Run: pnpm check:reset-links
 */
const EDGE = TESTCOPY_SLOT === "a" ? "supabase_edge_runtime_Goride" : `supabase_edge_runtime_Goride_${TESTCOPY_SLOT}`;
const secret = (name: string) => execFileSync("docker", ["exec", EDGE, "printenv", name], { encoding: "utf8" }).trim();
const APP_LINK = "co.roamenterprise.fleet://login/reset-password";
const OLD = `Aa1!${randomBytes(9).toString("hex")}`, NEW = `Bb2!${randomBytes(9).toString("hex")}`;
let service = "", anon = "";
const people: string[] = [];

async function auth(path: string, body?: unknown, key = service, method = "POST") {
  const res = await fetch(`${TESTCOPY_API}/auth/v1${path}`, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, to: res.headers.get("location") ?? "", j: await res.json().catch(() => ({})) };
}

test.beforeAll(() => {
  service = secret("SUPABASE_SERVICE_ROLE_KEY");
  anon = secret("SUPABASE_ANON_KEY");
});
test.afterAll(async () => {
  for (const id of people) await auth(`/admin/users/${id}`, {}, service, "DELETE");
});

async function person() {
  const email = `reset-${randomUUID().slice(0, 8)}@local.test`;
  const made = await auth("/admin/users", { email, password: OLD, email_confirm: true });
  people.push(made.j.id);
  return { id: made.j.id as string, email };
}
const canSignIn = async (email: string, password: string) => (await auth("/token?grant_type=password", { email, password }, anon)).status === 200;

/** A reset someone else asked for: a click on the email, and where the sign-in server sends the browser. */
async function sentLink(email: string, page: string) {
  const made = await auth("/admin/generate_link", { type: "recovery", email });
  const click = `/verify?token=${made.j.hashed_token}&type=recovery`;
  const { to } = await auth(click, undefined, anon, "GET");
  expect(to).toContain("access_token");
  return { url: `${page}#${to.split("#")[1]}`, again: async () => (await auth(click, undefined, anon, "GET")).to };
}

/** Answer the page's own reset request (nothing is emailed) and keep what it asked for. */
async function catchRequest(page: Page) {
  const asked = { challenge: "", redirect: "" };
  await page.route("**/auth/v1/recover**", (r) => {
    asked.challenge = r.request().postDataJSON().code_challenge;
    asked.redirect = new URL(r.request().url()).searchParams.get("redirect_to") ?? "";
    return r.fulfill({ status: 200, json: {} });
  });
  return asked;
}

/** The link in that email, clicked: only works where it was asked for (PKCE). */
async function askedLink(who: { id: string; email: string }, asked: { challenge: string; redirect: string }) {
  const made = await auth("/admin/generate_link", { type: "recovery", email: who.email });
  const token = `pkce_${made.j.hashed_token}`;
  sql(`insert into auth.flow_state (id, user_id, auth_code, code_challenge_method, code_challenge, provider_type, provider_access_token, provider_refresh_token, authentication_method, created_at, updated_at)
       values (gen_random_uuid(), '${who.id}', gen_random_uuid()::text, 's256', '${asked.challenge}', 'recovery', '', '', 'recovery', now(), now());
       update auth.users set recovery_token='${token}' where id='${who.id}';
       update auth.one_time_tokens set token_hash='${token}' where user_id='${who.id}' and token_type='recovery_token';`);
  return (await auth(`/verify?token=${token}&type=recovery&redirect_to=${encodeURIComponent(asked.redirect)}`, undefined, anon, "GET")).to;
}

async function askForReset(page: Page, email: string) {
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
}

async function chooseNew(page: Page, email: string) {
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await expect(page.getByText(`For ${email}`)).toBeVisible();
  expect(page.url()).not.toContain("access_token");
  await page.getByLabel("New password", { exact: true }).fill(NEW);
  await page.getByLabel("Confirm new password").fill(NEW);
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeHidden();
  await expect.poll(() => canSignIn(email, NEW)).toBe(true);
  expect(await canSignIn(email, OLD)).toBe(false);
  // Signed in: the main app holds the session, the reset page has let go of its copy.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-(token|recovery)$/.test(k)).join())).toMatch(/^sb-[^,]*-auth-token$/);
}
const expired = (page: Page) => expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();

test("1. Website: asked for on the sign-in page, new password, signed in", async ({ page, baseURL }) => {
  const who = await person();
  const asked = await catchRequest(page);
  await page.goto("/");
  await askForReset(page, who.email);
  expect(asked.redirect).toBe(`${baseURL}/reset-password`);
  await page.goto(await askedLink(who, asked));
  await chooseNew(page, who.email);
});

test("2. Sent by a manager (opens the site's front page): new password, signed in", async ({ page }, ti) => {
  const who = await person();
  await page.goto((await sentLink(who.email, "/")).url);
  await expect(page.getByText(`For ${who.email}`)).toBeVisible();
  await expectGoodLook(page, ti, "reset-sent-by-manager");
  await chooseNew(page, who.email);
});

test("3. Sent by Fleet Admin or Dominion (opens /reset-password): survives a reload, new password, signed in", async ({ page }) => {
  const who = await person();
  await page.goto((await sentLink(who.email, "/reset-password")).url);
  await expect(page.getByText(`For ${who.email}`)).toBeVisible();
  await page.reload();
  await chooseNew(page, who.email);
});

test("4. Fleet Admin's own page (/admin): new password is saved", async ({ page }) => {
  const who = await person();
  await page.goto((await sentLink(who.email, "/admin")).url);
  const fields = page.locator('input[type="password"]');
  await expect(fields).toHaveCount(2);
  await fields.nth(0).fill(NEW);
  await fields.nth(1).fill(NEW);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(fields).toHaveCount(0);
  await expect.poll(() => canSignIn(who.email, NEW)).toBe(true);
});

test("5. Dominion's own page: new password is saved", async ({ page }) => {
  const who = await person();
  await page.goto((await sentLink(who.email, `${testcopyUrl("dominion")}/reset-password`)).url);
  await page.locator("#new-password").fill(NEW);
  await page.locator("#confirm-password").fill(NEW);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  expect(await canSignIn(who.email, NEW)).toBe(true);
});

test("6. A used link, and a changed one, say the link has expired", async ({ page }) => {
  const who = await person();
  const link = await sentLink(who.email, "/");
  const used = await link.again();
  expect(used).toContain("otp_expired");
  await page.goto(`/reset-password#${used.split("#")[1]}`);
  await expired(page);
  await page.goto("/login");
  await page.goto("/#access_token=not.a.token&refresh_token=nothing&type=recovery");
  await expired(page);
  await page.getByRole("button", { name: "Send a new link" }).click();
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
});

test("7. A changed link never opens a reset another person left behind", async ({ page }) => {
  const other = await person();
  await page.goto((await sentLink(other.email, "/reset-password")).url);
  await expect(page.getByText(`For ${other.email}`)).toBeVisible();
  await page.goto("/login");
  await page.goto("/#access_token=not.a.token&refresh_token=nothing&type=recovery");
  await expired(page);
});

/** The page as it runs inside the Android app: Capacitor's own bridge, with this file answering as the phone. */
async function asPhoneApp(page: Page, launchedBy: string | null = null) {
  const req = createRequire(join(process.cwd(), "apps/fleet/package.json"));
  const bridge = readFileSync(join(dirname(req.resolve("@capacitor/android/package.json")), "capacitor/src/main/assets/native-bridge.js"), "utf8");
  await page.addInitScript({
    content: `
      window.phone = { opened: null };
      window.androidBridge = { postMessage(raw) {
        const m = JSON.parse(raw);
        if (m.methodName === "addListener" && m.options.eventName === "appUrlOpen") window.phone.opened = m.callbackId;
        if (m.methodName === "getLaunchUrl") setTimeout(() => window.Capacitor.fromNative({ ...m, success: true, data: ${JSON.stringify(launchedBy ? { url: launchedBy } : {})} }), 0);
      } };
      ${bridge}
      window.Capacitor.PluginHeaders = [{ name: "App", methods: [{ name: "getLaunchUrl", rtype: "promise" }, { name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "none" }] }];`,
  });
}
const tapLink = async (page: Page, url: string) => {
  await page.waitForFunction(() => Boolean((window as any).phone?.opened));
  await page.evaluate((u) => (window as any).Capacitor.fromNative({ callbackId: (window as any).phone.opened, pluginId: "App", methodName: "addListener", success: true, save: true, data: { url: u } }), url);
};

test("8. Phone app: the emailed link comes back into the app, new password, signed in", async ({ page }) => {
  const who = await person();
  await asPhoneApp(page);
  const asked = await catchRequest(page);
  await page.goto("/");
  await askForReset(page, who.email);
  expect(asked.redirect).toBe(APP_LINK);
  const link = await askedLink(who, asked);
  expect(link).toMatch(/^co\.roamenterprise\.fleet:\/\/login\/reset-password\?code=/);
  await tapLink(page, link);
  await chooseNew(page, who.email);
});

test("9. Phone app closed: the link starts it once, and starting it again later is an ordinary start", async ({ page, context }) => {
  const who = await person();
  await asPhoneApp(page);
  const asked = await catchRequest(page);
  await page.goto("/");
  await askForReset(page, who.email);
  const link = await askedLink(who, asked);
  await page.close();
  const fresh = await context.newPage();
  await asPhoneApp(fresh, link);
  await fresh.goto("/");
  await chooseNew(fresh, who.email);
  await fresh.close();
  const later = await context.newPage();
  await asPhoneApp(later, link);
  await later.goto("/");
  await later.waitForFunction(() => Boolean((window as any).phone?.opened));
  expect(new URL(later.url()).pathname).toBe("/");
});

test("10. Phone app: an ended link says so, and a sign-in hidden in a link is refused", async ({ page }) => {
  const who = await person();
  await asPhoneApp(page);
  await page.goto("/");
  await tapLink(page, `${APP_LINK}#error=access_denied&error_code=otp_expired`);
  await expired(page);
  await page.goto("/");
  await tapLink(page, `${APP_LINK}#${(await sentLink(who.email, "")).url.slice(1)}`);
  await expired(page);
  await expect(page.getByText(who.email)).toHaveCount(0);
});

test("12. Phone app started by an ended link: the new link still opens", async ({ page }) => {
  const who = await person();
  await asPhoneApp(page, `${APP_LINK}?error=access_denied&error_code=otp_expired`);
  const asked = await catchRequest(page);
  await page.goto("/");
  await expired(page);
  await page.getByRole("button", { name: "Send a new link" }).click();
  await page.getByLabel("Email").fill(who.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await tapLink(page, await askedLink(who, asked));
  await chooseNew(page, who.email);
});

test("13. A sent link opened with no connection waits, then opens", async ({ page }) => {
  const who = await person();
  const { url } = await sentLink(who.email, "/");
  await page.route("**/auth/v1/user", (r) => r.abort());
  await page.goto(url);
  await expect(page.getByText("Waiting for a connection…").first()).toBeVisible();
  await page.unroute("**/auth/v1/user");
  await chooseNew(page, who.email);
});

test("14. A damaged link says it has expired, on Fleet's page and Fleet Admin's", async ({ page }) => {
  await page.goto("/#access_token=abcd.abcd.abcd&refresh_token=nothing&type=recovery");
  await expired(page);
  await page.goto("/login");
  await page.goto("/admin#access_token=abcd.abcd.abcd&refresh_token=nothing&type=recovery");
  await expect(page.getByText(/invalid or has expired/)).toBeVisible();
});

test("11. No connection when saving says so, and saving again works", async ({ page }) => {
  const who = await person();
  await page.goto((await sentLink(who.email, "/")).url);
  await expect(page.getByText(`For ${who.email}`)).toBeVisible();
  await page.route("**/auth/v1/user", (r) => (r.request().method() === "PUT" ? r.abort() : r.continue()));
  await page.getByLabel("New password", { exact: true }).fill(NEW);
  await page.getByLabel("Confirm new password").fill(NEW);
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page.unroute("**/auth/v1/user");
  await chooseNew(page, who.email);
});

import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { sql } from "./stationChecksTestcopy";
import { TESTCOPY_API, TESTCOPY_SLOT } from "./testcopySlot";

/**
 * Joining a fleet's office and joining Roam Fleet Admin, on the TEST COPY only (fake people, removed again).
 * The emailed link is made by the test copy itself; nothing is sent.
 * Run: $env:TESTCOPY_SLOT = "b"; pnpm check:invites
 */
const EDGE = TESTCOPY_SLOT === "a" ? "supabase_edge_runtime_Goride" : `supabase_edge_runtime_Goride_${TESTCOPY_SLOT}`;
const secret = (name: string) => execFileSync("docker", ["exec", EDGE, "printenv", name], { encoding: "utf8" }).trim();
const ORG = "a7e50000-0000-4000-8000-000000000001";
const PASSWORD = `Aa1!${randomBytes(9).toString("hex")}`;
let service = "", anon = "";
const people: string[] = [];

async function auth(path: string, body: unknown, key = service, method = "POST") {
  const res = await fetch(`${TESTCOPY_API}/auth/v1${path}`, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return { res, j: await res.json().catch(() => ({})) };
}

/** What the browser is given after a click on the emailed link: the address with the sign-in in it. */
async function linkFor(email: string, type: "recovery" | "invite", page: string) {
  const made = await auth("/admin/generate_link", { type, email });
  if (made.j.id && !people.includes(made.j.id)) people.push(made.j.id);
  const res = await fetch(`${TESTCOPY_API}/auth/v1/verify?token=${made.j.hashed_token}&type=${type}`, { headers: { apikey: anon }, redirect: "manual" });
  const hash = (res.headers.get("location") ?? "").split("#")[1] ?? "";
  if (!hash.includes("access_token")) throw new Error("The test copy gave no sign-in for the link.");
  return { id: made.j.id as string, url: `${page}#${hash}` };
}

test.beforeAll(() => {
  service = secret("SUPABASE_SERVICE_ROLE_KEY");
  anon = secret("SUPABASE_ANON_KEY");
});
test.afterAll(async () => {
  for (const id of people) {
    sql(`delete from platform.user_roles where user_id='${id}'; delete from platform.pending_invites where email=(select email from auth.users where id='${id}');`);
    await auth(`/admin/users/${id}`, {}, service, "DELETE");
  }
});

const invite = (email: string, by: string) =>
  sql(`insert into platform.pending_invites (email, role_id, invited_by, scope_type, scope_id, metadata)
       select '${email}', id, '${by}', 'organization', '${ORG}', '{"kind":"team"}'::jsonb from platform.roles where name='fleet_viewer'`);
const seats = (id: string) => sql(`select count(*) from platform.user_roles where user_id='${id}' and scope_id='${ORG}'`);

async function teamInvite() {
  const email = `invite-team-${randomUUID().slice(0, 8)}@local.test`;
  const made = await auth("/admin/users", { email, password: PASSWORD, email_confirm: true });
  people.push(made.j.id);
  invite(email, made.j.id);
  return { email, id: made.j.id as string };
}

async function signIn(page: Page, email: string) {
  await page.goto("/");
  await page.getByLabel(/email/i).first().fill(email);
  await page.getByLabel(/^password/i).first().fill(PASSWORD);
  await page.getByRole("button", { name: /^(Sign in|Log in)/i }).first().click();
}

test("1. Office invite: a password alone asks for the email link, and says when it is sent", async ({ page }, ti) => {
  const who = await teamInvite();
  await page.route("**/auth/v1/recover**", (r) => r.fulfill({ status: 200, json: {} }));
  await signIn(page, who.email);
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect(page.getByText(/One last check: open a link in your email/)).toBeVisible();
  await expectGoodLook(page, ti, "invite-one-last-check");
  await page.getByRole("button", { name: "Email me the link" }).click();
  await expect(page.getByText(`Sent to ${who.email}. Open the link to finish.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send it again" })).toBeVisible();
  expect(sql(`select count(*) from platform.user_roles where user_id='${who.id}'`)).toBe("0");
});

test("2. Office invite: no connection when asking for the link says so", async ({ page }) => {
  const who = await teamInvite();
  await signIn(page, who.email);
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await page.route("**/auth/v1/recover**", (r) => r.abort());
  await page.getByRole("button", { name: "Email me the link" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me the link" })).toBeEnabled();
});

test("3. Office invite: the emailed link, a new password, then they are in", async ({ page, baseURL }) => {
  const who = await teamInvite();
  let asked = { code_challenge: "", code_challenge_method: "" };
  await page.route("**/auth/v1/recover**", (r) => {
    asked = r.request().postDataJSON();
    return r.fulfill({ status: 200, json: {} });
  });
  await signIn(page, who.email);
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await page.getByRole("button", { name: "Email me the link" }).click();
  await expect(page.getByText(/^Sent to/)).toBeVisible();
  // The link that email carries on live: it only works in the browser that asked for it.
  const made = await auth("/admin/generate_link", { type: "recovery", email: who.email });
  const token = `pkce_${made.j.hashed_token}`;
  sql(`insert into auth.flow_state (id, user_id, auth_code, code_challenge_method, code_challenge, provider_type, provider_access_token, provider_refresh_token, authentication_method, created_at, updated_at)
       values (gen_random_uuid(), '${who.id}', gen_random_uuid()::text, 's256', '${asked.code_challenge}', 'recovery', '', '', 'recovery', now(), now());
       update auth.users set recovery_token='${token}' where id='${who.id}';
       update auth.one_time_tokens set token_hash='${token}' where user_id='${who.id}' and token_type='recovery_token';`);
  const opened = await fetch(`${TESTCOPY_API}/auth/v1/verify?token=${token}&type=recovery`, { headers: { apikey: anon }, redirect: "manual" });
  const code = new URL(opened.headers.get("location") ?? "").searchParams.get("code");
  expect(code).toBeTruthy();
  await page.goto(`${baseURL}/reset-password?code=${code}`);
  const fields = page.locator('input[type="password"]');
  await expect(fields.first()).toBeVisible();
  const next = `Bb2!${randomBytes(9).toString("hex")}`;
  for (let i = 0, n = await fields.count(); i < n; i++) await fields.nth(i).fill(next);
  await page.locator('button[type="submit"]').first().click();
  const accept = page.getByRole("button", { name: "Accept and continue" });
  await accept.click();
  await expect.poll(() => seats(who.id)).toBe("1");
  await expect(accept).toBeHidden();
});

test("7. Office invite for someone new: the invite email's link lets them in", async ({ page }, ti) => {
  const email = `invite-new-${randomUUID().slice(0, 8)}@local.test`;
  const { id, url } = await linkFor(email, "invite", "/");
  invite(email, id);
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  await expectGoodLook(page, ti, "invite-choose-a-password");
  await page.getByLabel("New password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm new password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect.poll(() => seats(id)).toBe("1");
});

async function adminInvite() {
  const email = `invite-admin-${randomUUID().slice(0, 8)}@local.test`;
  const link = await linkFor(email, "invite", "/admin");
  await auth(`/admin/users/${link.id}`, { app_metadata: { role: "unassigned", roles: ["unassigned"], invitedRole: "fleet_ops" } }, service, "PUT");
  return { email, ...link };
}
const adminRole = (id: string) => sql(`select raw_app_meta_data->>'role' from auth.users where id='${id}'`);

test("4. Fleet Admin invite: the link asks for a password, then opens the next step", async ({ page }, ti) => {
  const who = await adminInvite();
  await page.goto(who.url);
  await expect(page.getByRole("heading", { name: "Join Roam Fleet Admin" })).toBeVisible();
  await expect(page.getByText(who.email)).toBeVisible();
  await expectGoodLook(page, ti, "join-fleet-admin");
  await page.getByLabel("New password").fill("short");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Join Roam Fleet Admin" })).toBeVisible();
  expect(adminRole(who.id)).toBe("unassigned");
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Join Roam Fleet Admin" })).toBeHidden();
  expect(adminRole(who.id)).toBe("fleet_ops");
  await expect(page.locator("body")).toContainText(/two-step|authenticator|code|Customers|Overview/i);
});

test("5. Fleet Admin invite: a failed save says so and can be tried again", async ({ page }) => {
  const who = await adminInvite();
  await page.goto(who.url);
  await page.route("**/fleet-admin/staff/accept", (r) => r.abort());
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.unroute("**/fleet-admin/staff/accept");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Join Roam Fleet Admin" })).toBeHidden();
  expect(adminRole(who.id)).toBe("fleet_ops");
});

test("6. Fleet Admin invite: Use a different account goes to sign-in and gives nothing", async ({ page }) => {
  const who = await adminInvite();
  await page.goto(who.url);
  await page.getByRole("button", { name: "Use a different account" }).click();
  await expect(page.getByRole("button", { name: /^Sign in/i }).first()).toBeVisible();
  expect(adminRole(who.id)).toBe("unassigned");
});

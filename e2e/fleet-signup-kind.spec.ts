import { execFileSync } from "node:child_process";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { lookProblems } from "./fleetMaintenanceCheckHelpers";
import { androidPhone, googleSaysYes } from "./phone-signin/androidApp";
import { sql } from "./stationChecksTestcopy";
import { TESTCOPY_API, TESTCOPY_LOGINS, TESTCOPY_SLOT, testcopyUrl } from "./testcopySlot";

/**
 * Signing up for Roam Fleet: pick what you run first. On the TEST COPY only, with fake people who are
 * removed again. The scenario numbers are those in docs/plans/fleet-signup-kind.md.
 * Run: $env:TESTCOPY_SLOT = "b"; pnpm check:fleet-signup
 */
const EDGE = TESTCOPY_SLOT === "a" ? "supabase_edge_runtime_Goride" : `supabase_edge_runtime_Goride_${TESTCOPY_SLOT}`;
const secret = (name: string) => execFileSync("docker", ["exec", EDGE, "printenv", name], { encoding: "utf8" }).trim();
const owner = (JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")) as { accounts: Record<string, { email: string; password: string }> }).accounts.fleetOwner;
const PASSWORD = `Aa1!${randomBytes(9).toString("hex")}`;
const CORE = `${TESTCOPY_API}/functions/v1/fleet-core/make-server-37f42386`;
const PICK = "roam_fleet_signup_kind";
const CLOSED = ["delivery", "taxi", "trucking", "shipping"];
const RUN = randomUUID().slice(0, 8);
let service = "", anon = "";

test.beforeAll(() => {
  service = secret("SUPABASE_SERVICE_ROLE_KEY");
  anon = secret("SUPABASE_ANON_KEY");
});
test.afterAll(async () => {
  for (const id of sql(`select id from auth.users where email like 'signup-${RUN}-%'`).split("\n").filter(Boolean)) {
    sql(`delete from platform.user_roles where user_id='${id}'; delete from platform.pending_invites where invited_by='${id}';
         delete from public.kv_store_37f42386 where key in ('driver:${id}','preferences:${id}');`);
    const res = await fetch(`${TESTCOPY_API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: { apikey: service, Authorization: `Bearer ${service}` } });
    expect(res.status, `fake person ${id} removed`).toBe(200);
  }
});

/* ── Fake people ── */
const newEmail = () => `signup-${RUN}-${randomUUID().slice(0, 8)}@local.test`;
const anyIp = () => `10.${randomInt(255)}.${randomInt(255)}.${randomInt(1, 255)}`;
const account = (email: string) => sql(`select count(*) from auth.users where email='${email}'`);
const idOf = (email: string) => sql(`select id from auth.users where email='${email}'`);
const company = (email: string) =>
  sql(`select o.name || '|' || array_to_string(o.service_lines, ',') || '|' || o.product_line from public.organizations o join auth.users u on u.id=o.owner_id where u.email='${email}'`);

/** As Google or Apple makes one: a login with a name and nothing else. */
async function newPerson() {
  const email = newEmail();
  const res = await fetch(`${TESTCOPY_API}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: "Test Person", name: "Test Person" } }),
  });
  if (!res.ok) throw new Error(`Could not make a fake person: ${res.status}`);
  return { email, id: ((await res.json()) as { id: string }).id };
}
async function session(email: string, password = PASSWORD) {
  const res = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const s = (await res.json()) as { access_token: string; refresh_token: string };
  if (!s.access_token) throw new Error(`No sign-in for ${email}`);
  return s;
}
async function call(path: string, body: unknown, token = anon) {
  const res = await fetch(`${CORE}${path}`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Roam-Product-Line": "fleet", "X-Forwarded-For": anyIp() },
    body: JSON.stringify(body),
  });
  return { status: res.status, j: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

/* ── The browser ── */
const title = (page: Page, name: string) => page.getByRole("heading", { name });
const askTitle = (page: Page) => title(page, "What do you run?");
const rideshare = (page: Page) => page.getByRole("radio", { name: /^Rideshare/ });
const go = (page: Page) => page.getByRole("button", { name: "Continue", exact: true });
const saved = (page: Page) => page.evaluate((k) => localStorage.getItem(k), PICK);
const dashboard = async (page: Page) => {
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).not.toContain("signup");
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(askTitle(page)).toHaveCount(0);
};

/** Google or Apple on the web: the page really leaves, and comes back signed in as this person. */
async function provider(page: Page, answer: { email: string } | "cancel") {
  const went: URL[] = [];
  await page.route("**/auth/v1/settings", (r) => r.fulfill({ json: { external: { google: true, apple: true } }, headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/auth/v1/authorize**", async (r) => {
    const url = new URL(r.request().url());
    went.push(url);
    const back = url.searchParams.get("redirect_to") ?? "";
    const said = answer === "cancel" ? "error=access_denied&error_description=stopped" : `code=${googleSaysYes(url, answer.email)}`;
    await r.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(`${back}?${said}`)})</script>` });
  });
  return went;
}
async function pickRideshare(page: Page, link = "/signup") {
  await page.goto(link);
  await expect(askTitle(page)).toBeVisible();
  await expect(rideshare(page)).toBeChecked();
  await go(page).click();
  await expect(title(page, "Create your fleet")).toBeVisible();
}
async function emailForm(page: Page, email: string, kind = "Rideshare") {
  await page.route("**/fleet-core/**/signup", (r) => r.continue({ headers: { ...r.request().headers(), "x-forwarded-for": anyIp() } }));
  if (kind === "Rideshare") await pickRideshare(page);
  else {
    await page.goto("/signup");
    await page.getByRole("radio", { name: kind }).check({ force: true });
    await go(page).click();
  }
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByLabel("Full name").fill("Test Person");
  await page.getByLabel("Email").fill(email);
  await page.locator("#signup-password").fill(PASSWORD);
  await page.locator("#signup-confirm").fill(PASSWORD);
  await page.getByRole("checkbox").check();
}
/** Steps 2 to 5, from "What's your company called?" to the dashboard. */
async function finishSetup(page: Page, name: string) {
  await expect(title(page, "What's your company called?")).toBeVisible();
  await page.getByLabel("Company or fleet name").fill(name);
  await go(page).click();
  await go(page).click();
  await go(page).click();
  await expect(page.getByText("Rideshare", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create my fleet" }).click();
  await expect(title(page, `${name} is ready`)).toBeVisible({ timeout: 30_000 });
}
async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Someone new, from the Sign in page: the way in for a login made by Google, which has no password. */
async function newFromGoogle(page: Page, who: { email: string }) {
  await provider(page, who);
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(askTitle(page)).toBeVisible();
}

/* ── The choice ── */
test("1, 2, 3. The choice: Rideshare picked, four coming soon that click and keyboard can't pick, Back keeps it", async ({ page }) => {
  await page.goto("/signup");
  await expect(askTitle(page)).toBeVisible();
  for (const name of ["Delivery", "Taxi", "Trucking", "Shipping"]) {
    const row = page.getByRole("radio", { name: `${name} Coming soon` });
    await expect(row).toBeDisabled();
    await page.getByText(name, { exact: true }).click({ force: true });
    await expect(row).not.toBeChecked();
  }
  await expect(page.getByRole("radio")).toHaveCount(6);
  await rideshare(page).focus();
  // The keyboard moves between the two that are open, past the closed ones.
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: /^Rental/ })).toBeChecked();
  for (const key of ["ArrowUp", "Space"]) await page.keyboard.press(key);
  await expect(rideshare(page)).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(title(page, "Create your fleet")).toBeVisible();
  await page.getByRole("button", { name: /back/i }).click();
  await expect(askTitle(page)).toBeVisible();
  await expect(rideshare(page)).toBeChecked();
});

/* ── Email ── */
test("4. Email: one company for Rideshare, straight to the dashboard", async ({ page }) => {
  const email = newEmail();
  await emailForm(page, email);
  const sent = page.waitForRequest((r) => r.url().endsWith("/signup") && r.method() === "POST");
  await page.getByRole("button", { name: "Create account" }).click();
  expect((await sent).postDataJSON().serviceLines).toEqual(["rideshare"]);
  await dashboard(page);
  expect(company(email)).toMatch(/\|rideshare\|fleet$/);
  expect(await saved(page)).toBeNull();
  // Signing in another day is not asked again.
  await page.evaluate(() => localStorage.clear());
  await signIn(page, email);
  await dashboard(page);
});

test("4b. Email: Rental makes a company that rents cars, and nothing about drivers", async ({ page }) => {
  const email = newEmail();
  await emailForm(page, email, "Rental");
  const sent = page.waitForRequest((r) => r.url().endsWith("/signup") && r.method() === "POST");
  await page.getByRole("button", { name: "Create account" }).click();
  expect((await sent).postDataJSON().serviceLines).toEqual(["rental"]);
  await expect(page.getByText("No cars to rent yet")).toBeVisible({ timeout: 40_000 });
  expect(company(email)).toMatch(/\|rental\|fleet$/);
  expect(sql(`select count(*) from fleet.drivers where id = '${idOf(email)}'`)).toBe("0");
  expect(sql(`select count(*) from platform.user_roles u join platform.roles r on r.id = u.role_id where u.user_id = '${idOf(email)}' and r.name ilike '%driver%'`)).toBe("0");
});

test("5. Email already used: says so, nothing made", async ({ page }) => {
  const who = await newPerson();
  await emailForm(page, who.email);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").first()).toContainText(/already/i);
  expect(company(who.email)).toBe("");
});

test("6. Email with no signal: says so, keeps what was typed, then works", async ({ page }) => {
  const email = newEmail();
  await emailForm(page, email);
  await page.route("**/fleet-core/**/signup", (r) => r.abort());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(/Can't reach Roam right now/)).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.unroute("**/fleet-core/**/signup");
  await page.route("**/fleet-core/**/signup", (r) => r.continue({ headers: { ...r.request().headers(), "x-forwarded-for": anyIp() } }));
  await page.getByRole("button", { name: "Create account" }).click();
  await dashboard(page);
  expect(company(email)).toMatch(/\|rideshare\|fleet$/);
});

/* ── Google and Apple on the web ── */
for (const [no, name] of [["7", "Google"], ["8", "Apple"]] as const) {
  test(`${no}. ${name}: pick, leave, come back at step 2, finish`, async ({ page }) => {
    const who = await newPerson();
    const went = await provider(page, who);
    await pickRideshare(page);
    await page.getByRole("button", { name: `Continue with ${name}` }).click();
    await finishSetup(page, `Fleet ${name}`);
    expect(went[0].searchParams.get("provider")).toBe(name.toLowerCase());
    expect(company(who.email)).toBe(`Fleet ${name}|rideshare|fleet`);
    expect(await saved(page)).toBeNull();
    await page.getByRole("button", { name: "Go to my dashboard" }).click();
    await dashboard(page);
  });
}

test("9. Google from the Sign in page: asked, also when someone else left a pick behind", async ({ page }) => {
  const who = await newPerson();
  await provider(page, who);
  await pickRideshare(page);
  expect(await saved(page)).not.toBeNull();
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(askTitle(page)).toBeVisible();
  await expect(page.getByText(`Signed in as ${who.email}`)).toBeVisible();
  await go(page).click();
  await finishSetup(page, "Fleet From Sign In");
  expect(company(who.email)).toBe("Fleet From Sign In|rideshare|fleet");
});

test("10. Google stopped: back on the choice, and it can be tried again", async ({ page }) => {
  await provider(page, "cancel");
  await pickRideshare(page);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(askTitle(page)).toBeVisible();
  await go(page).click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
});

/* ── The phone app ── */
const APP = "co.roamenterprise.fleet://login";
test("11. Phone app: leave to Google, the app link brings them back at step 2", async ({ page }) => {
  const who = await newPerson();
  const phone = await androidPhone(page);
  await pickRideshare(page, testcopyUrl("fleet") + "/signup");
  await phone.open(`${APP}?code=${googleSaysYes(await phone.tapGoogle(), who.email)}`);
  await finishSetup(page, "Fleet Phone");
  expect(company(who.email)).toBe("Fleet Phone|rideshare|fleet");
});

test("12. Phone app closed while Google was open: it starts at step 2, not at Sign in", async ({ page }) => {
  const who = await newPerson();
  const phone = await androidPhone(page);
  await pickRideshare(page, testcopyUrl("fleet") + "/signup");
  const code = googleSaysYes(await phone.tapGoogle(), who.email);
  await phone.startBy(`${APP}?code=${code}`);
  await page.goto(testcopyUrl("fleet"));
  await finishSetup(page, "Fleet Reopened");
  expect(company(who.email)).toBe("Fleet Reopened|rideshare|fleet");
});

test("12b. Phone app, Google from the Sign in page: a new person is asked", async ({ page }) => {
  const who = await newPerson();
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl("fleet"));
  await phone.open(`${APP}?code=${googleSaysYes(await phone.tapGoogle(), who.email)}`);
  await expect(askTitle(page)).toBeVisible();
});

/* ── The kept pick ── */
test("13. A pick that is old, from the future, tampered with or coming soon: asked again", async ({ page }) => {
  const who = await newPerson();
  await newFromGoogle(page, who);
  await expect(askTitle(page)).toBeVisible();
  const at = Date.now();
  for (const bad of [{ kind: "rideshare", at: at - 61 * 60_000 }, { kind: "rideshare", at: at + 9e6 }, { kind: "taxi", at }, { kind: "rideshare" }, "junk"]) {
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [PICK, typeof bad === "string" ? bad : JSON.stringify(bad)]);
    await page.goto("/signup");
    await expect(askTitle(page)).toBeVisible();
  }
});

test("14, 31. Setup steps: reload keeps the pick; Back and Edit keep what was typed", async ({ page }) => {
  const who = await newPerson();
  await newFromGoogle(page, who);
  await go(page).click();
  await expect(title(page, "What's your company called?")).toBeVisible();
  await page.reload();
  await expect(title(page, "What's your company called?")).toBeVisible();
  const name = page.getByLabel("Company or fleet name");
  await name.fill("Kept Name");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(rideshare(page)).toBeChecked();
  await go(page).click();
  await expect(name).toHaveValue("Kept Name");
  await go(page).click();
  await page.getByLabel("Parish").selectOption("Portland");
  await go(page).click();
  await page.getByRole("button", { name: "Uber" }).click();
  await go(page).click();
  await expect(page.locator("dl")).toContainText(/Company\s*Kept Name\s*Parish\s*Portland\s*Runs\s*Rideshare/);
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(name).toHaveValue("Kept Name");
  await go(page).click();
  await expect(page.getByLabel("Parish")).toHaveValue("Portland");
});

test("15. ?from=roamdriver keeps its wording, and is asked too", async ({ page }) => {
  await pickRideshare(page, "/signup?from=roamdriver");
  await expect(page.getByText("Your Roam Driver account works here too.", { exact: false })).toBeVisible();
});

test("16. Links that name a kind can't pick one that is coming soon", async ({ page }) => {
  for (const line of ["rideshare", "rush_delivery", "taxi", "junk"]) await pickRideshare(page, `/signup?line=${line}`);
});

test("17. Storage blocked for the pick: Google still works, the choice is asked again", async ({ page }) => {
  const who = await newPerson();
  await provider(page, who);
  await page.addInitScript((k) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, v: string) {
      if (key === k) throw new DOMException("blocked", "QuotaExceededError");
      return set.call(this, key, v);
    };
  }, PICK);
  await pickRideshare(page);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(askTitle(page)).toBeVisible();
  await go(page).click();
  await expect(title(page, "What's your company called?")).toBeVisible();
});

/* ── People who are already in ── */
test("18, 19, 20. An owner with a company: dashboard, /signup goes there too, asking the server again changes nothing", async ({ page }) => {
  await signIn(page, owner.email, owner.password);
  await dashboard(page);
  await page.goto("/signup");
  await dashboard(page);

  const who = await newPerson();
  let s = await session(who.email);
  expect((await call("/fleet-owner/provision", { companyName: "Both Lines", serviceLines: ["rideshare"] }, s.access_token)).status).toBe(200);
  sql(`update public.organizations set service_lines='{rideshare,rush_delivery}' where owner_id='${who.id}'`);
  s = await session(who.email);
  for (const lines of [["rideshare"], ["rush_delivery"], undefined]) {
    const again = await call("/fleet-owner/provision", { companyName: "Other", serviceLines: lines }, s.access_token);
    expect(again.status).toBe(200);
  }
  expect(company(who.email)).toBe("Both Lines|rideshare,rush_delivery|fleet");
});

test("20b. A company that was handed over: the new owner isn't asked, the old owner can't take it back", async ({ page }) => {
  const [first, second] = [await newPerson(), await newPerson()];
  sql(`insert into public.organizations (id, owner_id, name, product_line, business_type, status) values ('${first.id}', '${second.id}', 'Handed Over', 'fleet', 'rideshare', 'active')`);
  const back = await call("/fleet-owner/provision", { companyName: "Mine Again", serviceLines: ["rideshare"] }, (await session(first.email)).access_token);
  expect([back.status, back.j.code]).toEqual([409, "company_handed_over"]);
  expect(company(second.email)).toBe("Handed Over|rideshare|fleet");
  await signIn(page, second.email);
  await dashboard(page);
});

test("21. Someone invited to a fleet's office sees the invite, not the choice", async ({ page }) => {
  const who = await newPerson();
  sql(`insert into platform.pending_invites (email, role_id, invited_by, scope_type, scope_id, metadata)
       select '${who.email}', id, '${who.id}', 'organization', 'a7e50000-0000-4000-8000-000000000001', '{"kind":"team"}'::jsonb from platform.roles where name='fleet_viewer'`);
  await signIn(page, who.email);
  await expect(page.getByRole("button", { name: "Accept and continue" })).toBeVisible();
  await expect(askTitle(page)).toHaveCount(0);
});

test("21b. The company check failed: never asked to start a fleet by mistake", async ({ page }) => {
  const who = await newPerson();
  await page.route("**/team/access", (r) => r.abort());
  const phone = await androidPhone(page);
  await page.goto(testcopyUrl("fleet"));
  await phone.open(`${APP}?code=${googleSaysYes(await phone.tapGoogle(), who.email)}`);
  await expect.poll(phone.signedIn).toBe(true);
  await page.waitForTimeout(4000);
  await expect(askTitle(page)).toHaveCount(0);
});

test("21c. No signal during the setup steps: what was typed stays, and it can be finished after", async ({ page }) => {
  const who = await newPerson();
  await newFromGoogle(page, who);
  // At the app's own address, where the phone app shows these steps.
  await page.goto("/");
  await go(page).click();
  await page.getByLabel("Company or fleet name").fill("Kept Through");
  let failed = 0;
  await page.route("**/team/access", (r) => { failed++; return r.abort(); });
  // Coming back to the app checks the sign-in again.
  await page.evaluate(() => {
    const as = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("visibilitychange"));
    };
    as("hidden");
    as("visible");
  });
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await expect(page.getByLabel("Company or fleet name")).toHaveValue("Kept Through");
  await page.unroute("**/team/access");
  await finishSetup(page, "Kept Through");
  expect(company(who.email)).toBe("Kept Through|rideshare|fleet");
});

const TEST_FLEET = "a7e50000-0000-4000-8000-000000000001";
test("32. A driver in a fleet: told so at / and /signup, never asked, and the server keeps them in their fleet", async ({ page }) => {
  const who = await newPerson();
  sql(`insert into fleet.workforce_memberships (organization_id, user_id, service_line) values ('${TEST_FLEET}', '${who.id}', 'rideshare');
       insert into public.driver_profiles (user_id, mode, fleet_id, status) values ('${who.id}', 'fleet', '${TEST_FLEET}', 'active')
         on conflict (user_id) do update set mode='fleet', fleet_id=excluded.fleet_id`);
  await provider(page, who);
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(title(page, "You already drive for a fleet")).toBeVisible(); // Google brings them back to /signup
  for (const path of ["/", "/signup"]) {
    await page.goto(path);
    await expect(title(page, "You already drive for a fleet")).toBeVisible();
    await expect(askTitle(page)).toHaveCount(0);
  }
  expect(await lookProblems(page)).toEqual([]);
  const profile = `select fleet_id from public.driver_profiles where user_id='${who.id}'`;
  const token = (await session(who.email)).access_token;
  const refused = async () => {
    const r = await call("/fleet-owner/provision", { companyName: "Mine", serviceLines: ["rideshare"] }, token);
    expect([r.status, r.j.code]).toEqual([409, "in_another_fleet"]);
    expect(company(who.email)).toBe("");
  };
  await refused();
  expect(sql(profile)).toBe(TEST_FLEET);
  // An older driver has only the profile; a newer one might have only the membership.
  sql(`update public.driver_profiles set fleet_id=null, mode='independent' where user_id='${who.id}'`);
  await refused();
  sql(`delete from fleet.workforce_memberships where user_id='${who.id}'; update public.driver_profiles set fleet_id='${TEST_FLEET}', mode='fleet' where user_id='${who.id}'`);
  await refused();
  // Out of that fleet: free to start one.
  sql(`update public.driver_profiles set fleet_id=null, mode='independent' where user_id='${who.id}'`);
  expect((await call("/fleet-owner/provision", { companyName: "Now Mine", serviceLines: ["rideshare"] }, token)).status).toBe(200);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator("#email")).toBeVisible();
});

test("33. Office staff who were paused: told so at / and /signup, never asked", async ({ page }) => {
  const who = await newPerson();
  sql(`insert into platform.user_roles (user_id, role_id, scope_type, scope_id, status)
       select '${who.id}', id, 'organization', '${TEST_FLEET}', 'suspended' from platform.roles where name='fleet_manager'`);
  await provider(page, who);
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(title(page, "Your access is paused")).toBeVisible(); // Google brings them back to /signup
  for (const path of ["/", "/signup"]) {
    await page.goto(path);
    await expect(title(page, "Your access is paused")).toBeVisible();
    await expect(askTitle(page)).toHaveCount(0);
  }
});

test("34. A new owner is let into their company the moment it is made", async () => {
  const who = await newPerson();
  const token = (await session(who.email)).access_token;
  const get = async (path: string) => {
    const res = await fetch(`${CORE}${path}`, { headers: { apikey: anon, Authorization: `Bearer ${token}`, "X-Roam-Product-Line": "fleet" } });
    return { status: res.status, j: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  // Every running copy of the server has just answered "no company".
  for (const r of await Promise.all(Array.from({ length: 8 }, () => get("/team/access")))) expect(r.j.portal).toBe(false);
  expect((await get("/settings/preferences")).status).toBe(403);
  expect((await call("/fleet-owner/provision", { companyName: "At Once", serviceLines: ["rideshare"] }, token)).status).toBe(200);
  for (const r of await Promise.all(Array.from({ length: 8 }, () => get("/team/access")))) expect([r.j.portal, r.j.organizationId]).toEqual([true, who.id]);
  expect((await get("/settings/preferences")).status).toBe(200);
});

test("22. Not you?: signed out, back to the choice, pick forgotten", async ({ page }) => {
  const who = await newPerson();
  await newFromGoogle(page, who);
  await go(page).click();
  await page.getByRole("button", { name: "Not you?" }).click();
  await expect(page.getByText("Already have a fleet?")).toBeVisible();
  await expect(askTitle(page)).toBeVisible();
  expect(await saved(page)).toBeNull();
});

test("23. Invite only: says so, no choice", async ({ page }) => {
  await page.route("**/platform-status", async (r) => {
    const real = await r.fetch();
    await r.fulfill({ response: real, json: { ...(await real.json()), registrationMode: "invite_only" } });
  });
  await page.goto("/signup");
  await expect(title(page, "Joining is by invite only")).toBeVisible();
  await expect(askTitle(page)).toHaveCount(0);
});

/* ── The server ── */
const REFUSED: [unknown, number, string][] = [
  ...[...CLOSED, "rush_delivery"].map((k): [unknown, number, string] => [[k], 403, "coming_soon"]),
  [["rideshare", "taxi"], 403, "coming_soon"],
  [["junk"], 400, "unknown_kind"],
  [[], 400, "unknown_kind"],
  ["rideshare", 400, "unknown_kind"],
];
test("24, 26. Server, email: every kind that isn't open is refused and no account is left", async () => {
  for (const [serviceLines, status, code] of REFUSED) {
    const email = newEmail();
    const r = await call("/signup", { email, password: PASSWORD, name: "Test Person", role: "admin", serviceLines });
    expect([r.status, r.j.code], JSON.stringify(serviceLines)).toEqual([status, code]);
    expect(account(email)).toBe("0");
  }
});

test("25, 26. Server, Google and Apple: the same, and no role or company is written", async () => {
  const who = await newPerson();
  const s = await session(who.email);
  for (const [serviceLines, status, code] of REFUSED) {
    const r = await call("/fleet-owner/provision", { companyName: "Nope", serviceLines }, s.access_token);
    expect([r.status, r.j.code], JSON.stringify(serviceLines)).toEqual([status, code]);
  }
  expect(company(who.email)).toBe("");
  expect(sql(`select coalesce(raw_app_meta_data->>'role','none') from auth.users where id='${who.id}'`)).toBe("none");
});

test("27. Server: phone apps already installed send no kind and get Rideshare", async () => {
  const email = newEmail();
  expect((await call("/signup", { email, password: PASSWORD, name: "Test Person", role: "admin" })).status).toBe(200);
  expect(company(email)).toMatch(/\|rideshare\|fleet$/);
  const who = await newPerson();
  expect((await call("/fleet-owner/provision", { companyName: "Old App" }, (await session(who.email)).access_token)).status).toBe(200);
  expect(company(who.email)).toBe("Old App|rideshare|fleet");
});

test("28. Server: Deliveries can't be bought", async () => {
  const before = sql("select count(*) from fleet.module_purchases");
  const r = await call("/fleet/module-checkout", { serviceLines: ["rush_delivery"] }, (await session(owner.email, owner.password)).access_token);
  expect([r.status, r.j.code]).toEqual([403, "coming_soon"]);
  expect(sql("select count(*) from fleet.module_purchases")).toBe(before);
});

// Its answer is an error with or without this change: a driver with no company can't be saved (docs/plans/fleet-signup-kind.md, Findings).
test("29. Server: driver sign-up through the same address isn't asked what it runs, and makes no company", async () => {
  const email = newEmail();
  const r = await call("/signup", { email, password: PASSWORD, name: "Test Driver", role: "driver" });
  expect(["coming_soon", "unknown_kind"]).not.toContain(r.j.code);
  expect(sql(`select raw_app_meta_data->>'role' from auth.users where id='${idOf(email)}'`)).toBe("driver");
  expect(company(email)).toBe("");
});

/* ── The look ── */
for (const [size, width, height] of [["phone", 393, 852], ["tablet", 820, 1180], ["desktop", 1440, 900]] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(() => {
      test.use({ viewport: { width, height } });
      test(`30. Look: ${size}, ${colorScheme}`, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("[pwa]")) errors.push(`${m.text()} ${m.location().url}`); }); // the offline helper is switched off for checks
        const shot = async (what: string) => {
          // Apple says its button is black. The small round buttons on this screen's lines have a taller touch area than they look: measured, not assumed.
          for (const name of ["Sign in", "Not you?"]) {
            const b = page.getByRole("button", { name, exact: true });
            if (!(await b.count())) continue;
            await b.scrollIntoViewIfNeeded();
            const tall = await b.evaluate((el) => {
              const r = el.getBoundingClientRect(), x = r.x + r.width / 2, mid = r.y + r.height / 2;
              return [-21, 21].every((d) => el.contains(document.elementFromPoint(x, mid + d)));
            });
            expect(tall, `${name} can be tapped 42px tall`).toBe(true);
          }
          const problems = (await lookProblems(page)).filter((p) => !/^small button \(\d+px\): (Sign in|Not you\?)$|^black button: Continue with Apple$/.test(p));
          expect(problems, `${what}-${size}-${colorScheme}`).toEqual([]);
          if (process.env.SIGNUP_SHOTS) await page.screenshot({ path: `${process.env.SIGNUP_SHOTS}/${what}-${size}-${colorScheme}.png` });
        };
        // Fleet's own dark switch, which stays on after someone signs out.
        if (colorScheme === "dark") await page.addInitScript(() => addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("dark")));
        await page.goto("/signup");
        await expect(askTitle(page)).toBeVisible();
        await shot("choice");
        // The whole choice and its button fit on the first view.
        await expect(go(page)).toBeInViewport({ ratio: 1 });
        if (size === "phone") {
          // No scrolling, not counting the test copy's own orange strip.
          const over = await page.evaluate(() => {
            const strip = [...document.querySelectorAll("body *")].reverse().find((e) => e.textContent?.startsWith("TEST COPY"));
            return document.documentElement.scrollHeight - innerHeight - (strip?.getBoundingClientRect().height ?? 0);
          });
          expect(over).toBeLessThanOrEqual(0);
        }
        await go(page).click();
        await expect(title(page, "Create your fleet")).toBeVisible();
        await shot("create");
        const who = await newPerson();
        await newFromGoogle(page, who);
        await expect(page.getByText(`Signed in as ${who.email}`)).toBeVisible();
        await shot("setup-choice");
        await expect(go(page)).toBeInViewport({ ratio: 1 });
        // Someone with no company is refused company data by the server: that is the rule working (company_gate.ts).
        const refused = /status of 403 .*\/(enterprise\/me\/modules|settings\/preferences|recon\/switch)$/;
        expect(errors.filter((e) => !refused.test(e))).toEqual([]);
      });
    });
  }
}

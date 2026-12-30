import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { btn, expect, isPhone, lit, person, PLUG_KEY, roamPerson, sBtn, sheet, sql, store, test, toast } from "./partnersCheckHelpers";
import { ADMIN_KEY, askPlug, go, keyOf, look, newStaff, staff, title, typeCode } from "./plugAdminHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, testcopyUrl } from "./testcopySlot";
import type { Page } from "@playwright/test";

const ANON = /SUPABASE_ANON_KEY=(.*)/.exec(spawnSync("docker", ["inspect", TESTCOPY_DB_CONTAINER.replace("supabase_db_", "supabase_edge_runtime_"), "--format", "{{range .Config.Env}}{{println .}}{{end}}"], { encoding: "utf8" }).stdout)![1].trim();
async function askSignIn(p: { email: string; password: string }) { const r = await fetch(`${TESTCOPY_API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: p.email, password: p.password }) }); return r.json(); }
const alive = async (s: any) => (await fetch(`${TESTCOPY_API}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` } })).ok;
const signOut = (s: any) => fetch(`${TESTCOPY_API}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` } });

const fill = async (page: Page, p: { email: string; password: string }) => { await page.getByLabel("Email").fill(p.email); await page.getByLabel("Password", { exact: true }).fill(p.password); await btn(page, "Sign in").click(); };
const invite = (email: string, access: string, by: string, extra: [string, string][] = []) => { const t = randomBytes(32).toString("hex"); sql(`insert into explorer.staff_invite (email, access, token_hash, created_by, sent_at${extra.map((e) => `, ${e[0]}`).join("")}) values (${lit(email)}, ${lit(access)}, ${lit(createHash("sha256").update(t).digest("hex"))}, ${lit(by)}, now()${extra.map((e) => `, ${e[1]}`).join("")})`); return `/admin/invite#${t}`; };
const toStaff = async (page: Page) => { if (isPhone(page)) { await page.getByRole("link", { name: "More" }).click(); await page.getByRole("link", { name: "Staff" }).click(); } else await page.getByRole("link", { name: "Staff" }).click(); };

test("sign in, set up the second step, come back with only the numbers (1)", async ({ page }) => {
  const p = await newStaff("support"); await page.goto("/admin/log"); await title(page, "Roam Plug Admin"); await look(page, "a1-sign-in"); await expect(btn(page, "Create an account")).toHaveCount(0);
  await btn(page, "Sign in").click(); await expect(page.getByText("Type your email and password.")).toBeVisible(); await fill(page, { ...p, password: "Wrong1234" }); await expect(page.getByText("Email or password is wrong.")).toBeVisible();
  await fill(page, p); await title(page, "Set up your second step"); await look(page, "a3-set-up"); const secret = await keyOf(page); await look(page, "a3-key");
  await btn(page, "Turn on").click(); await expect(page.getByText("Type all 6 numbers.")).toBeVisible(); await page.getByLabel("Type the 6 numbers").fill("000000"); await btn(page, "Turn on").click(); await expect(page.getByText("Those numbers didn't work. Try the next ones.")).toBeVisible();
  await typeCode(page, secret); await btn(page, "Turn on").click(); await title(page, "Log"); await expect(page).toHaveURL(/\/admin\/log$/);
  // Signing out leaves; coming back asks for the numbers only.
  await page.goto("/admin/account"); await expect(page.getByText(p.email)).toBeVisible(); await look(page, "e6-account"); await btn(page, "Sign out").click(); await title(page, "Roam Plug Admin"); await expect(page).toHaveURL(/\/admin\/?$/);
  await fill(page, p); await title(page, "Enter your code"); await expect(page.getByText("Nia New")).toBeVisible(); await look(page, "a4-code"); await typeCode(page, secret); await btn(page, "Continue").click(); await title(page, "Overview"); await page.reload(); await title(page, "Overview");
});

test("a customer, a store and someone removed: no way in (2)", async ({ page }) => {
  const p = await person("Cus Tomer"); await go(page, p, "/staff"); await title(page, "This page is for Roam staff"); await expect(page.getByText(p.email)).toBeVisible(); await expect(page.getByRole("navigation")).toHaveCount(0); await look(page, "a6-not-staff"); expect((await askPlug(p, "GET", "/staff")).status).toBe(403);
  const s = await store(); await go(page, s.owner, "/businesses"); await title(page, "This page is for Roam staff"); await btn(page, "Use another account").click(); await title(page, "Roam Plug Admin");
  // Removed while the page is open.
  const x = await staff("support"); await go(page, x, "/businesses"); await title(page, "Businesses"); sql(`update explorer.staff set removed_at = now() where user_id = ${lit(x.id)}`); await page.reload(); await title(page, "This page is for Roam staff"); await btn(page, "Open Roam Plug").click(); await expect(page).not.toHaveURL(/admin/);
});

test("each app keeps its own sign-in, in one browser and on another phone (5)", async ({ page }) => {
  const p = await staff("owner");
  // The same person is in Roam Plug too, with a sign-in of its own.
  await go(page, p, "/account"); await title(page, "My account");
  const plug = await askSignIn(p); await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(plug)]);
  await page.goto("/admin/account"); await btn(page, "Sign out").click(); await title(page, "Roam Plug Admin"); expect(await page.evaluate((k) => !!localStorage.getItem(k), PLUG_KEY)).toBe(true); expect(await alive(plug)).toBe(true); await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), ADMIN_KEY)).toBeNull();
  // The other way round: Roam Plug signs out, Admin stays.
  await fill(page, p); await title(page, "Enter your code"); await typeCode(page, p.secret); await btn(page, "Continue").click(); await title(page, "Overview"); const mine = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), ADMIN_KEY))!); await signOut(plug); expect(await alive(mine)).toBe(true); await page.reload(); await title(page, "Overview");
});

test("Google, a password email and a stopped sign-in come back to Admin (5)", async ({ page }) => {
  let asked = ""; await page.route(/\/auth\/v1\/authorize/, (r) => { asked = r.request().url(); return r.fulfill({ status: 302, headers: { location: new URL("/admin/?error=access_denied", page.url()).href } }); });
  await page.goto("/admin/staff"); await btn(page, "Continue with Google").click(); await expect(page.getByText("That sign-in stopped. Try again.")).toBeVisible(); expect(decodeURIComponent(asked)).toContain("/admin/"); expect(asked).toContain("prompt=select_account"); await title(page, "Roam Plug Admin");
  const p = await staff("viewer"); await page.getByLabel("Email").fill(p.email); await btn(page, "Forgot password").click(); await title(page, "Forgot password"); await expect(page.getByLabel("Email")).toHaveValue(p.email); await look(page, "a2-forgot"); let body = ""; await page.route(/\/auth\/v1\/recover/, (r) => { body = r.request().url(); return r.fulfill({ json: {} }); }); await btn(page, "Send link").click(); await expect(page.getByText(/If that email has an account, we sent a link/)).toBeVisible(); expect(decodeURIComponent(body)).toContain("/admin/"); await look(page, "a2-sent"); await btn(page, "Back to sign in").click(); await title(page, "Roam Plug Admin");
  // The link in the email opened: a new password, after the numbers.
  const s = await askSignIn(p); await page.evaluate(([k, v]) => { localStorage.setItem(k, v); sessionStorage.setItem("plug-admin-set-password", "1"); }, [ADMIN_KEY, JSON.stringify(s)]);
  await page.goto("/admin"); await title(page, "Enter your code"); await typeCode(page, p.secret); await btn(page, "Continue").click(); await title(page, "Set a new password"); await page.getByLabel("New password").fill("short"); await btn(page, "Save").click(); await expect(page.getByText("Your password needs all three.")).toBeVisible(); await look(page, "a2-new"); await page.getByLabel("New password").fill(`Bb2${randomUUID()}`); await btn(page, "Save").click(); await toast(page, "Password saved"); await title(page, "Overview");
});

test("invite: accept with a new second step, then it's used (18)", async ({ page }) => {
  const by = await staff("owner"); const p = await person("Ivy Invited"); const link = invite(p.email, "support", by.id);
  await page.goto(link); await title(page, "You're invited"); await expect(btn(page, "Create an account")).toBeVisible(); await look(page, "a5-signed-out"); await expect(page).toHaveURL(/\/admin\/invite$/);
  await fill(page, p); await expect(page.getByText("Oda Owner invited you to Roam Plug Admin as Support.")).toBeVisible(); await look(page, "a5-invited"); await btn(page, "Next").click(); await title(page, "Set up your second step"); const secret = await keyOf(page); await typeCode(page, secret); await btn(page, "Turn on").click(); await btn(page, "Accept").click(); await toast(page, "Welcome to Roam Plug Admin"); await title(page, "Overview");
  await page.goto(link); await title(page, "You're already staff"); await btn(page, "Open Roam Plug Admin").click(); await title(page, "Overview"); await page.goto("/admin/log"); await expect(page.getByText("Ivy Invited joined").first()).toBeVisible();
});
test("invite: ended, cancelled, used, another email, not confirmed, no link (18)", async ({ page }) => {
  const by = await staff("owner"); const p = await person("Ivy Invited"); await go(page, p);
  for (const [extra, words] of [[["expires_at", "now() - interval '1 day'"], "This invite has expired"], [["cancelled_at", "now()"], "This invite was cancelled"], [["accepted_at", "now()"], "This invite was used already"]] as [[string, string], string][]) { await page.goto("/admin"); await page.goto(invite(p.email, "viewer", by.id, [extra])); await title(page, words); }
  await look(page, "a5-used"); await btn(page, "Go to sign in").click(); await title(page, "This page is for Roam staff");
  await page.goto(invite(`other-${randomUUID().slice(0, 6)}@local.test`, "viewer", by.id)); await title(page, "This invite is for another email"); await expect(page.getByText(p.email)).toBeVisible(); await look(page, "a5-other"); await btn(page, "Use another account").click(); await title(page, "You're invited");
  const u = await person("Una Unconfirmed"); await go(page, u); const link = invite(u.email, "viewer", by.id); sql(`update auth.users set email_confirmed_at = null where id = ${lit(u.id)}`); await page.goto(link); await title(page, "Confirm your email first"); await look(page, "a5-unconfirmed"); sql(`update auth.users set email_confirmed_at = now() where id = ${lit(u.id)}`); await btn(page, "Try again").click(); await title(page, "You're invited");
  await page.evaluate(() => sessionStorage.clear()); await page.goto("/admin/log"); await page.goto("/admin/invite"); await title(page, "This invite has ended"); await page.goto("/admin/invite#nonsense"); await title(page, "This invite has ended");
});

test("staff: invite, send again, cancel, change, remove (18, 19)", async ({ page }) => {
  const me = await staff("owner"); const sam = await staff("support", `Sam ${randomUUID().slice(0, 5)}`); const roam = await roamPerson("platform_owner"); sql(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"full_name":"Dom Inion"}' where id = ${lit(roam.id)}`); await go(page, me); await title(page, "Overview"); await toStaff(page); await title(page, "Staff"); await page.reload(); await title(page, "Staff");
  const row = (t: string) => page.getByTestId("person").filter({ hasText: t }); await expect(row(me.email)).toContainText("You"); await expect(row(me.email).getByRole("button")).toHaveCount(0); await expect(row(sam.email)).toContainText("Support"); await row(roam.email).getByRole("button", { name: /^About/ }).click(); await expect(page.getByText(/access is given in Dominion/)).toBeVisible(); await page.keyboard.press("Escape"); await look(page, "e4-staff");
  const email = `inv-${randomUUID().slice(0, 8)}@local.test`; await btn(page, "Invite").click(); await sBtn(page, "Send invite").click(); await expect(sheet(page).getByText("Check this email.")).toBeVisible(); await look(page, "e5-invite"); await sheet(page).getByLabel("Email").fill(email); await sheet(page).getByText("Viewer", { exact: true }).click(); await sBtn(page, "Send invite").click(); await expect(sheet(page)).toHaveCount(0); const inv = page.getByTestId("invite").filter({ hasText: email }); await expect(inv).toContainText("Viewer");
  await btn(page, "Invite").click(); await sheet(page).getByLabel("Email").fill(email); await sBtn(page, "Send invite").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await sBtn(page, "Not now").click(); await inv.scrollIntoViewIfNeeded(); await look(page, "e4-invited"); await inv.getByRole("button", { name: "Send again" }).click(); await expect(page.locator("[data-toast]")).toBeVisible(); await inv.getByRole("button", { name: "Cancel invite" }).click(); await look(page, "e4-cancel"); await sBtn(page, "Cancel invite").click(); await toast(page, "Invite cancelled"); await expect(inv).toHaveCount(0);
  const menu = async (item: string) => { await row(sam.email).getByRole("button", { name: /^More for/ }).click(); await page.getByRole("menuitem", { name: item }).click(); }; await menu("Change access"); await sheet(page).getByText("Viewer", { exact: true }).click(); await look(page, "e4-change"); await sBtn(page, "Save").click(); await toast(page, `${sam.name} is Viewer now`); await expect(row(sam.email)).toContainText("Viewer"); expect((await askPlug(sam, "POST", "/staff/invite", { email, access: "viewer" })).status).toBe(403);
  await menu("Remove"); await look(page, "e4-remove"); await page.goBack(); await expect(sheet(page)).toHaveCount(0); await menu("Remove"); await sBtn(page, "Remove").click(); await toast(page, `${sam.name} is removed`); await expect(row(sam.email)).toHaveCount(0); expect((await askPlug(sam, "GET", "/staff")).status).toBe(403);
  await page.goto("/admin/log?kind=staff"); await expect(page.getByText("Oda Owner removed someone").first()).toBeVisible(); await expect(page.getByText(new RegExp(`${sam.name}`)).first()).toBeVisible();
});

test("a viewer looks everywhere and changes nothing; support doesn't touch staff (4)", async ({ page }) => {
  const s = await store("waiting"); await s.item({ name: "Loose part" }); const v = await staff("viewer"); await go(page, v, `/businesses/${s.id}`); await title(page, s.name); for (const n of ["Approve", "Suspend", "Reopen", "More actions"]) await expect(btn(page, n)).toHaveCount(0);
  await page.goto(`/admin/not-linked?business=${s.id}`); await expect(page.getByTestId("loose")).toHaveCount(1); await expect(page.getByRole("button", { name: /^Link/ })).toHaveCount(0); await page.goto("/admin/staff"); await expect(page.getByTestId("person").first()).toBeVisible(); await expect(page.getByRole("button", { name: /Invite|^More for|^About|Send again/ })).toHaveCount(0); await page.goto("/admin/log"); await title(page, "Log");
  await go(page, await staff("support"), "/staff"); await expect(page.getByTestId("person").first()).toBeVisible(); await expect(page.getByRole("button", { name: /Invite|^More for|Send again/ })).toHaveCount(0);
});

test("my account: look, and a new second step in place of the old (1)", async ({ page }) => {
  const p = await staff("support"); await go(page, p, "/account"); await btn(page, "Dark").click(); await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true); await page.reload(); await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true); await btn(page, "Light").click();
  await btn(page, "Change").click(); const secret = await keyOf(page); await look(page, "e6-second"); await typeCode(page, secret); await sBtn(page, "Turn on").click(); await toast(page, "Second step changed"); expect(sql(`select count(*) from auth.mfa_factors where user_id = ${lit(p.id)} and status = 'verified'`)).toBe("1"); await btn(page, "Sign out").click(); await fill(page, p); await title(page, "Enter your code"); await typeCode(page, secret); await btn(page, "Continue").click(); await title(page, "Overview");
});

test("the log: who, what, when, and a file (20)", async ({ page }) => {
  const p = await staff("owner"); const who = `=Log ${randomUUID().slice(0, 5)}`; sql(`update auth.users set raw_user_meta_data = raw_user_meta_data || jsonb_build_object('full_name', ${lit(who)}) where id = ${lit(p.id)}`); const s = await store("waiting");
  await go(page, p, `/businesses/${s.id}`); await btn(page, "Approve").click(); await sBtn(page, "Approve").click(); await toast(page, "Approved"); await page.goto(`/admin/log?who=${p.id}`); await expect(page.getByTestId("act")).toHaveCount(1); await expect(page.getByText(`${who} approved a business`)).toBeVisible(); await expect(page.getByText("Today")).toBeVisible(); await look(page, "e3-log");
  const down = page.waitForEvent("download"); if (isPhone(page)) { await btn(page, "More actions").click(); await page.getByRole("menuitem", { name: "Download" }).click(); } else await btn(page, "Download").click(); const csv = readFileSync((await (await down).path())!, "utf8"); expect(csv).toContain(`"'${who}"`); expect(csv).toContain(s.name); expect(csv.trim().split("\r\n")).toHaveLength(2);
  if (isPhone(page)) { await btn(page, "Filters").click(); await look(page, "e3-filters"); await sheet(page).getByLabel("What").selectOption("photo"); await sBtn(page, "Show").click(); } else { await btn(page, "What: Everything").click(); await page.getByRole("menuitem", { name: "Photos" }).or(page.getByRole("menuitemradio", { name: "Photos" })).click(); } await expect(page.getByText("Nothing found")).toBeVisible(); await look(page, "e3-none"); await btn(page, "Clear search").click(); await expect(page.getByTestId("act").first()).toBeVisible();
});

test("the old Partners Admin address (21)", async ({ page }) => {
  const at = testcopyUrl("partners"); await page.goto(`${at}/admin`); await expect(page).toHaveURL(/:\d+\/admin\/?$/); await title(page, "Roam Plug Admin"); await page.goto(`${at}/admin/businesses`); await title(page, "Roam Plug Admin");
  const s = await store(); await page.goto(`${at}/sign-in`); await page.evaluate(([k, v]) => localStorage.setItem(k, v), [ADMIN_KEY.replace("roamplug-admin", "partners"), JSON.stringify(s.owner.session)]); await page.goto(`${at}/admin`); await expect(page.getByText(s.name).first()).toBeVisible(); await expect(page).toHaveURL(`${at}/`);
});

test("every icon name written in Admin is a real one", async ({ page }) => {
  const names = new Set<string>(["chevron_left"]); const walk = (d: string) => { for (const i of readdirSync(d, { withFileTypes: true })) { const f = join(d, i.name); if (i.isDirectory()) walk(f); else if (/\.tsx?$/.test(i.name)) for (const m of readFileSync(f, "utf8").matchAll(/\b(?:icon|line)\s*[:=]\s*\{?['"]([a-z][a-z0-9_]+)['"]|<Icon name="([a-z][a-z0-9_]+)"|\? '([a-z]+_[a-z_0-9]+)' : '([a-z]+_[a-z_0-9]+)'/g)) for (const n of m.slice(1)) if (n) names.add(n); } }; walk(join(process.cwd(), "apps/plug/src/admin"));
  await page.goto("/admin"); const bad = await page.evaluate(async (all) => { await document.fonts.load("40px 'Material Symbols Rounded'"); return all.filter((n) => { const s = document.createElement("span"); s.className = "material-symbols-rounded"; s.style.cssText = "font:40px 'Material Symbols Rounded';position:absolute;white-space:nowrap;letter-spacing:normal"; s.textContent = n; document.body.append(s); const w = s.offsetWidth; s.remove(); return w > 44; }); }, [...names]); expect(names.size).toBeGreaterThan(30); expect(bad).toEqual([]);
});

test("my account: Map data leads to the map's licence, on every size @tablet", async ({ page }) => {
  const p = await staff("support"); await go(page, p, "/account"); const link = page.getByRole("link", { name: "© OpenStreetMap" }); await expect(link).toBeVisible(); await expect(link).toHaveAttribute("href", "https://www.openstreetmap.org/copyright"); await look(page, "e6-map-data");
});

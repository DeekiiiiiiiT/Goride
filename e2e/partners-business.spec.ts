import { randomUUID } from "node:crypto";
import { as, btn, call, expect, isPhone, lit, look, menu, open, person, putPin, roamPerson, sBtn, secondStep, sha, sheet, sql, store, test, toast } from "./partnersCheckHelpers";

const invite = async (s: Awaited<ReturnType<typeof store>>, email: string, role: string) => { const r = await s.must("POST", "/invites", { email, role }); const token = sha(randomUUID()); sql(`update partners.invite set token_hash = ${lit(sha(token))} where id = ${lit(r.inviteId)}`); return `/invite#${token}`; };

test("sign in: empty, wrong, unknown email, right; sign out; reopen (done 36, 39)", async ({ page }) => {
  const s = await store(); await page.goto("/stock"); await expect(page).toHaveURL(/sign-in/); await look(page, "sign-in");
  await btn(page, "Sign in").click(); await expect(page.getByText("Enter your email and password.")).toBeVisible();
  for (const e of [s.owner.email, "nobody-here@local.test"]) { await page.getByLabel("Email").fill(e); await page.getByLabel("Password", { exact: true }).fill("Wrong1234"); await btn(page, "Sign in").click(); await expect(page.getByText("Email or password is wrong.")).toBeVisible(); }
  await look(page, "sign-in-wrong"); await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").click(); await expect(page).toHaveURL(/\/stock$/);
  await page.goto("/sign-in"); await expect(page.getByText(s.name).first()).toBeVisible(); await expect(page).not.toHaveURL(/sign-in/); // already signed in
  await page.goto("/account"); await look(page, "account"); await btn(page, "Sign out").click(); await expect(page).toHaveURL(/sign-in/); await page.goBack().catch(() => null); await expect(page).toHaveURL(/sign-in/);
});

test("reset password says the same for any email (done 36)", async ({ page }) => {
  await page.goto("/sign-in"); await btn(page, "Forgot password").click(); await look(page, "reset"); await btn(page, "Send link").click(); await expect(page.getByText("Enter your email.")).toBeVisible();
  await page.getByLabel("Email").fill(`nobody-${randomUUID().slice(0, 6)}@local.test`); await btn(page, "Send link").click(); await expect(page.getByText("If that email has an account, we sent a link.")).toBeVisible(); await btn(page, "Back to sign in").click(); await expect(page).toHaveURL(/sign-in/);
});

test("a new person makes an account and joins; closed halfway it keeps the fields (done 1, 2, 39)", async ({ page }) => {
  await page.goto("/create-account"); await btn(page, "Create account").click(); await expect(page.getByText("Your password needs all three.")).toBeVisible(); await look(page, "create-account");
  await page.getByLabel("Your name").fill("Nina New"); await page.getByLabel("Email").fill(`ui-${randomUUID().slice(0, 10)}@local.test`); await page.getByLabel("Password", { exact: true }).fill("Goodpass1"); await btn(page, "Create account").click();
  await expect(page.getByRole("heading", { name: "Your business" })).toBeVisible(); await btn(page, "Next").click(); await expect(page.getByText("Enter your business name.")).toBeVisible(); await look(page, "join-1-error");
  await page.getByLabel("Business name").fill("Nina's Parts"); await page.getByLabel("Phone").fill("876-555-0111"); await page.getByLabel("Parish").selectOption("Portland"); await look(page, "join-1"); await btn(page, "Next").click();
  await expect(page.getByRole("heading", { name: "Your shop" })).toBeVisible(); await page.getByLabel("Shop name").fill("Harbour shop"); await expect(page.getByText("Enter your business name.")).toHaveCount(0); await btn(page, "Next").click(); await expect(page.getByText("Enter the address.")).toBeVisible(); await page.getByLabel("Address").fill("1 Harbour Street"); await expect(page.getByText("Enter the address.")).toHaveCount(0); await expect(page.getByText("Put the pin on the shop.")).toBeVisible(); await putPin(page); await expect(page.getByText("Put the pin on the shop.")).toHaveCount(0); await page.reload(); await expect(page.getByLabel("Shop name")).toHaveValue("Harbour shop"); await look(page, "join-2");
  await btn(page, "Next").click(); await expect(page.getByText("Coming soon")).toHaveCount(3); await look(page, "join-3"); await btn(page, "Finish").click(); await expect(page.getByRole("heading", { name: "You're in" })).toBeVisible(); await look(page, "joined");
  await btn(page, "Go to Home").click(); await expect(page.getByText(/Roam is checking/)).toBeVisible(); await expect(page.getByText("No stock yet")).toBeVisible(); await look(page, "home-waiting");
});

test("my account names each way to sign in once", async ({ page }) => {
  const s = await store(); sql(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"providers":["email","google","phone"]}'::jsonb where email = ${lit(s.owner.email)}`);
  await page.goto("/sign-in"); await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").click(); await expect(page.getByText(s.name).first()).toBeVisible();
  await page.goto("/account"); await expect(page.getByText("Email and password, Google, Phone", { exact: true })).toBeVisible(); await look(page, "account-ways");
});

test("an account that already has a Roam role joins too (done 1)", async ({ page }) => {
  const p = await person("Danny Driver"); await open(page, p); await expect(page.getByRole("heading", { name: "Your business" })).toBeVisible();
});

test("invite: the right person joins once; wrong person, used and made-up links say so (done 20)", async ({ page }) => {
  const s = await store(); const [ann, bob] = [await person("Ann Invited"), await person("Bob Wrong")]; const link = await invite(s, ann.email, "manager");
  await page.goto(link); await expect(page.getByText(s.name)).toBeVisible(); await look(page, "invite-signed-out"); expect(page.url()).not.toContain("#");
  const wrong = await as(page, bob, link); await expect(wrong.getByText(/You're signed in as/)).toBeVisible(); await expect(btn(wrong, "Accept invite")).toHaveCount(0); await look(wrong, "invite-wrong");
  await btn(wrong, "Switch account").click(); await expect(btn(wrong, "Use a password")).toBeVisible(); await expect(wrong.getByText(ann.email)).toBeVisible(); await wrong.context().close();
  // Google opens with the invited email suggested, and the invite is remembered for the way back.
  let asked = ""; await page.route(/\/auth\/v1\/authorize/, (r) => { asked = r.request().url(); return r.abort(); });
  await btn(page, "Continue with Google").click(); await expect.poll(() => asked).toContain(`login_hint=${encodeURIComponent(ann.email)}`); await page.unroute(/\/auth\/v1\/authorize/);
  await page.goto(link); await expect(btn(page, "Create an account")).toBeVisible(); await btn(page, "Create an account").click(); await expect(page.getByText(`Then you can join ${s.name}`)).toBeVisible(); await btn(page, "I have an account").click(); await expect(page.getByText(`Sign in to join ${s.name}`)).toBeVisible(); await look(page, "invite-sign-in"); await page.goto(link);
  await btn(page, "Use a password").click(); await expect(page.getByLabel("Email")).toHaveValue(ann.email); await page.getByLabel("Password", { exact: true }).fill(ann.password); await btn(page, "Sign in").click();
  await expect(btn(page, "Accept invite")).toBeVisible(); await look(page, "invite"); await btn(page, "Accept invite").click(); await toast(page, "You've joined"); await expect(page.getByText(s.name).first()).toBeVisible();
  const again = await as(page, bob, link); await expect(again.getByText("This invite has ended")).toBeVisible(); await again.goto(`/invite#${"a".repeat(64)}`); await again.reload(); await expect(again.getByText("This invite has ended")).toBeVisible(); await look(again, "invite-ended"); await again.context().close();
});

test("staff page: invite, cancel, roles, last owner, remove, leave (done 21, 22)", async ({ page }) => {
  const s = await store(); await s.item({}); const [m, k] = [await s.join("Mary Manager", "manager"), await s.join("Kerry Staff", "staff")]; await open(page, s.owner, "/staff"); await expect(page.getByText("Mary Manager")).toBeVisible(); await look(page, "staff");
  await btn(page, "Invite").click(); await sBtn(page, "Send invite").click(); await expect(sheet(page).getByText("Enter their email.")).toBeVisible(); await look(page, "invite-sheet"); await sheet(page).getByLabel("Email").fill("new-one@local.test"); await sBtn(page, "Send invite").click(); await toast(page, /invite/i); await expect(page.getByText("new-one@local.test")).toBeVisible(); await look(page, "staff-invited");
  await menu(page, "Cancel invite", "Options for new-one@local.test"); await sBtn(page, "Cancel invite").click(); await toast(page, "Invite cancelled");
  await btn(page, "Options for Olive Owner").click(); await page.getByRole("menuitem", { name: /Leave/ }).click(); await sBtn(page, "Leave").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await look(page, "last-owner"); await sBtn(page, "Cancel").click();
  const other = await as(page, k, "/stock"); await expect(other.getByText("Oil filter")).toBeVisible();
  const told = expect(other.getByText(/no longer have access/)).toBeVisible({ timeout: 20_000 }); told.catch(() => undefined); // a background read can move them out before the tap below
  await menu(page, "Remove", "Options for Kerry Staff"); await sBtn(page, "Remove").click(); await toast(page, "Kerry Staff was removed");
  await other.getByText("Oil filter").click({ timeout: 2000 }).catch(() => undefined); await told; await expect(other.getByText("Oil filter")).toHaveCount(0); await other.context().close();
  await menu(page, "Change role", "Options for Mary Manager"); await sheet(page).getByText("Owner", { exact: true }).click(); await look(page, "role"); await sBtn(page, "Save role").click(); await expect(sheet(page)).toHaveCount(0);
  await btn(page, "Options for Olive Owner").click(); await page.getByRole("menuitem", { name: /Leave/ }).click(); await sBtn(page, "Leave").click(); await expect(page.getByRole("heading", { name: "Your business" })).toBeVisible(); expect((await call(m, "GET", "/me")).body.businesses[0].role).toBe("owner");
});

test("business, shops and sections: edit, add, close (done 2)", async ({ page }) => {
  const s = await store(); await s.item({}); await open(page, s.owner, "/business"); await look(page, "business"); await page.getByLabel("Phone").fill("876-555-0199"); await btn(page, "Save").click(); await toast(page, "Saved");
  await page.goto("/shops"); await look(page, "shops"); await btn(page, "Add shop").click(); await page.getByLabel("Shop name").fill("Second shop"); await page.getByLabel("Address").fill("2 Main Street"); await page.getByLabel("Phone").fill("876-555-0122"); await page.getByLabel("Parish").selectOption("Trelawny"); await putPin(page); await look(page, "shop-new"); await btn(page, /Save|Add shop/).last().click(); await expect(page.getByText("Second shop").first()).toBeVisible();
  await page.goto(`/shops/${s.shop}`); await expect(page.getByLabel("Shop name")).toHaveValue("Main shop"); await look(page, "shop"); await menu(page, "Close shop"); await sBtn(page, "Close shop").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await look(page, "close-shop"); await sBtn(page, "Cancel").click();
  await page.goto("/sections"); await expect(page.getByText("Coming soon")).toHaveCount(3); await look(page, "sections");
  await page.goto("/business"); await menu(page, "Close business"); await expect(sBtn(page, "Close business")).toBeDisabled(); await sheet(page).getByLabel(/^Type/).fill(s.name); await look(page, "close-business"); await sBtn(page, "Close business").click(); await expect(page.getByText("This business is closed")).toBeVisible(); await look(page, "closed");
});

const closeIt = (id: string) => sql(`update partners.business set status = 'closed', closed_at = now() where id = ${lit(id)}`);
const closed = (page: Parameters<typeof btn>[0]) => expect(page.getByText("This business is closed")).toBeVisible();
test("a closed business: my account, sign out, and never stuck", async ({ page }) => {
  const s = await store(); closeIt(s.id); await open(page, s.owner, "/stock"); await closed(page); await expect(page.getByText(`Signed in as ${s.owner.email}`)).toBeVisible(); await expect(btn(page, "Your businesses")).toHaveCount(0); await look(page, "closed-only");
  await btn(page, "My account").click(); await expect(btn(page, "Delete my account")).toBeVisible(); await look(page, "closed-account"); await page.reload(); await btn(page, "Back").click(); await closed(page);
  await btn(page, "Add a business").click(); await expect(page).toHaveURL(/\/join$/); await page.goto("/"); await closed(page);
  await btn(page, "Sign out").click(); await expect(page).toHaveURL(/sign-in/); await page.reload(); await expect(page).toHaveURL(/sign-in/);
  // Closed, and one that's open: that one opens by itself. Going back to the closed one is still not a trap.
  const b = await store(); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(b.id)}, ${lit(s.owner.id)}, 'manager', ${lit(b.owner.id)})`);
  await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").click(); await expect(page.getByText(b.name).first()).toBeVisible();
  await btn(page, /^Business: /).click(); await sheet(page).getByText(s.name).click(); await closed(page); await btn(page, "Your businesses").click(); await sheet(page).getByText(b.name).click(); await expect(btn(page, /^Business: /)).toBeVisible();
});

test("a store's sign-in at Admin: another account, and straight to Admin after", async ({ page }) => {
  const s = await store(); closeIt(s.id); const roam = await roamPerson("platform_owner"); await open(page, s.owner, "/admin"); await expect(page.getByText("Roam staff only")).toBeVisible(); await expect(page.getByText(`Signed in as ${s.owner.email}`)).toBeVisible(); await look(page, "admin-not-staff");
  let asked = ""; await btn(page, "Use another account").click(); await expect(page.getByRole("heading", { name: "Partners Admin" })).toBeVisible(); await expect(page).toHaveURL(/\/admin$/);
  await page.route(/\/auth\/v1\/authorize/, (r) => { asked = r.request().url(); return r.abort(); }); await btn(page, "Continue with Google").click(); await expect.poll(() => asked).toContain("prompt=select_account"); await page.goto("/admin");
  await page.getByLabel("Email").fill(roam.email); await page.getByLabel("Password", { exact: true }).fill(roam.password); await btn(page, "Sign in").click(); await expect(page).toHaveURL(/\/admin$/); await expect(page.getByText("One more step")).toBeVisible();
});

test("Admin has its own sign-in page, at its own address", async ({ page }) => {
  const title = (name: string) => expect(page.getByRole("heading", { name })).toBeVisible(); const roam = await roamPerson("platform_owner"); const s = await store();
  await page.goto("/admin."); await title("Partners Admin"); await expect(page).toHaveURL(/\/admin$/); await expect(btn(page, "Create an account")).toHaveCount(0); await look(page, "admin-sign-in");
  await btn(page, "Sign in").click(); await expect(page.getByText("Enter your email and password.")).toBeVisible();
  await page.getByLabel("Email").fill(roam.email); await page.getByLabel("Password", { exact: true }).fill("Wrong1234"); await btn(page, "Sign in").click(); await expect(page.getByText("Email or password is wrong.")).toBeVisible();
  await btn(page, "Forgot password").click(); await title("Reset your password"); await btn(page, "Back to sign in").click(); await title("Partners Admin");
  // Google stopped half way: the message is on Admin's page, not the stores' one.
  await page.route(/\/auth\/v1\/authorize/, (r) => r.fulfill({ status: 302, headers: { location: new URL("/?error=access_denied", page.url()).href } }));
  await btn(page, "Continue with Google").click(); await expect(page.getByText("That sign-in stopped. Try again.")).toBeVisible(); await title("Partners Admin");
  // A deeper page is kept through sign-in.
  await page.goto("/admin/log"); await title("Partners Admin"); await page.getByLabel("Email").fill(roam.email); await page.getByLabel("Password", { exact: true }).fill(roam.password); await btn(page, "Sign in").click(); await title("One more step"); await secondStep(page); await expect(page).toHaveURL(/\/admin\/log$/);
  // A store that came here by mistake goes to its own page, and then to its own shop.
  await page.goto("/admin/account"); await btn(page, "Sign out").click(); await title("Partners Admin"); await expect(page).toHaveURL(/\/admin$/); await btn(page, "Business sign-in").click(); await title("Roam Plug Partners"); await expect(page).toHaveURL(/sign-in$/); await expect(btn(page, "Create an account")).toBeVisible();
  await page.getByLabel("Email").fill(s.owner.email); await page.getByLabel("Password", { exact: true }).fill(s.owner.password); await btn(page, "Sign in").click(); await expect(page.getByText(s.name).first()).toBeVisible(); await expect(page).not.toHaveURL(/admin/);
});

test("two businesses: switching clears the first one's things (done 39)", async ({ page }) => {
  const [a, b] = [await store(), await store()]; await a.item({ name: "Only in A" }); await b.item({ name: "Only in B" }); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(b.id)}, ${lit(a.owner.id)}, 'manager', ${lit(b.owner.id)})`);
  await open(page, a.owner, "/stock"); await btn(page, /^Business: /).click(); await look(page, "businesses"); await sheet(page).getByText(b.name).click(); await expect(sheet(page)).toHaveCount(0); await page.goto("/stock"); await expect(page.getByText("Only in B")).toBeVisible(); await expect(page.getByText("Only in A")).toHaveCount(0);
});

test("suspended: look, don't touch, but people can still be removed (done 23)", async ({ page }) => {
  const s = await store(); const id = await s.item({}); await s.join("Kerry Staff", "staff"); sql(`update partners.business set status = 'suspended', status_reason = 'Checking stock' where id = ${lit(s.id)}`);
  await open(page, s.owner, `/stock/${id}`); await expect(page.getByText(/Checking stock/)).toBeVisible(); await expect(btn(page, "Sell").first()).toBeDisabled(); await look(page, "suspended"); await page.goto("/staff"); await expect(btn(page, "Invite")).toBeDisabled(); await menu(page, "Remove", "Options for Kerry Staff"); await sBtn(page, "Remove").click(); await toast(page, "was removed");
});

test("my account: name, light mode, and deleting is refused for the last owner (done 21, 37)", async ({ page }) => {
  const s = await store(); await s.item({}); await open(page, s.owner, "/account"); await page.getByLabel("Your name").fill("Olive Grant"); await btn(page, "Save").click(); await toast(page, "Saved"); await page.getByRole("switch", { name: "Dark mode" }).click(); await look(page, "account-light");
  for (const [p, n] of [["/", "home"], ["/stock", "stock"], ["/moves", "moves"]]) { await page.goto(p); await expect(page.getByText(/Oil filter/).first()).toBeVisible(); await look(page, `${n}-light`); }
  await page.goto("/account"); await btn(page, "Delete my account").click(); await expect(page.getByText("Hand over your business first")).toBeVisible(); await expect(page.getByText(/Make someone else an owner first/)).toBeVisible(); await look(page, "delete-account");
});

test("the server says the sign-in has ended: back to sign in", async ({ page }) => {
  const s = await store(); await open(page, s.owner, "/stock"); await expect(page.getByText("No stock yet")).toBeVisible(); sql(`delete from auth.sessions where user_id = ${lit(s.owner.id)}`); await page.goto("/moves"); await expect(page).toHaveURL(/sign-in/);
});

test("more menu, wrong address, and another store's part (done 24)", async ({ page }) => {
  const [a, b] = [await store(), await store()]; const id = await b.item({}); await open(page, a.owner, `/stock/${id}`); await expect(page.getByText(/couldn't find|not found|isn't in/i).first()).toBeVisible(); await look(page, "part-404"); await page.goto("/nothing-here"); await expect(page.getByText(/couldn't find that page/i)).toBeVisible();
  if (isPhone(page)) { await page.goto("/more"); await look(page, "more"); await page.getByText("Uploads").click(); await expect(page).toHaveURL(/uploads/); }
});

import { expect, test, type Page } from "@playwright/test";
import { fake, goodLook, home, light, reply, sessionOf, signedIn, still } from "./dominionVaultFakes";

/** Every way through Dominion's sign-in, with made-up answers. The list is in docs/plans/dominion-vault.md. */
const email = (p: Page) => p.getByLabel("Work email");
const pass = (p: Page) => p.getByLabel("Password", { exact: true });
const unlock = (p: Page) => p.getByRole("button", { name: "Unlock" });
const code = (p: Page) => p.getByPlaceholder("6-digit code");
const isPhone = (p: Page) => p.viewportSize()!.width < 700;
async function fill(p: Page) { await email(p).fill("door-check@local.test"); await pass(p).fill("made-up"); }
async function toCode(p: Page) { await p.goto("/"); await fill(p); await unlock(p).click(); await expect(p.getByRole("heading", { name: "Authenticator code" })).toBeVisible(); }
const denied = (left: number) => (r: Parameters<typeof reply>[0]) => reply(r, 401, { error: "Incorrect credentials", attemptsRemaining: left });

for (const mode of ["dark", "light"] as const) {
  test(`D01 first look, ${mode}`, async ({ page }) => {
    if (mode === "light") await light(page);
    await fake(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(still(page)).toHaveClass(/is-live/);
    await goodLook(page, "sign in");
    // One view: the last button is on screen without scrolling.
    await expect(page.getByRole("button", { name: "Need access?" })).toBeInViewport({ ratio: 1 });
  });
  test(`D02 every message and help panel is readable, ${mode}`, async ({ page }) => {
    if (mode === "light") await light(page);
    await fake(page, { verify: (r) => reply(r, 422, { code: "mfa_verification_failed", message: "Invalid TOTP code entered" }) });
    await page.goto("/");
    await unlock(page).click();
    await goodLook(page, "with a message");
    await page.getByRole("button", { name: "Need access?" }).click();
    await expect(page.getByText("Tell the owner. It can’t be reset from this screen.")).toBeVisible();
    await goodLook(page, "help");
    await page.getByRole("button", { name: "Back" }).click();
    await fill(page); await unlock(page).click();
    await code(page).fill("123456"); await unlock(page).click();
    await expect(page.getByRole("alert")).toHaveText("That code was not accepted. Try the next one.");
    await goodLook(page, "code");
  });
}

test("D03 empty and wrong boxes say what is missing, and send nothing", async ({ page }) => {
  const calls = await fake(page);
  await page.goto("/");
  await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("Enter your email.");
  await expect(email(page)).toBeFocused();
  await expect(email(page)).toHaveAttribute("aria-invalid", "true");
  await email(page).fill("nope"); await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("That email doesn’t look right.");
  await email(page).fill("a@b.co"); await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("Enter your password.");
  await expect(pass(page)).toBeFocused();
  expect(calls.login).toBeUndefined();
});
test("D04 show and hide the password", async ({ page }) => {
  await fake(page); await page.goto("/"); await pass(page).fill("abc");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.locator("#password")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(page.locator("#password")).toHaveAttribute("type", "password");
  await expect(page.locator("#password")).toHaveValue("abc");
});
test("D05 wrong password: says so, keeps the email", async ({ page }) => {
  await fake(page, { login: denied(4) }); await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("Incorrect credentials");
  await expect(email(page)).toHaveValue("door-check@local.test");
  await expect(unlock(page)).toBeEnabled();
});
test("D06 few tries left is said", async ({ page }) => {
  await fake(page, { login: denied(2) }); await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("alert")).toContainText("2");
});
test("D07 refused twice: tells you about access", async ({ page }) => {
  await fake(page, { login: denied(4) }); await page.goto("/"); await fill(page); await unlock(page).click();
  const first = await page.getByRole("alert").innerText();
  await unlock(page).click();
  await expect(page.getByRole("alert")).not.toHaveText(first);
});
test("D08 locked out: the clock runs, then the form comes back", async ({ page }) => {
  await fake(page, { login: (r) => reply(r, 429, { error: "Too many", retryAfterSec: 3 }) }); await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("heading", { name: "Locked" })).toBeVisible();
  await expect(page.getByTestId("lockout-clock")).toHaveText("00:03");
  await goodLook(page, "locked");
  await expect(page.getByTestId("lockout-clock")).toHaveText("00:01", { timeout: 4000 });
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible({ timeout: 4000 });
});
test("D09 locked out with no time given", async ({ page }) => {
  await fake(page, { login: (r) => reply(r, 429, {}) }); await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("alert")).toContainText("Too many login attempts");
});
test("D10 the server is broken: plain words, no code", async ({ page }) => {
  await fake(page, { login: (r) => r.fulfill({ status: 502, headers: { "access-control-allow-origin": "*" }, contentType: "text/html", body: "<h1>Bad gateway</h1>" }) });
  await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("Dominion didn’t answer. Try again in a minute.");
});
test("D11 no signal, and back again", async ({ page, context }) => {
  await fake(page); await page.goto("/"); await expect(still(page)).toHaveClass(/is-live/);
  await context.setOffline(true);
  await expect(page.getByText("No signal. You need the internet to sign in.")).toBeVisible();
  await goodLook(page, "no signal");
  await context.setOffline(false);
  await expect(page.getByText("No signal.")).toHaveCount(0);
});
test("D12 the connection drops while signing in", async ({ page }) => {
  await fake(page, { login: (r) => r.abort("failed") }); await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("alert")).toContainText(/reach/i);
  await expect(page.getByRole("alert")).not.toContainText(/fetch/i);
});
test("D13 slow sign-in: shows it is working and sends once", async ({ page }) => {
  const calls = await fake(page, { login: async (r) => { await new Promise((d) => setTimeout(d, 1200)); await denied(4)(r); } });
  await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("button", { name: "Checking" })).toBeDisabled();
  await pass(page).press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(calls.login).toBe(1);
});
test("D14 forgot password: empty, sent, back", async ({ page }) => {
  const calls = await fake(page); await page.goto("/");
  await page.getByRole("button", { name: "Forgot password" }).click();
  await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter your email first.");
  await goodLook(page, "reset");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Forgot password" }).click();
  await email(page).fill("door-check@local.test");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("status").filter({ hasText: "reset link" })).toHaveText("If that email has an account, a reset link is on its way.");
  expect(calls.recover).toBe(1);
});
test("D15 reset email could not be sent", async ({ page }) => {
  await fake(page); await page.route(/\/auth\/v1\/recover/, (r) => r.abort("failed")); await page.goto("/");
  await page.getByRole("button", { name: "Forgot password" }).click(); await email(page).fill("a@b.co");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("alert")).toContainText(/reach/i);
});
test("D16 code: short, wrong, then right opens Dominion", async ({ page }) => {
  let n = 0;
  const calls = await fake(page, { verify: (r) => (++n === 1 ? reply(r, 422, { message: "Invalid TOTP code entered" }) : "ok") });
  await toCode(page);
  await code(page).fill("12"); await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("Enter the 6-digit code from your authenticator app.");
  expect(calls.verify).toBeUndefined();
  await code(page).fill("111111"); await unlock(page).click();
  await expect(page.getByRole("alert")).toHaveText("That code was not accepted. Try the next one.");
  await code(page).fill("22 2b222"); await expect(code(page)).toHaveValue("222222");
  await code(page).press("Enter");
  await expect(home(page)).toBeVisible();
  await expect(still(page)).toHaveCount(0);
});
test("D17 code: the connection drops", async ({ page }) => {
  await fake(page, { verify: (r) => r.abort("failed") }); await toCode(page); await code(page).fill("123456"); await unlock(page).click();
  await expect(page.getByRole("alert")).toContainText(/reach/i);
});
test("D18 code step can't start: Try again works", async ({ page }) => {
  await fake(page); let bad = true;
  await page.route(/\/auth\/v1\/user/, (r) => (bad && r.request().method() !== "OPTIONS" && r.request().headers()["x-n"] !== "1" && loginDone ? r.abort("failed") : r.fallback()));
  let loginDone = false;
  await page.goto("/"); await fill(page);
  page.on("response", (r) => { if (/\/auth\/v1\/user/.test(r.url())) loginDone = true; });
  await unlock(page).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(unlock(page)).toBeDisabled();
  bad = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(unlock(page)).toBeEnabled();
});
for (const mode of ["dark", "light"] as const) test(`D19 first time: scan, copy, new code, finish, ${mode}`, async ({ page, context }) => {
  if (mode === "light") await light(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const calls = await fake(page, { enrolled: false });
  await page.goto("/"); await fill(page); await unlock(page).click();
  await expect(page.getByRole("heading", { name: "Set up your code" })).toBeVisible();
  await expect(page.getByTitle("Code to scan with your authenticator app").or(page.locator(".dv-qr-pic svg")).first()).toBeVisible();
  await goodLook(page, "set up");
  await expect(page.getByRole("button", { name: "Finish setup" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Copy key" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const before = calls.enrol;
  await page.getByRole("button", { name: "New code" }).click();
  await expect.poll(() => calls.enrol).toBe(before + 1);
  await code(page).fill("123456"); await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(home(page)).toBeVisible();
});
test("D20 sign out from the code step", async ({ page }) => {
  await fake(page); await toCode(page); await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
test("D21 an account with no Dominion access goes back to the door with the reason", async ({ page }) => {
  await signedIn(page, { role: "" }); await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(home(page)).toHaveCount(0);
});
test("D22 an old or used reset link", async ({ page }) => {
  await fake(page); await page.goto("/reset-password?error=access_denied&error_code=otp_expired");
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await goodLook(page, "expired link");
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
test("D23 a good reset link: too short, not the same, saved", async ({ page }) => {
  await fake(page);
  await page.addInitScript((s) => { for (const k of ["local", "127", ""]) localStorage.setItem(`sb-${k}-auth-recovery`, s); }, JSON.stringify(sessionOf({}, "aal1")));
  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "New password" })).toBeVisible();
  const save = page.getByRole("button", { name: "Save password" });
  await page.locator("#new-password").fill("short"); await save.click();
  await expect(page.getByRole("alert")).toContainText("8 characters");
  await page.locator("#new-password").fill("long enough 1"); await page.locator("#confirm-password").fill("different"); await save.click();
  await expect(page.getByRole("alert")).toHaveText("Passwords do not match.");
  await goodLook(page, "new password");
  await page.locator("#confirm-password").fill("long enough 1"); await save.click();
  await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
});
test("D24 the opening never blocks: a key ends it at once", async ({ page }) => {
  await fake(page); await toCode(page); await expect(still(page)).toHaveClass(/is-live/);
  await code(page).fill("123456"); await unlock(page).click();
  await expect(still(page)).toHaveClass(/is-opening/);
  await expect(home(page)).toBeAttached();
  await page.keyboard.press("Shift");
  await expect(still(page)).toHaveCount(0, { timeout: 800 });
});
test("D25 the opening ends by itself", async ({ page }) => {
  await fake(page); await toCode(page); await expect(still(page)).toHaveClass(/is-live/);
  await code(page).fill("123456"); await unlock(page).click();
  await expect(still(page)).toHaveClass(/is-opening/);
  await expect(still(page)).toHaveCount(0, { timeout: 8000 });
  await expect(page.locator("canvas")).toHaveCount(0);
});
test("D26 reload shows no door; a new tab opens fast", async ({ page }) => {
  await signedIn(page, {}, { tabSeen: false }); await page.goto("/");
  await expect(home(page)).toBeVisible(); await expect(still(page)).toHaveCount(0);
  await page.reload();
  expect(await page.locator(".dv-stage").count()).toBe(0);
  await expect(home(page)).toBeVisible();
});
test("D27 signing out closes the door; Back shows nothing", async ({ page }) => {
  await signedIn(page); await page.goto("/"); await expect(home(page)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goBack().catch(() => {}); await page.goto("/?page=dashboard");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(home(page)).toHaveCount(0);
});
test("D28 signing out with no signal still closes", async ({ page }) => {
  await signedIn(page); await page.goto("/"); await expect(home(page)).toBeVisible();
  await page.route(/\/auth\/v1\/logout/, (r) => r.abort("failed"));
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
test("D29 less movement: no opening, still works", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); await fake(page); await toCode(page);
  await code(page).fill("123456"); await unlock(page).click();
  await expect(home(page)).toBeVisible(); await expect(still(page)).toHaveCount(0, { timeout: 600 });
});
test("D30 no 3D on this device: the drawn door, and everything works", async ({ page }) => {
  await page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, t: string, ...a: unknown[]) { return /webgl/.test(t) ? null : (g as (...x: unknown[]) => unknown).call(this, t, ...a); } as typeof g; });
  await fake(page); await toCode(page); await expect(still(page)).not.toHaveClass(/is-live/); await goodLook(page, "no 3D");
  await code(page).fill("123456"); await unlock(page).click();
  await expect(home(page)).toBeVisible(); await expect(still(page)).toHaveCount(0, { timeout: 2500 });
});
test("D31 the 3D file never arrives: nobody waits for it", async ({ page }) => {
  await page.route(/vaultScene/, (r) => r.abort("failed")); await fake(page); await toCode(page);
  await code(page).fill("123456"); await unlock(page).click(); await expect(home(page)).toBeVisible();
});
test("D32 keyboard only", async ({ page }) => {
  await fake(page); await page.goto("/"); await email(page).focus();
  await page.keyboard.type("door-check@local.test"); await page.keyboard.press("Tab");
  await expect(pass(page)).toBeFocused(); await page.keyboard.type("made-up"); await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Show password" })).toBeFocused(); await page.keyboard.press("Tab");
  await expect(unlock(page)).toBeFocused(); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
});
test("D33 phone keyboard up: the box and Unlock stay on screen", async ({ page }) => {
  test.skip(!isPhone(page), "phones only");
  await fake(page); await page.goto("/"); await pass(page).focus(); await page.setViewportSize({ width: 393, height: 480 });
  await expect(pass(page)).toBeInViewport({ ratio: 1 }); await expect(unlock(page)).toBeInViewport({ ratio: 1 });
});
test("D34 a very long email stays inside", async ({ page }) => {
  await fake(page); await page.goto("/"); await email(page).fill(`${"a-very-long-name-".repeat(6)}@local.test`); await goodLook(page, "long email");
});
test("D35 a saved session with the code still missing asks for the code", async ({ page }) => {
  await signedIn(page, {}, { aal: "aal1", tabSeen: false }); await page.goto("/?page=vehicles-home");
  await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open menu" })).toHaveCount(0);
});
test("D36 the 3D is lost while the form is open: what you typed stays", async ({ page }) => {
  await fake(page); await page.goto("/"); await fill(page); await expect(still(page)).toHaveClass(/is-live/);
  await page.evaluate(() => (document.querySelector<HTMLCanvasElement>(".dv-stage canvas")!.getContext("webgl2") as WebGL2RenderingContext).getExtension("WEBGL_lose_context")!.loseContext());
  await expect(still(page)).not.toHaveClass(/is-live/); await expect(email(page)).toHaveValue("door-check@local.test"); await goodLook(page, "3D lost");
  await unlock(page).click(); await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
});
test("D37 turning the tablet or phone mid-opening", async ({ page }) => {
  await fake(page); await toCode(page); await expect(still(page)).toHaveClass(/is-live/); const v = page.viewportSize()!;
  await code(page).fill("123456"); await unlock(page).click(); await expect(still(page)).toHaveClass(/is-opening/);
  await page.setViewportSize({ width: v.height, height: v.width }); await expect(still(page)).toHaveCount(0); await expect(home(page)).toBeVisible();
});
test("D38 first time: a new code that doesn't come can be asked for again", async ({ page }) => {
  await fake(page, { enrolled: false }); await page.goto("/"); await fill(page); await unlock(page).click();
  const again = page.getByRole("button", { name: "New code" }), qr = page.locator(".dv-qr-pic svg"), url = /\/auth\/v1\/factors$/;
  await expect(qr).toBeVisible(); await page.route(url, (r) => r.abort(), { times: 1 }); await again.click();
  await expect(page.getByRole("alert")).toContainText("reach Dominion"); await expect(page.getByRole("heading", { name: "Set up your code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish setup" })).toBeDisabled(); await goodLook(page, "no new code");
  await again.click(); await expect(qr).toBeVisible(); await expect(page.getByRole("alert")).toHaveCount(0);
  await code(page).fill("123456"); await page.getByRole("button", { name: "Finish setup" }).click(); await expect(home(page)).toBeVisible();
});

test("D39 a computer without a graphics card (the browser fakes one): the drawn door, and no 3D file is fetched", async ({ page }) => {
  await page.addInitScript(() => {
    const real = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (k: number) { return k === 0x9246 || k === 0x1f01 ? "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)" : real.call(this, k); };
  });
  const asked: string[] = []; page.on("request", (r) => { if (/vaultScene/.test(r.url())) asked.push(r.url()); });
  await fake(page); await toCode(page); await page.waitForTimeout(1500);
  await expect(still(page)).not.toHaveClass(/is-live/); expect(asked).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { fakeJaa } from "./fakeJaaSite.mjs";
import { ours, report, reportCsv, resetJaa, saveReport, sql } from "./jaaTestcopy";
import { TESTCOPY_API, TESTCOPY_SLOT } from "./testcopySlot";

/**
 * "Get prices" with a saved JAA login (docs/plans/dominion-jaa.md §17), on the TEST COPY and a pretend JAA. The database
 * itself signs in to the pretend JAA, exactly as it does live. Run: $env:TESTCOPY_SLOT = "b"; pnpm check:jaa-login
 */
test.describe.configure({ mode: "default" });

const LOGIN = { user: "tc-roam", pass: "tc +&= pass% 1" };
let site: Awaited<ReturnType<typeof fakeJaa>>;
let tag = "";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const seen = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true });
const pop = (page: Page) => page.getByRole("dialog").last();
const settings = (page: Page) => page.getByRole("dialog", { name: "JAA settings" });
const line = (page: Page) => page.locator(".jl-status:visible");
const files = () => Number(sql("select count(*) from places.jaa_batch"));
const put = (bump = 0, rows = report(tag, bump)) => (site.jaa.csv = reportCsv(rows));
const saved = () => sql(`select places.jaa_login_save('${LOGIN.user}', $p$${LOGIN.pass}$p$, 'testcopy')`);

async function open(page: Page) {
  await page.goto("/?page=fuel-jaa&view=stations");
  await expect(page.getByRole("heading", { name: "JAA list", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Loading the JAA list")).toBeHidden({ timeout: 30_000 });
}
async function openSettings(page: Page) {
  await seen(page, "More JAA actions").click();
  await page.getByRole("menuitem", { name: "JAA settings" }).click();
  await expect(settings(page).getByText("JAA login", { exact: true })).toBeVisible();
}
const get = (page: Page) => seen(page, "Get prices").first().click();
async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test.beforeAll(async () => {
  site = await fakeJaa(5187);
});
test.afterAll(async () => {
  await site?.close();
  resetJaa();
});
test.beforeEach(() => {
  resetJaa();
  tag = `TL${Date.now().toString().slice(-6)}`;
  Object.assign(site.jaa, { mode: "ok", signedIn: false, hits: [], tries: 0, login: LOGIN });
  put(1);
  if (/^[12]\./.test(test.info().title)) return;
  expect(saveReport(report(tag))).toBe("saved");
  saved();
});

test("1. Save the login: it's locked away, never sent back, and the button changes", async ({ page }) => {
  const answers: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/admin/jaa/")) answers.push(await r.text().catch(() => ""));
  });
  await open(page);
  await expect(seen(page, "Upload prices").first()).toBeVisible();
  await openSettings(page);
  const s = settings(page);
  await expect(s.getByText("Not saved", { exact: true })).toBeVisible();
  await s.getByLabel("Username").fill(LOGIN.user);
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(s.getByRole("alert")).toHaveText("Type both the JAA username and password.");
  const pass = s.getByLabel("Password", { exact: true });
  await pass.fill(LOGIN.pass);
  await expect(pass).toHaveAttribute("type", "password");
  await s.getByRole("button", { name: "Show password" }).click();
  await expect(pass).toHaveAttribute("type", "text");
  await noSideScroll(page);
  // The one Save at the bottom keeps the login too.
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(s).toHaveCount(0);
  await expect(page.getByText("Login saved. Press Get prices to try it.")).toBeVisible();
  await openSettings(page);
  await expect(s.getByText("Saved, not tried yet")).toBeVisible();
  await expect(s.getByText(LOGIN.user)).toBeVisible();
  await expect(pass).toHaveCount(0);
  await s.getByRole("button", { name: "Close" }).click();
  await expect(seen(page, "Get prices").first()).toBeVisible();
  expect(answers.join("")).not.toContain(LOGIN.pass);
  expect(sql("select decrypted_secret from vault.decrypted_secrets where name = 'jaa_login_password'")).toBe(LOGIN.pass);
  expect(site.jaa.hits).toHaveLength(0);
});

test("2. The first pull signs in by itself and waits for a person, because there's nothing to compare it with", async ({ page }) => {
  saved();
  const before = ours();
  await open(page);
  await expect(line(page)).toHaveText("No JAA prices yet.");
  await get(page);
  await expect(pop(page).getByText(/Roam is signing in to JAA/)).toBeVisible();
  await expect(pop(page).getByRole("heading", { name: "Check these prices" })).toBeVisible();
  await expect(pop(page).getByText(/This is the first file/)).toBeVisible();
  expect(files()).toBe(0);
  await pop(page).getByRole("button", { name: "Save 62 prices" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Saved 62 prices/)).toBeVisible();
  expect(files()).toBe(1);
  expect(site.jaa.tries).toBe(1);
  expect(ours()).toBe(before);
  await openSettings(page);
  await expect(settings(page).getByText("Working", { exact: true })).toBeVisible();
});

test("3. A normal file saves itself with one press; pressing again says there's nothing new", async ({ page }) => {
  const before = ours();
  await open(page);
  await get(page);
  await expect(page.getByText(/Saved 62 prices/)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(files()).toBe(2);
  await expect(line(page)).toContainText("Newest price");
  await get(page);
  await expect(page.getByText("You already have these prices.")).toBeVisible();
  expect(files()).toBe(2);
  expect(ours()).toBe(before);
});

test("4. Prices that jump are held: Don't save keeps the earlier ones", async ({ page }) => {
  put(60);
  await open(page);
  await get(page);
  await expect(pop(page).getByText(/87 went from about J\$\d+ to J\$\d+/)).toBeVisible();
  await noSideScroll(page);
  await pop(page).getByRole("button", { name: "Don't save" }).click();
  await expect(page.getByText("Not saved. The earlier prices stay.")).toBeVisible();
  await expect(line(page)).toContainText("Newest price");
  expect(files()).toBe(1);
});

test("5. A wrong password is tried once, never again, until a new one is saved", async ({ page }) => {
  sql("select places.jaa_login_save('tc-roam', 'wrong', 'testcopy')");
  await open(page);
  await get(page);
  await expect(pop(page).getByRole("alert")).toContainText("JAA didn't accept the saved login");
  expect(site.jaa.tries).toBe(1);
  await expect(pop(page).getByRole("button", { name: "JAA settings" })).toBeVisible();
  await pop(page).getByRole("button", { name: "Close" }).click();
  await expect(line(page)).toContainText("Last pull failed");
  await get(page);
  await expect(pop(page).getByRole("alert")).toContainText("Save it again");
  expect(site.jaa.tries).toBe(1);
  await pop(page).getByRole("button", { name: "JAA settings" }).click();
  await expect(settings(page).getByText("JAA said no")).toBeVisible();
  await settings(page).getByLabel("Password", { exact: true }).fill(LOGIN.pass);
  await settings(page).getByLabel("Password", { exact: true }).press("Enter");
  await expect(settings(page)).toHaveCount(0);
  await get(page);
  await expect(page.getByText(/Saved 62 prices/)).toBeVisible();
});

for (const [mode, words] of [
  ["login down", "JAA's site didn't answer"],
  ["down", "JAA's site didn't answer"],
  ["login changed", "JAA's page has changed"],
  ["changed", "JAA's page has changed"],
  ["error page", "JAA's page has changed"],
] as const) {
  test(`6. JAA is "${mode}": said plainly, nothing saved, a file can still be chosen`, async ({ page }) => {
    site.jaa.mode = mode;
    await open(page);
    await get(page);
    await expect(pop(page).getByRole("alert")).toContainText(words);
    expect(files()).toBe(1);
    expect(sql("select login_state from places.jaa_pull")).not.toBe("refused");
    site.jaa.mode = "ok";
    if (mode === "down") {
      await pop(page).getByRole("button", { name: "Try again" }).click();
      await expect(page.getByText(/Saved 62 prices/)).toBeVisible();
    } else {
      await pop(page).getByRole("button", { name: "Upload a file" }).click();
      await expect(page.getByRole("dialog", { name: "Upload JAA prices" })).toBeVisible();
    }
  });
}

test("7. Closing the pop-up doesn't stop the pull; two at once can't happen", async ({ page }) => {
  site.jaa.mode = "slow";
  await open(page);
  await get(page);
  await pop(page).getByRole("button", { name: "Close" }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => sql("select count(*) from places.jaa_pull_run where outcome = 'running'")).toBe("1");
  const other = await page.context().newPage();
  await open(other);
  await get(other);
  await expect(pop(other).getByRole("alert")).toContainText("already getting the prices");
  await other.close();
  await expect(page.getByText(/Saved 62 prices/)).toBeVisible();
  expect(site.jaa.tries).toBe(1);
});

test("13. A new login saved during a pull isn't blamed for the old one", async ({ page }) => {
  sql("select places.jaa_login_save('tc-roam', 'wrong', 'testcopy')");
  site.jaa.mode = "slow login";
  await open(page);
  await get(page);
  await expect.poll(() => site.jaa.tries).toBe(1);
  saved();
  await expect(pop(page).getByRole("alert")).toContainText("login was changed");
  expect(sql("select login_state from places.jaa_pull")).toBe("unchecked");
});

test("14. A refused password that comes with a new cookie is still never tried again", async ({ page }) => {
  sql("select places.jaa_login_save('tc-roam', 'wrong', 'testcopy')");
  site.jaa.mode = "new cookie";
  await open(page);
  await get(page);
  await expect(pop(page).getByRole("alert")).toContainText("JAA didn't accept the saved login");
  expect(sql("select login_state from places.jaa_pull")).toBe("refused");
});

test("15. Save only saves the file on screen; a newer one held meanwhile isn't", async ({ page }) => {
  put(60);
  await open(page);
  await get(page);
  await expect(pop(page).getByRole("heading", { name: "Check these prices" })).toBeVisible();
  put(80);
  const other = await page.context().newPage();
  await open(other);
  await get(other);
  await expect(pop(other).getByRole("heading", { name: "Check these prices" })).toBeVisible();
  await other.close();
  await pop(page).getByRole("button", { name: "Save 62 prices" }).click();
  await expect(pop(page).getByRole("alert")).toContainText("newer ones came in");
  expect(files()).toBe(1);
});

test("16. Uploading by hand after a failed pull clears the warning", async ({ page }) => {
  site.jaa.mode = "changed";
  await open(page);
  await get(page);
  await expect(pop(page).getByRole("alert")).toContainText("has changed");
  await pop(page).getByRole("button", { name: "Close" }).click();
  await expect(line(page)).toContainText("Last pull failed");
  expect(sql("select places.jaa_pull_alert()")).toBe("failed");
  expect(saveReport(report(tag, 1))).toBe("saved");
  expect(sql("select coalesce(places.jaa_pull_alert(), 'none')")).toBe("none");
  await page.reload();
  await expect(line(page)).toContainText("Newest price");
});

test("17. The figures can't load: a file can still be uploaded", async ({ page }) => {
  await page.route("**/admin/jaa/overview", (r) => r.abort());
  await page.goto("/?page=fuel-jaa&view=stations");
  const up = seen(page, "Upload prices").first();
  await expect(up).toBeEnabled({ timeout: 40_000 });
  await up.click();
  await expect(page.getByRole("dialog", { name: "Upload JAA prices" })).toBeVisible();
});

test("18. A pull that takes over 30 seconds still finishes", async ({ page }) => {
  test.setTimeout(120_000);
  site.jaa.mode = "very slow";
  await open(page);
  await get(page);
  await expect(page.getByText(/Saved 62 prices/)).toBeVisible({ timeout: 70_000 });
});

test("8. The schedule: set days and time, it's kept, and the board says when", async ({ page }) => {
  await open(page);
  await openSettings(page);
  const s = settings(page);
  await s.getByRole("switch", { name: "Get prices by itself" }).click();
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) await s.getByRole("button", { name: d, exact: true }).click();
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(s.getByRole("alert")).toHaveText("Pick at least one day.");
  await s.getByRole("button", { name: "Thu", exact: true }).click();
  await s.getByLabel("Time").fill("20:30");
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(s).toHaveCount(0);
  await expect(line(page)).toContainText(/Next pull (today|tomorrow|Thu) 8:30 PM/);
  expect(sql("select schedule from cron.job where jobname = 'jaa-pull'")).toBe("30 1 * * 5");
  await page.reload();
  await openSettings(page);
  await expect(s.getByRole("button", { name: "Thu", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(s.getByRole("button", { name: "Fri", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(s.getByLabel("Time")).toHaveValue("20:30");
  await s.getByRole("switch", { name: "Get prices by itself" }).click();
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(s).toHaveCount(0);
  expect(sql("select count(*) from cron.job where jobname = 'jaa-pull'")).toBe("0");
});

test("9. The scheduled pull: only with the server's key; an odd file waits on the board and Fuel home", async ({ page }) => {
  test.setTimeout(120_000);
  const job = `${TESTCOPY_API}/functions/v1/explorer/jobs/jaa-pull`;
  expect((await page.request.post(job, { data: {} })).status()).toBe(403);
  const key = execFileSync("docker", ["exec", `supabase_edge_runtime_Goride${TESTCOPY_SLOT === "a" ? "" : `_${TESTCOPY_SLOT}`}`, "printenv", "FLEET_CRON_SECRET"], { encoding: "utf8" }).trim();
  const run = async () => (await page.request.post(job, { data: {}, headers: { "X-Fleet-Cron-Secret": key } })).json();
  expect((await run()).outcome).toBe("saved");
  put(70);
  expect((await run()).outcome).toBe("held");
  await page.goto("/?page=fuel-home");
  await expect(page.getByText("JAA prices look odd").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await open(page);
  await expect(line(page)).toContainText("look odd, so they aren't saved yet");
  await line(page).getByRole("button", { name: "Check them" }).click();
  await pop(page).getByRole("button", { name: "Save 62 prices" }).click();
  await expect(page.getByText(/Saved 62 prices/)).toBeVisible();
  expect(files()).toBe(3);
  site.jaa.mode = "down";
  expect((await run()).outcome).toBe("failed");
  // The browser keeps Fuel home's numbers for 30 seconds.
  await expect(async () => {
    await page.goto("/?page=fuel-home");
    await expect(page.getByText("JAA price pull failed").filter({ visible: true }).first()).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout: 50_000 });
});

test("10. Leave out a parish, a brand and a fuel: gone at once, and back again", async ({ page }) => {
  await open(page);
  const todo = page.locator(".jl-tile:visible").filter({ hasText: "To answer" }).locator(".jl-n");
  await expect(todo).toHaveText("56");
  await openSettings(page);
  const s = settings(page);
  await s.getByText("Parishes").click();
  await s.getByLabel("St. Mary").uncheck();
  await expect(s.getByText("4 of 5")).toBeVisible();
  await s.getByText("Brands").click();
  await s.getByLabel("Rubis").uncheck();
  await s.getByRole("button", { name: "Octane 93" }).click();
  await noSideScroll(page);
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(todo).toHaveText("5");
  await page.getByRole("tab", { name: "Prices" }).click();
  await expect(page.getByRole("button", { name: "Gasolene 87" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Octane 93" })).toHaveCount(0);
  await openSettings(page);
  for (const f of ["Gasolene 87", "Gasolene 90", "Auto diesel", "ULSD"]) await s.getByRole("button", { name: f }).click();
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(s.getByRole("alert")).toHaveText("Keep at least one fuel.");
  for (const f of ["Gasolene 87", "Gasolene 90", "Auto diesel", "ULSD", "Octane 93"]) await s.getByRole("button", { name: f }).click();
  await s.getByText("Parishes").click();
  await s.getByLabel("St. Mary").check();
  await s.getByText("Brands").click();
  await s.getByLabel("Rubis").check();
  await s.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Octane 93" })).toBeVisible();
  await page.getByRole("tab", { name: "Stations" }).click();
  await expect(todo).toHaveText("56");
});

test("11. Remove the login: asked first, then uploading by hand is the way again", async ({ page }) => {
  await open(page);
  await openSettings(page);
  const s = settings(page);
  await s.getByRole("button", { name: "Remove", exact: true }).click();
  await s.getByRole("button", { name: "Keep it" }).click();
  await expect(s.getByText("Saved, not tried yet")).toBeVisible();
  await s.getByRole("button", { name: "Remove", exact: true }).click();
  await s.getByRole("button", { name: "Remove login" }).click();
  await expect(s.getByText("Not saved", { exact: true })).toBeVisible();
  await s.getByRole("button", { name: "Close" }).click();
  await expect(seen(page, "Upload prices").first()).toBeVisible();
  expect(sql("select count(*) from vault.secrets where name = 'jaa_login_password'")).toBe("0");
});

test("12. Settings can't load: said plainly, and Retry works; Escape closes without saving", async ({ page }) => {
  await open(page);
  let broken = true;
  await page.route("**/admin/jaa/settings", (r) => (broken ? r.abort() : r.continue()));
  await seen(page, "More JAA actions").click();
  await page.getByRole("menuitem", { name: "JAA settings" }).click();
  const retry = settings(page).getByRole("button", { name: /try again|retry/i });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  broken = false;
  await retry.click();
  await settings(page).getByRole("switch", { name: "Get prices by itself" }).click();
  await page.keyboard.press("Escape");
  await expect(settings(page)).toHaveCount(0);
  expect(sql("select schedule_on from places.jaa_pull")).toBe("f");
  expect(isPhone(page) || !(await page.getByRole("dialog").count())).toBeTruthy();
});

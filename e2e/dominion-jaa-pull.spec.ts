import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeJaa } from "./fakeJaaSite.mjs";
import { ours, report, reportCsv, resetJaa, saveReport, sql } from "./jaaTestcopy";
import { TESTCOPY_SLOT, testcopyUrl } from "./testcopySlot";

const PORT = 5187;
const ROAM = testcopyUrl("dominion");
let site: Awaited<ReturnType<typeof fakeJaa>>;
let dir = "";
let ctx: BrowserContext;
let page: Page;
let tag = "";

const dialog = () => page.getByRole("dialog", { name: "Upload JAA prices" });
const files = () => sql("select count(*) from places.jaa_batch");
const jaaTabs = () => ctx.pages().filter((p) => p.url().includes(`:${PORT}`));
const bar = (p: Page) => p.locator("#roam-jaa-bar [role=status]");
async function openDialog() {
  await page.getByRole("button", { name: "Upload prices" }).filter({ visible: true }).first().click();
}
/** Presses the button and gives back the JAA tab it opens. */
async function pull() {
  const opened = ctx.waitForEvent("page");
  await dialog().getByRole("button", { name: "Get prices from JAA" }).click();
  return opened;
}

test.beforeAll(async () => {
  site = await fakeJaa(PORT);
  // The real extension, pointed at this copy's Dominion and the pretend JAA.
  dir = mkdtempSync(join(tmpdir(), "jaa-prices-"));
  const ext = join(dir, "ext");
  cpSync(join(__dirname, "../apps/jaa-prices-extension/extension"), ext, { recursive: true });
  const m = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
  m.content_scripts[0].matches = [`http://127.0.0.1:${PORT}/*`];
  m.content_scripts[1].matches = [`${ROAM}/*`];
  writeFileSync(join(ext, "manifest.json"), JSON.stringify(m));
  ctx = await chromium.launchPersistentContext(join(dir, "profile"), {
    channel: "chromium", headless: true, viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const state = JSON.parse(readFileSync(`test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json`, "utf8"));
  page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(ROAM);
  await page.evaluate((items: { name: string; value: string }[]) => items.forEach((i) => localStorage.setItem(i.name, i.value)), state.origins[0].localStorage);
});
test.afterAll(async () => {
  await ctx?.close();
  await site?.close();
  rmSync(dir, { recursive: true, force: true });
  resetJaa();
});
test.beforeEach(async () => {
  resetJaa();
  tag = `TX${Date.now().toString().slice(-6)}`;
  Object.assign(site.jaa, { csv: reportCsv(report(tag)), mode: "ok", signedIn: true, hits: [] });
  await page.goto(`${ROAM}/?page=fuel-jaa&view=stations`);
  await openDialog();
});
test.afterEach(async () => {
  for (const p of jaaTabs()) await p.close();
});

test("1. Signed in already: one press brings the file in, the JAA tab closes, nothing is saved before Save", async () => {
  const before = ours();
  await pull();
  await expect(dialog().getByRole("button", { name: /^Save \d+ prices$/ })).toBeVisible();
  await expect.poll(() => jaaTabs().length).toBe(0);
  await expect(dialog().getByText(/^From JAA /)).toBeVisible();
  expect(files()).toBe("0");
  await dialog().getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/^Saved \d+ prices\. 56 new stations\.$/)).toBeVisible();
  expect(files()).toBe("1");
  expect(ours()).toBe(before);
  // The report is asked for once, not once per page.
  expect(site.jaa.hits.filter((h) => h.endsWith("?report"))).toHaveLength(1);
});

test("2. Signed out: waits for staff to sign in, then carries on by itself", async () => {
  site.jaa.signedIn = false;
  const jaa = await pull();
  await expect(bar(jaa)).toHaveText("Sign in to JAA. Roam carries on by itself.");
  await expect(dialog().getByText("Sign in to JAA in the new tab. Roam carries on by itself.")).toBeVisible();
  // It never fills in or presses anything itself.
  await page.waitForTimeout(1500);
  expect(await jaa.locator("input[type=password]").inputValue()).toBe("");
  expect(site.jaa.hits.some((h) => h.startsWith("POST"))).toBe(false);
  await jaa.getByRole("button", { name: "Log In" }).click();
  await expect(dialog().getByRole("button", { name: /^Save \d+ prices$/ })).toBeVisible();
});

test("3. Closing the JAA tab stops it and says so; pressing again works", async () => {
  site.jaa.signedIn = false;
  const jaa = await pull();
  await expect(bar(jaa)).toBeVisible();
  await jaa.close();
  await expect(dialog().getByRole("alert")).toHaveText("The JAA tab was closed. Nothing was saved.");
  site.jaa.signedIn = true;
  await pull();
  await expect(dialog().getByRole("button", { name: /^Save/ })).toBeVisible();
  await expect(dialog().getByRole("alert")).toHaveCount(0);
});

test("4. Stop, and closing the pop-up, both close the JAA tab and save nothing", async () => {
  site.jaa.mode = "slow";
  await pull();
  await expect(dialog().getByText(/^Getting the prices from JAA/)).toBeVisible();
  await dialog().getByRole("button", { name: "Stop" }).click();
  await expect.poll(() => jaaTabs().length).toBe(0);
  await expect(dialog().getByRole("button", { name: "Get prices from JAA" })).toBeVisible();
  await expect(dialog().getByRole("alert")).toHaveCount(0);
  const again = await pull();
  await expect(bar(again)).toBeVisible();
  await dialog().getByRole("button", { name: "Close" }).click();
  await expect.poll(() => jaaTabs().length).toBe(0);
  await page.waitForTimeout(4500);
  await expect(dialog()).toHaveCount(0);
  expect(files()).toBe("0");
});

test("4b. Stop pressed while the JAA tab is still opening: no tab is left behind", async () => {
  await dialog().getByRole("button", { name: "Get prices from JAA" }).evaluate((b: HTMLButtonElement) => {
    b.click();
    setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), 0);
  });
  await expect(dialog()).toHaveCount(0);
  await page.waitForTimeout(2000);
  expect(jaaTabs()).toHaveLength(0);
  expect(site.jaa.hits.filter((h) => h.endsWith("?report"))).toHaveLength(0);
});

for (const [mode, words] of [
  ["down", "JAA's website didn't answer. Try again in a few minutes."],
  ["changed", "Roam couldn't read JAA's page. Download the file from JAA and choose it here."],
  ["error page", "Roam couldn't read JAA's page. Download the file from JAA and choose it here."],
] as const)
  test(`5. JAA ${mode}: says what to do and brings Dominion back`, async () => {
    site.jaa.mode = mode;
    await pull();
    await expect(dialog().getByRole("alert")).toHaveText(words);
    await expect(dialog().getByRole("button", { name: "Choose a file" })).toBeEnabled();
    expect(files()).toBe("0");
  });

test("6. The file goes through the same checks: an older one is refused, the same one saves nothing", async () => {
  expect(saveReport(report(tag))).toBe("saved");
  await pull();
  await expect(dialog().getByText("You already have these prices. Nothing to save.")).toBeVisible();
  const old = report(tag).map((r) => ({ ...r, date: "2026-11-01" }));
  site.jaa.csv = reportCsv(old);
  const opened = ctx.waitForEvent("page");
  await dialog().getByRole("button", { name: "Get them from JAA again" }).click();
  await opened;
  await expect(dialog().getByRole("alert")).toHaveText("This file is older than the one you have. Download a new one from JAA.");
  expect(files()).toBe("1");
});

test("7. JAA tabs staff open themselves are left alone", async () => {
  const own = await ctx.newPage();
  await own.goto(`http://127.0.0.1:${PORT}/default.aspx`);
  await own.waitForTimeout(1000);
  await expect(own.locator("#roam-jaa-bar")).toHaveCount(0);
  await pull();
  await expect(dialog().getByRole("button", { name: /^Save/ })).toBeVisible();
  expect(jaaTabs()).toHaveLength(1);
});

test("8. Reloading Dominion in the middle: the old answer is ignored, a new press works", async () => {
  site.jaa.mode = "slow";
  await pull();
  await page.reload();
  await openDialog();
  await page.waitForTimeout(5000);
  await expect(dialog().getByRole("button", { name: /^Save/ })).toHaveCount(0);
  site.jaa.mode = "ok";
  await pull();
  await expect(dialog().getByRole("button", { name: /^Save/ })).toBeVisible();
});

test("9. Without the extension there is only the file button", async ({ browser }) => {
  const plain = await browser.newPage({ storageState: `test-results/.dominion-testcopy-owner-${TESTCOPY_SLOT}.json` });
  await plain.goto(`${ROAM}/?page=fuel-jaa&view=stations`);
  await plain.getByRole("button", { name: "Upload prices" }).filter({ visible: true }).first().click();
  await expect(plain.getByRole("button", { name: "Choose the file" })).toBeVisible();
  await expect(plain.getByRole("button", { name: "Get prices from JAA" })).toHaveCount(0);
  await plain.close();
});

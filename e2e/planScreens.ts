import { chromium, type Page, test } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { TESTCOPY_LOGINS, testcopyUrl } from "./testcopySlot";

/** What the package checks share: signing in on the page, and judging how a screen fits. TEST COPY only. */
export const BASE = testcopyUrl("fleet", "localhost");
export const state = (who: string) => `test-results/.fleet-packages-${who}.json`;
export const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768, desktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;
export const pop = (page: Page) => page.getByRole("dialog").last();
export const errors: string[] = [], misfits: string[] = [];

export const inDays = (n: number) => new Date(Date.now() - 5 * 36e5 + n * 864e5).toISOString().slice(0, 10);
export const plain = (d: string) => { const x = new Date(`${d}T12:00:00Z`); return `${x.getUTCDate()} ${x.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`; };

export async function signInPage(who: "fleetOwner" | "fleetManager") {
  if (existsSync(state(who)) && Date.now() - statSync(state(who)).mtimeMs < 30 * 60_000) return;
  mkdirSync("test-results", { recursive: true });
  const a = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts[who];
  const b = await chromium.launch(), page = await b.newPage({ storageState: { cookies: [], origins: [] } });
  await page.goto(`${BASE}/login`);
  await page.locator("#email").fill(a.email);
  await page.locator("#password").fill(a.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator("#password").waitFor({ state: "detached", timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.context().storageState({ path: state(who) });
  await b.close();
}
/** Nothing wider than the screen, nothing too small to press, no words where a picture should be. */
export async function fits(page: Page, what: string, root = "[data-testid=your-plan], [data-testid=choose-plan]") {
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)).then(() => null));
  const bad = await page.evaluate(({ least, root }) => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`wider than the screen by ${document.documentElement.scrollWidth - window.innerWidth}`);
    const top = [...document.querySelectorAll('[role="dialog"]')].pop(), boxes = top ? [top] : [...document.querySelectorAll(root)], press = "button, input:not([type=checkbox])";
    for (const b of boxes.flatMap((x) => [...(x.matches(press) ? [x as HTMLElement] : []), ...x.querySelectorAll<HTMLElement>(press)])) {
      const around = parseFloat(getComputedStyle(b, "::before").height) || 0, box = b.getBoundingClientRect(), r = { width: box.width, height: Math.max(box.height, around) }, name = b.getAttribute("aria-label") ?? b.textContent?.trim().slice(0, 30);
      if (r.width > 1 && r.height < least - 0.5) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (b.scrollWidth > b.clientWidth + 2 && r.width > 1 && getComputedStyle(b).overflowX !== "visible") out.push(`cut: ${name}`);
    }
    for (const i of boxes.flatMap((x) => [...x.querySelectorAll<HTMLElement>(".material-symbols-outlined")])) if (i.getBoundingClientRect().width > parseFloat(getComputedStyle(i).fontSize) * 1.3) out.push(`not a picture: ${i.textContent}`);
    return out;
  }, { least: phone(page) ? 48 : 44, root });
  misfits.push(...bad.map((b) => `${what}: ${b}`));
  if (process.env.PK_SHOTS) await page.screenshot({ path: `${process.env.PK_SHOTS}/tr-${test.info().project.name}-${what.replace(/\W+/g, "-")}.png` });
}
export const open = (page: Page, path: string) => page.goto(`${BASE}/${path}`);

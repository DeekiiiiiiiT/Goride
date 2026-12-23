import { expect, type Page, type TestInfo } from "@playwright/test";

/** True on the phone project (393 wide). */
export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

/** The car with the most to show on the test copy (26 parts with no history). */
export const CAR = /Toyota Roomy 2019/;

/** Open Maintenance (optionally a tab) and wait until the screen has loaded. */
export async function openMaintenance(page: Page, tab?: string) {
  await page.goto(tab ? `/maintenance?tab=${tab}` : "/maintenance");
  await expect(page.getByText("Loading…").first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
}

/** The pop-up or sheet that is open now. */
export const openDialog = (page: Page) => page.locator('[role="dialog"]:visible').last();

/** Close whatever pop-up is open with its own Cancel/Close button, else Escape. */
export async function closeDialog(page: Page) {
  const d = openDialog(page);
  const cancel = d.getByRole("button", { name: /^(Cancel|Close|Keep it)$/ }).first();
  if (await cancel.isVisible().catch(() => false)) await cancel.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

/** Open the ⋯ menu for a car (phone sheet or desktop menu). */
export async function openCarMenu(page: Page, car: RegExp = CAR) {
  const more = page.getByRole("button", { name: new RegExp(`More actions for ${car.source}`) }).first();
  await more.scrollIntoViewIfNeeded();
  await more.click();
  await page.waitForTimeout(500);
}

/** Click a car's own button: desktop table row button, phone ⋯ sheet. */
export async function carButton(page: Page, name: string, car: RegExp = CAR) {
  if (isPhone(page)) return carAction(page, name, car);
  const btn = page.locator("tr").filter({ hasText: car }).getByRole("button", { name, exact: true }).first();
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await page.waitForTimeout(800);
}

/** Pick an action from the car's ⋯ menu ("Log service", "Log odometer", "Odometer history", "View due items"). */
export async function carAction(page: Page, name: string, car: RegExp = CAR) {
  await openCarMenu(page, car);
  const item = page.getByRole("menuitem", { name }).or(openDialog(page).getByRole("button", { name, exact: true })).first();
  await item.click();
  await page.waitForTimeout(800);
}

/**
 * The free look check, the same rules as the hand checks: nothing past the screen edge, every button at
 * least 44px tall, no black buttons, no CAPITALS text, no typewriter (monospace) text, no error text.
 * Returns problems found (empty = pass).
 */
export async function lookProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const vis = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && r.bottom > 0 && r.top < innerHeight * 6;
    };
    const label = (el: Element) => ((el as HTMLElement).innerText || el.getAttribute("aria-label") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    const overflow = document.documentElement.scrollWidth - innerWidth;
    if (overflow > 1) out.push(`page is ${overflow}px wider than the screen`);
    const scope =
      document.querySelector('[role="menu"], [role="alertdialog"], [role="dialog"]:not([hidden])') ?? document.querySelector("main") ?? document.body;
    for (const b of scope.querySelectorAll('button, a[href], [role="button"], [role="tab"]')) {
      if (!vis(b) || (b as HTMLButtonElement).closest("nav[aria-label='Breadcrumb'], header, [data-sonner-toaster]")) continue;
      const r = b.getBoundingClientRect();
      if (r.height < 43.5 && r.width < 300 && (b as HTMLElement).innerText.trim() !== "") out.push(`small button (${Math.round(r.height)}px): ${label(b)}`);
      if (r.height < 43.5 && r.width < 43.5 && b.getAttribute("aria-label")) out.push(`small icon button (${Math.round(r.height)}px): ${label(b)}`);
      const bg = getComputedStyle(b).backgroundColor;
      if (/^rgba?\((0|1\d|2\d), ?(0|1\d|2\d), ?(0|1\d|2\d)(, ?1)?\)$/.test(bg)) out.push(`black button: ${label(b)}`);
    }
    for (const el of scope.querySelectorAll("*")) {
      if (!vis(el) || !(el as HTMLElement).innerText || el.children.length > 0) continue;
      const cs = getComputedStyle(el);
      const t = (el as HTMLElement).innerText.trim();
      if (cs.textTransform === "uppercase" && /[a-z]{3}/i.test(t)) out.push(`capitals: ${t.slice(0, 30)}`);
      if (/mono/i.test(cs.fontFamily) && t.length > 1) out.push(`typewriter text: ${t.slice(0, 30)}`);
    }
    const txt = document.body.innerText;
    if (/Something went wrong|Component Integrity Failure|Unexpected error|is not a function|Cannot read prop/i.test(txt)) out.push("error text on screen");
    return [...new Set(out)].slice(0, 15);
  });
}

/** Fail the test with the list of look problems (and attach a screenshot) if there are any. */
export async function expectGoodLook(page: Page, testInfo: TestInfo, what: string) {
  const problems = await lookProblems(page);
  if (problems.length) {
    await testInfo.attach(`${what}.png`, { body: await page.screenshot(), contentType: "image/png" });
  }
  expect(problems, `${what}: look problems`).toEqual([]);
}

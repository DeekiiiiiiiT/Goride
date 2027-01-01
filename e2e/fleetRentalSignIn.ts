import { chromium, type FullConfig } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { TESTCOPY_LOGINS } from "./testcopySlot";

export const ROLES = ["owner", "manager", "desk", "viewer"] as const;

/** Signs in each person at Palm Coast Rentals, and the owner of the rideshare company, once. Local test copy only. */
export default async function signIn(config: FullConfig) {
  const baseURL = String(config.projects[0]?.use.baseURL ?? "");
  if (!["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error(`Checks only run on the local test copy, not ${baseURL}`);
  if (!existsSync(TESTCOPY_LOGINS)) throw new Error("No test-copy logins file. Run: pnpm testcopy");
  const accounts = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts;
  mkdirSync("test-results", { recursive: true });
  // A sign-in lasts an hour: runs started close together share it, so parts can run side by side.
  const saved = [...ROLES, "rideshare"].map((r) => `test-results/.rental-${r}.json`);
  if (saved.every((f) => existsSync(f) && Date.now() - statSync(f).mtimeMs < 35 * 60_000)) return;
  const browser = await chromium.launch();
  const people = [...ROLES.map((r) => [r, accounts[`rental${r[0]!.toUpperCase()}${r.slice(1)}`]]), ["rideshare", accounts.fleetOwner]] as Array<[string, { email: string; password: string }]>;
  await Promise.all(people.map(async ([name, who]) => {
    if (!who?.password) throw new Error(`No ${name} login. Run: pnpm testcopy:reset`);
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${baseURL}/login`);
    await page.locator("#email").fill(who.email);
    await page.locator("#password").fill(who.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.locator("#password").waitFor({ state: "detached", timeout: 60_000 });
    await page.waitForTimeout(2500);
    await page.context().storageState({ path: `test-results/.rental-${name}.json` });
  }));
  await browser.close();
}

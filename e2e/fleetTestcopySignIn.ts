import { chromium, type FullConfig } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/**
 * Signs in once as the test-copy Fleet owner and saves the session for every check.
 * The password is read from the private file (%USERPROFILE%\.roam-testcopy\logins.json), never from the repo.
 * Refuses anything that is not a local address, so it can never sign in to live.
 */
export default async function signIn(config: FullConfig) {
  const baseURL = String(config.projects[0]?.use.baseURL ?? "");
  const host = new URL(baseURL).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
    throw new Error(`Checks only run on the local test copy, not ${baseURL}`);
  }
  const loginsFile = process.env.ROAM_TESTCOPY_LOGINS || join(homedir(), ".roam-testcopy", "logins.json");
  if (!existsSync(loginsFile)) throw new Error("No test-copy logins file. Run: pnpm testcopy");
  const logins = JSON.parse(readFileSync(loginsFile, "utf8"));
  const password: string | undefined = logins?.accounts?.fleetOwner?.password;
  if (!password) throw new Error("The logins file has no fleetOwner password. Run: pnpm testcopy:reset");

  const statePath = String(config.projects[0]?.use.storageState ?? "test-results/.fleet-testcopy-owner.json");
  mkdirSync(dirname(statePath), { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${baseURL}/login`);
  const email = page.locator("#email");
  try {
    await email.waitFor({ timeout: 30_000 });
  } catch {
    await browser.close();
    throw new Error(`The sign-in page did not open at ${baseURL}. Is the test copy running? (pnpm testcopy)`);
  }
  await email.fill("testfleet-owner@local.test");
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // The app stays on /login and swaps in the signed-in screen.
  await page.locator("#password").waitFor({ state: "detached", timeout: 45_000 });
  await page.waitForTimeout(2000);
  await page.context().storageState({ path: statePath });
  await browser.close();
}

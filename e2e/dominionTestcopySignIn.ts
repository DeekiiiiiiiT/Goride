import { chromium, type FullConfig } from "@playwright/test";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { TESTCOPY_LOGINS } from "./testcopySlot";

/**
 * Signs in once as the test-copy Dominion owner (password + 6-digit code) and saves the session for every check.
 * The password and code key are read from the private file (%USERPROFILE%\.roam-testcopy\logins.json), never the repo.
 * Refuses anything that is not a local address, so it can never sign in to live.
 */
function base32(input: string): Buffer {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of input.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | abc.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totp(secret: string): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const mac = createHmac("sha1", base32(secret)).update(buf).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export default async function signIn(config: FullConfig) {
  await signInAs("dominionOwner", String(config.projects[0]?.use.baseURL ?? ""), String(config.projects[0]?.use.storageState ?? "test-results/.dominion-testcopy-owner.json"));
}

/** Signs in as one of the test-copy Dominion people and saves their session. */
export async function signInAs(who: "dominionOwner" | "dominionAnalyst", baseURL: string, statePath: string, email?: string) {
  const host = new URL(baseURL).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
    throw new Error(`Checks only run on the local test copy, not ${baseURL}`);
  }
  const loginsFile = TESTCOPY_LOGINS;
  if (!existsSync(loginsFile)) throw new Error("No test-copy logins file. Run: pnpm testcopy");
  const logins = JSON.parse(readFileSync(loginsFile, "utf8"));
  const account = logins?.accounts?.[who];
  const secret: string = logins?.dominionTotpSecret ?? "";
  if (!account?.password || !secret) throw new Error(`The logins file has no ${who} login. Run: pnpm testcopy:reset`);

  mkdirSync(dirname(statePath), { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, storageState: { cookies: [], origins: [] } });
  await page.goto(baseURL);
  const box = page.locator('input[type="email"]').first();
  try {
    await box.waitFor({ timeout: 30_000 });
  } catch {
    await browser.close();
    throw new Error(`The Dominion sign-in page did not open at ${baseURL}. Is the test copy running?`);
  }
  await box.fill(email || account.email);
  await page.locator('input[type="password"]').first().fill(account.password);
  await page.locator('input[type="password"]').first().press("Enter");

  // The test-copy build types the code itself; if this copy is older, type it here.
  const signedIn = page.getByRole("button", { name: "Sign out" }).first();
  const code = page.getByText("Authenticator code");
  await Promise.race([signedIn.waitFor({ timeout: 45_000 }), code.waitFor({ timeout: 45_000 })]).catch(() => {});
  // The code screen also has a Sign out button, so look for the code box itself, not Sign out.
  if (await code.isVisible().catch(() => false)) {
    // Its button says "Checking" meanwhile: give the app time to finish by itself on a busy computer.
    await code.waitFor({ state: "hidden", timeout: 12_000 }).catch(() => {});
    if (await code.isVisible().catch(() => false)) {
      // The app may still finish by itself while this types: then the button is gone, and the wait below decides.
      await page.getByPlaceholder("6-digit code").fill(totp(secret), { timeout: 5_000 }).catch(() => {});
      await page.getByRole("button", { name: /^(Unlock|Continue)$/ }).first().click({ timeout: 5_000 }).catch(() => {});
    }
  }
  try {
    await code.waitFor({ state: "hidden", timeout: 45_000 });
    await signedIn.waitFor({ timeout: 45_000 });
  } catch {
    await browser.close();
    throw new Error("Dominion sign-in did not finish (password or 6-digit code refused).");
  }
  await page.waitForTimeout(1500);
  await page.context().storageState({ path: statePath });
  await browser.close();
}

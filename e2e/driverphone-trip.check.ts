import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { login } from "./driver-offline/support/accounts";

/**
 * "Roam Driver TEST" on a plugged-in phone: does a trip keep recording with the app in front, with Google Maps in
 * front, and with the screen locked? Prints times between saved points, never places. Works on the app from before
 * the recorder too (it reads what the page saved). How: scripts/driver-real-phone.config.ts.
 * TRIP_MAPS_MIN / TRIP_LOCK_MIN = minutes with Maps in front / locked. Two parts, because a locked phone freezes the
 * page: "drive" ends with the phone locked; the owner unlocks it; "read" says what was saved. In "drive" the phone is told it is on battery, as in a car
 * without a charger, and put back after.
 */
const PKG = "co.roamenterprise.driver.testcopy", ADB = join(process.env.LOCALAPPDATA ?? "", "Android/Sdk/platform-tools/adb.exe"), PORT = 9335;
const adb = (...a: string[]) => { const r = spawnSync(ADB, a, { encoding: "utf8" }); return `${r.stdout}${r.stderr}`.trim(); };
const sh = (c: string) => adb("shell", c);
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const MAPS_MIN = Number(process.env.TRIP_MAPS_MIN || 4), LOCK_MIN = Number(process.env.TRIP_LOCK_MIN || 5);
test.setTimeout((MAPS_MIN + LOCK_MIN) * 60_000 + 240_000);
const running = (page: Page) => page.getByText("Trip in progress").first();

async function reach(): Promise<Page> {
  for (let i = 0; i < 40; i++) {
    await wait(500);
    const pid = sh(`pidof ${PKG}`);
    if (!pid) continue;
    adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    const page = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 4_000 }).then((b) => b.contexts()[0]?.pages()[0], () => undefined);
    if (page) return page;
  }
  throw new Error("Couldn't reach the app");
}

/** Times of the saved points. */
const times = (page: Page): Promise<number[]> =>
  page.evaluate(async () => {
    const s = JSON.parse(localStorage.getItem("current_trip_session") ?? "{}");
    const rec = (window as any).Capacitor?.Plugins?.TripRecorder;
    const file = await rec?.getPoints({ tripId: s.tripId, after: 0 }).then((r: any) => r.points, () => []) ?? [];
    return [...new Set<number>([...(s.route ?? []), ...file].map((p: any) => Number(p.timestamp)))].sort((a, b) => a - b);
  });

function report(name: string, all: number[], from: number, to: number): number {
  const inside = all.filter((t) => t >= from && t <= to), edges = [from, ...inside, to];
  const gap = Math.round(Math.max(...edges.slice(1).map((t, i) => t - edges[i])) / 1000);
  console.log(`${name}: ${Math.round((to - from) / 1000)} s, ${inside.length} points, longest gap ${gap} s`);
  return gap;
}

test("drive: app in front, Maps in front, screen locked", async () => {
  try {
    sh(`am force-stop ${PKG}; for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do pm grant ${PKG} android.permission.$p; done; input keyevent 224; dumpsys battery unplug; monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
    const page = await reach();
    page.setDefaultTimeout(20_000);
    const btn = (n: string) => page.getByRole("button", { name: n, exact: true }).first();
    const who = login("fleetDriver");
    await expect(btn("Earnings").or(btn("Sign in")).first()).toBeVisible({ timeout: 40_000 });
    if (await btn("Sign in").isVisible()) {
      await btn("Sign in").click();
      await page.getByLabel("Email").fill(who.email);
      await page.locator('input[type="password"]').first().fill(who.password);
      await btn("Sign in").click();
    }
    await expect(btn("Earnings")).toBeVisible({ timeout: 40_000 });
    await btn("Home").click();
    await btn("Start a manual trip").click();
    await btn("Start trip").click();
    await expect(btn("Agree").or(running(page)).first()).toBeVisible();
    if (await btn("Agree").isVisible()) await btn("Agree").click();
    await expect(running(page)).toBeVisible();
    await wait(65_000);
    sh("monkey -p com.google.android.apps.maps -c android.intent.category.LAUNCHER 1");
    await wait(MAPS_MIN * 60_000);
    console.log("notification:", /trip_recording/.test(sh("dumpsys notification --noredact | grep trip_recording")) ? "yes" : "no");
    sh("input keyevent 223");
    await wait(LOCK_MIN * 60_000);
    console.log("screen:", sh("dumpsys power | grep mWakefulness=").replace(/\s+/g, " "));
  } finally {
    sh("dumpsys battery reset; input keyevent 224");
  }
});

test("read: no hole of a minute or more", async () => {
  expect(sh("dumpsys window | grep isKeyguardShowing"), "unlock the phone first").toContain("false");
  sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  const page = await reach();
  await expect(running(page)).toBeVisible({ timeout: 40_000 });
  await wait(4_000);
  const start = await page.evaluate(() => Number(JSON.parse(localStorage.getItem("current_trip_session") ?? "{}").startTime));
  const front = start + 65_000, maps = front + MAPS_MIN * 60_000, lock = maps + LOCK_MIN * 60_000;
  const all = await times(page);
  report("App in front", all, start, front);
  const a = report("Maps in front", all, front, maps), b = report("Screen locked", all, maps, lock);
  expect(Math.max(a, b), "longest gap, seconds").toBeLessThan(60);
});

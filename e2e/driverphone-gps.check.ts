import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { login } from "./driver-offline/support/accounts";
import { one, q } from "./driver-offline/support/db";

/**
 * "Roam Driver TEST" on a plugged-in phone: a cash fill with the phone's REAL camera and location. Prints how good
 * the readings are, never where. Photos go no further than this PC. How: scripts/driver-real-phone.config.ts.
 */
const PKG = "co.roamenterprise.driver.testcopy", ADB = join(process.env.LOCALAPPDATA ?? "", "Android/Sdk/platform-tools/adb.exe"), PORT = 9334;
const adb = (...a: string[]) => { const r = spawnSync(ADB, a, { encoding: "utf8" }); return `${r.stdout}${r.stderr}`.trim(); }, sh = (c: string) => adb("shell", c);
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const front = () => /mCurrentFocus=Window\{\S+ \S+ ([^\s}]+)/.exec(sh("dumpsys window | grep mCurrentFocus"))?.[1] ?? "";
/** The phone's camera app: takes the picture and accepts it. */
async function snap() {
  for (let i = 0; !/camera/i.test(front()); i++) { if (i > 24) throw new Error(`No camera. In front: ${front()}`); await wait(400); }
  await wait(2_500); sh("input keyevent 25"); await wait(2_500);
  for (let i = 0; i < 6 && !front().startsWith(PKG); i++) {
    sh("uiautomator dump /sdcard/tc-ui.xml"); const xml = sh("cat /sdcard/tc-ui.xml; rm /sdcard/tc-ui.xml");
    const node = [...xml.matchAll(/<node [^>]*>/g)].map((m) => m[0]).find((n) => /(resource-id="[^"]*(done_button|btn_done|btn_ok)[^"]*"|(text|content-desc)="(OK|Done|Accept|Confirm|Use photo)")/i.test(n)), b = node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
    if (b) sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`);
    else if (i === 1) console.log("CAMERA BUTTONS", [...xml.matchAll(/(?:resource-id|content-desc|text)="([^"]+)"/g)].map((m) => m[1]).join(", ").slice(0, 700));
    await wait(1_500);
  }
  if (!front().startsWith(PKG)) throw new Error(`The camera didn't give the photo back. In front: ${front()}`);
}
test("cash fill on the phone: readings around both photos, the server judges them", async () => {
  sh(`am force-stop ${PKG}; for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION CAMERA; do pm grant ${PKG} android.permission.$p; done; input keyevent 224; monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  let page: Page | undefined;
  for (let i = 0; i < 40 && !page; i++) {
    await wait(500); const pid = sh(`pidof ${PKG}`); if (!pid) continue; adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    page = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 4_000 }).then((b) => b.contexts()[0]?.pages()[0], () => undefined);
  }
  if (!page) throw new Error(`Couldn't reach the app. In front: ${front()}`);
  page.setDefaultTimeout(15_000); const btn = (n: string | RegExp) => page!.getByRole("button", { name: n, exact: typeof n === "string" }).first();
  const who = login("fleetDriver"), home = btn("Earnings"), into = btn("Sign in"); await expect(home.or(into).first()).toBeVisible({ timeout: 40_000 });
  if (await into.isVisible()) { await into.click(); await page.getByLabel("Email").fill(who.email); await page.locator('input[type="password"]').first().fill(who.password); await btn("Sign in").click(); }
  await expect(home).toBeVisible({ timeout: 40_000 });
  const since = one("select now()");
  await btn("Expenses").or(btn(/menu/i)).first().click(); if (!(await btn("Log expense").isVisible().catch(() => false))) await page.getByText("Expenses", { exact: true }).last().click();
  await btn("Log expense").click(); await page.getByText("Fuel", { exact: true }).click();
  await btn(/Take odometer photo/).click(); await snap(); await btn("Cash").click(); await btn(/^Take photo$/).click(); await snap();
  await page.getByRole("radio", { name: "87", exact: true }).click(); await page.waitForTimeout(3_000); await btn(/^Save/).click(); await expect(page.getByText(/Saved on this phone|Fuel saved|Sent/i).first()).toBeVisible();
  const row = () => one(`select concat_ws(' | ', 'answer ' || coalesce(min(g.why), 'sure'), 'readings ' || count(v), 'different times ' || count(distinct v->>'fixAt'), 'accuracy m ' || round(min((v->>'accuracy')::numeric), 1) || ' to ' || round(max((v->>'accuracy')::numeric), 1) || ', middle ' || round((percentile_cont(0.5) within group (order by (v->>'accuracy')::numeric))::numeric, 1), 'seconds ' || round((max((v->>'atMs')::numeric) - min((v->>'atMs')::numeric)) / 1000)) from fleet.fill_gps g left join lateral jsonb_array_elements(g.readings->'readings') x(v) on true where g.created_at > ${q(since)}`);
  await expect.poll(row, { timeout: 40_000 }).not.toMatch(/readings 0/); console.log("FILL", row());
});

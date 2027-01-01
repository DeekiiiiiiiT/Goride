import { spawnSync } from "node:child_process";
import { expect, lit, sql, test, type Person } from "./partnersCheckHelpers";
import { ask, customer, shop } from "./plugHoldsKit";
import { driver, garage, order, putAway, sendPrices, shopDoes, stateOf } from "./mechanicsHelpers";
import { adb, attach, inFront, open, PHONE, PKG, sh, wait } from "./plugPhone";
import type { Page } from "@playwright/test";

/** Real alerts, from Google to a real phone. Sent with the owner's own gcloud sign-in, only to the address this check just saved in the test copy. */
test.skip(!PHONE, "needs a real phone");
const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const at = (page: Page, path: string) => page.evaluate((p) => { location.hash = p; }, path);
async function start() { sh(`am force-stop ${PKG}`); await wait(500); await open(); const { page } = await attach(); page.setDefaultTimeout(15_000); return page; }
async function signIn(page: Page, who: Person) {
  await at(page, "/signin"); await page.getByRole("textbox", { name: "Email" }).fill(who.email); await page.getByLabel("Password", { exact: true }).fill(who.password); const tick = page.getByRole("checkbox"); if (await tick.count() && await tick.getAttribute("aria-checked") === "false") await tick.click(); await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Email" })).toHaveCount(0);
}
/** Taps what Android itself shows. */
async function tap(what: RegExp) {
  let seen = "";
  for (let i = 0; i < 8; i++) {
    sh("uiautomator dump /sdcard/plug-ui.xml"); const x = sh("cat /sdcard/plug-ui.xml; rm -f /sdcard/plug-ui.xml"); seen = [...x.matchAll(/ (?:text|resource-id)="([^"]+)"/g)].map((m) => m[1]).join(" | ").slice(0, 500);
    const n = (x.match(/<node [^>]*>/g) ?? []).find((v) => what.test(`${/ text="([^"]*)"/.exec(v)?.[1]} ${/resource-id="([^"]*)"/.exec(v)?.[1]}`)), b = n && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n);
    if (b) { sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`); return; } await wait(600);
  }
  throw new Error(`Not on the phone's screen: ${what}. ${seen}`);
}
const tokenOf = (p: Person) => sql(`select coalesce(max(token), '') from explorer.phone where user_id = ${lit(p.id)}`);
/** The same message the server sends (_shared/plugPush.ts, fcmSend.ts). */
async function google(token: string, title: string, body: string, link: string, tag: string) {
  const key = spawnSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8", shell: true }).stdout.trim(), hold = /^\/me\/(holds|orders)/.test(link);
  const r = await fetch("https://fcm.googleapis.com/v1/projects/roam-rush/messages:send", { method: "POST", headers: { Authorization: `Bearer ${key}`, "x-goog-user-project": "roam-rush", "Content-Type": "application/json" }, body: JSON.stringify({ message: { token, notification: { title, body }, data: { url: `https://roamplug.app/open${link}` }, android: { priority: hold ? "HIGH" : "NORMAL", ttl: hold ? "3600s" : "86400s", notification: { channel_id: hold ? "holds" : "alerts", tag } } } }) });
  if (!r.ok) throw new Error(`Google: ${r.status} ${(await r.text()).slice(0, 300)}`);
}
/** This app's alerts on the phone now. */
const shown = () => sh("dumpsys notification --noredact").split("NotificationRecord(").slice(1).filter((n) => n.includes(`pkg=${PKG}`) && /android\.title=/.test(n)).map((n) => `${/android\.title=\w* ?\(?([^)\n]*)/.exec(n)?.[1]}|${/android\.text=\w* ?\(?([^)\n]*)/.exec(n)?.[1]}|${/channel=(\w+)/.exec(n)?.[1]}`);
const arrives = (want: string[]) => expect.poll(shown, { timeout: 40_000 }).toEqual(want);
async function waiting(page: Page) { const s = await shop(), p = await customer(), id = await ask(p, s); await signIn(page, p); await at(page, `/me/holds/${id}`); return { p, id }; }

test("refused on the phone: no more asking there; allowed in the phone's settings: on", async () => {
  sh(`pm clear ${PKG}`); const page = await start(); const { p } = await waiting(page);
  await btn(page, "Turn on").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_deny|^Don.?t allow/i); await expect(btn(page, "Turn on")).toHaveCount(0); expect(tokenOf(p)).toBe("");
  await at(page, "/me/alert-settings"); await btn(page, "Turn on").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_deny|^Don.?t allow/i); await btn(page, "Phone settings").click(); await expect.poll(inFront).toContain("settings"); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
  const again = await start(); await at(again, "/me/alert-settings"); await expect.poll(() => tokenOf(p).length, { timeout: 25_000 }).toBeGreaterThan(50); await expect(btn(again, "Phone settings")).toHaveCount(0);
});
test("allowed: a real alert arrives, a repeat replaces it, a tap opens its page; app away, closed and open; signing out clears it", async () => {
  test.setTimeout(150_000); sh(`pm clear ${PKG}`); let page = await start(); const { p, id } = await waiting(page), link = `/me/holds/${id}`;
  await btn(page, "Turn on").click(); await expect.poll(inFront).toContain("permission"); await tap(/permission_allow_button/); await expect.poll(() => tokenOf(p).length, { timeout: 25_000 }).toBeGreaterThan(50); const token = tokenOf(p);
  // The app in the background.
  await at(page, "/me"); sh("input keyevent 3"); await wait(1000); const from = Date.now(); await google(token, "They have it", "Brake pads", link, "a"); await arrives(["They have it|Brake pads|holds"]); console.log("      arrived after", ((Date.now() - from) / 1000).toFixed(1), "s");
  await google(token, "They have it", "Brake pads", link, "a"); await wait(4000); expect(shown()).toHaveLength(1);
  sh("cmd statusbar expand-notifications"); await wait(1200); await tap(/^They have it/); await expect.poll(inFront).toContain(PKG); await expect(page).toHaveURL(new RegExp(`#${link}$`));
  // The app closed by the phone itself.
  await at(page, "/me"); await wait(1500); sh("input keyevent 3"); await wait(1500); sh(`am kill ${PKG}`); await wait(1000); console.log("      running before the closed test:", sh(`pidof ${PKG}`).trim() || "no");
  await google(token, "It's held for you", "Brake pads", link, "b"); await arrives(["It's held for you|Brake pads|holds"]);
  sh("cmd statusbar expand-notifications"); await wait(1200); await tap(/^It.s held for you/); await expect.poll(inFront, { timeout: 15_000 }).toContain(PKG); await wait(2500); adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${sh(`pidof ${PKG}`).trim()}`); page = (await attach()).page; page.setDefaultTimeout(15_000); await expect(page).toHaveURL(new RegExp(`#${link}$`), { timeout: 15_000 });
  // The app open, then signed out.
  await google(token, "Fitness ends soon", "7421 KP", "/garage/papers", "c"); await arrives(["Fitness ends soon|7421 KP|alerts"]);
  await at(page, "/me"); await btn(page, "Sign out").click(); await arrives([]); await expect.poll(() => tokenOf(p), { timeout: 15_000 }).toBe("");
});
test("your OK is needed: a real alert with the app closed, a tap opens the prices, and yes goes to the shop", async () => {
  test.setTimeout(150_000); sh(`pm clear ${PKG}`); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); const g = await garage({ problems: true, fee: 2000, feeOff: true }), { p, car } = await driver(); try {
    const { id } = await order(g, p, { car, problem: { area: "brakes", words: "They squeal", canDrive: true, photos: [] }, fee: 2000 }); let page = await start(); await signIn(page, p); await at(page, `/me/orders/${id}`); await expect.poll(() => tokenOf(p).length, { timeout: 25_000 }).toBeGreaterThan(50); const token = tokenOf(p);
    await shopDoes(g, id, "yes"); await shopDoes(g, id, "arrived", {}); await sendPrices(g, id, [{ kind: "brakes", words: "Front brake pads", price: 9500 }]);
    const [title, words, link] = JSON.parse(sql(`select jsonb_build_array(title, words, link) from partners.job_notice where order_id = ${lit(id)} and channel = 'plug' and kind = 'prices'`)) as string[];
    await at(page, "/me"); await wait(1500); sh("input keyevent 3"); await wait(1500); sh(`am kill ${PKG}`); await wait(1000); const from = Date.now(); await google(token, title, words, link, "p"); await expect.poll(shown, { timeout: 40_000 }).toEqual([expect.stringMatching(/\|holds$/)]); console.log("      arrived after", ((Date.now() - from) / 1000).toFixed(1), "s:", title);
    sh("cmd statusbar expand-notifications"); await wait(1200); await tap(new RegExp(`^${title.slice(0, 12)}`)); await expect.poll(inFront, { timeout: 15_000 }).toContain(PKG); await wait(2500); adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${sh(`pidof ${PKG}`).trim()}`); page = (await attach()).page; page.setDefaultTimeout(15_000); await expect(page).toHaveURL(new RegExp(`#${link}$`), { timeout: 15_000 }); await expect(page.getByText("Front brake pads").first()).toBeVisible();
    await page.getByRole("button", { name: /Front brake pads/ }).first().click(); await btn(page, /^Agree to/).click(); await expect.poll(() => sql(`select answer from partners.job_line where order_id = ${lit(id)} and words = 'Front brake pads'`), { timeout: 15_000 }).toBe("yes"); expect(stateOf(id)).not.toBe("closed");
  } finally { putAway([g]); }
});

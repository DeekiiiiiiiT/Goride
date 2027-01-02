import { testcopyUrl } from "./testcopySlot";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, test as base, type BrowserContext, type Page } from "@playwright/test";

/**
 * The same Roam Plug scenarios, but driving "Roam Plug TEST" on a plugged-in Android phone instead of a computer browser.
 *   node scripts/plug-phone-build.mjs --slot=a                                             build and install it first
 *   PLUG_PHONE=1 node node_modules/@playwright/test/cli.js test -c scripts/plug-real-phone.config.ts
 * Each test starts the app fresh, with nothing kept. Places are made up, so the phone's own position is never read.
 */
export const PHONE = Boolean(process.env.PLUG_PHONE);
export const PKG = "co.roam.plug.testcopy", ORIGIN = "http://localhost";
const exe = join(process.env.LOCALAPPDATA ?? "", "Android/Sdk/platform-tools/adb.exe"), ADB = existsSync(exe) ? exe : "adb", PORT = 9333;
export const adb = (...a: string[]) => { const r = spawnSync(ADB, a, { encoding: "utf8" }); return `${r.stdout}${r.stderr}`.trim(); };
export const sh = (c: string) => adb("shell", c);
export const inFront = () => /mCurrentFocus=Window\{\S+ \S+ ([^\s}]+)/.exec(sh("dumpsys window 2>/dev/null | grep mCurrentFocus"))?.[1] ?? "";
export const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
export async function open() {
  sh(`input keyevent 224; am start -W -n ${PKG}/co.roam.plug.MainActivity`);
  for (let i = 0; i < 40; i++) {
    const pid = sh(`pidof ${PKG}`);
    if (pid && sh("cat /proc/net/unix").includes(`webview_devtools_remote_${pid}`)) { adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`); return; }
    await wait(250);
  }
  throw new Error(`The app didn't open. In front: ${inFront()}`);
}
export async function attach() {
  for (let i = 0; ; i++) {
    try { const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 8000 }), page = b.contexts()[0]?.pages()[0]; if (!page) throw new Error("No page yet"); return { b, page }; } catch (e) { if (i > 8) throw e; await wait(400); }
  }
}
/** The keyboard put away, as a person would before scrolling. */
export async function noKeyboard() { if (PHONE && /mInputShown=true/.test(sh("dumpsys input_method | grep mInputShown"))) { sh("input keyevent 4"); await wait(600); } }
/** The phone's own share window opened; closed again without sending anything. */
export async function shareShut() {
  for (let i = 0; ; i++) { const f = inFront(); if (f && !f.startsWith(PKG)) break; if (i > 40) throw new Error("The share window didn't open"); await wait(250); }
  await wait(900); sh("input keyevent 4"); for (let i = 0; !inFront().startsWith(PKG); i++) { if (i > 40) throw new Error("Back didn't return to the app"); await wait(250); }
}
/** A file the app handed to the share window: what's in it. Null: this build is closed like the one in the Play Store, so only the share window was seen. */
export async function handedFile(name: RegExp) {
  await shareShut(); if (/not debuggable/.test(sh(`run-as ${PKG} ls cache 2>&1`))) return null; const file = sh(`run-as ${PKG} ls cache/files`).split(/\s+/).find((f) => name.test(f)); if (!file) throw new Error(`No file like ${name}`); return { name: file, text: sh(`run-as ${PKG} cat cache/files/${file}`) };
}
/** Scrolled to its end, the last button or box of a page or sheet that lies under the phone's own Back and Home. */
export const underButtons = (page: Page) => page.evaluate(() => {
  const e = document.createElement("div"); e.style.cssText = "position:fixed;height:var(--safe-bottom)"; document.body.append(e); const floor = innerHeight - e.offsetHeight; e.remove(); if (innerHeight < screen.height - 100) return []; // the keyboard is up
  const top = [...document.querySelectorAll('[role="dialog"]')].pop() ?? document.querySelector(".rp-screen") ?? document.body, areas = [...top.querySelectorAll<HTMLElement>(".rp-body, .inner")], was = areas.map((a) => a.scrollTop); areas.forEach((a) => { a.scrollTop = a.scrollHeight; });
  const low = [...top.querySelectorAll<HTMLElement>('button, a[href], label.rp-btn, input')].filter((b) => { const r = b.getBoundingClientRect(), /* Nearby's list slides behind the app's own bar: only what shows counts. */ end = Math.min(r.bottom, b.closest(".rp-near")?.getBoundingClientRect().bottom ?? r.bottom); return r.height > 0 && r.top < innerHeight && end > floor + 1; }).map((b) => `under the phone's buttons: ${(b.getAttribute("aria-label") || b.innerText || b.tagName).slice(0, 40)}`);
  areas.forEach((a, i) => { a.scrollTop = was[i]; }); return low;
});
type Ctx = BrowserContext & { newPage(): Promise<Page> };
export const phoneTest = base.extend<object>({
  page: async ({ timezoneId }, use) => {
    sh(`am force-stop ${PKG}; pm clear ${PKG}`);
    await open(); const { b, page } = await attach(); const ctx = page.context(), cdp = await ctx.newCDPSession(page);
    page.setDefaultTimeout(12_000);
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight })); page.viewportSize = () => size;
    // The phone's own picture: the whole screen, with its clock and buttons. Never another app's.
    page.screenshot = async (o) => { const pic = inFront().startsWith(PKG) ? spawnSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 3e7 }).stdout : Buffer.alloc(0); if (o?.path && pic.length) writeFileSync(o.path, pic); return pic; };
    const visit = page.goto.bind(page); page.goto = (url, o) => visit(url.startsWith("/") ? ORIGIN + url : url.replace(testcopyUrl("plug"), ORIGIN).replace(/^null\//, `${ORIGIN}/`), o);
    const zone = async (id?: string) => { if (id) await cdp.send("Emulation.setTimezoneOverride", { timezoneId: id }); };
    await zone(timezoneId);
    // The app opened on the phone's own clock and may have kept its country.
    if (timezoneId) await page.evaluate(() => localStorage.clear());
    // Location is off until a test places the phone somewhere, as in a fresh browser.
    await page.addInitScript(() => {
      const w = window as any, g = navigator.geolocation, no = (bad?: PositionErrorCallback | null) => setTimeout(() => bad?.({ code: 1, message: "off", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError), 0);
      const get = g.getCurrentPosition.bind(g), watch = g.watchPosition.bind(g);
      g.getCurrentPosition = (ok, bad, o) => { if (w.__here) get(ok, bad, o); else no(bad); };
      g.watchPosition = (ok, bad, o) => { if (w.__here) return watch(ok, bad, o); no(bad); return -1; };
    });
    const place = async (on: boolean) => { await page.addInitScript((v) => { (window as any).__here = v; }, on); await page.evaluate((v) => { (window as any).__here = v; }, on); };
    ctx.grantPermissions = async (what) => { if (!what.includes("geolocation")) return; sh(`pm grant ${PKG} android.permission.ACCESS_FINE_LOCATION; pm grant ${PKG} android.permission.ACCESS_COARSE_LOCATION`); await place(true); };
    ctx.clearPermissions = async () => { await place(false); };
    /** A second, empty phone: the same app with everything forgotten and location off. */
    const fresh = async (o: { timezoneId?: string } = {}) => {
      await visit(`${ORIGIN}/#/welcome`); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await place(false); await zone(o.timezoneId); await visit("about:blank");
      return { newPage: async () => page, close: async () => undefined } as unknown as Ctx;
    };
    // One phone, one page: a "new page" is the same one started again, and closing it leaves the app open.
    ctx.newPage = async () => { await visit("about:blank"); return page; }; page.close = async () => undefined;
    const mine = ctx.browser()!; mine.newContext = fresh as typeof mine.newContext;
    await visit("about:blank");
    await use(page);
    await b.close();
  },
  context: async ({ page }, use) => { await use(page.context()); },
});

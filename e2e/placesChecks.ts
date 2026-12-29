import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { TESTCOPY_DB_CONTAINER, TESTCOPY_SLOT } from "./testcopySlot";

/** Shared by the Dominion Places and Maps checks. TEST COPY (fake data) only. */
if (!["a", "b", "c"].includes(TESTCOPY_SLOT)) throw new Error("test copy only");
export const sql = (q: string) => execFileSync("docker", ["exec", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atc", q], { encoding: "utf8" }).trim();
export const sqlFile = (text: string) => execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"], { input: text, encoding: "utf8" });
export const width = (page: Page) => page.viewportSize()?.width ?? 1440;
export const isPhone = (page: Page) => width(page) < 768;
export const wide = (page: Page) => width(page) >= 1100;
export const setDark = (page: Page, dark: boolean) => page.addInitScript((d) => localStorage.setItem("preference_dark_mode", String(d)), dark);

export async function healthy(page: Page, scope = ".pm") {
  await page.waitForTimeout(400); // let pop-ups finish opening
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>(".pm img")].every((i) => i.complete));
  const min = isPhone(page) ? 48 : 44;
  const bad = await page.evaluate(({ scope, min }) => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth - document.documentElement.clientWidth > 1) out.push("page scrolls sideways");
    const root = document.querySelector(scope)!;
    for (const e of root.querySelectorAll<HTMLElement>("button")) {
      const r = e.getBoundingClientRect();
      if (r.width && (r.height < min - 0.5 || r.width < min - 0.5)) out.push(`small: ${e.getAttribute("aria-label") || e.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.width && e.scrollWidth > e.clientWidth + 1) out.push(`cut off: ${e.textContent}`);
    }
    const other = window.innerWidth < 768 ? ".pm .pm-notphone" : ".pm .pr-onlyphone";
    for (const e of document.querySelectorAll<HTMLElement>(other)) if (e.checkVisibility()) out.push(`for the other screen size: ${e.textContent}`);
    const tab = document.querySelector('.pm-nav [aria-current="page"]')?.getBoundingClientRect();
    if (tab && (tab.left < -1 || tab.right > window.innerWidth + 1)) out.push("the open tab is cut off");
    for (const i of root.querySelectorAll("img")) if (i.checkVisibility() && (!i.complete || !i.naturalWidth)) out.push(`picture missing: ${i.src}`);
    return out;
  }, { scope, min });
  expect(bad).toEqual([]);
}
/** Lowest contrast of the text and line icons on solid backgrounds. */
export async function contrast(page: Page) {
  await page.waitForTimeout(400); // let colour changes finish
  const bad = await page.evaluate(() => {
    const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const px = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data]; };
    const lum = (c: number[]) => [0, 1, 2].reduce((s, k) => { const v = c[k] / 255; return s + [0.2126, 0.7152, 0.0722][k] * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
    const out = new Set<string>();
    for (const e of document.querySelectorAll<Element>(".pm *")) {
      const svg = e.tagName.toLowerCase() === "svg";
      if (svg && e.getAttribute("role") === "img") continue; // a small drawing with its own colours, not a line icon
      const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if ((!svg && !text) || !e.checkVisibility() || e.closest(".leaflet-pane")) continue;
      let bg: number[] | null = null;
      for (let p: Element | null = e; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.backgroundImage !== "none") break;
        const c = px(s.backgroundColor);
        if (c[3] > 250) { bg = c; break; }
      }
      if (!bg) continue;
      const a = lum(px(getComputedStyle(e).color)), b = lum(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < (svg ? 3 : 4.5)) out.add(`${svg ? "icon" : e.textContent!.trim().slice(0, 30)} ${ratio.toFixed(2)}`);
    }
    return [...out];
  });
  expect(bad).toEqual([]);
}


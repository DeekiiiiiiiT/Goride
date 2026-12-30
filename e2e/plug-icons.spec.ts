import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { standIn } from "./plug-stand-in";

/**
 * Roam Plug's icon file holds only some icons. A name that isn't in it shows as letters ("INBOX").
 * Every name written inside an icon, or given to one, must come out as one picture.
 */
function iconNames(folder: string, names = new Set<string>()): Set<string> {
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, item.name);
    if (item.isDirectory()) { if (item.name !== "admin") iconNames(path, names); continue; } // Roam Plug Admin has its own icon file
    if (!/\.tsx?$/.test(item.name) || /\.test\./.test(item.name)) continue;
    const text = readFileSync(path, "utf8");
    for (const m of text.matchAll(/material-symbols-outlined[^>]*>\s*([a-z][a-z0-9_]+)\s*</g)) names.add(m[1]);
    for (const m of text.matchAll(/\bicon\s*[:=]\s*\{?["']([a-z][a-z0-9_]+)["'](?!,\s*tint)/gi)) names.add(m[1]);
    for (const m of text.matchAll(/<Icon name="([a-z][a-z0-9_]+)"/g)) names.add(m[1]);
    for (const m of text.matchAll(/const TAB_ICON[^={]*=\s*\{([^}]*)\}/g)) for (const n of m[1].matchAll(/'([a-z_0-9]+)'/g)) names.add(n[1]);
    for (const line of text.split("\n").filter((l) => /const (TABS|WHATS)\b/.test(l))) for (const m of line.matchAll(/['"], '([a-z_]+)'(?:\]|, '\/)/g)) names.add(m[1]);
    for (const m of text.matchAll(/icon\w*\.textContent = ([^;]+);/gi)) for (const n of m[1].matchAll(/[?:]\s*'([a-z_0-9]+)'/g)) names.add(n[1]);
  }
  for (const name of ["bookmark", "expand_less", "chevron_left"]) names.delete(name); // drawn in the app, not from the icon file
  return names;
}

/** The Explore buttons get their icon's name from the database: places.place_type.grid_icon. */
function databaseIcons(): string[] {
  const folder = join(process.cwd(), "supabase/migrations");
  return readdirSync(folder).filter((name) => name.endsWith(".sql")).map((name) => readFileSync(join(folder, name), "utf8")).filter((text) => text.includes("grid_icon"))
    .flatMap((text) => [...text.matchAll(/\('[a-z_]+', '[a-z_]+', \d+, '([a-z0-9_]+)'/g)].map((m) => m[1]));
}

test("every icon is in the icon file", async ({ page }) => {
  const names = [...new Set([...iconNames(join(process.cwd(), "apps/plug/src")), ...databaseIcons()])];
  expect(names).toEqual(expect.arrayContaining(["sos", "tire_repair", "route", "tune", "photo_camera", "receipt_long"]));
  await page.goto("/#/welcome");
  const missing = await page.evaluate(async (all) => {
    await document.fonts.load("40px 'Material Symbols Outlined'");
    const box = document.createElement("span"); box.className = "material-symbols-outlined";
    Object.assign(box.style, { fontSize: "40px", width: "auto", position: "absolute" }); document.body.append(box);
    return all.filter((name) => { box.textContent = name; return box.getBoundingClientRect().width > 42; });
  }, names);
  expect(missing).toEqual([]);
});

for (const [route, words, icon] of [["/garage/plan", "Sign in to see your vehicle", "directions_car"], ["/me/alerts", "Sign in to get alerts", "notifications"]]) {
  test(`the empty page ${route} shows its icon, and no broken picture`, async ({ page }) => {
    await standIn(page);
    await page.goto(`/#${route}`);
    await expect(page.getByRole("heading", { name: words })).toBeVisible();
    await expect(page.locator("main .material-symbols-outlined").first()).toHaveText(icon);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.alt || i.src))).toEqual([]);
    if (process.env.PLUG_SHOTS) await page.screenshot({ path: `${process.env.PLUG_SHOTS}/empty${route.replace("/", "-")}.png` });
  });
}

import { test, expect, type Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { addTestTag, isPhone, openTolls, press, tagAction, top } from "./fleetTollsCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Toll Management: each screen on the test copy next to its Stitch picture, phone and desktop.
 * The test copy has no toll tags, so this adds two test tags first (one put in a free car) and retires them at the end.
 * Run: pnpm check:tolls:side-by-side   then open playwright-report/tolls-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_toll_management PART 1", "stitch_roam_fleet_toll_management")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_toll_tag_inventory Part 2", "stitch_roam_fleet_toll_tag_inventory")).split(";");
const OUT = resolve("playwright-report", "tolls-side-by-side");

const made: Record<string, { linked: string; free: string; assigned: boolean }> = {};
const mine = (p: Page) => made[isPhone(p) ? "phone" : "desktop"];

async function withPage<T>(browser: import("@playwright/test").Browser, use: object, fn: (p: Page) => Promise<T>) {
  const ctx = await browser.newContext(use);
  const p = await ctx.newPage();
  try {
    return await fn(p);
  } finally {
    await ctx.close();
  }
}

test.beforeAll(async ({ browser }, ti) => {
  made[ti.project.name] = await withPage(browser, ti.project.use, async (p) => {
    const linked = await addTestTag(p);
    const free = await addTestTag(p);
    await tagAction(p, linked, "assign");
    await top(p).getByRole("button", { name: "Car" }).click();
    await p.waitForTimeout(800);
    const car = top(p).getByRole("option").filter({ hasNotText: "Has a tag" }).first();
    let assigned = false;
    if (await car.count()) {
      await car.click();
      await top(p).getByRole("button", { name: "Assign tag" }).click();
      await expect(p.getByText(/Tag assigned/i).first()).toBeVisible();
      assigned = true;
    }
    return { linked, free, assigned };
  });
});

test.afterAll(async ({ browser }, ti) => {
  const m = made[ti.project.name];
  if (!m) return;
  await withPage(browser, ti.project.use, async (p) => {
    await openTolls(p, "tags");
    if (m.assigned) {
      await tagAction(p, m.linked, "unassign");
      await top(p).getByRole("button", { name: /^Unassign$/ }).click();
      await p.waitForTimeout(1500);
    }
    for (const last4 of [m.linked, m.free]) {
      await tagAction(p, last4, "retire");
      await top(p).getByLabel("Retire reason").fill("Playwright side-by-side test tag");
      await top(p).getByRole("button", { name: "Retire tag" }).click();
      await p.waitForTimeout(1500);
    }
  });
});

const openAssign = async (p: Page, pick?: "free" | "taken") => {
  await openTolls(p, "tags");
  await tagAction(p, mine(p).free, "assign");
  if (!pick) return;
  await top(p).getByRole("button", { name: "Car" }).click();
  await p.waitForTimeout(800);
  if (pick === "taken") {
    await top(p).getByRole("option").filter({ hasText: "Has a tag" }).first().click();
    await p.waitForTimeout(600);
  }
};

const SHOTS: Shot[] = [
  { key: "tags", title: "Tag Inventory", stitch: { phone: "tag_inventory_phone_loaded", desktop: "tag_inventory_desktop_loaded" }, go: (p) => openTolls(p, "tags") },
  {
    key: "detail", title: "Tag detail · in a car", stitch: { phone: "tag_detail_phone_loaded_linked_to_a_car", desktop: "tag_detail_desktop_loaded" },
    go: async (p) => { await openTolls(p, "tags"); await tagAction(p, mine(p).linked, "history"); },
  },
  {
    key: "alerts", title: "Alert settings (phone sheet)", stitch: { phone: "alert_settings_phone_bottom_sheet_loaded" },
    go: async (p) => {
      await openTolls(p, "tags");
      if (isPhone(p)) { await press(p, "More Tag Inventory actions"); await top(p).getByRole("button", { name: "Alert settings" }).click(); await p.waitForTimeout(800); }
    },
  },
  {
    key: "add", title: "Add tag", stitch: { phone: "add_tag_phone_bottom_sheet_loaded", desktop: "add_tag_desktop_pop_up_loaded" },
    go: async (p) => { await openTolls(p, "tags"); await press(p, /^Add tag$/); },
  },
  {
    key: "add-date", title: "Add tag · choose date", stitch: { phone: "add_tag_phone_choose_date_bottom_sheet", desktop: "add_tag_desktop_pop_up_date_picker_open" },
    go: async (p) => { await openTolls(p, "tags"); await press(p, /^Add tag$/); await top(p).getByRole("button", { name: "Choose a date" }).click(); await p.waitForTimeout(800); },
  },
  {
    key: "edit", title: "Edit tag", stitch: { phone: "edit_tag_phone_bottom_sheet_loaded", desktop: "edit_tag_desktop_pop_up_loaded" },
    go: async (p) => { await openTolls(p, "tags"); await tagAction(p, mine(p).free, "edit"); },
  },
  { key: "assign", title: "Assign tag", stitch: { phone: "assign_tag_phone_bottom_sheet_loaded", desktop: "assign_tag_desktop_pop_up_loaded" }, go: (p) => openAssign(p) },
  {
    key: "assign-car", title: "Assign tag · choose a car", stitch: { phone: "assign_tag_phone_choose_a_car_bottom_sheet", desktop: "assign_tag_desktop_pop_up_choose_a_car" },
    go: (p) => openAssign(p, "free"),
  },
  {
    key: "assign-taken", title: "Assign tag · car already has a tag", stitch: { phone: "assign_tag_phone_bottom_sheet_car_already_has_a_tag", desktop: "assign_tag_desktop_pop_up_car_already_has_a_tag" },
    go: (p) => openAssign(p, "taken"),
  },
  { key: "health", title: "Tolls (Toll health)", stitch: { phone: "tolls_toll_health_phone_loaded", desktop: "tolls_toll_health_desktop_loaded" }, go: (p) => openTolls(p, "health") },
  {
    key: "more-checks", title: "More toll checks (phone sheet)", stitch: { phone: "tolls_toll_health_phone_pop_up_more_toll_checks_bottom_sheet" },
    go: async (p) => { await openTolls(p, "health"); if (isPhone(p)) await press(p, /^More toll checks/); },
  },
];

registerSideBySide({ section: "Tolls", prefix: "T", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

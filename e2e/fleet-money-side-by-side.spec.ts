import { test, expect, type Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { TEST_TAG, addTestPolicy, deleteTestPolicy, isPhone, openMoney, policyAction, press, top } from "./fleetMoneyCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Money: each screen on the test copy next to its Stitch picture, phone and desktop.
 * Before the pictures it makes one test policy ("ZZ Check policy …") with a version and one driver on it,
 * so the Schedule pop-ups have something to show; it deletes them again at the end.
 * Run: pnpm check:money:side-by-side   then open playwright-report/money-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_money_mobile MONEY PART 1", "stitch_roam_fleet_money_mobile")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_money_redesign MONEY PART 2", "stitch_roam_fleet_money_redesign")).split(";");
const OUT = resolve("playwright-report", "money-side-by-side");
const VERSION = `${TEST_TAG} version`;

const made: Record<string, { policy: string; driver: string | null }> = {};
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

const versionCard = (p: Page) => p.getByTestId("version-card").filter({ hasText: VERSION });

async function openSchedule(p: Page) {
  await openMoney(p, "policy");
  await policyAction(p, mine(p).policy, "Schedule");
}

async function versionMenu(p: Page, item: "Assign driver" | "Rename version") {
  const card = versionCard(p);
  if (isPhone(p)) {
    await card.getByRole("button", { name: `More for ${VERSION}` }).click();
    await top(p).getByRole("button", { name: item }).click();
  } else if (item === "Assign driver") {
    await card.getByTestId("assign-driver").click();
  } else {
    await card.getByRole("button", { name: `Rename ${VERSION}` }).click();
  }
  await p.waitForTimeout(800);
}

test.beforeAll(async ({ browser }, ti) => {
  made[ti.project.name] = await withPage(browser, ti.project.use, async (p) => {
    const policy = await addTestPolicy(p);
    await openMoney(p, "policy");
    await policyAction(p, policy, "Schedule");
    await p.getByTestId("add-version").click();
    await top(p).getByLabel("Name (optional)").fill(VERSION);
    await top(p).getByTestId("version-save").click();
    await expect(p.getByText("Version added").first()).toBeVisible();
    made[ti.project.name] = { policy, driver: null };
    await versionMenu(p, "Assign driver");
    const free = top(p).getByTestId("assign-driver-option").filter({ hasNotText: "Already on" }).first();
    let driver: string | null = null;
    if (await free.count()) {
      driver = (await free.locator("span.truncate").first().innerText()).trim();
      await free.click();
      await top(p).getByTestId("assignment-save").click();
      await expect(p.getByText("Driver assigned").first()).toBeVisible();
    } else {
      await top(p).getByRole("button", { name: /^(Cancel|Close)$/ }).first().click();
    }
    return { policy, driver };
  });
});

test.afterAll(async ({ browser }, ti) => {
  const m = made[ti.project.name];
  if (!m) return;
  await withPage(browser, ti.project.use, async (p) => {
    if (m.driver) {
      await openMoney(p, "policy");
      await policyAction(p, m.policy, "Schedule");
      const row = versionCard(p).getByTestId("assignment-row").filter({ hasText: m.driver });
      if (await row.count()) {
        if (isPhone(p)) {
          await row.getByRole("button", { name: `More for ${m.driver}` }).click();
          await top(p).getByRole("button", { name: "Remove driver" }).click();
        } else {
          await row.getByRole("button", { name: `Remove ${m.driver} from ${VERSION}` }).click();
        }
        await top(p).getByRole("button", { name: "Remove driver" }).click();
        await expect(p.getByText("Driver removed").first()).toBeVisible();
      }
    }
    await deleteTestPolicy(p, m.policy);
  });
});

const editorAt = async (p: Page, steps: number, projection?: "Daily" | "Weekly" | "Monthly") => {
  await openMoney(p, "policy");
  await p.getByTestId("new-policy").click();
  await p.waitForTimeout(700);
  await top(p).getByLabel("Policy name").fill("Standard Fleet");
  for (let i = 0; i < steps; i++) {
    // Quotas step (3): a weekly target so Next can go on and the projection tables have numbers.
    if (i === 2) await top(p).getByLabel("Weekly target (J$)").fill("25000");
    await top(p).getByTestId("policy-next").click();
    await p.waitForTimeout(500);
    // A step that still asks "confirm you want to leave it off": tick that box and go on.
    const d = top(p);
    if (await d.getByRole("alert").count()) {
      const box = d.getByRole("checkbox").filter({ visible: true }).last();
      if (await box.count()) {
        await box.click();
        await d.getByTestId("policy-next").click();
        await p.waitForTimeout(500);
      }
    }
  }
  if (steps === 2 && !projection) return;
  if (steps === 2) await top(p).getByLabel("Weekly target (J$)").fill("25000");
  if (projection) {
    const tab = top(p).getByRole("tab", { name: new RegExp(`^${projection}`) });
    if (await tab.count()) await tab.first().click();
    await p.waitForTimeout(400);
  }
};

const SHOTS: Shot[] = [
  { key: "earnings", title: "Earnings · All platforms", stitch: { phone: "earnings_all_platforms_phone", desktop: "earnings_desktop_loaded_all_platforms" }, go: (p) => openMoney(p, "earnings") },
  {
    key: "earnings-uber", title: "Earnings · Uber", stitch: { phone: "earnings_uber_phone", desktop: "earnings_desktop_loaded_uber" },
    go: async (p) => { await p.goto("/earnings?platform=uber"); await p.waitForTimeout(2000); },
  },
  {
    key: "earnings-indrive", title: "Earnings · InDrive", stitch: { phone: "earnings_indrive_phone", desktop: "earnings_desktop_loaded_indrive" },
    go: async (p) => { await p.goto("/earnings?platform=indrive"); await p.waitForTimeout(2000); },
  },
  {
    key: "earnings-roam", title: "Earnings · Roam", stitch: { phone: "earnings_roam_phone", desktop: "earnings_desktop_loaded_roam" },
    go: async (p) => { await p.goto("/earnings?platform=roam"); await p.waitForTimeout(2000); },
  },
  {
    key: "all-amounts", title: "All earnings amounts (phone sheet)", stitch: { phone: "earnings_all_earnings_amounts_bottom_sheet_phone" },
    go: async (p) => { await openMoney(p, "earnings"); if (isPhone(p)) await press(p, "See all amounts"); },
  },
  {
    key: "period", title: "Period picker · settlement windows", stitch: { phone: "wallet_choose_period_bottom_sheet_phone", desktop: "earnings_desktop_pop_up_period_picker_settlement_windows_open" },
    go: async (p) => { await openMoney(p, isPhone(p) ? "wallet" : "earnings"); await p.getByTestId("period-button").filter({ visible: true }).first().click(); await p.waitForTimeout(700); },
  },
  {
    key: "period-custom", title: "Period picker · custom range", stitch: { desktop: "earnings_desktop_pop_up_period_picker_custom_range" },
    go: async (p) => {
      await openMoney(p, isPhone(p) ? "wallet" : "earnings");
      await p.getByTestId("period-button").filter({ visible: true }).first().click();
      await p.waitForTimeout(600);
      await p.getByRole("tab", { name: "Custom range" }).filter({ visible: true }).first().click();
      await p.waitForTimeout(500);
    },
  },
  {
    key: "driver", title: "Driver earnings", stitch: { phone: "driver_earnings_andre_campbell_phone", desktop: "driver_earnings_overlay_desktop_pop_up_loaded_all_sections_open" },
    go: async (p) => {
      await openMoney(p, "earnings");
      const v = p.getByRole("button", { name: /^View earnings for / }).filter({ visible: true }).first();
      if (await v.count()) { await v.click(); await p.waitForTimeout(1200); }
    },
  },
  { key: "rules", title: "Earnings Policy · Rules", stitch: { phone: "earnings_policy_rules_tab_phone", desktop: "earnings_policy_rules_tab_desktop_loaded" }, go: (p) => openMoney(p, "policy") },
  { key: "step1", title: "Create policy · 1 Basics", stitch: { phone: "create_policy_step_1_of_5_basics_phone", desktop: "create_policy_desktop_pop_up_step_1_of_5_basics" }, go: (p) => editorAt(p, 0) },
  { key: "step2", title: "Create policy · 2 Tiers", stitch: { phone: "create_policy_step_2_of_5_tiers_phone", desktop: "create_policy_desktop_pop_up_step_2_of_5_tiers" }, go: (p) => editorAt(p, 1) },
  { key: "step3w", title: "Create policy · 3 Quotas (weekly)", stitch: { phone: "create_policy_step_3_of_5_quotas_weekly_projection_phone", desktop: "create_policy_desktop_pop_up_step_3_of_5_quotas_weekly_projection" }, go: (p) => editorAt(p, 2, "Weekly") },
  { key: "step3d", title: "Create policy · 3 Quotas (daily)", stitch: { phone: "create_policy_step_3_of_5_quotas_daily_projection_phone", desktop: "create_policy_desktop_pop_up_step_3_of_5_quotas_daily_projection" }, go: (p) => editorAt(p, 2, "Daily") },
  { key: "step3m", title: "Create policy · 3 Quotas (monthly)", stitch: { phone: "create_policy_step_3_of_5_quotas_monthly_projection_phone", desktop: "create_policy_desktop_pop_up_step_3_of_5_quotas_monthly_projection" }, go: (p) => editorAt(p, 2, "Monthly") },
  { key: "step4", title: "Create policy · 4 Allowance", stitch: { phone: "create_policy_step_4_of_5_allowance_phone", desktop: "create_policy_desktop_pop_up_step_4_of_5_allowance" }, go: (p) => editorAt(p, 3) },
  { key: "step5", title: "Create policy · 5 Review", stitch: { phone: "create_policy_step_5_of_5_review_phone", desktop: "create_policy_desktop_pop_up_step_5_of_5_review" }, go: (p) => editorAt(p, 4) },
  {
    key: "edit-policy", title: "Edit policy · Basics", stitch: { phone: "edit_policy_step_1_of_5_basics_phone", desktop: "edit_policy_desktop_pop_up_step_1_of_5_basics" },
    go: async (p) => { await openMoney(p, "policy"); await policyAction(p, mine(p).policy, "Edit"); },
  },
  { key: "schedule", title: "Earnings Policy · Schedule", stitch: { phone: "earnings_policy_schedule_tab_phone", desktop: "earnings_policy_schedule_tab_desktop_loaded" }, go: openSchedule },
  {
    key: "add-version", title: "Add version", stitch: { phone: "add_version_full_screen_step_phone", desktop: "add_version_desktop_pop_up_loaded" },
    go: async (p) => { await openSchedule(p); await p.getByTestId("add-version").click(); await p.waitForTimeout(700); },
  },
  {
    key: "rename-version", title: "Rename version", stitch: { phone: "rename_version_full_screen_step_phone", desktop: "rename_version_desktop_pop_up_loaded" },
    go: async (p) => { await openSchedule(p); await versionMenu(p, "Rename version"); },
  },
  {
    key: "assign", title: "Assign driver", stitch: { phone: "assign_driver_full_screen_step_phone", desktop: "assign_driver_desktop_pop_up_loaded" },
    go: async (p) => { await openSchedule(p); await versionMenu(p, "Assign driver"); },
  },
  {
    key: "edit-period", title: "Edit driver period", stitch: { phone: "edit_driver_period_full_screen_step_phone", desktop: "edit_driver_period_desktop_pop_up_loaded" },
    go: async (p) => {
      await openSchedule(p);
      const d = mine(p).driver;
      if (!d) return;
      const row = versionCard(p).getByTestId("assignment-row").filter({ hasText: d });
      if (isPhone(p)) { await row.getByRole("button", { name: `More for ${d}` }).click(); await top(p).getByRole("button", { name: "Edit period" }).click(); }
      else await row.getByRole("button", { name: `Edit period for ${d}` }).click();
      await p.waitForTimeout(800);
    },
  },
  { key: "wallet", title: "Wallet · Balances", stitch: { phone: "wallet_balances_tab_phone", desktop: "wallet_balances_tab_desktop_loaded" }, go: (p) => openMoney(p, "wallet") },
  {
    key: "wallet-period", title: "Wallet · period picker", stitch: { desktop: "wallet_desktop_pop_up_balances_period_picker_settlement_windows_open" },
    go: async (p) => { await openMoney(p, "wallet"); await p.getByTestId("period-button").filter({ visible: true }).first().click(); await p.waitForTimeout(700); },
  },
  {
    key: "bank-breakdown", title: "Bank breakdown (phone sheet)", stitch: { phone: "wallet_bank_breakdown_bottom_sheet_phone" },
    go: async (p) => { await openMoney(p, "wallet"); if (isPhone(p)) { await p.getByTestId("wallet-balance").getByRole("button").click(); await p.waitForTimeout(700); } },
  },
  { key: "cards", title: "Wallet · Payment methods", stitch: { phone: "wallet_payment_methods_tab_phone", desktop: "wallet_payment_methods_tab_desktop_loaded" }, go: (p) => openMoney(p, "cards") },
  {
    key: "add-card", title: "Add card", stitch: { phone: "add_card_full_screen_step_phone", desktop: "add_card_desktop_pop_up_loaded" },
    go: async (p) => { await openMoney(p, "cards"); await p.getByTestId("add-card").click(); await p.waitForTimeout(700); },
  },
  { key: "payout", title: "Wallet · Payout", stitch: { phone: "wallet_payout_tab_phone", desktop: "wallet_payout_tab_desktop_loaded" }, go: (p) => openMoney(p, "payout") },
  {
    key: "add-bank", title: "Add bank account", stitch: { phone: "add_bank_account_full_screen_step_phone", desktop: "add_bank_account_desktop_pop_up_loaded" },
    go: async (p) => { await openMoney(p, "payout"); await p.getByTestId("add-bank").click(); await p.waitForTimeout(700); },
  },
  { key: "owed", title: "Owed to drivers", stitch: { phone: "owed_to_drivers_phone_loaded", desktop: "owed_to_drivers_desktop_loaded" }, go: (p) => openMoney(p, "owed") },
];

registerSideBySide({ section: "Money", prefix: "M", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { chooseLane, isPhone, openFirstGroup, openSettlements, phoneMenu, reconciledRow, top } from "./fleetSettlementsCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Driver Settlements: each screen on the test copy next to its Stitch picture, phone and desktop.
 * Nothing is saved; forms are opened only.
 * Run: pnpm check:settlements:side-by-side   then open playwright-report/settlements-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_driver_settlements settle PART 1 PHONE", "stitch_roam_fleet_driver_settlements")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_driver_settlements PART 2333", "stitch_roam_fleet_driver_settlements")).split(";");
const OUT = resolve("playwright-report", "settlements-side-by-side");

/** Phone: Select lives behind the ⋯ button. */
const startSelect = async (p: Page) => { await firstVisible(p, /^More actions/); await firstVisible(p, /^Select$/); };
const firstVisible = async (p: Page, name: RegExp) => {
  const b = p.getByRole("button", { name }).filter({ visible: true });
  if (await b.count()) {
    await b.first().click();
    await p.waitForTimeout(1200);
  }
};

const SHOTS: Shot[] = [
  { key: "collect", title: "Cash desk · Collect · Outstanding", stitch: { phone: "cash_desk_collect_outstanding_phone", desktop: "cash_desk_collect_outstanding" }, go: (p) => openSettlements(p) },
  { key: "pay", title: "Cash desk · Pay · Outstanding", stitch: { phone: "cash_desk_pay_outstanding_phone", desktop: "cash_desk_pay_outstanding" }, go: (p) => openSettlements(p, "?desk=pay") },
  { key: "collect-awaiting", title: "Collect · Awaiting clear", stitch: { phone: "cash_desk_collect_awaiting_clear_phone", desktop: "cash_desk_collect_awaiting_clear" }, go: (p) => openSettlements(p, "?status=awaiting") },
  { key: "cash-logged", title: "Collect · Cash logged", stitch: { phone: "cash_desk_collect_cash_logged_phone", desktop: "cash_desk_collect_cash_logged" }, go: (p) => openSettlements(p, "?status=done") },
  { key: "pay-awaiting", title: "Pay · Awaiting clear", stitch: { phone: "cash_desk_pay_awaiting_clear_phone", desktop: "cash_desk_pay_awaiting_clear" }, go: (p) => openSettlements(p, "?desk=pay&status=awaiting") },
  { key: "paid-out", title: "Pay · Paid out", stitch: { phone: "cash_desk_pay_paid_out_phone", desktop: "cash_desk_pay_paid_out" }, go: (p) => openSettlements(p, "?desk=pay&status=done") },
  { key: "reconciled", title: "Reconciled weeks", stitch: { phone: "cash_desk_reconciled_phone", desktop: "cash_desk_reconciled" }, go: (p) => openSettlements(p, "?desk=reconciled") },
  { key: "approval", title: "Approval queue (only when something waits)", stitch: { phone: "cash_desk_approval_queue_phone", desktop: "cash_desk_approval_queue" }, go: (p) => openSettlements(p) },
  {
    key: "select-collect", title: "Collect · Select mode", stitch: { phone: "cash_desk_collect_outstanding_select_mode_phone" },
    go: async (p) => { await openSettlements(p); if (isPhone(p)) await startSelect(p); },
  },
  {
    key: "select-pay", title: "Pay · Select mode", stitch: { phone: "cash_desk_pay_outstanding_select_mode_phone" },
    go: async (p) => { await openSettlements(p, "?desk=pay"); if (isPhone(p)) await startSelect(p); },
  },
  { key: "past-week", title: "Past-week clean-up banner (only when one is open)", stitch: { phone: "cash_desk_past_week_clean_up_phone", desktop: "cash_desk_past_week_clean_up_banner" }, go: (p) => openSettlements(p) },
  {
    key: "period", title: "Period picker · week list", stitch: { phone: "period_picker_bottom_sheet_settlement_week_list_phone", desktop: "period_picker_week_list_open" },
    go: async (p) => {
      await openSettlements(p);
      if (isPhone(p)) { await p.getByTestId("settlements-more").click(); await p.waitForTimeout(600); await p.locator("[role=dialog]:visible").last().getByRole("button", { name: /^Filters/ }).click(); }
      else await p.getByTestId("period-button").click();
      await p.waitForTimeout(700);
    },
  },
  {
    key: "restatements", title: "Restatements", stitch: { phone: "restatements_phone", desktop: "restatements" },
    go: (p) => openSettlements(p, "?tab=restatements"),
  },
  { key: "disputes", title: "Disputes (only when toll disputes are on)", stitch: { phone: "disputes_phone", desktop: "disputes" }, go: (p) => openSettlements(p, "?tab=disputes") },
  {
    key: "log-cash-picker", title: "Log cash received · driver picker", stitch: { phone: "bottom_sheet_log_cash_received_driver_picker_phone", desktop: "log_cash_received_driver_picker" },
    go: async (p) => {
      await openSettlements(p);
      if (isPhone(p)) await phoneMenu(p, "Log cash");
      else await p.getByTestId("log-cash-open").click();
      await p.waitForTimeout(700);
    },
  },
  {
    key: "log-cash", title: "Log cash", stitch: { phone: "full_screen_step_log_cash_phone", desktop: "log_cash_loaded" },
    go: async (p) => {
      await openSettlements(p);
      if (isPhone(p)) await phoneMenu(p, "Log cash");
      else await p.getByTestId("log-cash-open").click();
      await p.waitForTimeout(700);
      const first = top(p).getByRole("option").first();
      if (await first.count()) {
        await first.click();
        await top(p).getByTestId("log-cash-continue").click();
        await p.waitForTimeout(1200);
      }
    },
  },
  {
    key: "pay-driver", title: "Pay driver · step 1 of 2", stitch: { phone: "full_screen_step_pay_driver_step_1_of_2_phone", desktop: "pay_driver_step_1_of_2" },
    go: async (p) => {
      await openSettlements(p, "?desk=pay");
      if (!isPhone(p)) await openFirstGroup(p, /^Pay\b/);
      await firstVisible(p, /^Pay\b(?!.*selected)/);
    },
  },
  {
    key: "write-off", title: "Write off cash", stitch: { phone: "full_screen_step_write_off_cash_phone", desktop: "write_off_cash_loaded" },
    go: async (p) => {
      await openSettlements(p);
      if (isPhone(p)) await firstVisible(p, /^Weeks/);
      else await openFirstGroup(p, /^Write off/);
      await firstVisible(p, /^Write off/);
    },
  },
  {
    key: "batch", title: "Collect from selected", stitch: { phone: "bottom_sheet_collect_from_selected_phone", desktop: "batch_collect_from_selected" },
    go: async (p) => {
      await openSettlements(p);
      if (isPhone(p)) await startSelect(p);
      const box = p.getByRole("checkbox").filter({ visible: true });
      if ((await box.count()) > 1) {
        await box.nth(isPhone(p) ? 0 : 1).click();
        await p.waitForTimeout(500);
        const open = isPhone(p) ? p.getByTestId("select-bar").getByRole("button").last() : p.getByTestId("batch-open-desktop");
        if (await open.isEnabled().catch(() => false)) {
          await open.click();
          await p.waitForTimeout(800);
        }
      }
    },
  },
  {
    key: "fleet-vs-driver", title: "Fleet vs Driver", stitch: { phone: "full_height_bottom_sheet_fleet_vs_driver_loaded_phone", desktop: "fleet_vs_driver_loaded" },
    go: async (p) => {
      await openSettlements(p, "?desk=reconciled");
      const row = reconciledRow(p);
      if (await row.count()) {
        await row.first().click();
        await p.waitForTimeout(1500);
      }
    },
  },
  {
    key: "more", title: "Phone ⋯ menu", stitch: {},
    go: async (p) => {
      await openSettlements(p);
      if (isPhone(p)) {
        await p.getByTestId("settlements-more").click();
        await p.waitForTimeout(600);
      } else {
        await chooseLane(p, "collect");
      }
    },
  },
];

registerSideBySide({ section: "Driver Settlements", prefix: "S", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

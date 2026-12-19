import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { goToStep, isPhone, openWeek, openWeekList, pickWeek, top, type Step } from "./fleetWeekReconCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Week Reconciliation: each screen on the test copy next to its Stitch picture, phone and desktop.
 * Nothing is saved; steps and forms are opened only.
 * Run: pnpm check:weekrecon:side-by-side   then open playwright-report/weekrecon-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_week_reconciliation F8F8F8F8F", "stitch_roam_fleet_week_reconciliation")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_week_reconciliation", "stitch_roam_fleet_week_reconciliation")).split(";");
const OUT = resolve("playwright-report", "weekrecon-side-by-side");

/** Open a week on a step: the newest closed week has every step filled in; else the oldest open week. */
const step = (s: Step) => async (p: Page) => {
  const week = (await pickWeek(p, "closed")) ?? (await pickWeek(p, "open"));
  if (week) await openWeek(p, week, s);
};

/** Click the first visible button whose name matches, if there is one. */
const tap = async (p: Page, name: RegExp) => {
  const b = p.getByRole("button", { name }).filter({ visible: true });
  if (await b.count()) {
    await b.first().click();
    await p.waitForTimeout(1200);
  }
};

const part = (s: Step, name: RegExp) => async (p: Page) => {
  await step(s)(p);
  await tap(p, name);
};

const ph = (a: string) => `step_${a}`;

const SHOTS: Shot[] = [
  { key: "list", title: "Week list · Outstanding", stitch: { phone: "week_list_phone_loaded_outstanding_rideshare", desktop: "week_list_outstanding_rideshare_desktop" }, go: (p) => openWeekList(p) },
  {
    key: "reconciled", title: "Week list · Reconciled", stitch: { phone: "week_list_phone_loaded_reconciled", desktop: "week_list_reconciled_desktop" },
    go: async (p) => { await openWeekList(p); await p.getByTestId("recon-tab-completed").click(); await p.waitForTimeout(1500); },
  },
  { key: "paused", title: "Calculator paused (only when an admin paused it)", stitch: { phone: "week_run_phone_calculator_paused", desktop: "week_run_calculator_paused_desktop" }, go: step("sources") },
  { key: "pending", title: "Waiting for approval (only when a request waits)", stitch: { phone: "week_run_phone_pending_approval_banner", desktop: "week_run_pending_approval_banner_desktop" }, go: step("sources") },
  { key: "s1-uber", title: "Step 1 · Uber part", stitch: { phone: ph("1_upload_inputs_phone_uber_part_loaded"), desktop: "step_1_upload_inputs_uber_part_loaded_desktop" }, go: step("sources") },
  { key: "s1-indrive", title: "Step 1 · InDrive part", stitch: { phone: ph("1_upload_inputs_phone_indrive_part_loaded"), desktop: "step_1_upload_inputs_indrive_part_loaded_desktop" }, go: part("sources", /^InDrive/) },
  { key: "s1-tolls", title: "Step 1 · Tolls part", stitch: { phone: ph("1_upload_inputs_phone_tolls_part_loaded"), desktop: "step_1_upload_inputs_tolls_part_loaded_desktop" }, go: part("sources", /^Tolls/) },
  { key: "s1-fuel", title: "Step 1 · Fuel part", stitch: { phone: ph("1_upload_inputs_phone_fuel_part_loaded"), desktop: "step_1_upload_inputs_fuel_part_loaded_desktop" }, go: part("sources", /^Fuel/) },
  { key: "s1-check", title: "Step 1 · Check and continue", stitch: { phone: ph("1_upload_inputs_phone_check_and_continue_missing"), desktop: "step_1_upload_inputs_check_and_continue_missing_desktop" }, go: part("sources", /^Check/) },
  { key: "s2", title: "Step 2 · Assign service lines", stitch: { phone: ph("2_assign_service_lines_phone_loaded"), desktop: "step_2_assign_service_lines_loaded_desktop" }, go: step("attribution") },
  { key: "s3-1", title: "Step 3 · Tolls · Matches", stitch: { phone: ph("3_tolls_phone_part_1_matches_loaded"), desktop: "step_3_tolls_part_1_matches_loaded_desktop" }, go: step("tolls") },
  { key: "s3-2", title: "Step 3 · Tolls · Pick the right trip", stitch: { phone: ph("3_tolls_phone_part_2_pick_the_right_trip_loaded"), desktop: "step_3_tolls_part_2_pick_the_right_trip_loaded_desktop" }, go: part("tolls", /Pick the right trip/) },
  { key: "s3-3", title: "Step 3 · Tolls · Disputes with Uber", stitch: { phone: ph("3_tolls_phone_part_3_disputes_with_uber_open_disputes_loaded"), desktop: "step_3_tolls_part_3_disputes_with_uber_open_disputes_loaded_desktop" }, go: part("tolls", /Disputes/) },
  { key: "s3-4", title: "Step 3 · Tolls · No trip", stitch: { phone: ph("3_tolls_phone_part_4_tolls_with_no_trip_loaded"), desktop: "step_3_tolls_part_4_tolls_with_no_trip_loaded_desktop" }, go: part("tolls", /no trip/i) },
  { key: "s3-5", title: "Step 3 · Tolls · Other checks", stitch: { phone: ph("3_tolls_phone_part_5_other_checks_loaded"), desktop: "step_3_tolls_part_5_other_checks_loaded_desktop" }, go: part("tolls", /Other checks/) },
  { key: "s3-6", title: "Step 3 · Tolls · Seal", stitch: { phone: ph("3_tolls_phone_part_6_seal_tolls_not_ready"), desktop: "step_3_tolls_part_6_seal_tolls_not_ready_desktop" }, go: part("tolls", /^Seal/) },
  { key: "s4", title: "Step 4 · Tag account", stitch: { phone: ph("4_tag_account_phone_loaded_balance_worked_out"), desktop: "step_4_tag_account_loaded_balance_worked_out_desktop" }, go: step("tag_account") },
  { key: "s5-checks", title: "Step 5 · Fuel checks", stitch: { phone: ph("5_fuel_phone_fuel_checks_loaded"), desktop: "step_5_fuel_fuel_checks_loaded_desktop" }, go: step("fuel") },
  { key: "s5-policy", title: "Step 5 · Fuel policy", stitch: { phone: ph("5_fuel_phone_fuel_policy_loaded"), desktop: "step_5_fuel_fuel_policy_loaded_desktop" }, go: part("fuel", /policy/i) },
  { key: "s5-who-pays", title: "Step 5 · Distance and who pays", stitch: { phone: ph("5_fuel_phone_distance_and_who_pays_who_pays_tab"), desktop: "step_5_fuel_distance_and_who_pays_who_pays_tab_desktop" }, go: part("fuel", /who pays/i) },
  { key: "s5-disputes", title: "Step 5 · Disputes and adjustments", stitch: { phone: ph("5_fuel_phone_disputes_and_adjustments_loaded"), desktop: "step_5_fuel_disputes_and_adjustments_loaded_desktop" }, go: part("fuel", /Disputes/) },
  { key: "s5-finalize", title: "Step 5 · Finalize fuel", stitch: { phone: ph("5_fuel_phone_finalize_fuel_not_ready"), desktop: "step_5_fuel_finalize_fuel_not_ready_desktop" }, go: part("fuel", /Finali[sz]e/) },
  { key: "s6", title: "Step 6 · Trips and earnings", stitch: { phone: ph("6_trips_earnings_phone_loaded_all_cash_matches"), desktop: "step_6_trips_earnings_loaded_all_cash_matches_desktop" }, go: step("trips_earnings") },
  { key: "s7", title: "Step 7 · Settlement preview", stitch: { phone: ph("7_settlement_preview_phone_loaded"), desktop: "step_7_settlement_preview_loaded_desktop" }, go: step("settlement_preview") },
  { key: "s8-open", title: "Step 8 · Close week (open)", stitch: { phone: ph("8_close_week_phone_open_blocked"), desktop: "step_8_close_week_open_blocked_desktop" }, go: step("close") },
  {
    key: "s8-result", title: "Step 8 · Week result (closed week)", stitch: { phone: ph("8_close_week_phone_closed_week_result_rideshare"), desktop: "step_8_close_week_closed_week_result_rideshare_desktop" },
    go: async (p) => { const w = await pickWeek(p, "closed"); if (w) await openWeek(p, w, "close"); },
  },
  {
    key: "step-sheet", title: "Phone step picker", stitch: {},
    go: async (p) => { await step("sources")(p); if (isPhone(p)) { await p.getByTestId("recon-step-picker").click(); await p.waitForTimeout(700); } },
  },
  {
    key: "filters", title: "Phone filter sheet", stitch: {},
    go: async (p) => { await openWeekList(p); if (isPhone(p)) { await p.getByTestId("recon-filters").click(); await p.waitForTimeout(700); await top(p).waitFor().catch(() => {}); } },
  },
  {
    key: "s6-goto", title: "Step 6 from the step list", stitch: {},
    go: async (p) => { await step("sources")(p); await goToStep(p, "trips_earnings"); },
  },
];

registerSideBySide({ section: "Week Reconciliation", prefix: "W", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

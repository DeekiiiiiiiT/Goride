import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isPhone, openCardMenu, openFillMenu, openFuel, pickMenu, press } from "./fleetFuelCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Fuel: each screen on the test copy next to its Stitch picture, phone and desktop,
 * with the free look check under each. Nothing is saved.
 * Run: pnpm check:fuel:side-by-side   then open playwright-report/fuel-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_fuel_management", "stitch_roam_fleet_fuel_management")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_fuel_managementsfsfsd64545645", "stitch_roam_fleet_fuel_management")).split(";");
const OUT = resolve("playwright-report", "fuel-side-by-side");

const addFuel = async (p: Page, choice?: RegExp) => {
  await openFuel(p, "logs");
  await press(p, "Add fuel");
  if (choice) await pickMenu(p, choice);
};
const cardDetails = async (p: Page, history = false) => {
  await openFuel(p, "cards");
  if (isPhone(p)) { await openCardMenu(p); await pickMenu(p, /View transactions/i); } else await press(p, /View transactions/i);
  if (history) await press(p, /^Assignment history/, "tab");
};

const SHOTS: Shot[] = [
  { key: "queue", title: "Review Queue", stitch: { phone: "review_queue_phone_loaded", desktop: "review_queue_desktop_loaded" }, go: (p) => openFuel(p, "queue") },
  {
    key: "queue-fill", title: "Review Queue · check a fill", stitch: { phone: "review_queue_check_this_fill_needs_a_look_full_screen_step", desktop: "review_queue_check_a_fill_dialog_view_details" },
    go: async (p) => { await openFuel(p, "queue"); if (isPhone(p)) await press(p, /^Open/); },
  },
  { key: "cards", title: "Fuel Cards", stitch: { phone: "fuel_cards_phone_loaded", desktop: "fuel_cards_desktop_loaded" }, go: (p) => openFuel(p, "cards") },
  {
    key: "add-card", title: "Add card", stitch: { phone: "fuel_cards_add_new_fuel_card_full_screen_step", desktop: "add_new_fuel_card_dialog_loaded" },
    go: async (p) => { await openFuel(p, "cards"); await press(p, "Add Card"); },
  },
  {
    key: "edit-card", title: "Edit card", stitch: { phone: "fuel_cards_edit_fuel_card_full_screen_step", desktop: "edit_fuel_card_dialog_loaded" },
    go: async (p) => { await openFuel(p, "cards"); await openCardMenu(p); await pickMenu(p, /Edit details/i); },
  },
  {
    key: "card-tx", title: "Card details · Transactions", stitch: { phone: "fuel_card_details_transactions_tab_bottom_sheet_loaded", desktop: "fuel_card_details_transactions_tab_loaded" },
    go: (p) => cardDetails(p),
  },
  {
    key: "card-history", title: "Card details · Assignment history", stitch: { phone: "fuel_card_details_assignment_history_tab_bottom_sheet_loaded", desktop: "fuel_card_details_assignment_history_tab_loaded" },
    go: (p) => cardDetails(p, true),
  },
  { key: "logs", title: "Transaction Logs", stitch: { phone: "transaction_logs_transactions_tab_phone_loaded", desktop: "transaction_logs_transactions_tab_desktop_loaded" }, go: (p) => openFuel(p, "logs") },
  {
    key: "full-tanks", title: "Transaction Logs · Full Tanks", stitch: { phone: "transaction_logs_full_tanks_tab_phone_loaded", desktop: "transaction_logs_full_tanks_tab_desktop_loaded" },
    go: async (p) => { await openFuel(p, "logs"); await press(p, /^Full Tanks/, "tab"); },
  },
  {
    key: "awaiting", title: "Transaction Logs · Awaiting statement", stitch: { phone: "transaction_logs_awaiting_statement_tab_phone_loaded", desktop: "transaction_logs_awaiting_statement_tab_desktop_loaded" },
    go: async (p) => { await openFuel(p, "logs"); await press(p, /^Awaiting statement/, "tab"); },
  },
  { key: "add-fuel", title: "Add fuel · choice", stitch: { phone: "transaction_logs_add_fuel_choice_bottom_sheet", desktop: "transaction_logs_add_fuel_choice_dialog" }, go: (p) => addFuel(p) },
  {
    key: "known-fill", title: "Known fill", stitch: { phone: "transaction_logs_known_fill_full_screen_step_single_entry", desktop: "transaction_logs_known_fill_dialog_single_entry" },
    go: (p) => addFuel(p, /^Known fill/),
  },
  {
    key: "driver-claim", title: "Driver claim", stitch: { phone: "transaction_logs_driver_claim_full_screen_step_single", desktop: "transaction_logs_driver_claim_dialog_single" },
    go: (p) => addFuel(p, /^Driver claim/),
  },
  {
    key: "split", title: "Gas Card + Cash", stitch: { phone: "transaction_logs_gas_card_cash_split_fill_full_screen_step", desktop: "transaction_logs_gas_card_cash_split_fill_dialog" },
    go: (p) => addFuel(p, /^Gas Card \+ Cash/),
  },
  {
    key: "fill-details", title: "Fill details", stitch: { phone: "transaction_logs_fill_details_bottom_sheet_cash_fill", desktop: "transaction_logs_fill_details_drawer_cash_fill" },
    go: async (p) => { await openFuel(p, "logs"); await openFillMenu(p); await pickMenu(p, /^View details$/i); },
  },
  { key: "integrity", title: "Fuel Integrity · Fill flags", stitch: { phone: "fuel_integrity_fill_flags_tab_phone_loaded", desktop: "fuel_integrity_fill_flags_tab_desktop_loaded" }, go: (p) => openFuel(p, "integrity") },
  {
    key: "flag", title: "Flag detail", stitch: { phone: "fuel_integrity_flag_detail_bottom_sheet_open_flags", desktop: "fuel_integrity_flag_detail_drawer_open_flags" },
    go: async (p) => { await openFuel(p, "integrity"); await press(p, /J\$[\d,.]+ (.+ )?Open$/i); },
  },
  {
    key: "legend", title: "Flag legend", stitch: { phone: "fuel_integrity_flag_legend_bottom_sheet_integrity_exception", desktop: "fuel_integrity_flag_legend_detail_integrity_exception" },
    go: async (p) => { await openFuel(p, "integrity"); if (isPhone(p)) await press(p, /^Fuel Integrity/); await press(p, /^Integrity/); },
  },
  {
    key: "stop", title: "Fuel Integrity · Stop to stop", stitch: { phone: "fuel_integrity_stop_to_stop_tab_phone_loaded", desktop: "fuel_integrity_stop_to_stop_tab_desktop_loaded" },
    go: async (p) => { await openFuel(p, "integrity"); await press(p, "Stop to stop", "tab"); },
  },
  { key: "rules", title: "Configuration · Rules", stitch: { phone: "configuration_rules_tab_phone_loaded", desktop: "configuration_rules_tab_desktop_loaded" }, go: (p) => openFuel(p, "config") },
  {
    key: "new-policy", title: "New policy", stitch: { phone: "configuration_create_new_policy_full_screen_step", desktop: "configuration_create_new_policy_dialog" },
    go: async (p) => { await openFuel(p, "config"); await press(p, "New Policy"); },
  },
  {
    key: "schedule", title: "Configuration · Schedule", stitch: { phone: "configuration_schedule_tab_phone_loaded", desktop: "configuration_schedule_tab_desktop_loaded" },
    go: async (p) => { await openFuel(p, "config"); await press(p, "Schedule", "tab"); },
  },
  {
    key: "cfg-tolls", title: "Configuration · Tolls", stitch: { phone: "configuration_tolls_tab_phone_loaded", desktop: "configuration_tolls_tab_desktop_loaded" },
    go: async (p) => { await openFuel(p, "config"); await press(p, "Tolls", "tab"); },
  },
];

registerSideBySide({ section: "Fuel", prefix: "F", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

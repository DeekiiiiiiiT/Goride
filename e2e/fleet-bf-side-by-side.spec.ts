import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { openBf, settle, tab, type BfPage } from "./fleetBfCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Business Finance (Stitch file 13, phone only: desktop kept its layout, new colours only).
 * Each phone screen on the test copy next to its Stitch picture. Nothing is saved; pop-ups and steps are opened only.
 * Run: pnpm check:bf:side-by-side   then open playwright-report/bf-side-by-side/index.html
 * Stitch folder: STITCH_PHONE_DIR overrides the Downloads export below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_business_finance djnskjfs7dfsjkdf9sdf", "stitch_roam_fleet_business_finance")).split(";");
const OUT = resolve("playwright-report", "bf-side-by-side");

/** Tap a button by name (or a "testid:x" test id), if it is there. Screens that need data the test copy lacks stay on the page before. */
async function tap(p: Page, what: string | RegExp) {
  const b = typeof what === "string" ? p.getByTestId(what.slice(7)) : p.getByRole("button", { name: what });
  const v = b.filter({ visible: true });
  if (await v.count()) {
    await v.first().click();
    await p.waitForTimeout(1200);
  }
}

const go = (page: BfPage, tabName: string | null, ...taps: (string | RegExp)[]) => async (p: Page) => {
  await openBf(p, page);
  if (tabName) {
    await tab(p, tabName).click();
    await settle(p);
  }
  for (const t of taps) await tap(p, t);
};

const SHOTS: Shot[] = [
  { key: "overview_phone_loaded", title: "Overview", stitch: { phone: "overview_phone_loaded" }, go: go("overview", null) },
  { key: "overview_phone_filter_bottom_sheet_pick_dates", title: "Overview filter bottom sheet pick dates", stitch: { phone: "overview_phone_filter_bottom_sheet_pick_dates" }, go: go("overview", null, /Last week|This week|This month|Mon \d|dates/i) },
  { key: "mark_repaid_phone_bottom_sheet_loaded", title: "Mark repaid bottom sheet", stitch: { phone: "mark_repaid_phone_bottom_sheet_loaded" }, go: go("overview", null, /Mark (as )?repaid/i) },
  { key: "add_a_car_purchase_phone_bottom_sheet_loaded", title: "Add a car purchase bottom sheet", stitch: { phone: "add_a_car_purchase_phone_bottom_sheet_loaded" }, go: go("statements", "Set up", /Add a car purchase/i) },
  { key: "statements_profit_loss_phone_loaded", title: "Statements profit loss", stitch: { phone: "statements_profit_loss_phone_loaded" }, go: go("statements", null) },
  { key: "statements_balance_sheet_phone_loaded", title: "Statements balance sheet", stitch: { phone: "statements_balance_sheet_phone_loaded" }, go: go("statements", "Balance Sheet") },
  { key: "statements_cash_flow_phone_loaded", title: "Statements cash flow", stitch: { phone: "statements_cash_flow_phone_loaded" }, go: go("statements", "Cash Flow") },
  { key: "statements_projections_phone_loaded", title: "Statements projections", stitch: { phone: "statements_projections_phone_loaded" }, go: go("statements", "Projections") },
  { key: "statements_notes_phone_loaded", title: "Statements notes", stitch: { phone: "statements_notes_phone_loaded" }, go: go("statements", "Notes") },
  { key: "statements_set_up_phone_loaded", title: "Statements set up", stitch: { phone: "statements_set_up_phone_loaded" }, go: go("statements", "Set up") },
  { key: "statements_phone_full_screen_step_pick_your_own_dates", title: "Statements full screen step pick your own dates", stitch: { phone: "statements_phone_full_screen_step_pick_your_own_dates" }, go: go("statements", null, "testid:statements-period", /Pick (your own )?dates|Custom/i) },
  { key: "export_statements_phone_full_screen_step_loaded", title: "Export statements full screen step", stitch: { phone: "export_statements_phone_full_screen_step_loaded" }, go: go("statements", null, "testid:statements-export") },
  { key: "balance_sheet_phone_full_screen_step_not_yet_explained", title: "Balance sheet full screen step not yet explained", stitch: { phone: "balance_sheet_phone_full_screen_step_not_yet_explained" }, go: go("statements", "Balance Sheet", /not yet explained|Off by|See why/i) },
  { key: "cash_flow_phone_full_screen_step_what_is_left_to_do", title: "Cash flow full screen step what is left to do", stitch: { phone: "cash_flow_phone_full_screen_step_what_is_left_to_do" }, go: go("statements", "Cash Flow", /left to do|See what/i) },
  { key: "depreciation_phone_full_screen_step_loaded", title: "Depreciation full screen step", stitch: { phone: "depreciation_phone_full_screen_step_loaded" }, go: go("statements", "Set up", /Depreciation/i) },
  { key: "opening_balances_phone_full_screen_step_loaded", title: "Opening balances full screen step", stitch: { phone: "opening_balances_phone_full_screen_step_loaded" }, go: go("statements", "Set up", /Opening balances/i) },
  { key: "add_a_loan_phone_full_screen_step_loaded", title: "Add a loan full screen step", stitch: { phone: "add_a_loan_phone_full_screen_step_loaded" }, go: go("statements", "Set up", /Add a loan/i) },
  { key: "car_price_phone_full_screen_step_loaded", title: "Car price full screen step", stitch: { phone: "car_price_phone_full_screen_step_loaded" }, go: go("statements", "Set up", /Car price|Set car price/i) },
  { key: "drivers_insurance_share_phone_full_screen_step_loaded", title: "Drivers insurance share full screen step", stitch: { phone: "drivers_insurance_share_phone_full_screen_step_loaded" }, go: go("statements", "Set up", /insurance share/i) },
  { key: "money_between_you_and_the_business_phone_full_screen_step_loaded", title: "Money between you and the business full screen step", stitch: { phone: "money_between_you_and_the_business_phone_full_screen_step_loaded" }, go: go("statements", "Set up", /Money between you/i) },
  { key: "expense_hub_expenses_phone_loaded", title: "Expense hub expenses", stitch: { phone: "expense_hub_expenses_phone_loaded" }, go: go("expenses", null) },
  { key: "expense_hub_expenses_phone_per_car_view", title: "Expense hub expenses per car view", stitch: { phone: "expense_hub_expenses_phone_per_car_view" }, go: go("expenses", null, /Per car/i) },
  { key: "expense_hub_expenses_phone_bottom_sheet_spending_summary", title: "Expense hub expenses bottom sheet spending summary", stitch: { phone: "expense_hub_expenses_phone_bottom_sheet_spending_summary" }, go: go("expenses", null, /Spending summary|See spending/i) },
  { key: "new_expense_phone_full_screen_step_step_1_of_2_details", title: "New expense full screen step step 1 of 2 details", stitch: { phone: "new_expense_phone_full_screen_step_step_1_of_2_details" }, go: go("expenses", null, /New expense/i) },
  { key: "new_expense_phone_full_screen_step_step_2_of_2_cars", title: "New expense full screen step step 2 of 2 cars", stitch: { phone: "new_expense_phone_full_screen_step_step_2_of_2_cars" }, go: go("expenses", null, /New expense/i) },
  { key: "expense_detail_phone_full_screen_step_approved_partly_paid", title: "Expense detail full screen step approved partly paid", stitch: { phone: "expense_detail_phone_full_screen_step_approved_partly_paid" }, go: go("expenses", null, /^Open /) },
  { key: "expense_detail_phone_full_screen_step_waiting_approval", title: "Expense detail full screen step waiting approval", stitch: { phone: "expense_detail_phone_full_screen_step_waiting_approval" }, go: go("expenses", "Approvals", /^Open /) },
  { key: "expense_hub_approvals_phone_loaded", title: "Expense hub approvals", stitch: { phone: "expense_hub_approvals_phone_loaded" }, go: go("expenses", "Approvals") },
  { key: "reject_expense_phone_bottom_sheet_loaded", title: "Reject expense bottom sheet", stitch: { phone: "reject_expense_phone_bottom_sheet_loaded" }, go: go("expenses", "Approvals", /^Reject/i) },
  { key: "record_a_payment_phone_bottom_sheet_loaded", title: "Record a payment bottom sheet", stitch: { phone: "record_a_payment_phone_bottom_sheet_loaded" }, go: go("expenses", null, /^Open /, /Record a payment/i) },
  { key: "expense_hub_renewals_phone_loaded", title: "Expense hub renewals", stitch: { phone: "expense_hub_renewals_phone_loaded" }, go: go("expenses", "Renewals") },
  { key: "expense_hub_renewals_phone_loaded_with_history", title: "Expense hub renewals with history", stitch: { phone: "expense_hub_renewals_phone_loaded_with_history" }, go: go("expenses", "Renewals", /History|Show history/i) },
  { key: "add_a_renewal_phone_full_screen_step_loaded", title: "Add a renewal full screen step", stitch: { phone: "add_a_renewal_phone_full_screen_step_loaded" }, go: go("expenses", "Renewals", /Add a renewal/i) },
  { key: "renewal_detail_phone_full_screen_step_loaded", title: "Renewal detail full screen step", stitch: { phone: "renewal_detail_phone_full_screen_step_loaded" }, go: go("expenses", "Renewals", /^Open /) },
  { key: "edit_a_renewal_phone_full_screen_step_loaded", title: "Edit a renewal full screen step", stitch: { phone: "edit_a_renewal_phone_full_screen_step_loaded" }, go: go("expenses", "Renewals", /^Open /, /^Edit/i) },
  { key: "renew_a_renewal_phone_full_screen_step_loaded", title: "Renew a renewal full screen step", stitch: { phone: "renew_a_renewal_phone_full_screen_step_loaded" }, go: go("expenses", "Renewals", /^Open /, /^Renew/i) },
  { key: "bank_cards_transactions_phone_loaded", title: "Bank cards transactions", stitch: { phone: "bank_cards_transactions_phone_loaded" }, go: go("bank", null) },
  { key: "bank_cards_transactions_phone_filter_bottom_sheet_filters", title: "Bank cards transactions filter bottom sheet filters", stitch: { phone: "bank_cards_transactions_phone_filter_bottom_sheet_filters" }, go: go("bank", null, /^Filters?/i) },
  { key: "bank_cards_transactions_phone_lines_picked", title: "Bank cards transactions lines picked", stitch: { phone: "bank_cards_transactions_phone_lines_picked" }, go: go("bank", null, /^Select/i) },
  { key: "bank_cards_deposits_phone_loaded", title: "Bank cards deposits", stitch: { phone: "bank_cards_deposits_phone_loaded" }, go: go("bank", "Deposits") },
  { key: "bank_cards_statements_phone_loaded", title: "Bank cards statements", stitch: { phone: "bank_cards_statements_phone_loaded" }, go: go("bank", "Statements") },
  { key: "bank_cards_accounts_phone_loaded", title: "Bank cards accounts", stitch: { phone: "bank_cards_accounts_phone_loaded" }, go: go("bank", "Accounts") },
  { key: "add_an_account_phone_full_screen_step_loaded", title: "Add an account full screen step", stitch: { phone: "add_an_account_phone_full_screen_step_loaded" }, go: go("bank", "Accounts", /Add (an )?account/i) },
  { key: "edit_an_account_phone_full_screen_step_credit_card", title: "Edit an account full screen step credit card", stitch: { phone: "edit_an_account_phone_full_screen_step_credit_card" }, go: go("bank", "Accounts", /^Edit/i) },
  { key: "upload_a_statement_phone_full_screen_step_step_1_of_3_pick_file", title: "Upload a statement full screen step step 1 of 3 pick file", stitch: { phone: "upload_a_statement_phone_full_screen_step_step_1_of_3_pick_file" }, go: go("bank", null, /^Upload/i) },
  { key: "upload_a_statement_phone_full_screen_step_step_2_of_3_columns", title: "Upload a statement full screen step step 2 of 3 columns", stitch: { phone: "upload_a_statement_phone_full_screen_step_step_2_of_3_columns" }, go: go("bank", null, /^Upload/i) },
  { key: "upload_a_statement_phone_full_screen_step_step_3_of_3_check_and_save", title: "Upload a statement full screen step step 3 of 3 check and save", stitch: { phone: "upload_a_statement_phone_full_screen_step_step_3_of_3_check_and_save" }, go: go("bank", null, /^Upload/i) },
  { key: "upload_a_statement_phone_full_screen_step_confirm_deposits", title: "Upload a statement full screen step confirm deposits", stitch: { phone: "upload_a_statement_phone_full_screen_step_confirm_deposits" }, go: go("bank", null, /^Upload/i) },
  { key: "statement_file_phone_full_screen_step_csv_table_viewer", title: "Statement file full screen step csv table viewer", stitch: { phone: "statement_file_phone_full_screen_step_csv_table_viewer" }, go: go("bank", "Statements", /^(View|Open) /i) },
  { key: "statement_file_phone_full_screen_step_pdf_viewer", title: "Statement file full screen step pdf viewer", stitch: { phone: "statement_file_phone_full_screen_step_pdf_viewer" }, go: go("bank", "Statements", /^(View|Open) /i) },
  { key: "payment_panel_phone_full_screen_step_money_in", title: "Payment panel full screen step money in", stitch: { phone: "payment_panel_phone_full_screen_step_money_in" }, go: go("bank", null, /^Open /) },
  { key: "payment_panel_phone_full_screen_step_gas_card_top_up", title: "Payment panel full screen step gas card top up", stitch: { phone: "payment_panel_phone_full_screen_step_gas_card_top_up" }, go: go("bank", null, /^Open /) },
  { key: "payment_panel_phone_full_screen_step_recorded_and_settled", title: "Payment panel full screen step recorded and settled", stitch: { phone: "payment_panel_phone_full_screen_step_recorded_and_settled" }, go: go("bank", null, /^Open /) },
  { key: "payment_panel_phone_full_screen_step_suggested_link", title: "Payment panel full screen step suggested link", stitch: { phone: "payment_panel_phone_full_screen_step_suggested_link" }, go: go("bank", null, /^Open /) },
  { key: "payment_panel_phone_full_screen_step_suggested_record", title: "Payment panel full screen step suggested record", stitch: { phone: "payment_panel_phone_full_screen_step_suggested_record" }, go: go("bank", null, /^Open /) },
  { key: "payment_panel_phone_full_screen_step_to_review_expense_form", title: "Payment panel full screen step to review expense form", stitch: { phone: "payment_panel_phone_full_screen_step_to_review_expense_form" }, go: go("bank", null, /^Open /) },
  { key: "line_panel_phone_full_screen_step_amounts_differ_form", title: "Line panel full screen step amounts differ form", stitch: { phone: "line_panel_phone_full_screen_step_amounts_differ_form" }, go: go("bank", "Deposits", /^Open /) },
  { key: "accept_all_suggested_phone_full_screen_step_loaded", title: "Accept all suggested full screen step", stitch: { phone: "accept_all_suggested_phone_full_screen_step_loaded" }, go: go("bank", null, /Accept all/i) },
  { key: "bulk_not_business_phone_bottom_sheet_loaded", title: "Bulk not business bottom sheet", stitch: { phone: "bulk_not_business_phone_bottom_sheet_loaded" }, go: go("bank", null, /^Select/i) },
  { key: "not_a_business_payment_phone_bottom_sheet_loaded", title: "Not a business payment bottom sheet", stitch: { phone: "not_a_business_payment_phone_bottom_sheet_loaded" }, go: go("bank", null, /^Open /, /Not a business/i) },
  { key: "transfer_between_accounts_phone_bottom_sheet_loaded", title: "Transfer between accounts bottom sheet", stitch: { phone: "transfer_between_accounts_phone_bottom_sheet_loaded" }, go: go("bank", null, /^Open /, /Transfer/i) },
  { key: "how_much_came_in_phone_bottom_sheet_loaded", title: "How much came in bottom sheet", stitch: { phone: "how_much_came_in_phone_bottom_sheet_loaded" }, go: go("bank", "Deposits", /How much came in/i) },
  { key: "a_driver_paid_me_phone_full_screen_step_loaded", title: "A driver paid me full screen step", stitch: { phone: "a_driver_paid_me_phone_full_screen_step_loaded" }, go: go("bank", null, /driver paid/i) },
  { key: "indrive_wallet_phone_loaded_this_week", title: "Indrive wallet this week", stitch: { phone: "indrive_wallet_phone_loaded_this_week" }, go: go("indrive", null) },
  { key: "bottom_sheet_indrive_period_picker_week_phone", title: "Bottom sheet indrive period picker week", stitch: { phone: "bottom_sheet_indrive_period_picker_week_phone" }, go: go("indrive", null, "testid:indrive-wallet-week-picker") },
  { key: "bottom_sheet_indrive_quick_top_up_phone", title: "Bottom sheet indrive quick top up", stitch: { phone: "bottom_sheet_indrive_quick_top_up_phone" }, go: go("indrive", null, "testid:indrive-wallet-quick-open") },
  { key: "bottom_sheet_top_up_driver_phone", title: "Bottom sheet top up driver", stitch: { phone: "bottom_sheet_top_up_driver_phone" }, go: go("indrive", null, /^More actions for /, /Top up/i) },
  { key: "bottom_sheet_add_bonus_for_driver_phone", title: "Bottom sheet add bonus for driver", stitch: { phone: "bottom_sheet_add_bonus_for_driver_phone" }, go: go("indrive", null, /^More actions for /, /bonus/i) },
  { key: "full_height_bottom_sheet_indrive_driver_panel_phone", title: "Full height bottom sheet indrive driver panel", stitch: { phone: "full_height_bottom_sheet_indrive_driver_panel_phone" }, go: go("indrive", null, /^Open /) },
  { key: "full_height_bottom_sheet_balance_check_phone", title: "Full height bottom sheet balance check", stitch: { phone: "full_height_bottom_sheet_balance_check_phone" }, go: go("indrive", null, /^More actions$/, /Check (the )?balance/i) },
  { key: "full_height_bottom_sheet_view_transactions_phone", title: "Full height bottom sheet view transactions", stitch: { phone: "full_height_bottom_sheet_view_transactions_phone" }, go: go("indrive", null, /^More actions$/, /View transactions/i) },
  { key: "ledgers_trips_phone_loaded", title: "Ledgers trips", stitch: { phone: "ledgers_trips_phone_loaded" }, go: go("ledgers", null) },
  { key: "ledgers_fuel_fill_ups_phone_loaded", title: "Ledgers fuel fill ups", stitch: { phone: "ledgers_fuel_fill_ups_phone_loaded" }, go: go("ledgers", "Fuel") },
  { key: "ledgers_fuel_fuel_expenses_phone_loaded", title: "Ledgers fuel fuel expenses", stitch: { phone: "ledgers_fuel_fuel_expenses_phone_loaded" }, go: go("ledgers", "Fuel", /^Fuel expenses/) },
  { key: "ledgers_statement_summary_all_platforms_phone_loaded", title: "Ledgers statement summary all platforms", stitch: { phone: "ledgers_statement_summary_all_platforms_phone_loaded" }, go: go("ledgers", "Statement summary") },
  { key: "ledgers_statement_summary_one_driver_phone_loaded", title: "Ledgers statement summary one driver", stitch: { phone: "ledgers_statement_summary_one_driver_phone_loaded" }, go: go("ledgers", "Statement summary", /^One driver/) },
  { key: "bottom_sheet_trips_columns_phone", title: "Bottom sheet trips columns", stitch: { phone: "bottom_sheet_trips_columns_phone" }, go: go("ledgers", null, "testid:ledger-more", /Columns/i) },
  { key: "bottom_sheet_fuel_columns_phone", title: "Bottom sheet fuel columns", stitch: { phone: "bottom_sheet_fuel_columns_phone" }, go: go("ledgers", "Fuel", "testid:ledger-more", /Columns/i) },
  { key: "bottom_sheet_ledgers_week_picker_phone", title: "Bottom sheet ledgers week picker", stitch: { phone: "bottom_sheet_ledgers_week_picker_phone" }, go: go("ledgers", null, "testid:ledger-phone-period") },
  { key: "bottom_sheet_odometer_photo_phone", title: "Bottom sheet odometer photo", stitch: { phone: "bottom_sheet_odometer_photo_phone" }, go: go("ledgers", "Fuel", /^View /, /photo/i) },
  { key: "full_height_bottom_sheet_trip_detail_typed_in_phone", title: "Full height bottom sheet trip detail typed in", stitch: { phone: "full_height_bottom_sheet_trip_detail_typed_in_phone" }, go: go("ledgers", null, /^View /) },
  { key: "full_height_bottom_sheet_trip_detail_uber_phone", title: "Full height bottom sheet trip detail uber", stitch: { phone: "full_height_bottom_sheet_trip_detail_uber_phone" }, go: go("ledgers", null, /^View /) },
  { key: "full_height_bottom_sheet_trip_route_phone", title: "Full height bottom sheet trip route", stitch: { phone: "full_height_bottom_sheet_trip_route_phone" }, go: go("ledgers", null, /^View /, /route|map/i) },
  { key: "full_height_bottom_sheet_fill_up_detail_phone", title: "Full height bottom sheet fill up detail", stitch: { phone: "full_height_bottom_sheet_fill_up_detail_phone" }, go: go("ledgers", "Fuel", /^View /) },
  { key: "full_height_bottom_sheet_fuel_expense_detail_approved_phone", title: "Full height bottom sheet fuel expense detail approved", stitch: { phone: "full_height_bottom_sheet_fuel_expense_detail_approved_phone" }, go: go("ledgers", "Fuel", /^Fuel expenses/, /^View /) },
  { key: "full_screen_step_edit_fuel_expense_phone", title: "Full screen step edit fuel expense", stitch: { phone: "full_screen_step_edit_fuel_expense_phone" }, go: go("ledgers", "Fuel", /^Fuel expenses/, /^View /, /^Edit/i) },
  { key: "full_screen_step_edit_trip_phone", title: "Full screen step edit trip", stitch: { phone: "full_screen_step_edit_trip_phone" }, go: go("ledgers", null, /^View /, /^Edit/i) },
  { key: "full_screen_step_log_manual_trip_phone", title: "Full screen step log manual trip", stitch: { phone: "full_screen_step_log_manual_trip_phone" }, go: go("ledgers", null, /Log (a )?manual trip|Add trip/i) },
  { key: "full_screen_step_log_trips_step_1_pick_the_app_phone", title: "Full screen step log trips step 1 pick the app", stitch: { phone: "full_screen_step_log_trips_step_1_pick_the_app_phone" }, go: go("ledgers", null, /Log trips/i) },
  { key: "full_screen_step_log_trips_step_2_indrive_phone", title: "Full screen step log trips step 2 indrive", stitch: { phone: "full_screen_step_log_trips_step_2_indrive_phone" }, go: go("ledgers", null, /Log trips/i, /^InDrive/) },
  { key: "full_screen_step_log_trips_step_2_roam_phone", title: "Full screen step log trips step 2 roam", stitch: { phone: "full_screen_step_log_trips_step_2_roam_phone" }, go: go("ledgers", null, /Log trips/i, /^Roam/) },
];

registerSideBySide({ section: "Business Finance", prefix: "B", SHOTS, PHONE_DIRS, WEB_DIRS: [], OUT });

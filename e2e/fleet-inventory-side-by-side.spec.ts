import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isPhone, openFromMenu, openInventory, openMoreMenu, pickMenu, press } from "./fleetInventoryCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Inventory: each screen on the test copy next to its Stitch picture, phone and desktop,
 * with the free look check under each. Nothing is saved.
 * Run: pnpm check:inventory:side-by-side   then open playwright-report/inventory-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_phone_inventory inv PHONE", "stitch_roam_fleet_phone_inventory")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_inventory_management INV PART 2 WEB", "stitch_roam_fleet_inventory_management")).split(";");
const OUT = resolve("playwright-report", "inventory-side-by-side");
const W = (s: string) => `inventory_asset_management_${s}_desktop`;

const stockMore = async (p: Page, action?: string) => {
  await openInventory(p, "stock");
  await p.getByRole("button", { name: /^More for / }).first().click();
  await p.waitForTimeout(700);
  if (action) await pickMenu(p, action);
};
const assetMore = async (p: Page, action?: string) => {
  await openInventory(p, "assets");
  await p.getByRole("button", { name: /^More for / }).first().click();
  await p.waitForTimeout(700);
  if (action) await pickMenu(p, action);
};
const setup = async (p: Page, button?: RegExp) => {
  await openFromMenu(p, "Setup guide");
  if (button) { await press(p, button); await p.waitForTimeout(1500); }
};

const SHOTS: Shot[] = [
  { key: "overview", title: "Overview", stitch: { phone: "overview_phone_loaded", desktop: W("overview") }, go: (p) => openInventory(p) },
  { key: "menu", title: "Overview · ⋯ menu", stitch: { desktop: W("overview_menu_open") }, go: async (p) => { await openInventory(p); await openMoreMenu(p); } },
  { key: "stock", title: "Stock", stitch: { phone: "stock_phone_loaded", desktop: W("stock") }, go: (p) => openInventory(p, "stock") },
  { key: "stock-sheet", title: "Stock · item ⋯ (phone)", stitch: { phone: "stock_phone_card_sheet" }, go: async (p) => { if (isPhone(p)) await stockMore(p); else await openInventory(p, "stock"); } },
  {
    key: "item", title: "Item detail", stitch: { phone: "item_drawer_phone_loaded", desktop: W("item_drawer") },
    go: async (p) => { await openInventory(p, "stock"); if (isPhone(p)) await p.getByRole("button", { name: "Open item" }).first().click(); else await p.locator("table tbody tr td button").first().click(); await p.waitForTimeout(1200); },
  },
  {
    key: "new-item", title: "New item", stitch: { phone: "item_editor_phone_new_item_loaded", desktop: W("new_item") },
    go: async (p) => { await openInventory(p, "stock"); if (isPhone(p)) { await openMoreMenu(p); await pickMenu(p, "Add item"); } else await p.getByTestId("stock-add-item").click(); await p.waitForTimeout(1000); },
  },
  { key: "receive", title: "Receive stock", stitch: { phone: "receive_stock_phone_loaded", desktop: W("receive_stock") }, go: async (p) => { await openInventory(p); await press(p, /^Receive$/); } },
  {
    key: "issue", title: "Issue to cars", stitch: { phone: "issue_to_cars_phone_loaded", desktop: W("issue_to_cars") },
    go: async (p) => { await openInventory(p); if (isPhone(p)) { await openMoreMenu(p); await pickMenu(p, /^Issue$/); } else await press(p, /^Issue$/); },
  },
  {
    key: "move", title: "Move stock", stitch: { phone: "move_stock_phone_loaded", desktop: W("move_stock") },
    go: async (p) => { if (isPhone(p)) return stockMore(p, "Move stock"); await openInventory(p, "stock"); await p.locator("table tbody tr td button").first().click(); await p.waitForTimeout(1200); await press(p, /^Move$/); },
  },
  { key: "kits", title: "Vehicle kits", stitch: { phone: "vehicle_kits_phone_cars_loaded", desktop: W("vehicle_kits") }, go: (p) => openInventory(p, "vehicle-kits") },
  { key: "assets", title: "Assets", stitch: { phone: "assets_phone_loaded", desktop: W("assets") }, go: (p) => openInventory(p, "assets") },
  { key: "asset-sheet", title: "Assets · ⋯", stitch: { phone: "assets_phone_card_sheet" }, go: (p) => assetMore(p) },
  { key: "asset-page", title: "Asset page", stitch: { phone: "asset_page_phone_loaded", desktop: W("asset_page") }, go: async (p) => { if (isPhone(p)) { await openInventory(p, "assets"); await p.getByRole("button", { name: "Open asset" }).first().click(); } else await assetMore(p, "Open"); await p.waitForTimeout(1200); } },
  { key: "asset-move", title: "Asset · move", stitch: { phone: "asset_move_phone_loaded", desktop: W("asset_move") }, go: (p) => assetMore(p, "Move") },
  { key: "asset-repair", title: "Asset · repair", stitch: { phone: "asset_repair_phone_loaded", desktop: W("asset_repair") }, go: (p) => assetMore(p, "Send to repair") },
  { key: "asset-condition", title: "Asset · condition", stitch: { phone: "asset_condition_phone_loaded", desktop: W("asset_condition") }, go: (p) => assetMore(p, "Mark faulty") },
  {
    key: "register", title: "Register asset", stitch: { phone: "register_asset_phone_loaded", desktop: W("register_asset") },
    go: async (p) => { await openInventory(p, "assets"); await press(p, /Register asset/); },
  },
  { key: "history", title: "History", stitch: { phone: "movements_phone_loaded" }, go: (p) => openInventory(p, "movements") },
  {
    key: "reverse", title: "Reverse movement", stitch: { phone: "reverse_movement_phone_loaded", desktop: W("reverse_movement") },
    go: async (p) => { await openInventory(p, "movements"); if (isPhone(p)) { await press(p, /^More for /); await pickMenu(p, "Reverse"); } else await press(p, /^Reverse$/); },
  },
  { key: "alerts", title: "Alerts", stitch: { phone: "alerts_phone_loaded", desktop: W("alerts") }, go: (p) => openInventory(p, "alerts") },
  {
    key: "driver-report", title: "Driver report", stitch: { phone: "driver_report_update_phone_loaded", desktop: W("driver_report_update") },
    go: async (p) => {
      await openInventory(p, "alerts");
      const card = p.getByTestId("alert-card").filter({ hasText: /driver reports/i }).first();
      if (isPhone(p)) await card.getByRole("button", { name: "Open record" }).click();
      else { await card.click(); await p.waitForTimeout(600); await press(p, "Open record"); }
      await p.waitForTimeout(1200);
    },
  },
  { key: "settings", title: "Inventory settings", stitch: { phone: "inventory_settings_phone_loaded", desktop: W("inventory_settings") }, go: (p) => openFromMenu(p, "Settings") },
  {
    key: "alert-rules", title: "Alerts & escalation", stitch: { phone: "alerts_escalation_phone_loaded", desktop: W("alerts_escalation") },
    go: async (p) => { await openFromMenu(p, "Settings"); await press(p, /Alerts & escalation/); },
  },
  { key: "locations", title: "Locations", stitch: { phone: "locations_phone_loaded", desktop: W("locations") }, go: (p) => openFromMenu(p, "Locations") },
  {
    key: "new-location", title: "New location", stitch: { phone: "new_location_phone_loaded", desktop: W("new_location") },
    go: async (p) => { await openFromMenu(p, "Locations"); await press(p, /New location/); },
  },
  { key: "setup", title: "Set up inventory", stitch: { phone: "first_time_setup_phone_step_1_of_3", desktop: W("first_time_setup") }, go: (p) => setup(p) },
  { key: "import", title: "Import items", stitch: { phone: "import_items_phone_step_1_choose_file", desktop: W("import_items_step_1") }, go: (p) => setup(p, /Import CSV/) },
  {
    key: "opening", title: "Opening balances", stitch: { phone: "opening_balances_phone_edit_lines", desktop: W("opening_balances_edit_lines") },
    go: (p) => setup(p, /Enter opening balances/),
  },
];

registerSideBySide({ section: "Inventory", prefix: "I", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

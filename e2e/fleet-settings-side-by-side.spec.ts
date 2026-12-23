import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isPhone, openAccountMenu, openSettings, pickAccount, press } from "./fleetSettingsCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";

/**
 * Side-by-side page for Settings: each screen on the test copy next to its Stitch picture, phone and desktop.
 * Run: pnpm check:settings:side-by-side   then open playwright-report/settings-side-by-side/index.html
 * Stitch folders: STITCH_PHONE_DIR / STITCH_WEB_DIRS override the Downloads exports below.
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_phone_settings 5616165189", "stitch_roam_fleet_phone_settings")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_settings 5 651  8 48", "stitch_roam_fleet_settings")).split(";");
const OUT = resolve("playwright-report", "settings-side-by-side");

const deleteAccount = async (p: Page) => { await openSettings(p); await openAccountMenu(p); await pickAccount(p, "Delete my account"); };

const SHOTS: Shot[] = [
  { key: "home", title: "Settings home (phone)", stitch: { phone: "settings_phone_home_loaded" }, go: (p) => openSettings(p) },
  { key: "general", title: "General", stitch: { phone: "settings_general_phone_loaded", desktop: "settings_general_desktop_loaded" }, go: (p) => openSettings(p, "general") },
  {
    key: "preferences", title: "Preferences (phone step)", stitch: { phone: "preferences_phone_full_screen_step" },
    go: async (p) => { await openSettings(p, "general"); if (isPhone(p)) await press(p, /^Preferences/); },
  },
  { key: "integrations", title: "Integrations", stitch: { phone: "settings_integrations_phone_loaded_connected", desktop: "settings_integrations_desktop_loaded_connected" }, go: (p) => openSettings(p, "integrations") },
  {
    key: "uber", title: "Uber Fleet setup", stitch: { phone: "uber_fleet_setup_phone_full_screen_step", desktop: "settings_uber_fleet_setup_desktop_pop_up" },
    go: async (p) => { await openSettings(p, "integrations"); await press(p, "Setup guide"); },
  },
  { key: "help", title: "Help & Training", stitch: { phone: "settings_help_training_phone_loaded", desktop: "settings_help_training_desktop_loaded" }, go: (p) => openSettings(p, "help") },
  {
    key: "delete-blocked", title: "Delete my account · owner with a company", stitch: { phone: "delete_my_account_phone_blocked_owner_with_a_company", desktop: "settings_delete_my_account_desktop_blocked" },
    go: deleteAccount,
  },
];

registerSideBySide({ section: "Settings", prefix: "S", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

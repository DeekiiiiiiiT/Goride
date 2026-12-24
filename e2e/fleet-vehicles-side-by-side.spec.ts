import type { Page } from "@playwright/test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { carAction, isPhone, openCarMenu, openCarPage, openCarTab, openVehicles } from "./fleetVehiclesCheckHelpers";
import { registerSideBySide, type Shot } from "./fleetSideBySidePage";
import { searchBox } from "./fleetPhoneFrame";

/**
 * Side-by-side page for Vehicles: every screen the test copy can show, next to its Stitch picture, at phone and
 * desktop size, with the free look check under each. Nothing is saved.
 * Run: pnpm check:vehicles:side-by-side   then open playwright-report/vehicles-side-by-side/index.html
 *
 * Stitch pictures: exported folders (each screen = a folder with screen.png). Change with
 * STITCH_PHONE_DIR / STITCH_WEB_DIRS (several folders separated by ";").
 * The phone Vehicles export is not in Downloads yet: download it from Stitch into the folder below
 * (or point STITCH_PHONE_DIR at it). Until then the phone pairs show "No Stitch picture".
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_vehicles_phone", "stitch_roam_fleet_vehicles_phone")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  join(DL, "stitch_roam_fleet_vehicles_redesign", "stitch_roam_fleet_vehicles_redesign")).split(";");
const OUT = resolve("playwright-report", "vehicles-side-by-side");

async function car(page: Page, tab: string) {
  await openCarPage(page);
  await openCarTab(page, tab);
}
async function logService(page: Page, step2 = false) {
  await openVehicles(page);
  await carAction(page, "Log service");
  if (!step2) return;
  const d = page.locator('[role="dialog"]:visible').last();
  await d.getByText("Type it in").click().catch(() => {});
  const box = d.getByPlaceholder(/195,192/);
  if (await box.isVisible().catch(() => false)) await box.fill("250000");
  await d.getByRole("button", { name: "Continue" }).click();
  await page.waitForTimeout(1200);
}

const SHOTS: Shot[] = [
  { key: "list", title: "Vehicles list", stitch: { desktop: "fleet_vehicles_list_desktop_loaded_rideshare" }, go: openVehicles },
  {
    key: "table", title: "Vehicles · table", stitch: {},
    go: async (p) => { await openVehicles(p); if (!isPhone(p)) { await p.getByRole("group", { name: "View" }).getByRole("button", { name: /Table/ }).click(); await p.waitForTimeout(800); } },
  },
  {
    key: "filters", title: "Vehicles · filters", stitch: {},
    go: async (p) => { await openVehicles(p); if (isPhone(p)) { await p.getByRole("button", { name: /^Filters/ }).first().click(); await p.waitForTimeout(900); } },
  },
  {
    key: "no-match", title: "Vehicles · no match", stitch: {},
    go: async (p) => { await openVehicles(p); await (await searchBox(p, "Search vehicles")).fill("zzzz-no-such-car"); await p.waitForTimeout(800); },
  },
  { key: "car-menu", title: "Car ⋯ actions", stitch: {}, go: async (p) => { await openVehicles(p); await openCarMenu(p); } },
  { key: "assign", title: "Assign driver", stitch: { desktop: "assign_driver_desktop_loaded" }, go: async (p) => { await openVehicles(p); await carAction(p, /Assign (driver|courier)/); } },
  { key: "log-fuel", title: "Log fuel", stitch: { desktop: "log_fuel_desktop_loaded" }, go: async (p) => { await openVehicles(p); await carAction(p, "Log fuel"); } },
  { key: "log-step1", title: "Log service · step 1", stitch: { desktop: "log_service_desktop_step_1_date_mileage" }, go: (p) => logService(p) },
  { key: "log-step2", title: "Log service · step 2", stitch: { desktop: "log_service_desktop_step_2_work_done" }, go: (p) => logService(p, true) },
  { key: "delete", title: "Delete vehicle", stitch: {}, go: async (p) => { await openVehicles(p); await carAction(p, "Delete vehicle"); } },
  {
    key: "add", title: "Add a vehicle · step 1", stitch: {},
    go: async (p) => { await openVehicles(p); await p.getByRole("button", { name: /Add vehicle/ }).first().click(); await p.waitForTimeout(1200); },
  },
  { key: "car-page", title: "Car page · Performance", stitch: {}, go: (p) => car(p, "Performance") },
  { key: "where-now", title: "Car page · Where is it now", stitch: {}, go: (p) => car(p, "Where is it now") },
  { key: "odometer", title: "Car page · Odometer", stitch: {}, go: (p) => car(p, "Odometer") },
  {
    key: "update-odometer", title: "Update odometer", stitch: { desktop: "update_odometer_desktop_manual_reading" },
    go: async (p) => { await car(p, "Odometer"); await p.getByRole("button", { name: /Manual odometer entry/ }).first().click(); await p.waitForTimeout(900); },
  },
  { key: "km-tracking", title: "Car page · Km tracking", stitch: {}, go: (p) => car(p, "Km tracking") },
  { key: "profile", title: "Car page · Profile", stitch: {}, go: (p) => car(p, "Profile") },
  {
    key: "documents", title: "Car page · Profile · Documents", stitch: {},
    go: async (p) => { await car(p, "Profile"); await p.getByRole("tab", { name: "Documents" }).first().click(); await p.waitForTimeout(900); },
  },
];

registerSideBySide({ section: "Vehicles", prefix: "V", SHOTS, PHONE_DIRS, WEB_DIRS, OUT });

/**
 * Peeled from index.tsx — Wave F0. Behavior unchanged.
 */
import type { Hono } from "npm:hono@4.3.11";
import { resolveProductLine } from "./product_line.ts";
import {
  resolveSettingsSegment,
  getPlatformSettingsCached,
  buildPlatformStatusPayload,
} from "./platform_settings.ts";
import { loadFleetInventoryFeatureFlags } from "./platform_inventory_flags.ts";
import { getServiceClient } from "./service_client.ts";

export function registerPlatformStatusRoutes(app: Hono) {
  // Public endpoint: GET /platform-status (no auth required)
  app.get("/make-server-37f42386/platform-status", async (c) => {
    try {
      const segment = resolveSettingsSegment(c);
      const settings = await getPlatformSettingsCached(segment);
      const payload = buildPlatformStatusPayload(segment, settings);
      if (segment !== "fleet") return c.json(payload);
      // "30 days free" on the sign-up page. Left out when it can't be read: never promised by mistake.
      const { data, error } = await getServiceClient().rpc("svc_plan_selling");
      if (error) console.warn("[plan] the sign-up page doesn't know about the free days:", error.message);
      const sale = data as { selling?: boolean; days?: number } | null;
      return c.json(sale?.selling ? { ...payload, trialDays: sale.days } : payload);
    } catch (e: any) {
      console.log(`platform-status GET error: ${e.message}`);
      return c.json({ maintenanceMode: false, maintenanceMessage: '', platformName: 'Roam Fleet' });
    }
  });

  // Public endpoint: GET /platform-feature-flags (no auth required)
  app.get("/make-server-37f42386/platform-feature-flags", async (c) => {
    try {
      const productLine = resolveProductLine(c);
      const settings = await getPlatformSettingsCached(productLine);
      const defaultModules = {
        fuelManagement: true,
        tollManagement: true,
        driverPortal: true,
        fleetEquipment: true,
        claimableLoss: true,
        performanceAnalytics: true,
        // S8 kill switch — default on; ops can set false via org modules
        fuelServiceLineTabsEnabled: true,
        // Fuel log offline-first S8 (docs/fuel-log-offline-first-audit.md): off until go-live;
        // on = every company at once (platform settings enabledModules.fuelPhotoFirstEnabled).
        fuelPhotoFirstEnabled: false,
      };
      // Opt-in forensic tab — public shell has no org; never treat global enabled
      // as GA. Logged-in UI uses /enterprise/me/modules with orgId (allowlist).
      const driverActivity = false;
      const inventoryFlags = await loadFleetInventoryFeatureFlags();
      return c.json({
        enabledModules: {
          ...defaultModules,
          ...(settings.enabledModules || {}),
          ...inventoryFlags,
          driver_activity: driverActivity,
        },
      });
    } catch (e: any) {
      console.log(`platform-feature-flags GET error: ${e.message}`);
      return c.json({
        enabledModules: {
          fuelManagement: true,
          tollManagement: true,
          driverPortal: true,
          fleetEquipment: true,
          claimableLoss: true,
          performanceAnalytics: true,
          driver_activity: false,
          fuelServiceLineTabsEnabled: true,
          fuelPhotoFirstEnabled: false,
        },
      });
    }
  });

}

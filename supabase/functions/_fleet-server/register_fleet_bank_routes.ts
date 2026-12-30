/**
 * Peeled from index.tsx — Wave F0. Behavior unchanged.
 */
import type { Hono } from "npm:hono@4.3.11";
import { releaseBankLinks } from "./bank_line_release.ts";
import * as kv from "./kv_store.tsx";
import { requireAuth, requirePermission, requireAnyPermission, type RbacUser } from "./rbac_middleware.ts";
import { stampOrg, filterByOrg, belongsToOrg, getOrgId } from "./org_scope.ts";
import { resolveRouteCompany } from "./route_company.ts";

function emptyOrganizationSettings(orgId: string) {
  return {
    organizationId: orgId,
    uberOrganizationUuid: null,
    roamOrganizationUuid: null,
    inDriveOrganizationUuid: null,
    tollLowBalanceDefaultJmd: null,
    downtimeCostPerDayJmd: null,
  };
}

export function registerFleetBankRoutes(app: Hono) {
  // ─── Fleet bank receive confirms (ops only — never feeds Cash Returned / Settlement) ──
  // New key: fleet_bank_confirm:org:{organizationId}:{weekStartYmd}
  // Legacy key: fleet_bank_confirm:{driverId}:{weekStartYmd} (dual-read on clients)

  app.get("/make-server-37f42386/fleet-bank-confirms", requireAuth(), requirePermission("transactions.view"), async (c) => {
    try {
      const items = (await kv.getByPrefix("fleet_bank_confirm:")) || [];
      return c.json({ data: filterByOrg(items, c) });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  app.put("/make-server-37f42386/fleet-bank-confirms", requireAuth(), requirePermission("transactions.edit"), async (c) => {
    try {
      const body = await c.req.json();
      const company = resolveRouteCompany(getOrgId(c), body?.organizationId);
      if (!company.ok) {
        return c.json({ error: company.code }, company.status);
      }
      const orgId = company.orgId;
      const weekStartYmd = String(body?.weekStartYmd || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartYmd)) {
        return c.json({ error: "weekStartYmd (yyyy-MM-dd) is required" }, 400);
      }
      const amountReceived = Number(body?.amountReceived);
      if (!Number.isFinite(amountReceived) || amountReceived < 0) {
        return c.json({ error: "amountReceived must be a non-negative number" }, 400);
      }
      const rbacUser = c.get("rbacUser") as RbacUser | undefined;

      const confirmMethod =
        String(body?.confirmMethod || "").toLowerCase() === "statement" ? "statement" : "manual";
      const bankDateYmdRaw = String(body?.bankDateYmd || "").trim();
      const bankDateYmd = /^\d{4}-\d{2}-\d{2}$/.test(bankDateYmdRaw) ? bankDateYmdRaw : undefined;
      const statementFileName = String(body?.statementFileName || "").trim() || undefined;
      const platformRaw = String(body?.platform || "uber").toLowerCase();
      const platform =
        platformRaw === "indrive" || platformRaw === "roam" || platformRaw === "uber"
          ? platformRaw
          : "uber";

      const record = stampOrg(
        {
          id: `org:${orgId}:${weekStartYmd}:${platform}`,
          organizationId: orgId,
          weekStartYmd,
          recipient: "org" as const,
          status: "confirmed" as const,
          amountReceived: Math.round(amountReceived * 100) / 100,
          expectedAmount:
            body?.expectedAmount != null && Number.isFinite(Number(body.expectedAmount))
              ? Math.round(Number(body.expectedAmount) * 100) / 100
              : undefined,
          confirmMethod,
          bankDateYmd,
          statementFileName,
          platform,
          confirmedAt: new Date().toISOString(),
          confirmedBy: rbacUser?.userId || rbacUser?.email || "unknown",
        },
        c,
      );
      // RECON-04: an edit that changes the money releases the bank line linked to the old amount.
      const before = (await kv.get(`fleet_bank_confirm:org:${orgId}:${weekStartYmd}:${platform}`)) as Record<string, unknown> | null;
      await kv.set(`fleet_bank_confirm:org:${orgId}:${weekStartYmd}:${platform}`, record);
      if (platform === "uber") {
        await kv.set(`fleet_bank_confirm:org:${orgId}:${weekStartYmd}`, record);
      }
      // RECON-04: once saved, an edit that changed the money releases the bank line linked to the old amount.
      if (before && Math.abs((Number(before.amountReceived) || 0) - (Number((record as Record<string, unknown>).amountReceived) || 0)) > 0.009) {
        await releaseBankLinks({
          orgId,
          linkType: "deposit_week",
          linkIds: [`${weekStartYmd}|${platform}`],
          note: "The payout confirm for this week was changed to a different amount.",
        });
      }
      return c.json({ success: true, data: record });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  /** Unconfirm — removes org (and optional legacy driver) receive record. */
  app.delete("/make-server-37f42386/fleet-bank-confirms", requireAuth(), requirePermission("transactions.edit"), async (c) => {
    try {
      const company = resolveRouteCompany(getOrgId(c), c.req.query("organizationId"));
      if (!company.ok) {
        return c.json({ error: company.code }, company.status);
      }
      const orgId = company.orgId;
      const weekStartYmd = String(c.req.query("weekStartYmd") || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartYmd)) {
        return c.json({ error: "weekStartYmd (yyyy-MM-dd) is required" }, 400);
      }
      const legacyDriverId = String(c.req.query("driverId") || "").trim();
      const platformRaw = String(c.req.query("platform") || "uber").toLowerCase();
      const platform =
        platformRaw === "indrive" || platformRaw === "roam" || platformRaw === "uber"
          ? platformRaw
          : "uber";
      const keys: string[] = [
        `fleet_bank_confirm:org:${orgId}:${weekStartYmd}:${platform}`,
      ];
      if (platform === "uber") {
        keys.push(`fleet_bank_confirm:org:${orgId}:${weekStartYmd}`);
      }
      if (legacyDriverId) keys.push(`fleet_bank_confirm:${legacyDriverId}:${weekStartYmd}`);
      for (const key of keys) {
        const existing = await kv.get(key);
        if (existing && !belongsToOrg(existing as Record<string, unknown>, c)) {
          return c.json({ error: "Not found" }, 404);
        }
        if (existing) await kv.del(key);
      }
      // RECON-04: a bank line linked to this week goes back to To review.
      await releaseBankLinks({
        orgId,
        linkType: "deposit_week",
        linkIds: [`${weekStartYmd}|${platform}`],
        note: "The payout confirm for this week was undone.",
      });
      if (!legacyDriverId && platform === "uber") {
        const all = (await kv.getByPrefix("fleet_bank_confirm:")) || [];
        const scoped = filterByOrg(all, c) as Array<Record<string, unknown>>;
        for (const row of scoped) {
          if (String(row.weekStartYmd || "") !== weekStartYmd) continue;
          if (row.recipient === "org") continue;
          const did = String(row.driverId || "").trim();
          if (!did) continue;
          await kv.del(`fleet_bank_confirm:${did}:${weekStartYmd}`);
        }
      }
      return c.json({ success: true });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // ─── Per-tenant organization platform UUID settings ──
  // Key: organization_settings:{organizationId}

  app.get("/make-server-37f42386/organization-settings", requireAuth(), async (c) => {
    try {
      const company = resolveRouteCompany(getOrgId(c), c.req.query("organizationId"));
      if (!company.ok) {
        return c.json({ error: company.code }, company.status);
      }
      const orgId = company.orgId;
      const key = `organization_settings:${orgId}`;
      const existing = (await kv.get(key)) || {};
      if (existing && typeof existing === "object" && Object.keys(existing).length > 0) {
        const storedStamp = String((existing as Record<string, unknown>).organizationId || "").trim();
        if (storedStamp && storedStamp !== orgId) {
          return c.json({ data: emptyOrganizationSettings(orgId) });
        }
        if (!belongsToOrg(existing as Record<string, unknown>, c)) {
          return c.json({ data: emptyOrganizationSettings(orgId) });
        }
      }
      return c.json({
        data: {
          organizationId: orgId,
          uberOrganizationUuid: String((existing as any).uberOrganizationUuid || "").trim() || null,
          roamOrganizationUuid: String((existing as any).roamOrganizationUuid || "").trim() || null,
          inDriveOrganizationUuid: String((existing as any).inDriveOrganizationUuid || "").trim() || null,
          tollLowBalanceDefaultJmd: Number((existing as any).tollLowBalanceDefaultJmd) > 0
            ? Number((existing as any).tollLowBalanceDefaultJmd)
            : null,
          downtimeCostPerDayJmd: Number((existing as any).downtimeCostPerDayJmd) > 0
            ? Number((existing as any).downtimeCostPerDayJmd)
            : null,
        },
      });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  app.put(
    "/make-server-37f42386/organization-settings",
    requireAuth(),
    requireAnyPermission("settings.edit", "toll.manage"),
    async (c) => {
      try {
        const body = await c.req.json();
        const company = resolveRouteCompany(getOrgId(c), body?.organizationId);
        if (!company.ok) {
          return c.json({ error: company.code }, company.status);
        }
        const orgId = company.orgId;
        const key = `organization_settings:${orgId}`;
        const prev = (await kv.get(key)) || {};
        const record = stampOrg(
          {
            ...(typeof prev === "object" && prev ? prev : {}),
            organizationId: orgId,
            uberOrganizationUuid:
              body?.uberOrganizationUuid != null
                ? String(body.uberOrganizationUuid).trim() || null
                : (prev as any).uberOrganizationUuid ?? null,
            roamOrganizationUuid:
              body?.roamOrganizationUuid != null
                ? String(body.roamOrganizationUuid).trim() || null
                : (prev as any).roamOrganizationUuid ?? null,
            inDriveOrganizationUuid:
              body?.inDriveOrganizationUuid != null
                ? String(body.inDriveOrganizationUuid).trim() || null
                : (prev as any).inDriveOrganizationUuid ?? null,
            tollLowBalanceDefaultJmd:
              body?.tollLowBalanceDefaultJmd != null && Number(body.tollLowBalanceDefaultJmd) > 0
                ? Number(body.tollLowBalanceDefaultJmd)
                : (prev as any).tollLowBalanceDefaultJmd ?? null,
            downtimeCostPerDayJmd:
              body?.downtimeCostPerDayJmd != null && Number(body.downtimeCostPerDayJmd) > 0
                ? Number(body.downtimeCostPerDayJmd)
                : (prev as any).downtimeCostPerDayJmd ?? null,
            updatedAt: new Date().toISOString(),
          },
          c,
        );
        await kv.set(key, record);
        return c.json({ success: true, data: record });
      } catch (e: any) {
        return c.json({ error: e.message }, 500);
      }
    },
  );

  // Client-parsed bank statement batches (re-open / audit). Does not write Cash Returned.
  app.get("/make-server-37f42386/fleet-bank-statements", requireAuth(), requirePermission("transactions.view"), async (c) => {
    try {
      const items = (await kv.getByPrefix("fleet_bank_statement:")) || [];
      return c.json({ data: filterByOrg(items, c) });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  app.put("/make-server-37f42386/fleet-bank-statements", requireAuth(), requirePermission("transactions.edit"), async (c) => {
    try {
      const body = await c.req.json();
      const fileName = String(body?.fileName || "statement.csv").trim();
      const lines = Array.isArray(body?.lines) ? body.lines : [];
      const id = String(body?.id || crypto.randomUUID());
      const before = body?.id ? await kv.get(`fleet_bank_statement:${id}`) : null;
      if (before && !belongsToOrg(before as Record<string, unknown>, c)) return c.json({ error: "Not found" }, 404);
      const rbacUser = c.get("rbacUser") as RbacUser | undefined;
      const record = stampOrg(
        {
          id,
          fileName,
          lines,
          dismissedLineIndexes: Array.isArray(body?.dismissedLineIndexes)
            ? body.dismissedLineIndexes
            : [],
          uploadedAt: new Date().toISOString(),
          uploadedBy: rbacUser?.userId || rbacUser?.email || "unknown",
        },
        c,
      );
      await kv.set(`fleet_bank_statement:${id}`, record);
      return c.json({ success: true, data: record });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

}

/**
 * Owed to owner — Company paid fuel the owner paid with their own money.
 *
 * GET  /fuel/owed-to-owner?from=YYYY-MM-DD&to=YYYY-MM-DD   (fuel.view)
 * POST /fuel/owed-to-owner/repaid { entryIds }               (fuel.edit_entry)
 *
 * Always org-scoped and date-bounded. Paying back only stamps
 * metadata.ownerRepaidAt / ownerRepaidBy — it is not a new expense.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import type { RbacUser } from "./rbac_middleware.ts";
import { requirePermission } from "./rbac_middleware.ts";
import { belongsToOrg, filterByOrg, getOrgId } from "./org_scope.ts";
import { logAdminAction } from "./audit_log.ts";
import {
  buildOwedToOwner,
  parseOwedRange,
  parseRepaidIds,
  repaidRefusal,
  stampOwnerRepaid,
} from "./fuel_owed_to_owner.ts";

type Rec = Record<string, unknown>;

/** Owner-paid fills are few; one bounded read is enough. */
const OWED_READ_LIMIT = 1000;

function plateOf(v: Rec | null | undefined): string {
  if (!v) return "";
  const p = v.plateNumber || v.licensePlate || v.plate;
  return typeof p === "string" ? p.trim() : "";
}

export function registerFuelOwedToOwnerRoutes(app: Hono, basePath: string): void {
  app.get(`${basePath}/fuel/owed-to-owner`, requirePermission("fuel.view"), async (c: Context) => {
    try {
      const orgId = getOrgId(c);
      if (!orgId) return c.json({ error: "No company selected" }, 400);
      const range = parseOwedRange(c.req.query("from"), c.req.query("to"));
      if (!range) return c.json({ error: "from and to dates (YYYY-MM-DD) are required" }, 400);

      const { queryFleet } = await import("./repos/baseRepo.ts");
      const res = await queryFleet("fuel_entries", {
        legacyPrefix: "fuel_entry:",
        org: orgId,
        filters: [
          { op: "eq", col: "value->metadata->>companyPaidFrom", value: "owner" },
        ],
        dateFrom: range.from,
        dateTo: range.to,
        order: { col: "date", ascending: true },
        limit: OWED_READ_LIMIT,
      });
      if (res.error) throw res.error;
      const rows = (res.data || []) as Rec[];
      const entries = filterByOrg(rows, c, { endpoint: "/fuel/owed-to-owner" })
        .filter((e) => e.organizationId === orgId);

      const vehicleIds = [
        ...new Set(entries.map((e) => String(e.vehicleId || "")).filter(Boolean)),
      ];
      const plates: Record<string, string> = {};
      if (vehicleIds.length) {
        const vehicles = await kv.mget(vehicleIds.map((id) => `vehicle:${id}`));
        vehicleIds.forEach((id, i) => {
          const p = plateOf(vehicles[i] as Rec | null);
          if (p) plates[id] = p;
        });
      }

      const result = buildOwedToOwner(entries, plates);
      return c.json({
        from: range.from,
        to: range.to,
        ...result,
        truncated: rows.length >= OWED_READ_LIMIT,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[OwedToOwner] list failed", msg);
      return c.json({ error: msg }, 500);
    }
  });

  app.post(
    `${basePath}/fuel/owed-to-owner/repaid`,
    requirePermission("fuel.edit_entry"),
    async (c: Context) => {
      try {
        const orgId = getOrgId(c);
        if (!orgId) return c.json({ error: "No company selected" }, 400);
        const ids = parseRepaidIds(await c.req.json().catch(() => null));
        if (!ids) return c.json({ error: "entryIds (1–200) are required" }, 400);

        const user = c.get("rbacUser") as RbacUser | undefined;
        const userId = String(user?.userId || "");
        if (!userId) return c.json({ error: "Unauthorized" }, 401);

        const keys = ids.map((id) => `fuel_entry:${id}`);
        const found = (await kv.mget(keys)) as Array<Rec | null>;
        const at = new Date().toISOString();
        const repaid: string[] = [];
        const refused: Array<{ id: string; reason: string }> = [];
        let amount = 0;

        for (let i = 0; i < ids.length; i++) {
          const entry = found[i];
          // Another company's fill looks the same as a missing one.
          if (!entry || entry.organizationId !== orgId || !belongsToOrg(entry, c)) {
            refused.push({ id: ids[i], reason: "not_found" });
            continue;
          }
          const why = repaidRefusal(entry);
          if (why) {
            refused.push({ id: ids[i], reason: why });
            continue;
          }
          await kv.set(keys[i], stampOwnerRepaid(entry, userId, at));
          repaid.push(ids[i]);
          amount += Math.round((Number(entry.amount) || 0) * 100);
        }

        if (repaid.length) {
          await logAdminAction({
            actorId: userId,
            actorName: String(user?.email || userId),
            action: "fuel_owner_paid_back",
            targetId: orgId,
            targetEmail: "N/A",
            details: `Marked ${repaid.length} owner-paid fill(s) paid back, ${(amount / 100).toFixed(2)}: ${repaid.join(", ")}`,
          });
        }

        return c.json({ repaid, refused, amount: amount / 100, repaidAt: at });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[OwedToOwner] repaid failed", msg);
        return c.json({ error: msg }, 500);
      }
    },
  );
}

/**
 * Dominion saves stations and plazas here. There is no vendor list.
 * The fleet server still serves customer fuel, tolls, and books.
 */
import type { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { dominionCan, type DominionAction } from "../../../packages/auth-client/src/dominionPermissions.ts";
import { runAsMasterActor } from "../_fleet-server/master_actor.ts";
import * as kv from "../_fleet-server/kv_store.tsx";
import { requirePlatformAdmin } from "../_shared/platformAdmin.ts";

type App = Hono;

const TABLES = {
  stations: { prefix: "station:", edit: "stations.edit", verify: "stations.verify" },
  toll_plazas: { prefix: "toll_plaza:", edit: "tolls.edit" },
} as const;

type TableName = keyof typeof TABLES;

function isTable(value: string): value is TableName {
  return value === "stations" || value === "toll_plazas";
}

function actionFor(table: TableName, row: Record<string, unknown>): DominionAction {
  if (table === "stations" && row.status === "verified") return "stations.verify";
  return TABLES[table].edit;
}

function changeReason(body: Record<string, unknown> | null, fallback: string): string {
  const reason = String(body?.reason || "").trim();
  if (body && "reason" in body) delete body.reason;
  return reason || fallback;
}

async function saveKeyed(actor: string, key: string, value: unknown, reason: string) {
  await runAsMasterActor(actor, () => kv.set(key, value), reason);
}

export function registerMasterRoutes(app: App) {
  app.post("/admin/master/:table", async (c) => {
    const auth = await requirePlatformAdmin(c);
    if (auth instanceof Response) return auth;
    const table = c.req.param("table");
    if (!isTable(table)) return c.json({ error: "Unknown master dataset" }, 400);
    const row = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!row || typeof row !== "object") return c.json({ error: "Send the record to save" }, 400);
    const action = actionFor(table, row);
    if (!dominionCan(auth.role, action)) {
      return c.json({ error: "Forbidden", message: "You cannot change that" }, 403);
    }
    const reason = changeReason(row, action);
    const id = String(row.id || "").trim() || crypto.randomUUID();
    const key = `${TABLES[table].prefix}${id}`;
    const existing = await kv.get(key);
    const prior = existing && typeof existing === "object" ? existing as Record<string, unknown> : {};
    const value = { ...prior, ...row, id };
    try {
      await saveKeyed(auth.email, key, value, reason);
      return c.json({ success: true, data: value });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save";
      return c.json({ error: message }, 500);
    }
  });

  app.delete("/admin/master/:table/:id", async (c) => {
    const auth = await requirePlatformAdmin(c);
    if (auth instanceof Response) return auth;
    const table = c.req.param("table");
    if (!isTable(table)) return c.json({ error: "Unknown master dataset" }, 400);
    if (!dominionCan(auth.role, TABLES[table].edit)) {
      return c.json({ error: "Forbidden", message: "You cannot change that" }, 403);
    }
    const id = c.req.param("id");
    const reason = changeReason({ reason: c.req.query("reason") || "" }, TABLES[table].edit);
    try {
      await runAsMasterActor(auth.email, async () => {
        await kv.del(`${TABLES[table].prefix}${id}`);
      }, reason);
      return c.json({ success: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not delete";
      return c.json({ error: message }, 500);
    }
  });
}

export function registerTollRateRoutes(app: App) {
  app.post("/admin/toll-rates", async (c) => {
    const auth = await requirePlatformAdmin(c);
    if (auth instanceof Response) return auth;
    if (!dominionCan(auth.role, "tolls.edit")) {
      return c.json({ error: "Forbidden", message: "You cannot change that" }, 403);
    }
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const reason = changeReason(body, "tolls.edit");
    try {
      const { publishTollRates, saveTollRateStore, migrateToVersionedStore } = await import("../_fleet-server/toll_rate_schedule.ts");
      const result = await runAsMasterActor(auth.email, async () => {
        if (body.current && Array.isArray(body.versions) && body.__replaceStore === true) {
          const store = migrateToVersionedStore(body);
          await saveTollRateStore(store);
          return { success: true, store };
        }
        const published = await publishTollRates({
          effectiveDate: typeof body.effectiveDate === "string" ? body.effectiveDate : undefined,
          effectiveFrom: typeof body.effectiveFrom === "string" ? body.effectiveFrom : typeof body.effectiveDate === "string" ? body.effectiveDate : undefined,
          operator: typeof body.operator === "string" ? body.operator : undefined,
          currency: typeof body.currency === "string" ? body.currency : undefined,
          plazas: Array.isArray(body.plazas) ? body.plazas as never : [],
          vehicleClasses: Array.isArray(body.vehicleClasses) ? body.vehicleClasses as never : [],
          routeRateGroups: Array.isArray(body.routeRateGroups) ? body.routeRateGroups as never : [],
          createdBy: auth.email || reason,
        });
        return { success: true, published: published.published, store: published.store, current: published.store.current, versions: published.store.versions };
      }, reason);
      return c.json(result);
    } catch (err) {
      const named = err as { name?: string; message?: string; reason?: string };
      if (named?.name === "TollRatePublishError") return c.json({ error: named.message, reason: named.reason }, 400);
      const message = err instanceof Error ? err.message : "Could not save toll rates";
      return c.json({ error: message }, 500);
    }
  });
}

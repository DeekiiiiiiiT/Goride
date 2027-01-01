/**
 * Roam Fleet product-admin Storage Center APIs (roamfleet.co/admin).
 * Not for customer fleet managers — requireProductAdmin only.
 * Every file is in Cloudflare R2 since M7 (Dec 2026): the Supabase buckets are gone, so this
 * reads only the evidence_files registry.
 */
import type { Context } from "npm:hono@4.3.11";
import {
  isEvidenceTtlEnabled,
  isR2EvidenceEnabled,
  R2_PRIVATE_BUCKET_ID,
  runEvidenceCleanup,
} from "./evidence_storage.ts";
import type { ProductAdminUser } from "./product_admin_guard.ts";
import { requireProductAdmin } from "./product_admin_guard.ts";
import { logAdminAction } from "./audit_log.ts";


const PURGE_ROLES = new Set(["fleet_admin", "platform_owner", "superadmin"]);

function canPurge(auth: ProductAdminUser): boolean {
  return !auth.lookOnly && (PURGE_ROLES.has(auth.role) || auth.isPlatformRole);
}

type OrgRollup = {
  orgId: string;
  ephemeral: {
    fileCount: number;
    bytes: number;
    pendingHold: number;
    scheduled: number;
  };
  totalBytes: number;
};

async function buildEvidenceSummary(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  orgId?: string | null,
) {
  const base = () => {
    let q = supabase.from("evidence_files").select("*", { count: "exact", head: true });
    if (orgId) q = q.eq("org_id", orgId);
    return q;
  };

  const { count: activeCount } = await base()
    .in("status", ["active", "pending_hold"])
    .is("deleted_at", null);

  const { count: scheduledCount } = await base()
    .eq("status", "scheduled")
    .is("deleted_at", null);

  const { count: deletedCount } = await base().eq("status", "deleted");

  const { count: pendingHoldCount } = await base()
    .eq("status", "pending_hold")
    .is("deleted_at", null);

  const weekAhead = new Date();
  weekAhead.setUTCDate(weekAhead.getUTCDate() + 7);
  const { count: expiringWithin7Days } = await base()
    .eq("status", "scheduled")
    .lte("delete_after", weekAhead.toISOString())
    .gt("delete_after", new Date().toISOString())
    .is("deleted_at", null);

  let totalBytes = 0;
  let sizeQ = supabase
    .from("evidence_files")
    .select("metadata")
    .eq("bucket_id", R2_PRIVATE_BUCKET_ID)
    .is("deleted_at", null)
    .limit(5000);
  if (orgId) sizeQ = sizeQ.eq("org_id", orgId);
  const { data: sizeRows } = await sizeQ;
  for (const row of sizeRows || []) {
    const sz = Number((row.metadata as { size?: number })?.size);
    if (sz > 0) totalBytes += sz;
  }

  let lastQ = supabase
    .from("evidence_files")
    .select("deleted_at")
    .eq("status", "deleted")
    .order("deleted_at", { ascending: false })
    .limit(1);
  if (orgId) lastQ = lastQ.eq("org_id", orgId);
  const { data: lastDeleted } = await lastQ;

  let purgedQ = supabase
    .from("evidence_files")
    .select("*", { count: "exact", head: true })
    .eq("status", "deleted")
    .gte("deleted_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (orgId) purgedQ = purgedQ.eq("org_id", orgId);
  const { count: lastPurged } = await purgedQ;

  return {
    activeCount: activeCount ?? 0,
    scheduledCount: scheduledCount ?? 0,
    deletedCount: deletedCount ?? 0,
    pendingHoldCount: pendingHoldCount ?? 0,
    totalBytes,
    expiringWithin7Days: expiringWithin7Days ?? 0,
    lastCleanupAt: lastDeleted?.[0]?.deleted_at || null,
    lastCleanupPurged: lastPurged ?? 0,
    // Evidence lives in Cloudflare R2 since M7 (3 Dec 2026): "reachable" means the R2 keys are set.
    bucketReachable: isR2EvidenceEnabled(),
    ttlEnabled: isEvidenceTtlEnabled(),
  };
}

function emptyOrg(orgId: string): OrgRollup {
  return {
    orgId,
    ephemeral: { fileCount: 0, bytes: 0, pendingHold: 0, scheduled: 0 },
    totalBytes: 0,
  };
}

async function buildByOrgRollup(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
) {
  const orgs = new Map<string, OrgRollup>();
  const ensure = (orgId: string) => {
    let row = orgs.get(orgId);
    if (!row) {
      row = emptyOrg(orgId);
      orgs.set(orgId, row);
    }
    return row;
  };

  const { data: evidenceRows } = await supabase
    .from("evidence_files")
    .select("org_id, status, metadata")
    .is("deleted_at", null)
    .limit(5000);

  let ephemeralUnknownCount = 0;
  let ephemeralUnknownBytes = 0;
  for (const row of evidenceRows || []) {
    const orgRaw = typeof row.org_id === "string" ? row.org_id.trim() : "";
    const bytes = Number((row.metadata as { size?: number })?.size ?? 0);
    const isUnknown = !orgRaw || orgRaw === "unknown";
    if (isUnknown) {
      ephemeralUnknownCount += 1;
      if (bytes > 0) ephemeralUnknownBytes += bytes;
      continue;
    }
    const o = ensure(orgRaw);
    o.ephemeral.fileCount += 1;
    if (bytes > 0) o.ephemeral.bytes += bytes;
    if (row.status === "pending_hold") o.ephemeral.pendingHold += 1;
    if (row.status === "scheduled") o.ephemeral.scheduled += 1;
  }

  const orgList = [...orgs.values()].map((o) => ({
    ...o,
    totalBytes: o.ephemeral.bytes,
  }));
  orgList.sort((a, b) => b.totalBytes - a.totalBytes);

  return {
    generatedAt: new Date().toISOString(),
    orgs: orgList,
    unattributed: {
      ephemeralUnknown: { count: ephemeralUnknownCount, bytes: ephemeralUnknownBytes },
    },
  };
}

export function registerFleetAdminStorageRoutes(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kv: any,
) {
  app.get("/make-server-37f42386/fleet-admin/storage/overview", async (c: Context) => {
    try {
      const auth = await requireProductAdmin(c, "fleet");
      if (auth instanceof Response) return auth;

      const evidence = await buildEvidenceSummary(supabase);
      const status: "healthy" | "ttl_off" = evidence.ttlEnabled ? "healthy" : "ttl_off";

      return c.json({
        ttlEnabled: evidence.ttlEnabled,
        totalBytes: evidence.totalBytes,
        status,
        canPurge: canPurge(auth),
        buckets: [
          {
            id: R2_PRIVATE_BUCKET_ID,
            label: "Evidence (Cloudflare R2)",
            purpose: "Receipts & proofs, 14-day retention after resolve",
            fileCount: evidence.activeCount + evidence.scheduledCount,
            totalBytes: evidence.totalBytes,
            reachable: true,
          },
        ],
        evidence,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  app.get("/make-server-37f42386/fleet-admin/storage/by-org", async (c: Context) => {
    try {
      const auth = await requireProductAdmin(c, "fleet");
      if (auth instanceof Response) return auth;
      return c.json(await buildByOrgRollup(supabase));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  app.get("/make-server-37f42386/fleet-admin/storage/orgs/:orgId", async (c: Context) => {
    try {
      const auth = await requireProductAdmin(c, "fleet");
      if (auth instanceof Response) return auth;

      const orgId = String(c.req.param("orgId") || "").trim();
      if (!orgId) return c.json({ error: "orgId required" }, 400);

      const [evidence, evidenceRows] =
        await Promise.all([
          buildEvidenceSummary(supabase, orgId),
          supabase
            .from("evidence_files")
            .select(
              "id, storage_path, evidence_type, status, metadata, uploaded_at, delete_after",
            )
            .eq("org_id", orgId)
            .is("deleted_at", null)
            .order("uploaded_at", { ascending: false })
            .limit(50),
        ]);

      const byStatus: Record<string, { count: number; bytes: number }> = {};
      const byType: Record<string, { count: number; bytes: number }> = {};
      for (const row of evidenceRows.data || []) {
        const bytes = Number((row.metadata as { size?: number })?.size ?? 0);
        const st = String(row.status || "unknown");
        const ty = String(row.evidence_type || "unknown");
        byStatus[st] = byStatus[st] || { count: 0, bytes: 0 };
        byStatus[st].count += 1;
        byStatus[st].bytes += bytes;
        byType[ty] = byType[ty] || { count: 0, bytes: 0 };
        byType[ty].count += 1;
        byType[ty].bytes += bytes;
      }

      const ephemeralBytes = evidence.totalBytes;

      return c.json({
        orgId,
        evidence,
        ephemeral: {
          byStatus,
          byType,
          recent: (evidenceRows.data || []).map(
            (r: {
              id: string;
              storage_path: string;
              evidence_type: string;
              status: string;
              metadata?: { size?: number };
              uploaded_at: string;
            }) => ({
              id: r.id,
              storage_path: r.storage_path,
              evidence_type: r.evidence_type,
              status: r.status,
              size: Number(r.metadata?.size ?? 0),
              uploaded_at: r.uploaded_at,
            }),
          ),
        },
        totals: {
          ephemeralBytes,
          totalBytes: ephemeralBytes,
        },
        canPurge: canPurge(auth),
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  app.get("/make-server-37f42386/fleet-admin/storage/evidence-summary", async (c: Context) => {
    try {
      const auth = await requireProductAdmin(c, "fleet");
      if (auth instanceof Response) return auth;
      return c.json(await buildEvidenceSummary(supabase));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  app.post("/make-server-37f42386/fleet-admin/storage/cleanup", async (c: Context) => {
    try {
      const auth = await requireProductAdmin(c, "fleet");
      if (auth instanceof Response) return auth;

      const body = await c.req.json().catch(() => ({}));
      const dryRun = body?.dryRun !== false;
      if (!dryRun && !canPurge(auth)) {
        return c.json({ error: "Your role can check the clean-up but not run it." }, 403);
      }
      const orgId =
        typeof body?.orgId === "string" && body.orgId.trim() ? body.orgId.trim() : null;
      const result = await runEvidenceCleanup(supabase, kv, { dryRun, orgId });
      if (!dryRun) {
        const purged = Number((result as { purged?: unknown }).purged ?? 0);
        await logAdminAction({
          actorId: auth.id,
          actorName: auth.email,
          action: "storage_cleanup",
          targetId: orgId ?? "all",
          targetEmail: "",
          orgId,
          details: `Ran storage clean-up${orgId ? " for one company" : ""}: ${purged} ${purged === 1 ? "file" : "files"} removed`,
        });
      }
      return c.json({ success: true, orgId, ...result });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return c.json({ error: msg }, 500);
    }
  });

  // M7 (3 Dec 2026): the old docs bucket was deleted, so audit-legacy / purge-legacy went too.
}

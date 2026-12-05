/**
 * Evidence storage admin + cleanup routes.
 */
import type { Context } from "npm:hono@4.3.11";
import {
  computeDeleteAfter,
  isEvidenceTtlEnabled,
  isR2EvidenceEnabled,
  markEvidenceFilesDeleted,
  R2_PRIVATE_BUCKET_ID,
  removeStoredFiles,
  runEvidenceCleanup,
  scheduleEvidenceDeletion,
  storagePathsFromUrls,
} from "./evidence_storage.ts";

function cronAuthorized(c: Context): boolean {
  const secret = Deno.env.get("FLEET_CRON_SECRET") || Deno.env.get("RIDES_CRON_SECRET");
  if (!secret) return false;
  return c.req.header("X-Fleet-Cron-Secret") === secret ||
    c.req.header("X-Rides-Cron-Secret") === secret;
}

export function registerEvidenceRoutes(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kv: any,
  requireAuth: () => unknown,
  requirePermission: (p: string) => unknown,
) {
  app.get(
    "/make-server-37f42386/admin/evidence-storage/summary",
    requireAuth(),
    requirePermission("data.backfill"),
    async (c: Context) => {
      try {
        const { count: activeCount } = await supabase
          .from("evidence_files")
          .select("*", { count: "exact", head: true })
          .in("status", ["active", "pending_hold"])
          .is("deleted_at", null);

        const { count: scheduledCount } = await supabase
          .from("evidence_files")
          .select("*", { count: "exact", head: true })
          .eq("status", "scheduled")
          .is("deleted_at", null);

        const { count: deletedCount } = await supabase
          .from("evidence_files")
          .select("*", { count: "exact", head: true })
          .eq("status", "deleted");

        const { count: pendingHoldCount } = await supabase
          .from("evidence_files")
          .select("*", { count: "exact", head: true })
          .eq("status", "pending_hold")
          .is("deleted_at", null);

        const weekAhead = new Date();
        weekAhead.setUTCDate(weekAhead.getUTCDate() + 7);
        const { count: expiringWithin7Days } = await supabase
          .from("evidence_files")
          .select("*", { count: "exact", head: true })
          .eq("status", "scheduled")
          .lte("delete_after", weekAhead.toISOString())
          .gt("delete_after", new Date().toISOString())
          .is("deleted_at", null);

        let totalBytes = 0;
        const { data: sizeRows } = await supabase
          .from("evidence_files")
          .select("metadata")
          .eq("bucket_id", R2_PRIVATE_BUCKET_ID)
          .is("deleted_at", null)
          .limit(5000);
        for (const row of sizeRows || []) {
          const sz = Number((row.metadata as { size?: number })?.size);
          if (sz > 0) totalBytes += sz;
        }

        const { data: lastDeleted } = await supabase
          .from("evidence_files")
          .select("deleted_at")
          .eq("status", "deleted")
          .order("deleted_at", { ascending: false })
          .limit(1);

        const { count: lastPurged } = await supabase
          .from("evidence_files")
          .select("*", { count: "exact", head: true })
          .eq("status", "deleted")
          .gte("deleted_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

        return c.json({
          activeCount: activeCount ?? 0,
          scheduledCount: scheduledCount ?? 0,
          deletedCount: deletedCount ?? 0,
          pendingHoldCount: pendingHoldCount ?? 0,
          totalBytes,
          expiringWithin7Days: expiringWithin7Days ?? 0,
          lastCleanupAt: lastDeleted?.[0]?.deleted_at || null,
          lastCleanupPurged: lastPurged ?? 0,
          // Files live in R2 since M7: "reachable" means the R2 keys are set (uploads 503 without them).
          bucketReachable: isR2EvidenceEnabled(),
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return c.json({ error: msg }, 500);
      }
    },
  );

  app.post(
    "/make-server-37f42386/internal/evidence-cleanup",
    async (c: Context) => {
      if (!cronAuthorized(c)) return c.json({ error: "Unauthorized" }, 401);
      try {
        const dryRun = c.req.query("dryRun") === "true";
        const result = await runEvidenceCleanup(supabase, kv, { dryRun });
        return c.json({ success: true, ...result });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return c.json({ error: msg }, 500);
      }
    },
  );

  // M7 (3 Dec 2026): the old docs bucket was deleted, so its audit-legacy / purge-legacy routes went too.
}

export async function applyEvidenceResolution(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  sourceType: "transaction" | "fuel_entry" | "maintenance_log",
  sourceId: string,
  resolvedAt: Date = new Date(),
): Promise<string> {
  if (!isEvidenceTtlEnabled()) return "";
  await scheduleEvidenceDeletion(supabase, sourceType, sourceId, resolvedAt);
  return computeDeleteAfter(resolvedAt);
}

export async function cleanupEphemeralPathsOnDelete(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  urls: string[],
): Promise<number> {
  if (!isEvidenceTtlEnabled() || !urls.length) return 0;
  // Only R2 files remain; the old `ephemeral-evidence` bucket was deleted at M7.
  const paths = storagePathsFromUrls(urls)
    .filter((p) => p.bucket === R2_PRIVATE_BUCKET_ID)
    .map((p) => p.path);
  if (!paths.length) return 0;
  await removeStoredFiles(supabase, R2_PRIVATE_BUCKET_ID, paths);
  await markEvidenceFilesDeleted(supabase, paths);
  return paths.length;
}

/**
 * Catalogue drawings on the Dominion part page (owner, 19 Dec 2026). Every saved catalogue page keeps its drawing
 * (migration keep_catalogue_drawings); these two staff-only routes list a part's drawings and send one drawing's
 * bytes from the private bucket. The drawing is the car maker's, so it is shown in Dominion only: never in a
 * Roam Fleet or Roam Plug answer (those keep the AI part picture).
 *
 *   GET admin/part-drawings?parts=<part_master id>,…   → { items: [{ id, kind, label, contentType }] }
 *   GET admin/part-drawings/:kind/:id                   → the image bytes (private, no-store)
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assertCatalogStaffReadResponse } from "./catalog_access.ts";
import { requireAuth } from "./rbac_middleware.ts";
import { R2Client, r2ConfigFromEnv } from "../_shared/objectStorage/index.ts";

export const PART_DRAWING_PREFIX = "/make-server-37f42386/admin/part-drawings";
const MAX_PARTS = 40;
const MAX_DRAWINGS = 6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DrawingKind = "part" | "page";

export type PartDrawing = {
  id: string;
  kind: DrawingKind;
  /** The callout printed on the drawing for this part (e.g. "04465"), when the page has one. */
  label: string | null;
  r2Key: string;
  contentType: string | null;
  createdAt: string;
};

export type PartDrawingDb = {
  /** Kept drawings for these part_master ids: the part's own drawing first, then its page's drawings. */
  drawingsForParts(partIds: string[]): Promise<PartDrawing[]>;
  /** One kept drawing by kind + id, or null. */
  drawingById(kind: DrawingKind, id: string): Promise<PartDrawing | null>;
};

export type PartDrawingReader = { read(bucket: "private", key: string): Promise<Uint8Array> };

type RouteApp = { get: Function };

function contentTypeOf(key: string, stored: string | null): string {
  if (stored && stored.startsWith("image/")) return stored;
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "svg") return "image/svg+xml";
  return "application/octet-stream";
}

/** Same drawing stored twice (once for the page, once for the part) shows once: newest first, part's own first. */
export function orderDrawings(rows: PartDrawing[]): PartDrawing[] {
  const seen = new Set<string>();
  return [...rows]
    .sort((a, b) => (a.kind === b.kind ? b.createdAt.localeCompare(a.createdAt) : a.kind === "part" ? -1 : 1))
    .filter((row) => {
      if (seen.has(row.r2Key)) return false;
      seen.add(row.r2Key);
      return true;
    })
    .slice(0, MAX_DRAWINGS);
}

export function createPartDrawingDb(supabase: SupabaseClient): PartDrawingDb {
  return {
    async drawingsForParts(partIds) {
      const { data: parts, error: partErr } = await supabase
        .from("part_master").select("interchange_group_id").in("id", partIds).limit(MAX_PARTS);
      if (partErr) throw partErr;
      const groupIds = [...new Set((parts ?? []).map((p: { interchange_group_id: string | null }) => p.interchange_group_id).filter(Boolean))] as string[];
      if (!groupIds.length) return [];
      const { data: pictures, error: picErr } = await supabase
        .from("part_picture").select("id, label, source_saved_page_id").in("interchange_group_id", groupIds).limit(MAX_PARTS);
      if (picErr) throw picErr;
      const pics = (pictures ?? []) as Array<{ id: string; label: string | null; source_saved_page_id: string | null }>;
      if (!pics.length) return [];
      const labelByPicture = new Map(pics.map((p) => [p.id, p.label]));
      const pageIds = [...new Set(pics.map((p) => p.source_saved_page_id).filter(Boolean))] as string[];
      const labelByPage = new Map(pics.filter((p) => p.source_saved_page_id).map((p) => [p.source_saved_page_id as string, p.label]));

      const { data: own, error: ownErr } = await supabase
        .from("part_picture_diagram").select("id, picture_id, r2_key, created_at")
        .in("picture_id", pics.map((p) => p.id)).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(MAX_DRAWINGS * 2);
      if (ownErr) throw ownErr;
      const out: PartDrawing[] = ((own ?? []) as Array<{ id: string; picture_id: string; r2_key: string; created_at: string }>)
        .map((r) => ({ id: r.id, kind: "part", label: labelByPicture.get(r.picture_id) ?? null, r2Key: r.r2_key, contentType: null, createdAt: r.created_at }));

      if (pageIds.length) {
        const { data: page, error: pageErr } = await supabase
          .from("research_saved_page_diagram").select("id, saved_page_id, r2_key, content_type, created_at")
          .in("saved_page_id", pageIds).is("deleted_at", null)
          .order("created_at", { ascending: false }).limit(MAX_DRAWINGS * 2);
        if (pageErr) throw pageErr;
        for (const r of (page ?? []) as Array<{ id: string; saved_page_id: string; r2_key: string; content_type: string; created_at: string }>) {
          out.push({ id: r.id, kind: "page", label: labelByPage.get(r.saved_page_id) ?? null, r2Key: r.r2_key, contentType: r.content_type, createdAt: r.created_at });
        }
      }
      return orderDrawings(out);
    },

    async drawingById(kind, id) {
      if (kind === "part") {
        const { data, error } = await supabase
          .from("part_picture_diagram").select("id, r2_key, created_at").eq("id", id).is("deleted_at", null).maybeSingle();
        if (error) throw error;
        return data ? { id: data.id, kind, label: null, r2Key: data.r2_key, contentType: null, createdAt: data.created_at } : null;
      }
      const { data, error } = await supabase
        .from("research_saved_page_diagram").select("id, r2_key, content_type, created_at").eq("id", id).is("deleted_at", null).maybeSingle();
      if (error) throw error;
      return data ? { id: data.id, kind, label: null, r2Key: data.r2_key, contentType: data.content_type, createdAt: data.created_at } : null;
    },
  };
}

function productionReader(): PartDrawingReader | null {
  try {
    return new R2Client(r2ConfigFromEnv());
  } catch {
    return null;
  }
}

export function registerPartDrawingRoutes(
  route: RouteApp,
  supabase: SupabaseClient,
  deps: { db?: PartDrawingDb; reader?: PartDrawingReader | null } = {},
): void {
  const db = () => deps.db ?? createPartDrawingDb(supabase);
  let reader: PartDrawingReader | null | undefined = deps.reader;
  const getReader = () => (reader === undefined ? (reader = productionReader()) : reader);

  route.get(PART_DRAWING_PREFIX, requireAuth(), async (c: Context) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    const ids = [...new Set((c.req.query("parts") ?? "").split(",").map((s) => s.trim()).filter((s) => UUID.test(s)))]
      .slice(0, MAX_PARTS);
    if (!ids.length) return c.json({ items: [] });
    try {
      const rows = await db().drawingsForParts(ids);
      return c.json({
        items: rows.map((r) => ({ id: r.id, kind: r.kind, label: r.label, contentType: contentTypeOf(r.r2Key, r.contentType) })),
      });
    } catch (e) {
      console.error("part drawings list failed", e);
      return c.json({ error: "Could not load the drawings", code: "LIST_FAILED" }, 500);
    }
  });

  route.get(`${PART_DRAWING_PREFIX}/:kind/:id`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogStaffReadResponse(c);
    if (denied) return denied;
    const kind = c.req.param("kind");
    const id = c.req.param("id");
    if ((kind !== "part" && kind !== "page") || !UUID.test(id)) {
      return c.json({ error: "Not found", code: "NOT_FOUND" }, 404);
    }
    try {
      const row = await db().drawingById(kind, id);
      if (!row) return c.json({ error: "Not found", code: "NOT_FOUND" }, 404);
      const r2 = getReader();
      if (!r2) return c.json({ error: "Drawings are not set up", code: "NO_STORAGE" }, 503);
      const bytes = await r2.read("private", row.r2Key);
      return new Response(bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": contentTypeOf(row.r2Key, row.contentType),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          // An SVG drawing must never run script when opened on its own.
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        },
      });
    } catch (e) {
      console.error("part drawing read failed", e);
      return c.json({ error: "Could not load the drawing", code: "READ_FAILED" }, 500);
    }
  });
}

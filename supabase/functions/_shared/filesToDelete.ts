/**
 * Private photos that must go with an account. They are written down first, so one the file store wouldn't delete is tried
 * again every night (evidence-cleanup), instead of staying for ever. Table: explorer.file_to_delete.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isExplorerPhotoOnR2 } from "../explorer/explorer_photo_storage.ts";
import { r2FromEnv } from "./objectStorage/r2Client.ts";

type Remove = (keys: string[]) => Promise<void>;
type Listed = { keys: { key: string; changed: string }[]; more: boolean };
const fromR2: Remove = (keys) => r2FromEnv().remove("private", keys);
const said = (err: unknown) => ((err as { message?: string })?.message || "failed").slice(0, 200);

/** Deletes them now, and keeps the ones that wouldn't go for tonight. Never throws: the account is already gone. */
export async function deleteFilesOrKeep(sb: SupabaseClient, paths: string[], remove: Remove = fromR2): Promise<{ removed: number; left: number }> {
  const all = [...new Set(paths.filter(Boolean))], db = sb.schema("explorer").from("file_to_delete");
  if (!all.length) return { removed: 0, left: 0 };
  const { error } = await db.upsert(all.map((path) => ({ path })), { onConflict: "path", ignoreDuplicates: true });
  if (error) console.error("[files to delete] not written down", error.message, JSON.stringify(all));
  return await tryThem(sb, all.map((path) => ({ path, tries: 0 })), remove);
}

async function tryThem(sb: SupabaseClient, rows: { path: string; tries: number }[], remove: Remove): Promise<{ removed: number; left: number }> {
  let removed = 0, left = 0;
  for (const { path, tries } of rows) {
    const db = sb.schema("explorer").from("file_to_delete");
    try { await remove([path]); } catch (err) {
      left += 1;
      const { error } = await db.update({ tries: tries + 1, last_error: said(err), tried_at: new Date().toISOString() }).eq("path", path);
      if (error) console.error("[files to delete]", error.message);
      continue;
    }
    removed += 1;
    const { error } = await db.delete().eq("path", path);
    if (error) console.error("[files to delete] still listed", error.message);
  }
  return { removed, left };
}

/** Right after something was let go: the ones not tried yet. Any left are tried each night. Never throws: what they did is already saved. */
export async function deleteFreshFiles(sb: SupabaseClient, remove: Remove = fromR2): Promise<void> {
  try {
    const { data, error } = await sb.schema("explorer").from("file_to_delete").select("path,tries").eq("tries", 0).order("created_at", { ascending: false }).limit(10);
    if (error) throw new Error(error.message);
    await tryThem(sb, (data || []) as { path: string; tries: number }[], remove);
  } catch (err) { console.error("[files to delete] fresh", said(err)); }
}

/** Each night: the ones waiting, the longest untried first. */
export async function retryFilesToDelete(sb: SupabaseClient, opts: { dryRun?: boolean; most?: number; remove?: Remove } = {}): Promise<{ waiting: number; removed: number; left: number }> {
  const { data, error } = await sb.schema("explorer").from("file_to_delete").select("path,tries").order("tried_at", { ascending: true, nullsFirst: true }).order("created_at").limit(opts.most ?? 200);
  if (error) throw new Error(error.message);
  const rows = (data || []) as { path: string; tries: number }[];
  return { waiting: rows.length, ...(opts.dryRun ? { removed: 0, left: rows.length } : await tryThem(sb, rows, opts.remove ?? fromR2)) };
}

/**
 * Photos left behind by accounts deleted before this. Looks at up to 2,000 stored photos from `after`, and only counts them
 * unless `remove` is true. A photo goes only when its account is gone, no row points to it and it's over a day old.
 */
export async function sweepPhotosOfNobody(
  sb: SupabaseClient,
  opts: { remove?: boolean; after?: string; list?: (after: string | undefined) => Promise<Listed>; removeFile?: Remove; now?: number } = {},
): Promise<{ looked: number; ofNobody: number; removed: number; left: number; next: string | null }> {
  const list = opts.list ?? ((after) => r2FromEnv().list("private", "explorer/", { after })), old = (opts.now ?? Date.now()) - 86_400_000;
  let after = opts.after, looked = 0, more = true; const found: string[] = [];
  for (let page = 0; page < 2 && more; page++) {
    const got = await list(after);
    more = got.more && got.keys.length > 0; looked += got.keys.length; after = got.keys.at(-1)?.key ?? after;
    const keys = got.keys.filter((k) => isExplorerPhotoOnR2(k.key) && Date.parse(k.changed) < old).map((k) => k.key);
    if (!keys.length) continue;
    const { data, error } = await sb.schema("explorer").rpc("photos_of_nobody", { p_paths: keys });
    if (error) throw new Error(error.message);
    found.push(...((data || []) as { path: string }[]).map((r) => r.path));
  }
  const done = opts.remove === true ? await deleteFilesOrKeep(sb, found, opts.removeFile ?? fromR2) : { removed: 0, left: found.length };
  return { looked, ofNobody: found.length, ...done, next: more ? after ?? null : null };
}

/**
 * Batch C1 — save the one-page copies the version pass needs, for books stamped "no 型式 table" (version_rows_found = 0).
 *
 * The version pass reads only saved one-page copies. Before Batch C a page with no copy was skipped and the book was
 * stamped "no table" for good, so 472 books (Coaster, HiAce …) never had their 型式 page read. This script runs on the
 * owner's machine (never in the edge worker, so no memory risk): per book it lists the pages the pass will read — the
 * first 6 spec pages the book's figures came from, and the 6 pages after the last one — checks which have no copy,
 * and cuts only those from the stored book.
 *
 * Reads the database (one book list, one evidence list per book). Writes ONLY one-page copies to R2 (the same keys the
 * worker saves). Never writes the database.
 *
 *   deno run -A scripts/manuals-save-version-pages.ts            # dry run: counts only
 *   deno run -A scripts/manuals-save-version-pages.ts --save     # cut and save the missing pages
 *   deno run -A scripts/manuals-save-version-pages.ts --save --book <uuid>
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const envText = await Deno.readTextFile(new URL("../.env.local", import.meta.url)).catch(() =>
  Deno.readTextFile("C:/Roam/Goride/.env.local")
);
for (const line of envText.split(/\r?\n/)) {
  if (!line || line.startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  if (!Deno.env.get(line.slice(0, i).trim())) Deno.env.set(line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1"));
}

const { headManualFile, manualPagePdfKey, readManualFile, putManualPage } = await import(
  "../supabase/functions/_fleet-server/maintenance_manual_storage.ts"
);
const { extractPdfPage } = await import("../supabase/functions/_fleet-server/maintenance_manual_pdf.ts");
const { pagesAfterEvidence, VERSION_EVIDENCE_PAGES_MAX } = await import(
  "../supabase/functions/_fleet-server/maintenance_manual_versions.ts"
);

const save = Deno.args.includes("--save");
const onlyBook = Deno.args.includes("--book") ? Deno.args[Deno.args.indexOf("--book") + 1] : null;
const url = Deno.env.get("SUPABASE_URL") ?? Deno.env.get("VITE_SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are needed in .env.local");
const db = createClient(url, key, { auth: { persistSession: false } });

let q = db
  .from("maintenance_manual")
  .select("id, title, file_key, page_count")
  .not("version_rows_checked_at", "is", null)
  .eq("version_rows_found", 0)
  .in("doc_type", ["owners_manual", "schedule"])
  .in("status", ["waiting_check", "checked"])
  .order("id")
  .limit(600);
if (onlyBook) q = q.eq("id", onlyBook);
const { data: books, error } = await q;
if (error) throw error;

let pagesMissing = 0;
let pagesSaved = 0;
let booksTouched = 0;
const failed: string[] = [];
for (const book of books ?? []) {
  const { data: ev, error: evErr } = await db
    .from("maintenance_manual_spec_row")
    .select("evidence_page")
    .eq("manual_id", book.id)
    .in("kind", ["fluid", "tyre", "fuel", "battery"])
    .not("evidence_page", "is", null)
    .limit(2000);
  if (evErr) throw evErr;
  const pageCount = Number(book.page_count ?? 0);
  const all = [...new Set((ev ?? []).map((r) => Number(r.evidence_page)).filter((p) => p >= 1 && p <= pageCount))]
    .sort((a, b) => a - b);
  if (!all.length) continue;
  const first = all.slice(0, VERSION_EVIDENCE_PAGES_MAX);
  const wanted = [...new Set([...first, ...pagesAfterEvidence(all, pageCount)])];
  const missing: number[] = [];
  for (const p of wanted) if (!(await headManualFile(manualPagePdfKey(book.id, p)))) missing.push(p);
  pagesMissing += missing.length;
  console.log(`${book.id} ${String(book.title ?? "").slice(0, 50)} — wanted ${wanted.join(",")} — missing ${missing.join(",") || "none"}`);
  if (!save || !missing.length) continue;
  try {
    const bytes = await readManualFile(String(book.file_key));
    for (const p of missing) {
      await putManualPage(manualPagePdfKey(book.id, p), await extractPdfPage(bytes, p));
      pagesSaved += 1;
    }
    booksTouched += 1;
  } catch (err) {
    failed.push(`${book.id}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
console.log(JSON.stringify({ books: books?.length ?? 0, pages_missing: pagesMissing, pages_saved: pagesSaved, books_touched: booksTouched, failed }, null, 1));

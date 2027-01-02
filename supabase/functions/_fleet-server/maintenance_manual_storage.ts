/**
 * Step 3 — where a manual's file lives: the PRIVATE R2 bucket, never an edge function.
 *
 * The upload never passes through here: the route hands the app a one-time PUT link and the bytes go straight to
 * R2 (the same key and the same R2 client the evidence files use). This module only builds keys, signs links and
 * reads the file back when the worker needs a page.
 */
import {
  isR2PrivateLinksEnabled,
  signFileLink,
} from "../_shared/objectStorage/fileLink.ts";
import { privateFiles } from "../_shared/objectStorage/privateFiles.ts";
import { type R2Client, r2FromEnv } from "../_shared/objectStorage/r2Client.ts";
import { sha256Hex } from "../_shared/objectStorage/sigv4.ts";
import { storedPageCutter } from "./maintenance_manual_pdf.ts";
import type { HuntNotes } from "./maintenance_manual_versions.ts";

/** Live: the private R2 bucket. Test copy: its own file store on the same computer (`CATALOGUE_LOCAL_FILES`). */
export function manualFiles(): R2Client {
  return localFiles() ? privateFiles()!.client : r2FromEnv();
}

function localFiles(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): boolean {
  return Boolean(env("CATALOGUE_LOCAL_FILES")?.trim());
}

export const MANUAL_BUCKET = "private" as const;
export const MANUAL_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
/** Long enough for a slow phone on mobile data, short enough to be a one-time link. */
export const MANUAL_UPLOAD_LINK_SECONDS = 600;
export const MANUAL_PAGE_LINK_SECONDS = 15 * 60;

export function manualFileKey(manualId: string): string {
  return `maintenance-manuals/${manualId}.pdf`;
}

/** The cached one-page PDF the screen draws (and the page-link route reads). */
export function manualPagePdfKey(manualId: string, pageNo: number): string {
  return `maintenance-manuals/${manualId}/page-${pageNo}.pdf`;
}

/**
 * What the hunt for a book's version table has measured so far. One small file per book. Raise the number when the scoring
 * changes, and every book is measured afresh.
 */
function huntNotesKey(manualId: string): string {
  return `maintenance-manuals/${manualId}/version-pages-1.json`;
}

/** Nothing kept, or unreadable: the hunt starts afresh. */
export async function loadHuntNotes(store: R2Client, manualId: string): Promise<HuntNotes> {
  try {
    const key = huntNotesKey(manualId);
    if (await store.head(MANUAL_BUCKET, key)) {
      const kept = JSON.parse(new TextDecoder().decode(await store.read(MANUAL_BUCKET, key)));
      return { pages: new Map(kept.pages), began: kept.began };
    }
  } catch (err) {
    console.error("[maintenance-manual-storage] hunt notes unreadable", manualId, err);
  }
  return { pages: new Map(), began: null };
}

/** Best effort: a page that could not be kept is only measured again. */
export async function saveHuntNotes(store: R2Client, manualId: string, notes: HuntNotes): Promise<void> {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify({ began: notes.began, pages: [...notes.pages] }));
    await store.put(MANUAL_BUCKET, huntNotesKey(manualId), bytes, "application/json", "private, no-store");
  } catch (err) {
    console.error("[maintenance-manual-storage] hunt notes not kept", manualId, err);
  }
}

/** R2 and the file link both need their keys; without them an upload must not pretend it worked. */
let storageEnabledForTests: boolean | null = null;

/** Tests only (same shape as catalog_routes' setCatalogStorageDepsForTests): answer the switch without R2 secrets. */
export function setManualStorageEnabledForTests(value: boolean | null): void {
  storageEnabledForTests = value;
}

export function isManualStorageEnabled(
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
): boolean {
  if (storageEnabledForTests != null) return storageEnabledForTests;
  return localFiles(env) || isR2PrivateLinksEnabled(env);
}

export function manualStorageOffMessage(): string {
  return "File storage is switched off. Please try again later.";
}

/** The one-time PUT link the app uploads to (same Content-Type header). */
export async function presignManualUpload(manualId: string): Promise<string> {
  if (localFiles()) return await privateFiles()!.link(manualFileKey(manualId));
  return await r2FromEnv().presignUpload(
    MANUAL_BUCKET,
    manualFileKey(manualId),
    "application/pdf",
    MANUAL_UPLOAD_LINK_SECONDS,
  );
}

export async function readManualFile(key: string): Promise<Uint8Array> {
  return await manualFiles().read(MANUAL_BUCKET, key);
}

/** One page of a stored book, without reading the whole book. */
export async function cutManualPage(key: string, pageNo: number): Promise<Uint8Array> {
  const store = manualFiles();
  const head = await store.head(MANUAL_BUCKET, key);
  if (!head) throw new Error("The manual's file is not in storage.");
  const cut = await storedPageCutter(
    { size: head.size, read: (from, to) => store.readRange(MANUAL_BUCKET, key, from, to) },
    () => store.read(MANUAL_BUCKET, key),
  );
  return await cut(pageNo);
}

export async function headManualFile(key: string): Promise<{ size: number; contentType: string | null } | null> {
  return await manualFiles().head(MANUAL_BUCKET, key);
}

export async function putManualPage(key: string, bytes: Uint8Array): Promise<void> {
  await manualFiles().put(MANUAL_BUCKET, key, bytes, "application/pdf", "private, no-store");
}

export async function sha256OfBytes(bytes: Uint8Array): Promise<string> {
  return await sha256Hex(bytes);
}

/** A short-lived link to a stored page, signed the way every other private file link in the app is signed. */
export async function manualPageLink(
  manualId: string,
  pageNo: number,
  opts: {
    secret?: string;
    supabaseUrl?: string;
    seconds?: number;
  } = {},
): Promise<string> {
  const secret = (opts.secret ?? Deno.env.get("FILE_LINK_SECRET") ?? "").trim();
  const supabaseUrl = (opts.supabaseUrl ?? Deno.env.get("SUPABASE_URL") ?? "").trim();
  if (!secret || !supabaseUrl) {
    throw new Error("File links are switched off: FILE_LINK_SECRET or SUPABASE_URL is missing.");
  }
  return await signFileLink({
    key: manualPagePdfKey(manualId, pageNo),
    secret,
    supabaseUrl,
    seconds: opts.seconds ?? MANUAL_PAGE_LINK_SECONDS,
  });
}

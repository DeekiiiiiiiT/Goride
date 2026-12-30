import { assert, assertEquals } from "jsr:@std/assert@1";
import { deleteOwnAccount } from "./accountDeletion.ts";
import { hashExplorerUser } from "./plugCore.ts";
import { deleteFilesOrKeep, retryFilesToDelete, sweepPhotosOfNobody } from "./filesToDelete.ts";
import { R2Client } from "./objectStorage/r2Client.ts";

type Row = Record<string, unknown>;
/** A tiny database: enough of the query builder for these steps. */
function fakeDb(tables: Record<string, Row[]>, rpc: Record<string, (args: Row) => unknown> = {}) {
  const from = (name: string) => {
    const has = (row: Row) => tests.every((t) => t(row)), tests: ((row: Row) => boolean)[] = []; let act: () => unknown = () => [], pick = "", span: [number, number] | null = null;
    tables[name] ||= [];
    const shown = () => { const rows = tables[name].filter(has).map((row) => { const [as, col] = pick.split(":"); return col ? { [as]: row[col] } : { ...row }; }); return span ? rows.slice(span[0], span[1] + 1) : rows; };
    const q: Row = {
      select: (cols: string) => { pick = cols; act = shown; return q; },
      eq: (k: string, v: unknown) => { tests.push((row) => row[k] === v); return q; }, not: (k: string) => { tests.push((row) => row[k] != null); return q; },
      order: () => q, limit: () => q, range: (a: number, b: number) => { span = [a, b]; return q; },
      upsert: (rows: Row[]) => { act = () => rows.forEach((row) => { if (!tables[name].some((had) => had.path === row.path)) tables[name].push({ tries: 0, ...row }); }); return q; },
      update: (patch: Row) => { act = () => tables[name].filter(has).forEach((row) => Object.assign(row, patch)); return q; },
      delete: () => { act = () => { tables[name] = tables[name].filter((row) => !has(row)); }; return q; },
      then: (done: (v: unknown) => void) => done({ data: act(), error: null }),
    };
    return q;
  };
  const call = (fn: string, args: Row = {}) => Promise.resolve({ data: rpc[fn]?.(args) ?? null, error: null });
  return { schema: () => ({ from, rpc: call }), rpc: call, auth: { admin: { updateUserById: () => Promise.resolve({ error: null }), signOut: () => Promise.resolve(), deleteUser: () => Promise.resolve({ error: null }) } } } as never;
}
const down = () => Promise.reject(new Error("R2 DELETE 503"));

Deno.test("deleting an account: its photos are found before the rows that hold them go, and one that won't go is kept for tonight", async () => {
  Deno.env.set("PLUG_USER_HASH_PEPPER", "test-pepper");
  const hash = await hashExplorerUser("u1", "test-pepper");
  const start = () => ({
    service_log: [{ user_id: "u1", receipt_path: "explorer/u1/receipt.jpg" }, { user_id: "u1", receipt_path: null }, { user_id: "u2", receipt_path: "explorer/u2/theirs.jpg" }] as Row[],
    place_evidence: [{ user_hash: hash, photo_path: "explorer/u1/place.jpg" }, { user_hash: hash, photo_path: "old-bucket/x.jpg" }, { user_hash: "other", photo_path: "explorer/u2/place.jpg" }] as Row[],
    file_to_delete: [] as Row[],
  });
  // The database step takes the service history with it, like the real one.
  const drop = (t: Record<string, Row[]>, deleted = true) => ({ delete_own_account: () => { if (deleted) t.service_log = t.service_log.filter((r) => r.user_id !== "u1"); return { deleted, blocker: deleted ? null : "last_plug_owner", files: [] }; } });
  const user = { id: "u1", user_metadata: {}, app_metadata: {} } as never;

  const t = start(), gone: string[] = [];
  assertEquals((await deleteOwnAccount(fakeDb(t, drop(t)), user, "token", { removeFiles: (keys) => { gone.push(...keys); return Promise.resolve(); } })).ok, true);
  assertEquals(gone.sort(), ["explorer/u1/place.jpg", "explorer/u1/receipt.jpg"]);
  assertEquals([t.file_to_delete.length, t.place_evidence.length], [0, 1]);

  const sick = start();
  assertEquals((await deleteOwnAccount(fakeDb(sick, drop(sick)), user, "token", { removeFiles: down })).ok, true);
  assertEquals(sick.file_to_delete.map((r) => [r.path, r.tries, r.last_error]).sort(), [["explorer/u1/place.jpg", 1, "R2 DELETE 503"], ["explorer/u1/receipt.jpg", 1, "R2 DELETE 503"]]);

  const kept = start(); let asked = 0;
  assertEquals((await deleteOwnAccount(fakeDb(kept, drop(kept, false)), user, "token", { removeFiles: () => { asked += 1; return Promise.resolve(); } })).ok, false);
  assertEquals([asked, kept.file_to_delete.length], [0, 0]);
});

Deno.test("the nightly try: gone ones leave the list, the rest stay, and a dry run touches nothing", async () => {
  const t = { file_to_delete: [{ path: "explorer/a/1.jpg", tries: 2 }, { path: "explorer/a/2.jpg", tries: 0 }] as Row[] }, db = fakeDb(t);
  assertEquals(await retryFilesToDelete(db, { dryRun: true, remove: down }), { waiting: 2, removed: 0, left: 2 });
  assertEquals(await retryFilesToDelete(db, { remove: ([key]) => (key.endsWith("1.jpg") ? down() : Promise.resolve()) }), { waiting: 2, removed: 1, left: 1 });
  assertEquals(t.file_to_delete.map((r) => [r.path, r.tries]), [["explorer/a/1.jpg", 3]]);
  assertEquals(await deleteFilesOrKeep(db, []), { removed: 0, left: 0 });
});

Deno.test("photos of nobody: only counted unless told to delete, never a new one, and it says where to go on", async () => {
  const now = Date.parse("2026-12-30T12:00:00Z"), page = (keys: [string, string][], more: boolean) => ({ keys: keys.map(([key, changed]) => ({ key, changed })), more });
  const list = (after?: string) => Promise.resolve(!after ? page([["explorer/a/old.jpg", "2026-12-01T00:00:00Z"], ["explorer/a/new.jpg", "2026-12-30T11:00:00Z"]], true) : page([["explorer/b/old.jpg", "2026-12-01T00:00:00Z"], ["evidence/z.jpg", "2026-12-01T00:00:00Z"]], true));
  const asked: unknown[] = [], gone: string[] = [], db = fakeDb({}, { photos_of_nobody: ({ p_paths }) => { asked.push(p_paths); return (p_paths as string[]).filter((p) => p.includes("/a/")).map((path) => ({ path })); } });
  const removeFile = (keys: string[]) => { gone.push(...keys); return Promise.resolve(); };
  assertEquals(await sweepPhotosOfNobody(db, { list, now, removeFile }), { looked: 4, ofNobody: 1, removed: 0, left: 1, next: "evidence/z.jpg" });
  assertEquals([asked, gone], [[["explorer/a/old.jpg"], ["explorer/b/old.jpg"]], []]);
  assertEquals((await sweepPhotosOfNobody(db, { list, now, removeFile, remove: true })).removed, 1); assertEquals(gone, ["explorer/a/old.jpg"]);
});

Deno.test("listing the file store: one signed ask, a folder at a time", async () => {
  let url = "";
  const r2 = new R2Client({ accountId: "acc", accessKeyId: "k", secretAccessKey: "s", publicBaseUrl: null }, ((u: string, init: RequestInit) => {
    url = u; assert(new Headers(init.headers).get("authorization")?.startsWith("AWS4-HMAC-SHA256"));
    return Promise.resolve(new Response("<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>explorer/a/1.jpg</Key><LastModified>2026-12-01T00:00:00.000Z</LastModified></Contents><Contents><Key>explorer/a/2.jpg</Key><LastModified>2026-12-02T00:00:00.000Z</LastModified></Contents></ListBucketResult>"));
  }) as typeof fetch);
  assertEquals(await r2.list("private", "explorer/", { after: "explorer/a/0.jpg" }), { keys: [{ key: "explorer/a/1.jpg", changed: "2026-12-01T00:00:00.000Z" }, { key: "explorer/a/2.jpg", changed: "2026-12-02T00:00:00.000Z" }], more: true });
  assert(url.endsWith("?list-type=2&max-keys=1000&prefix=explorer%2F&start-after=explorer%2Fa%2F0.jpg"), url);
});

/**
 * U1 (CR-07): the upload's one database call. When the page-queue step fails, the book must never be left at
 * "reading" with no page job (the Prado 2018 case: still reading since 1 Dec 22:14, nothing ever queued).
 *
 * deno test --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_uploaded_route.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { markManualUploaded, storedBookProblem, storedFileMatches, UPLOAD_NOT_QUEUED_REASON } from "./maintenance_manual_routes.ts";

const MANUAL = "239639f1-dc9f-440c-9758-35eea4272d3d";
const CAR_ADDED = "11111111-2222-4333-8444-555555555555";
const CAR_OTHER = "66666666-7777-4888-8999-000000000000";
const PAGES = [3, 406, 407];

type RpcCall = { name: string; args: Record<string, unknown> };
type UpdateCall = { table: string; values: Record<string, unknown>; filters: Array<[string, unknown]> };

/** A supabase-js double: answers the one RPC, and records every update the failure path makes. */
function fakeDb(opts: { queueFails: boolean; queued?: number }) {
  const rpcs: RpcCall[] = [];
  const updates: UpdateCall[] = [];
  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      rpcs.push({ name, args });
      return Promise.resolve(
        opts.queueFails
          ? { data: null, error: { message: "permission denied for function maintenance_manual_mark_uploaded" } }
          : { data: opts.queued ?? PAGES.length, error: null },
      );
    },
    from(table: string) {
      const call: UpdateCall = { table, values: {}, filters: [] };
      const api = {
        update(values: Record<string, unknown>) {
          call.values = values;
          updates.push(call);
          return api;
        },
        eq(column: string, value: unknown) {
          call.filters.push([column, value]);
          return api;
        },
      };
      return api;
    },
  } as unknown as SupabaseClient;
  return { client, rpcs, updates };
}

Deno.test("U1: marking a book uploaded queues its pages and stamps its cars in ONE database call", async () => {
  const { client, rpcs, updates } = fakeDb({ queueFails: false, queued: 3 });

  const queued = await markManualUploaded(client, {
    manualId: MANUAL,
    pages: PAGES,
    addedCarIds: [CAR_ADDED, CAR_OTHER],
  });

  assertEquals(queued, 3);
  // One call, and it carries all three facts: pages, the book, and the cars BU-ENG-36 stamps.
  assertEquals(rpcs.length, 1);
  assertEquals(rpcs[0].name, "maintenance_manual_mark_uploaded");
  assertEquals(rpcs[0].args.p_manual_id, MANUAL);
  assertEquals(rpcs[0].args.p_pages, PAGES);
  assertEquals(rpcs[0].args.p_added_car_ids, [CAR_ADDED, CAR_OTHER]);
  // Nothing else ran: there is no second call to lose.
  assertEquals(updates.length, 0);
});

Deno.test("U1: a failed page-queue step stops the book with a plain reason, never leaves it at reading with 0 jobs", async () => {
  const { client, rpcs, updates } = fakeDb({ queueFails: true });

  let threw = false;
  try {
    await markManualUploaded(client, { manualId: MANUAL, pages: PAGES, addedCarIds: [] });
  } catch {
    threw = true;
  }

  assert(threw, "the route must answer the failure, not pretend the upload was queued");
  assertEquals(rpcs.length, 1);
  // The book is not left claiming to be read: it is stopped, with words the screen shows as they are.
  assertEquals(updates.length, 1);
  assertEquals(updates[0].table, "maintenance_manual");
  assertEquals(updates[0].values.status, "stopped");
  assertEquals(updates[0].values.stop_reason, UPLOAD_NOT_QUEUED_REASON);
  // Only a book that still looks busy is touched.
  assertEquals(updates[0].filters.some(([column, value]) => column === "id" && value === MANUAL), true);
  assertEquals(updates[0].filters.some(([column, value]) => column === "status" && value === "reading"), true);
});

/**
 * R8-04 — what `/uploaded` checks the stored file against. A locked book (a Honda Fit) is stored as the light copy the
 * browser made, whose own SHA-256 came with the upload; every book uploaded so far is stored as the owner's own file,
 * which `file_sha256` holds. The check runs before any page is counted, so a wrong file is stopped, never read.
 */
Deno.test("R8-04: the stored file is checked against the light copy's hash when one came with the upload", () => {
  const ownerFile = "a".repeat(64);
  const copy = "b".repeat(64);

  // A locked book: the file in the bucket is the copy, and its own hash is what the upload sent.
  assertEquals(storedFileMatches({ file_sha256: ownerFile, stored_sha256: copy }, copy), true);
  // The locked original must not pass for the copy: it is the file the server cannot open.
  assertEquals(storedFileMatches({ file_sha256: ownerFile, stored_sha256: copy }, ownerFile), false);

  // Every book uploaded so far (all 564): no copy, so the owner's own file is what must be there.
  assertEquals(storedFileMatches({ file_sha256: ownerFile, stored_sha256: null }, ownerFile), true);
  assertEquals(storedFileMatches({ file_sha256: ownerFile, stored_sha256: null }, copy), false);
  assertEquals(storedFileMatches({ file_sha256: ownerFile }, ownerFile), true);

  // The browser's spelling (capitals, stray spaces) is the same file.
  assertEquals(storedFileMatches({ stored_sha256: ` ${copy.toUpperCase()} ` }, copy.toUpperCase()), true);

  // Nothing to compare against is never a match: the book is stopped with a plain reason instead of being read.
  assertEquals(storedFileMatches({}, ownerFile), false);
  assertEquals(storedFileMatches({ file_sha256: ownerFile }, ""), false);
});

/**
 * R9-1 — what `/uploaded` still checks, and what it no longer does. The bytes are read for the PDF magic and the file's
 * SHA-256; the page count is the one `upload-url` saved on the row, so a 479-page book is never opened again to count it.
 * `storedBookProblem` takes no PDF bytes, so it cannot parse the file: the count can only come from the row.
 */
Deno.test("R9-1: /uploaded keeps the file checks and takes the page count from the row", () => {
  const row = { file_sha256: "a".repeat(64), stored_sha256: null, page_count: 459 };

  // The good case: the copy the upload meant to store, and the count the row already carries.
  assertEquals(storedBookProblem({ row, actualSha: "a".repeat(64), magic: "application/pdf" }), null);

  // A locked book stored as its light copy is checked against that copy's hash, as before.
  assertEquals(
    storedBookProblem({
      row: { file_sha256: "a".repeat(64), stored_sha256: "b".repeat(64), page_count: 479 },
      actualSha: "b".repeat(64),
      magic: "application/pdf",
    }),
    null,
  );
  // A stored file whose hash differs from stored_sha256 / file_sha256 still stops the book.
  const wrong = storedBookProblem({ row, actualSha: "c".repeat(64), magic: "application/pdf" });
  assert(wrong?.includes("SHA-256") === true, `expected the hash reason, got ${wrong}`);
  // Still a PDF, as before.
  const notPdf = storedBookProblem({ row, actualSha: "a".repeat(64), magic: "image/png" });
  assert(notPdf?.includes("not a PDF") === true, `expected the PDF reason, got ${notPdf}`);
  // A row saved without a count is stopped with plain words: the count is never guessed, and never counted here.
  const noCount = storedBookProblem({ row: { ...row, page_count: null }, actualSha: "a".repeat(64), magic: "application/pdf" });
  assert(noCount?.includes("without a page count") === true, `expected the page-count reason, got ${noCount}`);
  // The cap that `countPdfPages` used to enforce is still enforced, from the row's own figure.
  const tooMany = storedBookProblem({ row: { ...row, page_count: 4001 }, actualSha: "a".repeat(64), magic: "application/pdf" });
  assert(tooMany?.includes("more than a manual should") === true, `expected the page-cap reason, got ${tooMany}`);
});

Deno.test("R9-1: /uploaded no longer parses the whole book to count its pages", async () => {
  // The route module must not reach for the page counter at all: the read above is for bytes/R2 only (magic + SHA-256).
  const source = await Deno.readTextFile(new URL("./maintenance_manual_routes.ts", import.meta.url));
  assert(!/countPdfPages/.test(source), "the uploaded route must take the page count from the row, never count the PDF");
});

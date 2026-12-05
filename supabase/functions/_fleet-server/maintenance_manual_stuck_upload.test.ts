/**
 * BU-ENG-66 — a book still "reading" five minutes after it was saved with no page job is an upload that never finished.
 *
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_stuck_upload.test.ts
 */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { stuckUpload } from "./maintenance_manual_routes.ts";

const now = Date.parse("2026-12-01T20:10:00Z");

Deno.test("BU-ENG-66: 0 page jobs five minutes after saving is stuck", () => {
  assertEquals(stuckUpload("reading", "2026-12-01T20:04:59Z", 0, now), true);
  // Under five minutes a normal upload is still "reading", never called stuck.
  assertEquals(stuckUpload("reading", "2026-12-01T20:05:01Z", 0, now), false);
});

Deno.test("BU-ENG-66: a page job, another status, or no date is never stuck", () => {
  assertEquals(stuckUpload("reading", "2026-12-01T19:00:00Z", 1, now), false);
  assertEquals(stuckUpload("waiting_check", "2026-12-01T19:00:00Z", 0, now), false);
  assertEquals(stuckUpload("stopped", "2026-12-01T19:00:00Z", 0, now), false);
  assertEquals(stuckUpload("reading", null, 0, now), false);
  assert(stuckUpload("reading", "2026-11-01T00:00:00Z", 0));
});

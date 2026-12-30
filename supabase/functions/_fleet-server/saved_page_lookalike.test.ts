/**
 * A lookalike name's whole trip: the sorter asks, the owner says No, and the row goes back to be sorted on its own.
 * deno test --no-check --allow-read --allow-env supabase/functions/_fleet-server/saved_page_lookalike.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sortSavedPage } from "./saved_page_auto_sort_run.ts";
import { answerQuestion } from "./saved_page_row_answer_routes.ts";

const KEY = "FILTEROILCONTROLVALVE";

function pageRow() {
  return {
    id: "page-1", vehicle_catalog_id: "car-1", domain: "example.test", source_url: "https://example.test/p", status: "done",
    result: {
      counts: {}, skipped: 0,
      rows: [{
        lineNo: 2, partType: "Oil control valve filter", place: null, number: "99999-Z0601", dates: null, group: "not_roam_type",
        reason: null, jobId: null, groupLine: "15678A - FILTER, OIL CONTROL VALVE", lineText: "99999-Z0601", phraseKey: KEY,
        suggestion: KEY, numberOk: true, datesOk: true, readsAgree: true,
      }],
      suggestions: [{ key: KEY, status: "open", kind: "new", name: "Oil control valve filter", rowCount: 1 }],
    } as Record<string, any>,
  };
}

function fakeDb(page: ReturnType<typeof pageRow>) {
  const rpcs: string[] = [];
  const db = {
    rpc: (name: string) => { rpcs.push(name); return Promise.resolve({ data: null, error: null }); },
    from: (table: string) => {
      const rows = table === "research_saved_page" ? [page]
        : table === "maintenance_service_categories"
        ? [{ id: "t-oil", name: "Oil filter", position_scheme: "none", kind: "component", is_part: true, part_type_status: "active", parent_id: "g-1" }]
        : [];
      const q: Record<string, any> = {};
      for (const m of ["select", "eq", "in", "not", "is", "order", "limit", "range", "filter", "contains"]) q[m] = () => q;
      q.update = (change: Record<string, any>) => { if (table === "research_saved_page") Object.assign(page, structuredClone(change)); return q; };
      q.maybeSingle = () => Promise.resolve({ data: rows[0] ? structuredClone(rows[0]) : null, error: null });
      q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok, bad);
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, rpcs };
}

Deno.test("a lookalike is held with a question and nothing is saved; No sends it back as its own part", async () => {
  const page = pageRow();
  const { db, rpcs } = fakeDb(page);
  await sortSavedPage(db, "page-1", { allowAi: false });
  const asked = page.result.rows[0];
  assertEquals([asked.group, asked.question.kind, asked.question.typeNames], ["held", "wording", ["Oil filter"]]);
  assertEquals([page.result.suggestions[0].status, page.result.counts.held], ["asked", 1]);
  assertEquals(rpcs, [], "no part, part type or answer is written");

  const out = await answerQuestion(db, { pageId: "page-1", lineNo: 2, body: { yes: false }, actor: "owner" });
  assertEquals(out.kind, "done");
  const row = page.result.rows[0];
  assertEquals([row.group, row.question, row.notTypeId], ["not_roam_type", null, "t-oil"]);
  assertEquals(page.result.suggestions[0].status, "waiting");
  assertEquals(rpcs, []);

  // Sorted again (no AI here): it stays waiting for its own answer and is not asked twice.
  await sortSavedPage(db, "page-1", { allowAi: false });
  assertEquals([page.result.rows[0].group, page.result.suggestions[0].status], ["not_roam_type", "waiting"]);
});

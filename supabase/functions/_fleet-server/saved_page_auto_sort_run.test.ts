/**
 * The worker's idle-path name sort (sortWaitingNames). Fake database, fake page sorter.
 * deno test --no-check --allow-read --allow-env supabase/functions/_fleet-server/saved_page_auto_sort_run.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sortWaitingNames } from "./saved_page_auto_sort_run.ts";

/** Every query resolves to the rows given for its table; filters are accepted and ignored. */
function fakeDb(tables: Record<string, unknown[]>, spend = 0): SupabaseClient {
  const query = (table: string) => {
    const rows = tables[table] ?? [];
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "order", "limit", "filter"]) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null });
    q.single = () => Promise.resolve({ data: rows[0] ?? null, error: null });
    q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(ok, bad);
    return q;
  };
  return { from: query, rpc: () => Promise.resolve({ data: spend, error: null }) } as unknown as SupabaseClient;
}

Deno.test("2 Dec: the AI slot goes to the oldest page that has a name for it, not a stuck older page", async () => {
  const db = fakeDb({
    research_saved_page: [
      { id: "stuck-26-nov", created_at: "2026-11-26T17:03:40Z", result: {} },
      { id: "relay-page-2-dec", created_at: "2026-12-02T04:52:38Z", result: {} },
      { id: "later-page", created_at: "2026-12-02T05:00:00Z", result: {} },
    ],
    catalog_research_settings: [{ daily_spend_usd: 1.35 }],
  });
  const calls: Array<{ id: string; allowAi: boolean }> = [];
  const out = await sortWaitingNames(db, {
    now: () => new Date("2026-12-02T06:00:00Z"),
    sortAi: () => Promise.resolve([]),
    sortPage: (_s, id, opts) => {
      calls.push({ id, allowAi: opts.allowAi });
      // The stuck page has no name the AI could decide, so it never uses the slot.
      const aiCalled = opts.allowAi && id !== "stuck-26-nov";
      return Promise.resolve({ pageId: id, decided: 0, open: aiCalled ? 52 : 0, aiCalled, saved: 0 });
    },
  });
  assertEquals(calls, [
    { id: "stuck-26-nov", allowAi: true },
    { id: "relay-page-2-dec", allowAi: true },
    { id: "later-page", allowAi: false },
  ]);
  assertEquals(out, { sorted: "relay-page-2-dec", pages: 3 });
});

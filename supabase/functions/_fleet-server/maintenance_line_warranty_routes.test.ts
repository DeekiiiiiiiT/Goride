import { assertEquals } from "jsr:@std/assert@1";
import { attachWarrantyClaims, readMonths, readOutcome, warrantyRpcError } from "./maintenance_line_warranty_routes.ts";

Deno.test("readMonths: null removes, 1–240 whole months", () => {
  assertEquals(readMonths(null), { ok: true, months: null });
  assertEquals(readMonths(""), { ok: false });
  assertEquals(readMonths(undefined), { ok: false });
  assertEquals(readMonths(12), { ok: true, months: 12 });
  assertEquals(readMonths("18"), { ok: true, months: 18 });
  assertEquals(readMonths(0), { ok: false });
  assertEquals(readMonths(241), { ok: false });
  assertEquals(readMonths(1.5), { ok: false });
});

Deno.test("readOutcome: only the four answers", () => {
  assertEquals(readOutcome("replaced_free"), "replaced_free");
  assertEquals(readOutcome("credited"), null);
});

Deno.test("RPC refusals read as plain words", () => {
  assertEquals(warrantyRpcError("ERROR: line_not_found")?.status, 404);
  assertEquals(warrantyRpcError("warranty_invalid")?.code, "warranty_invalid");
  assertEquals(warrantyRpcError("something else"), null);
});

Deno.test("attachWarrantyClaims: org-scoped, one query by line ids, marks both jobs", async () => {
  const L1 = "11111111-1111-4111-8111-111111111111";
  const L2 = "22222222-2222-4222-8222-222222222222";
  const calls: Array<{ table: string; filters: string[] }> = [];
  const builder = (table: string, rows: unknown[]) => {
    const filters: string[] = [];
    calls.push({ table, filters });
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "in", "limit"]) {
      b[m] = (...args: unknown[]) => {
        filters.push(`${m}:${JSON.stringify(args)}`);
        return b;
      };
    }
    b.then = (res: (v: unknown) => void) => res({ data: rows, error: null });
    return b;
  };
  const supabase = {
    from: (table: string) =>
      builder(table, table === "part_warranty_claim"
        ? [{ id: "c1", original_line_id: L1, replacement_line_id: L2, claimed_on: "2026-12-12", outcome: "replaced_free", notes: null }]
        : []),
  };
  const rows = [
    { line_id: L1, performed_at_date: "2026-03-10" },
    { line_id: L2, performed_at_date: "2026-12-09" },
  ];
  // deno-lint-ignore no-explicit-any
  const out = await attachWarrantyClaims(supabase as any, "org-1", rows);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].filters.some((f) => f.startsWith(`eq:["organization_id","org-1"]`)), true);
  assertEquals((out[0].warranty_claim as { outcome: string }).outcome, "replaced_free");
  assertEquals((out[1].warranty_replacement_for as { originalDate: string }).originalDate, "2026-03-10");
});

Deno.test("attachWarrantyClaims: a failed lookup leaves the rows as they were", async () => {
  const L1 = "11111111-1111-4111-8111-111111111111";
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "or", "in", "limit"]) b[m] = () => b;
  b.then = (res: (v: unknown) => void) => res({ data: null, error: { message: "schema cache" } });
  const rows = [{ line_id: L1, performed_at_date: "2026-03-10" }];
  // deno-lint-ignore no-explicit-any
  const out = await attachWarrantyClaims({ from: () => b } as any, "org-1", rows);
  assertEquals(out, rows);
});

import { assertEquals } from "jsr:@std/assert@1";
import { rowToProgram } from "./jaa_program_store.ts";

Deno.test("rowToProgram keeps the shape the KV rows had", () => {
  const p = rowToProgram({
    id: "p1", code: "00002920", display_name: "DIGITAL GOODYS", mode: "roam_managed", organization_id: null,
    card_fee_to_fleet: "1500.00", status: "paused", created_at: "2026-11-01T12:00:00+00:00", updated_at: "2026-11-02T12:00:00+00:00",
  });
  assertEquals(p, {
    id: "p1", companyCode: "00002920", displayName: "DIGITAL GOODYS", mode: "roam_managed", organizationId: null,
    cardFeeToFleet: 1500, status: "paused", createdAt: "2026-11-01T12:00:00+00:00", updatedAt: "2026-11-02T12:00:00+00:00",
  });
});

Deno.test("rowToProgram: unknown mode/status fall back, empty company is null, no fee is null", () => {
  const p = rowToProgram({
    id: "p2", code: "1", display_name: "x", mode: "odd", organization_id: "", card_fee_to_fleet: null,
    status: "odd", created_at: "a", updated_at: "b",
  });
  assertEquals([p.mode, p.status, p.organizationId, p.cardFeeToFleet], ["roam_managed", "active", null, null]);
});

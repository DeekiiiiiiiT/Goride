// Inbox job list: every job that needs the owner is listed, so the filters match the summary cards.
import { assertEquals } from "jsr:@std/assert";
import { mergeJobLists } from "./catalog_research_routes.ts";
Deno.test("needs-you jobs always kept, no duplicates, newest first", () => {
  const nu = [{ id: "a", updated_at: "2026-01-01" }, { id: "b", updated_at: "2026-03-01" }];
  const rest = [{ id: "c", updated_at: "2026-02-01" }, { id: "a", updated_at: "2026-01-01" }];
  assertEquals(mergeJobLists(nu, rest).map((j) => j.id), ["b", "c", "a"]);
});
Deno.test("list stays at max; needs-you jobs are never pushed out", () => {
  const nu = [{ id: "n1", updated_at: "2026-01-01" }];
  const rest = [{ id: "r1", updated_at: "2026-05-01" }, { id: "r2", updated_at: "2026-04-01" }];
  assertEquals(mergeJobLists(nu, rest, 2).map((j) => j.id), ["r1", "n1"]);
});

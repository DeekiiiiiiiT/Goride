import { assertEquals } from "jsr:@std/assert@1";
import { finalizeJobTakesFreshNumbers } from "./fuel_finalize_retry.ts";

const NOW = Date.parse("2026-12-29T15:28:00Z");
const takes = (state: string, updated_at?: string) => finalizeJobTakesFreshNumbers({ state, updated_at }, NOW);

Deno.test("a failed, waiting or dead try takes the current numbers", () => {
  assertEquals(takes("failed", "2026-12-29T14:59:00Z"), true);
  assertEquals(takes("queued", "2026-12-29T15:27:59Z"), true);
  assertEquals(takes("running", "2026-12-29T15:20:00Z"), true);
});
Deno.test("a try that is running, or done, keeps its own", () => {
  assertEquals(takes("running", "2026-12-29T15:27:30Z"), false);
  assertEquals(takes("running"), false);
  assertEquals(takes("succeeded", "2026-12-29T14:59:00Z"), false);
});

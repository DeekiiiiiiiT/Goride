import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AiAllowanceError } from "./ai_blocked.ts";
import { type PaperReaderDeps, runServicePaperReader } from "./service_paper_reader.ts";

function harness(reason: "allowance_day" | "allowance_month") {
  const log: unknown[] = [];
  let who: unknown;
  const deps = {
    claim: () => Promise.resolve([{ paper_id: "p1", organization_id: "zz-org", attempts: 3 }]),
    finish: (id: string, outcome: string | null) => Promise.resolve(void log.push(["finish", id, outcome])),
    postpone: (id: string, retryAt: string) => Promise.resolve(void log.push(["postpone", id, retryAt])),
    loadPaper: () => Promise.resolve({ id: "p1", status: "sent", read_status: "waiting", organization_id: "zz-org", sent_by_user_id: "zz-user" }),
    loadPages: () => Promise.resolve([{ kind: "page", page_no: 1, file_url: "x" }]),
    openPage: () => Promise.resolve({ base64: "AA==", mime: "image/jpeg" }),
    savePaper: (_id: string, row: Record<string, unknown>) => Promise.resolve(void log.push(["save", row.read_error])),
    read: (_pages: unknown, w: unknown) => {
      who = w;
      return Promise.reject(new AiAllowanceError("openai", reason, "2026-12-29T05:00:00.000Z"));
    },
    now: () => new Date("2026-12-28T12:00:00Z"),
  } as unknown as PaperReaderDeps;
  return { deps, log, who: () => who };
}

Deno.test("a service paper waits when today's share is used, even on its last try", async () => {
  const h = harness("allowance_day");
  assertEquals((await runServicePaperReader(h.deps)).waiting, 1);
  assertEquals(h.log, [["postpone", "p1", "2026-12-29T05:00:00.000Z"]]);
  assertEquals(h.who(), { for: "fleet", userId: "zz-user", orgId: "zz-org" });
});

Deno.test("a service paper is typed in when the month is used", async () => {
  const h = harness("allowance_month");
  assertEquals((await runServicePaperReader(h.deps)).needsLook, 1);
  assertEquals(h.log, [["save", "This month's photo reading is used up. Type it in."], ["finish", "p1", "needs_look"]]);
});

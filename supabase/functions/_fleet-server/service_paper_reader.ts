/**
 * Scan service papers — the reader job (docs/service-papers-scan-plan.md, Step 2).
 *
 * Runs every 5 minutes (cron "service-paper-read" → POST fleet-ops/service-papers/read/run) and right after a
 * paper is sent. For each due paper in fleet.service_paper_read_queue: open its pages, read them once with
 * readPaperPages, store what was read (never guessing), flag what a person must look at, and move the paper to
 * "to check". A paper the reader can't read still goes to Fleet, marked "Needs a look", so it is typed in by hand.
 *
 * Everything that touches the network or the database is passed in, so the job is tested without either.
 */
import type { AiCaller } from "./ai_allowance.ts";
import { ProviderBlockedError } from "./ai_blocked.ts";
import type { PaperRead } from "./service_paper_read.ts";
import { lineRowsFromRead, paperFlags, rowFromRead } from "./service_papers_core.ts";

type Rec = Record<string, unknown>;

export interface PaperReaderDeps {
  claim: (limit: number) => Promise<Array<{ paper_id: string; organization_id: string | null; attempts: number }>>;
  finish: (id: string, outcome: "read" | "needs_look" | "gone" | null, lastError: string | null, retryAt: string | null) => Promise<void>;
  /** Wait until `retryAt` without using up one of the three tries. */
  postpone: (id: string, retryAt: string, why: string) => Promise<void>;
  loadPaper: (id: string) => Promise<Rec | null>;
  /** The paper's photos in page order (the mileage photo last). */
  loadPages: (id: string) => Promise<Array<{ file_url: string; kind: string; page_no: number }>>;
  /** The car's plate, for the "not this driver's car" check. */
  carPlate: (vehicleId: string) => Promise<string | null>;
  /** Another live paper of the same company with this fingerprint (never this one), or null. */
  findTwin: (orgId: string, fingerprint: string, paperId: string) => Promise<string | null>;
  /** Writes the paper's columns. Only while the paper is still waiting for its read. */
  savePaper: (id: string, patch: Rec) => Promise<void>;
  /** Replaces the read lines, unless a person already changed one. */
  saveLines: (id: string, rows: Rec[]) => Promise<void>;
  /** Page bytes, base64, with their type. Throws when the page can't be opened. */
  openPage: (url: string) => Promise<{ base64: string; mime: string }>;
  read: (pages: Array<{ base64: string; mime: string }>, who: AiCaller) => Promise<PaperRead>;
  now: () => Date;
}

export interface PaperReaderRun {
  claimed: number;
  read: number;
  needsLook: number;
  retry: number;
  /** Put off until the share starts again. */
  waiting: number;
  gone: number;
}

const RETRY_MINUTES = [10, 30, 120];
/** After this many failed tries the paper goes to Fleet as "Needs a look". */
export const GIVE_UP_AFTER = 3;
/** One read sends at most this many photos (a long job card is still one paper). */
export const MAX_PAGES_PER_READ = 12;
const READABLE = new Set(["sent", "to_check", "needs_page"]);

export async function runServicePaperReader(deps: PaperReaderDeps, limit = 4): Promise<PaperReaderRun> {
  const out: PaperReaderRun = { claimed: 0, read: 0, needsLook: 0, retry: 0, waiting: 0, gone: 0 };
  const due = await deps.claim(limit);
  out.claimed = due.length;

  for (const job of due) {
    const nowIso = deps.now().toISOString();
    const paper = await deps.loadPaper(job.paper_id);
    // Gone, already checked by Fleet, or someone typed it in meanwhile: nothing to read.
    if (!paper || !READABLE.has(String(paper.status)) || paper.read_status !== "waiting") {
      await deps.finish(job.paper_id, "gone", null, null);
      out.gone++;
      continue;
    }
    const toCheck = paper.status === "sent" ? { status: "to_check" } : {};

    const pages = (await deps.loadPages(job.paper_id))
      .filter((p) => p.kind === "page")
      .sort((a, b) => a.page_no - b.page_no)
      .slice(0, MAX_PAGES_PER_READ);
    if (!pages.length) {
      await deps.savePaper(job.paper_id, { ...toCheck, read_status: "needs_look", read_error: "No photo of the paper" });
      await deps.finish(job.paper_id, "needs_look", "no pages", null);
      out.needsLook++;
      continue;
    }

    try {
      const opened = [];
      for (const p of pages) opened.push(await deps.openPage(p.file_url));
      const orgId = String(paper.organization_id ?? job.organization_id ?? "");
      const read = await deps.read(opened, { for: "fleet", userId: paper.sent_by_user_id ? String(paper.sent_by_user_id) : undefined, orgId: orgId || null });
      const fingerprintRow = rowFromRead(read, [], nowIso);
      const fp = fingerprintRow.fingerprint as string | null;
      const twin = fp && orgId ? await deps.findTwin(orgId, fp, job.paper_id) : null;
      const plate = paper.vehicle_id ? await deps.carPlate(String(paper.vehicle_id)) : null;
      const row = rowFromRead(read, paperFlags(read, paper, plate, twin), nowIso);
      await deps.savePaper(job.paper_id, { ...row, ...toCheck, duplicate_of: twin });
      await deps.saveLines(job.paper_id, lineRowsFromRead(job.paper_id, read));
      const outcome = row.read_status === "read" ? "read" : "needs_look";
      await deps.finish(job.paper_id, outcome, null, null);
      if (outcome === "read") out.read++;
      else out.needsLook++;
    } catch (e) {
      const monthUsed = e instanceof ProviderBlockedError && e.monthUsed;
      if (e instanceof ProviderBlockedError && e.retryAt && !monthUsed) {
        await deps.postpone(job.paper_id, e.retryAt, e.message);
        out.waiting++;
        continue;
      }
      const detail = (e instanceof Error ? e.message : String(e)).slice(0, 400);
      if (monthUsed || job.attempts >= GIVE_UP_AFTER) {
        await deps.savePaper(job.paper_id, {
          ...toCheck,
          read_status: "needs_look",
          read_error: monthUsed ? "This month's photo reading is used up. Type it in." : "Couldn't read the photos. Type it in.",
        });
        await deps.finish(job.paper_id, "needs_look", detail, null);
        out.needsLook++;
      } else {
        const minutes = RETRY_MINUTES[Math.min(job.attempts - 1, RETRY_MINUTES.length - 1)] ?? 30;
        const retryAt = new Date(deps.now().getTime() + minutes * 60_000).toISOString();
        await deps.finish(job.paper_id, null, detail, retryAt);
        out.retry++;
      }
    }
  }
  return out;
}

/**
 * Fuel log offline-first — S6 photo reader (docs/fuel-log-offline-first-audit.md).
 *
 * Runs every 10 minutes (fleet-fuel-cron job "photo-read" → POST /fuel/photo-read/run).
 * For each due fill in fleet.fuel_photo_read_queue: open the stored pump photo (and the
 * odometer photo when the fill has no reading), read total / litres / odometer, and write
 * the result onto the fill with applyPhotoRead (ready for review, or Needs a look).
 *
 * Readers are passed in, so the job is tested without network calls.
 */
import {
  applyPhotoRead,
  captureIdOf,
  markNeedsLook,
  odometerPhotoUrlOf,
  photoReadAttemptFailed,
  pumpPhotoUrlOf,
  PHOTO_READ_WAITING,
  type PhotoReadResult,
} from "./fuel_offline_fill.ts";
import type { AiCaller } from "./ai_allowance.ts";
import { MONTH_USED_REASON, ProviderBlockedError } from "./ai_blocked.ts";
import { decimalPointReason, placeDecimalPoint } from "./fuel_decimal_point.ts";
import { intakeIdOfJob, runSplitIntakeJob, type SplitIntakeJobDeps } from "./fuel_split_intake.ts";

type Rec = Record<string, unknown>;

export interface PhotoReaderDeps {
  claim: (limit: number) => Promise<Array<{ transaction_id: string; organization_id: string | null; attempts: number; user_id?: string | null }>>;
  finish: (id: string, outcome: "read" | "needs_look" | "gone" | null, lastError: string | null, retryAt: string | null) => Promise<void>;
  /** Wait until `retryAt` without using up one of the three tries (the share for the day is used). */
  postpone: (id: string, retryAt: string, why: string) => Promise<void>;
  loadFill: (id: string) => Promise<Rec | null>;
  saveFill: (fill: Rec) => Promise<void>;
  /** Photo bytes as a data URL (data:image/jpeg;base64,...). Throws when it can't be opened. */
  openPhoto: (url: string) => Promise<string>;
  readPump: (dataUrl: string, who: AiCaller) => Promise<{ amount: number | null; liters: number | null; odometer: number | null }>;
  readOdometer: (dataUrl: string, who: AiCaller) => Promise<number | null>;
  now: () => Date;
  /** The car's tank in litres, for putting a lost decimal point back. Optional: tests may leave it out. */
  tankCapacity?: (vehicleId: string) => Promise<number | null>;
  /**
   * Price check on a just-read fill (fuel_auto_approve.ts priceOutOfLine): a plain reason when the
   * total ÷ litres doesn't look like a real fuel price, else null. Optional: tests may leave it out.
   */
  priceCheck?: (fill: Rec) => Promise<string | null>;
  /** Clean fills approve themselves (fuel_auto_approve.ts). Optional: tests may leave it out. */
  autoApprove?: (fill: Rec) => Promise<"approved" | "kept" | "skipped">;
  /**
   * Driver offline P0.5: pending Gas Card + Cash intakes (job id "split:<id>"). The reader reads
   * the pump photo and only then creates both halves. Optional: without it such jobs are left.
   */
  splitIntake?: Omit<SplitIntakeJobDeps, "openPhoto" | "readPump" | "now">;
}

export interface PhotoReaderRun {
  claimed: number;
  read: number;
  needsLook: number;
  retry: number;
  /** Put off until the share starts again. */
  waiting: number;
  gone: number;
  autoApproved: number;
}

const RETRY_MINUTES = [10, 30, 120];

export async function runFuelPhotoReader(deps: PhotoReaderDeps, limit = 5): Promise<PhotoReaderRun> {
  const out: PhotoReaderRun = { claimed: 0, read: 0, needsLook: 0, retry: 0, waiting: 0, gone: 0, autoApproved: 0 };
  const due = await deps.claim(limit);
  out.claimed = due.length;

  for (const job of due) {
    const intakeId = intakeIdOfJob(job.transaction_id);
    if (intakeId) {
      if (!deps.splitIntake) {
        // Not wired in this run: try again later rather than dropping the fill.
        await deps.finish(job.transaction_id, null, "split reader not available", new Date(deps.now().getTime() + 30 * 60_000).toISOString());
        out.retry++;
        continue;
      }
      try {
        const r = await runSplitIntakeJob(intakeId, job.attempts, {
          ...deps.splitIntake,
          openPhoto: deps.openPhoto,
          readPump: deps.readPump,
          now: deps.now,
        });
        if (r.postpone && r.retryAt) {
          await deps.postpone(job.transaction_id, r.retryAt, r.error ?? "");
          out.waiting++;
          continue;
        }
        await deps.finish(job.transaction_id, r.outcome, r.error, r.retryAt);
        if (r.outcome === "read") out.read++;
        else if (r.outcome === "needs_look") out.needsLook++;
        else if (r.outcome === "gone") out.gone++;
        else out.retry++;
      } catch (e) {
        // The intake table or the review save failed: the job comes back in 15 minutes (claim).
        console.warn("[photo-read] split intake failed", job.transaction_id, e instanceof Error ? e.message : e);
        out.retry++;
      }
      continue;
    }
    const nowIso = deps.now().toISOString();
    const fill = await deps.loadFill(job.transaction_id);
    const status = String((fill?.metadata as Rec | undefined)?.photoReadStatus ?? "");
    // Deleted, already finished, or someone typed the numbers in meanwhile: nothing to read.
    if (!fill || !captureIdOf(fill) || status !== PHOTO_READ_WAITING) {
      await deps.finish(job.transaction_id, "gone", null, null);
      out.gone++;
      continue;
    }

    const pumpUrl = pumpPhotoUrlOf(fill);
    if (!pumpUrl) {
      const failed = photoReadAttemptFailed(fill, "No pump photo on this fill", 99, nowIso);
      await deps.saveFill(failed.tx);
      await deps.finish(job.transaction_id, "needs_look", "no pump photo", null);
      out.needsLook++;
      continue;
    }

    const who: AiCaller = { for: "fleet", userId: job.user_id ?? undefined, orgId: job.organization_id };
    try {
      const pump = await deps.readPump(await deps.openPhoto(pumpUrl), who);
      let odometer = pump.odometer;
      const hasReading = Number(fill.odometer) > 0;
      const odoUrl = odometerPhotoUrlOf(fill);
      if (!hasReading && odoUrl) {
        try {
          odometer = await deps.readOdometer(await deps.openPhoto(odoUrl), who);
        } catch (e) {
          // Out of reads for today: the whole fill waits, so its odometer isn't lost.
          if (e instanceof ProviderBlockedError && e.retryAt && !e.monthUsed) throw e;
          // The pump numbers are still useful; the owner sees the odometer missing.
        }
      }
      // Only when both numbers come off this photo: a typed total or litres is never second-guessed.
      const typed = Number(fill.amount) || Number((fill.metadata as Rec | undefined)?.fuelVolume) || Number(fill.quantity);
      const tank = !typed && deps.tankCapacity && fill.vehicleId
        ? await deps.tankCapacity(String(fill.vehicleId)).catch(() => null)
        : null;
      const placed = typed ? { ...pump, moved: false } : placeDecimalPoint(pump.amount, pump.liters, tank);
      const read: PhotoReadResult = { amount: placed.amount, liters: placed.liters, odometer };
      let next = applyPhotoRead(fill, read, nowIso);
      if (placed.moved) {
        const flagged = markNeedsLook(next, decimalPointReason(pump, placed), nowIso);
        // Same flag as a price that is out of line: Fleet shows the numbers with Edit beside them.
        next = { ...flagged, metadata: { ...(flagged.metadata as Rec), priceOutOfLine: true, decimalPointMoved: { amount: pump.amount, liters: pump.liters } } };
      }
      // A misread total or litres (a lost digit or decimal point) gives a price no pump charges:
      // Needs a look, where the owner types the right numbers, never "Read clearly".
      if ((next.metadata as Rec).photoReadStatus === "read" && deps.priceCheck) {
        // A failed check must not count as an unreadable photo (that re-reads it): no flag then.
        const why = await deps.priceCheck(next).catch((e) => {
          console.warn("[photo-read] price check failed", job.transaction_id, e instanceof Error ? e.message : e);
          return null;
        });
        if (why) {
          const flagged = markNeedsLook(next, why, nowIso);
          next = { ...flagged, metadata: { ...(flagged.metadata as Rec), priceOutOfLine: true } };
        }
      }
      await deps.saveFill(next);
      const outcome = (next.metadata as Rec).photoReadStatus === "read" ? "read" : "needs_look";
      await deps.finish(job.transaction_id, outcome, null, null);
      if (outcome === "read") out.read++;
      else out.needsLook++;
      if (outcome === "read" && deps.autoApprove) {
        try {
          if ((await deps.autoApprove(next)) === "approved") out.autoApproved++;
        } catch (e) {
          // The fill stays Pending in the Review Queue; the owner approves it by hand.
          console.warn("[photo-read] auto-approve failed", job.transaction_id, e instanceof Error ? e.message : e);
        }
      }
    } catch (e) {
      if (e instanceof ProviderBlockedError && e.monthUsed) {
        await deps.saveFill(markNeedsLook(fill, MONTH_USED_REASON, nowIso));
        await deps.finish(job.transaction_id, "needs_look", e.message, null);
        out.needsLook++;
        continue;
      }
      if (e instanceof ProviderBlockedError && e.retryAt) {
        await deps.postpone(job.transaction_id, e.retryAt, e.message);
        out.waiting++;
        continue;
      }
      const reason = "Couldn't read the photos";
      const detail = e instanceof Error ? e.message : String(e);
      const failed = photoReadAttemptFailed(fill, reason, job.attempts, nowIso);
      await deps.saveFill(failed.tx);
      if (failed.giveUp) {
        await deps.finish(job.transaction_id, "needs_look", detail, null);
        out.needsLook++;
      } else {
        const minutes = RETRY_MINUTES[Math.min(job.attempts - 1, RETRY_MINUTES.length - 1)] ?? 30;
        const retryAt = new Date(deps.now().getTime() + minutes * 60_000).toISOString();
        await deps.finish(job.transaction_id, null, detail, retryAt);
        out.retry++;
      }
    }
  }
  return out;
}

/** Bytes → data URL without blowing the call stack on big photos. */
export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const size = 0x8000;
  for (let i = 0; i < bytes.length; i += size) {
    binary += String.fromCharCode(...bytes.subarray(i, i + size));
  }
  return `data:${mime || "image/jpeg"};base64,${btoa(binary)}`;
}

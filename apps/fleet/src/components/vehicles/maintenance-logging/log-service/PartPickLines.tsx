/**
 * LC-21: "Part: Interstate NS60L · Added by you" + the grey "Not what Toyota lists (…)" line (review + history).
 * Owner 12 Dec: when the part's size reads as different from the car maker's, an amber "Different size" box with
 * both sizes and the reason replaces the grey line.
 */
import React from "react";
import { LS, LT } from "./logServiceStitch";
import { partPickLabel, type PartPick } from "./partPick";
import { differentSizeText, makerFromNotListed, pickSizeCheck, sizeReasonLabel } from "./partSize";

export function DifferentSizeChip({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 ${className}`}
      data-testid="chip-different-size"
    >
      <span className="material-symbols-outlined text-[14px]" aria-hidden>
        straighten
      </span>
      Different size
    </span>
  );
}

/** "Right size not available" / the "Other" note — or null when no reason was given. */
export function sizeReasonText(pick: PartPick): string | null {
  const label = sizeReasonLabel(pick.sizeReason);
  if (!label) return null;
  return pick.sizeReason === "other" && pick.sizeNote ? pick.sizeNote : label;
}

export function PartPickLines({ pick, className = "" }: { pick: PartPick; className?: string }) {
  const check = pickSizeCheck(pick);
  const different = check.match === "different";
  const reason = different ? sizeReasonText(pick) : null;
  return (
    <div className={`flex flex-col gap-0.5 ${className}`} data-testid="part-pick-lines">
      <p className={`${LT.bodySm} ${LS.muted}`}>
        Part: <span className={`font-semibold ${LS.text}`} data-testid="part-pick-label">{partPickLabel(pick)}</span>
      </p>
      {different ? (
        <div
          className="mt-1 flex flex-col gap-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 dark:border-amber-800 dark:bg-amber-950/30"
          data-testid="part-pick-different-size"
        >
          <DifferentSizeChip />
          <p className="text-xs text-amber-900 dark:text-amber-100">
            {differentSizeText(check, makerFromNotListed(pick.notListedFor))}
          </p>
          {reason ? (
            <p className="text-xs text-amber-900 dark:text-amber-100" data-testid="part-pick-size-reason">
              Why: <span className="font-semibold">{reason}</span>
            </p>
          ) : null}
        </div>
      ) : pick.notListedFor ? (
        <p className={`flex items-center gap-1 ${LT.bodySm} ${LS.outline}`} data-testid="part-pick-not-listed">
          <span className="material-symbols-outlined text-[14px]" aria-hidden>
            info
          </span>
          {pick.notListedFor}
        </p>
      ) : null}
    </div>
  );
}

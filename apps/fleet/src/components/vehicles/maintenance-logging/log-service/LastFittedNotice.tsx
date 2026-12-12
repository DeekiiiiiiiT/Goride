/**
 * Owner 12 Dec, Log service job card: what the car had last time for this job.
 *  - Still under warranty on the service date → amber "The last battery … is under warranty until …" with
 *    "This is a warranty replacement" / "It's a new buy". The answer rides in the job's values
 *    (warranty_check, warranty_claim_of); the database logs the claim when the job is saved.
 *  - The last one was a different size from the car maker's → a reminder with the car maker's size.
 */
import React, { useEffect, useState } from "react";
import { api } from "../../../../services/api";
import { partPickFromValues } from "./partPick";
import { differentSizeText, makerFromNotListed, pickSizeCheck } from "./partSize";
import { sizeReasonText } from "./PartPickLines";
import { claimFrom, shortUntil, warrantyFromValues, warrantyState } from "./warrantyPeriod";

type Values = Record<string, string | number | boolean | null | undefined>;

export type WarrantyCheck = "claim" | "new_buy";

export type LastFitted = {
  lineId: string;
  date: string;
  provider: string | null;
  partName: string | null;
  positions: string[];
  values: Values;
  claimed: boolean;
  claimReplacementLineId: string | null;
};

export function lastFittedFrom(raw: Record<string, unknown>): LastFitted | null {
  const lineId = typeof raw.line_id === "string" ? raw.line_id : "";
  const date = typeof raw.performed_at_date === "string" ? raw.performed_at_date.slice(0, 10) : "";
  if (!lineId || !date) return null;
  const values = (raw.values_json && typeof raw.values_json === "object" ? raw.values_json : {}) as Values;
  const pick = partPickFromValues(values, { brand: raw.brand as string | null, partNumber: raw.part_number as string | null });
  const claim = claimFrom(raw.warranty_claim);
  return {
    lineId,
    date,
    provider: typeof raw.provider === "string" && raw.provider.trim() ? raw.provider.trim() : null,
    partName: pick?.name ?? ([raw.brand, raw.part_number].filter(Boolean).join(" ") || null),
    positions: Array.isArray(raw.positions) ? (raw.positions as unknown[]).map(String) : [],
    values,
    claimed: Boolean(claim),
    claimReplacementLineId: claim?.replacementLineId ?? null,
  };
}

/** Newest first: the newest on one of the same wheels / sides, else the newest. */
export function pickLastFitted(rows: LastFitted[], positions: string[]): LastFitted | null {
  if (!rows.length) return null;
  if (positions.length) {
    const same = rows.find((r) => r.positions.length === 0 || r.positions.some((p) => positions.includes(p)));
    return same ?? null;
  }
  return rows[0];
}

export function LastFittedNotice({
  vehicleId,
  categoryId,
  jobName,
  date,
  positions,
  excludeWorkOrderId,
  check,
  claimOf,
  onChange,
}: {
  vehicleId: string;
  categoryId: string;
  jobName: string;
  /** The service date, YYYY-MM-DD. */
  date: string | null;
  positions: string[];
  excludeWorkOrderId: string | null;
  check: WarrantyCheck | null;
  claimOf: string | null;
  onChange: (check: WarrantyCheck | null, claimOf: string | null) => void;
}) {
  const [rows, setRows] = useState<LastFitted[]>([]);
  /** The lookup for these inputs finished (a failed lookup never counts: the answer is kept). */
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setRows([]);
    setLoaded(false);
    if (!vehicleId || !categoryId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let live = true;
    const t = window.setTimeout(() => {
      api
        .lastFittedForJob(vehicleId, categoryId, date, excludeWorkOrderId)
        .then((res) => {
          if (!live) return;
          setRows((res.items ?? []).map(lastFittedFrom).filter((r): r is LastFitted => Boolean(r)));
          setLoaded(true);
        })
        .catch(() => {
          // Only a helper: Log service works the same without it.
          if (live) setRows([]);
        });
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [vehicleId, categoryId, date, excludeWorkOrderId]);

  const last = pickLastFitted(rows, positions);
  const w = last ? warrantyFromValues(last.values) : null;
  // Already claimed by another job: no second claim.
  const claimedElsewhere = Boolean(last?.claimed && last.claimReplacementLineId != null && claimOf !== last.lineId);
  const underWarranty = Boolean(last && date && w && warrantyState(w, date) === "active" && !claimedElsewhere);
  /** The claim must name the part the box is offering now. */
  const answerStale = check != null && (!underWarranty || (check === "claim" && claimOf !== last?.lineId));

  // The box is gone (date changed, other wheel) or now offers another part: drop the old answer, so no claim is
  // saved for a part that was not under warranty.
  useEffect(() => {
    if (loaded && answerStale) onChange(null, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, answerStale]);

  if (!last || !date) return null;
  const part = (jobName || "part").toLowerCase();
  const pick = partPickFromValues(last.values);
  const size = pick ? pickSizeCheck(pick) : null;
  const differentSize = size?.match === "different";
  if (!underWarranty && !differentSize) return null;

  const what = [last.partName, shortUntil(last.date), last.provider].filter(Boolean).join(", ");
  const chip = (on: boolean) =>
    `min-h-[44px] px-3.5 rounded-lg text-sm font-semibold transition-colors ${
      on
        ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-amber-950"
        : "bg-surface-container-lowest text-on-surface border border-amber-200 dark:border-amber-800 hover:bg-amber-100/60"
    }`;

  return (
    <div className="space-y-2" data-testid="last-fitted-notice">
      {underWarranty ? (
        <div
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 space-y-2 dark:border-amber-800 dark:bg-amber-950/40"
          data-testid="last-fitted-warranty"
        >
          <p className="flex items-start gap-1.5 text-sm text-amber-900 dark:text-amber-100">
            <span className="material-symbols-outlined text-[18px] mt-0.5" aria-hidden>
              verified_user
            </span>
            <span>
              <span className="font-semibold">The last {part} is still under warranty</span> until {shortUntil(w!.until!)}
              {what ? ` (${what})` : ""}. Claim it instead of buying another?
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={check === "claim"}
              data-testid="last-fitted-claim"
              onClick={() => (check === "claim" ? onChange(null, null) : onChange("claim", last.lineId))}
              className={chip(check === "claim")}
            >
              This is a warranty replacement
            </button>
            <button
              type="button"
              aria-pressed={check === "new_buy"}
              data-testid="last-fitted-new-buy"
              onClick={() => (check === "new_buy" ? onChange(null, null) : onChange("new_buy", null))}
              className={chip(check === "new_buy")}
            >
              It&apos;s a new buy
            </button>
          </div>
          {check === "claim" ? (
            <p className="text-xs text-amber-900 dark:text-amber-100" data-testid="last-fitted-claim-hint">
              Put the cost as what you paid (J$0 if the shop replaced it free). The claim is saved with this service.
            </p>
          ) : null}
        </div>
      ) : null}
      {differentSize && size && pick ? (
        <p
          className="flex items-start gap-1.5 rounded-lg bg-surface-container px-3 py-2 text-xs text-on-surface-variant"
          data-testid="last-fitted-size"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden>
            straighten
          </span>
          <span>
            Last time ({shortUntil(last.date)}) a different size was fitted:{" "}
            {differentSizeText(size, makerFromNotListed(pick.notListedFor))}
            {sizeReasonText(pick) ? ` · ${sizeReasonText(pick)}` : ""}.
          </span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Owner 12 Dec: a job's warranty as a status ("Under warranty until …" green / "Warranty ended …" grey), where it's
 * from, its claim rules, and its claim ("Warranty claimed … · Replaced free" / "Warranty replacement for …").
 * Used on the Service history card, the View service window and Review.
 */
import React from "react";
import {
  claimedText,
  replacementText,
  warrantyExtrasFromValues,
  warrantyFromValues,
  warrantyState,
  warrantyStatusText,
  type WarrantyClaimInfo,
} from "./warrantyPeriod";

type Values = Record<string, string | number | boolean | null | undefined>;

export function JobWarrantyLines({
  values,
  today,
  claim = null,
  replacementFor = null,
  className = "",
}: {
  values: Values | null | undefined;
  /** YYYY-MM-DD */
  today: string;
  claim?: WarrantyClaimInfo | null;
  replacementFor?: WarrantyClaimInfo | null;
  className?: string;
}) {
  const w = warrantyFromValues(values);
  const extras = warrantyExtrasFromValues(values);
  if (!w && !claim && !replacementFor) return null;
  const state = w ? warrantyState(w, today) : "unknown";
  const tone =
    state === "active"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800"
      : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
  return (
    <div className={`flex flex-col gap-1 ${className}`} data-testid="job-warranty">
      {w ? (
        <span
          className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}
          data-testid={state === "active" ? "warranty-active" : state === "ended" ? "warranty-ended" : "warranty-unknown"}
        >
          <span className="material-symbols-outlined text-[14px]" aria-hidden>
            {state === "active" ? "verified_user" : "shield"}
          </span>
          {warrantyStatusText(w, today)}
        </span>
      ) : null}
      {w && (extras.from || extras.terms) ? (
        <p className="text-xs text-on-surface-variant" data-testid="warranty-extras">
          {[extras.from ? `From ${extras.from}` : null, extras.terms].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {claim ? (
        <p className="text-xs font-semibold text-on-surface" data-testid="warranty-claimed">
          {claimedText(claim)}
          {claim.note ? <span className="font-normal text-on-surface-variant"> — {claim.note}</span> : null}
        </p>
      ) : null}
      {replacementFor ? (
        <p className="text-xs font-semibold text-on-surface" data-testid="warranty-replacement">
          {replacementText(replacementFor)}
        </p>
      ) : null}
    </div>
  );
}

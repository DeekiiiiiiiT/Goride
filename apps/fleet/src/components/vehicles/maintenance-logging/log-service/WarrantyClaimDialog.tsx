/** Owner 12 Dec: "Log a claim" on a saved job that had a warranty (in-app overlay, never a browser pop-up). */
import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../ui/dialog";
import { LS, LT } from "./logServiceStitch";
import { CLAIM_OUTCOMES, localToday, type ClaimOutcome, type WarrantyClaimInfo } from "./warrantyPeriod";

export const CLAIM_COPY = {
  title: "Warranty claim",
  body: (part: string) => `What happened when you claimed the warranty on the ${part}?`,
  date: "Date claimed",
  note: "Note (optional)",
  noteHint: "e.g. shop tested it and swapped it",
  cancel: "Cancel",
  save: "Save claim",
} as const;

const C = CLAIM_COPY;

export function WarrantyClaimDialog({
  open,
  partName,
  initial,
  busy = false,
  error = null,
  onCancel,
  onSave,
}: {
  open: boolean;
  partName: string;
  initial: WarrantyClaimInfo | null;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSave: (claim: { outcome: ClaimOutcome; claimedOn: string; note: string | null }) => void;
}) {
  const [outcome, setOutcome] = useState<ClaimOutcome | null>(null);
  const [date, setDate] = useState(localToday());
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    setOutcome(initial?.outcome ?? null);
    setDate(initial?.claimedOn ?? localToday());
    setNote(initial?.note ?? "");
  }, [open, initial]);

  const chip = (active: boolean) =>
    `min-h-[44px] px-3.5 rounded-lg ${LT.labelMd} font-semibold border transition-colors ${
      active
        ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
        : `${LS.lowest} ${LS.text} border-[#e2e8f0] dark:border-[#32333e] ${LS.hoverLow}`
    }`;
  const field = `w-full h-11 px-3 rounded-lg border border-[#e2e8f0] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#4b41e1]`;
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-[460px] rounded-xl p-6 gap-4 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="warranty-claim-dialog">
        <DialogTitle className={`${LT.headlineMd} ${LS.text}`}>{C.title}</DialogTitle>
        <DialogDescription className={`${LT.bodyMd} ${LS.muted}`}>{C.body(partName)}</DialogDescription>

        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What happened">
          {CLAIM_OUTCOMES.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={outcome === o.value}
              data-testid={`claim-outcome-${o.value}`}
              onClick={() => setOutcome(o.value)}
              className={chip(outcome === o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <span className={`${LT.labelMd} ${LS.muted}`}>{C.date}</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="claim-date" className={field} />
        </label>
        <label className="block space-y-1">
          <span className={`${LT.labelMd} ${LS.muted}`}>{C.note}</span>
          <input
            value={note}
            maxLength={500}
            placeholder={C.noteHint}
            onChange={(e) => setNote(e.target.value)}
            data-testid="claim-note"
            className={field}
          />
        </label>

        {error ? (
          <p className="text-sm text-red-700 dark:text-red-300" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className={`h-11 px-4 rounded-lg ${LT.labelMd} border border-[#e2e8f0] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LS.hoverLow} shadow-sm`}
          >
            {C.cancel}
          </button>
          <button
            type="button"
            disabled={!outcome || !dateOk || busy}
            data-testid="claim-save"
            onClick={() => outcome && onSave({ outcome, claimedOn: date, note: note.trim() || null })}
            className={`h-11 px-5 rounded-lg ${LT.labelMd} font-semibold bg-black text-white dark:bg-white dark:text-black disabled:opacity-40`}
          >
            {C.save}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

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
    `min-h-[44px] px-4 rounded-full text-[14px] font-semibold border-[1.5px] transition-colors ${
      active
        ? "border-transparent bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]"
        : `bg-white text-[#334155] border-[#d7dbe8] dark:bg-slate-900 dark:text-slate-200 dark:border-[#32333e] hover:bg-[#f5f6fe]`
    }`;
  const field = `w-full h-12 px-3 rounded-[14px] border-[1.5px] border-[#d7dbe8] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#c7d2fe]`;
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-[460px] p-7 gap-5 max-md:p-5 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="warranty-claim-dialog">
        <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
          <span className="material-symbols-outlined" style={{ fontSize: 24 }}>assignment_return</span>
        </span>
        <DialogTitle className={`!text-[22px] !font-bold ${LS.text}`}>{C.title}</DialogTitle>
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
          <span className={`text-[15px] font-semibold ${LS.text}`}>{C.date}</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="claim-date" className={field} />
        </label>
        <label className="block space-y-1">
          <span className={`text-[15px] font-semibold ${LS.text}`}>{C.note}</span>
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
          <p className="text-[14px] text-[#be123c] dark:text-rose-300" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold max-md:h-[52px] max-md:flex-1 border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100`}
          >
            {C.cancel}
          </button>
          <button
            type="button"
            disabled={!outcome || !dateOk || busy}
            data-testid="claim-save"
            onClick={() => outcome && onSave({ outcome, claimedOn: date, note: note.trim() || null })}
            className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold max-md:h-[52px] max-md:flex-1 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] disabled:opacity-40`}
          >
            {C.save}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

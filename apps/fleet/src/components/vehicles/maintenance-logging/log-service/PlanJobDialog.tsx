/**
 * Slice C — "Plan this job for later" overlay (Stitch screen 5; LC-05). In-app, never a browser pop-up.
 * The job goes on the car's Not done yet list at J$ 0 with its part; price and labour come with Log it now.
 */
import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../ui/dialog";
import { LS, LT } from "./logServiceStitch";
import { FitBadge, MakerTile } from "./PartsThatFitPanel";
import type { FitPart } from "./partsThatFit";

export const PLAN_COPY = {
  title: "Plan this job for later",
  body: (car: string) => (
    <>
      We&apos;ll add it to your <span className={`font-semibold ${LS.text}`}>{car}&apos;s</span>{" "}
      <span className={`font-medium ${LS.text}`}>Not done yet</span> list. When the part is fitted, open it and tap{" "}
      <span className={`font-medium ${LS.text}`}>Log it now</span> to add the price and labour.
    </>
  ),
  noPart: "No part picked yet",
  notCharged: "J$ 0 · not charged yet",
  note: "Note (optional)",
  notePlaceholder: "e.g. buy at the parts store on Friday",
  cancel: "Cancel",
  confirm: "Add to Not done yet",
  saving: "Adding…",
  added: (job: string) => `${job} added to Not done yet`,
  alreadyListed: (job: string) => `${job} is already on Not done yet`,
} as const;

function Sym({ name, size, className = "" }: { name: string; size: number; className?: string }) {
  return (
    <span className={`material-symbols-outlined ${className}`} style={{ fontSize: size }} aria-hidden>
      {name}
    </span>
  );
}

export function PlanJobDialog({
  open,
  carName,
  jobLine,
  part,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  carName: string;
  /** "Oxygen sensor · Front (Air fuel ratio sensor)". */
  jobLine: string;
  part: FitPart | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (note: string | null) => void;
}) {
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) setNote("");
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent hideCloseButton className="sm:max-w-[480px] p-7 gap-5 max-md:p-5 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="plan-job-dialog">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-12 h-12 shrink-0 rounded-full bg-[#e0e7ff] dark:bg-[#3323cc]/40 flex items-center justify-center text-[#4f46e5] dark:text-[#c3c0ff]">
              <Sym name="bookmark_add" size={24} />
            </div>
            <DialogTitle className={`!text-[22px] !font-bold ${LS.text}`}>{PLAN_COPY.title}</DialogTitle>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onCancel}
            className={`w-11 h-11 -mr-2 -mt-1 rounded-full flex items-center justify-center ${LS.muted} ${LS.hoverMid}`}
          >
            <Sym name="close" size={20} />
          </button>
        </div>
        <DialogDescription className={`${LT.bodyMd} ${LS.muted} leading-relaxed`}>{PLAN_COPY.body(carName)}</DialogDescription>

        <div className="rounded-[20px] p-4 flex flex-col gap-2 bg-[#eef2ff] dark:bg-indigo-950/30">
          <div className={`text-[15px] leading-5 font-semibold ${LS.text} flex items-center gap-1.5`} data-testid="plan-job-line">
            <Sym name="build" size={18} className="text-[#4b41e1] dark:text-[#c3c0ff]" />
            <span>{jobLine}</span>
          </div>
          <div className={`rounded-[14px] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${LS.lowest}`}>
            {part ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <MakerTile brand={part.brand} size="sm" />
                  <span className={`text-[13px] font-medium truncate ${LS.text}`} data-testid="plan-job-part">
                    {[part.brand, part.number].filter(Boolean).join(" · ") || part.name}
                  </span>
                </div>
                <span className="self-start sm:self-center">
                  <FitBadge label={part.fitLabel} />
                </span>
              </>
            ) : (
              <span className={`${LT.bodySm} ${LS.muted}`} data-testid="plan-job-no-part">{PLAN_COPY.noPart}</span>
            )}
          </div>
          <div className="flex justify-end pt-1">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-200">
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {PLAN_COPY.notCharged}
            </span>
          </div>
        </div>

        <label className="flex flex-col gap-1.5 pt-1" htmlFor="plan-job-note">
          <span className={`${LT.labelMd} font-semibold ${LS.text}`}>{PLAN_COPY.note}</span>
          <input
            id="plan-job-note"
            data-testid="plan-job-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={PLAN_COPY.notePlaceholder}
            className={`w-full h-12 px-3.5 rounded-[14px] border-[1.5px] border-[#d7dbe8] dark:border-[#32333e] ${LS.lowest} ${LS.text} ${LT.bodyMd} focus:outline-none focus:ring-2 focus:ring-[#c7d2fe]`}
          />
        </label>

        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold max-md:h-[52px] max-md:flex-1 border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100`}
          >
            {PLAN_COPY.cancel}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="plan-job-confirm"
            onClick={() => onConfirm(note.trim() || null)}
            className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 max-md:h-[52px] max-md:flex-1 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]`}
          >
            <Sym name="event_available" size={18} />
            {busy ? PLAN_COPY.saving : PLAN_COPY.confirm}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

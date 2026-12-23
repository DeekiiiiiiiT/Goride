/**
 * Step 16d (28 Nov 2026): "Change for this car". Roam decides hard use every night from how far the car drives
 * against the average-use baseline (and short trips). The fleet can keep normal or shorter schedules for a while,
 * with a reason (at least 10 characters), or hand the car back to Roam. The server writes who, when and why to the
 * maintenance audit log. Replaces the step-12 Turn on / Turn off dialog.
 */
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import type { HardUseMode, VehicleHardUse } from "../../../types/hardUse";
import { btn, headingFont, PlateBox } from "./maintLook";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../ui/dialog";
import { HARD_USE_REASON_MIN, hardUseChoices, hardUseLine, hardUseSaveProblem, hardUseTitle } from "./hardUseModel";

const MM_DIALOG_LAYER = "z-[60]";

function choiceText(mode: HardUseMode, v: VehicleHardUse | null): { title: string; line: string } {
  const normalDays = v?.policy?.keptNormalDays ?? 90;
  const hardDays = v?.policy?.keptHardDays ?? 90;
  if (mode === "auto") return { title: "Let Roam decide", line: "Roam checks every night from how far the car drives." };
  if (mode === "keep_normal") {
    return { title: "Use normal schedules", line: `For ${normalDays} days, then Roam decides again. Some parts come due later.` };
  }
  return { title: "Use shorter schedules", line: `For ${hardDays} days, then Roam decides again. Some parts come due sooner.` };
}

export function MmHardUseDialog({
  open,
  onOpenChange,
  vehicleId,
  plate,
  carName,
  current,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  plate: string;
  /** "Toyota Roomy 2018" under the plate. */
  carName?: string;
  /** Roam's decision now (null while it loads). */
  current: VehicleHardUse | null;
  onSaved: (next: VehicleHardUse) => void;
}) {
  const choices = hardUseChoices(current);
  const [mode, setMode] = useState<HardUseMode | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(null);
      setReason("");
    }
  }, [open]);

  const problem = hardUseSaveProblem(mode, reason);
  const needsReason = mode === "keep_normal" || mode === "keep_hard";

  const save = async () => {
    if (!mode || problem) return;
    setBusy(true);
    try {
      const next = await api.patchVehicleHardUse(vehicleId, { mode, reason: needsReason ? reason.trim() : undefined });
      toast.success(mode === "auto" ? "Roam decides again" : "Saved");
      onSaved(next);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${MM_DIALOG_LAYER} sm:max-w-[520px] rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-0`} overlayClassName={MM_DIALOG_LAYER} data-testid="mm-hard-use-dialog">
        <DialogHeader>
          <DialogTitle className="!text-[22px] font-bold text-[#0b1026]" style={headingFont}>Change for this car</DialogTitle>
        </DialogHeader>
        <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-[#0b1026]">
          <PlateBox plate={plate} />
          {carName ? <span>{carName}</span> : null}
        </p>
        <div className="rounded-[16px] bg-[#eef2ff] p-4 text-[14px] text-[#475569]" data-testid="mm-hard-use-now">
          <p className="font-semibold text-[#0b1026]">{hardUseTitle(current)}</p>
          {hardUseLine(current) ? <p className="mt-0.5">{hardUseLine(current)}</p> : null}
        </div>
        <p className="text-[13px] font-semibold text-[#0b1026]">Schedules for this car</p>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Schedules for this car">
          {choices.map((m) => {
            const t = choiceText(m, current);
            const selected = mode === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setMode(m)}
                data-testid={`mm-hard-use-choice-${m}`}
                className={
                  "flex min-h-[56px] w-full items-center gap-3 rounded-[16px] border-[1.5px] px-4 py-3 text-left " +
                  (selected ? "border-[#4f46e5] bg-[#eef2ff]" : "border-[#d7dbe8] bg-white hover:bg-[#f5f6fe]")
                }
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold text-[#0b1026]">{t.title}</span>
                  <span className="text-[13px] text-[#475569]">{t.line}</span>
                </span>
                <span aria-hidden className={"flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 " + (selected ? "border-[#4f46e5]" : "border-[#94a3b8]")}>
                  {selected ? <span className="h-2.5 w-2.5 rounded-full bg-[#4f46e5]" /> : null}
                </span>
              </button>
            );
          })}
        </div>
        {needsReason ? (
          <label className="block">
            <span className="text-[13px] font-semibold text-[#0b1026]">Why?</span>
            <textarea
              className="mt-1.5 min-h-[96px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white p-3 text-[15px] focus:border-[#4f46e5] focus:outline-none"
              placeholder={mode === "keep_normal" ? "For example: car moved to private use" : "For example: tows a trailer every day"}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="mm-hard-use-reason"
            />
            <span className={`text-[13px] ${reason && problem ? "text-[#be123c]" : "text-[#64748b]"}`}>
              At least {HARD_USE_REASON_MIN} characters
            </span>
          </label>
        ) : null}
        <p className="text-[13px] text-[#64748b]">Saved with your name and today's date.</p>
        <DialogFooter className="grid grid-cols-2 gap-3 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 max-md:pb-[calc(16px+var(--phone-b))] sm:flex">
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button
            type="button"
            className={btn.primary}
            disabled={busy || !!problem}
            onClick={() => void save()}
            data-testid="mm-hard-use-save"
          >
            Save
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

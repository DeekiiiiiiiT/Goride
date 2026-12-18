import React, { useEffect, useState } from "react";
import { api } from "../../../services/api";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../ui/dialog";
import { mmCountingFromText, mmSourceLabel, type MmDueRow } from "./maintenanceMasterFleetUi";

const MM_DIALOG_LAYER = "z-[60]";

export function MmWhySchedulePopover({
  open,
  onOpenChange,
  vehicleId,
  plate,
  row,
  onSetCustom,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  plate: string;
  row: MmDueRow;
  onSetCustom: () => void;
}) {
  const [explain, setExplain] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!open || !row.category_id) return;
    void api
      .getMaintenanceScheduleExplain(vehicleId, String(row.category_id), row.position ?? null)
      .then(setExplain)
      .catch(() => setExplain(null));
  }, [open, vehicleId, row.category_id, row.position]);

  const title = `${row.category_name || row.category_code} · ${plate}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`max-w-md ${MM_DIALOG_LAYER} rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]`} overlayClassName={MM_DIALOG_LAYER} data-testid="mm-why-schedule">
        <DialogHeader className="gap-3">
          <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
            <span className="material-symbols-outlined text-[24px]">calendar_month</span>
          </span>
          <DialogTitle className="pr-10">{title}</DialogTitle>
          <DialogDescription className="text-[15px] text-[#334155]">
            Roam&apos;s schedule for everyone: {String(explain?.interval_sentence ?? row.interval_sentence ?? "—")}, whichever comes first.
          </DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-[#eef0f6] rounded-2xl bg-[#f5f6fe] px-4 text-[14px] dark:divide-slate-700 dark:bg-slate-800/60">
          <div className="flex justify-between gap-4 py-3">
            <dt className="text-[#64748b]">Comes from</dt>
            <dd className="text-right font-semibold text-[#0b1026] dark:text-slate-100">{String(explain?.scope_label ?? "Everyone")}</dd>
          </div>
          <div className="flex justify-between gap-4 py-3">
            <dt className="text-[#64748b]">Source</dt>
            <dd className="text-right font-semibold text-[#0b1026] dark:text-slate-100">{mmSourceLabel(String(explain?.source_type ?? row.source_type))}</dd>
          </div>
          {mmCountingFromText(row) ? (
            <div className="flex justify-between gap-4 py-3">
              <dt className="shrink-0 text-[#64748b]">Counted from</dt>
              <dd className="text-right font-semibold text-[#0b1026] dark:text-slate-100">
                {mmCountingFromText(row)!.replace(/^Counted from /, "").replace(/^your /, "Your ").replace(/^the /, "The ")}
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="text-[13px] text-[#64748b]">This car has its own schedule when your fleet sets one.</p>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button type="button" variant="outline" className="h-12 bg-white max-md:h-[52px]" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="button" className="h-12 max-md:h-[52px]" onClick={onSetCustom}>
            Set custom schedule
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

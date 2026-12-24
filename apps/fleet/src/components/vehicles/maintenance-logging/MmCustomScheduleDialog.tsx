import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import type { MmDueRow } from "./maintenanceMasterFleetUi";

const MM_DIALOG_LAYER = "z-[60]";

export function MmCustomScheduleDialog({
  open,
  onOpenChange,
  vehicleId,
  plate,
  row,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  plate: string;
  row: MmDueRow;
  onSaved: () => void;
}) {
  const [km, setKm] = useState("");
  const [months, setMonths] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setKm("");
    setMonths("");
    setReason("");
  }, [open, row.category_id, row.position]);

  const save = async () => {
    if (!row.category_id || !reason.trim()) {
      toast.error("Reason is required");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.patchMaintenanceCustomInterval(vehicleId, {
        category_id: String(row.category_id),
        position: row.position ?? null,
        custom_interval_km: km ? Number(km) : null,
        custom_interval_months: months ? Number(months) : null,
        reason: reason.trim(),
      });
      setError("");
      toast.success("Custom schedule saved");
      onSaved();
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Couldn't save the custom schedule. Nothing was changed.";
      setError(msg.includes("shorter") ? msg : msg);
      if (!msg.includes("shorter")) toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const revert = async () => {
    if (!row.category_id) return;
    setBusy(true);
    setError("");
    try {
      await api.clearMaintenanceCustomInterval(vehicleId, String(row.category_id), row.position ?? null);
      toast.success("Using Roam's schedule again");
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not revert");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${MM_DIALOG_LAYER} rmt rounded-[28px] sm:max-w-[620px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-0`} overlayClassName={MM_DIALOG_LAYER} data-testid="mm-custom-schedule">
        <DialogHeader className="gap-2">
          <div className="flex items-center gap-3 pr-10">
            <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
              <span className="material-symbols-outlined text-[24px]">edit_calendar</span>
            </span>
            <DialogTitle className="text-left">
              Custom schedule · {row.category_name} · {plate}
            </DialogTitle>
          </div>
          <DialogDescription className="text-[14px] text-[#64748b]">
            Roam&apos;s schedule: every {row.interval_sentence ?? "—"}.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="rounded-2xl bg-[#ffe4e6] p-3 text-[14px] text-[#be123c]" data-testid="mm-custom-schedule-error">
            {error}
          </p>
        ) : null}
        <div className="grid gap-3 py-2">
          <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="mm-custom-km" className="mb-1.5">Every (km)</Label>
            <Input id="mm-custom-km" inputMode="numeric" className="h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white focus-visible:border-[#4f46e5]" value={km} onChange={(e) => setKm(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="mm-custom-mo" className="mb-1.5">Or every (months)</Label>
            <Input id="mm-custom-mo" inputMode="numeric" className="h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white focus-visible:border-[#4f46e5]" value={months} onChange={(e) => setMonths(e.target.value)} />
          </div>
          </div>
          <div>
            <Label htmlFor="mm-custom-reason" className="mb-1.5">Reason</Label>
            <Input id="mm-custom-reason" className="h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white focus-visible:border-[#4f46e5]" value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="mt-1.5 text-[13px] text-[#64748b]">Saved with your name and today&apos;s date.</p>
          </div>
        </div>
        <DialogFooter className="flex-col gap-3 max-md:gap-2 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 max-md:pb-[calc(16px+var(--phone-b))] sm:flex-row sm:items-center">
          <Button type="button" className="h-12 w-full max-md:h-[52px] sm:order-3 sm:ml-auto sm:w-auto" disabled={busy} onClick={() => void save()}>
            Save custom schedule
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full border-[#fecdd3] bg-white text-[#be123c] hover:bg-[#fff1f2] max-md:h-[52px] sm:order-2 sm:w-auto"
            disabled={busy}
            onClick={() => void revert()}
          >
            Go back to Roam&apos;s schedule
          </Button>
          <Button type="button" variant="outline" className="h-12 w-full bg-white max-md:h-[52px] sm:order-1 sm:w-auto" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

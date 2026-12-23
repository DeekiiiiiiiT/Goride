import React, { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { btn, headingFont, MChip, PlateBox } from "./maintLook";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
} from "../../ui/responsive-dialog";

export function LogOdometerDialog({
  open,
  onOpenChange,
  vehicleId,
  vehicleLabel,
  licensePlate,
  vin,
  hasReading,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  vehicleLabel: string;
  licensePlate?: string;
  vin?: string;
  hasReading?: boolean;
  onSaved?: () => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reading, setReading] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const km = Number(reading);
    if (!Number.isFinite(km) || km <= 0) {
      toast.error("Enter a valid odometer reading");
      return;
    }
    setSaving(true);
    try {
      await api.addOdometerReading({
        vehicleId,
        odometer: km,
        value: km,
        date,
        source: "manual",
      });
      toast.success("Reading saved");
      onOpenChange(false);
      setReading("");
      onSaved?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save reading");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent hideCloseButton className="rvd sm:max-w-[520px] p-0 gap-0 overflow-hidden">
        <div className="px-6 pt-6 pb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-[#eef2ff] text-[#4f46e5]">
              <span className="material-symbols-outlined text-[24px]">speed</span>
            </span>
            <h2 className="text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Log odometer</h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mx-6 mb-5 flex items-center justify-between gap-3 rounded-[16px] bg-[#f5f6fe] p-3 max-md:flex-wrap max-md:gap-2 dark:bg-slate-800/60">
          <div className="flex min-w-0 items-center gap-2.5">
            {licensePlate ? <PlateBox plate={licensePlate} /> : null}
            <div className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-[#0b1026] max-md:whitespace-normal dark:text-slate-100">{vehicleLabel}</span>
              {vin ? <span className="block truncate text-[12px] text-[#64748b]">Chassis #{vin}</span> : null}
            </div>
          </div>
          <MChip tone="neutral">{hasReading ? "Has reading" : "No reading yet"}</MChip>
        </div>

        <div className="px-6 pb-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="odo-date" className="flex justify-between text-[14px] font-semibold text-[#0b1026]">
              <span>Date</span>
              <span className="text-[12px] font-normal text-[#64748b]">Eastern Standard Time</span>
            </Label>
            <Input
              id="odo-date"
              type="date"
              className="h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white tabular-nums max-sm:h-[52px]"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="odo-km" className="text-[14px] font-semibold text-[#0b1026]">
              Odometer (km) <span className="text-[#be123c]">*</span>
            </Label>
            <div className="relative">
            <Input
              id="odo-km"
              type="number"
              min={1}
              className="h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pr-12 text-[16px] tabular-nums max-sm:h-[52px]"
              placeholder="Enter current km"
              value={reading}
              onChange={(e) => setReading(e.target.value)}
            />
            <span aria-hidden className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[15px] text-[#64748b]">km</span>
            </div>
            <p className="text-[13px] text-[#64748b]">Enter the number on the dashboard.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-[#eef0f6] bg-white px-6 py-4 dark:bg-slate-900 sm:flex sm:justify-end">
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving} className={btn.primary}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save reading
          </button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import { btn, headingFont, PlateBox, sheetOnPhone } from "../maintLook";
import { cn } from "../../../ui/utils";
import {
  Dialog,
  DialogContent,
} from "../../../ui/dialog";
import { LOG_SERVICE_COPY } from "./logServiceCopy";

export type LogServiceVehicleOption = {
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  year?: string;
  fleetStatus?: string;
  odometer?: number;
  odometerMeta?: { reading?: number; sourceLabel?: string } | null;
};

function vehicleTitle(row: LogServiceVehicleOption): string {
  const name = [row.make, row.model, row.year ? `(${row.year})` : ""].filter(Boolean).join(" ").trim();
  return name || row.licensePlate || row.vehicleId;
}

function statusChip(status?: string): { label: string; className: string } {
  const s = (status ?? "").toLowerCase();
  if (s.includes("history unknown")) {
    return { label: "History unknown", className: "bg-[#ede9fe] text-[#6d28d9]" };
  }
  if (s.includes("overdue")) {
    return { label: "Overdue", className: "bg-[#ffe4e6] text-[#be123c]" };
  }
  if (s.includes("odometer")) {
    return { label: "Odometer needed", className: "bg-[#eef0f6] text-[#475569]" };
  }
  if (s.includes("due")) {
    return { label: "Due soon", className: "bg-[#fef3c7] text-[#b45309]" };
  }
  return { label: "OK", className: "bg-[#d1fae5] text-[#047857]" };
}

export function LogServiceWhichCarDialog({
  open,
  onOpenChange,
  vehicles,
  loading,
  onContinue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicles: LogServiceVehicleOption[];
  loading?: boolean;
  onContinue: (vehicleId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) => {
      const blob = [v.licensePlate, v.make, v.model, v.year, v.vehicleId].filter(Boolean).join(" ").toLowerCase();
      return blob.includes(q);
    });
  }, [search, vehicles]);

  React.useEffect(() => {
    if (!open) {
      setSearch("");
      setSelectedId("");
      return;
    }
    if (!selectedId && vehicles[0]?.vehicleId) {
      setSelectedId(vehicles[0].vehicleId);
    }
  }, [open, vehicles, selectedId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideCloseButton className={cn("rvd sm:max-w-[620px] p-0 gap-0 overflow-hidden", sheetOnPhone, "max-md:flex max-md:flex-col max-md:!overflow-hidden max-md:!pb-0")}>
        <div className="px-6 max-md:px-5 pt-6 pb-3 flex items-start justify-between">
          <div>
            <h1 className="text-[22px] font-bold text-[#0b1026]" style={headingFont}>{LOG_SERVICE_COPY.whichCarTitle}</h1>
            <p className="max-md:hidden text-sm text-[#64748b] mt-0.5">{LOG_SERVICE_COPY.whichCarSubtitle}</p>
          </div>
          <button type="button" onClick={() => onOpenChange(false)} aria-label="Close" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 max-md:px-5 pb-4">
          <div className="relative flex items-center">
            <span className="material-symbols-outlined absolute left-3 text-[#64748b] text-[20px] pointer-events-none">
              search
            </span>
            <input
              className="rmt-bare h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-11 pr-3 text-[15px] text-[#0b1026] placeholder:text-[#64748b] outline-none focus:border-[#4f46e5]"
              placeholder={LOG_SERVICE_COPY.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="px-6 max-md:px-5 space-y-3 max-md:space-y-2 max-h-[380px] max-md:max-h-none max-md:min-h-0 max-md:flex-1 overflow-y-auto pb-4">
          {filtered.length === 0 ? (
            <p className="text-sm text-[#64748b] py-6 text-center">No vehicles match your search.</p>
          ) : (
            filtered.map((row) => {
              const selected = selectedId === row.vehicleId;
              const chip = statusChip(row.fleetStatus);
              const odo = row.odometerMeta?.reading ?? row.odometer ?? 0;
              return (
                <label
                  key={row.vehicleId}
                  className={`relative flex cursor-pointer items-center justify-between gap-3 rounded-[16px] border-[1.5px] p-4 max-md:py-2.5 transition-colors ${
                    selected ? "border-[#4f46e5] bg-[#eef2ff]" : "border-[#d7dbe8] bg-white hover:bg-[#f5f6fe]"
                  }`}
                >
                  <input
                    type="radio"
                    name="log-service-vehicle"
                    className="sr-only"
                    checked={selected}
                    onChange={() => setSelectedId(row.vehicleId)}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {row.licensePlate ? <PlateBox plate={row.licensePlate} /> : null}
                      <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${chip.className}`}>{chip.label}</span>
                    </div>
                    <div className="mt-1.5 truncate text-[15px] font-semibold text-[#0b1026]">{vehicleTitle(row)}</div>
                  </div>
                  <div className="text-right shrink-0 pl-2">
                    <div className="text-[14px] font-bold tabular-nums text-[#0b1026]">
                      {odo > 0 ? `${odo.toLocaleString()} km` : <span className="max-md:hidden">—</span>}
                    </div>
                    {row.odometerMeta?.sourceLabel ? (
                      <div className="text-[12px] text-[#64748b]">{row.odometerMeta.sourceLabel}</div>
                    ) : null}
                  </div>
                  <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? "border-[#4f46e5]" : "border-[#94a3b8]"}`}>
                    {selected ? <span className="h-2.5 w-2.5 rounded-full bg-[#4f46e5]" /> : null}
                  </span>
                </label>
              );
            })
          )}
          {filtered.length > 0 ? (
            <p className="pt-1 text-center text-[13px] text-[#64748b]">
              {vehicles.length} car{vehicles.length === 1 ? "" : "s"} in your fleet · search to find another.
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-[#eef0f6] bg-white px-6 py-4 max-md:px-5 max-md:pb-[max(16px,var(--safe-b))] sm:flex sm:justify-end">
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button
            type="button"
            className={btn.primary}
            disabled={!selectedId || loading}
            onClick={() => {
              if (!selectedId) return;
              onContinue(selectedId);
            }}
          >
            Continue
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

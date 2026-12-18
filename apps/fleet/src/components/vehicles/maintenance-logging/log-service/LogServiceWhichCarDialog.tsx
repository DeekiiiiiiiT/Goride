import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import { btn, headingFont } from "../maintLook";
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
    return { label: "History unknown", className: "bg-violet-50 text-violet-800" };
  }
  if (s.includes("overdue")) {
    return { label: "Overdue", className: "bg-error-container text-on-error-container" };
  }
  if (s.includes("odometer")) {
    return { label: "Odometer needed", className: "bg-[#eef0f6]-high text-[#475569]" };
  }
  if (s.includes("due")) {
    return { label: "Due soon", className: "bg-secondary-container text-on-secondary-container" };
  }
  return { label: "OK", className: "bg-[#eef0f6] text-[#475569]" };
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
      <DialogContent hideCloseButton className="rvd sm:max-w-[620px] p-0 gap-0 overflow-hidden">
        <div className="px-6 pt-6 pb-3 flex items-start justify-between">
          <div>
            <h1 className="text-[22px] font-bold text-[#0b1026]" style={headingFont}>{LOG_SERVICE_COPY.whichCarTitle}</h1>
            <p className="text-sm text-[#64748b] mt-0.5">{LOG_SERVICE_COPY.whichCarSubtitle}</p>
          </div>
          <button type="button" onClick={() => onOpenChange(false)} aria-label="Close" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 pb-4">
          <div className="relative flex items-center rounded-xl shadow-sm focus-within:shadow-md transition-shadow">
            <span className="material-symbols-outlined absolute left-3 text-[#64748b] text-[20px] pointer-events-none">
              search
            </span>
            <input
              className="w-full h-11 pl-11 pr-3 bg-[#f5f6fe] hover:bg-[#eef0f6]/60 rounded-xl text-sm text-[#0b1026] placeholder:text-[#64748b] outline-none"
              placeholder={LOG_SERVICE_COPY.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="px-6 space-y-3 max-h-[380px] overflow-y-auto pb-4">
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
                  className={`relative flex items-center justify-between p-4 rounded-xl cursor-pointer transition-all ${
                    selected
                      ? "bg-white shadow-md ring-2 ring-primary"
                      : "bg-[#f5f6fe] hover:shadow-sm"
                  }`}
                >
                  <input
                    type="radio"
                    name="log-service-vehicle"
                    className="sr-only"
                    checked={selected}
                    onChange={() => setSelectedId(row.vehicleId)}
                  />
                  <div className="flex items-center gap-4 min-w-0">
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        selected ? "bg-primary text-on-primary" : "border-2 border-outline"
                      }`}
                    >
                      {selected ? (
                        <span className="material-symbols-outlined text-[14px] font-bold">check</span>
                      ) : null}
                    </div>
                    <div className="w-10 h-10 rounded-lg bg-[#eef0f6]-high flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[20px]">directions_car</span>
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0b1026] truncate">{vehicleTitle(row)}</div>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        {row.licensePlate ? (
                          <span className="text-[13px] font-bold bg-[#eef0f6] px-1.5 py-0.5 rounded">
                            {row.licensePlate}
                          </span>
                        ) : null}
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${chip.className}`}>
                          {chip.label}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 pl-2">
                    <div className="text-sm font-bold text-[#0b1026]">
                      {odo > 0 ? `${odo.toLocaleString()} km` : "—"}
                    </div>
                    {row.odometerMeta?.sourceLabel ? (
                      <div className="text-[10px] text-[#64748b]">{row.odometerMeta.sourceLabel}</div>
                    ) : null}
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-[#eef0f6] bg-white px-6 py-4 sm:flex sm:justify-end">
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

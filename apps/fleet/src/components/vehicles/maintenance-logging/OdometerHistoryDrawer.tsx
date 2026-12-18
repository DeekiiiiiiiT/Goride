import React, { useCallback, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../ui/sheet";
import { cn } from "../../ui/utils";
import { btn, headingFont, MChip, PlateBox } from "./maintLook";
import { ListSkeleton } from "../../ui/LoadingSkeletons";

type OdometerHistoryRow = {
  id: string;
  reading?: number;
  recorded_at?: string;
  source?: string;
  is_anomaly?: boolean;
  is_verified?: boolean;
  reference_type?: string | null;
  reference_label?: string | null;
  anomaly_note?: string | null;
};

function vehicleTitle(row: {
  make?: string;
  model?: string;
  year?: string;
  licensePlate?: string;
  vehicleId: string;
}): string {
  const name = [row.make, row.model, row.year].filter(Boolean).join(" ").trim();
  return name || row.licensePlate || row.vehicleId;
}

/** Plain names for where a reading came from. */
function sourceName(source?: string | null): string {
  const s = String(source ?? "").toLowerCase();
  if (!s) return "";
  if (s === "pre_shift" || s === "check-in" || s === "check_in" || s === "checkin") return "Check-in";
  if (s === "fuel" || s.startsWith("fuel")) return "Fuel";
  if (s === "service" || s.startsWith("maintenance")) return "Service";
  if (s === "manual") return "Manual";
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/[_-]+/g, " ");
}

/** Plain words for where a reading came from, never a code like "fuel_entry". */
function referenceText(label?: string | null, type?: string | null): string {
  if (label) return label;
  const t = String(type ?? "").toLowerCase();
  if (!t) return "";
  if (t.startsWith("fuel")) return "Fuel receipt";
  if (t.includes("check") || t === "pre_shift") return "Driver check-in";
  if (t.includes("service") || t.startsWith("maint")) return "Service log";
  if (t === "manual") return "Typed in";
  if (t.includes("trip")) return "Trip";
  return t.charAt(0).toUpperCase() + t.slice(1).replace(/[_-]+/g, " ");
}

function formatReadingDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function OdometerHistoryDrawer({
  open,
  onOpenChange,
  vehicle,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicle: {
    vehicleId: string;
    licensePlate?: string;
    make?: string;
    model?: string;
    year?: string;
    odometer?: number;
    odometerMeta?: {
      reading?: number;
      recordedAt?: string;
      source?: string;
      sourceLabel?: string;
    } | null;
  } | null;
  onChanged?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<OdometerHistoryRow[]>([]);
  const [sourceFilter, setSourceFilter] = useState<"all" | "flagged" | string>("all");
  const [voidId, setVoidId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [acting, setActing] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    if (!vehicle?.vehicleId) return;
    setLoading(true);
    setLoadError(false);
    try {
      const filters =
        sourceFilter === "flagged"
          ? { flagged: true }
          : sourceFilter !== "all"
            ? { source: sourceFilter }
            : undefined;
      const res = await api.getMaintenanceOdometerHistory(vehicle.vehicleId, filters);
      setItems((res.items || []) as OdometerHistoryRow[]);
    } catch {
      setItems([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [vehicle?.vehicleId, sourceFilter]);

  useEffect(() => {
    if (open && vehicle?.vehicleId) void load();
    if (!open) {
      setVoidId(null);
      setVoidReason("");
    }
  }, [open, vehicle?.vehicleId, load]);

  const currentReading = vehicle?.odometerMeta?.reading ?? vehicle?.odometer ?? 0;
  const flaggedCount = useMemo(() => items.filter((i) => i.is_anomaly).length, [items]);

  const handleAccept = async (id: string) => {
    setActing(true);
    try {
      await api.acceptMaintenanceOdometerReading(id);
      toast.success("Reading kept");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't keep this reading. Try again.");
    } finally {
      setActing(false);
    }
  };

  const handleVoid = async (id: string) => {
    const reason = voidReason.trim();
    if (!reason) {
      toast.error("Type why this reading is wrong");
      return;
    }
    setActing(true);
    try {
      await api.voidMaintenanceOdometerReading(id, reason);
      toast.success("Reading voided — it no longer counts");
      setVoidId(null);
      setVoidReason("");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't void this reading. Try again.");
    } finally {
      setActing(false);
    }
  };

  if (!vehicle) return null;

  const sourcePills: Array<{ key: "all" | "flagged" | string; label: string; count?: number }> = [
    { key: "all", label: "All", count: items.length },
    { key: "flagged", label: "Check reading", count: flaggedCount },
    { key: "fuel", label: "Fuel" },
    { key: "check-in", label: "Check-in" },
    { key: "service", label: "Service" },
    { key: "manual", label: "Manual" },
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="rmt flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[560px] sm:rounded-l-[24px]"
        hideCloseButton
        data-testid="mm-odometer-history"
      >
        <div className="h-1 w-full shrink-0 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" />
        <div className="flex shrink-0 items-start gap-3 px-5 pb-4 pt-5 md:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <PlateBox plate={vehicle.licensePlate} />
              <SheetTitle className="min-w-0 truncate !text-[20px] md:!text-[22px]" style={headingFont}>
                {vehicleTitle(vehicle)}
              </SheetTitle>
            </div>
            <SheetDescription className="mt-1 text-[13px] text-[#64748b]">Odometer history and trusted readings</SheetDescription>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f1f5f9]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-[max(24px,env(safe-area-inset-bottom,0px))] md:px-6">
          <div className="rounded-[20px] border border-[#eef0f6] bg-white p-5 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-semibold text-[#475569] dark:text-slate-300">Current odometer</span>
              {currentReading > 0 ? <MChip tone="emerald">Trusted reading</MChip> : <MChip tone="neutral">No reading yet</MChip>}
            </div>
            <p className="mt-2 text-[32px] font-extrabold leading-tight tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
              {currentReading > 0 ? `${Math.round(currentReading).toLocaleString("en-US")} km` : "—"}
            </p>
            {vehicle.odometerMeta?.recordedAt ? (
              <p className="mt-1 text-[13px] text-[#64748b]">
                Latest trusted reading · {formatReadingDate(vehicle.odometerMeta.recordedAt)}
                {vehicle.odometerMeta.sourceLabel || vehicle.odometerMeta.source
                  ? ` · ${vehicle.odometerMeta.sourceLabel || sourceName(vehicle.odometerMeta.source)}`
                  : ""}
              </p>
            ) : null}
          </div>

          <div
            className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
            role="group"
            aria-label="Show readings from"
          >
            {sourcePills.map((pill) => {
              const active = sourceFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition",
                    active
                      ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_8px_20px_-10px_rgba(79,70,229,0.7)]"
                      : pill.key === "flagged"
                        ? "bg-[#fef3c7] text-[#b45309] hover:bg-[#fde68a]"
                        : "border-[1.5px] border-[#d7dbe8] bg-white text-[#334155] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
                  )}
                  onClick={() => setSourceFilter(pill.key)}
                >
                  {pill.label}
                  {pill.count != null ? (
                    <span className={cn("rounded-full px-1.5 text-[12px] tabular-nums", active ? "bg-white/25" : "bg-black/5")}>
                      {pill.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {loading ? (
            <ListSkeleton rows={5} itemClassName="h-20 rounded-[20px]" />
          ) : loadError ? (
            <div role="alert" className="rounded-[20px] bg-[#fff1f2] p-5 text-center">
              <p className="text-[15px] font-semibold text-[#be123c]">Couldn&apos;t load the readings</p>
              <p className="mt-1 text-[13px] text-[#64748b]">Check your connection and try again.</p>
              <button type="button" className={cn(btn.secondary, "mt-3")} onClick={() => void load()}>
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-[20px] bg-[#f5f6fe] p-6 text-center dark:bg-slate-800/60">
              <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
                {sourceFilter === "all" ? "No readings yet" : "No readings for this filter"}
              </p>
              {sourceFilter !== "all" ? (
                <button type="button" className={cn(btn.secondary, "mt-3")} onClick={() => setSourceFilter("all")}>
                  Show all readings
                </button>
              ) : (
                <p className="mt-1 text-[13px] text-[#64748b]">Readings from fuel, check-ins and services show here.</p>
              )}
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((row) => {
                const km = Number(row.reading ?? 0);
                const anomaly = Boolean(row.is_anomaly);
                const src = sourceName(row.source);
                return (
                  <li
                    key={row.id}
                    className={cn(
                      "flex flex-col gap-2 rounded-[20px] border p-4",
                      anomaly
                        ? "border-[#fde68a] bg-[#fffbeb] dark:border-amber-900 dark:bg-amber-950/20"
                        : "border-[#eef0f6] bg-white dark:border-slate-800 dark:bg-slate-900",
                    )}
                    data-testid="mm-odometer-reading"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] text-[#64748b]">
                        {formatReadingDate(row.recorded_at)}
                        {src ? ` · ${src}` : ""}
                      </span>
                      {anomaly ? <MChip tone="amber">Check reading</MChip> : <MChip tone="emerald">Trusted</MChip>}
                    </div>
                    <p className="text-[20px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">
                      {Math.round(km).toLocaleString("en-US")} km
                    </p>
                    {row.reference_label || row.reference_type ? (
                      <p className="text-[13px] text-[#475569] dark:text-slate-400">{referenceText(row.reference_label, row.reference_type)}</p>
                    ) : null}
                    {anomaly ? (
                      <>
                        <p className="text-[14px] text-[#92400e] dark:text-amber-200">
                          {row.anomaly_note || "This reading looks out of line. Check it."}
                        </p>
                        {voidId === row.id ? (
                          <div className="flex flex-col gap-2 rounded-2xl bg-white p-3 dark:bg-slate-900">
                            <label htmlFor={`void-${row.id}`} className="text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
                              Why is this reading wrong?
                            </label>
                            <Input
                              id={`void-${row.id}`}
                              className="h-12"
                              value={voidReason}
                              onChange={(e) => setVoidReason(e.target.value)}
                              placeholder="e.g. Digits typed the wrong way round"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                className="h-11 bg-white"
                                onClick={() => {
                                  setVoidId(null);
                                  setVoidReason("");
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                variant="destructive"
                                className="h-11"
                                disabled={acting}
                                onClick={() => void handleVoid(row.id)}
                              >
                                Void reading
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              className="h-11 bg-white"
                              disabled={acting}
                              onClick={() => void handleAccept(row.id)}
                            >
                              It&apos;s correct
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-11 border-[#fecdd3] bg-white text-[#be123c] hover:bg-[#fff1f2]"
                              disabled={acting}
                              onClick={() => {
                                setVoidId(row.id);
                                setVoidReason("");
                              }}
                            >
                              Void
                            </Button>
                          </div>
                        )}
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Maintenance → Schedule (Stitch screens 164/172 desktop, 121/125 phone): what is due on one car, in the
 * car maker's order. Overdue jobs can be ticked and put on a work order.
 */
import React, { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import { api } from "../../../services/api";
import { toast } from "sonner";
import { useIsMobile } from "../../ui/use-mobile";
import { cn } from "../../ui/utils";
import { btn, headingFont, MCard, StateEmpty, StateError, StateLoading } from "./maintLook";
import { MmDueStatusChip, mmFormatDueLine, type MmDueRow } from "./maintenanceMasterFleetUi";
import { PhoneFixed, PhoneFooter, PhoneHelp } from "../../phone/PhoneFrame";

type ScheduleCar = { vehicleId: string; licensePlate?: string; make?: string; model?: string; year?: string };

function carLabel(v: ScheduleCar): string {
  const name = [v.make, v.model, v.year].filter(Boolean).join(" ");
  return [name, v.licensePlate].filter(Boolean).join(" · ") || v.licensePlate || "Car";
}

export function MaintenanceScheduleTab({
  vehicles,
  carsLoading = false,
  canEdit = true,
}: {
  vehicles: ScheduleCar[];
  carsLoading?: boolean;
  /** Only people who can edit maintenance can tick jobs and make a work order. */
  canEdit?: boolean;
}) {
  const phone = useIsMobile();
  const [vehicleId, setVehicleId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (vid: string) => {
    if (!vid) return;
    setLoading(true);
    setError(false);
    try {
      const res = await api.getMaintenanceDueItems(vid);
      setRows((res.items || []) as Array<Record<string, unknown>>);
    } catch {
      setError(true);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (vehicles[0]?.vehicleId && !vehicleId) setVehicleId(vehicles[0].vehicleId);
  }, [vehicles, vehicleId]);

  useEffect(() => {
    setSelected(new Set());
    if (vehicleId) void load(vehicleId);
  }, [vehicleId, load]);

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const car = vehicles.find((v) => v.vehicleId === vehicleId);
  const carName = car ? [car.make, car.model, car.year].filter(Boolean).join(" ") || car.licensePlate || "this car" : "this car";
  const statusOf = (r: Record<string, unknown>) => String(r.due_status ?? r.dueStatus ?? "");
  const overdueCount = rows.filter((r) => statusOf(r) === "overdue").length;

  const createWorkOrder = async () => {
    if (!vehicleId || selected.size === 0) return;
    const overdue = rows.filter((r) => statusOf(r) === "overdue");
    const lines = overdue
      .filter((r) => selected.has(String(r.category_id ?? r.categoryId)))
      .map((r) => ({
        categoryId: String(r.category_id ?? r.categoryId),
        categoryCode: String(r.category_code ?? r.categoryCode ?? ""),
        categoryName: String(r.category_name ?? r.categoryName ?? "Service"),
        action: "replace" as const,
      }));
    if (!lines.length) {
      toast.error("Tick overdue jobs first.");
      return;
    }
    setCreating(true);
    try {
      await api.createWorkOrder({ vehicleId, status: "open", lines });
      toast.success("Work order created. It's in the Work orders tab.");
      setSelected(new Set());
      // Reload, so jobs now on a work order can't be put on a second one.
      await load(vehicleId);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The work order didn't save. Try again.");
    } finally {
      setCreating(false);
    }
  };

  const helper =
    selected.size === 0
      ? "Tick overdue jobs first."
      : `${selected.size === 1 ? "One overdue job" : `${selected.size} overdue jobs`} will go on a new work order for ${carName}.`;

  const createBtn = (
    <button
      type="button"
      className={cn(btn.primary, "whitespace-nowrap", phone && "h-[52px] w-full")}
      disabled={selected.size === 0 || creating}
      onClick={() => void createWorkOrder()}
      data-testid="schedule-create-wo"
    >
      Create work order ({selected.size})
    </button>
  );

  const carSelect = (
    <label className="block space-y-1.5 max-md:space-y-0">
      <span className="block max-md:sr-only text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Car</span>
      <select
        className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[15px] text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12 md:w-[360px]"
        value={vehicleId}
        onChange={(e) => setVehicleId(e.target.value)}
        data-testid="schedule-car"
      >
        {vehicles.map((v) => (
          <option key={v.vehicleId} value={v.vehicleId}>
            {carLabel(v)}
          </option>
        ))}
      </select>
    </label>
  );

  const sourceNote = (
    <p className="rounded-[20px] bg-[#eef2ff] p-4 text-[14px] text-[#3730a3] dark:bg-indigo-950/30 dark:text-indigo-100">
      Service schedules come from the car maker&apos;s manual, or from Roam&apos;s standard schedule when no manual page is on file yet.
    </p>
  );

  const tick = (cid: string, name: string) => {
    const on = selected.has(cid);
    return (
      <label className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(cid)} aria-label={`Put ${name} on a work order`} />
        <span
          aria-hidden
          className={cn(
            "inline-flex h-6 w-6 items-center justify-center rounded-md border-2",
            on ? "border-[#4f46e5] bg-[#4f46e5] text-white" : "border-[#cbd5e1] bg-white dark:bg-slate-900",
          )}
        >
          {on ? <Check className="h-4 w-4" /> : null}
        </span>
      </label>
    );
  };

  const list = rows.map((r, idx) => {
    const cid = String(r.category_id ?? r.categoryId ?? idx);
    const status = statusOf(r);
    const name = String(r.category_name ?? r.categoryName ?? "Service");
    return { r, cid, status, name, due: mmFormatDueLine(r as unknown as MmDueRow), on: selected.has(cid) };
  });

  if (!vehicles.length) {
    if (carsLoading) return <StateLoading label="Loading your cars…" />;
    return <StateEmpty title="No cars yet" message="Add a car to see what is due on it." />;
  }

  return (
    <div className="space-y-5 md:space-y-6" data-testid="maintenance-schedule">
      {phone ? (
        <>
          <PhoneFixed>{carSelect}</PhoneFixed>
          {canEdit ? <PhoneFooter>{createBtn}</PhoneFooter> : null}
          <PhoneHelp>
            Tick the overdue jobs, then create a work order. Service schedules come from the car maker&apos;s manual, or from Roam&apos;s standard schedule when no manual page is on file yet.
          </PhoneHelp>
        </>
      ) : (
        <MCard className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-3">
            <h2 className="text-[24px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
              Schedule
            </h2>
            {carSelect}
            <p className="text-[14px] text-[#64748b]">What is due on this car, in the car maker&apos;s order.</p>
          </div>
          <div className="flex flex-col items-end gap-2">
            {canEdit ? createBtn : null}
            <p className="text-[13px] text-[#64748b]" role="status">
              {helper}
            </p>
          </div>
        </MCard>
      )}

      {loading ? (
        <StateLoading label="Loading the schedule…" />
      ) : error ? (
        <StateError title="Couldn't load the schedule" message="Check your connection and try again." onRetry={() => void load(vehicleId)} />
      ) : !rows.length ? (
        <StateEmpty icon="event_available" title="Nothing scheduled for this car yet" message="Due jobs show here once the car has a service schedule." />
      ) : phone ? (
        <ul className="flex flex-col gap-2">
          {list.map(({ cid, status, name, due, on }) => (
            <li
              key={cid}
              className={cn(
                "flex min-h-[64px] items-center gap-2 rounded-[20px] border px-3 py-2 pr-4",
                on ? "border-[#c7d2fe] bg-[#eef2ff] dark:bg-indigo-950/30" : "border-[#eef0f6] bg-white dark:border-slate-800 dark:bg-slate-900",
              )}
            >
              {status === "overdue" ? tick(cid, name) : <span className="w-2 shrink-0" />}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{name}</span>
                  <MmDueStatusChip status={status} />
                </div>
                <p className="mt-0.5 text-[13px] text-[#64748b]">{due}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <MCard className="overflow-hidden p-0 md:p-0">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-b border-[#f0f2f8] text-left text-[13px] font-semibold text-[#64748b] dark:border-slate-800">
                <th className="w-16 px-4 py-3">Done?</th>
                <th className="px-4 py-3">Component</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
              {list.map(({ cid, status, name, due, on }) => (
                <tr key={cid} className={cn("h-16", on && "bg-[#eef2ff] dark:bg-indigo-950/30")}>
                  <td className="px-2.5">{status === "overdue" ? tick(cid, name) : null}</td>
                  <td className="px-4 font-semibold text-[#0b1026] dark:text-slate-100">{name}</td>
                  <td className="px-4">
                    <MmDueStatusChip status={status} />
                  </td>
                  <td className="px-4 text-[#475569] dark:text-slate-300">{due}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </MCard>
      )}

      {!phone && !loading && !error && rows.length ? (
        <p className="text-[13px] text-[#64748b]">
          {selected.size
            ? `The work order goes to ${car ? carLabel(car) : "this car"}.`
            : overdueCount
              ? `${overdueCount === 1 ? "1 overdue job" : `${overdueCount} overdue jobs`} can go on a work order. Tick it, then press Create work order.`
              : "Nothing is overdue on this car."}
        </p>
      ) : null}
      {!phone ? sourceNote : null}
    </div>
  );
}

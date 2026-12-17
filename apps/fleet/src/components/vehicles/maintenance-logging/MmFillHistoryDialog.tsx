/**
 * Step 7 (MER-11, MER-12): Fill in service history, ported from
 * docs/stitch/maintenance-rebuild-fleet/maintenance_fill_in_service_history.
 *
 * One row per part on the car's schedule: last done km, date, and "Check at next service" for a part nobody
 * can date. A part dated by a logged service is shown read-only with "From your service at …". Saving dates
 * each part and recomputes it; a part left undated stays "History unknown".
 */
import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, CircleHelp, Loader2, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import { Button } from "../../ui/button";
import { ListSkeleton } from "../../ui/LoadingSkeletons";
import { Dialog, DialogContent, DialogTitle } from "../../ui/dialog";
import {
  initialEdit,
  isLoggedService,
  partLabel,
  rowProblem,
  rowState,
  rowsToSave,
  type HistoryEdit,
  type HistoryPartRow,
} from "./fillHistoryModel";

const LAYER = "z-[60]";

type Loaded = Awaited<ReturnType<typeof api.getMaintenanceHistory>>;

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function MmFillHistoryDialog({
  open,
  onOpenChange,
  vehicleId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  onSaved?: () => void;
}) {
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [edits, setEdits] = useState<Record<string, HistoryEdit>>({});
  const [saving, setSaving] = useState(false);
  const today = todayIso();

  useEffect(() => {
    if (!open || !vehicleId) return;
    let live = true;
    setLoading(true);
    setLoadError("");
    api
      .getMaintenanceHistory(vehicleId)
      .then((res) => {
        if (!live) return;
        setData(res);
        const next: Record<string, HistoryEdit> = {};
        for (const p of res.parts) next[p.schedule_id] = initialEdit(p as HistoryPartRow);
        setEdits(next);
      })
      .catch((e: unknown) => live && setLoadError(e instanceof Error ? e.message : "Could not load the history."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [open, vehicleId]);

  const parts = (data?.parts ?? []) as HistoryPartRow[];
  const odometer = data?.vehicle.odometer ?? null;
  const toSave = useMemo(() => rowsToSave(parts, edits), [parts, edits]);
  const problems = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of parts) {
      if (isLoggedService(p)) continue;
      const e = edits[p.schedule_id];
      const problem = e ? rowProblem(e, odometer, today) : null;
      if (problem) out[p.schedule_id] = problem;
    }
    return out;
  }, [parts, edits, odometer, today]);
  const hasProblem = Object.keys(problems).length > 0;
  // The count follows what is typed, so it never says a part is unknown once it has a date.
  const unknownNow = parts.filter(
    (p) => !isLoggedService(p) && rowState(p, edits[p.schedule_id] ?? initialEdit(p)) !== "dated",
  ).length;
  const unknownLine =
    unknownNow === 0
      ? "Every part has a date now."
      : `${unknownNow} of ${parts.length} part${parts.length === 1 ? "" : "s"} ${unknownNow === 1 ? "has" : "have"} no known history.`;

  const setEdit = (id: string, patch: Partial<HistoryEdit>) =>
    setEdits((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { km: "", date: "", check: false }), ...patch } }));

  const save = async () => {
    if (!toSave.length || hasProblem) return;
    setSaving(true);
    try {
      const res = await api.saveMaintenanceHistory(vehicleId, toSave);
      const bits = [
        res.filled ? `${res.filled} part${res.filled === 1 ? "" : "s"} dated` : "",
        res.ticked ? `${res.ticked} to check at the next service` : "",
      ].filter(Boolean);
      toast.success(bits.length ? `Saved: ${bits.join(", ")}.` : "Saved.");
      onSaved?.();
      onOpenChange(false);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not save the history.");
    } finally {
      setSaving(false);
    }
  };

  const v = data?.vehicle;
  const carName = [v?.make, v?.model, v?.year].filter(Boolean).join(" ");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`rvd ${LAYER} max-w-[calc(100%-2rem)] sm:max-w-[960px] p-0 gap-0 overflow-hidden rounded-2xl rmt rounded-[28px] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-hidden max-md:rounded-none max-md:border-0 max-md:flex max-md:flex-col`}
        overlayClassName={LAYER}
        hideCloseButton
        data-testid="mm-fill-history-dialog"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 px-5 pt-6 pb-4 md:px-8 md:pt-7">
          <div className="min-w-0">
            <DialogTitle>Fill in service history</DialogTitle>
            {v ? (
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[15px] text-[#47464c]">
                <span>{carName || "This car"}</span>
                {v.licensePlate ? (
                  <span className="rounded-lg border border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold text-[#0b1026]">
                    {v.licensePlate}
                  </span>
                ) : null}
                {odometer != null ? <span>· now at {odometer.toLocaleString("en-US")} km</span> : null}
              </p>
            ) : null}
            <p className="mt-2 text-[15px] text-[#0b1c30]">
              Type the last km and date each part was done. Not sure? Tick Check at next service.
            </p>
          </div>
          <button
            type="button"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f1f5f9]"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto px-5 pb-4 md:px-8 max-md:max-h-none max-md:min-h-0 max-md:flex-1">
          {loading ? (
            <ListSkeleton rows={5} itemClassName="h-14 rounded-xl" className="py-4" />
          ) : loadError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{loadError}</div>
          ) : !parts.length ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-[15px] text-slate-700">
              This car has no scheduled parts yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {parts.map((p) => {
                const e = edits[p.schedule_id] ?? initialEdit(p);
                const logged = isLoggedService(p);
                const state = rowState(p, e);
                const problem = problems[p.schedule_id];
                return (
                  <li key={p.schedule_id} className="py-4" data-testid="mm-history-row">
                    <div className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 md:grid-cols-[48px_minmax(140px,1fr)_160px_160px_auto_auto]">
                      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5] md:h-12 md:w-12">
                        <Wrench className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 text-[16px] font-semibold text-[#0b1026] md:text-[17px]">{partLabel(p)}</span>
                      <label className="col-span-3 flex h-12 items-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 max-md:order-4 md:col-span-1 md:h-11">
                        <input
                          type="text"
                          inputMode="numeric"
                          className="rmt-bare w-full min-w-0 bg-transparent text-[15px] tabular-nums text-[#0b1c30] outline-none placeholder:text-[#78767d] disabled:text-[#47464c]"
                          placeholder="Last done km"
                          aria-label={`${partLabel(p)} last done km`}
                          value={e.km}
                          disabled={logged || saving}
                          onChange={(ev) => setEdit(p.schedule_id, { km: ev.target.value })}
                        />
                        <span className="text-[13px] font-semibold text-[#64748b]">km</span>
                      </label>
                      <input
                        type="date"
                        className="col-span-3 h-12 rounded-[14px] bg-white px-3 text-[15px] text-[#0b1026] outline-none disabled:text-[#64748b] max-md:order-5 md:col-span-1 md:h-11"
                        aria-label={`${partLabel(p)} last done date`}
                        max={today}
                        value={e.date}
                        disabled={logged || saving}
                        onChange={(ev) => setEdit(p.schedule_id, { date: ev.target.value })}
                      />
                      <label className={`col-span-3 flex min-h-[44px] items-center gap-2 text-[15px] text-[#0b1026] max-md:order-6 md:col-span-1 ${logged ? "opacity-40" : ""}`}>
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-[#4f46e5]"
                          checked={!logged && e.check && state !== "dated"}
                          disabled={logged || saving || state === "dated"}
                          onChange={(ev) => setEdit(p.schedule_id, { check: ev.target.checked })}
                        />
                        Check at next service
                      </label>
                      <span className="flex justify-end max-md:order-3 md:w-[150px]">
                        {state === "dated" ? (
                          <CheckCircle2 className="h-6 w-6 text-emerald-600" aria-label="Dated" />
                        ) : (
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#ede9fe] px-2.5 py-0.5 text-[13px] font-semibold text-[#6d28d9]">
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                            Last done unknown
                          </span>
                        )}
                      </span>
                    </div>
                    {logged ? (
                      <p className="mt-2 flex items-center gap-1.5 pl-[60px] text-[13px] text-[#47464c]">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        {p.from_service_vendor ? (
                          <>
                            From your service at <span className="font-semibold text-[#0b1c30]">{p.from_service_vendor}</span>
                          </>
                        ) : (
                          "From your service records"
                        )}
                      </p>
                    ) : null}
                    {problem ? <p className="mt-2 pl-[60px] text-[13px] text-red-700">{problem}</p> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t border-[#f0f2f8] bg-white px-5 pt-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] md:flex-row md:items-center md:justify-between md:px-8">
          <p className="text-[13px] text-[#64748b]" aria-live="polite">
            {data ? unknownLine : ""}
          </p>
          <div className="grid grid-cols-2 gap-3 md:flex">
            <Button type="button" variant="outline" className="h-12 min-w-[96px] bg-white" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="button"
              className="h-12 min-w-[120px]"
              disabled={saving || !toSave.length || hasProblem}
              onClick={save}
              data-testid="mm-history-save"
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save history
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

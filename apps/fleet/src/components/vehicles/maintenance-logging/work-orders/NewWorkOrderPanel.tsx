/**
 * F2 · New work order (docs/service-work-orders-plan.md, Stitch "new_work_order_side_panel"). A full-height side
 * panel: the car, who it goes to (the car's driver, changeable), the jobs filled in from the due list, "Also do a
 * full inspection", a note to the mechanic and the shop. Send to driver, or Save as draft.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search, Send, Store, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { Sheet, SheetContent, SheetTitle } from "../../../ui/sheet";
import { Switch } from "../../../ui/switch";
import type { StartData, SuggestedJob } from "./serviceWorkOrders";

const REASON_CHIP: Record<SuggestedJob["reason"], { text: string; cls: string }> = {
  overdue: { text: "Overdue", cls: "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200" },
  soon: { text: "Due soon", cls: "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200" },
  at_service: { text: "At this service", cls: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200" },
  added: { text: "Added", cls: "bg-surface-container text-on-surface-variant" },
};

const PRIMARY = "min-h-[44px] rounded-xl bg-[#1a1b22] px-5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]";
const SECONDARY = "min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-lowest px-5 text-sm font-semibold text-on-surface disabled:opacity-50";

type Job = SuggestedJob & { key: string };

export function NewWorkOrderPanel({
  open,
  onOpenChange,
  onSaved,
  onOpenExisting,
  initialVehicleId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (id: string, sent: boolean) => void;
  onOpenExisting?: (id: string) => void;
  initialVehicleId?: string | null;
}) {
  const [data, setData] = useState<StartData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [vehicleId, setVehicleId] = useState<string | null>(initialVehicleId ?? null);
  const [pickCar, setPickCar] = useState(!initialVehicleId);
  const [carQ, setCarQ] = useState("");
  const [driverId, setDriverId] = useState<string | null>(null);
  const [pickDriver, setPickDriver] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [addQ, setAddQ] = useState("");
  const [inspection, setInspection] = useState(false);
  const [note, setNote] = useState("");
  const [shop, setShop] = useState("");
  const [saving, setSaving] = useState<"send" | "draft" | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setError("");
    api
      .startServiceWorkOrder(vehicleId)
      .then((raw) => {
        if (!alive) return;
        const d = raw as unknown as StartData;
        setData(d);
        if (d.car) {
          setDriverId(d.driver?.id ?? null);
          setJobs([...(d.jobs ?? [])].map((j, i) => ({ ...j, key: `due-${i}` })));
        }
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : "Couldn't load the car."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [open, vehicleId, tick]);

  const driver = useMemo(() => data?.drivers.find((d) => d.id === driverId) ?? null, [data, driverId]);
  const cars = useMemo(() => {
    const q = carQ.trim().toLowerCase();
    return (data?.cars ?? []).filter((c) => !q || `${c.plate ?? ""} ${c.name ?? ""}`.toLowerCase().includes(q)).slice(0, 40);
  }, [data, carQ]);
  const moreJobs = useMemo(() => {
    const have = new Set(jobs.map((j) => j.name.toLowerCase()));
    const q = addQ.trim().toLowerCase();
    return (data?.more ?? []).filter((j) => !have.has(j.name.toLowerCase()) && (!q || j.name.toLowerCase().includes(q))).slice(0, 12);
  }, [data, jobs, addQ]);
  const ticked = jobs.filter((j) => j.ticked);
  const canSave = !!data?.car && (ticked.length > 0 || inspection);

  const addJob = (j: SuggestedJob) => {
    setJobs((cur) => [...cur, { ...j, ticked: true, key: `add-${cur.length}-${j.name}` }]);
    setAddQ("");
    setAddOpen(false);
  };

  const save = async (send: boolean) => {
    if (!data?.car || !canSave) return;
    if (send && !driverId) {
      toast.error("Pick who it goes to.");
      return;
    }
    setSaving(send ? "send" : "draft");
    try {
      const res = await api.createServiceWorkOrder({
        vehicleId: data.car.id,
        driverId,
        jobs: ticked.map((j) => ({ categoryId: j.categoryId, name: j.name, reason: j.reason, reasonLine: j.reasonLine })),
        inspection,
        note: note.trim() || null,
        shopName: shop.trim() || null,
        send,
        idempotencyKey: key,
      });
      toast.success(send ? `Sent to ${driver?.name ?? "the driver"}` : "Saved as a draft");
      onSaved(res.id, send);
      onOpenChange(false);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The work order didn't save. Try again.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" hideCloseButton className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[480px] rmt" data-testid="new-wo-panel">
        <div className="flex items-center justify-between border-b border-outline-variant/50 px-6 py-4">
          <SheetTitle className="text-lg font-semibold text-on-surface">New work order</SheetTitle>
          <button type="button" aria-label="Close" onClick={() => onOpenChange(false)} className="flex h-11 w-11 items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100">
              {error}
              <button type="button" className={`${SECONDARY} mt-3 block`} onClick={() => setTick((t) => t + 1)}>
                Try again
              </button>
            </div>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-on-surface">Car</h3>
            {data?.car && !pickCar ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="shrink-0 rounded-md bg-[#e6eeff] px-2 py-1 font-mono text-[13px] font-semibold text-[#0b1c30]">{data.car.plate ?? "—"}</span>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-on-surface">{data.car.name ?? "Car"}</div>
                    {data.car.odometer != null ? (
                      <div className="text-xs text-on-surface-variant">
                        Last reading {data.car.odometer.toLocaleString("en-US")} km
                        {data.car.odometerDate ? ` · ${new Date(`${data.car.odometerDate.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}
                      </div>
                    ) : null}
                  </div>
                </div>
                <button type="button" className={`${SECONDARY} px-4`} onClick={() => setPickCar(true)}>
                  Change
                </button>
              </div>
            ) : (
              <div className="space-y-2 rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
                  <input
                    value={carQ}
                    onChange={(e) => setCarQ(e.target.value)}
                    placeholder="Search plate or car…"
                    className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm"
                    data-testid="wo-car-search"
                  />
                </div>
                {loading && !data ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-on-surface-variant" /> : null}
                <ul className="max-h-64 divide-y divide-outline-variant/40 overflow-y-auto">
                  {cars.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="flex min-h-[44px] w-full items-center gap-3 px-2 py-2 text-left hover:bg-surface-container-low"
                        onClick={() => {
                          setVehicleId(c.id);
                          setPickCar(false);
                          setCarQ("");
                        }}
                      >
                        <span className="rounded-md bg-[#e6eeff] px-2 py-0.5 font-mono text-[12px] font-semibold text-[#0b1c30]">{c.plate ?? "—"}</span>
                        <span className="text-sm text-on-surface">{c.name ?? ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {data?.car && data.openWorkOrderId ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
              This car already has an open work order.
              {onOpenExisting ? (
                <button type="button" className={`${SECONDARY} mt-3 block`} onClick={() => onOpenExisting(String(data.openWorkOrderId))}>
                  Open that one
                </button>
              ) : null}
            </div>
          ) : null}

          {data?.car ? (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-medium text-on-surface">Send to</h3>
                {!pickDriver && driver ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                        {driver.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-medium text-on-surface">{driver.name}</div>
                        <div className="text-xs text-on-surface-variant">{driver.id === data.driver?.id ? "The car's driver" : "Picked by you"}</div>
                      </div>
                    </div>
                    <button type="button" className={`${SECONDARY} px-4`} onClick={() => setPickDriver(true)}>
                      Change
                    </button>
                  </div>
                ) : (
                  <select
                    value={driverId ?? ""}
                    onChange={(e) => {
                      setDriverId(e.target.value || null);
                      setPickDriver(false);
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm"
                    data-testid="wo-driver"
                  >
                    <option value="">Pick a driver…</option>
                    {data.drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Jobs</h3>
                <p className="text-sm text-on-surface-variant">Filled in from what's due. Untick anything you don't want done now.</p>
                {jobs.length ? (
                  <ul className="divide-y divide-outline-variant/40 rounded-xl border border-outline-variant/60 bg-surface-container-lowest">
                    {jobs.map((j) => (
                      <li key={j.key}>
                        <label className="flex min-h-[56px] cursor-pointer items-start gap-3 px-4 py-3">
                          <input
                            type="checkbox"
                            checked={j.ticked}
                            onChange={(e) => setJobs((cur) => cur.map((x) => (x.key === j.key ? { ...x, ticked: e.target.checked } : x)))}
                            className="mt-0.5 h-5 w-5 shrink-0 accent-[#1a1b22]"
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-on-surface">{j.name}</span>
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${REASON_CHIP[j.reason].cls}`}>{REASON_CHIP[j.reason].text}</span>
                            </span>
                            {j.reasonLine ? <span className="mt-0.5 block text-xs text-on-surface-variant">{j.reasonLine}</span> : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-xl border border-dashed border-outline-variant p-4 text-sm text-on-surface-variant">Nothing is due on this car. Add a job, or ask for a full inspection.</p>
                )}
                {addOpen ? (
                  <div className="space-y-2 rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-3">
                    <input
                      autoFocus
                      value={addQ}
                      onChange={(e) => setAddQ(e.target.value)}
                      placeholder="Search a job, or type one"
                      className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm"
                      data-testid="wo-add-job"
                    />
                    <ul className="max-h-56 overflow-y-auto">
                      {moreJobs.map((j) => (
                        <li key={j.name}>
                          <button type="button" className="flex min-h-[44px] w-full items-center px-2 text-left text-sm hover:bg-surface-container-low" onClick={() => addJob(j)}>
                            {j.name}
                          </button>
                        </li>
                      ))}
                      {addQ.trim().length >= 2 && !moreJobs.some((j) => j.name.toLowerCase() === addQ.trim().toLowerCase()) ? (
                        <li>
                          <button
                            type="button"
                            className="flex min-h-[44px] w-full items-center gap-2 px-2 text-left text-sm font-medium hover:bg-surface-container-low"
                            onClick={() => addJob({ categoryId: null, name: addQ.trim(), reason: "added", reasonLine: "", ticked: true })}
                          >
                            <Plus className="h-4 w-4" /> Add “{addQ.trim()}”
                          </button>
                        </li>
                      ) : null}
                    </ul>
                  </div>
                ) : (
                  <button type="button" className={`${SECONDARY} flex w-full items-center justify-center gap-2`} onClick={() => setAddOpen(true)}>
                    <Plus className="h-4 w-4" /> Add a job
                  </button>
                )}
              </section>

              <section className="flex items-start justify-between gap-4 rounded-xl bg-indigo-50/70 p-4 dark:bg-indigo-950/30">
                <div>
                  <div className="font-medium text-on-surface">Also do a full inspection</div>
                  <p className="mt-0.5 text-sm text-on-surface-variant">The mechanic checks the whole car and prices what he finds. You choose what to pay for.</p>
                </div>
                <Switch checked={inspection} onCheckedChange={setInspection} aria-label="Also do a full inspection" data-testid="wo-inspection" />
              </section>

              <section className="space-y-2">
                <label className="text-sm font-medium text-on-surface" htmlFor="wo-note">
                  Note to the mechanic <span className="font-normal text-on-surface-variant">(optional)</span>
                </label>
                <textarea
                  id="wo-note"
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm"
                  placeholder="e.g. Please check the rear — the driver says it knocks over bumps."
                />
              </section>

              <section className="space-y-2">
                <label className="text-sm font-medium text-on-surface" htmlFor="wo-shop">
                  Shop <span className="font-normal text-on-surface-variant">(optional)</span>
                </label>
                <div className="relative">
                  <Store className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
                  <input
                    id="wo-shop"
                    list="wo-shops"
                    value={shop}
                    maxLength={120}
                    onChange={(e) => setShop(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm"
                    placeholder="Any shop the driver likes"
                  />
                  <datalist id="wo-shops">
                    {(data.shops ?? []).map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </section>
            </>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-outline-variant/50 px-6 py-4">
          <button type="button" className={SECONDARY} disabled={!canSave || !!saving} onClick={() => void save(false)}>
            {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save as draft"}
          </button>
          <button type="button" className={`${PRIMARY} flex items-center gap-2`} disabled={!canSave || !!saving || !!data?.openWorkOrderId} onClick={() => void save(true)} data-testid="wo-send">
            {saving === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Send to driver
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

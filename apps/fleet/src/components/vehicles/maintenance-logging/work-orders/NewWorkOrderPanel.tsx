/**
 * F2 · New work order (docs/service-work-orders-plan.md, Stitch "new_work_order_side_panel"). A full-height side
 * panel: the car, who it goes to (the car's driver, changeable), the jobs filled in from the due list, "Also do a
 * full inspection", a note to the mechanic and the shop. Send to driver, or Save as draft.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search, Send, Store, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../../ui/sheet";
import { Switch } from "../../../ui/switch";
import type { StartData, SuggestedJob } from "./serviceWorkOrders";

const REASON_CHIP: Record<SuggestedJob["reason"], { text: string; cls: string }> = {
  overdue: { text: "Overdue", cls: "bg-[#ffe4e6] text-[#be123c]" },
  soon: { text: "Due soon", cls: "bg-[#fef3c7] text-[#b45309]" },
  at_service: { text: "At this service", cls: "bg-[#e0e7ff] text-[#4338ca]" },
  added: { text: "Added", cls: "bg-[#f1f5f9] text-[#334155]" },
};

const PRIMARY =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] px-5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] disabled:opacity-50 disabled:shadow-none max-md:min-h-[52px]";
const SECONDARY =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-5 text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const PLATE = "shrink-0 rounded-lg border-[1.5px] border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold tracking-wide text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const LABEL = "text-[15px] font-semibold text-[#0b1026] dark:text-slate-100";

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
      <SheetContent side="right" hideCloseButton className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[480px] sm:rounded-l-[24px] rmt" data-testid="new-wo-panel">
        <div className="flex items-center justify-between border-b border-[#f0f2f8] px-5 py-4 dark:border-slate-800 md:px-6">
          <SheetTitle className="!text-[22px] !font-bold text-[#0b1026] dark:text-slate-50">New work order</SheetTitle>
          <SheetDescription className="sr-only">Pick a car, its jobs and who it goes to.</SheetDescription>
          <button type="button" aria-label="Close" onClick={() => onOpenChange(false)} className="flex h-11 w-11 items-center justify-center rounded-full text-[#475569] hover:bg-[#f1f5f9]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 md:px-6">
          {error ? (
            <div role="alert" className="rounded-2xl bg-[#fff1f2] p-4 text-[14px] text-[#be123c] dark:bg-rose-950/30 dark:text-rose-200">
              {error}
              <button type="button" className={`${SECONDARY} mt-3 block`} onClick={() => setTick((t) => t + 1)}>
                Try again
              </button>
            </div>
          ) : null}

          <section className="space-y-2">
            <h3 className={LABEL}>Car</h3>
            {data?.car && !pickCar ? (
              <div className="flex items-center justify-between gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={PLATE}>{data.car.plate ?? "—"}</span>
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{data.car.name ?? "Car"}</div>
                    {data.car.odometer != null ? (
                      <div className="text-[13px] text-[#64748b]">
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
              <div className="space-y-2">
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#94a3b8]" />
                  <input
                    type="search"
                    aria-label="Search plate or car"
                    value={carQ}
                    onChange={(e) => setCarQ(e.target.value)}
                    placeholder="Search plate or car…"
                    className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-4 text-[15px] max-md:h-[52px] dark:border-slate-600 dark:bg-slate-900"
                    data-testid="wo-car-search"
                  />
                </div>
                {loading && !data ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#64748b]" aria-label="Loading cars" /> : null}
                <ul className="max-h-80 divide-y divide-[#f0f2f8] overflow-y-auto rounded-[20px] border border-[#eef0f6] bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  {cars.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-[#f5f6fe] dark:hover:bg-slate-800"
                        onClick={() => {
                          setVehicleId(c.id);
                          setPickCar(false);
                          setCarQ("");
                        }}
                      >
                        <span className={PLATE}>{c.plate ?? "—"}</span>
                        <span className="text-[15px] text-[#0b1026] dark:text-slate-100">{c.name ?? ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!data?.car ? <p className="text-[13px] text-[#64748b]">Pick the car first. Its due jobs and driver fill in next.</p> : null}
              </div>
            )}
          </section>

          {data?.car && data.openWorkOrderId ? (
            <div className="rounded-2xl bg-[#fef3c7] p-4 text-[14px] text-[#78350f] dark:bg-amber-950/30 dark:text-amber-100">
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
                <h3 className={LABEL}>Send to</h3>
                {!pickDriver && driver ? (
                  <div className="flex items-center justify-between gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex min-w-0 items-center gap-3">
                      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] text-[14px] font-bold text-white">
                        {driver.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{driver.name}</div>
                        <div className="text-[13px] text-[#64748b]">{driver.id === data.driver?.id ? "The car's driver" : "Picked by you"}</div>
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
                    aria-label="Send to"
                    className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[15px] dark:border-slate-600 dark:bg-slate-900"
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
                <h3 className={LABEL}>Jobs</h3>
                <p className="text-[13px] text-[#64748b]">Filled in from what's due. Untick anything you don't want done now.</p>
                {jobs.length ? (
                  <ul className="divide-y divide-[#f0f2f8] rounded-[20px] border border-[#eef0f6] bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {jobs.map((j) => (
                      <li key={j.key}>
                        <label className="flex min-h-[64px] cursor-pointer items-start gap-3 px-4 py-3">
                          <input
                            type="checkbox"
                            checked={j.ticked}
                            onChange={(e) => setJobs((cur) => cur.map((x) => (x.key === j.key ? { ...x, ticked: e.target.checked } : x)))}
                            className="mt-0.5 h-5 w-5 shrink-0 accent-[#4f46e5]"
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{j.name}</span>
                              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${REASON_CHIP[j.reason].cls}`}>
                                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                                {REASON_CHIP[j.reason].text}
                              </span>
                            </span>
                            {j.reasonLine ? <span className="mt-0.5 block text-[13px] text-[#64748b]">{j.reasonLine}</span> : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-[20px] border-[1.5px] border-dashed border-[#d7dbe8] bg-[#f8f9fe] p-4 text-[14px] text-[#475569] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">Nothing is due on this car. Add a job, or ask for a full inspection.</p>
                )}
                {addOpen ? (
                  <div className="space-y-2 rounded-[20px] border border-[#eef0f6] bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                    <input
                      autoFocus
                      aria-label="Search a job, or type one"
                      value={addQ}
                      onChange={(e) => setAddQ(e.target.value)}
                      placeholder="Search a job, or type one"
                      className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] dark:border-slate-600 dark:bg-slate-900"
                      data-testid="wo-add-job"
                    />
                    <ul className="max-h-56 overflow-y-auto">
                      {moreJobs.map((j) => (
                        <li key={j.name}>
                          <button type="button" className="flex min-h-[48px] w-full items-center rounded-xl px-3 text-left text-[15px] hover:bg-[#f5f6fe] dark:hover:bg-slate-800" onClick={() => addJob(j)}>
                            {j.name}
                          </button>
                        </li>
                      ))}
                      {addQ.trim().length >= 2 && !moreJobs.some((j) => j.name.toLowerCase() === addQ.trim().toLowerCase()) ? (
                        <li>
                          <button
                            type="button"
                            className="flex min-h-[48px] w-full items-center gap-2 rounded-xl px-3 text-left text-[15px] font-semibold text-[#4f46e5] hover:bg-[#f5f6fe] dark:hover:bg-slate-800"
                            onClick={() => addJob({ categoryId: null, name: addQ.trim(), reason: "added", reasonLine: "", ticked: true })}
                          >
                            <Plus className="h-4 w-4" /> Add “{addQ.trim()}”
                          </button>
                        </li>
                      ) : null}
                    </ul>
                  </div>
                ) : (
                  <button type="button" className={`${SECONDARY} w-full border-dashed max-md:min-h-[52px]`} onClick={() => setAddOpen(true)}>
                    <Plus className="h-4 w-4" /> Add a job
                  </button>
                )}
              </section>

              <section className="flex items-start justify-between gap-4 rounded-[20px] bg-[#eef2ff] p-4 dark:bg-indigo-950/30">
                <div>
                  <div className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">Also do a full inspection</div>
                  <p className="mt-0.5 text-[13px] text-[#475569] dark:text-slate-400">The mechanic checks the whole car and prices what they find. You choose what to pay for.</p>
                </div>
                <Switch checked={inspection} onCheckedChange={setInspection} aria-label="Also do a full inspection" data-testid="wo-inspection" />
              </section>

              <section className="space-y-2">
                <label className={LABEL} htmlFor="wo-note">
                  Note to the mechanic <span className="font-normal text-[#64748b]">(optional)</span>
                </label>
                <textarea
                  id="wo-note"
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  className="min-h-[96px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white p-3 text-[15px] dark:border-slate-600 dark:bg-slate-900"
                  placeholder="e.g. Please check the rear — the driver says it knocks over bumps."
                />
              </section>

              <section className="space-y-2">
                <label className={LABEL} htmlFor="wo-shop">
                  Shop <span className="font-normal text-[#64748b]">(optional)</span>
                </label>
                <div className="relative">
                  <Store aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#94a3b8]" />
                  <input
                    id="wo-shop"
                    list="wo-shops"
                    value={shop}
                    maxLength={120}
                    onChange={(e) => setShop(e.target.value)}
                    className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-4 text-[15px] dark:border-slate-600 dark:bg-slate-900"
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

        <div className="border-t border-[#f0f2f8] px-5 pt-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] dark:border-slate-800 md:px-6">
          {!canSave ? (
            <p className="mb-3 text-[13px] text-[#64748b]" role="status">
              {!data?.car ? "Pick a car first." : "Tick a job or turn on full inspection first."}
            </p>
          ) : null}
          <div className="flex items-center gap-3">
          <button type="button" className={`${SECONDARY} flex-1`} disabled={!canSave || !!saving} onClick={() => void save(false)}>
            {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save as draft"}
          </button>
          <button type="button" className={`${PRIMARY} flex-1`} disabled={!canSave || !!saving || !!data?.openWorkOrderId} onClick={() => void save(true)} data-testid="wo-send">
            {saving === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Send to driver
          </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

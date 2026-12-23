/**
 * Maintenance step 11 (MER-15): the Work orders tab and the one-work-order panel, ported from
 * docs/stitch/maintenance-rebuild-fleet/maintenance_work_orders and maintenance_work_order_panel with the Round 2
 * drops (no "vehicles off operational duty", intake slots, month ranges, "Dispatch triage", estimates or file
 * sizes). Tiles: AT THE GARAGE / WAITING TO GO IN / DONE THIS MONTH (a count of work orders, not money).
 *
 * Not in this step: "New work order", "+ Add a job" and the panel's Do-not-drive switch (step 12).
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import type { WorkOrderBoardCard } from "../../../../types/maintenance";
import { Button } from "../../../ui/button";
import { ListSkeleton, ValueSkeleton } from "../../../ui/LoadingSkeletons";
import { Sheet, SheetContent } from "../../../ui/sheet";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { PlateBox, StatCard, StateEmpty, StateError, headingFont } from "../maintLook";
import {
  boardActions,
  boardSections,
  carName,
  money,
  reasonProblem,
  whenLine,
  type Board,
  type BoardFilter,
} from "./workOrderBoardModel";
import { PhoneSearch } from '../../../phone/PhoneFrame';

const STAGE_CHIP: Record<WorkOrderBoardCard["stage"], string> = {
  decision: "bg-[#ede9fe] text-[#6d28d9]",
  waiting: "bg-[#e0e7ff] text-[#4338ca]",
  garage: "bg-[#fef3c7] text-[#b45309]",
  saving: "bg-[#f1f5f9] text-[#334155]",
  done: "bg-[#d1fae5] text-[#047857]",
  cancelled: "bg-[#f1f5f9] text-[#475569]",
};

function StageChip({ w }: { w: WorkOrderBoardCard }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${STAGE_CHIP[w.stage]}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {w.stageLabel}
    </span>
  );
}

function Plate({ plate }: { plate: string | null }) {
  return plate ? <PlateBox plate={plate} /> : <span className="text-[13px] text-[#64748b]">No plate</span>;
}

type ReasonAsk = { card: WorkOrderBoardCard; kind: "cancel" | "decline" } | null;

export function WorkOrdersTab({
  onMarkDone,
  onViewService,
  openWorkOrderId,
  onOpenedWorkOrder,
  canEdit = true,
}: {
  /** Opens Log service on the work order's driver request; saving it finishes the work order. */
  onMarkDone: (card: WorkOrderBoardCard) => void;
  onViewService: (card: WorkOrderBoardCard) => void;
  /** A request card's "Open work order": the tab opens that work order's panel. */
  openWorkOrderId?: string | null;
  onOpenedWorkOrder?: () => void;
  canEdit?: boolean;
}) {
  const [board, setBoard] = useState<Board & { tiles?: { atGarage: number; waiting: number; doneThisMonth: number; needsDecision: number } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<BoardFilter>("open");
  const [q, setQ] = useState("");
  const [panelId, setPanelId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<ReasonAsk>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setBoard(await api.getWorkOrderBoard());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load work orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!openWorkOrderId) return;
    setPanelId(openWorkOrderId);
    onOpenedWorkOrder?.();
  }, [openWorkOrderId, onOpenedWorkOrder]);

  const all = useMemo(() => (board ? [...board.open, ...board.done, ...board.cancelled] : []), [board]);
  const panel = panelId ? all.find((w) => w.id === panelId) ?? null : null;
  const sections = board ? boardSections(board, filter, q) : { open: [], done: [], cancelled: [] };

  const run = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(id);
    try {
      await fn();
      toast.success(ok);
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const approve = (w: WorkOrderBoardCard) =>
    run(w.id, () => api.triageMaintenanceWorkOrder(w.id, { action: "approve" }), "Approved — waiting to go in");
  const takeIn = (w: WorkOrderBoardCard) =>
    run(w.id, () => api.moveWorkOrder(w.id, { status: "in_shop" }), "Marked as at the garage");
  const submitReason = async () => {
    if (!ask || reasonProblem(reason)) return;
    const { card, kind } = ask;
    await run(
      card.id,
      () =>
        kind === "decline"
          ? api.triageMaintenanceWorkOrder(card.id, { action: "decline", reason: reason.trim() })
          : api.moveWorkOrder(card.id, { status: "cancelled", cancelReason: reason.trim() }),
      kind === "decline" ? "Request declined" : "Work order cancelled",
    );
    setAsk(null);
    setReason("");
    setPanelId(null);
  };

  const actionButtons = (w: WorkOrderBoardCard, inPanel = false) => {
    const a = boardActions(w);
    if (!canEdit) {
      return a.viewService ? (
        <Button type="button" variant="outline" className="h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe]" onClick={() => onViewService(w)}>View service</Button>
      ) : null;
    }
    const isBusy = busy === w.id;
    return (
      <div className={`flex flex-wrap gap-2 ${inPanel ? "justify-end" : ""}`}>
        {!inPanel && !a.viewService ? (
          <Button type="button" variant="outline" className="h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe]" onClick={() => setPanelId(w.id)}>Open</Button>
        ) : null}
        {a.decline ? (
          <Button type="button" variant="outline" className="h-11 rounded-[14px] border-[1.5px] border-[#fda4af] bg-white text-[#be123c] hover:bg-[#fff1f2]" disabled={isBusy} onClick={() => setAsk({ card: w, kind: "decline" })}>
            Decline
          </Button>
        ) : null}
        {a.cancel ? (
          <Button type="button" variant="outline" className="h-11 rounded-[14px] border-[1.5px] border-[#fda4af] bg-white text-[#be123c] hover:bg-[#fff1f2]" disabled={isBusy} onClick={() => setAsk({ card: w, kind: "cancel" })}>
            Cancel work order
          </Button>
        ) : null}
        {a.takeIn ? (
          <Button type="button" variant="outline" className="h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe]" disabled={isBusy} onClick={() => void takeIn(w)}>
            It's at the garage
          </Button>
        ) : null}
        {a.approve ? (
          <Button type="button" className="h-11 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105" disabled={isBusy} onClick={() => void approve(w)}>
            {isBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Approve
          </Button>
        ) : null}
        {a.markDone ? (
          <Button type="button" className="h-11 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105" disabled={isBusy} onClick={() => { setPanelId(null); onMarkDone(w); }}>
            Mark done and log service
          </Button>
        ) : null}
        {a.viewService ? (
          <Button type="button" variant="outline" className="h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe]" onClick={() => onViewService(w)}>View service</Button>
        ) : null}
      </div>
    );
  };

  /** First load: keep tiles, filters and search on screen; only the numbers and lists wait. */
  const firstLoad = loading && !board;
  if (!firstLoad && error && !board) {
    return (
      <StateError title="Couldn't load work orders" message={error} onRetry={() => void load()} />
    );
  }

  const tiles = board?.tiles ?? { atGarage: 0, waiting: 0, doneThisMonth: 0, needsDecision: 0 };

  return (
    <div className="space-y-5" data-testid="work-orders-tab">
      <div className="grid grid-cols-3 gap-3 md:gap-4">
        {[
          { label: "At the garage", n: tiles.atGarage, tone: "amber" as const, icon: "garage_home" },
          { label: "Waiting to go in", n: tiles.waiting, tone: "indigo" as const, icon: "schedule" },
          { label: "Done this month", n: tiles.doneThisMonth, tone: "sky" as const, icon: "task_alt" },
        ].map((t) => (
          <StatCard
            key={t.label}
            compact
            tone={t.tone}
            icon={<span className="material-symbols-outlined text-[22px]">{t.icon}</span>}
            value={firstLoad ? <ValueSkeleton className="block h-7 w-12" /> : t.n}
            label={t.label}
          />
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {(["open", "done", "cancelled", "all"] as BoardFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-[44px] rounded-full px-4 text-[14px] font-semibold ${
                filter === f ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105" : "border-[1.5px] border-[#d7dbe8] bg-white text-[#334155] hover:bg-[#f5f6fe]"
              }`}
            >
              {f === "open" ? `Open${board?.open.length ? ` · ${board.open.length}` : ""}` : f[0].toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        <PhoneSearch value={q} onChange={setQ} label="Search plate, garage or job">
        <label className="flex h-12 items-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 focus-within:ring-2 focus-within:ring-[#c7d2fe] sm:w-[340px]">
          <Search className="h-4 w-4 text-[#64748b]" />
          <input
            className="rmt-bare w-full bg-transparent text-[15px] outline-none"
            placeholder="Search plate, garage or job…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        </PhoneSearch>
      </div>

      {firstLoad ? (
        <ListSkeleton rows={3} itemClassName="h-28 rounded-xl" />
      ) : null}

      {!firstLoad && (filter === "open" || filter === "all") ? (
        <section>
          <h3 className="mb-3 text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Open · {sections.open.length}</h3>
          {sections.open.length ? (
            <ul className="space-y-3">
              {sections.open.map((w) => (
                <li key={w.id} className="rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900" data-testid="wo-card">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Plate plate={w.plate} />
                        <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">{carName(w)}</span>
                        <StageChip w={w} />
                      </div>
                      <p className="text-[14px] text-[#475569]">
                        {w.garage ? <span className="font-medium text-[#0b1026]">{w.garage} · </span> : null}
                        <span className={w.stage === "garage" ? "text-[#b45309]" : ""}>{whenLine(w)}</span>
                      </p>
                      {w.jobs.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {w.jobs.map((j) => (
                            <span key={j} className="rounded-full bg-[#eef2ff] px-3 py-1 text-[13px] font-medium text-[#3730a3]">{j}</span>
                          ))}
                        </div>
                      ) : null}
                      {w.request?.text ? (
                        <p className="rounded-[14px] bg-[#f5f6fe] px-3 py-2 text-[14px] text-[#475569]">
                          From the driver's request: <span className="italic">"{w.request.text}"</span>
                        </p>
                      ) : null}
                    </div>
                    <div className="shrink-0">{actionButtons(w)}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <StateEmpty icon="assignment" title="No open work orders" message="A driver's request shows here once it's sent." />
          )}
        </section>
      ) : null}

      {!firstLoad && (filter === "done" || filter === "all") && (
        <section>
          <h3 className="mb-3 text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Done recently</h3>
          {sections.done.length ? (
            <ul className="divide-y divide-[#f0f2f8] overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white dark:border-slate-800 dark:bg-slate-900">
              {sections.done.map((w) => (
                <li key={w.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-[14px]">
                    <Plate plate={w.plate} />
                    <span className="font-semibold">{carName(w)}</span>
                    {w.garage ? <span className="text-[#475569]">{w.garage}</span> : null}
                    <span className="text-[#64748b]">· {whenLine(w)}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    {money(w.total) ? <span className="text-[15px] font-bold tabular-nums text-[#0b1026]">{money(w.total)}</span> : null}
                    <StageChip w={w} />
                    {actionButtons(w)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-[#64748b]">Nothing done yet.</p>
          )}
        </section>
      )}

      {!firstLoad && (filter === "cancelled" || filter === "all") && (
        <section>
          <h3 className="mb-3 text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Cancelled</h3>
          {sections.cancelled.length ? (
            <ul className="divide-y divide-[#f0f2f8] overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white dark:border-slate-800 dark:bg-slate-900">
              {sections.cancelled.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 p-4 text-[14px]">
                  <Plate plate={w.plate} />
                  <span className="font-semibold">{carName(w)}</span>
                  <span className="text-[#64748b]">· {whenLine(w)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-[#64748b]">Nothing cancelled.</p>
          )}
        </section>
      )}

      <Sheet open={!!panel} onOpenChange={(o) => !o && setPanelId(null)}>
        <SheetContent side="right" hideCloseButton className="flex w-full flex-col overflow-hidden p-0 sm:max-w-[600px] sm:rounded-l-[28px] rmt" data-testid="wo-panel">
          {panel ? (
            <>
              <div className="flex items-start justify-between border-b px-6 py-5">
                <div>
                  <p className="text-[14px] font-semibold text-[#64748b]">Work order</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Plate plate={panel.plate} />
                    <span className="text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{carName(panel)}</span>
                    <StageChip w={panel} />
                  </div>
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11 rounded-full" onClick={() => setPanelId(null)} aria-label="Close">
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                <section className="rounded-[20px] bg-[#eef2ff] p-5 dark:bg-indigo-950/30">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[17px] font-semibold">Where and when</h4>
                    {panel.priority ? (
                      <span className="rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[13px] font-semibold text-[#b45309]">{panel.priority}</span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-[15px] font-medium">{panel.garage ?? "Garage not chosen yet"}</p>
                  <p className="mt-1 text-[14px] text-[#475569]">{whenLine(panel)}</p>
                </section>
                {panel.request ? (
                  <section className="rounded-[20px] border border-[#eef0f6] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <h4 className="text-[17px] font-semibold">Came from</h4>
                    <div className="mt-3 rounded-[16px] bg-[#f5f6fe] p-4">
                      <p className="text-[13px] text-[#64748b]">
                        Driver request{panel.request.type ? ` · ${panel.request.type}` : ""}
                        {panel.request.priority ? ` · Priority: ${panel.request.priority}` : ""}
                      </p>
                      {panel.request.text ? <p className="mt-2 text-[15px] italic">"{panel.request.text}"</p> : null}
                      {panel.request.photoUrl ? (
                        <img src={panel.request.photoUrl} alt="Photo from the driver" className="mt-3 h-24 w-24 rounded-lg object-cover" />
                      ) : null}
                    </div>
                  </section>
                ) : null}
                <section className="rounded-[20px] border border-[#eef0f6] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h4 className="text-[17px] font-semibold">Jobs</h4>
                  {panel.jobs.length ? (
                    <ul className="mt-3 space-y-2">
                      {panel.jobs.map((j) => (
                        <li key={j} className="flex items-center gap-3 rounded-xl bg-white">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
                            <span className="material-symbols-outlined text-[18px]">build</span>
                          </span>
                          <span className="flex-1 text-[15px]">{j}</span>
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${panel.stage === "done" ? "bg-[#d1fae5] text-[#047857]" : "bg-[#fef3c7] text-[#b45309]"}`}>
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                            {panel.stage === "done" ? "Done" : "Not done yet"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[14px] text-[#64748b]">
                      No jobs listed yet. They are added when the service is logged.
                    </p>
                  )}
                </section>
              </div>
              <div className="border-t border-[#eef0f6] bg-white px-6 py-4">{actionButtons(panel, true)}</div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={!!ask} onOpenChange={(o) => { if (!o) { setAsk(null); setReason(""); } }}>
        <DialogContent className="sm:max-w-[520px] rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,var(--safe-b))]">
          <DialogHeader>
            <DialogTitle>{ask?.kind === "decline" ? "Decline this request?" : "Cancel this work order?"}</DialogTitle>
          </DialogHeader>
          <label className="block">
            <span className="text-[15px] font-semibold text-[#0b1026]">Why?</span>
            <textarea
              className="mt-1 min-h-[88px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] p-3 text-[15px]"
              placeholder={ask?.kind === "decline" ? "For example: checked it, nothing wrong" : "For example: the driver fixed it"}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {reason && reasonProblem(reason) ? <p className="text-[13px] text-red-700">{reasonProblem(reason)}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-12 max-md:h-[52px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe]" onClick={() => { setAsk(null); setReason(""); }}>Keep it</Button>
            <Button
              type="button"
              className="h-12 max-md:h-[52px] rounded-[14px] bg-[#e11d48] text-white hover:bg-[#be123c]"
              disabled={!!reasonProblem(reason) || busy === ask?.card.id}
              onClick={() => void submitReason()}
            >
              {ask?.kind === "decline" ? "Decline" : "Cancel work order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

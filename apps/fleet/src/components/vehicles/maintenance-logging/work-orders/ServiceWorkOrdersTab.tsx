/**
 * F1 · Maintenance → Work orders (docs/service-work-orders-plan.md, Stitch "maintenance_work_orders_tab").
 * Tiles: Needs your OK · At the shop · Sent to drivers · Owed to drivers. Search + chips, then sections
 * Needs your OK / In progress / Drafts / Done this week. Rows needing the fleet carry their button.
 *
 * Work orders made before this screen (driver requests, the old board) still show under "Earlier work orders"
 * whenever one of them is still open, so nothing the old tab did is lost.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, ChevronRight, Eye, Plus, Receipt, RefreshCw, Search, Send, Wrench, CheckCheck, Ban, FileText } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import type { WorkOrderBoardCard } from "../../../../types/maintenance";
import { WorkOrdersTab } from "./WorkOrdersTab";
import { NewWorkOrderPanel } from "./NewWorkOrderPanel";
import {
  asList,
  chipTone,
  jmd,
  jobsLine,
  rowAction,
  rowWhen,
  visibleSections,
  type ChipTone,
  type WoCard,
  type WoFilter,
  type WoList,
} from "./serviceWorkOrders";

const TONE: Record<ChipTone, string> = {
  amber: "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  blue: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200",
  green: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200",
  red: "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200",
  grey: "bg-surface-container text-on-surface-variant",
};

const CHIP_ICON: Record<string, React.ReactNode> = {
  quote_in: <Eye className="h-3.5 w-3.5" />,
  final_in: <Receipt className="h-3.5 w-3.5" />,
  at_shop: <Wrench className="h-3.5 w-3.5" />,
  sent: <Send className="h-3.5 w-3.5" />,
  approved: <CheckCheck className="h-3.5 w-3.5" />,
  done: <CheckCheck className="h-3.5 w-3.5" />,
  cancelled: <Ban className="h-3.5 w-3.5" />,
  draft: <FileText className="h-3.5 w-3.5" />,
};

const PRIMARY = "min-h-[44px] rounded-xl bg-[#1a1b22] px-4 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]";
const SECONDARY = "min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-lowest px-4 text-sm font-semibold text-on-surface";

const FILTERS: Array<{ key: WoFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "needs_ok", label: "Needs your OK" },
  { key: "at_shop", label: "At the shop" },
  { key: "sent", label: "Sent" },
  { key: "done", label: "Done" },
];

function Tile({ label, value, line, icon, lineRed }: { label: string; value: string; line: string; icon: React.ReactNode; lineRed?: boolean }) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">{label}</span>
        <span className="text-on-surface-variant">{icon}</span>
      </div>
      <div className="font-mono text-3xl font-semibold tabular-nums text-on-surface">{value}</div>
      <div className={`text-sm ${lineRed ? "font-semibold text-red-700 dark:text-red-300" : "text-on-surface-variant"}`}>{line}</div>
    </div>
  );
}

export function StageChip({ status, label }: { status: WoCard["status"]; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${TONE[chipTone(status)]}`}>
      {CHIP_ICON[status]}
      {label}
    </span>
  );
}

export function ServiceWorkOrdersTab({
  canEdit = true,
  onOpen,
  onOpenOwed,
  reloadKey,
  legacy,
}: {
  canEdit?: boolean;
  /** Opens one work order (Approve the prices, Check the final bill, or its details). */
  onOpen: (id: string) => void;
  onOpenOwed: () => void;
  reloadKey?: number;
  /** The old board's handlers, for work orders made before this screen. */
  legacy: {
    onMarkDone: (card: WorkOrderBoardCard) => void;
    onViewService: (card: WorkOrderBoardCard) => void;
    openWorkOrderId?: string | null;
    onOpenedWorkOrder?: () => void;
  };
}) {
  const [list, setList] = useState<WoList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<WoFilter>("all");
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [raw, old] = await Promise.all([api.listServiceWorkOrders(), api.getWorkOrderBoard().catch(() => null)]);
      setList(asList(raw));
      setLegacyOpen(old ? (old as { open?: unknown[] }).open?.length ?? 0 : 0);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't load the work orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    if (legacy.openWorkOrderId) setLegacyOpen((n) => Math.max(n, 1));
  }, [legacy.openWorkOrderId]);

  const sections = useMemo(() => (list ? visibleSections(list, filter, q) : []), [list, filter, q]);

  const sendDraft = async (w: WoCard) => {
    setBusy(w.id);
    try {
      await api.serviceWorkOrderAction(w.id, "send");
      toast.success(`Sent to ${w.driverName ?? "the driver"}`);
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't send. Try again.");
    } finally {
      setBusy(null);
    }
  };

  if (error && !list) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950/30" data-testid="wo-error">
        <AlertCircle className="mx-auto h-6 w-6 text-red-700 dark:text-red-300" aria-hidden />
        <p className="mt-2 font-medium text-red-900 dark:text-red-100">{error}</p>
        <button type="button" onClick={() => void load()} className={`${PRIMARY} mt-4`}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="service-work-orders">
      {loading && !list ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-2xl bg-surface-container" />
            ))}
          </div>
          <div className="h-40 animate-pulse rounded-2xl bg-surface-container-low" />
        </div>
      ) : list ? (
        <>
          <section className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Needs your OK" value={String(list.tiles.needsOk)} line="Prices or a final bill to check" icon={<Eye className="h-5 w-5" />} />
            <Tile label="At the shop" value={String(list.tiles.atShop)} line={list.tiles.atShopCar ?? "No car at a shop"} icon={<Wrench className="h-5 w-5" />} />
            <Tile label="Sent to drivers" value={String(list.tiles.sent)} line="Waiting to go in" icon={<Send className="h-5 w-5" />} />
            <button type="button" onClick={onOpenOwed} className="text-left" data-testid="wo-owed-tile">
              <Tile
                label="Owed to drivers"
                value={jmd(list.tiles.owedToDrivers)}
                line={[list.tiles.owedLate > 0 ? `${list.tiles.owedLate} late` : "Nothing late", list.tiles.toReturn > 0 ? `${jmd(list.tiles.toReturn)} for drivers to return` : ""].filter(Boolean).join(" · ")}
                lineRed={list.tiles.owedLate > 0}
                icon={<Receipt className="h-5 w-5" />}
              />
            </button>
          </section>

          <section className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-72 max-w-full">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search plate, driver or job…"
                  className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2" role="tablist">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    role="tab"
                    aria-selected={filter === f.key}
                    onClick={() => setFilter(f.key)}
                    className={`min-h-[40px] rounded-full px-4 text-sm font-semibold ${
                      filter === f.key ? "bg-[#1a1b22] text-white dark:bg-white dark:text-[#1a1b22]" : "border border-outline-variant bg-surface-container-lowest text-on-surface-variant"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className={`${SECONDARY} flex items-center gap-2`} onClick={() => void load()} aria-label="Refresh">
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              {canEdit ? (
                <button type="button" className={`${PRIMARY} flex items-center gap-2 px-5`} onClick={() => setNewOpen(true)} data-testid="wo-new">
                  <Plus className="h-4 w-4" /> New work order
                </button>
              ) : null}
            </div>
          </section>

          <section className="space-y-6">
            {sections.map((s) => (
              <div key={s.key} className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-lowest shadow-sm">
                <div className="border-b border-outline-variant/40 bg-surface-container-low/40 px-6 py-4">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">{s.title}</h2>
                </div>
                {s.rows.length === 0 ? (
                  <p className="px-6 py-5 text-sm text-on-surface-variant">
                    {s.key === "needs_ok" ? "Nothing to check right now." : "No work orders here. Press New work order to send one to a driver."}
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant/40">
                    {s.rows.map((w) => {
                      const act = canEdit ? rowAction(w) : null;
                      return (
                        <li key={w.id} className="flex min-h-[72px] flex-wrap items-center justify-between gap-4 px-6 py-4" data-testid="swo-row">
                          <button type="button" onClick={() => onOpen(w.id)} className="flex min-w-0 flex-1 items-center gap-4 text-left">
                            <span className="shrink-0 rounded-lg border border-outline-variant/50 bg-surface-container-low px-3 py-1.5 font-mono text-sm font-semibold text-on-surface">{w.plate ?? "—"}</span>
                            <span className="min-w-0">
                              <span className="block font-medium text-on-surface">{[w.carName, w.driverName].filter(Boolean).join(" · ")}</span>
                              <span className="block text-sm text-on-surface-variant">{jobsLine(w)}</span>
                            </span>
                          </button>
                          <div className="flex shrink-0 flex-wrap items-center gap-4">
                            <StageChip status={w.status} label={w.stageLabel} />
                            {w.status === "done" && w.approvedTotal != null ? <span className="font-mono text-sm text-on-surface">{jmd(w.approvedTotal)}</span> : null}
                            <span className="w-40 text-right text-sm text-on-surface-variant">{rowWhen(w)}</span>
                            {act ? (
                              <button
                                type="button"
                                className={PRIMARY}
                                disabled={busy === w.id}
                                onClick={() => (act.kind === "send" ? void sendDraft(w) : onOpen(w.id))}
                                data-testid={`swo-${act.kind}`}
                              >
                                {act.label}
                              </button>
                            ) : (
                              <button type="button" onClick={() => onOpen(w.id)} aria-label="Open" className="flex h-11 w-11 items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container">
                                <ChevronRight className="h-5 w-5" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))}
          </section>

          {legacyOpen > 0 ? (
            <section className="space-y-3" data-testid="wo-legacy">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">Earlier work orders</h2>
              <WorkOrdersTab canEdit={canEdit} {...legacy} />
            </section>
          ) : null}
        </>
      ) : null}

      <NewWorkOrderPanel
        open={newOpen}
        onOpenChange={setNewOpen}
        onSaved={() => void load()}
        onOpenExisting={(id) => {
          setNewOpen(false);
          onOpen(id);
        }}
      />
    </div>
  );
}

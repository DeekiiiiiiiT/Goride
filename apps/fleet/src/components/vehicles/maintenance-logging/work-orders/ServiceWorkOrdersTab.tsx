/**
 * F1 · Maintenance → Work orders (docs/service-work-orders-plan.md, Stitch "maintenance_work_orders_tab").
 * Tiles: Needs your OK · At the shop · Sent to drivers · Owed to drivers. Search + chips, then sections
 * Needs your OK / In progress / Drafts / Done this week. Rows needing the fleet carry their button.
 *
 * Work orders made before this screen (driver requests, the old board) still show under "Earlier work orders"
 * whenever one of them is still open, so nothing the old tab did is lost.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Eye, Plus, RefreshCw, Search, Send } from "lucide-react";
import { useIsMobile } from "../../../ui/use-mobile";
import { cn } from "../../../ui/utils";
import { btn, headingFont, MCard, MChip, PlateBox, StatCard, StateEmpty, StateError, StateLoading } from "../maintLook";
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
import { PhoneActionSheet } from "../../../drivers/look/PhoneActionSheet";
import { BarIcon, PhoneActions, PhoneFixed, PhoneFooter, PhoneSearch } from "../../../phone/PhoneFrame";
import { PhoneMore } from "../../../phone/PhoneMore";
import { PhoneStats } from "../../../phone/PhoneStats";
import { PhoneRow } from "../../../settings/PhoneRow";

const TONE: Record<ChipTone, "amber" | "indigo" | "emerald" | "rose" | "neutral"> = {
  amber: "amber",
  blue: "indigo",
  green: "emerald",
  red: "rose",
  grey: "neutral",
};

const FILTERS: Array<{ key: WoFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "needs_ok", label: "Needs your OK" },
  { key: "at_shop", label: "At the shop" },
  { key: "sent", label: "Sent" },
  { key: "done", label: "Done" },
];

function Sym({ name }: { name: string }) {
  return (
    <span aria-hidden className="material-symbols-outlined text-[22px]">
      {name}
    </span>
  );
}

/** Stage chip: word + dot (Stitch). Used here and on the work order screen. */
export function StageChip({ status, label }: { status: WoCard["status"]; label: string }) {
  return <MChip tone={TONE[chipTone(status)]}>{label}</MChip>;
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
  const phone = useIsMobile();
  const [list, setList] = useState<WoList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<WoFilter>("all");
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  /** Phone: the old work orders are their own part, not a second list under this one. */
  const [earlier, setEarlier] = useState(false);
  const [menuFor, setMenuFor] = useState<WoCard | null>(null);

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
    if (!legacy.openWorkOrderId) return;
    setLegacyOpen((n) => Math.max(n, 1));
    setEarlier(true);
  }, [legacy.openWorkOrderId]);

  const sections = useMemo(() => (list ? visibleSections(list, filter, q) : []), [list, filter, q]);

  const phoneRows = sections.flatMap((s) => s.rows);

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
      <div data-testid="wo-error">
        <StateError title="Couldn't load the work orders" message={error} onRetry={() => void load()} />
      </div>
    );
  }

  const owedLine = list
    ? [list.tiles.owedLate > 0 ? `${list.tiles.owedLate} late` : "Nothing late", list.tiles.toReturn > 0 ? `${jmd(list.tiles.toReturn)} for drivers to return` : ""]
        .filter(Boolean)
        .join(" · ")
    : "";

  const refreshBtn = (
    <button
      type="button"
      className={cn(btn.secondary, "h-11 w-11 px-0 md:h-11")}
      onClick={() => void load()}
      aria-label="Refresh"
    >
      <RefreshCw className={cn("h-5 w-5", loading && "animate-spin")} aria-hidden />
    </button>
  );
  const newBtn = canEdit ? (
    <button type="button" className={cn(btn.primary, "whitespace-nowrap", phone && "h-[52px] w-full px-3")} onClick={() => setNewOpen(true)} data-testid="wo-new">
      <Plus className="h-5 w-5" aria-hidden /> New work order
    </button>
  ) : null;

  const searchBox = (
    <label className="relative block w-80 max-w-full">
      <span className="sr-only">Search work orders</span>
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#94a3b8]" />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search plate, driver or job…"
        className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-4 text-[15px] text-[#0b1026] placeholder:text-[#94a3b8] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12"
      />
    </label>
  );

  const countOf = (key: WoFilter) =>
    !list ? 0 : key === "needs_ok" ? list.tiles.needsOk : key === "at_shop" ? list.tiles.atShop : key === "sent" ? list.tiles.sent : 0;

  const pills = (
    <div className={cn("flex gap-2", phone ? "-mx-4 overflow-x-auto px-4 [scrollbar-width:none]" : "flex-wrap")} role="tablist" aria-label="Show work orders">
      {FILTERS.map((f) => {
        const on = filter === f.key && !earlier;
        return (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => {
              setFilter(f.key);
              setEarlier(false);
            }}
            className={cn(
              "inline-flex min-h-[44px] max-md:min-h-12 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition",
              on
                ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_8px_20px_-10px_rgba(79,70,229,0.7)]"
                : "border-[1.5px] border-[#d7dbe8] bg-white text-[#334155] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
            )}
          >
            {f.label}
            {phone && countOf(f.key) ? <span className="ml-1.5 tabular-nums">{countOf(f.key)}</span> : null}
          </button>
        );
      })}
      {phone && legacyOpen > 0 ? (
        <button
          type="button"
          role="tab"
          aria-selected={earlier}
          onClick={() => setEarlier(true)}
          className={cn(
            "inline-flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-[14px] font-semibold",
            earlier ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white" : "border-[1.5px] border-[#d7dbe8] bg-white text-[#334155]",
          )}
        >
          Earlier <span className="ml-1.5 tabular-nums">{legacyOpen}</span>
        </button>
      ) : null}
    </div>
  );

  const rowButton = (w: WoCard) => {
    const act = canEdit ? rowAction(w) : null;
    if (act) {
      return (
        <button
          type="button"
          className={cn(btn.primary, "h-11 md:h-11")}
          disabled={busy === w.id}
          onClick={() => (act.kind === "send" ? void sendDraft(w) : onOpen(w.id))}
          data-testid={`swo-${act.kind}`}
        >
          {act.label}
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => onOpen(w.id)}
        aria-label="Open"
        className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>
    );
  };

  return (
    <div className="space-y-5 max-md:space-y-0 md:space-y-6" data-testid="service-work-orders">
      {phone ? (
        <>
          <PhoneActions>
            <BarIcon label="Refresh" icon={RefreshCw} onClick={() => void load()} disabled={loading} />
          </PhoneActions>
          {newBtn ? <PhoneFooter>{newBtn}</PhoneFooter> : null}
        </>
      ) : null}

      {loading && !list ? (
        <StateLoading label="Loading work orders…" />
      ) : list ? (
        <>
          {phone ? (
            <PhoneStats
              items={[
                {
                  label: `Owed to drivers${list.tiles.owedLate > 0 ? ` · ${list.tiles.owedLate} late` : ""}`,
                  value: (
                    <span className="inline-flex items-center gap-1">
                      {jmd(list.tiles.owedToDrivers)}
                      <ChevronRight className="h-5 w-5 text-[#64748b]" aria-hidden />
                    </span>
                  ),
                  tone: list.tiles.owedLate > 0 ? "bad" : undefined,
                  onClick: onOpenOwed,
                  testId: "wo-owed-tile",
                },
              ]}
            />
          ) : (
            <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard tone="amber" icon={<Sym name="fact_check" />} value={String(list.tiles.needsOk)} label="Needs your OK" helper="Prices or a final bill to check" />
              <StatCard tone="sky" icon={<Sym name="build" />} value={String(list.tiles.atShop)} label="At the shop" helper={list.tiles.atShopCar ?? "No car at a shop"} />
              <StatCard tone="indigo" icon={<Sym name="send" />} value={String(list.tiles.sent)} label="Sent to drivers" helper="Waiting to go in" />
              <StatCard
                tone="rose"
                icon={<Sym name="payments" />}
                value={jmd(list.tiles.owedToDrivers)}
                label="Owed to drivers"
                helper={<span className={list.tiles.owedLate > 0 ? "font-semibold text-[#be123c]" : undefined}>{owedLine}</span>}
                onClick={onOpenOwed}
                testId="wo-owed-tile"
              />
            </section>
          )}

          {phone ? (
            <>
              <PhoneSearch value={q} onChange={setQ} label="Search plate, driver or job" />
              <PhoneFixed>{pills}</PhoneFixed>
            </>
          ) : (
            <section className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                {searchBox}
                {pills}
              </div>
              <div className="flex items-center gap-2">
                {refreshBtn}
                {newBtn}
              </div>
            </section>
          )}

          {phone ? (
            earlier && legacyOpen > 0 ? (
              <div data-testid="wo-legacy">
                <WorkOrdersTab canEdit={canEdit} {...legacy} />
              </div>
            ) : phoneRows.length === 0 ? (
              <StateEmpty icon="assignment" title={q.trim() ? "No work orders match" : filter === "needs_ok" ? "Nothing to check right now" : "No work orders here"} />
            ) : (
              <PhoneMore rows={phoneRows} step={12}>
                {(some) => (
                  <ul className="space-y-2.5">
                    {some.map((w) => (
                      <li key={w.id}>
                        <PhoneRow
                          testId="swo-row"
                          title={w.carName || "Car"}
                          chip={<PlateBox plate={w.plate} />}
                          sub={
                            <>
                              <span className="block">{[jobsLine(w), w.driverName].filter(Boolean).join(" · ")}</span>
                              <span className="mt-1 flex flex-wrap items-center gap-1.5">
                                <StageChip status={w.status} label={w.stageLabel} />
                                <span>{rowWhen(w)}</span>
                              </span>
                            </>
                          }
                          value={w.status === "done" && w.approvedTotal != null ? jmd(w.approvedTotal) : undefined}
                          onClick={() => onOpen(w.id)}
                          disabled={busy === w.id}
                          onMore={canEdit && rowAction(w)?.kind === "send" ? () => setMenuFor(w) : undefined}
                          moreLabel={`More actions for ${[w.carName, w.plate].filter(Boolean).join(" ")}`}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </PhoneMore>
            )
          ) : (
          <>
          <section className="space-y-5 md:space-y-6">
            {sections.map((s) => (
              <MCard key={s.key} className="overflow-hidden p-0 md:p-0">
                <div className="flex items-center gap-2 px-5 pb-2 pt-5 md:px-6">
                  <h2 className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50 md:text-[20px]" style={headingFont}>
                    {s.title}
                  </h2>
                  {s.rows.length ? <MChip tone="neutral">{s.rows.length}</MChip> : null}
                </div>
                {s.rows.length === 0 ? (
                  <p className="px-5 pb-5 text-[14px] text-[#64748b] md:px-6">
                    {s.key === "needs_ok" ? "Nothing to check right now." : "No work orders here. Press New work order to send one to a driver."}
                  </p>
                ) : (
                  <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                    {s.rows.map((w) => (
                      <li key={w.id} className="flex min-h-[76px] flex-wrap items-center justify-between gap-4 px-6 py-4" data-testid="swo-row">
                        <button type="button" onClick={() => onOpen(w.id)} className="flex min-w-0 flex-1 items-center gap-4 text-left">
                          <PlateBox plate={w.plate} />
                          <span className="min-w-0">
                            <span className="block text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">
                              {[w.carName, w.driverName].filter(Boolean).join(" · ")}
                            </span>
                            <span className="block text-[14px] text-[#475569] dark:text-slate-400">{jobsLine(w)}</span>
                          </span>
                        </button>
                        <div className="flex shrink-0 flex-wrap items-center gap-4">
                          <StageChip status={w.status} label={w.stageLabel} />
                          {w.status === "done" && w.approvedTotal != null ? (
                            <span className="text-[15px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{jmd(w.approvedTotal)}</span>
                          ) : null}
                          <span className="w-40 text-right text-[13px] text-[#64748b]">{rowWhen(w)}</span>
                          {rowButton(w)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </MCard>
            ))}
          </section>

          <p className="text-[13px] text-[#64748b]">Drafts and earlier work orders stay here until they are finished.</p>

          {legacyOpen > 0 ? (
            <section className="space-y-3" data-testid="wo-legacy">
              <h2 className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50 md:text-[20px]" style={headingFont}>
                Earlier work orders
              </h2>
              <WorkOrdersTab canEdit={canEdit} {...legacy} />
            </section>
          ) : null}
          </>
          )}
        </>
      ) : null}

      <PhoneActionSheet
        open={menuFor !== null}
        onOpenChange={(o) => { if (!o) setMenuFor(null); }}
        title={menuFor ? [menuFor.carName, menuFor.plate].filter(Boolean).join(" · ") : "Work order"}
        actions={menuFor ? [
          { key: "send", label: rowAction(menuFor)?.label ?? "Send", icon: <Send className="h-5 w-5" />, tint: "bg-indigo-100 text-indigo-600", onSelect: () => void sendDraft(menuFor) },
          { key: "open", label: "Open", icon: <Eye className="h-5 w-5" />, tint: "bg-sky-100 text-sky-700", onSelect: () => onOpen(menuFor.id) },
        ] : []}
      />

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

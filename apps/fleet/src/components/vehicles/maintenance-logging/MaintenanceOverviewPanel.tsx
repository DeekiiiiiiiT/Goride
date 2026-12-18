import React, { useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, MoreHorizontal, MoreVertical, Search, SlidersHorizontal, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../ui/sheet";
import { PhoneActionSheet, SheetGrabber, type PhoneSheetAction } from "../../drivers/look/PhoneActionSheet";
import { useIsMobile } from "../../ui/use-mobile";
import { cn } from "../../ui/utils";
import { formatMaintenanceDisplayDate } from "../../../utils/maintenanceDisplayFormat";
import { FoundToDoChip } from "./FoundByInspection";
import { btn, headingFont, MCard, MChip, PlateBox, sheetOnPhone, StatCard, StateNoMatch } from "./maintLook";

export { MaintenanceHubKpiCards } from "./MaintenanceHubKpiCards";
export type { MaintenanceHubKpiProps } from "./MaintenanceHubKpiCards";

export type MaintenanceOverviewVehicleRow = {
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  year?: string;
  fleetUnitId?: string;
  homeBase?: string;
  vin?: string;
  odometer: number;
  odometerMeta?: {
    reading: number;
    recordedAt: string;
    source: string;
    sourceLabel: string;
  } | null;
  fleetStatus: string;
  nextDueSummary?: string | null;
  worstDueTaskName?: string | null;
  lastService?: { date: string; miles: number | null } | null;
  dueCounts?: { overdue: number; dueSoon: number };
  servicesAttention: Array<{ taskName: string; kind: "overdue" | "due_soon" }>;
  doNotDrive?: boolean;
  doNotDriveReason?: string | null;
  dominionScheduleStatus?: "roam_policy" | "maker_manual" | "needs_checking" | "waiting_odometer";
};

export type DominionScheduleFilter = "all" | "roam_policy" | "maker_manual" | "needs_checking" | "waiting_odometer";

const SCHEDULE_FILTER_CHIPS: { id: DominionScheduleFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "roam_policy", label: "Roam's standard schedule" },
  { id: "maker_manual", label: "Car maker's manual" },
  { id: "needs_checking", label: "Needs checking" },
  { id: "waiting_odometer", label: "Waiting for odometer" },
];

const PAGE_SIZES = [10, 25, 50] as const;

function Sym({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("material-symbols-outlined text-[20px]", className)} aria-hidden>
      {name}
    </span>
  );
}

function vehicleTitle(row: MaintenanceOverviewVehicleRow): string {
  const name = [row.make, row.model, row.year].filter(Boolean).join(" ").trim();
  return name || row.licensePlate || "Car";
}

type StatusKind = "unknown" | "odometer" | "overdue" | "due" | "ok";
function statusKind(status: string): StatusKind {
  const s = status.toLowerCase();
  // Step 7: checked before "due" so it never reads as Due soon.
  if (s.includes("history unknown")) return "unknown";
  if (s.includes("odometer")) return "odometer";
  if (s.includes("overdue")) return "overdue";
  if (s.includes("due")) return "due";
  return "ok";
}

function StatusChip({ status, attention }: { status: string; attention?: string }) {
  const k = statusKind(status);
  if (k === "unknown") return <MChip tone="violet">Last done unknown</MChip>;
  if (k === "odometer") return <MChip tone="neutral">Odometer needed</MChip>;
  if (k === "overdue") return <MChip tone="rose">Overdue{attention ? ` · ${attention}` : ""}</MChip>;
  if (k === "due") return <MChip tone="amber">Due soon</MChip>;
  return <MChip tone="emerald">OK</MChip>;
}

function odoLine(row: MaintenanceOverviewVehicleRow): { km: string | null; read: string | null } {
  const odo = row.odometerMeta?.reading ?? row.odometer;
  if (!(odo > 0)) return { km: null, read: null };
  const at = row.odometerMeta?.recordedAt;
  return { km: `${Math.round(odo).toLocaleString("en-US")} km`, read: at ? `Read ${formatMaintenanceDisplayDate(at)}` : null };
}

function lastServiceLine(row: MaintenanceOverviewVehicleRow): string {
  if (!row.lastService?.date) return "Never serviced";
  const km = row.lastService.miles != null ? ` · ${Math.round(row.lastService.miles).toLocaleString("en-US")} km` : "";
  return `${formatMaintenanceDisplayDate(row.lastService.date)}${km}`;
}

export function MaintenanceOverviewPanel({
  items,
  orgName,
  onLogService,
  onLogOdometer,
  onOpenDueDrawer,
  onOdometerHistory,
  onGoToVehicles,
  canClearDoNotDrive = false,
  onClearDoNotDrive,
  foundByVehicle,
  phoneCounts,
}: {
  /** Phone: the three short cards use the same numbers as the Maintenance home and desktop cards. */
  phoneCounts?: { overdue: number; unknownParts: number | null; noOdometer: number };
  /** Inspection findings: open found jobs per car ("N to do" chip). Absent = switch off. */
  foundByVehicle?: Record<string, number> | null;
  items: MaintenanceOverviewVehicleRow[];
  orgName?: string;
  onLogService: (vehicleId: string) => void;
  onLogOdometer: (vehicleId: string) => void;
  onOpenDueDrawer: (vehicleId: string) => void;
  onOdometerHistory: (vehicleId: string) => void;
  onGoToVehicles?: () => void;
  canClearDoNotDrive?: boolean;
  onClearDoNotDrive?: (vehicleId: string, reason: string) => Promise<void>;
}) {
  void orgName;
  const phone = useIsMobile();
  const [filter, setFilter] = useState("");
  const [scheduleFilter, setScheduleFilter] = useState<DominionScheduleFilter>("all");
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState(1);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [actionsFor, setActionsFor] = useState<MaintenanceOverviewVehicleRow | null>(null);
  const [clearTarget, setClearTarget] = useState<MaintenanceOverviewVehicleRow | null>(null);
  const [clearReason, setClearReason] = useState("");
  const [clearing, setClearing] = useState(false);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return items.filter((row) => {
      if (scheduleFilter !== "all" && (row.dominionScheduleStatus ?? "roam_policy") !== scheduleFilter) return false;
      if (!q) return true;
      const blob = [row.licensePlate, row.make, row.model, row.year, row.fleetUnitId, row.homeBase]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [filter, items, scheduleFilter]);

  // A filter or search change goes back to page 1; paging never runs past the end.
  useEffect(() => setPage(1), [filter, scheduleFilter, pageSize]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages);
  const shown = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const from = filtered.length ? (safePage - 1) * pageSize + 1 : 0;
  const to = Math.min(safePage * pageSize, filtered.length);
  const anyFilter = scheduleFilter !== "all" || filter.trim() !== "";
  const clearAll = () => {
    setScheduleFilter("all");
    setFilter("");
  };

  const counts = useMemo(() => {
    let overdue = 0;
    let unknown = 0;
    let odometer = 0;
    for (const r of items) {
      const k = statusKind(r.fleetStatus);
      if (k === "overdue") overdue++;
      else if (k === "unknown") unknown++;
      else if (k === "odometer") odometer++;
    }
    return { overdue, unknown, odometer };
  }, [items]);

  const attentionOf = (row: MaintenanceOverviewVehicleRow) =>
    row.worstDueTaskName ??
    (row.servicesAttention ?? []).find((a) => a.kind === "overdue")?.taskName ??
    (row.servicesAttention ?? [])[0]?.taskName;
  const needsOdoOf = (row: MaintenanceOverviewVehicleRow) => statusKind(row.fleetStatus) === "odometer";
  const startClear = (row: MaintenanceOverviewVehicleRow) => {
    setClearTarget(row);
    setClearReason("");
  };

  const dueChips = (row: MaintenanceOverviewVehicleRow) => {
    const overdue = row.dueCounts?.overdue ?? 0;
    const soon = row.dueCounts?.dueSoon ?? 0;
    const found = foundByVehicle?.[row.vehicleId] ?? 0;
    if (!overdue && !soon && !found) return <span className="text-[14px] text-[#94a3b8]">—</span>;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {overdue > 0 ? (
          <button type="button" onClick={() => onOpenDueDrawer(row.vehicleId)} className="rounded-full">
            <MChip tone="rose">{overdue} overdue</MChip>
          </button>
        ) : null}
        {soon > 0 ? (
          <button type="button" onClick={() => onOpenDueDrawer(row.vehicleId)} className="rounded-full">
            <MChip tone="amber">{soon} due soon</MChip>
          </button>
        ) : null}
        <FoundToDoChip count={found} onClick={() => onOpenDueDrawer(row.vehicleId)} />
      </div>
    );
  };

  const nextDueText = (row: MaintenanceOverviewVehicleRow) =>
    needsOdoOf(row) && !row.nextDueSummary ? "Log an odometer reading to see km-based items" : row.nextDueSummary ?? "—";

  const pager = (
    <div className="flex flex-col gap-3 border-t border-[#f0f2f8] pt-4 dark:border-slate-800 md:flex-row md:items-center md:justify-between">
      <p className="text-[13px] text-[#64748b]" aria-live="polite">
        {filtered.length
          ? `Showing ${from}–${to} of ${filtered.length} vehicle${filtered.length === 1 ? "" : "s"}`
          : "No vehicles to show"}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {!phone ? (
          <label className="flex items-center gap-2 text-[13px] text-[#475569]">
            Rows per page
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="h-11 rounded-[12px] border-[1.5px] border-[#d7dbe8] bg-white px-2 text-[14px] font-semibold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {pages > 1 ? (
          <div className="flex w-full items-center gap-3 md:w-auto">
            <button type="button" className={cn(btn.secondary, "flex-1 md:flex-none")} disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>
              Previous
            </button>
            <span className="shrink-0 text-[13px] text-[#64748b]">
              Page {safePage} of {pages}
            </span>
            <button type="button" className={cn(btn.secondary, "flex-1 md:flex-none")} disabled={safePage >= pages} onClick={() => setPage(safePage + 1)}>
              Next
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );

  const searchBox = (
    <label className="relative block w-full md:w-[320px]">
      <span className="sr-only">Search plate, make or model</span>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#94a3b8]" aria-hidden />
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={phone ? "Search plate or model" : "Search plate, make or model"}
        className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-11 text-[15px] text-[#0b1026] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:outline-none focus:ring-[3px] focus:ring-[#c7d2fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12"
      />
      {filter ? (
        <button
          type="button"
          onClick={() => setFilter("")}
          aria-label="Clear search"
          className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f1f5f9]"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </label>
  );

  const phoneActions = (row: MaintenanceOverviewVehicleRow): PhoneSheetAction[] => {
    const acts: PhoneSheetAction[] = [
      { key: "due", label: "View due items", icon: <Sym name="checklist" />, tint: "bg-[#e0e7ff] text-[#4f46e5]", onSelect: () => onOpenDueDrawer(row.vehicleId) },
      { key: "log", label: "Log service", icon: <Sym name="build" />, tint: "bg-[#e0f2fe] text-[#0284c7]", onSelect: () => onLogService(row.vehicleId) },
      { key: "odo", label: "Log odometer", icon: <Sym name="speed" />, tint: "bg-[#ede9fe] text-[#7c3aed]", onSelect: () => onLogOdometer(row.vehicleId) },
      { key: "hist", label: "Odometer history", icon: <Sym name="history" />, tint: "bg-[#f1f5f9] text-[#475569]", onSelect: () => onOdometerHistory(row.vehicleId) },
    ];
    // Only a car that is really on hold offers Clear do not drive.
    if (row.doNotDrive && canClearDoNotDrive && onClearDoNotDrive) {
      acts.push({ key: "clear", label: "Clear do not drive", icon: <Sym name="block" />, danger: true, groupStart: "This car is on a do-not-drive hold", onSelect: () => startClear(row) });
    }
    return acts;
  };

  return (
    <div className="flex w-full max-w-full flex-col gap-5">
      {phone ? (
        <>
          <p className="-mt-2 text-[15px] text-[#475569] dark:text-slate-400">What&apos;s due on each car, most urgent first.</p>
          <div className="grid grid-cols-3 gap-3">
            <StatCard compact tone="rose" icon={<Sym name="warning" />} value={phoneCounts?.overdue ?? counts.overdue} label="Overdue service" />
            <StatCard compact tone="violet" icon={<Sym name="help" />} value={phoneCounts ? phoneCounts.unknownParts ?? 0 : counts.unknown} label="Last done unknown" />
            <StatCard compact tone="slate" icon={<Sym name="speed" />} value={phoneCounts?.noOdometer ?? counts.odometer} label="No odometer reading" />
          </div>
          <div className="flex items-center gap-3">
            {searchBox}
            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label={scheduleFilter !== "all" ? "Filters, 1 on" : "Filters"}
              aria-haspopup="dialog"
              className="relative inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            >
              <SlidersHorizontal className="h-5 w-5" aria-hidden />
              {scheduleFilter !== "all" ? <span aria-hidden className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full bg-[#4f46e5]" /> : null}
            </button>
          </div>
          {scheduleFilter !== "all" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#e0e7ff] pl-3 text-[13px] font-semibold text-[#4338ca]">
                {SCHEDULE_FILTER_CHIPS.find((c) => c.id === scheduleFilter)?.label}
                <button type="button" onClick={() => setScheduleFilter("all")} aria-label="Remove filter" className="inline-flex h-11 w-11 items-center justify-center rounded-full">
                  <X className="h-4 w-4" />
                </button>
              </span>
              <button type="button" onClick={clearAll} className="min-h-[44px] px-2 text-[14px] font-semibold text-[#4f46e5]">
                Clear all filters
              </button>
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <MCard>
              <StateNoMatch message="No cars match your search or filter." onClear={clearAll} />
            </MCard>
          ) : (
            <ul className="space-y-4" data-testid="mm-overview-phone-cards">
              {shown.map((row) => {
                const o = odoLine(row);
                const needsOdo = needsOdoOf(row);
                return (
                  <li key={row.vehicleId}>
                    <MCard className="space-y-3 !p-5">
                      <div className="flex items-start gap-2">
                        <PlateBox plate={row.licensePlate} />
                        <span className="min-w-0 flex-1 truncate text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50" style={headingFont}>
                          {vehicleTitle(row)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {row.doNotDrive ? <MChip tone="rose">Do not drive</MChip> : null}
                        <StatusChip status={row.fleetStatus} attention={attentionOf(row)} />
                      </div>
                      <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
                        {o.km ?? "No reading yet"}
                        {o.read ? <span className="ml-2 text-[13px] font-normal text-[#64748b]">{o.read}</span> : null}
                      </p>
                      {nextDueText(row) !== "—" ? <p className="text-[14px] text-[#0b1026] dark:text-slate-200">{nextDueText(row)}</p> : null}
                      {(row.dueCounts?.overdue ?? 0) + (row.dueCounts?.dueSoon ?? 0) + (foundByVehicle?.[row.vehicleId] ?? 0) > 0 ? dueChips(row) : null}
                      <p className="text-[13px] text-[#64748b]">
                        {row.lastService?.date ? `Last service ${lastServiceLine(row)}` : "Never serviced"}
                      </p>
                      <div className="flex gap-3 pt-1">
                        {needsOdo ? (
                          <button type="button" className={cn(btn.primary, "flex-1")} onClick={() => onLogOdometer(row.vehicleId)}>
                            <Sym name="speed" />
                            Log odometer
                          </button>
                        ) : (
                          <button type="button" className={cn(btn.secondary, "flex-1")} onClick={() => onOpenDueDrawer(row.vehicleId)}>
                            View due items
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActionsFor(row)}
                          aria-label={`More actions for ${vehicleTitle(row)} ${row.licensePlate ?? ""}`.trim()}
                          className="inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <MoreHorizontal className="h-5 w-5" aria-hidden />
                        </button>
                      </div>
                    </MCard>
                  </li>
                );
              })}
            </ul>
          )}
          {filtered.length > 0 ? pager : null}
        </>
      ) : (
        <MCard className="!p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
                All vehicles
              </h2>
              <MChip tone="neutral">
                {items.length} car{items.length === 1 ? "" : "s"}
              </MChip>
              <span className="text-[13px] text-[#64748b]">Sorted by urgency</span>
            </div>
            {searchBox}
          </div>
          <div className="mt-4 flex flex-wrap gap-2" data-testid="mm-overview-schedule-filters" role="group" aria-label="Schedule source">
            {SCHEDULE_FILTER_CHIPS.map((chip) => {
              const on = scheduleFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setScheduleFilter(chip.id)}
                  className={cn(
                    "min-h-[44px] rounded-full px-4 text-[14px] font-semibold transition",
                    on
                      ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]"
                      : "border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100",
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {filtered.length === 0 ? (
            <StateNoMatch message="No cars match your search or filter." onClear={clearAll} />
          ) : (
            <div className="mt-5 w-full max-w-full overflow-x-auto">
              <table className="w-full min-w-[1080px] border-collapse text-left">
                <thead>
                  <tr className="text-[12px] font-semibold text-[#64748b]">
                    <th className="rounded-l-2xl bg-[#f5f6fe] px-4 py-3 font-semibold dark:bg-slate-800">Vehicle</th>
                    <th className="bg-[#f5f6fe] px-3 py-3 font-semibold dark:bg-slate-800">Plate</th>
                    <th className="bg-[#f5f6fe] px-3 py-3 font-semibold dark:bg-slate-800">Odometer</th>
                    <th className="bg-[#f5f6fe] px-3 py-3 font-semibold dark:bg-slate-800">Status</th>
                    <th className="bg-[#f5f6fe] px-3 py-3 font-semibold dark:bg-slate-800">Next due</th>
                    <th className="bg-[#f5f6fe] px-3 py-3 font-semibold dark:bg-slate-800">Due items</th>
                    <th className="bg-[#f5f6fe] px-3 py-3 font-semibold dark:bg-slate-800">Last service</th>
                    <th className="rounded-r-2xl bg-[#f5f6fe] px-4 py-3 text-right font-semibold dark:bg-slate-800">Actions</th>
                  </tr>
                </thead>
                <tbody className="text-[14px]">
                  {shown.map((row) => {
                    const o = odoLine(row);
                    const needsOdo = needsOdoOf(row);
                    const label = `${vehicleTitle(row)} ${row.licensePlate ?? ""}`.trim();
                    return (
                      <tr key={row.vehicleId} className="border-b border-[#f0f2f8] hover:bg-[#f8f9fe] dark:border-slate-800 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-4 align-middle">
                          <span className="whitespace-nowrap font-bold text-[#0b1026] dark:text-slate-50">{vehicleTitle(row)}</span>
                        </td>
                        <td className="px-3 py-4 align-middle">
                          {row.licensePlate ? <PlateBox plate={row.licensePlate} /> : <span className="text-[#94a3b8]">—</span>}
                        </td>
                        <td className="px-3 py-4 align-middle">
                          {o.km ? (
                            <>
                              <span className="block whitespace-nowrap font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{o.km}</span>
                              {o.read ? <span className="block whitespace-nowrap text-[13px] text-[#64748b]">{o.read}</span> : null}
                            </>
                          ) : (
                            <span className="whitespace-nowrap text-[#64748b]">No reading yet</span>
                          )}
                        </td>
                        <td className="px-3 py-4 align-middle">
                          <div className="flex flex-col items-start gap-1.5">
                            {row.doNotDrive ? (
                              <span title={row.doNotDriveReason ?? undefined}>
                                <MChip tone="rose">Do not drive</MChip>
                              </span>
                            ) : null}
                            <StatusChip status={row.fleetStatus} attention={attentionOf(row)} />
                            {row.doNotDrive && canClearDoNotDrive && onClearDoNotDrive ? (
                              <button
                                type="button"
                                className="min-h-[44px] rounded-[12px] px-2 text-[13px] font-semibold text-[#e11d48] hover:bg-[#fff1f2]"
                                onClick={() => startClear(row)}
                              >
                                Clear do not drive
                              </button>
                            ) : null}
                          </div>
                        </td>
                        <td className="max-w-[230px] px-3 py-4 align-middle">
                          <span className={cn("line-clamp-2 text-[13px] leading-[18px]", needsOdo ? "text-[#64748b]" : "font-semibold text-[#0b1026] dark:text-slate-100")}>
                            {nextDueText(row)}
                          </span>
                        </td>
                        <td className="px-3 py-4 align-middle">{dueChips(row)}</td>
                        <td className="px-3 py-4 align-middle">
                          <span className="whitespace-nowrap text-[13px] text-[#475569] dark:text-slate-300">{lastServiceLine(row)}</span>
                        </td>
                        <td className="px-4 py-4 align-middle">
                          <div className="flex items-center justify-end gap-2">
                            <button type="button" className={cn(btn.secondary, "h-11 whitespace-nowrap px-4 text-[14px] md:h-11")} onClick={() => onOpenDueDrawer(row.vehicleId)}>
                              View due items
                            </button>
                            {needsOdo ? (
                              <button type="button" className={cn(btn.primary, "h-11 whitespace-nowrap px-4 text-[14px] md:h-11")} onClick={() => onLogOdometer(row.vehicleId)}>
                                Log odometer
                              </button>
                            ) : (
                              <button type="button" className={cn(btn.secondary, "h-11 whitespace-nowrap px-4 text-[14px] md:h-11")} onClick={() => onLogService(row.vehicleId)}>
                                Log service
                              </button>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`More actions for ${label}`}
                                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#475569] hover:bg-[#f1f5f9] dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <MoreVertical className="h-5 w-5" aria-hidden />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="rounded-2xl p-1.5">
                                {needsOdo ? (
                                  <DropdownMenuItem className="min-h-[44px] rounded-xl" onClick={() => onLogService(row.vehicleId)}>
                                    Log service
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem className="min-h-[44px] rounded-xl" onClick={() => onLogOdometer(row.vehicleId)}>
                                    Log odometer
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem className="min-h-[44px] rounded-xl" onClick={() => onOdometerHistory(row.vehicleId)}>
                                  Odometer history
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {filtered.length > 0 ? <div className="mt-2">{pager}</div> : null}
        </MCard>
      )}

      {onGoToVehicles ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2 text-[13px] text-[#475569] dark:text-slate-400">
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#059669]" />
            Fleet register in step with Vehicles
          </span>
          <button type="button" className={cn(btn.secondary, "max-sm:w-full")} onClick={onGoToVehicles}>
            Go to Vehicles
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : null}

      {/* Phone: filter sheet (shared filter layout). */}
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent
          side="bottom"
          hideCloseButton
          className="rfd rfd-dialog max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 !bg-white !px-5 !pb-[max(24px,env(safe-area-inset-bottom,0px))] !pt-3 dark:!bg-slate-900"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <SheetGrabber />
          <div className="flex items-center justify-between">
            <SheetTitle className="!text-[20px] !font-bold !text-[#0b1026] dark:!text-slate-50">Filter vehicles</SheetTitle>
            <button type="button" onClick={() => setFilterSheetOpen(false)} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#f1f5f9] text-[#475569]">
              <X className="h-5 w-5" />
            </button>
          </div>
          <SheetDescription className="sr-only">Pick which schedule source to show.</SheetDescription>
          <fieldset className="mt-4">
            <legend className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Schedule source</legend>
            {SCHEDULE_FILTER_CHIPS.map((chip) => {
              const on = scheduleFilter === chip.id;
              return (
                <label key={chip.id} className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl px-1 text-[16px] text-[#0b1026] dark:text-slate-100">
                  <input
                    type="radio"
                    name="mm-schedule-source"
                    checked={on}
                    onChange={() => setScheduleFilter(chip.id)}
                    className="h-5 w-5 accent-[#4f46e5]"
                  />
                  {chip.label}
                </label>
              );
            })}
          </fieldset>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" className={btn.secondary} onClick={() => setScheduleFilter("all")}>
              Clear all
            </button>
            <button type="button" className={btn.primary} onClick={() => setFilterSheetOpen(false)}>
              Show {filtered.length} vehicle{filtered.length === 1 ? "" : "s"}
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Phone: one car's actions. */}
      <PhoneActionSheet
        open={!!actionsFor}
        onOpenChange={(o) => {
          if (!o) setActionsFor(null);
        }}
        title={actionsFor ? `${vehicleTitle(actionsFor)}${actionsFor.licensePlate ? ` · ${actionsFor.licensePlate}` : ""}` : ""}
        actions={actionsFor ? phoneActions(actionsFor) : []}
      />

      <Dialog
        open={!!clearTarget}
        onOpenChange={(open) => {
          if (!open && !clearing) {
            setClearTarget(null);
            setClearReason("");
          }
        }}
      >
        <DialogContent hideCloseButton className={cn("gap-0 p-6 sm:max-w-[480px]", sheetOnPhone)}>
          <div className="flex items-start gap-4">
            <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ffe4e6] text-[#e11d48]">
              <Sym name="block" className="text-[24px]" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-[22px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
                Clear do not drive?
              </DialogTitle>
              <DialogDescription className="mt-2 text-[15px] leading-[22px] text-[#475569] dark:text-slate-400">
                {clearTarget
                  ? `This removes the do-not-drive hold on ${vehicleTitle(clearTarget)}${
                      clearTarget.licensePlate ? ` (${clearTarget.licensePlate})` : ""
                    }. The driver can go online again after you confirm.`
                  : ""}
              </DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => !clearing && setClearTarget(null)}
              aria-label="Close"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f1f5f9]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="mt-5 flex flex-col gap-1.5">
            <label className="text-[14px] font-semibold text-[#0b1026] dark:text-slate-100" htmlFor="clear-dnd-reason">
              Reason (required)
            </label>
            <input
              id="clear-dnd-reason"
              value={clearReason}
              onChange={(e) => setClearReason(e.target.value)}
              placeholder="Brakes checked at the shop; OK to drive."
              disabled={clearing}
              className="h-[52px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] text-[#0b1026] focus:border-[#4f46e5] focus:outline-none focus:ring-[3px] focus:ring-[#c7d2fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12"
            />
            <p className="text-[13px] text-[#64748b]">At least 10 characters. Saved with your name and today&apos;s date.</p>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:flex sm:justify-end">
            <button type="button" className={btn.secondary} disabled={clearing} onClick={() => setClearTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={cn(btn.primary, "!bg-none !bg-[#e11d48] !shadow-none hover:!bg-[#be123c]")}
              disabled={clearing || clearReason.trim().length < 10 || !clearTarget || !onClearDoNotDrive}
              onClick={() => {
                if (!clearTarget || !onClearDoNotDrive) return;
                const reason = clearReason.trim();
                if (reason.length < 10) return;
                setClearing(true);
                void onClearDoNotDrive(clearTarget.vehicleId, reason)
                  .then(() => {
                    setClearTarget(null);
                    setClearReason("");
                  })
                  .catch(() => {
                    /* toast already shown; keep what was typed */
                  })
                  .finally(() => setClearing(false));
              }}
            >
              {clearing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Clearing…
                </>
              ) : (
                "Clear do not drive"
              )}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

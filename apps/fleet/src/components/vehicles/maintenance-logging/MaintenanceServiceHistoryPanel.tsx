import React, { useCallback, useEffect, useMemo, useState } from "react";
import { HighVoltageChip, NotUsualChip } from "./log-service/JobFitUi";
import { ChevronDown, Eye, FileText, Pencil, RefreshCw, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { groupJobsPreview, groupServiceHistoryRows } from "./serviceHistoryGroups";
import {
  ServiceHistoryDeleteDialog,
  ServiceHistoryViewDialog,
  type DeleteJobTarget,
} from "./ServiceHistoryRowDialogs";
import { api } from "../../../services/api";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../ui/sheet";
import { useIsMobile } from "../../ui/use-mobile";
import { cn } from "../../ui/utils";
import { btn, headingFont, MCard, MChip, StatCard, StateEmpty, StateError, StateLoading, StateNoMatch } from "./maintLook";
import { Label } from "../../ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../ui/select";
import {
  formatMaintenanceServiceDateLabel,
} from "../../../utils/maintenanceDisplayFormat";
import type { LineItemDraft } from "../../../types/maintenance";
import { NotFinishedServices } from "./NotFinishedServices";
import { itemsUsedText } from "./serviceHistoryItems";
import { partPickFromValues, shownItems } from "./log-service/partPick";
import { PartPickLines } from "./log-service/PartPickLines";
import { claimFrom, localToday } from "./log-service/warrantyPeriod";
import { JobWarrantyLines } from "./log-service/JobWarrantyLines";
import { JobWarrantyActions } from "./log-service/JobWarrantyActions";
import type { AddToInspectionRequest } from "./FoundByInspection";

type HistoryRow = Record<string, unknown>;

type VehicleOption = {
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  year?: string;
};

function vehicleLabel(row: VehicleOption): string {
  const name = [row.make, row.model, row.year].filter(Boolean).join(" ").trim();
  const plate = row.licensePlate?.trim();
  if (name && plate) return `${name} · ${plate}`;
  if (plate) return plate;
  if (name) return name;
  return row.vehicleId;
}

function formatMoney(currency: string | undefined, amount: unknown): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "—";
  const cur = currency?.trim() || "JMD";
  const num = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cur === "JMD" ? `J$${num}` : `${cur} ${num}`;
}

const WINDOWS = [
  { value: "3", label: "Last 3 months" },
  { value: "6", label: "Last 6 months" },
  { value: "12", label: "Last 12 months" },
  { value: "24", label: "Last 24 months" },
];

function Sym({ name }: { name: string }) {
  return (
    <span aria-hidden className="material-symbols-outlined text-[22px]">
      {name}
    </span>
  );
}

function formatDate(iso: unknown, dateUnknown?: boolean): string {
  if (dateUnknown) return formatMaintenanceServiceDateLabel(null, true);
  return formatMaintenanceServiceDateLabel(String(iso ?? "").slice(0, 10) || null, false);
}

export function MaintenanceServiceHistoryPanel({
  vehicles,
  onAddToInspection,
  onEditService,
}: {
  vehicles: VehicleOption[];
  /** LC-14: "Add a job to this inspection" in Service details opens Log service in add mode. */
  onAddToInspection?: (target: AddToInspectionRequest) => void;
  /** Edit a finished service: opens Log service filled in; Save changes replaces it. */
  onEditService?: (workOrderId: string) => void;
}) {
  const [vehicleFilter, setVehicleFilter] = useState<string>("all");
  const partFilter = "";
  /** Stitch 08 search box: filters the loaded services by job, part number or shop. */
  const [search, setSearch] = useState("");
  const phone = useIsMobile();
  const [filterOpen, setFilterOpen] = useState(false);
  const [fromMonths, setFromMonths] = useState("12");
  const keyword = "";
  const [page, setPage] = useState(1);
  /** True from the start: the first load runs on mount, so no "No completed services" flash. */
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [total, setTotal] = useState(0);
  /** Row the user opened: the whole service (work order) it belongs to. */
  const [viewing, setViewing] = useState<{ workOrderId: string; label: string } | null>(null);
  /** The one job (row) the user clicked delete on. */
  const [deleting, setDeleting] = useState<DeleteJobTarget | null>(null);
  /** Owner 12 Dec: warranty status is against the user's own today. */
  const today = localToday();

  const fromDate = useMemo(() => {
    const months = Number(fromMonths) || 12;
    const d = new Date();
    d.setMonth(d.getMonth() - months);
    return d.toISOString().slice(0, 10);
  }, [fromMonths]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMaintenanceServiceHistory({
        vehicleId: vehicleFilter === "all" ? undefined : vehicleFilter,
        part: partFilter.trim() || undefined,
        from: fromDate,
        q: keyword.trim() || undefined,
        page,
      });
      setRows(res.items || []);
      setTotal(Number(res.total ?? 0));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load service history");
      setRows([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [vehicleFilter, partFilter, fromDate, keyword, page]);

  useEffect(() => {
    void load();
  }, [load]);

  /** One group per date + car; the arrow opens its jobs. */
  const groups = useMemo(() => groupServiceHistoryRows(rows), [rows]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleGroup = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const vehicleById = useMemo(() => {
    const m = new Map<string, VehicleOption>();
    for (const v of vehicles) m.set(v.vehicleId, v);
    return m;
  }, [vehicles]);

  // Stitch 35 (desktop) / 41 (phone): filters, three number cards, "Not finished saving",
  // then "Recorded maintenance events" — a table on desktop, visit cards on phone.
  const q = search.trim().toLowerCase();
  const shownGroups = q
    ? groups.filter((g) =>
        [g.jobNames.join(" "), g.providers.join(" "), ...g.rows.map((r) => `${r.brand ?? ""} ${r.part_number ?? r.partNumber ?? ""}`)]
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : groups;
  const kmValues = rows.map((r) => Number(r.performed_at_miles)).filter((n) => Number.isFinite(n) && n > 0);
  const latestKm = kmValues.length ? Math.max(...kmValues) : null;
  const costRows = rows.map((r) => Number(r.line_total ?? r.lineTotal)).filter((n) => Number.isFinite(n));
  const avgCost = costRows.length ? costRows.reduce((a, b) => a + b, 0) / costRows.length : null;
  const cur = String(rows[0]?.currency ?? "JMD");
  const windowLabel = WINDOWS.find((w) => w.value === fromMonths)?.label ?? `Last ${fromMonths} months`;
  const filteredCar = vehicleFilter === "all" ? null : vehicleById.get(vehicleFilter) ?? null;
  const carFilterLabel = vehicleFilter === "all" ? "All cars" : filteredCar ? vehicleLabel(filteredCar) : "One car";
  const filtersOn = vehicleFilter !== "all" || fromMonths !== "12";
  const clearFilters = () => {
    setVehicleFilter("all");
    setFromMonths("12");
    setSearch("");
    setPage(1);
  };
  const entriesLine = `${shownGroups.length} ${shownGroups.length === 1 ? "entry" : "entries"} in the ${windowLabel.toLowerCase()}.`;

  const carSelect = (
    <Select
      value={vehicleFilter}
      onValueChange={(v) => {
        setVehicleFilter(v);
        setPage(1);
      }}
    >
      <SelectTrigger id="ledger-car" className="h-12 w-full bg-white dark:bg-slate-900">
        <SelectValue placeholder="All cars" />
      </SelectTrigger>
      <SelectContent className="rmt">
        <SelectItem value="all">All cars</SelectItem>
        {vehicles.map((v) => (
          <SelectItem key={v.vehicleId} value={v.vehicleId}>
            {vehicleLabel(v)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const windowSelect = (
    <Select
      value={fromMonths}
      onValueChange={(v) => {
        setFromMonths(v);
        setPage(1);
      }}
    >
      <SelectTrigger id="ledger-window" className="h-12 w-full bg-white dark:bg-slate-900">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="rmt">
        {WINDOWS.map((w) => (
          <SelectItem key={w.value} value={w.value}>
            {w.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const searchBox = (
    <label className="relative block min-w-0 flex-1">
      <span className="sr-only">Search logs</span>
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#94a3b8]" />
      <input
        type="search"
        className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-4 text-[15px] text-[#0b1026] placeholder:text-[#94a3b8] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12"
        placeholder={phone ? "Search job, part or shop" : "Filter by job, part or shop"}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
    </label>
  );

  const statRows = [
    { icon: "speed", tone: "bg-[#e0f2fe] text-[#0284c7]", value: latestKm != null ? `${latestKm.toLocaleString("en-US")} km` : "—", label: "Odometer reading" },
    { icon: "construction", tone: "bg-[#e0e7ff] text-[#4f46e5]", value: String(total), label: "Total logged jobs" },
    { icon: "payments", tone: "bg-[#f1f5f9] text-[#475569]", value: avgCost != null ? formatMoney(cur, avgCost) : "—", label: "Average job cost" },
  ];
  const stats = phone ? (
    <div className="flex flex-col gap-2" data-testid="service-history-stats">
      {statRows.map((s) => (
        <div
          key={s.label}
          className="flex items-center gap-3 rounded-[20px] border border-[#eef0f6] bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <span aria-hidden className={cn("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full", s.tone)}>
            <Sym name={s.icon} />
          </span>
          <span className="min-w-0 flex-1 text-[14px] text-[#475569] dark:text-slate-400">{s.label}</span>
          <span className="shrink-0 text-[18px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{s.value}</span>
        </div>
      ))}
    </div>
  ) : (
    <div className="grid grid-cols-3 gap-4" data-testid="service-history-stats">
      <StatCard
        tone="sky"
        icon={<Sym name="speed" />}
        value={latestKm != null ? `${latestKm.toLocaleString("en-US")} km` : "—"}
        label="Odometer reading"
      />
      <StatCard tone="indigo" icon={<Sym name="construction" />} value={String(total)} label="Total logged jobs" />
      <StatCard
        tone="slate"
        icon={<Sym name="payments" />}
        value={avgCost != null ? formatMoney(cur, avgCost) : "—"}
        label="Average job cost"
      />
    </div>
  );

  /** One job inside a visit: name, cost, chips, part, warranty, then View / Edit / Delete. */
  const renderJob = (row: HistoryRow, idx: number, gName: string) => {
    const currency = String(row.currency ?? "JMD");
    const lineTotal = row.line_total ?? row.lineTotal;
    const invoice = String(row.invoice_url ?? row.invoiceUrl ?? "").trim();
    const dateUnknown =
      row.date_unknown === true || (row.payload_json as { dateUnknown?: boolean } | undefined)?.dateUnknown === true;
    const workOrderId = String(row.work_order_id ?? row.workOrderId ?? "").trim();
    const lineId = String(row.line_id ?? row.lineId ?? "").trim();
    const jobName = String(row.category_name ?? row.categoryName ?? "this job");
    const rowLabel = [formatDate(row.performed_at_date ?? row.performedAtDate, dateUnknown), gName].filter(Boolean).join(" · ");
    const rowValues = (row.values_json ?? null) as Record<string, string | number | boolean | null> | null;
    // LC-21: the part picked by label / added (its hidden carrier item never shows).
    const pick = partPickFromValues(rowValues, {
      brand: row.brand as string | null,
      partNumber: (row.part_number ?? row.partNumber) as string | null,
    });
    const claim = claimFrom(row.warranty_claim);
    const replacementFor = claimFrom(row.warranty_replacement_for);
    const usedText = itemsUsedText(shownItems(row.items as LineItemDraft[] | undefined, pick), currency);
    const notUsual = row.fit_at_log === "no" || row.fitAtLog === "no";
    const hv = row.is_high_voltage === true || row.isHighVoltage === true;
    const provider = String(row.provider ?? "").trim();
    const iconBtn =
      "inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[14px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
    return (
      <div
        key={String(row.line_id ?? row.lineId ?? idx)}
        className="flex flex-col gap-2 rounded-[20px] border border-[#eef0f6] bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        data-testid="service-history-job"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">
              {phone ? jobName : `Job ${idx + 1}: ${jobName}`}
            </p>
            {provider ? <p className="text-[13px] text-[#64748b]">{provider}</p> : null}
          </div>
          <span className="shrink-0 text-[15px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">
            {formatMoney(currency, lineTotal)}
          </span>
        </div>
        {notUsual || hv ? (
          <span className="flex flex-wrap gap-1.5">
            {notUsual ? <NotUsualChip /> : null}
            {hv ? <HighVoltageChip /> : null}
          </span>
        ) : null}
        {pick ? <PartPickLines pick={pick} /> : null}
        <JobWarrantyLines values={rowValues} today={today} claim={claim} replacementFor={replacementFor} />
        {usedText ? (
          <p className="text-[13px] text-[#475569] dark:text-slate-400" data-testid="service-history-items-used">
            <span className="font-semibold text-[#0b1026] dark:text-slate-100">Items used:</span> {usedText}
          </p>
        ) : null}
        {lineId && row.declined !== true ? (
          <JobWarrantyActions
            lineId={lineId}
            jobName={jobName}
            serviceDate={dateUnknown ? null : String(row.performed_at_date ?? row.performedAtDate ?? "").slice(0, 10) || null}
            provider={provider || null}
            values={rowValues}
            claim={claim}
            onChanged={() => void load()}
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {workOrderId ? (
            <button type="button" aria-label="View service" title="View service" onClick={() => setViewing({ workOrderId, label: rowLabel })} className={iconBtn}>
              <Eye className="h-4 w-4" aria-hidden />
              {phone ? "View service" : null}
            </button>
          ) : null}
          {workOrderId && onEditService ? (
            <button
              type="button"
              aria-label="Edit service"
              title="Edit service"
              data-testid="service-history-edit"
              onClick={() => onEditService(workOrderId)}
              className={iconBtn}
            >
              <Pencil className="h-4 w-4" aria-hidden />
              {phone ? "Edit service" : null}
            </button>
          ) : null}
          {invoice ? (
            <a href={invoice} target="_blank" rel="noreferrer" aria-label="Invoice" title="Invoice" className={iconBtn}>
              <FileText className="h-4 w-4" aria-hidden />
              {phone ? "Invoice" : null}
            </a>
          ) : null}
          {lineId ? (
            <button
              type="button"
              title={`Delete ${jobName}`}
              aria-label={`Delete ${jobName}`}
              onClick={() =>
                setDeleting({
                  lineId,
                  jobName,
                  costLabel: formatMoney(currency, lineTotal),
                  summary: rowLabel,
                })
              }
              className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-[#fecdd3] bg-white px-3 text-[14px] font-semibold text-[#be123c] hover:bg-[#fff1f2] dark:bg-slate-900"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              {phone ? "Delete job" : null}
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  const discountBox = (g: (typeof groups)[number]) =>
    g.discountAmount > 0 ? (
      <div className="flex flex-col gap-1 rounded-2xl bg-white p-4 dark:bg-slate-900">
        <div className="flex justify-between text-[14px] text-[#64748b]" data-testid="service-history-discount-row">
          <span>Discount</span>
          <span className="tabular-nums font-medium">−{formatMoney(g.currency, g.discountAmount)}</span>
        </div>
        <div className="flex justify-between text-[15px] font-semibold text-[#0b1026] dark:text-slate-50" data-testid="service-history-net-total-row">
          <span>Total</span>
          <span className="tabular-nums">{formatMoney(g.currency, g.total)}</span>
        </div>
      </div>
    ) : (
      <p className="text-right text-[13px] text-[#64748b]">Total {formatMoney(g.currency, g.total)}</p>
    );

  const groupMeta = (g: (typeof groups)[number]) => {
    const gVeh = vehicleById.get(g.vehicleId);
    const gName = gVeh
      ? [[gVeh.make, gVeh.model, gVeh.year].filter(Boolean).join(" "), gVeh.licensePlate].filter(Boolean).join(" · ")
      : g.vehicleId;
    const kmLabel =
      g.minKm == null
        ? "—"
        : g.minKm === g.maxKm
          ? `${g.minKm.toLocaleString("en-US")} km`
          : `${g.minKm.toLocaleString("en-US")}–${(g.maxKm ?? g.minKm).toLocaleString("en-US")} km`;
    return { gName, kmLabel };
  };

  const pager =
    total > 50 ? (
      <div className="flex items-center justify-between gap-3 border-t border-[#f0f2f8] px-5 py-3 text-[14px] dark:border-slate-800 md:px-6">
        <span className="text-[#64748b]">
          Page {page} · {total} jobs
        </span>
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={cn(btn.secondary, "h-11 disabled:opacity-40 md:h-11")}>
            Previous
          </button>
          <button type="button" disabled={page * 50 >= total} onClick={() => setPage((p) => p + 1)} className={cn(btn.secondary, "h-11 disabled:opacity-40 md:h-11")}>
            Next
          </button>
        </div>
      </div>
    ) : null;

  const listBody = loading ? (
    <StateLoading label="Loading services…" />
  ) : error ? (
    <StateError title="Couldn't load the service ledger" message="Check your connection and try again." onRetry={() => void load()} />
  ) : shownGroups.length === 0 ? (
    q || filtersOn ? (
      <StateNoMatch message="No services match your search or filters." onClear={clearFilters} />
    ) : (
      <StateEmpty icon="build" title="No services logged yet" message="Services you log show here, newest first." />
    )
  ) : null;

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      {phone ? (
        <>
          <p className="text-[15px] text-[#475569] dark:text-slate-400">Every service logged, and the one still finishing.</p>
          <div className="flex items-center gap-2">
            {searchBox}
            <button
              type="button"
              onClick={() => setFilterOpen(true)}
              aria-label="Filters"
              className="relative inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            >
              <SlidersHorizontal className="h-5 w-5" aria-hidden />
              {filtersOn ? <span aria-hidden className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full bg-[#4f46e5]" /> : null}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Refresh"
              className="inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            >
              <RefreshCw className={cn("h-5 w-5", loading && "animate-spin")} aria-hidden />
            </button>
          </div>
          {filtersOn ? (
            <div className="flex flex-wrap items-center gap-2">
              <MChip tone="indigo">{carFilterLabel}</MChip>
              <MChip tone="indigo">{windowLabel}</MChip>
              <button type="button" onClick={clearFilters} className={cn(btn.secondary, "h-11 md:h-11")}>
                Clear all filters
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <MCard className="p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(220px,1.2fr)_minmax(180px,0.8fr)_minmax(240px,1.5fr)]">
            <div>
              <Label htmlFor="ledger-car" className="mb-1.5 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
                Car
              </Label>
              {carSelect}
            </div>
            <div>
              <Label htmlFor="ledger-window" className="mb-1.5 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
                Date window
              </Label>
              {windowSelect}
            </div>
            <div>
              <span className="mb-1.5 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Search logs</span>
              {searchBox}
            </div>
          </div>
        </MCard>
      )}

      {stats}

      <NotFinishedServices
        vehicleId={vehicleFilter === "all" ? null : vehicleFilter}
        vehicleName={(id) => {
          const v = vehicleById.get(id);
          return v ? [v.make, v.model, v.licensePlate].filter(Boolean).join(" ") : id;
        }}
        onFinished={() => void load()}
        onView={(workOrderId, lbl) => setViewing({ workOrderId, label: lbl })}
      />

      {/* Recorded maintenance events */}
      <section
        aria-labelledby="ledger-events"
        className={cn(
          !phone &&
            "overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900",
        )}
      >
        <div className={cn("flex flex-wrap items-center justify-between gap-2", phone ? "mb-3" : "px-6 py-5")}>
          <div className="flex items-center gap-2">
            <h2 id="ledger-events" className="text-[19px] font-bold text-[#0b1026] dark:text-slate-50 md:text-[22px]" style={headingFont}>
              Recorded maintenance events
            </h2>
            {loading ? null : (
              <MChip tone="neutral">
                {shownGroups.length} {shownGroups.length === 1 ? "entry" : "entries"}
              </MChip>
            )}
          </div>
          <span className="text-[13px] text-[#64748b]">Values in {cur === "JMD" ? "Jamaican dollars (J$)" : cur}</span>
        </div>

        {listBody ? (
          <div className={cn(!phone && "px-6 pb-6")}>{listBody}</div>
        ) : phone ? (
          <ul className="flex flex-col gap-3">
            {shownGroups.map((g) => {
              const open = expanded.has(g.key);
              const { gName, kmLabel } = groupMeta(g);
              return (
                <li key={g.key}>
                  <MCard className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{formatDate(g.date, false)}</p>
                        <p className="text-[13px] text-[#64748b]">{kmLabel}</p>
                      </div>
                      <MChip tone="emerald">Completed</MChip>
                    </div>
                    <p className="mt-2 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{groupJobsPreview(g.jobNames)}</p>
                    <p className="mt-0.5 text-[13px] text-[#475569] dark:text-slate-400">
                      {g.rows.length} job{g.rows.length === 1 ? "" : "s"}
                      {vehicleFilter === "all" ? ` · ${gName}` : ""}
                    </p>
                    {g.providers.length ? <p className="text-[13px] text-[#475569] dark:text-slate-400">{g.providers.join(", ")}</p> : null}
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <span className="text-[18px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{formatMoney(g.currency, g.total)}</span>
                      <button type="button" aria-expanded={open} onClick={() => toggleGroup(g.key)} className={cn(btn.secondary, "h-11 md:h-11")}>
                        {open ? "Hide jobs" : "Show jobs"}
                        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
                      </button>
                    </div>
                    {open ? (
                      <div className="mt-3 flex flex-col gap-3 rounded-[20px] bg-[#f5f6fe] p-3 dark:bg-slate-800/60">
                        {g.rows.map((row, idx) => renderJob(row, idx, gName))}
                        {discountBox(g)}
                      </div>
                    ) : null}
                  </MCard>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left">
              <thead>
                <tr className="bg-[#f5f6fe] text-[13px] font-semibold text-[#475569] dark:bg-slate-800 dark:text-slate-300">
                  <th className="px-6 py-3">Date</th>
                  <th className="px-4 py-3">Mileage</th>
                  <th className="px-4 py-3">Service / jobs</th>
                  <th className="px-4 py-3">Provider / shop</th>
                  <th className="px-4 py-3 text-right">Total cost</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">View</th>
                </tr>
              </thead>
              <tbody>
                {shownGroups.map((g) => {
                  const open = expanded.has(g.key);
                  const { gName, kmLabel } = groupMeta(g);
                  const dateText = formatDate(g.date, false);
                  return (
                    <React.Fragment key={g.key}>
                      <tr
                        className={cn(
                          "cursor-pointer border-t border-[#f0f2f8] transition-colors dark:border-slate-800",
                          open ? "bg-[#f5f6fe] dark:bg-slate-800/60" : "hover:bg-[#fafbff] dark:hover:bg-slate-800/40",
                        )}
                        onClick={() => toggleGroup(g.key)}
                      >
                        <td className="whitespace-nowrap px-6 py-4 text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{dateText}</td>
                        <td className="whitespace-nowrap px-4 py-4 text-[14px] tabular-nums text-[#0b1026] dark:text-slate-100">{kmLabel}</td>
                        <td className="px-4 py-4">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{groupJobsPreview(g.jobNames)}</span>
                            <MChip tone="neutral">
                              {g.rows.length} job{g.rows.length === 1 ? "" : "s"}
                            </MChip>
                          </span>
                          {vehicleFilter === "all" ? <span className="mt-0.5 block text-[13px] text-[#64748b]">{gName}</span> : null}
                        </td>
                        <td className="px-4 py-4 text-[14px] text-[#475569] dark:text-slate-300">{g.providers.join(", ") || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-4 text-right text-[15px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">
                          {formatMoney(g.currency, g.total)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4">
                          <MChip tone="emerald">Completed</MChip>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-right">
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`${open ? "Hide" : "Show"} jobs for ${dateText}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleGroup(g.key);
                            }}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <ChevronDown className={cn("h-5 w-5 transition-transform", open && "rotate-180")} aria-hidden />
                          </button>
                        </td>
                      </tr>
                      {open ? (
                        <tr className="bg-[#f5f6fe] dark:bg-slate-800/60">
                          <td colSpan={7} className="px-6 pb-5">
                            <div className="flex flex-col gap-3">
                              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{g.rows.map((row, idx) => renderJob(row, idx, gName))}</div>
                              {discountBox(g)}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!listBody ? (
          <p className={cn("text-[13px] text-[#64748b]", phone ? "mt-3" : "border-t border-[#f0f2f8] px-6 py-3 dark:border-slate-800")}>{entriesLine}</p>
        ) : null}
        {pager}
      </section>

      {/* Phone: Car and Date window live in a filter sheet. */}
      <Sheet open={filterOpen} onOpenChange={setFilterOpen}>
        <SheetContent
          side="bottom"
          hideCloseButton
          className="rmt max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 !bg-white px-5 pb-[max(24px,env(safe-area-inset-bottom,0px))] pt-3 dark:!bg-slate-900"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#d7dbe8]" />
          <div className="flex items-center justify-between">
            <SheetTitle className="!text-[20px] !font-bold !text-[#0b1026] dark:!text-slate-50">Filter services</SheetTitle>
            <button
              type="button"
              onClick={() => setFilterOpen(false)}
              aria-label="Close"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#f1f5f9] text-[#475569]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <SheetDescription className="sr-only">Pick a car and a date window.</SheetDescription>
          <div className="mt-4 flex flex-col gap-4">
            <div>
              <Label htmlFor="ledger-car" className="mb-1.5 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
                Car
              </Label>
              {carSelect}
            </div>
            <div>
              <Label htmlFor="ledger-window" className="mb-1.5 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
                Date window
              </Label>
              {windowSelect}
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" className={btn.secondary} onClick={clearFilters}>
              Clear all
            </button>
            <button type="button" className={btn.primary} onClick={() => setFilterOpen(false)}>
              Show results
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <ServiceHistoryViewDialog
        workOrderId={viewing?.workOrderId ?? null}
        vehicleLabel={viewing?.label ?? ""}
        onClose={() => setViewing(null)}
        onAddToInspection={
          onAddToInspection
            ? (t) => {
                setViewing(null);
                onAddToInspection(t);
              }
            : undefined
        }
      />
      <ServiceHistoryDeleteDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          void load();
        }}
      />
    </div>
  );
}

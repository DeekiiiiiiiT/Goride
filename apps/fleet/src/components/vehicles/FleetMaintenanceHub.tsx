import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Loader2 } from "lucide-react";
import { api } from "../../services/api";
import { Button } from "../ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { LogMaintenanceServiceDialog, type AddToInspectionTarget } from "./LogMaintenanceServiceDialog";
import { PapersToCheckTab } from "./maintenance-logging/papers/PapersToCheckTab";
import { asPaperCheck, type PaperCheck } from "./maintenance-logging/papers/paperCheck";
import { PaperCarPicker } from "./maintenance-logging/papers/PaperCarPicker";
import { MaintenanceNightlyStatusLine } from "./maintenance-logging/MaintenanceNightlyStatusLine";
import { MaintenanceDueItemsDrawer } from "./maintenance-logging/MaintenanceDueItemsDrawer";
import { MaintenanceOverviewPanel } from "./maintenance-logging/MaintenanceOverviewPanel";
import { MaintenanceHubKpiCards } from "./maintenance-logging/MaintenanceHubKpiCards";
import {
  MaintenanceHubEmptyState,
  MaintenanceHubErrorState,
  MaintenanceHubLoadingState,
} from "./maintenance-logging/MaintenanceHubStates";
import { MaintenanceServiceHistoryPanel } from "./maintenance-logging/MaintenanceServiceHistoryPanel";
import {
  SERVICE_EDIT_COPY,
  canEditService,
  editDraftFromWorkOrder,
  type ServiceEditTarget,
} from "./maintenance-logging/serviceEdit";
import { LogOdometerDialog } from "./maintenance-logging/LogOdometerDialog";
import { OdometerHistoryDrawer } from "./maintenance-logging/OdometerHistoryDrawer";
import { LogServiceWhichCarDialog } from "./maintenance-logging/log-service";
import type { LogServiceVehicleStrip } from "./maintenance-logging/log-service";
import {
  formatMaintenanceDisplayDate,
} from "../../utils/maintenanceDisplayFormat";
import { catalogOptionsFromScheduleRows, scheduleRowsWithPackages } from "../../utils/maintenanceCatalogOptions";
import type {
  CatalogMaintenanceTaskOption,
  FoundWorkCounts,
  FoundWorkItem,
  MaintenanceLog,
  MaintenanceWorkOrder,
  VehicleMaintenanceScheduleRowApi,
} from "../../types/maintenance";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { FindPartsTab } from "./find-parts/FindPartsTab";
import { MaintenanceRequestsTab } from "./maintenance-logging/MaintenanceRequestsTab";
import { ServiceWorkOrdersTab } from "./maintenance-logging/work-orders/ServiceWorkOrdersTab";
import { ServiceWorkOrderScreen } from "./maintenance-logging/work-orders/ServiceWorkOrderScreen";
import { OwedToDriversPage } from "./maintenance-logging/work-orders/OwedToDriversPage";
import { ServiceHistoryViewDialog } from "./maintenance-logging/ServiceHistoryRowDialogs";
import { FoundByInspectionSection, type AddToInspectionRequest } from "./maintenance-logging/FoundByInspection";
import { MaintenanceScheduleTab } from "./maintenance-logging/MaintenanceScheduleTab";
import { usePermissions } from "../../hooks/usePermissions";
import { KpiRowSkeleton } from "../ui/LoadingSkeletons";
import { useIsMobile } from "../ui/use-mobile";
import { cn } from "../ui/utils";
import { btn, PageHeader, PhoneBackHeader, PhoneNavRow, StatCard, StateEmpty, TabCount } from "./maintenance-logging/maintLook";
import { FoundByInspectionKpiCard } from "./maintenance-logging/FoundByInspection";

type HubTab =
  | "by-vehicle"
  | "service-ledger"
  | "work-orders"
  | "find-parts"
  | "not-done-yet"
  | "requests"
  | "schedule"
  | "papers";

/** The eight tabs in their one fixed order (Stitch: the selected tab never moves). */
const HUB_TABS: Array<{ id: HubTab; label: string; icon: string }> = [
  { id: "by-vehicle", label: "By vehicle", icon: "directions_car" },
  { id: "service-ledger", label: "Service ledger", icon: "receipt_long" },
  { id: "work-orders", label: "Work orders", icon: "assignment" },
  { id: "find-parts", label: "Find parts", icon: "inventory_2" },
  { id: "not-done-yet", label: "Not done yet", icon: "pending_actions" },
  { id: "requests", label: "Requests", icon: "fact_check" },
  { id: "papers", label: "Papers", icon: "description" },
  { id: "schedule", label: "Schedule", icon: "calendar_month" },
];

function tabFromUrl(): HubTab {
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "inspections") return "not-done-yet";
  return HUB_TABS.some((t) => t.id === tab) ? (tab as HubTab) : "by-vehicle";
}

function Sym({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("material-symbols-outlined text-[20px]", className)} aria-hidden>
      {name}
    </span>
  );
}

export interface FleetMaintenanceHubProps {
  onNavigate?: (page: string) => void;
}

type DriverRequestRow = {
  id: string;
  vehicle_id: string;
  service_type: string | null;
  notes: string | null;
  performed_at_date: string;
  performed_at_miles: number;
  status: string;
  payload_json?: Record<string, unknown> | null;
  work_order_id?: string | null;
  /** Version of the request's draft work order (edits send it back). */
  version?: number;
};

type FleetHubVehicleRow = {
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
  nextDueOdometer: number | null;
  nextDueSummary?: string | null;
  worstDueTaskName?: string | null;
  scheduleRowCount: number;
  maxCalendarDaysOverdue: number | null;
  maxKmOverdue: number | null;
  lastService?: { date: string; miles: number | null } | null;
  dueCounts?: { overdue: number; dueSoon: number };
  servicesAttention: Array<{ taskName: string; kind: "overdue" | "due_soon" }>;
  servicesAttentionTruncated: boolean;
  doNotDrive?: boolean;
  doNotDriveReason?: string | null;
  doNotDriveSetAt?: string | null;
  dominionScheduleStatus?: "roam_policy" | "maker_manual" | "needs_checking" | "waiting_odometer";
  severeDuty?: boolean;
};

function vehicleLabel(row: {
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  year?: string;
}): string {
  const name = [row.make, row.model, row.year ? `(${row.year})` : ""].filter(Boolean).join(" ").trim();
  const plate = row.licensePlate?.trim();
  if (name && plate) return `${name} · ${plate}`;
  if (plate) return plate;
  if (name) return name;
  return row.vehicleId;
}

function fleetOrgDisplayName(): string | undefined {
  try {
    return localStorage.getItem("roam_fleet_name")?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function FleetMaintenanceHub({ onNavigate }: FleetMaintenanceHubProps) {
  const { user } = useAuth();
  const { can, canAny } = usePermissions();
  const canViewParts = can("vehicles.view");
  const canClearDoNotDrive = canAny("vehicles.edit", "maintenance.approve");
  const canEditMaintenance = can("vehicles.edit");
  const orgName = fleetOrgDisplayName();

  const [mobileCompact, setMobileCompact] = useState(false);
  useEffect(() => {
    const check = () => setMobileCompact(window.innerWidth <= 390);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<FleetHubVehicleRow[]>([]);
  const [telemetryMissingCount, setTelemetryMissingCount] = useState(0);
  const [nextScheduledWindow, setNextScheduledWindow] = useState<{ date: string; site: string } | null>(
    null,
  );
  const [nextScheduledDateLine, setNextScheduledDateLine] = useState<string | null>(null);
  const [partsRequisition, setPartsRequisition] = useState<{ status: string; detail: string } | null>(
    null,
  );
  // Step 7: parts nobody has dated (counted on their own, never as Overdue).
  const [historyUnknown, setHistoryUnknown] = useState<{ parts: number; cars: number } | null>(null);
  const [kpiMonth, setKpiMonth] = useState<{
    costPerKmApprox?: number;
    pmOnTimePct?: number;
  } | null>(null);

  const [servicesDueView, setServicesDueView] = useState<FleetHubVehicleRow | null>(null);
  const [nightlyRun, setNightlyRun] = useState<Record<string, unknown> | null>(null);
  const [logOdometerVehicle, setLogOdometerVehicle] = useState<FleetHubVehicleRow | null>(null);
  const [odometerHistoryVehicle, setOdometerHistoryVehicle] = useState<FleetHubVehicleRow | null>(null);

  const [vehiclePickerOpen, setVehiclePickerOpen] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(false);

  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [logVehicleId, setLogVehicleId] = useState<string>("");
  const [catalogForLog, setCatalogForLog] = useState<CatalogMaintenanceTaskOption[]>([]);
  const [defaultOdoForLog, setDefaultOdoForLog] = useState<number | undefined>(undefined);
  const [initialLogForComplete, setInitialLogForComplete] = useState<Partial<MaintenanceLog> | null>(null);
  /** Inspection findings: open found-job counts (null = switch off or not loaded) and the job "Log it now" opened. */
  const [foundCounts, setFoundCounts] = useState<FoundWorkCounts | null>(null);
  const [fromFoundWork, setFromFoundWork] = useState<FoundWorkItem | null>(null);
  /** Step 11: a request's "Open work order" opens that work order's panel on the Work orders tab. */
  const [openWorkOrderId, setOpenWorkOrderId] = useState<string | null>(null);
  const [viewingService, setViewingService] = useState<{ workOrderId: string; label: string } | null>(null);
  /** Step 10: "Log this" on a due line opens Log service on that part. */
  const [startOnPart, setStartOnPart] = useState<{ categoryId: string } | null>(null);
  /** LC-14: Log service opened to add jobs to a saved inspection. */
  const [addToInspection, setAddToInspection] = useState<AddToInspectionTarget | null>(null);
  /** Edit a finished service: Log service opened prefilled; Save changes replaces it. */
  const [editService, setEditService] = useState<ServiceEditTarget | null>(null);

  const [driverRequests, setDriverRequests] = useState<DriverRequestRow[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);

  /** Scan service papers: the paper open in Check one paper (F3), the tab's count, and a reload tick. */
  const [paperCheck, setPaperCheck] = useState<PaperCheck | null>(null);
  /** Work orders tab: null = the list, "owed" = Owed to drivers, else one work order's id. */
  const [woView, setWoView] = useState<string | null>(null);
  const [woReload, setWoReload] = useState(0);
  const [paperCount, setPaperCount] = useState(0);
  const [papersKey, setPapersKey] = useState(0);
  // F5: "Which car is this for?" before (or instead of) Check one paper.
  const [pickerPaper, setPickerPaper] = useState<PaperCheck | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);

  // Step 11 (MER-15): Work orders is its own tab. Old "inspections" links land on Not done yet (LC-11).
  const [hubTab, setHubTab] = useState<HubTab>(tabFromUrl);

  /** Phone: a Maintenance home with 8 rows; each opens its tab full screen with a back arrow. */
  const isPhone = useIsMobile();
  const [phoneHome, setPhoneHome] = useState(() => !new URLSearchParams(window.location.search).has("tab"));
  useEffect(() => {
    const onPop = () => {
      const has = new URLSearchParams(window.location.search).has("tab");
      if (!has) pushedTabRef.current = false;
      setPhoneHome(!has);
      setHubTab(tabFromUrl());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  /** True while the phone's own Back button can take us from a tab back to the Maintenance home. */
  const pushedTabRef = React.useRef(false);
  /** Opens a tab: the address keeps it, so a reload lands on the same tab. */
  const openTab = useCallback(
    (next: HubTab, how: "push" | "replace" = "replace") => {
      setHubTab(next);
      setPhoneHome(false);
      const url = new URL(window.location.href);
      if (next === "by-vehicle" && !isPhone) url.searchParams.delete("tab");
      else url.searchParams.set("tab", next);
      if (how === "push") {
        window.history.pushState(null, "", url);
        pushedTabRef.current = true;
      } else {
        window.history.replaceState(null, "", url);
      }
      if (isPhone) window.scrollTo({ top: 0 });
    },
    [isPhone],
  );
  const backToPhoneHome = useCallback(() => {
    if (pushedTabRef.current) {
      pushedTabRef.current = false;
      window.history.back();
      return;
    }
    setPhoneHome(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0 });
  }, []);
  const showPhoneHome = isPhone && phoneHome;

  /**
   * Read-only tabs stay mounted (hidden) once opened, so switching back does not refetch.
   * Both only change through a full page load: Service history remounts behind the loading state,
   * Schedule takes the fresh car list as a prop. Every other tab still mounts fresh on each visit,
   * as before, because it can be changed from elsewhere on the page.
   */
  const KEEP_ALIVE_TABS = ["service-ledger", "schedule"] as const;
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set([hubTab]));
  useEffect(() => {
    setVisitedTabs((prev) => (prev.has(hubTab) ? prev : new Set(prev).add(hubTab)));
  }, [hubTab]);
  const keepAliveProps = (tab: (typeof KEEP_ALIVE_TABS)[number]) =>
    visitedTabs.has(tab) ? { forceMount: true as const, hidden: hubTab !== tab } : {};

  const overviewAttentionCount = useMemo(
    () =>
      items.filter((i) => {
        const s = i.fleetStatus.toLowerCase();
        return s.includes("overdue") || s.includes("odometer");
      }).length,
    [items],
  );

  const overdueCount = useMemo(
    () => items.filter((i) => i.fleetStatus.toLowerCase().includes("overdue")).length,
    [items],
  );

  // A failed page load says nothing about the nightly job; only judge it when the data loaded.
  const nightlyMissed = !loading && !error && !nightlyRun?.success;

  const loadRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      const res = await api.getMaintenanceRequests("Requested");
      setDriverRequests((res.data || []) as DriverRequestRow[]);
    } catch (e) {
      console.error(e);
      setDriverRequests([]);
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  /** Found-job counts load on their own: a failure (or the switch off) only hides the card and chips. */
  const loadFoundCounts = useCallback(async () => {
    try {
      setFoundCounts(await api.foundWorkCounts());
    } catch {
      setFoundCounts(null);
    }
  }, []);

  /** Monthly cost / on-time numbers for the cards; filled in when they arrive, never holding the page back. */
  const loadKpiMonth = useCallback(async () => {
    try {
      const kpiRes = await api.getMaintenanceKpiMonthly();
      const first = (kpiRes.items || [])[0] as Record<string, unknown> | undefined;
      if (first) {
        setKpiMonth({
          costPerKmApprox: Number(first.cost_per_km_approx ?? first.costPerKmApprox ?? 0),
          pmOnTimePct: Number(first.pm_on_time_pct ?? first.pmOnTimePct ?? 0),
        });
      } else {
        setKpiMonth(null);
      }
    } catch {
      setKpiMonth(null);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    // Everything the page needs starts at once. Only the fleet summary holds back the cards and the
    // ledger; the monthly numbers, driver requests and found-job counts fill in as they arrive.
    void loadFoundCounts();
    const side = Promise.all([loadKpiMonth(), loadRequests()]);
    try {
      const res = await api.getMaintenanceFleetSummary();
      setNightlyRun((res as { nightlyRun?: Record<string, unknown> }).nightlyRun ?? null);
      setTelemetryMissingCount(Number((res as { telemetryMissingCount?: number }).telemetryMissingCount ?? 0));
      setNextScheduledWindow(
        (res as { nextScheduledWindow?: { date: string; site: string } | null }).nextScheduledWindow ?? null,
      );
      setNextScheduledDateLine(
        (res as { nextScheduledDateLine?: string | null }).nextScheduledDateLine ?? null,
      );
      setPartsRequisition(
        (res as { partsRequisition?: { status: string; detail: string } | null }).partsRequisition ?? null,
      );
      {
        const hu = res as { historyUnknownParts?: number; historyUnknownCars?: number };
        setHistoryUnknown(
          hu.historyUnknownParts != null
            ? { parts: Number(hu.historyUnknownParts), cars: Number(hu.historyUnknownCars ?? 0) }
            : null,
        );
      }
      setItems(
        ((res.items || []) as FleetHubVehicleRow[]).map((row) => ({
          ...row,
          maxCalendarDaysOverdue: row.maxCalendarDaysOverdue ?? null,
          maxKmOverdue: row.maxKmOverdue ?? null,
          servicesAttention: row.servicesAttention ?? [],
          servicesAttentionTruncated: Boolean(row.servicesAttentionTruncated),
          dominionScheduleStatus: row.dominionScheduleStatus ?? "roam_policy",
        })),
      );
      setServicesDueView((prev) => {
        if (!prev) return prev;
        const fresh = ((res.items || []) as FleetHubVehicleRow[]).find((r) => r.vehicleId === prev.vehicleId);
        return fresh ? { ...fresh, dominionScheduleStatus: fresh.dominionScheduleStatus ?? "roam_policy" } : prev;
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
    // Callers that await load() (Clear do not drive) still get the requests and numbers too.
    await side;
  }, [loadRequests, loadFoundCounts, loadKpiMonth]);

  useEffect(() => {
    load();
  }, [load]);

  const prepareLogForVehicle = useCallback(
    async (
      vehicleId: string,
      initial?: Partial<MaintenanceLog> | null,
      fromFound?: FoundWorkItem | null,
      addTo?: AddToInspectionTarget | null,
    ) => {
      if (!vehicleId) return;
      setScheduleLoading(true);
      try {
        const sch = await api.getMaintenanceSchedule(vehicleId);
        setCatalogForLog(catalogOptionsFromScheduleRows(scheduleRowsWithPackages(sch)));
        const odo = items.find((i) => i.vehicleId === vehicleId)?.odometer;
        setDefaultOdoForLog(initial?.odo ?? (Number.isFinite(odo) ? odo : undefined));
        setInitialLogForComplete(initial ?? null);
        setFromFoundWork(fromFound ?? null);
        setAddToInspection(addTo ?? null);
        setLogVehicleId(vehicleId);
        setLogDialogOpen(true);
      } catch (e: unknown) {
        console.error(e);
        toast.error(e instanceof Error ? e.message : "Failed to open log dialog");
      } finally {
        setScheduleLoading(false);
      }
    },
    [items],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vehicleId = params.get("vehicle_id");
    if (!vehicleId || loading || items.length === 0) return;
    setHubTab("by-vehicle");
    void prepareLogForVehicle(vehicleId);
    params.delete("vehicle_id");
    const url = new URL(window.location.href);
    url.search = params.toString();
    window.history.replaceState(null, "", url.pathname + (url.search ? url.search : ""));
  }, [items, loading, prepareLogForVehicle]);

  const handleCompleteRequest = useCallback(
    async (row: DriverRequestRow) => {
      await prepareLogForVehicle(row.vehicle_id, {
        id: row.id,
        vehicleId: row.vehicle_id,
        date: row.performed_at_date,
        type: row.service_type || "Maintenance",
        notes: row.notes || "",
        odo: row.performed_at_miles,
        cost: 0,
        provider: "",
        status: "Completed",
        currency: "JMD",
        version: row.version,
        workOrderId:
          row.work_order_id
          ?? (typeof row.payload_json?.workOrderId === "string" ? row.payload_json.workOrderId : undefined)
          ?? undefined,
      });
    },
    [prepareLogForVehicle],
  );

  const handleDismissRequest = useCallback(
    async (row: DriverRequestRow) => {
      try {
        await api.updateMaintenanceLog(row.vehicle_id, row.id, {
          status: "Cancelled",
          cost: null,
          ...(typeof row.version === "number" ? { expectedVersion: row.version } : {}),
        });
        toast.success("Request dismissed");
        await loadRequests();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to dismiss");
      }
    },
    [loadRequests],
  );

  const handleOpenVehiclePicker = useCallback(() => {
    setVehiclePickerOpen(true);
  }, []);

  const handleContinueFromPicker = useCallback(
    async (vehicleId: string) => {
      setVehiclePickerOpen(false);
      await prepareLogForVehicle(vehicleId);
    },
    [prepareLogForVehicle],
  );

  /** Reloads the Not done yet tab after a save (Log it now takes a job off it). */
  const [foundListKey, setFoundListKey] = useState(0);
  /** Service history → Edit: open the finished service in Log service, filled in. */
  const openEditService = useCallback(
    async (workOrderId: string) => {
      try {
        const res = await api.getWorkOrder(workOrderId);
        const wo = ((res as { item?: MaintenanceWorkOrder }).item ?? res) as MaintenanceWorkOrder;
        if (!canEditService(wo)) {
          toast.error(SERVICE_EDIT_COPY.notEditable);
          return;
        }
        const { initialLog, target } = editDraftFromWorkOrder(wo);
        await prepareLogForVehicle(wo.vehicleId, initialLog);
        setEditService(target);
      } catch (e) {
        console.error(e);
        toast.error(SERVICE_EDIT_COPY.loadFailed);
      }
    },
    [prepareLogForVehicle],
  );

  const handleLogSaved = useCallback(() => {
    void load();
    setFoundListKey((k) => k + 1);
  }, [load]);

  useEffect(() => {
    let live = true;
    api.countServicePapers().then((n) => live && setPaperCount(n)).catch(() => {});
    return () => {
      live = false;
    };
  }, [papersKey]);

  /** "Open" on a paper: mark it as being checked, then open Log service wide with the paper on the left. */
  const openPaper = useCallback(
    async (paperId: string) => {
      try {
        await api.servicePaperAction(paperId, "open").catch(() => null);
        const paper = asPaperCheck(await api.getServicePaper(paperId));
        // No car, the wrong car, a car the driver didn't have when he scanned it (P1.5), or two cars on one paper: pick first (unless a split is already under way).
        const needsPick =
          !paper.vehicleId ||
          (!paper.split && (paper.flagged.includes("two_cars") || paper.flagged.includes("not_drivers_car") || paper.flagged.includes("car_not_his_at_capture")));
        if (needsPick) {
          setPickerPaper(paper);
          return;
        }
        setPaperCheck(paper);
        await prepareLogForVehicle(paper.vehicleId as string);
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : "Couldn't load this paper.");
      }
    },
    [prepareLogForVehicle],
  );
  /** After the picker: reload the paper and open Check one paper on its (first) car. */
  const pickerDone = useCallback(
    async (action: "car" | "split", body: Record<string, unknown>) => {
      if (!pickerPaper) return;
      setPickerBusy(true);
      try {
        await api.servicePaperAction(pickerPaper.id, action, body);
        const paper = asPaperCheck(await api.getServicePaper(pickerPaper.id));
        setPickerPaper(null);
        if (!paper.vehicleId) return;
        setPaperCheck(paper);
        await prepareLogForVehicle(paper.vehicleId);
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : "Couldn't save. Try again.");
      } finally {
        setPickerBusy(false);
      }
    },
    [pickerPaper, prepareLogForVehicle],
  );

  const carLabelOf = useCallback(
    (vehicleId: string) => {
      const v = items.find((i) => i.vehicleId === vehicleId);
      if (!v) return null;
      return [[v.make, v.model].filter(Boolean).join(" "), v.licensePlate].filter(Boolean).join(" · ") || null;
    },
    [items],
  );


  /** The Done overlay on Not done yet: the car's last odometer reading. */
  const lastOdometerOf = useCallback(
    (vehicleId: string) => {
      const odo = items.find((i) => i.vehicleId === vehicleId)?.odometer;
      return typeof odo === "number" && Number.isFinite(odo) && odo > 0 ? odo : null;
    },
    [items],
  );

  /** LC-14: "Add a job" on an inspection → the Log service window in add-to-inspection mode. */
  const openAddToInspection = useCallback(
    (t: AddToInspectionRequest) => {
      setServicesDueView(null);
      void prepareLogForVehicle(t.vehicleId, null, null, {
        workOrderId: t.workOrderId,
        inspectionLine: t.inspectionLine,
        editLine: t.editLine ?? null,
      });
    },
    [prepareLogForVehicle],
  );

  const findPartsActive = hubTab === "find-parts";

  const logVehicleStrip = useMemo((): LogServiceVehicleStrip | undefined => {
    if (!logVehicleId) return undefined;
    const v = items.find((i) => i.vehicleId === logVehicleId);
    if (!v) return { vehicleLabel: logVehicleId };
    const name = [v.make, v.model, v.year ? `(${v.year})` : "", v.licensePlate]
      .filter(Boolean)
      .join(" ")
      .trim();
    return {
      vehicleLabel: name || v.licensePlate || logVehicleId,
      odometerKm: v.odometerMeta?.reading ?? v.odometer,
      odometerDateLabel: v.odometerMeta?.recordedAt
        ? formatMaintenanceDisplayDate(v.odometerMeta.recordedAt)
        : null,
      sourceLabel: v.odometerMeta?.sourceLabel ?? v.odometerMeta?.source ?? null,
      homeBase: v.homeBase ?? null,
    };
  }, [items, logVehicleId]);

  const tabVisible = (id: HubTab) =>
    (id !== "find-parts" || canViewParts) && (id !== "not-done-yet" || !!foundCounts);
  const tabCount = (id: HubTab): React.ReactNode => {
    if (id === "not-done-yet" && foundCounts && foundCounts.total > 0) return <TabCount n={foundCounts.total} tone="amber" />;
    if (id === "requests" && driverRequests.length > 0) return <TabCount n={driverRequests.length} tone="amber" />;
    if (id === "papers" && paperCount > 0)
      return (
        <span data-testid="papers-count">
          <TabCount n={paperCount} tone="rose" />
        </span>
      );
    return null;
  };

  const headerButtons = (
    <>
      <button type="button" onClick={() => void load()} disabled={loading} className={btn.secondary}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sym name="sync" />}
        Refresh
      </button>
      <button
        type="button"
        onClick={handleOpenVehiclePicker}
        disabled={loading || items.length === 0}
        className={btn.primary}
      >
        <Sym name="add" />
        Log service
      </button>
    </>
  );

  /** Phone rows: a count shows only where the hub really knows it. */
  const phoneRows: Array<{ id: HubTab; tone: "indigo" | "sky" | "violet" | "rose" | "amber"; helper: string; count: number | null }> = [
    {
      id: "by-vehicle",
      tone: "indigo",
      helper: `${items.length} car${items.length === 1 ? "" : "s"}${overviewAttentionCount ? ` · ${overviewAttentionCount} need a look` : ""}`,
      count: items.length,
    },
    { id: "service-ledger", tone: "sky", helper: "Every service you've logged", count: null },
    { id: "work-orders", tone: "violet", helper: "Cars sent to the shop", count: null },
    { id: "find-parts", tone: "indigo", helper: "Parts that fit each car", count: null },
    {
      id: "not-done-yet",
      tone: "rose",
      helper: foundCounts ? `${foundCounts.total} job${foundCounts.total === 1 ? "" : "s"} waiting` : "",
      count: foundCounts?.total ?? null,
    },
    {
      id: "requests",
      tone: "sky",
      helper: driverRequests.length ? `${driverRequests.length} waiting for approval` : "Nothing waiting",
      count: driverRequests.length,
    },
    { id: "papers", tone: "violet", helper: paperCount ? `${paperCount} to check` : "Nothing to check", count: paperCount },
    { id: "schedule", tone: "indigo", helper: `${items.length} car${items.length === 1 ? "" : "s"}`, count: items.length },
  ];

  return (
    <div className="rmt space-y-6 max-md:space-y-5">
      {nightlyMissed && !findPartsActive && (showPhoneHome || !isPhone || hubTab === "by-vehicle") ? (
        <section
          role="status"
          className="flex w-full flex-col justify-between gap-3 rounded-[20px] border border-[#fde68a] bg-[#fffbeb] px-4 py-3 sm:flex-row sm:items-center dark:border-amber-900 dark:bg-amber-950/40"
        >
          <div className="flex items-center gap-3">
            <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#fef3c7] text-[#d97706]">
              <Sym name="warning" />
            </span>
            <div>
              <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Last night&apos;s check didn&apos;t run</p>
              <p className="text-[13px] text-[#475569] dark:text-slate-400">What&apos;s due may be out of date. Tap Refresh to check again.</p>
            </div>
          </div>

        </section>
      ) : null}

      {showPhoneHome ? (
        <>
          <PageHeader
            title="Maintenance"
            subtitle="Keep every car safe and on the road: what's due and what's waiting."
            actions={headerButtons}
          />
          {!loading && error ? <MaintenanceHubErrorState message={error} onRetry={() => void load()} /> : null}
          {loading ? <KpiRowSkeleton count={3} /> : null}
          {!loading && !error ? (
            <div className="grid grid-cols-3 gap-3">
              <StatCard tone="rose" compact icon={<Sym name="warning" />} value={overdueCount} label="Overdue service" />
              {foundCounts ? (
                <FoundByInspectionKpiCard
                  compact
                  total={foundCounts.total}
                  cars={foundCounts.cars}
                  oldestDays={foundCounts.oldestDays}
                  onOpen={() => openTab("not-done-yet", "push")}
                />
              ) : (
                <StatCard tone="slate" compact icon={<Sym name="speed" />} value={telemetryMissingCount} label="No odometer reading" />
              )}
              <StatCard
                tone="indigo"
                compact
                icon={<Sym name="description" />}
                value={paperCount}
                label="Papers to check"
                onClick={paperCount > 0 ? () => openTab("papers", "push") : undefined}
              />
            </div>
          ) : null}
          <nav aria-label="Maintenance sections" className="space-y-3">
            {phoneRows
              .filter((r) => tabVisible(r.id))
              .map((r) => {
                const t = HUB_TABS.find((x) => x.id === r.id)!;
                return (
                  <PhoneNavRow
                    key={r.id}
                    testId={`maintenance-row-${r.id}`}
                    icon={<Sym name={t.icon} />}
                    tone={r.tone}
                    label={t.label}
                    helper={loading ? "Loading…" : r.helper || undefined}
                    count={loading ? null : r.count}
                    onClick={() => openTab(r.id, "push")}
                  />
                );
              })}
          </nav>
          <p className="text-center text-[13px] text-[#64748b]">
            Today is {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(",", "")}.
          </p>
        </>
      ) : isPhone && hubTab === "work-orders" && woView ? null : isPhone ? (
        <PhoneBackHeader
          title={HUB_TABS.find((t) => t.id === hubTab)?.label ?? "Maintenance"}
          backLabel="Back to Maintenance"
          onBack={backToPhoneHome}
        />
      ) : findPartsActive ? (
        <nav className="flex items-center gap-1.5 text-[13px] text-[#64748b]" aria-label="Breadcrumb">
          <span>Fleet</span>
          <span aria-hidden>/</span>
          <button type="button" className="min-h-[44px] font-medium hover:text-[#4f46e5]" onClick={() => openTab("by-vehicle")}>
            Maintenance
          </button>
          <span aria-hidden>/</span>
          <span className="font-semibold text-[#0b1026] dark:text-slate-100">Find parts</span>
        </nav>
      ) : (
        <>
          <PageHeader
            title="Maintenance"
            subtitle="Keep every car safe and on the road: what's due, what's waiting, and every service."
            actions={headerButtons}
          />
          {!loading && error ? <MaintenanceHubErrorState message={error} onRetry={() => void load()} /> : null}
          {loading ? <KpiRowSkeleton count={5} /> : null}
          {!loading && !error ? (
            <MaintenanceHubKpiCards
              overdueCount={overdueCount}
              telemetryMissingCount={telemetryMissingCount}
              fleetTotal={items.length}
              nextScheduledWindow={nextScheduledWindow}
              nextScheduledDateLine={nextScheduledDateLine}
              partsRequisition={partsRequisition}
              costPerKmApprox={kpiMonth?.costPerKmApprox}
              pmOnTimePct={kpiMonth?.pmOnTimePct}
              foundByInspection={foundCounts}
              onOpenFound={() => openTab("not-done-yet")}
              historyUnknownParts={historyUnknown?.parts}
              historyUnknownCars={historyUnknown?.cars}
            />
          ) : null}
        </>
      )}

      <Tabs
        value={hubTab}
        onValueChange={(v) => openTab(v as HubTab)}
        className={cn("space-y-6 max-md:space-y-5", showPhoneHome && "hidden")}
      >
        {!isPhone ? (
          <TabsList
            aria-label="Maintenance sections"
            className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-full bg-white p-1.5 shadow-[inset_0_0_0_1px_#e9ecf5] [scrollbar-width:none] dark:bg-slate-900 dark:shadow-[inset_0_0_0_1px_#1e293b]"
          >
            {HUB_TABS.filter((t) => tabVisible(t.id)).map((t) => (
              <TabsTrigger
                key={t.id}
                value={t.id}
                data-maintenance-tab={t.id}
                className="min-h-[44px] flex-none gap-2 rounded-full border-0 px-4 text-[14px] font-semibold text-[#0b1026] data-[state=active]:bg-gradient-to-r data-[state=active]:from-[#4f46e5] data-[state=active]:to-[#0ea5e9] data-[state=active]:text-white data-[state=active]:shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] dark:text-slate-200"
              >
                <Sym name={t.icon} className="text-[18px]" />
                {t.label}
                {tabCount(t.id)}
              </TabsTrigger>
            ))}
          </TabsList>
        ) : null}

        <TabsContent value="service-ledger" className="mt-0 space-y-4" {...keepAliveProps("service-ledger")}>
          {loading ? <MaintenanceHubLoadingState /> : <MaintenanceServiceHistoryPanel vehicles={items} onAddToInspection={openAddToInspection} onEditService={(id) => void openEditService(id)} />}
        </TabsContent>

        <TabsContent value="find-parts" className="mt-0">
          {canViewParts ? (
            <FindPartsTab
              cars={items}
              canView={canViewParts}
              onUseInService={(id, componentId, partName) => {
                void prepareLogForVehicle(id, {
                  vehicleId: id,
                  lines: [{ categoryId: componentId, categoryCode: "", categoryName: partName }],
                });
              }}
            />
          ) : null}
        </TabsContent>

        <TabsContent value="not-done-yet" className="mt-0">
          {foundCounts ? (
            <FoundByInspectionSection
              key={foundListKey}
              canEdit={canEditMaintenance}
              carLabel={carLabelOf}
              lastOdometer={lastOdometerOf}
              phone={mobileCompact}
              onLogItNow={(item) => void prepareLogForVehicle(item.vehicleId, null, item)}
              onChanged={() => void loadFoundCounts()}
              onAddToInspection={openAddToInspection}
            />
          ) : (
            <StateEmpty
              icon="pending_actions"
              title="Nothing to show here yet"
              message="Jobs found at an inspection, or planned for later, show here."
              action={
                <button type="button" className={btn.secondary} onClick={() => void loadFoundCounts()}>
                  Try again
                </button>
              }
            />
          )}
        </TabsContent>

        <TabsContent value="work-orders" className="mt-0">
          {hubTab === "work-orders" && woView === "owed" ? (
            <OwedToDriversPage onBack={() => setWoView(null)} />
          ) : hubTab === "work-orders" && woView ? (
            <ServiceWorkOrderScreen
              id={woView}
              canEdit={canEditMaintenance}
              onBack={() => {
                setWoView(null);
                setWoReload((k) => k + 1);
              }}
              onLogService={(paperId) => void openPaper(paperId)}
            />
          ) : hubTab === "work-orders" ? (
            <ServiceWorkOrdersTab
              canEdit={canEditMaintenance}
              reloadKey={woReload}
              onOpen={(id) => setWoView(id)}
              onOpenOwed={() => setWoView("owed")}
              legacy={{
              openWorkOrderId,
              onOpenedWorkOrder: () => setOpenWorkOrderId(null),
              onMarkDone: (card) => {
                if (!card.request) return;
                void handleCompleteRequest({
                  id: card.request.recordId,
                  vehicle_id: card.vehicleId,
                  service_type: card.request.type,
                  notes: card.request.text,
                  performed_at_date: card.request.performedAtDate ?? new Date().toISOString().slice(0, 10),
                  performed_at_miles: card.request.odometer ?? 0,
                  status: card.request.recordStatus,
                  work_order_id: card.id,
                  payload_json: { workOrderId: card.id },
                  version: card.request.version ?? undefined,
                });
              },
              onViewService: (card) =>
                setViewingService({
                  workOrderId: card.id,
                  label: [card.plate, [card.make, card.model].filter(Boolean).join(" ")].filter(Boolean).join(" · "),
                }),
              }}
            />
          ) : null}
        </TabsContent>

        <TabsContent value="requests" className="mt-0">
          <MaintenanceRequestsTab
            vehicles={items}
            onApproved={() => void loadRequests()}
            canEdit={canEditMaintenance}
            onOpenWorkOrder={(id) => {
              setOpenWorkOrderId(id);
              setHubTab("work-orders");
            }}
          />
        </TabsContent>


        <TabsContent value="papers" className="mt-0">
          {hubTab === "papers" ? (
            <PapersToCheckTab
              reloadKey={papersKey}
              onOpen={(id) => void openPaper(id)}
              onCountChange={setPaperCount}
              onLogInstead={handleOpenVehiclePicker}
            />
          ) : null}
        </TabsContent>

        <TabsContent value="schedule" className="mt-0" {...keepAliveProps("schedule")}>
          <MaintenanceScheduleTab vehicles={items} carsLoading={loading && !items.length} canEdit={canEditMaintenance} />
        </TabsContent>

        <TabsContent value="by-vehicle" className="mt-0 space-y-4 max-w-full overflow-x-hidden">
          {loading ? (
            <MaintenanceHubLoadingState />
          ) : error ? (
            isPhone ? <MaintenanceHubErrorState message={error} onRetry={() => void load()} /> : null
          ) : items.length === 0 ? (
            <MaintenanceHubEmptyState onGoToVehicles={onNavigate ? () => onNavigate("vehicles") : undefined} />
          ) : (
            <MaintenanceOverviewPanel
              items={items}
              orgName={orgName}
              onLogService={(id) => void prepareLogForVehicle(id)}
              onLogOdometer={(id) => {
                const row = items.find((i) => i.vehicleId === id);
                if (row) setLogOdometerVehicle(row);
              }}
              onOpenDueDrawer={(id) => {
                const row = items.find((i) => i.vehicleId === id);
                if (row) setServicesDueView(row);
              }}
              onOdometerHistory={(id) => {
                const row = items.find((i) => i.vehicleId === id);
                if (row) setOdometerHistoryVehicle(row);
              }}
              onGoToVehicles={onNavigate ? () => onNavigate("vehicles") : undefined}
              canClearDoNotDrive={canClearDoNotDrive}
              foundByVehicle={foundCounts?.byVehicle ?? null}
              phoneCounts={{ overdue: overdueCount, unknownParts: historyUnknown?.parts ?? null, noOdometer: telemetryMissingCount }}
              onClearDoNotDrive={async (vehicleId, reason) => {
                try {
                  await api.clearVehicleDoNotDrive(vehicleId, reason);
                  toast.success("Do not drive cleared");
                  await load();
                } catch (e: unknown) {
                  toast.error(e instanceof Error ? e.message : "Could not clear do not drive");
                  throw e;
                }
              }}
            />
          )}
        </TabsContent>
      </Tabs>

      <MaintenanceDueItemsDrawer
        open={!!servicesDueView}
        onOpenChange={(open) => {
          if (!open) setServicesDueView(null);
        }}
        vehicle={servicesDueView}
        onLogService={(id) => {
          setServicesDueView(null);
          void prepareLogForVehicle(id);
        }}
        onRecordMaintenanceEvent={(id) => {
          setServicesDueView(null);
          void prepareLogForVehicle(id);
        }}
        onLogOdometer={(id) => {
          const row = items.find((r) => r.vehicleId === id);
          if (row) setLogOdometerVehicle(row);
        }}
        mobileCompact={mobileCompact}
        canEditMaintenance={canEditMaintenance}
        onLogFoundWork={(item) => {
          setServicesDueView(null);
          void prepareLogForVehicle(item.vehicleId, null, item);
        }}
        onLogThis={(vehicleId, categoryId) => {
          setServicesDueView(null);
          setStartOnPart({ categoryId });
          void prepareLogForVehicle(vehicleId);
        }}
        onFoundChanged={() => void loadFoundCounts()}
        onAddToInspection={openAddToInspection}
      />

      <ServiceHistoryViewDialog
        workOrderId={viewingService?.workOrderId ?? null}
        vehicleLabel={viewingService?.label ?? ""}
        onClose={() => setViewingService(null)}
      />

      <OdometerHistoryDrawer
        open={!!odometerHistoryVehicle}
        onOpenChange={(open) => {
          if (!open) setOdometerHistoryVehicle(null);
        }}
        vehicle={odometerHistoryVehicle}
        onChanged={() => void load()}
      />

      <LogOdometerDialog
        open={!!logOdometerVehicle}
        onOpenChange={(open) => {
          if (!open) setLogOdometerVehicle(null);
        }}
        vehicleId={logOdometerVehicle?.vehicleId ?? ""}
        vehicleLabel={logOdometerVehicle ? vehicleLabel(logOdometerVehicle) : ""}
        licensePlate={logOdometerVehicle?.licensePlate}
        vin={logOdometerVehicle?.vin}
        hasReading={(logOdometerVehicle?.odometerMeta?.reading ?? logOdometerVehicle?.odometer ?? 0) > 0}
        onSaved={() => void load()}
      />

      <LogServiceWhichCarDialog
        open={vehiclePickerOpen}
        onOpenChange={setVehiclePickerOpen}
        vehicles={items}
        loading={scheduleLoading}
        onContinue={(id) => void handleContinueFromPicker(id)}
      />

      {logVehicleId ? (
        <LogMaintenanceServiceDialog
          open={logDialogOpen}
          onOpenChange={(o) => {
            setLogDialogOpen(o);
            if (!o) {
              setLogVehicleId("");
              setInitialLogForComplete(null);
              setFromFoundWork(null);
              setStartOnPart(null);
              setAddToInspection(null);
              setEditService(null);
              setPaperCheck(null);
              setPapersKey((k) => k + 1);
            }
          }}
          vehicleId={logVehicleId}
          catalogTemplates={catalogForLog}
          defaultOdo={defaultOdoForLog}
          vehicleStrip={logVehicleStrip}
          initialLog={initialLogForComplete}
          draftUserId={user?.id}
          onSaved={handleLogSaved}
          fromFoundWork={fromFoundWork}
          startOnPart={startOnPart}
          addToInspection={addToInspection}
          editService={editService}
          paperCheck={paperCheck}
          onPaperClosed={(result) => {
            const id = paperCheck?.id;
            // A work order's final bill: back to the work orders list, which now shows it done.
            if (paperCheck?.workOrderId && result === "logged") {
              setWoView(null);
              setWoReload((k) => k + 1);
            }
            setLogDialogOpen(false);
            setLogVehicleId("");
            setPaperCheck(null);
            setPapersKey((k) => k + 1);
            // A split paper: straight on to the next car's service.
            if (result === "next" && id) void openPaper(id);
          }}
          onPickPaperCar={() => {
            const p = paperCheck;
            setLogDialogOpen(false);
            setLogVehicleId("");
            setPaperCheck(null);
            if (p) setPickerPaper(p);
          }}
        />
      ) : null}
      {pickerPaper ? (
        <PaperCarPicker
          paper={pickerPaper}
          busy={pickerBusy}
          onCancel={() => {
            setPickerPaper(null);
            setPapersKey((k) => k + 1);
          }}
          onUseCar={(vehicleId) => void pickerDone("car", { vehicleId })}
          onSplit={(groups) => void pickerDone("split", { groups })}
        />
      ) : null}
    </div>
  );
}

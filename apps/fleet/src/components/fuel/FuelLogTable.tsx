import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Button } from '../ui/button';
import { AlertCircle, AlertTriangle, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { FuelEntry } from '../../types/fuel';
import { FinancialTransaction } from '../../types/data';
import { Vehicle } from '../../types/vehicle';
import { StationProfile } from '../../types/station';
import { useFuelCycles } from '../../hooks/useFuelCycles';
import { useFuelAnchors } from '../../hooks/useFuelAnchors';
import { useFuelLogQuery } from '../../hooks/useFuelLogQuery';
import { useTransactionLogKpis } from '../../hooks/useTransactionLogKpis';
import { DateRange } from 'react-day-picker';
import { format } from 'date-fns';
import { formatFuelMoney } from '../../utils/formatFuelMoney';
import { downloadBlob, jsonToCsv } from '../../utils/csv-helper';
import { usePermissions } from '../../hooks/usePermissions';
import { isEntryInInclusiveYmdRange, toEntryYmd } from '../../utils/fuelWeekPeriod';
import { resolveFuelEntrySource } from '../../utils/fuelEntrySource';
import { isJaaStatementLedgerRow, isUnlinkedCardCharge } from '../../utils/jaaFuelStatementMatcher';
import { isAdminKnownFillCashMeta } from '../../utils/adminKnownFillStamp';
import { resolveGasCardLedgerIntegrity } from '../../utils/fuelLedgerIntegrity';
import {
  buildCycleKpis,
  sumOdometerDeltasBetweenFills,
} from '../../utils/fuelLogKpiMetrics';
import { buildTrustedPeriodTotals } from '../../utils/fuelPeriodTotals';
import { partitionCyclesForPeriod } from '../../utils/fuelCycleTrust';
import { useFleetTimezone, fleetTzDateKey } from '../../utils/timezoneDisplay';
import { resolveFuelEntryStationDisplay } from '../../utils/jaaStationDisplay';
import { fuelService } from '../../services/fuelService';
import { Skeleton } from '../ui/skeleton';
import { usePlatformConfig } from '../auth/PlatformConfigContext';
import { FuelEntryDetailSheet } from './logs/FuelEntryDetailSheet';
import { FuelEntryPumpCheck } from './pump-check/PumpTrackerSection';
import { fillWhenLabel, moneyLabel, usePumpChecks } from './pump-check/pumpCheck';
import { FuelLogKpiRow, transactionKpisToTiles, cycleKpisToTiles } from './logs/FuelLogKpiRow';
import { FuelLogToolbar } from './logs/FuelLogToolbar';
import {
  FuelAwaitingStatementPanel,
  awaitingStatementCount,
  useAwaitingStatement,
  type ResolveSplitCashFn,
} from './FuelAwaitingStatementPanel';
import type { FuelLogView } from '../../hooks/useFuelLogQuery';

/** Review Queue → "open Awaiting statement" hand-off (the page change drops the URL query). */
export const FUEL_LOGS_OPEN_VIEW_KEY = 'fuel_logs_open_view';
import { FuelTransactionsTable, resolvePaymentLabel } from './logs/FuelTransactionsTable';
import { FuelCyclesPanel } from './logs/FuelCyclesPanel';
import { fuelEntrySortMs } from './logs/fuelLogDisplay';
import {
  UnlinkedCardChargeActionDialog,
  type UnlinkedChargeAction,
} from './logs/UnlinkedCardChargeActionDialog';
import {
  flattenFuelLogDisplayRows,
  groupFuelEntriesByFillGroup,
} from './logs/groupFuelEntriesByFillGroup';
import { useFuelExceptionAssignments } from './logs/useFuelExceptionAssignments';
import {
  computeFuelLineConservation,
} from '../../utils/fuelServiceLineFilter';
import {
  isFuelServiceLineAllocationEnabled,
  projectUnattributedSpendByTripMix,
} from '../../utils/fuelServiceLineAllocation';
import { PhoneAlert, PhoneTotals, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { MoneyPopup, SCard } from '../money/moneyLook';
import { NumberRows } from '../trips/analytics/phoneAnalytics';
import { FuelEfficiencyTrend } from './logs/FuelEfficiencyTrend';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { useFuelServiceLine } from '../../contexts/FuelServiceLineContext';
import { useFeatureFlags } from '../auth/FeatureFlagContext';

const PAGE_SIZE = 50;

interface FuelLogTableProps {
  entries: FuelEntry[];
  /** Full window for Unallocated honesty when entries are filtered. */
  allEntriesForConservation?: FuelEntry[];
  transactions: FinancialTransaction[];
  vehicles: Vehicle[];
  onEdit: (entry: FuelEntry, splitSiblings?: FuelEntry[]) => void;
  onResolveSplitCash?: (entry: FuelEntry, splitSiblings?: FuelEntry[]) => void;
  onDelete: (id: string) => void;
  getVehicleName: (id?: string) => string;
  getDriverName: (id?: string) => string;
  dateRange?: DateRange;
  onDateRangeChange?: (range: DateRange | undefined) => void;
  dataTruncated?: boolean;
  transactionsTruncated?: boolean;
  isLoading?: boolean;
  loadError?: string | null;
  onRefresh?: () => void | Promise<void>;
  onAddFuel?: () => void;
  unattributedCount?: number;
  unattributedOnly?: boolean;
  onUnattributedOnlyChange?: (v: boolean) => void;
  unlinkedCardChargesCount?: number;
  unlinkedCardChargesOnly?: boolean;
  onUnlinkedCardChargesOnlyChange?: (v: boolean) => void;
  /** Awaiting statement view: decide pay / escalate on a split fill's cash half. */
  onResolveSplitCashTx?: ResolveSplitCashFn;
}

export function FuelLogTable({
  entries,
  allEntriesForConservation,
  transactions,
  vehicles,
  onEdit,
  onResolveSplitCash,
  onDelete,
  getVehicleName,
  getDriverName,
  dateRange,
  onDateRangeChange,
  dataTruncated = false,
  transactionsTruncated = false,
  isLoading = false,
  loadError = null,
  onRefresh,
  onAddFuel,
  unattributedCount = 0,
  unattributedOnly = false,
  onUnattributedOnlyChange,
  unlinkedCardChargesCount = 0,
  unlinkedCardChargesOnly = false,
  onUnlinkedCardChargesOnlyChange,
  onResolveSplitCashTx,
}: FuelLogTableProps) {
  const { can } = usePermissions();
  const phone = usePhoneFrame() !== null;
  const [numbersOpen, setNumbersOpen] = useState(false);
  // Count on the Awaiting statement button — same cached load the view uses.
  const awaitingQuery = useAwaitingStatement();
  const awaitingCount = awaitingStatementCount(awaitingQuery.data);
  const fleetTz = useFleetTimezone();
  const { defaultCurrency } = usePlatformConfig();
  const { query, setQuery } = useFuelLogQuery();
  const { rideshareVisible, rushVisible } = useServiceLineScope();
  const { apiFilter } = useFuelServiceLine();
  const { enabledModules } = useFeatureFlags();
  const allocationEnabled = isFuelServiceLineAllocationEnabled(enabledModules);
  const [unlinkedAction, setUnlinkedAction] = useState<{
    entry: FuelEntry;
    action: UnlinkedChargeAction;
  } | null>(null);
  const showLineColumn = rideshareVisible && rushVisible;
  // KPI ≡ table when any line lens is active (incl. Unattributed / Unmatched chip).
  const serviceLineLensActive = apiFilter !== 'all' || unlinkedCardChargesOnly;
  const conservation = useMemo(() => {
    const src = allEntriesForConservation ?? entries;
    return computeFuelLineConservation(src);
  }, [allEntriesForConservation, entries]);
  const unallocatedSpend = conservation.unattributedSpend;
  /** Reporting projection only — attributed never rewritten; ratio from period metadata when present. */
  const allocationProjection = useMemo(() => {
    if (!allocationEnabled || unallocatedSpend <= 0) return null;
    // Without live trip-mix on this screen, use equal share only when both lines exist —
    // period metadata ratio is preferred when callers pass it later. Default 100% rideshare
    // until Rush trips exist (matches allocateSharedCostsByTripMix empty-mix behavior).
    return projectUnattributedSpendByTripMix({
      rideshareSpend: conservation.rideshareSpend,
      deliverySpend: conservation.deliverySpend,
      unattributedSpend: conservation.unattributedSpend,
      ratio: { rideshare: 1, rush_delivery: 0 },
    });
  }, [allocationEnabled, unallocatedSpend, conservation]);
  const [searchTerm, setSearchTerm] = useState(query.search || '');
  const [filterType, setFilterType] = useState<string>(query.type || 'all');
  const [filterVehicle, setFilterVehicle] = useState<string>(query.vehicleId || 'all');
  const [filterDriver, setFilterDriver] = useState<string>(query.driverId || 'all');
  const [filterAnchor, setFilterAnchor] = useState<string>(query.anchor || 'all');
  const [filterStatus, setFilterStatus] = useState<string>(query.status || 'all');
  const [filterSource, setFilterSource] = useState<string>(query.source || 'all');
  const [filterIntegrity, setFilterIntegrity] = useState<string>(query.integrity || 'all');
  const [filterCycleId, setFilterCycleId] = useState<string | null>(query.cycleId || null);
  const [activeView, setActiveView] = useState<FuelLogView>(() => {
    if (typeof window !== 'undefined' && sessionStorage.getItem(FUEL_LOGS_OPEN_VIEW_KEY) === 'awaiting') {
      sessionStorage.removeItem(FUEL_LOGS_OPEN_VIEW_KEY);
      return 'awaiting';
    }
    return query.view;
  });
  const [viewingEntry, setViewingEntry] = useState<FuelEntry | null>(null);
  const [viewingSplitSiblings, setViewingSplitSiblings] = useState<FuelEntry[] | undefined>(
    undefined,
  );
  const [focusEntryId, setFocusEntryId] = useState<string | null>(null);
  const [focusExceptions, setFocusExceptions] = useState(false);
  const exceptionQueueRef = useRef<HTMLDivElement | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sortField, setSortField] = useState<'date' | 'amount' | 'liters' | 'odometer'>(
    query.sortField || 'date',
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(query.sortDir || 'desc');
  const [page, setPage] = useState(0);
  const [verifiedStations, setVerifiedStations] = useState<StationProfile[]>([]);
  const { assignments: exceptionAssignments, assign: handleAssignException } =
    useFuelExceptionAssignments();

  // Verified Dominion ledger — Station column joins brand + street address
  useEffect(() => {
    let cancelled = false;
    fuelService
      .getAllStations({ fields: 'list' })
      .then((stations) => {
        if (cancelled) return;
        setVerifiedStations(
          ((stations || []) as StationProfile[]).filter(
            (s) => !s.status || s.status === 'verified',
          ),
        );
      })
      .catch(() => {
        if (!cancelled) setVerifiedStations([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    try {
      const raw = sessionStorage.getItem('fuel_logs_focus_entry');
      if (!raw) return;
      sessionStorage.removeItem('fuel_logs_focus_entry');
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw) as { date?: string; vehicleId?: string };
        const match = entries.find((e) => {
          const dateOk =
            !parsed.date || String(e.date || '').startsWith(String(parsed.date).slice(0, 10));
          const vehOk = !parsed.vehicleId || e.vehicleId === parsed.vehicleId;
          return dateOk && vehOk;
        });
        if (match?.id) setFocusEntryId(match.id);
      } else {
        setFocusEntryId(raw);
      }
      timer = window.setTimeout(() => setFocusEntryId(null), 8000);
    } catch {
      /* ignore */
    }
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [entries]);

  const uniqueVehicles = useMemo(() => {
    const ids = Array.from(new Set(entries.map((e) => e.vehicleId).filter(Boolean))) as string[];
    return ids
      .map((id) => ({ id, name: getVehicleName(id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [entries, getVehicleName]);

  const uniqueDrivers = useMemo(() => {
    const ids = Array.from(new Set(entries.map((e) => e.driverId).filter(Boolean))) as string[];
    return ids
      .map((id) => ({ id, name: getDriverName(id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [entries, getDriverName]);

  const resolveVehicleFilterId = (raw: string): string => {
    if (!raw || raw === 'all') return 'all';
    if (entries.some((e) => e.vehicleId === raw) || vehicles.some((v) => v.id === raw)) return raw;
    const byName = uniqueVehicles.find((v) => v.name.toLowerCase() === raw.toLowerCase());
    if (byName) return byName.id;
    const byPlate = vehicles.find((v) => {
      const plate = String(
        (v as { licensePlate?: string; plate?: string }).licensePlate ||
          (v as { plate?: string }).plate ||
          '',
      ).toLowerCase();
      return plate === raw.toLowerCase() || plate.replace(/\s+/g, '') === raw.toLowerCase();
    });
    if (byPlate) return byPlate.id;
    return raw;
  };

  useEffect(() => {
    setActiveView(query.view);
    setSearchTerm(query.search || '');
    setFilterVehicle(resolveVehicleFilterId(query.vehicleId || 'all'));
    setFilterIntegrity(query.integrity || 'all');
    setFilterDriver(query.driverId || 'all');
    setFilterSource(query.source || 'all');
    setFilterType(query.type || 'all');
    setFilterAnchor(query.anchor || 'all');
    setFilterStatus(query.status || 'all');
    setFilterCycleId(query.cycleId || null);
    if (query.sortField) setSortField(query.sortField);
    if (query.sortDir) setSortDir(query.sortDir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, entries, vehicles, uniqueVehicles]);

  const periodStart = dateRange?.from ? format(dateRange.from, 'yyyy-MM-dd') : undefined;
  const periodEnd = dateRange?.to ? format(dateRange.to, 'yyyy-MM-dd') : undefined;

  const allCycles = useFuelCycles(entries, vehicles, {
    weekStart: periodStart,
    weekEnd: periodEnd,
    enabled: activeView === 'cycles',
  });

  const { validAnchorIds, getLinkedTransaction } = useFuelAnchors(entries, transactions);

  const activeFilterCount = [
    filterType !== 'all',
    filterVehicle !== 'all',
    filterDriver !== 'all',
    filterAnchor !== 'all',
    filterStatus !== 'all',
    filterSource !== 'all',
    filterIntegrity !== 'all',
    !!filterCycleId,
  ].filter(Boolean).length;

  const clearFilters = () => {
    setFilterType('all');
    setFilterVehicle('all');
    setFilterDriver('all');
    setFilterAnchor('all');
    setFilterStatus('all');
    setFilterSource('all');
    setFilterIntegrity('all');
    setFilterCycleId(null);
    setQuery({
      type: undefined,
      vehicleId: undefined,
      driverId: undefined,
      anchor: undefined,
      status: undefined,
      source: undefined,
      integrity: undefined,
      cycleId: undefined,
    });
    setPage(0);
  };

  const toggleSort = (field: 'date' | 'amount' | 'liters' | 'odometer') => {
    const nextDir = sortField === field ? (sortDir === 'desc' ? 'asc' : 'desc') : 'desc';
    setSortField(field);
    setSortDir(nextDir);
    setQuery({ sortField: field, sortDir: nextDir });
  };

  const isManualEntry = (entry: FuelEntry) => {
    if (validAnchorIds.has(entry.id)) return false;
    const tx = getLinkedTransaction(entry);
    const isManualType = entry.type === 'Manual_Entry' || entry.type === 'Fuel_Manual_Entry';
    const hasManualPortalType =
      entry.metadata?.portal_type === 'Manual_Entry' || tx?.metadata?.portal_type === 'Manual_Entry';
    const hasManualSource =
      entry.metadata?.source?.toLowerCase().includes('manual') ||
      entry.metadata?.source?.toLowerCase().includes('fuel log') ||
      (entry as FuelEntry & { source?: string }).source?.toLowerCase().includes('manual') ||
      (entry as FuelEntry & { source?: string }).source?.toLowerCase().includes('fuel log') ||
      tx?.metadata?.source?.toLowerCase().includes('manual') ||
      tx?.metadata?.source?.toLowerCase().includes('fuel log');
    return isManualType || hasManualPortalType || !!hasManualSource;
  };

  const txBySourceId = useMemo(() => {
    const map = new Map<string, FinancialTransaction[]>();
    for (const t of transactions) {
      const sid = t.metadata?.sourceId || t.id;
      if (!sid) continue;
      if (!map.has(sid)) map.set(sid, []);
      map.get(sid)!.push(t);
      if (t.id && t.id !== sid) {
        if (!map.has(t.id)) map.set(t.id, []);
        map.get(t.id)!.push(t);
      }
    }
    return map;
  }, [transactions]);

  const ledgerIntegrity = useMemo(() => {
    const integrityMap = new Map<
      string,
      'Complete' | 'Partial' | 'Orphaned' | 'Pending' | 'N/A' | 'Unknown'
    >();
    entries.forEach((entry) => {
      if (isJaaStatementLedgerRow(entry)) {
        integrityMap.set(entry.id, 'N/A');
        return;
      }
      const gasCardIntegrity = resolveGasCardLedgerIntegrity(entry);
      if (gasCardIntegrity) {
        integrityMap.set(entry.id, gasCardIntegrity);
        return;
      }
      if (!isManualEntry(entry)) {
        integrityMap.set(entry.id, 'N/A');
        return;
      }
      if (entry.reconciliationStatus === 'Pending') {
        integrityMap.set(entry.id, 'Pending');
        return;
      }
      const related = [
        ...(txBySourceId.get(entry.id) || []),
        ...(entry.transactionId ? txBySourceId.get(entry.transactionId) || [] : []),
      ];
      const hasDebit = related.some((t) => t.amount < 0);
      const hasCredit = related.some((t) => t.amount > 0);
      if (hasDebit && hasCredit) integrityMap.set(entry.id, 'Complete');
      else if (hasDebit) integrityMap.set(entry.id, 'Pending');
      else if (hasCredit) integrityMap.set(entry.id, 'Partial');
      else if (transactionsTruncated && related.length === 0) integrityMap.set(entry.id, 'Unknown');
      else integrityMap.set(entry.id, 'Orphaned');
    });
    return integrityMap;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, txBySourceId, validAnchorIds, transactionsTruncated]);

  const filteredEntries = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return entries
      .filter((entry) => {
        // Dual ledger: hide matched/fee/declined statement noise; always show Unmatched (unlinked) charges.
        if (unlinkedCardChargesOnly) {
          if (!isUnlinkedCardCharge(entry)) return false;
        } else if (isJaaStatementLedgerRow(entry) && !isUnlinkedCardCharge(entry)) {
          return false;
        }
        if (filterCycleId) {
          const cid = entry.metadata?.cycleId ? String(entry.metadata.cycleId) : '';
          if (cid !== filterCycleId) return false;
        }
        if (filterType !== 'all') {
          if (filterType === 'Fuel_Manual_Entry') {
            if (!isManualEntry(entry)) return false;
          } else if (filterType === 'known_fill_no_review') {
            if (!isAdminKnownFillCashMeta(entry.metadata as Record<string, unknown>)) return false;
          } else if (entry.type !== filterType) return false;
        }
        if (filterVehicle !== 'all' && entry.vehicleId !== filterVehicle) return false;
        if (filterDriver !== 'all' && entry.driverId !== filterDriver) return false;
        if (filterAnchor === 'valid' && !validAnchorIds.has(entry.id)) return false;
        if (filterAnchor === 'invalid') {
          const isClose =
            entry.metadata?.isCapacityClose === true || entry.metadata?.isSoftAnchor === true;
          if (!isClose || validAnchorIds.has(entry.id)) return false;
        }
        if (filterSource !== 'all') {
          if (resolveFuelEntrySource(entry) !== filterSource) return false;
        }
        if (filterStatus !== 'all') {
          const status = entry.reconciliationStatus || 'Pending';
          if (status !== filterStatus) return false;
        }
        if (filterIntegrity === 'imbalanced') {
          const st = ledgerIntegrity.get(entry.id);
          if (st !== 'Partial' && st !== 'Orphaned') return false;
        } else if (filterIntegrity !== 'all') {
          if (ledgerIntegrity.get(entry.id) !== filterIntegrity) return false;
        }
        if (dateRange?.from || dateRange?.to) {
          const startYmd = dateRange.from ? toEntryYmd(dateRange.from) : '0000-01-01';
          const endYmd = dateRange.to
            ? toEntryYmd(dateRange.to)
            : dateRange.from
              ? toEntryYmd(dateRange.from)
              : '9999-12-31';
          if (!isEntryInInclusiveYmdRange(entry.date, startYmd, endYmd)) return false;
        }
        if (term) {
          const hay = [
            getVehicleName(entry.vehicleId),
            getDriverName(entry.driverId),
            entry.location || '',
            entry.vendor || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(term)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortField === 'date') diff = fuelEntrySortMs(b) - fuelEntrySortMs(a);
        else if (sortField === 'amount') diff = (Number(b.amount) || 0) - (Number(a.amount) || 0);
        else if (sortField === 'liters') diff = (Number(b.liters) || 0) - (Number(a.liters) || 0);
        else if (sortField === 'odometer') {
          const ao = a.odometer != null ? Number(a.odometer) : 0;
          const bo = b.odometer != null ? Number(b.odometer) : 0;
          diff = bo - ao;
        }
        if (sortDir === 'asc') diff = -diff;
        if (diff !== 0) return diff;
        const aoTie = a.odometer != null ? Number(a.odometer) : 0;
        const boTie = b.odometer != null ? Number(b.odometer) : 0;
        return boTie - aoTie;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    entries,
    filterType,
    filterVehicle,
    filterDriver,
    filterAnchor,
    filterSource,
    filterStatus,
    filterIntegrity,
    filterCycleId,
    dateRange,
    searchTerm,
    validAnchorIds,
    ledgerIntegrity,
    getVehicleName,
    getDriverName,
    sortField,
    sortDir,
    unlinkedCardChargesOnly,
  ]);

  const displayRows = useMemo(
    () => groupFuelEntriesByFillGroup(filteredEntries),
    [filteredEntries],
  );

  const pagedDisplayRows = useMemo(() => {
    const start = page * PAGE_SIZE;
    return displayRows.slice(start, start + PAGE_SIZE);
  }, [displayRows, page]);

  const pagedEntries = useMemo(
    () => flattenFuelLogDisplayRows(pagedDisplayRows),
    [pagedDisplayRows],
  );

  // "Was it at the pump?": fills on this page whose car has a tracker (closed-row red chip).
  const trackedVehicleIds = useMemo(
    () => new Set(vehicles.filter((v) => v.gpsTrackerId).map((v) => v.id)),
    [vehicles],
  );
  const pagedPumpIds = useMemo(
    () => pagedEntries.filter((e) => e.vehicleId && trackedVehicleIds.has(e.vehicleId)).map((e) => e.id),
    [pagedEntries, trackedVehicleIds],
  );
  const { checks: pagePumpChecks } = usePumpChecks(pagedPumpIds);

  const pageCount = Math.max(1, Math.ceil(displayRows.length / PAGE_SIZE));

  useEffect(() => {
    setPage(0);
  }, [
    searchTerm,
    filterType,
    filterVehicle,
    filterDriver,
    filterAnchor,
    filterStatus,
    filterSource,
    filterIntegrity,
    filterCycleId,
    dateRange,
    activeView,
  ]);

  const prevOdometerMap = useMemo(() => {
    const map = new Map<string, { prevOdo: number | null; prevDate: string | null }>();
    const byVehicle: Record<string, FuelEntry[]> = {};
    for (const e of entries) {
      if (isJaaStatementLedgerRow(e)) continue;
      const vid = e.vehicleId || 'unknown';
      if (!byVehicle[vid]) byVehicle[vid] = [];
      byVehicle[vid].push(e);
    }
    const validOdo = (e: FuelEntry): number | null => {
      const n = Number(e.odometer);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    for (const vid of Object.keys(byVehicle)) {
      byVehicle[vid].sort((a, b) => {
        const dc = fuelEntrySortMs(a) - fuelEntrySortMs(b);
        if (dc !== 0) return dc;
        return (
          (a.odometer != null ? Number(a.odometer) : 0) - (b.odometer != null ? Number(b.odometer) : 0)
        );
      });
      for (let i = 0; i < byVehicle[vid].length; i++) {
        const entry = byVehicle[vid][i];
        let prevOdo: number | null = null;
        let prevDate: string | null = null;
        for (let j = i - 1; j >= 0; j--) {
          const o = validOdo(byVehicle[vid][j]);
          if (o != null) {
            prevOdo = o;
            prevDate = byVehicle[vid][j].date ?? null;
            break;
          }
        }
        map.set(entry.id, { prevOdo, prevDate });
      }
    }
    return map;
  }, [entries]);

  const filteredCycles = useMemo(() => {
    const startYmd = dateRange?.from ? toEntryYmd(dateRange.from) : null;
    const endYmd = dateRange?.to
      ? toEntryYmd(dateRange.to)
      : dateRange?.from
        ? toEntryYmd(dateRange.from)
        : null;
    const term = searchTerm.trim().toLowerCase();
    return (allCycles ?? []).filter((c) => {
      if (filterVehicle !== 'all' && c.vehicleId !== filterVehicle) return false;
      if (filterStatus === 'Flagged' && c.status !== 'Anomaly' && c.signalTier !== 'exception')
        return false;
      if (filterStatus === 'Verified' && c.status !== 'Complete') return false;
      if (filterStatus === 'Pending' && c.status !== 'Active') return false;
      if (startYmd || endYmd) {
        const cStart = String(c.startDate || '').split('T')[0];
        const cEnd = String(c.endDate || '').split('T')[0];
        if (endYmd && cStart && cStart > endYmd) return false;
        if (startYmd && cEnd && cEnd < startYmd) return false;
      }
      if (!term) return true;
      return getVehicleName(c.vehicleId).toLowerCase().includes(term);
    });
  }, [allCycles, filterVehicle, filterStatus, dateRange, searchTerm, getVehicleName]);

  const periodBounds = useMemo(
    () => ({ start: periodStart || null, end: periodEnd || null }),
    [periodStart, periodEnd],
  );

  const isPeriodOpen = useMemo(() => {
    if (!periodEnd) return false;
    const today = fleetTzDateKey(new Date(), fleetTz || 'America/Jamaica');
    return periodEnd >= today;
  }, [periodEnd, fleetTz]);

  const periodFillToFillKm = useMemo(
    () => sumOdometerDeltasBetweenFills(filteredEntries),
    [filteredEntries],
  );

  const { trustedCycles, exceptionCycles } = useMemo(() => {
    const { trusted, exceptions } = partitionCyclesForPeriod(filteredCycles, periodBounds, {
      periodFillToFillKm,
      isPeriodOpen,
    });
    return { trustedCycles: trusted, exceptionCycles: exceptions };
  }, [filteredCycles, periodBounds, periodFillToFillKm, isPeriodOpen]);

  const trustedPeriodTotals = useMemo(
    () =>
      buildTrustedPeriodTotals({
        trusted: trustedCycles,
        entries,
        period: periodBounds,
        provisional: isPeriodOpen,
      }),
    [trustedCycles, entries, periodBounds, isPeriodOpen],
  );

  // Keep KPI state on one object — bare summaryError refs broke under Vite HMR (ROAM-FLEET-1A/19).
  const txnKpis = useTransactionLogKpis({
    // Awaiting statement has no KPI row; keep the Transactions summary warm for the switch back.
    activeView: activeView === 'cycles' ? 'cycles' : 'transactions',
    periodStart,
    periodEnd,
    filterVehicle,
    filters: {
      searchTerm,
      filterType,
      filterDriver,
      filterAnchor,
      filterStatus,
      filterSource,
      filterIntegrity,
      filterCycleId,
    },
    filteredEntries,
    validAnchorIds,
    ledgerIntegrity,
    serviceLineLensActive,
  });
  const { transactionKpis, summaryLoading, hasExtraTxnFilters, serverSummary } = txnKpis;
  // Derive from KPI note only — never read summaryError bare (ROAM-FLEET-19 HMR).
  const showLocalTotalsHint = String(transactionKpis.populationNote || '').startsWith('Local totals');

  const cycleKpis = useMemo(
    () =>
      buildCycleKpis({
        trusted: trustedCycles,
        exceptions: exceptionCycles,
        clippedTotals: {
          distanceKm: trustedPeriodTotals.distanceKm,
          fuelL: trustedPeriodTotals.fuelL,
          spend: trustedPeriodTotals.spend,
        },
      }),
    [trustedCycles, exceptionCycles, trustedPeriodTotals],
  );

  const exportRows = (rows: FuelEntry[]) => {
    const mapped = rows.map((e) => ({
      date: e.date,
      time: e.time || '',
      vehicle: getVehicleName(e.vehicleId),
      driver: getDriverName(e.driverId),
      station: e.location || e.vendor || '',
      liters: e.liters ?? '',
      amount: e.amount ?? '',
      currency: defaultCurrency || 'JMD',
      odometer: e.odometer ?? '',
      entrySource: resolveFuelEntrySource(e),
      paymentSource: String(e.paymentSource || e.metadata?.paymentSource || ''),
      service_line: e.serviceLine ?? (e as { service_line?: string }).service_line ?? '',
      service_line_source:
        e.serviceLineSource ?? (e as { service_line_source?: string }).service_line_source ?? '',
      cycleId: String(e.metadata?.cycleId || ''),
      auditScore: e.metadata?.auditConfidenceScore ?? '',
      locked: e.isLocked || e.status === 'Finalized' ? 'yes' : 'no',
      notes: e.notes || '',
    }));
    type Row = (typeof mapped)[number];
    const cols: { key: keyof Row; label: string }[] = [
      { key: 'date', label: 'Date' },
      { key: 'time', label: 'Time' },
      { key: 'vehicle', label: 'Vehicle' },
      { key: 'driver', label: 'Driver' },
      { key: 'station', label: 'Station' },
      { key: 'liters', label: 'Liters' },
      { key: 'amount', label: 'Amount' },
      { key: 'currency', label: 'Currency' },
      { key: 'odometer', label: 'Odometer' },
      { key: 'entrySource', label: 'Entry Source' },
      { key: 'paymentSource', label: 'Payment' },
      { key: 'service_line', label: 'service_line' },
      { key: 'service_line_source', label: 'service_line_source' },
      { key: 'cycleId', label: 'Cycle Id' },
      { key: 'auditScore', label: 'Audit Score' },
      { key: 'locked', label: 'Locked' },
      { key: 'notes', label: 'Notes' },
    ];
    const bom = '\uFEFF';
    const csv = bom + jsonToCsv(mapped, cols);
    const name = `fuel_logs_${new Date().toISOString().split('T')[0]}.csv`;
    downloadBlob(csv, name);
    toast.success('Exporting fuel logs...');
  };

  const exportCycles = () => {
    const mapped = [...trustedCycles, ...exceptionCycles].map((c) => ({
      vehicle: getVehicleName(c.vehicleId),
      start: String(c.startDate || '').split('T')[0],
      end: String(c.endDate || '').split('T')[0],
      distance: c.distance ?? '',
      liters: c.totalLiters ?? '',
      cost: c.totalCost ?? '',
      currency: defaultCurrency || 'JMD',
      efficiency: c.efficiency ?? '',
      status: c.status || '',
      cycleId: c.id,
    }));
    type Row = (typeof mapped)[number];
    const cols: { key: keyof Row; label: string }[] = [
      { key: 'vehicle', label: 'Vehicle' },
      { key: 'start', label: 'Start' },
      { key: 'end', label: 'End' },
      { key: 'distance', label: 'Distance (km)' },
      { key: 'liters', label: 'Liters' },
      { key: 'cost', label: 'Cost' },
      { key: 'currency', label: 'Currency' },
      { key: 'efficiency', label: 'Efficiency (km/L)' },
      { key: 'status', label: 'Status' },
      { key: 'cycleId', label: 'Cycle Id' },
    ];
    const bom = '\uFEFF';
    const csv = bom + jsonToCsv(mapped, cols);
    const name = `fuel_cycles_${new Date().toISOString().split('T')[0]}.csv`;
    downloadBlob(csv, name);
    toast.success('Exporting fuel cycles...');
  };

  const handleExport = () => {
    if (activeView === 'cycles') {
      exportCycles();
      return;
    }
    if (selectedIds.size > 0) {
      exportRows(filteredEntries.filter((e) => selectedIds.has(e.id)));
      return;
    }
    exportRows(filteredEntries);
  };

  const applyCycleFilter = (cycleId: string, vehicleId?: string, switchToTransactions = true) => {
    setFilterCycleId(cycleId);
    if (vehicleId) setFilterVehicle(vehicleId);
    if (switchToTransactions) setActiveView('transactions');
    setQuery({
      cycleId,
      vehicleId: vehicleId || undefined,
      view: switchToTransactions ? 'transactions' : activeView,
    });
    toast.info('Filtered to Full Tank cycle', {
      description: cycleId.length > 8 ? `${cycleId.slice(0, 8)}…` : cycleId,
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const e of pagedEntries) {
        if (checked) next.add(e.id);
        else next.delete(e.id);
      }
      return next;
    });
  };

  const viewingStationDisplay = viewingEntry
    ? resolveFuelEntryStationDisplay(viewingEntry, verifiedStations)
    : null;

  const partialText =
    dataTruncated && transactionsTruncated
      ? 'Too many fuel logs and expense transactions to load at once. Narrow the date range or filters for complete totals.'
      : transactionsTruncated
        ? 'Too many expense transactions to load at once. Narrow the date range or filters for complete totals.'
        : 'Too many fuel logs to load at once. Narrow the date range or filters for complete totals.';

  const tiles =
                  activeView === 'transactions'
                    ? transactionKpisToTiles(transactionKpis, {
                        integrityActive: filterIntegrity === 'imbalanced',
                        sourceHint: `${transactionKpis.sourcePortal} from phones · ${transactionKpis.sourceAdmin} typed in Fleet · ${transactionKpis.sourceAnchors} gas card`,
                      })
                    : cycleKpisToTiles(cycleKpis, {
                        distanceKm: trustedPeriodTotals.distanceKm,
                        exceptionsActive: focusExceptions,
                      });
  const onTileClick = (tileId: string) => {
                  if (tileId === 'imbalanced') {
                    const next = filterIntegrity === 'imbalanced' ? 'all' : 'imbalanced';
                    setFilterIntegrity(next);
                    setQuery({ integrity: next === 'all' ? undefined : next });
                    return;
                  }
                  if (tileId === 'exceptions') {
                    setFocusExceptions(true);
                    requestAnimationFrame(() => {
                      exceptionQueueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    });
                  }
  };
  const totalsLoading =
    (activeView === 'transactions' && summaryLoading && !hasExtraTxnFilters && !serverSummary) || (activeView === 'cycles' && isLoading);
  const tile = (id: string) => tiles.find((t) => t.id === id);
  const shown = (id: string) => (totalsLoading ? '…' : [tile(id)?.value, tile(id)?.unit].filter(Boolean).join(' ') || '—');
  const finished = trustedCycles.filter((c) => c.status !== 'Active');
  const phoneTotals =
    activeView === 'transactions' ? (
      <PhoneStats
        items={[
          { label: 'Spend', value: <>{shown('spend')}</> },
          { label: 'Needs fixing', value: shown('imbalanced'), tone: transactionKpis.imbalancedCount > 0 ? 'warn' : undefined, active: filterIntegrity === 'imbalanced', onClick: () => onTileClick('imbalanced') },
          { label: 'All numbers', value: totalsLoading ? '…' : `${shown('fills')} fills`, tone: 'brand', onClick: () => setNumbersOpen(true) },
        ]}
      />
    ) : (
      <PhoneStats
        items={[
          { label: 'Km per litre', value: totalsLoading || !(cycleKpis.totalFuel > 0) ? '—' : (trustedPeriodTotals.distanceKm / cycleKpis.totalFuel).toFixed(1) },
          { label: 'Needs a look', value: shown('exceptions'), tone: cycleKpis.exceptions > 0 ? 'warn' : undefined, active: focusExceptions, onClick: () => setFocusExceptions(!focusExceptions) },
          { label: 'All numbers', value: totalsLoading ? '…' : `${shown('cycles')} tanks`, tone: 'brand', onClick: () => setNumbersOpen(true) },
        ]}
      />
    );

  const numbers = phone && activeView !== 'awaiting' ? (
    <MoneyPopup open={numbersOpen} onOpenChange={setNumbersOpen} title="All numbers">
      <div className="space-y-3">
        {activeView === 'transactions' ? (
          <NumberRows
            rows={[
              { label: 'Fills', value: shown('fills') },
              { label: 'From phones', value: String(transactionKpis.sourcePortal) },
              { label: 'Typed in Fleet', value: String(transactionKpis.sourceAdmin) },
              { label: 'Gas card', value: String(transactionKpis.sourceAnchors) },
              ...(tile('spend')?.split
                ? [
                    { label: 'Paid in cash', value: tile('spend')!.split!.cash },
                    { label: 'Paid by gas card', value: tile('spend')!.split!.gasCard },
                    ...(tile('spend')!.split!.companyPaid ? [{ label: 'Company paid', value: tile('spend')!.split!.companyPaid! }] : []),
                  ]
                : []),
            ]}
          />
        ) : (
          <>
            <NumberRows
              rows={[
                { label: 'Distance', value: shown('distance') },
                { label: 'Fuel used', value: shown('fuel') },
                { label: 'Done', value: String(cycleKpis.completed) },
                { label: 'Still filling', value: String(cycleKpis.active) },
              ]}
            />
            {finished.length ? (
              <SCard className="p-4">
                <h3 className="mb-2 text-[15px] font-bold text-slate-900">Km per litre for each full tank</h3>
                <FuelEfficiencyTrend cycles={finished} width={300} height={140} className="w-full" />
              </SCard>
            ) : null}
          </>
        )}
      </div>
    </MoneyPopup>
  ) : null;

  return (
    <div className="space-y-4 max-md:space-y-0">
      {numbers}
      {loadError && (
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
          <AlertCircle className="h-4 w-4 text-rose-500 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="text-xs font-bold text-rose-700">Couldn’t load fuel logs</p>
            <p className="text-[11px] text-rose-600 mt-0.5">{loadError}</p>
          </div>
          {onRefresh && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 text-xs border-rose-200 text-rose-700 hover:bg-rose-100"
              onClick={() => void onRefresh()}
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </Button>
          )}
        </div>
      )}

      {(dataTruncated || transactionsTruncated) && (
        <PhoneAlert id="fuel-partial" title="Showing a partial dataset" body={partialText} tone="warning">
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <AlertTriangle className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="text-xs font-bold text-amber-700">Showing a partial dataset</p>
            <p className="text-[11px] text-amber-600 mt-0.5">{partialText}</p>
          </div>
        </div>
        </PhoneAlert>
      )}

      <FuelLogToolbar
        activeView={activeView}
        awaitingCount={awaitingCount}
        onViewChange={(view) => {
          setActiveView(view);
          setQuery({ view });
          if (view !== 'cycles') setFocusExceptions(false);
        }}
        searchTerm={searchTerm}
        onSearchChange={(v) => {
          setSearchTerm(v);
          setQuery({ search: v || undefined });
        }}
        canExport={can('fuel.export')}
        selectedCount={selectedIds.size}
        onExport={handleExport}
        activeFilterCount={activeFilterCount}
        filterVehicle={filterVehicle}
        filterDriver={filterDriver}
        filterType={filterType}
        filterAnchor={filterAnchor}
        filterStatus={filterStatus}
        filterIntegrity={filterIntegrity}
        filterSource={filterSource}
        filterCycleId={filterCycleId}
        uniqueVehicles={uniqueVehicles}
        uniqueDrivers={uniqueDrivers}
        onFilterVehicle={(v) => {
          setFilterVehicle(v);
          setQuery({ vehicleId: v === 'all' ? undefined : v });
        }}
        onFilterDriver={(v) => {
          setFilterDriver(v);
          setQuery({ driverId: v === 'all' ? undefined : v });
        }}
        onFilterType={(v) => {
          setFilterType(v);
          setQuery({ type: v === 'all' ? undefined : v });
        }}
        onFilterAnchor={(v) => {
          setFilterAnchor(v);
          setQuery({ anchor: v === 'all' ? undefined : v });
        }}
        onFilterStatus={(v) => {
          setFilterStatus(v);
          setQuery({ status: v === 'all' ? undefined : v });
        }}
        onFilterIntegrity={(v) => {
          setFilterIntegrity(v);
          setQuery({ integrity: v === 'all' ? undefined : v });
        }}
        onFilterSource={(v) => {
          setFilterSource(v);
          setQuery({ source: v === 'all' ? undefined : v });
        }}
        onClearCycleFilter={() => {
          setFilterCycleId(null);
          setQuery({ cycleId: undefined });
        }}
        unattributedCount={unattributedCount}
        unattributedOnly={unattributedOnly}
        onUnattributedOnlyChange={onUnattributedOnlyChange}
        unlinkedCardChargesCount={unlinkedCardChargesCount}
        unlinkedCardChargesOnly={unlinkedCardChargesOnly}
        onUnlinkedCardChargesOnlyChange={onUnlinkedCardChargesOnlyChange}
        onClearFilters={clearFilters}
        periodStart={periodStart}
        periodEnd={periodEnd}
        onDateRangeChange={onDateRangeChange}
        onAddFuel={onAddFuel}
        afterTabs={phone ? phoneTotals :
          <div>
            {unlinkedCardChargesOnly ? (
              <div className="mb-4 flex items-start gap-3 rounded-2xl bg-[#fffbeb] p-4 dark:bg-[#451a03]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#b45309]">
                  <span className="material-symbols-outlined text-[18px] leading-none">warning</span>
                </span>
                <div>
                  <p className="text-[15px] font-semibold text-[#92400e] dark:text-[#fbbf24]">Card charges with no fill</p>
                  <p className="text-[13px] text-[#b45309] dark:text-[#fbbf24]">
                    Showing gas card charges from the statement that no driver logged. Accept, link or dismiss each one.
                  </p>
                </div>
              </div>
            ) : null}
            {(activeView === 'transactions' && summaryLoading && !hasExtraTxnFilters && !serverSummary) ||
            (activeView === 'cycles' && isLoading) ? (
              <div
                className={
                  activeView === 'transactions'
                    ? 'grid grid-cols-3 gap-2'
                    : 'grid grid-cols-2 gap-2 sm:grid-cols-4'
                }
              >
                {Array.from({ length: activeView === 'transactions' ? 3 : 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-lg" />
                ))}
              </div>
            ) : (
              <PhoneTotals><FuelLogKpiRow
                tiles={tiles}
                onTileClick={onTileClick}
              /></PhoneTotals>
            )}
            {activeView === 'transactions' && !hasExtraTxnFilters && showLocalTotalsHint ? (
              <div className="mt-1 text-[10px] text-slate-400">Local totals</div>
            ) : null}
          </div>
        }
      />

      {phone && activeView !== 'awaiting' && showLineColumn && unallocatedSpend > 0 ? (
        <PhoneAlert
          id="fuel-no-line"
          tone="warning"
          title={`${formatFuelMoney(unallocatedSpend)} of fuel has no service line`}
          body="Set a line in Review Queue."
        />
      ) : null}
      {!phone && activeView !== 'awaiting' && showLineColumn && unallocatedSpend > 0 ? (
        allocationEnabled && allocationProjection ? (
          <p className="text-xs text-indigo-900 bg-indigo-50 border border-indigo-100 rounded-md px-3 py-2">
            Trip-mix projection (reporting only): Rideshare $
            {allocationProjection.rideshareTotal.toLocaleString(undefined, {
              maximumFractionDigits: 2,
            })}{' '}
            · Delivery $
            {allocationProjection.deliveryTotal.toLocaleString(undefined, {
              maximumFractionDigits: 2,
            })}{' '}
            (includes $
            {unallocatedSpend.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
            unattributed). Settlements stay one per driver-week.
          </p>
        ) : (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-md px-3 py-2">
            Unallocated: ${unallocatedSpend.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
            (unattributed fills — set a line in Review Queue)
          </p>
        )
      ) : null}

      <div className={activeView === 'awaiting' ? '' : 'overflow-x-auto rounded-[24px] border border-[#e9ecf5] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 max-md:overflow-visible max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:shadow-none'}>
        {activeView === 'awaiting' ? (
          <FuelAwaitingStatementPanel
            onResolveSplitCash={onResolveSplitCashTx}
            getDriverName={getDriverName}
            getVehicleName={getVehicleName}
          />
        ) : activeView === 'transactions' ? (
          <FuelTransactionsTable
            emptyText={phone && unlinkedCardChargesOnly ? 'None this week. Try an earlier week.' : undefined}
            pagedDisplayRows={pagedDisplayRows}
            pagedEntries={pagedEntries}
            filteredCount={displayRows.length}
            vehicles={vehicles}
            verifiedStations={verifiedStations}
            page={page}
            pageCount={pageCount}
            pageSize={PAGE_SIZE}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onToggleSelectPage={toggleSelectPage}
            sortField={sortField}
            sortDir={sortDir}
            onToggleSort={toggleSort}
            prevOdometerMap={prevOdometerMap}
            focusEntryId={focusEntryId}
            getVehicleName={getVehicleName}
            getDriverName={getDriverName}
            canEdit={can('fuel.edit_entry')}
            canDelete={can('fuel.delete_entry')}
            onView={(entry, siblings) => {
              setViewingEntry(entry);
              setViewingSplitSiblings(siblings);
            }}
            onEdit={onEdit}
            onResolveSplitCash={onResolveSplitCash}
            onDelete={onDelete}
            onPageChange={setPage}
            showLineColumn={showLineColumn}
            pumpChecks={pagePumpChecks}
            onUnlinkedChargeAction={(entry, action) =>
              setUnlinkedAction({ entry, action })
            }
            isLoading={isLoading}
          />
        ) : isLoading ? (
          // Full Tanks while fills load: placeholders where the list goes, not an empty list.
          <div className="space-y-3 p-4" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ) : (
          <FuelCyclesPanel
            trustedCycles={trustedCycles}
            exceptionCycles={exceptionCycles}
            vehicles={vehicles}
            periodBounds={periodBounds}
            isPeriodOpen={isPeriodOpen}
            getVehicleName={getVehicleName}
            canEdit={can('fuel.edit_entry')}
            onEdit={onEdit}
            onViewFills={(cycleId, vehicleId) => applyCycleFilter(cycleId, vehicleId, true)}
            onAssignException={handleAssignException}
            exceptionAssignments={exceptionAssignments}
            exceptionQueueRef={exceptionQueueRef}
            showExceptions={focusExceptions}
          />
        )}
      </div>

      <FuelEntryDetailSheet
        open={!!viewingEntry}
        onOpenChange={(open) => {
          if (!open) {
            setViewingEntry(null);
            setViewingSplitSiblings(undefined);
          }
        }}
        entry={viewingEntry}
        splitSiblings={viewingSplitSiblings}
        vehicleLabel={viewingEntry ? getVehicleName(viewingEntry.vehicleId) : undefined}
        driverLabel={viewingEntry ? getDriverName(viewingEntry.driverId) : undefined}
        stationLabel={viewingStationDisplay?.title}
        stationAddressLabel={viewingStationDisplay?.subtitle}
        paymentLabel={viewingEntry ? resolvePaymentLabel(viewingEntry) : undefined}
        prevOdometer={
          viewingEntry ? prevOdometerMap.get(viewingEntry.id)?.prevOdo ?? null : null
        }
        tankCapacity={(() => {
          if (!viewingEntry) return 40;
          const vehicle = vehicles.find((v) => v.id === viewingEntry.vehicleId);
          const fromSpecs = Number(
            (vehicle as { specifications?: { tankCapacity?: number } } | undefined)
              ?.specifications?.tankCapacity,
          );
          const fromSettings = Number(
            (vehicle as { fuelSettings?: { tankCapacity?: number } } | undefined)?.fuelSettings
              ?.tankCapacity,
          );
          return fromSpecs || fromSettings || 40;
        })()}
        trackerSlot={
          viewingEntry && viewingEntry.vehicleId && trackedVehicleIds.has(viewingEntry.vehicleId) ? (
            <FuelEntryPumpCheck
              key={viewingEntry.id}
              entryId={viewingEntry.id}
              plate={vehicles.find((v) => v.id === viewingEntry.vehicleId)?.licensePlate || viewingEntry.vehicleId}
              carTitle={getVehicleName(viewingEntry.vehicleId)}
              stationName={viewingStationDisplay?.title || viewingEntry.vendor || 'the station'}
              whenLabel={fillWhenLabel(viewingEntry.date, viewingEntry.time)}
              amountLabel={moneyLabel(viewingEntry.amount)}
            />
          ) : null
        }
        canEdit={can('fuel.edit_entry')}
        onEdit={(entry) => {
          setViewingEntry(null);
          setViewingSplitSiblings(undefined);
          onEdit(entry, viewingSplitSiblings);
        }}
        onResolveSplitCash={
          onResolveSplitCash
            ? (entry) => {
                setViewingEntry(null);
                const siblings = viewingSplitSiblings;
                setViewingSplitSiblings(undefined);
                onResolveSplitCash(entry, siblings);
              }
            : undefined
        }
      />

      <UnlinkedCardChargeActionDialog
        open={!!unlinkedAction}
        onOpenChange={(open) => {
          if (!open) setUnlinkedAction(null);
        }}
        action={unlinkedAction?.action ?? null}
        statement={unlinkedAction?.entry ?? null}
        drivers={uniqueDrivers}
        verifiedStations={verifiedStations}
        logEntries={entries}
        linkCandidates={entries.filter((e) => {
          if (isJaaStatementLedgerRow(e)) return false;
          const m = (e.metadata || {}) as Record<string, unknown>;
          const isGas =
            e.paymentSource === 'Gas_Card' ||
            String(m.paymentSource || '').toLowerCase() === 'company_card' ||
            String(m.paymentSource || '').toLowerCase() === 'gas_card';
          if (!isGas) return false;
          // Include awaiting logs and stale-linked logs (matched id missing from entries).
          const linkedId = m.jaaMatchedStatementId ? String(m.jaaMatchedStatementId) : '';
          if (!linkedId) return true;
          return !entries.some((s) => s.id === linkedId && isJaaStatementLedgerRow(s));
        })}
        onDone={async () => {
          setUnlinkedAction(null);
          await onRefresh?.();
        }}
      />
    </div>
  );
}

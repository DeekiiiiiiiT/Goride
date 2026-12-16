import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CourierComplianceBlocker } from '@roam/types/courier';
import { Banknote, Car, MoreHorizontal, Search, SlidersHorizontal, UserPlus, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../services/api';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { applyDriverAssignmentChange } from '../../utils/vehicleDriverAssignmentHistory';
import { personMatchesServiceLine } from '../../utils/vehicleServiceLines';
import { isVehicleParked } from '../../utils/vehicleCatalogGate';
import { showCatalogGateToastIfApplicable } from '../../utils/catalogGateErrors';
import { Input } from '../ui/input';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { cn } from '../ui/utils';
import { AddDriverModal } from '../drivers/AddDriverModal';
import { AddVehicleFlow } from '../vehicles/add-vehicle/AddVehicleFlow';
import { WorkforceInvitePanel } from '../workforce/WorkforceInvitePanel';
import { CourierDetailSheet } from '../couriers/CourierDetailSheet';
import type { CourierProfile } from '../couriers/CouriersPage';
import {
  DashboardDriverTable,
  primaryBtn,
  secondaryBtn,
  type DashboardDriverRow,
} from './DashboardDriverTable';
import { DashboardTodayCards, type DashboardTodayNumbers } from './DashboardTodayCards';
import { orderDrivers, type DriverOrderFacts } from './driverOrder';
import { vehiclePictureSrc } from '@roam/roam-shared';

/** The car's made picture (same one the Vehicles page shows), else the old upload. */
function carPictureUrl(v: { image?: string | null; picture?: { status?: string; url?: string | null } | null } | null | undefined): string | undefined {
  if (!v) return undefined;
  if (v.picture?.status === 'ready' && v.picture.url) return vehiclePictureSrc(v.picture.url, 'card')?.src ?? undefined;
  return v.image || undefined;
}
import {
  DashboardCourierTable,
  type DashboardCourierRow,
} from './DashboardCourierTable';
import {
  DashboardAssignVehicleDialog,
  type AssignableVehicleOption,
} from './DashboardAssignVehicleDialog';
import { DashboardFilterBar } from './DashboardFilterBar';
import { DashboardMobileFiltersDrawer } from './DashboardMobileFiltersDrawer';
import {
  LogCashQuickActionHost,
  LogCashTrigger,
  type LogCashOpenRequest,
} from './LogCashQuickAction';
import { usePermissions } from '../../hooks/usePermissions';
import {
  ASSIGNMENT_OPTIONS,
  DOCUMENT_OPTIONS,
  SEARCH_FIELD_OPTIONS,
  STATUS_OPTIONS,
  courierRowMatchesSearch,
  deriveCourierDocumentStatus,
  deriveDocumentStatus,
  deriveStatusBucket,
  isAssignedRow,
  rowMatchesSearch,
  type AssignmentFilter,
  type CourierSearchFieldOption,
  type DocumentFilterOption,
  type SearchFieldOption,
  type StatusFilterOption,
} from './dashboardFilters';

type Props = {
  onSelectDriver?: (driverId: string) => void;
  onNavigate?: (page: string, opts?: { weekKey: string }) => void;
};

type DashboardLine = 'rideshare' | 'delivery';

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function localYmd(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function todayCaption(d = new Date()): string {
  return `Fleet today — ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;
}

function vehicleLabel(v: {
  year?: string | number;
  make?: string;
  model?: string;
}): string {
  return [v.year, v.make, v.model].filter(Boolean).join(' ').trim();
}

function readLineFromUrl(available: DashboardLine[]): DashboardLine {
  try {
    const raw = new URLSearchParams(window.location.search).get('line');
    if (raw === 'delivery' && available.includes('delivery')) return 'delivery';
    if (raw === 'rideshare' && available.includes('rideshare')) return 'rideshare';
  } catch {
    /* ignore */
  }
  return available[0] ?? 'rideshare';
}

function writeLineToUrl(line: DashboardLine) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('line', line);
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* ignore */
  }
}

type RosterUrlState = {
  assignment: AssignmentFilter;
  statuses: StatusFilterOption[];
  documents: DocumentFilterOption[];
  searchField: SearchFieldOption;
  q: string;
  page: number;
  pageSize: (typeof PAGE_SIZE_OPTIONS)[number];
};

/** Roster view lives in the web address so refresh and Back keep it. */
function readRosterFromUrl(): RosterUrlState {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(window.location.search);
  } catch {
    p = new URLSearchParams();
  }
  const assignment = (ASSIGNMENT_OPTIONS as readonly string[]).includes(p.get('assignment') ?? '')
    ? (p.get('assignment') as AssignmentFilter)
    : null;
  const st = p.getAll('status').filter((v): v is StatusFilterOption =>
    (STATUS_OPTIONS as readonly string[]).includes(v),
  );
  const docs = p.getAll('documents').filter((v): v is DocumentFilterOption =>
    (DOCUMENT_OPTIONS as readonly string[]).includes(v),
  );
  const by = p.get('searchBy') ?? '';
  const searchField = (SEARCH_FIELD_OPTIONS as readonly string[]).includes(by)
    ? (by as SearchFieldOption)
    : 'Number plate';
  const size = Number(p.get('pageSize'));
  const page = Math.max(1, Math.floor(Number(p.get('page')) || 1));
  return {
    assignment,
    statuses: p.get('status') === 'none' ? [] : st.length ? st : [...STATUS_OPTIONS],
    documents: p.get('documents') === 'none' ? [] : docs.length ? docs : [...DOCUMENT_OPTIONS],
    searchField,
    q: p.get('q') ?? '',
    page,
    pageSize: (PAGE_SIZE_OPTIONS as readonly number[]).includes(size)
      ? (size as (typeof PAGE_SIZE_OPTIONS)[number])
      : 10,
  };
}

function writeRosterToUrl(state: RosterUrlState) {
  try {
    const url = new URL(window.location.href);
    for (const k of ['assignment', 'status', 'documents', 'searchBy', 'q', 'page', 'pageSize']) {
      url.searchParams.delete(k);
    }
    if (state.assignment) url.searchParams.set('assignment', state.assignment);
    if (state.statuses.length !== STATUS_OPTIONS.length) {
      if (state.statuses.length === 0) url.searchParams.set('status', 'none');
      for (const v of state.statuses) url.searchParams.append('status', v);
    }
    if (state.documents.length !== DOCUMENT_OPTIONS.length) {
      if (state.documents.length === 0) url.searchParams.set('documents', 'none');
      for (const v of state.documents) url.searchParams.append('documents', v);
    }
    if (state.searchField !== 'Number plate') url.searchParams.set('searchBy', state.searchField);
    if (state.q.trim()) url.searchParams.set('q', state.q);
    if (state.page > 1) url.searchParams.set('page', String(state.page));
    if (state.pageSize !== 10) url.searchParams.set('pageSize', String(state.pageSize));
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', next);
    }
  } catch {
    /* ignore */
  }
}

function isRushCapable(d: { serviceLines?: string[]; service_lines?: string[] }): boolean {
  return personMatchesServiceLine(d, 'rush_delivery');
}

function normalizeCourierRow(
  row: Record<string, unknown>,
  assignedVehicle?: {
    id?: string;
    year?: string | number;
    make?: string;
    model?: string;
    licensePlate?: string;
    image?: string;
  } | null,
): DashboardCourierRow | null {
  const id = String(row.id ?? '');
  if (!id) return null;
  const status = (typeof row.status === 'string' && row.status) || 'Active';
  const blockers = Array.isArray(row.complianceBlockers)
    ? (row.complianceBlockers as CourierComplianceBlocker[])
    : undefined;
  const vehicleMissing = blockers?.includes('vehicle_missing');
  const fromVehicle = assignedVehicle ? vehicleLabel(assignedVehicle) : '';
  return {
    id,
    name:
      (typeof row.name === 'string' && row.name.trim()) ||
      (typeof row.driverName === 'string' && row.driverName.trim()) ||
      'Unknown Courier',
    avatarUrl: typeof row.avatarUrl === 'string' ? row.avatarUrl : undefined,
    phone: typeof row.phone === 'string' ? row.phone : '—',
    email: typeof row.email === 'string' ? row.email : '',
    status,
    statusBucket: deriveStatusBucket(status),
    documentStatus: deriveCourierDocumentStatus(blockers),
    totalDeliveries: typeof row.totalTrips === 'number' ? row.totalTrips : undefined,
    complianceBlockers: blockers,
    vehicleId: assignedVehicle?.id,
    vehicleLabel: vehicleMissing ? 'Unassigned' : fromVehicle || 'Unassigned',
    licensePlate: assignedVehicle?.licensePlate || '',
    vehicleImage: carPictureUrl(assignedVehicle),
  };
}

export function Dashboard({ onSelectDriver, onNavigate }: Props) {
  const queryClient = useQueryClient();
  const { rideshareVisible, rushVisible } = useServiceLineScope();
  const { can } = usePermissions();
  const canLogCash = can('settlements.collect');
  const [logCashPickerOpen, setLogCashPickerOpen] = useState(false);
  const [logCashOpenRequest, setLogCashOpenRequest] = useState<LogCashOpenRequest | null>(null);
  const [logCashGateByDriver, setLogCashGateByDriver] = useState<
    Record<string, { collectable: boolean; reason?: string; owed?: number }>
  >({});

  const requestLogCashForDriver = (driverId: string, driverName: string) => {
    setLogCashOpenRequest({ driverId, driverName, nonce: Date.now() });
  };

  const availableLines = useMemo((): DashboardLine[] => {
    const lines: DashboardLine[] = [];
    if (rideshareVisible) lines.push('rideshare');
    if (rushVisible) lines.push('delivery');
    return lines.length ? lines : ['rideshare'];
  }, [rideshareVisible, rushVisible]);

  const showTabs = availableLines.length > 1;
  const [activeLine, setActiveLine] = useState<DashboardLine>(() =>
    readLineFromUrl(availableLines),
  );

  useEffect(() => {
    if (!availableLines.includes(activeLine)) {
      const next = availableLines[0] ?? 'rideshare';
      setActiveLine(next);
      if (showTabs) writeLineToUrl(next);
    }
  }, [availableLines, activeLine, showTabs]);

  const handleLineChange = (value: string) => {
    const next = value === 'delivery' ? 'delivery' : 'rideshare';
    if (!availableLines.includes(next)) return;
    setActiveLine(next);
    writeLineToUrl(next);
    setPage(1);
  };

  const [assignDriverId, setAssignDriverId] = useState<string | null>(null);
  const [busyDriverId, setBusyDriverId] = useState<string | null>(null);
  const [isAddVehicleOpen, setIsAddVehicleOpen] = useState(false);
  const [isAddDriverOpen, setIsAddDriverOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [selectedCourier, setSelectedCourier] = useState<CourierProfile | null>(null);
  const [initialRoster] = useState(readRosterFromUrl);
  const [page, setPage] = useState(initialRoster.page);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(initialRoster.pageSize);

  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>(initialRoster.assignment);
  const [statusFilters, setStatusFilters] = useState<StatusFilterOption[]>(initialRoster.statuses);
  const [documentFilters, setDocumentFilters] = useState<DocumentFilterOption[]>(initialRoster.documents);
  const [searchField, setSearchField] = useState<SearchFieldOption>(initialRoster.searchField);
  const [searchQuery, setSearchQuery] = useState(initialRoster.q);

  const [courierAssignmentFilter, setCourierAssignmentFilter] = useState<AssignmentFilter>(null);
  const [courierStatusFilters, setCourierStatusFilters] = useState<StatusFilterOption[]>([
    ...STATUS_OPTIONS,
  ]);
  const [courierDocumentFilters, setCourierDocumentFilters] = useState<DocumentFilterOption[]>([
    ...DOCUMENT_OPTIONS,
  ]);
  const [courierSearchField, setCourierSearchField] =
    useState<CourierSearchFieldOption>('Name');
  const [courierSearchQuery, setCourierSearchQuery] = useState('');

  const showRideshare = activeLine === 'rideshare' && rideshareVisible;
  const showDelivery = activeLine === 'delivery' && rushVisible;

  const {
    data: rosterPayload,
    isLoading: rosterLoading,
    isError: rosterFailed,
    refetch: refetchRoster,
  } = useQuery({
    queryKey: ['driversRoster'],
    queryFn: () => api.getDriversRoster(),
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: rideshareVisible,
  });

  const { data: driversList = [], isLoading: driversLoading } = useQuery({
    queryKey: ['drivers', 'service-line-filter'],
    queryFn: async () => {
      const drivers = await api.getDrivers();
      return Array.isArray(drivers) ? drivers : [];
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: rideshareVisible || rushVisible,
  });

  const today = localYmd();
  const {
    data: todaySummary,
    isLoading: todayLoading,
    isError: todayFailed,
    refetch: refetchToday,
  } = useQuery({
    queryKey: ['dashboardToday', today],
    queryFn: async () => {
      const res = await api.getLedgerDriversSummary(today);
      // The API swallows errors and answers success:false — show it as a failure, never zeros.
      if (!res?.success) throw new Error('Could not load today');
      return res;
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const yesterday = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return localYmd(d);
  })();
  const { data: yesterdaySummary } = useQuery({
    queryKey: ['dashboardToday', yesterday],
    queryFn: async () => {
      const res = await api.getLedgerDriversSummary(yesterday);
      if (!res?.success) throw new Error('Could not load yesterday');
      return res;
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const { data: vehicles = [], isLoading: vehiclesLoading } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api.getVehicles(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: rideshareVisible || rushVisible,
  });

  const vehicleList = useMemo(
    () => (Array.isArray(vehicles) ? vehicles : []),
    [vehicles],
  );

  const yesterdayNumbers = useMemo(() => {
    if (!yesterdaySummary) return null;
    let activeDrivers = 0;
    let earnings = 0;
    for (const d of Object.values(yesterdaySummary.data ?? {})) {
      if ((Number(d?.todayTripCount) || 0) > 0) activeDrivers += 1;
      earnings += Number(d?.todayEarnings) || 0;
    }
    return { activeDrivers, earnings };
  }, [yesterdaySummary]);

  const todayNumbers: DashboardTodayNumbers = useMemo(() => {
    let activeDrivers = 0;
    let tripsToday = 0;
    let earningsToday = 0;
    for (const d of Object.values(todaySummary?.data ?? {})) {
      const trips = Number(d?.todayTripCount) || 0;
      if (trips > 0) activeDrivers += 1;
      tripsToday += trips;
      earningsToday += Number(d?.todayEarnings) || 0;
    }
    const vehiclesAssigned = vehicleList.filter(
      (v: { currentDriverId?: string }) => typeof v?.currentDriverId === 'string' && v.currentDriverId,
    ).length;
    return {
      activeDrivers,
      tripsToday,
      earningsToday: Math.round(earningsToday * 100) / 100,
      vehiclesAssigned,
      vehiclesTotal: vehicleList.length,
    };
  }, [todaySummary, vehicleList]);

  const byDriverId = useMemo(() => {
    const map = new Map<string, any>();
    for (const v of vehicleList) {
      const driverId = v?.currentDriverId;
      if (driverId && typeof driverId === 'string' && !map.has(driverId)) {
        map.set(driverId, v);
      }
    }
    return map;
  }, [vehicleList]);

  const profileById = useMemo(() => {
    const map = new Map<string, { serviceLines?: string[]; service_lines?: string[] }>();
    for (const d of driversList as Array<{ id?: string; serviceLines?: string[]; service_lines?: string[] }>) {
      if (d?.id) map.set(String(d.id), d);
    }
    return map;
  }, [driversList]);

  const rows: DashboardDriverRow[] = useMemo(() => {
    const roster = rosterPayload?.data ?? [];
    const dual = rideshareVisible && rushVisible;

    return roster
      .filter((driver) => {
        // Courier-only belongs on Delivery — use roster serviceLines (profile enrich is fallback).
        if (!dual) return true;
        const profile = profileById.get(driver.id);
        return personMatchesServiceLine(
          {
            serviceLines:
              (driver as { serviceLines?: string[] }).serviceLines ?? profile?.serviceLines,
            service_lines: profile?.service_lines,
          },
          'rideshare',
        );
      })
      .map((driver) => {
        const assigned = byDriverId.get(driver.id);
        const fromVehicle = assigned ? vehicleLabel(assigned) : '';
        const fromRoster =
          typeof driver.vehicle === 'string' &&
          driver.vehicle.trim() &&
          driver.vehicle.toLowerCase() !== 'unassigned'
            ? driver.vehicle.trim()
            : '';
        const status = driver.status || 'Active';

        return {
          id: driver.id,
          name: driver.name || 'Unknown Driver',
          avatarUrl: driver.avatarUrl,
          phone: driver.phone || '—',
          email: driver.email || '',
          status,
          statusBucket: deriveStatusBucket(status),
          documentStatus: deriveDocumentStatus(driver),
          vehicleId: assigned?.id,
          vehicleLabel: fromVehicle || fromRoster || 'Unassigned',
          licensePlate: assigned?.licensePlate || '',
          vehicleImage: carPictureUrl(assigned),
          vin: assigned?.vin || '',
        };
      });
  }, [rosterPayload, byDriverId, rideshareVisible, rushVisible, profileById]);

  const courierRows: DashboardCourierRow[] = useMemo(() => {
    return (driversList as Array<Record<string, unknown>>)
      .filter((d) => isRushCapable(d as { serviceLines?: string[]; service_lines?: string[] }))
      .map((d) => {
        const id = String(d.id ?? '');
        return normalizeCourierRow(d, id ? byDriverId.get(id) : null);
      })
      .filter((c): c is DashboardCourierRow => Boolean(c));
  }, [driversList, byDriverId]);

  // Who goes on top: needs you now, then driving today, then with a car, then without, then inactive.
  const driverOrderFacts: DriverOrderFacts = useMemo(() => {
    const tripsToday: Record<string, number> = {};
    for (const [id, d] of Object.entries(todaySummary?.data ?? {})) {
      tripsToday[id] = Number(d?.todayTripCount) || 0;
    }
    const cashOwed: Record<string, number> = {};
    for (const [id, gate] of Object.entries(logCashGateByDriver)) {
      if (gate.owed && gate.owed > 0) cashOwed[id] = gate.owed;
    }
    const awaitingHandover = new Set<string>();
    for (const [driverId, vehicle] of byDriverId) {
      const custody = (vehicle as { custodyStatus?: string | null })?.custodyStatus;
      if (custody !== 'in_custody' && custody !== 'handed_over') awaitingHandover.add(driverId);
    }
    return { tripsToday, cashOwed, awaitingHandover };
  }, [todaySummary, logCashGateByDriver, byDriverId]);

  const filteredRows = useMemo(() => {
    const allStatuses = statusFilters.length === STATUS_OPTIONS.length;
    const allDocuments = documentFilters.length === DOCUMENT_OPTIONS.length;

    const matching = rows.filter((row) => {
      if (assignmentFilter === 'Assigned' && !isAssignedRow(row)) return false;
      if (assignmentFilter === 'Unassigned' && isAssignedRow(row)) return false;

      if (!allStatuses) {
        if (!row.statusBucket || !statusFilters.includes(row.statusBucket)) return false;
      }

      if (!allDocuments && !documentFilters.includes(row.documentStatus)) {
        return false;
      }

      if (!rowMatchesSearch(row, searchField, searchQuery)) return false;

      return true;
    });
    return orderDrivers(matching, driverOrderFacts);
  }, [rows, assignmentFilter, statusFilters, documentFilters, searchField, searchQuery, driverOrderFacts]);

  const filteredCouriers = useMemo(() => {
    const allStatuses = courierStatusFilters.length === STATUS_OPTIONS.length;
    const allDocuments = courierDocumentFilters.length === DOCUMENT_OPTIONS.length;

    return courierRows.filter((row) => {
      if (courierAssignmentFilter === 'Assigned' && !isAssignedRow(row)) return false;
      if (courierAssignmentFilter === 'Unassigned' && isAssignedRow(row)) return false;

      if (!allStatuses) {
        if (!row.statusBucket || !courierStatusFilters.includes(row.statusBucket)) return false;
      }

      if (!allDocuments && !courierDocumentFilters.includes(row.documentStatus)) {
        return false;
      }

      if (!courierRowMatchesSearch(row, courierSearchField, courierSearchQuery)) return false;

      return true;
    });
  }, [
    courierRows,
    courierAssignmentFilter,
    courierStatusFilters,
    courierDocumentFilters,
    courierSearchField,
    courierSearchQuery,
  ]);

  const skipFirstPageReset = useRef(true);
  useEffect(() => {
    if (skipFirstPageReset.current) {
      skipFirstPageReset.current = false;
      return;
    }
    setPage(1);
  }, [
    assignmentFilter,
    statusFilters,
    documentFilters,
    searchField,
    searchQuery,
    courierAssignmentFilter,
    courierStatusFilters,
    courierDocumentFilters,
    courierSearchField,
    courierSearchQuery,
    pageSize,
    activeLine,
  ]);

  const rideshareLoadingRaw = vehiclesLoading || rosterLoading;
  const deliveryLoadingRaw = vehiclesLoading || driversLoading;
  const activeListLength = showDelivery ? filteredCouriers.length : filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(activeListLength / pageSize));
  const safePage = Math.min(page, totalPages);

  // Clamp a bad ?page=99 once the list is known, and keep the address in step.
  const listReady = showDelivery ? !deliveryLoadingRaw : !rideshareLoadingRaw;
  useEffect(() => {
    if (listReady && page !== safePage) setPage(safePage);
  }, [listReady, page, safePage]);
  useEffect(() => {
    if (!showRideshare) return;
    writeRosterToUrl({
      assignment: assignmentFilter,
      statuses: statusFilters,
      documents: documentFilters,
      searchField,
      q: searchQuery,
      page: listReady ? safePage : page,
      pageSize,
    });
  }, [showRideshare, assignmentFilter, statusFilters, documentFilters, searchField, searchQuery, page, safePage, pageSize, listReady]);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const paginatedCouriers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredCouriers.slice(start, start + pageSize);
  }, [filteredCouriers, safePage, pageSize]);

  const assignDriver = useMemo(
    () => rows.find((r) => r.id === assignDriverId) ?? null,
    [rows, assignDriverId],
  );

  const assignableVehicles: AssignableVehicleOption[] = useMemo(
    () =>
      vehicleList.map((v: any) => ({
        id: v.id,
        label: vehicleLabel(v) || v.licensePlate || v.id,
        licensePlate: v.licensePlate || '',
        image: v.image,
        currentDriverName: v.currentDriverName,
        parked: isVehicleParked(v),
      })),
    [vehicleList],
  );

  const refreshAssignmentCaches = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vehicles'] }),
      queryClient.invalidateQueries({ queryKey: ['driversRoster'] }),
      queryClient.invalidateQueries({ queryKey: ['drivers'] }),
    ]);
  };

  const clearVehicleDriver = async (vehicle: any) => {
    const updated = {
      ...vehicle,
      currentDriverId: '',
      currentDriverName: '',
      driverAssignmentHistory: applyDriverAssignmentChange(vehicle, null, ''),
    };
    await api.saveVehicle(updated);
  };

  const handleUnassignVehicle = async (driverId: string) => {
    const vehicle = byDriverId.get(driverId);
    if (!vehicle) {
      toast.info('This driver has no vehicle to unassign.');
      return;
    }

    setBusyDriverId(driverId);
    try {
      await clearVehicleDriver(vehicle);
      await refreshAssignmentCaches();
      toast.success('Vehicle unassigned', {
        duration: 6000,
        action: {
          label: 'Undo',
          onClick: () => {
            void (async () => {
              try {
                // Undo = put the car back as it was, unless someone else got it meanwhile.
                const all = (await api.getVehicles()) as any[];
                const latest = all.find((v) => v?.id === vehicle.id);
                if (!latest || latest.currentDriverId) {
                  toast.error('That car has a new driver now, so it was not given back.');
                  return;
                }
                if (all.some((v) => v?.id !== vehicle.id && v?.currentDriverId === driverId)) {
                  toast.error('This driver has another car now, so the old one was not given back.');
                  return;
                }
                // Only the driver fields go back; anything else changed on the car meanwhile stays.
                await api.saveVehicle({
                  ...latest,
                  currentDriverId: vehicle.currentDriverId,
                  currentDriverName: vehicle.currentDriverName,
                  driverAssignmentHistory: vehicle.driverAssignmentHistory,
                });
                await refreshAssignmentCaches();
                toast.success('Car given back');
              } catch {
                toast.error("Couldn't undo — assign the car again from the Car menu.");
              }
            })();
          },
        },
      });
    } catch (error) {
      const handled = showCatalogGateToastIfApplicable(error);
      if (!handled) {
        toast.error("Couldn't unassign this car — Try again.");
      }
    } finally {
      setBusyDriverId(null);
    }
  };

  const handleConfirmAssign = async (vehicleId: string) => {
    if (!assignDriverId) return;
    const driver = rows.find((r) => r.id === assignDriverId);
    if (!driver) return;

    const nextVehicle = vehicleList.find((v: any) => v.id === vehicleId);
    if (!nextVehicle) {
      toast.error('Vehicle not found');
      return;
    }
    if (isVehicleParked(nextVehicle)) {
      toast.warning('Vehicle is parked', {
        description: 'Pending catalog approval — cannot assign yet.',
      });
      return;
    }

    setBusyDriverId(assignDriverId);
    try {
      const previous = byDriverId.get(assignDriverId);
      if (previous && previous.id !== vehicleId) {
        await clearVehicleDriver(previous);
      }

      const updated = {
        ...nextVehicle,
        currentDriverId: assignDriverId,
        currentDriverName: driver.name,
        status: 'Active',
        driverAssignmentHistory: applyDriverAssignmentChange(
          nextVehicle,
          assignDriverId,
          driver.name,
        ),
      };
      await api.saveVehicle(updated);
      await refreshAssignmentCaches();
      toast.success(`Vehicle assigned: ${driver.name} → ${vehicleLabel(nextVehicle) || nextVehicle.licensePlate}`);
      setAssignDriverId(null);
    } catch (error) {
      const handled = showCatalogGateToastIfApplicable(error);
      if (!handled) {
        toast.error("Couldn't assign this car — Try again.");
      }
    } finally {
      setBusyDriverId(null);
    }
  };

  const resetFilters = () => {
    setAssignmentFilter(null);
    setStatusFilters([...STATUS_OPTIONS]);
    setDocumentFilters([...DOCUMENT_OPTIONS]);
    setSearchField('Number plate');
    setSearchQuery('');
  };

  const resetCourierFilters = () => {
    setCourierAssignmentFilter(null);
    setCourierStatusFilters([...STATUS_OPTIONS]);
    setCourierDocumentFilters([...DOCUMENT_OPTIONS]);
    setCourierSearchField('Name');
    setCourierSearchQuery('');
  };

  // First load only: the tables show placeholder rows while their lists load.
  const rideshareLoading = Boolean(showRideshare && (vehiclesLoading || rosterLoading));
  // Delivery list needs getDrivers; rideshare filters from roster.serviceLines.
  const deliveryLoading = Boolean(showDelivery && (vehiclesLoading || driversLoading));

  const headerActions = showDelivery ? (
    <WorkforceInvitePanel
      variant="button"
      serviceLine="rush_delivery"
      inviteButtonLabel="Invite courier"
      dialogTitle="Invite a courier"
      dialogDescription="Invite by the courier’s Roam Tag (in-app Accept/Decline), or generate a shareable code. Roam reviews and approves all couriers before they can go online."
      buttonClassName={primaryBtn}
    />
  ) : (
    <div className="flex flex-wrap items-center gap-3">
      <LogCashTrigger
        variant="desktop"
        visible={canLogCash}
        onClick={() => setLogCashPickerOpen(true)}
      />
      <button type="button" className={primaryBtn} onClick={() => setIsAddDriverOpen(true)}>
        <UserPlus className="h-4 w-4" />
        Add driver
      </button>
      <button type="button" className={secondaryBtn} onClick={() => setIsAddVehicleOpen(true)}>
        <Car className="h-4 w-4" />
        Add vehicle
      </button>
    </div>
  );

  const mobileSearchPlaceholder =
    activeLine === 'delivery' ? 'Search couriers' : `Search ${searchField.toLowerCase()}`;
  const mobileSearchValue = activeLine === 'delivery' ? courierSearchQuery : searchQuery;
  const mobileSearchField = activeLine === 'delivery' ? courierSearchField : searchField;
  const onMobileSearchChange =
    activeLine === 'delivery' ? setCourierSearchQuery : setSearchQuery;
  const mobileFiltersActive =
    activeLine === 'delivery'
      ? courierAssignmentFilter !== null ||
        courierStatusFilters.length !== STATUS_OPTIONS.length ||
        courierDocumentFilters.length !== DOCUMENT_OPTIONS.length
      : assignmentFilter !== null ||
        statusFilters.length !== STATUS_OPTIONS.length ||
        documentFilters.length !== DOCUMENT_OPTIONS.length;

  const rideshareFiltered =
    Boolean(searchQuery.trim()) ||
    assignmentFilter !== null ||
    statusFilters.length !== STATUS_OPTIONS.length ||
    documentFilters.length !== DOCUMENT_OPTIONS.length;

  const rideshareBody = (
    <>
      <div className="hidden md:block">
      <DashboardFilterBar
        assignment={assignmentFilter}
        statuses={statusFilters}
        documents={documentFilters}
        searchField={searchField}
        searchQuery={searchQuery}
        onAssignmentChange={setAssignmentFilter}
        onStatusesChange={setStatusFilters}
        onDocumentsChange={setDocumentFilters}
        onSearchFieldChange={setSearchField}
        onSearchQueryChange={setSearchQuery}
        onReset={resetFilters}
      />
      </div>

      {rideshareFiltered ? (
        <div className="flex flex-wrap items-center gap-2" aria-label="Applied filters">
          {[
            ...(assignmentFilter
              ? [{ key: 'a', label: assignmentFilter, clear: () => setAssignmentFilter(null) }]
              : []),
            ...(statusFilters.length !== STATUS_OPTIONS.length
              ? [{
                  key: 's',
                  label: statusFilters.length ? `Status: ${statusFilters.join(', ')}` : 'Status: none',
                  clear: () => setStatusFilters([...STATUS_OPTIONS]),
                }]
              : []),
            ...(documentFilters.length !== DOCUMENT_OPTIONS.length
              ? [{
                  key: 'd',
                  label: documentFilters.length ? `Documents: ${documentFilters.join(', ')}` : 'Documents: none',
                  clear: () => setDocumentFilters([...DOCUMENT_OPTIONS]),
                }]
              : []),
            ...(searchQuery.trim()
              ? [{ key: 'q', label: `Search: ${searchQuery.trim()}`, clear: () => setSearchQuery('') }]
              : []),
          ].map((chip) => (
            <span
              key={chip.key}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-indigo-50 pl-3 text-[14px] font-semibold text-indigo-800"
            >
              <span className="truncate">{chip.label}</span>
              <button
                type="button"
                onClick={chip.clear}
                aria-label={`Remove filter ${chip.label}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-indigo-700 hover:bg-indigo-100"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-[44px] rounded-full px-3 text-[14px] font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            Clear all filters
          </button>
        </div>
      ) : null}

      <DashboardDriverTable
        rows={paginatedRows}
        onOpenDriver={onSelectDriver}
        onAssignVehicle={(driverId) => setAssignDriverId(driverId)}
        onUnassignVehicle={handleUnassignVehicle}
        assignmentBusyDriverId={busyDriverId}
        onLogCash={canLogCash ? requestLogCashForDriver : undefined}
        logCashGateByDriver={logCashGateByDriver}
        loading={rideshareLoading}
        failed={rosterFailed && rows.length === 0}
        onRetry={() => void refetchRoster()}
        filtered={rideshareFiltered}
        searchQuery={searchQuery}
        onClearSearch={() => setSearchQuery('')}
        onClearFilters={resetFilters}
        onAddDriver={() => setIsAddDriverOpen(true)}
      />
    </>
  );

  const deliveryBody = (
    <>
      <DashboardFilterBar
        variant="delivery"
        assignment={courierAssignmentFilter}
        statuses={courierStatusFilters}
        documents={courierDocumentFilters}
        searchField={courierSearchField}
        searchQuery={courierSearchQuery}
        onAssignmentChange={setCourierAssignmentFilter}
        onStatusesChange={setCourierStatusFilters}
        onDocumentsChange={setCourierDocumentFilters}
        onSearchFieldChange={setCourierSearchField}
        onSearchQueryChange={setCourierSearchQuery}
        onReset={resetCourierFilters}
      />

      <DashboardCourierTable
        rows={paginatedCouriers}
        emptyMessage="No couriers yet. Invite your first courier."
        loading={deliveryLoading}
        onOpenCourier={(row) =>
          setSelectedCourier({
            id: row.id,
            name: row.name,
            status: row.status,
            phone: row.phone,
            email: row.email,
            totalDeliveries: row.totalDeliveries,
            complianceBlockers: row.complianceBlockers,
          })
        }
      />
    </>
  );

  // Add a vehicle opens as a focused page in place of the dashboard (Stitch F1–F11).
  if (isAddVehicleOpen) {
    return (
      <AddVehicleFlow
        onClose={() => setIsAddVehicleOpen(false)}
        existingVehicles={vehicleList}
        onVehicleAdded={() => {
          void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Desktop + tablet: title, subtitle and add actions */}
      <div className="hidden flex-wrap items-start justify-between gap-4 md:flex">
        <div className="min-w-0 max-w-2xl">
          <h2 className="text-4xl font-extrabold tracking-tight text-slate-900">Dashboard</h2>
          <p className="mt-2 text-[16px] text-slate-500">
            Your whole fleet at a glance: who is on the road, what needs a look, and every driver on
            your roster.
          </p>
        </div>
        {headerActions}
      </div>

      {/* Phone: switch, earnings and search stay at the top while the driver list scrolls under them */}
      <div className="space-y-3 max-md:sticky max-md:-top-4 max-md:z-20 max-md:-mx-4 max-md:-mt-4 max-md:bg-[#f6f7fc] max-md:px-4 max-md:pb-3 max-md:pt-4 md:contents md:space-y-6 dark:max-md:bg-slate-900">
      {/* Line switch + today caption */}
      <div className={cn('flex-col gap-3 md:flex md:flex-row md:items-center md:justify-between', showTabs ? 'flex' : 'hidden')}>
        {showTabs ? (
          <div
            role="tablist"
            aria-label="Service line"
            className="grid grid-cols-2 rounded-full bg-white p-1 ring-1 ring-[#e9ecf5] md:inline-grid md:w-[400px]"
          >
            {availableLines.map((line) => {
              const selected = activeLine === line;
              return (
                <button
                  key={line}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleLineChange(line)}
                  className={cn(
                    'min-h-[44px] rounded-full px-6 text-[15px] font-semibold transition',
                    selected
                      ? 'bg-gradient-to-r from-indigo-600 to-sky-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                      : 'text-slate-700 hover:bg-slate-50',
                  )}
                >
                  {line === 'rideshare' ? 'Rideshare' : 'Delivery'}
                </button>
              );
            })}
          </div>
        ) : (
          <span />
        )}
        <p className="text-[14px] text-slate-500 max-md:hidden">{todayCaption()}</p>
      </div>

      <DashboardTodayCards
        numbers={todayNumbers}
        loading={todayLoading}
        failed={todayFailed}
        onRetry={() => void refetchToday()}
        vehiclesLoading={vehiclesLoading}
        yesterday={yesterdayNumbers}
      />

      {/* Phone: search + filters + ⋯ (actions live in a sheet) */}
      <div className="flex items-center gap-2 md:hidden">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={mobileSearchValue}
            onChange={(e) => onMobileSearchChange(e.target.value)}
            placeholder={mobileSearchPlaceholder}
            className="h-[52px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-10 text-[15px] shadow-none"
            aria-label={`Search by ${mobileSearchField}`}
          />
        </div>
        <button
          type="button"
          aria-label="Open filters"
          className={cn(secondaryBtn, 'relative w-[52px] px-0')}
          onClick={() => setMobileFiltersOpen(true)}
        >
          <SlidersHorizontal className="h-5 w-5" />
          {mobileFiltersActive ? (
            <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-indigo-600" />
          ) : null}
        </button>
        <button
          type="button"
          aria-label="More actions"
          className={cn(secondaryBtn, 'w-[52px] px-0')}
          onClick={() => setMoreSheetOpen(true)}
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </div>
      </div>

      {activeLine === 'delivery' ? (
        <DashboardMobileFiltersDrawer
          variant="delivery"
          open={mobileFiltersOpen}
          onOpenChange={setMobileFiltersOpen}
          assignment={courierAssignmentFilter}
          statuses={courierStatusFilters}
          documents={courierDocumentFilters}
          searchField={courierSearchField}
          onAssignmentChange={setCourierAssignmentFilter}
          onStatusesChange={setCourierStatusFilters}
          onDocumentsChange={setCourierDocumentFilters}
          onSearchFieldChange={setCourierSearchField}
          onReset={resetCourierFilters}
        />
      ) : (
        <DashboardMobileFiltersDrawer
          open={mobileFiltersOpen}
          onOpenChange={setMobileFiltersOpen}
          assignment={assignmentFilter}
          statuses={statusFilters}
          documents={documentFilters}
          searchField={searchField}
          onAssignmentChange={setAssignmentFilter}
          onStatusesChange={setStatusFilters}
          onDocumentsChange={setDocumentFilters}
          onSearchFieldChange={setSearchField}
          onReset={resetFilters}
        />
      )}

      <section className="md:rounded-3xl md:bg-white md:p-6 md:shadow-[0_10px_30px_-18px_rgba(30,41,90,0.35)] md:ring-1 md:ring-[#e9ecf5]">
        <div className="mb-4 hidden items-center gap-3 md:flex">
          <h3 className="text-[20px] font-bold text-slate-900 md:text-[22px]">
            {showDelivery ? 'Couriers' : 'Rideshare drivers'}
          </h3>
          {!(showDelivery ? deliveryLoading : rideshareLoading) ? (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[13px] font-semibold text-slate-600">
              {showDelivery
                ? `${courierRows.length} courier${courierRows.length === 1 ? '' : 's'}`
                : `${rows.length} driver${rows.length === 1 ? '' : 's'}`}
            </span>
          ) : null}
        </div>
        <div className="space-y-4">{showDelivery ? deliveryBody : rideshareBody}</div>

        {activeListLength > 0 ? (
          <div className={cn('mt-5 flex-col gap-3 md:flex md:flex-row md:items-center md:justify-between', totalPages > 1 ? 'flex' : 'hidden')}>
            <p className="hidden text-[14px] text-slate-500 md:block md:text-left">
              Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, activeListLength)} of{' '}
              {activeListLength} {showDelivery ? 'couriers' : 'drivers'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <label className="hidden items-center gap-2 text-[14px] text-slate-500 md:flex">
                Rows per page
                <Select
                  value={String(pageSize)}
                  onValueChange={(v) => {
                    const next = Number(v) as (typeof PAGE_SIZE_OPTIONS)[number];
                    if (PAGE_SIZE_OPTIONS.includes(next)) setPageSize(next);
                  }}
                >
                  <SelectTrigger className="h-11 w-[76px] rounded-xl border-[1.5px] border-[#d7dbe8] bg-white font-semibold text-slate-900">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZE_OPTIONS.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <span className="hidden text-[14px] text-slate-500 md:inline">
                Page {safePage} of {totalPages}
              </span>
              <div className="grid w-full grid-cols-2 gap-3 md:flex md:w-auto">
                <button
                  type="button"
                  className={cn(secondaryBtn, 'hidden md:inline-flex')}
                  disabled={safePage <= 1}
                  onClick={() => setPage(1)}
                >
                  First
                </button>
                <button
                  type="button"
                  className={secondaryBtn}
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className={secondaryBtn}
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
              <span className="text-[13px] text-slate-500 md:hidden">
                Page {safePage} of {totalPages}
              </span>
            </div>
          </div>
        ) : null}
      </section>

      {/* Phone ⋯ sheet: page actions + vehicles online */}
      <ResponsiveDialog open={moreSheetOpen} onOpenChange={setMoreSheetOpen}>
        <ResponsiveDialogContent className="sm:max-w-md">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Dashboard</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>What would you like to do?</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="space-y-1 pb-2">
            <p className="px-3 pt-1 text-[13px] font-semibold text-slate-500">Today</p>
            <div className="flex min-h-[52px] items-center gap-3 rounded-[14px] bg-slate-50 px-3">
              <Car className="h-5 w-5 text-sky-600" />
              <span className="flex-1 text-[15px] font-semibold text-slate-900">Vehicles online</span>
              <span className="text-[15px] font-bold text-slate-900 tabular-nums">
                {vehiclesLoading ? '…' : `${todayNumbers.vehiclesAssigned} of ${todayNumbers.vehiclesTotal}`}
              </span>
            </div>
            <p className="px-3 pt-3 text-[13px] font-semibold text-slate-500">Add</p>
            {showDelivery ? (
              <div className="px-1 pt-1">{headerActions}</div>
            ) : (
              <>
                {canLogCash ? (
                  <button
                    type="button"
                    className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-semibold text-emerald-700 hover:bg-slate-50"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      setLogCashPickerOpen(true);
                    }}
                  >
                    <Banknote className="h-5 w-5" />
                    Log cash
                  </button>
                ) : null}
                <button
                  type="button"
                  className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-semibold text-slate-900 hover:bg-slate-50"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setIsAddDriverOpen(true);
                  }}
                >
                  <UserPlus className="h-5 w-5 text-indigo-600" />
                  Add driver
                </button>
                <button
                  type="button"
                  className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-semibold text-slate-900 hover:bg-slate-50"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setIsAddVehicleOpen(true);
                  }}
                >
                  <Car className="h-5 w-5 text-indigo-600" />
                  Add vehicle
                </button>
              </>
            )}
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <DashboardAssignVehicleDialog
        open={Boolean(assignDriverId)}
        onOpenChange={(open) => {
          if (!open && !busyDriverId) setAssignDriverId(null);
        }}
        driverName={assignDriver?.name || ''}
        vehicles={assignableVehicles}
        currentVehicleId={assignDriver?.vehicleId}
        busy={Boolean(busyDriverId)}
        onConfirm={handleConfirmAssign}
      />

      <AddDriverModal
        isOpen={isAddDriverOpen}
        onClose={() => setIsAddDriverOpen(false)}
        onDriverAdded={() => {
          setIsAddDriverOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['driversRoster'] });
          void queryClient.invalidateQueries({ queryKey: ['drivers'] });
          toast.success('Driver added');
        }}
      />

      <CourierDetailSheet
        courier={selectedCourier}
        open={selectedCourier !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedCourier(null);
        }}
      />

      {!showDelivery ? (
        <LogCashQuickActionHost
          onNavigate={onNavigate}
          pickerOpen={logCashPickerOpen}
          onPickerOpenChange={setLogCashPickerOpen}
          openRequest={logCashOpenRequest}
          onOpenRequestHandled={() => setLogCashOpenRequest(null)}
          onGateMapChange={setLogCashGateByDriver}
          roster={rows.map((row) => ({ id: row.id, name: row.name }))}
        />
      ) : null}
    </div>
  );
}

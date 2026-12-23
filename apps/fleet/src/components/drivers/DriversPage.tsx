/**
 * ARCHITECTURE:
 * - List = GET /drivers/roster (this page)
 * - Detail ops = driverOperationalMetrics; money = ledger overview / financial periods
 * - Analytics should reuse those helpers (see driverAnalyticsAggregates) — not re-derive rates
 */
import * as React from 'react';
import { useEffect, useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { useVocab } from '../../utils/vocabulary';
import { personMatchesServiceLine } from '../../utils/vehicleServiceLines';
import { formatJMD } from '../../utils/formatJMD';
import { DriversListView, type ListCar } from './list/DriversListView';
import { exportToCSV } from '../../utils/csvHelpers';
import { AlertTriangle, CheckCircle2, Clock, Plus, UserPlus } from 'lucide-react';
import { applyDriverAssignmentChange } from '../../utils/vehicleDriverAssignmentHistory';
import { isVehicleParked } from '../../utils/vehicleCatalogGate';
import { showCatalogGateToastIfApplicable } from '../../utils/catalogGateErrors';
import {
  DashboardAssignVehicleDialog,
  type AssignableVehicleOption,
} from '../dashboard/DashboardAssignVehicleDialog';
import {
  loadDriverSavedViews,
  fetchDriverSavedViews,
  saveDriverSavedView,
  deleteDriverSavedView,
  type DriverSavedView,
} from './driverSavedViews';
import { PageSkeleton } from "../ui/LoadingSkeletons";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "../ui/responsive-dialog";
import { toast } from "sonner";
import { DriverDetail } from './DriverDetail';
import { AddDriverModal } from './AddDriverModal';
import {
  isDriverDetailTab,
  pathForDriverDetail,
  type DriverDetailTab,
} from '../../navigation/pageRegistry';
import {
  loadEarningsPolicyRuntimeContext,
  resolveBundleFromContext,
  type EarningsPolicyRuntimeContext,
} from '../../utils/loadResolvedEarningsBundle';
import { useServiceLineScopeParam } from '../../hooks/useServiceLineScopeParam';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { TierCalculations } from '../../utils/tierCalculations';
import { usePermissions } from '../../hooks/usePermissions';
import { useAuth } from '../auth/AuthContext';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { CouriersPage } from '../couriers/CouriersPage';

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function driverDisplayName(name: unknown): string {
  if (typeof name === 'string' && name.trim()) return name.trim();
  return 'Unknown Driver';
}

function vehicleAssignmentLabel(v: {
  year?: string | number;
  make?: string;
  model?: string;
  licensePlate?: string;
}): string {
  const ym = [v.year, v.make, v.model].filter(Boolean).join(' ').trim();
  return ym || v.licensePlate || '';
}

function normalizeDriverProfile(driver: Partial<DriverProfile> & { id: string }): DriverProfile {
  const statusRaw = String(driver.status ?? 'Active');
  const status: DriverProfile['status'] =
    statusRaw === 'Inactive' || statusRaw.toLowerCase() === 'inactive'
      ? 'Inactive'
      : statusRaw === 'Needs Attention' || statusRaw.toLowerCase().includes('attention')
        ? 'Needs Attention'
        : 'Active';
  return {
    id: driver.id,
    name: driverDisplayName(driver.name),
    avatarUrl: driver.avatarUrl,
    status,
    vehicle: driver.vehicle ?? 'Unassigned',
    phone: driver.phone ?? '—',
    email: driver.email ?? '',
    totalTrips: asNumber(driver.totalTrips),
    totalEarnings: asNumber(driver.totalEarnings),
    todaysEarnings: asNumber(driver.todaysEarnings),
    todaysTrips: asNumber(driver.todaysTrips),
    monthlyEarnings: asNumber(driver.monthlyEarnings),
    acceptanceRate: asNumber(driver.acceptanceRate, 100),
    tier: driver.tier,
    licenseFrontUrl: driver.licenseFrontUrl,
    licenseBackUrl: driver.licenseBackUrl,
    proofOfAddressUrl: driver.proofOfAddressUrl,
    proofOfAddressType: driver.proofOfAddressType,
    uberDriverId: driver.uberDriverId,
    inDriveDriverId: driver.inDriveDriverId,
    createdAt: driver.createdAt,
    licenseExpiry: driver.licenseExpiry,
    licenseNumber: driver.licenseNumber,
    bankInfo: driver.bankInfo,
    organizationId: driver.organizationId,
    dispatchBlocked: Boolean(driver.dispatchBlocked),
    dispatchBlockReason: driver.dispatchBlockReason,
    overdueFollowUpCount: asNumber(driver.overdueFollowUpCount),
  };
}
import { WorkforceInvitePanel, WorkforcePendingInvitesButton } from '../workforce/WorkforceInvitePanel';
import { HeldDriverWorkCard } from './HeldDriverWorkCard';
import { PhoneFixed, PhoneFooter, usePhoneFrame } from '../phone/PhoneFrame';
import { FuelOnPhoneChip, useFuelPhoneOutbox } from '../fuel/phone-fills/FuelPhoneWaitingCard';
/* Pop-ups on this page (Stitch drivers_list_* dialogs): a centred card on tablet/desktop,
   a sheet from the bottom on a phone (ResponsiveDialog switches by itself). */
const DIALOG_CLS =
  'rfd rfd-dialog gap-0 bg-[var(--rfd-card)] px-5 pb-6 pt-2 sm:max-w-[600px] md:!rounded-[28px] md:!p-9';
const DIALOG_TITLE_CLS =
  'text-left text-[22px] font-bold leading-tight tracking-[-0.01em] text-[var(--rfd-ink)] md:text-[26px]';
const DIALOG_TITLE_STYLE: React.CSSProperties = { fontFamily: 'var(--rfd-heading)' };
const DIALOG_FOOTER_CLS =
  'mt-8 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:mt-5 max-md:bg-white max-md:py-3 flex flex-col gap-3 border-[var(--rfd-line)] sm:flex-row sm:items-center sm:justify-between md:border-t md:pt-7';

// Interface for our View Model
interface DriverProfile {
  id: string;
  name: string;
  avatarUrl?: string;
  status: 'Active' | 'Inactive' | 'Needs Attention';
  vehicle: string;
  phone: string;
  email: string;
  totalTrips: number;
  totalEarnings: number; // Added
  // New metrics for Phase 2
  todaysEarnings: number;
  todaysTrips: number;
  monthlyEarnings: number; // New for correct Tier Calc
  acceptanceRate: number;
  tier?: string;
  
  // Document URLs (Optional)
  licenseFrontUrl?: string;
  licenseBackUrl?: string;
  proofOfAddressUrl?: string;
  proofOfAddressType?: string;

  // External Platform IDs (For Matching)
  uberDriverId?: string;
  inDriveDriverId?: string;
  createdAt?: string;
  licenseExpiry?: string;
  licenseNumber?: string;
  bankInfo?: unknown;
  organizationId?: string;
  dispatchBlocked?: boolean;
  dispatchBlockReason?: string;
  overdueFollowUpCount?: number;
}

export function DriversPage({
  initialDriverId,
  initialTab,
  onDriverDeepLinkChange,
}: {
  initialDriverId?: string | null;
  initialTab?: DriverDetailTab;
  onDriverDeepLinkChange?: (driverId: string | null, tab?: DriverDetailTab) => void;
}) {
  const { v } = useVocab();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { rideshareVisible, rushVisible } = useServiceLineScope();
  // Phase 5: Get user for organization validation
  const { user } = useAuth();
  const currentOrgId = user?.user_metadata?.organizationId || user?.id;
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  // Fuel log photos-first: "2 on phone" chip per driver (S2; hidden when 0).
  const phoneOutbox = useFuelPhoneOutbox();
  const onPhoneByDriver = useMemo(() => {
    const map: Record<string, { count: number; since: string | null }> = {};
    for (const r of phoneOutbox.rows) map[r.driverId] = { count: r.pendingCount, since: r.oldestPendingAt };
    return map;
  }, [phoneOutbox.rows]);

  const showCourierTab = rushVisible;
  const showDriversTab = rideshareVisible;
  const showWorkforceTabs = showCourierTab && showDriversTab;

  type WorkforceTab = 'drivers' | 'couriers';
  const readWorkforceTab = (): WorkforceTab => {
    try {
      const raw = new URLSearchParams(window.location.search).get('workforce');
      if (raw === 'couriers' && showCourierTab) return 'couriers';
      if (raw === 'drivers' && showDriversTab) return 'drivers';
    } catch {
      /* ignore */
    }
    if (!showDriversTab && showCourierTab) return 'couriers';
    return 'drivers';
  };
  const [workforceTab, setWorkforceTab] = useState<WorkforceTab>(() => readWorkforceTab());

  useEffect(() => {
    if (workforceTab === 'couriers' && !showCourierTab) {
      setWorkforceTab(showDriversTab ? 'drivers' : 'couriers');
    } else if (workforceTab === 'drivers' && !showDriversTab && showCourierTab) {
      setWorkforceTab('couriers');
    }
  }, [showCourierTab, showDriversTab, workforceTab]);

  const setWorkforceTabAndUrl = (next: WorkforceTab) => {
    setWorkforceTab(next);
    try {
      const url = new URL(window.location.href);
      const before = url.searchParams.get('workforce');
      if (showWorkforceTabs) {
        url.searchParams.set('workforce', next);
      } else {
        url.searchParams.delete('workforce');
      }
      // B-26: a real history entry so browser Back returns to the other tab.
      if (url.searchParams.get('workforce') !== before) {
        window.history.pushState(
          { page: 'drivers' },
          '',
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
    } catch {
      /* ignore */
    }
  };

  // B-26: Back/Forward between Drivers and Couriers re-reads the URL (never pushes).
  useEffect(() => {
    const onPopState = () => setWorkforceTab(readWorkforceTab());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // readWorkforceTab only depends on these two flags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCourierTab, showDriversTab]);
  
  // Navigation State
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(initialDriverId || null);
  const [detailTab, setDetailTab] = useState<DriverDetailTab>(initialTab || 'overview');
  const [startNote, setStartNote] = useState(false);

  // Sync from App (deep link / popstate / nav back to list)
  useEffect(() => {
    setSelectedDriverId(initialDriverId || null);
  }, [initialDriverId]);

  useEffect(() => {
    if (initialTab && isDriverDetailTab(initialTab)) {
      setDetailTab(initialTab);
    }
  }, [initialTab]);

  const openDriver = (driverId: string, tab: DriverDetailTab = 'overview', addNote = false) => {
    setSelectedDriverId(driverId);
    setStartNote(addNote);
    setDetailTab(tab);
    onDriverDeepLinkChange?.(driverId, tab);
    if (typeof window !== 'undefined') {
      const nextPath = pathForDriverDetail(driverId, tab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState({ page: 'drivers', driverId, tab }, '', nextPath);
      }
    }
  };

  const backToList = () => {
    setSelectedDriverId(null);
    setDetailTab('overview');
    onDriverDeepLinkChange?.(null);
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== '/drivers') {
        window.history.pushState({ page: 'drivers' }, '', '/drivers');
      }
    }
  };

  // Filtering & Pagination State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [tierFilter, setTierFilter] = useState<string>('all');
  const [performanceFilter, setPerformanceFilter] = useState<string>('all');
  const [overdueFollowUpsOnly, setOverdueFollowUpsOnly] = useState(false);
  /** "Show them" on the licence line of the needs-you card. */
  const [dispatchBlockedOnly, setDispatchBlockedOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const { data: savedViews = [], refetch: refetchSavedViews } = useQuery({
    queryKey: ['driverSavedViews'],
    queryFn: () => fetchDriverSavedViews(),
    initialData: typeof window !== 'undefined' ? loadDriverSavedViews() : [],
    staleTime: 60_000,
  });
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  /** Phone: driver work needing review is open on its own screen. */
  const [reviewingWork, setReviewingWork] = useState(false);
  const onPhone = usePhoneFrame() !== null;
  const [saveViewName, setSaveViewName] = useState('');
  const [bulkStatusBusy, setBulkStatusBusy] = useState(false);
  /** "Set N drivers to Inactive?" — asked before the bulk change runs. */
  const [bulkInactiveOpen, setBulkInactiveOpen] = useState(false);
  /** Bumped by "Try again" in the remove pop-up to re-run the open-items check. */
  const [removeCheckRun, setRemoveCheckRun] = useState(0);

  const [driverToRemove, setDriverToRemove] = useState<string | null>(null);
  const [removeConfirmName, setRemoveConfirmName] = useState('');
  const [removeReport, setRemoveReport] = useState<
    | { failed: true }
    | { failed: false; displayName: string; blockers: Array<{ label: string; amount?: number }> }
    | null
  >(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [assignDriverId, setAssignDriverId] = useState<string | null>(null);
  /** In-app check before unassigning a car the driver was handed (replaces the browser pop-up). */
  const [unassignAsk, setUnassignAsk] = useState<{ driverId: string; inCustody: boolean } | null>(null);
  const [busyDriverId, setBusyDriverId] = useState<string | null>(null);

  const { serviceLineParam } = useServiceLineScopeParam();
  const earningsServiceLine = serviceLineParam;

  // Primary list source — server-aggregated roster (no client trip sample)
  const {
    data: rosterPayload,
    isLoading: rosterLoading,
    isError: rosterError,
    error: rosterErr,
    refetch: refetchRoster,
    isFetching: rosterFetching,
  } = useQuery({
    queryKey: ['driversRoster'],
    queryFn: () => api.getDriversRoster(),
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
  const rosterRaw = rosterPayload?.data ?? [];
  const rosterTruncated = Boolean(rosterPayload?.meta?.truncated);

  const loading = rosterLoading;
  // Second wave after roster settles — avoids stacking earnings-policies with
  // the roster call on /drivers mount (ROAM-FLEET-10).
  const [enrichReady, setEnrichReady] = useState(false);
  useEffect(() => {
    if (rosterLoading) {
      setEnrichReady(false);
      return;
    }
    const t = window.setTimeout(() => setEnrichReady(true), 450);
    return () => window.clearTimeout(t);
  }, [rosterLoading]);
  const enrichEnabled = enrichReady;

  // List-tier enrich fights money-tab APIs for HTTP/1.1 slots (ROAM-FLEET-10).
  // Inline gates — Vite HMR TDZ on const bindings (ROAM-FLEET-1Z/1D).
  const onMoneyDeepLink =
    Boolean(selectedDriverId) &&
    (detailTab === 'financial' || detailTab === 'wallet');
  // On a money tab the extra lookups wait a few seconds (so the money calls go first), then load,
  // so the header's status and tier are the same on every tab.
  const [moneyTabSettled, setMoneyTabSettled] = useState(false);
  useEffect(() => {
    if (!onMoneyDeepLink || moneyTabSettled) return;
    const t = window.setTimeout(() => setMoneyTabSettled(true), 4000);
    return () => window.clearTimeout(t);
  }, [onMoneyDeepLink, moneyTabSettled]);
  // List enrich only — vehicle-metrics lives in DriverDetail (ops tabs).
  const listEnrichOk = enrichEnabled && (!onMoneyDeepLink || moneyTabSettled);

  // Keep getDrivers for mutations / detail profile merge (bankInfo, etc.).
  // Skip while money deep-link is loading so ledger APIs own the HTTP/1.1 slots.
  const {
    data: manualDrivers = [],
    isError: driversLoadError,
    error: driversError,
    isLoading: manualDriversLoading,
  } = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api.getDrivers(),
    enabled: listEnrichOk,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  useEffect(() => {
    if (rosterError) {
      toast.error(
        rosterErr instanceof Error
          ? `Could not load driver roster: ${rosterErr.message}`
          : 'Could not load driver roster — check login / network.',
      );
    } else if (driversLoadError) {
      toast.error(
        driversError instanceof Error
          ? `Could not load drivers: ${driversError.message}`
          : 'Could not load drivers — check login / network (not deleted).',
      );
    }
  }, [rosterError, rosterErr, driversLoadError, driversError]);

  useEffect(() => {
    if (rosterTruncated) {
      toast.warning(
        'Driver earnings/trip totals may be incomplete (server hit a scan limit). Refresh after periods rebuild, or contact support.',
      );
    }
  }, [rosterTruncated]);

  const {
    data: importedMetrics = [],
    isError: metricsEnrichError,
    error: metricsEnrichErr,
    isPending: importedMetricsPending,
  } = useQuery({
    queryKey: ['driverMetrics'],
    queryFn: () => api.getDriverMetrics(),
    // Money tabs need these figures for their totals, so they load straight away there too.
    enabled: enrichEnabled,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  const { data: vehiclesRaw = [] } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api.getVehicles(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const vehicleList = useMemo(
    () => (Array.isArray(vehiclesRaw) ? vehiclesRaw : []),
    [vehiclesRaw],
  );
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
  const assignableVehicles: AssignableVehicleOption[] = useMemo(
    () =>
      vehicleList.map((v: any) => ({
        id: v.id,
        label: vehicleAssignmentLabel(v) || v.licensePlate || v.id,
        licensePlate: v.licensePlate || '',
        image: v.image,
        currentDriverName: v.currentDriverName,
        parked: isVehicleParked(v),
      })),
    [vehicleList],
  );

  useEffect(() => {
    if (!metricsEnrichError) return;
    toast.error(
      metricsEnrichErr instanceof Error
        ? `Could not load driver metrics: ${metricsEnrichErr.message}`
        : 'Could not load driver metrics — list enrichment may be incomplete.',
    );
  }, [metricsEnrichError, metricsEnrichErr]);
  const { data: earningsPolicyCtx, isPending: earningsPolicyPending } = useQuery({
    queryKey: ['earningsPolicyRuntimeContext'],
    queryFn: () => loadEarningsPolicyRuntimeContext(),
    enabled: listEnrichOk,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // The list tier comes from the earnings policy, which loads after the roster. Until it
  // arrives the stored tier can be stale (Diamond, then Bronze), so show a placeholder.
  // On a money tab it loads a few seconds later; a failed load falls back to the stored tier.
  const earningsPolicyLoading = earningsPolicyPending && !earningsPolicyCtx;

  const safeManualDrivers = asArray<DriverProfile>(manualDrivers);
  const safeImportedMetrics = asArray<import('../../types/data').DriverMetrics>(importedMetrics);
  const safeRoster = asArray<DriverProfile>(rosterRaw);

  // Detach membership (auth + KV + driver_profiles + vehicle) without deleting the account
  const handleRemoveFromFleet = async () => {
    if (!driverToRemove || !removeReport || removeReport.failed) return;
    if (removeReport.blockers.length > 0 && removeConfirmName.trim().toLowerCase() !== removeReport.displayName.trim().toLowerCase()) return;
    setIsRemoving(true);
    try {
      await api.endWorkforceMember(driverToRemove, {
        confirmName: removeConfirmName,
        serviceLine: 'rideshare',
      });
      queryClient.invalidateQueries({ queryKey: ['drivers'] });
      queryClient.invalidateQueries({ queryKey: ['driversRoster'] });
      toast.success('Driver removed from your fleet');
      if (selectedDriverId && driverToRemove === selectedDriverId) backToList();
      setDriverToRemove(null);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to remove driver');
    } finally {
      setIsRemoving(false);
    }
  };

  useEffect(() => {
    if (!driverToRemove) {
      setRemoveReport(null);
      setRemoveConfirmName('');
      return;
    }
    let cancelled = false;
    setRemoveReport(null);
    void api.offboardingCheck(driverToRemove)
      .then((report) => {
        if (!cancelled) {
          setRemoveReport({
            failed: false,
            displayName: report.displayName,
            blockers: report.blockers || [],
          });
        }
      })
      .catch(() => {
        if (!cancelled) setRemoveReport({ failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [driverToRemove, removeCheckRun]);

  // Roster is primary list source; merge profile extras from getDrivers + CSV acceptance overlay
  const drivers: DriverProfile[] = useMemo(() => {
    const profileById = new Map<string, DriverProfile>();
    for (const d of safeManualDrivers) {
      if (d?.id) profileById.set(d.id, d);
    }

    const metricsMap = new Map<string, import('../../types/data').DriverMetrics>();
    for (const m of safeImportedMetrics) {
      if (m?.driverId) metricsMap.set(m.driverId, m);
    }

    return safeRoster
      .filter((row) => {
        // Courier-only (rush_delivery, no rideshare) belongs on Couriers tab, not Drivers.
        if (!rushVisible) return true;
        const profile = profileById.get(row.id) as { serviceLines?: string[] } | undefined;
        // Roster carries serviceLines; profile enrich is delayed — prefer whichever is present.
        return personMatchesServiceLine(
          {
            serviceLines: profile?.serviceLines ?? (row as { serviceLines?: string[] }).serviceLines,
          },
          'rideshare',
        );
      })
      .map((row) => {
        const profile = profileById.get(row.id);
        let acceptanceRate = asNumber(row.acceptanceRate, 100);
        let metric = metricsMap.get(row.id);
        if (!metric && row.uberDriverId) metric = metricsMap.get(row.uberDriverId);
        if (!metric && row.inDriveDriverId) metric = metricsMap.get(row.inDriveDriverId);
        // 0 means the import left the column blank — keep the roster rate (see drivers_roster.ts).
        // A rate that rounds to 0% (e.g. 0.001 from a bad import column) is blank too: a driver with
        // thousands of trips was flagged Needs Attention with "—" accepted.
        if (metric?.acceptanceRate != null && Number(metric.acceptanceRate) > 0) {
          const pct = Math.round(Number(metric.acceptanceRate) <= 1
            ? Number(metric.acceptanceRate) * 100
            : Number(metric.acceptanceRate));
          if (pct > 0) acceptanceRate = pct;
        }

        const monthlyEarnings = asNumber(row.monthlyEarnings);
        let tier = row.tier || profile?.tier || undefined;
        if (earningsPolicyCtx) {
          const serviceLineForBundle =
            earningsServiceLine === 'rideshare' || earningsServiceLine === 'rush_delivery'
              ? earningsServiceLine
              : undefined;
          const bundle = resolveBundleFromContext(
            earningsPolicyCtx as EarningsPolicyRuntimeContext,
            row.id,
            undefined,
            serviceLineForBundle,
          );
          const t = TierCalculations.getTierForEarnings(monthlyEarnings, bundle.tiers);
          tier = t?.name ?? tier;
        } else if (metric?.tier) {
          tier = metric.tier;
        }

        let status = (row.status as DriverProfile['status']) || 'Active';
        if (status === 'Active' && acceptanceRate < 70) status = 'Needs Attention';

        return normalizeDriverProfile({
          ...profile,
          ...row,
          name: driverDisplayName(row.name || profile?.name),
          status,
          vehicle: row.vehicle || profile?.vehicle || 'Unassigned',
          phone: row.phone || profile?.phone || '—',
          email: row.email || profile?.email || '',
          totalTrips: asNumber(row.totalTrips),
          totalEarnings: asNumber(row.totalEarnings),
          todaysEarnings: asNumber(row.todaysEarnings),
          todaysTrips: asNumber(row.todaysTrips),
          monthlyEarnings,
          acceptanceRate,
          tier,
          bankInfo: (row as any).bankInfo ?? (profile as any)?.bankInfo,
          createdAt: (row as any).createdAt ?? (profile as any)?.createdAt,
          licenseExpiry: (row as any).licenseExpiry ?? (profile as any)?.licenseExpiry,
          licenseNumber: (row as any).licenseNumber ?? (profile as any)?.licenseNumber,
          dispatchBlocked: Boolean((row as any).dispatchBlocked),
          dispatchBlockReason: (row as any).dispatchBlockReason,
          overdueFollowUpCount: asNumber((row as any).overdueFollowUpCount),
        });
      });
  }, [safeRoster, safeManualDrivers, safeImportedMetrics, earningsPolicyCtx, earningsServiceLine, rushVisible]);

  // Phase 5: Apply org validation first, then other filters
  const orgValidatedDrivers = useMemo(() => {
    if (!currentOrgId) return drivers; // No org context - show all (legacy support)
    
    return drivers.filter(driver => {
      // Allow drivers with matching organizationId or no organizationId (legacy data)
      const driverOrgId = (driver as any).organizationId;
      if (!driverOrgId) return true; // Legacy driver without org - include for now
      return driverOrgId === currentOrgId;
    });
  }, [drivers, currentOrgId]);

  // Apply Filters
  const filteredDrivers = useMemo(() => {
      return orgValidatedDrivers.filter(driver => {
          const q = searchQuery.trim().toLowerCase();
          const qDigits = q.replace(/\D/g, '');
          const phone = driver.phone && driver.phone !== '—' ? driver.phone : '';
          const matchesSearch =
            !q ||
            (driver.name ?? '').toLowerCase().includes(q) ||
            (driver.id ?? '').toLowerCase().includes(q) ||
            (driver.email ?? '').toLowerCase().includes(q) ||
            phone.toLowerCase().includes(q) ||
            (qDigits.length >= 3 && phone.replace(/\D/g, '').includes(qDigits)) ||
            (driver.licenseNumber ?? '').toLowerCase().includes(q);
          
          const matchesStatus = statusFilter === 'all' || (driver.status ?? '').toLowerCase() === statusFilter.toLowerCase();
          const matchesTier = tierFilter === 'all' || (driver.tier ?? '').toLowerCase() === tierFilter.toLowerCase();
          
          let matchesPerformance = true;
          if (performanceFilter === 'high') {
             matchesPerformance = driver.acceptanceRate >= 90 && (driver.tier === 'Gold' || driver.tier === 'Platinum' || driver.tier === 'Diamond');
          } else if (performanceFilter === 'risk') {
             matchesPerformance = driver.acceptanceRate < 80;
          }

          const matchesOverdue =
            !overdueFollowUpsOnly || asNumber(driver.overdueFollowUpCount) > 0;

          const matchesBlocked = !dispatchBlockedOnly || Boolean(driver.dispatchBlocked);

          return matchesSearch && matchesStatus && matchesTier && matchesPerformance && matchesOverdue && matchesBlocked;
      });
  }, [orgValidatedDrivers, searchQuery, statusFilter, tierFilter, performanceFilter, overdueFollowUpsOnly, dispatchBlockedOnly]);

  /** Whole-roster numbers for the needs-you card and the four tiles (no extra fetch). */
  const listTotals = useMemo(() => {
    let active = 0;
    let needAttention = 0;
    let licenceBlocked = 0;
    let earned = 0;
    for (const d of orgValidatedDrivers) {
      const st = String(d.status ?? '').toLowerCase();
      if (st === 'active') active += 1;
      if (st.includes('attention')) needAttention += 1;
      if (d.dispatchBlocked) licenceBlocked += 1;
      earned += asNumber(d.monthlyEarnings);
    }
    return {
      drivers: orgValidatedDrivers.length,
      active,
      needAttention,
      earnedThisMonth: Math.round(earned * 100) / 100,
      licenceBlocked,
      followUpsDue: orgValidatedDrivers.filter((d) => asNumber(d.overdueFollowUpCount) > 0).length,
    };
  }, [orgValidatedDrivers]);


  // Export Function — Papa CSV via exportToCSV; gated for export / view roles
  // Formula-injection guard: prefix cells that Excel/Sheets would treat as formulas.
  // Formula-injection guard: neutralize cells Excel/Sheets would treat as formulas.
  const csvSafe = (val: unknown): string => {
    const s = String(val ?? '');
    if (/^[=+\-@]/.test(s)) return `'${s}`;
    return s;
  };

  const handleExport = () => {
    if (!can('transactions.export') && !can('drivers.view')) {
      return;
    }
    exportDriverRows(filteredDrivers, 'drivers_export.csv');
  };

  const exportDriverRows = (driversToExport: DriverProfile[], filename: string) => {
    const rows = driversToExport.map((d) => ({
      ID: csvSafe(d.id),
      Name: csvSafe(d.name),
      Status: csvSafe(d.status),
      Vehicle: csvSafe(d.vehicle),
      Phone: csvSafe(d.phone),
      Email: csvSafe(d.email),
      'Total Trips': csvSafe(d.totalTrips),
      'Total Earnings': csvSafe(Number(d.totalEarnings || 0).toFixed(2)),
      'Acceptance Rate': csvSafe(`${d.acceptanceRate}%`),
      Tier: csvSafe(d.tier),
      'License Number': csvSafe(d.licenseNumber || ''),
      'License Expiry': csvSafe(d.licenseExpiry || ''),
      'Member Since': csvSafe(d.createdAt || ''),
    }));
    exportToCSV(rows, filename);
  };

  const handleExportSelected = () => {
    if (!can('transactions.export') && !can('drivers.view')) return;
    const selected = filteredDrivers.filter((d) => selectedIds.has(d.id));
    if (!selected.length) {
      toast.error('Select at least one driver');
      return;
    }
    exportDriverRows(selected, 'drivers_selected_export.csv');
    toast.success(`Exported ${selected.length} driver${selected.length === 1 ? '' : 's'}`);
  };

  const handleBulkStatusChange = async (nextStatus: 'Active' | 'Inactive'): Promise<boolean> => {
    if (!can('drivers.edit')) {
      toast.error('You do not have permission to change driver status');
      return false;
    }
    const selected = filteredDrivers.filter((d) => selectedIds.has(d.id));
    if (!selected.length) return false;
    setBulkStatusBusy(true);
    try {
      let ok = 0;
      // Save onto each stored record, not the list row (the row carries worked-out tier and status).
      const profiles = await queryClient.fetchQuery({
        queryKey: ['drivers'],
        queryFn: () => api.getDrivers(),
        staleTime: 60 * 1000,
      });
      const storedById = new Map((Array.isArray(profiles) ? profiles : []).map((p: any) => [p?.id, p]));
      for (const d of selected) {
        const stored = storedById.get(d.id);
        if (!stored) throw new Error(`Couldn't load ${d.name}'s record. Try again.`);
        await api.saveDriver({ ...stored, id: d.id, status: nextStatus });
        ok += 1;
      }
      queryClient.invalidateQueries({ queryKey: ['drivers'] });
      queryClient.invalidateQueries({ queryKey: ['driversRoster'] });
      setSelectedIds(new Set());
      toast.success(`Updated ${ok} driver${ok === 1 ? '' : 's'} to ${nextStatus}`);
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Bulk status update failed');
      return false;
    } finally {
      setBulkStatusBusy(false);
    }
  };

  const applySavedView = (view: DriverSavedView) => {
    setStatusFilter(view.filters.status || 'all');
    setPerformanceFilter(view.filters.atRiskOnly ? 'risk' : 'all');
    setOverdueFollowUpsOnly(Boolean(view.filters.overdueFollowUpsOnly));
    setTierFilter(view.filters.tier || 'all');
    setSearchQuery(view.filters.search || '');
    setCurrentPage(1);
    setSelectedIds(new Set());
    toast.success(`Applied view “${view.name}”`);
  };

  const handleSaveCurrentView = async () => {
    const name = saveViewName.trim();
    if (!name) {
      toast.error('Enter a name for this view');
      return;
    }
    const view: DriverSavedView = {
      id: `view_${Date.now()}`,
      name,
      filters: {
        status: statusFilter === 'all' ? undefined : statusFilter,
        atRiskOnly: performanceFilter === 'risk',
        overdueFollowUpsOnly: overdueFollowUpsOnly || undefined,
        tier: tierFilter === 'all' ? undefined : tierFilter,
        search: searchQuery.trim() || undefined,
      },
    };
    await saveDriverSavedView(view);
    await refetchSavedViews();
    setSaveViewName('');
    setSaveViewOpen(false);
    toast.success(`Saved view “${name}”`);
  };

  const handleDeleteSavedView = async (id: string) => {
    const removed = savedViews.find((sv) => sv.id === id);
    await deleteDriverSavedView(id);
    await refetchSavedViews();
    if (removed) {
      // Stitch: "View deleted · Undo" — Undo puts the same view back.
      toast('View deleted', {
        action: {
          label: 'Undo',
          onClick: () => {
            void saveDriverSavedView(removed).then(() => refetchSavedViews());
          },
        },
      });
    }
  };

  // Back to page 1 whenever the search, filters or page size change (B-03).
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, tierFilter, performanceFilter, overdueFollowUpsOnly, dispatchBlockedOnly, rowsPerPage]);

  // Clear selection when filters change page contents
  useEffect(() => {
    setSelectedIds(new Set());
  }, [searchQuery, statusFilter, tierFilter, performanceFilter, overdueFollowUpsOnly, dispatchBlockedOnly, currentPage]);

  // Pagination Logic
  const totalPages = Math.ceil(filteredDrivers.length / rowsPerPage);
  const paginatedDrivers = filteredDrivers.slice(
      (currentPage - 1) * rowsPerPage, 
      currentPage * rowsPerPage
  );

  const pageIds = paginatedDrivers.map((d) => d.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));

  const toggleSelectAllPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        for (const id of pageIds) next.add(id);
      } else {
        for (const id of pageIds) next.delete(id);
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const assignDriver = useMemo(
    () =>
      drivers.find((d) => d.id === assignDriverId) ??
      safeManualDrivers.find((d) => d.id === assignDriverId) ??
      null,
    [drivers, safeManualDrivers, assignDriverId],
  );

  const refreshAssignmentCaches = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vehicles'] }),
      queryClient.invalidateQueries({ queryKey: ['driversRoster'] }),
      queryClient.invalidateQueries({ queryKey: ['drivers'] }),
    ]);
  };

  const clearVehicleDriver = async (vehicle: any) => {
    await api.saveVehicle({
      ...vehicle,
      currentDriverId: '',
      currentDriverName: '',
      custodyStatus: 'none',
      handedOverAt: undefined,
      handedOverBy: undefined,
      custodyConfirmedAt: undefined,
      custodyConfirmedBy: undefined,
      driverAssignmentHistory: applyDriverAssignmentChange(vehicle, null, ''),
    });
  };

  const handleUnassignVehicle = async (driverId: string, confirmed = false) => {
    const vehicle = byDriverId.get(driverId);
    if (!vehicle) {
      toast.info('This driver has no vehicle to unassign.');
      return;
    }
    const custody = vehicle.custodyStatus;
    if (!confirmed && (custody === 'handed_over' || custody === 'in_custody')) {
      setUnassignAsk({ driverId, inCustody: custody === 'in_custody' });
      return;
    }
    setBusyDriverId(driverId);
    try {
      await clearVehicleDriver(vehicle);
      await refreshAssignmentCaches();
      toast.success('Vehicle unassigned');
    } catch (error) {
      const handled = showCatalogGateToastIfApplicable(error);
      if (!handled) toast.error('Could not unassign vehicle');
    } finally {
      setBusyDriverId(null);
    }
  };

  const handleConfirmAssign = async (vehicleId: string) => {
    if (!assignDriverId) return;
    const driver = assignDriver;
    if (!driver) {
      toast.error('Driver not found — refresh and try again');
      return;
    }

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

      await api.saveVehicle({
        ...nextVehicle,
        currentDriverId: assignDriverId,
        currentDriverName: driver.name,
        custodyStatus: 'assigned',
        handedOverAt: undefined,
        handedOverBy: undefined,
        custodyConfirmedAt: undefined,
        custodyConfirmedBy: undefined,
        status: 'Active',
        driverAssignmentHistory: applyDriverAssignmentChange(
          nextVehicle,
          assignDriverId,
          driver.name,
        ),
      });
      await refreshAssignmentCaches();
      toast.success('Vehicle assigned', {
        description: `${driver.name} → ${vehicleAssignmentLabel(nextVehicle) || nextVehicle.licensePlate}`,
      });
      setAssignDriverId(null);
    } catch (error) {
      const handled = showCatalogGateToastIfApplicable(error);
      if (!handled) {
        toast.error('Could not assign vehicle', {
          description: error instanceof Error ? error.message : undefined,
        });
      }
    } finally {
      setBusyDriverId(null);
    }
  };

  const handleNextPage = () => {
      if (currentPage < totalPages) setCurrentPage(prev => prev + 1);
  };

  const handlePrevPage = () => {
      if (currentPage > 1) setCurrentPage(prev => prev - 1);
  };

  const handleDriverAdded = (driver: any) => {
    queryClient.invalidateQueries({ queryKey: ['drivers'] });
    queryClient.invalidateQueries({ queryKey: ['driversRoster'] });
    queryClient.invalidateQueries({ queryKey: ['couriers'] });
  };

  // A deep-linked driver needs the roster to find its name; only that view waits as a whole.
  if (loading && selectedDriverId) {
    return <PageSkeleton />;
  }

  const carFor = (driverId: string): ListCar => {
    const assigned = byDriverId.get(driverId);
    if (!assigned) return null;
    const label = [assigned.make, assigned.model, assigned.year].filter(Boolean).join(' ').trim();
    return {
      plate: assigned.licensePlate || undefined,
      label: label || vehicleAssignmentLabel(assigned) || 'Assigned',
      image: assigned.image || undefined,
    };
  };

  const removeName =
    (removeReport && removeReport.failed === false && removeReport.displayName) ||
    (driverToRemove ? (drivers.find((d) => d.id === driverToRemove) ?? safeManualDrivers.find((d) => d.id === driverToRemove))?.name : '') ||
    'this driver';

  /** Car and remove dialogs, used by the list and by the driver page's actions menu. */
  const sharedDialogs = (
    <>
        <DashboardAssignVehicleDialog
          open={Boolean(assignDriverId)}
          onOpenChange={(open) => {
            if (!open && !busyDriverId) setAssignDriverId(null);
          }}
          driverName={assignDriver?.name || ''}
          vehicles={assignableVehicles}
          currentVehicleId={assignDriverId ? byDriverId.get(assignDriverId)?.id : undefined}
          busy={Boolean(busyDriverId)}
          contentClassName="rfd rfd-skin rfd-dialog"
          onConfirm={handleConfirmAssign}
          onUnassign={assignDriverId ? () => void handleUnassignVehicle(assignDriverId) : undefined}
        />

        {/* Unassign a car the driver was handed: in-app check, never a browser pop-up. */}
        <ResponsiveDialog open={!!unassignAsk} onOpenChange={(open) => !open && setUnassignAsk(null)}>
          <ResponsiveDialogContent hideCloseButton className={DIALOG_CLS}>
            <ResponsiveDialogHeader className="gap-2 p-0 text-left">
              <ResponsiveDialogTitle className={DIALOG_TITLE_CLS} style={DIALOG_TITLE_STYLE}>
                Unassign this car?
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="text-[15px] text-[var(--rfd-body)] md:text-[17px]">
                {unassignAsk?.inCustody
                  ? 'The driver has this car now. Unassigning ends that, and they will need to go through hand-over again.'
                  : 'This car was marked as handed over. Unassigning clears that.'}
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className={DIALOG_FOOTER_CLS}>
              <button type="button" className="rfd-btn rfd-btn-secondary w-full sm:w-auto" onClick={() => setUnassignAsk(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="rfd-btn w-full bg-rose-600 text-white hover:bg-rose-700 sm:w-auto"
                onClick={() => {
                  const id = unassignAsk?.driverId;
                  setUnassignAsk(null);
                  if (id) void handleUnassignVehicle(id, true);
                }}
              >
                Unassign car
              </button>
            </div>
          </ResponsiveDialogContent>
        </ResponsiveDialog>

        {/* Remove from fleet (Stitch remove_from_fleet / remove_from_fleet_phone) */}
        <ResponsiveDialog open={!!driverToRemove} onOpenChange={(open) => !open && !isRemoving && setDriverToRemove(null)}>
          <ResponsiveDialogContent hideCloseButton className={DIALOG_CLS}>
            <ResponsiveDialogHeader className="gap-2 p-0 text-left">
              <ResponsiveDialogTitle className={DIALOG_TITLE_CLS} style={DIALOG_TITLE_STYLE}>
                Remove {removeName} from your fleet?
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="text-[15px] text-[var(--rfd-body)] md:text-[17px]">
                Their Roam login stays. Past weeks stay in your history.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className="mt-6 space-y-5">
              {!removeReport ? (
                <p className="flex items-center gap-3 text-[15px] text-[var(--rfd-body)]" aria-live="polite">
                  <span className="rfd-skel block h-5 w-5 rounded-full" aria-hidden="true" />
                  Checking what&apos;s still open…
                </p>
              ) : removeReport.failed ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[15px] text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
                >
                  <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1">We couldn&apos;t check what&apos;s still open — try again.</span>
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-secondary rfd-btn-sm"
                    onClick={() => setRemoveCheckRun((n) => n + 1)}
                  >
                    Try again
                  </button>
                </div>
              ) : removeReport.blockers.length === 0 ? (
                <p className="flex items-center gap-2.5 text-[15px] font-medium text-emerald-700 md:text-[17px] dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  Nothing is open for this driver.
                </p>
              ) : (
                <>
                  <ul className="rfd-panel space-y-2 p-3 md:p-5">
                    {removeReport.blockers.map((b) => (
                      <li
                        key={b.label}
                        className="flex items-center gap-3 rounded-xl bg-[var(--rfd-card)] px-4 py-3 text-[15px] text-[var(--rfd-ink)] md:text-[17px]"
                      >
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600" aria-hidden="true" />
                        {b.label}
                        {typeof b.amount === 'number' ? ` — ${formatJMD(b.amount, 2)}` : ''}
                      </li>
                    ))}
                  </ul>
                  <p className="text-[15px] text-[var(--rfd-body)] md:text-[17px]">
                    This driver still has things open. To confirm, type their name.
                  </p>
                  <div className="space-y-2">
                    <label htmlFor="remove-confirm-name" className="block text-[14px] font-semibold text-[var(--rfd-ink)] md:text-[15px]">
                      Type {removeReport.displayName} to confirm
                    </label>
                    <input
                      id="remove-confirm-name"
                      className="rfd-input px-4"
                      autoComplete="off"
                      value={removeConfirmName}
                      onChange={(e) => setRemoveConfirmName(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>
            <div className={DIALOG_FOOTER_CLS}>
              <button
                type="button"
                className="rfd-btn rfd-btn-secondary w-full sm:w-auto"
                disabled={isRemoving}
                onClick={() => setDriverToRemove(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rfd-btn w-full bg-rose-600 text-white hover:bg-rose-700 sm:w-auto"
                onClick={() => void handleRemoveFromFleet()}
                disabled={
                  isRemoving ||
                  !removeReport ||
                  removeReport.failed ||
                  (removeReport.failed === false &&
                    removeReport.blockers.length > 0 &&
                    removeConfirmName.trim().toLowerCase() !== removeReport.displayName.trim().toLowerCase())
                }
              >
                {isRemoving ? 'Removing…' : 'Remove from fleet'}
              </button>
            </div>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
    </>
  );

  // If a driver is selected, show the detail view (detail fetches its own trips)
  if (selectedDriverId) {
    const selectedDriver = drivers.find(d => 
        d.id === selectedDriverId || 
        d.uberDriverId === selectedDriverId || 
        d.inDriveDriverId === selectedDriverId
    ) || safeManualDrivers.find(d =>
        d.id === selectedDriverId ||
        d.uberDriverId === selectedDriverId ||
        d.inDriveDriverId === selectedDriverId
    );
    
    const driverMetrics = safeImportedMetrics.filter(m => 
        m.driverId === selectedDriver?.id || 
        (selectedDriver?.uberDriverId && m.driverId === selectedDriver.uberDriverId) ||
        (selectedDriver?.inDriveDriverId && m.driverId === selectedDriver.inDriveDriverId)
    );

    return (
      <>
      <DriverDetail 
        driverId={selectedDriverId} 
        driverName={selectedDriver?.name || 'Unknown'} 
        driver={selectedDriver}
        trips={[]}
        metrics={driverMetrics}
        metricsLoading={importedMetricsPending && !metricsEnrichError}
        initialTab={detailTab}
        startNote={startNote}
        onTabChange={(tab) => {
          setDetailTab(tab);
          onDriverDeepLinkChange?.(selectedDriverId, tab);
          if (typeof window !== 'undefined' && selectedDriverId) {
            const nextPath = pathForDriverDetail(selectedDriverId, tab);
            const search = window.location.search;
            const next = `${nextPath}${search}`;
            if (`${window.location.pathname}${window.location.search}` !== next) {
              // B-09: tab switches replace the entry, so browser Back leaves the driver in one step.
              window.history.replaceState(
                { page: 'drivers', driverId: selectedDriverId, tab },
                '',
                next,
              );
            }
          }
        }}
        onBack={backToList}
        rosterState={selectedDriver ? 'ready' : rosterLoading || manualDriversLoading ? 'loading' : rosterError ? 'error' : 'ready'}
        onRetryRoster={() => { void refetchRoster(); }}
        car={selectedDriver ? carFor(selectedDriver.id) : null}
        onAssignCar={selectedDriver ? () => setAssignDriverId(selectedDriver.id) : undefined}
        onUnassignCar={selectedDriver && carFor(selectedDriver.id) ? () => void handleUnassignVehicle(selectedDriver.id) : undefined}
        onRemove={selectedDriver && can('workforce.remove') ? () => setDriverToRemove(selectedDriver.id) : undefined}
      />
      {sharedDialogs}
      </>
    );
  }

  const canExportList = can('transactions.export') || can('drivers.view');

  const headerActions =
    workforceTab === 'couriers' ? (
      <WorkforceInvitePanel
        variant="button"
        serviceLine="rush_delivery"
        inviteButtonLabel="Invite courier"
        buttonClassName="rfd-btn rfd-btn-primary w-full md:w-auto"
        dialogTitle="Invite a courier"
        dialogDescription="Invite by the courier’s Roam Tag (in-app Accept/Decline), or generate a shareable code. Roam reviews and approves all couriers before they can go online."
      />
    ) : can('drivers.create') ? (
      <>
        <WorkforcePendingInvitesButton serviceLine="rideshare" buttonClassName="rfd-btn rfd-btn-secondary" />
        <WorkforceInvitePanel
          variant="button"
          serviceLine="rideshare"
          inviteButtonLabel="Invite driver"
          dialogTitle="Invite driver"
          dialogDescription="Create a code for your driver to enter in the Roam Driver app during onboarding."
          buttonClassName="rfd-btn rfd-btn-secondary"
        />
        <button type="button" className="rfd-btn rfd-btn-primary" onClick={() => setIsAddModalOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add driver
        </button>
      </>
    ) : null;

  /** Phone "⋯" sheet: the invite buttons, drawn as sheet rows (same dialogs as the desktop buttons). */
  const phoneInviteRow =
    'h-auto min-h-[60px] flex-1 justify-start rounded-xl bg-transparent !px-0 text-left text-[17px] font-normal text-[var(--rfd-ink)] shadow-none hover:bg-[var(--rfd-hover)] [&>svg]:hidden';
  const phoneMoreActions =
    workforceTab !== 'couriers' && can('drivers.create') ? (
      <>
        <div className="flex items-center gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600" aria-hidden="true">
            <UserPlus className="h-5 w-5" />
          </span>
          <WorkforceInvitePanel
            variant="button"
            serviceLine="rideshare"
            inviteButtonLabel="Invite driver"
            dialogTitle="Invite driver"
            dialogDescription="Create a code for your driver to enter in the Roam Driver app during onboarding."
            buttonClassName={phoneInviteRow}
          />
        </div>
        <div className="flex items-center gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600" aria-hidden="true">
            <Clock className="h-5 w-5" />
          </span>
          <WorkforcePendingInvitesButton serviceLine="rideshare" buttonClassName={phoneInviteRow} />
        </div>
      </>
    ) : null;

  const workforceSwitch = showWorkforceTabs ? (
    <Tabs
      value={workforceTab}
      onValueChange={(v) => setWorkforceTabAndUrl(v === 'couriers' ? 'couriers' : 'drivers')}
      className="gap-4"
    >
      <TabsList className="h-12 w-full rounded-2xl bg-white/80 p-1 shadow-sm ring-1 ring-[#e9ecf5] dark:bg-slate-800 md:w-auto">
        <TabsTrigger value="drivers" className="flex-1 rounded-xl px-5 font-semibold text-slate-600 md:flex-none data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow-md dark:text-slate-300">
          Drivers
        </TabsTrigger>
        <TabsTrigger value="couriers" className="flex-1 rounded-xl px-5 font-semibold text-slate-600 md:flex-none data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow-md dark:text-slate-300">
          Couriers
        </TabsTrigger>
      </TabsList>
    </Tabs>
  ) : null;

  /** Who the "Set inactive" question lists: the ticked drivers, in list order. */
  const bulkInactiveDrivers = filteredDrivers.filter((d) => selectedIds.has(d.id));

  const clearAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setTierFilter('all');
    setPerformanceFilter('all');
    setOverdueFollowUpsOnly(false);
    setDispatchBlockedOnly(false);
  };

  return (
    <div className="space-y-6">
      {workforceTab === 'couriers' ? (
        <>
          {/* Same order as the Drivers tab: the switch first, then the main button for couriers. */}
          <PhoneFixed>{workforceSwitch}</PhoneFixed>
          <div className="rfd flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="hidden md:block">
              <h2 className="rfd-h1">Couriers</h2>
              <p className="mt-1 text-[15px] text-[var(--rfd-body)]">Your delivery couriers for Roam Rush.</p>
            </div>
            <PhoneFooter className="rfd">{headerActions}</PhoneFooter>
          </div>
          <CouriersPage embedded />
        </>
      ) : (
        <>
        {can('drivers.view') ? <HeldDriverWorkCard reviewing={reviewingWork} onReview={setReviewingWork} nameFor={(id) => safeRoster.find((d) => d.id === id || (d as { userId?: string }).userId === id)?.name} /> : null}
        {reviewingWork && onPhone ? null : <DriversListView
          headerActions={headerActions}
          onAddDriver={can('drivers.create') ? () => setIsAddModalOpen(true) : undefined}
          phoneMoreActions={phoneMoreActions}
          workforceSwitch={workforceSwitch}
          totals={listTotals}
          numbersLoading={loading && orgValidatedDrivers.length === 0}
          search={searchQuery}
          onSearch={setSearchQuery}
          status={statusFilter}
          onStatus={setStatusFilter}
          tier={tierFilter}
          onTier={setTierFilter}
          performance={performanceFilter}
          onPerformance={setPerformanceFilter}
          followUpsOnly={overdueFollowUpsOnly}
          onFollowUpsOnly={setOverdueFollowUpsOnly}
          blockedOnly={dispatchBlockedOnly}
          onBlockedOnly={setDispatchBlockedOnly}
          onClearAll={clearAllFilters}
          canExport={canExportList}
          onExport={handleExport}
          savedViews={savedViews}
          onApplyView={applySavedView}
          onDeleteView={(id) => void handleDeleteSavedView(id)}
          onOpenSaveView={() => setSaveViewOpen(true)}
          selectedIds={selectedIds}
          allPageSelected={allPageSelected}
          somePageSelected={somePageSelected}
          onToggleAll={toggleSelectAllPage}
          onToggleOne={toggleSelectOne}
          onClearSelection={() => setSelectedIds(new Set())}
          canEdit={can('drivers.edit')}
          bulkBusy={bulkStatusBusy}
          onBulkStatus={(next) => {
            if (next === 'Inactive') setBulkInactiveOpen(true);
            else void handleBulkStatusChange(next);
          }}
          onExportSelected={handleExportSelected}
          rows={paginatedDrivers}
          loading={loading}
          failed={rosterError && safeRoster.length === 0}
          partlyFailed={(rosterError && safeRoster.length > 0) || metricsEnrichError}
          retrying={rosterFetching}
          onRetry={() => {
            void refetchRoster();
            if (metricsEnrichError) void queryClient.invalidateQueries({ queryKey: ['driverMetrics'] });
          }}
          tierLoading={earningsPolicyLoading}
          carFor={carFor}
          carBusy={(id) => busyDriverId === id}
          onAssignCar={(id) => setAssignDriverId(id)}
          onUnassignCar={(id) => void handleUnassignVehicle(id)}
          renderFuelChip={(d) => <FuelOnPhoneChip info={onPhoneByDriver[d.id]} name={d.name} />}
          onOpen={openDriver}
          canRemove={can('workforce.remove')}
          onRemove={(id) => setDriverToRemove(id)}
          canCreate={can('drivers.create')}
          emptyActions={
            <>
              <WorkforceInvitePanel
                variant="button"
                serviceLine="rideshare"
                inviteButtonLabel="Invite driver"
                dialogTitle="Invite driver"
                dialogDescription="Create a code for your driver to enter in the Roam Driver app during onboarding."
                buttonClassName="rfd-btn rfd-btn-secondary w-full md:w-auto"
              />
              <button type="button" className="rfd-btn rfd-btn-primary w-full md:w-auto" onClick={() => setIsAddModalOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add driver
              </button>
            </>
          }
          total={filteredDrivers.length}
          page={currentPage}
          pageCount={totalPages}
          pageSize={rowsPerPage}
          onPageSize={(n) => {
            if (Number.isFinite(n) && n > 0) setRowsPerPage(n);
          }}
          onPrev={handlePrevPage}
          onNext={handleNextPage}
        />}
        </>
      )}

      <AddDriverModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onDriverAdded={handleDriverAdded}
      />

      {/* Save view (Stitch drivers_list_desktop_save_view_dialog / _phone) */}
      <ResponsiveDialog open={saveViewOpen} onOpenChange={setSaveViewOpen}>
        <ResponsiveDialogContent hideCloseButton className={DIALOG_CLS}>
          <ResponsiveDialogHeader className="gap-2 p-0 text-left">
            <ResponsiveDialogTitle className={DIALOG_TITLE_CLS} style={DIALOG_TITLE_STYLE}>
              Save view
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-[15px] text-[var(--rfd-body)] md:text-[17px]">
              Saves status, tier, performance, follow-ups due and search.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="mt-6 space-y-2">
            <label htmlFor="save-view-name" className="block text-[14px] font-semibold text-[var(--rfd-ink)] md:text-[15px]">
              View name
            </label>
            <input
              id="save-view-name"
              className="rfd-input px-4"
              value={saveViewName}
              onChange={(e) => setSaveViewName(e.target.value)}
              placeholder="e.g. At-risk Active"
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveCurrentView();
                }
              }}
            />
            <p className="text-[14px] text-[var(--rfd-body)]">Anyone in your fleet can use this view.</p>
          </div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" className="rfd-btn rfd-btn-secondary w-full sm:w-auto" onClick={() => setSaveViewOpen(false)}>
              Cancel
            </button>
            <button type="button" className="rfd-btn rfd-btn-primary w-full sm:w-auto" onClick={handleSaveCurrentView}>
              Save view
            </button>
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {/* Set inactive — asked first (Stitch drivers_list_desktop_bulk_selected_set_inactive_confirm / _phone) */}
      <ResponsiveDialog
        open={bulkInactiveOpen}
        onOpenChange={(open) => {
          if (!bulkStatusBusy) setBulkInactiveOpen(open);
        }}
      >
        <ResponsiveDialogContent hideCloseButton className={DIALOG_CLS}>
          <ResponsiveDialogHeader className="gap-2 p-0 text-left">
            <ResponsiveDialogTitle className={DIALOG_TITLE_CLS} style={DIALOG_TITLE_STYLE}>
              {bulkInactiveDrivers.length === 1
                ? 'Set 1 driver to Inactive?'
                : `Set ${bulkInactiveDrivers.length} drivers to Inactive?`}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-[15px] text-[var(--rfd-body)] md:text-[17px]">
              They stop getting trips.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ul className="rfd-panel mt-6 max-h-[40vh] divide-y divide-[var(--rfd-line)] overflow-y-auto px-5 py-2 md:divide-y-0 md:py-4">
            {bulkInactiveDrivers.map((d) => {
              const plate = carFor(d.id)?.plate;
              return (
                <li key={d.id} className="py-2.5 text-[15px] text-[var(--rfd-ink)] md:py-1.5 md:text-[16px]">
                  {d.name} ·{' '}
                  {plate ? (
                    <span className="font-semibold">{plate}</span>
                  ) : (
                    <span className="text-[var(--rfd-body)]">Unassigned</span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              className="rfd-btn rfd-btn-secondary w-full sm:w-auto"
              disabled={bulkStatusBusy}
              onClick={() => setBulkInactiveOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rfd-btn rfd-btn-danger w-full sm:w-auto"
              disabled={bulkStatusBusy || bulkInactiveDrivers.length === 0}
              onClick={() => {
                void handleBulkStatusChange('Inactive').then((ok) => {
                  if (ok) setBulkInactiveOpen(false);
                });
              }}
            >
              {bulkStatusBusy ? 'Setting inactive…' : 'Set inactive'}
            </button>
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {sharedDialogs}

    </div>
  );
}

export default DriversPage;

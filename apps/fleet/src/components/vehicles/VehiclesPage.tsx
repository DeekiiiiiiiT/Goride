import React, { useEffect, useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/api';
import { Trip } from '../../types/data';
import { Vehicle } from '../../types/vehicle'; // New Type
import { applyDriverAssignmentChange } from '../../utils/vehicleDriverAssignmentHistory';
import { VehicleListCard } from './add-vehicle/VehicleListCard';
import { VehicleDetail } from './VehicleDetail'; // New Component
import { DriverAssignmentModal } from './DriverAssignmentModal';
import { LogMaintenanceServiceDialog } from './LogMaintenanceServiceDialog';
import { AddVehicleFlow } from './add-vehicle/AddVehicleFlow';
import { useTrackingNow } from './tracking/trackingNow';
import { VehicleTrackerListChip } from './tracking/VehicleTrackerListChip';
import { VehicleThumb } from './add-vehicle/VehiclePicture';
import type { CatalogMaintenanceTaskOption, VehicleMaintenanceScheduleRowApi } from '../../types/maintenance';
import { catalogOptionsFromScheduleRows, scheduleRowsWithPackages } from '../../utils/maintenanceCatalogOptions';
import { Toaster, toast } from 'sonner';
import { 
  Loader2, 
  Search, 
  Plus,
  LayoutGrid,
  List,
  MoreVertical,
  Settings as SettingsIcon,
  Fuel,
  Wrench,
  AlertTriangle,
  UserPlus,
  FileText,
  Trash2,
  X,
  SlidersHorizontal,
  CloudOff,
  RefreshCw,
  Eye,
  Car,
} from 'lucide-react';
import { cn } from '../ui/utils';
import { primaryBtn, secondaryBtn } from '../dashboard/DashboardDriverTable';
import { useIsMobile } from '../ui/use-mobile';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { Avatar, AvatarFallback } from '../ui/avatar';
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "../ui/table";
import { Skeleton } from "../ui/skeleton";
import { ListSkeleton } from "../ui/LoadingSkeletons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { isSameDay, subDays } from "date-fns";
import { useVocab } from '../../utils/vocabulary';
import { usePermissions } from '../../hooks/usePermissions';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { vehicleMatchesLine, personMatchesServiceLine, type VehicleServiceLine } from '../../utils/vehicleServiceLines';
import { VehicleAssignmentSelect } from './VehicleAssignmentSelect';
import type { VehicleCatalogPendingRequest } from '../../types/vehicleCatalogPending';
import { isVehicleParked } from '../../utils/vehicleCatalogGate';
import { showCatalogGateToastIfApplicable } from '../../utils/catalogGateErrors';
import { useMyPendingCatalogRequests } from '../../hooks/useMyPendingCatalogRequests';
import { PendingCatalogRequestsDrawer } from './PendingCatalogRequestsDrawer';
import './look/vehiclePage.css';
import { ListChecks } from 'lucide-react';
import { BarIcon, NotOnPhone, PhoneActions, PhoneAlert, PhoneFixed, PhoneFooter, PhoneSearch } from '../phone/PhoneFrame';
import { PhoneActionSheet, type PhoneSheetAction } from '../drivers/look/PhoneActionSheet';

export function VehiclesPage({
  onNavigateToExpenseHub,
  onLogFuel,
}: {
  /** ⋯ → Log fuel: parent opens Fuel → Transaction Logs with the Log fuel pop-up for this car (the real save). */
  onLogFuel?: (vehicleId: string) => void;
  /** Expense Hub deep link — parent switches to Business Finance → Expenses for this vehicle. */
  onNavigateToExpenseHub?: (vehicleId: string) => void;
} = {}) {
  const { v } = useVocab();
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const { rideshareVisible, rushVisible, serviceLines: orgServiceLines } = useServiceLineScope();
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [phoneMenu, setPhoneMenu] = useState<{ id: string; onDetailPage: boolean } | null>(null);

  type VehicleLineTab = 'rideshare' | 'delivery';
  const availableLines = useMemo((): VehicleLineTab[] => {
    const lines: VehicleLineTab[] = [];
    if (rideshareVisible) lines.push('rideshare');
    if (rushVisible) lines.push('delivery');
    return lines.length ? lines : ['rideshare'];
  }, [rideshareVisible, rushVisible]);
  const showLineTabs = availableLines.length > 1;

  const readLineFromUrl = (): VehicleLineTab => {
    try {
      const raw = new URLSearchParams(window.location.search).get('line');
      if (raw === 'delivery' && availableLines.includes('delivery')) return 'delivery';
      if (raw === 'rideshare' && availableLines.includes('rideshare')) return 'rideshare';
    } catch {
      /* ignore */
    }
    return availableLines[0] ?? 'rideshare';
  };
  const [activeLineTab, setActiveLineTab] = useState<VehicleLineTab>(() => readLineFromUrl());

  useEffect(() => {
    if (!availableLines.includes(activeLineTab)) {
      setActiveLineTab(availableLines[0] ?? 'rideshare');
    }
  }, [availableLines, activeLineTab]);

  const activeServiceLine: VehicleServiceLine =
    activeLineTab === 'delivery' ? 'rush_delivery' : 'rideshare';

  const setLineTab = (next: VehicleLineTab) => {
    setActiveLineTab(next);
    try {
      const url = new URL(window.location.href);
      if (showLineTabs) url.searchParams.set('line', next);
      else url.searchParams.delete('line');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      /* ignore */
    }
  };
  
  // Navigation State
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);

  // Assignment State
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [vehicleToAssign, setVehicleToAssign] = useState<Vehicle | null>(null);
  const [assigningVehicleId, setAssigningVehicleId] = useState<string | null>(null);
  const [handoverVehicleId, setHandoverVehicleId] = useState<string | null>(null);
  const [handoverBusy, setHandoverBusy] = useState(false);

  // Action States
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [serviceCatalog, setServiceCatalog] = useState<CatalogMaintenanceTaskOption[]>([]);
  const [serviceOdo, setServiceOdo] = useState<number | undefined>(undefined);
  const [actionVehicleId, setActionVehicleId] = useState<string | null>(null);
  const [vehicleToDelete, setVehicleToDelete] = useState<string | null>(null); // Delete State

  // Filtering & View State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  // Stitch F16: the picture cards are the first view; the table stays one click away.
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Pending-catalog drawer (read-only queue surface). Triggered from the
  // banner, the filter pill, and the per-card warning.
  const [pendingDrawerOpen, setPendingDrawerOpen] = useState(false);

  // Phase 8: React Query for trips data
  const { data: trips = [], isLoading: tripsLoading } = useQuery({
    queryKey: ['trips'],
    queryFn: () => api.getTrips(),
    staleTime: 3 * 60 * 1000, // 3 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // Phase 8: React Query for vehicles (meta keeps 20k truncation honesty)
  const {
    data: vehiclesMeta,
    isLoading: vehiclesLoading,
    isError: vehiclesLoadError,
    refetch: refetchVehiclesMeta,
  } = useQuery({
    queryKey: ['vehicles', 'withMeta'],
    queryFn: () => api.getVehiclesWithMeta(),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 15 * 60 * 1000, // 15 minutes
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
  const manualVehicles = vehiclesMeta?.vehicles ?? [];
  // Roam Tracking: one read for the whole list, only when some car has a tracker.
  const anyTracker = manualVehicles.some((mv) => Boolean(mv.gpsTrackerId));
  const { answer: trackingNow } = useTrackingNow(anyTracker);
  const trackerNowById = useMemo(
    () => new Map((trackingNow?.vehicles ?? []).map((t) => [t.vehicleId, t] as const)),
    [trackingNow],
  );
  const vehiclesTruncated = Boolean(vehiclesMeta?.truncated);

  // Phase 8: React Query for vehicle metrics
  const { data: vehicleMetrics = [] } = useQuery({
    queryKey: ['vehicleMetrics'],
    queryFn: () => api.getVehicleMetrics(),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // Phase 8: React Query for drivers
  const { data: allDrivers = [] } = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api.getDrivers().catch(() => []),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // Centralised hook: window-focus refetch + conditional 12s polling while
  // any pending requests exist. See useMyPendingCatalogRequests for details.
  const { data: myCatalogPending } = useMyPendingCatalogRequests();

  const catalogPendingByFleetId = useMemo(() => {
    const m = new Map<string, VehicleCatalogPendingRequest>();
    for (const row of myCatalogPending?.items ?? []) {
      m.set(row.fleet_vehicle_id, row);
    }
    return m;
  }, [myCatalogPending]);

  // Transform Trips into Rich Vehicle Objects
  const vehicles: Vehicle[] = useMemo(() => {
    // 1. Group trips by Vehicle to calculate metrics
    const tripsByVehicle = new Map<string, Trip[]>();
    trips.forEach(t => {
        if (!t.vehicleId || t.vehicleId === 'unknown') return;
        if (!tripsByVehicle.has(t.vehicleId)) tripsByVehicle.set(t.vehicleId, []);
        tripsByVehicle.get(t.vehicleId)?.push(t);
    });

    // 2. Index Metrics by Vehicle ID / Plate
    const metricsMap = new Map<string, import('../../types/data').VehicleMetrics>();
    vehicleMetrics.forEach(m => {
        if (m.vehicleId) metricsMap.set(m.vehicleId, m);
        if (m.plateNumber) metricsMap.set(m.plateNumber, m);
    });

    return manualVehicles.map(vehicle => {
        const vTrips = tripsByVehicle.get(vehicle.id) || [];
        // Sort trips desc
        vTrips.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        const lastTrip = vTrips[0];
        
        // Find matching metric
        let metric = metricsMap.get(vehicle.id);
        if (!metric && vehicle.licensePlate) metric = metricsMap.get(vehicle.licensePlate);

        // Metrics Calculation
        let todayEarnings = 0;
        let totalEarnings = 0;
        let activeMinutesToday = 0;
        const today = new Date();

        vTrips.forEach(t => {
            // For InDrive trips with fee data, use true profit instead of full fare
            const effectiveAmount = (t.platform === 'InDrive' && t.indriveNetIncome != null) ? t.indriveNetIncome : t.amount;
            totalEarnings += effectiveAmount;
            const tDate = new Date(t.date);
            
            if (isSameDay(tDate, today)) {
                todayEarnings += effectiveAmount;
                activeMinutesToday += t.duration || 0;
            }
        });

        // Phase 5: Utilization from CSV (Preferred) or Trip Logs (Fallback)
        let utilizationRate = 0;
        if (metric && metric.onlineHours > 0) {
            utilizationRate = (metric.onTripHours / metric.onlineHours) * 100;
        } else {
            // Fallback: Active minutes today / 24h
            utilizationRate = Math.min((activeMinutesToday / (24 * 60)) * 100, 100);
        }
        
        const isInactive = lastTrip ? new Date(lastTrip.date) < subDays(today, 7) : true;
        // Parked vehicles (no catalog match yet) must NEVER be derived to
        // 'Active' client-side, even if recent trips exist (legacy data).
        const parked = isVehicleParked(vehicle);

        // Assignment SSOT = vehicle.currentDriverId only.
        // Never invent an assignee from last trip — that falsely puts one driver on many cars.
        return {
            ...vehicle,
            status: parked ? 'Inactive' : (isInactive ? 'Inactive' : 'Active'),
            currentDriverId: vehicle.currentDriverId || undefined,
            currentDriverName: vehicle.currentDriverName || undefined,
            metrics: {
                ...vehicle.metrics,
                todayEarnings: todayEarnings || vehicle.metrics?.todayEarnings || 0,
                utilizationRate: utilizationRate || vehicle.metrics?.utilizationRate || 0,
                totalLifetimeEarnings: totalEarnings || vehicle.metrics?.totalLifetimeEarnings || 0,
                // Add extended metrics for details view
                onlineHours: metric?.onlineHours,
                onTripHours: metric?.onTripHours,
                roiScore: metric?.roiScore,
                maintenanceStatus: metric?.maintenanceStatus
            }
        };
    });
  }, [trips, manualVehicles, vehicleMetrics]);

  // Apply Filters
  const filteredVehicles = useMemo(() => {
      return vehicles.filter(vehicle => {
          if (showLineTabs || rushVisible || rideshareVisible) {
            if (!vehicleMatchesLine(vehicle, activeServiceLine)) return false;
          }

          const matchesSearch = 
            vehicle.model.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (vehicle.make || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
            vehicle.licensePlate.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (vehicle.vin || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
            (vehicle.currentDriverName || '').toLowerCase().includes(searchQuery.toLowerCase());

          const matchesStatus =
            statusFilter === 'all'
              ? true
              : statusFilter === 'pending_catalog'
                ? isVehicleParked(vehicle)
                : vehicle.status.toLowerCase() === statusFilter;
          const matchesService = serviceFilter === 'all' || 
             (serviceFilter === 'attention' && vehicle.serviceStatus !== 'OK') ||
             (serviceFilter === 'ok' && vehicle.serviceStatus === 'OK');

          return matchesSearch && matchesStatus && matchesService;
      });
  }, [
    vehicles,
    searchQuery,
    statusFilter,
    serviceFilter,
    activeServiceLine,
    showLineTabs,
    rushVisible,
    rideshareVisible,
  ]);

  const parkedVehicles = useMemo(() => vehicles.filter(isVehicleParked), [vehicles]);
  const parkedVehicleCount = parkedVehicles.length;

  // Stitch Vehicles list: pager, phone filter sheet, filter chips.
  const isPhone = useIsMobile();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const vehiclesInLine = useMemo(
    () =>
      vehicles.filter(
        (veh) => !(showLineTabs || rushVisible || rideshareVisible) || vehicleMatchesLine(veh, activeServiceLine),
      ).length,
    [vehicles, showLineTabs, rushVisible, rideshareVisible, activeServiceLine],
  );
  const pageCount = Math.max(1, Math.ceil(filteredVehicles.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const pagedVehicles = filteredVehicles.slice(pageStart, pageStart + pageSize);
  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter, serviceFilter, activeLineTab]);
  /** What is switched on in the filter sheet (search has its own box). */
  const sheetFilterCount = Number(statusFilter !== 'all') + Number(serviceFilter !== 'all');
  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) + (serviceFilter !== 'all' ? 1 : 0) + (searchQuery.trim() ? 1 : 0);
  const clearAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setServiceFilter('all');
  };

  // Find Selected Vehicle
  const selectedVehicle = useMemo(() => 
    vehicles.find(v => v.id === selectedVehicleId), 
  [vehicles, selectedVehicleId]);

  const handleOpenAssignModal = (vehicleId: string) => {
    const vehicle = vehicles.find(v => v.id === vehicleId);
    if (vehicle) {
      setVehicleToAssign(vehicle);
      setIsAssignModalOpen(true);
    }
  };

  const assignableDrivers = useMemo(() => {
    const seen = new Set<string>();
    return allDrivers
      .filter((d: any) => personMatchesServiceLine(d, activeServiceLine))
      .map((d: any) => {
        const id = String(d.id || d.driverId || '').trim();
        const name = String(d.name || d.driverName || '').trim() || 'Unknown';
        return { id, name };
      })
      .filter((d) => {
        if (!d.id || seen.has(d.id)) return false;
        seen.add(d.id);
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allDrivers, activeServiceLine]);

  const personLabel = activeLineTab === 'delivery' ? 'Courier' : 'Driver';

  const handleUnassignDriver = async (vehicleId: string) => {
    const vehicleToUpdate = manualVehicles.find((v) => v.id === vehicleId);
    if (!vehicleToUpdate) return;

    if (isVehicleParked(vehicleToUpdate)) {
      toast.warning('Vehicle is parked', {
        description: 'This vehicle is pending catalog approval and cannot change assignment yet.',
      });
      return;
    }

    if (!vehicleToUpdate.currentDriverId) return;

    const custody = vehicleToUpdate.custodyStatus;
    if (custody === 'handed_over' || custody === 'in_custody') {
      const ok = window.confirm(
        custody === 'in_custody'
          ? 'This vehicle is in the driver’s custody. Unassigning clears custody and they must go through hand-over again. Continue?'
          : 'This vehicle was marked handed over. Unassigning clears custody. Continue?',
      );
      if (!ok) return;
    }

    setAssigningVehicleId(vehicleId);
    try {
      await api.saveVehicle({
        ...vehicleToUpdate,
        currentDriverId: '',
        currentDriverName: '',
        custodyStatus: 'none',
        handedOverAt: undefined,
        handedOverBy: undefined,
        custodyConfirmedAt: undefined,
        custodyConfirmedBy: undefined,
        driverAssignmentHistory: applyDriverAssignmentChange(vehicleToUpdate, null, ''),
      });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success(`${personLabel} unassigned`);
    } catch (error) {
      console.error('Failed to unassign driver', error);
      const handled = showCatalogGateToastIfApplicable(error);
      if (!handled) {
        toast.error('Failed to unassign', {
          description: 'The change could not be saved to the server.',
        });
      }
    } finally {
      setAssigningVehicleId(null);
    }
  };

  const handleAssignDriver = async (vehicleId: string, driverId: string) => {
    // 1. Find driver details
    const driver = allDrivers.find(d => (d.id === driverId) || (d.driverId === driverId));
    const driverName = driver ? (driver.name || driver.driverName) : 'Unknown Driver';

    // Step 2.2: Warn if the passed ID differs from the native Roam ID
    if (driver && driver.id !== driverId) {
      console.warn(`[VehiclesPage] handleAssignDriver: Resolved native Roam ID "${driver.id}" from passed ID "${driverId}" — using native ID for currentDriverId`);
    }

    // Find the vehicle to update
    const vehicleToUpdate = manualVehicles.find(v => v.id === vehicleId);
    if (!vehicleToUpdate) {
        console.error("Vehicle not found for assignment");
        return;
    }

    const resolvedDriverId = driver?.id || driverId;

    // Reactivate to Active only if the vehicle has been catalog-matched.
    // Parked vehicles are blocked server-side; we mirror that here for clarity.
    const parked = isVehicleParked(vehicleToUpdate);
    if (parked) {
      toast.warning("Vehicle is parked", {
        description: "This vehicle is pending catalog approval and cannot be assigned a driver yet.",
      });
      return;
    }

    if (String(vehicleToUpdate.currentDriverId || '') === String(resolvedDriverId)) {
      setIsAssignModalOpen(false);
      return;
    }

    // One driver ↔ one vehicle: release them from any other car before saving.
    const previousVehicles = manualVehicles.filter((v) => {
      if (v.id === vehicleId || !v.currentDriverId) return false;
      const assigned = String(v.currentDriverId);
      return (
        assigned === resolvedDriverId ||
        assigned === driverId ||
        (driver?.driverId != null && assigned === String(driver.driverId))
      );
    });

    const updatedVehicle = {
        ...vehicleToUpdate,
        currentDriverId: resolvedDriverId,
        currentDriverName: driverName,
        custodyStatus: 'assigned',
        handedOverAt: undefined,
        handedOverBy: undefined,
        custodyConfirmedAt: undefined,
        custodyConfirmedBy: undefined,
        status: 'Active' as const, // Reactivate vehicle on assignment
        driverAssignmentHistory: applyDriverAssignmentChange(
          vehicleToUpdate,
          resolvedDriverId,
          driverName,
        ),
    };

    setAssigningVehicleId(vehicleId);
    try {
        for (const other of previousVehicles) {
          await api.saveVehicle({
            ...other,
            currentDriverId: '',
            currentDriverName: '',
            custodyStatus: 'none',
            handedOverAt: undefined,
            handedOverBy: undefined,
            custodyConfirmedAt: undefined,
            custodyConfirmedBy: undefined,
            driverAssignmentHistory: applyDriverAssignmentChange(other, null, ''),
          });
        }

        // Persist the new exclusive assignment
        await api.saveVehicle(updatedVehicle);
        
        console.log(`Assigned driver ${resolvedDriverId} (${driverName}) to vehicle ${vehicleId} [passed ID: ${driverId}]`);
        
        // Phase 8: Invalidate cache after vehicle update
        queryClient.invalidateQueries({ queryKey: ['vehicles'] });
        
        toast.success("Driver assigned successfully", {
            description: previousVehicles.length
              ? `${driverName} moved to this vehicle (released from ${previousVehicles.length} other).`
              : `${driverName} is now assigned to the vehicle.`
        });
        
        setIsAssignModalOpen(false);
    } catch (error) {
        console.error("Failed to save driver assignment", error);
        const handled = showCatalogGateToastIfApplicable(error);
        if (!handled) {
          toast.error("Failed to save assignment", {
              description: "The change could not be saved to the server."
          });
        }
    } finally {
        setAssigningVehicleId(null);
    }
  };

  const handleInlineAssignmentChange = async (vehicleId: string, nextDriverId: string | null) => {
    if (!nextDriverId) {
      await handleUnassignDriver(vehicleId);
      return;
    }
    await handleAssignDriver(vehicleId, nextDriverId);
  };

  const canMarkHandedOver = (vehicle: Vehicle) =>
    Boolean(vehicle.currentDriverId) &&
    (vehicle.custodyStatus === 'assigned' ||
      !vehicle.custodyStatus ||
      vehicle.custodyStatus === 'none');

  const confirmListHandOver = async () => {
    if (!handoverVehicleId) return;
    const vehicle = manualVehicles.find((v) => v.id === handoverVehicleId);
    if (!vehicle) return;
    setHandoverBusy(true);
    try {
      await api.handOverVehicle(vehicle.id);
      await queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success('Marked as handed over', {
        description: `${vehicle.year} ${vehicle.make} ${vehicle.model} → ${vehicle.currentDriverName || 'driver'}`,
      });
      setHandoverVehicleId(null);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to mark handed over');
    } finally {
      setHandoverBusy(false);
    }
  };

  const handoverTarget = useMemo(
    () => manualVehicles.find((v) => v.id === handoverVehicleId) ?? null,
    [manualVehicles, handoverVehicleId],
  );

  const handleLogService = async (id: string) => {
    setActionVehicleId(id);
    try {
      const sch = await api.getMaintenanceSchedule(id);
      setServiceCatalog(catalogOptionsFromScheduleRows(scheduleRowsWithPackages(sch)));
      const v = vehicles.find((x: Vehicle) => x.id === id);
      const odo = Number((v as { odometer?: number } | undefined)?.odometer);
      setServiceOdo(Number.isFinite(odo) ? odo : undefined);
    } catch {
      setServiceCatalog([]);
      setServiceOdo(undefined);
    }
    setIsServiceModalOpen(true);
  };

  // Log fuel uses the Fuel section's own Log fuel pop-up, so the fill really saves (the old form here only showed a toast).
  const handleAddFuel = (id: string) => onLogFuel?.(id);

  const confirmDelete = async () => {
    if (!vehicleToDelete) return;
    try {
        await api.deleteVehicle(vehicleToDelete);
        
        // Phase 8: Invalidate cache after vehicle deletion
        queryClient.invalidateQueries({ queryKey: ['vehicles'] });
        
        if (selectedVehicleId === vehicleToDelete) setSelectedVehicleId(null);
        toast.success("Vehicle deleted successfully");
    } catch (error) {
        console.error("Failed to delete vehicle", error);
        toast.error("Failed to delete vehicle");
    } finally {
        setVehicleToDelete(null);
    }
  };

  const handleVehicleAdded = (vehicle: Vehicle) => {
    // Phase 8: Invalidate cache after vehicle addition
    queryClient.invalidateQueries({ queryKey: ['vehicles'] });
  };

  const handleVehicleUpdate = (updatedVehicle: Vehicle) => {
    queryClient.setQueryData(['vehicles', 'withMeta'], (prev: unknown) => {
      if (!prev || typeof prev !== 'object' || !('vehicles' in prev)) return prev;
      const meta = prev as { vehicles: Vehicle[]; truncated?: boolean };
      return {
        ...meta,
        vehicles: meta.vehicles.map((v) =>
          v.id === updatedVehicle.id ? { ...v, ...updatedVehicle } : v,
        ),
      };
    });
    queryClient.invalidateQueries({ queryKey: ['vehicles'] });
  };

  const renderVehicleMenu = (vehicle: Vehicle, onDetailPage = false) => {
    const parked = isVehicleParked(vehicle);
    const name = `${vehicle.year} ${vehicle.make} ${vehicle.model} ${vehicle.licensePlate}`;
    if (isPhone) {
      return onDetailPage ? (
        <BarIcon label={`More actions for ${name}`} icon={MoreVertical} aria-haspopup="dialog" onClick={() => setPhoneMenu({ id: vehicle.id, onDetailPage })} />
      ) : (
        <button
          type="button"
          aria-label={`More actions for ${name}`}
          aria-haspopup="dialog"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-600"
          onClick={() => setPhoneMenu({ id: vehicle.id, onDetailPage })}
        >
          <MoreVertical className="h-5 w-5" aria-hidden />
        </button>
      );
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`More actions for ${name}`}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-slate-600 transition hover:bg-slate-50"
          >
            <MoreVertical className="h-4 w-4" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[260px] rounded-3xl p-2">
          {onDetailPage ? null : (
            <DropdownMenuItem className="min-h-[44px] rounded-xl" onClick={() => setSelectedVehicleId(vehicle.id)}>
              <Eye className="mr-2 h-[18px] w-[18px]" /> View details
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="min-h-[44px] rounded-xl"
            onClick={() => handleOpenAssignModal(vehicle.id)}
            disabled={parked}
          >
            <UserPlus className="mr-2 h-[18px] w-[18px]" /> {activeLineTab === 'delivery' ? 'Assign courier' : 'Assign driver'}
          </DropdownMenuItem>
          {canMarkHandedOver(vehicle) ? (
            <DropdownMenuItem
              className="min-h-[44px] rounded-xl"
              onClick={() => setHandoverVehicleId(vehicle.id)}
              disabled={parked || handoverBusy}
            >
              <ListChecks className="mr-2 h-[18px] w-[18px]" /> Mark handed over
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-h-[44px] rounded-xl" onClick={() => handleLogService(vehicle.id)} disabled={parked}>
            <Wrench className="mr-2 h-[18px] w-[18px]" /> Log service
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-[44px] rounded-xl" onClick={() => handleAddFuel(vehicle.id)} disabled={parked || !onLogFuel}>
            <Fuel className="mr-2 h-[18px] w-[18px]" /> Log fuel
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => setVehicleToDelete(vehicle.id)}
            className="min-h-[44px] rounded-xl text-[#be123c] focus:bg-rose-50 focus:text-[#be123c]"
            disabled={!can('vehicles.delete')}
          >
            <Trash2 className="mr-2 h-[18px] w-[18px]" /> Delete vehicle
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  /** Phone: the same actions as the ⋯ menu, in a sheet from the bottom. */
  const phoneMenuCar = phoneMenu ? vehicles.find((x) => x.id === phoneMenu.id) ?? null : null;
  const phoneMenuActions = (vehicle: Vehicle): PhoneSheetAction[] => {
    const parked = isVehicleParked(vehicle);
    return [
      ...(phoneMenu?.onDetailPage
        ? []
        : [{ key: 'view', label: 'View details', icon: <Eye className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => setSelectedVehicleId(vehicle.id) }]),
      { key: 'assign', label: activeLineTab === 'delivery' ? 'Assign courier' : 'Assign driver', icon: <UserPlus className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', disabled: parked, onSelect: () => handleOpenAssignModal(vehicle.id) },
      ...(canMarkHandedOver(vehicle)
        ? [{ key: 'handover', label: 'Mark handed over', icon: <ListChecks className="h-5 w-5" />, tint: 'bg-emerald-100 text-emerald-700', disabled: parked || handoverBusy, onSelect: () => setHandoverVehicleId(vehicle.id) }]
        : []),
      { key: 'service', label: 'Log service', icon: <Wrench className="h-5 w-5" />, tint: 'bg-violet-100 text-violet-700', disabled: parked, onSelect: () => void handleLogService(vehicle.id) },
      { key: 'fuel', label: 'Log fuel', icon: <Fuel className="h-5 w-5" />, tint: 'bg-amber-100 text-amber-700', disabled: parked || !onLogFuel, onSelect: () => handleAddFuel(vehicle.id) },
      { key: 'delete', label: 'Delete vehicle', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true, disabled: !can('vehicles.delete'), onSelect: () => setVehicleToDelete(vehicle.id) },
    ];
  };

  /** Log service shows the car's name and plate. */
  const serviceCar = actionVehicleId ? vehicles.find((x) => x.id === actionVehicleId) ?? null : null;

  // Add a vehicle opens as a focused page in place of the list (Stitch F1–F11).
  if (isAddModalOpen) {
    return (
      <AddVehicleFlow
        onClose={() => setIsAddModalOpen(false)}
        onVehicleAdded={handleVehicleAdded}
        onGoToVehicle={(vehicleId) => {
          setIsAddModalOpen(false);
          setSelectedVehicleId(vehicleId);
        }}
        existingVehicles={manualVehicles}
        defaultServiceLines={[activeServiceLine]}
        orgServiceLines={orgServiceLines.filter(
          (l): l is VehicleServiceLine => l === 'rideshare' || l === 'rush_delivery',
        )}
      />
    );
  }

  return (
    <>
      {selectedVehicle ? (
        <VehicleDetail
            vehicle={selectedVehicle}
            trips={trips}
            onBack={() => setSelectedVehicleId(null)}
            onAssignDriver={() => handleOpenAssignModal(selectedVehicle.id)}
            onUpdate={handleVehicleUpdate}
            onNavigateToExpenseHub={onNavigateToExpenseHub}
            headerMenu={renderVehicleMenu(selectedVehicle, true)}
        />
      ) : (
        <div className="mx-auto w-full max-w-[1200px] space-y-6 animate-in fade-in duration-500">

          {/* --- HEADER (Stitch Vehicles 1) --- */}
          <div className="flex flex-col gap-4 max-md:hidden md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <h1 className=" text-[28px] font-extrabold tracking-tight text-slate-900 md:text-[36px] dark:text-slate-50">
                {v('vehiclesPageTitle')}
              </h1>
              <p className="mt-1 text-[15px] text-slate-500">Your cars, who drives them and what needs a look.</p>
            </div>
            {can('vehicles.create') && (
              <PhoneFooter>
              <div className="flex gap-3 max-md:w-full md:justify-end">
                <button type="button" className={cn(primaryBtn, 'max-md:flex-1')} onClick={() => setIsAddModalOpen(true)}>
                  <Plus className="h-5 w-5" aria-hidden /> Add vehicle
                </button>
              </div>
              </PhoneFooter>
            )}
          </div>

          {showLineTabs ? (
            <PhoneFixed>
            <div
              role="tablist"
              aria-label="Service line"
              className="grid grid-cols-2 rounded-full bg-white p-1 ring-1 ring-[#e9ecf5] md:inline-grid md:w-[300px]"
            >
              {availableLines.map((line) => {
                const selected = activeLineTab === line;
                return (
                  <button
                    key={line}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setLineTab(line)}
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
            </PhoneFixed>
          ) : null}

          {vehiclesTruncated && (
            <PhoneAlert id="vehicles-cut" title="Showing the first 20,000 vehicles" body="Contact support if your fleet is bigger than this.">
            <div className="rounded-3xl bg-amber-50 px-5 py-4 text-sm text-amber-900 ring-1 ring-amber-200">
              Showing the first 20,000 vehicles — contact support if your fleet is bigger than this.
            </div>
            </PhoneAlert>
          )}

          {parkedVehicleCount > 0 && (
            <PhoneAlert
              id="vehicles-waiting"
              tone="warning"
              title={`${parkedVehicleCount} ${parkedVehicleCount === 1 ? 'vehicle is' : 'vehicles are'} waiting for Roam to check`}
              body="Parked until Roam approves the motor type. No driver, fuel or trips in the meantime."
              actionLabel="View waiting requests"
              onAction={() => setPendingDrawerOpen(true)}
            >
            <div className="rounded-3xl bg-[#fef3c7] p-5 ring-1 ring-amber-200">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                <div className="flex flex-1 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100">
                    <AlertTriangle className="h-5 w-5 text-amber-700" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[17px] font-bold text-slate-900">
                      {parkedVehicleCount} {parkedVehicleCount === 1 ? 'vehicle is' : 'vehicles are'} waiting for Roam to check
                    </p>
                    <p className="mt-1 text-sm text-amber-950/80">
                      {parkedVehicleCount === 1 && parkedVehicles[0]
                        ? `${parkedVehicles[0].make} ${parkedVehicles[0].model} ${parkedVehicles[0].licensePlate} is parked until Roam approves its motor type. It can't be assigned, fuelled or driven in the meantime.`
                        : "These cars are parked until Roam approves their motor type. They can't be assigned, fuelled or driven in the meantime."}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {["Can't assign driver", "Can't log fuel", "Can't record trips"].map((c) => (
                        <span key={c} className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-[12px] font-medium text-amber-800">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row lg:shrink-0">
                  <button type="button" className={cn(secondaryBtn, 'min-h-[44px] max-md:min-h-[48px]')} onClick={() => setPendingDrawerOpen(true)}>
                    <ListChecks className="h-4 w-4" aria-hidden /> View waiting requests
                  </button>
                  <button type="button" className={cn(secondaryBtn, 'min-h-[44px] max-md:min-h-[48px]')} onClick={() => setStatusFilter('pending_catalog')}>
                    Review parked
                  </button>
                </div>
              </div>
            </div>
            </PhoneAlert>
          )}

          {/* --- TOOLBAR --- */}
          <PhoneSearch value={searchQuery} onChange={setSearchQuery} label="Search vehicles" />
          <PhoneActions>
            <BarIcon label={sheetFilterCount ? `Filters (${sheetFilterCount})` : 'Filters'} icon={SlidersHorizontal} dot={sheetFilterCount > 0} aria-haspopup="dialog" onClick={() => setFiltersSheetOpen(true)} />
          </PhoneActions>
          <div className={cn('rounded-3xl bg-white p-4 ring-1 ring-[#e9ecf5] max-md:hidden md:p-5 dark:bg-slate-900')}>
            <div className="flex flex-col gap-3 max-md:hidden lg:flex-row lg:items-center">
              <div className="relative w-full lg:w-[300px]">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <Input
                  aria-label="Search vehicles"
                  placeholder={activeLineTab === 'delivery' ? 'Search plate, VIN or courier' : 'Search plate, VIN or driver'}
                  className="h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-11 pr-12 text-[15px]"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    onClick={() => setSearchQuery('')}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2 max-md:hidden">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger
                    className={cn(filterPill, statusFilter !== 'all' && filterPillOn, 'w-auto min-w-[140px]')}
                    aria-label="Filter by status"
                  >
                    <SelectValue placeholder="All status" />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.value === 'pending_catalog' ? `${o.label} (${parkedVehicleCount})` : o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={serviceFilter} onValueChange={setServiceFilter}>
                  <SelectTrigger
                    className={cn(filterPill, serviceFilter !== 'all' && filterPillOn, 'w-auto min-w-[140px]')}
                    aria-label="Filter by health"
                  >
                    <SelectValue placeholder="All health" />
                  </SelectTrigger>
                  <SelectContent>
                    {HEALTH_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-1 self-start rounded-full bg-slate-100 p-1 max-md:hidden lg:ml-auto lg:self-auto" role="group" aria-label="View">
                {([['grid', 'Cards', LayoutGrid], ['list', 'Table', List]] as const).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={viewMode === mode}
                    onClick={() => setViewMode(mode)}
                    className={cn(
                      'inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-sm font-semibold transition',
                      viewMode === mode ? 'bg-[#e0e7ff] text-indigo-700' : 'text-slate-600 hover:bg-white',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden /> {label}
                  </button>
                ))}
              </div>
            </div>

            {activeFilterCount > 0 ? (
              <div className="flex flex-wrap items-center gap-2 md:mt-3 md:border-t md:border-[#eef0f6] md:pt-3">
                {statusFilter !== 'all' ? (
                  <FilterChip label={`Status: ${optionLabel(STATUS_OPTIONS, statusFilter)}`} onClear={() => setStatusFilter('all')} />
                ) : null}
                {serviceFilter !== 'all' ? (
                  <FilterChip label={`Health: ${optionLabel(HEALTH_OPTIONS, serviceFilter)}`} onClear={() => setServiceFilter('all')} />
                ) : null}
                {searchQuery.trim() ? (
                  <FilterChip label={`Search: ${searchQuery.trim()}`} onClear={() => setSearchQuery('')} />
                ) : null}
                <button
                  type="button"
                  className="min-h-[44px] rounded-full px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                  onClick={clearAllFilters}
                >
                  Clear all filters
                </button>
              </div>
            ) : null}
          </div>

          {/* --- CONTENT --- */}
          {vehiclesLoadError ? (
            <StateCard
              tone="rose"
              icon={<CloudOff className="h-7 w-7" aria-hidden />}
              title="Couldn't load vehicles — Try again"
              body="Nothing in your fleet has changed."
            >
              <button type="button" className={secondaryBtn} onClick={() => void refetchVehiclesMeta()}>
                <RefreshCw className="h-4 w-4" aria-hidden /> Try again
              </button>
              
            </StateCard>
          ) : tripsLoading || (vehiclesLoading && filteredVehicles.length === 0) ? (
            <div aria-busy="true">
              <p className="mb-3 flex items-center gap-2 text-sm text-slate-500" role="status" aria-live="polite">
                Loading vehicles…
              </p>
              {viewMode === 'grid' ? (
                <div className="grid w-full grid-cols-1 gap-6 max-md:gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Skeleton key={i} className="h-[380px] max-md:h-[92px] w-full rounded-3xl" />
                  ))}
                </div>
              ) : (
                <ListSkeleton rows={6} itemClassName="h-[76px]" />
              )}
            </div>
          ) : filteredVehicles.length > 0 ? (
            <>
              {statusFilter === 'pending_catalog' && parkedVehicleCount > 0 && !isPhone && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-3xl bg-amber-50 px-5 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                  <span>
                    Showing {parkedVehicleCount} vehicle{parkedVehicleCount === 1 ? '' : 's'} waiting for Roam to check.
                  </span>
                  <button type="button" className={cn(secondaryBtn, 'min-h-[44px]')} onClick={() => setPendingDrawerOpen(true)}>
                    <ListChecks className="h-4 w-4" aria-hidden /> View requests
                  </button>
                </div>
              )}
              {viewMode === 'grid' || isPhone ? (
                <div className="grid w-full grid-cols-1 gap-6 max-md:gap-2.5 md:grid-cols-2 lg:grid-cols-3" data-testid="vehicle-grid">
                  {pagedVehicles.map((vehicle) => {
                    const parked = isVehicleParked(vehicle);
                    return (
                      <VehicleListCard
                        key={vehicle.id}
                        vehicle={vehicle}
                        onOpen={(id) => setSelectedVehicleId(id)}
                        onDelete={(id) => setVehicleToDelete(id)}
                        trackerChip={<VehicleTrackerListChip now={trackerNowById.get(vehicle.id)} />}
                        badge={
                          parked ? (
                            <span className="inline-flex items-center rounded-full bg-[#fffbeb] px-2.5 py-1 text-[12px] font-medium text-[#b45309] dark:bg-[#451a03] dark:text-[#fbbf24]">
                              Waiting for Roam to check
                            </span>
                          ) : null
                        }
                        driverRow={isPhone ? vehicleDriverText(vehicle, personLabel) : <VehicleDriverLine vehicle={vehicle} personLabel={personLabel} />}
                        menu={renderVehicleMenu(vehicle)}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-hidden rounded-3xl bg-white ring-1 ring-[#e9ecf5] dark:bg-slate-900">
                  <Table>
                    <TableHeader className="bg-[#f5f6fe]">
                      <TableRow className="border-[#f0f2f8]">
                        <TableHead className="w-[300px] pl-6 text-[12px] font-semibold text-slate-500">Vehicle</TableHead>
                        <TableHead className="text-[12px] font-semibold text-slate-500">Status</TableHead>
                        <TableHead className="text-[12px] font-semibold text-slate-500">Plate</TableHead>
                        <TableHead className="text-[12px] font-semibold text-slate-500">Assignment</TableHead>
                        <TableHead className="min-w-[140px] text-[12px] font-semibold text-slate-500">Hand-over</TableHead>
                        <TableHead className="pr-6 text-right text-[12px] font-semibold text-slate-500">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedVehicles.map((vehicle) => {
                        const parked = isVehicleParked(vehicle);
                        const cp = catalogPendingByFleetId.get(vehicle.id);
                        const active = vehicle.status === 'Active';
                        return (
                          <TableRow key={vehicle.id} className="h-[76px] border-[#f0f2f8] hover:bg-slate-50/60">
                            <TableCell className="pl-6">
                              <div className="flex items-center gap-4">
                                <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-xl bg-[#eff4ff]">
                                  <VehicleThumb picture={vehicle.picture} />
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-[15px] font-bold text-slate-900 dark:text-slate-100">
                                    {vehicle.year} {vehicle.make} {vehicle.model}
                                  </p>
                                  <p className="truncate text-[13px] text-slate-500">
                                    {[vehicle.year, vehicle.bodyType].filter(Boolean).join(' · ')}
                                  </p>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={cn(
                                    'inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold',
                                    active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
                                  )}
                                >
                                  {vehicle.status || 'Inactive'}
                                </span>
                                {parked ? (
                                  <span
                                    className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-[12px] font-medium text-amber-800"
                                    title={
                                      cp?.status === 'needs_info'
                                        ? 'Roam asked for more information before approving the motor type.'
                                        : 'This car is parked until Roam approves its motor type.'
                                    }
                                  >
                                    {cp?.status === 'needs_info' ? 'Roam needs more info' : 'Waiting for Roam to check'}
                                  </span>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-[#e5eeff] px-1.5 py-0.5 text-[13px] font-bold tabular-nums text-slate-900">
                                  {vehicle.licensePlate}
                                </span>
                                <VehicleTrackerListChip now={trackerNowById.get(vehicle.id)} />
                              </div>
                            </TableCell>
                            <TableCell>
                              <VehicleAssignmentSelect
                                valueDriverId={vehicle.currentDriverId}
                                valueDriverName={vehicle.currentDriverName}
                                drivers={assignableDrivers}
                                disabled={parked}
                                busy={assigningVehicleId === vehicle.id}
                                personLabel={personLabel}
                                onChange={(nextId) => void handleInlineAssignmentChange(vehicle.id, nextId)}
                              />
                            </TableCell>
                            <TableCell>
                              {canMarkHandedOver(vehicle) ? (
                                <button
                                  type="button"
                                  className={cn(secondaryBtn, 'min-h-[44px] whitespace-nowrap px-4 text-sm')}
                                  disabled={parked || handoverBusy}
                                  onClick={() => setHandoverVehicleId(vehicle.id)}
                                >
                                  Mark handed over
                                </button>
                              ) : vehicle.currentDriverId && vehicle.custodyStatus === 'handed_over' ? (
                                <span className="text-[13px] font-medium text-amber-700">Waiting for driver confirm</span>
                              ) : vehicle.currentDriverId && vehicle.custodyStatus === 'in_custody' ? (
                                <span className="text-[13px] font-medium text-emerald-700">In custody</span>
                              ) : (
                                <span className="text-[13px] text-slate-400">—</span>
                              )}
                            </TableCell>
                            <TableCell className="pr-6">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  className={cn(secondaryBtn, 'min-h-[44px] px-4 text-sm')}
                                  onClick={() => setSelectedVehicleId(vehicle.id)}
                                >
                                  <Eye className="h-4 w-4" aria-hidden /> Open
                                </button>
                                {renderVehicleMenu(vehicle)}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          ) : vehiclesInLine === 0 ? (
            <StateCard
              tone="indigo"
              icon={<Car className="h-7 w-7" aria-hidden />}
              title="No vehicles yet"
              body="Add your first car with Add vehicle above. You can also decode a frame number to match a car to Roam's list."
            >
              {can('vehicles.create') ? (
                <button type="button" className={primaryBtn} onClick={() => setIsAddModalOpen(true)}>
                  <Plus className="h-5 w-5" aria-hidden /> Add vehicle
                </button>
              ) : null}
            </StateCard>
          ) : (
            <StateCard
              tone="indigo"
              icon={<Search className="h-7 w-7" aria-hidden />}
              title={searchQuery.trim() ? `No vehicles match "${searchQuery.trim()}"` : 'No vehicles match these filters'}
              body="Check the spelling, or clear the search and filters."
            >
              {searchQuery.trim() ? (
                <button type="button" className={secondaryBtn} onClick={() => setSearchQuery('')}>
                  Clear search
                </button>
              ) : null}
              <button type="button" className={secondaryBtn} onClick={clearAllFilters}>
                Clear all filters
              </button>
            </StateCard>
          )}

          {/* --- PAGER --- */}
          {!vehiclesLoadError && !(isPhone && pageCount <= 1) ? (
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <p className="text-[13px] text-slate-500">
                {tripsLoading || vehiclesLoading
                  ? 'Showing — of —'
                  : filteredVehicles.length === 0
                    ? 'Showing 0 of 0'
                    : `Showing ${pageStart + 1}–${pageStart + pagedVehicles.length} of ${filteredVehicles.length} ${filteredVehicles.length === 1 ? 'vehicle' : 'vehicles'}`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-slate-500 max-md:hidden">Rows per page</span>
                <Select value={String(pageSize)} onValueChange={(val) => { setPageSize(Number(val)); setPage(1); }}>
                  <SelectTrigger className="h-11 data-[size=default]:h-11 w-[76px] rounded-[14px] border-[1.5px] border-[#d7dbe8] max-md:hidden" aria-label="Rows per page">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 20, 50].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="px-1 text-[13px] text-slate-500">Page {currentPage} of {pageCount}</span>
                <button type="button" className={cn(secondaryBtn, 'max-md:hidden')} disabled={currentPage <= 1} onClick={() => setPage(1)}>
                  First
                </button>
                <button type="button" className={secondaryBtn} disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
                  Previous
                </button>
                <button type="button" className={secondaryBtn} disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <DriverAssignmentModal 
        isOpen={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        vehicle={vehicleToAssign}
        trips={trips}
        allDrivers={allDrivers}
        serviceLine={activeServiceLine}
        onAssign={handleAssignDriver}
      />

      {actionVehicleId ? (
        <LogMaintenanceServiceDialog
          open={isServiceModalOpen}
          onOpenChange={setIsServiceModalOpen}
          vehicleId={actionVehicleId}
          onLinkCar={() => {
            // "Link this car" (powertrain job fit): open the car's page, where it's linked to its model.
            setIsServiceModalOpen(false);
            setSelectedVehicleId(actionVehicleId);
          }}
          catalogTemplates={serviceCatalog}
          defaultOdo={serviceOdo}
          vehicleStrip={serviceCar ? { vehicleLabel: [serviceCar.make, serviceCar.model, serviceCar.year ? `(${serviceCar.year})` : '', serviceCar.licensePlate].filter(Boolean).join(' ') || 'This car', odometerKm: serviceOdo ?? null } : undefined}
          onSaved={() => {
            setIsServiceModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ['vehicles'] });
          }}
        />
      ) : null}

      <PhoneActionSheet
        open={phoneMenuCar !== null}
        onOpenChange={(open) => { if (!open) setPhoneMenu(null); }}
        title={phoneMenuCar ? `${phoneMenuCar.make} ${phoneMenuCar.model} · ${phoneMenuCar.licensePlate}` : 'Vehicle'}
        actions={phoneMenuCar ? phoneMenuActions(phoneMenuCar) : []}
      />

      <PendingCatalogRequestsDrawer
        open={pendingDrawerOpen}
        onOpenChange={setPendingDrawerOpen}
        onOpenVehicle={(fleetVehicleId) => {
          setSelectedVehicleId(fleetVehicleId);
          setPendingDrawerOpen(false);
        }}
      />

      <ResponsiveDialog open={filtersSheetOpen} onOpenChange={setFiltersSheetOpen}>
        <ResponsiveDialogContent className="rvd sm:max-w-md">
          <ResponsiveDialogHeader className="max-md:px-0">
            <ResponsiveDialogTitle>Filters</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="max-md:sr-only">Show only the vehicles you need.</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="space-y-5 pt-2">
            {([
              ['Status', STATUS_OPTIONS, statusFilter, setStatusFilter],
              ['Health', HEALTH_OPTIONS, serviceFilter, setServiceFilter],
            ] as const).map(([title, options, value, set]) => (
              <fieldset key={title}>
                <legend className="mb-2 text-sm font-semibold text-slate-900">{title}</legend>
                <div className="space-y-1">
                  {options.map((o) => (
                    <label
                      key={o.value}
                      className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-2xl px-3 text-[15px] text-slate-800 hover:bg-slate-50"
                    >
                      {o.value === 'pending_catalog' ? `${o.label} (${parkedVehicleCount})` : o.label}
                      <input
                        type="radio"
                        name={`veh-filter-${title}`}
                        className="h-5 w-5 accent-indigo-600"
                        checked={value === o.value}
                        onChange={() => set(o.value)}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="flex gap-3 pb-2 max-md:sticky max-md:bottom-0 max-md:bg-white max-md:pt-3">
              <button type="button" className={cn(secondaryBtn, 'flex-1')} onClick={clearAllFilters}>
                Clear all
              </button>
              <button type="button" className={cn(primaryBtn, 'flex-1')} onClick={() => setFiltersSheetOpen(false)}>
                Show {filteredVehicles.length} {filteredVehicles.length === 1 ? 'vehicle' : 'vehicles'}
              </button>
            </div>
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <AlertDialog
        open={Boolean(handoverVehicleId)}
        onOpenChange={(open) => {
          if (!open && !handoverBusy) setHandoverVehicleId(null);
        }}
      >
        <AlertDialogContent className="rvd">
          <AlertDialogHeader>
            <AlertDialogTitle>Mark vehicle handed over?</AlertDialogTitle>
            <AlertDialogDescription>
              {handoverTarget
                ? `Confirm you physically handed ${handoverTarget.licensePlate || handoverTarget.id} (${handoverTarget.year} ${handoverTarget.make} ${handoverTarget.model}) to ${handoverTarget.currentDriverName || 'the assigned driver'}. They must complete Vehicle Handover (odometer photo) in the driver app to confirm custody.`
                : 'Confirm physical hand-over to the assigned driver.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={handoverBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={handoverBusy}
              onClick={(e) => {
                e.preventDefault();
                void confirmListHandOver();
              }}
            >
              {handoverBusy ? 'Saving…' : 'Mark handed over'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!vehicleToDelete} onOpenChange={(open) => !open && setVehicleToDelete(null)}>
        <AlertDialogContent className="rvd">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this vehicle?</AlertDialogTitle>
            <AlertDialogDescription>
              {vehicleToDelete
                ? (() => {
                    const target = vehicles.find((veh) => veh.id === vehicleToDelete);
                    return target
                      ? `${target.year} ${target.make} ${target.model} ${target.licensePlate} and its records will be removed. This can't be undone.`
                      : "This vehicle and its records will be removed. This can't be undone.";
                  })()
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">
              Delete vehicle
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      {/* Phone: the app frame shows these messages under the top bar; a second copy would cover the bottom bar. */}
      <NotOnPhone><Toaster /></NotOnPhone>
    </>
  );
}

const filterPill =
  'h-11 data-[size=default]:h-11 rounded-full border-[1.5px] border-[#d7dbe8] bg-white px-4 text-sm font-semibold text-slate-800';
const filterPillOn =
  'border-transparent bg-gradient-to-r from-indigo-600 to-sky-500 text-white [&_svg]:text-white';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All status' },
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'pending_catalog', label: 'Waiting for Roam to check' },
] as const;

const HEALTH_OPTIONS = [
  { value: 'all', label: 'All health' },
  { value: 'ok', label: 'Healthy' },
  { value: 'attention', label: 'Needs a look' },
] as const;

function optionLabel(options: ReadonlyArray<{ value: string; label: string }>, value: string): string {
  return options.find((o) => o.value === value)?.label ?? value;
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#e0e7ff] pl-3.5 text-sm font-semibold text-indigo-800">
      {label}
      <button
        type="button"
        aria-label={`Remove ${label}`}
        className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-indigo-100"
        onClick={onClear}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </span>
  );
}

function StateCard({
  tone,
  icon,
  title,
  body,
  children,
}: {
  tone: 'indigo' | 'rose';
  icon: React.ReactNode;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-3xl bg-white px-6 py-12 text-center ring-1 ring-[#e9ecf5] dark:bg-slate-900">
      <div
        className={cn(
          'mb-4 flex h-16 w-16 items-center justify-center rounded-full',
          tone === 'rose' ? 'bg-rose-50 text-rose-600' : 'bg-[#eef0ff] text-indigo-600',
        )}
      >
        {icon}
      </div>
      <p className="text-[22px] font-bold text-slate-900 dark:text-slate-50">{title}</p>
      <p className="mt-1 max-w-md text-[15px] text-slate-500">{body}</p>
      {children ? <div className="mt-5 flex flex-wrap justify-center gap-3">{children}</div> : null}
    </div>
  );
}

const DRIVER_GRADIENTS = [
  'from-indigo-600 to-sky-500',
  'from-violet-600 to-indigo-500',
  'from-teal-500 to-emerald-500',
  'from-orange-500 to-amber-400',
  'from-rose-500 to-pink-400',
  'from-sky-600 to-cyan-400',
];

function driverGradient(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return DRIVER_GRADIENTS[h % DRIVER_GRADIENTS.length];
}

function custodyLine(vehicle: Vehicle, personLabel: string): string {
  return vehicle.custodyStatus === 'in_custody'
    ? 'In custody'
    : vehicle.custodyStatus === 'handed_over'
      ? `Waiting for ${personLabel.toLowerCase()} to confirm`
      : 'Assigned — awaiting hand-over';
}

/** Phone row: driver and hand-over in one line. */
function vehicleDriverText(vehicle: Vehicle, personLabel: string): string {
  const name = (vehicle.currentDriverName || '').trim();
  return vehicle.currentDriverId && name ? `${name} · ${custodyLine(vehicle, personLabel)}` : 'Unassigned';
}

/** Card driver row: who has the car and where the hand-over stands. */
function VehicleDriverLine({ vehicle, personLabel }: { vehicle: Vehicle; personLabel: string }) {
  const name = (vehicle.currentDriverName || '').trim();
  if (!vehicle.currentDriverId || !name) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-medium text-slate-600">
        Unassigned
      </span>
    );
  }
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  const line = custodyLine(vehicle, personLabel);
  return (
    <div className="flex items-center gap-3">
      <Avatar className="h-9 w-9">
        <AvatarFallback className={cn('bg-gradient-to-br text-[12px] font-bold text-white', driverGradient(vehicle.currentDriverId))}>
          {initials}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <p className="truncate text-[14px] font-semibold text-slate-900 dark:text-slate-100">{name}</p>
        <p className="text-[12px] text-slate-500">{line}</p>
      </div>
    </div>
  );
}

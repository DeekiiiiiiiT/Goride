import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { requireAuthHeaders } from '../../utils/authHeaders';
import { useDropzone } from 'react-dropzone';
import Papa from 'papaparse';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "../ui/table";
import { 
  UploadCloud, 
  CheckCircle, 
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  X as XIcon,
  Check,
  Info,
  Settings,
  Plus,
  Trash2,
  Edit2,
  PlusCircle,
  FileText,
  Merge,
  Layers,
  Car,
  Zap,
  HelpCircle,
  Globe,
  MapPin,
  CloudDownload,
  AlertTriangle,
  ChevronsUpDown,
  ChevronDown,
  ShieldCheck,
  Clock,
  BarChart2,
  Fuel,
  CreditCard,
  MinusCircle,
  Users,
  DollarSign,
  Tag,
  Building2,
  Wrench,
  Package,
  ShieldAlert,
  HardDrive,
  Search
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Progress } from "../ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Checkbox } from "../ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Badge } from "../ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { DriverScorecard } from './DriverScorecard';
import { VehicleHealthCard } from '../vehicles/VehicleHealthCard';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Label } from "../ui/label";
import { Input } from "../ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { toast } from "sonner";
import { ExportCenter } from './ExportCenter';
import { DeleteCenter } from './DeleteCenter';

import { 
    detectFileType, 
    mergeAndProcessData,
    constructAiPayload, 
    FileData, 
    DEFAULT_FIELDS,
    downloadTemplate,
    validateFile,
    extractReportDate,
    DriverTimeDistance,
    VehicleTimeDistance
} from '../../utils/csvHelpers';
import { readJaaStatementExcel, JAA_SUMMARY_NOT_IMPORTABLE } from '../../utils/fuelStatementImportFlow';
import {
  buildJaaMatchUpdates,
  collectJaaStatementReceiptNumbers,
  type FuelMatchPair,
} from '../../utils/jaaFuelStatementMatcher';
import { JaaFuelMatchReview } from '../fuel/JaaFuelMatchReview';
import * as XLSX from 'xlsx';
import { useFleetTimezone } from '../../utils/timezoneDisplay';
import { readUberTollsIntoNewSystem, uberTollFilesFrom } from '../../utils/readUberTollsIntoNewSystem';
import { TOLL_V2_WEEKS_KEY } from '../fleet-financials/recon/tolls-v2/useTollV2Weeks';
import { Trip, FieldDefinition, FieldType, ParsedRow, DriverMetrics, VehicleMetrics, OrganizationMetrics, ImportAuditState, DisputeRefund } from '../../types/data';
import { FuelEntry, FuelCard, JaaProgram } from '../../types/fuel';
import { api } from '../../services/api';
import { supabase } from '../../utils/supabase/client';
import { fuelService } from '../../services/fuelService';
import { trailingDaysWindow, FUEL_ALERTS_TRAILING_DAYS } from '../../utils/fuelWeekPeriod';
import { DataSanitizer } from '../../services/dataSanitizer';
import { tripCalibrationService } from '../../services/tripCalibrationService';
import { ImpactAnalysis } from './ImpactAnalysis';
import type { UberSsotTotals } from '../../utils/uberSsot';
import { computeImportBundleFingerprint } from '../../utils/importBundleFingerprint';
import { validateMergedImportPreview } from '../../utils/importValidation';
import { buildCanonicalImportEvents, tripDateBounds } from '../../utils/buildCanonicalImportEvents';
import { registerUberBundleWithRecon } from '../../utils/commitUberImportFromFiles';
import { uberDriverActivityFromFiles } from '../../utils/uberDriverActivitySummary';
import { registerFuelCardWithRecon } from '../../utils/registerFuelCardWithRecon';
import { fuelDateBounds } from '../../utils/fuelStatementImportFlow';
import { buildPaymentLedgerCanonicalEvents } from '../../utils/buildPaymentLedgerCanonicalEvents';
import type { PaymentLedgerLine } from '@roam/types/paymentLedgerLine';
import { UberActivityTimelineImportPanel } from './UberActivityTimelineImportPanel';
import {
  looksLikeOfficialUberDriverActivityCsv,
  looksLikeUberActivityTimeline,
} from '../../utils/uberActivityTimelineParse';
import type { DriverQualitySnapshot } from '../../types/data';
import { computeUberImportReconciliation } from '../../utils/uberImportReconciliation';
import { reconcileUberNetFareByDriver } from '../../utils/uberStatementReconciliation';
import { usePermissions } from '../../hooks/usePermissions';

import { AuditSummaryCard } from './AuditSummaryCard';
import { CalibrationReport } from './CalibrationReport';
import { QuarantineList } from './QuarantineList';
import { TripReImportFlow } from './TripReImportFlow';
import { BulkEntityImportFlow } from './BulkEntityImportFlow';
import { SystemBackupRestore } from './SystemBackupRestore';
import { ImportReconciliationSummary } from './ImportReconciliationSummary';
import { CategoryGroupCard, CategoryGroup } from './CategoryGroupCard';
import { FleetBusyProvider, useFleetBusy } from '../shared/FleetBusyLock';
import { DesktopRecommendedBanner } from '../layout/DesktopRecommendedBanner';
import { runBackgroundJobToast } from '../shared/runBackgroundJobToast';
import { BarIcon, PhoneActions, PhoneFixed, PhoneSearch, PhoneTitle, usePhoneFrame } from '../phone/PhoneFrame';
import { ConfirmPopup } from '../money/moneyLook';
import { PhoneRow } from '../drivers/look/PhoneRows';
import './dataCenter.css';

type Step = 'select_platform' | 'upload' | 'review_files' | 'preview_merged' | 'success';

const toCurrency = (val: number | undefined | null) =>
  `$${(Number(val) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

// Merge duplicate VehicleMetrics entries (e.g. from vehicle_performance.csv and
// vehicle_time_and_distance.csv) into a single record per vehicleId/plate.
const mergeVehicleMetrics = (metrics: VehicleMetrics[]): VehicleMetrics[] => {
  if (!metrics || metrics.length === 0) return [];
  const byKey = new Map<string, VehicleMetrics>();

  for (const m of metrics) {
    const key = (m.plateNumber || m.vehicleId || '').toString();
    if (!key) continue;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...m });
      continue;
    }

    const merged: VehicleMetrics = { ...existing };

    // Prefer non-zero earnings from performance report; otherwise additively merge.
    merged.totalEarnings =
      (existing.totalEarnings || 0) + (m.totalEarnings || 0);
    merged.earningsPerHour =
      (existing.earningsPerHour || 0) || (m.earningsPerHour || 0);

    // Sum time and trip counts where it makes sense.
    merged.onlineHours = (existing.onlineHours || 0) + (m.onlineHours || 0);
    merged.onTripHours = (existing.onTripHours || 0) + (m.onTripHours || 0);
    merged.hoursOnJob = (existing.hoursOnJob || 0) + (m.hoursOnJob || 0);
    merged.totalTrips = (existing.totalTrips || 0) + (m.totalTrips || 0);

    // Keep the richest plate/name information we have.
    merged.plateNumber = existing.plateNumber || m.plateNumber;
    merged.vehicleId = existing.vehicleId || m.vehicleId;
    merged.vehicleName = existing.vehicleName || m.vehicleName;

    // Merge utilization / ROI with a simple max (we just need a sensible single value).
    merged.utilizationRate = Math.max(
      existing.utilizationRate || 0,
      m.utilizationRate || 0,
    );
    merged.roiScore = Math.max(existing.roiScore || 0, m.roiScore || 0);

    byKey.set(key, merged);
  }

  return Array.from(byKey.values());
};

const CollapsibleSection = ({ title, children, defaultOpen = true, icon }: { title: string, children: React.ReactNode, defaultOpen?: boolean, icon?: React.ReactNode }) => {
    const [isOpen, setIsOpen] = useState(defaultOpen);
    return (
        <Collapsible open={isOpen} onOpenChange={setIsOpen} className="space-y-2">
            <div className="flex items-center justify-between px-1">
                 <div className="flex items-center gap-2">
                    {icon}
                    <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
                </div>
                <div className="flex items-center gap-2">
                    {!isOpen && <Badge variant="outline" className="text-xs font-normal text-slate-500">Hidden</Badge>}
                    <CollapsibleTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8 w-8 p-0 hover:bg-slate-200">
                            <ChevronsUpDown className="h-4 w-4 text-slate-500" />
                            <span className="sr-only">Toggle</span>
                        </Button>
                    </CollapsibleTrigger>
                </div>
            </div>
            <CollapsibleContent className="space-y-4">
                {children}
            </CollapsibleContent>
        </Collapsible>
    )
}

type ImportsPageProps = {
  /** Phase 6: navigate after import (e.g. open Drivers to verify posted ledger). */
  onNavigate?: (page: string) => void;
};

/** CLOSE-01: trips for a closed pay week were held back by the server. */
function warnHeldClosedWeeks(weeks: Map<string, number>) {
  if (!weeks.size) return;
  const n = [...weeks.values()].reduce((a, b) => a + b, 0);
  const list = [...weeks.keys()].sort().map((w) => `week of ${w}`).join(', ');
  toast.warning(`${n} trip${n === 1 ? ' was' : 's were'} not added because the pay week is closed (${list}). Reopen the week, then upload again.`, { duration: 12000 });
}
export function ImportsPage(props: ImportsPageProps) {
  return (
    <FleetBusyProvider>
      <DesktopRecommendedBanner message="Best on a larger screen — open Roam Fleet on desktop to run imports." />
      <ImportsPageInner {...props} />
    </FleetBusyProvider>
  );
}

function ImportsPageInner({ onNavigate }: ImportsPageProps) {
  const queryClient = useQueryClient();
  const { runExclusive, setMessage } = useFleetBusy();
  const { can } = usePermissions();
  const fleetTimezone = useFleetTimezone();
  const [activeTab, setActiveTab] = useState<'import' | 'export' | 'delete'>('import');
  const [step, setStep] = useState<Step>('select_platform');
  const [commitProgress, setCommitProgress] = useState(0);
  
  // Staging: Multiple files
  const [uploadedFiles, setUploadedFiles] = useState<FileData[]>([]);
  
  // Field Config
  const [availableFields, setAvailableFields] = useState<FieldDefinition[]>(DEFAULT_FIELDS);
  
  // Merged Data
  const [processedData, setProcessedData] = useState<Trip[]>([]);
  const [processedDriverMetrics, setProcessedDriverMetrics] = useState<DriverMetrics[]>([]);
  const [processedVehicleMetrics, setProcessedVehicleMetrics] = useState<VehicleMetrics[]>([]);
  const [processedOrganizationMetrics, setProcessedOrganizationMetrics] = useState<OrganizationMetrics[]>([]);
  const [processedRentalContracts, setProcessedRentalContracts] = useState<any[]>([]);
  const [processedInsights, setProcessedInsights] = useState<{ alerts: string[], trends: string[] } | null>(null);
  
  // Phase 5: Calibration Stats
  const [calibrationStats, setCalibrationStats] = useState<ProcessedBatch['calibrationStats']>(undefined);

  // Phase 1: New Audit State
  const [auditState, setAuditState] = useState<ImportAuditState | null>(null);

  // Phase 3: Fuel Data
  const [fuelCards, setFuelCards] = useState<FuelCard[]>([]);
  const [jaaPrograms, setJaaPrograms] = useState<JaaProgram[]>([]);
  const [processedFuelEntries, setProcessedFuelEntries] = useState<FuelEntry[]>([]);
  const [jaaMatchPairs, setJaaMatchPairs] = useState<FuelMatchPair[]>([]);

  const selfServeCompanyCodes = useMemo(() => {
    return new Set(
      jaaPrograms
        .filter((p) => p.mode === 'self_serve')
        .map((p) => String(p.companyCode || '').replace(/\D/g, ''))
        .filter(Boolean),
    );
  }, [jaaPrograms]);

  const hasSelfServeJaa = selfServeCompanyCodes.size > 0;

  const jaaImportOptions = useMemo(
    () =>
      hasSelfServeJaa
        ? { allowedCompanyCodes: selfServeCompanyCodes, requireCardMatch: true as const }
        : undefined,
    [hasSelfServeJaa, selfServeCompanyCodes],
  );

  // Phase 1: Time & Distance Data
  const [processedDriverTime, setProcessedDriverTime] = useState<DriverTimeDistance[]>([]);
  const [processedVehicleTime, setProcessedVehicleTime] = useState<VehicleTimeDistance[]>([]);
  const [processedDisputeRefunds, setProcessedDisputeRefunds] = useState<DisputeRefund[]>([]);
  const [processedPaymentLedgerLines, setProcessedPaymentLedgerLines] = useState<PaymentLedgerLine[]>([]);
  const [processedDriverQualitySnapshots, setProcessedDriverQualitySnapshots] = useState<
    DriverQualitySnapshot[]
  >([]);
  const [processedUberStatementsByDriverId, setProcessedUberStatementsByDriverId] = useState<
    Record<string, UberSsotTotals> | undefined
  >(undefined);

  // UI States
  const [isParsing, setIsParsing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [manageFieldsOpen, setManageFieldsOpen] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<string>('Uber');
  const [disabledColumns, setDisabledColumns] = useState<Record<string, string[]>>({});
  const [showTripReImport, setShowTripReImport] = useState<string | null>(null);
  const [bulkImportType, setBulkImportType] = useState<'driver' | 'vehicle' | 'transaction' | 'tollTag' | 'tollPlaza' | 'station' | 'equipment' | 'inventory' | 'claim' | null>(null);
  const [showFullRestore, setShowFullRestore] = useState(false);
  const [importGroup, setImportGroup] = useState<string | null>(null);
  const [importSearch, setImportSearch] = useState('');
  const phone = usePhoneFrame() !== null;

  /** Last merged import: canonical `ledger_event:*` append stats (for success-screen verification). */
  const [importCanonicalSummary, setImportCanonicalSummary] = useState<{
    eventsBuilt: number;
    inserted: number;
    skipped: number;
    failed: number;
    verifyPassed: boolean;
  } | null>(null);

  // Load Fields
  useEffect(() => {
    const saved = localStorage.getItem('roam_fields');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Simple validation to ensure we don't break the app
        if (Array.isArray(parsed) && parsed.length > 0) {
            // Ensure system fields like 'odometer' are present if missing from saved config
            const systemFields = DEFAULT_FIELDS.filter(df => !parsed.some((pf: any) => pf.key === df.key));
            const merged = [...parsed, ...systemFields];
            setAvailableFields(merged);
        }
      } catch (e) {}
    }
  }, []);

  // Load Fuel Cards + JAA programs (self-serve gate)
  useEffect(() => {
      const loadFuelCards = async () => {
          try {
              const [cards, programs] = await Promise.all([
                fuelService.getFuelCards(),
                fuelService.getJaaPrograms().catch(() => [] as JaaProgram[]),
              ]);
              setFuelCards(cards);
              setJaaPrograms(programs);
          } catch (e) {
              console.error("Failed to load fuel cards for matching", e);
              toast.warning('Could not load fuel cards — fuel matching may be incomplete.');
          }
      };
      loadFuelCards();
  }, []);

  useEffect(() => {
    if (activeTab === 'import' && !can('data.import')) {
      if (can('data.export')) setActiveTab('export');
      else if (can('data.backfill')) setActiveTab('delete');
    } else if (activeTab === 'export' && !can('data.export')) {
      if (can('data.import')) setActiveTab('import');
      else if (can('data.backfill')) setActiveTab('delete');
    } else if (activeTab === 'delete' && !can('data.backfill')) {
      if (can('data.import')) setActiveTab('import');
      else if (can('data.export')) setActiveTab('export');
    }
  }, [activeTab, can]);

  const saveFields = (fields: FieldDefinition[]) => {
    setAvailableFields(fields);
    localStorage.setItem('roam_fields', JSON.stringify(fields));
  };

  // --- File Handling ---

  const onDrop = useCallback((acceptedFiles: File[]) => {
    setIsParsing(true);
    setError(null);
    setWarning(null);

    let completed = 0;
    const newFiles: FileData[] = [];

    const handleAiMapping = async (fileData: FileData) => {
        try {
            setWarning("AI is analyzing file structure... this may take a moment.");
            const res = await fetch(`${API_ENDPOINTS.ai}/ai/map-csv`, {
                method: 'POST',
                headers: await requireAuthHeaders(),
                body: JSON.stringify({
                    headers: fileData.headers,
                    sample: fileData.rows.slice(0, 5),
                    targetFields: availableFields.map(f => ({ key: f.key, label: f.label, type: f.type }))
                })
            });
            const data = await res.json();
            if (data.success && data.mapping) {
                fileData.customMapping = data.mapping;
                console.log("AI Mapping Applied for " + fileData.name, data.mapping);
            } else {
                toast.warning(`AI column mapping did not return a mapping for ${fileData.name}. Check fields manually.`);
            }
        } catch (e) {
            console.error("AI Mapping Failed:", e);
            toast.warning(`AI column mapping failed for ${fileData.name}. Check fields manually.`);
        }
    };

    const processQueue = async () => {
         // Identify generics (potential candidates for AI mapping)
         const generics = newFiles.filter(f => f.type === 'generic');
         
         // Only run AI if it's generic AND has rows
         if (generics.length > 0) {
             await Promise.all(generics.map(f => {
                 if (f.rows.length > 0) return handleAiMapping(f);
                 return Promise.resolve();
             }));
         }

         setIsParsing(false);
         setUploadedFiles(prev => [...prev, ...newFiles]);
         setStep('review_files');
         setWarning(null); 
    };

    acceptedFiles.forEach(async (file) => {
        const lower = file.name.toLowerCase();
        const isExcel = lower.endsWith('.xls') || lower.endsWith('.xlsx');

        const pushParsed = (fileData: FileData) => {
            if (fileData.type === 'fuel_statement' && !hasSelfServeJaa) {
                toast.error(
                  `${fileData.name}: JAA uploads are only for self-serve fleets. Roam uploads your statement in Admin.`,
                );
                completed++;
                if (completed === acceptedFiles.length) processQueue();
                return;
            }
            fileData.validationErrors = validateFile(fileData);
            fileData.reportDate = extractReportDate(fileData);
            // Kept so the Uber files can also go to the new toll system after the trips are saved.
            (fileData as FileData & { rawFile?: File }).rawFile = file;
            newFiles.push(fileData);
            completed++;
            if (completed === acceptedFiles.length) processQueue();
        };

        if (isExcel) {
            try {
                const buf = await file.arrayBuffer();
                const wb = XLSX.read(buf, { type: 'array', cellDates: true });
                const sheetName = wb.SheetNames[0];
                const sheet = wb.Sheets[sheetName];
                const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][];

                const jaa = readJaaStatementExcel(sheetName, matrix, file.name);
                if (jaa?.kind === 'summary') {
                    toast.error(`${file.name}: ${JAA_SUMMARY_NOT_IMPORTABLE}`);
                    completed++;
                    if (completed === acceptedFiles.length) processQueue();
                } else if (jaa?.kind === 'details') {
                    pushParsed({
                        id: Math.random().toString(36).substr(2, 9),
                        name: file.name,
                        rows: jaa.rows,
                        headers: jaa.headers,
                        type: 'fuel_statement',
                    });
                    const fills = jaa.rows.filter((r) => Number(r.DISPLAY_FUEL_QUANTITY) > 0).length;
                    if (fills === 0) {
                        toast.warning(`${file.name}: no fuel fills found.`);
                    } else {
                        toast.success(`JAA statement: ${fills} fuel fill(s) from ${file.name}`);
                    }
                } else {
                    // Generic excel → treat first row as headers
                    const json = XLSX.utils.sheet_to_json(sheet, { defval: '' }) as ParsedRow[];
                    const headers = json.length > 0 ? Object.keys(json[0]) : [];
                    let type = detectFileType(headers, file.name);
                    // App timeline Excel often has free-text cells / no official weekly headers
                    if (type !== 'uber_driver_activity' && !looksLikeOfficialUberDriverActivityCsv(headers)) {
                      const flat = (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][])
                        .flat()
                        .map((c) => String(c ?? '').trim())
                        .filter(Boolean)
                        .join('\n');
                      if (looksLikeUberActivityTimeline(flat)) {
                        type = 'uber_activity_timeline';
                        toast.info(
                          `${file.name}: detected as Uber app activity timeline — use the Activity timeline panel below (not trip/payment merge).`,
                        );
                      }
                    }
                    pushParsed({
                        id: Math.random().toString(36).substr(2, 9),
                        name: file.name,
                        rows: json,
                        headers,
                        type,
                    });
                }
            } catch (err) {
                console.error('Excel parse error', err);
                toast.error(`Failed to parse ${file.name}`);
                completed++;
                if (completed === acceptedFiles.length) processQueue();
            }
            return;
        }

        Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                if (results.meta.fields) {
                    const type = detectFileType(results.meta.fields, file.name);
                    pushParsed({
                        id: Math.random().toString(36).substr(2, 9),
                        name: file.name,
                        rows: results.data as ParsedRow[],
                        headers: results.meta.fields,
                        type
                    });
                } else {
                    completed++;
                    if (completed === acceptedFiles.length) processQueue();
                }
            },
            error: (err) => {
                console.error("Parse error", err);
                completed++;
                if (completed === acceptedFiles.length) processQueue();
            }
        });
    });
  }, [availableFields, hasSelfServeJaa]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.xls', '.csv'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    },
    disabled: isParsing
  });

  const removeFile = (id: string) => {
      setUploadedFiles(prev => {
          const next = prev.filter(f => f.id !== id);
          if (next.length === 0) setStep('upload');
          return next;
      });
  };

  /** Shared post-merge side effects so AI and non-AI paths cannot drift. */
  const applyMergedImportResult = useCallback((
    result: ReturnType<typeof mergeAndProcessData>,
  ) => {
      if (result.organizationName) {
          localStorage.setItem('roam_fleet_name', result.organizationName);
          window.dispatchEvent(new Event('fleetNameUpdated'));
      }

      const finalTrips = result.trips.map(t => ({
          ...t,
          platform: selectedPlatform as any
      }));

      const tripCashTotal = finalTrips
          .filter(t => t.paymentMethod === 'Cash' && t.cashCollected)
          .reduce((sum, t) => sum + Math.abs(t.cashCollected || 0), 0);
      if (tripCashTotal > 0 && result.organizationMetrics.length > 0) {
          result.organizationMetrics[0].totalCashExposure = tripCashTotal;
      }

      setProcessedData(finalTrips);
      setProcessedDriverMetrics(result.driverMetrics);
      setProcessedVehicleMetrics(result.vehicleMetrics);
      setProcessedOrganizationMetrics(result.organizationMetrics);
      setProcessedRentalContracts(result.rentalContracts);
      setProcessedFuelEntries(result.fuelEntries || []);
      setCalibrationStats(result.calibrationStats);
      setProcessedDriverTime(result.driverTimeData || []);
      setProcessedVehicleTime(result.vehicleTimeData || []);
      setProcessedDisputeRefunds(result.disputeRefunds || []);
      setProcessedPaymentLedgerLines(result.paymentLedgerLines || []);
      setProcessedDriverQualitySnapshots(result.driverQualitySnapshots || []);
      setProcessedUberStatementsByDriverId(result.uberStatementsByDriverId);

      if (result.importWarnings?.uberTripsMissingTripActivity) {
          toast.warning(
              `${result.importWarnings.uberTripsMissingTripActivity} Uber trip(s) have earnings but no trip_activity row — addresses were not imported. Use a trip_activity export that includes those Trip UUIDs, or import the next weekly bundle.`,
              { duration: 12_000 }
          );
      }
      if (result.importWarnings?.tollRefundMismatch) {
          const { statedTotal, capturedTotal, difference } = result.importWarnings.tollRefundMismatch;
          toast.warning(
              `Toll refund mismatch: Uber's statement reports $${statedTotal.toFixed(2)} in toll refunds, but only $${capturedTotal.toFixed(2)} was captured from this import (${difference > 0 ? 'short' : 'over'} by $${Math.abs(difference).toFixed(2)}). Check payments_transaction.csv for a Support Adjustment row that may not have parsed correctly.`,
              { duration: 15_000 }
          );
      }
      return finalTrips;
  }, [selectedPlatform]);

  const handleMerge = () => {
      const hasFuelStatement = uploadedFiles.some((f) => f.type === 'fuel_statement');
      if (hasFuelStatement && !hasSelfServeJaa) {
        toast.error(
          'JAA statement upload is only for fleets with their own self-serve JAA account. Roam uploads your statement centrally.',
        );
        return;
      }
      const knownFleetName = localStorage.getItem('roam_fleet_name') || undefined;
      const result = mergeAndProcessData(
        uploadedFiles,
        availableFields,
        knownFleetName,
        fuelCards,
        fleetTimezone,
        jaaImportOptions,
      );
      applyMergedImportResult(result);
      setStep('preview_merged');
  };

  const getFilteredFiles = useCallback(() => {
    return uploadedFiles.map(file => {
        const disabled = disabledColumns[file.id] || [];
        if (disabled.length === 0) return file;

        const newHeaders = file.headers.filter(h => !disabled.includes(h));
        const newRows = file.rows.map(row => {
            const newRow: any = {};
            Object.keys(row).forEach(key => {
                if (!disabled.includes(key)) {
                    newRow[key] = row[key];
                }
            });
            return newRow;
        });

        return { ...file, headers: newHeaders, rows: newRows };
    });
  }, [uploadedFiles, disabledColumns]);

  /** Statement-aligned Uber preview — same `computeUberImportReconciliation` as canonical `statement_line` writes. */
  const importUberReconciliation = useMemo(
    () =>
      computeUberImportReconciliation({
        organizationMetrics: processedOrganizationMetrics[0],
        uberStatementsByDriverId: processedUberStatementsByDriverId,
        trips: processedData,
        disputeRefunds: processedDisputeRefunds,
      }),
    [
      processedOrganizationMetrics,
      processedUberStatementsByDriverId,
      processedData,
      processedDisputeRefunds,
    ],
  );

  /** Phase 4: per-driver statement net fare vs sum of trip `uberFareComponents` in org period. */
  const importNetFareVarianceByDriver = useMemo(() => {
    const org = processedOrganizationMetrics[0];
    const ps = org?.periodStart?.trim().slice(0, 10) ?? '';
    const pe = org?.periodEnd?.trim().slice(0, 10) ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ps) || !/^\d{4}-\d{2}-\d{2}$/.test(pe)) {
      return [];
    }
    return reconcileUberNetFareByDriver({
      trips: processedData,
      uberStatementsByDriverId: processedUberStatementsByDriverId,
      periodStartYmd: ps,
      periodEndYmd: pe,
    });
  }, [processedData, processedUberStatementsByDriverId, processedOrganizationMetrics]);

  const handleAnalyze = async () => {
    setIsParsing(true);
    setWarning("AI is analyzing your fleet data... This may take 30-60 seconds.");
    
    try {
        const filteredFiles = getFilteredFiles();

        // 1. Get AI Analysis
        const payload = constructAiPayload(filteredFiles);

        const res = await fetch(`${API_ENDPOINTS.ai}/analyze-fleet`, {
            method: 'POST',
            headers: await requireAuthHeaders(),
            body: JSON.stringify({ payload })
        });
        
        const aiResponse = await res.json();
        if (!aiResponse.success) throw new Error(aiResponse.error || "AI Analysis Failed");
        
        const aiData = aiResponse.data; // { drivers, vehicles, financials, insights }

        // 2. Get Local Trips (for the table view)
        // This also runs the robust "Bottom-Up" financial calculation we just fixed.
        const knownFleetName = localStorage.getItem('roam_fleet_name') || undefined;
        const localResult = mergeAndProcessData(
          filteredFiles,
          availableFields,
          knownFleetName,
          fuelCards,
          fleetTimezone,
          jaaImportOptions,
        );
        const finalTrips = applyMergedImportResult(localResult);

        // Phase 1: Run AI Auditor
        if (aiData.drivers || aiData.vehicles || aiData.financials) {
            
            // OPTION 2 FIX: Override AI Financials with Local Bottom-Up Calculation
            // We trust our row-by-row sum ($38k) more than the AI's text reading ($77k)
            const trustedFinancials = localResult.organizationMetrics.length > 0 
                ? localResult.organizationMetrics[0] 
                : (aiData.financials || { totalEarnings: 0, netFare: 0, balanceStart: 0, balanceEnd: 0, periodChange: 0, fleetProfitMargin: 0, cashPosition: 0, periodStart: new Date().toISOString(), periodEnd: new Date().toISOString() });

            const audit = DataSanitizer.audit({
                // FIX: Prioritize Local Parser for Drivers/Vehicles (AI is hallucinating zeros)
                drivers: localResult.driverMetrics.length > 0 ? localResult.driverMetrics : (aiData.drivers || []),
                vehicles: localResult.vehicleMetrics.length > 0 ? localResult.vehicleMetrics : (aiData.vehicles || []),
                financials: trustedFinancials,
                metadata: aiData.metadata || { analysisDate: new Date().toISOString(), periodStart: new Date().toISOString(), periodEnd: new Date().toISOString(), filesProcessed: uploadedFiles.length },
                insights: aiData.insights || { alerts: [], trends: [], recommendations: [] }
            }, finalTrips);
            
            setAuditState(audit);
            
            // Hydrate Legacy State for Backward Compatibility
            setProcessedDriverMetrics(audit.sanitized.drivers.map(r => r.data));
            setProcessedVehicleMetrics(audit.sanitized.vehicles.map(r => r.data));
            setProcessedOrganizationMetrics([audit.sanitized.financials.data]);
            setProcessedInsights(aiData.insights);
            
            // Console Log for Devs
            console.log("AI Auditor Results:", audit.report);
            
            // Set Warning if Health is not 100%
            if (audit.report.status !== 'healthy') {
                 setWarning(audit.report.summary);
            }
        } else {
            // Fallback for partial AI failure
             if (aiData.drivers) setProcessedDriverMetrics(aiData.drivers); 
             if (aiData.vehicles) setProcessedVehicleMetrics(aiData.vehicles);
             if (aiData.financials) setProcessedOrganizationMetrics([aiData.financials]); 
             if (aiData.insights) setProcessedInsights(aiData.insights);
        }
        
        // Log insights for now (Phase 8 will visualize them)
        console.log("AI Insights:", aiData.insights);
        if (aiData.insights?.alerts?.length > 0) {
            setWarning(`AI Found Alerts: ${aiData.insights.alerts[0]}`);
        }

        setStep('preview_merged');
    } catch (e: any) {
        // Show a user-friendly message for quota / connectivity errors
        const msg = e?.message || "";
        if (/quota|rate.?limit|temporarily unavailable|503|429/i.test(msg)) {
          setError("AI analysis is temporarily unavailable — your API quota may be exhausted. Please check your OpenAI/Gemini billing and try again in a few minutes.");
        } else {
          setError(msg);
        }
        console.error("handleAnalyze error:", e);
    } finally {
        setIsParsing(false);
        // Do not clear warning immediately so user sees the result
    }
  };

  const handleConfirmImport = async () => {
      const validation = validateMergedImportPreview({
          trips: processedData,
          organizationMetrics: processedOrganizationMetrics,
          uploadedFiles,
          uberStatementsByDriverId: processedUberStatementsByDriverId,
          disputeRefunds: processedDisputeRefunds,
      });
      if (!validation.ok) {
          setError(validation.errors.join(' '));
          return;
      }
      if (validation.warnings.length > 0) {
          toast.warning(validation.warnings.join(' '));
      }

      setIsUploading(true);
      setCommitProgress(0);
      const locked = await runExclusive('Committing import…', async () => {
      let batchId = '';
      try {
          setMessage('Calibrating trips against physical odometer anchors…');
          // Phase 6: Automatic Anchor Calibration
          // This tags trips with the nearest preceding verified anchor
          setWarning("Calibrating trips against physical odometer anchors...");
          const calibratedTrips = await tripCalibrationService.calibrateTrips(processedData);
          setMessage('Saving import batch…');
          
          // Generate a Batch ID
          batchId = crypto.randomUUID();
          setCommitProgress(5);
          const contentFingerprint = await computeImportBundleFingerprint(uploadedFiles);

          const orgForBatch =
              auditState?.sanitized.financials.data ?? processedOrganizationMetrics[0] ?? null;
          const periodStartYmd = orgForBatch?.periodStart
              ? String(orgForBatch.periodStart).slice(0, 10)
              : undefined;
          const periodEndYmd = orgForBatch?.periodEnd
              ? String(orgForBatch.periodEnd).slice(0, 10)
              : undefined;
          const tripBounds = tripDateBounds(calibratedTrips);
          const { data: { session } } = await supabase.auth.getSession();
          const uploadedBy =
              session?.user?.email?.trim() || session?.user?.id || undefined;
          
          // Create Batch Metadata
          const batchMeta = {
            id: batchId,
            fileName: uploadedFiles.map(f => f.name).join(', '),
            uploadDate: new Date().toISOString(),
            status: 'processing' as const,
            recordCount: calibratedTrips.length,
            type: 'merged_import',
            processedBy: uploadedBy || 'Admin',
            contentFingerprint,
            periodStart: periodStartYmd,
            periodEnd: periodEndYmd,
            // Trip span in the CSV — used by Delete Center period filter
            dataPeriodStart: tripBounds.min,
            dataPeriodEnd: tripBounds.max,
            uploadedBy,
            usesPaymentLineSsot: processedPaymentLedgerLines.length > 0,
            paymentLedgerLineCount: processedPaymentLedgerLines.length,
            driverActivity: uberDriverActivityFromFiles(uploadedFiles),
          };

          const usesLineSsot = processedPaymentLedgerLines.length > 0;
          const tripsForSave = calibratedTrips.map((t) => ({
            ...t,
            batchId,
            ...(usesLineSsot ? { usesPaymentLineSsot: true } : {}),
          }));

          // Save batch as processing — mark completed only after sub-steps succeed
          await api.createBatch(batchMeta);
          setCommitProgress(15);
          
          if (auditState) {
              // PHASE 7 mega-JSON (/fleet/sync) returns empty gateway 503 on real Uber
              // import payloads (~128KB) — edge isolate never serves the request.
              // Use chunked legacy writes (same pattern as data-import-executor).
              const drivers = auditState.sanitized.drivers.map(d => d.data);
              const vehicles = auditState.sanitized.vehicles.map(v => v.data);
              const financials = auditState.sanitized.financials.data;

              const TRIP_CHUNK = 15;
              const heldWeeks = new Map<string, number>();
              for (let i = 0; i < tripsForSave.length; i += TRIP_CHUNK) {
                  const saved = await api.saveTrips(tripsForSave.slice(i, i + TRIP_CHUNK));
                  for (const w of saved?.closedWeeks || []) heldWeeks.set(w.week, (heldWeeks.get(w.week) || 0) + w.trips);
              }
              warnHeldClosedWeeks(heldWeeks);
              if (drivers.length > 0) {
                  await api.saveDriverMetrics(drivers);
              }
              if (vehicles.length > 0) {
                  try {
                      await api.saveVehicleMetrics(vehicles);
                  } catch (vmErr: any) {
                      // Catalog gate 404s when import metric vehicleId is not in roster;
                      // trips already saved — do not abort the import for secondary metrics.
                      console.warn('[Import] vehicle metrics save skipped (non-fatal):', vmErr);
                  }
              }
              if (financials) {
                  await api.saveFinancials(financials);
              }
              setCommitProgress(40);
              
          } else {
              // LEGACY FLOW (Fallback for standard merge)
              const tripsWithBatch = tripsForSave;

              const saved = await api.saveTrips(tripsWithBatch);
              warnHeldClosedWeeks(new Map((saved?.closedWeeks || []).map((w) => [w.week, w.trips])));
              setCommitProgress(40);

              if (processedDriverMetrics.length > 0) {
                  await api.saveDriverMetrics(processedDriverMetrics);
              }
              if (processedVehicleMetrics.length > 0) {
                  await api.saveVehicleMetrics(processedVehicleMetrics);
              }
          }

          // Phase 3: Canonical ledger events (idempotent append to ledger_event:*)
          const orgForCanonical =
              auditState?.sanitized.financials.data ?? processedOrganizationMetrics[0] ?? null;

          const paymentLineEvents =
              processedPaymentLedgerLines.length > 0
                  ? buildPaymentLedgerCanonicalEvents(
                        processedPaymentLedgerLines.map((l) => ({ ...l, batchId })),
                        batchId,
                        contentFingerprint,
                    )
                  : [];

          const canonicalEvents = [
              ...paymentLineEvents,
              ...buildCanonicalImportEvents({
              batchId,
              sourceFileHash: contentFingerprint,
              trips: tripsForSave,
              organizationMetrics: orgForCanonical,
              uberStatementsByDriverId: processedUberStatementsByDriverId,
              disputeRefunds: processedDisputeRefunds,
          }),
          ];

          // Persist Uber Organization UUID from payments_organization (fleet bank identity).
          const importedUberOrgUuid = String(orgForCanonical?.organizationUuid || '').trim();
          if (importedUberOrgUuid) {
              try {
                  const existing = await api.getOrganizationSettings();
                  const stored = String(existing.data?.uberOrganizationUuid || '').trim();
                  if (stored && stored.toLowerCase() !== importedUberOrgUuid.toLowerCase()) {
                      toast.warning(
                          `Uber Organization UUID in CSV (${importedUberOrgUuid}) differs from saved fleet setting (${stored}). Import used CSV identity for ledger events.`,
                      );
                  } else if (!stored) {
                      await api.upsertOrganizationSettings({
                          uberOrganizationUuid: importedUberOrgUuid,
                      });
                  }
              } catch (orgSettingsErr) {
                  console.warn('[Import] organization settings upsert skipped', orgSettingsErr);
              }
          }

          const CANONICAL_APPEND_MAX = 200;
          let canonInserted = 0;
          let canonSkipped = 0;
          let canonFailed = 0;
          if (canonicalEvents.length > 0) {
              try {
                  let confirmSignedWeek = false;
                  let confirmDuplicateFile = false;
                  const appendChunk = async (chunk: typeof canonicalEvents) => {
                      try {
                          return await api.appendCanonicalLedgerEvents(chunk, {
                              confirmSignedWeek,
                              confirmDuplicateFile,
                          });
                      } catch (err: any) {
                          if (err?.code === 'DUPLICATE_FILE_HASH' && !confirmDuplicateFile) {
                              const ok = window.confirm(
                                  'This CSV was already imported. Re-importing would post a second copy of the same money. Continue only if you intend a visible restatement?',
                              );
                              if (!ok) throw err;
                              confirmDuplicateFile = true;
                              return api.appendCanonicalLedgerEvents(chunk, {
                                  confirmSignedWeek,
                                  confirmDuplicateFile: true,
                              });
                          }
                          if (err?.code === 'SIGNED_WEEK' && !confirmSignedWeek) {
                              const weeks = Array.isArray(err.signedWeeks)
                                  ? err.signedWeeks
                                        .map((w: { periodAnchor?: string }) => w.periodAnchor)
                                        .filter(Boolean)
                                        .join(', ')
                                  : '';
                              const ok = window.confirm(
                                  `This import would change signed week(s)${weeks ? `: ${weeks}` : ''}. Post as a visible adjustment?`,
                              );
                              if (!ok) throw err;
                              confirmSignedWeek = true;
                              return api.appendCanonicalLedgerEvents(chunk, { confirmSignedWeek: true });
                          }
                          throw err;
                      }
                  };
                  for (let i = 0; i < canonicalEvents.length; i += CANONICAL_APPEND_MAX) {
                      const chunk = canonicalEvents.slice(i, i + CANONICAL_APPEND_MAX);
                      const r = await appendChunk(chunk);
                      canonInserted += r.inserted;
                      canonSkipped += r.skipped;
                      canonFailed += r.failed;
                      if (r.failed > 0) {
                          const firstErr = r.details?.find((d) => d.error)?.error;
                          toast.warning(
                              firstErr
                                  ? `Some canonical ledger events failed (${r.failed}): ${firstErr}`
                                  : `Some canonical ledger events failed (${r.failed} in one batch).`,
                          );
                      }
                  }
                  if (canonInserted > 0) {
                      void api
                          .getCanonicalBatchAudit(batchId)
                          .then((audit) => {
                              if (audit.total === 0) {
                                  toast.warning(
                                      'Canonical ledger recount is empty — refresh the driver screen in a few seconds.',
                                  );
                                  return;
                              }
                              const byType = Object.entries(audit.byEventType || {})
                                  .filter(([, n]) => Number(n) > 0)
                                  .sort((a, b) => Number(b[1]) - Number(a[1]))
                                  .slice(0, 6)
                                  .map(([t, n]) => `${t} ${n}`)
                                  .join(' · ');
                              toast.success(
                                  byType
                                      ? `Batch ledger: ${audit.total} total · ${byType}`
                                      : `Batch ledger: ${audit.total} events`,
                              );
                          })
                          .catch(() => {});
                  }
                  try {
                      await api.patchImportBatch(batchId, {
                          canonicalEventsInserted: canonInserted,
                          canonicalEventsSkipped: canonSkipped,
                          canonicalEventsFailed: canonFailed,
                          canonicalAppendCompletedAt: new Date().toISOString(),
                      });
                  } catch (patchErr) {
                      console.warn('[Import] Batch audit patch failed (non-fatal):', patchErr);
                  }
              } catch (ledgerErr: unknown) {
                  const msg = ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr);
                  console.error('[Import] Canonical ledger append failed:', ledgerErr);
                  toast.error(
                      `Ledger event sync failed (trips saved): ${msg}`,
                  );
              }
          }

              // Phase 5: Save Fuel Entries + match JAA statement rows to Roam Gas Card anchors
          if (processedFuelEntries.length > 0) {
              let entriesToSave = [...processedFuelEntries];
              try {
                  const existingAll = await fuelService.getFuelEntries({
                    ...trailingDaysWindow(FUEL_ALERTS_TRAILING_DAYS),
                    limit: 1500,
                  });
                  // Statement receipts only — driver logs with matched jaaReceiptNumber must not block re-import
                  const existingReceipts = collectJaaStatementReceiptNumbers(existingAll);
                  const beforeDedup = entriesToSave.length;
                  entriesToSave = entriesToSave.filter((entry) => {
                    const r = String((entry.metadata as any)?.jaaReceiptNumber || '').toUpperCase();
                    if (!r) return true;
                    if (existingReceipts.has(r)) return false;
                    existingReceipts.add(r);
                    return true;
                  });
                  if (beforeDedup > entriesToSave.length) {
                    toast.info(`Skipped ${beforeDedup - entriesToSave.length} duplicate receipt(s)`);
                  }

                  // JAA Raw: vehicle only from Roam card assignment — never plate→driver from issuer noise
                  entriesToSave = entriesToSave.map((entry) => {
                      if ((entry.metadata as any)?.importSource === 'jaa_raw') {
                        return { ...entry, driverId: undefined };
                      }
                      if (entry.vehicleId) return entry;
                      return entry;
                  });

                  // Legacy non-raw statements: optional plate→vehicle only (never set driver from JAA plate identity)
                  const vehicles = await api.getVehicles().catch(() => []);
                  const normalizePlate = (p: string) => p.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                  entriesToSave = entriesToSave.map((entry) => {
                      if ((entry.metadata as any)?.importSource === 'jaa_raw') return entry;
                      if (entry.vehicleId) return entry;
                      const plate = String((entry.metadata as any)?.jaaVehiclePlate || '').trim();
                      if (!plate) return entry;
                      const match = (vehicles as any[]).find((v) => {
                          const vp = normalizePlate(String(v.plateNumber || v.licensePlate || ''));
                          return vp && (vp === normalizePlate(plate) || vp.endsWith(normalizePlate(plate)) || normalizePlate(plate).endsWith(vp));
                      });
                      if (!match) return entry;
                      return {
                          ...entry,
                          vehicleId: match.id,
                          // Do not assign driver from plate resolution — Roam match owns driver
                      };
                  });
              } catch (plateErr) {
                  console.warn('[Import] fuel pre-save normalize skipped', plateErr);
              }

              const saved = await Promise.all(entriesToSave.map((entry) => fuelService.createFuelEntry(entry)));

              if (hasSelfServeJaa && saved.length > 0 && batchId) {
                const bounds = fuelDateBounds(saved);
                await registerFuelCardWithRecon({
                  batchId,
                  sourceId: 'fuel_card_self',
                  dataPeriodStart: bounds.min,
                  dataPeriodEnd: bounds.max,
                  rowsCommitted: saved.length,
                });
              }

              try {
                  const [existing, inventory] = await Promise.all([
                      fuelService.getFuelEntries({
                        ...trailingDaysWindow(FUEL_ALERTS_TRAILING_DAYS),
                        limit: 500,
                      }),
                      fuelService.getFuelCards().catch(() => []),
                  ]);
                  const { pairs, summary } = buildJaaMatchUpdates(saved, existing, inventory);
                  const toApply = pairs.filter(
                    (p) =>
                      (p.status === 'matched' || p.status === 'amount_mismatch') &&
                      p.notes !== 'Already linked' &&
                      p.statementEntry &&
                      p.driverEntry,
                  );
                  if (toApply.length > 0) {
                      try {
                          const applied = await fuelService.applyJaaFuelMatches(toApply);
                          const sealed = (applied.results || []).filter(
                            (r) => r.ok === false && r.code === 'week_sealed',
                          ).length;
                          if (sealed > 0) {
                            toast.warning(
                              `Week is closed — rematch skipped for ${sealed} pair(s)`,
                            );
                          }
                      } catch (saveErr) {
                          console.warn('[Import] JAA match apply failed', saveErr);
                      }
                  }
                  setJaaMatchPairs(pairs as FuelMatchPair[]);
                  if (summary.matched > 0) {
                      toast.success(`Matched ${summary.matched} JAA fill(s) to driver logs`);
                  }
              } catch (matchErr) {
                  console.warn('[Import] JAA match step failed', matchErr);
              }
          }


          const IMPORT_CHUNK = 200;
          const chunkedImport = async <T,>(
            items: T[],
            runner: (chunk: T[]) => Promise<{ imported?: number; skipped?: number } | void>,
          ) => {
              let imported = 0;
              let skipped = 0;
              for (let i = 0; i < items.length; i += IMPORT_CHUNK) {
                  const chunk = items.slice(i, i + IMPORT_CHUNK);
                  const r = await runner(chunk);
                  imported += r?.imported ?? chunk.length;
                  skipped += r?.skipped ?? 0;
              }
              return { imported, skipped };
          };

          // Payment ledger lines: persist transaction-grain rows
          let paymentLinesFailed = 0;
          if (processedPaymentLedgerLines.length > 0) {
              try {
                  const plResult = await chunkedImport(
                      processedPaymentLedgerLines.map((l) => ({ ...l, batchId })),
                      (chunk) => api.importPaymentLedgerLines(chunk),
                  );
                  if (plResult.imported > 0) {
                      toast.success(`Imported ${plResult.imported} payment ledger line(s)`);
                  }
                  try {
                      await api.patchImportBatch(batchId, {
                          paymentLedgerLinesImported: plResult.imported,
                          paymentLedgerLinesSkipped: plResult.skipped,
                          usesPaymentLineSsot: true,
                      });
                  } catch {
                      /* non-fatal */
                  }
              } catch (plErr: unknown) {
                  paymentLinesFailed = 1;
                  const msg = plErr instanceof Error ? plErr.message : String(plErr);
                  toast.error(`Payment ledger line import failed: ${msg}`);
              }
          }
          setCommitProgress(70);

          let qualityFailed = 0;
          if (processedDriverQualitySnapshots.length > 0) {
              try {
                  const snaps = processedDriverQualitySnapshots.map((s) => ({ ...s, batchId }));
                  let imported = 0;
                  for (let i = 0; i < snaps.length; i += IMPORT_CHUNK) {
                      const chunk = snaps.slice(i, i + IMPORT_CHUNK);
                      const dqResult = await api.importDriverQualitySnapshots(batchId, chunk);
                      imported += dqResult.imported;
                  }
                  if (imported > 0) {
                      toast.success(`Saved ${imported} driver quality snapshot(s)`);
                  }
              } catch (dqErr: unknown) {
                  qualityFailed = 1;
                  const msg = dqErr instanceof Error ? dqErr.message : String(dqErr);
                  toast.error(`Driver quality snapshot import failed: ${msg}`);
              }
          }
          setCommitProgress(85);

          // Uber toll paybacks and take-backs go to the new toll system (the old dispute-refund store is gone).
          await readUberTollsIntoNewSystem(uberTollFilesFrom(uploadedFiles as Array<FileData & { rawFile?: File }>));
          // The just-read tolls change the weeks list (Toll Health, take-backs).
          queryClient.invalidateQueries({ queryKey: TOLL_V2_WEEKS_KEY });
          setCommitProgress(95);

          queryClient.invalidateQueries({ queryKey: ['driverMetrics'] });
          queryClient.invalidateQueries({ queryKey: ['trips'] });
          queryClient.invalidateQueries({ queryKey: ['ledgerDriversSummary'] });
          queryClient.invalidateQueries({ queryKey: ['batches'] });

          const verifyPassed =
              canonFailed === 0 &&
              paymentLinesFailed === 0 &&
              qualityFailed === 0;

          try {
              await api.patchImportBatch(batchId, {
                  status: verifyPassed ? 'completed' : 'error',
              });
          } catch (statusErr) {
              console.warn('[Import] Failed to finalize batch status', statusErr);
          }

          if (verifyPassed && batchId) {
              const appMeta = (session?.user?.app_metadata || {}) as Record<string, unknown>;
              const orgId =
                  (typeof appMeta.organizationId === 'string' && appMeta.organizationId.trim()) ||
                  session?.user?.id ||
                  null;
              // Statement period from payments_organization when present (R2-15).
              const coverageStart = periodStartYmd || tripBounds.min;
              const coverageEnd = periodEndYmd || tripBounds.max;
              await registerUberBundleWithRecon({
                  batchId,
                  organizationId: orgId,
                  coverageStart,
                  coverageEnd,
                  dataPeriodStart: tripBounds.min || coverageStart,
                  dataPeriodEnd: tripBounds.max || coverageEnd,
                  rowsCommitted: tripsForSave.length,
              });
          }

          setImportCanonicalSummary({
              eventsBuilt: canonicalEvents.length,
              inserted: canonInserted,
              skipped: canonSkipped,
              failed: canonFailed,
              verifyPassed,
          });
          setCommitProgress(100);
          
          setStep('success');
          return true;
      } catch (e: any) {
          if (batchId) {
              try {
                  await api.patchImportBatch(batchId, { status: 'error' });
              } catch {
                  /* best-effort */
              }
          }
          setError(e.message || "Failed to save trips");
          return false;
      } finally {
          setIsUploading(false);
      }
      });
      if (locked === undefined) {
          setIsUploading(false);
          toast.message('Another action is still running — try again when it finishes.');
      }
  };

  const reset = () => {
      setUploadedFiles([]);
      setProcessedData([]);
      setStep('select_platform');
      setImportGroup(null);
      setImportSearch('');
      setError(null);
      setWarning(null);
      setProcessedDisputeRefunds([]);
      setImportCanonicalSummary(null);
  };


  /** Phone Back on the check steps: one step at a time, and never drops the files without asking. */
  const [askDropFiles, setAskDropFiles] = useState(false);
  const backFromCheck = () => {
      if (isParsing || isUploading) return;
      if (step === 'preview_merged' && uploadedFiles.length > 0) setStep('review_files');
      else setAskDropFiles(true);
  };

  // --- Field Management Handlers (Simplified for this view) ---
  const [fieldNameInput, setFieldNameInput] = useState('');
  const [fieldTypeInput, setFieldTypeInput] = useState<FieldType>('text');

  const handleAddField = () => {
      if (!fieldNameInput) return;
      const key = fieldNameInput.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const newField: FieldDefinition = {
          key, label: fieldNameInput, type: fieldTypeInput, required: false, removable: true, isCustom: true, isVisible: true, isRequired: false
      };
      saveFields([...availableFields, newField]);
      setFieldNameInput('');
  };
  
  const deleteField = (key: string) => {
      saveFields(availableFields.filter(f => f.key !== key));
  };


  // --- Render Helpers ---

  const handleEditAnomaly = (id: string, type: 'trip' | 'driver' | 'vehicle', updatedData: any) => {
      if (!auditState) return;
      const newState = { ...auditState };
      
      if (type === 'trip' && newState.sanitized.trips) {
          const idx = newState.sanitized.trips.findIndex(t => t.data.id === id);
          if (idx !== -1) {
              // 1. Update Data
              newState.sanitized.trips[idx].data = { ...newState.sanitized.trips[idx].data, ...updatedData };
              // 2. Re-Audit
              const reAudit = DataSanitizer.auditTrip(newState.sanitized.trips[idx].data);
              newState.sanitized.trips[idx] = reAudit;
          }
      } else if (type === 'driver') {
          const idx = newState.sanitized.drivers.findIndex(d => d.data.driverId === id);
          if (idx !== -1) {
              newState.sanitized.drivers[idx].data = { ...newState.sanitized.drivers[idx].data, ...updatedData };
              const reAudit = DataSanitizer.auditDriver(newState.sanitized.drivers[idx].data);
              newState.sanitized.drivers[idx] = reAudit;
          }
      } else if (type === 'vehicle') {
          // Find by plate or ID
          const idx = newState.sanitized.vehicles.findIndex(v => (v.data.plateNumber === id || v.data.vehicleId === id));
          if (idx !== -1) {
              newState.sanitized.vehicles[idx].data = { ...newState.sanitized.vehicles[idx].data, ...updatedData };
              const reAudit = DataSanitizer.auditVehicle(newState.sanitized.vehicles[idx].data);
              newState.sanitized.vehicles[idx] = reAudit;
          }
      }
      
      // 3. Re-calculate Report Score & Summary (Simplified for now - strictly re-running report gen would be best but this is okay)
      // Actually, we should trigger a full report regen if we want the score to update.
      // But for Phase 4, just updating the record state is sufficient to remove it from the quarantine list if healthy.
      
      setAuditState(newState);
      if (type === 'trip') setProcessedData(newState.sanitized.trips?.map(t => t.data) || []);
      if (type === 'driver') setProcessedDriverMetrics(newState.sanitized.drivers.map(d => d.data));
      if (type === 'vehicle') setProcessedVehicleMetrics(newState.sanitized.vehicles.map(v => v.data));
  };

  const handleDismissAnomaly = (id: string, type: 'trip' | 'driver' | 'vehicle') => {
      if (!auditState) return;
      const newState = { ...auditState };
      
      if (type === 'trip') {
          const idx = newState.sanitized.trips.findIndex(t => t.data.id === id);
          if (idx !== -1) {
              newState.sanitized.trips[idx].issues = [];
              // Rudimentary count update - ideally we re-run audit
              newState.report.warningCount = Math.max(0, newState.report.warningCount - 1);
          }
      } else if (type === 'driver') {
          const idx = newState.sanitized.drivers.findIndex(d => d.data.driverId === id);
          if (idx !== -1) {
              newState.sanitized.drivers[idx].issues = [];
              newState.report.warningCount = Math.max(0, newState.report.warningCount - 1);
          }
      } else if (type === 'vehicle') {
          const idx = newState.sanitized.vehicles.findIndex(v => v.data.plateNumber === id || v.data.vehicleId === id);
          if (idx !== -1) {
              newState.sanitized.vehicles[idx].issues = [];
              newState.report.warningCount = Math.max(0, newState.report.warningCount - 1);
          }
      }
      setAuditState(newState);
  };

  const handleExcludeAnomaly = (id: string, type: 'trip' | 'driver' | 'vehicle') => {
      if (!auditState) return;
      const newState = { ...auditState };
      
      if (type === 'trip') {
          const idx = newState.sanitized.trips.findIndex(t => t.data.id === id);
          if (idx !== -1) {
              newState.sanitized.trips[idx].isExcluded = true;
              newState.report.warningCount = Math.max(0, newState.report.warningCount - 1);
          }
      } else if (type === 'driver') {
          const idx = newState.sanitized.drivers.findIndex(d => d.data.driverId === id);
          if (idx !== -1) {
              newState.sanitized.drivers[idx].isExcluded = true;
              newState.report.warningCount = Math.max(0, newState.report.warningCount - 1);
          }
      } else if (type === 'vehicle') {
          const idx = newState.sanitized.vehicles.findIndex(v => v.data.plateNumber === id || v.data.vehicleId === id);
          if (idx !== -1) {
              newState.sanitized.vehicles[idx].isExcluded = true;
              newState.report.warningCount = Math.max(0, newState.report.warningCount - 1);
          }
      }
      setAuditState(newState);
      
      // Update processed lists to remove excluded items
      if (type === 'trip') setProcessedData(newState.sanitized.trips.filter(t => !t.isExcluded).map(t => t.data));
      if (type === 'driver') setProcessedDriverMetrics(newState.sanitized.drivers.filter(d => !d.isExcluded).map(d => d.data));
      if (type === 'vehicle') setProcessedVehicleMetrics(newState.sanitized.vehicles.filter(v => !v.isExcluded).map(v => v.data));
  };

  const getFileIcon = (type: FileData['type']) => {
      if (type === 'uber_trip') return <div className="p-2 bg-blue-100 rounded-lg text-blue-600"><Merge className="h-5 w-5" /></div>;
      if (type === 'uber_payment') return <div className="p-2 bg-green-100 rounded-lg text-green-600"><CheckCircle className="h-5 w-5" /></div>;
      if (type === 'uber_payment_driver') return <div className="p-2 bg-emerald-100 rounded-lg text-emerald-600"><CheckCircle className="h-5 w-5" /></div>;
      if (type === 'uber_payment_org') return <div className="p-2 bg-teal-100 rounded-lg text-teal-600"><CheckCircle className="h-5 w-5" /></div>;
      if (type === 'uber_driver_quality') return <div className="p-2 bg-purple-100 rounded-lg text-purple-600"><Zap className="h-5 w-5" /></div>;
      if (type === 'uber_driver_activity') return <div className="p-2 bg-indigo-100 rounded-lg text-indigo-600"><Zap className="h-5 w-5" /></div>;
      if (type === 'uber_activity_timeline') return <div className="p-2 bg-violet-100 rounded-lg text-violet-600"><Clock className="h-5 w-5" /></div>;
      if (type === 'uber_vehicle_performance') return <div className="p-2 bg-orange-100 rounded-lg text-orange-600"><Car className="h-5 w-5" /></div>;
      if (type === 'uber_driver_time_distance') return <div className="p-2 bg-indigo-100 rounded-lg text-indigo-600"><Clock className="h-5 w-5" /></div>;
      if (type === 'uber_vehicle_time_distance') return <div className="p-2 bg-indigo-100 rounded-lg text-indigo-600"><Car className="h-5 w-5" /></div>;
      if (type === 'fuel_statement') return <div className="p-2 bg-rose-100 rounded-lg text-rose-600"><Fuel className="h-5 w-5" /></div>;
      return <div className="p-2 bg-slate-100 rounded-lg text-slate-600"><FileText className="h-5 w-5" /></div>;
  };

  const getFileBadge = (type: FileData['type']) => {
      if (type === 'uber_trip') return <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-200 border-blue-200">Trip Activity</Badge>;
      if (type === 'uber_payment') return <Badge className="bg-green-100 text-green-700 hover:bg-green-200 border-green-200">Payment Order</Badge>;
      if (type === 'uber_payment_driver') return <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-emerald-200">Driver Payment</Badge>;
      if (type === 'uber_payment_org') return <Badge className="bg-teal-100 text-teal-700 hover:bg-teal-200 border-teal-200">Org. Payment</Badge>;
      if (type === 'uber_driver_quality') return <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-200 border-purple-200">Driver Quality</Badge>;
      if (type === 'uber_activity_timeline') return <Badge className="bg-violet-100 text-violet-700 hover:bg-violet-200 border-violet-200">Activity Timeline</Badge>;
      if (type === 'uber_vehicle_performance') return <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-200 border-orange-200">Vehicle Perf.</Badge>;
      if (type === 'uber_driver_activity') return <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border-indigo-200">Driver Activity</Badge>;
      if (type === 'uber_driver_time_distance') return <Badge className="bg-cyan-100 text-cyan-700 hover:bg-cyan-200 border-cyan-200">Driver Time</Badge>;
      if (type === 'uber_vehicle_time_distance') return <Badge className="bg-cyan-100 text-cyan-700 hover:bg-cyan-200 border-cyan-200">Vehicle Time</Badge>;
      if (type === 'uber_rental_contract') return <Badge className="bg-yellow-100 text-yellow-700 hover:bg-yellow-200 border-yellow-200">Rental Contract</Badge>;
      if (type === 'fuel_statement') return <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-200 border-rose-200">Fuel Statement</Badge>;
      return <Badge variant="secondary">Generic CSV</Badge>;
  };

  // --- Uber Fleet vehicle/driver sync (Vehicles API; trips still via CSV) ---
  const handleUberSync = async () => {
    setIsParsing(true);
    setWarning(null);
    setError(null);

    try {
      // Ensure org client-credentials token, then sync vehicles/drivers
      try {
        await api.connectUberFleet();
      } catch (connectErr: any) {
        if (connectErr?.code === 'SECRETS_MISSING') {
          setError(
            'Uber Fleet server secrets are not set. Open Settings → Integrations → Setup, then set UBER_CLIENT_ID / UBER_CLIENT_SECRET.',
          );
          return;
        }
        // If already connected / token mint race — still try sync
        if (!String(connectErr?.message || '').toLowerCase().includes('already')) {
          console.warn('[UberFleet] connect before sync:', connectErr);
        }
      }

      const summary = await api.syncUberFleet();
      const matched = summary.vehiclesMatched ?? 0;
      const linked = summary.driversLinked ?? 0;
      const unmatched = summary.unmatchedUberVehicles?.length ?? 0;
      setWarning(
        `Uber Fleet sync: ${matched} vehicle(s) matched, ${linked} driver(s) linked` +
          (unmatched ? `, ${unmatched} unmatched on Uber` : '') +
          '. Trip earnings still import from CSV uploads.',
      );
      if (summary.errors?.length) {
        setError(summary.errors.slice(0, 3).join('; '));
      }
    } catch (e: any) {
      setError(e?.message || 'Uber Fleet sync failed');
    } finally {
      setIsParsing(false);
    }
  };

  return (
    <div className="dc space-y-6 max-md:space-y-0">
      <div className="flex flex-col max-md:[&:not(:has(button:not(.max-md\\:hidden)))]:hidden md:flex-row md:items-center justify-between gap-4">
        <div className="hidden md:block">
          <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Data Center</h2>
          <p className="text-slate-500 dark:text-slate-400">
            Import and export your fleet data
          </p>
        </div>
        <div className="flex gap-2">
           {activeTab === 'import' && (
           <Dialog open={manageFieldsOpen} onOpenChange={setManageFieldsOpen}>
                <PhoneActions><BarIcon label="Fields" icon={Settings} aria-haspopup="dialog" onClick={() => setManageFieldsOpen(true)} /></PhoneActions>
                <DialogTrigger asChild>
                    <Button variant="outline" size="sm" className="max-md:hidden">
                        <Settings className="h-4 w-4 mr-2" />
                        Fields
                    </Button>
                </DialogTrigger>
                <DialogContent className="dc-sheet max-w-3xl max-h-[80vh]">
                    <DialogHeader>
                        <DialogTitle><span className="max-md:hidden">Manage System Fields</span><span className="md:hidden">Columns to use</span></DialogTitle>
                        <DialogDescription>
                            <span className="max-md:hidden">Select which columns should be parsed for each file. Uncheck columns to ignore them.</span>
                            <span className="md:hidden">Untick a column to leave it out.</span>
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4 overflow-y-auto max-h-[60vh]">
                        {uploadedFiles.map(file => (
                            <div key={file.id} className="border rounded-lg p-4 bg-slate-50 dark:bg-slate-900">
                                <div className="flex items-center justify-between mb-3">
                                    <div className="flex items-center gap-2">
                                        <FileText className="h-4 w-4 text-indigo-500" />
                                        <span className="font-semibold text-sm">{file.name}</span>
                                    </div>
                                    <Badge variant="outline" className="bg-white">{file.type}</Badge>
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                                    {file.headers.map(header => (
                                        <div key={header} className="flex items-center space-x-2 bg-white dark:bg-slate-800 p-2 rounded border border-slate-100 dark:border-slate-700">
                                            <Checkbox 
                                                id={`col-${file.id}-${header}`} 
                                                checked={!disabledColumns[file.id]?.includes(header)}
                                                onCheckedChange={(checked) => {
                                                    setDisabledColumns(prev => {
                                                        const current = prev[file.id] || [];
                                                        if (checked) {
                                                            return { ...prev, [file.id]: current.filter(h => h !== header) };
                                                        } else {
                                                            return { ...prev, [file.id]: [...current, header] };
                                                        }
                                                    });
                                                }}
                                            />
                                            <Label htmlFor={`col-${file.id}-${header}`} className="text-xs truncate cursor-pointer select-none" title={header}>
                                                {header}
                                            </Label>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                        {uploadedFiles.length === 0 && (
                            <div className="text-center text-slate-500 py-8 max-md:text-[15px]">
                                No files uploaded.
                            </div>
                        )}
                    </div>
                </DialogContent>
           </Dialog>
           )}

           {activeTab === 'import' && (step !== 'select_platform' && step !== 'upload' && step !== 'success') && (
               <Button variant="ghost" className="max-md:hidden" onClick={reset}>Cancel</Button>
           )}
        </div>
      </div>

      {/* Top-Level Tab Switcher */}
      <PhoneFixed>
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-md:rounded-[16px] max-md:border max-md:border-[#eef0f6] max-md:bg-white max-md:w-full [&>button]:max-md:rounded-[12px] [&>button]:max-md:text-[15px] [&>button]:max-md:font-semibold [&>button]:max-md:min-h-12 [&>button]:max-md:flex-1">
        {can('data.import') && (
        <button
          onClick={() => setActiveTab('import')}
          className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
            activeTab === 'import'
              ? 'bg-white text-slate-900 shadow-sm max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:text-white'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Import
        </button>
        )}
        {can('data.export') && (
        <button
          onClick={() => setActiveTab('export')}
          className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
            activeTab === 'export'
              ? 'bg-white text-slate-900 shadow-sm max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:text-white'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Export
        </button>
        )}
        {can('data.backfill') && (
        <button
          onClick={() => setActiveTab('delete')}
          className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
            activeTab === 'delete'
              ? 'bg-white text-slate-900 shadow-sm max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:text-white'
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          Delete
        </button>
        )}
      </div>
      </PhoneFixed>

      {/* ═══ DELETE TAB ═══ */}
      {activeTab === 'delete' && can('data.backfill') && <DeleteCenter />}

      {/* ═══ EXPORT TAB ═══ */}
      {activeTab === 'export' && can('data.export') && <ExportCenter />}

      {/* ═══ IMPORT TAB (all existing import content below) ═══ */}
      {activeTab === 'import' && can('data.import') && (<>

      {error && (
        <Alert variant="destructive" className="max-md:mb-3 max-md:rounded-[20px]">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle className="max-md:hidden">Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}



      {/* TRIP RE-IMPORT FLOW (Phase 4) */}
      {showTripReImport && (
        <TripReImportFlow
          onBack={() => setShowTripReImport(null)}
          platformFilter={showTripReImport === 'all' ? undefined : showTripReImport}
        />
      )}

      {/* BULK ENTITY IMPORT FLOW (Phase 5) */}
      {bulkImportType && (
        <BulkEntityImportFlow entityType={bulkImportType} onBack={() => setBulkImportType(null)} />
      )}

      {/* FULL SYSTEM RESTORE (Phase 7) */}
      {showFullRestore && (
        <SystemBackupRestore onBack={() => setShowFullRestore(false)} />
      )}

      {/* STEP 0: SELECT PLATFORM — Grouped drill-in view */}
      {step === 'select_platform' && !showTripReImport && !bulkImportType && !showFullRestore && (() => {

        // ── Card definitions with descriptions ──
        const allImportCards: Record<string, Array<{ id: string; icon: React.ReactNode | string; color: string; subtext?: string; description: string; action?: () => void }>> = {
          'platform': [
            { id: 'Uber Sync', icon: isParsing ? <Zap className="h-6 w-6" /> : <CloudDownload className="h-6 w-6" />, color: 'bg-indigo-600 text-white', description: 'Sync Uber Fleet vehicles & driver assignments (trips still via CSV)', action: handleUberSync },
            { id: 'Uber', icon: 'UB', color: 'bg-black text-white', description: 'Upload Uber Trip Activity and Payment Orders CSV files. Optional: paste or upload Uber app activity timeline for the Activity tab.' },
            { id: 'InDrive', icon: 'IN', color: 'bg-blue-500 text-white', description: 'Upload your InDrive trip export CSV file' },
          ],
          'trips': [
            { id: 'Trip Re-Import', icon: <MapPin className="h-6 w-6" />, color: 'bg-violet-600 text-white', subtext: 'CSV with Ledger', description: 'Re-import all trip records from CSV with automatic ledger reconciliation', action: () => setShowTripReImport('all') },
            { id: 'Uber Trips Import', icon: 'UB', color: 'bg-black text-white', subtext: 'Uber Only', description: 'Import only Uber platform trips from a CSV file — non-Uber rows are filtered out', action: () => setShowTripReImport('Uber') },
            { id: 'InDrive Trips Import', icon: 'IN', color: 'bg-blue-500 text-white', subtext: 'InDrive Only', description: 'Import only InDrive platform trips from a CSV file — non-InDrive rows are filtered out', action: () => setShowTripReImport('InDrive') },
            { id: 'Roam Trips Import', icon: 'RM', color: 'bg-violet-500 text-white', subtext: 'Roam Only', description: 'Import only Roam (formerly GoRide) trips from a CSV — non-Roam rows are filtered out', action: () => setShowTripReImport('Roam') },
          ],
          'drivers': [
            { id: 'Driver Import', icon: <Users className="h-6 w-6" />, color: 'bg-teal-600 text-white', subtext: 'Bulk CSV', description: 'Bulk import driver profiles with contact and license details from CSV', action: () => setBulkImportType('driver') },
          ],
          'vehicles': [
            { id: 'Vehicle Import', icon: <Car className="h-6 w-6" />, color: 'bg-sky-600 text-white', subtext: 'Bulk CSV', description: 'Bulk import vehicle records with plate, VIN, and registration from CSV', action: () => setBulkImportType('vehicle') },
          ],
          'fuel': hasSelfServeJaa
            ? [{ id: 'Fuel', icon: <Fuel className="h-6 w-6" />, color: 'bg-amber-500 text-white', description: 'Upload your own self-serve gas card statement. Roam-issued cards are uploaded by Roam.' }]
            : [],
          'toll': [
            { id: 'Toll Tag Import', icon: <Tag className="h-6 w-6" />, color: 'bg-orange-600 text-white', subtext: 'Bulk CSV', description: 'Import toll tag inventory with tag numbers and vehicle assignments', action: () => setBulkImportType('tollTag') },
            { id: 'Toll Plaza Import', icon: <Building2 className="h-6 w-6" />, color: 'bg-stone-600 text-white', subtext: 'Bulk CSV', description: 'Import toll plaza database with GPS coordinates and rates', action: () => setBulkImportType('tollPlaza') },
          ],
          'finance': [
            { id: 'Transaction Import', icon: <DollarSign className="h-6 w-6" />, color: 'bg-amber-600 text-white', subtext: 'Bulk CSV', description: 'Bulk import financial transactions from CSV', action: () => setBulkImportType('transaction') },
            { id: 'Equipment Import', icon: <Wrench className="h-6 w-6" />, color: 'bg-cyan-600 text-white', subtext: 'Bulk CSV', description: 'Bulk import fleet equipment assignments from CSV', action: () => setBulkImportType('equipment') },
            { id: 'Inventory Import', icon: <Package className="h-6 w-6" />, color: 'bg-fuchsia-600 text-white', subtext: 'Bulk CSV', description: 'Bulk import stock inventory with reorder points from CSV', action: () => setBulkImportType('inventory') },
            { id: 'Claim Import', icon: <ShieldAlert className="h-6 w-6" />, color: 'bg-red-600 text-white', subtext: 'Bulk CSV', description: 'Bulk import claims and dispute records from CSV', action: () => setBulkImportType('claim') },
          ],
          'system': [
            { id: 'Full Restore', icon: <HardDrive className="h-6 w-6" />, color: 'bg-slate-900 text-white', subtext: 'ZIP Backup', description: 'Restore entire system from a previously exported ZIP backup', action: () => setShowFullRestore(true) },
          ],
        };

        // ── Group definitions ──
        const importGroups: CategoryGroup[] = [
          { id: 'platform', title: 'Platform Imports', description: 'Import trip data from rideshare platforms via API sync or CSV upload', icon: <Globe className="h-5 w-5" />, iconColor: 'bg-indigo-50 text-indigo-600', itemCount: allImportCards['platform'].length },
          { id: 'trips', title: 'Trips & Earnings', description: 'Re-import trip records — all platforms or filter by Uber, InDrive, or Roam', icon: <MapPin className="h-5 w-5" />, iconColor: 'bg-violet-50 text-violet-600', itemCount: allImportCards['trips'].length },
          { id: 'drivers', title: 'Drivers & Staff', description: 'Bulk import driver profiles from CSV', icon: <Users className="h-5 w-5" />, iconColor: 'bg-teal-50 text-teal-600', itemCount: allImportCards['drivers'].length },
          { id: 'vehicles', title: 'Fleet & Vehicles', description: 'Bulk import vehicle records from CSV', icon: <Car className="h-5 w-5" />, iconColor: 'bg-sky-50 text-sky-600', itemCount: allImportCards['vehicles'].length },
          { id: 'fuel', title: 'Fuel', description: 'Upload a self-serve gas card statement. Roam-issued cards are uploaded by Roam.', icon: <Fuel className="h-5 w-5" />, iconColor: 'bg-amber-50 text-amber-600', itemCount: allImportCards['fuel'].length },
          { id: 'toll', title: 'Toll Management', description: 'Import toll tags and plaza databases (toll files go in Week Reconciliation step 1)', icon: <CreditCard className="h-5 w-5" />, iconColor: 'bg-emerald-50 text-emerald-600', itemCount: allImportCards['toll'].length },
          { id: 'finance', title: 'Finance & Assets', description: 'Import transactions, equipment, inventory, and claims', icon: <DollarSign className="h-5 w-5" />, iconColor: 'bg-amber-50 text-amber-700', itemCount: allImportCards['finance'].length },
          { id: 'system', title: 'System & Backup', description: 'Export data backups or restore from a previous backup file', icon: <HardDrive className="h-5 w-5" />, iconColor: 'bg-slate-100 text-slate-600', itemCount: allImportCards['system'].length },
        ];

        const pickCard = (card: { id: string; action?: () => void }) => {
          if (card.action) {
            card.action();
          } else {
            setSelectedPlatform(card.id);
            setStep('upload');
          }
        };

        // ── Drilled-in group ──
        const activeGroupCards = importGroup ? allImportCards[importGroup] || [] : [];
        const activeGroupMeta = importGroup ? importGroups.find(g => g.id === importGroup) : null;

        // ── Search filtering ──
        const q = importSearch.toLowerCase().trim();
        const cardMatchesSearch = (card: { id: string; description: string; subtext?: string }) => {
          if (!q) return true;
          return card.id.toLowerCase().includes(q) || card.description.toLowerCase().includes(q) || (card.subtext || '').toLowerCase().includes(q);
        };
        const groupMatchesSearch = (groupId: string) => {
          if (!q) return true;
          const grp = importGroups.find(g => g.id === groupId);
          if (grp && (grp.title.toLowerCase().includes(q) || grp.description.toLowerCase().includes(q))) return true;
          return (allImportCards[groupId] || []).some(c => cardMatchesSearch(c));
        };
        const filteredGroups = importGroups.filter(g => g.itemCount > 0 && groupMatchesSearch(g.id));
        const filteredCards = activeGroupCards.filter(c => cardMatchesSearch(c));

        return (
        <div className="space-y-6 max-md:space-y-0">
          {/* Search bar — visible at both levels */}
          <PhoneSearch value={importSearch} onChange={setImportSearch} label="Search imports">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              value={importSearch}
              onChange={e => setImportSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') { if (importSearch) setImportSearch(''); else if (importGroup) { setImportGroup(null); setImportSearch(''); } } }}
              placeholder={importGroup ? `Filter ${activeGroupMeta?.title || 'imports'}...` : 'Search all import categories...'}
              className="pl-9 pr-8 h-9 text-sm"
            />
            {importSearch && (
              <button onClick={() => setImportSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors" aria-label="Clear search">
                <XIcon className="h-4 w-4" />
              </button>
            )}
          </div>
          </PhoneSearch>

          {!importGroup ? (
            <>
              {/* GROUP OVERVIEW */}
              <div className="text-center space-y-2 max-md:hidden">
                <h3 className="text-lg font-medium text-slate-900">Import Data</h3>
                <p className="text-slate-500">Select a category to see available import options.</p>
              </div>
              {filteredGroups.length > 0 ? (
                <div role={phone ? 'list' : undefined} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-md:list-none max-md:gap-2.5">
                  {filteredGroups.map(group => (
                    <CategoryGroupCard key={group.id} group={group} onClick={(id) => { setImportGroup(id); setImportSearch(''); }} />
                  ))}
                </div>
              ) : (
                <div className="text-center py-10 text-slate-400">
                  <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm font-medium">No categories match &ldquo;{importSearch}&rdquo;</p>
                  <p className="text-xs mt-1">Try a different term like &ldquo;fuel&rdquo;, &ldquo;driver&rdquo;, or &ldquo;toll&rdquo;</p>
                </div>
              )}
            </>
          ) : (
            <>
              {/* DRILLED-IN VIEW */}
              <div className="flex items-center gap-3 max-md:hidden">
                <PhoneTitle title={activeGroupMeta?.title} level={1} onBack={() => { setImportGroup(null); setImportSearch(''); }} />
                <Button variant="ghost" size="sm" onClick={() => { setImportGroup(null); setImportSearch(''); }} className="max-md:hidden text-slate-500 hover:text-slate-700">
                  <ArrowLeft className="h-4 w-4 mr-1" /> Back
                </Button>
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Import Data &rsaquo; {activeGroupMeta?.title}</p>
                  <h3 className="text-lg font-medium text-slate-900 leading-tight max-md:hidden">{activeGroupMeta?.title}</h3>
                  <p className="text-sm text-slate-500">{activeGroupMeta?.description}</p>
                </div>
              </div>
            
              <div role={phone ? 'list' : undefined} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-md:list-none max-md:gap-2.5">
                {filteredCards.map((card) => phone ? (
                  <PhoneRow
                    key={card.id}
                    lead={<span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-bold [&>svg]:h-5 [&>svg]:w-5 ${card.color}`}>{card.icon}</span>}
                    title={card.id}
                    sub={<span className="line-clamp-2">{card.description}</span>}
                    onClick={() => pickCard(card)}
                  />
                ) : (
                  <Card
                    key={card.id}
                    onClick={() => pickCard(card)}
                    className="cursor-pointer transition-all duration-200 hover:border-slate-400 hover:shadow-md"
                  >
                    <CardContent className="flex flex-col items-center justify-center p-6 space-y-4">
                      <div className={`h-12 w-12 rounded-full ${card.color} flex items-center justify-center font-bold text-lg`}>
                        {card.icon}
                      </div>
                      <div className="text-center">
                        <h4 className="font-semibold">{card.id}</h4>
                        <p className="text-xs text-slate-500 mt-1">{card.subtext || 'CSV Import'}</p>
                        <p className="text-[11px] text-slate-400 mt-1.5 line-clamp-2 max-w-[180px] mx-auto">{card.description}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
              {filteredCards.length === 0 && q && (
                <div className="text-center py-10 text-slate-400">
                  <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm font-medium">No imports match &ldquo;{importSearch}&rdquo; in {activeGroupMeta?.title}</p>
                </div>
              )}
            </>
          )}
        </div>
        );
      })()}

      {/* STEP 1: UPLOAD */}
      {step === 'upload' && (
        <Card>
          <PhoneTitle title={`Upload ${selectedPlatform}`} level={2} onBack={isParsing || isUploading ? undefined : () => setStep('select_platform')} />
          <CardHeader>
            <div className="flex justify-between items-center">
                <div>
                    <CardTitle className="max-md:hidden">Upload {selectedPlatform} Data</CardTitle>
                    <CardDescription>
                        {selectedPlatform === 'Uber' 
                        ? 'Upload "Trip Activity" AND "Payment Orders" files together. Optional activity timeline is below.' 
                        : selectedPlatform === 'Fuel'
                        ? 'Upload JAA StatementDetails.xls (or a flat fuel CSV). Summary files are not used for fill matching.'
                        : `Upload your ${selectedPlatform} CSV export files.`}
                    </CardDescription>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => downloadTemplate(availableFields)} disabled={isParsing || isUploading}>
                        <CloudDownload className="mr-2 h-4 w-4" /> Template
                    </Button>
                    <Button variant="ghost" size="sm" className="max-md:hidden" onClick={() => setStep('select_platform')} disabled={isParsing || isUploading}>
                        Change Platform
                    </Button>
                </div>
            </div>
          </CardHeader>
          <CardContent>
            <div 
              {...getRootProps()} 
              aria-label="Upload CSV or Excel import files"
              className={`
                border-2 border-dashed rounded-lg p-16 max-md:rounded-[20px] max-md:p-8 text-center cursor-pointer transition-all duration-200
                ${isDragActive ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:border-indigo-400 hover:bg-slate-50'}
                ${(isParsing || isUploading) ? 'pointer-events-none opacity-60' : ''}
              `}
            >
              <input {...getInputProps()} />
              <div className="flex flex-col items-center justify-center space-y-4">
                <div className="h-20 w-20 rounded-full bg-indigo-100 flex items-center justify-center">
                  <Layers className="h-10 w-10 text-indigo-600" />
                </div>
                {isParsing ? (
                   <p className="text-lg font-medium animate-pulse">Parsing files...</p>
                ) : (
                  <div>
                    <p className="text-xl font-medium text-slate-900">
                      <span className="max-md:hidden">Drag & Drop CSV or Excel</span><span className="md:hidden">Choose CSV or Excel files</span>
                    </p>
                    <p className="text-slate-500 mt-2">
                      .csv, .xls, .xlsx<span className="max-md:hidden"> — or click to select</span>
                    </p>
                  </div>
                )}
              </div>
            </div>
            {selectedPlatform === 'Uber' && (
              <div className="mt-6">
                <UberActivityTimelineImportPanel />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* STEP 2: REVIEW FILES */}
      {activeTab === 'import' && step !== 'select_platform' && step !== 'upload' && step !== 'success' && (
        <PhoneTitle title={step === 'review_files' ? 'Check files' : 'Check import'} level={2} onBack={backFromCheck} />
      )}
      <ConfirmPopup
        open={askDropFiles}
        onOpenChange={setAskDropFiles}
        title="Remove these files?"
        confirmLabel="Remove files"
        cancelLabel="Keep files"
        danger
        onConfirm={() => { setAskDropFiles(false); reset(); }}
        testId="import-drop-files"
      >
        <p>Nothing has been imported yet.</p>
      </ConfirmPopup>

      {step === 'review_files' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-4">
                  <h3 className="text-lg font-medium">Staged Files ({uploadedFiles.length})</h3>
                  <div className="grid gap-3">
                      {uploadedFiles.map(file => (
                          <div key={file.id} className="bg-white border rounded-lg p-4 flex items-center justify-between shadow-sm">
                              <div className="flex items-center gap-4">
                                  {getFileIcon(file.type)}
                                  <div>
                                      <div className="flex items-center gap-2">
                                          <p className="font-medium text-slate-900">{file.name}</p>
                                          {getFileBadge(file.type)}
                                          {file.reportDate && (
                                              <Badge variant="outline" className="text-xs font-normal">
                                                  {new Date(file.reportDate).toLocaleDateString()}
                                              </Badge>
                                          )}
                                      </div>
                                      <div className="space-y-1 mt-1">
                                          <p className="text-xs text-slate-500">
                                              {file.rows.length} rows &bull; {file.headers.length} columns
                                          </p>
                                          {file.validationErrors && file.validationErrors.length > 0 && (
                                              <div className="text-xs text-red-600 font-medium flex flex-col gap-0.5">
                                                  {file.validationErrors.map((err, i) => (
                                                      <span key={i} className="flex items-center">
                                                          <AlertCircle className="h-3 w-3 mr-1 inline" /> {err}
                                                      </span>
                                                  ))}
                                              </div>
                                          )}
                                      </div>
                                  </div>
                              </div>
                              <Button variant="ghost" size="icon" onClick={() => removeFile(file.id)} className="text-slate-400 hover:text-red-500">
                                  <XIcon className="h-4 w-4" />
                              </Button>
                          </div>
                      ))}
                      
                      <div {...getRootProps()} className="border-2 border-dashed border-slate-200 rounded-lg p-4 flex items-center justify-center cursor-pointer hover:bg-slate-50 text-slate-500 text-sm">
                          <input {...getInputProps()} />
                          <Plus className="h-4 w-4 mr-2" /> Add more files
                      </div>
                  </div>
              </div>

              <div>
                  <Card className="bg-slate-50 border-slate-200">
                      <CardHeader>
                          <CardTitle className="text-base">Merge Strategy</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                          <div className="text-sm text-slate-600 space-y-2">
                              <p>We will attempt to join data using:</p>
                              <div className="flex items-center gap-2 font-mono text-xs bg-white p-2 border rounded">
                                  <Badge variant="outline" className="text-[10px]">KEY</Badge>
                                  Trip UUID
                              </div>
                          </div>
                          
                          <div className="pt-4 border-t border-slate-200">
                              <div className="flex justify-between text-sm mb-2">
                                  <span className="text-slate-500">Trip Sources:</span>
                                  <span className="font-medium">{uploadedFiles.filter(f => f.type === 'uber_trip').length}</span>
                              </div>
                              <div className="flex justify-between text-sm mb-4">
                                  <span className="text-slate-500">Payment Sources:</span>
                                  <span className="font-medium">{uploadedFiles.filter(f => f.type === 'uber_payment').length}</span>
                              </div>
                              <div className="flex justify-between text-sm mb-4">
                                  <span className="text-slate-500">Performance Sources:</span>
                                  <span className="font-medium">{uploadedFiles.filter(f => f.type.includes('driver_quality') || f.type.includes('vehicle_performance')).length}</span>
                              </div>

                              <div className="flex flex-col gap-2 w-full">
                                  <Button onClick={handleAnalyze} className="w-full bg-violet-600 hover:bg-violet-700 shadow-sm" size="lg" disabled={isParsing}>
                                      {isParsing ? (
                                        <>
                                            <div className="animate-spin mr-2 h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                                            AI Analyzing...
                                        </>
                                      ) : (
                                        <>Analyze Fleet with AI <Zap className="ml-2 h-4 w-4" /></>
                                      )}
                                  </Button>
                              </div>
                          </div>
                      </CardContent>
                  </Card>
                  {selectedPlatform === 'Uber' && (
                    <div className="mt-4">
                      <UberActivityTimelineImportPanel />
                    </div>
                  )}
              </div>
          </div>
      )}

      {/* STEP 3: PREVIEW & CONFIRM */}
      {step === 'preview_merged' && (
          <div className="flex flex-col gap-4 max-h-[calc(100vh-120px)] min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain pr-1 -mr-1">

              {/* Import Health & Reconciliation */}
              <CollapsibleSection
                  title="Import Health"
                  icon={<ShieldCheck className="h-5 w-5 text-emerald-500" />}
                  defaultOpen={true}
              >
                  <p className="text-[11px] text-slate-500 mb-3 flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="font-normal text-slate-600 border-slate-300 bg-white">
                          Preview (pre-post)
                      </Badge>
                      <span>
                          Figures below are computed from staged CSVs only. Nothing is financial truth until you confirm import — then trips and ledger rows are posted.
                      </span>
                  </p>
                  {/* Import Health Summary */}
                  <Card className="mb-4">
                      <CardContent className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                          <div>
                              <div className="flex items-center gap-2">
                                  <span className="text-sm font-semibold text-slate-900">
                                      Import Health Check
                                  </span>
                                  <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-xs">
                                      {auditState?.report.status === 'critical'
                                        ? 'Blocked'
                                        : auditState?.report.status === 'warning'
                                        ? 'Warnings'
                                        : 'Healthy'}
                                  </Badge>
                              </div>
                              <p className="text-xs text-slate-500 mt-1">
                                  We compare your Uber CSVs to Uber&apos;s statement before saving anything.
                              </p>
                              {warning && !auditState && (
                                  <p className="text-[11px] text-amber-700 mt-1">
                                      {warning}
                                  </p>
                              )}
                          </div>

                          <div className="flex flex-wrap gap-6 text-sm">
                              <div className="flex flex-col">
                                  <span className="text-xs text-slate-500 uppercase tracking-wide">
                                      Trips
                                  </span>
                                  <span className="text-lg font-semibold text-slate-900">
                                      {processedData.filter(t => t.status === 'Completed').length}
                                  </span>
                              </div>
                              <div className="flex flex-col">
                                  <span className="text-xs text-slate-500 uppercase tracking-wide">
                                      Uber Total Earnings (statement)
                                  </span>
                                  <span className="text-lg font-semibold text-slate-900">
                                      {toCurrency(processedOrganizationMetrics[0]?.totalEarnings)}
                                  </span>
                              </div>
                          </div>
                      </CardContent>
                  </Card>

                  <ImportReconciliationSummary
                      organizationMetrics={processedOrganizationMetrics[0]}
                      paymentLines={processedPaymentLedgerLines}
                      trips={processedData}
                  />

                  {/* Uber Reconciliation (SSOT vs Roam) */}
                  <Card>
                      <CardHeader className="pb-3">
                          <div className="flex flex-wrap items-center gap-2">
                              <CardTitle className="text-base">
                                  Uber Reconciliation (SSOT vs Roam)
                              </CardTitle>
                              <Badge variant="outline" className="text-[10px] font-normal text-slate-500 border-slate-200">
                                  Preview
                              </Badge>
                          </div>
                          <CardDescription className="text-xs">
                              {importUberReconciliation.hasSsot
                                ? 'Uses Uber statement columns from payments_driver / organization CSVs (not rolled-up trip fare lines).'
                                : 'Add payments_driver.csv for statement-level totals; until then, figures below use trip rollups.'}
                          </CardDescription>
                      </CardHeader>
                      <CardContent className="p-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                              {/* Left: Uber Statement */}
                              <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                                  <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">
                                      Uber Statement (SSOT)
                                  </p>
                                  <div className="space-y-1.5">
                                      <div className="flex justify-between">
                                          <span className="text-slate-600">Total Earnings</span>
                                          <span className="font-medium">
                                              {toCurrency(importUberReconciliation.totalEarnings)}
                                          </span>
                                      </div>
                                      <div className="flex justify-between">
                                          <span className="text-slate-600">Net fare</span>
                                          <span className="font-medium">
                                              {toCurrency(importUberReconciliation.netFare)}
                                          </span>
                                      </div>
                                      <div className="flex justify-between">
                                          <span className="text-slate-600">Promotions</span>
                                          <span className="font-medium">
                                              {toCurrency(importUberReconciliation.promotions)}
                                          </span>
                                      </div>
                                      <div className="flex justify-between">
                                          <span className="text-slate-600">Tips (statement)</span>
                                          <span className="font-medium">
                                              {toCurrency(importUberReconciliation.tipsStatement)}
                                          </span>
                                      </div>
                                      <div className="flex justify-between">
                                          <span className="text-slate-600">Refunds &amp; expenses</span>
                                          <span className="font-medium">
                                              {toCurrency(importUberReconciliation.refundsTotal)}
                                          </span>
                                      </div>
                                  </div>
                              </div>

                              {/* Right: Roam Import — hierarchical breakdown (collapsed by default) */}
                              <div className="rounded-lg border border-slate-200 p-3 bg-white">
                                  <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">
                                      Roam Import (this batch)
                                  </p>
                                  <div className="space-y-0 divide-y divide-slate-100">
                                      <Collapsible
                                          defaultOpen={false}
                                          className="py-1 first:pt-0 [&[data-state=open]_.roam-import-chevron]:rotate-180"
                                      >
                                          <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-md py-2 px-1 -mx-1 text-left hover:bg-slate-50/80 outline-none focus-visible:ring-2 focus-visible:ring-slate-300">
                                              <span className="text-sm font-medium text-slate-900">
                                                  Period Total Earnings
                                              </span>
                                              <span className="flex items-center gap-2 shrink-0">
                                                  <span className="text-sm font-semibold tabular-nums text-slate-900">
                                                      {toCurrency(importUberReconciliation.periodTotal)}
                                                  </span>
                                                  <ChevronDown className="roam-import-chevron h-4 w-4 text-slate-400 transition-transform duration-200" />
                                              </span>
                                          </CollapsibleTrigger>
                                          <CollapsibleContent>
                                              <ul className="mb-2 mt-0.5 ml-1 space-y-1 border-l border-slate-200 pl-3 text-sm text-slate-600">
                                                  <li className="flex justify-between gap-4">
                                                      <span>Net fare</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.netFare)}
                                                      </span>
                                                  </li>
                                                  <li className="flex justify-between gap-4">
                                                      <span>Promotions</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.promotions)}
                                                      </span>
                                                  </li>
                                                  <li className="flex justify-between gap-4">
                                                      <span>Tips</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.tipsPeriod)}
                                                      </span>
                                                  </li>
                                              </ul>
                                          </CollapsibleContent>
                                      </Collapsible>

                                      <Collapsible
                                          defaultOpen={false}
                                          className="py-1 [&[data-state=open]_.roam-import-chevron]:rotate-180"
                                      >
                                          <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-md py-2 px-1 -mx-1 text-left hover:bg-slate-50/80 outline-none focus-visible:ring-2 focus-visible:ring-slate-300">
                                              <span className="text-sm font-medium text-slate-900">
                                                  Refunds &amp; Expenses
                                              </span>
                                              <span className="flex items-center gap-2 shrink-0">
                                                  <span className="text-sm font-semibold tabular-nums text-slate-900">
                                                      {toCurrency(importUberReconciliation.refundsTotal)}
                                                  </span>
                                                  <ChevronDown className="roam-import-chevron h-4 w-4 text-slate-400 transition-transform duration-200" />
                                              </span>
                                          </CollapsibleTrigger>
                                          <CollapsibleContent>
                                              <ul className="mb-2 mt-0.5 ml-1 space-y-1 border-l border-slate-200 pl-3 text-sm text-slate-600">
                                                  <li className="flex justify-between gap-4">
                                                      <span>Tolls</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.tolls)}
                                                      </span>
                                                  </li>
                                                  <li className="flex justify-between gap-4">
                                                      <span>Toll Support Adjustment</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.tollSupport)}
                                                      </span>
                                                  </li>
                                              </ul>
                                          </CollapsibleContent>
                                      </Collapsible>

                                      <Collapsible
                                          defaultOpen={false}
                                          className="py-1 [&[data-state=open]_.roam-import-chevron]:rotate-180"
                                      >
                                          <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-md py-2 px-1 -mx-1 text-left hover:bg-slate-50/80 outline-none focus-visible:ring-2 focus-visible:ring-slate-300">
                                              <span className="text-sm font-medium text-slate-900">
                                                  Adjustments from previous periods
                                              </span>
                                              <span className="flex items-center gap-2 shrink-0">
                                                  <span className="text-sm font-semibold tabular-nums text-slate-900">
                                                      {toCurrency(importUberReconciliation.priorSum)}
                                                  </span>
                                                  <ChevronDown className="roam-import-chevron h-4 w-4 text-slate-400 transition-transform duration-200" />
                                              </span>
                                          </CollapsibleTrigger>
                                          <CollapsibleContent>
                                              <ul className="mb-2 mt-0.5 ml-1 space-y-1 border-l border-slate-200 pl-3 text-sm text-slate-600">
                                                  <li className="flex justify-between gap-4">
                                                      <span>Period Adjustment</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.priorSum)}
                                                      </span>
                                                  </li>
                                              </ul>
                                          </CollapsibleContent>
                                      </Collapsible>

                                      <Collapsible
                                          defaultOpen={false}
                                          className="py-1 [&[data-state=open]_.roam-import-chevron]:rotate-180"
                                      >
                                          <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-md py-2 px-1 -mx-1 text-left hover:bg-slate-50/80 outline-none focus-visible:ring-2 focus-visible:ring-slate-300">
                                              <span className="text-sm font-medium text-slate-900">Payout</span>
                                              <ChevronDown className="roam-import-chevron h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200" />
                                          </CollapsibleTrigger>
                                          <CollapsibleContent>
                                              <ul className="mb-2 mt-0.5 ml-1 space-y-1 border-l border-slate-200 pl-3 text-sm text-slate-600">
                                                  <li className="flex justify-between gap-4">
                                                      <span>Cash Collected</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(importUberReconciliation.payoutCash)}
                                                      </span>
                                                  </li>
                                                  <li className="flex justify-between gap-4">
                                                      <span>Transferred to Bank</span>
                                                      <span className="tabular-nums font-medium text-slate-800">
                                                          {toCurrency(Math.abs(importUberReconciliation.payoutBank))}
                                                      </span>
                                                  </li>
                                              </ul>
                                          </CollapsibleContent>
                                      </Collapsible>

                                      <div className="flex justify-between gap-4 pt-3 text-sm font-semibold text-slate-900">
                                          <span>Total</span>
                                          <span className="tabular-nums">
                                              {toCurrency(importUberReconciliation.grandTotal)}
                                          </span>
                                      </div>
                                  </div>
                              </div>
                          </div>

                          <div className="mt-4 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                              {(() => {
                                const uberTotal = importUberReconciliation.totalEarnings;
                                const rollup = importUberReconciliation.statementRollup;
                                const diff = importUberReconciliation.roamTotalVsUber;
                                const reconciled = Math.abs(diff) <= 0.01;
                                return (
                                  <>
                                    <span>
                                      Statement check (net fare + promotions + tips):{' '}
                                      <span className="font-semibold">{toCurrency(rollup)}</span>
                                      {' vs Uber Total Earnings '}
                                      <span className="font-semibold">{toCurrency(uberTotal)}</span>
                                      {' — diff '}
                                      <span
                                        className={`font-semibold ${reconciled ? 'text-emerald-600' : 'text-amber-600'}`}
                                      >
                                        {toCurrency(diff)}
                                      </span>
                                    </span>
                                    <span className="text-slate-400">
                                      {reconciled
                                        ? 'Matches Uber Total Earnings for this period.'
                                        : 'Does not match Uber Total Earnings — check CSV columns or rounding.'}
                                    </span>
                                  </>
                                );
                              })()}
                          </div>

                          {importNetFareVarianceByDriver.length > 0 && (
                              <div className="mt-4 rounded-md border border-slate-200 bg-white p-3">
                                  <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">
                                      Net fare — statement vs trip components (by driver)
                                  </p>
                                  <p className="text-[11px] text-slate-500 mb-3">
                                      Statement uses Uber payments_driver net fare. Trip roll sums merged{' '}
                                      <span className="font-mono text-[10px]">uberFareComponents</span> for
                                      completed Uber trips in the organization period. Posted canonical events
                                      mirror the statement; large deltas usually mean missing payment merges or
                                      date/UUID mismatches.
                                  </p>
                                  <div className="overflow-x-auto">
                                      <table className="w-full text-xs text-left border-collapse">
                                          <thead>
                                              <tr className="border-b border-slate-200 text-slate-500">
                                                  <th className="py-1.5 pr-3 font-medium">Driver</th>
                                                  <th className="py-1.5 pr-3 font-medium text-right">Statement</th>
                                                  <th className="py-1.5 pr-3 font-medium text-right">Trip roll</th>
                                                  <th className="py-1.5 font-medium text-right">Δ</th>
                                              </tr>
                                          </thead>
                                          <tbody>
                                              {importNetFareVarianceByDriver.map((row) => {
                                                  const label =
                                                      processedDriverMetrics.find(
                                                          (m) =>
                                                              m.driverId.trim().toLowerCase() ===
                                                              row.driverId.trim().toLowerCase(),
                                                      )?.driverName?.trim() ||
                                                      `${row.driverId.slice(0, 8)}…`;
                                                  return (
                                                      <tr
                                                          key={row.driverId}
                                                          className="border-b border-slate-100 last:border-0"
                                                      >
                                                          <td className="py-1.5 pr-3 text-slate-800">{label}</td>
                                                          <td className="py-1.5 pr-3 text-right tabular-nums">
                                                              {toCurrency(row.statementNetFare)}
                                                          </td>
                                                          <td className="py-1.5 pr-3 text-right tabular-nums">
                                                              {toCurrency(row.tripRollFareComponents)}
                                                          </td>
                                                          <td
                                                              className={`py-1.5 text-right tabular-nums font-medium ${
                                                                  row.withinTolerance
                                                                      ? 'text-emerald-600'
                                                                      : 'text-amber-700'
                                                              }`}
                                                          >
                                                              {toCurrency(row.delta)}
                                                          </td>
                                                      </tr>
                                                  );
                                              })}
                                          </tbody>
                                      </table>
                                  </div>
                              </div>
                          )}
                      </CardContent>
                  </Card>
              </CollapsibleSection>

              {/* Phase 5: Calibration Verification (advanced, collapsed by default) */}
              {calibrationStats && (
                  <CollapsibleSection 
                      title="Advanced Calibration (Time & Distance)" 
                      icon={<Clock className="h-5 w-5 text-blue-500" />}
                      defaultOpen={false}
                  >
                      <CalibrationReport 
                          stats={calibrationStats} 
                          tripCount={processedData.filter(t => t.status === 'Completed').length} 
                      />
                  </CollapsibleSection>
              )}

              {/* Quick Stats Bar */}
              <CollapsibleSection 
                  title="Import Statistics" 
                  icon={<BarChart2 className="h-5 w-5 text-slate-500" />}
              >
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Trips Found</span>
                                <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none">{processedData.filter(t => t.status === 'Completed').length}</span>
                            </CardContent>
                        </Card>
                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Drivers</span>
                                <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none">{processedDriverMetrics.length}</span>
                            </CardContent>
                        </Card>
                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Vehicles</span>
                                <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none">{processedVehicleMetrics.length}</span>
                            </CardContent>
                        </Card>
                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Total Volume</span>
                                <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none break-all">
                                    ${processedOrganizationMetrics[0]?.totalEarnings?.toLocaleString() || "0"}
                                </span>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Financial Health Checks (New Tiles) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Pending Balance</span>
                                <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none break-all">
                                    ${processedOrganizationMetrics[0]?.balanceEnd?.toLocaleString(undefined, {minimumFractionDigits: 2}) || '0.00'}
                                </span>
                            </CardContent>
                        </Card>

                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Transferred To Bank Account</span>
                                <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none break-all">
                                    {processedOrganizationMetrics[0]?.bankTransfer ? `$${processedOrganizationMetrics[0].bankTransfer.toLocaleString(undefined, {minimumFractionDigits: 2})}` : '-'}
                                </span>
                            </CardContent>
                        </Card>

                        <Card className="min-w-0">
                            <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[5.5rem]">
                                <span className="text-xs text-slate-500 uppercase font-medium leading-snug">Cash Collected in Hand</span>
                                <span className="text-2xl font-bold text-red-600 tabular-nums leading-none break-all">
                                    ${processedOrganizationMetrics[0]?.totalCashExposure?.toLocaleString(undefined, {minimumFractionDigits: 2}) || '0.00'}
                                </span>
                            </CardContent>
                        </Card>
                    </div>
                </div>
              </CollapsibleSection>

              <CollapsibleSection
                  title="Import Preview"
                  icon={<FileText className="h-5 w-5 text-slate-500" />}
                  defaultOpen={true}
              >
                  <Card className="flex flex-col overflow-hidden border-slate-200 shadow-sm max-h-[min(85vh,920px)] min-h-0 w-full">
                      <CardHeader className="shrink-0 pb-2 border-b border-slate-100 bg-white sticky top-0 z-[1]">
                          <div className="flex justify-between items-center">
                              <div className="space-y-1">
                                  <CardTitle className="text-xl">Import Preview</CardTitle>
                                  <CardDescription>
                                      Review the merged data before committing to the database.
                                  </CardDescription>
                              </div>
                              <div className="flex gap-2">
                                  <Button variant="outline" onClick={() => setStep('review_files')}>
                                      <ArrowLeft className="mr-2 h-4 w-4" /> Back to Files
                                  </Button>
                                  <Button onClick={handleConfirmImport} disabled={isUploading || (auditState?.report.status === 'critical')} className={auditState?.report.status === 'critical' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}>
                                     {isUploading ? "Uploading..." : (auditState?.report.status === 'critical' ? "Force Import (Risky)" : "Confirm Import")}
                                  </Button>
                                  {isUploading && (
                                    <div className="w-full max-w-xs space-y-1">
                                      <Progress value={commitProgress} />
                                      <p className="text-[11px] text-slate-500 text-center">{commitProgress}%</p>
                                    </div>
                                  )}
                              </div>
                          </div>
                      </CardHeader>
                      <CardContent className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pt-4 bg-slate-50/50">
                          
                          <Tabs defaultValue={auditState && (auditState.report.warningCount > 0 || auditState.report.criticalCount > 0) ? "quarantine" : "fleet"} className="w-full">
                          <TabsList className="mb-4 bg-white border border-slate-200 p-1 h-auto flex-wrap">
                              {auditState && (auditState.report.warningCount > 0 || auditState.report.criticalCount > 0) && (
                                  <TabsTrigger value="quarantine" className="data-[state=active]:bg-amber-50 data-[state=active]:text-amber-700 flex items-center gap-2">
                                      <AlertTriangle className="h-4 w-4" />
                                      Flagged Records
                                      <Badge variant="outline" className="h-5 px-1.5 ml-1 bg-amber-100 text-amber-800 border-amber-200">
                                          {auditState.report.warningCount + auditState.report.criticalCount}
                                      </Badge>
                                  </TabsTrigger>
                              )}
                              <TabsTrigger value="fleet" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700">Analysis Dashboard</TabsTrigger>
                              <TabsTrigger value="trips" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700">Trips ({processedData.length})</TabsTrigger>
                              <TabsTrigger value="financials" className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700">Financials</TabsTrigger>
                              <TabsTrigger value="drivers" disabled={processedDriverMetrics.length === 0} className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700">
                                  Driver Performance {processedDriverMetrics.length > 0 && `(${processedDriverMetrics.length})`}
                              </TabsTrigger>
                              <TabsTrigger value="vehicles" disabled={processedVehicleMetrics.length === 0} className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700">
                                   Vehicle Health {processedVehicleMetrics.length > 0 && `(${processedVehicleMetrics.length})`}
                              </TabsTrigger>
                              <TabsTrigger value="trip_meter" disabled={processedData.length === 0} className="data-[state=active]:bg-indigo-50 data-[state=active]:text-indigo-700">
                                   Trip Meter {processedData.length > 0 && `(${processedData.length})`}
                              </TabsTrigger>
                          </TabsList>

                          <TabsContent value="quarantine" className="space-y-4">
                              {auditState && (
                                  <>
                                    <ImpactAnalysis newState={auditState} />
                                    <QuarantineList 
                                        auditState={auditState} 
                                        onDismiss={handleDismissAnomaly}
                                        onExclude={handleExcludeAnomaly}
                                        onSave={handleEditAnomaly}
                                    />
                                  </>
                              )}
                          </TabsContent>

                          <TabsContent value="fleet" className="space-y-4">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Performance Metrics</CardTitle>
                                    <CardDescription>
                                        Analyzed performance metrics for {processedData.length} trips.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {processedData.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center p-12 bg-slate-50 border border-dashed rounded-lg text-slate-500">
                                            <Layers className="h-12 w-12 text-slate-300 mb-2" />
                                            <p>No trip data found to analyze.</p>
                                            <p className="text-xs mt-1">Upload Trip Activity or Payment files.</p>
                                        </div>
                                    ) : (
                                        <div className="rounded-md border h-[500px] overflow-auto">
                                            {/* Mobile Card View */}
                                            <div className="md:hidden p-4 space-y-4">
                                                {processedData.slice(0, 50).map((trip) => {
                                                    const dateStr = trip.date || trip.requestTime;
                                                    const date = dateStr ? new Date(dateStr) : null;
                                                    const dist = trip.distance || 0;
                                                    const dur = trip.duration || 0;
                                                    const earn = trip.grossEarnings || 0;
                                                    const speed = dur > 0 ? (dist / (dur / 60)) : 0;
                                                    
                                                    return (
                                                        <Card key={trip.id} className="border-slate-200 shadow-sm">
                                                            <CardContent className="p-3">
                                                                <div className="flex justify-between items-center mb-2">
                                                                    <span className="font-medium text-slate-900">{date ? date.toLocaleDateString() : 'No Date'}</span>
                                                                    <Badge variant="outline">{dur.toFixed(0)} min</Badge>
                                                                </div>
                                                                <div className="grid grid-cols-2 gap-y-2 text-sm text-slate-600">
                                                                    <div>Speed: <span className="text-slate-900">{speed.toFixed(1)} km/h</span></div>
                                                                    <div>Earn: <span className="text-emerald-700 font-medium">${earn.toFixed(2)}</span></div>
                                                                    <div className="col-span-2 text-xs text-slate-400 mt-1">ID: {trip.id.substring(0,8)}...</div>
                                                                </div>
                                                            </CardContent>
                                                        </Card>
                                                    );
                                                })}
                                            </div>

                                            {/* Desktop Table */}
                                            <Table className="hidden md:table">
                                                <TableHeader className="bg-slate-50 sticky top-0">
                                                    <TableRow>
                                                        <TableHead>Date</TableHead>
                                                        <TableHead>Day</TableHead>
                                                        <TableHead>Time of Day</TableHead>
                                                        <TableHead className="text-right">Speed</TableHead>
                                                        <TableHead className="text-right">Earn/Km</TableHead>
                                                        <TableHead className="text-right">Earn/Min</TableHead>
                                                        <TableHead className="text-right">Efficiency</TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {(() => {
                                                        const avgDist = processedData.reduce((sum, t) => sum + (t.distance || 0), 0) / (processedData.length || 1);
                                                        
                                                        return processedData.map((trip) => {
                                                            const dateStr = trip.date || trip.requestTime;
                                                            const date = dateStr ? new Date(dateStr) : null;
                                                            
                                                            const dayOfWeek = date ? date.toLocaleDateString('en-US', { weekday: 'long' }) : '-';
                                                            const hour = date ? date.getHours() : 0;
                                                            
                                                            let timeOfDay = '-';
                                                            if (date) {
                                                                timeOfDay = 'Night';
                                                                if (hour >= 6 && hour < 12) timeOfDay = 'Morning';
                                                                else if (hour >= 12 && hour < 18) timeOfDay = 'Afternoon';
                                                                else if (hour >= 18 && hour < 24) timeOfDay = 'Evening';
                                                            }

                                                            const dist = trip.distance || 0;
                                                            const dur = trip.duration || 0; // minutes
                                                            const earn = trip.grossEarnings || 0;
                                                            
                                                            // Speed: km/h (assuming dist is km)
                                                            const speed = dur > 0 ? (dist / (dur / 60)) : 0;
                                                            
                                                            // Earn per km
                                                            const earnPerKm = dist > 0 ? (earn / dist) : 0;
                                                            
                                                            // Earn per min
                                                            const earnPerMin = dur > 0 ? (earn / dur) : 0;
                                                            
                                                            // Efficiency
                                                            const eff = avgDist > 0 ? (dist / avgDist) : 0;
                                                            
                                                            return (
                                                                <TableRow key={trip.id}>
                                                                    <TableCell className="whitespace-nowrap">{date ? date.toLocaleDateString() : 'No Date'}</TableCell>
                                                                    <TableCell>{dayOfWeek}</TableCell>
                                                                    <TableCell>
                                                                      <Badge variant="outline" className="font-normal">{timeOfDay}</Badge>
                                                                    </TableCell>
                                                                    <TableCell className="text-right">{speed.toFixed(1)} km/h</TableCell>
                                                                    <TableCell className="text-right">{earnPerKm === 0 ? '-' : `$${earnPerKm.toFixed(2)}`}</TableCell>
                                                                    <TableCell className="text-right">{earnPerMin === 0 ? '-' : `$${earnPerMin.toFixed(2)}`}</TableCell>
                                                                    <TableCell className="text-right">{eff.toFixed(2)}x</TableCell>
                                                                </TableRow>
                                                            );
                                                        });
                                                    })()}
                                                </TableBody>
                                            </Table>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                          </TabsContent>
                          
                          <TabsContent value="trips" className="space-y-4">
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start sm:items-center gap-3">
                                <FileText className="h-4 w-4 text-slate-500 mt-1 sm:mt-0" />
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <span className="text-sm text-slate-500 font-medium whitespace-nowrap">Source Files:</span>
                                    <div className="flex flex-wrap gap-2">
                                        {uploadedFiles.filter(f => ['uber_trip', 'uber_payment', 'uber_payment_org', 'generic'].includes(f.type)).map(f => (
                                            <Badge key={f.id} variant="secondary" className="bg-white border-slate-200 text-slate-600 hover:bg-white font-normal">
                                                {f.name}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="h-[500px] overflow-auto border rounded-md">
                            <Table className="phone-cards">
                                <TableHeader className="bg-slate-50 sticky top-0">
                                    <TableRow>
                                        <TableHead>Trip ID</TableHead>
                                        <TableHead>Date & Time</TableHead>
                                        <TableHead>Duration</TableHead>
                                        <TableHead>Distance</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead>Pickup</TableHead>
                                        <TableHead>Dropoff</TableHead>
                                        <TableHead>Service</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {processedData.slice(0, 100).map(trip => (
                                        <TableRow key={trip.id}>
                                            <TableCell className="font-mono text-xs text-slate-500">
                                                {trip.id.substring(0, 8)}...
                                            </TableCell>
                                            <TableCell data-label="Date & Time" className="text-xs">
                                                <div className="flex flex-col">
                                                    <span className="font-medium">{new Date(trip.requestTime || trip.date).toLocaleDateString()}</span>
                                                    <span className="text-slate-500">
                                                        {new Date(trip.requestTime || trip.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                                        {trip.dropoffTime && ` - ${new Date(trip.dropoffTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}`}
                                                    </span>
                                                </div>
                                            </TableCell>
                                            <TableCell data-label="Duration" className="text-xs">{trip.duration ? `${Math.round(trip.duration)} min` : '-'}</TableCell>
                                            <TableCell data-label="Distance" className="text-xs">{trip.distance ? `${trip.distance.toFixed(1)} km` : '-'}</TableCell>
                                            <TableCell data-label="Status">
                                                <Badge variant="outline" className={
                                                    trip.status === 'Completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 
                                                    trip.status === 'Cancelled' ? 'bg-rose-50 text-rose-700 border-rose-200' : ''
                                                }>
                                                    {trip.status}
                                                </Badge>
                                            </TableCell>
                                            <TableCell data-label="Pickup" className="text-xs truncate max-w-[150px]" title={trip.pickupLocation}>
                                                {trip.pickupArea || trip.pickupLocation || '-'}
                                            </TableCell>
                                            <TableCell data-label="Dropoff" className="text-xs truncate max-w-[150px]" title={trip.dropoffLocation}>
                                                {trip.dropoffArea || trip.dropoffLocation || '-'}
                                            </TableCell>
                                            <TableCell data-label="Service" className="text-xs">{trip.serviceType || 'UberX'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            </div>
                          </TabsContent>

                          <TabsContent value="financials" className="space-y-4">
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start sm:items-center gap-3">
                                <FileText className="h-4 w-4 text-slate-500 mt-1 sm:mt-0" />
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <span className="text-sm text-slate-500 font-medium whitespace-nowrap">Source Files:</span>
                                    <div className="flex flex-wrap gap-2">
                                        {uploadedFiles.filter(f => f.type === 'uber_payment').map(f => (
                                            <Badge key={f.id} variant="secondary" className="bg-white border-slate-200 text-slate-600 hover:bg-white font-normal">
                                                {f.name}
                                            </Badge>
                                        ))}
                                        {uploadedFiles.filter(f => f.type === 'uber_payment').length === 0 && (
                                            <span className="text-xs text-slate-400 italic">No payment files linked</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="h-[500px] overflow-auto border rounded-md">
                                {/* Mobile Financial Cards */}
                                <div className="md:hidden p-4 space-y-4">
                                    {processedData.slice(0, 50).map(trip => (
                                        <Card key={trip.id} className="border-slate-200">
                                            <CardContent className="p-3 space-y-2">
                                                <div className="flex justify-between items-center">
                                                     <div className="font-mono text-xs text-slate-500">{trip.id.substring(0, 8)}...</div>
                                                     <div className="text-emerald-700 font-bold">${trip.netToDriver !== undefined ? trip.netToDriver.toFixed(2) : '-'}</div>
                                                </div>
                                                <div className="grid grid-cols-2 gap-y-1 text-xs text-slate-600">
                                                    <div className="flex justify-between mr-2"><span>Gross:</span> <span>{trip.grossEarnings?.toFixed(2) || '-'}</span></div>
                                                    <div className="flex justify-between"><span>Base:</span> <span>{trip.fareBreakdown?.baseFare?.toFixed(2) || '-'}</span></div>
                                                    <div className="flex justify-between mr-2"><span>Tips:</span> <span>{trip.fareBreakdown?.tips?.toFixed(2) || '-'}</span></div>
                                                    <div className="flex justify-between"><span>Surge:</span> <span>{trip.fareBreakdown?.surge?.toFixed(2) || '-'}</span></div>
                                                </div>
                                            </CardContent>
                                        </Card>
                                    ))}
                                </div>

                                <Table className="hidden md:table">
                                <TooltipProvider>
                                <TableHeader className="bg-slate-50 sticky top-0 z-10">
                                    <TableRow>
                                        <TableHead>
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                                    Trip ID <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Unique identifier for the trip</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Gross Earnings <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Total amount charged to the rider (before deductions)</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Base Fare <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>The core fare based on trip time and distance</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Tips <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Gratuity paid by the rider</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Wait Time <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Earnings for waiting at the pickup location</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Surge <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Extra earnings due to high demand (surge pricing)</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Airport Fees <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Surcharges for airport pickups or drop-offs</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Time at Stop <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Earnings for time spent at intermediate stops</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Taxes <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Tax amount collected or deducted</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Toll Charges <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Tolls paid during the trip (reimbursed)</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right text-amber-600">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Cash Collected <Info className="h-3 w-3 text-amber-500" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>Cash payment collected directly from the rider</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                        <TableHead className="text-right font-bold">
                                            <Tooltip>
                                                <TooltipTrigger className="flex items-center justify-end gap-1 cursor-help w-full">
                                                    Net to Driver <Info className="h-3 w-3 text-slate-400" />
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>This is the final amount added to your bank payout after all deductions and cash adjustments</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                </TooltipProvider>
                                <TableBody>
                                    {processedData.slice(0, 100).map(trip => (
                                        <TableRow key={trip.id}>
                                            <TableCell className="font-mono text-xs text-slate-500">
                                                {trip.id.substring(0, 8)}...
                                            </TableCell>
                                            <TableCell className="text-right font-medium text-xs">
                                                {trip.grossEarnings !== undefined ? trip.grossEarnings.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.baseFare ? trip.fareBreakdown.baseFare.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.tips ? trip.fareBreakdown.tips.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.waitTime ? trip.fareBreakdown.waitTime.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.surge ? trip.fareBreakdown.surge.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.airportFees ? trip.fareBreakdown.airportFees.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.timeAtStop ? trip.fareBreakdown.timeAtStop.toFixed(2) : '-'}
                                            </TableCell>
                                             <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.fareBreakdown?.taxes ? trip.fareBreakdown.taxes.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-slate-500 text-xs">
                                                {trip.tollCharges ? trip.tollCharges.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right text-amber-600 font-medium text-xs">
                                                {trip.cashCollected ? trip.cashCollected.toFixed(2) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right font-bold text-emerald-600 text-xs">
                                                {trip.netToDriver !== undefined ? trip.netToDriver.toFixed(2) : '-'}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            </div>
                          </TabsContent>

                          <TabsContent value="drivers" className="space-y-4">
                              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start sm:items-center gap-3">
                                <FileText className="h-4 w-4 text-slate-500 mt-1 sm:mt-0" />
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <span className="text-sm text-slate-500 font-medium whitespace-nowrap">Source Files:</span>
                                    <div className="flex flex-wrap gap-2">
                                        {uploadedFiles.filter(f => ['uber_driver_quality', 'uber_driver_activity', 'uber_payment_driver'].includes(f.type)).map(f => (
                                            <Badge key={f.id} variant="secondary" className="bg-white border-slate-200 text-slate-600 hover:bg-white font-normal">
                                                {f.name}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="h-[500px] overflow-auto">
                              <DriverScorecard metrics={processedDriverMetrics} />
                            </div>
                          </TabsContent>
                          
                          <TabsContent value="vehicles" className="space-y-4">
                              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start sm:items-center gap-3">
                                <FileText className="h-4 w-4 text-slate-500 mt-1 sm:mt-0" />
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <span className="text-sm text-slate-500 font-medium whitespace-nowrap">Source Files:</span>
                                    <div className="flex flex-wrap gap-2">
                                        {uploadedFiles.filter(f => ['uber_vehicle_performance'].includes(f.type)).map(f => (
                                            <Badge key={f.id} variant="secondary" className="bg-white border-slate-200 text-slate-600 hover:bg-white font-normal">
                                                {f.name}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="h-[500px] overflow-auto">
                              <VehicleHealthCard 
                                metrics={mergeVehicleMetrics(processedVehicleMetrics)} 
                                totalDistance={processedData.reduce((sum, t) => sum + (t.distance || 0), 0)}
                              />
                            </div>
                          </TabsContent>

                          <TabsContent value="trip_meter" className="space-y-4">
                              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start sm:items-center gap-3">
                                <FileText className="h-4 w-4 text-slate-500 mt-1 sm:mt-0" />
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <span className="text-sm text-slate-500 font-medium whitespace-nowrap">Source Files:</span>
                                    <div className="flex flex-wrap gap-2">
                                        {uploadedFiles.filter(f => ['uber_trip', 'uber_vehicle_performance'].includes(f.type)).map(f => (
                                            <Badge key={f.id} variant="secondary" className="bg-white border-slate-200 text-slate-600 hover:bg-white font-normal">
                                                {f.name}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="h-[500px] overflow-auto border rounded-md">
                                <Table className="phone-cards">
                                    <TableHeader className="bg-slate-50 sticky top-0 z-10">
                                        <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Trip ID</TableHead>
                                            <TableHead className="text-right">Available (hrs)</TableHead>
                                            <TableHead className="text-right">To Trip (hrs)</TableHead>
                                            <TableHead className="text-right">On Trip (hrs)</TableHead>
                                            <TableHead className="text-right">Total (hrs)</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {processedData.slice(0, 100).map((trip, i) => {
                                            const dateStr = trip.date || trip.requestTime;
                                            const date = dateStr ? new Date(dateStr).toLocaleDateString() : '-';
                                            
                                            return (
                                                <TableRow key={trip.id || i}>
                                                    <TableCell className="font-medium">{date}</TableCell>
                                                    <TableCell data-label="Trip ID" className="font-mono text-xs text-slate-500">{trip.id ? trip.id.substring(0, 8) : '-'}</TableCell>
                                                    <TableCell data-label="Available (hrs)" className="text-right font-medium text-blue-700 bg-blue-50">
                                                        {(trip.availableHours || 0).toFixed(2)}
                                                    </TableCell>
                                                    <TableCell data-label="To Trip (hrs)" className="text-right font-medium text-amber-700 bg-amber-50">
                                                        {(trip.toTripHours || 0).toFixed(2)}
                                                    </TableCell>
                                                    <TableCell data-label="On Trip (hrs)" className="text-right font-medium text-emerald-700 bg-emerald-50">
                                                        {(trip.onTripHours || 0).toFixed(2)}
                                                    </TableCell>
                                                    <TableCell data-label="Total (hrs)" className="text-right text-slate-500">
                                                        {(trip.totalHours || 0).toFixed(2)}
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                        {processedData.length === 0 && (
                                            <TableRow>
                                                <TableCell colSpan={6} className="h-24 text-center text-slate-500">
                                                    No trips found. Please upload a "Trip Activity" file.
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                          </TabsContent>

                          <TabsContent value="fuel" className="space-y-4">
                            {jaaMatchPairs.length > 0 && <JaaFuelMatchReview pairs={jaaMatchPairs} />}
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start sm:items-center gap-3">
                                <Fuel className="h-4 w-4 text-rose-500 mt-1 sm:mt-0" />
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <span className="text-sm text-slate-500 font-medium whitespace-nowrap">Source Files:</span>
                                    <div className="flex flex-wrap gap-2">
                                        {uploadedFiles.filter(f => f.type === 'fuel_statement').map(f => (
                                            <Badge key={f.id} variant="secondary" className="bg-white border-slate-200 text-slate-600 hover:bg-white font-normal">
                                                {f.name}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="h-[500px] overflow-auto border rounded-md">
                                <Table className="phone-cards">
                                    <TableHeader className="bg-slate-50 sticky top-0">
                                        <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Card Status</TableHead>
                                            <TableHead>Location</TableHead>
                                            <TableHead className="text-right">Volume (L)</TableHead>
                                            <TableHead className="text-right">Amount ($)</TableHead>
                                            <TableHead>Type</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {processedFuelEntries.map(entry => (
                                            <TableRow key={entry.id}>
                                                <TableCell>{new Date(entry.date).toLocaleDateString()}</TableCell>
                                                <TableCell data-label="Card Status">
                                                    {entry.cardId ? (
                                                        <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Matched</Badge>
                                                    ) : (
                                                        <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Unmatched</Badge>
                                                    )}
                                                </TableCell>
                                                <TableCell data-label="Location" className="text-xs truncate max-w-[200px]" title={entry.location}>{entry.location || '-'}</TableCell>
                                                <TableCell data-label="Volume (L)" className="text-right">{entry.liters?.toFixed(2) || '-'}</TableCell>
                                                <TableCell data-label="Amount ($)" className="text-right font-medium">${entry.amount.toFixed(2)}</TableCell>
                                                <TableCell data-label="Type"><Badge variant="outline" className="font-normal text-slate-500">{entry.type.replace('_', ' ')}</Badge></TableCell>
                                            </TableRow>
                                        ))}
                                        {processedFuelEntries.length === 0 && (
                                            <TableRow>
                                                <TableCell colSpan={6} className="h-24 text-center text-slate-500">
                                                    No fuel data found. Please upload a "Fuel Statement" file.
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                          </TabsContent>
                      </Tabs>
                  </CardContent>
              </Card>
              </CollapsibleSection>
          </div>
      )}

      {step === 'success' && (
        <div className="space-y-4">
          {jaaMatchPairs.length > 0 && <JaaFuelMatchReview pairs={jaaMatchPairs} />}
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
             <div className="h-16 w-16 rounded-full bg-emerald-100 flex items-center justify-center">
                <CheckCircle className="h-8 w-8 text-emerald-600" />
             </div>
             <div>
               <h3 className="text-2xl font-bold text-slate-900">Fleet Sync Complete!</h3>
               <Badge className="mb-2 bg-slate-100 text-slate-700 border-slate-200 font-normal">
                  Posted ledger
               </Badge>
               <p className="text-slate-500">
                  Your fleet database has been updated successfully.<br/>
                  {processedData.length} trips and {processedDriverMetrics.length} driver records have been committed.
                  {processedFuelEntries.length > 0 && <><br/>{processedFuelEntries.length} fuel entries imported.</>}
               </p>
               {importCanonicalSummary && (
                 <div className="mt-4 max-w-lg mx-auto rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3 text-left text-sm text-slate-700">
                   <p className="font-medium text-slate-900 mb-2">Canonical ledger (<span className="font-mono text-xs">ledger_event:*</span>)</p>
                   <ul className="space-y-1 text-xs text-slate-600">
                     <li>Events built from this import: <span className="font-mono font-medium text-slate-800">{importCanonicalSummary.eventsBuilt}</span></li>
                     <li>Appended: <span className="font-mono font-medium text-emerald-700">{importCanonicalSummary.inserted}</span>
                       {' · '}Skipped (idempotent): <span className="font-mono">{importCanonicalSummary.skipped}</span>
                       {importCanonicalSummary.failed > 0 && (
                         <span className="text-amber-700"> · Failed: {importCanonicalSummary.failed}</span>
                       )}
                     </li>
                     {!importCanonicalSummary.verifyPassed && (
                       <li className="text-amber-800 font-medium">Reconciliation check failed — review the error toast; trips may be saved without canonical money events.</li>
                     )}
                   </ul>
                   <p className="text-xs text-slate-500 mt-3 border-t border-slate-200 pt-3">
                     <span className="font-medium text-slate-700">Verify:</span>{' '}
                     open <span className="font-medium">Imports → Delete</span> and confirm canonical events count increased; pick one driver and check earnings / trip ledger for this period.
                   </p>
                 </div>
               )}
               <p className="text-xs text-slate-500 max-w-md mx-auto mt-3 leading-relaxed">
                  Driver and fleet money views use <span className="font-medium text-slate-700">canonical ledger events</span> (<span className="font-mono text-[10px]">ledger_event:*</span>) from successful imports — not legacy <span className="font-mono text-[10px]">ledger:*</span>.
               </p>
               {processedInsights && (processedInsights.alerts?.length || 0) > 0 && (
                   <div className="mt-4 p-4 bg-orange-50 text-orange-800 rounded-md text-sm border border-orange-100 max-w-md mx-auto">
                       <strong>Note:</strong> {processedInsights.alerts?.length} alerts have been logged to the dashboard.
                   </div>
               )}
             </div>
             <div className="flex flex-wrap gap-3 justify-center">
                {onNavigate && (
                  <Button
                    type="button"
                    variant="default"
                    size="lg"
                    className="mt-4"
                    onClick={() => onNavigate('drivers')}
                  >
                    View drivers
                  </Button>
                )}
                <Button onClick={reset} size="lg" variant={onNavigate ? 'outline' : 'default'} className="mt-4">
                  Import Another Batch
                </Button>
             </div>
          </CardContent>
        </Card>
        </div>
      )}


      </>)}
    </div>
  );
}

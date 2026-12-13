/**
 * Business Finance ? Driver Settlements
 * Fleet-wide Collect (Log Cash) + Pay (Record Payout) queue ù same txs as Cash Wallet.
 * Hub tabs: Cash desk ù Close Week ù Restatements.
 */
import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, parseISO, startOfWeek, endOfWeek, subWeeks } from 'date-fns';
import {
  ArrowLeft,
  Banknote,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import { MONEY_EPS, periodEndForAnchor } from '@roam/finance-core';
import {
  isSettlementPeriodEnded,
  settlementPeriodOpenMessage,
} from '../../utils/settlementPeriodGate';
import { api } from '../../services/api';
import { PastWeeksBanner } from './settlements/past-weeks/PastWeeksBanner';
import { mergeDoneCashHistory } from '../../utils/settlementDoneHistory';
import {
  applyLoggedReceiptsToWeekCash,
  buildWeekCashSummaryByAnchor,
} from '../../utils/settlementWeekCashSummary';
import {
  isClearedDriverCashPayment,
  isClearedDriverPayout,
  isDriverCashPaymentTransaction,
  isDriverPayoutTransaction,
} from '../../utils/driverCashPayment';
import {
  buildCashCollectionTx,
  buildCashWriteOffTx,
  buildDriverPayoutTx,
} from '../../utils/driverSettlementTx';
import { payOutstandingAmount, resolvePayQueueOwed } from '../../utils/driverSettlementsPayAmount';
import { DRIVER_FINANCIAL_PERIODS_KEY } from '../../hooks/useDriverFinancialPeriods';
import {
  useSettlementQueue,
  settlementKeys,
  type SettlementQueueResponse,
  type SettlementQueueRow,
} from '../../hooks/useSettlementQueue';
import { resolvePeriodTollCashWash } from '../../utils/periodTollCashSpend';
import {
  requiresApproval,
  SETTLEMENT_APPROVAL_THRESHOLD,
} from '../../utils/settlementEnterprise';
import { BusinessFinanceDeskChrome } from '../business-finance/BusinessFinanceDeskChrome';
import {
  ApprovalQueue,
  MovementHistoryList,
  MovementHistoryTable,
  ReconciledList,
  ReconciledTable,
  SettlementCollectPaySegment,
  SettlementDirectionBar,
  SettlementFilters,
  SettlementKpiBar,
  SettlementKpiBarCompact,
  SettlementMobileFiltersDrawer,
  SettlementQueueList,
  SettlementQueueTable,
  SettlementStatusTabs,
  type SettlementMovementRow,
} from './settlements';
import { settlementCommandsApi, isSettlementCommandUnavailable, isPeriodFrozenError, isMoneyLockedError } from '../../services/settlementCommandsApi';
import { useSettlementCommands, newIdempotencyKey } from '../../hooks/useSettlementCommands';
import {
  CashGateError,
  collectCashPayment,
  payDriverWeek,
} from '../../hooks/useCashCollection';
import { useServiceLineScopeParam } from '../../hooks/useServiceLineScopeParam';
import { useReconV2 } from '../../hooks/useReconV2';
import {
  RecordPayoutModal,
  type RecordPayoutSavePayload,
} from '../drivers/RecordPayoutModal';
import { LogCashPaymentModal } from '../drivers/LogCashPaymentModal';
import {
  CashWriteOffModal,
  type CashWriteOffSavePayload,
} from '../drivers/CashWriteOffModal';
import {
  ReconciledPeriodOverlay,
  type ReconciledPeriodDetail,
} from './ReconciledPeriodOverlay';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { DriverDisputesTab } from './recon/tolls-v2/disputes/DriverDisputesTab';
import { useTollV2Disputes } from './recon/tolls-v2/disputes/useTollV2Disputes';
import { useTollV2Switches } from './recon/tolls-v2/useTollV2Switches';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { cn } from '../ui/utils';
import { TabLoadingSkeleton } from '../ui/TabLoadingSkeleton';
import { ListSkeleton } from '../ui/LoadingSkeletons';
import type { FinancialTransaction } from '../../types/data';
import {
  listWeekStatementRestatements,
  RESTATEMENT_QUEUE_QUERY_KEY,
} from '../../pages/RestatementQueuePage';
import {
  PeriodFrozenDialog,
  type PeriodFrozenDialogState,
} from './settlements/PeriodFrozenDialog';
import {
  MoneyLockedDialog,
  type MoneyLockedDialogState,
} from './settlements/MoneyLockedDialog';
import { computeSettlementLaneMetrics } from '../../utils/settlementLaneMetrics';

const CloseWeekPageLazy = lazy(() =>
  import('../../pages/CloseWeekPage').then((m) => ({ default: m.CloseWeekPage })),
);
const RestatementQueuePageLazy = lazy(() =>
  import('../../pages/RestatementQueuePage').then((m) => ({ default: m.RestatementQueuePage })),
);

type MoneyDirection = 'collect' | 'pay';
type DeskMode = MoneyDirection | 'reconciled';
type DeskTab = 'outstanding' | 'awaiting' | 'done';
export type SettlementsHubTab = 'cash' | 'close-week' | 'restatements' | 'disputes';

type SettlementsNavigateOpts =
  | { startYmd: string; endYmd?: string; driverId?: string }
  | { weekKey?: string; step?: string; line?: 'rideshare' | 'rush_delivery' };

type PeriodRow = {
  driverId: string;
  driverName?: string;
  periodAnchor: string;
  periodEnd: string;
  settlementAmount: number;
  settlementPaid?: number;
  cashCollected: number;
  cashReturned?: number;
  cashStillHeld?: number;
  amountOwed?: number;
  tripCount: number;
  settlementStatus: string;
  fuelFinalized?: boolean;
  /** collect queue source */
  collectKind?: 'driver_owes' | 'cash_held';
  /** Fleet overpay flag ù badge only. */
  overpaidAmount?: number;
  cashSourceMismatch?: number;
  /** Close Week freeze ? dual-stamp on Reconciled. */
  periodFrozen?: boolean;
  /** Close seal failed verify-on-read ? blocks Log Cash until reopen. */
  sealBroken?: boolean;
  metadata?: Record<string, unknown> | null;
};

type ReconciledListRow = PeriodRow & {
  earningsGross: number;
  driverShare: number;
  fleetShare: number;
  driverSharePercent: number;
  fuelDeduction: number;
  fuelFleetShare: number;
  tollChargedToDriver: number;
  tollCashSpend: number;
  cashWrittenOff: number;
  payoutNet: number;
  tipsPaidToDriver?: number;
  tipsWithheld?: number;
  cashSourceMismatch?: number;
  metadata?: Record<string, unknown> | null;
};

const MONEY = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return 'ù';
  const body = Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${n < 0 ? '-' : ''}$${body}`;
};

function rowOverpaidAmount(r: {
  overpaidAmount?: number;
  metadata?: Record<string, unknown> | null;
}): number {
  const direct = Number(r.overpaidAmount) || 0;
  if (direct > MONEY_EPS) return direct;
  const fc = (r.metadata?.financeCore || {}) as Record<string, unknown>;
  return Number(fc.overpaidAmount) || 0;
}

function rowKey(r: Pick<PeriodRow, 'driverId' | 'periodAnchor'>) {
  return `${r.driverId}|${r.periodAnchor}`;
}

function collectAmount(r: PeriodRow) {
  const raw = r.amountOwed ?? Math.abs(r.settlementAmount || 0);
  return Math.max(0, Number(raw) || 0);
}

function ymdKey(value: unknown): string {
  return String(value || '').slice(0, 10);
}

/**
 * Desk-wide order: newest Settlement Week first, then driver name.
 * Matches Pay ? Outstanding; applied to Collect / Awaiting / Done too.
 */
function compareBySettlementWeekDesc(
  a: { periodAnchor?: string; driverName?: string; driverId?: string },
  b: { periodAnchor?: string; driverName?: string; driverId?: string },
) {
  const week = ymdKey(b.periodAnchor).localeCompare(ymdKey(a.periodAnchor));
  if (week !== 0) return week;
  const name = String(a.driverName || '').localeCompare(String(b.driverName || ''), undefined, {
    sensitivity: 'base',
  });
  if (name !== 0) return name;
  return String(a.driverId || '').localeCompare(String(b.driverId || ''));
}

/** R-3: fail closed when commands are down ù never fall back to saveTransaction. */
function failIfCommandsUnavailable(err: unknown, actionLabel: string): never {
  if (!isSettlementCommandUnavailable(err)) {
    toast.error(err instanceof Error ? err.message : `${actionLabel} failed`);
    throw err;
  }
  toast.error('Settlement commands unavailable ù redeploy fleet-server');
  throw err;
}

/** Map queue API row ? PeriodRow (amountOwed from major or minor). */
function queueToPeriodRow(r: SettlementQueueRow): PeriodRow {
  const amountOwed =
    r.amountOwed != null && Number.isFinite(r.amountOwed)
      ? Math.max(0, Number(r.amountOwed))
      : Math.max(0, (Number(r.amountOwedMinor) || 0) / 100);
  return {
    driverId: r.driverId,
    driverName: r.driverName,
    periodAnchor: ymdKey(r.periodAnchor),
    periodEnd: ymdKey(r.periodEnd || r.periodAnchor),
    settlementAmount: Number(r.settlementAmount) || 0,
    settlementPaid: Number(r.settlementPaid) || 0,
    cashCollected: Number(r.cashCollected) || 0,
    cashReturned: Number(r.cashReturned) || 0,
    cashStillHeld: Number(r.cashStillHeld) || 0,
    amountOwed,
    tripCount: Number(r.tripCount) || 0,
    settlementStatus: String(r.settlementStatus || ''),
    fuelFinalized: r.fuelFinalized,
    collectKind: r.collectKind,
    overpaidAmount: Number(r.overpaidAmount) || 0,
    cashSourceMismatch: Number(r.cashSourceMismatch) || 0,
    periodFrozen: r.periodFrozen === true,
    sealBroken: r.sealBroken === true,
    metadata: r.metadata ?? null,
  };
}

function queueToReconciledRow(r: SettlementQueueRow): ReconciledListRow {
  const base = queueToPeriodRow(r);
  return {
    ...base,
    earningsGross: Number.isFinite(Number(r.earningsGross)) ? Number(r.earningsGross) : 0,
    driverShare: Number.isFinite(Number(r.driverShare)) ? Number(r.driverShare) : 0,
    fleetShare: Number.isFinite(Number(r.fleetShare)) ? Number(r.fleetShare) : 0,
    driverSharePercent: Number.isFinite(Number(r.driverSharePercent))
      ? Number(r.driverSharePercent)
      : 0,
    fuelDeduction: Number.isFinite(Number(r.fuelDeduction)) ? Number(r.fuelDeduction) : 0,
    fuelFleetShare: Number.isFinite(Number(r.fuelFleetShare)) ? Number(r.fuelFleetShare) : 0,
    tollChargedToDriver: Number.isFinite(Number(r.tollChargedToDriver))
      ? Number(r.tollChargedToDriver)
      : 0,
    tollCashSpend: Number.isFinite(Number(r.tollCashSpend)) ? Number(r.tollCashSpend) : 0,
    cashWrittenOff: Number.isFinite(Number(r.cashWrittenOff)) ? Number(r.cashWrittenOff) : 0,
    payoutNet: Number.isFinite(Number(r.payoutNet)) ? Number(r.payoutNet) : 0,
    tipsPaidToDriver: Number.isFinite(Number(r.tipsPaidToDriver)) ? Number(r.tipsPaidToDriver) : 0,
    tipsWithheld: Number.isFinite(Number(r.tipsWithheld)) ? Number(r.tipsWithheld) : 0,
    overpaidAmount: rowOverpaidAmount(r),
  };
}

function queueOwedMajor(r: SettlementQueueRow, mode: MoneyDirection): number {
  // Pay: settlementAmount is already residual ù ignore amountOwed so a bad queue cannot understate.
  if (mode === 'pay') return resolvePayQueueOwed(r);
  if (r.amountOwed != null && Number.isFinite(r.amountOwed)) return Math.max(0, Number(r.amountOwed));
  if (r.amountOwedMinor != null) return Math.max(0, (Number(r.amountOwedMinor) || 0) / 100);
  return Math.max(0, Math.abs(Number(r.settlementAmount) || 0));
}

function txToMovementRow(t: FinancialTransaction, kind: 'collect' | 'pay'): SettlementMovementRow {
  const periodAnchor = ymdKey(t.metadata?.workPeriodStart || t.date);
  const storedEnd = ymdKey(t.metadata?.workPeriodEnd);
  return {
    id: String(t.id),
    kind,
    driverId: t.driverId,
    driverName: t.driverName,
    amount: Math.abs(Number(t.amount) || 0),
    method: t.paymentMethod,
    status: t.status,
    date: t.date,
    periodAnchor,
    // MonùSun week label ù never collapse end to the Monday anchor.
    periodEnd: storedEnd && storedEnd !== periodAnchor ? storedEnd : periodEndForAnchor(periodAnchor),
    reference: t.referenceNumber,
    description: t.description,
  };
}

function txSettlementWeekStart(t: FinancialTransaction): string {
  return ymdKey(t.metadata?.workPeriodStart || t.date);
}

/** True when id is a UUID (settlement_movements PK). */
function looksLikeUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(id || '').trim(),
  );
}

function mapApiMovementToRow(r: {
  id: string;
  kind: string;
  driverId: string;
  driverName?: string;
  periodAnchor: string;
  amount: number;
  method?: string | null;
  reference?: string | null;
  reason?: string | null;
  status?: string;
  approvalState?: string;
  sourceTransactionId?: string | null;
  createdAt?: string;
  metadata?: Record<string, unknown> | null;
}): SettlementMovementRow {
  return {
    id: String(r.id),
    kind: r.kind,
    driverId: r.driverId,
    driverName: r.driverName,
    amount: Math.abs(Number(r.amount) || 0),
    method: r.method || undefined,
    status: r.status,
    date: r.createdAt ? String(r.createdAt).slice(0, 10) : undefined,
    periodAnchor: ymdKey(r.periodAnchor),
    // Movements store Monday only ù derive Sunday so Done shows Aug 24ù30, not 24ù24.
    periodEnd: periodEndForAnchor(ymdKey(r.periodAnchor)),
    reference: r.reference || undefined,
    description: r.reason || undefined,
    approvalState: r.approvalState,
    // Always set when from movements API (empty = no dual-write tx) so reverse/verify can detect movement rows.
    sourceTransactionId: r.sourceTransactionId ? String(r.sourceTransactionId) : '',
    metadata: r.metadata ?? null,
  };
}

type ReverseTarget = Pick<
  SettlementMovementRow,
  'id' | 'kind' | 'amount' | 'driverName' | 'sourceTransactionId'
>;

export function DriverSettlementsPage({
  onBackToBusinessFinance,
  onOpenDriver,
  onNavigate,
  initialHubTab,
  initialWeekKey,
  initialCashWeekFrom,
  initialCashWeekTo,
  initialCashDriverId,
  onSettlementsHintsConsumed,
}: {
  onBackToBusinessFinance?: () => void;
  onOpenDriver?: (driverId: string) => void;
  onNavigate?: (page: string, opts?: SettlementsNavigateOpts) => void;
  initialHubTab?: SettlementsHubTab | null;
  initialWeekKey?: string | null;
  /** Close Week Review Settlement ù cash desk week bounds. */
  initialCashWeekFrom?: string | null;
  initialCashWeekTo?: string | null;
  initialCashDriverId?: string | null;
  onSettlementsHintsConsumed?: () => void;
}) {
  const qc = useQueryClient();
  const settlementCmds = useSettlementCommands();
  const { scope, serviceLineParam } = useServiceLineScopeParam();
  /** recon_v2 on: Close Week happens in Week Reconciliation (audit ¬ß9). Off: the old Close Week tab. */
  const wizardEnabled = useReconV2() === true;
  const thisMonday = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const [hubTab, setHubTab] = useState<SettlementsHubTab>(initialHubTab || 'cash');
  const [closeWeekKey, setCloseWeekKey] = useState<string | undefined>(
    initialWeekKey || undefined,
  );
  const [weekFrom, setWeekFrom] = useState(
    format(subWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 8), 'yyyy-MM-dd'),
  );
  const [weekTo, setWeekTo] = useState(
    format(endOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd'),
  );
  /** When true, omit week bounds so cards + queues show all open unpaid weeks. */
  const [allOpen, setAllOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [deskMode, setDeskMode] = useState<DeskMode>('collect');
  const direction: MoneyDirection = deskMode === 'pay' ? 'pay' : 'collect';
  const [deskTab, setDeskTab] = useState<DeskTab>('outstanding');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Deep-link / sidebar ? hub tab + Close Week key + cash desk week
  useEffect(() => {
    if (
      !initialHubTab &&
      !initialWeekKey &&
      !initialCashWeekFrom &&
      !initialCashDriverId
    ) {
      return;
    }
    if (initialHubTab) setHubTab(initialHubTab);
    if (initialWeekKey) setCloseWeekKey(initialWeekKey);
    if (initialCashWeekFrom) {
      setAllOpen(false);
      setWeekFrom(initialCashWeekFrom);
      setWeekTo(initialCashWeekTo || initialCashWeekFrom);
      if (initialHubTab === 'cash' || !initialHubTab) setHubTab('cash');
    }
    if (initialCashDriverId) {
      setSearch(String(initialCashDriverId));
      setDeskMode('reconciled');
      setDeskTab('done');
    }
    onSettlementsHintsConsumed?.();
  }, [
    initialHubTab,
    initialWeekKey,
    initialCashWeekFrom,
    initialCashWeekTo,
    initialCashDriverId,
    onSettlementsHintsConsumed,
  ]);

  const restatementBadgeQuery = useQuery({
    queryKey: RESTATEMENT_QUEUE_QUERY_KEY,
    queryFn: listWeekStatementRestatements,
    staleTime: 60_000,
  });
  // Toll disputes (UI2): the Disputes tab exists only while the company's toll_disputes switch is on.
  const tollSwitchesQuery = useTollV2Switches();
  const disputesOn = tollSwitchesQuery.data?.tollDisputes === true;
  const disputesQuery = useTollV2Disputes(disputesOn);
  const disputesToSend = (disputesQuery.data?.active ?? []).filter((d) => d.state === 'to_send').length;
  const restatementDraftCount = (restatementBadgeQuery.data || []).filter(
    (r) => String(r.status || 'draft').toLowerCase() === 'draft',
  ).length;

  const handleHubNavigate = (
    page: string,
    opts?: SettlementsNavigateOpts,
  ) => {
    if (page === 'close-week') {
      const weekKey =
        opts && 'weekKey' in opts && typeof opts.weekKey === 'string' ? opts.weekKey : closeWeekKey;
      if (wizardEnabled) {
        onNavigate?.('close-week', {
          weekKey,
          line: scope === 'rush_delivery' ? 'rush_delivery' : 'rideshare',
        });
        return;
      }
      if (weekKey) setCloseWeekKey(weekKey);
      setHubTab('close-week');
      return;
    }
    if (page === 'restatement-queue') {
      setHubTab('restatements');
      return;
    }
    if (page === 'driver-settlements' || page === 'driver-payouts') {
      if (opts && 'startYmd' in opts && typeof opts.startYmd === 'string') {
        setAllOpen(false);
        setWeekFrom(opts.startYmd);
        setWeekTo(opts.endYmd || opts.startYmd);
      }
      if (opts && 'driverId' in opts && opts.driverId) {
        setSearch(String(opts.driverId));
        setDeskMode('reconciled');
        setDeskTab('done');
      }
      setHubTab('cash');
      return;
    }
    onNavigate?.(page, opts);
  };
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSelectedKeys, setBatchSelectedKeys] = useState<string[]>([]);
  const [batchMethod, setBatchMethod] = useState('Cash');
  const [batchDate, setBatchDate] = useState(new Date().toISOString().split('T')[0]);
  const [batchRef, setBatchRef] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const [periodFrozenDialog, setPeriodFrozenDialog] = useState<PeriodFrozenDialogState>(null);
  const [moneyLockedDialog, setMoneyLockedDialog] = useState<MoneyLockedDialogState>(null);

  const showPeriodFrozen = (weekKey: string, driverName?: string) => {
    setPeriodFrozenDialog({
      weekKey: String(weekKey || '').slice(0, 10),
      driverName: driverName || undefined,
    });
  };

  const showMoneyLocked = (weekKey: string, driverName?: string) => {
    setMoneyLockedDialog({
      weekKey: String(weekKey || '').slice(0, 10),
      driverName: driverName || undefined,
    });
  };

  const rangeWeekFrom = allOpen ? undefined : weekFrom;
  const rangeWeekTo = allOpen ? undefined : weekTo;
  const rangeScopeLabel = allOpen ? 'all open' : 'in selected range';

  const [payoutModal, setPayoutModal] = useState<{
    isOpen: boolean;
    driverId: string;
    driverName: string;
    workPeriodStart: string;
    workPeriodEnd: string;
    maxAmount: number;
  }>({
    isOpen: false,
    driverId: '',
    driverName: '',
    workPeriodStart: '',
    workPeriodEnd: '',
    maxAmount: 0,
  });

  const [collectModal, setCollectModal] = useState<{
    isOpen: boolean;
    driverId: string;
    driverName: string;
    workPeriodStart: string;
    workPeriodEnd: string;
    maxAmount: number;
  }>({
    isOpen: false,
    driverId: '',
    driverName: '',
    workPeriodStart: '',
    workPeriodEnd: '',
    maxAmount: 0,
  });

  const [writeOffModal, setWriteOffModal] = useState<{
    isOpen: boolean;
    driverId: string;
    driverName: string;
    workPeriodStart: string;
    workPeriodEnd: string;
    maxAmount: number;
  }>({
    isOpen: false,
    driverId: '',
    driverName: '',
    workPeriodStart: '',
    workPeriodEnd: '',
    maxAmount: 0,
  });

  const [txToReverse, setTxToReverse] = useState<ReverseTarget | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseBusy, setReverseBusy] = useState(false);
  const [logCashDriverId, setLogCashDriverId] = useState('');
  const [logCashPickerOpen, setLogCashPickerOpen] = useState(false);
  const [reconciledOverlay, setReconciledOverlay] = useState<{
    open: boolean;
    driverId: string;
    driverName: string;
    periodAnchor: string;
    periodEnd: string;
  }>({ open: false, driverId: '', driverName: '', periodAnchor: '', periodEnd: '' });
  const [reconciledDetail, setReconciledDetail] = useState<ReconciledPeriodDetail | null>(null);
  const [reconciledDetailPartial, setReconciledDetailPartial] = useState(false);
  const [reconciledDetailLoading, setReconciledDetailLoading] = useState(false);

  const queueParamsBase = {
    weekFrom: rangeWeekFrom,
    weekTo: rangeWeekTo,
    minAmount: 0,
    scope,
    search,
    pageSize: 200,
    groupBy: 'week' as const,
  };

  // R-9: single read model ù collect + pay always (KPI + lists); reconciled on demand
  const collectQueueQuery = useSettlementQueue(
    { view: 'collect', ...queueParamsBase },
    { enabled: true },
  );
  const payQueueQuery = useSettlementQueue(
    { view: 'pay', ...queueParamsBase },
    { enabled: true },
  );
  const reconciledQueueQuery = useSettlementQueue(
    { view: 'reconciled', ...queueParamsBase },
    // Also load on Cash logged so week headers can show passenger / returned / held.
    { enabled: deskMode === 'reconciled' || (deskTab === 'done' && direction === 'collect') },
  );

  // N-6: surface hidden NULL-org periods so KPIs are not silently incomplete.
  const healthQuery = useQuery({
    queryKey: settlementKeys.health(),
    queryFn: () => settlementCommandsApi.getHealth(),
    staleTime: 60_000,
  });
  const nullOrgPeriodCount = healthQuery.data?.nullOrgPeriodCount ?? 0;

  const movementsQuery = useQuery({
    queryKey: settlementKeys.movements({
      weekFrom: rangeWeekFrom,
      weekTo: rangeWeekTo,
      kind: direction === 'pay' ? 'pay' : 'collect',
    }),
    queryFn: () =>
      settlementCommandsApi.getMovements({
        weekFrom: rangeWeekFrom,
        weekTo: rangeWeekTo,
        kind: direction === 'pay' ? 'pay' : 'collect',
        pageSize: 500,
      }),
    enabled: deskMode === 'collect' || deskMode === 'pay',
  });

  const pendingApprovalsQuery = useQuery({
    queryKey: settlementKeys.movements({
      weekFrom: rangeWeekFrom,
      weekTo: rangeWeekTo,
      approvalState: 'pending',
    }),
    queryFn: () =>
      settlementCommandsApi.getMovements({
        weekFrom: rangeWeekFrom,
        weekTo: rangeWeekTo,
        approvalState: 'pending',
        pageSize: 200,
      }),
    enabled: deskMode === 'collect' || deskMode === 'pay',
  });

  const txsQuery = useQuery({
    queryKey: ['driverSettlementsTransactions', rangeWeekFrom ?? '', rangeWeekTo ?? '', scope, allOpen],
    queryFn: async () => {
      // Desk Done/Awaiting only ù not the reconciled overlay (P-4).
      const page = await api.getTransactions(undefined, {
        limit: 1000,
        offset: 0,
        ...(rangeWeekFrom ? { startDate: rangeWeekFrom } : {}),
        ...(rangeWeekTo ? { endDate: rangeWeekTo } : {}),
        desk: 'settlements',
        ...(serviceLineParam ? { serviceLine: serviceLineParam } : {}),
      });
      return (Array.isArray(page) ? page : page?.data || []) as FinancialTransaction[];
    },
    enabled: deskMode === 'collect' || deskMode === 'pay',
  });

  // P-4: overlay txs scoped to driver + week ù never the 5k desk dump.
  const overlayTxsQuery = useQuery({
    queryKey: [
      'reconciledOverlayTxs',
      reconciledOverlay.driverId,
      reconciledOverlay.periodAnchor,
      reconciledOverlay.periodEnd,
    ],
    queryFn: async () => {
      const page = await api.getTransactions(reconciledOverlay.driverId, {
        limit: 500,
        offset: 0,
        startDate: reconciledOverlay.periodAnchor,
        endDate: reconciledOverlay.periodEnd || reconciledOverlay.periodAnchor,
        desk: 'settlements',
      });
      return (Array.isArray(page) ? page : page?.data || []) as FinancialTransaction[];
    },
    enabled: reconciledOverlay.open && !!reconciledOverlay.driverId && !!reconciledOverlay.periodAnchor,
  });

  const driversQuery = useQuery({
    queryKey: ['drivers', 'driver-settlements-log-cash'],
    queryFn: () => api.getDrivers(),
  });

  const driverOptions = useMemo(() => {
    const raw = driversQuery.data;
    const list = Array.isArray(raw) ? raw : raw?.data || [];
    return (list as any[])
      .map((d) => {
        const id = String(d?.id || d?.roamId || '').trim();
        const name = String(d?.name || d?.fullName || d?.displayName || id).trim();
        return id ? { id, name } : null;
      })
      .filter(Boolean) as { id: string; name: string }[];
  }, [driversQuery.data]);

  const driverNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of driverOptions) {
      if (d.id && d.name && d.name !== d.id) map.set(d.id, d.name);
    }
    // Queue rows often already carry resolved names ? use as backup.
    for (const r of collectQueueQuery.data?.rows || []) {
      const id = String(r.driverId || '').trim();
      const name = String(r.driverName || '').trim();
      if (id && name && name !== id && !map.has(id)) map.set(id, name);
    }
    for (const r of payQueueQuery.data?.rows || []) {
      const id = String(r.driverId || '').trim();
      const name = String(r.driverName || '').trim();
      if (id && name && name !== id && !map.has(id)) map.set(id, name);
    }
    return map;
  }, [driverOptions, collectQueueQuery.data?.rows, payQueueQuery.data?.rows]);

  const resolveDriverName = (driverId?: string, existing?: string) => {
    const id = String(driverId || '').trim();
    const cur = String(existing || '').trim();
    if (cur && cur !== id) return cur;
    if (id && driverNameById.has(id)) return driverNameById.get(id)!;
    return cur || id || undefined;
  };

  // R-4: queue rows for modals / selection ù KPI totals come from API totals + laneMetrics.
  const collectOutstanding = useMemo(() => {
    return (collectQueueQuery.data?.rows || [])
      .map(queueToPeriodRow)
      .filter((r) => collectAmount(r) > MONEY_EPS)
      .sort(compareBySettlementWeekDesc);
  }, [collectQueueQuery.data?.rows]);

  // Prefer API SettlementQueueRow[] directly for Collect/Pay outstanding table
  const outstandingQueueRows = useMemo(() => {
    const rows =
      direction === 'pay'
        ? payQueueQuery.data?.rows || []
        : collectQueueQuery.data?.rows || [];
    return rows.filter((r) => queueOwedMajor(r, direction) > MONEY_EPS);
  }, [direction, collectQueueQuery.data?.rows, payQueueQuery.data?.rows]);

  const activeQueueQuery = direction === 'pay' ? payQueueQuery : collectQueueQuery;

  const outstandingShowingAmount = outstandingQueueRows.reduce(
    (s, r) => s + queueOwedMajor(r, direction),
    0,
  );
  const outstandingTotalAmount =
    activeQueueQuery.data?.totals?.amountOwedMinor != null
      ? (activeQueueQuery.data.totals.amountOwedMinor || 0) / 100
      : outstandingShowingAmount;

  const apiMovementRows = useMemo(() => {
    const raw = movementsQuery.data?.rows || [];
    return raw.map((r) => {
      const row = mapApiMovementToRow(r as Parameters<typeof mapApiMovementToRow>[0]);
      return {
        ...row,
        driverName: resolveDriverName(row.driverId, row.driverName),
      };
    });
  }, [movementsQuery.data?.rows, driverNameById]);

  const pendingApprovalRows = useMemo(() => {
    const raw = pendingApprovalsQuery.data?.rows || [];
    return raw.map((r) => {
      const row = mapApiMovementToRow(r as Parameters<typeof mapApiMovementToRow>[0]);
      return {
        ...row,
        driverName: resolveDriverName(row.driverId, row.driverName),
      };
    });
  }, [pendingApprovalsQuery.data?.rows, driverNameById]);

  const awaitingRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (apiMovementRows.length > 0) {
      return apiMovementRows
        .filter((m) => {
          const st = String(m.status || '').toLowerCase();
          const ap = String(m.approvalState || '').toLowerCase();
          if (st !== 'pending') return false;
          if (ap === 'pending') return false; // approval queue owns maker-checker rows
          if (direction === 'pay' && m.kind !== 'pay') return false;
          if (direction === 'collect' && m.kind !== 'collect') return false;
          if (!q) return true;
          return (
            String(m.driverName || '').toLowerCase().includes(q) ||
            String(m.driverId || '').toLowerCase().includes(q) ||
            String(m.periodAnchor || '').includes(q)
          );
        })
        .sort((a, b) => {
          const week = ymdKey(b.periodAnchor).localeCompare(ymdKey(a.periodAnchor));
          if (week !== 0) return week;
          return String(a.driverName || '').localeCompare(String(b.driverName || ''), undefined, {
            sensitivity: 'base',
          });
        });
    }
    // Legacy tx fallback during cutover
    const all = txsQuery.data || [];
    const filtered =
      direction === 'collect'
        ? all.filter(
            (t) =>
              isDriverCashPaymentTransaction(t) &&
              String(t.status || '').toLowerCase() === 'pending',
          )
        : all.filter(
            (t) =>
              isDriverPayoutTransaction(t) &&
              String(t.status || '').toLowerCase() === 'pending',
          );
    return filtered
      .filter((t) => {
        if (!q) return true;
        return (
          String(t.driverName || '').toLowerCase().includes(q) ||
          String(t.driverId || '').toLowerCase().includes(q) ||
          String(t.metadata?.workPeriodStart || '').includes(q)
        );
      })
      .map((t) => txToMovementRow(t, direction))
      .sort((a, b) => {
        const week = ymdKey(b.periodAnchor).localeCompare(ymdKey(a.periodAnchor));
        if (week !== 0) return week;
        return String(a.driverName || '').localeCompare(String(b.driverName || ''), undefined, {
          sensitivity: 'base',
        });
      });
  }, [apiMovementRows, txsQuery.data, search, direction]);

  // Root cause fix: always union Log Cash txs with settlement_movements.
  // Previously any movement row short-circuited Done and hid months of Cash Collections.
  const doneMovementRows = useMemo(() => {
    const merged = mergeDoneCashHistory({
      direction,
      movements: apiMovementRows,
      legacyTxs: txsQuery.data || [],
      weekFrom: rangeWeekFrom ?? '',
      weekTo: rangeWeekTo ?? '',
      search,
      isClearedTx: (t) =>
        direction === 'pay'
          ? isClearedDriverPayout(t as FinancialTransaction)
          : isClearedDriverCashPayment(t as FinancialTransaction),
    }) as SettlementMovementRow[];
    return merged.map((m) => ({
      ...m,
      driverName: resolveDriverName(m.driverId, m.driverName),
    }));
  }, [apiMovementRows, txsQuery.data, search, direction, rangeWeekFrom, rangeWeekTo, driverNameById]);

  const reconciledRows = useMemo(() => {
    return (reconciledQueueQuery.data?.rows || [])
      .map(queueToReconciledRow)
      .sort(compareBySettlementWeekDesc);
  }, [reconciledQueueQuery.data?.rows]);

  /** Cash logged tab: passenger / returned / held by Settlement Week. */
  const weekCashByAnchor = useMemo(() => {
    const fromCollect = collectQueueQuery.data?.rows || [];
    const fromReconciled = reconciledQueueQuery.data?.rows || [];
    const base = buildWeekCashSummaryByAnchor([...fromCollect, ...fromReconciled]);
    // Floor Returned with Cash logged receipt totals (covers queue omitting cashReturned).
    const loggedByAnchor: Record<string, number> = {};
    if (direction === 'collect') {
      for (const m of doneMovementRows) {
        const key = String(m.periodAnchor || '').slice(0, 10);
        if (!key) continue;
        loggedByAnchor[key] = (loggedByAnchor[key] || 0) + Math.abs(Number(m.amount) || 0);
      }
    }
    return applyLoggedReceiptsToWeekCash(base, loggedByAnchor);
  }, [
    collectQueueQuery.data?.rows,
    reconciledQueueQuery.data?.rows,
    doneMovementRows,
    direction,
  ]);

  // N-5 / U-4 / P-7: same lane metrics path as Close Week
  const collectQueueRows = collectQueueQuery.data?.rows || [];
  const payQueueRows = payQueueQuery.data?.rows || [];
  const laneMetrics = useMemo(
    () => computeSettlementLaneMetrics(collectQueueRows, payQueueRows),
    [collectQueueRows, payQueueRows],
  );
  const settledOwesTotal = laneMetrics.driversOwe;
  const cashHeldKpiTotal = laneMetrics.cashHeld;
  const fleetOwesTotal =
    payQueueQuery.data?.totals?.amountOwedMinor != null
      ? (payQueueQuery.data.totals.amountOwedMinor || 0) / 100
      : laneMetrics.fleetOwes;
  const settledOwesWeekCount = collectQueueRows.filter((r) => r.collectKind !== 'cash_held').length;
  const cashHeldWeekCount = collectQueueRows.filter((r) => r.collectKind === 'cash_held').length;
  const fleetOwesWeekCount =
    payQueueQuery.data?.page?.total ?? payQueueQuery.data?.rows?.length ?? 0;
  const awaitingPayTotal = apiMovementRows.length
    ? apiMovementRows
        .filter(
          (m) =>
            m.kind === 'pay' &&
            String(m.status || '').toLowerCase() === 'pending' &&
            String(m.approvalState || '').toLowerCase() !== 'pending',
        )
        .reduce((s, m) => s + Math.abs(Number(m.amount) || 0), 0)
    : (txsQuery.data || [])
        .filter((t) => isDriverPayoutTransaction(t) && String(t.status || '').toLowerCase() === 'pending')
        .reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0);
  const awaitingCollectTotal = apiMovementRows.length
    ? apiMovementRows
        .filter(
          (m) =>
            m.kind === 'collect' &&
            String(m.status || '').toLowerCase() === 'pending' &&
            String(m.approvalState || '').toLowerCase() !== 'pending',
        )
        .reduce((s, m) => s + Math.abs(Number(m.amount) || 0), 0)
    : (txsQuery.data || [])
        .filter(
          (t) =>
            isDriverCashPaymentTransaction(t) &&
            !isClearedDriverCashPayment(t) &&
            String(t.status || '').toLowerCase() === 'pending',
        )
        .reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0);
  const awaitingTotal = direction === 'pay' ? awaitingPayTotal : awaitingCollectTotal;
  const clearedPayThisWeek = doneMovementRows
    .filter((m) => {
      if (String(m.kind).toLowerCase() !== 'pay') return false;
      return String(m.date || '').slice(0, 10) >= thisMonday;
    })
    .reduce((s, m) => s + Math.abs(Number(m.amount) || 0), 0);
  const clearedCollectThisWeek = doneMovementRows
    .filter((m) => {
      if (String(m.kind).toLowerCase() !== 'collect') return false;
      return String(m.date || '').slice(0, 10) >= thisMonday;
    })
    .reduce((s, m) => s + Math.abs(Number(m.amount) || 0), 0);
  const clearedThisWeek = direction === 'pay' ? clearedPayThisWeek : clearedCollectThisWeek;

  // C-4: incompleteness follows page.hasMore on any view (not only All open).
  const kpiTotalsPossiblyIncomplete = Boolean(
    collectQueueQuery.data?.page?.hasMore ||
      collectQueueQuery.data?.page?.truncated ||
      payQueueQuery.data?.page?.hasMore ||
      payQueueQuery.data?.page?.truncated,
  );

  // Per-basis errors ù don't blank Collect KPIs when only the tx history query fails.
  const collectKpiError = collectQueueQuery.isError;
  const payKpiError = payQueueQuery.isError;
  const txKpiError = movementsQuery.isError && txsQuery.isError;

  useEffect(() => {
    setSelected(new Set());
  }, [deskTab, deskMode, weekFrom, weekTo, search, allOpen]);

  // S2-9: keep selection intersected with live outstanding keys
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const live = new Set(outstandingQueueRows.map((r) => rowKey(r)));
      const next = new Set([...prev].filter((k) => live.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [outstandingQueueRows]);

  const findFreshCollectRow = (driverId: string, periodAnchor: string): PeriodRow | undefined => {
    const cached = qc.getQueryData<SettlementQueueResponse>(
      settlementKeys.queue({
        view: 'collect',
        ...queueParamsBase,
      }),
    );
    const match = (cached?.rows || []).find(
      (r) => r.driverId === driverId && ymdKey(r.periodAnchor) === periodAnchor,
    );
    return match ? queueToPeriodRow(match) : undefined;
  };

  const openLogCashForDriver = (driverId: string, driverName: string, row?: PeriodRow) => {
    const openWeeks = collectOutstanding.filter((r) => r.driverId === driverId);
    // Receipt-first: prefer the clicked week, else newest week with cash to log (ended or open).
    const target = row || openWeeks[0];
    if (target?.periodFrozen === true || target?.sealBroken === true) {
      if (target.periodFrozen === true) {
        showPeriodFrozen(target.periodAnchor, driverName);
      } else {
        toast.error('Close seal broken ? resolve in Close Week');
      }
      return;
    }
    const maxAmount = target
      ? Math.max(0, Number(target.cashStillHeld) || collectAmount(target) || 0)
      : openWeeks.reduce(
          (s, r) => s + Math.max(0, Number(r.cashStillHeld) || collectAmount(r) || 0),
          0,
        );
    const fallbackStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const fallbackEnd = format(endOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    setCollectModal({
      isOpen: true,
      driverId,
      driverName: driverName || driverId,
      workPeriodStart: target?.periodAnchor || fallbackStart,
      workPeriodEnd: target?.periodEnd || fallbackEnd,
      maxAmount: Math.max(0, maxAmount),
    });
  };

  const toggleSelect = (key: string) => {
    const row = outstandingQueueRows.find((r) => rowKey(r) === key);
    if (
      row &&
      !selected.has(key) &&
      !isSettlementPeriodEnded({
        periodAnchor: row.periodAnchor,
        periodEnd: row.periodEnd,
      })
    ) {
      toast.error(
        settlementPeriodOpenMessage({
          periodAnchor: row.periodAnchor,
          periodEnd: row.periodEnd,
        }),
      );
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const actionable = outstandingQueueRows.filter((r) =>
      isSettlementPeriodEnded({
        periodAnchor: r.periodAnchor,
        periodEnd: r.periodEnd,
      }),
    );
    if (selected.size === actionable.length && actionable.length > 0) {
      setSelected(new Set());
      return;
    }
    setSelected(new Set(actionable.map((r) => rowKey(r))));
  };

  const toggleDriverWeeks = (keys: string[], select: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (select) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  };

  const resetMobileFilters = () => {
    setAllOpen(false);
    setSearch('');
    setWeekFrom(format(subWeeks(startOfWeek(new Date(), { weekStartsOn: 1 }), 8), 'yyyy-MM-dd'));
    setWeekTo(format(endOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd'));
  };

  const selectedRows = outstandingQueueRows.filter((r) => selected.has(rowKey(r)));
  const selectedTotal = selectedRows.reduce((s, r) => s + queueOwedMajor(r, direction), 0);

  const refreshAll = async () => {
    // P-6: Refresh is invalidate-only ù repair is a separate explicit action.
    settlementCmds.invalidate();
    void qc.invalidateQueries({ queryKey: settlementKeys.all });
    void qc.invalidateQueries({ queryKey: ['driverSettlementsTransactions'] });
    void qc.invalidateQueries({ queryKey: [DRIVER_FINANCIAL_PERIODS_KEY] });
  };

  const openReconciledPeriod = async (row: ReconciledListRow) => {
    setReconciledOverlay({
      open: true,
      driverId: row.driverId,
      driverName: row.driverName || row.driverId,
      periodAnchor: row.periodAnchor,
      periodEnd: row.periodEnd,
    });
    setReconciledDetailLoading(true);
    setReconciledDetail(null);
    setReconciledDetailPartial(false);
    try {
      const res = await api.getDriverFinancialPeriodDetail(row.driverId, row.periodAnchor);
      const d = (res?.data || res) as Record<string, unknown>;
      setReconciledDetail({
        driverId: String(d.driverId || row.driverId),
        periodAnchor: String(d.periodAnchor || row.periodAnchor).slice(0, 10),
        periodEnd: String(d.periodEnd || row.periodEnd).slice(0, 10),
        earningsGross: Number.isFinite(Number(d.earningsGross))
          ? Number(d.earningsGross)
          : row.earningsGross,
        driverShare: Number.isFinite(Number(d.driverShare)) ? Number(d.driverShare) : row.driverShare,
        fleetShare: Number.isFinite(Number(d.fleetShare)) ? Number(d.fleetShare) : row.fleetShare,
        driverSharePercent: Number.isFinite(Number(d.driverSharePercent))
          ? Number(d.driverSharePercent)
          : row.driverSharePercent,
        fuelDeduction: Number.isFinite(Number(d.fuelDeduction))
          ? Number(d.fuelDeduction)
          : row.fuelDeduction,
        fuelFleetShare: Number.isFinite(Number(d.fuelFleetShare))
          ? Number(d.fuelFleetShare)
          : row.fuelFleetShare,
        tollChargedToDriver: Number.isFinite(Number(d.tollChargedToDriver))
          ? Number(d.tollChargedToDriver)
          : row.tollChargedToDriver,
        tollCashSpend: resolvePeriodTollCashWash({
          tollCashSpend: Number.isFinite(Number(d.tollCashSpend))
            ? Number(d.tollCashSpend)
            : row.tollCashSpend,
          metadata: (d.metadata as Record<string, unknown>) || null,
        }),
        cashCollected: Number.isFinite(Number(d.cashCollected))
          ? Number(d.cashCollected)
          : row.cashCollected,
        cashReturned: Number.isFinite(Number(d.cashReturned))
          ? Number(d.cashReturned)
          : row.cashReturned || 0,
        cashWrittenOff: Number.isFinite(Number(d.cashWrittenOff))
          ? Number(d.cashWrittenOff)
          : row.cashWrittenOff,
        settlementPaid: Number.isFinite(Number(d.settlementPaid))
          ? Number(d.settlementPaid)
          : row.settlementPaid || 0,
        cashStillHeld: Number.isFinite(Number(d.cashStillHeld))
          ? Number(d.cashStillHeld)
          : row.cashStillHeld || 0,
        payoutNet: Number.isFinite(Number(d.payoutNet)) ? Number(d.payoutNet) : row.payoutNet,
        settlementAmount: Number.isFinite(Number(d.settlementAmount))
          ? Number(d.settlementAmount)
          : row.settlementAmount,
        tripCount: Number.isFinite(Number(d.tripCount)) ? Number(d.tripCount) : row.tripCount,
        fuelFinalized: !!(d.fuelFinalized ?? row.fuelFinalized),
        settlementStatus: String(d.settlementStatus || row.settlementStatus || 'pending'),
        tierName: (d.tierName as string | null | undefined) ?? null,
        tipsPaidToDriver: Number.isFinite(Number(d.tipsPaidToDriver))
          ? Number(d.tipsPaidToDriver)
          : row.tipsPaidToDriver || 0,
        tipsWithheld: Number.isFinite(Number(d.tipsWithheld))
          ? Number(d.tipsWithheld)
          : row.tipsWithheld || 0,
        cashSourceMismatch: Number.isFinite(Number((d as any).cashSourceMismatch))
          ? Number((d as any).cashSourceMismatch)
          : row.cashSourceMismatch || 0,
        uberCash: (() => {
          const fc = ((d.metadata as Record<string, unknown>)?.financeCore || {}) as Record<
            string,
            unknown
          >;
          const n = Number(fc.uberCash);
          return Number.isFinite(n) ? n : undefined;
        })(),
        uberTripCash: (() => {
          const fc = ((d.metadata as Record<string, unknown>)?.financeCore || {}) as Record<
            string,
            unknown
          >;
          const n = Number(fc.uberTripCash);
          return Number.isFinite(n) ? n : undefined;
        })(),
        overpaidAmount: rowOverpaidAmount({
          overpaidAmount: Number((d as any).overpaidAmount),
          metadata: (d.metadata as Record<string, unknown>) || row.metadata,
        }),
        projectionSources:
          ((d.metadata as Record<string, unknown>)?.financeCore as Record<string, unknown>)
            ?.projectionSources as Record<string, string> | undefined,
        serviceLineBreakdown: (d.metadata as Record<string, unknown>)?.serviceLineBreakdown as
          | Record<string, unknown>
          | undefined,
      });
    } catch (e: any) {
      toast.error(e?.message || 'Could not load period detail');
      setReconciledDetailPartial(true);
      // Fall back to list-row fields so the overlay still opens.
      setReconciledDetail({
        driverId: row.driverId,
        periodAnchor: row.periodAnchor,
        periodEnd: row.periodEnd,
        earningsGross: row.earningsGross,
        driverShare: row.driverShare,
        fleetShare: row.fleetShare,
        driverSharePercent: row.driverSharePercent,
        fuelDeduction: row.fuelDeduction,
        fuelFleetShare: row.fuelFleetShare,
        tollChargedToDriver: row.tollChargedToDriver,
        tollCashSpend: resolvePeriodTollCashWash({
          tollCashSpend: row.tollCashSpend,
          metadata: row.metadata ?? null,
        }),
        cashCollected: row.cashCollected,
        cashReturned: row.cashReturned || 0,
        cashWrittenOff: row.cashWrittenOff,
        settlementPaid: row.settlementPaid || 0,
        cashStillHeld: row.cashStillHeld || 0,
        payoutNet: row.payoutNet,
        settlementAmount: row.settlementAmount,
        tripCount: row.tripCount,
        fuelFinalized: row.fuelFinalized,
        settlementStatus: row.settlementStatus,
        tierName: null,
        cashSourceMismatch: row.cashSourceMismatch || 0,
        uberCash: (() => {
          const n = Number(
            (row.metadata?.financeCore as Record<string, unknown> | undefined)?.uberCash,
          );
          return Number.isFinite(n) ? n : undefined;
        })(),
        uberTripCash: (() => {
          const n = Number(
            (row.metadata?.financeCore as Record<string, unknown> | undefined)?.uberTripCash,
          );
          return Number.isFinite(n) ? n : undefined;
        })(),
        overpaidAmount: rowOverpaidAmount(row),
        projectionSources:
          (row.metadata?.financeCore as Record<string, unknown> | undefined)?.projectionSources as
            | Record<string, string>
            | undefined,
        serviceLineBreakdown: row.metadata?.serviceLineBreakdown as
          | Record<string, unknown>
          | undefined,
      });
    } finally {
      setReconciledDetailLoading(false);
    }
  };

  const saveSinglePayout = async (payload: RecordPayoutSavePayload) => {
    const weekAnchor = String(payload.workPeriodStart || payoutModal.workPeriodStart || '').slice(0, 10);
    const amount = Math.abs(Number(payload.amount) || 0);
    try {
      const { needsApproval } = await payDriverWeek(qc, {
        driverId: payoutModal.driverId,
        weekAnchor,
        amount,
        method: payload.paymentMethod,
        reference: payload.referenceNumber,
        note: payload.notes,
        expectedOutstanding: payoutModal.maxAmount,
      });
      if (needsApproval) {
        toast.info('Sent for approval');
      }
    } catch (err) {
      // Cutover: only when command endpoint is absent ù never on business 4xx.
      if (isPeriodFrozenError(err)) {
        setPayoutModal((m) => ({ ...m, isOpen: false }));
        showPeriodFrozen(weekAnchor, payoutModal.driverName);
        // Handled ù do not rethrow (RecordPayoutModal would toast the raw PERIOD_FROZEN text).
        return;
      }
      if (isMoneyLockedError(err)) {
        setPayoutModal((m) => ({ ...m, isOpen: false }));
        showMoneyLocked(weekAnchor, payoutModal.driverName);
        return;
      }
      failIfCommandsUnavailable(err, 'Pay');
    }
    refreshAll();
  };

  const saveCollectPayment = async (payment: {
    id?: string;
    amount: number;
    date: string;
    notes: string;
    paymentMethod: string;
    referenceNumber?: string;
    transactionType: 'payment' | 'float' | 'adjustment';
    workPeriodStart?: string;
    workPeriodEnd?: string;
  }) => {
    const weekStart = String(
      payment.workPeriodStart || collectModal.workPeriodStart || '',
    ).slice(0, 10);
    let serverAfter: number | null = null;
    let serverReturned: number | null = null;
    let serverHeld: number | null = null;
    const amount = Math.abs(Number(payment.amount) || 0);
    // Desk residual for toast + R6-04 expectedOutstanding soft check.
    const weekRow = collectOutstanding.find(
      (r) => r.driverId === collectModal.driverId && ymdKey(r.periodAnchor) === weekStart,
    );
    const beforeHeld = weekRow
      ? Math.max(0, Number(weekRow.cashStillHeld) || collectAmount(weekRow) || 0)
      : collectModal.maxAmount;
    const expectedOwed = weekRow
      ? Math.max(0, collectAmount(weekRow) || Number(weekRow.amountOwed) || 0)
      : Math.max(0, Number(collectModal.maxAmount) || 0);

    // R-3: intentional float/adjustment only (no settlement command yet). Never a pay/collect fallback.
    if (payment.transactionType !== 'payment' || !weekStart) {
      const newTx = buildCashCollectionTx(
        {
          ...payment,
          workPeriodStart:
            payment.workPeriodStart ||
            `${collectModal.workPeriodStart}T12:00:00.000Z`,
          workPeriodEnd:
            payment.workPeriodEnd || `${collectModal.workPeriodEnd}T12:00:00.000Z`,
        },
        { driverId: collectModal.driverId, driverName: collectModal.driverName },
      );
      await api.saveTransaction(newTx);
    } else {
      try {
        const res = await collectCashPayment(qc, {
          driverId: collectModal.driverId,
          weekAnchor: weekStart,
          amount,
          method: payment.paymentMethod,
          reference: payment.referenceNumber,
          note: payment.notes,
          expectedOutstanding: Number.isFinite(expectedOwed) ? expectedOwed : 0,
        });
        serverAfter = res.afterOwed;
        serverReturned =
          res.cashReturned != null && Number.isFinite(res.cashReturned) ? res.cashReturned : null;
        serverHeld =
          res.cashStillHeld != null && Number.isFinite(res.cashStillHeld) ? res.cashStillHeld : null;
      } catch (err) {
        if (err instanceof CashGateError) {
          if (err.code === 'PERIOD_FROZEN') {
            setCollectModal((m) => ({ ...m, isOpen: false }));
            showPeriodFrozen(weekStart, collectModal.driverName);
            const quiet = new Error('period_frozen');
            (quiet as Error & { quiet?: boolean }).quiet = true;
            throw quiet;
          }
          if (err.code === 'STALE_RESIDUAL') {
            toast.error(err.message || 'Balance changed ? reload and try again');
            const quiet = new Error('stale_residual');
            (quiet as Error & { quiet?: boolean }).quiet = true;
            throw quiet;
          }
          // SERVER_STALE / legacy MONEY_LOCKED ? redeploy, do not show fuel dialog for Log Cash.
          toast.error('Settlement commands unavailable ? redeploy fleet-server');
          throw err;
        }
        if (isPeriodFrozenError(err)) {
          setCollectModal((m) => ({ ...m, isOpen: false }));
          showPeriodFrozen(weekStart, collectModal.driverName);
          const quiet = new Error('period_frozen');
          (quiet as Error & { quiet?: boolean }).quiet = true;
          throw quiet;
        }
        if (isMoneyLockedError(err)) {
          toast.error('Settlement commands unavailable ? redeploy fleet-server');
          throw err;
        }
        failIfCommandsUnavailable(err, 'Log cash');
      }
    }
    await Promise.all([
      qc.invalidateQueries({ queryKey: settlementKeys.all }),
      qc.invalidateQueries({ queryKey: ['driverSettlementsTransactions'] }),
    ]);
    await Promise.all([
      qc.refetchQueries({ queryKey: settlementKeys.queues() }),
      qc.refetchQueries({ queryKey: ['driverSettlementsTransactions'] }),
    ]);
    if (payment.transactionType === 'payment' && weekStart) {
      const fresh = findFreshCollectRow(collectModal.driverId, weekStart);
      const afterHeld =
        serverHeld != null
          ? serverHeld
          : serverAfter != null
            ? serverAfter
            : fresh
              ? Math.max(0, Number(fresh.cashStillHeld) || collectAmount(fresh) || 0)
              : Math.max(0, beforeHeld - amount);
      const returnedNote =
        serverReturned != null ? ` ? Cash Returned ${MONEY(serverReturned)}` : '';
      toast.success(
        `Logged ${MONEY(payment.amount)} for week ? still held ${MONEY(beforeHeld)} ? ${MONEY(afterHeld)}${returnedNote}`,
        { duration: 7000 },
      );
    }
    refreshAll();
  };

  const saveWriteOff = async (payload: CashWriteOffSavePayload) => {
    if (payload.amount > writeOffModal.maxAmount + MONEY_EPS) {
      throw new Error(
        `Cannot write off more than cash still owed (${writeOffModal.maxAmount.toFixed(2)})`,
      );
    }
    const weekAnchor = String(payload.workPeriodStart || writeOffModal.workPeriodStart || '').slice(0, 10);
    try {
      await settlementCommandsApi.writeOff({
        driverId: writeOffModal.driverId,
        weekAnchor,
        amount: Math.abs(Number(payload.amount) || 0),
        reason: payload.reason,
        idempotencyKey: newIdempotencyKey(),
        expectedOutstanding: writeOffModal.maxAmount,
      });
    } catch (err) {
      if (isPeriodFrozenError(err)) {
        setWriteOffModal((m) => ({ ...m, isOpen: false }));
        showPeriodFrozen(weekAnchor, writeOffModal.driverName);
        return;
      }
      if (isMoneyLockedError(err)) {
        setWriteOffModal((m) => ({ ...m, isOpen: false }));
        showMoneyLocked(weekAnchor, writeOffModal.driverName);
        return;
      }
      failIfCommandsUnavailable(err, 'Write-off');
    }
    refreshAll();
  };

  const confirmReverseTx = async () => {
    if (!txToReverse?.id) return;
    const reason = reverseReason.trim();
    if (!reason) {
      toast.error('A reverse reason is required');
      return;
    }
    setReverseBusy(true);
    try {
      const id = String(txToReverse.id);
      const sourceTransactionId = txToReverse.sourceTransactionId || id;
      const fromMovementsTable =
        looksLikeUuid(id) &&
        (txToReverse.sourceTransactionId != null ||
          apiMovementRows.some((m) => m.id === id));
      await settlementCommandsApi.reverse({
        ...(fromMovementsTable ? { movementId: id } : {}),
        sourceTransactionId,
        reason,
        idempotencyKey: newIdempotencyKey(),
      });
      const isPay =
        String(txToReverse.kind || '').toLowerCase() === 'pay' || direction === 'pay';
      toast.success(isPay ? 'Payout reversed' : 'Cash payment reversed');
      setTxToReverse(null);
      setReverseReason('');
      await refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to reverse');
    } finally {
      setReverseBusy(false);
    }
  };

  const runBatch = async () => {
    if (selected.size === 0 && batchSelectedKeys.length === 0) return;
    // S2-9: abort if any keys from dialog-open selection vanished vs live outstanding
    const keysAtOpen = batchSelectedKeys.length > 0 ? batchSelectedKeys : [...selected];
    const liveKeys = new Set(outstandingQueueRows.map((r) => rowKey(r)));
    const vanished = keysAtOpen.filter((k) => !liveKeys.has(k));
    if (vanished.length > 0) {
      toast.error(`${vanished.length} rows no longer outstanding ù reselect`);
      setSelected((prev) => {
        const next = new Set(prev);
        for (const k of vanished) next.delete(k);
        return next;
      });
      setBatchSelectedKeys([]);
      setBatchOpen(false);
      return;
    }
    if (selectedRows.length === 0) return;
    // Pay still requires ended weeks; Log Cash (collect) is receipt-first and allows open weeks.
    if (direction === 'pay') {
      const stillOpen = selectedRows.filter(
        (r) =>
          !isSettlementPeriodEnded({
            periodAnchor: r.periodAnchor,
            periodEnd: r.periodEnd,
          }),
      );
      if (stillOpen.length > 0) {
        toast.error(
          settlementPeriodOpenMessage({
            periodAnchor: stillOpen[0].periodAnchor,
            periodEnd: stillOpen[0].periodEnd,
          }),
        );
        return;
      }
    }
    const needsRef =
      batchMethod === 'Bank Transfer' ||
      batchMethod === 'Mobile Money' ||
      batchMethod === 'Check';
    if (needsRef && !batchRef.trim()) {
      toast.error('Reference number is required for bank / mobile transfers');
      return;
    }
    setBatchBusy(true);
    try {
      const rows = selectedRows.map((r) => {
        const amount = Math.round(queueOwedMajor(r, direction) * 100) / 100;
        return {
          driverId: r.driverId,
          weekAnchor: r.periodAnchor,
          amount,
          expectedOutstanding: amount,
        };
      });
      const expectedOutstanding = rows.reduce((s, r) => s + r.amount, 0);
      const res = await settlementCommandsApi.createRun({
        rows,
        method: batchMethod,
        effectiveDate: batchDate,
        kind: direction === 'pay' ? 'pay' : 'collect',
        reference: batchRef.trim() || undefined,
        idempotencyKey: newIdempotencyKey(),
        expectedOutstanding,
      });
      const posted = res.summary?.posted ?? rows.length;
      const failed = res.summary?.failed ?? 0;
      if (posted > 0) {
        toast.success(
          direction === 'pay'
            ? `Recorded ${posted} payout${posted !== 1 ? 's' : ''}`
            : `Logged ${posted} collection${posted !== 1 ? 's' : ''}`,
        );
      }
      if (failed > 0) {
        const failedRow = (res.rows || []).find((r) => r.error_message);
        const firstErr = failedRow?.error_message || 'Unknown error';
        if (isPeriodFrozenError(firstErr) || /PERIOD_FROZEN/i.test(firstErr)) {
          const week =
            String((failedRow as { week_anchor?: string; weekAnchor?: string } | undefined)?.week_anchor
              || (failedRow as { weekAnchor?: string } | undefined)?.weekAnchor
              || selectedRows[0]?.periodAnchor
              || '').slice(0, 10);
          showPeriodFrozen(week, selectedRows[0]?.driverName);
        } else if (isMoneyLockedError(firstErr) || /MONEY_LOCKED/i.test(firstErr)) {
          if (direction === 'collect') {
            toast.error('Settlement commands unavailable ? redeploy fleet-server');
          } else {
            const week =
              String((failedRow as { week_anchor?: string; weekAnchor?: string } | undefined)?.week_anchor
                || (failedRow as { weekAnchor?: string } | undefined)?.weekAnchor
                || selectedRows[0]?.periodAnchor
                || '').slice(0, 10);
            showMoneyLocked(week, selectedRows[0]?.driverName);
          }
        } else {
          toast.error(`${failed} failed ? ${firstErr}`);
        }
      }
      setBatchOpen(false);
      setSelected(new Set());
      setBatchSelectedKeys([]);
      refreshAll();
    } catch (e: any) {
      if (isPeriodFrozenError(e)) {
        showPeriodFrozen(selectedRows[0]?.periodAnchor || '', selectedRows[0]?.driverName);
      } else if (isMoneyLockedError(e)) {
        if (direction === 'collect') {
          toast.error('Settlement commands unavailable ? redeploy fleet-server');
        } else {
          showMoneyLocked(selectedRows[0]?.periodAnchor || '', selectedRows[0]?.driverName);
        }
      } else {
        toast.error(e?.message || 'Batch run failed');
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const verifyPending = async (row: SettlementMovementRow | FinancialTransaction) => {
    try {
      const id = String(row.id || '');
      const sourceTransactionId =
        'sourceTransactionId' in row && row.sourceTransactionId
          ? String(row.sourceTransactionId)
          : id;
      const fromMovementsTable =
        looksLikeUuid(id) &&
        (('sourceTransactionId' in row && row.sourceTransactionId != null) ||
          apiMovementRows.some((m) => m.id === id));
      await settlementCommandsApi.verify({
        ...(fromMovementsTable ? { movementId: id } : {}),
        sourceTransactionId,
        idempotencyKey: newIdempotencyKey(),
      });
      toast.success('Verified');
      refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Verify failed');
    }
  };

  const loading =
    collectQueueQuery.isLoading ||
    payQueueQuery.isLoading ||
    (deskMode === 'reconciled' && reconciledQueueQuery.isLoading) ||
    (movementsQuery.isLoading && txsQuery.isLoading);
  // Awaiting / Done lists read both movements and legacy txs: placeholder until the first load lands.
  const movementListsLoading = movementsQuery.isLoading || txsQuery.isLoading;

  const collectPeriodForModal = useMemo(() => {
    if (!collectModal.isOpen) return [];
    const forDriver = collectOutstanding.filter((r) => r.driverId === collectModal.driverId);
    if (forDriver.length > 0) {
      return forDriver.map((r) => {
        const held = Math.max(0, Number(r.cashStillHeld) || collectAmount(r) || 0);
        const returned = Math.max(0, Number(r.cashReturned) || 0);
        const passenger = Math.max(held + returned, collectAmount(r), held);
        return {
          start: parseISO(`${r.periodAnchor}T12:00:00`),
          end: parseISO(`${r.periodEnd}T12:00:00`),
          amountOwed: passenger,
          amountPaid: returned,
          balance: held,
          status: held <= MONEY_EPS ? 'Paid' : returned > MONEY_EPS ? 'Partial' : 'Unpaid',
        };
      });
    }
    if (collectModal.workPeriodStart && collectModal.workPeriodEnd) {
      const amt = Math.max(collectModal.maxAmount, 0.01);
      return [
        {
          start: parseISO(`${collectModal.workPeriodStart}T12:00:00`),
          end: parseISO(`${collectModal.workPeriodEnd}T12:00:00`),
          amountOwed: amt,
          amountPaid: 0,
          balance: amt,
          status: 'Unpaid',
        },
      ];
    }
    return [];
  }, [collectModal, collectOutstanding]);

  const selectedLogCashDriver = driverOptions.find((d) => d.id === logCashDriverId);

  return (
    <div className="w-full min-w-0 space-y-6 p-4 sm:p-6 md:mx-auto md:max-w-[1400px]">
      <BusinessFinanceDeskChrome deskLabel="Driver Settlements" onBack={onBackToBusinessFinance} />
      <PastWeeksBanner
        hubTab={hubTab}
        driverNameFor={(id) => driverNameById.get(id) || ''}
        onOpenCloseWeek={(weekKey) => onNavigate?.('close-week', {
          weekKey,
          line: scope === 'rush_delivery' ? 'rush_delivery' : 'rideshare',
        })}
      />

      <Tabs
        value={hubTab}
        onValueChange={(v) => {
          if (v === 'close-week' && wizardEnabled) {
            onNavigate?.('close-week', {
              weekKey: closeWeekKey,
              line: scope === 'rush_delivery' ? 'rush_delivery' : 'rideshare',
            });
            return;
          }
          setHubTab(v as SettlementsHubTab);
        }}
        className="space-y-4"
      >
        <TabsList className="hidden h-auto flex-wrap gap-1 md:flex">
          <TabsTrigger value="cash">Cash desk</TabsTrigger>
          <TabsTrigger value="close-week">Close Week</TabsTrigger>
          <TabsTrigger value="restatements" className="gap-1.5">
            Restatements
            {restatementDraftCount > 0 ? (
              <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-900">
                {restatementDraftCount > 99 ? '99+' : restatementDraftCount}
              </span>
            ) : null}
          </TabsTrigger>
          {disputesOn ? (
            <TabsTrigger value="disputes" className="gap-1.5" data-testid="settlements-tab-disputes">
              Disputes
              {disputesToSend > 0 ? (
                <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-900">
                  {disputesToSend > 99 ? '99+' : disputesToSend}
                </span>
              ) : null}
            </TabsTrigger>
          ) : null}
        </TabsList>

        {hubTab !== 'cash' ? (
          <div className="flex items-center gap-2 md:hidden">
            <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => setHubTab('cash')}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Cash desk
            </Button>
            <p className="text-sm font-medium text-slate-700">
              {hubTab === 'close-week' ? 'Close Week' : hubTab === 'disputes' ? 'Disputes' : 'Restatements'}
            </p>
          </div>
        ) : null}

        <TabsContent value="close-week" className="mt-0 focus-visible:outline-none">
          {wizardEnabled ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-700">
              <p className="font-medium text-slate-900">Close this week in Week Reconciliation</p>
              <p className="mt-1">
                Closing happens on the wizard so a week cannot be signed while required files are still missing.
              </p>
              <Button
                type="button"
                className="mt-4 h-11"
                onClick={() =>
                  onNavigate?.('close-week', {
                    weekKey: closeWeekKey,
                    line: scope === 'rush_delivery' ? 'rush_delivery' : 'rideshare',
                  })
                }
              >
                Open the close step
              </Button>
            </div>
          ) : (
          <Suspense fallback={<TabLoadingSkeleton />}>
            <CloseWeekPageLazy
              embedded
              initialWeekKey={closeWeekKey}
              onNavigate={handleHubNavigate}
            />
          </Suspense>
          )}
        </TabsContent>

        {disputesOn ? (
          <TabsContent value="disputes" className="mt-0 focus-visible:outline-none">
            <DriverDisputesTab
              onOpenWeek={(weekKey) => onNavigate?.('week-reconciliation', { weekKey, step: 'tolls', line: 'rideshare' })}
            />
          </TabsContent>
        ) : null}

        <TabsContent value="restatements" className="mt-0 focus-visible:outline-none">
          <Suspense fallback={<ListSkeleton rows={5} itemClassName="h-12" className="py-2" />}>
            <RestatementQueuePageLazy
              embedded
              onNavigate={(page, opts) =>
                handleHubNavigate(page, opts?.weekKey ? { weekKey: opts.weekKey } : undefined)
              }
            />
          </Suspense>
        </TabsContent>

        <TabsContent value="cash" className="mt-0 space-y-6 focus-visible:outline-none">
      <div className="hidden md:flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 flex items-center gap-2">
            <Banknote className="h-5 w-5 text-emerald-700" />
            Driver Settlements
          </h1>
        </div>
      </div>

      {nullOrgPeriodCount > 0 ? (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          Some settlement weeks are missing org tags and are hidden from totals ù refresh after
          repair.
          <span className="ml-1 text-amber-800/80">
            ({nullOrgPeriodCount} untagged week{nullOrgPeriodCount === 1 ? '' : 's'})
          </span>
        </div>
      ) : null}

      {/* Mobile sticky cash strip */}
      <div className="sticky top-0 z-30 -mx-4 space-y-3 border-b border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2">
          {deskMode === 'reconciled' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10 flex-1"
              onClick={() => setDeskMode('collect')}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Collect / Pay
            </Button>
          ) : (
            <SettlementCollectPaySegment
              className="min-w-0 flex-1"
              direction={direction}
              onChange={(d) => setDeskMode(d)}
            />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="outline" className="h-10 w-10 shrink-0 p-0" aria-label="More actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => setDeskMode('reconciled')}>Reconciled weeks</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLogCashPickerOpen(true)}>Log cash</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setHubTab('close-week')}>Close Week</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setHubTab('restatements')}>
                Restatements
                {restatementDraftCount > 0 ? ` (${restatementDraftCount})` : ''}
              </DropdownMenuItem>
              {disputesOn ? (
                <DropdownMenuItem onClick={() => setHubTab('disputes')}>
                  Disputes
                  {disputesToSend > 0 ? ` (${disputesToSend})` : ''}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search driver"
              className="h-10 rounded-full border-transparent bg-white pl-9 pr-3 shadow-sm"
              aria-label="Search driver"
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-10 w-10 shrink-0 p-0"
            aria-label="Filters"
            onClick={() => setMobileFiltersOpen(true)}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <SettlementMobileFiltersDrawer
        open={mobileFiltersOpen}
        onOpenChange={setMobileFiltersOpen}
        weekFrom={weekFrom}
        weekTo={weekTo}
        allOpen={allOpen}
        search={search}
        onWeekFromChange={setWeekFrom}
        onWeekToChange={setWeekTo}
        onAllOpenChange={setAllOpen}
        onSearchChange={setSearch}
        onReset={resetMobileFilters}
      />

      <div className="hidden md:block">
        <SettlementFilters
          weekFrom={weekFrom}
          weekTo={weekTo}
          allOpen={allOpen}
          onWeekFromChange={setWeekFrom}
          onWeekToChange={setWeekTo}
          onAllOpenChange={setAllOpen}
          trailing={
            deskMode === 'collect' || deskMode === 'pay'
              ? deskTab === 'outstanding' && selectedRows.length > 0
                ? (
                    <Button
                      type="button"
                      size="sm"
                      className={cn(
                        'h-9',
                        direction === 'collect'
                          ? 'bg-rose-700 hover:bg-rose-800'
                          : 'bg-emerald-700 hover:bg-emerald-800',
                      )}
                      onClick={() => {
                        setBatchSelectedKeys([...selected]);
                        setBatchOpen(true);
                      }}
                    >
                      {direction === 'collect' ? 'Collect selected' : 'Pay selected'} ({selectedRows.length})
                    </Button>
                  )
                : undefined
              : undefined
          }
        />
      </div>

      <div className="md:hidden">
        {(deskMode === 'collect' || deskMode === 'pay') && (
          <SettlementKpiBarCompact
            direction={direction}
            settledOwes={settledOwesTotal}
            cashHeld={cashHeldKpiTotal}
            fleetOwes={fleetOwesTotal}
            awaiting={awaitingTotal}
            cleared={clearedThisWeek}
            loading={loading}
            settledOwesError={collectQueueQuery.isError}
            cashHeldError={collectQueueQuery.isError}
            fleetOwesError={payQueueQuery.isError}
            awaitingError={txKpiError}
            clearedError={txKpiError}
          />
        )}
      </div>

      <div className="hidden md:block">
        <SettlementKpiBar
          settledOwes={settledOwesTotal}
          cashHeld={cashHeldKpiTotal}
          fleetOwes={fleetOwesTotal}
          awaiting={awaitingTotal}
          cleared={clearedThisWeek}
          loading={loading}
          settledOwesError={collectQueueQuery.isError}
          cashHeldError={collectQueueQuery.isError}
          fleetOwesError={payQueueQuery.isError}
          awaitingError={txKpiError}
          clearedError={txKpiError}
          settledOwesSub={`${settledOwesWeekCount} weeks ù ${rangeScopeLabel}`}
          cashHeldSub={`${cashHeldWeekCount} weeks ù ${rangeScopeLabel}`}
          fleetOwesSub={`${fleetOwesWeekCount} weeks ù ${rangeScopeLabel}`}
          awaitingSub={`${awaitingRows.length} pending (${direction})`}
          clearedSub={
            direction === 'pay'
              ? 'Payouts since Mon ù ignores week filter'
              : 'Collections since Mon ù ignores week filter'
          }
          directionLabels={{
            awaiting: 'Awaiting bank clear',
            cleared: 'Cleared since Monday',
          }}
        />
      </div>

      {kpiTotalsPossiblyIncomplete ? (
        <div
          role="status"
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          Totals may be incomplete ù narrow the week range for exact numbers.
        </div>
      ) : null}

      {collectKpiError || payKpiError || txKpiError || reconciledQueueQuery.isError ? (
        <div
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          {txKpiError && !collectKpiError && !payKpiError
            ? 'Payment history (Awaiting / Cash logged / Paid out) failed to load. Collect and Pay queues below may still be valid.'
            : 'Could not load some settlement queues. Totals marked ùFailed to loadù are not zero ù refresh or try again.'}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-3 h-8"
            onClick={() => void refreshAll()}
          >
            Retry
          </Button>
        </div>
      ) : null}

      <div className="hidden md:block">
        <SettlementDirectionBar
          deskMode={deskMode}
          onDeskModeChange={setDeskMode}
          onLogCash={() => setLogCashPickerOpen(true)}
        />
      </div>
      {deskMode === 'reconciled' ? (
        <>
          <div className="hidden md:block space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">Reconciled weeks</h3>
              <p className="text-xs text-slate-500">
                Closed Settlement Weeks ù click a row for Fleet vs Driver breakdown.
              </p>
            </div>
            <ReconciledTable
              rows={reconciledRows}
              loading={reconciledQueueQuery.isLoading}
              onOpenDriver={onOpenDriver}
              onOpenPeriod={(r) => void openReconciledPeriod(r as ReconciledListRow)}
              onOpenCloseWeek={(weekKey) => {
                handleHubNavigate('close-week', { weekKey });
              }}
            />
          </div>
          <div className="md:hidden space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">Reconciled weeks</h3>
              <p className="text-xs text-slate-500">Tap a card for Fleet vs Driver breakdown.</p>
            </div>
            <ReconciledList
              rows={reconciledRows}
              loading={reconciledQueueQuery.isLoading}
              onOpenDriver={onOpenDriver}
              onOpenPeriod={(r) => void openReconciledPeriod(r as ReconciledListRow)}
              onOpenCloseWeek={(weekKey) => {
                handleHubNavigate('close-week', { weekKey });
              }}
            />
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {pendingApprovalRows.length > 0 ? (
            <ApprovalQueue
              movements={pendingApprovalRows}
              loading={pendingApprovalsQuery.isLoading}
              onOpenDriver={onOpenDriver}
              onApprove={async (movementId, note) => {
                try {
                  await settlementCommandsApi.approve(movementId, {
                    decision: 'approved',
                    note,
                    idempotencyKey: newIdempotencyKey(),
                  });
                  toast.success('Approved');
                  refreshAll();
                } catch (e: any) {
                  toast.error(e?.message || 'Approve failed');
                  throw e;
                }
              }}
              onReject={async (movementId, note) => {
                try {
                  await settlementCommandsApi.approve(movementId, {
                    decision: 'rejected',
                    note,
                    idempotencyKey: newIdempotencyKey(),
                  });
                  toast.success('Rejected');
                  refreshAll();
                } catch (e: any) {
                  toast.error(e?.message || 'Reject failed');
                  throw e;
                }
              }}
            />
          ) : null}

          <Tabs value={deskTab} onValueChange={(v) => setDeskTab(v as DeskTab)}>
          <SettlementStatusTabs className="hidden md:inline-flex" direction={direction} />
          <div className="md:hidden">
            <SettlementStatusTabs variant="pills" direction={direction} />
          </div>

          <TabsContent value="outstanding" className="mt-4">
            <div className="hidden md:block">
            <SettlementQueueTable
              rows={outstandingQueueRows}
              mode={direction}
              loading={loading}
              selected={selected}
              onToggle={toggleSelect}
              onToggleAll={toggleSelectAll}
              groupByDriver
              showingCount={outstandingQueueRows.length}
              totalCount={
                activeQueueQuery.data?.page?.total ??
                activeQueueQuery.data?.totals?.rowCount ??
                outstandingQueueRows.length
              }
              showingAmount={outstandingShowingAmount}
              totalAmount={outstandingTotalAmount}
              onOpenDriver={onOpenDriver}
              onWeekClosed={(r) => showPeriodFrozen(r.periodAnchor, r.driverName)}
              onPay={(r) => {
                if (r.periodFrozen) {
                  showPeriodFrozen(r.periodAnchor, r.driverName);
                  return;
                }
                if (
                  !isSettlementPeriodEnded({
                    periodAnchor: r.periodAnchor,
                    periodEnd: r.periodEnd,
                  })
                ) {
                  toast.error(
                    settlementPeriodOpenMessage({
                      periodAnchor: r.periodAnchor,
                      periodEnd: r.periodEnd,
                    }),
                  );
                  return;
                }
                setPayoutModal({
                  isOpen: true,
                  driverId: r.driverId,
                  driverName: r.driverName || r.driverId,
                  workPeriodStart: r.periodAnchor,
                  workPeriodEnd: r.periodEnd,
                  maxAmount: queueOwedMajor(r, 'pay'),
                });
              }}
              onCollect={(r) => {
                if (r.periodFrozen) {
                  showPeriodFrozen(r.periodAnchor, r.driverName);
                  return;
                }
                if (
                  !isSettlementPeriodEnded({
                    periodAnchor: r.periodAnchor,
                    periodEnd: r.periodEnd,
                  })
                ) {
                  toast.error(
                    settlementPeriodOpenMessage({
                      periodAnchor: r.periodAnchor,
                      periodEnd: r.periodEnd,
                    }),
                  );
                  return;
                }
                setCollectModal({
                  isOpen: true,
                  driverId: r.driverId,
                  driverName: r.driverName || r.driverId,
                  workPeriodStart: r.periodAnchor,
                  workPeriodEnd: r.periodEnd,
                  maxAmount: queueOwedMajor(r, 'collect'),
                });
              }}
              onWriteOff={(r) => {
                if (r.periodFrozen) {
                  showPeriodFrozen(r.periodAnchor, r.driverName);
                  return;
                }
                if (
                  !isSettlementPeriodEnded({
                    periodAnchor: r.periodAnchor,
                    periodEnd: r.periodEnd,
                  })
                ) {
                  toast.error(
                    settlementPeriodOpenMessage({
                      periodAnchor: r.periodAnchor,
                      periodEnd: r.periodEnd,
                    }),
                  );
                  return;
                }
                setWriteOffModal({
                  isOpen: true,
                  driverId: r.driverId,
                  driverName: r.driverName || r.driverId,
                  workPeriodStart: r.periodAnchor,
                  workPeriodEnd: r.periodEnd,
                  maxAmount: queueOwedMajor(r, 'collect'),
                });
              }}
            />
            </div>
            <div className="md:hidden">
              <SettlementQueueList
                rows={outstandingQueueRows}
                mode={direction}
                loading={loading}
                selected={selected}
                selectMode={mobileSelectMode}
                onSelectModeChange={setMobileSelectMode}
                onToggle={toggleSelect}
                onToggleDriverWeeks={toggleDriverWeeks}
                showingCount={outstandingQueueRows.length}
                totalCount={
                  activeQueueQuery.data?.page?.total ??
                  activeQueueQuery.data?.totals?.rowCount ??
                  outstandingQueueRows.length
                }
                showingAmount={outstandingShowingAmount}
                totalAmount={outstandingTotalAmount}
                onOpenDriver={onOpenDriver}
                onWeekClosed={(r) => showPeriodFrozen(r.periodAnchor, r.driverName)}
                onPay={(r) => {
                  if (r.periodFrozen) {
                    showPeriodFrozen(r.periodAnchor, r.driverName);
                    return;
                  }
                  if (
                    !isSettlementPeriodEnded({
                      periodAnchor: r.periodAnchor,
                      periodEnd: r.periodEnd,
                    })
                  ) {
                    toast.error(
                      settlementPeriodOpenMessage({
                        periodAnchor: r.periodAnchor,
                        periodEnd: r.periodEnd,
                      }),
                    );
                    return;
                  }
                  setPayoutModal({
                    isOpen: true,
                    driverId: r.driverId,
                    driverName: r.driverName || r.driverId,
                    workPeriodStart: r.periodAnchor,
                    workPeriodEnd: r.periodEnd,
                    maxAmount: queueOwedMajor(r, 'pay'),
                  });
                }}
                onCollect={(r) => {
                  if (r.periodFrozen) {
                    showPeriodFrozen(r.periodAnchor, r.driverName);
                    return;
                  }
                  if (
                    !isSettlementPeriodEnded({
                      periodAnchor: r.periodAnchor,
                      periodEnd: r.periodEnd,
                    })
                  ) {
                    toast.error(
                      settlementPeriodOpenMessage({
                        periodAnchor: r.periodAnchor,
                        periodEnd: r.periodEnd,
                      }),
                    );
                    return;
                  }
                  setCollectModal({
                    isOpen: true,
                    driverId: r.driverId,
                    driverName: r.driverName || r.driverId,
                    workPeriodStart: r.periodAnchor,
                    workPeriodEnd: r.periodEnd,
                    maxAmount: queueOwedMajor(r, 'collect'),
                  });
                }}
                onWriteOff={(r) => {
                  if (r.periodFrozen) {
                    showPeriodFrozen(r.periodAnchor, r.driverName);
                    return;
                  }
                  if (
                    !isSettlementPeriodEnded({
                      periodAnchor: r.periodAnchor,
                      periodEnd: r.periodEnd,
                    })
                  ) {
                    toast.error(
                      settlementPeriodOpenMessage({
                        periodAnchor: r.periodAnchor,
                        periodEnd: r.periodEnd,
                      }),
                    );
                    return;
                  }
                  setWriteOffModal({
                    isOpen: true,
                    driverId: r.driverId,
                    driverName: r.driverName || r.driverId,
                    workPeriodStart: r.periodAnchor,
                    workPeriodEnd: r.periodEnd,
                    maxAmount: queueOwedMajor(r, 'collect'),
                  });
                }}
              />
            </div>
          </TabsContent>

          <TabsContent value="awaiting" className="mt-4">
            <div className="hidden md:block">
              <MovementHistoryTable
                rows={awaitingRows}
                mode={direction}
                loading={movementListsLoading}
                onOpenDriver={onOpenDriver}
                onVerify={verifyPending}
                onRequestUndo={(row) => {
                  setTxToReverse({
                    id: row.id,
                    kind: row.kind,
                    amount: row.amount,
                    driverName: row.driverName,
                    sourceTransactionId: row.sourceTransactionId,
                  });
                  setReverseReason('');
                }}
                onUndo={() => {}}
              />
            </div>
            <div className="md:hidden">
              <MovementHistoryList
                rows={awaitingRows}
                mode={direction}
                loading={movementListsLoading}
                onOpenDriver={onOpenDriver}
                onVerify={verifyPending}
                onRequestUndo={(row) => {
                  setTxToReverse({
                    id: row.id,
                    kind: row.kind,
                    amount: row.amount,
                    driverName: row.driverName,
                    sourceTransactionId: row.sourceTransactionId,
                  });
                  setReverseReason('');
                }}
                emptyTitle="Nothing awaiting bank clear"
                emptyHint="After you Collect or Pay, pending bank clears show here."
              />
            </div>
          </TabsContent>

          <TabsContent value="done" className="mt-4">
            {direction === 'collect' ? (
              <p className="mb-3 text-xs text-slate-500">
                Cash receipts by Settlement Week. Each week shows passenger cash vs returned vs still
                held; expand for individual Log cash entries.
              </p>
            ) : null}
            <div className="hidden md:block">
              <MovementHistoryTable
                rows={doneMovementRows}
                mode={direction}
                loading={movementListsLoading}
                weekCashByAnchor={direction === 'collect' ? weekCashByAnchor : undefined}
                onOpenDriver={onOpenDriver}
                onRequestUndo={(row) => {
                  setTxToReverse({
                    id: row.id,
                    kind: row.kind,
                    amount: row.amount,
                    driverName: row.driverName,
                    sourceTransactionId: row.sourceTransactionId,
                  });
                  setReverseReason('');
                }}
                onUndo={() => {}}
              />
            </div>
            <div className="md:hidden">
              <MovementHistoryList
                rows={doneMovementRows}
                mode={direction}
                loading={movementListsLoading}
                weekCashByAnchor={direction === 'collect' ? weekCashByAnchor : undefined}
                onOpenDriver={onOpenDriver}
                onRequestUndo={(row) => {
                  setTxToReverse({
                    id: row.id,
                    kind: row.kind,
                    amount: row.amount,
                    driverName: row.driverName,
                    sourceTransactionId: row.sourceTransactionId,
                  });
                  setReverseReason('');
                }}
                emptyTitle={
                  direction === 'pay' ? 'No cleared payouts yet' : 'No cash logged yet'
                }
                emptyHint={
                  direction === 'pay'
                    ? 'Cleared payouts land here.'
                    : 'Log cash receipts show here by Settlement Week.'
                }
              />
            </div>
          </TabsContent>
        </Tabs>
        </div>
      )}

      {mobileSelectMode && selectedRows.length > 0 && (deskMode === 'collect' || deskMode === 'pay') && deskTab === 'outstanding' ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg backdrop-blur md:hidden">
          <Button
            type="button"
            className={cn(
              'h-11 w-full',
              direction === 'collect' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-emerald-700 hover:bg-emerald-800',
            )}
            onClick={() => {
              setBatchSelectedKeys([...selected]);
              setBatchOpen(true);
            }}
          >
            {direction === 'collect' ? 'Collect' : 'Pay'} selected ({selectedRows.length}) ù {MONEY(selectedTotal)}
          </Button>
        </div>
      ) : null}

        </TabsContent>
      </Tabs>

      <Dialog
        open={logCashPickerOpen}
        onOpenChange={(open) => {
          setLogCashPickerOpen(open);
          if (!open) setLogCashDriverId('');
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log cash received</DialogTitle>
            <DialogDescription>
              Same Log Cash flow as Cash Wallet ù pick a driver, then tag the Settlement Week.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Driver</Label>
              <Select value={logCashDriverId || undefined} onValueChange={setLogCashDriverId}>
                <SelectTrigger className="h-10">
                  <SelectValue
                    placeholder={driversQuery.isLoading ? 'Loading driversù' : 'Select driver'}
                  />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {driverOptions
                    .slice()
                    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
                    .map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLogCashPickerOpen(false);
                setLogCashDriverId('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={!logCashDriverId || !selectedLogCashDriver}
              onClick={() => {
                if (!selectedLogCashDriver) return;
                setLogCashPickerOpen(false);
                openLogCashForDriver(selectedLogCashDriver.id, selectedLogCashDriver.name);
                setLogCashDriverId('');
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Log Cash Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RecordPayoutModal
        isOpen={payoutModal.isOpen}
        onClose={() => setPayoutModal((s) => ({ ...s, isOpen: false }))}
        onSave={saveSinglePayout}
        driverName={payoutModal.driverName}
        maxAmount={payoutModal.maxAmount}
        workPeriodStart={payoutModal.workPeriodStart}
        workPeriodEnd={payoutModal.workPeriodEnd}
      />

      <LogCashPaymentModal
        isOpen={collectModal.isOpen}
        onClose={() => setCollectModal((s) => ({ ...s, isOpen: false }))}
        onSave={saveCollectPayment}
        driverName={collectModal.driverName}
        cashOwed={collectModal.maxAmount}
        initialWorkPeriodStart={
          collectModal.workPeriodStart
            ? `${collectModal.workPeriodStart}T12:00:00.000Z`
            : undefined
        }
        initialWorkPeriodEnd={
          collectModal.workPeriodEnd ? `${collectModal.workPeriodEnd}T12:00:00.000Z` : undefined
        }
        initialAmount={collectModal.maxAmount}
        periods={collectPeriodForModal}
      />

      <CashWriteOffModal
        isOpen={writeOffModal.isOpen}
        onClose={() => setWriteOffModal((s) => ({ ...s, isOpen: false }))}
        onSave={saveWriteOff}
        driverName={writeOffModal.driverName}
        maxAmount={writeOffModal.maxAmount}
        workPeriodStart={writeOffModal.workPeriodStart}
        workPeriodEnd={writeOffModal.workPeriodEnd}
      />

      <PeriodFrozenDialog
        state={periodFrozenDialog}
        onOpenChange={(open) => {
          if (!open) setPeriodFrozenDialog(null);
        }}
        onOpenCloseWeek={(weekKey) => {
          setPeriodFrozenDialog(null);
          handleHubNavigate('close-week', { weekKey });
        }}
      />

      <MoneyLockedDialog
        state={moneyLockedDialog}
        onOpenChange={(open) => {
          if (!open) setMoneyLockedDialog(null);
        }}
        onOpenCloseWeek={(weekKey) => {
          setMoneyLockedDialog(null);
          handleHubNavigate('close-week', { weekKey });
        }}
      />

      <ReconciledPeriodOverlay
        open={reconciledOverlay.open}
        onOpenChange={(open) => {
          setReconciledOverlay((s) => ({ ...s, open }));
          if (!open) setReconciledDetail(null);
        }}
        driverName={reconciledOverlay.driverName}
        detail={reconciledDetail}
        loading={reconciledDetailLoading}
        partialData={reconciledDetailPartial}
        transactions={overlayTxsQuery.data || []}
        onViewWeek={(weekKey) => onNavigate?.('week-reconciliation', { weekKey, step: 'fuel' })}
      />

      <AlertDialog
        open={!!txToReverse}
        onOpenChange={(open) => {
          if (!open && !reverseBusy) {
            setTxToReverse(null);
            setReverseReason('');
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {txToReverse &&
              (String(txToReverse.kind || '').toLowerCase() === 'pay' || direction === 'pay')
                ? 'Undo payout?'
                : 'Undo cash payment?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {txToReverse &&
              (String(txToReverse.kind || '').toLowerCase() === 'pay' || direction === 'pay')
                ? 'This restores the fleet-owes balance for that Settlement Week ù same as Cash Wallet undo.'
                : 'This restores cash still owed for that Settlement Week ù same as Cash Wallet undo.'}
              {txToReverse ? (
                <span className="block mt-2 font-medium text-slate-700 tabular-nums">
                  {MONEY(txToReverse.amount)}
                  {txToReverse.driverName ? ` ù ${txToReverse.driverName}` : ''}
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5 px-1">
            <Label htmlFor="reverse-reason">Reason (required)</Label>
            <Textarea
              id="reverse-reason"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Why is this being reversed?"
              rows={3}
              disabled={reverseBusy}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reverseBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={reverseBusy || !reverseReason.trim()}
              onClick={(e) => {
                e.preventDefault();
                void confirmReverseTx();
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {reverseBusy ? 'Reversingù' : 'Undo'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={batchOpen}
        onOpenChange={(o) => {
          if (!o && !batchBusy) {
            setBatchOpen(false);
            setBatchSelectedKeys([]);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {direction === 'collect' ? 'Collect from selected' : 'Pay selected drivers'}
            </DialogTitle>
            <DialogDescription>
              {selectedRows.length} week{selectedRows.length !== 1 ? 's' : ''}, {MONEY(selectedTotal)}{' '}
              total. Uses full outstanding per row.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Payment method</Label>
              <Select value={batchMethod} onValueChange={setBatchMethod}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                  <SelectItem value="Mobile Money">Mobile Money</SelectItem>
                  <SelectItem value="Check">Check</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {(batchMethod === 'Bank Transfer' ||
              batchMethod === 'Mobile Money' ||
              batchMethod === 'Check') && (
              <div className="space-y-1.5">
                <Label>Reference</Label>
                <Input value={batchRef} onChange={(e) => setBatchRef(e.target.value)} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Effective date</Label>
              <Input type="date" value={batchDate} onChange={(e) => setBatchDate(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchOpen(false)} disabled={batchBusy}>
              Cancel
            </Button>
            <Button
              className={
                direction === 'collect'
                  ? 'bg-rose-700 hover:bg-rose-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }
              onClick={runBatch}
              disabled={batchBusy}
            >
              {batchBusy ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Savingù
                </>
              ) : direction === 'collect' ? (
                `Log ${selectedRows.length} collection${selectedRows.length !== 1 ? 's' : ''}`
              ) : (
                `Record ${selectedRows.length} payout${selectedRows.length !== 1 ? 's' : ''}`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** @deprecated Prefer importing DriverSettlementsPage; alias kept for deep links. */
export const DriverPayoutsPage = DriverSettlementsPage;


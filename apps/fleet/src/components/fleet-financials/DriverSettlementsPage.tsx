/**
 * Business Finance ? Driver Settlements
 * Fleet-wide Collect (Log Cash) + Pay (Record Payout) queue — same txs as Cash Wallet.
 * Hub tabs: Cash desk · Restatements · Disputes (Close Week only while recon_v2 is off; otherwise "Close a week" opens Week Reconciliation).
 * Stitch look: settlements/settlementsLook.tsx (18 Dec).
 */
import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, parseISO, startOfWeek, endOfWeek, subWeeks } from 'date-fns';
import {
  ArrowDownLeft,
  Banknote,
  CalendarCheck,
  Check,
  CheckCircle2,
  ListChecks,
  ChevronLeft,
  FileClock,
  MoreHorizontal,
  PiggyBank,
  Send,
  Scale,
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
  SettlementPhoneTabs,
  SettlementDirectionBar,
  SettlementFilters,
  SettlementKpiBar,
  SettlementKpiBarCompact,
  SettlementMobileFiltersDrawer,
  SettlementQueueList,
  SettlementQueueTable,
  type SettlementMovementRow,
} from './settlements';
import {
  BusinessFinanceStrip,
  BusyLabel,
  ConfirmPopup,
  CountPill,
  DriverAvatar,
  FailStrip,
  Hint,
  HubTabs,
  MCard,
  Money,
  Notice,
  Panel,
  SelectBar,
  SettlePopup,
  StatusPills,
  btn,
  headingFont,
  helpCls,
  inputCls,
  jd,
  labelCls,
  periodLabel,
  readParam,
  writeParams,
  type HubTabItem,
} from './settlements/settlementsLook';
import { PhoneActionSheet, type PhoneSheetAction } from '../drivers/look/PhoneActionSheet';
import { NoticeCard, NoticeList, useDriverNotices } from './settlements/DriverNotices';
import { NoticeStop, saveDriverPayment, withNoticeCheck } from '../../services/driverNotices';
import { KeptMoneyCard, KeptMoneyList, KeptMoneyPopup, useKeptMoney, type KeptAction } from './settlements/KeptMoney';
import { usePermissions } from '../../hooks/usePermissions';
import { settlementCommandsApi, SettlementCommandApiError, type DriverTransferInfo, isSettlementCommandUnavailable, isPeriodFrozenError, isMoneyLockedError } from '../../services/settlementCommandsApi';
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
import { DriverPayTo, useDriverPayTo } from '../drivers/DriverPayTo';
import { LogCashPaymentModal } from '../drivers/LogCashPaymentModal';
import {
  CashWriteOffModal,
  type CashWriteOffSavePayload,
} from '../drivers/CashWriteOffModal';
import {
  ReconciledPeriodOverlay,
  type ReconciledPeriodDetail,
} from './ReconciledPeriodOverlay';
import { DriverDisputesTab } from './recon/tolls-v2/disputes/DriverDisputesTab';
import { useTollV2Disputes } from './recon/tolls-v2/disputes/useTollV2Disputes';
import { useTollV2Switches } from './recon/tolls-v2/useTollV2Switches';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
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
import { formatWeekRange } from './recon/weekListFormat';
import { computeSettlementLaneMetrics } from '../../utils/settlementLaneMetrics';
import { BarIcon, OnPhone, PhoneActions, PhoneAlert, PhoneFixed, PhoneSearch, PhoneTitle, usePhoneFrame } from '../phone/PhoneFrame';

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

const HUB_TABS: readonly SettlementsHubTab[] = ['cash', 'close-week', 'restatements', 'disputes'];
const DESK_MODES: readonly DeskMode[] = ['collect', 'pay', 'reconciled'];
const DESK_TABS: readonly DeskTab[] = ['outstanding', 'awaiting', 'done'];

function pickParam<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const v = readParam(key);
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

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
  /** Fleet overpay flag — badge only. */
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

/** J$ with two decimals, never a bare "$". */
const MONEY = (n: number | null | undefined) => jd(n);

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

/** R-3: fail closed when commands are down — never fall back to saveTransaction. */
function failIfCommandsUnavailable(err: unknown, actionLabel: string): never {
  if (!isSettlementCommandUnavailable(err)) {
    toast.error(err instanceof Error ? err.message : `${actionLabel} failed`);
    throw err;
  }
  toast.error('Settlement commands unavailable — redeploy fleet-server');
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
  // Pay: settlementAmount is already residual — ignore amountOwed so a bad queue cannot understate.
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
    // Mon—Sun week label — never collapse end to the Monday anchor.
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
    // Movements store Monday only — derive Sunday so Done shows Aug 24–30, not 24–24.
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
  /** Close Week Review Settlement — cash desk week bounds. */
  initialCashWeekFrom?: string | null;
  initialCashWeekTo?: string | null;
  initialCashDriverId?: string | null;
  onSettlementsHintsConsumed?: () => void;
}) {
  const qc = useQueryClient();
  const settlementCmds = useSettlementCommands();
  const { scope, serviceLineParam } = useServiceLineScopeParam();
  /** recon_v2 on: Close Week happens in Week Reconciliation (audit §9). Off: the old Close Week tab. */
  const wizardEnabled = useReconV2() === true;
  const thisMonday = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const [hubTab, setHubTab] = useState<SettlementsHubTab>(() => initialHubTab || pickParam('tab', HUB_TABS, 'cash'));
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
  const [deskMode, setDeskMode] = useState<DeskMode>(() => pickParam('desk', DESK_MODES, 'collect'));
  const direction: MoneyDirection = deskMode === 'pay' ? 'pay' : 'collect';
  const [deskTab, setDeskTab] = useState<DeskTab>(() => pickParam('status', DESK_TABS, 'outstanding'));
  // Keep the open tab, lane and list in the web address so reload and Back stay here.
  useEffect(() => {
    writeParams({
      tab: hubTab === 'cash' ? null : hubTab,
      desk: hubTab === 'cash' && deskMode !== 'collect' ? deskMode : null,
      status: hubTab === 'cash' && deskMode !== 'reconciled' && deskTab !== 'outstanding' ? deskTab : null,
    });
  }, [hubTab, deskMode, deskTab]);
  useEffect(() => {
    // Leaving Outstanding or switching lanes ends Select mode.
    if (deskTab !== 'outstanding' || deskMode === 'reconciled') setMobileSelectMode(false);
  }, [deskTab, deskMode]);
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
  // A saved link can point at a tab this company doesn't have (Disputes off, or Close Week while closing lives
  // in Week Reconciliation): open the Cash desk instead of an empty page.
  useEffect(() => {
    if (hubTab === 'disputes' && tollSwitchesQuery.isSuccess && !disputesOn) setHubTab('cash');
  }, [hubTab, tollSwitchesQuery.isSuccess, disputesOn]);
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
  /** The payment is one week of a bank transfer: the whole transfer is taken back together. */
  const [wholeTransfer, setWholeTransfer] = useState<DriverTransferInfo | null>(null);
  const { can } = usePermissions();
  const keptQuery = useKeptMoney();
  const [keptAction, setKeptAction] = useState<KeptAction | null>(null);
  const [keptOpen, setKeptOpen] = useState(false);
  const keptItems = keptQuery.data || [];
  /** Drivers who say they sent money, waiting for an answer. */
  const notices = useDriverNotices();
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [logCashDriverId, setLogCashDriverId] = useState('');
  const [logCashPickerOpen, setLogCashPickerOpen] = useState(false);
  const [logCashSearch, setLogCashSearch] = useState('');
  const [phoneMenuOpen, setPhoneMenuOpen] = useState(false);
  const onPhone = usePhoneFrame() !== null;
  /** Phone: payments waiting for approval are a tab of their own. */
  const [phoneApprovals, setPhoneApprovals] = useState(false);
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

  // R-9: single read model — collect + pay always (KPI + lists); reconciled on demand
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
      // Desk Done/Awaiting only — not the reconciled overlay (P-4).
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

  // P-4: overlay txs scoped to driver + week — never the 5k desk dump.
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

  // R-4: queue rows for modals / selection — KPI totals come from API totals + laneMetrics.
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

  // Per-basis errors — don't blank Collect KPIs when only the tx history query fails.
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
    // P-6: Refresh is invalidate-only — repair is a separate explicit action.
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
      // Cutover: only when command endpoint is absent — never on business 4xx.
      if (isPeriodFrozenError(err)) {
        setPayoutModal((m) => ({ ...m, isOpen: false }));
        showPeriodFrozen(weekAnchor, payoutModal.driverName);
        // Handled — do not rethrow (RecordPayoutModal would toast the raw PERIOD_FROZEN text).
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
      await saveDriverPayment(newTx);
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
        if (err instanceof NoticeStop) {
          if (err.closeForm) refreshAll();
          throw err;
        }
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
      if (wholeTransfer) {
        await settlementCommandsApi.reverseTransfer(wholeTransfer.id, reason);
        toast.success('Whole transfer reversed');
        setTxToReverse(null);
        setWholeTransfer(null);
        setReverseReason('');
        await refreshAll();
        return;
      }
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
      const transfer = e instanceof SettlementCommandApiError && e.code === 'IN_TRANSFER' ? (e.payload.transfer as DriverTransferInfo | undefined) : undefined;
      // Shown in the pop-up with every week it covers; the person confirms again.
      if (transfer?.id && Array.isArray(transfer.weeks)) setWholeTransfer(transfer);
      else toast.error(e?.message || 'Failed to reverse');
    } finally {
      setReverseBusy(false);
    }
  };

  // Paying several by bank: every driver's own account, with the same tick after a change.
  const batchDrivers = [...new Map(selectedRows.map((r) => [r.driverId, r.driverName || 'Driver'])).entries()];
  const batchPayTo = useDriverPayTo(batchDrivers.map(([id]) => id), batchOpen && direction === 'pay' && batchMethod === 'Bank Transfer');

  const runBatch = async () => {
    if (selected.size === 0 && batchSelectedKeys.length === 0) return;
    // S2-9: abort if any keys from dialog-open selection vanished vs live outstanding
    const keysAtOpen = batchSelectedKeys.length > 0 ? batchSelectedKeys : [...selected];
    const liveKeys = new Set(outstandingQueueRows.map((r) => rowKey(r)));
    const vanished = keysAtOpen.filter((k) => !liveKeys.has(k));
    if (vanished.length > 0) {
      toast.error(`${vanished.length} rows no longer outstanding — reselect`);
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
    if (batchPayTo.unchecked.length) {
      toast.error('Check each new account with the driver, then tick the box');
      return;
    }
    setBatchBusy(true);
    try {
      await batchPayTo.confirm();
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
      const run = {
        rows,
        method: batchMethod,
        effectiveDate: batchDate,
        kind: direction === 'pay' ? ('pay' as const) : ('collect' as const),
        reference: batchRef.trim() || undefined,
        idempotencyKey: newIdempotencyKey(),
        expectedOutstanding,
      };
      const res = await withNoticeCheck((otherMoney) => settlementCommandsApi.createRun({ ...run, otherMoney }));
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
      if (e instanceof NoticeStop) {
        if (!e.closeForm) return;
        // Only that driver's money is logged. What the others owe is picked again from fresh numbers.
        if (selectedRows.length > 1) toast.info('Only that payment was logged. Pick the others again.');
        setBatchOpen(false);
        setSelected(new Set());
        setBatchSelectedKeys([]);
        refreshAll();
      } else if (isPeriodFrozenError(e)) {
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
  const pickerDrivers = useMemo(() => {
    const q = logCashSearch.trim().toLowerCase();
    return driverOptions
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .filter((d) => !q || d.name.toLowerCase().includes(q));
  }, [driverOptions, logCashSearch]);

  const closeLogCashPicker = () => {
    setLogCashPickerOpen(false);
    setLogCashDriverId('');
    setLogCashSearch('');
  };

  const openCloseWeekInRecon = () =>
    handleHubNavigate('close-week', { weekKey: closeWeekKey });

  const guardRow = (r: SettlementQueueRow, open: (r: SettlementQueueRow) => void) => {
    if (r.periodFrozen) {
      showPeriodFrozen(r.periodAnchor, r.driverName);
      return;
    }
    if (!isSettlementPeriodEnded({ periodAnchor: r.periodAnchor, periodEnd: r.periodEnd })) {
      toast.error(settlementPeriodOpenMessage({ periodAnchor: r.periodAnchor, periodEnd: r.periodEnd }));
      return;
    }
    open(r);
  };
  const onPayRow = (r: SettlementQueueRow) =>
    guardRow(r, (x) =>
      setPayoutModal({
        isOpen: true,
        driverId: x.driverId,
        driverName: x.driverName || x.driverId,
        workPeriodStart: x.periodAnchor,
        workPeriodEnd: x.periodEnd,
        maxAmount: queueOwedMajor(x, 'pay'),
      }),
    );
  const onCollectRow = (r: SettlementQueueRow) =>
    guardRow(r, (x) =>
      setCollectModal({
        isOpen: true,
        driverId: x.driverId,
        driverName: x.driverName || x.driverId,
        workPeriodStart: x.periodAnchor,
        workPeriodEnd: x.periodEnd,
        maxAmount: queueOwedMajor(x, 'collect'),
      }),
    );
  const onWriteOffRow = (r: SettlementQueueRow) =>
    guardRow(r, (x) =>
      setWriteOffModal({
        isOpen: true,
        driverId: x.driverId,
        driverName: x.driverName || x.driverId,
        workPeriodStart: x.periodAnchor,
        workPeriodEnd: x.periodEnd,
        maxAmount: queueOwedMajor(x, 'collect'),
      }),
    );
  const requestUndo = (row: SettlementMovementRow) => {
    setTxToReverse({
      id: row.id,
      kind: row.kind,
      amount: row.amount,
      driverName: row.driverName,
      sourceTransactionId: row.sourceTransactionId,
    });
    setWholeTransfer(null);
    setReverseReason('');
  };
  const openBatch = () => {
    setBatchSelectedKeys([...selected]);
    setBatchOpen(true);
  };

  const queueTotalCount =
    activeQueueQuery.data?.page?.total ?? activeQueueQuery.data?.totals?.rowCount ?? outstandingQueueRows.length;
  const actionableCount = outstandingQueueRows.filter((r) =>
    isSettlementPeriodEnded({ periodAnchor: r.periodAnchor, periodEnd: r.periodEnd }),
  ).length;
  const lanesActive = deskMode === 'collect' || deskMode === 'pay';
  const undoIsPayout =
    !!txToReverse && (String(txToReverse.kind || '').toLowerCase() === 'pay' || direction === 'pay');
  const hubTitle = hubTab === 'close-week' ? 'Close Week' : hubTab === 'disputes' ? 'Disputes' : 'Restatements';

  const hubItems: HubTabItem<SettlementsHubTab>[] = [
    { id: 'cash', label: 'Cash desk', testId: 'settlements-tab-cash' },
    // recon_v2 on: closing lives in Week Reconciliation ("Close a week" button). Off: the old tab.
    ...(!wizardEnabled ? [{ id: 'close-week' as const, label: 'Close Week' }] : []),
    { id: 'restatements', label: 'Restatements', count: restatementDraftCount, testId: 'settlements-tab-restatements' },
    ...(disputesOn
      ? [{ id: 'disputes' as const, label: 'Disputes', count: disputesToSend, countTone: 'rose' as const, testId: 'settlements-tab-disputes' }]
      : []),
  ];

  const showApprovals = onPhone && phoneApprovals && pendingApprovalRows.length > 0;

  const phoneMenuActions: PhoneSheetAction[] = [
    ...(deskMode !== 'reconciled' && deskTab === 'outstanding' && !showApprovals && !mobileSelectMode && outstandingQueueRows.length > 0
      ? [{ key: 'select', label: 'Select', icon: <ListChecks className="h-5 w-5" />, tint: 'bg-[#eef2ff] text-[#4f46e5]', onSelect: () => setMobileSelectMode(true) }]
      : []),
    { key: 'filters', label: allOpen ? 'Filters (all open weeks)' : 'Filters', icon: <SlidersHorizontal className="h-5 w-5" />, tint: 'bg-[#eef2ff] text-[#4f46e5]', onSelect: () => setMobileFiltersOpen(true) },
    ...(deskMode !== 'reconciled'
      ? [{ key: 'reconciled', label: 'Reconciled weeks', icon: <CheckCircle2 className="h-5 w-5" />, tint: 'bg-[#e0e7ff] text-[#4f46e5]', onSelect: () => setDeskMode('reconciled') }]
      : [{ key: 'desk', label: 'Collect and pay', icon: <ArrowDownLeft className="h-5 w-5" />, tint: 'bg-[#e0e7ff] text-[#4f46e5]', onSelect: () => setDeskMode('collect') }]),
    ...(notices.items.length
      ? [{ key: 'notices', label: `Drivers say they sent (${notices.items.length})`, icon: <Send className="h-5 w-5" />, tint: 'bg-[#e0f2fe] text-[#0284c7]', onSelect: () => setNoticesOpen(true) }]
      : []),
    ...(keptItems.length
      ? [{ key: 'kept', label: `Kept for drivers (${keptItems.length})`, icon: <PiggyBank className="h-5 w-5" />, tint: 'bg-[#e0f2fe] text-[#0284c7]', onSelect: () => setKeptOpen(true) }]
      : []),
    { key: 'log', label: 'Log cash', icon: <Banknote className="h-5 w-5" />, tint: 'bg-[#d1fae5] text-[#059669]', onSelect: () => setLogCashPickerOpen(true) },
    {
      key: 'close',
      label: wizardEnabled ? 'Close a week' : 'Close Week',
      icon: <CalendarCheck className="h-5 w-5" />,
      tint: 'bg-[#e0f2fe] text-[#0284c7]',
      groupStart: true,
      onSelect: () => (wizardEnabled ? openCloseWeekInRecon() : setHubTab('close-week')),
    },
    {
      key: 'restatements',
      label: `Restatements${restatementDraftCount > 0 ? ` (${restatementDraftCount})` : ''}`,
      icon: <FileClock className="h-5 w-5" />,
      tint: 'bg-[#fef3c7] text-[#d97706]',
      onSelect: () => setHubTab('restatements'),
    },
    ...(disputesOn
      ? [
          {
            key: 'disputes',
            label: `Disputes${disputesToSend > 0 ? ` (${disputesToSend})` : ''}`,
            icon: <Scale className="h-5 w-5" />,
            tint: 'bg-[#ffe4e6] text-[#e11d48]',
            onSelect: () => setHubTab('disputes'),
          },
        ]
      : []),
  ];

  const keptList = (
    <KeptMoneyList
      items={keptItems}
      canUse={can('settlements.collect')}
      canGiveBack={can('settlements.pay')}
      onPick={(a) => {
        setKeptOpen(false);
        setKeptAction(a);
      }}
    />
  );

  const outstandingView = (
    <>
      {direction === 'collect' && !onPhone ? (
        <div className="mb-4 hidden space-y-4 md:block">
          <NoticeCard items={notices.items} failed={notices.isError} onRetry={() => void notices.refetch()} />
          <KeptMoneyCard count={keptItems.length} failed={keptQuery.isError} onRetry={() => void keptQuery.refetch()}>
            {keptList}
          </KeptMoneyCard>
        </div>
      ) : null}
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
          totalCount={queueTotalCount}
          showingAmount={outstandingShowingAmount}
          totalAmount={outstandingTotalAmount}
          onOpenDriver={onOpenDriver}
          onWeekClosed={(r) => showPeriodFrozen(r.periodAnchor, r.driverName)}
          onPay={onPayRow}
          onCollect={onCollectRow}
          onWriteOff={onWriteOffRow}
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
          totalCount={queueTotalCount}
          showingAmount={outstandingShowingAmount}
          totalAmount={outstandingTotalAmount}
          onOpenDriver={onOpenDriver}
          onWeekClosed={(r) => showPeriodFrozen(r.periodAnchor, r.driverName)}
          onPay={onPayRow}
          onCollect={onCollectRow}
          onWriteOff={onWriteOffRow}
        />
      </div>
    </>
  );

  const awaitingView = (
    <>
      <Hint className="mb-4 max-md:hidden">
        {direction === 'pay'
          ? 'Payouts you recorded, waiting for the bank to confirm they cleared. The bank statement clears these too.'
          : 'Money logged as collected, waiting for the bank to confirm it cleared.'}
      </Hint>
      <div className="hidden md:block">
        <MovementHistoryTable
          rows={awaitingRows}
          mode={direction}
          loading={movementListsLoading}
          onOpenDriver={onOpenDriver}
          onVerify={verifyPending}
          onRequestUndo={requestUndo}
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
          onRequestUndo={requestUndo}
          emptyTitle="Nothing waiting for the bank"
          emptyHint="After you collect or pay, money waiting for the bank shows here."
        />
      </div>
    </>
  );

  const doneView = (
    <>
      <Hint className="mb-4 max-md:hidden">
        {direction === 'pay'
          ? 'Payouts that cleared, by pay week.'
          : 'Cash receipts by pay week. Open a week for each receipt.'}
      </Hint>
      <div className="hidden md:block">
        <MovementHistoryTable
          rows={doneMovementRows}
          mode={direction}
          loading={movementListsLoading}
          weekCashByAnchor={direction === 'collect' ? weekCashByAnchor : undefined}
          onOpenDriver={onOpenDriver}
          onRequestUndo={requestUndo}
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
          onRequestUndo={requestUndo}
          emptyTitle={direction === 'pay' ? 'No payouts yet' : 'No cash logged yet'}
          emptyHint={direction === 'pay' ? 'Payouts that cleared show here.' : 'Cash you log shows here by pay week.'}
        />
      </div>
    </>
  );

  const reconciledView = (
    <div className="space-y-4">
      <Hint className="hidden md:block">Tap a closed week to see Fleet vs Driver. Weeks are closed in Week Reconciliation.</Hint>

      <div className="hidden md:block">
        <ReconciledTable
          rows={reconciledRows}
          loading={reconciledQueueQuery.isLoading}
          onOpenDriver={onOpenDriver}
          onOpenPeriod={(r) => void openReconciledPeriod(r as ReconciledListRow)}
          onOpenCloseWeek={(weekKey) => handleHubNavigate('close-week', { weekKey })}
        />
      </div>
      <div className="md:hidden">
        <ReconciledList
          rows={reconciledRows}
          loading={reconciledQueueQuery.isLoading}
          onOpenDriver={onOpenDriver}
          onOpenPeriod={(r) => void openReconciledPeriod(r as ReconciledListRow)}
          onOpenCloseWeek={(weekKey) => handleHubNavigate('close-week', { weekKey })}
        />
      </div>
    </div>
  );

  return (
    <div className="w-full min-w-0 space-y-6 max-md:space-y-4 max-md:p-0 sm:p-6 md:mx-auto md:max-w-[1400px] md:pb-10" data-testid="driver-settlements-page">
      <BusinessFinanceStrip current="driver-settlements" onNavigate={onNavigate ? (p) => onNavigate(p) : undefined} />

      {/* Desktop header: breadcrumb, title, one quiet line, Close a week at the right. */}
      <div className="hidden space-y-2 md:block">
        <BusinessFinanceDeskChrome deskLabel="Driver Settlements" onBack={onBackToBusinessFinance} />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026] dark:text-slate-50" style={headingFont}>
              Driver Settlements
            </h1>
            <p className="mt-1 text-[15px] leading-[22px] text-[#475569] dark:text-slate-400">
              Collect cash drivers owe, pay drivers what the fleet owes, and keep every week adding up.
            </p>
          </div>
          {wizardEnabled ? (
            <button type="button" className={btn.secondary} onClick={openCloseWeekInRecon} data-testid="close-a-week">
              <CalendarCheck className="h-4 w-4" aria-hidden />
              Close a week
            </button>
          ) : null}
        </div>
      </div>

      <PastWeeksBanner
        hubTab={hubTab}
        driverNameFor={(id) => driverNameById.get(id) || ''}
        onOpenCloseWeek={(weekKey) => onNavigate?.('close-week', {
          weekKey,
          line: scope === 'rush_delivery' ? 'rush_delivery' : 'rideshare',
        })}
      />

      <HubTabs className="hidden md:flex" value={hubTab} onChange={(v) => setHubTab(v)} items={hubItems} />

      {hubTab !== 'cash' ? <PhoneTitle title={hubTitle} onBack={() => setHubTab('cash')} level={1} /> : null}

      {hubTab === 'close-week' ? (
        wizardEnabled ? (
          <MCard className="space-y-3">
            <p className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
              Weeks are closed in Week Reconciliation
            </p>
            <p className="text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">
              Closing happens there so a week can't be signed while files are still missing.
            </p>
            <button type="button" className={btn.primary} onClick={openCloseWeekInRecon}>
              Open Week Reconciliation
            </button>
          </MCard>
        ) : (
          <Suspense fallback={<TabLoadingSkeleton />}>
            <CloseWeekPageLazy embedded initialWeekKey={closeWeekKey} onNavigate={handleHubNavigate} />
          </Suspense>
        )
      ) : null}

      {disputesOn && hubTab === 'disputes' ? (
        <DriverDisputesTab
          onOpenWeek={(weekKey) => onNavigate?.('week-reconciliation', { weekKey, step: 'tolls', line: 'rideshare' })}
        />
      ) : null}

      {hubTab === 'restatements' ? (
        <Suspense fallback={<ListSkeleton rows={5} itemClassName="h-12" className="py-2" />}>
          <RestatementQueuePageLazy
            embedded
            onNavigate={(page, opts) => handleHubNavigate(page, opts?.weekKey ? { weekKey: opts.weekKey } : undefined)}
          />
        </Suspense>
      ) : null}

      {hubTab === 'cash' ? (
        <div className="space-y-6" data-testid="cash-desk">
          {/* Phone: search, filter and ⋯ are icons in the top bar; the big switch stays on top. */}
          {deskMode === 'reconciled' ? (
            <PhoneTitle title="Reconciled weeks" onBack={() => setDeskMode('collect')} level={1} />
          ) : (
            <OnPhone>
              <PhoneFixed className="space-y-2">
                <SettlementCollectPaySegment direction={direction} onChange={(d) => setDeskMode(d)} />
                <SettlementPhoneTabs
                  value={showApprovals ? 'approvals' : deskTab}
                  onChange={(t) => {
                    setPhoneApprovals(t === 'approvals');
                    if (t !== 'approvals') setDeskTab(t);
                    else {
                      // The picked weeks are not on this tab, so nothing stays picked behind it.
                      setMobileSelectMode(false);
                      setSelected(new Set());
                    }
                  }}
                  direction={direction}
                  approvals={pendingApprovalRows.length}
                />
              </PhoneFixed>
            </OnPhone>
          )}
          <OnPhone>
            <PhoneSearch value={search} onChange={setSearch} label="Search driver" />
          </OnPhone>
          <PhoneActions order={6}>
            {/* The name needs the room, so Filters is the first line behind ⋯; its dot shows when a filter is on. */}
            {deskMode === 'reconciled' ? (
            <BarIcon
              label={allOpen ? 'Filters (all open weeks)' : 'Filters'}
              icon={SlidersHorizontal}
              dot={allOpen}
              data-testid="settlements-filters"
              onClick={() => setMobileFiltersOpen(true)}
            />
            ) : (
              <BarIcon label="More actions" icon={MoreHorizontal} dot={allOpen || keptItems.length > 0} data-testid="settlements-more" onClick={() => setPhoneMenuOpen(true)} />
            )}
          </PhoneActions>

          <SettlementMobileFiltersDrawer
            open={mobileFiltersOpen}
            onOpenChange={setMobileFiltersOpen}
            weekFrom={weekFrom}
            weekTo={weekTo}
            allOpen={allOpen}
            onWeekFromChange={setWeekFrom}
            onWeekToChange={setWeekTo}
            onAllOpenChange={setAllOpen}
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
            />
          </div>

          {nullOrgPeriodCount > 0 ? (
            <PhoneAlert
              id="settlements-no-company"
              tone="warning"
              title={`${nullOrgPeriodCount} pay week${nullOrgPeriodCount === 1 ? ' is' : 's are'} missing a company tag and left out of the totals.`}
              body="Refresh after it's repaired."
            >
              <Notice>
                {nullOrgPeriodCount} pay week{nullOrgPeriodCount === 1 ? ' is' : 's are'} missing a company tag and left out of the totals. Refresh after it's repaired.
              </Notice>
            </PhoneAlert>
          ) : null}

          <OnPhone>
            <SettlementKpiBarCompact
              direction={deskMode}
              tab={deskTab}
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
              settledOwesSub={`${settledOwesWeekCount} week${settledOwesWeekCount === 1 ? '' : 's'}`}
              cashHeldSub={`${cashHeldWeekCount} week${cashHeldWeekCount === 1 ? '' : 's'}`}
              fleetOwesSub={`${fleetOwesWeekCount} week${fleetOwesWeekCount === 1 ? '' : 's'}`}
              awaitingSub={String(awaitingRows.length)}
            />
          </OnPhone>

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
              settledOwesSub={`${settledOwesWeekCount} week${settledOwesWeekCount === 1 ? '' : 's'} · ${rangeScopeLabel}`}
              cashHeldSub={`${cashHeldWeekCount} week${cashHeldWeekCount === 1 ? '' : 's'} · ${rangeScopeLabel}`}
              fleetOwesSub={`${fleetOwesWeekCount} week${fleetOwesWeekCount === 1 ? '' : 's'} · ${rangeScopeLabel}`}
              awaitingSub={`${awaitingRows.length} ${direction === 'pay' ? 'payout' : 'collection'}${awaitingRows.length === 1 ? '' : 's'} waiting for the bank`}
              clearedSub={
                direction === 'pay'
                  ? 'Payouts since Monday · ignores the period filter'
                  : 'Collections since Monday · ignores the period filter'
              }
            />
          </div>

          {kpiTotalsPossiblyIncomplete ? (
            <PhoneAlert id="settlements-totals" tone="warning" title="Totals may be incomplete." body="Pick fewer weeks for exact numbers.">
              <Notice>Totals may be incomplete. Pick fewer weeks for exact numbers.</Notice>
            </PhoneAlert>
          ) : null}

          {collectKpiError || payKpiError || txKpiError || reconciledQueueQuery.isError ? (
            <PhoneAlert
              id="settlements-lists"
              tone="danger"
              title="Some lists couldn't load."
              body="Numbers showing — are not zero."
              actionLabel="Try again"
              onAction={() => void refreshAll()}
            >
            <FailStrip onRetry={() => void refreshAll()}>
              {txKpiError && !collectKpiError && !payKpiError
                ? "Payment history (Awaiting clear, Cash logged, Paid out) couldn't load. The Collect and Pay lists may still be right."
                : "Some lists couldn't load. Numbers showing — are not zero."}
            </FailStrip>
            </PhoneAlert>
          ) : null}

          {onPhone ? null : (
            <div className="hidden md:block">
              <SettlementDirectionBar
                deskMode={deskMode}
                onDeskModeChange={setDeskMode}
                onLogCash={() => setLogCashPickerOpen(true)}
              />
            </div>
          )}

          {deskMode === 'reconciled' ? (
            reconciledView
          ) : (
            <div className="space-y-6">
              {pendingApprovalRows.length > 0 && (!onPhone || showApprovals) ? (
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
                      toast.error(e?.message || "Couldn't approve. Try again.");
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
                      toast.error(e?.message || "Couldn't reject. Try again.");
                      throw e;
                    }
                  }}
                />
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 max-md:hidden">
                {onPhone ? null : <StatusPills value={deskTab} onChange={setDeskTab} direction={direction} />}
                {lanesActive && deskTab === 'outstanding' && selectedRows.length > 0 ? (
                  <button type="button" className={cn(btn.primary, 'hidden md:inline-flex')} onClick={openBatch} data-testid="batch-open-desktop">
                    {direction === 'collect' ? 'Collect' : 'Pay'} {selectedRows.length} selected · {MONEY(selectedTotal)}
                  </button>
                ) : null}
              </div>

              <div role="tabpanel" className={showApprovals ? 'hidden' : undefined}>
                {deskTab === 'outstanding' ? outstandingView : deskTab === 'awaiting' ? awaitingView : doneView}
              </div>
            </div>
          )}

          {mobileSelectMode && lanesActive && deskTab === 'outstanding' && !showApprovals ? (
            <SelectBar
              label={
                selectedRows.length > 0
                  ? `${direction === 'collect' ? 'Collect' : 'Pay'} ${selectedRows.length} selected · ${MONEY(selectedTotal)}`
                  : `Pick weeks to ${direction === 'collect' ? 'collect' : 'pay'}`
              }
              disabled={selectedRows.length === 0}
              onAction={openBatch}
              onSelectAll={actionableCount > 0 ? toggleSelectAll : undefined}
              allSelected={selected.size === actionableCount && actionableCount > 0}
            />
          ) : null}
        </div>
      ) : null}

      <PhoneActionSheet open={phoneMenuOpen} onOpenChange={setPhoneMenuOpen} title="Driver Settlements" actions={phoneMenuActions} />

      <SettlePopup
        open={logCashPickerOpen}
        onOpenChange={(open) => (open ? setLogCashPickerOpen(true) : closeLogCashPicker())}
        title="Log cash received"
        description="Pick a driver, then tag the settlement week."
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={closeLogCashPicker}>
              Cancel
            </button>
            <button
              type="button"
              className={btn.primary}
              data-testid="log-cash-continue"
              disabled={!logCashDriverId || !selectedLogCashDriver}
              onClick={() => {
                if (!selectedLogCashDriver) return;
                const d = selectedLogCashDriver;
                closeLogCashPicker();
                openLogCashForDriver(d.id, d.name);
              }}
            >
              Log cash payment
            </button>
          </>
        }
      >
        <div className="space-y-3" data-testid="log-cash-picker">
          <label htmlFor="log-cash-search" className={labelCls}>
            Driver
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" aria-hidden />
            <input
              id="log-cash-search"
              value={logCashSearch}
              onChange={(e) => setLogCashSearch(e.target.value)}
              placeholder="Search driver…"
              className={cn(inputCls, '!pl-12')}
              autoComplete="off"
            />
          </div>
          <div role="listbox" aria-label="Drivers" className="max-h-[320px] overflow-y-auto rounded-2xl border border-[#eef0f6] dark:border-slate-800">
            {driversQuery.isLoading ? (
              <p className="px-4 py-4 text-[15px] text-[#64748b]">Loading drivers…</p>
            ) : driversQuery.isError ? (
              <p className="px-4 py-4 text-[15px] text-[#be123c]">Couldn't load drivers. Close and try again.</p>
            ) : pickerDrivers.length === 0 ? (
              <p className="px-4 py-4 text-[15px] text-[#64748b]">{logCashSearch ? 'No driver matches that name.' : 'No drivers yet.'}</p>
            ) : (
              pickerDrivers.map((d) => {
                const on = d.id === logCashDriverId;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => setLogCashDriverId(d.id)}
                    className={cn(
                      'flex min-h-[52px] w-full items-center gap-3 border-b border-[#eef0f6] px-4 text-left text-[15px] last:border-b-0 dark:border-slate-800',
                      on ? 'bg-[#e0e7ff] font-semibold text-[#0b1026] dark:bg-indigo-950/60 dark:text-slate-50' : 'text-[#0b1026] hover:bg-[#f8f9fe] dark:text-slate-200 dark:hover:bg-slate-800',
                    )}
                  >
                    <DriverAvatar id={d.id} name={d.name} size={32} />
                    <span className="min-w-0 flex-1 truncate">{d.name}</span>
                    {on ? <Check className="h-4 w-4 shrink-0 text-[#4f46e5]" aria-hidden /> : null}
                  </button>
                );
              })
            )}
          </div>
          <p className={helpCls}>You enter the amount and the week next.</p>
        </div>
      </SettlePopup>

      <RecordPayoutModal
        isOpen={payoutModal.isOpen}
        onClose={() => setPayoutModal((s) => ({ ...s, isOpen: false }))}
        onSave={saveSinglePayout}
        driverId={payoutModal.driverId}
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
        openLabel={wizardEnabled ? undefined : 'Open Close Week'}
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
        openLabel={wizardEnabled ? undefined : 'Open Close Week'}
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

      <SettlePopup
        open={keptOpen}
        onOpenChange={setKeptOpen}
        title={`Kept for drivers (${keptItems.length})`}
        description="Money drivers sent that no open week needed. You are holding it for them."
      >
        {keptList}
      </SettlePopup>
      <SettlePopup open={noticesOpen && notices.items.length > 0} onOpenChange={setNoticesOpen} title="Drivers say they sent">
        <NoticeList items={notices.items} onOpen={() => setNoticesOpen(false)} />
      </SettlePopup>
      {keptAction ? <KeptMoneyPopup action={keptAction} onClose={() => setKeptAction(null)} onSaved={() => void refreshAll()} /> : null}

      <ConfirmPopup
        open={!!txToReverse}
        onOpenChange={(open) => {
          if (!open && !reverseBusy) {
            setTxToReverse(null);
            setWholeTransfer(null);
            setReverseReason('');
          }
        }}
        title={wholeTransfer ? 'Undo the whole transfer' : undoIsPayout ? 'Undo payout' : 'Undo cash receipt'}
        confirmLabel={wholeTransfer ? 'Undo whole transfer' : undoIsPayout ? 'Undo payout' : 'Undo cash receipt'}
        onConfirm={() => void confirmReverseTx()}
        busy={reverseBusy}
        danger
        confirmDisabled={!reverseReason.trim()}
        testId="undo-confirm"
      >
        <p>
          {wholeTransfer
            ? 'This money came in one bank transfer, so all of it is undone together. The driver will owe these weeks again.'
            : undoIsPayout
              ? 'The fleet will owe this driver again for that pay week.'
              : 'The driver will owe this cash again for that pay week.'}
        </p>
        {txToReverse && wholeTransfer ? (
          <Panel className="px-4 py-3">
            <p className="font-semibold text-[#0b1026] dark:text-slate-100">{txToReverse.driverName || 'Driver'}</p>
            <ul className="mt-1 space-y-1">
              {wholeTransfer.weeks.map((w) => (
                <li key={w.week} className="flex justify-between gap-3">
                  <span>{formatWeekRange(w.week)}</span>
                  <Money n={w.amount} />
                </li>
              ))}
              {wholeTransfer.keptMinor > 0 ? (
                <li className="flex justify-between gap-3">
                  <span>Kept for the next week</span>
                  <Money n={wholeTransfer.keptMinor / 100} />
                </li>
              ) : null}
              {wholeTransfer.returnedMinor > 0 ? (
                <li className="flex justify-between gap-3">
                  <span>Given back</span>
                  <Money n={wholeTransfer.returnedMinor / 100} />
                </li>
              ) : null}
            </ul>
            <p className="mt-2 flex justify-between gap-3 border-t border-[#d5daee] pt-2 font-bold text-[#0b1026] dark:text-slate-100">
              <span>Total</span>
              <Money n={wholeTransfer.amount} />
            </p>
          </Panel>
        ) : txToReverse ? (
          <Panel className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0 truncate font-semibold text-[#0b1026] dark:text-slate-100">{txToReverse.driverName || 'Driver'}</span>
            <Money n={txToReverse.amount} className="font-bold" />
          </Panel>
        ) : null}
        <div>
          <label htmlFor="reverse-reason" className={labelCls}>
            Why are you undoing it?
          </label>
          <textarea
            id="reverse-reason"
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            placeholder="For example: logged twice"
            rows={3}
            disabled={reverseBusy}
            className={cn(inputCls, '!h-auto min-h-[96px] resize-none py-3')}
          />
          <p className={helpCls}>Needed before you can undo.</p>
        </div>
      </ConfirmPopup>

      <SettlePopup
        open={batchOpen}
        onOpenChange={(o) => {
          if (!o && !batchBusy) {
            setBatchOpen(false);
            setBatchSelectedKeys([]);
          }
        }}
        title={direction === 'collect' ? 'Collect from selected' : 'Pay selected drivers'}
        description={`${selectedRows.length} week${selectedRows.length !== 1 ? 's' : ''}, ${MONEY(selectedTotal)} total. Uses the full amount on each week.`}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setBatchOpen(false)} disabled={batchBusy}>
              Cancel
            </button>
            <button type="button" className={btn.primary} onClick={runBatch} disabled={batchBusy || batchPayTo.loading || selectedRows.length === 0} data-testid="batch-confirm">
              <BusyLabel busy={batchBusy}>
                {direction === 'collect'
                  ? `Log ${selectedRows.length} collection${selectedRows.length !== 1 ? 's' : ''}`
                  : `Record ${selectedRows.length} payout${selectedRows.length !== 1 ? 's' : ''}`}
              </BusyLabel>
            </button>
          </>
        }
      >
        <div className="space-y-4" data-testid="batch-sheet">
          <ul className="max-h-[220px] space-y-2 overflow-y-auto">
            {selectedRows.map((r) => (
              <li key={rowKey(r)}>
                <Panel className="flex items-center justify-between gap-3 px-4 py-3 text-[15px]">
                  <span className="min-w-0 truncate text-[#0b1026] dark:text-slate-100">
                    {r.driverName || r.driverId} · {periodLabel(r.periodAnchor, r.periodEnd)}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-[#0b1026] dark:text-slate-50">{MONEY(queueOwedMajor(r, direction))}</span>
                </Panel>
              </li>
            ))}
          </ul>
          <div>
            <label htmlFor="batch-method" className={labelCls}>
              Payment method
            </label>
            <Select value={batchMethod} onValueChange={setBatchMethod}>
              <SelectTrigger id="batch-method" className={inputCls}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Cash">Cash</SelectItem>
                <SelectItem value="Bank Transfer">Bank transfer</SelectItem>
                <SelectItem value="Mobile Money">Mobile money</SelectItem>
                <SelectItem value="Check">Cheque</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {direction === 'pay' && batchMethod === 'Bank Transfer' ? (
            <div className="rfd rfd-skin space-y-2" data-testid="batch-pay-to">
              {batchDrivers.map(([id, name]) => (
                <DriverPayTo key={id} driverId={id} driverName={name} pay={batchPayTo} compact />
              ))}
            </div>
          ) : null}
          {batchMethod === 'Bank Transfer' || batchMethod === 'Mobile Money' || batchMethod === 'Check' ? (
            <div>
              <label htmlFor="batch-ref" className={labelCls}>
                Reference
              </label>
              <input id="batch-ref" className={inputCls} value={batchRef} onChange={(e) => setBatchRef(e.target.value)} />
            </div>
          ) : null}
          <div>
            <label htmlFor="batch-date" className={labelCls}>
              Effective date
            </label>
            <input id="batch-date" type="date" className={inputCls} value={batchDate} onChange={(e) => setBatchDate(e.target.value)} />
          </div>
          <p className={helpCls}>Each week is recorded once, in the amount shown.</p>
        </div>
      </SettlePopup>
    </div>
  );
}

/** @deprecated Prefer importing DriverSettlementsPage; alias kept for deep links. */
export const DriverPayoutsPage = DriverSettlementsPage;


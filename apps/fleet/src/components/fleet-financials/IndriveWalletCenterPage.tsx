/**
 * Business Finance → InDrive Wallet (Stitch: docs/stitch/indrive-wallet-fleet-prompt.txt).
 * Who is short, each driver's two InDrive pots (main balance + bonus balance), top-ups, bonuses
 * and balance checks. Wallet funding only — not passenger cash.
 *
 * Two credit kinds, same screen:
 * - Fleet top-up (`InDrive Wallet Credit` → ledger `wallet_credit`) — fleet money out.
 * - InDrive bonus (`InDrive Wallet Bonus` → ledger `wallet_bonus`) — InDrive paid it, not the fleet.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, endOfWeek, format, parseISO, startOfWeek } from 'date-fns';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Gift,
  Loader2,
  ReceiptText,
  RefreshCw,
  Trash2,
  Wallet,
  WalletCards,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../services/api';
import { buildIndriveWalletCreditTransaction } from '../../utils/indriveWalletLoad';
import type { IndriveWalletCreditMode } from '../../utils/indriveWalletLoad';
import {
  INDRIVE_WALLET_BONUS_DEFAULT_DESCRIPTION,
  INDRIVE_WALLET_LOAD_DEFAULT_DESCRIPTION,
} from '../../utils/indriveWalletLoad';
import { usePermissions } from '../../hooks/usePermissions';
import type { IndriveWalletSummary, LedgerEntry } from '../../types/data';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { CardError, CardSkeleton } from '../reports/reportsUi';
import { IndriveBalanceCheckDialog, type BalanceCheckTarget } from './IndriveBalanceCheckDialog';
import { IndriveDriverPanel } from './indrive-wallet/IndriveDriverPanel';
import { IndriveTransactionsDialog } from './indrive-wallet/IndriveTransactionsDialog';
import {
  Avatar,
  CheckChip,
  KindToggle,
  MoneyInput,
  PotBar,
  PotTiles,
  StatusChip,
  WChip,
  WalletDialog,
  cx,
  firstName,
  isShort,
  r,
  w,
  wDay,
  wj,
} from './indrive-wallet/walletUi';
import { personMatchesServiceLine } from '../../utils/vehicleServiceLines';

function driverIdOf(d: any): string {
  return String(d?.id || d?.roamId || '').trim();
}

function driverNameOf(d: any): string {
  return String(d?.name || d?.fullName || d?.driverName || 'Unknown').trim();
}

function defaultWeekRange(): { from: string; to: string } {
  const now = new Date();
  const from = startOfWeek(now, { weekStartsOn: 1 });
  const to = endOfWeek(now, { weekStartsOn: 1 });
  return { from: format(from, 'yyyy-MM-dd'), to: format(to, 'yyyy-MM-dd') };
}

function shiftYmd(ymd: string, days: number): string {
  return format(addDays(parseISO(`${ymd}T12:00:00`), days), 'yyyy-MM-dd');
}

/** Next/previous range of the same shape: a whole month moves by a month, anything else by its own length. */
export function shiftRange(from: string, to: string, dir: -1 | 1): { from: string; to: string } {
  const f = parseISO(`${from}T12:00:00`);
  const t = parseISO(`${to}T12:00:00`);
  const wholeMonth = f.getDate() === 1 && format(endOfMonth(f), 'yyyy-MM-dd') === to;
  if (wholeMonth) {
    const m = addMonths(f, dir);
    return { from: format(m, 'yyyy-MM-dd'), to: format(endOfMonth(m), 'yyyy-MM-dd') };
  }
  const len = differenceInCalendarDays(t, f) + 1;
  return { from: shiftYmd(from, dir * len), to: shiftYmd(to, dir * len) };
}

/** True when the range is one whole calendar month (1st to last day). */
export function isWholeMonth(from: string, to: string): boolean {
  if (!from || !to) return false;
  const f = parseISO(`${from}T12:00:00`);
  return f.getDate() === 1 && format(endOfMonth(f), 'yyyy-MM-dd') === to;
}

export type PeriodOption = { from: string; to: string; label: string };

/** The last `count` weeks (Mon–Sun) or months, newest first, ending with the one holding `today`. */
export function periodOptions(kind: 'week' | 'month', today: Date = new Date(), count = kind === 'week' ? 12 : 12): PeriodOption[] {
  const out: PeriodOption[] = [];
  for (let i = 0; i < count; i++) {
    if (kind === 'week') {
      const f = startOfWeek(addDays(today, -7 * i), { weekStartsOn: 1 });
      const from = format(f, 'yyyy-MM-dd');
      const to = format(endOfWeek(f, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      out.push({ from, to, label: `${format(f, 'EEE d MMM')} – ${format(endOfWeek(f, { weekStartsOn: 1 }), 'EEE d MMM yyyy')}` });
    } else {
      const m = addMonths(new Date(today.getFullYear(), today.getMonth(), 1, 12), -i);
      out.push({ from: format(m, 'yyyy-MM-dd'), to: format(endOfMonth(m), 'yyyy-MM-dd'), label: format(m, 'MMMM yyyy') });
    }
  }
  return out;
}

function rangeLabel(from: string, to: string): string {
  if (isWholeMonth(from, to)) return format(parseISO(`${from}T12:00:00`), 'MMMM yyyy');
  try {
    const f = parseISO(`${from}T12:00:00`);
    const t = parseISO(`${to}T12:00:00`);
    return `${format(f, 'EEE d MMM')} – ${format(t, 'EEE d MMM yyyy')}`;
  } catch {
    return `${from} – ${to}`;
  }
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Marcus", "Marcus and Shanice", "Marcus, Shanice and 2 more". */
function nameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

type DriverWalletRow = {
  driverId: string;
  name: string;
  summary: IndriveWalletSummary | null;
  error?: string;
};

type RecentCredit = {
  id: string;
  dayKey: string;
  driverId: string;
  driverName: string;
  amount: number;
  description: string;
  /** The note the owner typed (empty when the default wording was saved). */
  note: string;
  kind: IndriveWalletCreditMode;
  transactionId?: string;
};

/** Loads and bonuses together — same ledger read, both event types, org + range bounded. */
async function fetchWalletCreditsPage(
  driverIds: string[],
  startDate: string,
  endDate: string,
): Promise<LedgerEntry[]> {
  const merged: LedgerEntry[] = [];
  let cursor: string | undefined;
  const limit = 200;
  const maxPages = 20;
  for (let p = 0; p < maxPages; p++) {
    const res = await api.getLedgerEntries({
      driverIds,
      startDate,
      endDate,
      eventTypes: ['wallet_credit', 'wallet_bonus'],
      platform: 'InDrive',
      limit,
      cursor,
      sortBy: 'date',
      sortDir: 'desc',
    });
    merged.push(...(res.data || []));
    if (!res.hasMore || !res.data?.length || !res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return merged;
}

function toSummary(s: {
  periodLoads: number;
  periodBonuses: number;
  periodFees: number;
  periodFeesFromBonus?: number;
  lifetimeLoads: number;
  lifetimeBonuses: number;
  estimatedBalance: number;
  balance?: number;
  bonusBalance?: number;
  countingFrom?: string;
  lastCheck?: IndriveWalletSummary['lastCheck'];
  sinceFeesFromBalance?: number;
  sinceFeesFromBonus?: number;
}): IndriveWalletSummary {
  return {
    periodLoads: s.periodLoads,
    periodBonuses: s.periodBonuses,
    periodFees: s.periodFees,
    periodFeesFromBonus: s.periodFeesFromBonus ?? 0,
    lifetimeLoads: s.lifetimeLoads,
    lifetimeBonuses: s.lifetimeBonuses,
    estimatedBalance: s.estimatedBalance,
    balance: s.balance ?? s.estimatedBalance,
    bonusBalance: s.bonusBalance ?? 0,
    countingFrom: s.countingFrom,
    lastCheck: s.lastCheck ?? null,
    sinceFeesFromBalance: s.sinceFeesFromBalance,
    sinceFeesFromBonus: s.sinceFeesFromBonus,
  };
}

const EMPTY_SUMMARY: IndriveWalletSummary = {
  periodLoads: 0,
  periodBonuses: 0,
  periodFees: 0,
  lifetimeLoads: 0,
  lifetimeBonuses: 0,
  estimatedBalance: 0,
  balance: 0,
  bonusBalance: 0,
};

/** One big number card (Stitch): label + tinted icon, number, helper line, coloured top edge. */
function StatCard({
  label,
  value,
  helper,
  icon,
  iconClass,
  edge,
  valueClass,
  helperClass,
}: {
  label: string;
  value: string;
  helper: string;
  icon: React.ReactNode;
  iconClass: string;
  edge: string;
  valueClass?: string;
  helperClass?: string;
}) {
  return (
    <div className={cx(r.card, 'relative overflow-hidden p-5 sm:p-6')}>
      <span className={cx('absolute inset-x-0 top-0 h-1', edge)} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <p className={cx(r.body, r.muted)}>{label}</p>
        <span className={cx('hidden sm:inline-flex items-center justify-center w-10 h-10 rounded-full', iconClass)}>{icon}</span>
      </div>
      <p className={cx('text-[28px] sm:text-[34px] leading-[40px] font-semibold tabular-nums tracking-[-0.02em] mt-1', valueClass)}>{value}</p>
      <p className={cx(r.small, helperClass ?? r.muted, 'mt-1')}>{helper}</p>
    </div>
  );
}

export function IndriveWalletCenterPage({
  initialDateFrom,
  initialDateTo,
  onBackToBusinessFinance,
  onPeriodHintConsumed,
}: {
  initialDateFrom?: string;
  initialDateTo?: string;
  onBackToBusinessFinance?: () => void;
  onPeriodHintConsumed?: () => void;
} = {}) {
  const { can } = usePermissions();
  const canEdit = can('transactions.edit');
  const queryClient = useQueryClient();

  const week0 = useMemo(() => defaultWeekRange(), []);
  const [dateFrom, setDateFrom] = useState(initialDateFrom || week0.from);
  const [dateTo, setDateTo] = useState(initialDateTo || week0.to);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** Week or Month list in the date picker. */
  const [pickKind, setPickKind] = useState<'week' | 'month'>(() =>
    isWholeMonth(initialDateFrom || week0.from, initialDateTo || week0.to) ? 'month' : 'week',
  );

  useEffect(() => {
    if (!initialDateFrom && !initialDateTo) return;
    if (initialDateFrom) setDateFrom(initialDateFrom);
    if (initialDateTo) setDateTo(initialDateTo);
    onPeriodHintConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDateFrom, initialDateTo]);

  const [quickMode, setQuickMode] = useState<IndriveWalletCreditMode>('load');
  const [quickOpen, setQuickOpen] = useState(false);
  const [loadDriverId, setLoadDriverId] = useState('');
  const [loadAmount, setLoadAmount] = useState('');
  const [loadDate, setLoadDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [loadNote, setLoadNote] = useState('');
  const [loadSubmitting, setLoadSubmitting] = useState(false);

  // Per-driver dialog (card "Top up" / "Add bonus") — in-app, never a browser pop-up.
  const [creditTarget, setCreditTarget] = useState<{
    driverId: string;
    driverName: string;
    mode: IndriveWalletCreditMode;
    balance: number;
    bonusBalance: number;
  } | null>(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditDate, setCreditDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [creditNote, setCreditNote] = useState('');
  const [creditSubmitting, setCreditSubmitting] = useState(false);

  const [deletePending, setDeletePending] = useState<RecentCredit | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [checkTarget, setCheckTarget] = useState<BalanceCheckTarget | null>(null);
  const [panelDriverId, setPanelDriverId] = useState<string | null>(null);
  /** Driver whose "View transactions" window is open. */
  const [txDriver, setTxDriver] = useState<{ id: string; name: string } | null>(null);

  const rangeReady = !!(dateFrom && dateTo && dateFrom <= dateTo);
  const isThisWeek = dateFrom === week0.from && dateTo === week0.to;
  const monthView = isWholeMonth(dateFrom, dateTo);
  const isThisMonth = monthView && dateFrom === format(new Date(), 'yyyy-MM-01');
  const periodWord = isThisWeek ? 'this week' : isThisMonth ? 'this month' : monthView ? 'in this month' : 'in this period';

  const driversQuery = useQuery({
    queryKey: ['drivers', 'indrive-wallet-center'],
    queryFn: () => api.getDrivers(),
  });

  const driverList = useMemo(() => {
    const raw = driversQuery.data;
    const list = Array.isArray(raw) ? raw : (raw as any)?.data || [];
    // InDrive is rideshare only: Roam Rush couriers never appear here.
    return [...list].filter((d: any) => personMatchesServiceLine(d, 'rideshare')).sort((a: any, b: any) =>
      driverNameOf(a).localeCompare(driverNameOf(b), undefined, { sensitivity: 'base' }),
    );
  }, [driversQuery.data]);

  // Roam Rush couriers: the server's wallet list may still name them; never show them here.
  const courierIds = useMemo(() => {
    const raw = driversQuery.data;
    const list = Array.isArray(raw) ? raw : (raw as any)?.data || [];
    return new Set<string>(
      list.filter((d: any) => !personMatchesServiceLine(d, 'rideshare')).map(driverIdOf).filter(Boolean),
    );
  }, [driversQuery.data]);

  const driverIds = useMemo(() => driverList.map(driverIdOf).filter(Boolean), [driverList]);

  const driverNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of driverList) {
      const id = driverIdOf(d);
      if (id) map[id] = driverNameOf(d);
    }
    return map;
  }, [driverList]);

  const summariesQuery = useQuery({
    queryKey: ['indrive-wallet-center', 'summaries', dateFrom, dateTo],
    enabled: rangeReady && driverIds.length > 0,
    queryFn: async (): Promise<{
      rows: DriverWalletRow[];
      totals: {
        periodLoads: number;
        periodBonuses: number;
        periodFees: number;
        periodFeesFromBonus: number;
        shortDriverCount: number;
      };
    }> => {
      // Single fleet call — the database adds up every driver at once.
      const fleet = await api.getIndriveWalletFleet({ startDate: dateFrom, endDate: dateTo });
      const byId = new Map(fleet.drivers.map((d) => [d.driverId, d]));
      const seen = new Set<string>();
      const rows: DriverWalletRow[] = [];
      for (const id of driverIds) {
        seen.add(id);
        const s = byId.get(id);
        rows.push({ driverId: id, name: driverNameById[id] || id, summary: s ? toSummary(s) : { ...EMPTY_SUMMARY } });
      }
      for (const s of fleet.drivers) {
        if (seen.has(s.driverId) || courierIds.has(s.driverId)) continue;
        rows.push({ driverId: s.driverId, name: driverNameById[s.driverId] || s.driverId, summary: toSummary(s) });
      }
      return { rows, totals: fleet.totals };
    },
  });

  const recentQuery = useQuery({
    queryKey: ['indrive-wallet-center', 'recent', dateFrom, dateTo, driverIds.join(',')],
    enabled: rangeReady && driverIds.length > 0,
    queryFn: async (): Promise<RecentCredit[]> => {
      const entries = await fetchWalletCreditsPage(driverIds, dateFrom, dateTo);
      const rows: RecentCredit[] = [];
      for (const e of entries) {
        const kind: IndriveWalletCreditMode | null =
          e.eventType === 'wallet_credit' ? 'load' : e.eventType === 'wallet_bonus' ? 'bonus' : null;
        if (!kind) continue;
        const dayKey = (e.date || '').split('T')[0];
        if (!dayKey) continue;
        const did = String(e.driverId || '').trim();
        const amount = Math.abs(Number(e.netAmount) || Number(e.grossAmount) || 0);
        const transactionId =
          e.sourceType === 'transaction' && e.sourceId ? String(e.sourceId).trim() : undefined;
        const fallback =
          kind === 'bonus' ? INDRIVE_WALLET_BONUS_DEFAULT_DESCRIPTION : INDRIVE_WALLET_LOAD_DEFAULT_DESCRIPTION;
        const description = e.description || fallback;
        rows.push({
          id: e.id,
          dayKey,
          driverId: did,
          driverName: driverNameById[did] || did || '—',
          amount,
          description,
          note: description === INDRIVE_WALLET_BONUS_DEFAULT_DESCRIPTION || description === INDRIVE_WALLET_LOAD_DEFAULT_DESCRIPTION ? '' : description,
          kind,
          transactionId: transactionId || undefined,
        });
      }
      rows.sort((a, b) => b.dayKey.localeCompare(a.dayKey) || b.id.localeCompare(a.id));
      return rows;
    },
  });

  /** Lowest total first (short drivers on top), then by name. */
  const sortedRows = useMemo(() => {
    const rows = summariesQuery.data?.rows || [];
    return [...rows].sort((a, b) => {
      const balA = a.summary?.estimatedBalance ?? 0;
      const balB = b.summary?.estimatedBalance ?? 0;
      if (Math.abs(balA - balB) > 0.005) return balA - balB;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }, [summariesQuery.data]);

  const shortRows = useMemo(() => sortedRows.filter((row) => isShort(row.summary?.estimatedBalance)), [sortedRows]);

  const fleetTotals = useMemo(() => {
    const server = summariesQuery.data?.totals;
    if (server) {
      return {
        topUps: server.periodLoads,
        bonuses: server.periodBonuses,
        fees: server.periodFees,
        feesFromBonus: server.periodFeesFromBonus || 0,
        shortCount: server.shortDriverCount,
      };
    }
    let topUps = 0;
    let bonuses = 0;
    let fees = 0;
    let feesFromBonus = 0;
    for (const row of summariesQuery.data?.rows || []) {
      if (!row.summary) continue;
      topUps += row.summary.periodLoads || 0;
      bonuses += row.summary.periodBonuses || 0;
      fees += row.summary.periodFees || 0;
      feesFromBonus += row.summary.periodFeesFromBonus || 0;
    }
    return { topUps, bonuses, fees, feesFromBonus, shortCount: shortRows.length };
  }, [summariesQuery.data, shortRows.length]);

  const recentCounts = useMemo(() => {
    const list = recentQuery.data;
    if (!list) return null;
    const loads = list.filter((x) => x.kind === 'load');
    const bonuses = list.filter((x) => x.kind === 'bonus');
    const sum = (xs: RecentCredit[]) => xs.reduce((a, x) => a + x.amount, 0);
    // Only show a count when the list adds up to the total above it (rows under another driver id are in the total).
    return {
      loads: Math.abs(sum(loads) - fleetTotals.topUps) < 0.5 ? loads.length : null,
      bonuses: Math.abs(sum(bonuses) - fleetTotals.bonuses) < 0.5 ? bonuses.length : null,
    };
  }, [recentQuery.data, fleetTotals.topUps, fleetTotals.bonuses]);

  const invalidateAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['indrive-wallet-center'] }),
      queryClient.invalidateQueries({ queryKey: ['drivers', 'indrive-wallet-center'] }),
      // Keep list/tx views and any ledger caches in sync after load/bonus/delete.
      queryClient.invalidateQueries({ queryKey: ['ledger'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
    ]);
  }, [queryClient]);

  const handleRefresh = () => {
    void summariesQuery.refetch();
    void recentQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['indrive-wallet-center', 'trip-fees'] });
  };

  const shiftWeek = (dir: -1 | 1) => {
    if (!rangeReady) return;
    const next = shiftRange(dateFrom, dateTo, dir);
    setDateFrom(next.from);
    setDateTo(next.to);
  };

  const handleQuickLoad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      toast.error('You do not have permission to record wallet credits.');
      return;
    }
    if (!loadDriverId) {
      toast.error('Select a driver.');
      return;
    }
    const amt = parseFloat(loadAmount.replace(/,/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter an amount greater than zero.');
      return;
    }
    if (!loadDate) {
      toast.error('Pick a date.');
      return;
    }
    setLoadSubmitting(true);
    try {
      await api.saveTransaction(
        buildIndriveWalletCreditTransaction(quickMode, {
          driverId: loadDriverId,
          amount: amt,
          date: loadDate,
          description: loadNote.trim(),
        }),
      );
      toast.success(quickMode === 'bonus' ? 'InDrive bonus recorded' : 'InDrive top-up recorded');
      setLoadAmount('');
      setLoadNote('');
      setQuickOpen(false);
      await invalidateAll();
      await Promise.all([summariesQuery.refetch(), recentQuery.refetch()]);
    } catch (err) {
      console.error('[IndriveWalletCenter] credit save failed', err);
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setLoadSubmitting(false);
    }
  };

  const openCreditDialog = (row: DriverWalletRow, mode: IndriveWalletCreditMode) => {
    setPanelDriverId(null);
    setCreditTarget({
      driverId: row.driverId,
      driverName: row.name,
      mode,
      balance: row.summary?.balance ?? row.summary?.estimatedBalance ?? 0,
      bonusBalance: row.summary?.bonusBalance ?? 0,
    });
    setCreditAmount('');
    setCreditNote('');
    setCreditDate(format(new Date(), 'yyyy-MM-dd'));
  };

  const openCheck = (row: DriverWalletRow) => {
    setPanelDriverId(null);
    setCheckTarget({
      driverId: row.driverId,
      driverName: row.name,
      balance: row.summary?.balance ?? row.summary?.estimatedBalance ?? 0,
      bonusBalance: row.summary?.bonusBalance ?? 0,
    });
  };

  const closeCreditDialog = () => {
    if (creditSubmitting) return;
    setCreditTarget(null);
    setCreditAmount('');
    setCreditNote('');
  };

  const handleCreditDialogSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditTarget) return;
    if (!canEdit) {
      toast.error('You do not have permission to record wallet credits.');
      return;
    }
    const amt = parseFloat(creditAmount.replace(/,/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter an amount greater than zero.');
      return;
    }
    if (!creditDate) {
      toast.error('Pick a date.');
      return;
    }
    setCreditSubmitting(true);
    try {
      await api.saveTransaction(
        buildIndriveWalletCreditTransaction(creditTarget.mode, {
          driverId: creditTarget.driverId,
          amount: amt,
          date: creditDate,
          description: creditNote.trim(),
        }),
      );
      toast.success(creditTarget.mode === 'bonus' ? 'InDrive bonus recorded' : 'InDrive top-up recorded');
      setCreditTarget(null);
      setCreditAmount('');
      setCreditNote('');
      await invalidateAll();
      await Promise.all([summariesQuery.refetch(), recentQuery.refetch()]);
    } catch (err) {
      console.error('[IndriveWalletCenter] credit save failed', err);
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setCreditSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deletePending?.transactionId) return;
    setDeleting(true);
    try {
      await api.deleteTransaction(deletePending.transactionId);
      toast.success(deletePending.kind === 'bonus' ? 'Bonus removed' : 'Top-up removed');
      setDeletePending(null);
      await invalidateAll();
      await Promise.all([summariesQuery.refetch(), recentQuery.refetch()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete');
    } finally {
      setDeleting(false);
    }
  };

  const loadingDrivers = driversQuery.isLoading;
  const loadingSummaries = summariesQuery.isFetching;
  const loadingRecent = recentQuery.isFetching;
  const summariesFirstLoad = loadingDrivers || (summariesQuery.isLoading && rangeReady && driverIds.length > 0);
  const panelRow = panelDriverId ? sortedRows.find((x) => x.driverId === panelDriverId) ?? null : null;

  const creditAmt = parseFloat(creditAmount.replace(/,/g, ''));
  const creditPreview = creditTarget && Number.isFinite(creditAmt) && creditAmt > 0 ? creditAmt : 0;

  return (
    <div className={cx(r.text, 'space-y-6 sm:space-y-8 pb-24 sm:pb-8')} data-testid="indrive-wallet-page">
      <IndriveBalanceCheckDialog
        target={checkTarget}
        canEdit={canEdit}
        onClose={() => setCheckTarget(null)}
        onSaved={async () => {
          await invalidateAll();
          await summariesQuery.refetch();
        }}
      />

      {panelRow?.summary ? (
        <IndriveDriverPanel
          driver={{ driverId: panelRow.driverId, name: panelRow.name, summary: panelRow.summary }}
          periodLabel={isThisWeek ? 'This week' : isThisMonth ? 'This month' : rangeLabel(dateFrom, dateTo)}
          canEdit={canEdit}
          onClose={() => setPanelDriverId(null)}
          onTopUp={() => openCreditDialog(panelRow, 'load')}
          onBonus={() => openCreditDialog(panelRow, 'bonus')}
          onCheck={() => openCheck(panelRow)}
        />
      ) : null}

      {deletePending ? (
        <WalletDialog
          title={deletePending.kind === 'bonus' ? 'Delete this bonus?' : 'Delete this top-up?'}
          icon={<Trash2 className="w-5 h-5" />}
          iconClass="bg-[#fee2e2] text-[#b91c1c] dark:bg-[#3b1414] dark:text-[#fca5a5]"
          onClose={() => {
            if (!deleting) setDeletePending(null);
          }}
          width={480}
          testId="indrive-wallet-delete-dialog"
          footer={
            <>
              <button type="button" className={cx(w.btn, 'min-h-[48px] px-6')} disabled={deleting} onClick={() => setDeletePending(null)}>
                Cancel
              </button>
              <button type="button" className={cx(w.btnRedSolid, 'min-h-[48px]')} disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Deleting…
                  </>
                ) : deletePending.kind === 'bonus' ? (
                  'Delete bonus'
                ) : (
                  'Delete top-up'
                )}
              </button>
            </>
          }
        >
          <div className="rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3 text-[15px] tabular-nums dark:border-[#3730a3] dark:bg-[#1e1b4b]">
            {[
              wDay(deletePending.dayKey, true),
              deletePending.driverName,
              `${deletePending.kind === 'bonus' ? 'Bonus' : 'Top-up'} ${wj(deletePending.amount)}`,
              deletePending.note,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          <p className={cx(r.body, 'text-[15px] leading-[24px] mt-4')}>
            {deletePending.kind === 'bonus'
              ? `${firstName(deletePending.driverName)}'s bonus balance will go down by ${wj(deletePending.amount)} in Roam. Use this only if the bonus was logged by mistake.`
              : `${firstName(deletePending.driverName)}'s InDrive balance will go down by ${wj(deletePending.amount)} in Roam. Use this only if the top-up was logged by mistake.`}
          </p>
        </WalletDialog>
      ) : null}

      {creditTarget ? (
        <WalletDialog
          title={creditTarget.mode === 'bonus' ? `Add bonus for ${creditTarget.driverName}` : `Top up ${creditTarget.driverName}`}
          subtitle={
            creditTarget.mode === 'bonus'
              ? `A bonus InDrive put in ${firstName(creditTarget.driverName)}'s bonus balance. It is not money from the fleet.`
              : `Money the fleet put on ${firstName(creditTarget.driverName)}'s InDrive app.`
          }
          icon={creditTarget.mode === 'bonus' ? <Gift className="w-5 h-5" /> : <WalletCards className="w-5 h-5" />}
          iconClass={creditTarget.mode === 'bonus' ? w.tealTile : w.indigoTile}
          onClose={closeCreditDialog}
          testId="indrive-wallet-credit-dialog"
          footer={
            <>
              <button type="button" className={cx(w.btn, 'min-h-[48px] px-6')} disabled={creditSubmitting} onClick={closeCreditDialog}>
                Cancel
              </button>
              <button
                type="submit"
                form="indrive-wallet-credit-form"
                className={cx(creditTarget.mode === 'bonus' ? w.btnTealSolid : w.btnPrimary, 'min-h-[48px] px-6')}
                disabled={creditSubmitting}
              >
                {creditSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : creditTarget.mode === 'bonus' ? (
                  'Save bonus'
                ) : (
                  'Save top-up'
                )}
              </button>
            </>
          }
        >
          <form id="indrive-wallet-credit-form" onSubmit={(e) => void handleCreditDialogSave(e)} className="space-y-5">
            <KindToggle
              wide
              value={creditTarget.mode}
              onChange={(mode) => setCreditTarget({ ...creditTarget, mode })}
              disabled={creditSubmitting}
            />
            {creditTarget.mode === 'bonus' ? (
              <p className="rounded-xl border border-[#99f6e4] bg-[#f0fdfa] px-4 py-3 text-[15px] tabular-nums dark:border-[#115e59] dark:bg-[#042f2e]">
                Bonus balance now <b className="font-semibold">{wj(creditTarget.bonusBalance)}</b> → after this bonus{' '}
                <b className={cx('font-semibold', w.teal)}>{wj(creditTarget.bonusBalance + creditPreview)}</b>
              </p>
            ) : (
              <p className="rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3 text-[15px] tabular-nums dark:border-[#3730a3] dark:bg-[#1e1b4b]">
                InDrive balance now <b className="font-semibold">{wj(creditTarget.balance)}</b> → after this top-up{' '}
                <b className={cx('font-semibold', creditTarget.balance + creditPreview < -0.005 ? r.red : r.green)}>
                  {wj(creditTarget.balance + creditPreview)}
                </b>
              </p>
            )}
            <div>
              <label htmlFor="credit-amt" className={w.label}>Amount</label>
              <MoneyInput
                id="credit-amt"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="0.00"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="credit-date" className={w.label}>Date</label>
              <input id="credit-date" type="date" className={w.input} value={creditDate} onChange={(e) => setCreditDate(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="credit-note" className={w.label}>Note (optional)</label>
              <input
                id="credit-note"
                className={w.input}
                value={creditNote}
                onChange={(e) => setCreditNote(e.target.value)}
                placeholder={creditTarget.mode === 'bonus' ? 'e.g. weekly bonus' : 'e.g. batch ref'}
              />
            </div>
          </form>
        </WalletDialog>
      ) : null}

      {/* Header */}
      <section className="space-y-5">
        {onBackToBusinessFinance ? (
          <nav className="flex items-center gap-2" aria-label="Breadcrumb">
            <button type="button" className={w.btn} onClick={onBackToBusinessFinance}>
              <ArrowLeft className="w-4 h-4" /> Business Finance
            </button>
            <span className={cx(r.small, r.muted, 'hidden sm:inline')}>› InDrive Wallet</span>
          </nav>
        ) : null}

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className={cx('hidden sm:inline-flex w-12 h-12 rounded-xl items-center justify-center shrink-0', w.indigoTile)}>
              <Wallet className="w-6 h-6" />
            </span>
            <div>
              {/* Phones already show the page name in the top bar. */}
              <h1 className={cx(r.h1, 'hidden md:block')}>InDrive Wallet</h1>
              <p className={cx(r.body, r.muted, 'hidden sm:block')}>
                Top up drivers' InDrive apps and keep Roam matching what InDrive shows.
              </p>
            </div>
          </div>

          <div className="flex flex-col items-stretch lg:items-end gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Popover
                open={pickerOpen}
                onOpenChange={(o) => {
                  if (o) setPickKind(monthView ? 'month' : 'week');
                  setPickerOpen(o);
                }}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cx(w.btn, 'rounded-full flex-1 lg:flex-none min-h-[48px] px-5 tabular-nums')}
                    data-testid="indrive-wallet-week-picker"
                  >
                    <CalendarDays className="w-4 h-4" />
                    {rangeReady ? rangeLabel(dateFrom, dateTo) : 'Pick the dates'}
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-[380px] max-w-[calc(100vw-32px)] rounded-[16px] p-4" data-testid="indrive-wallet-period-menu">
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-1 rounded-full p-1 bg-[#f2f3ff] dark:bg-[#1f1f2a]" role="group" aria-label="Week or month">
                      {(['week', 'month'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={pickKind === k}
                          className={cx(
                            'min-h-[44px] rounded-full text-[15px] font-semibold',
                            pickKind === k ? 'bg-[#4f46e5] text-white' : 'text-[#464555] dark:text-[#a1a1aa]',
                          )}
                          onClick={() => setPickKind(k)}
                        >
                          {k === 'week' ? 'Week' : 'Month'}
                        </button>
                      ))}
                    </div>
                    <ul className="max-h-[320px] overflow-y-auto -mx-1 px-1 space-y-1">
                      {periodOptions(pickKind).map((o, i) => {
                        const on = o.from === dateFrom && o.to === dateTo;
                        return (
                          <li key={o.from}>
                            <button
                              type="button"
                              aria-pressed={on}
                              className={cx(
                                'w-full min-h-[44px] rounded-xl px-3 text-left text-[15px] tabular-nums flex items-center justify-between gap-2',
                                on ? 'bg-[#eef2ff] text-[#3525cd] font-semibold dark:bg-[#1e1b4b] dark:text-[#a5b4fc]' : 'hover:bg-[#f8fafc] dark:hover:bg-[#1f1f2a]',
                              )}
                              onClick={() => {
                                setDateFrom(o.from);
                                setDateTo(o.to);
                                setPickerOpen(false);
                              }}
                            >
                              <span>{o.label}</span>
                              {i === 0 ? <span className={cx(r.small, r.muted)}>{pickKind === 'week' ? 'This week' : 'This month'}</span> : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </PopoverContent>
              </Popover>
              <button type="button" className={r.round} aria-label={monthView ? 'Previous month' : 'Previous week'} disabled={!rangeReady} onClick={() => shiftWeek(-1)}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button type="button" className={r.round} aria-label={monthView ? 'Next month' : 'Next week'} disabled={!rangeReady} onClick={() => shiftWeek(1)}>
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={cx(w.btn, 'min-h-[48px]')}
                onClick={handleRefresh}
                disabled={!rangeReady || loadingSummaries || loadingRecent}
              >
                {loadingSummaries || loadingRecent ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Refresh
              </button>
              {canEdit ? (
                <button
                  type="button"
                  className={cx(w.btnPrimary, 'min-h-[48px] px-5')}
                  onClick={() => setQuickOpen(true)}
                  data-testid="indrive-wallet-quick-open"
                >
                  <WalletCards className="h-4 w-4" />
                  Quick top-up
                </button>
              ) : null}
            </div>
            <p className={cx(r.small, r.muted, 'lg:text-right')}>
              {!rangeReady ? 'Pick a week or a month.' : isThisWeek ? 'This week' : isThisMonth ? 'This month' : monthView ? 'Month' : 'Week'}
            </p>
          </div>
        </div>
      </section>

      {rangeReady && summariesQuery.isError ? (
        <div className={cx(r.card, 'p-6')}>
          <CardError title="Driver balances" error={summariesQuery.error} onRetry={() => void summariesQuery.refetch()} />
        </div>
      ) : null}

      {/* Four number cards */}
      {rangeReady && !summariesQuery.isError && !driversQuery.isError ? (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6" aria-label="Totals">
          {summariesFirstLoad ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className={cx(r.card, 'p-6')}>
                <CardSkeleton lines={2} />
              </div>
            ))
          ) : (
            <>
              <StatCard
                label="Top-ups"
                value={wj(fleetTotals.topUps)}
                helper={recentCounts?.loads != null ? `${plural(recentCounts.loads, 'top-up')} ${periodWord}` : `Fleet money ${periodWord}`}
                icon={<ArrowUp className="w-5 h-5" />}
                iconClass={w.indigoTile}
                edge="bg-[#4f46e5]"
              />
              <StatCard
                label="Bonuses"
                value={wj(fleetTotals.bonuses)}
                helper={recentCounts?.bonuses != null ? `${plural(recentCounts.bonuses, 'bonus', 'bonuses')} from InDrive` : 'From InDrive'}
                icon={<Gift className="w-5 h-5" />}
                iconClass={w.tealTile}
                edge="bg-[#0f766e]"
              />
              <StatCard
                label="InDrive fees"
                value={wj(fleetTotals.fees)}
                helper={fleetTotals.feesFromBonus > 0.005 ? `${wj(fleetTotals.feesFromBonus)} paid by bonus` : 'From cash trips'}
                helperClass={fleetTotals.feesFromBonus > 0.005 ? w.teal : undefined}
                icon={<ReceiptText className="w-5 h-5" />}
                iconClass="bg-[#eaedff] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]"
                edge="bg-[#64748b]"
              />
              <StatCard
                label="Drivers short"
                value={String(fleetTotals.shortCount)}
                valueClass={fleetTotals.shortCount > 0 ? r.red : undefined}
                helper={`of ${plural(sortedRows.length, 'driver')}`}
                icon={<AlertTriangle className="w-5 h-5" />}
                iconClass="bg-[#fee2e2] text-[#b91c1c] dark:bg-[#3b1414] dark:text-[#fca5a5]"
                edge="bg-[#dc2626]"
              />
            </>
          )}
        </section>
      ) : null}

      {/* Drivers */}
      <section className="space-y-4">
        <div>
          <h2 className={r.h2}>Drivers</h2>
          <p className={cx(r.body, r.muted)}>Lowest total first. Check balance to match what each driver's InDrive app shows.</p>
        </div>
        {!rangeReady ? (
          <p className={cx(r.body, r.muted)}>Pick a valid date range.</p>
        ) : summariesFirstLoad ? (
          <div className="grid gap-4 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className={cx(r.card, 'p-6')}>
                <CardSkeleton lines={4} />
              </div>
            ))}
          </div>
        ) : summariesQuery.isError ? null : driversQuery.isError ? (
          <div className={cx(r.card, 'p-6')}>
            <CardError title="Drivers" error={driversQuery.error} onRetry={() => void driversQuery.refetch()} />
          </div>
        ) : sortedRows.length === 0 ? (
          <div className={cx(r.card, 'p-8 text-center')}>
            <p className={r.h3}>No drivers yet</p>
            <p className={cx(r.body, r.muted, 'mt-1')}>Add a driver and their InDrive wallet shows here.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
            {sortedRows.map((row) => {
              const s = row.summary ?? EMPTY_SUMMARY;
              const total = s.estimatedBalance;
              const short = isShort(total);
              return (
                <article
                  key={row.driverId}
                  className={cx(r.card, 'relative overflow-hidden p-5 sm:p-6 flex flex-col gap-4')}
                  data-testid="indrive-wallet-driver-card"
                >
                  {short ? <span className="absolute inset-x-0 top-0 h-1 bg-[#dc2626]" aria-hidden="true" /> : null}
                  <button
                    type="button"
                    className="flex items-start gap-3 text-left rounded-xl -m-1 p-1 hover:bg-[#f8fafc] dark:hover:bg-[#1f1f2a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4f46e5]/40"
                    aria-label={`Open ${row.name}`}
                    onClick={() => setPanelDriverId(row.driverId)}
                  >
                    <Avatar name={row.name} short={short} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[16px] leading-[24px] font-semibold truncate">{row.name}</span>
                      <span className="flex flex-wrap gap-1.5 mt-1">
                        <CheckChip day={s.lastCheck?.day} />
                      </span>
                    </span>
                    <StatusChip total={total} />
                  </button>
                  <div>
                    <p className={cx(r.small, r.muted)}>Total in InDrive</p>
                    <p
                      className={cx('text-[30px] leading-[38px] font-semibold tabular-nums tracking-[-0.02em]', short && r.red)}
                      data-testid="indrive-wallet-total"
                    >
                      {wj(total)}
                    </p>
                  </div>
                  <PotTiles balance={s.balance ?? total} bonus={s.bonusBalance ?? 0} />
                  <PotBar balance={s.balance ?? total} bonus={s.bonusBalance ?? 0} />
                  <button
                    type="button"
                    className={cx(w.btn, 'w-full')}
                    data-testid="indrive-wallet-view-transactions"
                    aria-label={`View transactions for ${row.name}`}
                    onClick={() => setTxDriver({ id: row.driverId, name: row.name })}
                  >
                    <Eye className="h-4 w-4" />
                    View transactions
                  </button>
                  {(s.periodFeesFromBonus ?? 0) > 0.005 ? (
                    <p className={cx(r.small, w.teal)}>{`${wj(s.periodFeesFromBonus)} of InDrive's fees paid by bonus ${periodWord}`}</p>
                  ) : null}
                  <div className="grid grid-cols-3 gap-2 mt-auto">
                    <button type="button" className={cx(w.btnPrimary, 'px-2')} disabled={!canEdit} onClick={() => openCreditDialog(row, 'load')}>
                      Top up
                    </button>
                    <button type="button" className={cx(w.btnTeal, 'px-2')} disabled={!canEdit} onClick={() => openCreditDialog(row, 'bonus')}>
                      Add bonus
                    </button>
                    <button
                      type="button"
                      className={cx(w.btn, 'px-2')}
                      disabled={!canEdit || !!row.error}
                      data-testid="indrive-wallet-check-balance"
                      onClick={() => openCheck(row)}
                    >
                      Check balance
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick top-up: an overlay opened from the button at the top */}
      {canEdit && quickOpen ? (
        <WalletDialog
          title="Quick top-up"
          subtitle="Record money you put on a driver's InDrive app, or a bonus InDrive gave them."
          icon={quickMode === 'bonus' ? <Gift className="w-5 h-5" /> : <WalletCards className="w-5 h-5" />}
          iconClass={quickMode === 'bonus' ? w.tealTile : w.indigoTile}
          onClose={() => {
            if (!loadSubmitting) setQuickOpen(false);
          }}
          testId="indrive-wallet-quick"
          footer={
            <>
              <button
                type="button"
                className={cx(w.btn, 'min-h-[48px] px-6')}
                disabled={loadSubmitting}
                onClick={() => setQuickOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="iw-quick-form"
                className={cx(quickMode === 'bonus' ? w.btnTealSolid : w.btnPrimary, 'min-h-[48px] px-6 text-[15px]')}
                disabled={loadSubmitting || loadingDrivers}
              >
                {loadSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : quickMode === 'bonus' ? (
                  'Save bonus'
                ) : (
                  'Save top-up'
                )}
              </button>
            </>
          }
        >
          <form id="iw-quick-form" onSubmit={(e) => void handleQuickLoad(e)} className="space-y-4">
            <KindToggle value={quickMode} onChange={setQuickMode} disabled={loadSubmitting} />
            <div>
              <label className={w.label}>Driver</label>
              <Select value={loadDriverId || undefined} onValueChange={setLoadDriverId}>
                <SelectTrigger className="min-h-[48px] rounded-xl border-[#c7c4d8] bg-[#ffffff] text-[15px] dark:bg-[#0b0b14] dark:border-[#2a2a35]">
                  <SelectValue placeholder={loadingDrivers ? 'Loading…' : 'Select driver'} />
                </SelectTrigger>
                <SelectContent>
                  {driverList.map((d: any) => {
                    const id = driverIdOf(d);
                    if (!id) return null;
                    return (
                      <SelectItem key={id} value={id}>
                        {driverNameOf(d)}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="iw-amt" className={w.label}>Amount</label>
                <MoneyInput
                  id="iw-amt"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={loadAmount}
                  onChange={(e) => setLoadAmount(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="iw-date" className={w.label}>Date</label>
                <input id="iw-date" type="date" className={w.input} value={loadDate} onChange={(e) => setLoadDate(e.target.value)} required />
              </div>
            </div>
            <div>
              <label htmlFor="iw-note" className={w.label}>Note (optional)</label>
              <input
                id="iw-note"
                className={w.input}
                value={loadNote}
                onChange={(e) => setLoadNote(e.target.value)}
                placeholder={quickMode === 'bonus' ? 'e.g. weekly bonus' : 'e.g. batch ref'}
              />
            </div>
          </form>
        </WalletDialog>
      ) : null}

      {txDriver ? (
        <IndriveTransactionsDialog
          driverId={txDriver.id}
          driverName={txDriver.name}
          from={dateFrom}
          to={dateTo}
          periodWord={periodWord}
          credits={(recentQuery.data || []).filter((c) => c.driverId === txDriver.id)}
          creditsLoading={recentQuery.isLoading}
          canEdit={canEdit}
          onDelete={(c) => {
            const full = (recentQuery.data || []).find((x) => x.id === c.id);
            if (full) setDeletePending(full);
          }}
          onClose={() => setTxDriver(null)}
        />
      ) : null}
    </div>
  );
}

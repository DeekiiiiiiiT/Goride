/**
 * Business Finance → InDrive Wallet. Phone (below lg): Stitch file 13 screens 64–71 (period row, ⋯ sheets,
 * driver cards, bottom sheets). Desktop keeps its layout (docs/stitch/indrive-wallet-fleet-prompt.txt) with the new colours.
 * Who is short, each driver's two InDrive pots (main balance + bonus balance), top-ups, bonuses
 * and balance checks. Wallet funding only — not passenger cash.
 *
 * Two credit kinds, same screen:
 * - Fleet top-up (`InDrive Wallet Credit` → ledger `wallet_credit`) — fleet money out.
 * - InDrive bonus (`InDrive Wallet Bonus` → ledger `wallet_bonus`) — InDrive paid it, not the fleet.
 */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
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
  Info,
  Loader2,
  MoreHorizontal,
  MoreVertical,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  UserRound,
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
import { CardSkeleton } from '../reports/reportsUi';
import { useIsCompact } from '../ui/use-mobile';
import { StateEmpty, StateError, StateLoading, StateNoMatch } from '../business-finance/bfLook';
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
  SheetAction,
  StatusChip,
  WChip,
  WalletDialog,
  cx,
  firstName,
  headingFont,
  isShort,
  w,
  wDay,
  wj,
} from './indrive-wallet/walletUi';
import { personMatchesServiceLine } from '../../utils/vehicleServiceLines';
import { BarIcon, NotOnPhone, PhoneActions, PhoneFixed, PhoneFooter, PhoneHelp, PhoneSearch, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { PhoneRow, PhoneRowCard } from '../business-finance/PhoneRow';

/**
 * Business Finance page strip (phone only). Loaded on demand: its module pulls the app navigation,
 * which plain unit tests can't load, and it only shows when the page is given onNavigate.
 */
const BusinessFinanceStripLazy = lazy(() =>
  import('./settlements/settlementsLook').then((m) => ({ default: m.BusinessFinanceStrip })),
);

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
    <div className={cx(w.card, 'relative overflow-hidden p-6')}>
      <span className={cx('absolute inset-x-0 top-0 h-1', edge)} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <p className={cx('text-[15px] font-semibold', w.slate)}>{label}</p>
        <span className={cx('inline-flex h-10 w-10 items-center justify-center rounded-full', iconClass)}>{icon}</span>
      </div>
      <p className={cx('mt-1 text-[28px] font-extrabold leading-9 tracking-[-0.02em] tabular-nums', valueClass)} style={headingFont}>
        {value}
      </p>
      <p className={cx('mt-1 text-[13px]', helperClass ?? w.quiet)}>{helper}</p>
    </div>
  );
}

export function IndriveWalletCenterPage({
  initialDateFrom,
  initialDateTo,
  onBackToBusinessFinance,
  onPeriodHintConsumed,
  onNavigate,
}: {
  initialDateFrom?: string;
  initialDateTo?: string;
  onBackToBusinessFinance?: () => void;
  onPeriodHintConsumed?: () => void;
  /** Business Finance page strip on phones (shown only when given). */
  onNavigate?: (page: string) => void;
} = {}) {
  const { can } = usePermissions();
  /** Phone and tablet (under 1024px) use the phone parts; desktop keeps its layout. */
  const compact = useIsCompact();
  const onPhone = usePhoneFrame() !== null;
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
  /** Phone: name search, page ⋯ sheet, filter sheet, and the driver whose ⋯ sheet is open. */
  const [search, setSearch] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [cardMenu, setCardMenu] = useState<string | null>(null);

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

  const q = search.trim().toLowerCase();
  const shownRows = q ? sortedRows.filter((row) => row.name.toLowerCase().includes(q)) : sortedRows;
  const periodTag = !rangeReady ? 'Pick a week or a month.' : isThisWeek ? 'This week' : isThisMonth ? 'This month' : monthView ? 'Month' : 'Week';
  const bonusesLine = `Bonuses ${wj(fleetTotals.bonuses)} ${periodWord}`;
  const pendingRow = deletePending ? sortedRows.find((x) => x.driverId === deletePending.driverId) ?? null : null;
  const pendingBefore = deletePending && pendingRow?.summary
    ? deletePending.kind === 'bonus'
      ? pendingRow.summary.bonusBalance ?? 0
      : pendingRow.summary.balance ?? pendingRow.summary.estimatedBalance
    : null;
  const quickDriverName = loadDriverId ? driverNameById[loadDriverId] || '' : '';
  const quickAmt = parseFloat(loadAmount.replace(/,/g, ''));

  /** Week / Month switch + the last 12 periods (desktop drop-down and phone sheet). */
  const periodPicker = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#f3f2ff] p-1 dark:bg-slate-800" role="group" aria-label="Week or month">
        {(['week', 'month'] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={pickKind === k}
            className={cx(
              'min-h-[44px] rounded-xl text-[15px] font-semibold transition-colors',
              pickKind === k ? 'bg-[#4f46e5] text-[#ffffff] shadow-sm dark:bg-[#818cf8] dark:text-[#0b0b14]' : w.slate,
            )}
            onClick={() => setPickKind(k)}
          >
            {k === 'week' ? 'Week' : 'Month'}
          </button>
        ))}
      </div>
      <ul className="-mx-1 max-h-[420px] space-y-1 overflow-y-auto px-1 lg:max-h-[320px]">
        {periodOptions(pickKind).map((o, i) => {
          const on = o.from === dateFrom && o.to === dateTo;
          return (
            <li key={o.from}>
              <button
                type="button"
                aria-pressed={on}
                className={cx(
                  'flex min-h-[52px] w-full items-center justify-between gap-2 rounded-2xl px-4 text-left text-[15px] tabular-nums transition-colors lg:min-h-[44px]',
                  on ? 'bg-[#e0e7ff] font-semibold text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]' : 'hover:bg-[#f8f9fe] dark:hover:bg-slate-800',
                )}
                onClick={() => {
                  setDateFrom(o.from);
                  setDateTo(o.to);
                  setPickerOpen(false);
                }}
              >
                <span>{o.label}</span>
                {i === 0 ? <span className={cx('text-[13px]', w.quiet)}>{pickKind === 'week' ? 'This week' : 'This month'}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  const openPicker = () => {
    setPickKind(monthView ? 'month' : 'week');
    setPickerOpen(true);
  };

  const feesHelper = fleetTotals.feesFromBonus > 0.005 ? `${wj(fleetTotals.feesFromBonus)} paid by bonus` : 'From cash trips';
  const totalsBlocked = !rangeReady || summariesQuery.isError || driversQuery.isError;

  /** The driver list states, shared by phone and desktop. Null when there are rows to show. */
  const listState = !rangeReady ? (
    <StateEmpty icon="calendar_month" title="Pick a week or a month" message="Pick a valid date range to see each driver's InDrive wallet." />
  ) : summariesFirstLoad ? (
    <StateLoading label="Loading drivers…" />
  ) : summariesQuery.isError ? null : driversQuery.isError ? (
    <StateError
      title="Couldn't load drivers"
      message={driversQuery.error instanceof Error ? driversQuery.error.message : 'Check your connection and try again.'}
      onRetry={() => void driversQuery.refetch()}
    />
  ) : sortedRows.length === 0 ? (
    <StateEmpty icon="account_balance_wallet" title="No drivers yet" message="Add a driver and their InDrive wallet shows here." />
  ) : null;

  const balancesError =
    rangeReady && summariesQuery.isError ? (
      <StateError
        title="Couldn't load driver balances"
        message={summariesQuery.error instanceof Error ? summariesQuery.error.message : 'Check your connection and try again.'}
        onRetry={() => void summariesQuery.refetch()}
      />
    ) : null;

  const feesByBonusLine = (s: IndriveWalletSummary) =>
    (s.periodFeesFromBonus ?? 0) > 0.005 ? (
      <p className={cx('text-[13px]', w.teal)}>{`${wj(s.periodFeesFromBonus)} of InDrive's fees paid by bonus ${periodWord}`}</p>
    ) : null;

  /** Card header: avatar, name, chips. Tapping it opens the driver panel. */
  const cardHead = (row: DriverWalletRow, total: number, short: boolean) => (
    <button
      type="button"
      className="-m-1 flex items-start gap-3 rounded-2xl p-1 text-left hover:bg-[#f8f9fe] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4f46e5]/40 dark:hover:bg-slate-800"
      aria-label={`Open ${row.name}`}
      onClick={() => setPanelDriverId(row.driverId)}
    >
      <Avatar name={row.name} short={short} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-bold leading-6" style={headingFont}>{row.name}</span>
        <span className="mt-1 flex flex-wrap gap-1.5">
          <StatusChip total={total} />
          <CheckChip day={row.summary?.lastCheck?.day} />
        </span>
      </span>
    </button>
  );

  const cardTotal = (total: number, short: boolean) => (
    <div>
      <p className={cx('text-[14px]', w.slate)}>Total in InDrive</p>
      <p
        className={cx('text-[28px] font-bold leading-9 tracking-[-0.02em] tabular-nums', short && w.rose)}
        style={headingFont}
        data-testid="indrive-wallet-total"
      >
        {wj(total)}
      </p>
    </div>
  );

  const dialogs = (
    <>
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
          iconClass="bg-[#ffe4e6] text-[#e11d48] dark:bg-rose-950/50 dark:text-rose-300"
          onClose={() => {
            if (!deleting) setDeletePending(null);
          }}
          width={480}
          testId="indrive-wallet-delete-dialog"
          footer={
            <>
              <button type="button" className={w.btn} disabled={deleting} onClick={() => setDeletePending(null)}>
                Cancel
              </button>
              <button type="button" className={w.btnRedSolid} disabled={deleting} onClick={() => void confirmDelete()}>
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
          <div className={cx(w.panel, 'px-4 py-3 text-[15px] tabular-nums')}>
            {[
              wDay(deletePending.dayKey, true),
              deletePending.driverName,
              `${deletePending.kind === 'bonus' ? 'Bonus' : 'Top-up'} ${wj(deletePending.amount)}`,
              deletePending.note,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          <p className="mt-4 text-[15px] leading-[24px]">
            {deletePending.kind === 'bonus'
              ? `${firstName(deletePending.driverName)}'s bonus balance will go down by ${wj(deletePending.amount)} in Roam. Use this only if the bonus was logged by mistake.`
              : `${firstName(deletePending.driverName)}'s InDrive balance will go down by ${wj(deletePending.amount)} in Roam. Use this only if the top-up was logged by mistake.`}
          </p>
          {pendingBefore != null ? (
            <p className={cx('mt-3 rounded-2xl px-4 py-3 text-[15px] tabular-nums', deletePending.kind === 'bonus' ? 'bg-[#f0fdfa] dark:bg-[#042f2e]' : 'bg-[#f3f2ff] dark:bg-[#1e1b4b]/60')}>
              {deletePending.kind === 'bonus' ? 'Bonus balance now ' : 'InDrive balance now '}
              <b className="font-semibold">{wj(pendingBefore)}</b>
              {' → after this '}
              <b className={cx('font-semibold', pendingBefore - deletePending.amount < -0.005 ? w.rose : undefined)}>
                {wj(pendingBefore - deletePending.amount)}
              </b>
            </p>
          ) : null}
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
              <button type="button" className={w.btn} disabled={creditSubmitting} onClick={closeCreditDialog}>
                Cancel
              </button>
              <button
                type="submit"
                form="indrive-wallet-credit-form"
                className={creditTarget.mode === 'bonus' ? w.btnTealSolid : w.btnPrimary}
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
              <p className="flex gap-3 rounded-2xl border border-[#99f6e4] bg-[#f0fdfa] px-4 py-3 text-[15px] tabular-nums dark:border-[#115e59] dark:bg-[#042f2e]">
                <Info className={cx('mt-0.5 h-5 w-5 shrink-0', w.teal)} aria-hidden />
                <span>
                  Bonus balance now <b className="font-semibold">{wj(creditTarget.bonusBalance)}</b> → after this bonus{' '}
                  <b className={cx('font-semibold', w.teal)}>{wj(creditTarget.bonusBalance + creditPreview)}</b>
                </span>
              </p>
            ) : (
              <p className="flex gap-3 rounded-2xl border border-[#c7d2fe] bg-[#f3f2ff] px-4 py-3 text-[15px] tabular-nums dark:border-[#3730a3] dark:bg-[#1e1b4b]/60">
                <Info className={cx('mt-0.5 h-5 w-5 shrink-0', w.indigo)} aria-hidden />
                <span>
                  InDrive balance now <b className="font-semibold">{wj(creditTarget.balance)}</b> → after this top-up{' '}
                  <b className={cx('font-semibold', creditTarget.balance + creditPreview < -0.005 ? w.rose : w.emerald)}>
                    {wj(creditTarget.balance + creditPreview)}
                  </b>
                </span>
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
              <button type="button" className={w.btn} disabled={loadSubmitting} onClick={() => setQuickOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                form="iw-quick-form"
                className={quickMode === 'bonus' ? w.btnTealSolid : w.btnPrimary}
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
          <form id="iw-quick-form" onSubmit={(e) => void handleQuickLoad(e)} className="space-y-5">
            <KindToggle wide value={quickMode} onChange={setQuickMode} disabled={loadSubmitting} />
            <div>
              <label className={w.label}>Driver</label>
              <Select value={loadDriverId || undefined} onValueChange={setLoadDriverId}>
                <SelectTrigger className="h-[52px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-[#ffffff] px-4 text-[15px] md:h-12 dark:border-slate-600 dark:bg-slate-900">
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
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-4">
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
            {quickDriverName && Number.isFinite(quickAmt) && quickAmt > 0 ? (
              <p className={w.help}>
                {quickMode === 'bonus'
                  ? `This adds ${wj(quickAmt)} to ${firstName(quickDriverName)}'s bonus balance. InDrive paid it, not the fleet.`
                  : `This adds ${wj(quickAmt)} to ${firstName(quickDriverName)}'s InDrive balance. It is fleet money out, not a bonus.`}
              </p>
            ) : null}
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
    </>
  );

  /* ---------------- Phone (below lg): Stitch screens 64–71 ---------------- */
  if (compact) {
    const menuRow = cardMenu ? sortedRows.find((x) => x.driverId === cardMenu) ?? null : null;
    const noAccess = canEdit ? undefined : 'Ask the owner for access';
    return (
      <div className={cx(w.ink, 'space-y-5 pb-28 max-md:space-y-4 max-md:pb-0')} data-testid="indrive-wallet-page">
        {dialogs}

        {onNavigate ? (
          <Suspense fallback={null}>
            <BusinessFinanceStripLazy current="indrive-wallet" onNavigate={onNavigate} />
          </Suspense>
        ) : null}

        {/* Period row, quick top-up, search */}
        <section className="space-y-3 max-md:hidden">
          <PhoneFixed>
          <div className="flex items-center gap-2">
            <button type="button" className={w.round} aria-label={monthView ? 'Previous month' : 'Previous week'} disabled={!rangeReady} onClick={() => shiftWeek(-1)}>
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              className={cx(w.btn, 'min-w-0 flex-1 !px-3 tabular-nums')}
              data-testid="indrive-wallet-week-picker"
              onClick={openPicker}
            >
              <span className="truncate">{rangeReady ? rangeLabel(dateFrom, dateTo) : 'Pick the dates'}</span>
            </button>
            <button type="button" className={w.round} aria-label={monthView ? 'Next month' : 'Next week'} disabled={!rangeReady} onClick={() => shiftWeek(1)}>
              <ChevronRight className="h-5 w-5" />
            </button>
            <NotOnPhone><button type="button" className={w.square} aria-label="More actions" onClick={() => setMoreOpen(true)}>
              <MoreHorizontal className="h-5 w-5" />
            </button></NotOnPhone>
          </div>
          <NotOnPhone><WChip tone="grey">{periodTag}</WChip></NotOnPhone>
          </PhoneFixed>
          <PhoneActions order={5}>
            <BarIcon label="More actions" icon={MoreHorizontal} aria-haspopup="dialog" onClick={() => setMoreOpen(true)} />
          </PhoneActions>
          {canEdit ? (
            <PhoneFooter>
            <button type="button" className={cx(w.btnPrimary, 'w-full')} onClick={() => setQuickOpen(true)} data-testid="indrive-wallet-quick-open">
              <Plus className="h-5 w-5" />
              Quick top-up
            </button>
            </PhoneFooter>
          ) : null}
          <PhoneSearch value={search} onChange={setSearch} label="Search driver">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className={cx('pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2', w.quiet)} aria-hidden />
              <input
                type="search"
                aria-label="Search driver"
                placeholder="Search driver"
                className={cx(w.input, 'pl-12')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button type="button" className={w.square} aria-label="Filter drivers" onClick={() => setFilterOpen(true)}>
              <SlidersHorizontal className="h-5 w-5" />
            </button>
          </div>
          </PhoneSearch>
        </section>

        {balancesError}

        {/* Three number cards (Bonuses sits in the ⋯ sheet) */}
        {!totalsBlocked ? (
          <section className="space-y-2.5 max-md:hidden" aria-label="Totals">
            <PhoneStats
              items={[
                { label: 'Top-ups', value: summariesFirstLoad ? '…' : wj(fleetTotals.topUps) },
                { label: 'InDrive fees', value: summariesFirstLoad ? '…' : wj(fleetTotals.fees) },
                { label: 'Bonuses', value: summariesFirstLoad ? '…' : wj(fleetTotals.bonuses) },
                {
                  label: 'Short',
                  value: summariesFirstLoad ? '…' : `${fleetTotals.shortCount} of ${sortedRows.length}`,
                  tone: fleetTotals.shortCount > 0 ? 'bad' : undefined,
                },
              ]}
            >
            <div className="fit-3 grid grid-cols-3 gap-2.5">
              {summariesFirstLoad ? (
                Array.from({ length: 3 }).map((_, i) => <div key={i} className={cx(w.card, 'h-[104px] animate-pulse !rounded-2xl')} />)
              ) : (
                <>
                  <MiniStat label="Top-ups" labelClass={w.indigo} value={wj(fleetTotals.topUps)} helper={recentCounts?.loads != null ? plural(recentCounts.loads, 'top-up') : `Fleet money ${periodWord}`} />
                  <MiniStat label="InDrive fees" labelClass={w.slate} value={wj(fleetTotals.fees)} helper={feesHelper} helperClass={fleetTotals.feesFromBonus > 0.005 ? w.teal : undefined} />
                  <MiniStat
                    label="Drivers short"
                    labelClass={w.rose}
                    value={String(fleetTotals.shortCount)}
                    valueClass={fleetTotals.shortCount > 0 ? w.rose : undefined}
                    helper={`of ${plural(sortedRows.length, 'driver')}`}
                  />
                </>
              )}
            </div>
            </PhoneStats>
            {!summariesFirstLoad && sortedRows.length > 0 ? (
              <PhoneHelp>
              <p className={cx('text-[14px] leading-5', w.slate)}>
                {`${plural(sortedRows.length, 'driver')}. Lowest total first. Check balance to match what each driver's InDrive app shows.`}
              </p>
              </PhoneHelp>
            ) : null}
          </section>
        ) : null}

        {/* Driver cards */}
        <section className="space-y-4" aria-label="Drivers">
          {listState ??
            (balancesError ? null : shownRows.length === 0 ? (
              <div className={cx(w.card, 'p-2')}>
                <StateNoMatch message={`No driver matches "${search.trim()}".`} onClear={() => setSearch('')} />
              </div>
            ) : onPhone ? (
              <PhoneRowCard>
                {shownRows.map((row) => {
                  const total = (row.summary ?? EMPTY_SUMMARY).estimatedBalance;
                  const short = isShort(total);
                  const day = row.summary?.lastCheck?.day;
                  return (
                    <PhoneRow
                      key={row.driverId}
                      testId="indrive-wallet-driver-card"
                      lead={<Avatar name={row.name} short={short} size={40} />}
                      title={row.name}
                      sub={day ? `Checked ${wDay(day)}` : 'Never checked'}
                      value={<span data-testid="indrive-wallet-total">{wj(total)}</span>}
                      valueClass={short ? w.rose : undefined}
                      under={<StatusChip total={total} />}
                      openLabel={`Open ${row.name}`}
                      onOpen={() => setPanelDriverId(row.driverId)}
                      trail={
                        <button type="button" className="flex h-12 w-12 shrink-0 items-center justify-center text-[#475569]" aria-label={`More actions for ${row.name}`} aria-haspopup="dialog" onClick={() => setCardMenu(row.driverId)}>
                          <MoreVertical className="h-5 w-5" aria-hidden />
                        </button>
                      }
                    />
                  );
                })}
              </PhoneRowCard>
            ) : (
              shownRows.map((row) => {
                const s = row.summary ?? EMPTY_SUMMARY;
                const total = s.estimatedBalance;
                const short = isShort(total);
                return (
                  <article key={row.driverId} className={cx(w.card, 'relative space-y-4 overflow-hidden p-5')} data-testid="indrive-wallet-driver-card">
                    {cardHead(row, total, short)}
                    {cardTotal(total, short)}
                    <PotTiles balance={s.balance ?? total} bonus={s.bonusBalance ?? 0} />
                    <PotBar balance={s.balance ?? total} bonus={s.bonusBalance ?? 0} />
                    {feesByBonusLine(s)}
                    <div className="flex items-center gap-2.5">
                      <button type="button" className={cx(w.btnSolid, 'flex-1')} disabled={!canEdit} onClick={() => openCreditDialog(row, 'load')}>
                        Top up
                      </button>
                      <button type="button" className={w.square} aria-label={`More actions for ${row.name}`} onClick={() => setCardMenu(row.driverId)}>
                        <MoreHorizontal className="h-5 w-5" />
                      </button>
                    </div>
                  </article>
                );
              })
            ))}
        </section>

        {/* Period sheet */}
        {pickerOpen ? (
          <WalletDialog title="Period" onClose={() => setPickerOpen(false)} testId="indrive-wallet-period-menu">
            {periodPicker}
          </WalletDialog>
        ) : null}

        {/* Page ⋯ sheet */}
        {moreOpen ? (
          <WalletDialog title="More actions" onClose={() => setMoreOpen(false)} testId="indrive-wallet-more-sheet">
            <div className="space-y-2">
              <div className={cx(w.panel, 'flex items-center gap-3 px-4 py-3')}>
                <Gift className={cx('h-5 w-5 shrink-0', w.teal)} aria-hidden />
                <span className="text-[15px] tabular-nums">
                  {summariesFirstLoad || totalsBlocked ? 'Bonuses —' : bonusesLine}
                  {!summariesFirstLoad && !totalsBlocked && recentCounts?.bonuses != null ? (
                    <span className={cx('block text-[13px]', w.quiet)}>{`${plural(recentCounts.bonuses, 'bonus', 'bonuses')} from InDrive`}</span>
                  ) : null}
                </span>
              </div>
              <SheetAction
                icon={loadingSummaries || loadingRecent ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                label="Refresh"
                disabled={!rangeReady || loadingSummaries || loadingRecent}
                onClick={() => {
                  handleRefresh();
                  setMoreOpen(false);
                }}
              />
            </div>
          </WalletDialog>
        ) : null}

        {/* Search and filter sheet */}
        {filterOpen ? (
          <WalletDialog
            title="Search and filters"
            onClose={() => setFilterOpen(false)}
            testId="indrive-wallet-filter-sheet"
            footer={
              <>
                <button type="button" className={w.btn} onClick={() => setSearch('')}>
                  Reset
                </button>
                <button type="button" className={w.btnPrimary} onClick={() => setFilterOpen(false)}>
                  Done
                </button>
              </>
            }
          >
            <div className="space-y-5">
              <div>
                <label htmlFor="iw-filter-search" className={w.label}>Search driver</label>
                <input
                  id="iw-filter-search"
                  type="search"
                  className={w.input}
                  placeholder="Type a name"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div>
                <p className={w.label}>Period</p>
                <button
                  type="button"
                  className={cx(w.btn, 'w-full justify-start tabular-nums')}
                  onClick={() => {
                    setFilterOpen(false);
                    openPicker();
                  }}
                >
                  <CalendarDays className={cx('h-[18px] w-[18px]', w.indigo)} />
                  {rangeReady ? rangeLabel(dateFrom, dateTo) : 'Pick the dates'}
                </button>
              </div>
              <p className={cx(w.panel, 'px-4 py-3 text-[15px] tabular-nums')}>{summariesFirstLoad || totalsBlocked ? 'Bonuses —' : bonusesLine}</p>
            </div>
          </WalletDialog>
        ) : null}

        {/* Driver ⋯ sheet */}
        {menuRow ? (
          <WalletDialog title={menuRow.name} onClose={() => setCardMenu(null)} testId="indrive-wallet-driver-actions">
            <div className="space-y-2">
              {onPhone ? (
                <SheetAction
                  icon={<WalletCards className="h-4 w-4" />}
                  label="Top up"
                  tone="indigo"
                  hint={noAccess}
                  disabled={!canEdit}
                  onClick={() => {
                    setCardMenu(null);
                    openCreditDialog(menuRow, 'load');
                  }}
                />
              ) : null}
              <SheetAction
                icon={<Eye className="h-4 w-4" />}
                label="View transactions"
                onClick={() => {
                  setCardMenu(null);
                  setTxDriver({ id: menuRow.driverId, name: menuRow.name });
                }}
              />
              <SheetAction
                icon={<Gift className="h-4 w-4" />}
                label="Add bonus"
                tone="teal"
                hint={noAccess}
                disabled={!canEdit}
                onClick={() => {
                  setCardMenu(null);
                  openCreditDialog(menuRow, 'bonus');
                }}
              />
              <SheetAction
                icon={<Smartphone className="h-4 w-4" />}
                label="Check balance"
                hint={noAccess}
                disabled={!canEdit || !!menuRow.error}
                onClick={() => {
                  setCardMenu(null);
                  openCheck(menuRow);
                }}
              />
              <SheetAction
                icon={<UserRound className="h-4 w-4" />}
                label="Open driver details"
                onClick={() => {
                  setCardMenu(null);
                  setPanelDriverId(menuRow.driverId);
                }}
              />
            </div>
          </WalletDialog>
        ) : null}
      </div>
    );
  }

  /* ---------------- Desktop (lg and up): same layout, new colours ---------------- */
  return (
    <div className={cx(w.ink, 'space-y-8 pb-8')} data-testid="indrive-wallet-page">
      {dialogs}

      {/* Header */}
      <section className="space-y-5">
        {onBackToBusinessFinance ? (
          <nav className="flex items-center gap-2" aria-label="Breadcrumb">
            <button type="button" className={w.btn} onClick={onBackToBusinessFinance}>
              <ArrowLeft className="w-4 h-4" /> Business Finance
            </button>
            <span className={cx('text-[13px]', w.quiet)}>› InDrive Wallet</span>
          </nav>
        ) : null}

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className={cx('inline-flex w-12 h-12 rounded-2xl items-center justify-center shrink-0', w.indigoTile)}>
              <Wallet className="w-6 h-6" />
            </span>
            <div>
              <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em]" style={headingFont}>
                InDrive Wallet
              </h1>
              <p className={cx('mt-1 text-[15px] leading-[22px]', w.slate)}>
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
                  <button type="button" className={cx(w.btn, 'rounded-full tabular-nums')} data-testid="indrive-wallet-week-picker">
                    <CalendarDays className={cx('w-4 h-4', w.indigo)} />
                    {rangeReady ? rangeLabel(dateFrom, dateTo) : 'Pick the dates'}
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-[380px] max-w-[calc(100vw-32px)] rounded-[20px] border-[#eef0f6] p-4" data-testid="indrive-wallet-period-menu">
                  {periodPicker}
                </PopoverContent>
              </Popover>
              <button type="button" className={w.round} aria-label={monthView ? 'Previous month' : 'Previous week'} disabled={!rangeReady} onClick={() => shiftWeek(-1)}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button type="button" className={w.round} aria-label={monthView ? 'Next month' : 'Next week'} disabled={!rangeReady} onClick={() => shiftWeek(1)}>
                <ChevronRight className="w-4 h-4" />
              </button>
              <button type="button" className={w.btn} onClick={handleRefresh} disabled={!rangeReady || loadingSummaries || loadingRecent}>
                {loadingSummaries || loadingRecent ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Refresh
              </button>
              {canEdit ? (
                <button type="button" className={w.btnPrimary} onClick={() => setQuickOpen(true)} data-testid="indrive-wallet-quick-open">
                  <WalletCards className="h-4 w-4" />
                  Quick top-up
                </button>
              ) : null}
            </div>
            <p className={cx('text-[13px] lg:text-right', w.quiet)}>{periodTag}</p>
          </div>
        </div>
      </section>

      {balancesError}

      {/* Four number cards */}
      {!totalsBlocked ? (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-6" aria-label="Totals">
          {summariesFirstLoad ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className={cx(w.card, 'p-6')}>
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
                helper={feesHelper}
                helperClass={fleetTotals.feesFromBonus > 0.005 ? w.teal : undefined}
                icon={<ReceiptText className="w-5 h-5" />}
                iconClass="bg-[#f1f5f9] text-[#475569] dark:bg-slate-800 dark:text-slate-300"
                edge="bg-[#64748b]"
              />
              <StatCard
                label="Drivers short"
                value={String(fleetTotals.shortCount)}
                valueClass={fleetTotals.shortCount > 0 ? w.rose : undefined}
                helper={`of ${plural(sortedRows.length, 'driver')}`}
                icon={<AlertTriangle className="w-5 h-5" />}
                iconClass="bg-[#ffe4e6] text-[#e11d48] dark:bg-rose-950/50 dark:text-rose-300"
                edge="bg-[#e11d48]"
              />
            </>
          )}
        </section>
      ) : null}

      {/* Drivers */}
      <section className="space-y-4">
        <div>
          <h2 className="text-[24px] font-semibold leading-8 tracking-[-0.015em]" style={headingFont}>Drivers</h2>
          <p className={cx('text-[15px] leading-[22px]', w.slate)}>Lowest total first. Check balance to match what each driver's InDrive app shows.</p>
        </div>
        {listState ??
          (balancesError ? null : (
            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {sortedRows.map((row) => {
                const s = row.summary ?? EMPTY_SUMMARY;
                const total = s.estimatedBalance;
                const short = isShort(total);
                return (
                  <article key={row.driverId} className={cx(w.card, 'relative overflow-hidden p-6 flex flex-col gap-4')} data-testid="indrive-wallet-driver-card">
                    {short ? <span className="absolute inset-x-0 top-0 h-1 bg-[#e11d48]" aria-hidden="true" /> : null}
                    {cardHead(row, total, short)}
                    {cardTotal(total, short)}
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
                    {feesByBonusLine(s)}
                    <div className="grid grid-cols-3 gap-2 mt-auto">
                      <button type="button" className={cx(w.btnSolid, '!px-2')} disabled={!canEdit} onClick={() => openCreditDialog(row, 'load')}>
                        Top up
                      </button>
                      <button type="button" className={cx(w.btnTeal, '!px-2')} disabled={!canEdit} onClick={() => openCreditDialog(row, 'bonus')}>
                        Add bonus
                      </button>
                      <button
                        type="button"
                        className={cx(w.btn, '!px-2')}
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
          ))}
      </section>
    </div>
  );
}

/** Phone number card (three in a row). */
function MiniStat({
  label,
  labelClass,
  value,
  valueClass,
  helper,
  helperClass,
}: {
  label: string;
  labelClass: string;
  value: string;
  valueClass?: string;
  helper: string;
  helperClass?: string;
}) {
  return (
    <div className={cx(w.card, 'min-w-0 !rounded-2xl p-3')}>
      <p className={cx('text-[13px] font-semibold leading-[18px]', labelClass)}>{label}</p>
      <p className={cx('mt-1 text-[16px] font-extrabold leading-tight tabular-nums [overflow-wrap:anywhere]', valueClass)} style={headingFont}>
        {value}
      </p>
      <p className={cx('mt-1 text-[12px] leading-4', helperClass ?? w.quiet)}>{helper}</p>
    </div>
  );
}

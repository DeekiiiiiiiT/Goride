import React, { useMemo, useState } from 'react';
import {
  ArrowLeft, Ban, Car, Check, ChevronRight, Clock, Download, History, Link as LinkIcon, Milestone, MoreHorizontal,
  Pencil, ReceiptText, RefreshCw, RotateCcw, Search, SlidersHorizontal, Unlink, Wallet,
} from 'lucide-react';
import { TollTag } from '../../types/vehicle';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { PhoneActionSheet } from '../drivers/look/PhoneActionSheet';
import { btn, Chip, headingFont, inputCls, labelCls, MaskedTag, SCard, splitCarName, TollPopup } from './tollLook';
import { dayLabel as pulledDayLabel } from './ttagPull/ttagPullFormat';
import { isTollReadAccessRefusal, TOLL_V2_NO_ACCESS_MESSAGE } from '../fleet-financials/recon/tolls-v2/tollV2ReadAccess';
import { useTagActivity } from './tagDetail/useTagActivity';
import {
  activityCsv, customRangeProblem, dayLabel, filterTx, groupByDay, jmdMinor, mergeActivity, rangeDates, rangeLabel,
  whoPaysCounts, type TagRange, type TagTx, type TxKindFilter, type WhoPaysFilter,
} from './tagDetail/tagActivityModel';
import { DriverMark, KindCircle, TxAmount, TxChip, TxDetail, txSubline, txTitle } from './tagDetail/TagTxParts';
import { BarIcon, PhoneActions, PhoneFixed, PhoneSearch, PhoneTitle } from '../phone/PhoneFrame';
import { usePhoneSections } from '../phone/PhoneSections';
import { PhoneStats } from '../phone/PhoneStats';
import { PhoneRow } from '../settings/PhoneRow';

/**
 * One toll tag, like a small prepaid wallet: its T-Tag balance, what went on and off it in the chosen dates
 * (tolls out; top-ups and rebates in), one list of every transaction, and which car it was in.
 * Stitch: docs/stitch/tag-detail-fleet-{web,phone}-prompt.txt.
 */
export type TagPullInfo = {
  providerBalance: number | null;
  providerBalanceDate: string | null;
  pulledUpTo: string | null;
};

export type TagPullControl = {
  show: boolean;
  canPull: boolean;
  busy: boolean;
  reason: string | null;
  onPull: () => void;
};

interface TollTagDetailProps {
  tag: TollTag;
  onBack: () => void;
  onRequestAssign?: () => void;
  onUnassign?: () => void;
  onEdit?: () => void;
  onRetire?: () => void;
  pulled?: TagPullInfo | null;
  pull?: TagPullControl | null;
  onOpenWeek?: (weekKey: string | null, step: 'tolls' | 'tag_account') => void;
  /** Today, for tests. */
  now?: Date;
}

const statusTone: Record<string, 'emerald' | 'amber' | 'rose' | 'neutral'> = {
  Active: 'emerald',
  Inactive: 'rose',
  Lost: 'rose',
  Damaged: 'amber',
  Retired: 'neutral',
};

const RANGES: Array<{ key: TagRange; label: string }> = [
  { key: 'this_week', label: 'This week' },
  { key: 'last_week', label: 'Last week' },
  { key: 'this_month', label: 'This month' },
  { key: 'custom', label: 'Pick dates' },
];

const JA = 'America/Jamaica';

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: JA }).format(d).replace(',', '');
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: JA }).format(d);
  return `${day}, ${time}`;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: JA }).format(d);
}

function isTtagProvider(provider: string): boolean {
  return provider.replace(/[^a-z]/gi, '').toLowerCase() === 'ttag';
}

function NumberCard({ icon, value, label, helper, accent }: { icon: React.ReactNode; value: string; label: string; helper?: string; accent?: boolean }) {
  return (
    <div className="rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-6 dark:border-slate-800 dark:bg-slate-900">
      {icon}
      <p
        className={cn(
          'mt-4 text-[22px] font-extrabold leading-tight tabular-nums md:text-[28px]',
          accent
            ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] bg-clip-text text-transparent'
            : value.startsWith('+') ? 'text-[#047857] dark:text-emerald-300' : 'text-[#0b1026] dark:text-slate-50',
        )}
        style={headingFont}
      >
        {value}
      </p>
      <p className="mt-1 text-[13px] font-semibold text-[#0b1026] md:text-[15px] dark:text-slate-100">{label}</p>
      {helper ? <p className="hidden text-[13px] text-[#64748b] md:block dark:text-slate-400">{helper}</p> : null}
    </div>
  );
}

function Circle({ tone, children }: { tone: 'slate' | 'violet' | 'emerald' | 'indigo'; children: React.ReactNode }) {
  const look = {
    slate: 'bg-[#f1f5f9] text-[#475569] dark:bg-slate-800 dark:text-slate-300',
    violet: 'bg-[#ede9fe] text-[#6d28d9] dark:bg-violet-950/60 dark:text-violet-300',
    emerald: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300',
    indigo: 'bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-300',
  }[tone];
  return <span aria-hidden className={cn('inline-flex h-10 w-10 items-center justify-center rounded-full', look)}>{children}</span>;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function EmptyBox({ icon, title, children }: { icon?: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl bg-[#f5f6fe] px-6 py-10 text-center dark:bg-slate-800/60">
      {icon ? <span aria-hidden className="mb-3 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">{icon}</span> : null}
      <p className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">{title}</p>
      {children}
    </div>
  );
}

export function TollTagDetail({
  tag, onBack, onRequestAssign, onUnassign, onEdit, onRetire, pulled, pull, onOpenWeek, now,
}: TollTagDetailProps) {
  const phone = useIsMobile();
  const parts = usePhoneSections('Tag', [
    { id: 'transactions', label: 'Transactions' },
    { id: 'cars', label: 'Car history' },
    { id: 'about', label: 'About' },
  ] as const);
  const today = useMemo(() => now ?? new Date(), [now]);
  const [range, setRange] = useState<TagRange>('last_week');
  const [custom, setCustom] = useState<{ from: string; to: string } | undefined>(undefined);
  const [pickOpen, setPickOpen] = useState(false);
  const [pickFrom, setPickFrom] = useState('');
  const [pickTo, setPickTo] = useState('');
  const [kind, setKind] = useState<TxKindFilter>('all');
  const [who, setWho] = useState<WhoPaysFilter[]>([]);
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [draftKind, setDraftKind] = useState<TxKindFilter>('all');
  const [draftWho, setDraftWho] = useState<WhoPaysFilter[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openTx, setOpenTx] = useState<TagTx | null>(null);

  const dates = rangeDates(range, today, custom);
  const activity = useTagActivity(tag.tagNumber, dates.from, dates.to);
  const all = useMemo(() => (activity.data ? mergeActivity(activity.data) : []), [activity.data]);
  const shown = useMemo(() => filterTx(all, kind, who, search), [all, kind, who, search]);
  const groups = useMemo(() => groupByDay(shown), [shown]);
  const totals = activity.data?.totals;
  const counts = whoPaysCounts(all);

  const { plate, car } = splitCarName(tag.assignedVehicleName);
  const ttag = isTtagProvider(tag.provider);
  const balance = pulled?.providerBalance ?? tag.providerBalance ?? null;
  const balanceAt = pulled?.providerBalanceDate ?? tag.providerBalanceDate ?? null;
  const history = [...(tag.assignmentHistory ?? [])].sort(
    (a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime(),
  );
  const current = history.find((h) => !h.unassignedAt);
  const latestToll = all.find((tx): tx is Extract<TagTx, { kind: 'toll' }> => tx.kind === 'toll' && Boolean(tx.toll.driverName));
  const currentDriver = tag.assignedVehicleId ? latestToll?.toll.driverName ?? null : null;

  const pickRange = (next: TagRange) => {
    if (next === 'custom') {
      setPickFrom(custom?.from ?? dates.from);
      setPickTo(custom?.to ?? dates.to);
      setPickOpen(true);
      return;
    }
    setRange(next);
  };
  const pickProblem = pickOpen ? customRangeProblem(pickFrom, pickTo, today) : null;

  const exportCsv = () => {
    const csv = activityCsv(shown, tag.tagNumber);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tag-${tag.tagNumber.slice(-4)}-${dates.from}-to-${dates.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const kindChips: Array<{ key: TxKindFilter; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'toll', label: `Tolls ${totals?.tollsCount ?? 0}` },
    ...(ttag ? [{ key: 'rebate' as TxKindFilter, label: `Rebates ${totals?.rebatesCount ?? 0}` }] : []),
    { key: 'topup', label: `Top-ups ${totals?.topupsCount ?? 0}` },
  ];
  const whoChips: Array<{ key: WhoPaysFilter; label: string }> = [
    { key: 'driver', label: `Driver pays ${counts.driver}` },
    { key: 'fleet', label: `Fleet pays ${counts.fleet}` },
    { key: 'platform', label: `Platform pays back ${counts.platform}` },
    { key: 'open', label: `Not checked yet ${counts.open}` },
    ...(counts.split ? [{ key: 'split' as WhoPaysFilter, label: `Split ${counts.split}` }] : []),
  ];
  const draftShown = filterTx(all, draftKind, draftWho, search).length;
  const filtersOn = kind !== 'all' || who.length > 0;
  const clearFilters = () => { setKind('all'); setWho([]); setSearch(''); };

  const headerChips = (
    <div className="flex flex-wrap items-center gap-2">
      <Chip tone={statusTone[tag.status] ?? 'neutral'}>{tag.status}</Chip>
      {tag.assignedVehicleId ? (
        <span className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#e9ecf5] bg-white px-3 text-[14px] text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          <Car className="h-4 w-4 text-[#475569]" aria-hidden />
          {plate ? <strong className="font-bold">{plate}</strong> : null}
          {car ? <span className="text-[#475569] dark:text-slate-300">{car}</span> : null}
          {!plate && !car ? 'Linked car' : null}
        </span>
      ) : (
        <Chip tone="neutral">No car</Chip>
      )}
      {currentDriver ? (
        <span className="inline-flex h-9 items-center rounded-full border border-[#e9ecf5] bg-white pl-1 pr-3 text-[14px] font-semibold text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          <DriverMark name={currentDriver} />
        </span>
      ) : null}
    </div>
  );

  const showPull = Boolean(pull?.show && ttag);
  const pullButton = showPull && pull ? (
    <div className="flex flex-col items-end">
      <button
        type="button"
        disabled={!pull.canPull || pull.busy}
        onClick={pull.onPull}
        className="inline-flex h-12 items-center justify-center gap-2 rounded-[14px] bg-white px-5 text-[15px] font-semibold text-[#4338ca] shadow-[0_10px_24px_-12px_rgba(15,23,42,0.4)] hover:bg-[#f8f9fe] disabled:cursor-not-allowed disabled:bg-white/70 disabled:text-[#64748b]"
      >
        <RefreshCw className={cn('h-4 w-4', pull.busy && 'animate-spin')} aria-hidden />
        {pull.busy ? 'Checking…' : 'Pull from T-Tag'}
      </button>
      {!pull.canPull && pull.reason ? <p className="mt-1.5 max-w-[260px] text-right text-[12px] text-white/90">{pull.reason}</p> : null}
    </div>
  ) : null;

  const pulledPill = ttag && pulled?.pulledUpTo ? (
    <span className="inline-flex h-12 items-center gap-2 rounded-full bg-white/15 px-4 text-[14px] font-semibold">
      <RefreshCw className="h-4 w-4" aria-hidden />
      Pulled up to {pulledDayLabel(pulled.pulledUpTo)}
    </span>
  ) : null;

  const wallet = (
    <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] p-6 text-white shadow-[0_24px_48px_-20px_rgba(79,70,229,0.55)] md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-white/90">{ttag ? 'T-Tag balance' : `${tag.provider} balance`}</p>
          {balance != null ? (
            <>
              <p className="mt-1 text-[40px] font-extrabold leading-none tracking-tight tabular-nums md:text-[48px]" style={headingFont}>
                {jmdMinor(Math.round(balance * 100))}
              </p>
              {balanceAt ? <p className="mt-2 text-[13px] text-white/85">as of {when(balanceAt)}</p> : null}
            </>
          ) : (
            <p className="mt-2 text-[22px] font-bold" style={headingFont}>{ttag ? 'Not pulled yet' : 'Not known yet'}</p>
          )}
        </div>
        <div className="flex items-start gap-3">
          {pulledPill}
          {pullButton}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-x-8 gap-y-1 border-t border-white/20 pt-4 text-[13px] text-white/90">
        {tag.dateAdded ? <span>Added {shortDate(tag.dateAdded)}</span> : null}
        <span>Provider {tag.provider}</span>
        {current ? <span>In {splitCarName(current.vehicleName).plate || current.vehicleName} since {shortDate(current.assignedAt)}</span> : null}
      </div>
    </section>
  );

  const rangeRow = (
    <div className={cn(!phone && 'flex flex-wrap items-center gap-6')}>
      <div role="tablist" aria-label="Dates" className={cn('flex items-center gap-1 rounded-full bg-[#eef0fb] p-1 dark:bg-slate-800', !phone && 'w-fit')}>
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            role="tab"
            aria-selected={range === r.key}
            onClick={() => pickRange(r.key)}
            className={cn(
              'whitespace-nowrap rounded-full', phone ? 'h-12 flex-1 px-1 text-[13px]' : 'h-11 shrink-0 px-4 text-[14px]',
              ' font-semibold text-[#475569] dark:text-slate-300',
              range === r.key && 'bg-white font-bold text-[#0b1026] shadow-[0_6px_16px_-8px_rgba(15,23,42,0.35)] dark:bg-slate-900 dark:text-slate-50',
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      {!phone ? <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{rangeLabel(dates.from, dates.to)}</p> : null}
    </div>
  );

  const numbers = totals ? (
    <div className={cn('grid grid-cols-2 gap-3 md:gap-6', ttag ? 'lg:grid-cols-4' : 'lg:grid-cols-2')}>
      <NumberCard
        icon={<Circle tone="slate"><Milestone className="h-[18px] w-[18px]" /></Circle>}
        value={jmdMinor(totals.tollsMinor, totals.tollsMinor ? '-' : '')}
        label="Tolls"
        helper={plural(totals.tollsCount, 'toll', 'tolls')}
      />
      {ttag ? (
        <NumberCard
          icon={<Circle tone="violet"><RotateCcw className="h-[18px] w-[18px]" /></Circle>}
          value={jmdMinor(totals.rebatesMinor, totals.rebatesMinor ? '+' : '')}
          label="Rebates"
          helper={plural(totals.rebatesCount, 'rebate', 'rebates')}
        />
      ) : null}
      <NumberCard
        icon={<Circle tone="emerald"><Wallet className="h-[18px] w-[18px]" /></Circle>}
        value={jmdMinor(totals.topupsMinor, totals.topupsMinor ? '+' : '')}
        label="Top-ups"
        helper={plural(totals.topupsCount, 'top-up', 'top-ups')}
      />
      {ttag ? (
        <NumberCard
          accent
          icon={<Circle tone="indigo"><ReceiptText className="h-[18px] w-[18px]" /></Circle>}
          value={jmdMinor(Math.max(0, totals.tollsMinor - totals.rebatesMinor))}
          label="Toll cost after rebates"
          helper="What the tolls really cost"
        />
      ) : null}
    </div>
  ) : activity.isLoading ? (
    <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4" aria-hidden>
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-[150px] animate-pulse rounded-[24px] bg-white dark:bg-slate-900" />)}
    </div>
  ) : null;

  const refused = activity.error ? isTollReadAccessRefusal(activity.error) : false;
  const listBody = activity.isLoading ? (
    <div className="space-y-3" aria-busy="true" aria-label="Loading transactions">
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-[72px] animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800" />)}
    </div>
  ) : activity.error ? (
    <EmptyBox title={refused ? TOLL_V2_NO_ACCESS_MESSAGE : "Couldn't load this tag's transactions."}>
      {!refused ? <button type="button" className={cn(btn.secondary, 'mt-4')} onClick={() => void activity.refetch()}>Try again</button> : null}
    </EmptyBox>
  ) : all.length === 0 ? (
    <EmptyBox icon={<ReceiptText className="h-6 w-6" />} title="Nothing on this tag in these dates." />
  ) : shown.length === 0 ? (
    <EmptyBox title="No transactions match.">
      <button type="button" className={cn(btn.secondary, 'mt-4')} onClick={clearFilters}>Clear filters</button>
    </EmptyBox>
  ) : (
    <div className={phone ? 'space-y-4' : 'space-y-2'}>
      {groups.map((g) => (
        <div key={g.day}>
          <p className="mb-2 mt-2 text-[13px] font-semibold text-[#64748b] dark:text-slate-400">{dayLabel(g.day)}</p>
          <ul className={phone ? 'space-y-2' : 'divide-y divide-[#eef0f6] dark:divide-slate-800'}>
            {g.items.map((tx) => (
              <li key={`${tx.kind}-${tx.id}`}>
                <button
                  type="button"
                  onClick={() => setOpenTx(tx)}
                  className={cn(
                    'flex w-full items-center gap-3 text-left',
                    phone
                      ? 'min-h-[72px] rounded-[20px] border border-[#eef0f6] bg-white px-4 py-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.35)] dark:border-slate-800 dark:bg-slate-900'
                      : 'min-h-[76px] rounded-2xl px-2 py-3 hover:bg-[#f8f9fe] dark:hover:bg-slate-800/60',
                  )}
                >
                  <KindCircle kind={tx.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{txTitle(tx)}</span>
                    <span className="block truncate text-[13px] text-[#64748b] dark:text-slate-400">{txSubline(tx, { driver: !phone })}</span>
                  </span>
                  {phone ? (
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <TxAmount tx={tx} className="text-[17px]" />
                      <TxChip tx={tx} />
                    </span>
                  ) : (
                    <>
                      <TxChip tx={tx} />
                      <TxAmount tx={tx} className="w-[110px] text-right text-[17px]" />
                      <ChevronRight className="h-5 w-5 shrink-0 text-[#94a3b8]" aria-hidden />
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!phone ? <p className="mt-4 border-t border-[#eef0f6] pt-4 text-[13px] text-[#64748b] dark:border-slate-800 dark:text-slate-400">{shown.length} of {all.length}</p> : null}
    </div>
  );

  const searchBox = (
    <label className="relative block w-[280px]">
      <span className="sr-only">Search plaza or driver</span>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" aria-hidden />
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search plaza or driver"
        className={cn(inputCls, 'pl-11')}
      />
    </label>
  );

  const transactions = (
    <SCard>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-[17px] font-bold text-[#0b1026] md:text-[22px] dark:text-slate-50" style={headingFont}>Transactions</h2>
          {activity.data ? <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[13px] font-semibold text-[#334155] dark:bg-slate-800 dark:text-slate-200">{all.length}</span> : null}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {kindChips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={kind === c.key}
              onClick={() => setKind(c.key)}
              className={cn(
                'h-11 rounded-full px-4 text-[14px] font-semibold',
                kind === c.key ? 'bg-gradient-to-r from-[#4f46e5] to-[#6366f1] text-white' : 'bg-[#f1f3fd] text-[#334155] hover:bg-[#e8ebfb] dark:bg-slate-800 dark:text-slate-200',
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {searchBox}
          <button type="button" className={btn.secondary} onClick={exportCsv} disabled={!shown.length}>
            <Download className="h-4 w-4" aria-hidden />
            Export CSV
          </button>
        </div>
      </div>
      <div className="mt-4">{listBody}</div>
    </SCard>
  );

  const carHistory = (
    <SCard>
      {!phone ? <h2 className="mb-4 text-[17px] font-bold text-[#0b1026] md:text-[22px] dark:text-slate-50" style={headingFont}>Car history</h2> : null}
      {history.length > 0 ? (
        <ol className="relative space-y-6 pl-9">
          <span aria-hidden className="absolute bottom-2 left-[9px] top-2 w-px bg-[#e9ecf5] dark:bg-slate-700" />
          {history.map((entry) => {
            const isCurrent = !entry.unassignedAt;
            const name = splitCarName(entry.vehicleName).plate || entry.vehicleName;
            return (
              <li key={`${entry.vehicleId}-${entry.assignedAt}`} className="relative">
                <span aria-hidden className={cn('absolute -left-9 top-1 h-5 w-5 rounded-full border-2', isCurrent ? 'border-[#059669] bg-[#059669]' : 'border-[#cbd5e1] bg-white dark:bg-slate-900')} />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[16px] font-semibold text-[#0b1026] dark:text-slate-50">In {name}</span>
                  {isCurrent ? <Chip tone="emerald">Current</Chip> : null}
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-[14px] text-[#475569] dark:text-slate-300">
                  <Clock className="h-4 w-4" aria-hidden />
                  {entry.unassignedAt ? `${when(entry.assignedAt)} – ${when(entry.unassignedAt)}` : `Since ${when(entry.assignedAt)}`}
                </p>
              </li>
            );
          })}
        </ol>
      ) : (
        <EmptyBox icon={<History className="h-6 w-6" />} title="Not in a car yet" />
      )}
    </SCard>
  );

  const backButton = (
    <button
      type="button"
      onClick={onBack}
      aria-label="Back to Tag Inventory"
      className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#eef0f6] bg-white text-[#0b1026] shadow-[0_10px_24px_-12px_rgba(79,70,229,0.35)] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <ArrowLeft className="h-5 w-5" aria-hidden />
    </button>
  );

  const title = (
    <h1 className="truncate text-[22px] font-extrabold leading-tight tracking-tight text-[#0b1026] md:text-[36px] dark:text-white" style={headingFont}>
      {tag.provider} <MaskedTag tagNumber={tag.tagNumber} />
    </h1>
  );

  const phoneActions = [
    ...(showPull && pull ? [{ key: 'pull', label: 'Pull from T-Tag', icon: <RefreshCw className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', disabled: !pull.canPull || pull.busy, onSelect: pull.onPull }] : []),
    ...(tag.assignedVehicleId && onUnassign
      ? [{ key: 'unassign', label: 'Unassign', icon: <Unlink className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', onSelect: onUnassign }]
      : !tag.assignedVehicleId && onRequestAssign
        ? [{ key: 'assign', label: 'Assign to a car', icon: <LinkIcon className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', onSelect: onRequestAssign }]
        : []),
    ...(onEdit ? [{ key: 'edit', label: 'Edit tag', icon: <Pencil className="h-5 w-5" />, tint: 'bg-slate-100 text-slate-700', onSelect: onEdit }] : []),
    ...(onRetire ? [{ key: 'retire', label: 'Retire tag', icon: <Ban className="h-5 w-5" />, danger: true, groupStart: true as const, onSelect: onRetire }] : []),
  ];

  const moneyOr = (minor: number | undefined, sign: (n: number) => string = () => '') => (minor == null ? '—' : jmdMinor(minor, sign(minor) as '' | '+' | '-'));
  const phonePage = (
    <>
      {/* The same words as the heading on wider screens: provider and the last 4 digits. */}
      <PhoneTitle title={`${tag.provider} •••• ${tag.tagNumber.slice(-4)}`} onBack={onBack} level={1} />
      {parts.strip}
      {parts.show('transactions') ? (
        <>
          <PhoneSearch value={search} onChange={setSearch} label="Search plaza or driver" />
          <PhoneActions order={5}>
            <BarIcon
              label="Filter transactions"
              icon={SlidersHorizontal}
              dot={filtersOn}
              aria-haspopup="dialog"
              onClick={() => { setDraftKind(kind); setDraftWho(who); setFilterOpen(true); }}
            />
          </PhoneActions>
          <PhoneFixed order={7}>{rangeRow}</PhoneFixed>
          <PhoneStats
            label="Tag money"
            items={[
              { label: 'Balance', value: balance != null ? jmdMinor(Math.round(balance * 100)) : '—' },
              { label: 'Tolls', value: moneyOr(totals?.tollsMinor, (n) => (n ? '-' : '')) },
              ttag
                ? { label: 'After rebates', value: totals ? jmdMinor(Math.max(0, totals.tollsMinor - totals.rebatesMinor)) : '—', tone: 'brand' }
                : { label: 'Top-ups', value: moneyOr(totals?.topupsMinor, (n) => (n ? '+' : '')), tone: totals?.topupsMinor ? 'good' : undefined },
            ]}
          />
          <p className="mb-2 text-[13px] font-semibold text-[#475569]">
            {rangeLabel(dates.from, dates.to)}
            {all.length ? ` · ${shown.length} of ${all.length}` : ''}
          </p>
          {listBody}
        </>
      ) : null}
      {phoneActions.length ? (
        <PhoneActions order={6}>
          <BarIcon label="More tag actions" icon={MoreHorizontal} aria-haspopup="dialog" onClick={() => setMenuOpen(true)} />
        </PhoneActions>
      ) : null}
      {parts.show('cars') ? carHistory : null}
      {parts.show('about') ? (
        <div className="space-y-2.5">
          <PhoneRow title="Status" value={<Chip tone={statusTone[tag.status] ?? 'neutral'}>{tag.status}</Chip>} />
          <PhoneRow title="Car" sub={current ? `Since ${shortDate(current.assignedAt)}` : undefined} value={plate || car || (tag.assignedVehicleId ? 'Linked car' : 'No car')} />
          {currentDriver ? <PhoneRow title="Driver" value={currentDriver} /> : null}
          <PhoneRow
            title={ttag ? 'T-Tag balance' : `${tag.provider} balance`}
            sub={balance != null && balanceAt ? `As of ${when(balanceAt)}` : undefined}
            value={balance != null ? jmdMinor(Math.round(balance * 100)) : ttag ? 'Not pulled yet' : 'Not known yet'}
          />
          {ttag ? <PhoneRow title="Rebates" sub={rangeLabel(dates.from, dates.to)} value={moneyOr(totals?.rebatesMinor, (n) => (n ? '+' : ''))} /> : null}
          <PhoneRow title="Top-ups" sub={rangeLabel(dates.from, dates.to)} value={moneyOr(totals?.topupsMinor, (n) => (n ? '+' : ''))} />
          {ttag && pulled?.pulledUpTo ? <PhoneRow title="Pulled up to" value={pulledDayLabel(pulled.pulledUpTo)} /> : null}
          {showPull && pull && !pull.canPull && pull.reason ? <PhoneRow title="Pull from T-Tag" sub={pull.reason} /> : null}
          {tag.dateAdded ? <PhoneRow title="Added" value={shortDate(tag.dateAdded)} /> : null}
        </div>
      ) : null}
    </>
  );

  return (
    <div className="space-y-6 max-md:space-y-0 max-md:pb-2">
      {phone ? phonePage : (
        <>
        <header className="flex items-start gap-4">
          {backButton}
          <div className="min-w-0 flex-1 space-y-3">
            {title}
            {headerChips}
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {tag.assignedVehicleId && onUnassign ? (
              <button type="button" className={btn.secondary} onClick={onUnassign}>Unassign</button>
            ) : !tag.assignedVehicleId && onRequestAssign ? (
              <button type="button" className={btn.primary} onClick={onRequestAssign}>
                <LinkIcon className="h-4 w-4" aria-hidden />
                Assign to a car
              </button>
            ) : null}
            {onEdit ? (
              <button type="button" aria-label="Edit tag" title="Edit tag" className={cn(btn.secondary, 'w-12 px-0')} onClick={onEdit}>
                <Pencil className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
            {onRetire ? (
              <button type="button" aria-label="Retire tag" title="Retire tag" className={cn(btn.danger, 'w-12 px-0')} onClick={onRetire}>
                <Ban className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </header>
        {wallet}
        {rangeRow}
        {numbers}
        {transactions}
        {carHistory}
        </>
      )}

      <TxDetail
        tx={openTx}
        open={openTx != null}
        onOpenChange={(o) => { if (!o) setOpenTx(null); }}
        phone={phone}
        tagNumber={tag.tagNumber}
        provider={tag.provider}
        carLabel={tag.assignedVehicleName || null}
        onOpenWeek={onOpenWeek}
      />

      <TollPopup
        open={pickOpen}
        onOpenChange={setPickOpen}
        title="Pick dates"
        description="Up to 93 days."
        footer={(
          <>
            <button type="button" className={cn(btn.secondary, phone && 'w-full')} onClick={() => setPickOpen(false)}>Cancel</button>
            <button
              type="button"
              className={cn(btn.primary, phone && 'w-full')}
              disabled={pickProblem != null}
              onClick={() => { setCustom({ from: pickFrom, to: pickTo }); setRange('custom'); setPickOpen(false); }}
            >
              Show these dates
            </button>
          </>
        )}
      >
        <div className="grid grid-cols-2 gap-4">
          <label>
            <span className={labelCls}>From</span>
            <input type="date" className={inputCls} value={pickFrom} onChange={(e) => setPickFrom(e.target.value)} />
          </label>
          <label>
            <span className={labelCls}>To</span>
            <input type="date" className={inputCls} value={pickTo} onChange={(e) => setPickTo(e.target.value)} />
          </label>
        </div>
        {pickProblem ? <p role="alert" className="mt-3 text-[13px] text-[#be123c]">{pickProblem}</p> : null}
      </TollPopup>

      {phone ? (
        <TollPopup
          open={filterOpen}
          onOpenChange={setFilterOpen}
          title="Filter"
          footer={(
            <>
              <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => { exportCsv(); setFilterOpen(false); }} disabled={!shown.length}>
                <Download className="h-4 w-4" aria-hidden />
                Export CSV
              </button>
              <button type="button" className={cn(btn.primary, 'w-full')} onClick={() => { setKind(draftKind); setWho(draftWho); setFilterOpen(false); }}>
                Show {plural(draftShown, 'transaction', 'transactions')}
              </button>
            </>
          )}
        >
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Show</p>
            <button type="button" className={cn(btn.secondary, 'h-11 px-4')} onClick={() => { setDraftKind('all'); setDraftWho([]); }}>Clear</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {kindChips.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={draftKind === c.key}
                onClick={() => setDraftKind(c.key)}
                className={cn(
                  'inline-flex h-12 items-center justify-center gap-2 rounded-[14px] border-[1.5px] text-[15px] font-semibold',
                  draftKind === c.key ? 'border-transparent bg-[#e0e7ff] text-[#4338ca]' : 'border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
                )}
              >
                {draftKind === c.key ? <Check className="h-4 w-4" aria-hidden /> : null}
                {c.label}
              </button>
            ))}
          </div>
          <p className="mb-3 mt-6 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Who pays</p>
          <div className="flex flex-wrap gap-3">
            {whoChips.map((c) => {
              const on = draftWho.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDraftWho(on ? draftWho.filter((w) => w !== c.key) : [...draftWho, c.key])}
                  className={cn(
                    'inline-flex h-12 items-center gap-2 rounded-[14px] border-[1.5px] px-4 text-[15px] font-semibold',
                    on ? 'border-transparent bg-[#e0e7ff] text-[#4338ca]' : 'border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
                  )}
                >
                  {on ? <Check className="h-4 w-4" aria-hidden /> : null}
                  {c.label}
                </button>
              );
            })}
          </div>
        </TollPopup>
      ) : null}

      {phone ? (
        <PhoneActionSheet open={menuOpen} onOpenChange={setMenuOpen} title={`${tag.provider} ••••${tag.tagNumber.slice(-4)}`} actions={phoneActions} />
      ) : null}
    </div>
  );
}

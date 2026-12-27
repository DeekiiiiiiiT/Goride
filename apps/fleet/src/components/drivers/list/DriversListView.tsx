/**
 * Drivers list — new look (Stitch: docs/stitch/driver-section-fleet-web/drivers_list_*,
 * docs/stitch/driver-section-fleet-phone/drivers_list_*). Presentational only: every action,
 * query and permission still lives in DriversPage, which passes them in.
 *
 * Sizes: desktop (xl) = search left, pills + export right, full table.
 * Tablet (md–xl) = pills row, then search + export, table without the money columns
 * (money, trips and accepted move under the driver's name).
 * Phone (< md) = scrolling pill row, search + export icon, one card per driver.
 */
import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Bookmark,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudOff,
  Coins,
  Download,
  Eye,
  MoreHorizontal,
  MoreVertical,
  NotebookPen,
  Plus,
  RotateCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../ui/sheet';
import { Checkbox } from '../../ui/checkbox';
import { formatJMD } from '../../../utils/formatJMD';
import type { DriverDetailTab } from '../../../navigation/pageRegistry';
import type { DriverSavedView } from '../driverSavedViews';
import { DriverAvatar, Plate, StatusChip, TierChip } from '../look/lookPieces';
import '../look/driversLook.css';
import { OnPhone, PageAlerts, PhoneFixed, PhoneSearch, PhoneTotals, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneActions, PhoneFilterChips, PhoneFilterSheet, PhoneSelectBar } from './PhoneListParts';

export type ListDriver = {
  id: string;
  name: string;
  phone?: string;
  avatarUrl?: string;
  status: string;
  tier?: string;
  licenseNumber?: string;
  licenseExpiry?: string;
  dispatchBlocked?: boolean;
  dispatchBlockReason?: string;
  overdueFollowUpCount?: number;
  monthlyEarnings?: number;
  totalTrips?: number;
  acceptanceRate?: number;
};

export type ListCar = { plate?: string; label?: string; image?: string } | null;

type Option = { value: string; label: string };

export const STATUS_OPTIONS: Option[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'needs attention', label: 'Needs attention' },
  { value: 'inactive', label: 'Inactive' },
];
export const TIER_OPTIONS: Option[] = [
  { value: 'all', label: 'All tiers' },
  { value: 'platinum', label: 'Platinum' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'gold', label: 'Gold' },
  { value: 'silver', label: 'Silver' },
  { value: 'bronze', label: 'Bronze' },
];
export const PERFORMANCE_OPTIONS: Option[] = [
  { value: 'all', label: 'All performance' },
  { value: 'high', label: 'High performers' },
  { value: 'risk', label: 'At risk' },
];

export type DriversListViewProps = {
  /** Header buttons (invite / add / pending invites) — kept as the existing components. */
  headerActions: React.ReactNode;
  /** Phone: the one main button (Add driver). When missing, headerActions shows instead. */
  onAddDriver?: () => void;
  /** Phone: invite / pending-invite buttons styled as rows for the "⋯" sheet. */
  phoneMoreActions?: React.ReactNode;
  /** Drivers ↔ Couriers switch, when both service lines are on. */
  workforceSwitch?: React.ReactNode;

  // Whole-roster numbers for the "needs you" card and the tiles.
  totals: {
    drivers: number;
    active: number;
    needAttention: number;
    earnedThisMonth: number | null;
    licenceBlocked: number;
    followUpsDue: number;
  };
  numbersLoading: boolean;

  // Filters
  search: string;
  onSearch: (v: string) => void;
  status: string;
  onStatus: (v: string) => void;
  tier: string;
  onTier: (v: string) => void;
  performance: string;
  onPerformance: (v: string) => void;
  followUpsOnly: boolean;
  onFollowUpsOnly: (v: boolean) => void;
  blockedOnly: boolean;
  onBlockedOnly: (v: boolean) => void;
  onClearAll: () => void;
  canExport: boolean;
  onExport: () => void;

  savedViews: DriverSavedView[];
  onApplyView: (view: DriverSavedView) => void;
  onDeleteView: (id: string) => void;
  onOpenSaveView: () => void;

  // Bulk
  selectedIds: Set<string>;
  allPageSelected: boolean;
  somePageSelected: boolean;
  onToggleAll: (checked: boolean) => void;
  onToggleOne: (id: string, checked: boolean) => void;
  onClearSelection: () => void;
  canEdit: boolean;
  bulkBusy: boolean;
  onBulkStatus: (next: 'Active' | 'Inactive') => void;
  onExportSelected: () => void;

  // Rows
  rows: ListDriver[];
  loading: boolean;
  failed: boolean;
  /** Rows are showing but a refresh of some figures failed (Stitch: "Some numbers didn't load — Try again"). */
  partlyFailed?: boolean;
  retrying: boolean;
  onRetry: () => void;
  tierLoading: boolean;
  carFor: (driverId: string) => ListCar;
  carBusy: (driverId: string) => boolean;
  onAssignCar: (driverId: string) => void;
  onUnassignCar: (driverId: string) => void;
  renderFuelChip?: (driver: ListDriver) => React.ReactNode;
  onOpen: (driverId: string, tab?: DriverDetailTab, addNote?: boolean) => void;
  canRemove: boolean;
  onRemove: (driverId: string) => void;
  canCreate: boolean;
  /** Buttons for the "No drivers yet" state (Invite driver + Add driver). */
  emptyActions?: React.ReactNode;
  /** Older single "Invite driver" hook for the empty state; used when emptyActions is not given. */
  onInvite?: () => void;

  // Pager
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  onPageSize: (n: number) => void;
  onPrev: () => void;
  onNext: () => void;
};

/** Phone "Show more" adds this many drivers each tap. */
const PHONE_MORE_STEP = 20;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "30 Mar 2027" from "2027-03-30" (read as a plain date, never shifted by time zone). */
export function plainDate(value?: string | null): string | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!m) return null;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

function licenceLine(d: ListDriver): { text: string; expired: boolean } | null {
  const when = plainDate(d.licenseExpiry);
  if (!when) return null;
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const expired = String(d.licenseExpiry).slice(0, 10) < iso;
  return { text: expired ? `Licence expired ${when}` : `Licence to ${when}`, expired };
}

function money(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? formatJMD(n, 2) : '—';
}

function phoneOf(d: ListDriver): string | null {
  return d.phone && d.phone !== '—' ? d.phone : null;
}

/** Same filters as a saved view → that view is the one in use. */
function viewMatches(
  view: DriverSavedView,
  f: { search: string; status: string; tier: string; performance: string; followUpsOnly: boolean },
): boolean {
  const v = view.filters || {};
  return (
    (v.status || 'all') === f.status &&
    (v.tier || 'all') === f.tier &&
    Boolean(v.atRiskOnly) === (f.performance === 'risk') &&
    (f.performance === 'risk' || f.performance === 'all') &&
    Boolean(v.overdueFollowUpsOnly) === f.followUpsOnly &&
    (v.search || '').trim() === f.search.trim()
  );
}

/* A chosen filter: soft indigo tint (Stitch "filtered" screen). Plain pill otherwise. */
const PILL_TINT = '!border-indigo-300 !bg-indigo-50 !text-indigo-700 dark:!border-indigo-400/50 dark:!bg-indigo-500/15 dark:!text-indigo-200';
const PILL_SIZE = 'shrink-0 md:!min-h-10 md:!px-3.5';

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
}) {
  const current = options.find((o) => o.value === value) ?? options[0];
  const on = value !== 'all';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={`rfd-pill ${PILL_SIZE} ${on ? PILL_TINT : ''}`} aria-label={label}>
          {current.label}
          <ChevronDown className={`h-4 w-4 ${on ? '' : 'text-[var(--rfd-muted)]'}`} aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="rfd w-56 rounded-2xl p-2">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onChange(o.value)} className="min-h-11 rounded-xl px-3">
            <span className="flex-1">{o.label}</span>
            {o.value === value ? <Check className="h-4 w-4 text-indigo-600" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Phone and tablet: the four roster numbers in one small card instead of four big tiles. */
function PhoneSummary({ totals }: { totals: DriversListViewProps['totals'] }) {
  const phone = usePhoneFrame() !== null;
  const cells = [
    { label: 'Drivers', value: totals.drivers.toLocaleString('en-US') },
    { label: 'Active', value: totals.active.toLocaleString('en-US') },
    { label: 'Earned this month', value: totals.earnedThisMonth == null ? '—' : formatJMD(totals.earnedThisMonth, 0) },
    { label: 'Need attention', value: totals.needAttention.toLocaleString('en-US') },
  ];
  if (phone) return <PhoneStats label="Drivers" items={cells} />;
  return (
    <PhoneTotals className="rfd">
    <dl className="rfd-card fit-2 grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:grid-cols-4 md:px-6 lg:hidden">
      {cells.map((c) => (
        <div key={c.label} className="min-w-0">
          <dt className="truncate text-[13px] text-[var(--rfd-muted)]">{c.label}</dt>
          <dd className="rfd-num text-[20px] font-bold text-[var(--rfd-ink)]" title={c.value}>
            {c.value}
          </dd>
        </div>
      ))}
    </dl>
    </PhoneTotals>
  );
}

function StatTile({
  icon,
  tint,
  edge,
  value,
  label,
}: {
  icon: React.ReactNode;
  tint: string;
  edge: string;
  value: string;
  label: string;
}) {
  return (
    <div className="rfd-card relative overflow-hidden p-5 md:p-6">
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: edge }} aria-hidden="true" />
      <span className={`mb-4 flex h-11 w-11 items-center justify-center rounded-full ${tint}`} aria-hidden="true">
        {icon}
      </span>
      <p className="rfd-big truncate text-[26px] md:text-[32px]" title={value}>
        {value}
      </p>
      <p className="mt-1 text-[15px] text-[var(--rfd-body)]">{label}</p>
    </div>
  );
}

function CarCell({
  driver,
  car,
  busy,
  onAssign,
  wide = false,
}: {
  driver: ListDriver;
  car: ListCar;
  busy: boolean;
  /** Opens the Assign car sheet; changing and unassigning the car both happen there. */
  onAssign: () => void;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        onAssign();
      }}
      aria-haspopup="dialog"
      className={
        wide
          ? 'flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-[var(--rfd-panel)] px-3 text-left transition-colors hover:bg-[var(--rfd-line)] disabled:opacity-60'
          : 'flex min-h-11 max-w-full items-center gap-2 rounded-xl px-2 text-left hover:bg-[var(--rfd-panel)] disabled:opacity-60'
      }
      aria-label={`Change car for ${driver.name}`}
    >
      {car ? (
        <span className="flex min-w-0 items-center gap-2.5">
          {car.plate ? <Plate>{car.plate}</Plate> : null}
          <span className={`truncate ${wide ? 'text-[14px] text-[var(--rfd-body)]' : 'text-[15px] text-[var(--rfd-ink)]'}`}>
            {car.label}
          </span>
        </span>
      ) : (
        <span className="rfd-chip rfd-chip-neutral">Unassigned</span>
      )}
      {wide ? (
        <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
      ) : (
        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
      )}
    </button>
  );
}

type RowAction = { key: string; label: string; icon: React.ReactNode; tint: string; tab?: DriverDetailTab };
const ROW_ACTIONS: RowAction[] = [
  { key: 'open', label: 'Open driver', icon: <Eye className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600' },
  { key: 'wallet', label: 'Cash wallet', icon: <Wallet className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', tab: 'wallet' },
  { key: 'financial', label: 'Financials', icon: <Banknote className="h-5 w-5" />, tint: 'bg-violet-100 text-violet-600', tab: 'financial' },
  { key: 'activity', label: 'Activity', icon: <Activity className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', tab: 'activity' },
  { key: 'note', label: 'Add note', icon: <NotebookPen className="h-5 w-5" />, tint: 'bg-slate-100 text-slate-600', tab: 'profile' },
];

/** Desktop / tablet: a "…" menu. */
function RowMenu({
  driver,
  onOpen,
  canRemove,
  onRemove,
}: {
  driver: ListDriver;
  onOpen: DriversListViewProps['onOpen'];
  canRemove: boolean;
  onRemove: (id: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="rfd-icon-btn !bg-[var(--rfd-panel)] hover:!bg-[var(--rfd-line)]"
          aria-label={`More actions for ${driver.name}`}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rfd w-60 rounded-2xl p-2">
        {ROW_ACTIONS.map((a) => (
          <DropdownMenuItem key={a.key} className="min-h-11 gap-3 rounded-xl px-2" onSelect={() => onOpen(driver.id, a.tab)}>
            <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${a.tint}`} aria-hidden="true">
              {a.icon}
            </span>
            {a.label}
          </DropdownMenuItem>
        ))}
        {canRemove ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="min-h-11 gap-3 rounded-xl px-2 text-rose-600 focus:text-rose-700"
              onSelect={() => onRemove(driver.id)}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-600" aria-hidden="true">
                <Trash2 className="h-5 w-5" />
              </span>
              Remove from fleet
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Phone: the same actions in a sheet from the bottom (Stitch drivers_list_phone_row_menu_open). */
function RowSheet({
  driver,
  onOpen,
  onAssignCar,
  canRemove,
  onRemove,
}: {
  driver: ListDriver;
  onOpen: DriversListViewProps['onOpen'];
  onAssignCar?: () => void;
  canRemove: boolean;
  onRemove: (id: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  return (
    <>
      <button
        type="button"
        className="rfd-icon-btn !h-12 !w-12"
        aria-label={`More actions for ${driver.name}`}
        aria-haspopup="dialog" 
        onClick={() => setOpen(true)}
      >
        <MoreVertical className="h-5 w-5" aria-hidden="true" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          hideCloseButton
          className="rfd rfd-dialog max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 !bg-[var(--rfd-card)] !px-6 !pb-[max(24px,var(--safe-b))] !pt-3"
        >
          <span className="mx-auto mb-5 block h-1.5 w-10 rounded-full bg-[var(--rfd-border)]" aria-hidden="true" />
          <SheetTitle className="!text-[22px] !text-[var(--rfd-body)]">{driver.name}</SheetTitle>
          <SheetDescription className="sr-only">Actions for {driver.name}</SheetDescription>
          <ul className="mt-3">
            <li>
              <button
                type="button"
                className="flex min-h-[60px] w-full items-center gap-4 rounded-xl text-left text-[17px] text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)] disabled:opacity-50"
                aria-label={`Change car for ${driver.name}`}
                disabled={!onAssignCar}
                onClick={() => onAssignCar && run(onAssignCar)}
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700" aria-hidden="true">
                  <CarFront className="h-5 w-5" />
                </span>
                Change car
              </button>
            </li>
            {ROW_ACTIONS.map((a) => (
              <li key={a.key}>
                <button
                  type="button"
                  className="flex min-h-[60px] w-full items-center gap-4 rounded-xl text-left text-[17px] text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]"
                  onClick={() => run(() => onOpen(driver.id, a.tab, a.key === 'note'))}
                >
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${a.tint}`} aria-hidden="true">
                    {a.icon}
                  </span>
                  {a.label}
                </button>
              </li>
            ))}
          </ul>
          {canRemove ? (
            <div className="mt-2 border-t border-[var(--rfd-line)] pt-2">
              <button
                type="button"
                className="flex min-h-[60px] w-full items-center gap-4 rounded-xl text-left text-[17px] font-semibold text-rose-600 hover:bg-rose-50"
                onClick={() => run(() => onRemove(driver.id))}
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-rose-600" aria-hidden="true">
                  <Trash2 className="h-5 w-5" />
                </span>
                Remove from fleet
              </button>
            </div>
          ) : null}
          <button type="button" className="rfd-btn rfd-btn-secondary mt-4 w-full" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Badges({ driver, long = false }: { driver: ListDriver; long?: boolean }) {
  const followUps = Number(driver.overdueFollowUpCount || 0);
  const blockedText = driver.dispatchBlockReason ? `Can't take trips — ${driver.dispatchBlockReason}` : "Can't take trips";
  const followText = followUps === 1 ? '1 follow-up due' : `${followUps} follow-ups due`;
  if (long) {
    return (
      <>
        {driver.dispatchBlocked ? (
          <span className="rfd-chip rfd-chip-bad max-w-full whitespace-normal">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {blockedText}
          </span>
        ) : null}
        {followUps > 0 ? (
          <span className="rfd-chip rfd-chip-info">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {followText}
          </span>
        ) : null}
      </>
    );
  }
  return (
    <>
      {driver.dispatchBlocked ? (
        <span
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600"
          title={blockedText}
          role="img"
          aria-label={blockedText}
        >
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      ) : null}
      {followUps > 0 ? (
        <span
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 text-[12px] font-semibold text-amber-700"
          title={followText}
          role="img"
          aria-label={followText}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          {followUps}
        </span>
      ) : null}
    </>
  );
}

function SecondLine({ driver }: { driver: ListDriver }) {
  const lic = licenceLine(driver);
  const phone = phoneOf(driver);
  return (
    <p className="break-words text-[14px] text-[var(--rfd-muted)] xl:truncate">
      {phone}
      {phone && lic ? ' · ' : ''}
      {lic ? <span className={lic.expired ? 'font-medium text-rose-600' : undefined}>{lic.text}</span> : null}
      {!phone && !lic ? 'No phone or licence on file' : null}
    </p>
  );
}

function trips(d: ListDriver): string {
  return typeof d.totalTrips === 'number' && d.totalTrips > 0 ? d.totalTrips.toLocaleString('en-US') : '—';
}
function accepted(d: ListDriver): string {
  return typeof d.acceptanceRate === 'number' && d.acceptanceRate > 0 && d.totalTrips ? `${Math.round(d.acceptanceRate)}%` : '—';
}

/** Round icon + title + line + buttons. Phone: inside its own card, buttons full width. */
function StateBlock({
  icon,
  tone,
  title,
  line,
  children,
  alert = false,
}: {
  icon: React.ReactNode;
  tone: 'indigo' | 'rose';
  title: string;
  line: string;
  children?: React.ReactNode;
  alert?: boolean;
}) {
  return (
    <div
      role={alert ? 'alert' : undefined}
      className="flex flex-col items-center rounded-[24px] border border-[var(--rfd-line)] bg-[var(--rfd-card)] px-5 py-8 text-center shadow-[var(--rfd-shadow)] md:rounded-none md:border-0 md:bg-transparent md:px-6 md:py-20 md:shadow-none"
    >
      <span
        className={`flex h-16 w-16 items-center justify-center rounded-full md:h-20 md:w-20 ${
          tone === 'rose' ? 'bg-rose-100 text-rose-600' : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15'
        }`}
        aria-hidden="true"
      >
        {icon}
      </span>
      <p className="rfd-h2 mt-5">{title}</p>
      <p className="mt-1 max-w-md text-[15px] md:text-[17px]">{line}</p>
      {children ? (
        <div className="mt-6 flex w-full flex-col gap-3 md:w-auto md:flex-row md:justify-center">{children}</div>
      ) : null}
    </div>
  );
}

export function DriversListView(p: DriversListViewProps) {
  const filtered =
    p.search.trim() !== '' ||
    p.status !== 'all' ||
    p.tier !== 'all' ||
    p.performance !== 'all' ||
    p.followUpsOnly ||
    p.blockedOnly;
  const firstLoad = p.loading && p.rows.length === 0;
  const showRows = !p.loading && !p.failed && p.rows.length > 0;
  const firstRow = p.total === 0 ? 0 : (p.page - 1) * p.pageSize + 1;
  const lastRow = Math.min(p.page * p.pageSize, p.total);
  const selectedCount = p.selectedIds.size;
  /** Phone only: tick boxes show after "Select drivers" (Select mode), not on every card all the time. */
  const [selecting, setSelecting] = React.useState(false);
  const endSelecting = () => {
    setSelecting(false);
    p.onClearSelection();
  };
  const failedOnly = p.failed && p.rows.length === 0;
  const emptyFleet = !p.loading && !p.failed && !filtered && p.rows.length === 0 && p.totals.drivers === 0;
  /* Stitch: the needs-you card and the four tiles only show once the roster has loaded and has drivers. */
  const showSummary = !p.numbersLoading && !failedOnly && !firstLoad && p.totals.drivers > 0;
  const activeView = filtered
    ? p.savedViews.find((v) =>
        viewMatches(v, {
          search: p.search,
          status: p.status,
          tier: p.tier,
          performance: p.performance,
          followUpsOnly: p.followUpsOnly,
        }),
      )
    : undefined;

  const emptyBlock = filtered ? (
    <StateBlock
      icon={<Search className="h-7 w-7 md:h-8 md:w-8" />}
      tone="indigo"
      title={p.search.trim() ? `No drivers match "${p.search.trim()}"` : 'No drivers match these filters'}
      line="Check the spelling, or clear the filters."
    >
      {p.search.trim() ? (
        <button type="button" className="rfd-btn rfd-btn-secondary w-full md:w-auto" onClick={() => p.onSearch('')}>
          Clear search
        </button>
      ) : null}
      <button type="button" className="rfd-btn rfd-btn-secondary w-full md:w-auto" onClick={p.onClearAll}>
        Clear all filters
      </button>
    </StateBlock>
  ) : (
    <StateBlock
      icon={<UserPlus className="h-7 w-7 md:h-8 md:w-8" />}
      tone="indigo"
      title="No drivers yet"
      line="Invite a driver and they will appear here."
    >
      {p.canCreate
        ? p.emptyActions ??
          (p.onInvite ? (
            <button type="button" className="rfd-btn rfd-btn-primary w-full md:w-auto" onClick={p.onInvite}>
              Invite driver
            </button>
          ) : null)
        : null}
    </StateBlock>
  );

  const failedBlock = (
    <div className="px-0 py-6 md:px-6 md:py-16">
      <div className="mx-auto max-w-md">
        <div
          role="alert"
          className="flex flex-col items-center rounded-[24px] border border-[var(--rfd-line)] bg-[var(--rfd-card)] px-6 py-8 text-center shadow-[var(--rfd-shadow)]"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-100 text-rose-600" aria-hidden="true">
            <CloudOff className="h-7 w-7" />
          </span>
          <p className="rfd-h2 mt-5">Couldn&apos;t load drivers — Try again</p>
          <p className="mt-1 text-[15px] md:text-[17px]">Nothing has changed on your roster.</p>
          <button type="button" className="rfd-btn rfd-btn-primary mt-6 w-full md:w-auto" disabled={p.retrying} onClick={p.onRetry}>
            <RotateCw className={`h-4 w-4 ${p.retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            {p.retrying ? 'Trying…' : 'Try again'}
          </button>
        </div>
      </div>
    </div>
  );

  const exportLabel = 'Export';

  return (
    <div className={`rfd rfd-fade md:space-y-6 md:pb-8 pb-2`}>
      <div className="rfd-wash max-md:hidden" aria-hidden="true" />

      {/* Title + header buttons (Stitch: buttons sit under the line, left aligned). */}
      {/* Drivers | Couriers comes first: it picks what the rest of the page is about. */}
      {p.workforceSwitch ? <PhoneFixed>{p.workforceSwitch}</PhoneFixed> : null}
      {/* Tablet and up: title, alert and the header buttons. The phone's top bar already says "Drivers". */}
      <div className="hidden md:block">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1 className="rfd-h1">Drivers</h1>
          <PageAlerts />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">{p.headerActions}</div>
      </div>


      {showSummary ? (
        <>
          <PhoneSummary totals={p.totals} />
          <div className="hidden grid-cols-4 gap-5 lg:grid">
            <StatTile
              icon={<Users className="h-[22px] w-[22px]" />}
              tint="bg-indigo-100 text-indigo-600"
              edge="#4f46e5"
              value={p.totals.drivers.toLocaleString('en-US')}
              label="Drivers"
            />
            <StatTile
              icon={<CarFront className="h-[22px] w-[22px]" />}
              tint="bg-emerald-100 text-emerald-600"
              edge="#10b981"
              value={p.totals.active.toLocaleString('en-US')}
              label="Active"
            />
            <StatTile
              icon={<Coins className="h-[22px] w-[22px]" />}
              tint="bg-sky-100 text-sky-600"
              edge="#38bdf8"
              value={p.totals.earnedThisMonth == null ? '—' : formatJMD(p.totals.earnedThisMonth, 0)}
              label="Earned this month"
            />
            <StatTile
              icon={<AlertTriangle className="h-[22px] w-[22px]" />}
              tint="bg-amber-100 text-amber-600"
              edge="#f59e0b"
              value={p.totals.needAttention.toLocaleString('en-US')}
              label="Need attention"
            />
          </div>
        </>
      ) : null}

      {/* List: a card on tablet and desktop; on a phone the cards sit straight on the page. */}
      <section
        className="md:rounded-[24px] md:border md:border-[var(--rfd-line)] md:bg-[var(--rfd-card)] md:p-7 md:shadow-[var(--rfd-shadow)]"
        aria-label="Drivers"
      >
        {/* Toolbar */}
        <div className="flex flex-col gap-3 max-md:gap-0 xl:gap-5">
          {/* Search (+ export on phone / tablet) */}
          <div className="order-2 flex items-center gap-2 empty:hidden md:gap-3 xl:order-1">
            <PhoneSearch value={p.search} onChange={p.onSearch} label="Search drivers">
            <label className="relative block min-w-0 flex-1 xl:w-[360px] xl:flex-none">
              <span className="sr-only">Search drivers</span>
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--rfd-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                className="rfd-input !min-h-11 !rounded-xl pl-11 pr-11 text-[14px] md:!min-h-12 md:!rounded-full md:text-[15px] [&::-webkit-search-cancel-button]:hidden"
                placeholder="Search by name, phone or licence"
                value={p.search}
                onChange={(e) => p.onSearch(e.target.value)}
              />
              {p.search ? (
                <button
                  type="button"
                  className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[var(--rfd-muted)] hover:bg-[var(--rfd-panel)]"
                  aria-label="Clear search"
                  onClick={() => p.onSearch('')}
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </label>
            </PhoneSearch>
            {p.canExport ? (
              <button
                type="button"
                className="hidden h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] text-[14px] font-semibold text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)] md:inline-flex md:h-12 md:w-auto md:px-4 xl:hidden"
                onClick={p.onExport}
                aria-label="Export drivers"
              >
                <Download className="h-5 w-5 md:h-[18px] md:w-[18px]" aria-hidden="true" />
                <span className="hidden md:inline">{exportLabel}</span>
              </button>
            ) : null}
            <PhoneFilterSheet
              activeCount={(p.status !== 'all' ? 1 : 0) + (p.tier !== 'all' ? 1 : 0) + (p.performance !== 'all' ? 1 : 0) + (p.followUpsOnly ? 1 : 0) + (p.blockedOnly ? 1 : 0)}
              status={p.status}
              onStatus={p.onStatus}
              statusOptions={STATUS_OPTIONS}
              tier={p.tier}
              onTier={p.onTier}
              tierOptions={TIER_OPTIONS}
              performance={p.performance}
              onPerformance={p.onPerformance}
              performanceOptions={PERFORMANCE_OPTIONS}
              followUpsDue={p.totals.followUpsDue}
              followUpsOnly={p.followUpsOnly}
              onFollowUpsOnly={p.onFollowUpsOnly}
              blockedCount={p.totals.licenceBlocked}
              blockedOnly={p.blockedOnly}
              onBlockedOnly={p.onBlockedOnly}
              savedViews={p.savedViews}
              activeViewId={activeView?.id}
              onApplyView={p.onApplyView}
              onDeleteView={p.onDeleteView}
              onOpenSaveView={p.onOpenSaveView}
              onClearAll={p.onClearAll}
              resultCount={p.total}
            />
          </div>

          {/* Pills (scroll sideways on a phone) */}
          <div className="order-1 hidden gap-2.5 md:flex md:flex-wrap xl:order-2">
            <FilterSelect label="Filter by status" value={p.status} options={STATUS_OPTIONS} onChange={p.onStatus} />
            <FilterSelect label="Filter by tier" value={p.tier} options={TIER_OPTIONS} onChange={p.onTier} />
            <FilterSelect
              label="Filter by performance"
              value={p.performance}
              options={PERFORMANCE_OPTIONS}
              onChange={p.onPerformance}
            />
            {p.totals.followUpsDue > 0 || p.followUpsOnly ? (
              <button
                type="button"
                className={`rfd-pill ${PILL_SIZE}`}
                data-on={p.followUpsOnly}
                aria-pressed={p.followUpsOnly}
                onClick={() => p.onFollowUpsOnly(!p.followUpsOnly)}
              >
                <Clock className={`h-[18px] w-[18px] ${p.followUpsOnly ? '' : 'text-amber-600'}`} aria-hidden="true" />
                Follow-ups due ({p.totals.followUpsDue})
              </button>
            ) : null}
            {p.blockedOnly ? (
              <button
                type="button"
                className={`rfd-pill ${PILL_SIZE}`}
                data-on
                aria-pressed
                onClick={() => p.onBlockedOnly(false)}
              >
                Can&apos;t take trips
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={`rfd-pill ${PILL_SIZE} data-[state=open]:!border-transparent data-[state=open]:!bg-[#0b1026] data-[state=open]:!text-white`}
                >
                  <Bookmark className="h-[18px] w-[18px]" aria-hidden="true" />
                  Saved views
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="rfd w-[min(92vw,380px)] rounded-[24px] p-3 shadow-xl">
                <DropdownMenuLabel className="px-3 pb-2 pt-1 text-[13px] font-medium text-[var(--rfd-body)]">
                  Saved views
                </DropdownMenuLabel>
                {p.savedViews.length === 0 ? (
                  <DropdownMenuItem disabled className="min-h-11 rounded-xl px-3">
                    No saved views yet
                  </DropdownMenuItem>
                ) : (
                  p.savedViews.map((view) => {
                    const on = activeView?.id === view.id;
                    return (
                      <DropdownMenuItem
                        key={view.id}
                        className={`flex min-h-14 items-center justify-between gap-2 rounded-2xl px-3 text-[16px] ${
                          on ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200' : 'text-[var(--rfd-ink)]'
                        }`}
                        onSelect={() => p.onApplyView(view)}
                      >
                        <span className="truncate">{view.name}</span>
                        <button
                          type="button"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--rfd-body)] hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Delete ${view.name}`}
                          onPointerDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            p.onDeleteView(view.id);
                          }}
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>
                      </DropdownMenuItem>
                    );
                  })
                )}
                <DropdownMenuSeparator className="my-2" />
                <DropdownMenuItem
                  className="min-h-12 gap-3 rounded-xl px-3 text-[16px] font-semibold text-indigo-600 focus:text-indigo-700"
                  onSelect={p.onOpenSaveView}
                >
                  <Plus className="h-5 w-5" aria-hidden="true" />
                  Save current filters…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {p.canExport ? (
              <button
                type="button"
                className="hidden min-h-10 items-center gap-1.5 rounded-xl border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 text-[14px] font-semibold text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)] xl:inline-flex"
                onClick={p.onExport}
              >
                <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                {exportLabel}
              </button>
            ) : null}
            {filtered ? (
              <button type="button" className={`rfd-pill ${PILL_SIZE} !border-transparent !bg-transparent text-indigo-600`} onClick={p.onClearAll}>
                Clear all
              </button>
            ) : null}
          </div>

          {/* Phone: filters in use as chips (× takes one off); a saved view in use shows as one chip. */}
          <div className="order-3 empty:hidden md:hidden [&>*]:mb-3">
            <PhoneFilterChips
              chips={
                activeView
                  ? [{ key: 'view', label: activeView.name, onRemove: p.onClearAll }]
                  : [
                      ...(p.status !== 'all'
                        ? [{ key: 'status', label: STATUS_OPTIONS.find((o) => o.value === p.status)?.label ?? p.status, onRemove: () => p.onStatus('all') }]
                        : []),
                      ...(p.tier !== 'all'
                        ? [{ key: 'tier', label: TIER_OPTIONS.find((o) => o.value === p.tier)?.label ?? p.tier, onRemove: () => p.onTier('all') }]
                        : []),
                      ...(p.performance !== 'all'
                        ? [{ key: 'performance', label: PERFORMANCE_OPTIONS.find((o) => o.value === p.performance)?.label ?? p.performance, onRemove: () => p.onPerformance('all') }]
                        : []),
                      ...(p.followUpsOnly ? [{ key: 'followups', label: 'Follow-ups due', onRemove: () => p.onFollowUpsOnly(false) }] : []),
                      ...(p.blockedOnly ? [{ key: 'blocked', label: "Can't take trips", onRemove: () => p.onBlockedOnly(false) }] : []),
                    ]
              }
            />
          </div>
        </div>

        {/* Bulk bar (tablet and up; the phone uses the Select mode bar at the bottom) */}
        {selectedCount > 0 ? (
          <div className="hidden md:block">
          <div
            className="rfd-panel mt-4 flex items-center gap-2 overflow-x-auto px-3 py-2.5 [scrollbar-width:none] md:mt-5 md:flex-wrap md:gap-3 md:px-4 md:py-3"
            role="region"
            aria-label="Selected drivers"
          >
            <span className="shrink-0 px-1 text-[15px] font-bold text-indigo-600">{selectedCount} selected</span>
            <div className="flex shrink-0 gap-2 md:ml-auto">
              {p.canExport ? (
                <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={p.onExportSelected}>
                  Export selected
                </button>
              ) : null}
              {p.canEdit ? (
                <>
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-secondary rfd-btn-sm"
                    disabled={p.bulkBusy}
                    onClick={() => p.onBulkStatus('Active')}
                  >
                    Set active
                  </button>
                  <button
                    type="button"
                    className="rfd-btn rfd-btn-danger rfd-btn-sm"
                    disabled={p.bulkBusy}
                    onClick={() => p.onBulkStatus('Inactive')}
                  >
                    Set inactive
                  </button>
                </>
              ) : null}
              <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={p.onClearSelection}>
                Clear
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          </div>
        ) : null}
        {selecting ? (
          <OnPhone>
          <PhoneSelectBar
            count={selectedCount}
            canExport={p.canExport}
            canEdit={p.canEdit}
            busy={p.bulkBusy}
            onExport={p.onExportSelected}
            onSetActive={() => p.onBulkStatus('Active')}
            onSetInactive={() => p.onBulkStatus('Inactive')}
            onDone={endSelecting}
          />
          </OnPhone>
        ) : null}

        {p.partlyFailed && !p.failed && !firstLoad ? (
          <p className="mt-5 flex flex-wrap items-center gap-2 text-[14px] text-[var(--rfd-body)]" role="status">
            <AlertTriangle className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Some numbers didn&apos;t load —
            <button
              type="button"
              className="inline-flex min-h-11 items-center font-semibold text-[var(--rfd-primary)] underline-offset-4 hover:underline"
              disabled={p.retrying}
              onClick={p.onRetry}
            >
              {p.retrying ? 'Trying…' : 'Try again'}
            </button>
          </p>
        ) : null}

        {/* Loading line (Stitch: "Loading drivers…" with three dots) */}
        {firstLoad ? (
          <p className="mt-5 flex items-center gap-3 text-[15px] text-[var(--rfd-body)]" aria-live="polite">
            Loading drivers…
            <span className="flex gap-1" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="h-2 w-2 animate-pulse rounded-full bg-indigo-600"
                  style={{ animationDelay: `${i * 150}ms` }}
                />
              ))}
            </span>
          </p>
        ) : null}

        {/* Desktop + tablet table */}
        <div className="mt-5 hidden md:block" aria-busy={p.loading || undefined}>
          <table className="w-full table-fixed border-collapse text-left">
            <colgroup>
              <col className="w-[44px]" />
              <col />
              {/* Narrower below xl so the Driver column keeps its name on tablet (Stitch tablet list). */}
              <col className="w-[132px] xl:w-[150px]" />
              <col className="w-[96px] xl:w-[130px]" />
              <col className="w-[118px] xl:w-[210px]" />
              <col className="hidden w-[150px] xl:table-column" />
              <col className="hidden w-[72px] xl:table-column" />
              <col className="hidden w-[96px] xl:table-column" />
              <col className="w-[60px] xl:w-[148px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-[var(--rfd-line)] text-[13px] font-semibold text-[var(--rfd-muted)]">
                <th className="py-3 pl-1" scope="col">
                  <Checkbox
                    checked={p.allPageSelected ? true : p.somePageSelected ? 'indeterminate' : false}
                    onCheckedChange={(v) => p.onToggleAll(v === true)}
                    disabled={!showRows}
                    aria-label="Select all drivers on this page"
                    className="h-5 w-5"
                  />
                </th>
                <th className="px-3 py-3" scope="col">Driver</th>
                <th className="px-3 py-3" scope="col">Status</th>
                <th className="px-3 py-3" scope="col">Tier</th>
                <th className="px-3 py-3" scope="col">Car</th>
                <th className="hidden px-3 py-3 text-right xl:table-cell" scope="col">Earned this month</th>
                <th className="hidden px-3 py-3 text-right xl:table-cell" scope="col">Trips</th>
                <th className="hidden px-3 py-3 text-right xl:table-cell" scope="col">Accepted</th>
                <th className="py-3 pl-3 pr-1" scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {showRows
                ? p.rows.map((d) => {
                    const car = p.carFor(d.id);
                    return (
                      <tr
                        key={d.id}
                        className="rfd-row h-[76px] border-b border-[var(--rfd-line-soft)] last:border-b-0"
                        tabIndex={0}
                        aria-label={`Open ${d.name}`}
                        onClick={() => p.onOpen(d.id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            p.onOpen(d.id);
                          }
                        }}
                      >
                        <td className="py-3 pl-1" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={p.selectedIds.has(d.id)}
                            onCheckedChange={(v) => p.onToggleOne(d.id, v === true)}
                            aria-label={`Select ${d.name}`}
                            className="h-5 w-5"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex min-w-0 items-center gap-3.5">
                            <DriverAvatar
                              id={d.id}
                              name={d.name}
                              avatarUrl={d.avatarUrl}
                              inactive={String(d.status).toLowerCase() === 'inactive'}
                            />
                            <div className="min-w-0">
                              <p className="flex min-w-0 flex-wrap items-center gap-x-2 xl:flex-nowrap">
                                <span className="break-words text-[16px] font-semibold leading-snug text-[var(--rfd-ink)] xl:truncate">{d.name}</span>
                                <Badges driver={d} />
                                {p.renderFuelChip?.(d)}
                              </p>
                              <SecondLine driver={d} />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <StatusChip status={d.status} />
                        </td>
                        <td className="px-3 py-3">
                          <TierChip tier={d.tier} loading={p.tierLoading} />
                        </td>
                        <td className="px-1 py-3" onClick={(e) => e.stopPropagation()}>
                          <CarCell
                            driver={d}
                            car={car}
                            busy={p.carBusy(d.id)}
                            onAssign={() => p.onAssignCar(d.id)}
                              />
                        </td>
                        <td className="rfd-num hidden px-3 py-3 text-right text-[16px] font-semibold text-[var(--rfd-ink)] xl:table-cell">
                          {money(d.monthlyEarnings)}
                        </td>
                        <td className="rfd-num hidden px-3 py-3 text-right text-[15px] text-[var(--rfd-ink)] xl:table-cell">{trips(d)}</td>
                        <td className="rfd-num hidden px-3 py-3 text-right text-[15px] text-[var(--rfd-ink)] xl:table-cell">{accepted(d)}</td>
                        <td className="py-3 pl-3 pr-1" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              className="rfd-icon-btn !bg-[var(--rfd-panel)] hover:!bg-[var(--rfd-line)] max-xl:!hidden"
                              aria-label={`Open ${d.name}`}
                              onClick={() => p.onOpen(d.id)}
                            >
                              <Eye className="h-5 w-5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="rfd-icon-btn !bg-[var(--rfd-panel)] hover:!bg-[var(--rfd-line)] max-xl:!hidden"
                              aria-label={`Add a note for ${d.name}`}
                              onClick={() => p.onOpen(d.id, 'profile')}
                            >
                              <NotebookPen className="h-5 w-5" aria-hidden="true" />
                            </button>
                            <RowMenu driver={d} onOpen={p.onOpen} canRemove={p.canRemove} onRemove={p.onRemove} />
                          </div>
                        </td>
                      </tr>
                    );
                  })
                : null}
              {firstLoad
                ? Array.from({ length: 8 }).map((_, i) => (
                    <tr key={`skel-${i}`} className="h-[70px] border-b border-[var(--rfd-line-soft)]" aria-hidden="true">
                      <td className="pl-1">
                        <span className="rfd-skel block h-5 w-5 rounded-md" />
                      </td>
                      <td className="px-3">
                        <span className="flex items-center gap-3">
                          <span className="rfd-skel h-10 w-10 shrink-0 rounded-full" />
                          <span className="space-y-2">
                            <span className="rfd-skel block h-3 w-32" />
                            <span className="rfd-skel block h-2.5 w-44" />
                          </span>
                        </span>
                      </td>
                      <td className="px-3">
                        <span className="rfd-skel block h-7 w-20 rounded-full" />
                      </td>
                      <td className="px-3">
                        <span className="rfd-skel block h-7 w-16 rounded-full" />
                      </td>
                      <td className="px-3">
                        <span className="rfd-skel block h-3 w-36" />
                      </td>
                      <td className="hidden px-3 xl:table-cell">
                        <span className="rfd-skel ml-auto block h-3 w-24" />
                      </td>
                      <td className="hidden px-3 xl:table-cell">
                        <span className="rfd-skel ml-auto block h-3 w-10" />
                      </td>
                      <td className="hidden px-3 xl:table-cell">
                        <span className="rfd-skel ml-auto block h-3 w-14" />
                      </td>
                      <td />
                    </tr>
                  ))
                : null}
            </tbody>
          </table>
          {!showRows && !firstLoad ? (failedOnly ? failedBlock : p.rows.length === 0 ? emptyBlock : null) : null}
        </div>

        {/* Phone cards */}
        <div className="space-y-2.5 md:hidden" aria-busy={p.loading || undefined}>
          {firstLoad ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-[20px] border border-[var(--rfd-line)] bg-[var(--rfd-card)] p-5" aria-hidden="true">
                <div className="flex items-center gap-3">
                  <span className="rfd-skel h-11 w-11 rounded-full" />
                  <span className="rfd-skel h-4 w-36" />
                  <span className="rfd-skel ml-auto h-6 w-16 rounded-full" />
                </div>
                <span className="rfd-skel mt-4 block h-3 w-40" />
                <span className="rfd-skel mt-2 block h-3 w-32" />
                <span className="rfd-skel mt-4 block h-11 w-full rounded-xl" />
              </div>
            ))
          ) : failedOnly ? (
            failedBlock
          ) : p.rows.length === 0 ? (
            emptyBlock
          ) : (
            p.rows.map((d) => {
              const car = p.carFor(d.id);
              const lic = licenceLine(d);
              const picked = p.selectedIds.has(d.id);
              return (
                <article
                  key={d.id}
                  className={`rounded-[20px] border bg-[var(--rfd-card)] py-2.5 pl-4 pr-1.5 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] ${
                    picked ? 'border-indigo-400 ring-2 ring-indigo-400/40' : 'border-[var(--rfd-line)]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {selecting ? (
                      <label className="-ml-1.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                        <Checkbox
                          checked={picked}
                          onCheckedChange={(v) => p.onToggleOne(d.id, v === true)}
                          aria-label={`Select ${d.name}`}
                          className="h-5 w-5"
                        />
                      </label>
                    ) : null}
                    <button
                      type="button"
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
                      onClick={() => (selecting ? p.onToggleOne(d.id, !picked) : p.onOpen(d.id))}
                      aria-label={selecting ? `${picked ? 'Unselect' : 'Select'} ${d.name}` : `Open ${d.name}`}
                    >
                      <DriverAvatar
                        id={d.id}
                        name={d.name}
                        avatarUrl={d.avatarUrl}
                        inactive={String(d.status).toLowerCase() === 'inactive'}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[16px] font-bold leading-[22px] text-[var(--rfd-ink)]">{d.name}</span>
                        <span className="block truncate text-[13px] leading-[18px] text-[var(--rfd-body)]">{car ? [car.plate, car.label].filter(Boolean).join(' · ') : 'No car'}</span>
                      </span>
                    </button>
                    {selecting ? null : <RowSheet driver={d} onOpen={p.onOpen} onAssignCar={p.carBusy(d.id) ? undefined : () => p.onAssignCar(d.id)} canRemove={p.canRemove} onRemove={p.onRemove} />}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-14">
                    <StatusChip status={d.status} />
                    <Badges driver={d} long />
                    <TierChip tier={d.tier} loading={p.tierLoading} />
                    {p.renderFuelChip?.(d)}
                  </div>
                  {lic?.expired ? <p className="mt-1.5 pl-14 text-[14px] font-medium text-rose-600">{lic.text}</p> : null}
                </article>
              );
            })
          )}
        </div>

        {/* Phone: no page numbers. The list just grows with one "Show more" button, and nothing when all are shown. */}
        {!firstLoad && !failedOnly && p.total > lastRow ? (
          <button
            type="button"
            className="rfd-btn rfd-btn-secondary mt-4 w-full md:hidden"
            onClick={() => p.onPageSize(p.pageSize + PHONE_MORE_STEP)}
          >
            Show more · {(p.total - lastRow).toLocaleString('en-US')} left
          </button>
        ) : null}

        {/* Pager (tablet and up) */}
        <div className="mt-5 hidden flex-col gap-3 border-[var(--rfd-line)] pt-1 md:mt-0 md:flex md:flex-row md:flex-wrap md:items-center md:border-t md:pt-5">
          <div className="flex items-center justify-between gap-3 md:contents">
            <p className="text-[14px] md:text-[15px]">
              {firstLoad
                ? 'Loading…'
                : failedOnly
                  ? 'Showing — of —'
                  : p.total === 0
                    ? 'Showing 0 of 0'
                    : `Showing ${firstRow}–${lastRow} of ${p.total.toLocaleString('en-US')} drivers`}
            </p>
            {!firstLoad && !failedOnly ? (
              <span className="text-[14px] md:order-3 md:text-[15px]">
                Page {p.total === 0 ? 1 : p.page} of {p.total === 0 ? 1 : Math.max(1, p.pageCount)}
              </span>
            ) : null}
          </div>
          {!firstLoad && !failedOnly && !emptyFleet ? (
            <label className="hidden items-center gap-2 whitespace-nowrap text-[14px] md:order-2 md:ml-auto md:flex md:text-[15px]">
              Rows per page
              <select
                className="rfd-input !min-h-11 w-auto cursor-pointer !rounded-xl !px-3 text-[14px] md:!min-h-10"
                value={p.pageSize}
                onChange={(e) => p.onPageSize(Number(e.target.value))}
              >
                {[10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className={`flex gap-2 md:order-4 ${firstLoad || failedOnly || emptyFleet ? 'md:ml-auto' : ''}`}>
            <button
              type="button"
              className="rfd-btn rfd-btn-secondary rfd-btn-sm flex-1 md:flex-none"
              disabled={firstLoad || failedOnly || p.page <= 1 || p.total === 0}
              onClick={p.onPrev}
            >
              Previous
            </button>
            <button
              type="button"
              className="rfd-btn rfd-btn-secondary rfd-btn-sm flex-1 md:flex-none"
              disabled={firstLoad || failedOnly || p.page >= p.pageCount || p.total === 0}
              onClick={p.onNext}
            >
              Next
            </button>
          </div>
        </div>
      </section>
      <PhoneActions
        selecting={selecting}
        onAddDriver={p.onAddDriver}
        fallback={p.headerActions}
        more={p.phoneMoreActions}
        canExport={p.canExport}
        onExport={p.onExport}
        canSelect={(p.canEdit || p.canExport) && p.rows.length > 0}
        onSelect={() => setSelecting(true)}
      />
    </div>
  );
}

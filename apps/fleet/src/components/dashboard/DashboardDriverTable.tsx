import { useState, type ReactNode } from 'react';
import {
  Banknote,
  Car,
  ChevronDown,
  ChevronRight,
  Eye,
  Mail,
  MoreHorizontal,
  Phone,
  SearchX,
  UserPlus,
  Users,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../ui/utils';
import type { DocumentFilterOption, StatusFilterOption } from './dashboardFilters';

export type DashboardDriverRow = {
  id: string;
  name: string;
  avatarUrl?: string;
  phone: string;
  email: string;
  status: string;
  statusBucket: StatusFilterOption | null;
  documentStatus: DocumentFilterOption;
  vehicleId?: string;
  vehicleLabel: string;
  licensePlate: string;
  vehicleImage?: string;
  vin?: string;
};

type Props = {
  rows: DashboardDriverRow[];
  onOpenDriver?: (driverId: string) => void;
  onAssignVehicle?: (driverId: string) => void;
  onUnassignVehicle?: (driverId: string) => void;
  assignmentBusyDriverId?: string | null;
  /** Rideshare collect — when set, row menus show Log cash. */
  onLogCash?: (driverId: string, driverName: string) => void;
  /** After queue loads: disable + reason when not collectable. */
  logCashGateByDriver?: Record<string, { collectable: boolean; reason?: string }>;
  /** First load still running: show placeholder rows, never the empty message. */
  loading?: boolean;
  /** Roster read failed: block error with Try again, never a fake empty list. */
  failed?: boolean;
  onRetry?: () => void;
  /** No rows because filters/search hide them (vs a company with no drivers). */
  filtered?: boolean;
  searchQuery?: string;
  onClearSearch?: () => void;
  onClearFilters?: () => void;
  onAddDriver?: () => void;
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** Each person keeps the same brand gradient every time. */
const AVATAR_GRADIENTS = [
  'from-indigo-600 to-sky-500',
  'from-violet-600 to-indigo-500',
  'from-teal-500 to-emerald-500',
  'from-orange-500 to-amber-400',
  'from-rose-500 to-pink-400',
  'from-sky-600 to-cyan-400',
  'from-slate-600 to-slate-400',
];

function avatarGradient(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function PersonAvatar({ row, size }: { row: DashboardDriverRow; size: 'sm' | 'md' }) {
  const name = row.name.trim() || 'Unknown Driver';
  return (
    <Avatar className={size === 'md' ? 'h-12 w-12' : 'h-11 w-11'}>
      <AvatarImage src={row.avatarUrl} alt="" />
      <AvatarFallback
        className={cn(
          'bg-gradient-to-br text-sm font-bold text-white',
          avatarGradient(row.id || name),
        )}
      >
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export function StatusChip({ status }: { status: string }) {
  const normalized = status.trim().toLowerCase();
  const [tone, dot] =
    normalized === 'active'
      ? ['bg-emerald-50 text-emerald-700', 'bg-emerald-500']
      : normalized.includes('attention') || normalized === 'onboarding' || normalized === 'pending'
        ? ['bg-amber-50 text-amber-800', 'bg-amber-500']
        : ['bg-rose-50 text-rose-700', 'bg-rose-500'];
  const label =
    normalized === 'active'
      ? 'Active'
      : normalized.includes('attention')
        ? 'Needs attention'
        : status.trim()
          ? status.trim().charAt(0).toUpperCase() + status.trim().slice(1)
          : 'Inactive';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold',
        tone,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} aria-hidden />
      {label}
    </span>
  );
}

function PlateBox({ plate }: { plate: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md border border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold tracking-wide text-slate-900 tabular-nums">
      {plate}
    </span>
  );
}

function UnassignedChip() {
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-[13px] font-medium text-slate-600">
      Unassigned
    </span>
  );
}

function BlockMessage({
  icon,
  title,
  body,
  children,
  tone = 'indigo',
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children?: ReactNode;
  tone?: 'indigo' | 'rose';
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center" role={tone === 'rose' ? 'alert' : undefined}>
      <span
        className={cn(
          'flex h-16 w-16 items-center justify-center rounded-full',
          tone === 'rose' ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600',
        )}
        aria-hidden
      >
        {icon}
      </span>
      <p className="mt-4 text-[20px] font-bold text-slate-900">{title}</p>
      <p className="mt-1 max-w-md text-[15px] text-slate-500">{body}</p>
      {children ? (
        <div className="mt-5 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">{children}</div>
      ) : null}
    </div>
  );
}

export const primaryBtn =
  'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-indigo-600 to-sky-500 px-5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] transition hover:brightness-110 disabled:opacity-50 max-md:min-h-[52px]';
export const secondaryBtn =
  'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-5 text-[15px] font-semibold text-slate-900 transition hover:bg-slate-50 disabled:opacity-50 max-md:min-h-[52px]';

type SheetState = { row: DashboardDriverRow; mode: 'actions' | 'car' } | null;

export function DashboardDriverTable({
  rows,
  onOpenDriver,
  onAssignVehicle,
  onUnassignVehicle,
  assignmentBusyDriverId,
  onLogCash,
  logCashGateByDriver,
  loading = false,
  failed = false,
  onRetry,
  filtered = false,
  searchQuery = '',
  onClearSearch,
  onClearFilters,
  onAddDriver,
}: Props) {
  const [contactRow, setContactRow] = useState<DashboardDriverRow | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);

  const logCashState = (row: DashboardDriverRow) => {
    if (!onLogCash) return null;
    const gate = logCashGateByDriver?.[row.id];
    const disabled = gate ? !gate.collectable : false;
    const reason = gate && !gate.collectable ? gate.reason : undefined;
    return { disabled, reason };
  };

  const rowMeta = (row: DashboardDriverRow) => {
    const displayName = row.name.trim() || 'Unknown Driver';
    const plate = row.licensePlate.trim();
    const assignment = row.vehicleLabel.trim();
    const unassigned =
      !row.vehicleId ||
      !assignment ||
      assignment.toLowerCase() === 'unassigned' ||
      assignment === '—';
    const busy = assignmentBusyDriverId === row.id;
    const phone = row.phone.trim() && row.phone.trim() !== '—' ? row.phone.trim() : 'No phone on file';
    return { displayName, plate, assignment, unassigned, busy, phone };
  };

  const carWords = (row: DashboardDriverRow, plateOnly = false) => {
    const { plate, assignment, unassigned } = rowMeta(row);
    if (unassigned) return <UnassignedChip />;
    return (
      <span className="flex min-w-0 items-center gap-2.5">
        {plate ? <PlateBox plate={plate} /> : null}
        {plateOnly && plate ? null : <span className="truncate text-[15px] text-slate-700">{assignment}</span>}
      </span>
    );
  };

  let blockState: ReactNode = null;
  if (!loading && failed) {
    blockState = (
      <BlockMessage
        tone="rose"
        icon={<Users className="h-7 w-7" />}
        title="Couldn't load your drivers"
        body="Check your connection, then try again."
      >
        <button type="button" className={primaryBtn} onClick={onRetry}>
          Try again
        </button>
      </BlockMessage>
    );
  } else if (!loading && rows.length === 0 && filtered) {
    blockState = (
      <BlockMessage
        icon={<SearchX className="h-7 w-7" />}
        title={searchQuery.trim() ? `No drivers match "${searchQuery.trim()}"` : 'No drivers match these filters'}
        body="Check the spelling, or clear the search and filters."
      >
        {searchQuery.trim() ? (
          <button type="button" className={secondaryBtn} onClick={onClearSearch}>
            Clear search
          </button>
        ) : null}
        <button type="button" className={secondaryBtn} onClick={onClearFilters}>
          Clear all filters
        </button>
      </BlockMessage>
    );
  } else if (!loading && rows.length === 0) {
    blockState = (
      <BlockMessage
        icon={<Users className="h-7 w-7" />}
        title="No drivers yet"
        body="Add your first driver to see who is on the road and which car they drive."
      >
        {onAddDriver ? (
          <button type="button" className={primaryBtn} onClick={onAddDriver}>
            <UserPlus className="h-4 w-4" />
            Add driver
          </button>
        ) : null}
      </BlockMessage>
    );
  }

  const sheetRow = sheet?.row ?? null;
  const sheetMeta = sheetRow ? rowMeta(sheetRow) : null;
  const sheetGate = sheetRow ? logCashState(sheetRow) : null;
  const sheetItem =
    'flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-semibold text-slate-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <>
      {/* Phone: one card per driver */}
      <div className="md:hidden" aria-busy={loading || undefined}>
        {loading ? (
          <div className="space-y-3" aria-hidden>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-[184px] animate-pulse rounded-3xl bg-white ring-1 ring-[#e9ecf5]" />
            ))}
          </div>
        ) : blockState ? (
          <div className="rounded-3xl bg-white ring-1 ring-[#e9ecf5]">{blockState}</div>
        ) : (
          <ul className="space-y-3">
            {rows.map((row) => {
              const { displayName, busy, phone } = rowMeta(row);
              return (
                <li
                  key={row.id}
                  className="rounded-3xl bg-white p-4 shadow-[0_10px_30px_-18px_rgba(30,41,90,0.35)] ring-1 ring-[#e9ecf5]"
                >
                  <div className="flex gap-3">
                    {/* Driver picture on top, their car below */}
                    <div className="flex shrink-0 flex-col items-center gap-2">
                      <PersonAvatar row={row} size="md" />
                      <span
                        className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-slate-500 ring-1 ring-[#e9ecf5]"
                        aria-hidden
                      >
                        {row.vehicleImage ? (
                          <img src={row.vehicleImage} alt="" className="h-full w-full bg-white object-contain" loading="lazy" />
                        ) : (
                          <Car className="h-5 w-5" />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          className="min-h-[44px] min-w-0 flex-1 text-left"
                          onClick={() => onOpenDriver?.(row.id)}
                        >
                          <span className="block break-words text-[16px] font-bold leading-snug text-slate-900">{displayName}</span>
                          <span className="block text-[13px] text-slate-500">{phone}</span>
                        </button>
                        <StatusChip status={row.status} />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setSheet({ row, mode: 'car' })}
                          aria-label={`Change car for ${displayName}`}
                          className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2 rounded-2xl bg-slate-50 px-3 text-left disabled:opacity-60"
                        >
                          <span className="min-w-0 flex-1">{carWords(row, true)}</span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        </button>
                        <button
                          type="button"
                          className={cn(secondaryBtn, 'w-12 shrink-0 px-0')}
                          aria-label={`More for ${displayName}`}
                          onClick={() => setSheet({ row, mode: 'actions' })}
                        >
                          <MoreHorizontal className="h-5 w-5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Desktop + tablet: table */}
      <div className="hidden md:block" aria-busy={loading || undefined}>
        <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_minmax(0,1fr)_auto] items-center gap-4 rounded-2xl bg-[#f1f3fb] px-5 py-3.5 text-[14px] font-semibold text-slate-600">
          <span>Driver</span>
          <span>Car</span>
          <span>Status</span>
          <span className="w-[148px] text-right">Actions</span>
        </div>
        {loading ? (
          <div aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex h-[76px] items-center gap-4 border-b border-[#eef0f7] px-5">
                <div className="h-10 w-10 animate-pulse rounded-full bg-slate-100" />
                <div className="h-3 w-40 animate-pulse rounded bg-slate-100" />
                <div className="ml-auto h-3 w-28 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : blockState ? (
          blockState
        ) : (
          <ul>
            {rows.map((row) => {
              const { displayName, unassigned, busy, phone } = rowMeta(row);
              const gate = logCashState(row);
              return (
                <li
                  key={row.id}
                  className="grid cursor-pointer grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_minmax(0,1fr)_auto] items-center gap-4 border-b border-[#eef0f7] px-5 py-3.5 last:border-b-0 hover:bg-slate-50/70"
                  role="button"
                  tabIndex={0}
                  aria-label={`Open driver ${displayName}`}
                  onClick={() => onOpenDriver?.(row.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenDriver?.(row.id);
                    }
                  }}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PersonAvatar row={row} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-semibold text-slate-900" title={displayName}>
                        {displayName}
                      </p>
                      <p className="truncate text-[14px] text-slate-500">{phone}</p>
                    </div>
                  </div>

                  <div className="min-w-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          disabled={busy}
                          className="group -mx-2 flex min-h-[44px] max-w-full items-center gap-2 rounded-xl px-2 text-left hover:bg-slate-100 disabled:opacity-60"
                          aria-label={`Change car for ${displayName}`}
                        >
                          {carWords(row)}
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[state=open]:opacity-100" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-56">
                        <DropdownMenuLabel>Car</DropdownMenuLabel>
                        <DropdownMenuItem disabled={busy} onClick={() => onAssignVehicle?.(row.id)}>
                          {unassigned ? 'Assign vehicle' : 'Assign another vehicle'}
                        </DropdownMenuItem>
                        {!unassigned ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem disabled={busy} onClick={() => onUnassignVehicle?.(row.id)}>
                              Unassign vehicle
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div>
                    <StatusChip status={row.status} />
                  </div>

                  <div
                    className="flex w-[148px] items-center justify-end gap-2"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={cn(secondaryBtn, 'min-h-[44px] px-4 text-[14px]')}
                      onClick={() => onOpenDriver?.(row.id)}
                    >
                      <Eye className="h-4 w-4" />
                      Open
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-slate-700 hover:bg-slate-50"
                          aria-label={`Actions for ${displayName}`}
                        >
                          <MoreHorizontal className="h-5 w-5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        <DropdownMenuItem onClick={() => onOpenDriver?.(row.id)}>View driver</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setContactRow(row)}>Contact</DropdownMenuItem>
                        {gate ? (
                          <DropdownMenuItem
                            disabled={gate.disabled}
                            className="flex-col items-start text-emerald-700 focus:text-emerald-800"
                            onClick={() => {
                              if (gate.disabled) return;
                              onLogCash?.(row.id, displayName);
                            }}
                          >
                            Log cash
                            {gate.reason ? (
                              <span className="text-xs font-normal text-slate-500">{gate.reason}</span>
                            ) : null}
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Phone sheets: driver actions + change car */}
      <ResponsiveDialog
        open={Boolean(sheet)}
        onOpenChange={(open) => {
          if (!open) setSheet(null);
        }}
      >
        <ResponsiveDialogContent className="sm:max-w-md">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {sheet?.mode === 'car' ? 'Change car' : sheetMeta?.displayName ?? 'Driver'}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className={sheet?.mode === 'car' ? undefined : 'sr-only'}>
              {sheet?.mode === 'car'
                ? `For ${sheetMeta?.displayName ?? 'this driver'}`
                : sheetMeta?.phone ?? ''}
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          {sheetRow && sheetMeta ? (
            <div className="space-y-1 pb-2">
              {sheet?.mode === 'car' ? (
                <>
                  <div className="mb-2 rounded-2xl bg-slate-50 px-3 py-3">{carWords(sheetRow)}</div>
                  <button
                    type="button"
                    className={sheetItem}
                    disabled={sheetMeta.busy}
                    onClick={() => {
                      setSheet(null);
                      onAssignVehicle?.(sheetRow.id);
                    }}
                  >
                    <Car className="h-5 w-5 text-indigo-600" />
                    {sheetMeta.unassigned ? 'Assign vehicle' : 'Assign another vehicle'}
                  </button>
                  {!sheetMeta.unassigned ? (
                    <button
                      type="button"
                      className={sheetItem}
                      disabled={sheetMeta.busy}
                      onClick={() => {
                        setSheet(null);
                        onUnassignVehicle?.(sheetRow.id);
                      }}
                    >
                      <Car className="h-5 w-5 text-slate-500" />
                      Unassign vehicle
                    </button>
                  ) : null}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={sheetItem}
                    onClick={() => {
                      setSheet(null);
                      onOpenDriver?.(sheetRow.id);
                    }}
                  >
                    <Eye className="h-5 w-5 text-indigo-600" />
                    View driver
                  </button>
                  <button
                    type="button"
                    className={sheetItem}
                    onClick={() => {
                      setSheet(null);
                      setContactRow(sheetRow);
                    }}
                  >
                    <Phone className="h-5 w-5 text-indigo-600" />
                    Contact
                  </button>
                  <button
                    type="button"
                    className={sheetItem}
                    onClick={() => setSheet({ row: sheetRow, mode: 'car' })}
                  >
                    <Car className="h-5 w-5 text-indigo-600" />
                    Change car
                  </button>
                  {sheetGate ? (
                    <button
                      type="button"
                      className={cn(sheetItem, 'text-emerald-700')}
                      disabled={sheetGate.disabled}
                      onClick={() => {
                        setSheet(null);
                        onLogCash?.(sheetRow.id, sheetMeta.displayName);
                      }}
                    >
                      <Banknote className="h-5 w-5" />
                      <span className="flex flex-col">
                        Log cash
                        {sheetGate.reason ? (
                          <span className="text-xs font-normal text-slate-500">{sheetGate.reason}</span>
                        ) : null}
                      </span>
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={Boolean(contactRow)}
        onOpenChange={(open) => {
          if (!open) setContactRow(null);
        }}
      >
        <ResponsiveDialogContent className="sm:max-w-md">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Contact</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{(contactRow?.name || 'Driver').trim()}</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-4">
              <Phone className="h-5 w-5 shrink-0 text-indigo-600" />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-slate-500">Phone</p>
                {contactRow?.phone?.trim() && contactRow.phone.trim() !== '—' ? (
                  <a
                    href={`tel:${contactRow.phone.trim()}`}
                    className="mt-0.5 block text-[15px] font-semibold text-slate-900"
                  >
                    {contactRow.phone.trim()}
                  </a>
                ) : (
                  <p className="mt-0.5 text-[15px] text-slate-500">No phone on file</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-4">
              <Mail className="h-5 w-5 shrink-0 text-indigo-600" />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-slate-500">Email</p>
                {contactRow?.email?.trim() ? (
                  <a
                    href={`mailto:${contactRow.email.trim()}`}
                    className="mt-0.5 block break-all text-[15px] font-semibold text-slate-900"
                  >
                    {contactRow.email.trim()}
                  </a>
                ) : (
                  <p className="mt-0.5 text-[15px] text-slate-500">No email on file</p>
                )}
              </div>
            </div>
            <button type="button" className={cn(secondaryBtn, 'w-full')} onClick={() => setContactRow(null)}>
              Close
            </button>
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}

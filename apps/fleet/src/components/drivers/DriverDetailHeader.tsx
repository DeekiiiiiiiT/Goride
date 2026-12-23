/**
 * Driver page header — Stitch: driver_page_header_and_toolbar_desktop / _tablet / _phone,
 * driver_header_inactive_and_licence_expired_variants (web + phone),
 * driver_page_the_actions_menu_open (web + phone).
 * Desktop/tablet: two-thirds identity (avatar, name, chips, IDs, three detail lines) + a soft
 * panel of numbers on the right. Phone: square avatar, name with the chip under it, a ⋮ menu in
 * the corner, plain detail lines and a 2 × 2 number panel with the fuel policy underneath.
 * Namespace lucide — Vite HMR must not TDZ named icons on driver detail.
 */
import * as React from 'react';
import { differenceInCalendarDays, startOfDay } from 'date-fns';
import * as Lucide from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../ui/utils';
import { DriverFuelPolicySelect } from './DriverFuelPolicySelect';
import { parseTripDate } from '../../utils/driverOperationalMetrics';
import { DriverAvatar, Plate, StatusChip, TierChip } from './look/lookPieces';
import { plainDate } from './list/DriversListView';
import './look/driversLook.css';
import { PhoneActionSheet, type PhoneSheetAction } from './look/PhoneActionSheet';
import { BarIcon, PhoneActions, PhoneAlert, usePhoneFrame } from '../phone/PhoneFrame';
import { MoneyPopup, btn } from '../money/moneyLook';
import { PhoneFacts, PhoneRow, PhoneRowList } from './look/PhoneRows';

const {
  Star,
  AlertTriangle,
  Calendar: CalendarIcon,
  Car: CarIcon,
  IdCard,
  Copy,
  MoreHorizontal,
  MoreVertical,
  NotebookPen,
  Trash2,
  Stethoscope,
  Info,
  Loader2,
} = Lucide;

/** Each tier gets its own colour (B-06). Kept for callers outside the header. */
export function tierBadgeClass(tierName: string): string {
  const t = tierName.trim().toLowerCase();
  if (t.includes('diamond')) return 'border-cyan-200 bg-cyan-50 text-cyan-800';
  if (t.includes('platinum')) return 'border-slate-700 bg-slate-800 text-slate-100';
  if (t.includes('gold')) return 'border-amber-200 bg-amber-100 text-amber-800';
  if (t.includes('silver')) return 'border-slate-200 bg-slate-100 text-slate-700';
  if (t.includes('bronze')) return 'border-orange-200 bg-orange-50 text-orange-800';
  return 'border-indigo-200 bg-indigo-50 text-indigo-700';
}

export type DriverDetailHeaderProps = {
  driverId: string;
  driverName: string;
  driver?: any;
  /** Tier to show — same source as the Drivers list (B-05). Empty = "Tier not set". */
  tierName?: string | null;
  /** While true and no tier yet, show a loading placeholder instead of a made-up tier. */
  tierLoading?: boolean;
  lifetimeTrips: number | null;
  performanceLoading: boolean;
  currentRating: number;
  ratingReady: boolean;
  tripsLabel: string;
  ratingLabel: string;
  /** Period completed trips from operational rollup when available (> 0). */
  periodCompletedCount?: number | null;
  /** The car as the Drivers list shows it (plate + name). */
  car?: { plate?: string; label?: string } | null;
  onAssignCar?: () => void;
  /** Shown only when the driver has a car. */
  onUnassignCar?: () => void;
  onRemove?: () => void;
  onCheckTrips?: () => void;
  checkTripsLoading?: boolean;
  /** Opens the Add note pop-up (also on the toolbar). */
  onAddNote?: () => void;
  /** Opens the Update licence pop-up; shown next to an expired or missing licence. */
  onUpdateLicence?: () => void;
  /** Phones show this card on the Overview tab only; the name and actions are in the top bar on every tab. */
  showOnPhone?: boolean;
};

function shortId(id: string): string {
  const s = String(id || '');
  return s.length > 8 ? `…${s.slice(-6)}` : s;
}

function copyValue(label: string, value: string) {
  if (!navigator.clipboard?.writeText) {
    toast.error(`Couldn't copy ${label}`);
    return;
  }
  void navigator.clipboard.writeText(value).then(
    () => toast.success(`${label} copied`),
    () => toast.error(`Couldn't copy ${label}`),
  );
}

/** "Account ID …900003  [copy]" — the copy button is 44px on phones (with a "Copy" word). */
function CopyId({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-center justify-between gap-2 md:inline-flex md:justify-start">
      <span>
        {label} <span className="font-medium text-[var(--rfd-ink)] md:font-normal md:text-inherit">{shortId(value)}</span>
      </span>
      <button
        type="button"
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2 text-[var(--rfd-muted)] transition-colors hover:bg-[var(--rfd-panel)] hover:text-[var(--rfd-primary)] max-md:bg-[var(--rfd-panel)] max-md:text-[13px] max-md:font-semibold max-md:text-[var(--rfd-ink)] md:min-h-8 md:min-w-8 md:px-0"
        aria-label={`Copy ${label}`}
        title={value}
        onClick={() => copyValue(label, value)}
      >
        <Copy className="h-4 w-4" aria-hidden="true" />
        <span className="md:hidden">Copy</span>
      </button>
    </span>
  );
}

/** One number in the side panel: stacked on phones, a label/value row from tablet up. */
function Stat({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 md:min-h-9 md:flex-row md:items-center md:justify-between md:gap-3', className)}>
      <span className="text-[13px] text-[var(--rfd-body)] md:text-[14px]">{label}</span>
      <span className="md:text-right">{children}</span>
    </div>
  );
}

export function DriverDetailHeader({
  driverId,
  driverName,
  driver,
  tierName,
  tierLoading = false,
  lifetimeTrips,
  performanceLoading,
  currentRating,
  ratingReady,
  tripsLabel,
  ratingLabel,
  periodCompletedCount,
  car,
  onAssignCar,
  onUnassignCar,
  onRemove,
  onCheckTrips,
  checkTripsLoading = false,
  onAddNote,
  onUpdateLicence,
  showOnPhone = true,
}: DriverDetailHeaderProps) {
  const status = String(driver?.status || 'Active');
  const inactive = status.toLowerCase() === 'inactive';

  const fallbackVehicle = React.useMemo(() => {
    const fromDriver = String(driver?.vehicle || '').trim();
    return fromDriver && fromDriver !== 'Unassigned' ? fromDriver : null;
  }, [driver?.vehicle]);

  const memberSince = plainDate(driver?.createdAt || driver?.joinedAt || driver?.memberSince || driver?.created_at);
  const licenceNumber = String(driver?.licenseNumber || '').trim() || null;
  const licenceExpiry = plainDate(driver?.licenseExpiry);

  const expiredDays = React.useMemo(() => {
    const raw = driver?.licenseExpiry;
    if (!raw) return null;
    const d = parseTripDate(String(raw).slice(0, 10));
    if (!d) return null;
    const days = differenceInCalendarDays(startOfDay(new Date()), d);
    return days > 0 ? days : null;
  }, [driver?.licenseExpiry]);
  // An inactive driver can't take trips anyway — only active drivers get the red "can't take trips" chip.
  const blocked = !inactive && (driver?.dispatchBlocked === true || expiredDays != null);
  const licenceNeedsUpdate = expiredDays != null || !licenceNumber;

  const hasMenu = Boolean(onAssignCar || onUnassignCar || onRemove || onCheckTrips || onAddNote);
  const hasCar = Boolean(car || fallbackVehicle);

  const iconClass = 'hidden h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)] md:block';

  /** Phone: the ⋮ opens a bottom sheet. The IDs live here too, so the card stays short. */
  const phone = usePhoneFrame() !== null;
  const [phoneMenuOpen, setPhoneMenuOpen] = React.useState(false);
  const [phoneDetailsOpen, setPhoneDetailsOpen] = React.useState(false);
  const phoneActions: PhoneSheetAction[] = [
    ...(onAssignCar
      ? [{ key: 'car', label: hasCar ? 'Change car' : 'Assign car', icon: <CarIcon className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: onAssignCar }]
      : []),
    ...(onUnassignCar
      ? [{ key: 'unassign', label: 'Unassign car', icon: <CarIcon className="h-5 w-5" />, onSelect: onUnassignCar }]
      : []),
    ...(onAddNote
      ? [{ key: 'note', label: 'Add note', icon: <NotebookPen className="h-5 w-5" />, tint: 'bg-violet-100 text-violet-600', onSelect: onAddNote }]
      : []),
    { key: 'copy-account', label: 'Copy account ID', icon: <Copy className="h-5 w-5" />, groupStart: 'IDs', onSelect: () => copyValue('Account ID', driverId) },
    ...(driver?.uberDriverId
      ? [{ key: 'copy-uber', label: 'Copy Uber ID', icon: <Copy className="h-5 w-5" />, onSelect: () => copyValue('Uber ID', String(driver.uberDriverId)) }]
      : []),
    ...(driver?.inDriveDriverId
      ? [{ key: 'copy-indrive', label: 'Copy inDrive ID', icon: <Copy className="h-5 w-5" />, onSelect: () => copyValue('inDrive ID', String(driver.inDriveDriverId)) }]
      : []),
    ...(onCheckTrips
      ? [{ key: 'check', label: 'Check trips and money match', icon: <Stethoscope className="h-5 w-5" />, groupStart: 'Support tools', disabled: checkTripsLoading, onSelect: onCheckTrips }]
      : []),
    ...(onRemove ? [{ key: 'remove', label: 'Remove from fleet', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true as const, onSelect: onRemove }] : []),
  ];

  if (phone) {
    const expiredText = expiredDays == null ? null : expiredDays === 1 ? 'Licence expired yesterday' : `Licence expired ${expiredDays} days ago`;
    const blockedText = expiredDays != null || !driver?.dispatchBlockReason ? 'Licence expired' : String(driver.dispatchBlockReason);
    const carText = car ? [car.plate, car.label].filter(Boolean).join(' · ') : fallbackVehicle;
    return (
      <div className={cn('rfd', !showOnPhone && 'hidden')}>
        <PhoneActions order={5}>
          <BarIcon label={`More actions for ${driverName}`} icon={MoreVertical} aria-haspopup="dialog" onClick={() => setPhoneMenuOpen(true)} />
        </PhoneActions>
        <PhoneActionSheet open={phoneMenuOpen} onOpenChange={setPhoneMenuOpen} title={driverName} actions={phoneActions} />
        {licenceNeedsUpdate ? (
          <PhoneAlert
            id="driver-licence"
            tone={expiredText ? 'danger' : 'warning'}
            title={expiredText || 'No licence on file'}
            body={blocked ? "This driver can't take trips." : undefined}
            actionLabel={onUpdateLicence ? 'Update licence' : undefined}
            onAction={onUpdateLicence}
          />
        ) : null}
        {inactive ? (
          <PhoneAlert
            id="driver-inactive"
            tone="danger"
            title="This driver is inactive"
            body="Collect and switch off their fuel card. Any cash they still hold can still be logged and settled here."
          />
        ) : null}
        <PhoneRowList label="Driver">
          <PhoneRow
            lead={<DriverAvatar id={driverId} name={driverName} avatarUrl={driver?.avatarUrl} size={44} />}
            title="Driver details"
            sub={carText || 'No car'}
            chip={
              blocked ? (
                <span className="rfd-chip rfd-chip-bad">Can&apos;t take trips</span>
              ) : (
                <StatusChip status={status} />
              )
            }
            onClick={() => setPhoneDetailsOpen(true)}
          />
        </PhoneRowList>
        <MoneyPopup
          open={phoneDetailsOpen}
          onOpenChange={setPhoneDetailsOpen}
          title="Driver details"
          footer={
            onUpdateLicence && licenceNeedsUpdate ? (
              <button type="button" className={btn.primary} onClick={() => { setPhoneDetailsOpen(false); onUpdateLicence(); }}>
                Update licence
              </button>
            ) : undefined
          }
        >
          <div className="rfd">
            <PhoneFacts
              items={[
                { label: 'Status', value: <StatusChip status={status} /> },
                blocked && { label: "Can't take trips", value: blockedText, tone: 'bad' },
                { label: 'Vehicle', value: carText || 'Unassigned' },
                { label: 'Tier', value: <TierChip tier={tierName} loading={tierLoading && !tierName} /> },
                { label: ratingLabel, value: performanceLoading ? '…' : ratingReady && currentRating > 0 ? `${currentRating.toFixed(1)} ★` : '—' },
                { label: `Total ${tripsLabel.toLowerCase()}`, value: performanceLoading ? '…' : lifetimeTrips != null ? lifetimeTrips.toLocaleString('en-US') : '—' },
                { label: `${tripsLabel} this period`, value: periodCompletedCount != null && periodCompletedCount > 0 ? periodCompletedCount.toLocaleString('en-US') : '—' },
                memberSince && { label: 'Member since', value: memberSince },
                { label: 'Licence', note: expiredText || (licenceExpiry ? `Expires ${licenceExpiry}` : undefined), value: licenceNumber || 'Not on file', tone: expiredText ? 'bad' : undefined },
              ]}
            />
            <div className="border-t border-[#eef0f6] pt-3">
              <DriverFuelPolicySelect driver={driver} driverId={driverId} />
            </div>
          </div>
        </MoneyPopup>
      </div>
    );
  }

  return (
    <div className={cn('rfd space-y-4', !showOnPhone && 'max-md:hidden')}>
      <section
        className="rfd-card relative grid grid-cols-1 gap-4 p-4 md:gap-6 md:p-6 lg:grid-cols-3"
        aria-label={`${driverName} summary`}
      >
        <div className="flex min-w-0 flex-col gap-4 md:gap-6 lg:col-span-2">
          {/* Avatar, name, chips, IDs, actions menu */}
          <div className="flex items-start gap-3.5 max-md:items-center md:gap-5">
            <span
              className={cn(
                'shrink-0 [&>span]:!h-14 [&>span]:!w-14 [&>span]:!rounded-2xl [&>span]:!text-[20px] md:[&>span]:!h-[72px] md:[&>span]:!w-[72px] md:[&>span]:!rounded-full md:[&>span]:!text-[24px]',
                inactive && '[&>span]:!bg-none [&>span]:!bg-rose-100 [&>span]:!text-rose-700 dark:[&>span]:!bg-rose-500/20 dark:[&>span]:!text-rose-200',
              )}
            >
              <DriverAvatar id={driverId} name={driverName} avatarUrl={driver?.avatarUrl} size={72} />
            </span>
            <div className="min-w-0 flex-1 md:pt-1">
              <div className="flex flex-col items-start gap-1.5 md:flex-row md:flex-wrap md:items-center md:gap-3">
                <h1 className="rfd-h2 break-words max-md:hidden !text-[22px] !leading-7 md:!text-[28px] md:!leading-9">{driverName}</h1>
                <span className="flex flex-wrap items-center gap-2">
                  <StatusChip status={status} />
                  {blocked ? (
                    <span className="rfd-chip rfd-chip-bad">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      {expiredDays != null || !driver?.dispatchBlockReason
                        ? "Can't take trips — licence expired"
                        : `Can't take trips — ${driver.dispatchBlockReason}`}
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="mt-1 hidden flex-wrap items-center gap-x-4 text-[14px] text-[var(--rfd-body)] md:flex">
                <CopyId label="Account ID" value={driverId} />
                {driver?.uberDriverId ? <CopyId label="Uber ID" value={String(driver.uberDriverId)} /> : null}
                {driver?.inDriveDriverId ? <CopyId label="inDrive ID" value={String(driver.inDriveDriverId)} /> : null}
              </div>
            </div>
            {hasMenu ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="absolute right-3 top-3 hidden h-11 w-11 md:inline-flex shrink-0 items-center justify-center rounded-full text-[var(--rfd-body)] transition-colors hover:bg-[var(--rfd-panel)] hover:text-[var(--rfd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rfd-primary)] data-[state=open]:bg-[var(--rfd-panel)] md:static md:rounded-xl md:border-[1.5px] md:border-[var(--rfd-border)] md:bg-[var(--rfd-card)]"
                    aria-label={`More actions for ${driverName}`}
                  >
                    <MoreVertical className="h-5 w-5 md:hidden" aria-hidden="true" />
                    <MoreHorizontal className="hidden h-5 w-5 md:block" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="rfd w-[min(340px,calc(100vw-32px))] rounded-3xl border-[var(--rfd-line)] bg-[var(--rfd-card)] p-2 shadow-[0_24px_60px_-12px_rgb(15_23_42/0.28)]"
                >
                  {onAssignCar ? (
                    <DropdownMenuItem className="min-h-12 gap-3 rounded-2xl px-4 text-[15px] font-medium" onSelect={onAssignCar}>
                      <CarIcon className="h-5 w-5 text-[var(--rfd-primary)]" aria-hidden="true" />
                      {hasCar ? 'Change car' : 'Assign car'}
                    </DropdownMenuItem>
                  ) : null}
                  {onUnassignCar ? (
                    <DropdownMenuItem className="min-h-12 gap-3 rounded-2xl px-4 text-[15px] font-medium" onSelect={onUnassignCar}>
                      <CarIcon className="h-5 w-5 text-[var(--rfd-muted)]" aria-hidden="true" />
                      Unassign car
                    </DropdownMenuItem>
                  ) : null}
                  {onRemove ? (
                    <DropdownMenuItem
                      className="min-h-12 gap-3 rounded-2xl px-4 text-[15px] font-medium text-rose-600 focus:bg-rose-50 focus:text-rose-700 dark:focus:bg-rose-500/10"
                      onSelect={onRemove}
                    >
                      <Trash2 className="h-5 w-5 text-rose-600" aria-hidden="true" />
                      Remove from fleet
                    </DropdownMenuItem>
                  ) : null}
                  {onAddNote ? (
                    <DropdownMenuItem className="min-h-12 gap-3 rounded-2xl px-4 text-[15px] font-medium" onSelect={onAddNote}>
                      <NotebookPen className="h-5 w-5 text-[var(--rfd-muted)]" aria-hidden="true" />
                      Add note
                    </DropdownMenuItem>
                  ) : null}
                  {onCheckTrips ? (
                    <>
                      {onAssignCar || onUnassignCar || onRemove || onAddNote ? <DropdownMenuSeparator className="mx-2 my-1.5" /> : null}
                      <DropdownMenuLabel className="px-4 pb-0.5 pt-1.5 text-[13px] font-medium text-[var(--rfd-body)]">
                        Support tools
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        className="min-h-12 gap-3 rounded-2xl px-4 text-[15px] font-medium"
                        disabled={checkTripsLoading}
                        onSelect={onCheckTrips}
                      >
                        {checkTripsLoading ? (
                          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Stethoscope className="h-5 w-5 text-[var(--rfd-muted)]" aria-hidden="true" />
                        )}
                        Check trips and money match
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>

          {/* Detail lines. Icons and the muted label/ink value split follow Stitch per size. */}
          <ul className="space-y-2 text-[14px] text-[var(--rfd-body)] md:space-y-2.5 md:pl-1 md:text-[16px]">
            <li className="flex flex-wrap items-center gap-2 md:gap-2.5">
              <CarIcon className={iconClass} aria-hidden="true" />
              <span className="max-md:flex-1">Vehicle</span>
              {car ? (
                <>
                  {car.plate ? <Plate>{car.plate}</Plate> : null}
                  {car.label ? <span className="hidden md:inline">{car.label}</span> : null}
                </>
              ) : fallbackVehicle ? (
                <span className="text-[var(--rfd-ink)]">{fallbackVehicle}</span>
              ) : (
                <span className="rfd-chip rfd-chip-neutral">Unassigned</span>
              )}
            </li>
            {memberSince ? (
              <li className="flex items-center gap-2 md:gap-2.5">
                <CalendarIcon className={iconClass} aria-hidden="true" />
                <span>
                  Member since <span className="font-medium text-[var(--rfd-ink)] md:font-normal md:text-inherit">{memberSince}</span>
                </span>
              </li>
            ) : null}
            <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <IdCard className={iconClass} aria-hidden="true" />
              <span className="min-w-0">
                Licence{' '}
                <span className="font-medium text-[var(--rfd-ink)] md:font-normal md:text-inherit">{licenceNumber || 'not on file'}</span>
                {licenceExpiry ? (
                  <>
                    {' · '}Expires{' '}
                    <span className="font-medium text-[var(--rfd-ink)] md:font-normal md:text-inherit">{licenceExpiry}</span>
                  </>
                ) : null}
              </span>
              {expiredDays != null ? (
                <span className="basis-full font-semibold text-rose-600 dark:text-rose-300 md:basis-auto">
                  {inactive ? 'Licence expired' : expiredDays === 1 ? 'Expired yesterday' : `Expired ${expiredDays} days ago`}
                </span>
              ) : null}
              {onUpdateLicence && licenceNeedsUpdate ? (
                <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm md:ml-1" onClick={onUpdateLicence}>
                  Update licence
                </button>
              ) : null}
            </li>
          </ul>
        </div>

        {/* Number panel */}
        <div className="rfd-panel grid grid-cols-2 gap-x-4 gap-y-3 self-start p-3.5 md:grid-cols-1 md:gap-y-1 md:p-5">
          <Stat label="Tier" className="order-1">
            <TierChip tier={tierName} loading={tierLoading && !tierName} />
          </Stat>
          <Stat label={ratingLabel} className="order-2 md:order-5">
            {performanceLoading ? (
              <span className="rfd-skel inline-block h-5 w-14" />
            ) : ratingReady && currentRating > 0 ? (
              <span className="rfd-num inline-flex items-center gap-1 text-[20px] font-bold text-amber-600 md:text-[17px]">
                {currentRating.toFixed(1)} <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden="true" />
              </span>
            ) : (
              <span className="text-[var(--rfd-muted)]">—</span>
            )}
          </Stat>
          <Stat label={`Total ${tripsLabel.toLowerCase()}`} className="order-3">
            {performanceLoading ? (
              <span className="rfd-skel inline-block h-5 w-12" />
            ) : (
              <span className="rfd-num text-[20px] font-bold text-[var(--rfd-ink)] md:text-[17px]">
                {lifetimeTrips != null ? lifetimeTrips.toLocaleString('en-US') : '—'}
              </span>
            )}
          </Stat>
          <Stat label={`${tripsLabel} this period`} className="order-4">
            <span className="rfd-num text-[20px] font-bold text-[var(--rfd-ink)] md:text-[17px]">
              {periodCompletedCount != null && periodCompletedCount > 0 ? periodCompletedCount.toLocaleString('en-US') : '—'}
            </span>
          </Stat>
          <div className="order-6 col-span-2 border-t border-[var(--rfd-line)] pt-2 md:order-none md:col-span-1 md:border-0 md:pt-0">
            <DriverFuelPolicySelect driver={driver} driverId={driverId} />
          </div>
        </div>
      </section>

      {inactive ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[15px] leading-6 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
        >
          <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          This driver is inactive. Collect and switch off their fuel card. Any cash they still hold can still be logged and
          settled here.
        </div>
      ) : null}
    </div>
  );
}

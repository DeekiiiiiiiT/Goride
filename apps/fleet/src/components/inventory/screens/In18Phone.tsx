/**
 * Phone Inventory home (Stitch "Inventory home — phone"): Receive + ⋯, three number cards, then one row
 * per section; each row opens a full-screen section with "Back to Inventory".
 * The old phone-only stock list, kit list and barcode drawer are gone: the barcode button did nothing
 * (scanning was removed in Rev 52) and the sections now show the same screens as desktop, in phone parts.
 */
import type { ReactNode } from 'react';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import type { InventoryTabId } from '../InventoryTabs';
import { useInventoryLive } from '../inventoryLive';
import { useInventoryShell } from '../InventoryShellContext';
import { chainCheckLine } from '../inventoryData';
import { downloadInventoryExportCsv } from '../inventoryDownload';
import { useFleetTimezone } from '../../../utils/timezoneDisplay';
import { ValueSkeleton } from '../../ui/LoadingSkeletons';

export function In18Phone({ onOpenSection }: { onOpenSection: (tab: InventoryTabId) => void }) {
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const timezone = useFleetTimezone();
  const nightly = chainCheckLine(live.chainCheckedAt, live.chainCheckOk, timezone);
  const nightlyBad = live.chainCheckOk === false || nightly.stale;
  const firstLoading = shell.loading && !shell.overview;
  const missingCars = live.kitVehicles.filter((v) => v.missingLines + v.shortLines > 0);
  const missingItems = missingCars.reduce((n, v) => n + v.missingLines + v.shortLines, 0);
  const outCount = live.lowOrOut.filter((n) => n.status === 'out').length;
  const lowCount = live.lowOrOut.length - outCount;
  let today = '';
  try {
    today = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: timezone || undefined,
    }).format(new Date());
  } catch {
    today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  }

  const menu = [
    ...(!shell.readOnly ? [{ label: 'Issue', icon: 'grid_view', onClick: () => shell.openIssue() }] : []),
    {
      label: 'History',
      icon: 'history',
      onClick: () => {
        shell.setMovementItemId(null);
        onOpenSection('movements');
      },
    },
    { label: 'Settings', icon: 'settings', onClick: () => shell.openModal('inventory-settings') },
    { label: 'Locations', icon: 'warehouse', onClick: () => shell.openModal('locations-bins') },
    { label: 'Setup guide', icon: 'menu_book', onClick: () => shell.openModal('first-time-setup') },
    { label: 'Export', icon: 'download', onClick: () => void downloadInventoryExportCsv() },
  ];

  return (
    <div className="fleet-inventory-stitch inventory-stitch-root px-4 pt-6 pb-28 flex flex-col gap-5">
      <div>
        <h1 className="font-headline-xl text-headline-xl text-on-surface">Inventory</h1>
        <p className="text-[15px] leading-[22px] text-on-surface-variant mt-1">
          What you have, where it is, and what every car is missing.
        </p>
      </div>

      <div className="flex items-center gap-3">
        {!shell.readOnly ? (
          <button
            type="button"
            onClick={() => shell.openModal('receive')}
            className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">move_to_inbox</span>
            Receive
          </button>
        ) : (
          <div className="flex-1" />
        )}
        <InventoryOverflowMenu items={menu} title="More actions" />
      </div>

      <TopCard bar="#4f46e5">
        <p className="text-[15px] font-medium text-on-surface">Stock value</p>
        <div className="font-stat-lg text-stat-lg text-on-surface tabular-nums mt-1">
          {firstLoading ? <ValueSkeleton className="h-9 w-48" /> : live.totalStockValue}
        </div>
        <div className="text-[13px] text-on-surface-variant mt-2">
          {firstLoading ? <ValueSkeleton className="h-3 w-48" /> : <>{live.inStoreValue} in store · {live.onCarsValue} on cars</>}
        </div>
      </TopCard>

      <div className="grid grid-cols-2 gap-3">
        <TopCard bar="#b45309">
          <p className="text-[15px] font-medium text-on-surface">Low or out</p>
          <div className="font-stat-lg text-stat-lg text-on-surface tabular-nums mt-1" data-testid="low-or-out-count">
            {firstLoading ? <ValueSkeleton className="h-9 w-10" /> : live.lowStockCount}
          </div>
          <p className="text-[13px] text-on-surface-variant mt-2">
            {firstLoading
              ? null
              : live.lowOrOut.length === 0
                ? 'Nothing low'
                : [outCount ? `${outCount} out` : '', lowCount ? `${lowCount} low` : ''].filter(Boolean).join(' · ')}
          </p>
        </TopCard>
        <TopCard bar="#0369a1">
          <p className="text-[15px] font-medium text-on-surface">Cars with a full kit</p>
          <div className="font-stat-lg text-stat-lg text-on-surface tabular-nums mt-1">
            {firstLoading ? <ValueSkeleton className="h-9 w-16" /> : <>{live.kitFullCount} of {live.kitVehicleCount}</>}
          </div>
          <p className="text-[13px] text-on-surface-variant mt-2">
            {firstLoading
              ? null
              : missingCars.length
                ? `${missingCars.length} car${missingCars.length === 1 ? '' : 's'} missing ${missingItems} item${missingItems === 1 ? '' : 's'}`
                : 'Every car is full'}
          </p>
        </TopCard>
      </div>

      <nav className="flex flex-col gap-3" aria-label="Inventory sections">
        <SectionRow
          icon="notifications"
          tone="bg-[#ffe4e6] text-[#e11d48]"
          title="Overview"
          sub={`${live.openAlertCount} open alert${live.openAlertCount === 1 ? '' : 's'} · ${live.lowStockCount} low or out`}
          badge={live.openAlertCount}
          badgeTone="bg-[#ffe4e6] text-[#e11d48]"
          onClick={() => onOpenSection('overview')}
        />
        <SectionRow
          icon="inventory_2"
          tone="bg-[rgba(226,223,255,0.6)] text-[#4f46e5]"
          title="Stock"
          sub={`${live.stockItemCount} item${live.stockItemCount === 1 ? '' : 's'} · ${live.inStoreValue} in store`}
          badge={live.stockItemCount}
          badgeTone="bg-[rgba(226,223,255,0.6)] text-[#3525cd]"
          onClick={() => onOpenSection('stock')}
        />
        <SectionRow
          icon="directions_car"
          tone="bg-[#e0f2fe] text-[#0369a1]"
          title="Vehicle kits"
          sub={`${live.kitFullCount} of ${live.kitVehicleCount} full · ${missingItems} item${missingItems === 1 ? '' : 's'} missing`}
          badge={live.kitVehicleCount}
          badgeTone="bg-[rgba(226,223,255,0.6)] text-[#3525cd]"
          onClick={() => onOpenSection('vehicle-kits')}
        />
      </nav>

      <div className="flex flex-col gap-1 text-[15px] leading-[22px] text-on-surface-variant">
        <p className="flex items-start gap-2" data-testid="nightly-check-line-wrap">
          <span className={`mt-2 w-2 h-2 rounded-full shrink-0 ${nightlyBad ? 'bg-[#e11d48]' : 'bg-[#0369a1]'}`} aria-hidden="true" />
          <span className={nightlyBad ? 'text-[#e11d48] font-semibold' : ''} data-testid="nightly-check-line">{nightly.text}</span>
        </p>
        <p className="pl-4">Today is {today}.</p>
      </div>
    </div>
  );
}

function TopCard({ bar, children }: { bar: string; children: ReactNode }) {
  return (
    <div className="relative inv-card overflow-hidden p-5 pt-6">
      <div className="absolute top-0 left-0 right-0 h-1.5" style={{ background: bar }} aria-hidden="true" />
      {children}
    </div>
  );
}

function SectionRow({
  icon,
  tone,
  title,
  sub,
  badge,
  badgeTone,
  onClick,
}: {
  icon: string;
  tone: string;
  title: string;
  sub: string;
  badge: number;
  badgeTone: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="inv-card w-full min-h-[76px] px-4 py-3 flex items-center gap-3 text-left">
      <span className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${tone}`}>
        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">{icon}</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-headline-sm text-[19px] leading-6 font-bold text-on-surface">{title}</span>
        <span className="block text-[14px] leading-5 text-on-surface-variant truncate">{sub}</span>
      </span>
      <span className={`min-w-[36px] h-7 px-2 rounded-full flex items-center justify-center text-[14px] font-semibold tabular-nums shrink-0 ${badgeTone}`}>
        {badge}
      </span>
      <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-on-surface shrink-0">chevron_right</span>
    </button>
  );
}

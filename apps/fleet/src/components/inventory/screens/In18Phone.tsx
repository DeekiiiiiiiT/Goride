/**
 * Phone Inventory home (Stitch "Inventory home — phone"): Receive + ⋯, three number cards, then one row
 * per section; each row opens a full-screen section with "Back to Inventory".
 * The old phone-only stock list, kit list and barcode drawer are gone: the barcode button did nothing
 * (scanning was removed in Rev 52) and the sections now show the same screens as desktop, in phone parts.
 */
import { PhoneAlert } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { InventoryPhoneBar, InventoryPhoneMainButton } from '../InventoryPhoneContext';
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
    <div className="fleet-inventory-stitch inventory-stitch-root flex flex-col gap-3">
      <InventoryPhoneBar menu={menu} />
      {nightlyBad && !firstLoading ? <PhoneAlert id="inventory-nightly" tone="warning" title="Stock check" body={nightly.text} /> : null}
      {!shell.readOnly ? <InventoryPhoneMainButton icon="move_to_inbox" label="Receive" onClick={() => shell.openModal('receive')} /> : null}

      <PhoneStats
        items={[
          { label: 'Stock value', value: firstLoading ? <ValueSkeleton className="h-5 w-24" /> : live.totalStockValue },
          { label: 'Low or out', value: firstLoading ? <ValueSkeleton className="h-5 w-8" /> : live.lowStockCount, tone: live.lowStockCount ? 'warn' : undefined, testId: 'low-or-out-count' },
          { label: 'Full kits', value: firstLoading ? <ValueSkeleton className="h-5 w-12" /> : `${live.kitFullCount} of ${live.kitVehicleCount}` },
        ]}
      />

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
    <button type="button" onClick={onClick} className="inv-card w-full min-h-[68px] px-4 py-2.5 flex items-center gap-3 text-left">
      <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${tone}`}>
        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">{icon}</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-headline-sm text-[17px] leading-6 font-bold text-on-surface">{title}</span>
        <span className="block text-[13px] leading-[18px] text-on-surface-variant">{sub}</span>
      </span>
      <span className={`min-w-[36px] h-7 px-2 rounded-full flex items-center justify-center text-[14px] font-semibold tabular-nums shrink-0 ${badgeTone}`}>
        {badge}
      </span>
      <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-on-surface shrink-0">chevron_right</span>
    </button>
  );
}

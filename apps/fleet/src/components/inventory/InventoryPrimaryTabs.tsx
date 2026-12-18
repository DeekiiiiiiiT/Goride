import type { InventoryTabId } from './InventoryTabs';
import { useInventoryLive } from './inventoryLive';
import { useInventoryShell } from './InventoryShellContext';

/**
 * Three tabs only (3 Dec cut-down). Assets lives inside Stock (Serial-numbered
 * switch), Alerts inside Overview (Needs action + All alerts), Movements behind
 * the History button. Their old ?tab= links still open as sub-views.
 */
const TABS: { id: InventoryTabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'stock', label: 'Stock' },
  { id: 'vehicle-kits', label: 'Vehicle kits' },
];

/** Which of the 3 tabs a view belongs to (null = sub-view of its own, e.g. History). */
export function parentTabOf(tab: InventoryTabId): InventoryTabId | null {
  if (tab === 'assets') return 'stock';
  if (tab === 'alerts') return 'overview';
  if (tab === 'movements') return null;
  return tab;
}

/** Sub-views reached by a button, shown as an extra closable pill while open. */
const SUB_VIEW_LABEL: Partial<Record<InventoryTabId, string>> = {
  movements: 'History',
  alerts: 'All alerts',
};

type Variant = 'pill' | 'segment' | 'ledger';

/** Stitch: one white pill track, the open tab a gradient pill (look lives in inventory.css → .inv-tabs). */
const WRAP: Record<Variant, string> = {
  ledger: 'inv-tabs w-fit',
  segment: 'inv-tabs w-fit',
  pill: 'inv-tabs w-fit',
};

const ACTIVE: Record<Variant, string> = {
  ledger: '',
  segment: '',
  pill: '',
};

const BASE = 'transition-colors';

export function InventoryPrimaryTabs({ variant = 'pill' }: { variant?: Variant }) {
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const activeTab = parentTabOf(shell.tab);
  const subLabel = SUB_VIEW_LABEL[shell.tab];

  return (
    <div className={WRAP[variant]} role="tablist" aria-label="Inventory sections">
      {TABS.map((t) => {
        const active = activeTab === t.id && !subLabel;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => shell.setTab(t.id)}
            className={`${BASE} ${active ? ACTIVE[variant] : ''}`}
          >
            {t.label}
            {t.id === 'overview' && live.openAlertCount > 0 ? (
              <span
                className="min-w-[22px] h-[18px] px-1.5 inline-flex items-center justify-center rounded-full bg-[#e11d48] text-white text-[11px] font-bold tabular-nums"
                title={`${live.openAlertCount} open alert${live.openAlertCount === 1 ? '' : 's'}`}
              >
                {live.openAlertCount}
              </span>
            ) : null}
          </button>
        );
      })}
      {subLabel ? (
        <span className={`${BASE} ${ACTIVE[variant]} pr-space-xs`} role="tab" aria-selected="true">
          {subLabel}
          <button
            type="button"
            onClick={() => shell.setTab(parentTabOf(shell.tab) ?? 'overview')}
            aria-label={`Close ${subLabel}`}
            title={`Close ${subLabel}`}
            className="!min-h-0 w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/20"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </span>
      ) : null}
    </div>
  );
}

/** "History" header button — opens Movements (every stock change, kept forever). */
export function InventoryHistoryButton({ className = '' }: { className?: string }) {
  const shell = useInventoryShell();
  return (
    <button
      type="button"
      onClick={() => {
        shell.setMovementItemId(null);
        shell.setTab('movements');
      }}
      title="Every stock change, kept forever"
      className={`h-12 px-4 flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-on-surface transition-colors text-[15px] font-semibold ${className}`}
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">history</span>
      <span>History</span>
    </button>
  );
}

/** Store items / Serial-numbered switch at the top of Stock (Assets folded in). */
export function StockViewSwitch() {
  const shell = useInventoryShell();
  const serial = shell.tab === 'assets';
  const btn = (on: boolean) =>
    `min-h-[36px] px-space-md py-1.5 rounded-md font-body-sm text-body-sm whitespace-nowrap flex items-center gap-space-xs transition-colors ${
      on ? 'bg-surface-container-lowest text-on-surface font-semibold shadow-sm' : 'text-on-surface-variant hover:text-on-surface font-medium'
    }`;
  return (
    <div className="flex items-center gap-space-xs bg-surface-container p-1 rounded-lg w-fit" role="tablist" aria-label="Stock view">
      <button type="button" role="tab" aria-selected={!serial} className={btn(!serial)} onClick={() => shell.setTab('stock')}>
        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">inventory_2</span>
        Store items
      </button>
      <button type="button" role="tab" aria-selected={serial} className={btn(serial)} onClick={() => shell.setTab('assets')}>
        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">qr_code_2</span>
        Serial-numbered
      </button>
    </div>
  );
}

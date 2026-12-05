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

const WRAP: Record<Variant, string> = {
  ledger: 'flex items-center gap-space-xs overflow-x-auto py-1 w-full max-w-full',
  segment: 'flex items-center gap-space-xs bg-surface-container-high p-1 rounded-lg overflow-x-auto w-full max-w-full',
  pill: 'flex items-center overflow-x-auto p-1 bg-surface-container rounded-xl w-fit max-w-full',
};

const ACTIVE: Record<Variant, string> = {
  ledger: 'bg-primary text-on-primary font-semibold shadow-sm',
  segment: 'bg-surface-container-lowest text-primary font-semibold shadow-sm',
  pill: 'bg-surface-container-lowest text-on-surface font-semibold shadow-sm',
};

const BASE =
  'min-h-[36px] px-space-lg py-1.5 rounded-lg font-body-sm text-body-sm whitespace-nowrap flex items-center gap-space-xs transition-colors';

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
            className={`${BASE} ${active ? ACTIVE[variant] : 'text-on-surface-variant hover:text-on-surface font-medium'}`}
          >
            {t.label}
            {t.id === 'overview' && live.openAlertCount > 0 ? (
              <span
                className="px-1.5 py-0.2 rounded-full bg-error text-on-error font-label-code text-[10px] font-bold"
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
            className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-surface-container-high"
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
      className={`h-9 px-space-lg flex items-center gap-space-xs rounded-lg bg-surface-container-lowest text-on-surface hover:bg-surface-container transition-colors shadow-sm font-body-sm text-body-sm font-medium ${className}`}
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">history</span>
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

import { numField, stockStatusLabel, strField } from './inventoryData';
import { formatJmd } from './inventoryFormat';
import type { InventoryShellState } from './InventoryShellContext';
import { StockStatusPill, trackingLabel } from './InventoryHeader';

function isVehicleLocation(row: Record<string, unknown>): boolean {
  const name = strField(row, 'location_name', '').toLowerCase();
  const code = strField(row, 'location_code', '').toLowerCase();
  return name.includes('vehicle') || code.startsWith('veh');
}

/** Numbers one stock row shows on desktop and phone. */
export function stockRowNumbers(row: Record<string, unknown>) {
  const onHand = numField(row, 'on_hand', 0);
  const reserved = numField(row, 'reserved', 0);
  const available = Math.max(0, onHand - reserved);
  const value = numField(row, 'stock_value', 0);
  const unitCost = onHand > 0 ? value / onHand : numField(row, 'default_unit_cost', value);
  const status = strField(row, 'stock_status', 'ok');
  const needed = numField(row, 'needed', 0);
  return { onHand, reserved, available, value, unitCost, status, needed };
}

const SQUARE_BTN =
  'w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center text-on-surface';

/** Stitch Stock table rows: item + code, type, location, numbers, status pill, edit + issue buttons. */
export function In2StockTable({
  rows,
  shell,
}: {
  rows: Record<string, unknown>[];
  shell: InventoryShellState;
  primaryPlate?: string;
}) {
  if (rows.length === 0) {
    return (
      <tr>
        <td colSpan={10} className="py-10 px-6 text-center text-[15px] text-on-surface-variant">
          No stock rows yet. Receive stock or post opening balances to fill this table.
        </td>
      </tr>
    );
  }

  return (
    <>
      {rows.map((row, index) => {
        const n = stockRowNumbers(row);
        const onVehicle = isVehicleLocation(row);
        const itemId = strField(row, 'item_id', '');
        const name = strField(row, 'name', '—');
        return (
          <tr key={`${itemId}-${strField(row, 'location_id', '')}-${index}`} className="hover:bg-[#f8f9fd] transition-colors">
            <td className="py-3 pl-6 pr-3">
              <button
                type="button"
                className="min-h-[44px] text-[15px] leading-5 font-semibold text-on-surface text-left hover:text-[#4f46e5]"
                onClick={() => {
                  shell.setSelectedItemId(itemId || null);
                  shell.openModal('item-drawer');
                }}
              >
                {name}
              </button>
              <div className="text-[13px] text-on-surface-variant">{strField(row, 'sku', strField(row, 'short_code', '—'))}</div>
            </td>
            <td className="py-3 px-3 text-[13px] text-on-surface-variant max-w-[120px]">{trackingLabel(strField(row, 'tracking', 'quantity'))}</td>
            <td className="py-3 px-3">
              <span className="inline-flex items-start gap-1.5 text-[13px] text-on-surface-variant">
                <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-[#4f46e5]">{onVehicle ? 'directions_car' : 'warehouse'}</span>
                <span className="max-w-[110px]">{strField(row, 'location_name', '—')}</span>
              </span>
            </td>
            <td className="py-3 px-3 text-right text-[15px] tabular-nums">{n.onHand}</td>
            <td className="py-3 px-3 text-right text-[15px] tabular-nums text-on-surface-variant">{n.reserved}</td>
            <td className="py-3 px-3 text-right text-[15px] tabular-nums font-bold">{n.available}</td>
            <td className="py-3 px-3 text-right text-[15px] tabular-nums text-on-surface-variant whitespace-nowrap">{formatJmd(n.unitCost)}</td>
            <td className="py-3 px-3 text-right text-[15px] tabular-nums font-bold whitespace-nowrap">{formatJmd(n.value)}</td>
            <td className="py-3 px-3">
              <StockStatusPill status={n.status} label={stockStatusLabel(n.status)} />
              {n.needed > 0 && n.status !== 'ok' ? (
                <div className="text-[12px] text-on-surface-variant mt-1 pl-1">{n.needed} needed</div>
              ) : null}
            </td>
            <td className="py-3 pl-3 pr-6">
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    shell.setSelectedItemId(itemId || null);
                    shell.openGap('item-editor', { itemId: itemId || null });
                  }}
                  className={SQUARE_BTN}
                  title="Edit item"
                  aria-label={`Edit ${name}`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">edit</span>
                </button>
                {!shell.readOnly ? (
                  <button
                    type="button"
                    onClick={() => shell.openIssue({ itemId: itemId || null })}
                    className={SQUARE_BTN}
                    title="Issue to cars"
                    aria-label={`Issue ${name} to cars`}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">output</span>
                  </button>
                ) : null}
              </div>
            </td>
          </tr>
        );
      })}
    </>
  );
}

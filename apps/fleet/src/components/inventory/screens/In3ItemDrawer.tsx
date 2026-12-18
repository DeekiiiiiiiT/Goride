/** Item detail (Stitch "Item drawer" desktop side panel + phone full screen). Real item data (IV-14, IV-16). */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useIn3ItemDrawerForm } from './hooks/useIn3ItemDrawerForm';
import { formatMovementWhen, numField, strField } from '../inventoryData';

const CHIP = 'inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[13px] font-medium';
const FOOT_BTN = 'h-12 rounded-[14px] text-[15px] font-semibold flex items-center justify-center gap-2';

export function In3ItemDrawer() {
  const form = useIn3ItemDrawerForm();
  const readOnly = form.shell.readOnly;
  const tracking = strField(form.item ?? {}, 'tracking', 'quantity');
  const closeRef = useRef(form.close);
  closeRef.current = form.close;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const avg = form.totals.onHand ? form.totals.value / form.totals.onHand : null;
  return createPortal(
    <div className="fleet-inventory-stitch">
      <div className="fixed inset-0 z-[105] bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px] max-md:hidden" onClick={() => form.close()} aria-hidden="true" />
      <aside
        aria-labelledby="drawerTitle"
        aria-modal="true"
        role="dialog"
        className="fixed top-0 right-0 bottom-0 z-[110] w-full md:max-w-[560px] bg-[#f8f9fd] md:bg-white md:rounded-l-[28px] shadow-2xl flex flex-col overflow-hidden text-on-surface"
      >
        <div className="px-4 md:px-6 pt-4 md:pt-6 pb-4 flex flex-col gap-3 shrink-0">
          <div className="flex items-center justify-between gap-3 md:hidden">
            <button type="button" className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" onClick={() => form.close()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span>
              Close
            </button>
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-on-surface-variant max-md:hidden">Item detail</p>
              <div className="flex items-center gap-3 mt-1">
                <h2 id="drawerTitle" className="font-headline-lg text-headline-lg text-on-surface truncate">
                  {form.drawerRow?.name ?? 'Select an item'}
                </h2>
                {!readOnly && form.itemId ? (
                  <button type="button" className="w-11 h-11 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center max-md:ml-auto" title="Edit item" aria-label="Edit item" onClick={() => form.openEditItem()}>
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">edit</span>
                  </button>
                ) : null}
              </div>
            </div>
            <button type="button" className="w-11 h-11 shrink-0 rounded-full bg-[#f2f3f7] flex items-center justify-center max-md:hidden" title="Close" aria-label="Close drawer" onClick={() => form.close()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${CHIP} bg-[#eef0f6] text-on-surface-variant`}>
              <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
              {tracking === 'serial' ? 'Serial-numbered' : 'Counted by quantity'}
            </span>
            <span className={`${CHIP} bg-[#eef0f6] text-on-surface`}>
              <span className="w-1.5 h-1.5 rounded-full bg-[#4f46e5]" aria-hidden="true" />
              {form.drawerRow?.sku ?? '—'}
            </span>
            {form.need && form.need.status !== 'ok' ? (
              <span className={`${CHIP} bg-[#ffe4e6] text-[#e11d48]`}>
                <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                {form.need.status === 'out' ? 'Out' : 'Low'} in store · {form.need.needed} needed
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6 flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="inv-card md:!bg-[#f8f9fd] md:!shadow-none md:border md:border-[#eef0f6] p-4">
              <p className="text-[13px] font-medium text-on-surface">On hand (all places)</p>
              <p className="font-stat-lg text-stat-lg tabular-nums my-1">{form.totals.onHand}</p>
              <p className="text-[13px] text-on-surface-variant">{form.totals.inStore} in store · {form.totals.onCars} on cars</p>
            </div>
            <div className="inv-card md:!bg-[#f8f9fd] md:!shadow-none md:border md:border-[#eef0f6] p-4">
              <p className="text-[13px] font-medium text-on-surface">Total value</p>
              <p className="font-stat-lg text-[22px] md:text-stat-lg tabular-nums my-1">{form.formatJmd(form.totals.value)}</p>
              <p className="text-[13px] text-on-surface-variant">Average {form.formatJmd(avg)} each</p>
            </div>
          </div>

          <section className="flex flex-col gap-3 max-md:bg-white max-md:rounded-[24px] max-md:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] max-md:p-4">
            <h3 className="flex items-center gap-3 text-[17px] font-semibold">
              <span className="w-9 h-9 rounded-full bg-[rgba(226,223,255,0.6)] text-[#4f46e5] flex items-center justify-center max-md:hidden">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">location_on</span>
              </span>
              Where it is
            </h3>
            <div className="md:rounded-[20px] md:border md:border-[#eef0f6] overflow-hidden">
              <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 px-4 py-3 bg-[#f8f9fd] text-[13px] font-semibold max-md:hidden">
                <span>Location</span>
                <span className="text-right">On hand</span>
                <span className="text-right w-16">Reserved</span>
              </div>
              {form.placeRows.length === 0 ? (
                <p className="px-4 py-3 text-[15px] text-on-surface-variant">None anywhere yet.</p>
              ) : (
                form.placeRows.map((r) => {
                  const car = strField(r, 'location_code', '').toLowerCase().startsWith('veh');
                  return (
                    <div key={strField(r, 'location_id', '')} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-6 px-0 md:px-4 py-3 border-t border-[#eef0f6] first:max-md:border-t-0">
                      <span className="flex items-center gap-3 min-w-0">
                        <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#4f46e5]">{car ? 'directions_car' : 'warehouse'}</span>
                        <span className={car ? 'inv-plate' : 'text-[15px] font-semibold truncate'}>{strField(r, 'location_name', '—')}</span>
                      </span>
                      <span className="text-right text-[15px] font-bold tabular-nums">{numField(r, 'on_hand', 0)}</span>
                      <span className="text-right md:w-16 text-[15px] text-on-surface-variant tabular-nums whitespace-nowrap"><span className="md:hidden">Reserved </span>{numField(r, 'reserved', 0)}</span>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {form.kitCells.length ? (
            <section className="flex flex-col gap-3 max-md:bg-white max-md:rounded-[24px] max-md:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] max-md:p-4">
              <h3 className="flex items-center gap-3 text-[17px] font-semibold">
                <span className="w-9 h-9 rounded-full bg-[#e0f2fe] text-[#0369a1] flex items-center justify-center max-md:hidden">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">category</span>
                </span>
                In the car kit
              </h3>
              <div className="md:rounded-[20px] md:border md:border-[#eef0f6] overflow-hidden">
                {form.kitCells.map((c) => (
                  <div key={c.vehicleId} className="flex items-center justify-between gap-3 px-0 md:px-4 py-3 border-t border-[#eef0f6] first:border-t-0">
                    <span className="flex flex-wrap items-center gap-2 md:gap-3">
                      <span className="inv-plate">{c.plate}</span>
                      <span className={`text-[13px] font-semibold ${c.status === 'ok' ? 'text-[#0369a1]' : 'text-[#e11d48]'}`}>
                        {c.status === 'ok' ? 'in the car' : c.required ? 'missing' : 'optional — not fitted'}
                      </span>
                    </span>
                    {!readOnly && c.status !== 'ok' && c.required ? (
                      <button type="button" className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold shrink-0" onClick={() => form.shell.openIssue({ vehicleId: c.vehicleId, kitLineIds: [c.kitLineId] })}>
                        Issue to {c.plate}
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="flex flex-col gap-3 max-md:bg-white max-md:rounded-[24px] max-md:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] max-md:p-4">
            <h3 className="flex items-center gap-3 text-[17px] font-semibold">
              <span className="w-9 h-9 rounded-full bg-[#fef3c7] text-[#b45309] flex items-center justify-center max-md:hidden">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">history</span>
              </span>
              Recent history
            </h3>
            {form.movementRows.length === 0 ? (
              <p className="text-[15px] text-on-surface-variant">Nothing has moved for this item yet.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {form.movementRows.map((mov) => {
                  const w = formatMovementWhen(mov.when);
                  return (
                    <li key={mov.id} className="flex items-start gap-3 text-[14px] leading-5">
                      <span className="w-2 h-2 mt-1.5 rounded-full bg-[#4f46e5] shrink-0" aria-hidden="true" />
                      <span className="flex-1 min-w-0 text-on-surface">
                        <strong className="font-semibold">{mov.typeLabel}</strong> · {mov.route} · <span className="tabular-nums">{mov.qtyLabel}</span>
                        <span className="text-on-surface-variant"> · {w.date}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {form.itemId ? (
              <button type="button" className="h-12 w-full rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2" onClick={() => form.shell.openMovementsForItem(form.itemId)}>
                View full history in Movements
              </button>
            ) : null}
          </section>
        </div>

        {!readOnly ? (
          <div className="px-4 md:px-6 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] bg-white border-t border-[#eef0f6] grid grid-cols-3 gap-3 shrink-0">
            <button type="button" className={`${FOOT_BTN} bg-surface-container-lowest`} onClick={() => form.openReceive()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px] max-md:!hidden">inbox</span>
              Receive
            </button>
            <button type="button" className={`${FOOT_BTN} bg-surface-container-lowest`} onClick={() => form.openTransfer()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px] max-md:!hidden">swap_horiz</span>
              Move
            </button>
            <button type="button" className={`${FOOT_BTN} bg-primary text-on-primary`} onClick={() => form.openIssue()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px] max-md:!hidden">send</span>
              Issue
            </button>
          </div>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}

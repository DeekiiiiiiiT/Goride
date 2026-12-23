/** Move stock / Return from car / Write off (Stitch). Real locations, item and user (IV-14, IV-16). */
import type { SelectHTMLAttributes } from 'react';
import { useIn14CustodyForm, type CustodyMode } from './hooks/useIn14CustodyForm';
import { useInventoryShell } from '../InventoryShellContext';
import { numField, strField } from '../inventoryData';
import { useAuth } from '../../auth/AuthContext';

const MODES: { id: CustodyMode; label: string; icon: string; title: string; sub: string }[] = [
  { id: 'transfer', label: 'Move stock', icon: 'swap_horiz', title: 'Move stock', sub: 'Move items from one place to another.' },
  { id: 'return', label: 'Return from car', icon: 'assignment_return', title: 'Return from car', sub: 'Bring items back from a car to the store.' },
  { id: 'writeoff', label: 'Write off', icon: 'delete_sweep', title: 'Write off stock', sub: 'Remove damaged, lost or stolen items for good.' },
];

const selectCls = 'w-full h-12 pl-4 pr-10 rounded-[14px] text-[15px] text-on-surface appearance-none cursor-pointer';
const LABEL = 'text-[15px] font-semibold text-on-surface';

function Chevron() {
  return (
    <span aria-hidden="true" className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">expand_more</span>
  );
}

function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...props} value={props.value} className={selectCls} />
      <Chevron />
    </div>
  );
}

export function In14CustodyDialog() {
  const form = useIn14CustodyForm();
  const shell = useInventoryShell();
  const { user } = useAuth();
  const userName =
    (user?.user_metadata?.full_name as string | undefined)?.trim() || user?.email || 'You';
  const mode = MODES.find((m) => m.id === form.mode) ?? MODES[0];
  const placeName = (id: string) => {
    const loc = form.locations.find((l) => String(l.id) === id);
    return loc ? String(loc.name ?? loc.code ?? '—') : '—';
  };
  const fromRow = form.stockRows.find(
    (r) => strField(r, 'item_id', '') === form.itemId && strField(r, 'location_id', '') === form.fromLocationId,
  );
  const onHandFrom = fromRow ? numField(fromRow, 'on_hand', 0) : 0;
  const qty = Number(form.qty) || 0;
  const vehicleName = form.live.kitVehicles.find((v) => v.vehicleId === form.vehicleId)?.plate ?? '—';
  const writeOff = form.mode === 'writeoff';
  return (
    <div className="fleet-inventory-stitch w-full">
      <div className="relative w-full max-w-[860px] mx-auto bg-white rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] flex flex-col text-on-surface">
        <div className="px-5 md:px-9 pt-6 md:pt-9 flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="max-md:hidden text-[14px] font-semibold text-on-surface-variant">Stock change</p>
              <h2 className="font-headline-lg text-headline-lg text-on-surface mt-1" data-stitch-data-stitch-id="modal-title">{mode.title}</h2>
              <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1" data-stitch-data-stitch-id="modal-subtitle">{mode.sub}</p>
            </div>
            <button type="button" onClick={() => shell.closeModal()} aria-label="Close dialog" className="w-11 h-11 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </div>

          <div className="inv-tabs !grid !w-full grid-cols-3" role="tablist" aria-label="Kind of change">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={form.mode === m.id}
                className="justify-center"
                data-stitch-data-stitch-id={`tab-${m.id}`}
                onClick={() => form.setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 md:px-9 py-6 max-md:py-4 flex flex-col gap-5">
          <div className="grid grid-cols-12 gap-x-5 gap-y-4">
            <div className="col-span-12 sm:col-span-8 flex flex-col gap-2">
              <label className={LABEL} htmlFor="custody-item">Item</label>
              <Select id="custody-item" value={form.itemId} onChange={(e) => form.setItemId(e.target.value)}>
                <option value="">Choose an item…</option>
                {form.itemOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
            </div>
            <div className="col-span-12 sm:col-span-4 flex flex-col gap-2">
              <label className={LABEL} htmlFor="custody-qty">Quantity</label>
              <input id="custody-qty" className="w-full h-12 px-4 rounded-[14px] text-[15px] tabular-nums" type="text" inputMode="numeric" value={form.qty} onChange={(e) => form.setQty(e.target.value)} />
            </div>

            {form.mode === 'return' ? (
              <div className="col-span-12 sm:col-span-6 flex flex-col gap-2">
                <label className={LABEL} htmlFor="custody-car">From car</label>
                <Select id="custody-car" value={form.vehicleId} onChange={(e) => form.setVehicleId(e.target.value)}>
                  <option value="">Choose a car…</option>
                  {form.live.kitVehicles.map((v) => <option key={v.vehicleId} value={v.vehicleId}>{v.plate}</option>)}
                </Select>
              </div>
            ) : (
              <div className="col-span-12 sm:col-span-6 flex flex-col gap-2" data-stitch-data-stitch-id="field-from-container">
                <label className={LABEL} htmlFor="custody-from">From</label>
                <Select id="custody-from" value={form.fromLocationId} onChange={(e) => form.setFromLocationId(e.target.value)}>
                  <option value="">Choose a place…</option>
                  {form.realLocations.map((l) => <option key={String(l.id)} value={String(l.id)}>{String(l.name ?? l.code)}</option>)}
                </Select>
              </div>
            )}

            {writeOff ? (
              <div className="col-span-12 sm:col-span-6 flex flex-col gap-2" data-stitch-data-stitch-id="field-to-container">
                <span className={LABEL}>To</span>
                <div className="h-12 px-4 rounded-[14px] bg-[#f2f3f7] border-[1.5px] border-[#e2e4ee] text-[15px] text-on-surface flex items-center gap-3" data-stitch-data-stitch-id="field-to-display">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">block</span>
                  <span className="truncate">Removed from stock for good</span>
                </div>
              </div>
            ) : (
              <div className="col-span-12 sm:col-span-6 flex flex-col gap-2" data-stitch-data-stitch-id="field-to-container">
                <label className={LABEL} htmlFor="custody-to">To</label>
                <Select id="custody-to" value={form.toLocationId} onChange={(e) => form.setToLocationId(e.target.value)}>
                  <option value="">Choose a place…</option>
                  {(form.mode === 'return' ? form.storeLocations : form.realLocations)
                    .filter((l) => String(l.id) !== form.fromLocationId)
                    .map((l) => <option key={String(l.id)} value={String(l.id)}>{String(l.name ?? l.code)}</option>)}
                </Select>
              </div>
            )}

            {writeOff ? (
              <div className="col-span-12 flex flex-col gap-2" data-stitch-data-stitch-id="field-reason-container">
                <label className={LABEL} htmlFor="custody-reason">Reason (required)</label>
                <Select id="custody-reason" value={form.reason} onChange={(e) => form.setReason(e.target.value)}>
                  <option value="">Choose a reason…</option>
                  <option value="damaged">Damaged</option>
                  <option value="lost">Lost</option>
                  <option value="stolen">Stolen</option>
                  <option value="expired">Expired</option>
                  <option value="other">Other</option>
                </Select>
              </div>
            ) : null}

            <div className="col-span-12 flex flex-col gap-2">
              <label className={LABEL} htmlFor="custody-memo">Note</label>
              <textarea id="custody-memo" className="w-full p-4 max-md:h-[72px] max-md:py-3 rounded-[14px] text-[15px] resize-none" rows={2} value={form.memo} onChange={(e) => form.setMemo(e.target.value)} />
            </div>
          </div>

          {form.itemId && qty > 0 ? (
            <div className="rounded-[20px] border border-[#c7c4ff] bg-[rgba(226,223,255,0.35)] p-4 flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-white text-[#4f46e5] flex items-center justify-center shrink-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">swap_horiz</span>
              </span>
              <div className="flex flex-col gap-1 text-[15px] font-medium text-[#3525cd] pt-2" data-stitch-data-stitch-id="impact-preview-content">
                {form.mode === 'return' ? (
                  <span>{form.itemName} × {qty}: {vehicleName} → {placeName(form.toLocationId)}</span>
                ) : (
                  <span>
                    {placeName(form.fromLocationId)}: {form.itemName} {onHandFrom} → {Math.max(0, onHandFrom - qty)}
                    {qty > onHandFrom ? <span className="text-[#e11d48]"> (only {onHandFrom} there)</span> : null}
                  </span>
                )}
                {form.mode === 'transfer' && form.toLocationId ? <span>+{qty} at {placeName(form.toLocationId)}</span> : null}
              </div>
            </div>
          ) : null}

          {writeOff ? <p className="text-[14px] text-[#be123c]">This removes the item from stock for good and can&apos;t be undone.</p> : null}
          {form.submit.error ? <div className="rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] p-4 text-[14px]" role="alert">{form.submit.error}</div> : null}
        </div>

        <div className="mx-5 md:mx-9 py-5 border-t border-[#eef0f6] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-[14px] text-on-surface-variant">Recorded as {userName}</span>
          <div className="flex items-center gap-3 max-sm:[&>button]:flex-1">
            <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.close()}>
              Cancel
            </button>
            <button
              type="button"
              className={`h-12 px-6 rounded-[14px] text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${writeOff ? '!bg-[#b91c1c] !text-white !border-0' : 'bg-primary text-on-primary'}`}
              data-stitch-data-stitch-id="primary-action-btn"
              title={form.submitDisabledReason || undefined}
              disabled={!form.canSubmit || form.submit.saving}
              onClick={() => void form.submitCustody().catch(() => undefined)}
            >
              <span data-stitch-data-stitch-id="primary-action-label">
                {form.submit.saving ? 'Saving…' : writeOff ? `Write off ${qty > 0 ? qty : ''}`.trim() : form.mode === 'return' ? 'Return to store' : 'Move'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

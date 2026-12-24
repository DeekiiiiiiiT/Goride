/** Receive stock (Stitch "Receive stock" desktop + phone). */
import { numField, strField } from '../inventoryData';
import { GapLoadState, GapSubmitError } from '../gap/GapLoadState';
import { GapModalShell } from '../gap/GapModalShell';
import { useIn4ReceiveForm } from './hooks/useIn4ReceiveForm';
import type { ReceiveLine } from './hooks/useIn4ReceiveForm';

/** The server marks serial items with tracking = 'serial' (older rows used the boolean names). */
function lineItemSerialTracked(items: Record<string, unknown>[], itemId: string): boolean {
  const it = items.find((i) => String(i.id ?? '') === itemId);
  if (!it) return false;
  return String(it.tracking ?? '') === 'serial' || Boolean(it.is_serial_tracked ?? it.serial_tracked ?? it.track_serial);
}

const FIELD = 'h-12 w-full px-4 rounded-[14px] text-[15px] text-on-surface';
const LABEL = 'flex flex-col gap-2 text-[15px] font-semibold text-on-surface';

function Chevron() {
  return (
    <span aria-hidden="true" className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">
      expand_more
    </span>
  );
}

export function In4ReceiveDialog() {
  const form = useIn4ReceiveForm();
  const { shell } = form;

  const onItemSelect = (line: ReceiveLine, itemId: string) => {
    const item = form.items.find((i) => String(i.id ?? '') === itemId);
    form.updateLine(line.key, {
      itemId,
      name: String(item?.name ?? '—'),
      sku: String(item?.sku ?? '—'),
      unitPrice: String(item?.default_unit_cost ?? '0'),
    });
  };

  /** What will change: one line per received line, using today's stock at the chosen place. */
  const onHandHere = (itemId: string) =>
    shell.stockRows
      .filter((r) => strField(r, 'item_id', '') === itemId && strField(r, 'location_id', '') === form.locationId)
      .reduce((n, r) => n + numField(r, 'on_hand', 0), 0);
  const added = new Map<string, number>();
  const preview: string[] = [];
  for (const line of form.lines) {
    const qty = Number(line.qty);
    if (!line.itemId || !Number.isFinite(qty) || qty <= 0) continue;
    if (lineItemSerialTracked(form.items, line.itemId)) {
      preview.push(
        line.serial.trim()
          ? `New serial-numbered unit ${line.serial.trim()} added to ${form.locationLabel}`
          : `${line.name}: add the serial number to register this unit at ${form.locationLabel}`,
      );
      continue;
    }
    const before = onHandHere(line.itemId) + (added.get(line.itemId) ?? 0);
    added.set(line.itemId, (added.get(line.itemId) ?? 0) + qty);
    preview.push(`${form.locationLabel}: ${line.name} ${before} → ${before + qty} (+${qty} unit${qty === 1 ? '' : 's'})`);
  }
  if (form.grandTotal > 0) {
    preview.push(
      form.extraTotal > 0
        ? `Stock value goes up by ${form.grandTotalLabel}, including ${form.formatJmd(form.extraTotal)} shipping and duty.`
        : `Stock value goes up by ${form.grandTotalLabel}.`,
    );
  }

  return (
    <GapModalShell ariaLabel="Receive stock">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
        <div className="flex flex-col gap-6 max-md:gap-4">
          <div className="flex items-start justify-between gap-4 max-md:items-center">
            <div className="flex items-start gap-4 min-w-0">
              <span className="w-12 h-12 rounded-full bg-[rgba(226,223,255,0.6)] text-[#4f46e5] flex items-center justify-center shrink-0 max-md:hidden">
                <span aria-hidden="true" className="material-symbols-outlined text-[24px]">move_to_inbox</span>
              </span>
              <div className="min-w-0">
                <h2 className="font-headline-lg text-headline-lg text-on-surface">Receive stock</h2>
                <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Record stock received into a store. Add shipping and duty so the item value is right.</p>
              </div>
            </div>
            <button type="button" onClick={() => shell.closeModal()} aria-label="Close dialog" className="w-11 h-11 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#f2f3f7] p-5 max-md:p-4 rounded-[20px]">
            <div className={LABEL}>
              <label htmlFor="in4-receive-location">Into location</label>
              {form.locations.length > 1 ? (
                <div className="relative">
                  <select id="in4-receive-location" aria-label="Into location" className={`${FIELD} pr-10 appearance-none`} value={form.locationId} onChange={(e) => form.setLocationId(e.target.value)}>
                    {form.locations.map((loc) => {
                      const id = String(loc.id ?? '');
                      return (
                        <option key={id} value={id}>{String(loc.name ?? loc.code ?? form.live.hubName)}</option>
                      );
                    })}
                  </select>
                  <Chevron />
                </div>
              ) : (
                <div className={`${FIELD} bg-white border-[1.5px] border-[#d7dbe8] flex items-center gap-2`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#4f46e5]">warehouse</span>
                  <span className="font-medium truncate">{form.locationLabel}</span>
                </div>
              )}
              {form.locations.find((l) => String(l.id ?? '') === form.locationId)?.is_default === true ? (
                <span className="text-[13px] font-normal text-on-surface-variant">Default store</span>
              ) : null}
            </div>
            <label className={LABEL}>
              Received on
              <input className={FIELD} type="date" value={form.receivedOn} onChange={(e) => form.setReceivedOn(e.target.value)} />
            </label>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h3 className="font-headline-md text-headline-md text-on-surface">Received lines</h3>
                <span className="h-7 px-3 rounded-full bg-[#eef0f6] text-[13px] font-medium flex items-center tabular-nums">
                  {form.lineCountLabel} item{form.lines.length === 1 ? '' : 's'}
                </span>
              </div>
              <span className="max-md:hidden text-[13px] text-on-surface-variant">Extra costs are shared across the lines by value.</span>
            </div>

            <div className="md:rounded-[20px] md:border md:border-[#eef0f6] overflow-hidden flex flex-col max-md:gap-3">
              <div className="grid grid-cols-[minmax(0,2.2fr)_110px_minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_44px] gap-4 px-5 py-3 bg-[#f8f9fd] text-[13px] font-semibold max-md:hidden">
                <span>Item</span>
                <span>Quantity</span>
                <span>Unit price</span>
                <span>Serial number</span>
                <span className="text-right">Line total</span>
                <span />
              </div>
              {form.lines.length === 0 ? (
                <p className="px-5 py-4 text-[15px] text-on-surface-variant">No lines yet. Add an item to receive.</p>
              ) : null}
              {form.lines.map((line, index) => {
                const serialTracked = lineItemSerialTracked(form.items, line.itemId);
                return (
                  <div
                    key={line.key}
                    className="grid grid-cols-2 md:grid-cols-[minmax(0,2.2fr)_110px_minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_44px] gap-3 md:gap-4 items-start px-4 md:px-5 py-4 md:border-t md:border-[#eef0f6] max-md:rounded-[20px] max-md:border max-md:border-[#eef0f6]"
                    data-testid="receive-line"
                  >
                    <div className="col-span-2 md:col-span-1 flex flex-col gap-1">
                      <span className="text-[13px] font-semibold md:hidden">Item</span>
                      <div className="relative">
                        <select
                          id={index === 0 ? 'in4-receive-first-item' : undefined}
                          aria-label="Item"
                          className={`${FIELD} pr-10 appearance-none font-medium`}
                          value={line.itemId}
                          onChange={(e) => onItemSelect(line, e.target.value)}
                        >
                          {form.items.map((item) => (
                            <option key={String(item.id ?? '')} value={String(item.id ?? '')}>{String(item.name ?? '—')}</option>
                          ))}
                        </select>
                        <Chevron />
                      </div>
                      <span className="text-[13px] text-on-surface-variant">{line.sku}</span>
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-[13px] font-semibold md:hidden">Quantity</span>
                      <span className="relative">
                        <input
                          id={index === 0 ? 'receive-line-0-qty' : undefined}
                          aria-label="Quantity"
                          className={`${FIELD} pr-9 tabular-nums`}
                          type="text"
                          inputMode="numeric"
                          value={line.qty}
                          onChange={(e) => form.updateLine(line.key, { qty: e.target.value })}
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-on-surface-variant pointer-events-none">ea</span>
                      </span>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[13px] font-semibold md:hidden">Unit price (J$)</span>
                      <input id={index === 0 ? 'receive-line-0-price' : undefined} aria-label="Unit price" className={`${FIELD} tabular-nums`} type="text" inputMode="decimal" value={line.unitPrice} onChange={(e) => form.updateLine(line.key, { unitPrice: e.target.value })} />
                      <span className="max-md:hidden text-[13px] text-on-surface-variant tabular-nums">{form.formatJmd(form.lineUnitTotal(line))}</span>
                    </label>
                    <div className="col-span-2 md:col-span-1 flex flex-col gap-1">
                      <span className="text-[13px] font-semibold md:hidden">Serial number</span>
                      {serialTracked ? (
                        <input aria-label="Serial number" className={FIELD} type="text" placeholder="Serial number" value={line.serial} onChange={(e) => form.updateLine(line.key, { serial: e.target.value })} />
                      ) : (
                        <span className="inline-flex items-center min-h-12 px-4 py-2 rounded-[14px] bg-[#eef0f6] text-[14px] text-on-surface-variant w-fit">Counted by quantity</span>
                      )}
                    </div>
                    <div className="flex items-center md:block md:pt-3 md:text-right max-md:justify-between max-md:col-span-1">
                      <span className="text-[13px] font-semibold md:hidden mr-2">Line total</span>
                      <span className="text-[15px] font-bold tabular-nums">{form.formatJmd(form.lineUnitTotal(line))}</span>
                    </div>
                    <div className="flex justify-end">
                      <button type="button" className="w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center" title="Remove line" aria-label={`Remove ${line.name}`} onClick={() => form.removeLine(line.key)}>
                        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" onClick={() => form.addLine()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                Add another item
              </button>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[15px] text-on-surface-variant">
                <span>Subtotal ({form.lineCountLabel} line{form.lines.length === 1 ? '' : 's'}): <strong className="text-on-surface tabular-nums">{form.subtotalLabel}</strong></span>
                <span className="text-[17px]">Total: <strong className="text-on-surface tabular-nums">{form.grandTotalLabel}</strong></span>
              </div>
            </div>
          </div>

          <div className="bg-[#f2f3f7] rounded-[20px] p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[17px] font-semibold">Extra costs</h3>
              <span className="max-md:hidden text-[13px] text-on-surface-variant">Extra costs are added to the item value.</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className={LABEL}>
                Freight &amp; shipping
                <span className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-on-surface-variant pointer-events-none">J$</span>
                  <input className={`${FIELD} pl-11 tabular-nums`} type="text" inputMode="decimal" value={form.freightCost} onChange={(e) => form.setFreightCost(e.target.value)} />
                </span>
              </label>
              <label className={LABEL}>
                Customs &amp; duty
                <span className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-on-surface-variant pointer-events-none">J$</span>
                  <input className={`${FIELD} pl-11 tabular-nums`} type="text" inputMode="decimal" value={form.dutyCost} onChange={(e) => form.setDutyCost(e.target.value)} />
                </span>
              </label>
            </div>
          </div>

          {preview.length ? (
            <div className="rounded-[20px] border border-[#c7c4ff] bg-[rgba(226,223,255,0.35)] p-5" data-testid="receive-preview">
              <p className="flex items-center gap-2 text-[17px] font-semibold text-[#3525cd]">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">info</span>
                What will change
              </p>
              <ul className="mt-3 flex flex-col gap-2 text-[15px] text-on-surface">
                {preview.map((t) => (
                  <li key={t} className="flex items-start gap-3">
                    <span className="w-1.5 h-1.5 mt-2 rounded-full bg-[#4f46e5] shrink-0" aria-hidden="true" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-5 border-t border-[#eef0f6]">
            <p className="max-md:hidden text-[14px] text-on-surface-variant">This adds a permanent Receive entry to Movements.</p>
            <div className="flex items-center gap-3 max-sm:[&>button]:flex-1">
              <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.close()}>
                Cancel
              </button>
              <button type="button" className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60" disabled={!form.canSubmit || form.submit.saving} onClick={() => void form.receive()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{form.submit.saving ? 'progress_activity' : 'move_to_inbox'}</span>
                {form.submit.saving ? 'Receiving…' : 'Receive'}
              </button>
            </div>
          </div>
        </div>
      </GapLoadState>
    </GapModalShell>
  );
}

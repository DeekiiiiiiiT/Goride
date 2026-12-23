/** Item editor — real item fields only (IV-13, IV-14, IV-16, IV-18). */
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapDrawerShell } from './GapDrawerShell';
import { useGapItemEditorForm } from './useGapItemEditorForm';
import { useInventoryShell } from '../InventoryShellContext';
import { formatJmd } from '../inventoryFormat';
import { numField, strField } from '../inventoryData';

const inputCls = 'h-12 px-4 rounded-[14px] text-on-surface';
const LABEL = 'flex flex-col gap-2 text-[15px] font-semibold text-on-surface';
const HELP = 'text-[13px] font-normal text-on-surface-variant';

export function GapItemEditor(p: { itemId?: string | null; onClose?: () => void }) {
  const form = useGapItemEditorForm(p.itemId, p.onClose);
  const shell = useInventoryShell();
  const closeDrawer = () => p.onClose?.();
  const readOnly = shell.readOnly;
  const item = form.load.data?.item as Record<string, unknown> | undefined;
  const itemId = p.itemId ?? '';
  const rows = shell.stockRows.filter((r) => strField(r, 'item_id', '') === itemId && numField(r, 'on_hand', 0) > 0);
  const onHand = rows.reduce((s, r) => s + numField(r, 'on_hand', 0), 0);
  const value = rows.reduce((s, r) => s + numField(r, 'stock_value', 0), 0);
  return (
    <GapDrawerShell onClose={p.onClose} ariaLabel="Item editor">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
      <div className="fleet-inventory-stitch flex h-full min-h-0 flex-col">

        <header className="px-6 pt-6 pb-5 bg-white flex flex-col gap-4 shrink-0 border-b border-[#eef0f6]">
        <div className="flex items-start justify-between">
        <div className="flex flex-col">
        <h2 className="font-headline-md text-headline-md text-on-surface">{form.isNew ? 'New item' : `Edit item · ${form.name.trim() || 'Untitled'}`}</h2>
        {!form.isNew && item?.short_code ? (
        <span className="text-[14px] text-on-surface-variant mt-1">Code <span className="text-on-surface">{String(item.short_code)}</span></span>
        ) : null}
        </div>
        <button aria-label="Close" className="w-11 h-11 rounded-[14px] bg-surface-container-lowest text-on-surface flex items-center justify-center" id="close-drawer-btn" type="button" onClick={closeDrawer}>
        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
        </button>
        </div>

        {!form.isNew ? (
        <div className="flex items-center justify-between px-5 py-4 bg-[rgba(226,223,255,0.45)] rounded-[20px] gap-3">
        <span className="text-[15px] text-on-surface font-semibold">On hand: {onHand} across {rows.length} place{rows.length === 1 ? '' : 's'} · {formatJmd(value || null)}</span>
        <button type="button" className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold flex items-center gap-1 shrink-0" onClick={() => shell.openMovementsForItem(itemId)}>
                  View history <span aria-hidden="true" className="material-symbols-outlined text-[14px]">arrow_forward</span>
        </button>
        </div>
        ) : null}

        <p className="max-md:hidden text-[14px] text-on-surface-variant">Quantities can&apos;t be edited here — use Receive, Issue, Move or Opening balances.</p>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-6 flex flex-col gap-8 min-h-0">

        <section className="flex flex-col gap-space-md">
        <h3 className="text-[17px] font-semibold text-on-surface">Basics</h3>
        <div className="grid grid-cols-12 gap-space-md">
        <label className={`col-span-12 ${LABEL}`}>Item name
        <input className={`${inputCls} text-[15px] font-normal`} type="text" readOnly={readOnly} value={form.name} onChange={(e) => form.setName(e.target.value)} />
        </label>
        <label className={`col-span-12 ${LABEL}`}>Code (SKU)
        <input className={`${inputCls} text-[15px] font-normal`} type="text" readOnly={readOnly} value={form.sku} placeholder="Leave blank to make one from the name" onChange={(e) => form.setSku(e.target.value)} />
        </label>
        <label className={`col-span-12 ${LABEL}`}>Description
        <textarea className="p-4 rounded-[14px] text-[15px] font-normal text-on-surface resize-none" rows={2} readOnly={readOnly} value={form.description} onChange={(e) => form.setDescription(e.target.value)} />
        </label>
        <label className={`col-span-12 ${LABEL}`}>Model / specification
        <input className={`${inputCls} text-[15px] font-normal`} type="text" readOnly={readOnly} value={form.modelSpec} onChange={(e) => form.setModelSpec(e.target.value)} />
        </label>
        </div>
        </section>

        <section className="flex flex-col gap-space-md">
        <h3 className="text-[17px] font-semibold text-on-surface">Tracking</h3>
        <div className="p-1 bg-[rgba(226,223,255,0.45)] rounded-[16px] grid grid-cols-2 gap-1">
        <button disabled={readOnly} className={`!min-h-0 h-11 px-4 rounded-[12px] text-[15px] font-semibold transition-all ${form.tracking === 'quantity' ? '!bg-white !border-0 shadow-sm !text-[#4f46e5]' : '!bg-transparent !border-0 text-on-surface'}`} type="button" onClick={() => form.setTracking('quantity')}>Count by quantity</button>
        <button disabled={readOnly} className={`!min-h-0 h-11 px-4 rounded-[12px] text-[15px] font-semibold transition-all ${form.tracking === 'serial' ? '!bg-white !border-0 shadow-sm !text-[#4f46e5]' : '!bg-transparent !border-0 text-on-surface'}`} type="button" onClick={() => form.setTracking('serial')}>Track by serial number</button>
        </div>
        <p className="max-md:hidden text-[14px] text-on-surface-variant">Serial tracking gives each unit its own page under Stock → Serial-numbered.</p>
        <label className={LABEL}>Unit
        <select disabled={readOnly} className={`${inputCls} text-[15px] font-normal cursor-pointer`} value={form.unitOfMeasure} onChange={(e) => form.setUnitOfMeasure(e.target.value)}>
        <option value="each">each</option>
        <option value="set">set</option>
        <option value="metre">metre</option>
        <option value="litre">litre</option>
        <option value="box">box</option>
        </select>
        </label>
        </section>

        <section className="flex flex-col gap-space-md">
        <h3 className="text-[17px] font-semibold text-on-surface">Cost and checks</h3>
        <div className="grid grid-cols-12 gap-space-md">
        <label className={`col-span-12 sm:col-span-6 ${LABEL}`}>Cost each (J$)
        <input className={`${inputCls} text-[15px] font-semibold tabular-nums`} type="text" inputMode="decimal" readOnly={readOnly} value={form.unitCost} onChange={(e) => form.setUnitCost(e.target.value)} data-testid="item-cost-input" />
        <span className={HELP}>Used to pre-fill Receive and Opening balances.</span>
        </label>
        <label className={`col-span-12 sm:col-span-6 ${LABEL}`}>Check every (days)
        <input className={`${inputCls} text-[15px] font-normal`} type="number" min="0" readOnly={readOnly} value={form.inspectionIntervalDays} onChange={(e) => form.setInspectionIntervalDays(e.target.value)} />
        <span className={HELP}>Optional.</span>
        </label>
        </div>
        </section>
        </div>

        {!readOnly ? (
        <footer className="px-6 pt-4 pb-[max(16px,var(--safe-b))] bg-white flex flex-col gap-3 shrink-0 border-t border-[#eef0f6]">
        <div className="flex items-center justify-between">
        {form.isNew ? <span /> : (
        <button type="button" disabled={form.submit.saving} onClick={() => form.archiveSteps.openConfirm()} className="h-12 px-4 rounded-[14px] !bg-white !border-[1.5px] !border-[#fda4af] !text-[#e11d48] text-[15px] font-semibold flex items-center gap-2 disabled:opacity-60" id="archive-toggle-btn">
        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">archive</span>
                  Archive item
                </button>
        )}
        <div className="flex items-center gap-3">
        <button className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" id="cancel-drawer-btn" type="button" onClick={closeDrawer}>
                    Cancel
                  </button>
        <button type="button" disabled={!form.canSave || form.submit.saving} onClick={() => void form.save().catch(() => undefined)} className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2 disabled:opacity-60">
        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">check</span>
                    Save item
                  </button>
        </div>
        </div>
        {form.archiveSteps.confirmOpen ? (
        <div className="flex p-4 rounded-[16px] bg-[#fff1f2] border border-[#fecdd3] items-start gap-3" id="archive-warning-box">
        <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-error flex-shrink-0 mt-0.5">warning</span>
        <div className="flex flex-col gap-1">
        <p className="text-[15px] text-on-surface font-semibold">Archive {form.name.trim() || 'this item'}?</p>
        <p className="text-[14px] text-on-surface-variant">It stays in history but can&apos;t be received or issued.</p>
        <div className="flex items-center gap-3 mt-2">
        <button className="h-11 px-4 rounded-[14px] !bg-[#e11d48] !text-white !border-0 text-[14px] font-semibold" type="button" onClick={() => void form.confirmArchive().catch(() => undefined)}>Archive</button>
        <button className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold" id="cancel-archive-warning" type="button" onClick={() => form.archiveSteps.closeConfirm()}>Keep it</button>
        </div>
        </div>
        </div>
        ) : null}
        </footer>
        ) : null}
      </div>
      </GapLoadState>
    </GapDrawerShell>
  );
}

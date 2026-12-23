/** Ported from Stitch gap screen — panel only. Real settings only (IV-13, IV-14, IV-16). */
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapModalShell } from './GapModalShell';
import { useGapInventorySettingsForm } from './useGapInventorySettingsForm';
import { useInventoryShell } from '../InventoryShellContext';
import { useFleetTimezone, formatInFleetTz } from '../../../utils/timezoneDisplay';

export function GapInventorySettings(p: { onClose?: () => void }) {
  const shell = useInventoryShell();
  const timezone = useFleetTimezone();
  const form = useGapInventorySettingsForm(p.onClose);
  const readOnly = shell.readOnly;
  return (
    <GapModalShell onClose={p.onClose} ariaLabel="Inventory settings">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
      <div className="fleet-inventory-stitch inventory-stitch-root">
        <div className="w-full px-1 md:px-2 py-2 max-md:pt-0 flex flex-col gap-6 max-md:gap-4">
          <div className="flex flex-col gap-4">
            <button type="button" onClick={() => p.onClose?.()} className="max-md:hidden self-start h-12 px-4 inline-flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold">
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
              <span>Back</span>
            </button>
            <div className="flex items-start gap-4">
              <span className="max-md:hidden w-12 h-12 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[24px]">settings</span>
              </span>
              <div>
                <h1 className="font-headline-lg text-headline-lg text-on-surface max-md:pr-14">Inventory settings</h1>
                <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">What drivers see, item categories, and links to the other setup screens.</p>
              </div>
            </div>
          </div>
          <div className="max-md:hidden border-t border-[#eef0f6]" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <aside className="lg:col-span-4 inv-card p-2 flex flex-col divide-y divide-[#eef0f6]">
              {([
                ['locations-bins', 'warehouse', 'Locations'],
                ['snooze-settings', 'notifications_active', 'Alerts & escalation'],
                ['opening-balances', 'account_balance_wallet', 'Opening balances'],
              ] as const).map(([gap, icon, label]) => (
                <button key={gap} type="button" onClick={() => shell.openGap(gap, { returnTo: 'inventory-settings' })} className="w-full min-h-[56px] px-4 flex items-center justify-between gap-3 rounded-[14px] hover:bg-[#f6f7fb] text-left text-[15px] font-semibold text-on-surface whitespace-nowrap">
                  <span className="flex items-center gap-3">
                    <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-[#4f46e5]">{icon}</span>
                    {label}
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-on-surface-variant">chevron_right</span>
                </button>
              ))}
            </aside>

            <main className="lg:col-span-8 flex flex-col gap-6">
              <section className="inv-card p-6 max-md:p-4 md:p-8 flex flex-col gap-5 max-md:gap-4">
                <h2 className="font-headline-md text-headline-md text-on-surface">What drivers see</h2>
                <div className="flex flex-col gap-2">
                  <label className="text-[15px] font-semibold text-on-surface" htmlFor="fleet-phone">Fleet support phone for drivers</label>
                  <input className="w-full h-12 px-4 rounded-[14px] text-[15px]" id="fleet-phone" type="tel" inputMode="tel" placeholder="+1 876 555 0100" readOnly={readOnly} value={form.fleetPhone} onChange={(e) => form.setFleetPhone(e.target.value)} />
                  <p className="text-[13px] text-on-surface-variant">Shown on the driver&apos;s kit check screen.</p>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[15px] font-semibold text-on-surface" htmlFor="safety-prompt">Driver safety notice</label>
                  <textarea className="w-full min-h-[112px] px-4 py-3 rounded-[14px] text-[15px] resize-none leading-relaxed" id="safety-prompt" rows={3} placeholder="For example: check your kit before every trip." readOnly={readOnly} value={form.safetyNotice} onChange={(e) => form.setSafetyNotice(e.target.value)} />
                </div>
                <div className="border-t border-[#eef0f6] pt-5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[14px] text-on-surface-variant" id="general-save-status">
                    {form.updatedAt ? `Last saved ${formatInFleetTz(form.updatedAt, timezone, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Not saved yet'}
                  </span>
                  {!readOnly ? (
                    <button type="button" disabled={!form.canSaveGeneral} className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2 disabled:opacity-50" onClick={() => void form.saveGeneral().catch(() => undefined)}>
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{form.submit.saving ? 'progress_activity' : 'save'}</span>
                      <span>{form.submit.saving ? 'Saving…' : 'Save'}</span>
                    </button>
                  ) : null}
                </div>
              </section>

              <section className="inv-card p-6 max-md:p-4 md:p-8 flex flex-col gap-5 max-md:gap-4">
                <h2 className="font-headline-md text-headline-md text-on-surface">Item categories</h2>
                {!readOnly ? (
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input className="flex-1 h-12 px-4 rounded-[14px] text-[15px]" placeholder="New category name" value={form.newCategoryName} onChange={(e) => form.setNewCategoryName(e.target.value)} aria-label="New category name" />
                    <button className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50" type="button" disabled={!form.newCategoryName.trim() || form.submit.saving} onClick={() => void form.createCategory().catch(() => undefined)}>
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                      <span>Add category</span>
                    </button>
                  </div>
                ) : null}
                <div className="flex flex-col divide-y divide-[#eef0f6]">
                  {form.categories.length === 0 ? (
                    <p className="py-3 text-[15px] text-on-surface-variant">No categories yet. Add one above, for example Oils or Safety.</p>
                  ) : form.categories.map((cat) => {
                    const id = String(cat.id ?? cat.name ?? '');
                    const active = cat.archived !== true && cat.is_active !== false;
                    return (
                      <div key={id} className="flex items-center justify-between gap-3 py-3">
                        <span className={`text-[16px] truncate ${active ? 'text-on-surface' : 'text-on-surface-variant line-through'}`}>{String(cat.name ?? '—')}</span>
                        {!readOnly ? (
                          <div className="flex items-center gap-2 shrink-0">
                            <button className="w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center" title="Move up" aria-label="Move up" type="button" onClick={() => void form.moveCategory(id, 'up').catch(() => undefined)}>
                              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_upward</span>
                            </button>
                            <button className="w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center" title="Move down" aria-label="Move down" type="button" onClick={() => void form.moveCategory(id, 'down').catch(() => undefined)}>
                              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_downward</span>
                            </button>
                            <button className={`h-11 px-4 rounded-[14px] border text-[15px] font-semibold bg-white ${active ? 'border-[#fecdd3] text-[#e11d48]' : 'border-[#e6e8f0] text-on-surface'}`} type="button" onClick={() => void form.toggleCategory(id, active).catch(() => undefined)}>
                              {active ? 'Archive' : 'Restore'}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            </main>
          </div>
        </div>
      </div>
      </GapLoadState>
    </GapModalShell>
  );
}

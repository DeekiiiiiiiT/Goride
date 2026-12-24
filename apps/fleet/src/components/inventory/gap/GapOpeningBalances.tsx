/** Opening balances — several lines per place, real costs, review step (IV-13, IV-14, IV-16, IV-17). */
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapModalShell } from './GapModalShell';
import { useGapOpeningBalancesForm } from './useGapOpeningBalancesForm';
import { numField, strField } from '../inventoryData';
import { useAuth } from '../../auth/AuthContext';

export function GapOpeningBalances(p: { onClose?: () => void }) {
  const form = useGapOpeningBalancesForm(p.onClose);
  const { user } = useAuth();
  const operatorLabel =
    (user?.user_metadata?.full_name as string | undefined)?.trim() || user?.email || 'You';
  const placeName = form.selectedLocation ? String(form.selectedLocation.name ?? form.selectedLocation.code ?? '—') : '—';
  const reviewing = form.step === 'review';
  const plate = (l: Record<string, unknown>) => String(l.name ?? l.code ?? '—').replace(/^Vehicle\s*[—-]\s*/i, '');
  const placeLabel = form.selectedLocation ? (String(form.selectedLocation.kind) === 'vehicle' ? plate(form.selectedLocation) : placeName) : '—';
  const whiteBtn = 'h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2';
  return (
    <GapModalShell wide onClose={p.onClose} ariaLabel="Opening balances">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
        <div className="fleet-inventory-stitch inventory-stitch-root">
          <div className="w-full px-1 md:px-2 py-2 max-md:pt-0 flex flex-col gap-6 max-md:gap-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5 md:pr-14">
              <div className="flex flex-col gap-1 shrink-0 lg:max-w-[400px]">
                <button type="button" onClick={() => p.onClose?.()} className="max-md:hidden self-start h-12 px-4 mb-2 inline-flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
                  Back
                </button>
                <h1 className="font-headline-lg text-headline-lg text-on-surface max-md:pr-14">Opening balances</h1>
                <p className="max-md:hidden text-[15px] text-on-surface-variant">Enter what is really in the store and in each car today. Do it once per place.</p>
              </div>
              <div className="flex flex-wrap lg:justify-end gap-2 max-md:-mx-6 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-6 max-md:[scrollbar-width:none]" role="tablist" aria-label="Place">
                {[...form.locations].sort((a, b) => (String(a.kind) === 'vehicle' ? 1 : 0) - (String(b.kind) === 'vehicle' ? 1 : 0)).map((loc) => {
                  const on = form.locationId === String(loc.id);
                  const car = String(loc.kind) === 'vehicle';
                  return (
                    <button
                      key={String(loc.id)}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      className={`h-11 max-md:h-12 max-md:shrink-0 max-md:whitespace-nowrap px-4 rounded-full flex items-center gap-2 text-[14px] font-semibold transition-colors ${on ? 'bg-primary text-on-primary' : 'bg-white border border-[#e6e8f0] text-on-surface hover:bg-[#f6f7fb]'}`}
                      onClick={() => form.setLocationId(String(loc.id))}
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">{car ? 'directions_car' : 'warehouse'}</span>
                      {car ? plate(loc) : String(loc.name ?? '—')}
                    </button>
                  );
                })}
              </div>
            </div>

            {form.locationId && form.existingRows.length > 0 ? (
              <div className="rounded-[20px] border border-[#c7d2fe] bg-[rgba(226,223,255,0.3)] p-4 md:p-5 flex items-start gap-4">
                <span className="max-md:hidden w-10 h-10 rounded-full bg-[rgba(226,223,255,0.9)] text-[#4f46e5] flex items-center justify-center shrink-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">info</span>
                </span>
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold text-on-surface">{placeLabel} already has stock recorded</p>
                  <p className="text-[14px] text-on-surface-variant mt-1">
                    {form.existingRows.slice(0, 3).map((r) => `${strField(r, 'name', 'Item')} × ${numField(r, 'on_hand', 0)}`).join(', ')}
                    {form.existingRows.length > 3 ? ` and ${form.existingRows.length - 3} more item${form.existingRows.length - 3 === 1 ? '' : 's'}` : ''}. New lines are added on top; to fix a wrong line, reverse it from History.
                  </p>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 rounded-[24px] border border-[#e6e8f0] p-5 md:p-6 flex flex-col gap-4">
                <h2 className="font-headline-md text-headline-md text-on-surface">{reviewing ? `Check before saving: ${placeLabel}` : `Lines for ${placeLabel}`}</h2>
                {form.lines.length === 0 ? (
                  <p className="py-2 text-[15px] text-on-surface-variant">{form.locationId ? 'Add the items that are there.' : 'Choose a place above first.'}</p>
                ) : (
                  <div className="flex flex-col" id="balance-items-table">
                    <div className="max-md:hidden grid grid-cols-[1fr_96px_140px_130px_48px] gap-3 pb-2 border-b border-[#eef0f6] text-[14px] text-on-surface-variant">
                      <span>Item</span><span>Quantity</span><span>Unit cost (J$)</span><span className="text-right">Line value</span><span className="text-right">{reviewing ? '' : 'Remove'}</span>
                    </div>
                    {form.lines.map((l) => {
                      const q = Number(l.qty);
                      const c = Number(String(l.unitCost).replace(/,/g, ''));
                      return (
                        <div key={l.key} className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_96px_140px_130px_48px] gap-3 items-center py-3 border-b border-[#eef0f6] last:border-b-0">
                          <div className="min-w-0 col-span-2 md:col-span-1">
                            <p className="text-[16px] font-semibold text-on-surface truncate">{l.name}</p>
                            <p className="text-[13px] text-on-surface-variant">{l.sku}</p>
                          </div>
                          {reviewing ? (
                            <span className="text-[15px]">{l.qty}</span>
                          ) : (
                            <input className="w-full h-12 px-3 rounded-[14px] text-[15px]" min="0" type="number" inputMode="numeric" value={l.qty} onChange={(e) => form.updateLine(l.key, { qty: e.target.value })} aria-label={`Quantity of ${l.name}`} />
                          )}
                          {reviewing ? (
                            <span className="text-[15px]">{form.formatJmd(c)}</span>
                          ) : (
                            <input className="w-full h-12 px-3 rounded-[14px] text-[15px]" inputMode="decimal" type="text" placeholder="Cost" value={l.unitCost} onChange={(e) => form.updateLine(l.key, { unitCost: e.target.value })} aria-label={`Unit cost of ${l.name}`} />
                          )}
                          <span className="text-[15px] font-semibold text-on-surface md:text-right">{Number.isFinite(q * c) ? form.formatJmd(q * c) : '—'}</span>
                          <span className="flex justify-end">
                            {!reviewing ? (
                              <button type="button" className="w-11 h-11 rounded-[14px] bg-[#fff1f2] text-[#e11d48] flex items-center justify-center" title="Remove line" aria-label={`Remove ${l.name}`} onClick={() => form.removeLine(l.key)}>
                                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">delete</span>
                              </button>
                            ) : null}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {!reviewing && form.locationId ? (
                  <div className="border-t border-[#eef0f6] pt-4 flex flex-col sm:flex-row gap-3">
                    <select className="flex-1 h-12 px-4 rounded-[14px] text-[15px]" id="item-search-input" value={form.pickItemId} onChange={(e) => form.setPickItemId(e.target.value)} aria-label="Item to add">
                      <option value="">Choose an item to add…</option>
                      {form.items.filter((it) => !form.lines.some((l) => l.itemId === String(it.id))).map((it) => (
                        <option key={String(it.id)} value={String(it.id)}>{String(it.name ?? '—')} ({String(it.sku ?? '—')})</option>
                      ))}
                    </select>
                    <button className={`${whiteBtn} disabled:opacity-50`} type="button" disabled={!form.pickItemId} onClick={() => form.addLine()}>
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                      Add line
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="lg:col-span-4 rounded-[24px] border border-[#e6e8f0] bg-[#f6f7fb] p-5 md:p-6 flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-[14px] text-on-surface">Total</span>
                  <span className="font-headline-lg text-headline-lg text-on-surface" id="summary-total-cost">{form.formatJmd(form.total)}</span>
                  <span className="text-[14px] text-on-surface-variant">{form.lines.length} line{form.lines.length === 1 ? '' : 's'} · {form.units} unit{form.units === 1 ? '' : 's'} · {placeLabel}</span>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[15px] font-semibold text-on-surface" htmlFor="ob-memo">Where did these numbers come from? <span className="font-normal text-on-surface-variant">(optional)</span></label>
                  <textarea id="ob-memo" className="w-full min-h-[96px] px-4 py-3 rounded-[14px] text-[15px] resize-none" placeholder="e.g. Counted in person on 10 Nov" rows={3} value={form.memo} onChange={(e) => form.setMemo(e.target.value)} />
                </div>
                <div className="border-t border-[#e6e8f0] pt-4 flex flex-col gap-2">
                  <p className="text-[15px] font-semibold text-on-surface">Recorded as {operatorLabel}</p>
                  <p className="max-md:hidden text-[14px] text-on-surface-variant">Saving adds these quantities to {placeLabel} and records them in History. After that, quantities change only through Receive, Issue, Move or Write off.</p>
                </div>
                {form.lines.length > 0 && !form.canReview ? (
                  <p className="text-[14px] text-[#b45309]" role="status">Every line needs a quantity and a cost each. Type 0 if it was free.</p>
                ) : null}
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                  <button className={whiteBtn} type="button" onClick={() => (reviewing ? form.setStep('edit') : p.onClose?.())}>
                    {reviewing ? 'Back' : 'Cancel'}
                  </button>
                  {reviewing ? (
                    <button type="button" disabled={!form.canReview || form.submit.saving} onClick={() => void form.post().catch(() => undefined)} className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">verified</span>
                      {form.submit.saving ? 'Saving…' : 'Save opening balance'}
                    </button>
                  ) : (
                    <button type="button" disabled={!form.canReview} onClick={() => form.setStep('review')} className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
                      Review
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_forward</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </GapLoadState>
    </GapModalShell>
  );
}

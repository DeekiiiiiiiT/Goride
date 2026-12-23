/** Register asset (Stitch "Register asset" desktop + "register_asset_phone_loaded"). */
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapModalShell } from './GapModalShell';
import { useGapRegisterAssetForm } from './useGapRegisterAssetForm';

const LABEL = 'text-[15px] font-semibold text-on-surface';
const HELP = 'text-[13px] text-on-surface-variant';
const FIELD = 'w-full h-12 px-4 rounded-[14px] text-[15px]';

export function GapRegisterAsset(p: { onClose?: () => void }) {
  const form = useGapRegisterAssetForm(p.onClose);
  const selectedLocation = form.locations.find((l) => String(l.id) === form.locationId);
  const selectedItem = form.serialItems.find((it) => String(it.id) === form.itemId);
  const itemName = selectedItem ? String(selectedItem.name ?? 'The item') : 'The item';
  const placeName = selectedLocation ? String(selectedLocation.name ?? '—') : 'the place you pick';
  return (
    <GapModalShell onClose={p.onClose} ariaLabel="Register asset">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
        <div className="flex flex-col gap-6 max-md:gap-4">
          <div className="pr-14">
            <p className="max-md:hidden text-[14px] font-semibold text-on-surface-variant">Asset registration</p>
            <h2 className="font-headline-lg text-headline-lg text-on-surface md:mt-1">Register asset</h2>
            <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Track one expensive device by its serial number.</p>
          </div>

          <form id="register-asset-form-root" className="grid grid-cols-1 md:grid-cols-2 gap-6" onSubmit={(e) => e.preventDefault()}>
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="register-asset-item"><span className="max-md:hidden">Catalog item</span><span className="md:hidden">Item</span></label>
                <select id="register-asset-item" className={`${FIELD} pr-10`} value={form.itemId} onChange={(e) => form.setItemId(e.target.value)}>
                  <option value="">Pick an item</option>
                  {form.serialItems.map((it) => (
                    <option key={String(it.id)} value={String(it.id)}>{String(it.name ?? '—')}</option>
                  ))}
                </select>
                <p className={HELP}>{form.serialItems.length ? 'Only items counted by serial number are listed.' : 'No serial-numbered items yet. Turn on serial numbers for an item under Stock first.'}</p>
              </div>

              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="register-asset-tag">Asset tag <span className="font-normal md:hidden">(optional)</span></label>
                <input id="register-asset-tag" className={FIELD} type="text" value={form.assetTag} onChange={(e) => form.setAssetTag(e.target.value)} />
                <p className={`${HELP} max-md:hidden`}>Optional. Your own sticker or tag number.</p>
              </div>

              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="register-asset-serial">
                  Serial number <span className="text-[#e11d48]">*</span>
                </label>
                <div className="relative">
                  <input id="register-asset-serial" className={`${FIELD} pr-12`} required type="text" autoComplete="off" value={form.serialNumber} onChange={(e) => form.setSerialNumber(e.target.value)} />
                  <span aria-hidden="true" className="material-symbols-outlined absolute right-4 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">qr_code_scanner</span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="register-asset-cost">Cost (J$)</label>
                <input id="register-asset-cost" className={`${FIELD} tabular-nums`} type="text" inputMode="decimal" value={form.purchaseCost} onChange={(e) => form.setPurchaseCost(e.target.value)} />
                <p className={HELP}>What this unit cost, including GCT. It counts in Stock value.</p>
              </div>
            </div>

            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="register-asset-location">Where is it now</label>
                <select id="register-asset-location" className={`${FIELD} pr-10`} value={form.locationId} onChange={(e) => form.setLocationId(e.target.value)}>
                  <option value="">Pick a place</option>
                  {form.locations.map((loc) => (
                    <option key={String(loc.id)} value={String(loc.id)}>{String(loc.name ?? loc.code ?? '—')}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="register-asset-next">Next inspection <span className="font-normal md:hidden">(optional)</span></label>
                <input id="register-asset-next" className={FIELD} type="date" value={form.nextInspectionDue} onChange={(e) => form.setNextInspectionDue(e.target.value)} />
                <p className={`${HELP} max-md:hidden`}>Optional schedule</p>
              </div>

              <div className="rounded-[20px] bg-[rgba(226,223,255,0.45)] border border-[#dcd8ff] p-5 flex flex-col gap-3" data-testid="register-asset-preview">
                <p className="flex items-center gap-2 text-[15px] font-semibold text-[#3730a3]">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">info</span>
                  What will change
                </p>
                <ul className="flex flex-col gap-2 text-[14px] text-[#3730a3] list-disc pl-5">
                  <li>
                    {itemName}{form.serialNumber ? ` ${form.serialNumber}` : ''} is added{form.assetTag.trim() ? ` as asset ${form.assetTag.trim()}` : ''} at {placeName}.
                  </li>
                  <li>Stock value goes up by {form.ledgerImpactLabel}.</li>
                  <li>Recorded in this unit&apos;s history.</li>
                </ul>
              </div>
            </div>
          </form>

          <div className="pt-5 border-t border-[#eef0f6] flex flex-col-reverse md:flex-row md:justify-end gap-3">
            <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => form.cancel()}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!form.canRegister || form.submit.saving}
              onClick={() => void form.register().catch(() => undefined)}
              className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">lock</span>
              Register asset
            </button>
          </div>
        </div>
      </GapLoadState>
    </GapModalShell>
  );
}

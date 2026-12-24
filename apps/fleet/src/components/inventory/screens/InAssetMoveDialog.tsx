/** Stitch asset pop-up (desktop + phone). */
import { GapSubmitError } from '../gap/GapLoadState';
import { useInAssetMoveForm } from './hooks/useInAssetMoveForm';

export function InAssetMoveDialog() {
  const form = useInAssetMoveForm();
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root w-full max-w-lg mx-auto">
      <GapSubmitError message={form.submit.error} />
      <div className="bg-white rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] overflow-hidden">
        <div className="px-6 md:px-8 pt-6 md:pt-8 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-headline-md text-headline-md text-on-surface">Move asset</h2>
            <p className="text-[15px] text-on-surface-variant mt-1">
              <span className="max-md:hidden">Install or reassign {form.assetLabel} to an active fleet vehicle.</span>
              <span className="md:hidden">{form.assetLabel}</span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="w-11 h-11 -mr-2 -mt-1 rounded-full hover:bg-[#f2f3f7] flex items-center justify-center shrink-0"
            onClick={() => form.shell.closeModal()}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>
        <div className="px-6 md:px-8 py-6 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <label className="text-[15px] font-semibold text-on-surface" htmlFor="asset-move-1">Destination vehicle</label>
            <select id="asset-move-1"
              className="w-full h-12 px-4 rounded-[14px] text-[15px]"
              value={form.vehicleId}
              onChange={(e) => form.setVehicleId(e.target.value)}
            >
              {form.vehicleOptions.length === 0 ? (
                <option value="">No vehicles in kit compliance</option>
              ) : (
                form.vehicleOptions.map((v) => (
                  <option key={v.vehicleId} value={v.vehicleId}>
                    {v.plate}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-[15px] font-semibold text-on-surface" htmlFor="asset-move-2">Note (optional)</label>
            <textarea id="asset-move-2"
              className="w-full min-h-[112px] px-4 py-3 rounded-[14px] text-[15px] resize-none"
              value={form.note}
              onChange={(e) => form.setNote(e.target.value)}
              placeholder="Reason for move, bay handoff, etc."
            />
          </div>
        </div>
        <div className="px-6 md:px-8 pb-6 md:pb-8 flex flex-col-reverse md:flex-row md:justify-end gap-3">
          <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => form.shell.closeModal()}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!form.canSubmit || form.submit.saving}
            className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold disabled:opacity-60"
            onClick={() => void form.submitMove()}
          >
            {form.submit.saving ? 'Moving…' : 'Move asset'}
          </button>
        </div>
      </div>
    </div>
  );
}

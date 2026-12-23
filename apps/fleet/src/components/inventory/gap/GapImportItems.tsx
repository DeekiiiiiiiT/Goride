/** Import items (Stitch "import_items_step_1" desktop + phone). Real columns, real creates (IV-13, IV-14, IV-16). */
import { useEffect, useRef } from 'react';
import { formatJmd } from '../inventoryFormat';
import { useInventoryShell } from '../InventoryShellContext';
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapModalShell } from './GapModalShell';
import { useGapImportItemsForm } from './useGapImportItemsForm';

export function GapImportItems(p: { onClose?: () => void }) {
  const shell = useInventoryShell();
  const form = useGapImportItemsForm(p.onClose);
  const fileRef = useRef<HTMLInputElement>(null);
  const problems = form.rows.filter((r) => r.problem);
  const step = form.result ? 3 : form.rows.length ? 2 : 1;
  const stepText = step === 1 ? 'Choose your file' : step === 2 ? 'Check the list' : 'Done';

  /** Opened from "Load starter list": fill the list once the current items are known. */
  const starterDone = useRef(false);
  const { loadStarter } = form;
  const loaded = Boolean(form.load.data) && !form.load.loading;
  useEffect(() => {
    if (!shell.importStarter || starterDone.current || !loaded) return;
    starterDone.current = true;
    loadStarter();
  }, [shell.importStarter, loaded, loadStarter]);

  const whiteBtn = 'h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2';

  return (
    <GapModalShell onClose={p.onClose} ariaLabel="Import items">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
        <div className="fleet-inventory-stitch inventory-stitch-root">
          <div className="w-full px-1 md:px-2 py-2 max-md:pt-0 flex flex-col gap-6 max-md:gap-4">
            <div className="md:pr-14">
              <h2 className="font-headline-lg text-headline-lg text-on-surface">Import items</h2>
              <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Adds items to your list. Quantities stay at 0 until you use Opening balances or Receive.</p>
            </div>

            <p className="text-[14px] font-semibold text-on-surface">Step {step} of 3 · {stepText}</p>

            <div className="rounded-[24px] border border-[#c7d2fe] bg-[rgba(226,223,255,0.25)] p-5 md:p-8 flex flex-col gap-4">
              <span className="w-12 h-12 rounded-full bg-[rgba(226,223,255,0.9)] text-[#4f46e5] flex items-center justify-center">
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">upload_file</span>
              </span>
              <div>
                <h3 className="text-[18px] font-semibold text-on-surface">{form.fileName || 'Choose a CSV file'}</h3>
                <p className="text-[15px] text-on-surface-variant mt-1">
                  {form.fileName ? `${form.good.length} to add · ${problems.length} skipped` : 'The item code and name are required. Cost each is optional.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
                <button type="button" className={whiteBtn} onClick={() => fileRef.current?.click()}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">upload</span>
                  {form.fileName && form.fileName !== 'Starter list' ? 'Choose another file' : 'Choose file'}
                </button>
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void form.onFile(e.target.files?.[0] ?? null)} aria-label="CSV file" />
                <button type="button" className={whiteBtn} onClick={() => form.downloadSampleTemplate()}>Download sample CSV</button>
                <button type="button" className={whiteBtn} onClick={() => form.loadStarter()}>Use starter list</button>
              </div>
              <p className="text-[14px] text-on-surface-variant">Your file needs: item code, item name, tracking (quantity or serial) and cost each in J$.</p>
            </div>

            {form.rows.length ? (
              <div className="rounded-[20px] border border-[#e6e8f0] overflow-hidden">
                <div className="px-5 py-3 bg-[#f6f7fb] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[15px] font-semibold text-on-surface">{form.good.length} to add · {problems.length} skipped</span>
                  {problems.length ? (
                    <button type="button" className="h-11 px-4 rounded-[12px] bg-surface-container-lowest text-[14px] font-semibold" onClick={() => form.downloadProblemRows()}>Download skipped rows</button>
                  ) : null}
                </div>
                <div className="flex flex-col divide-y divide-[#eef0f6]">
                  {form.rows.map((r) => (
                    <div key={`${r.line}-${r.sku}`} className={`px-5 py-3 flex flex-col md:flex-row md:items-center gap-1 md:gap-4 ${r.problem ? 'opacity-70' : ''}`}>
                      <span className="md:w-[220px] text-[15px] font-semibold text-on-surface truncate">{r.name || '—'}</span>
                      <span className="md:flex-1 min-w-0 text-[14px] text-on-surface-variant truncate">{r.sku || '—'} · {r.tracking === 'serial' ? 'Serial-numbered' : 'Counted by quantity'}</span>
                      <span className="md:w-[120px] text-[14px] text-on-surface md:text-right">{r.cost != null ? formatJmd(r.cost) : 'No cost'}</span>
                      <span className={`md:w-[200px] md:text-right text-[14px] ${r.problem ? 'text-[#e11d48]' : 'text-[#0f766e]'}`}>{r.problem ?? 'Will be added'}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {form.result ? (
              <div className={`rounded-[16px] px-4 py-3 text-[15px] ${form.result.failed.length ? 'border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239]' : 'border border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'}`} role="status">
                Added {form.result.created}, skipped {form.result.skipped}.
                {form.result.failed.length ? <> Couldn&apos;t add: {form.result.failed.join('; ')}</> : null}
              </div>
            ) : null}

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <span className="text-[14px] text-on-surface-variant">
                {form.canSubmit
                  ? `Ready to add ${form.good.length} item${form.good.length === 1 ? '' : 's'}.`
                  : form.rows.length
                    ? 'Nothing new to add: everything is already on your list.'
                    : 'Choose a file or use the starter list first.'}
              </span>
              <div className="flex flex-col-reverse md:flex-row gap-3">
                <button type="button" className={whiteBtn} onClick={() => p.onClose?.()}>Cancel</button>
                <button type="button" disabled={!form.canSubmit || form.submit.saving} onClick={() => void form.importItems().catch(() => undefined)} className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold disabled:opacity-50">
                  {form.submit.saving ? 'Adding…' : form.canSubmit ? `Add ${form.good.length} item${form.good.length === 1 ? '' : 's'}` : 'Add items'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </GapLoadState>
    </GapModalShell>
  );
}

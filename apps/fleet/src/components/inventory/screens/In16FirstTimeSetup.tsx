/** First-time setup (Stitch "first_time_setup" desktop + phone steps). Real steps and counts (IV-14). */
import type { ReactNode } from 'react';
import { STARTER_ITEMS, useIn16SetupForm } from './hooks/useIn16SetupForm';

function StepDot({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      className={`w-10 h-10 rounded-full flex items-center justify-center text-[15px] font-semibold shrink-0 ${done ? 'bg-[#e0f2fe] text-[#0284c7]' : 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]'}`}
      aria-label={done ? `Step ${n} done` : `Step ${n}`}
    >
      {done ? <span aria-hidden="true" className="material-symbols-outlined text-[20px]">check</span> : n}
    </span>
  );
}

function Step({ n, done, title, sub, children }: { n: number; done: boolean; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="flex gap-4 md:gap-5 py-6 border-t border-[#eef0f6]">
      <StepDot n={n} done={done} />
      <div className="flex-1 min-w-0 flex flex-col gap-4">
        <div>
          <h3 className="font-headline-md text-headline-md text-on-surface">{title}</h3>
          <p className="text-[15px] text-on-surface-variant mt-1">{sub}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

export function In16FirstTimeSetup() {
  const form = useIn16SetupForm();
  const { live } = form;
  const kitName = live.complianceRows[0] ? String(live.complianceRows[0].kit_code ?? 'Kit') : null;
  const kitLines = new Set(live.complianceRows.map((r) => String(r.kit_line_id ?? ''))).size;
  const whiteBtn = 'h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2';
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="w-full flex flex-col gap-6 pb-2">
        <div className="inv-card p-5 md:p-8 flex flex-col relative">
          <button type="button" aria-label="Close" onClick={() => form.finishSetup()} className="absolute right-4 top-4 w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-6 max-md:gap-2 max-md:pb-4 pr-12 md:pr-14">
            <div className="flex items-start gap-4">
              <span className="max-md:hidden w-12 h-12 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[24px]">inventory_2</span>
              </span>
              <div>
                <h2 className="font-headline-lg text-headline-lg text-on-surface">Set up inventory</h2>
                <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Set up where you keep stock, your items, and the kit for your cars in 3 steps.</p>
              </div>
            </div>
            <div className="flex flex-col gap-2 md:items-end shrink-0">
              <div className="flex items-center gap-3">
                <span className="h-8 px-3 rounded-full bg-[#f2f3f7] text-[13px] font-semibold text-on-surface inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" aria-hidden="true" />
                  {form.itemCount} item{form.itemCount === 1 ? '' : 's'} set up
                </span>
                <span className="text-[14px] font-semibold text-on-surface" data-stitch-data-stitch-id="step-counter-text">{form.stepsDone} of 3 steps done</span>
              </div>
              <div className="flex gap-2 w-full md:w-[260px]" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <span key={i} className={`h-2 flex-1 rounded-full ${i < form.stepsDone ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]' : 'bg-[#e6e8f0]'}`} data-stitch-data-stitch-id="progress-bar-segment" />
                ))}
              </div>
            </div>
          </div>

          <Step n={1} done={form.stores.length > 0} title="Add where you keep stock" sub="Every item lives in a store or in a car.">
            <div className="flex flex-col sm:flex-row gap-3">
              <input className="flex-1 h-12 px-4 rounded-[14px] text-[15px]" data-stitch-data-stitch-id="storeroom-input" placeholder="e.g. Main store" type="text" value={form.locationName} onChange={(e) => form.setLocationName(e.target.value)} aria-label="Store name" />
              <button type="button" className={`${whiteBtn} disabled:opacity-50`} data-stitch-data-stitch-id="add-location-btn" disabled={form.submit.saving} onClick={() => void form.addLocation().catch(() => undefined)}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#4f46e5]">location_on</span>
                Add location
              </button>
            </div>
            {form.submit.error ? <p className="text-[14px] text-[#e11d48]" role="alert">{form.submit.error}</p> : null}
            {form.stores.map((l) => (
              <div key={String(l.id)} className="min-h-[56px] rounded-[16px] bg-[#f6f7fb] px-4 py-3 flex items-center justify-between gap-3">
                <span className="flex items-center gap-3 min-w-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-[#0284c7]">check_circle</span>
                  <span className="text-[16px] font-semibold text-on-surface truncate">{String(l.name ?? l.code)}</span>
                </span>
                {l.is_default === true ? (
                  <span className="h-7 px-2.5 rounded-full bg-white border border-[#e6e8f0] text-[13px] font-semibold text-[#0284c7] inline-flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                    Default
                  </span>
                ) : null}
              </div>
            ))}
          </Step>

          <Step n={2} done={form.itemCount > 0} title="Add your items" sub="Import a list, or add items one by one.">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-[20px] bg-[#f6f7fb] p-5 flex flex-col gap-4 justify-between" data-stitch-data-stitch-id="card-starter-pack">
                <div className="flex flex-col gap-3">
                  <span className="text-[17px] font-semibold text-on-surface">Suggested starter items</span>
                  <div className="flex flex-wrap gap-2">
                    {STARTER_ITEMS.map((n) => (
                      <span key={n} className="h-8 px-3 rounded-full bg-white border border-[#e6e8f0] text-[14px] text-on-surface inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#4f46e5]" aria-hidden="true" />
                        {n}
                      </span>
                    ))}
                  </div>
                </div>
                <button type="button" className="self-start h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold" data-stitch-data-stitch-id="load-starter-btn" onClick={() => form.loadStarter()}>
                  Load starter list ({STARTER_ITEMS.length} items)
                </button>
              </div>
              <div className="rounded-[20px] bg-[#f6f7fb] p-5 flex flex-col gap-4 justify-between">
                <div className="flex flex-col gap-2">
                  <span className="text-[17px] font-semibold text-on-surface">Add items myself</span>
                  <p className="text-[15px] text-on-surface-variant">Import your own CSV, or add each item by hand.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => form.shell.openGap('item-editor', { itemId: null })} className={whiteBtn}>Add item</button>
                  <button type="button" onClick={() => form.shell.openGap('import-items', { itemId: null })} className={whiteBtn}>Import CSV</button>
                </div>
              </div>
            </div>
          </Step>

          <Step n={3} done={form.carsOnKit > 0} title="Pick a kit for your cars" sub="The list of items every car should carry.">
            <div className="rounded-[20px] bg-[#f6f7fb] p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-4 min-w-0">
                <span className="w-11 h-11 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">directions_car</span>
                </span>
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold text-on-surface truncate">{kitName ?? 'No kit yet'}</p>
                  <p className="text-[14px] text-on-surface-variant">
                    {kitName ? `${kitLines} kit line${kitLines === 1 ? '' : 's'} · on ${form.carsOnKit} car${form.carsOnKit === 1 ? '' : 's'}` : 'Create the kit, then put cars on it.'}
                  </p>
                </div>
              </div>
              <button type="button" className={whiteBtn} onClick={() => form.shell.openModal('kit-editor')}>{kitName ? 'Edit kit' : 'Create kit'}</button>
            </div>
          </Step>

          <div className="border-t border-[#eef0f6] pt-6 flex justify-end">
            <button type="button" className="w-full sm:w-auto h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2" data-stitch-data-stitch-id="finish-setup-btn" onClick={() => form.finishSetup()}>
              Finish setup
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_forward</span>
            </button>
          </div>
        </div>

        <div className="inv-card p-5 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-headline-md text-headline-md text-on-surface">Count what you actually have so your numbers start right</h3>
            <p className="text-[15px] text-on-surface-variant mt-1">Enter what is in the store and in each car today.</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <button type="button" className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center justify-center gap-2" onClick={() => form.shell.openGap('opening-balances')}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">checklist</span>
              Enter opening balances
            </button>
            <button type="button" onClick={() => form.finishSetup()} className="h-12 px-5 rounded-[14px] text-[15px] font-semibold text-on-surface hover:bg-[#f2f3f7]">
              Count later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

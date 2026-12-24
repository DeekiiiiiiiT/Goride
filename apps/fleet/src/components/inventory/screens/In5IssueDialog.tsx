/** Issue to cars (Stitch desktop table + phone cards). Rows and payload are the same ticked lines (IV-07). */
import { useIn5IssueForm } from './hooks/useIn5IssueForm';

type Row = ReturnType<typeof useIn5IssueForm>['rows'][number];

const PILL = 'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[13px] font-semibold whitespace-nowrap';

export function In5IssueDialog() {
  const form = useIn5IssueForm();
  const { shell, live } = form;

  const result = (row: Row) => {
    const isTicked = form.ticked.has(row.key);
    const inStore = form.inStoreFor(row);
    if (!row.fromStock) {
      return (
        <span className={`${PILL} bg-[#eef0f6] text-on-surface-variant`}>
          Set up on the {row.cell.label === 'Fuel card' ? 'Fuel Cards' : 'Toll Tags'} page
        </span>
      );
    }
    if (!form.canTick(row)) {
      return (
        <span className={`${PILL} bg-[#ffe4e6] text-[#e11d48]`}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
          {inStore} in store — receive first
        </span>
      );
    }
    return isTicked ? (
      <span className={`${PILL} bg-[#e0f2fe] text-[#0369a1]`}>
        <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
        Will issue
      </span>
    ) : (
      <span className={`${PILL} bg-[#eef0f6] text-on-surface-variant`}>
        <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
        Not ticked
      </span>
    );
  };

  const tick = (row: Row) =>
    row.fromStock ? (
      <input
        type="checkbox"
        className="h-5 w-5 rounded accent-[#4f46e5] cursor-pointer disabled:cursor-not-allowed"
        checked={form.ticked.has(row.key)}
        disabled={!form.canTick(row) || shell.readOnly}
        onChange={() => form.toggle(row)}
        aria-label={`Issue ${row.cell.label} to ${row.cell.plate}`}
      />
    ) : null;

  return (
    <div className="fleet-inventory-stitch w-full">
      <div className="relative w-full max-w-[1040px] bg-white rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] mx-auto overflow-hidden flex flex-col max-h-[calc(100dvh-48px)]" data-stitch-data-stitch-id="issue-dialog">
        <div className="px-5 md:px-8 pt-6 md:pt-8 pb-4 flex items-start max-md:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <span className="w-12 h-12 rounded-full bg-[rgba(226,223,255,0.6)] text-[#4f46e5] flex items-center justify-center shrink-0 max-md:hidden">
              <span aria-hidden="true" className="material-symbols-outlined text-[24px]">inventory_2</span>
            </span>
            <div>
              <h2 className="font-headline-lg text-headline-lg text-on-surface">Issue to cars</h2>
              <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Tick the missing kit items to send from the store to each car.</p>
            </div>
          </div>
          <button type="button" onClick={() => shell.closeModal()} aria-label="Close dialog" className="w-11 h-11 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>

        <div className="px-5 md:px-8 pb-6 flex flex-col gap-4 overflow-y-auto min-h-0">
          <div className="bg-[rgba(226,223,255,0.3)] rounded-[20px] p-4 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 max-md:gap-3">
            <div className="flex flex-col gap-3 text-[15px] text-on-surface min-w-0">
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <span><strong className="font-semibold">Kit:</strong> {form.kitName} ({form.kitLineCount} items)</span>
                <span><strong className="font-semibold">Store:</strong> {form.storeName}</span>
              </div>
              {live.kitVehicles.length ? (
                <div className="max-md:hidden flex flex-wrap items-center gap-2">
                  <strong className="font-semibold mr-1">Targets:</strong>
                  {live.kitVehicles.map((v) => (
                    <span key={v.vehicleId} className="h-8 px-3 rounded-full bg-white border border-[#e2e4ee] text-[13px] flex items-center gap-1">
                      <span className="font-semibold">{v.plate}</span>
                      <span className="text-on-surface-variant">({v.pct}%)</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="relative md:w-[180px] shrink-0">
              <select
                className="h-12 w-full pl-4 pr-10 rounded-[14px] text-[15px] appearance-none"
                value={form.carFilter}
                onChange={(e) => form.setCarFilter(e.target.value)}
                aria-label="Choose car"
              >
                <option value="">All cars</option>
                {live.kitVehicles.map((v) => (
                  <option key={v.vehicleId} value={v.vehicleId}>{v.plate}</option>
                ))}
              </select>
              <span aria-hidden="true" className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">expand_more</span>
            </div>
          </div>

          <div className={`rounded-[20px] p-4 flex items-start gap-3 border ${form.uncoverable.length ? 'bg-[#fff1f2] border-[#fecdd3]' : 'bg-[rgba(226,223,255,0.3)] border-[#e2e0ff]'}`}>
            <span aria-hidden="true" className={`material-symbols-outlined text-[22px] ${form.uncoverable.length ? 'text-[#e11d48]' : 'text-[#4f46e5]'}`}>
              {form.uncoverable.length ? 'warning' : 'check_circle'}
            </span>
            <div className="text-[15px]">
              <p className="font-semibold text-on-surface">
                {form.uncoverable.length > 0
                  ? `${form.uncoverable.length} line${form.uncoverable.length === 1 ? '' : 's'} short in store.`
                  : 'The store can cover what is shown.'}
              </p>
              <p className="max-md:hidden text-on-surface-variant mt-0.5">{form.shortfallSentence}</p>
            </div>
          </div>

          {form.rows.length === 0 ? (
            <div className="rounded-[20px] border border-[#eef0f6] p-6 text-center text-[15px] text-on-surface-variant">No kit gaps to issue right now.</div>
          ) : (
            <>
              <div className="rounded-[20px] border border-[#eef0f6] overflow-hidden max-md:hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#f8f9fd] text-[13px] font-semibold text-on-surface">
                      <th className="py-3 pl-5 pr-2 w-12"><span className="sr-only">Issue</span></th>
                      <th className="py-3 px-3">Car</th>
                      <th className="py-3 px-3">Item</th>
                      <th className="py-3 px-3 text-right">Needs</th>
                      <th className="py-3 px-3 text-right">In store</th>
                      <th className="py-3 px-3 text-right">Will issue</th>
                      <th className="py-3 pl-6 pr-5">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef0f6] text-[15px]">
                    {form.rows.map((row) => {
                      const tickable = form.canTick(row);
                      const inStore = form.inStoreFor(row);
                      return (
                        <tr key={row.key} className={tickable || !row.fromStock ? '' : 'bg-[#fafbfd] text-on-surface-variant'} data-testid="issue-row" data-item={row.cell.label} data-plate={row.cell.plate}>
                          <td className="py-3 pl-5 pr-2">{tick(row)}</td>
                          <td className="py-3 px-3 font-semibold">{row.cell.plate}</td>
                          <td className="py-3 px-3">{row.cell.label}</td>
                          <td className="py-3 px-3 text-right tabular-nums">{row.need}</td>
                          <td className={`py-3 px-3 text-right tabular-nums ${row.fromStock && !tickable ? 'text-[#e11d48]' : ''}`}>{row.fromStock ? inStore : '—'}</td>
                          <td className="py-3 px-3 text-right tabular-nums">{form.ticked.has(row.key) ? row.need : 0}</td>
                          <td className="py-3 pl-6 pr-5">{result(row)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="md:hidden flex flex-col gap-2.5">
                {form.rows.map((row) => {
                  const tickable = form.canTick(row);
                  const inStore = form.inStoreFor(row);
                  return (
                    <label key={row.key} className={`rounded-[20px] border border-[#eef0f6] px-4 py-3 flex items-center gap-3 ${tickable || !row.fromStock ? 'bg-white' : 'bg-[#fafbfd] text-on-surface-variant'}`}>
                      <span className="w-6 shrink-0 flex justify-center">{tick(row)}</span>
                      <span className="flex-1 min-w-0 flex flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-semibold text-on-surface">{row.cell.label}</span>
                          <span className="inv-plate w-fit">{row.cell.plate}</span>
                        </span>
                        <span className="text-[13px] text-on-surface-variant tabular-nums">
                          Needs {row.need} · In store {row.fromStock ? inStore : '—'} · Will issue {form.ticked.has(row.key) ? row.need : 0}
                        </span>
                        <span>{result(row)}</span>
                      </span>
                      <span className="max-md:hidden shrink-0">{result(row)}</span>
                    </label>
                  );
                })}
              </div>
            </>
          )}

          {form.submit.error ? (
            <div className="rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] p-4 text-[14px]" role="alert">{form.submit.error}</div>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[14px] text-on-surface-variant">
            <span className="max-md:hidden">Every issue is recorded in Movements.</span>
            <button type="button" className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold text-on-surface" onClick={() => shell.closeAndGoToTab('movements')}>
              <span className="max-md:hidden">View in Movements →</span><span className="md:hidden">Open History</span>
            </button>
          </div>
        </div>

        <div className="px-5 md:px-8 py-4 bg-white border-t border-[#eef0f6] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <span className="text-[14px] text-on-surface-variant tabular-nums">
            {form.totalUnits} unit{form.totalUnits === 1 ? '' : 's'} to {form.tickedCars} car{form.tickedCars === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-3 max-sm:[&>button]:flex-1">
            <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.close()}>
              Cancel
            </button>
            {!shell.readOnly ? (
              <button type="button" className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold whitespace-nowrap flex items-center justify-center gap-2 disabled:opacity-60" data-stitch-data-stitch-id="issue-btn" disabled={!form.canIssue || form.submit.saving} onClick={() => void form.issue().catch(() => undefined)}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px] max-sm:!hidden">{form.submit.saving ? 'progress_activity' : 'send'}</span>
                {form.submit.saving ? 'Issuing…' : `Issue ${form.ticked.size} line${form.ticked.size === 1 ? '' : 's'}`}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

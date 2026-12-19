/** History / Movements (Stitch "movements_phone_loaded" + "Reverse movement"). Rows show the real ledger lines (IV-14, IV-16). */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useIn10MovementsForm } from './hooks/useIn10MovementsForm';
import { useIn1OverviewForm } from './hooks/useIn1OverviewForm';
import { useInventoryLive } from '../inventoryLive';
import { useInventoryShell } from '../InventoryShellContext';
import { formatMovementWhen, numField, strField } from '../inventoryData';
import { formatJmd } from '../inventoryFormat';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { InventoryDesktopHeader, InventorySheet, InventoryTabsRow } from '../InventoryHeader';
import { InventoryPhoneSectionHeader, useInventoryPhone } from '../InventoryPhoneContext';
import { PlainTableSkeletonRows, ValueSkeleton } from '../../ui/LoadingSkeletons';

const TYPES: { id: string; label: string }[] = [
  { id: 'receive', label: 'Receive' },
  { id: 'issue', label: 'Issue' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'adjust', label: 'Adjust' },
  { id: 'reverse', label: 'Reverse' },
];

function typeLabel(type: string): string {
  const t = type.toLowerCase();
  const hit = TYPES.find((x) => t.includes(x.id === 'reverse' ? 'revers' : x.id));
  return hit ? hit.label : type ? type.charAt(0).toUpperCase() + type.slice(1).toLowerCase() : 'Movement';
}

function TypePill({ type }: { type: string }) {
  const t = type.toLowerCase();
  const tone = t.includes('revers')
    ? 'bg-[#eef0f6] text-on-surface-variant'
    : t.includes('receive')
      ? 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]'
      : t.includes('issue')
        ? 'bg-[#ffedd5] text-[#c2410c]'
        : t.includes('transfer')
          ? 'bg-[#e0f2fe] text-[#0369a1]'
          : 'bg-[#fef3c7] text-[#b45309]';
  return (
    <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[13px] font-semibold whitespace-nowrap ${tone}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
      {typeLabel(type)}
    </span>
  );
}

export function In10Movements() {
  const { isPhone } = useInventoryPhone();
  const pageSize = isPhone ? 5 : 25;
  const form = useIn10MovementsForm(pageSize);
  const overviewForm = useIn1OverviewForm();
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const movementCount = form.total;
  /** Nothing loaded yet: rows and totals wait as placeholders. */
  const pending = form.loadingData && shell.movements.length === 0;
  const rangeStart = form.paged.length ? form.page * pageSize + 1 : 0;
  const rangeEnd = form.page * pageSize + form.paged.length;
  const selectedMovement = form.selectedMovementId
    ? shell.movements.find((m) => strField(m, 'id', '') === form.selectedMovementId)
    : null;
  const selectedRef = selectedMovement ? strField(selectedMovement, 'ref_no', '') : '';
  const itemFilterName = shell.movementItemId
    ? (shell.items.find((i) => strField(i, 'id', '') === shell.movementItemId) ??
        shell.stockRows.find((r) => strField(r, 'item_id', '') === shell.movementItemId))
    : null;
  const filtersOn = Boolean(form.typeFilter || form.searchQuery.trim() || shell.movementItemId);

  const closeReversal = () => {
    form.setSelectedMovementId(null);
    form.setReverseReason('');
  };
  const clearAll = () => {
    form.clearFilters();
    shell.setMovementItemId(null);
  };

  const rowFacts = (m: Record<string, unknown>) => {
    const type = strField(m, 'type', 'movement');
    const names = Array.isArray(m.item_names) ? (m.item_names as string[]) : [];
    const reason = strField(m, 'reason', strField(m, 'memo', ''));
    const isReversal = type.toLowerCase().includes('revers') || Boolean(m.reverses_movement_id);
    const qty = numField(m, 'qty', 0);
    const value = numField(m, 'value', 0);
    return { type, names, reason, isReversal, qty, value, from: strField(m, 'from_label', '—'), to: strField(m, 'to_label', '—'), ref: strField(m, 'ref_no', '') };
  };

  const search = (
    <div className="relative flex-1 min-w-0">
      <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">search</span>
      <input
        aria-label="Search item, reference or place"
        className="w-full h-12 pl-11 pr-4 rounded-[14px] text-[15px]"
        data-stitch-data-stitch-id="movement-search"
        placeholder="Search item, reference or place"
        type="search"
        value={form.searchQuery}
        onChange={(e) => {
          form.setSearchQuery(e.target.value);
          form.setPage(0);
        }}
      />
    </div>
  );

  const typeSelect = (
    <select
      className="h-12 pl-4 pr-10 rounded-[14px] text-[15px]"
      value={form.typeFilter}
      onChange={(e) => {
        form.setTypeFilter(e.target.value);
        form.setPage(0);
      }}
      aria-label="Movement type"
    >
      <option value="">All types</option>
      {TYPES.map((t) => (
        <option key={t.id} value={t.id}>{t.label}</option>
      ))}
    </select>
  );

  const itemChip = itemFilterName ? (
    <span className="inline-flex items-center gap-1 h-11 pl-4 pr-1 rounded-full bg-[rgba(226,223,255,0.7)] text-[#3730a3] text-[14px] font-semibold">
      Item: {strField(itemFilterName, 'name', 'Item')}
      <button type="button" aria-label="Show all items" className="w-11 h-11 rounded-full flex items-center justify-center hover:bg-white/60" onClick={() => shell.setMovementItemId(null)}>
        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">close</span>
      </button>
    </span>
  ) : null;

  const pager = (
    <>
      <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold disabled:opacity-40" disabled={form.page <= 0} onClick={() => form.setPage(Math.max(0, form.page - 1))}>
        Previous
      </button>
      <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold disabled:opacity-40" disabled={form.page >= form.pageCount - 1} onClick={() => form.setPage(Math.min(form.pageCount - 1, form.page + 1))}>
        Next
      </button>
    </>
  );

  const showing = pending ? null : (
    <span>
      Showing {rangeStart ? `${rangeStart}–${rangeEnd}` : '0'} of {movementCount} movement{movementCount === 1 ? '' : 's'}
    </span>
  );

  const emptyText = filtersOn ? 'No movements match these filters.' : 'No stock changes yet. Receiving stock adds the first line.';

  const reverseButton = (m: Record<string, unknown>, full = false) => (
    <button
      type="button"
      className={`h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold flex items-center justify-center gap-2 ${full ? 'w-full h-12 text-[15px]' : ''}`}
      onClick={() => form.setSelectedMovementId(strField(m, 'id', '') || null)}
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">undo</span>
      Reverse
    </button>
  );

  const reversal = form.selectedMovementId
    ? createPortal(
        <div className="fleet-inventory-stitch fixed inset-0 z-[120] flex items-end md:items-center justify-center md:p-6" role="presentation" onClick={closeReversal}>
          <div className="absolute inset-0 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]" aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reverse movement"
            className="relative w-full md:max-w-lg bg-white rounded-t-[28px] md:rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] p-6 md:p-8 flex flex-col gap-5"
            data-stitch-data-stitch-id="reversal-specimen-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-4">
              <span className="w-11 h-11 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">undo</span>
              </span>
              <div className="flex-1 min-w-0">
                <h3 className="font-headline-md text-headline-md text-on-surface">Reverse movement{selectedRef ? ` ${selectedRef}` : ''}?</h3>
                <p className="text-[14px] text-on-surface-variant mt-1">Adds a correcting line; the original stays.</p>
              </div>
              <button type="button" aria-label="Close" className="w-11 h-11 -mr-2 -mt-1 rounded-full hover:bg-[#f2f3f7] flex items-center justify-center shrink-0" data-stitch-data-stitch-id="close-reversal-modal" onClick={closeReversal}>
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
              </button>
            </div>
            {selectedMovement ? (
              <div className="rounded-[18px] bg-[rgba(226,223,255,0.45)] border border-[#dcd8ff] p-4">
                <p className="text-[16px] font-semibold text-on-surface">
                  {(Array.isArray(selectedMovement.item_names) ? (selectedMovement.item_names as string[]).join(', ') : '') || '—'} × {numField(selectedMovement, 'qty', 0)}
                </p>
                <p className="text-[14px] text-on-surface-variant mt-1">
                  {strField(selectedMovement, 'to_label', '—')} → {strField(selectedMovement, 'from_label', '—')}
                </p>
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <label className="text-[15px] font-semibold text-on-surface" htmlFor="reverse-reason">
                Reason for reversal <span className="text-[#e11d48]">*</span>
              </label>
              <textarea id="reverse-reason" className="w-full min-h-[112px] px-4 py-3 rounded-[14px] text-[15px] resize-none" placeholder="What went wrong?" value={form.reverseReason} onChange={(e) => form.setReverseReason(e.target.value)} />
            </div>
            {form.submit.error ? <div className="rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] px-4 py-3 text-[14px]" role="alert">{form.submit.error}</div> : null}
            <div className="flex flex-col-reverse md:flex-row md:justify-end gap-3">
              <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" data-stitch-data-stitch-id="cancel-reversal-btn" onClick={closeReversal}>
                Cancel
              </button>
              <button
                type="button"
                className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                data-stitch-data-stitch-id="confirm-reversal-btn"
                disabled={!form.reverseReason.trim() || form.submit.saving}
                onClick={() => void form.confirmReversal().catch(() => undefined)}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">undo</span>
                Reverse movement
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  if (isPhone) {
    return (
      <div className="fleet-inventory-stitch inventory-stitch-root px-4 pt-6 pb-28 flex flex-col gap-4">
        <InventoryPhoneSectionHeader title="Movements" subtitle="Every stock change, kept forever. Mistakes are fixed by reversing them." />
        <div className="flex items-center gap-3">
          {!shell.readOnly ? (
            <button type="button" onClick={() => form.recordMovement()} className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2">
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
              Receive stock
            </button>
          ) : (
            <div className="flex-1" />
          )}
          <InventoryOverflowMenu
            title="More actions"
            items={[{ label: 'Export CSV', icon: 'download', onClick: () => form.exportCsv() }, ...overviewForm.headerMoreMenuItems]}
          />
        </div>
        <div className="flex items-center gap-3">
          {search}
          <button type="button" onClick={() => setFiltersOpen(true)} aria-label="Filters" className="relative w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">tune</span>
            {form.typeFilter || shell.movementItemId ? <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#4f46e5]" aria-hidden="true" /> : null}
          </button>
        </div>
        {itemChip}

        {pending ? (
          <div className="inv-card p-6"><ValueSkeleton className="h-6 w-40" /></div>
        ) : form.paged.length === 0 ? (
          <div className="inv-card p-6 text-center text-[15px] text-on-surface-variant">{emptyText}</div>
        ) : (
          form.paged.map((m) => {
            const f = rowFacts(m);
            const when = formatMovementWhen(strField(m, 'created_at', ''));
            return (
              <div key={strField(m, 'id', '')} className="inv-card p-5 flex flex-col gap-3" data-testid="movement-row" data-type={f.type}>
                <div className="flex items-center justify-between gap-3">
                  <TypePill type={f.type} />
                  <span className="text-[13px] text-on-surface-variant text-right">{when.date}, {when.time}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <p className="text-[17px] font-semibold text-on-surface">{f.names.length ? f.names.join(', ') : '—'}</p>
                  <p className="text-[15px] text-on-surface tabular-nums">Qty {f.qty || '—'} · {f.value ? formatJmd(f.value) : '—'}</p>
                  <p className="text-[15px] text-on-surface">{f.from} → {f.to}</p>
                  <p className="text-[13px] text-on-surface-variant">
                    {f.ref ? `Reference ${f.ref}` : 'No reference'}{f.reason ? ` · ${f.reason}` : ''}
                  </p>
                </div>
                {!shell.readOnly && !f.isReversal ? reverseButton(m, true) : null}
              </div>
            );
          })
        )}

        <div className="flex items-center justify-between text-[14px] text-on-surface-variant">
          {showing}
          <span>Page {form.page + 1} of {form.pageCount}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 [&>button]:w-full">{pager}</div>

        <InventorySheet
          open={filtersOpen}
          title="Filters"
          onClose={() => setFiltersOpen(false)}
          footer={
            <>
              <button type="button" className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={clearAll}>Clear</button>
              <button type="button" className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold" onClick={() => setFiltersOpen(false)}>Show {movementCount}</button>
            </>
          }
        >
          <label className="flex flex-col gap-2 text-[15px] font-semibold">Type{typeSelect}</label>
        </InventorySheet>
        {reversal}
      </div>
    );
  }

  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="max-w-[1440px] w-full mx-auto px-8 py-10 flex flex-col gap-8">
        <InventoryDesktopHeader />
        <InventoryTabsRow />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-headline-md text-headline-md text-on-surface flex items-center gap-3 flex-wrap">
              Movements
              <span className="h-7 px-3 rounded-full bg-[#eef0f6] text-[13px] font-medium flex items-center">
                {pending ? <ValueSkeleton className="h-4 w-10" /> : <>{live.movementsTotal} total</>}
              </span>
            </h2>
            <p className="text-[15px] text-on-surface-variant mt-1">Every stock change, kept forever. Movements are never edited or deleted; a mistake is fixed by reversing it, which adds a new line.</p>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" data-stitch-data-stitch-id="btn-export-csv" onClick={() => form.exportCsv()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">download</span>
              Export CSV
            </button>
            {!shell.readOnly ? (
              <button type="button" className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2" onClick={() => form.recordMovement()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                Receive stock
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {typeSelect}
          {itemChip}
          {search}
          {filtersOn ? (
            <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" data-stitch-data-stitch-id="clear-filters-btn" onClick={clearAll}>
              Clear filters
            </button>
          ) : null}
        </div>

        <div className="inv-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f8f9fd] text-[13px] font-semibold text-on-surface">
                  <th className="py-4 px-6">Date</th>
                  <th className="py-4 px-4">Type</th>
                  <th className="py-4 px-4">Item</th>
                  <th className="py-4 px-4 text-right">Qty</th>
                  <th className="py-4 px-4 text-right">Value</th>
                  <th className="py-4 px-4">From → To</th>
                  <th className="py-4 px-4">Reference</th>
                  <th className="py-4 px-4">Reason</th>
                  <th className="py-4 px-6 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="text-[15px]">
                {pending ? (
                  <PlainTableSkeletonRows rows={6} colSpan={9} />
                ) : form.paged.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-6 text-center text-on-surface-variant">{emptyText}</td>
                  </tr>
                ) : (
                  form.paged.map((m) => {
                    const f = rowFacts(m);
                    const when = formatMovementWhen(strField(m, 'created_at', ''));
                    return (
                      <tr key={strField(m, 'id', '')} className="border-t border-[#eef0f6] align-top" data-testid="movement-row" data-type={f.type}>
                        <td className="py-4 px-6 whitespace-nowrap">
                          <p className="text-on-surface">{when.date}</p>
                          <p className="text-[13px] text-on-surface-variant">{when.time}</p>
                        </td>
                        <td className="py-4 px-4"><TypePill type={f.type} /></td>
                        <td className="py-4 px-4 max-w-[340px] text-on-surface">{f.names.length ? f.names.join(', ') : '—'}</td>
                        <td className="py-4 px-4 text-right tabular-nums font-semibold">{f.qty || '—'}</td>
                        <td className="py-4 px-4 text-right tabular-nums whitespace-nowrap">{f.value ? formatJmd(f.value) : '—'}</td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          {f.from} <span aria-hidden="true">→</span> <span className="font-semibold">{f.to}</span>
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">{f.ref || '—'}</td>
                        <td className="py-4 px-4 text-on-surface-variant">{f.reason || '—'}</td>
                        <td className="py-4 px-6 text-right">{!shell.readOnly && !f.isReversal ? reverseButton(m) : null}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 text-[14px] text-on-surface-variant">
          {showing}
          <div className="flex items-center gap-3">
            <span>Page {form.page + 1} of {form.pageCount}</span>
            {pager}
          </div>
        </div>
      </div>
      {reversal}
    </div>
  );
}

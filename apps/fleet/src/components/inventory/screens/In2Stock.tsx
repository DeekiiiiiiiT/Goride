/** Stock (Stitch "Stock" desktop + "Stock — phone"): filters, table on desktop, cards on phone. */
import { useState } from 'react';
import { useIn2StockForm } from './hooks/useIn2StockForm';
import { In2StockTable, stockRowNumbers } from '../In2StockTable';
import { InventoryHistoryButton, StockViewSwitch } from '../InventoryPrimaryTabs';
import { useInventoryLive } from '../inventoryLive';
import { useInventoryShell } from '../InventoryShellContext';
import { chainCheckLine, stockStatusLabel, strField } from '../inventoryData';
import { formatJmd } from '../inventoryFormat';
import { useFleetTimezone } from '../../../utils/timezoneDisplay';
import {
  InventoryActionSheet,
  InventoryDesktopHeader,
  InventorySheet,
  InventoryTabsRow,
  StockStatusPill,
  trackingLabel,
} from '../InventoryHeader';
import { InventoryPhoneSectionHeader, useInventoryPhone } from '../InventoryPhoneContext';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { useIn1OverviewForm } from './hooks/useIn1OverviewForm';

const SELECT =
  'h-12 w-full pl-4 pr-10 rounded-[14px] text-[15px] font-medium text-on-surface appearance-none cursor-pointer';

function Chevron() {
  return (
    <span aria-hidden="true" className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">
      expand_more
    </span>
  );
}

export function In2Stock() {
  const { isPhone } = useInventoryPhone();
  const form = useIn2StockForm(isPhone ? 5 : 10);
  const overviewForm = useIn1OverviewForm();
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const timezone = useFleetTimezone();
  const nightly = chainCheckLine(live.chainCheckedAt, live.chainCheckOk, timezone);
  const nightlyBad = live.chainCheckOk === false || nightly.stale;
  const count = form.filteredCount;
  const rows = form.pagedRows;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sheetRow, setSheetRow] = useState<Record<string, unknown> | null>(null);
  const filtersOn = Boolean(form.searchQuery || form.statusFilter || form.typeFilter || form.locationFilter !== 'all');

  const locationSelect = (
    <div className="relative min-w-[190px]">
      <span aria-hidden="true" className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-on-surface pointer-events-none">location_on</span>
      <select aria-label="Location" className={`${SELECT} pl-11`} value={form.locationFilter} onChange={(e) => form.setLocationFilter(e.target.value)}>
        <option value="all">All locations</option>
        {form.locationOptions.map((loc) => (
          <option key={loc.id} value={loc.id}>{loc.label}</option>
        ))}
      </select>
      <Chevron />
    </div>
  );
  const statusSelect = (
    <div className="relative min-w-[164px]">
      <select aria-label="Status" className={SELECT} value={form.statusFilter} onChange={(e) => form.setStatusFilter(e.target.value)}>
        <option value="">All statuses</option>
        <option value="ok">OK</option>
        <option value="low">Low</option>
        <option value="out">Out</option>
      </select>
      <Chevron />
    </div>
  );
  const typeSelect = (
    <div className="relative min-w-[200px]">
      <select aria-label="Type" className={SELECT} value={form.typeFilter} onChange={(e) => form.setTypeFilter(e.target.value)}>
        <option value="">All types</option>
        <option value="quantity">Counted by quantity</option>
        <option value="serial">Serial-numbered</option>
      </select>
      <Chevron />
    </div>
  );
  const search = (
    <div className="relative flex-1 min-w-0">
      <span aria-hidden="true" className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-on-surface pointer-events-none">search</span>
      <input
        aria-label="Search stock"
        className="w-full h-12 pl-11 pr-4 rounded-[14px] text-[15px] placeholder:text-[#8a8aa0]"
        placeholder="Search name, code or serial"
        type="text"
        value={form.searchQuery}
        onChange={(e) => form.setSearchQuery(e.target.value)}
      />
    </div>
  );
  const pager = (
    <div className="flex items-center gap-3">
      <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold disabled:opacity-40" disabled={form.page <= 0} onClick={() => form.setPage(Math.max(0, form.page - 1))}>
        Previous
      </button>
      <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold disabled:opacity-40" disabled={form.page >= form.pageCount - 1} onClick={() => form.setPage(Math.min(form.pageCount - 1, form.page + 1))}>
        Next
      </button>
    </div>
  );
  const showing = (
    <span>
      Showing <strong className="text-on-surface font-semibold">{form.pageStart ? `${form.pageStart}–${form.pageEnd}` : '0'}</strong> of{' '}
      <strong className="text-on-surface font-semibold">{count}</strong> stock row{count === 1 ? '' : 's'}
    </span>
  );

  if (isPhone) {
    return (
      <div className="fleet-inventory-stitch inventory-stitch-root px-4 pt-6 pb-28 flex flex-col gap-4">
        <InventoryPhoneSectionHeader title="Stock" subtitle="What you have in the store and in each car." />
        <div className="flex items-center gap-3">
          {!shell.readOnly ? (
            <button type="button" onClick={() => shell.openModal('receive')} className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2">
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
              Receive
            </button>
          ) : (
            <div className="flex-1" />
          )}
          <InventoryOverflowMenu
            title="More actions"
            items={[
              ...(!shell.readOnly ? [{ label: 'Add item', icon: 'add_box', onClick: () => shell.openGap('item-editor', { itemId: null }) }] : []),
              { label: 'Serial-numbered', icon: 'qr_code_2', onClick: () => shell.setTab('assets') },
              { label: 'History', icon: 'history', onClick: () => { shell.setMovementItemId(null); shell.setTab('movements'); } },
              ...overviewForm.headerMoreMenuItems,
            ]}
          />
        </div>
        <div className="flex items-center gap-3">
          {search}
          <button type="button" onClick={() => setFiltersOpen(true)} aria-label="Filters" className="relative w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">tune</span>
            {form.statusFilter || form.typeFilter || form.locationFilter !== 'all' ? (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#4f46e5]" aria-hidden="true" />
            ) : null}
          </button>
        </div>

        {rows.length === 0 ? (
          <div className="inv-card p-6 text-center text-[15px] text-on-surface-variant">
            {filtersOn ? 'No stock matches these filters.' : 'No stock rows yet. Receive stock to fill this list.'}
          </div>
        ) : (
          rows.map((row, index) => {
            const n = stockRowNumbers(row);
            const itemId = strField(row, 'item_id', '');
            return (
              <div key={`${itemId}-${strField(row, 'location_id', '')}-${index}`} className="inv-card p-5 flex flex-col gap-3" data-testid="stock-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[17px] font-semibold text-on-surface">{strField(row, 'name', '—')}</p>
                    <p className="text-[13px] text-on-surface-variant">{strField(row, 'sku', '—')}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StockStatusPill status={n.status} label={stockStatusLabel(n.status)} />
                    {n.needed > 0 && n.status !== 'ok' ? <span className="text-[13px] text-on-surface-variant">{n.needed} needed</span> : null}
                  </div>
                </div>
                <div className="text-[14px] leading-5 text-on-surface-variant">
                  <p>{trackingLabel(strField(row, 'tracking', 'quantity'))} · {strField(row, 'location_name', '—')}</p>
                  <p className="text-on-surface tabular-nums">On hand {n.onHand} · Available {n.available} · Value {formatJmd(n.value)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold"
                    onClick={() => {
                      shell.setSelectedItemId(itemId || null);
                      shell.openModal('item-drawer');
                    }}
                  >
                    Open item
                  </button>
                  <button type="button" aria-label={`More for ${strField(row, 'name', 'item')}`} onClick={() => setSheetRow(row)} className="w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
                    <span aria-hidden="true" className="material-symbols-outlined text-[22px]">more_horiz</span>
                  </button>
                </div>
              </div>
            );
          })
        )}

        <div className="flex items-center justify-between text-[14px] text-on-surface-variant">
          {showing}
          <span>Page {form.page + 1} of {form.pageCount}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 [&>button]:w-full [&>*]:contents">{pager}</div>

        <InventorySheet
          open={filtersOpen}
          title="Filters"
          onClose={() => setFiltersOpen(false)}
          footer={
            <>
              <button type="button" className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => form.resetFilters()}>Reset</button>
              <button type="button" className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold" onClick={() => setFiltersOpen(false)}>Show {count}</button>
            </>
          }
        >
          <label className="flex flex-col gap-2 text-[15px] font-semibold">Location{locationSelect}</label>
          <label className="flex flex-col gap-2 text-[15px] font-semibold">Status{statusSelect}</label>
          <label className="flex flex-col gap-2 text-[15px] font-semibold">Type{typeSelect}</label>
        </InventorySheet>

        <InventoryActionSheet
          open={sheetRow != null}
          title={sheetRow ? strField(sheetRow, 'name', 'Item') : ''}
          subtitle={sheetRow ? `${strField(sheetRow, 'location_name', '—')} · ${stockRowNumbers(sheetRow).onHand} on hand` : undefined}
          onClose={() => setSheetRow(null)}
          rows={
            sheetRow
              ? [
                  ...(!shell.readOnly
                    ? [
                        { label: 'Issue to car', icon: 'send', onClick: () => { shell.setSelectedItemId(strField(sheetRow, 'item_id', '') || null); shell.openModal('issue'); } },
                        { label: 'Move stock', icon: 'swap_horiz', onClick: () => { shell.setSelectedItemId(strField(sheetRow, 'item_id', '') || null); shell.openModal('custody'); } },
                      ]
                    : []),
                  { label: 'View history', icon: 'schedule', onClick: () => shell.openMovementsForItem(strField(sheetRow, 'item_id', '')) },
                ]
              : []
          }
        />
      </div>
    );
  }

  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="max-w-[1440px] w-full mx-auto px-8 py-10 flex flex-col gap-8">
        <InventoryDesktopHeader />
        <InventoryTabsRow right={<StockViewSwitch />} />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h2 className="font-headline-md text-headline-md text-on-surface">Stock inventory</h2>
            <span className="h-7 px-3 rounded-full bg-white border border-[#eef0f6] text-[13px] font-medium text-on-surface-variant flex items-center tabular-nums">
              {count} stock row{count === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {locationSelect}
            <InventoryHistoryButton />
            {!shell.readOnly ? (
              <button type="button" onClick={() => shell.openGap('item-editor', { itemId: null })} className="h-12 px-4 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" data-testid="stock-add-item">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add_box</span>
                Add item
              </button>
            ) : null}
            {!shell.readOnly ? (
              <button type="button" onClick={() => shell.openModal('receive')} className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                Receive
              </button>
            ) : null}
          </div>
        </div>

        <div className="inv-card p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          {search}
          <div className="flex flex-wrap items-center gap-3">
            {statusSelect}
            {typeSelect}
            <button type="button" className="h-12 px-4 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" onClick={() => form.resetFilters()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">filter_alt_off</span>
              Reset
            </button>
          </div>
        </div>

        <div className="inv-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f2f3f7] text-[13px] font-semibold text-on-surface">
                  <th className="py-4 pl-6 pr-3">Item</th>
                  <th className="py-4 px-3">Type</th>
                  <th className="py-4 px-3">Location</th>
                  <th className="py-4 px-3 text-right">On hand</th>
                  <th className="py-4 px-3 text-right">Reserved</th>
                  <th className="py-4 px-3 text-right">Available</th>
                  <th className="py-4 px-3 text-right">Avg cost</th>
                  <th className="py-4 px-3 text-right">Value</th>
                  <th className="py-4 px-3">Status</th>
                  <th className="py-4 pl-3 pr-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef0f6] text-on-surface">
                <In2StockTable rows={rows} shell={shell} primaryPlate={live.primaryPlate} />
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 text-[14px] text-on-surface-variant">
          {showing}
          <div className="flex flex-wrap items-center gap-4">
            <span>Page {form.page + 1} of {form.pageCount}</span>
            {pager}
            <span className="h-10 px-4 rounded-full bg-white border border-[#eef0f6] flex items-center text-[13px] text-on-surface">
              Total catalogue value: {live.totalStockValue}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="inv-card p-6 flex items-start justify-between gap-4">
            <div>
              <p className="text-[15px] font-medium text-on-surface">Store value</p>
              <p className="font-stat-lg text-stat-lg text-on-surface tabular-nums mt-2">{live.inStoreValue}</p>
              <p className="text-[13px] text-on-surface-variant mt-1">{live.hubName}</p>
            </div>
            <span className="w-11 h-11 rounded-full bg-[rgba(226,223,255,0.6)] text-[#4f46e5] flex items-center justify-center shrink-0">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">account_balance_wallet</span>
            </span>
          </div>
          <div className="inv-card p-6 flex items-start justify-between gap-4">
            <div>
              <p className="text-[15px] font-medium text-on-surface">Low or out</p>
              <p className={`font-stat-lg text-stat-lg tabular-nums mt-2 ${live.lowStockCount ? 'text-[#d97706]' : 'text-on-surface'}`}>{live.lowStockCount}</p>
              <p className="text-[13px] text-on-surface-variant mt-1">{live.lowStockCount ? live.lowStockLabel : 'The store covers what the cars need'}</p>
            </div>
            <span className="w-11 h-11 rounded-full bg-[#fef3c7] text-[#d97706] flex items-center justify-center shrink-0">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">warning</span>
            </span>
          </div>
          <div className="inv-card p-6 flex items-start justify-between gap-4">
            <div>
              <p className="text-[15px] font-medium text-on-surface">Nightly check</p>
              <p className={`text-[17px] font-semibold mt-2 ${nightlyBad ? 'text-[#e11d48]' : 'text-on-surface'}`}>{nightly.text}</p>
              <p className={`text-[13px] font-semibold mt-2 flex items-center gap-2 ${nightlyBad ? 'text-[#e11d48]' : 'text-[#059669]'}`}>
                <span className="w-2 h-2 rounded-full bg-current" aria-hidden="true" />
                {live.chainCheckOk === false ? 'Numbers do not add up' : nightly.stale ? 'Not checked yet' : 'Balanced'}
              </p>
            </div>
            <span className="w-11 h-11 rounded-full bg-[#ecfdf5] text-[#059669] flex items-center justify-center shrink-0">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">verified</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

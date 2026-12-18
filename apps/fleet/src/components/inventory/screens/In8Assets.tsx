/** Assets = serial-numbered units (Stitch "Assets" desktop + "assets_phone_loaded"). */
import { useState } from 'react';
import { useIn8AssetsForm } from './hooks/useIn8AssetsForm';
import { useIn1OverviewForm } from './hooks/useIn1OverviewForm';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { StockViewSwitch } from '../InventoryPrimaryTabs';
import { InventoryActionSheet, InventoryDesktopHeader, InventorySheet, InventoryTabsRow } from '../InventoryHeader';
import { InventoryPhoneSectionHeader, useInventoryPhone } from '../InventoryPhoneContext';
import { useInventoryLive } from '../inventoryLive';
import { useInventoryShell } from '../InventoryShellContext';
import { GapSubmitError } from '../gap/GapLoadState';
import { PlainTableSkeletonRows, ValueSkeleton } from '../../ui/LoadingSkeletons';
import type { AssetRow } from '../inventoryTypes';

const FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'installed', label: 'Installed' },
  { id: 'in_store', label: 'In store' },
  { id: 'in_repair', label: 'In repair' },
  { id: 'faulty', label: 'Faulty' },
];

/** "2026-01-06" → "6 Jan 2026"; blank → "—". */
export function assetDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return '—';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function statusKey(status: string): string {
  return status.toLowerCase().replace(/\s+/g, '_');
}

function AssetStatusPill({ status, label }: { status: string; label: string }) {
  const st = statusKey(status);
  const tone =
    st === 'installed'
      ? 'bg-[#e0f2fe] text-[#0369a1]'
      : st === 'in_repair'
        ? 'bg-[#ffedd5] text-[#c2410c]'
        : st === 'faulty'
          ? 'bg-[#ffe4e6] text-[#e11d48]'
          : 'bg-[#eef0f6] text-on-surface-variant';
  const text = label ? label.charAt(0).toUpperCase() + label.slice(1) : '—';
  return (
    <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[13px] font-semibold whitespace-nowrap ${tone}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
      {text}
    </span>
  );
}

export function In8Assets() {
  const { isPhone } = useInventoryPhone();
  const form = useIn8AssetsForm(isPhone ? 4 : 20);
  const overviewForm = useIn1OverviewForm();
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sheetRow, setSheetRow] = useState<AssetRow | null>(null);
  /** Nothing loaded yet: rows and numbers wait as placeholders. */
  const pending = form.loadingData && shell.assets.length === 0;
  const rows = form.pagedAssetRows;
  const pageSize = isPhone ? 4 : 20;
  const start = form.filteredCount ? form.page * pageSize + 1 : 0;
  const end = Math.min(form.filteredCount, form.page * pageSize + rows.length);
  const retireName = (() => {
    if (!form.retireId) return '';
    const a = shell.assets.find((x) => form.strField(x, 'id', '') === form.retireId);
    if (!a) return 'this asset';
    const serial = form.strField(a, 'serial_number', form.strField(a, 'serial_no', ''));
    return `${form.strField(a, 'name', 'this asset')}${serial ? ` (${serial})` : ''}`;
  })();

  const search = (
    <div className="relative flex-1 min-w-0 md:w-[340px] md:flex-none">
      <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">search</span>
      <input
        aria-label="Search serial, asset or car"
        className="w-full h-12 pl-11 pr-4 rounded-[14px] text-[15px]"
        placeholder="Search serial, asset or car"
        type="search"
        value={form.searchQuery}
        onChange={(e) => {
          form.setSearchQuery(e.target.value);
          form.setPage(0);
        }}
      />
    </div>
  );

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
      Showing {start ? `${start}–${end}` : '0'} of {form.filteredCount} asset{form.filteredCount === 1 ? '' : 's'}
    </span>
  );

  const noSerial = live.assetUnitsWithoutSerial;
  const nextCheck = live.assetNextCheckDue ? assetDate(String(live.assetNextCheckDue)) !== '—' ? assetDate(String(live.assetNextCheckDue)) : String(live.assetNextCheckDue) : 'None set';
  const filtersOn = form.statusFilter !== 'all' || form.searchQuery.trim() !== '';
  const emptyText = filtersOn
    ? 'No assets match your filters.'
    : 'No serial-numbered units yet. Press Register asset to add the first one.';

  const retireConfirm = (
    <InventorySheet
      open={form.retireId != null}
      title="Retire this asset?"
      onClose={() => form.setRetireId(null)}
      footer={
        <>
          <button type="button" className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => form.setRetireId(null)}>
            Keep it
          </button>
          <button
            type="button"
            className="flex-1 h-12 rounded-[14px] !bg-[#e11d48] !text-white !border-0 text-[16px] font-semibold disabled:opacity-60"
            disabled={form.submit.saving}
            data-testid="asset-retire-yes"
            onClick={() => {
              const id = form.retireId;
              if (!id) return;
              void form.retireAsset(id).then(() => form.setRetireId(null)).catch(() => undefined);
            }}
          >
            Retire
          </button>
        </>
      }
    >
      <p className="text-[15px] text-on-surface-variant">
        {retireName.charAt(0).toUpperCase() + retireName.slice(1)} leaves your asset list for good. Its history stays in Movements.
      </p>
      <GapSubmitError message={form.submit.error} />
    </InventorySheet>
  );

  const rowActions = (row: AssetRow) =>
    form.rowMenuItems(row.id).filter((m) => m.label !== 'Open');

  if (isPhone) {
    return (
      <div className="fleet-inventory-stitch inventory-stitch-root px-4 pt-6 pb-28 flex flex-col gap-4">
        <InventoryPhoneSectionHeader title="Assets" subtitle="Each expensive unit tracked by serial number: where it is and when it is next checked." />
        <div className="flex items-center gap-3">
          {!shell.readOnly ? (
            <button type="button" onClick={() => form.registerAsset()} className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2">
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
              Register asset
            </button>
          ) : (
            <div className="flex-1" />
          )}
          <InventoryOverflowMenu
            title="More actions"
            items={[
              { label: 'Export assets', icon: 'download', onClick: () => form.exportAssets() },
              { label: 'History', icon: 'history', onClick: () => { shell.setMovementItemId(null); shell.setTab('movements'); } },
              ...overviewForm.headerMoreMenuItems,
            ]}
          />
        </div>
        <StockViewSwitch />
        <div className="flex items-center gap-3">
          {search}
          <button type="button" onClick={() => setFiltersOpen(true)} aria-label="Filters" className="relative w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">tune</span>
            {form.statusFilter !== 'all' ? <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#4f46e5]" aria-hidden="true" /> : null}
          </button>
        </div>

        {pending ? (
          <div className="inv-card p-6"><ValueSkeleton className="h-6 w-40" /></div>
        ) : rows.length === 0 ? (
          <div className="inv-card p-6 text-center text-[15px] text-on-surface-variant">{emptyText}</div>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="inv-card p-5 flex flex-col gap-3" data-testid="asset-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[17px] font-semibold text-on-surface">{row.name}</p>
                  <p className="text-[13px] text-on-surface-variant">{row.serial && row.serial !== '—' ? row.serial : 'No serial yet'}</p>
                </div>
                <AssetStatusPill status={row.status} label={row.statusLabel} />
              </div>
              <div className="text-[14px] leading-5 text-on-surface-variant">
                <p>Where: <span className="text-on-surface">{row.where || '—'}</span></p>
                <p>Installed: {assetDate(row.installedAt)} · Next check: {assetDate(row.nextCheck)}</p>
              </div>
              <div className="flex items-center gap-3">
                <button type="button" className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => form.openAsset(row.id)}>
                  Open asset
                </button>
                <button type="button" aria-label={`More for ${row.name} ${row.serial}`} onClick={() => setSheetRow(row)} className="w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
                  <span aria-hidden="true" className="material-symbols-outlined text-[22px]">more_horiz</span>
                </button>
              </div>
            </div>
          ))
        )}

        <div className="flex items-center justify-between text-[14px] text-on-surface-variant">
          {showing}
          <span>Page {form.page + 1} of {form.pageCount}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 [&>button]:w-full">{pager}</div>

        <div className="inv-card px-5 py-4 flex items-center justify-between gap-3">
          <span className="text-[15px] text-on-surface-variant">Units without a serial</span>
          <span className={`text-[16px] font-semibold ${noSerial ? 'text-[#e11d48]' : 'text-on-surface'}`}>{noSerial} of {form.statusCounts.all} units</span>
        </div>
        <div className="inv-card px-5 py-4 flex items-center justify-between gap-3">
          <span className="text-[15px] text-on-surface-variant">Next check due</span>
          <span className="text-[16px] font-semibold text-on-surface">{nextCheck}</span>
        </div>
        <div className="inv-card px-5 py-4 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[15px] text-on-surface-variant">Value of units</span>
            <span className="text-[16px] font-semibold text-on-surface tabular-nums">{live.assetValueLabel}</span>
          </div>
          <span className="text-[13px] text-on-surface-variant">Included in Stock value ({live.totalStockValue})</span>
        </div>

        <InventorySheet
          open={filtersOpen}
          title="Filters"
          onClose={() => setFiltersOpen(false)}
          footer={
            <>
              <button type="button" className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => { form.setStatusFilter('all'); form.setPage(0); }}>Reset</button>
              <button type="button" className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold" onClick={() => setFiltersOpen(false)}>Show {form.filteredCount}</button>
            </>
          }
        >
          <p className="text-[15px] font-semibold">Status</p>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={form.statusFilter === f.id}
                className={`h-11 px-4 rounded-full text-[15px] font-semibold ${form.statusFilter === f.id ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest'}`}
                onClick={() => { form.setStatusFilter(f.id); form.setPage(0); }}
              >
                {f.label} {form.statusCounts[f.id] ?? 0}
              </button>
            ))}
          </div>
        </InventorySheet>

        <InventoryActionSheet
          open={sheetRow != null}
          title={sheetRow ? sheetRow.name : ''}
          subtitle={sheetRow ? `${sheetRow.serial} · ${sheetRow.where || '—'}` : undefined}
          onClose={() => setSheetRow(null)}
          rows={sheetRow ? rowActions(sheetRow).map((m) => ({ label: m.label, icon: m.icon ?? 'chevron_right', onClick: m.onClick })) : []}
        />
        {retireConfirm}
      </div>
    );
  }

  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="max-w-[1440px] w-full mx-auto px-8 py-10 flex flex-col gap-8">
        <InventoryDesktopHeader />
        <InventoryTabsRow right={<StockViewSwitch />} />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-headline-md text-headline-md text-on-surface flex items-center gap-3 flex-wrap">
              Assets — items tracked by serial number
              <span className="h-7 px-3 rounded-full bg-[#eef0f6] text-[13px] font-medium flex items-center">{form.statusCounts.all} total</span>
            </h2>
            <p className="text-[15px] text-on-surface-variant mt-1">Where each unit is, when it was installed and when it is next checked.</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {search}
            {!shell.readOnly ? (
              <button type="button" onClick={() => form.registerAsset()} className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                Register asset
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={form.statusFilter === f.id}
              className={`h-11 px-5 rounded-full text-[15px] font-semibold flex items-center gap-2 ${form.statusFilter === f.id ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest'}`}
              onClick={() => { form.setStatusFilter(f.id); form.setPage(0); }}
            >
              {f.label}
              <span className="tabular-nums">{form.statusCounts[f.id] ?? 0}</span>
            </button>
          ))}
        </div>

        <div className="inv-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f8f9fd] text-[13px] font-semibold text-on-surface">
                  <th className="py-4 px-6">Item &amp; serial</th>
                  <th className="py-4 px-4">Status</th>
                  <th className="py-4 px-4">Where</th>
                  <th className="py-4 px-4">Installed</th>
                  <th className="py-4 px-4">Next check</th>
                  <th className="py-4 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-[15px]">
                {pending ? (
                  <PlainTableSkeletonRows rows={5} colSpan={6} />
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-6 text-center text-on-surface-variant">{emptyText}</td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const hasSerial = row.serial && row.serial !== '—';
                    return (
                      <tr key={row.id} className="border-t border-[#eef0f6] hover:bg-[#fafbfd] cursor-pointer" data-testid="asset-row" onClick={() => form.openAsset(row.id)}>
                        <td className="py-4 px-6">
                          <p className="font-semibold text-on-surface">{row.name}</p>
                          {hasSerial ? (
                            <p className="text-[13px] text-on-surface-variant">{row.serial}</p>
                          ) : (
                            <button type="button" className="mt-1 h-9 px-3 rounded-[12px] bg-surface-container-lowest text-[13px] font-semibold" onClick={(e) => { e.stopPropagation(); form.openAsset(row.id); }}>
                              Add serial
                            </button>
                          )}
                        </td>
                        <td className="py-4 px-4"><AssetStatusPill status={row.status} label={row.statusLabel} /></td>
                        <td className="py-4 px-4">
                          <span className="flex items-center gap-2 text-on-surface">
                            <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-on-surface-variant">{row.atCar ? 'directions_car' : 'warehouse'}</span>
                            {row.where || '—'}
                          </span>
                        </td>
                        <td className="py-4 px-4 tabular-nums">{assetDate(row.installedAt)}</td>
                        <td className="py-4 px-4 tabular-nums">{assetDate(row.nextCheck)}</td>
                        <td className="py-4 px-6 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex">
                            <InventoryOverflowMenu title={`More for ${row.name} ${row.serial}`} items={form.rowMenuItems(row.id)} />
                          </div>
                        </td>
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="inv-card p-6 flex flex-col gap-3">
            <span className="text-[15px] text-on-surface-variant">Units without a serial</span>
            <span className="flex items-baseline gap-2">
              <span className={`font-headline-lg text-headline-lg ${noSerial ? 'text-[#e11d48]' : 'text-on-surface'}`}>{pending ? <ValueSkeleton className="h-8 w-12" /> : noSerial}</span>
              <span className="text-[15px] text-on-surface-variant">of {form.statusCounts.all} units</span>
            </span>
          </div>
          <div className="inv-card p-6 flex flex-col gap-3">
            <span className="text-[15px] text-on-surface-variant">Next check due</span>
            <span className="font-headline-lg text-headline-lg text-on-surface">{pending ? <ValueSkeleton className="h-8 w-28" /> : nextCheck}</span>
          </div>
          <div className="inv-card p-6 flex flex-col gap-3">
            <span className="text-[15px] text-on-surface-variant">Value of units</span>
            <span className="font-headline-lg text-headline-lg text-on-surface tabular-nums">{pending ? <ValueSkeleton className="h-8 w-28" /> : live.assetValueLabel}</span>
            <span className="text-[13px] text-on-surface-variant">Included in Stock value ({live.totalStockValue})</span>
          </div>
        </div>
      </div>
      {retireConfirm}
    </div>
  );
}

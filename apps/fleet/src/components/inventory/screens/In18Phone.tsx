/** Ported from Stitch — do not simplify layout (audit §0.4). */
import { useIn18PhoneForm } from './hooks/useIn18PhoneForm';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { firstAssetSerial, strField } from '../inventoryData';
import { parentTabOf } from '../InventoryPrimaryTabs';
import { InKitAssignPanel } from './InKitAssignPanel';
import { ListSkeleton } from '../../ui/LoadingSkeletons';
export function In18Phone() {
  const form = useIn18PhoneForm();
  const { shell, live } = form;
  /** Nothing loaded yet: lists wait as placeholders instead of empty messages. */
  const stockPending = form.loadingData && form.rows.length === 0;
  const kitsPending = form.loadingData && live.kitVehicles.length === 0;
  const view = parentTabOf(shell.tab) ?? 'overview';
  const assetSerial = firstAssetSerial(live.assets);
  const sortLabel = form.sort === 'bin' ? 'Place' : form.sort === 'qty' ? 'Qty' : 'Name';
  const cycleSort = () => {
    form.setSort(form.sort === 'bin' ? 'name' : form.sort === 'name' ? 'qty' : 'bin');
  };
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="inventory-stitch-main"><div className="flex flex-col w-full px-margin space-y-space-lg">

      <div className="w-full -mx-margin px-margin overflow-x-auto no-scrollbar pt-space-xs">
      <div className="flex items-center gap-space-xs w-max pb-space-xs">
      {([
        ['overview', 'Overview'],
        ['stock', 'Stock'],
        ['vehicle-kits', 'Vehicle Kits'],
      ] as const).map(([id, label]) => {
        const active = parentTabOf(shell.tab) === id;
        return (
      <button key={id} type="button" onClick={() => shell.setTab(id)} className={`min-h-[44px] px-space-md py-1.5 rounded-full font-caption text-caption flex items-center gap-1 transition-colors ${active ? 'font-semibold text-on-primary bg-primary shadow-sm' : 'text-on-surface-variant bg-surface-container hover:bg-surface-container-high'}`}>
      <span>{label}</span>
      {id === 'overview' && live.openAlertCount > 0 ? (
      <span className="px-1.5 py-0.2 rounded-full bg-error text-on-error font-label-code text-[10px] leading-tight">{live.openAlertCount}</span>
      ) : null}
      </button>
        );
      })}
      </div>
      </div>

      {view === 'overview' ? (
      <div className="grid grid-cols-2 gap-space-sm w-full">
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col justify-between">
      <div className="flex items-center justify-between text-on-surface-variant">
      <span className="font-caption text-caption">Total Items</span>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">inventory</span>
      </div>
      <div className="mt-space-sm">
      <div className="font-label-price text-[20px] font-bold text-on-surface tracking-tight">{live.stockItemCount}</div>
      <div className="font-caption text-caption text-on-surface-variant mt-0.5">Valuation: <span className="font-label-code font-semibold text-on-surface">{live.totalStockValue}</span></div>
      </div>
      </div>
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col justify-between">
      <div className="flex items-center justify-between text-on-surface-variant">
      <span className="font-caption text-caption">Open alerts</span>
      <span aria-hidden="true" className="material-symbols-outlined text-error text-[16px]">warning</span>
      </div>
      <div className="mt-space-sm">
      <div className={`font-label-price text-[20px] font-bold ${live.openAlertCount ? 'text-error' : 'text-on-surface'}`}>{live.openAlertCount}</div>
      <div className="font-caption text-caption text-on-surface-variant mt-0.5">Missing from cars: <span className={`font-label-code font-semibold ${live.missingRequiredTotal ? 'text-error' : 'text-on-surface'}`}>{live.missingRequiredTotal}</span></div>
      </div>
      </div>
      </div>
      ) : null}

      {view === 'stock' ? (
      <>
      <div className="bg-surface-container-lowest p-space-xs rounded-xl shadow-sm flex items-center gap-space-sm">
      <div className="flex items-center gap-space-xs flex-1 pl-space-sm">
      <span aria-hidden="true" className="material-symbols-outlined text-on-surface-variant text-[20px]">search</span>
      <input className="w-full bg-transparent text-on-surface placeholder:text-on-surface-variant text-body-sm font-body-sm outline-none" placeholder="Scan or search SKU or serial..." type="text" value={form.manualCode} onChange={(e) => form.setManualCode(e.target.value)}/>
      </div>
      <button type="button" className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"  onClick={() => form.scanBarcode()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">qr_code_scanner</span>
      </button>
      </div>

      <div className="flex flex-col space-y-space-sm">
      <div className="flex items-center justify-between">
      <div className="flex items-center gap-space-xs">
      <span className="font-headline-sm text-headline-sm text-on-surface">Stock Registry</span>
      <span className="px-space-xs py-0.5 rounded bg-surface-container-high font-label-code text-caption text-on-surface-variant font-medium" hidden={stockPending}>{form.phoneRows.length} of {form.rows.length}</span>
      </div>
      <button type="button" className="font-caption text-caption font-semibold text-on-surface-variant hover:text-on-surface flex items-center gap-0.5" onClick={cycleSort}>
      <span>Sort by {sortLabel}</span>
      <span aria-hidden="true" className="material-symbols-outlined text-[14px]">expand_more</span>
      </button>
      </div>

      {stockPending ? (
      <ListSkeleton rows={4} itemClassName="h-16 rounded-xl" />
      ) : form.phoneRows.length === 0 ? (
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm text-center text-on-surface-variant font-body-sm">
      No stock rows loaded for this depot.
      </div>
      ) : (
      form.phoneRows.map((row, index) => {
        const raw = form.rows[index];
        const itemId = strField(raw ?? {}, 'item_id', row.id);
        return (
      <div key={`${row.id}:${strField(raw ?? {}, 'location_id', String(index))}`} className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col space-y-space-sm relative overflow-hidden group">
      <div className="flex items-start justify-between">
      <div className="flex items-start gap-space-sm min-w-0">
      <div className="w-12 h-12 rounded-lg bg-surface-container flex items-center justify-center shrink-0 text-on-surface-variant">
      <span aria-hidden="true" className="material-symbols-outlined text-[24px]">inventory_2</span>
      </div>
      <div className="min-w-0 flex flex-col">
      <span className="font-headline-sm text-body-md font-semibold text-on-surface truncate">{row.label}</span>
      <div className="flex items-center gap-space-xs font-label-code text-caption text-on-surface-variant mt-0.5">
      <span>{row.sku}</span>
      <span>•</span>
      <span className="truncate">{row.detail || row.statusLabel}</span>
      </div>
      </div>
      </div>
      <InventoryOverflowMenu icon="more_vert" items={form.rowOverflowItems(itemId)} className="shrink-0" />
      </div>
      <div className="flex items-center justify-between pt-space-xs">
      <div className="flex items-baseline gap-space-xs">
      <span className="font-caption text-caption text-on-surface-variant uppercase tracking-wider font-semibold">Available</span>
      <span className="font-label-price text-[18px] font-bold text-on-surface">{row.statusLabel}</span>
      </div>
      </div>
      </div>
        );
      })
      )}
      </div>
      </>
      ) : null}

      {view === 'vehicle-kits' ? <InKitAssignPanel /> : null}

      {view !== 'stock' ? (
      <div className="flex flex-col space-y-space-sm pt-space-xs">
      <div className="flex items-center justify-between">
      <div className="flex items-center gap-space-xs">
      <span className="font-headline-sm text-headline-sm text-on-surface">Vehicle Kits</span>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-on-surface-variant">directions_car</span>
      </div>
      <span className="font-caption text-caption text-on-surface-variant font-semibold" hidden={kitsPending}>{live.kitFullCount} of {live.kitVehicleCount} full</span>
      </div>

      {kitsPending ? (
      <ListSkeleton rows={3} itemClassName="h-16 rounded-xl" />
      ) : live.kitVehicles.length === 0 ? (
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm text-center text-on-surface-variant font-body-sm">
      No cars are on a kit yet.
      </div>
      ) : (
      live.kitVehicles.map((v) => {
        const missing = v.missingLines + v.shortLines;
        return (
      <div key={v.vehicleId} className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col space-y-space-sm">
      <div className="flex items-center justify-between">
      <span className="font-label-plate text-label-plate font-semibold text-on-surface">{v.plate}</span>
      <span className={`font-label-code text-caption font-bold ${v.pct >= 100 ? 'text-on-surface' : 'text-error'}`}>{v.pct}%</span>
      </div>
      <div className="w-full bg-surface-container rounded-full h-2 overflow-hidden">
      <div className={`h-full rounded-full ${v.pct >= 100 ? 'bg-primary' : 'bg-error'}`} style={{ width: `${v.pct}%` }}></div>
      </div>
      <div className="flex items-center justify-between gap-space-sm">
      <span className={`font-caption text-caption font-medium ${missing ? 'text-error' : 'text-on-surface-variant'}`}>
                {missing ? `${missing} item${missing === 1 ? '' : 's'} missing` : 'Full kit'}
              </span>
      {missing && !shell.readOnly ? (
      <button type="button" className="min-h-[44px] px-space-md rounded-lg bg-primary text-on-primary hover:opacity-90 font-caption text-caption font-semibold shadow-sm" onClick={() => shell.openIssue({ vehicleId: v.vehicleId })}>
                Issue kit
              </button>
      ) : null}
      </div>
      </div>
        );
      })
      )}
      </div>
      ) : null}

      <div className="h-20 w-full shrink-0"></div>

      <div className="fixed bottom-16 inset-x-0 z-40 px-margin pointer-events-none pb-2">
      <div className="max-w-[390px] mx-auto w-full bg-primary-container/95 backdrop-blur-md rounded-2xl p-1.5 shadow-xl flex items-center justify-between gap-1 pointer-events-auto">
      <button type="button" className="flex-1 py-2 rounded-xl text-on-primary hover:bg-surface-container-lowest/10 transition-colors flex items-center justify-center gap-1.5" onClick={() => form.receive()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">move_to_inbox</span>
      <span className="font-caption text-body-sm font-semibold">Receive</span>
      </button>
      <button type="button" className="flex-1 py-2 rounded-xl text-on-primary hover:bg-surface-container-lowest/10 transition-colors flex items-center justify-center gap-1.5" onClick={() => form.issueToCar()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">outbox</span>
      <span className="font-caption text-body-sm font-semibold">Issue</span>
      </button>
      <button type="button" className="flex-[1.2] py-2 rounded-xl bg-surface-container-lowest text-primary hover:bg-surface-container transition-all flex items-center justify-center gap-1.5 shadow-md"  onClick={() => form.scanBarcode()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]" style={{ fontVariationSettings: "'FILL' 1" }}>qr_code_scanner</span>
      <span className="font-caption text-body-sm font-bold">Scan Barcode</span>
      </button>
      </div>
      </div>

      <div className={`${form.view === 'scanner' ? 'flex' : 'hidden'} fixed inset-0 z-50 flex-col bg-primary text-on-primary`} data-stitch-data-stitch-id="scannerDrawer">

      <div className="h-14 px-margin flex items-center justify-between shrink-0 bg-primary-container">
      <button type="button" className="flex items-center gap-1 text-on-primary hover:opacity-80 transition-opacity font-caption text-body-sm font-medium"  onClick={() => form.backToStock()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
      <span>Back to Stock</span>
      </button>
      <div className="flex items-center gap-space-sm">
      <button type="button" className="w-9 h-9 rounded-full bg-surface-container-highest/20 flex items-center justify-center text-on-primary" data-stitch-data-stitch-id="torchToggle"  onClick={() => form.toggleTorch()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{form.torchOn ? 'flash_off' : 'flash_on'}</span>
      </button>
      <button type="button" className="w-9 h-9 rounded-full bg-surface-container-highest/20 flex items-center justify-center text-on-primary" onClick={cycleSort}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">tune</span>
      </button>
      </div>
      </div>

      <div className="flex-1 relative flex flex-col items-center justify-center px-margin bg-primary/95 overflow-hidden">

      <div className="relative w-64 h-64 rounded-2xl flex items-center justify-center">

      <div className="absolute top-0 left-0 w-8 h-8 rounded-tl-xl border-t-4 border-l-4 border-surface-container-lowest"></div>
      <div className="absolute top-0 right-0 w-8 h-8 rounded-tr-xl border-t-4 border-r-4 border-surface-container-lowest"></div>
      <div className="absolute bottom-0 left-0 w-8 h-8 rounded-bl-xl border-b-4 border-l-4 border-surface-container-lowest"></div>
      <div className="absolute bottom-0 right-0 w-8 h-8 rounded-br-xl border-b-4 border-r-4 border-surface-container-lowest"></div>

      <div className="w-56 h-0.5 bg-error shadow-[0_0_8px_#ba1a1a] animate-pulse"></div>

      <div className="absolute inset-0 bg-surface-container-highest/5 rounded-2xl pointer-events-none"></div>
      </div>
      <p className="mt-space-lg text-center font-caption text-caption text-surface-container-high max-w-[240px]">
              Point at a QR label on an item, a device or a shelf
            </p>
      <button type="button" className="mt-space-md px-space-md py-1.5 rounded-full bg-surface-container-highest/30 text-on-primary font-caption text-caption font-semibold flex items-center gap-1.5 hover:bg-surface-container-highest/50 transition-colors" onClick={() => form.enterCode()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">keyboard</span>
              Enter Code Manually
            </button>
      </div>

      <div className="w-full bg-surface-container-lowest text-on-surface rounded-t-2xl p-margin shadow-2xl flex flex-col space-y-space-md animate-in slide-in-from-bottom duration-300">
      <div className="w-12 h-1 bg-surface-container-high rounded-full mx-auto -mt-2 mb-1"></div>
      <div className="flex items-start justify-between">
      <div className="flex items-start gap-space-sm min-w-0">
      <div className="w-12 h-12 rounded-xl bg-secondary-container flex items-center justify-center shrink-0 text-on-secondary-container">
      <span aria-hidden="true" className="material-symbols-outlined text-[24px]">videocam</span>
      </div>
      <div className="min-w-0">
      <span className="px-space-xs py-0.5 rounded bg-surface-container text-on-surface font-label-code text-caption font-bold">MATCH FOUND</span>
      <h4 className="font-headline-sm text-body-md font-bold text-on-surface truncate mt-1">{form.scanMatchTitle}</h4>
      <p className="font-label-code text-caption text-on-surface-variant truncate">Serial: {assetSerial}</p>
      </div>
      </div>
      </div>

      <div className="grid grid-cols-3 gap-space-xs pt-space-xs">
      <button type="button" className="p-space-sm rounded-xl bg-primary text-on-primary font-caption text-caption font-semibold flex flex-col items-center justify-center gap-1 hover:opacity-90 transition-opacity"  onClick={() => form.issueToCar()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">directions_car</span>
      <span className="text-center leading-tight">Issue to car</span>
      </button>
      <button type="button" className="p-space-sm rounded-xl bg-surface-container text-on-surface hover:bg-surface-container-high font-caption text-caption font-semibold flex flex-col items-center justify-center gap-1 transition-colors"  onClick={() => form.moveStock()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">swap_horiz</span>
      <span className="text-center leading-tight">Move stock</span>
      </button>
      <button type="button" className="p-space-sm rounded-xl bg-surface-container text-on-surface hover:bg-surface-container-high font-caption text-caption font-semibold flex flex-col items-center justify-center gap-1 transition-colors"  onClick={() => form.openLifecycle()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">history</span>
      <span className="text-center leading-tight">Lifecycle</span>
      </button>
      </div>
      </div>
      </div>
      </div></div>
    </div>
  );
}

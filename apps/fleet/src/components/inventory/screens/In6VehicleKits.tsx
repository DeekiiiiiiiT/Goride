/** Vehicle kits (Stitch desktop matrix/cards + phone Cars/Kits/Assign). Grid is built from v_inv_kit_compliance (IV-08). */
import { useIn6VehicleKitsForm } from './hooks/useIn6VehicleKitsForm';
import { useState } from 'react';
import { InventoryActionSheet, InventoryDesktopHeader, InventoryTabsRow } from '../InventoryHeader';
import { InventoryPhoneBar, InventoryPhoneMainButton, InventoryPhoneSectionHeader, useInventoryPhone } from '../InventoryPhoneContext';
import { InKitAssignPanel } from './InKitAssignPanel';
import { InKitListPanel } from './InKitListPanel';
import { ListSkeleton, PlainTableSkeletonRows, ValueSkeleton } from '../../ui/LoadingSkeletons';
import type { KitCell, KitColumn } from '../inventoryData';
import { PhoneFixed } from '../../phone/PhoneFrame';
import { PhoneMore } from '../../phone/PhoneMore';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneRow } from '../../settings/PhoneRow';

/** Icon for a kit column, picked from its name (look only). */
function columnIcon(col: KitColumn): string {
  if (col.lineType === 'linked_toll_tag') return 'contactless';
  if (col.lineType === 'linked_fuel_card') return 'credit_card';
  const n = col.label.toLowerCase();
  if (n.includes('tire') || n.includes('tyre')) return n.includes('pump') ? 'mode_fan' : 'tire_repair';
  if (n.includes('jack')) return 'hardware';
  if (n.includes('lug') || n.includes('wrench')) return 'build';
  if (n.includes('phone')) return 'stay_current_portrait';
  if (n.includes('aid')) return 'medical_services';
  if (n.includes('triangle')) return 'warning';
  if (n.includes('cam')) return 'videocam';
  if (n.includes('extinguisher')) return 'fire_extinguisher';
  return 'inventory_2';
}

const CHIP = 'inline-flex items-center justify-center gap-1 h-8 px-3 rounded-full text-[13px] font-semibold whitespace-nowrap';

function Cell({ cell, readOnly, onOpen }: { cell: KitCell | undefined; readOnly: boolean; onOpen: (c: KitCell) => void }) {
  if (!cell) {
    return <span className="text-[15px] text-on-surface-variant">—</span>;
  }
  if (cell.status === 'ok') {
    return (
      <span className={`${CHIP} bg-[#ecfdf5] text-[#047857]`} data-testid="kit-cell" data-status="ok">
        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">check</span>
        OK
      </span>
    );
  }
  if (!cell.required) {
    return (
      <span className={`${CHIP} bg-[#eef0f6] text-on-surface-variant font-medium`} data-testid="kit-cell" data-status="optional">
        Optional — not fitted
      </span>
    );
  }
  const word = cell.status === 'short' ? 'Short' : 'Missing';
  if (readOnly) {
    return (
      <span className={`${CHIP} bg-[#ffe4e6] text-[#e11d48]`} data-testid="kit-cell" data-status={cell.status}>
        {word}
      </span>
    );
  }
  const action = cell.itemId ? 'Issue →' : 'Open →';
  return (
    <button
      type="button"
      className={`group ${CHIP} !min-h-0 !h-11 !rounded-full !border-0 !bg-[#ffe4e6] !text-[#e11d48] hover:!bg-[#e11d48] hover:!text-white transition-colors min-w-[84px]`}
      onClick={() => onOpen(cell)}
      data-testid="kit-cell"
      data-status={cell.status}
      aria-label={`${word}: ${cell.label} on ${cell.plate}`}
    >
      <span className="group-hover:hidden">{word}</span>
      <span className="hidden group-hover:inline">{action}</span>
    </button>
  );
}

type KitVehicle = ReturnType<typeof useIn6VehicleKitsForm>['live']['kitVehicles'][number];

function pctPill(pct: number) {
  const tone = pct >= 100 ? 'bg-[#ecfdf5] text-[#047857]' : pct >= 70 ? 'bg-[#e0f2fe] text-[#0369a1]' : 'bg-[#ffe4e6] text-[#e11d48]';
  return tone;
}

export function In6VehicleKits() {
  const form = useIn6VehicleKitsForm();
  const { shell, live, columns } = form;
  const readOnly = shell.readOnly;
  const { isPhone } = useInventoryPhone();
  const [phoneView, setPhoneView] = useState<'cars' | 'kits' | 'assign'>('cars');
  const [menuFor, setMenuFor] = useState<KitVehicle | null>(null);
  const loadingFirst = form.loadingData && live.kitVehicles.length === 0;

  const stats = (
    <>
      <div className="inv-card px-5 py-4 min-w-[150px]">
        <p className="text-[13px] font-medium text-on-surface">Missing items</p>
        <p className="font-stat-lg text-[28px] leading-9 tabular-nums" data-testid="kits-missing-total">
          {loadingFirst ? <ValueSkeleton className="h-7 w-10" /> : live.missingRequiredTotal}
        </p>
      </div>
      <div className="inv-card px-5 py-4 min-w-[150px]">
        <p className="text-[13px] font-medium text-on-surface">Cars with a full kit</p>
        <p className="font-stat-lg text-[28px] leading-9 tabular-nums">
          {loadingFirst ? <ValueSkeleton className="h-7 w-16" /> : <>{live.kitFullCount} of {live.kitVehicles.length}</>}
        </p>
      </div>
    </>
  );

  const carCard = (vehicle: KitVehicle) => {
    /** Report fills the row when there is no Issue button beside it. */
    const reportGrows = readOnly || vehicle.missingLabels.length === 0;
    return (
    <div key={vehicle.vehicleId} className="inv-card p-5 flex flex-col gap-4" data-testid="kit-car-card" data-plate={vehicle.plate}>
      <div className="flex items-center justify-between gap-3">
        <span className="inv-plate">{vehicle.plate}</span>
        <span className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[13px] font-semibold ${pctPill(vehicle.pct)}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
          {vehicle.pct}% complete
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <div className={`inv-bar ${vehicle.pct <= 0 ? 'is-empty' : ''}`}><span style={{ width: `${Math.max(vehicle.pct, 3)}%` }} /></div>
        <p className="text-[14px] text-on-surface">Kit items in the car <span className="font-semibold tabular-nums">{vehicle.okLines} / {vehicle.requiredLines} items</span></p>
      </div>
      {vehicle.missingLabels.length > 0 ? (
        <div className="rounded-[16px] bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#9f1239]">
          <strong className="font-semibold">Missing items required:</strong> {vehicle.missingLabels.join(', ')}
        </div>
      ) : (
        <div className="rounded-[16px] bg-[#ecfdf5] px-4 py-3 text-[14px] text-[#047857]">
          <strong className="font-semibold">Kit complete.</strong> Every required item is in {vehicle.plate}.
        </div>
      )}
      <div className="flex items-center gap-3">
        {!readOnly && vehicle.missingLabels.length > 0 ? (
          <button type="button" onClick={() => form.issueMissingForCar(vehicle.vehicleId)} className="flex-1 h-12 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold">
            Issue missing
          </button>
        ) : null}
        <button type="button" onClick={() => form.openKitCard(vehicle.vehicleId)} className={`h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold ${reportGrows ? 'flex-1' : ''}`}>
          Report
        </button>
      </div>
    </div>
    );
  };

  if (isPhone) {
    return (
      <div className="fleet-inventory-stitch inventory-stitch-root flex flex-col gap-2.5">
        <InventoryPhoneSectionHeader title="Vehicle kits" />
        <InventoryPhoneBar
          menu={[
            { label: 'Export matrix', icon: 'download', onClick: () => void form.exportMatrix().catch(() => undefined) },
            { label: 'Open Stock', icon: 'inventory_2', onClick: () => form.openCentralStore() },
          ]}
        />
        {!readOnly && phoneView === 'cars' ? <InventoryPhoneMainButton icon="inventory" label="Issue missing" onClick={() => form.issueAllMissing()} /> : null}
        <PhoneFixed className="fleet-inventory-stitch">
        <div className="inv-tabs !grid !w-full grid-cols-3" role="tablist" aria-label="Vehicle kits view">
          {(['cars', 'kits', 'assign'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={phoneView === v} className="justify-center" onClick={() => setPhoneView(v)}>
              {v === 'cars' ? 'Cars' : v === 'kits' ? 'Kits' : 'Assign'}
            </button>
          ))}
        </div>
        </PhoneFixed>
        {phoneView === 'kits' ? <InKitListPanel /> : null}
        {phoneView === 'assign' ? <InKitAssignPanel /> : null}
        {phoneView === 'cars' ? (
          <>
            <PhoneStats
              items={[
                { label: 'Missing items', value: loadingFirst ? '…' : live.missingRequiredTotal, tone: live.missingRequiredTotal ? 'bad' : undefined, testId: 'kits-missing-total' },
                { label: 'Cars with a full kit', value: loadingFirst ? '…' : `${live.kitFullCount} of ${live.kitVehicles.length}` },
              ]}
            />
            {loadingFirst ? (
              <ListSkeleton rows={4} itemClassName="h-[84px] rounded-[20px]" />
            ) : live.kitVehicles.length === 0 ? (
              <div className="inv-card p-6 text-center text-[15px] text-on-surface-variant">No cars are on a kit yet. Open Assign to pick a kit for each car.</div>
            ) : (
              <PhoneMore rows={live.kitVehicles} step={12}>
                {(some) => some.map((v) => (
                  <PhoneRow
                    key={v.vehicleId}
                    testId="kit-car-card"
                    title={v.plate}
                    value={`${v.okLines} of ${v.requiredLines}`}
                    note="in the car"
                    sub={
                      <>
                        <span className={`inv-bar mb-1 mt-1 !block ${v.pct <= 0 ? 'is-empty' : ''}`}><span className="block" style={{ width: `${Math.max(v.pct, 3)}%` }} /></span>
                        {v.missingLabels.length ? <span className="line-clamp-2">Missing {v.missingLabels.join(', ')}</span> : 'Kit complete'}
                      </>
                    }
                    label={`Kit report for ${v.plate}`}
                    onClick={() => form.openKitCard(v.vehicleId)}
                    onMore={!readOnly && v.missingLabels.length ? () => setMenuFor(v) : undefined}
                    moreLabel={`More for ${v.plate}`}
                  />
                ))}
              </PhoneMore>
            )}
            <InventoryActionSheet
              open={menuFor != null}
              title={menuFor?.plate ?? ''}
              onClose={() => setMenuFor(null)}
              rows={menuFor ? [
                { label: 'Issue missing', icon: 'inventory', onClick: () => form.issueMissingForCar(menuFor.vehicleId) },
                { label: 'Report', icon: 'description', onClick: () => form.openKitCard(menuFor.vehicleId) },
              ] : []}
            />
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="max-w-[1440px] w-full mx-auto px-8 py-10 flex flex-col gap-8">
        <InventoryDesktopHeader actions={stats} />
        <InventoryTabsRow />

        <InKitListPanel />
        <InKitAssignPanel />

        {live.kitVehicles.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="font-headline-md text-headline-md text-on-surface">Vehicle kits</h2>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inv-tabs" role="tablist" aria-label="Kit view">
                  <button type="button" role="tab" aria-selected={form.view === 'matrix'} data-stitch-data-stitch-id="view-mode-matrix" onClick={() => form.setView('matrix')}>
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">grid_view</span>
                    Matrix
                  </button>
                  <button type="button" role="tab" aria-selected={form.view === 'cards'} data-stitch-data-stitch-id="view-mode-cards" onClick={() => form.setView('cards')}>
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">view_agenda</span>
                    Cards
                  </button>
                </div>
                <button type="button" className="h-12 px-4 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" onClick={() => void form.exportMatrix().catch(() => undefined)}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">download</span>
                  Export matrix
                </button>
                {!readOnly ? (
                  <button type="button" className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2" onClick={() => form.issueAllMissing()}>
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">inventory</span>
                    Issue missing
                  </button>
                ) : null}
              </div>
            </div>

            {!readOnly ? (
              <p className="rounded-[16px] border border-[#e2e0ff] bg-[rgba(226,223,255,0.3)] px-4 py-3 text-[14px] text-on-surface flex items-center gap-3">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#4f46e5]">info</span>
                Tap any Missing or Short cell to issue that item for that car. Fuel card and toll tag cells open their own page.
              </p>
            ) : null}

            {form.view === 'matrix' ? (
              <div className="inv-card overflow-hidden" data-stitch-data-stitch-id="matrix-container">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left" data-testid="kit-matrix">
                    <thead>
                      <tr className="bg-[#f2f3f7]">
                        <th className="py-4 pl-6 pr-3 min-w-[240px] sticky left-0 z-20 bg-[#f2f3f7] text-[13px] font-semibold">Vehicle &amp; kit</th>
                        {columns.map((col) => (
                          <th key={col.kitLineId} className="py-3 px-2 text-center min-w-[96px]" data-testid="kit-column">
                            <div className="flex flex-col items-center gap-1">
                              <span className={`w-8 h-8 rounded-full flex items-center justify-center ${col.required ? 'bg-[rgba(226,223,255,0.6)] text-[#4f46e5]' : 'bg-[#eef0f6] text-on-surface-variant'}`}>
                                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">{columnIcon(col)}</span>
                              </span>
                              <span className="text-[13px] font-semibold text-on-surface leading-4">{col.label}</span>
                              {!col.required ? <span className="text-[11px] text-on-surface-variant">Optional</span> : null}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef0f6]">
                      {loadingFirst ? (
                        <PlainTableSkeletonRows rows={4} colSpan={columns.length + 1} />
                      ) : (
                        live.kitVehicles.map((vehicle) => {
                          const also = form.alsoOnCar(vehicle.vehicleId);
                          const byLine = new Map(vehicle.cells.map((c) => [c.kitLineId, c]));
                          return (
                            <tr key={vehicle.vehicleId} className="hover:bg-[#fafbfd]" data-testid="kit-row" data-plate={vehicle.plate}>
                              <td className="py-4 pl-6 pr-3 sticky left-0 z-10 bg-white">
                                <div className="flex items-center gap-3">
                                  <span className="text-[15px] font-semibold">{vehicle.plate}</span>
                                  <span className={`inline-flex items-center h-7 px-3 rounded-full text-[12px] font-semibold whitespace-nowrap ${pctPill(vehicle.pct)}`}>
                                    {vehicle.pct}% · {vehicle.okLines} of {vehicle.requiredLines} complete
                                  </span>
                                </div>
                                <p className="text-[13px] text-on-surface-variant mt-1">Also on this car: {also.length ? also.join(', ') : 'None'}</p>
                              </td>
                              {columns.map((col) => (
                                <td key={col.kitLineId} className="py-4 px-2 text-center">
                                  <Cell cell={byLine.get(col.kitLineId)} readOnly={readOnly} onOpen={form.openCell} />
                                </td>
                              ))}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="px-6 py-4 border-t border-[#eef0f6] flex flex-wrap items-center justify-between gap-3 text-[13px] text-on-surface-variant">
                  <div className="flex flex-wrap items-center gap-5">
                    <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#059669]" />OK: in the car</span>
                    <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#e11d48]" />Missing / Short: required item not in the car</span>
                    <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#c4c7d4]" />Optional — not fitted</span>
                  </div>
                  <span>Showing {live.kitVehicles.length} cars · {columns.length} kit lines</span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6" data-stitch-data-stitch-id="cards-container">
                {loadingFirst ? <ListSkeleton rows={2} itemClassName="h-48 rounded-[24px]" className="md:col-span-2" /> : live.kitVehicles.map(carCard)}
              </div>
            )}
          </>
        ) : null}

        <div className="inv-card p-6 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-headline-md text-headline-md text-on-surface">Kit items in the store</h3>
              <p className="text-[14px] text-on-surface-variant mt-1">{live.hubName}</p>
            </div>
            <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.openCentralStore()}>
              Open Stock
            </button>
          </div>
          {form.loadingData && live.storeNeeds.length === 0 ? (
            <ListSkeleton rows={2} itemClassName="h-12" />
          ) : live.storeNeeds.length === 0 ? (
            <p className="text-[15px] text-on-surface-variant">No kit items yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-9 gap-3">
              {live.storeNeeds.map((n) => (
                <div key={n.itemId} className="rounded-[16px] border border-[#eef0f6] bg-[#fafbfd] p-4 flex flex-col justify-between gap-3 min-h-[96px]">
                  <span className="text-[13px] text-on-surface-variant leading-4" title={n.name}>{n.name}</span>
                  <span className={`font-stat-lg text-[22px] tabular-nums ${n.status === 'out' ? 'text-[#e11d48]' : n.status === 'low' ? 'text-[#d97706]' : 'text-on-surface'}`}>{n.storeOnHand}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

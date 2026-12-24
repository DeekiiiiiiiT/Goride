/** Locations (store + cars). Bins were removed in the 5 Nov cut-down (IV-13, IV-14, IV-16). */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../../ui/use-mobile';
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapModalShell } from './GapModalShell';
import { useGapLocationsBinsForm } from './useGapLocationsBinsForm';
import { formatJmd } from '../inventoryFormat';
import { useInventoryShell } from '../InventoryShellContext';
import { numField, strField } from '../inventoryData';

export function GapLocationsBins(p: { onClose?: () => void }) {
  const shell = useInventoryShell();
  const form = useGapLocationsBinsForm(p.onClose);
  const [showNewLocation, setShowNewLocation] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [phoneDetail, setPhoneDetail] = useState(false);
  const isPhone = useIsMobile() === true;
  const readOnly = shell.readOnly;
  const selected = form.selectedLocation;
  /** Real item count + value at a location, from the stock rows. */
  const held = (locId: string) => {
    const rows = shell.stockRows.filter((r) => strField(r, 'location_id', '') === locId && numField(r, 'on_hand', 0) > 0);
    return {
      items: rows.length,
      units: rows.reduce((s, r) => s + numField(r, 'on_hand', 0), 0),
      value: rows.reduce((s, r) => s + numField(r, 'stock_value', 0), 0),
    };
  };
  const q = form.searchQuery.trim().toLowerCase();
  const match = (l: Record<string, unknown>) =>
    !q || `${strField(l, 'code', '')} ${strField(l, 'name', '')}`.toLowerCase().includes(q);
  const selHeld = selected ? held(String(selected.id)) : { items: 0, units: 0, value: 0 };
  const isCar = (l: Record<string, unknown>) => strField(l, 'kind', '') === 'vehicle';
  /** Cars show their plate, not "Vehicle — 4101TC". */
  const carPlate = (l: Record<string, unknown>) => strField(l, 'name', '—').replace(/^Vehicle\s*[—-]\s*/i, '');
  const money = (v: number) => formatJmd(v || 0);
  const card = (loc: Record<string, unknown>) => {
    const id = String(loc.id);
    const active = !isPhone && id === form.selectedLocationId;
    const h = held(id);
    const car = isCar(loc);
    return (
      <button
        key={id}
        type="button"
        onClick={() => {
          form.setSelectedLocationId(id);
          if (isPhone) setPhoneDetail(true);
        }}
        className={`w-full text-left rounded-[20px] border p-4 max-md:py-2.5 flex items-center gap-4 max-md:gap-3 min-h-[72px] max-md:min-h-[64px] transition-colors ${active ? 'border-[#4f46e5] ring-1 ring-[#4f46e5] bg-[rgba(226,223,255,0.25)]' : 'border-[#e6e8f0] bg-white hover:bg-[#f8f9fc]'}`}
      >
        <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${car ? 'bg-[#f2f3f7] text-on-surface' : 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]'}`}>
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{car ? 'directions_car' : 'warehouse'}</span>
        </span>
        <span className="flex-1 min-w-0 flex flex-col gap-1">
          <span className="flex items-center gap-2 flex-wrap">
            {car ? (
              <span className="inv-plate">{carPlate(loc)}</span>
            ) : (
              <>
                <span className="h-7 px-2.5 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] text-[13px] font-semibold inline-flex items-center">{strField(loc, 'code', '—')}</span>
                <span className="text-[16px] font-semibold text-on-surface">{strField(loc, 'name', '—')}</span>
                {loc.is_default ? <span className="h-7 px-2.5 rounded-full bg-[#e0f2fe] text-[#0284c7] text-[13px] font-semibold inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />Default</span> : null}
              </>
            )}
            {car ? <span className="text-[14px] text-on-surface-variant">{h.items} item{h.items === 1 ? '' : 's'} · {money(h.value)}</span> : null}
          </span>
          {!car ? <span className="text-[14px] text-on-surface-variant">{h.items} item{h.items === 1 ? '' : 's'} · {money(h.value)}</span> : null}
        </span>
        {isPhone ? <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-on-surface-variant">chevron_right</span> : null}
      </button>
    );
  };
  const field = (id: string, label: string, value: string, set: (v: string) => void, placeholder = '') => (
    <div className="flex flex-col gap-2">
      <label className="text-[15px] font-semibold text-on-surface" htmlFor={id}>{label}</label>
      <input id={id} className="w-full h-12 px-4 rounded-[14px] text-[15px]" type="text" placeholder={placeholder} value={value} onChange={(e) => set(e.target.value)} />
    </div>
  );
  const stat = (label: string, value: string, sub?: string) => (
    <div className="rounded-[16px] bg-[#f6f7fb] p-4 flex flex-col gap-1 min-w-0">
      <span className="text-[14px] text-on-surface">{label}</span>
      <span className="text-[18px] font-semibold text-on-surface truncate">{value}</span>
      {sub ? <span className="text-[13px] text-on-surface-variant">{sub}</span> : null}
    </div>
  );
  const openNew = () => {
    form.setLocationName('');
    form.setLocationCode('');
    form.setLocationAddress('');
    form.setLocationKind('warehouse');
    setShowNewLocation(true);
  };
  /** Cancel puts the picked place's own details back in the fields. */
  const closeNew = () => {
    setShowNewLocation(false);
    if (!selected) return;
    form.setLocationName(strField(selected, 'name', ''));
    form.setLocationCode(strField(selected, 'code', ''));
    form.setLocationAddress(strField(selected, 'address', ''));
    form.setLocationKind(strField(selected, 'kind', 'warehouse'));
  };
  const visibleStores = form.warehouses.filter(match);
  const visibleCars = form.vehicles.filter(match);

  const detail = selected ? (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <span className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 ${isCar(selected) ? 'bg-[#f2f3f7] text-on-surface' : 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]'}`}>
          <span aria-hidden="true" className="material-symbols-outlined text-[24px]">{isCar(selected) ? 'directions_car' : 'warehouse'}</span>
        </span>
        <div className="min-w-0">
          <h2 className="font-headline-md text-headline-md text-on-surface truncate">{isCar(selected) ? carPlate(selected) : strField(selected, 'name', '—')}</h2>
          <span className="text-[14px] text-on-surface-variant">{isCar(selected) ? 'Car' : 'Store'}</span>
        </div>
      </div>
      <div className="border-t border-[#eef0f6]" />
      <div className={`grid gap-3 ${isCar(selected) ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3'}`}>
        {stat('Stock value', money(selHeld.value))}
        {stat('Items held', String(selHeld.items), `${selHeld.units} unit${selHeld.units === 1 ? '' : 's'}`)}
        {!isCar(selected) ? stat('Default', selected.is_default ? 'Yes' : 'No') : null}
      </div>
      {isCar(selected) ? (
        <p className="text-[14px] text-on-surface-variant">Each car gets its own place automatically. Its name follows the car&apos;s plate.</p>
      ) : !readOnly ? (
        <>
          {field('loc-code', 'Code', form.locationCode, form.setLocationCode)}
          {field('loc-name', 'Name', form.locationName, form.setLocationName)}
          {field('loc-address', 'Address', form.locationAddress, form.setLocationAddress, 'Street, town')}
          <div className="border-t border-[#eef0f6] pt-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <button type="button" disabled={!form.canPatchLocation || form.submit.saving} onClick={() => void form.patchLocation().catch(() => undefined)} className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">save</span>
              Save details
            </button>
            {selHeld.items > 0 ? (
              <span className="text-[14px] text-on-surface-variant">Can&apos;t archive while stock is inside. Move the {selHeld.items} item{selHeld.items === 1 ? '' : 's'} out first.</span>
            ) : selected.is_default ? (
              <span className="text-[14px] text-on-surface-variant">This is your main store, so it can&apos;t be archived.</span>
            ) : (
              <button type="button" disabled={form.submit.saving} onClick={() => setConfirmArchive(true)} className="h-12 px-5 rounded-[14px] border border-[#fecdd3] bg-white text-[#e11d48] text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">archive</span>
                Archive location
              </button>
            )}
          </div>
        </>
      ) : null}
    </div>
  ) : (
    <p className="text-[15px] text-on-surface-variant">Pick a place to see what is in it.</p>
  );

  return (
    <GapModalShell onClose={p.onClose} ariaLabel="Locations">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
        <div className="fleet-inventory-stitch inventory-stitch-root">
          {isPhone && phoneDetail && selected ? (
            <div className="w-full px-1 py-2 flex flex-col gap-5">
              <button type="button" onClick={() => setPhoneDetail(false)} className="self-start h-12 px-4 inline-flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
                All locations
              </button>
              {detail}
            </div>
          ) : (
          <div className="w-full px-1 md:px-2 py-2 max-md:pt-0 flex flex-col gap-6 max-md:gap-4">
            <div className="flex flex-col md:flex-row md:items-start gap-4 md:pr-14">
              <button type="button" onClick={() => (shell.returnTo ? shell.openModal(shell.returnTo) : p.onClose?.())} className={`${shell.returnTo ? '' : 'max-md:hidden'} self-start h-12 px-4 inline-flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold shrink-0`}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
                Back
              </button>
              <div className="flex-1 min-w-0 max-md:min-h-11 max-md:pr-14">
                <h1 className="font-headline-lg text-headline-lg text-on-surface">Locations</h1>
                <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Where stock is kept: the store and each car.</p>
              </div>
              {!readOnly ? (
                <button type="button" onClick={openNew} className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center justify-center gap-2 shrink-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add_location_alt</span>
                  New location
                </button>
              ) : null}
            </div>
            <div className="max-md:hidden border-t border-[#eef0f6]" />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 flex flex-col gap-3 max-md:gap-2 w-full">
                <div className="relative">
                  <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">search</span>
                  <input className="w-full h-12 pl-11 pr-4 rounded-[14px] text-[15px]" placeholder="Search code or name" type="search" value={form.searchQuery} onChange={(e) => form.setSearchQuery(e.target.value)} aria-label="Search locations" />
                </div>
                <span className="text-[14px] font-semibold text-on-surface mt-2 max-md:mt-0">Stores ({form.warehouses.length})</span>
                {visibleStores.map((l) => card(l))}
                <span className="text-[14px] font-semibold text-on-surface mt-2">Cars ({form.vehicles.length})</span>
                {visibleCars.map((l) => card(l))}
                {visibleStores.length + visibleCars.length === 0 ? <p className="text-[15px] text-on-surface-variant">No place matches your search.</p> : null}
              </div>
              {!isPhone ? <div className="lg:col-span-7 inv-card p-6 md:p-8 lg:sticky lg:top-0">{detail}</div> : null}
            </div>
          </div>
          )}

          {confirmArchive && selected
            ? createPortal(
                <div className="fleet-inventory-stitch fixed inset-0 z-[130] flex items-end md:items-center justify-center md:p-6" role="presentation" onClick={() => setConfirmArchive(false)}>
                  <div className="absolute inset-0 bg-[rgba(15,23,42,0.45)]" aria-hidden="true" />
                  <div role="dialog" aria-modal="true" aria-label="Archive location" className="relative w-full md:max-w-md bg-white rounded-t-[28px] md:rounded-[28px] p-6 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
                    <h3 className="font-headline-md text-headline-md text-on-surface">Archive {strField(selected, 'name', 'this place')}?</h3>
                    <p className="text-[15px] text-on-surface-variant">It leaves the list and can&apos;t take stock any more. Its history stays.</p>
                    <div className="flex flex-col-reverse md:flex-row md:justify-end gap-3">
                      <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => setConfirmArchive(false)}>Keep it</button>
                      <button type="button" disabled={form.submit.saving} className="h-12 px-5 rounded-[14px] bg-[#e11d48] text-white text-[15px] font-semibold disabled:opacity-50" onClick={() => void form.archiveLocation().then(() => { setConfirmArchive(false); setPhoneDetail(false); }).catch(() => undefined)}>Archive</button>
                    </div>
                  </div>
                </div>,
                document.body,
              )
            : null}

          {showNewLocation
            ? createPortal(
                <div className="fleet-inventory-stitch fixed inset-0 z-[130] flex items-end md:items-center justify-center md:p-6" role="presentation" id="modal-new-location" onClick={closeNew}>
                  <div className="absolute inset-0 bg-[rgba(15,23,42,0.45)]" aria-hidden="true" />
                  <div role="dialog" aria-modal="true" aria-label="New location" className="relative w-full md:max-w-lg bg-white rounded-t-[28px] md:rounded-[28px] p-6 max-md:pb-[calc(16px+var(--phone-b))] md:p-8 flex flex-col gap-5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-start gap-4">
                      <span className="w-11 h-11 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
                        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">add_location_alt</span>
                      </span>
                      <div className="flex-1">
                        <h3 className="font-headline-md text-headline-md text-on-surface">New location</h3>
                        <p className="max-md:hidden text-[14px] text-on-surface-variant mt-1">A store or shelf where you keep stock. Cars get their own place automatically.</p>
                      </div>
                      <button type="button" aria-label="Close" className="w-11 h-11 -mr-2 -mt-1 rounded-full hover:bg-[#f2f3f7] flex items-center justify-center shrink-0" onClick={closeNew}>
                        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
                      </button>
                    </div>
                    {field('new-loc-name', 'Name', form.locationName, form.setLocationName, 'For example: Ocho Rios store')}
                    {field('new-loc-code', 'Short code', form.locationCode, (v) => form.setLocationCode(v.toUpperCase()), 'For example: OCH')}
                    {field('new-loc-address', 'Address (optional)', form.locationAddress, form.setLocationAddress, 'Street, town')}
                    <div className="flex flex-col-reverse md:flex-row md:justify-end gap-3">
                      <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={closeNew}>Cancel</button>
                      <button type="button" disabled={!form.canSaveLocation || form.submit.saving} onClick={() => void form.saveLocation().then(() => setShowNewLocation(false)).catch(() => undefined)} className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold disabled:opacity-50">Save location</button>
                    </div>
                  </div>
                </div>,
                document.body,
              )
            : null}
        </div>
      </GapLoadState>
    </GapModalShell>
  );
}

/** Ported from Stitch — do not simplify layout (audit §0.4). */
import { useIn7KitTemplateForm } from './hooks/useIn7KitTemplateForm';
import { useInventoryLive } from '../inventoryLive';
import { useInventoryShell } from '../InventoryShellContext';
import { GapSubmitError } from '../gap/GapLoadState';
export function In7KitTemplateEditor() {
  const shell = useInventoryShell();
  const form = useIn7KitTemplateForm(shell.selectedKitTemplateId);
  const live = useInventoryLive(shell);
  /** How many of an item sit in the store (not in cars). */
  const storeOnHand = (itemId: string) =>
    shell.stockRows
      .filter((r) => form.strField(r, 'item_id', '') === itemId && !form.strField(r, 'location_code', '').toLowerCase().startsWith('veh-'))
      .reduce((s, r) => s + (Number(r.on_hand) || 0), 0);
  const tplName = form.strField(form.selectedTemplate ?? {}, 'name', 'Kit');
  const kitCode = form.strField(form.selectedTemplate ?? {}, 'code', '').toLowerCase();
  const onThisKit = new Set(
    live.complianceRows
      .filter((r) => kitCode && form.strField(r, 'kit_code', '').toLowerCase() === kitCode)
      .map((r) => form.strField(r, 'vehicle_id', '')),
  );
  const kitCars = live.kitVehicles.filter((v) => onThisKit.has(v.vehicleId));
  const carVersion = (vehicleId: string) => {
    const row = live.complianceRows.find((r) => form.strField(r, 'vehicle_id', '') === vehicleId);
    return row ? form.strField(row, 'kit_version', '') : '';
  };
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <GapSubmitError message={form.submit.error} />
      <div className="inventory-stitch-main"><div className="flex flex-col w-full">

      <div className="w-full bg-surface-container-lowest px-margin-desktop py-space-md shadow-sm">
      <div className="max-w-[1440px] mx-auto flex flex-col gap-space-md">

      <div className="flex flex-wrap items-center justify-between gap-space-md">
      <div>
      <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">Edit kit</h1>
      <p className="font-body-sm text-body-sm text-on-surface-variant">Add items from your stock, then press Save kit.</p>
      </div>
      <div className="flex items-center gap-space-md">
      <button type="button" aria-label="Close kit editor" className="w-9 h-9 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center" onClick={() => form.close()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">close</span>
      </button>
      <button type="button" className="bg-primary text-on-primary font-body-sm px-space-md py-1.5 rounded-lg flex items-center gap-space-xs shadow-sm hover:opacity-90 transition-opacity" onClick={() => form.newTemplate()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">add</span>
      <span>Create kit</span>
      </button>
      </div>
      </div>

      </div>
      </div>

      <div className="w-full px-margin-desktop py-space-xl">
      <div className="max-w-[1440px] mx-auto flex flex-col gap-space-xl">

      <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-wrap items-center justify-between gap-space-md">
      <div className="flex items-center gap-space-md">
      <div className="w-12 h-12 rounded-xl bg-surface-container flex items-center justify-center text-on-surface">
      <span aria-hidden="true" className="material-symbols-outlined text-[26px]">cases</span>
      </div>
      <div>
      <div className="flex items-center gap-space-sm">
      <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">{form.selectedTemplate ? tplName : 'No kit picked'}</h2>
      </div>
      {form.selectedTemplate ? (
      <p className="font-body-sm text-body-sm text-secondary mt-0.5">
                    {form.lineEditorRows.length} item{form.lineEditorRows.length === 1 ? '' : 's'} · on {kitCars.length} car{kitCars.length === 1 ? '' : 's'} · {form.versionLabel ? `saved (version ${form.versionLabel})` : 'not saved yet'}
                  </p>
      ) : null}
      </div>
      </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">

      <div className="lg:col-span-8 flex flex-col gap-space-xl">

      <div className="bg-surface-container-lowest rounded-xl p-space-xl shadow-sm flex flex-col gap-space-lg">
      <div className="flex items-center justify-between">
      <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">Kit details</h3>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-space-lg">

      <div className="flex flex-col gap-1.5">
      <label className="font-caption text-caption uppercase text-secondary font-bold tracking-wider" htmlFor="tpl-name">Kit name</label>
      <div className="relative">
      <input id="tpl-name" className="w-full bg-surface-container-low text-on-surface font-body-md px-space-md py-2 rounded-lg focus:outline-none focus:bg-surface-container-lowest" data-stitch-data-stitch-id="tpl-name" type="text" readOnly={!form.selectedTemplate || form.shell.readOnly} value={form.nameDraft} onChange={(e) => form.setNameDraft(e.target.value)}/>
      <span aria-hidden="true" className="material-symbols-outlined absolute right-3 top-2.5 text-[16px] text-secondary">edit</span>
      </div>
      {form.selectedTemplate && form.nameDraft.trim() && form.nameDraft.trim() !== form.strField(form.selectedTemplate, 'name', '') ? (
      <div className="flex items-center gap-space-sm">
      <button type="button" className="min-h-[44px] px-space-lg rounded-lg bg-primary text-on-primary font-body-sm font-semibold disabled:opacity-60" disabled={form.submit.saving} onClick={() => void form.renameKit().catch(() => undefined)} data-testid="kit-rename-save">Save name</button>
      <button type="button" className="min-h-[44px] px-space-lg rounded-lg bg-surface-container text-on-surface font-body-sm" onClick={() => form.setNameDraft(form.strField(form.selectedTemplate ?? {}, 'name', ''))}>Undo</button>
      </div>
      ) : null}
      </div>

      <div className="md:col-span-2 flex flex-col gap-1.5">
      <label className="font-caption text-caption uppercase text-secondary font-bold tracking-wider" htmlFor="kit-picker">Your kits</label>
      {form.templates.length === 0 && !form.load.loading ? (
      <p className="font-body-sm text-body-sm text-on-surface-variant" data-testid="kit-editor-empty">You have no kits yet. Press Create kit to make your first one.</p>
      ) : (
      <div className="flex items-center gap-space-sm flex-wrap">
      <select id="kit-picker" className="min-h-[44px] min-w-[240px] bg-surface-container-low text-on-surface font-body-sm px-space-md rounded-lg" value={form.selectedTemplateId} onChange={(e) => form.selectTemplate(e.target.value)} data-testid="kit-picker">
      {form.templates.map((t) => (
      <option key={form.strField(t, 'id', '')} value={form.strField(t, 'id', '')}>
      {form.strField(t, 'name', 'Kit')}{t.is_default === true ? ' (main kit)' : ''}
      </option>
      ))}
      </select>
      {!form.shell.readOnly && form.selectedTemplate ? (
      <button type="button" className="min-h-[44px] px-space-lg rounded-lg bg-error-container text-error font-body-sm font-semibold flex items-center gap-space-xs" onClick={() => form.setDeleteConfirmOpen(true)} data-testid="kit-delete">
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">delete</span>
      <span>Delete kit</span>
      </button>
      ) : null}
      </div>
      )}
      {form.deleteConfirmOpen && form.selectedTemplate ? (
      <div role="alert" className="flex p-space-md rounded-lg bg-error-container/40 items-start gap-space-sm" data-testid="kit-delete-confirm">
      <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-error flex-shrink-0 mt-0.5">warning</span>
      <div className="flex flex-col gap-1">
      <p className="font-body-sm text-body-sm text-on-surface font-semibold">Delete {form.strField(form.selectedTemplate, 'name', 'this kit')}?</p>
      <p className="font-caption text-caption text-on-surface-variant">
      {form.applyVehicleCount > 0 ? `${form.applyVehicleCount} car${form.applyVehicleCount === 1 ? '' : 's'} will have no kit until you pick one. ` : ''}Your stock and the items already in cars stay as they are. This can&apos;t be undone.
      </p>
      <div className="flex items-center gap-space-sm mt-1">
      <button type="button" className="min-h-[44px] px-space-lg bg-error text-on-error rounded-lg font-body-sm font-bold disabled:opacity-60" disabled={form.submit.saving} onClick={() => void form.deleteKit().catch(() => undefined)} data-testid="kit-delete-yes">Delete kit</button>
      <button type="button" className="min-h-[44px] px-space-lg bg-surface-container-lowest rounded-lg font-body-sm text-on-surface" onClick={() => form.setDeleteConfirmOpen(false)}>Keep it</button>
      </div>
      </div>
      </div>
      ) : null}
      </div>
      </div>
      </div>

      <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
      <div className="w-full overflow-x-auto">
      <table className="w-full text-left border-collapse">
      <thead>
      <tr className="bg-surface-container-low text-secondary font-caption uppercase tracking-wider text-[11px]">
      <th className="py-2.5 px-3 w-8 text-center"><span className="sr-only">Order</span></th>
      <th className="py-2.5 px-4 font-semibold">Item</th>
      <th className="py-2.5 px-3 font-semibold text-center w-24">How many</th>
      <th className="py-2.5 px-4 font-semibold w-32">Must have?</th>
      <th className="py-2.5 px-4 font-semibold">Where it goes in the car</th>
      <th className="py-2.5 px-3 text-center w-16 font-semibold">Remove</th>
      </tr>
      </thead>
      <tbody className="divide-y divide-surface-container">
      {form.lineEditorRows.length === 0 ? (
      <tr><td colSpan={6} className="py-space-xl text-center text-on-surface-variant font-body-sm">No items in this kit yet. Press Add item to pick from your stock.</td></tr>
      ) : (
      form.lineEditorRows.map((line) => (
      <tr key={line.key} className="hover:bg-surface-container-low/50 transition-colors">
      <td className="py-3 px-3 text-center">
      <button type="button" aria-label={`Move ${line.name} up`} title="Move up" className="min-w-[32px] min-h-[32px] rounded text-secondary hover:text-on-surface hover:bg-surface-container flex items-center justify-center" onClick={() => form.moveLine(line.key, 'up')}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_upward</span>
      </button>
      </td>
      <td className="py-3 px-4">
      <div className="flex items-center gap-space-sm">
      <div className="w-7 h-7 rounded bg-surface-container flex items-center justify-center text-on-surface">
      <span aria-hidden="true" className="material-symbols-outlined text-[15px]">inventory_2</span>
      </div>
      <div>
      <div className="font-body-sm font-semibold text-on-surface">{line.name}</div>
      <div className="font-label-code text-caption text-secondary">{line.sku}</div>
      </div>
      </div>
      </td>
      <td className="py-3 px-3 text-center">
      <input
        className="w-12 text-center bg-surface-container-low rounded font-label-code text-body-sm font-semibold text-on-surface"
        type="text"
        value={line.qtyLabel}
        onChange={(e) => form.updateLineQty(line.key, e.target.value)}
      />
      </td>
      <td className="py-3 px-4">
      <button
        type="button"
        className={`inline-flex items-center px-2 py-0.5 rounded text-caption font-bold ${line.required ? 'bg-primary text-on-primary' : 'bg-surface-container text-secondary font-medium'}`}
        onClick={() => form.updateLineRequired(line.key, !line.required)}
      >
                              {line.required ? 'Must have' : 'Optional'}
                            </button>
      </td>
      <td className="py-3 px-4">
      <div className="flex items-center gap-1.5 text-on-surface">
      <span aria-hidden="true" className="material-symbols-outlined text-[15px] text-secondary">pin_drop</span>
      <input
        className="font-body-sm bg-transparent border-b border-outline-variant/40 focus:border-primary outline-none min-w-[5rem]"
        type="text"
        value={line.installPosition}
        placeholder="Where it goes"
        onChange={(e) => form.updateLineInstallPosition(line.key, e.target.value)}
      />
      </div>
      </td>
      <td className="py-3 px-3 text-center">
      <button type="button" aria-label={`Remove ${line.name} from this kit`} className="text-secondary hover:text-error transition-colors p-1 rounded" onClick={() => form.deleteLine(line.key)}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">delete</span>
      </button>
      </td>
      </tr>
      ))
      )}</tbody>
      </table>
      </div>

      <div className="p-space-md bg-surface-container-low/30 flex items-center justify-between">
      <button type="button" className="bg-surface-container-lowest text-on-surface hover:bg-surface-container font-body-sm font-medium px-space-md py-2 rounded-lg shadow-sm flex items-center gap-space-xs transition-colors" onClick={() => form.addLine()}>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">add_circle</span>
      <span>Add item</span>
      </button>
      </div>
      </div>

      <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-wrap items-center justify-between gap-space-md">
      <div className="flex items-center gap-space-sm text-secondary">
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">info</span>
      <span className="font-caption text-caption">Saving updates every car on this kit straight away.</span>
      </div>
      <div className="flex items-center gap-space-md">
      <button type="button" className="min-h-[44px] bg-surface-container text-on-surface font-body-sm font-semibold px-space-md rounded-lg transition-colors" onClick={() => form.close()}>
                      Close
                    </button>
      {form.justSaved ? (
      <span role="status" className="flex items-center gap-1 font-body-sm text-body-sm text-primary font-semibold" data-testid="kit-saved">
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">check_circle</span>
      Kit saved
      </span>
      ) : null}
      <button type="button" className="bg-primary text-on-primary font-body-sm font-semibold px-space-xl py-2 rounded-lg shadow-sm hover:opacity-90 transition-opacity flex items-center gap-space-xs disabled:opacity-60" disabled={!form.canPublish || form.submit.saving} title={form.publishDisabledReason || 'Save kit'} onClick={() => void form.requestPublishModal()} data-testid="kit-save">
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">save</span>
      <span>Save kit</span>
      </button>
      </div>
      </div>
      </div>

      <div className="lg:col-span-4 flex flex-col gap-space-xl">

      <div className="bg-surface-container-lowest rounded-xl p-space-xl shadow-sm flex flex-col gap-space-lg">
      <div className="flex items-center justify-between">
      <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">Version history</h3>
      <span className="font-label-code text-caption bg-surface-container px-2 py-0.5 rounded text-secondary">{form.versionHistoryRows.length} saved</span>
      </div>
      <p className="font-caption text-caption text-on-surface-variant">Each Save kit adds a version. Cars always use the newest one.</p>

      <div className="relative pl-6 space-y-space-md" data-testid="kit-version-history">

      {form.versionHistoryRows.length > 1 ? <div className="absolute left-2.5 top-2 bottom-2 w-0.5 bg-surface-container"></div> : null}

      {form.versionHistoryRows.length === 0 ? (
      <p className="-ml-6 font-body-sm text-body-sm text-on-surface-variant">Not saved yet. Add items and press Save kit.</p>
      ) : (
      form.versionHistoryRows.map((ver, index) => (
      <div key={`${ver.version}-${index}`} className="relative flex items-start gap-space-sm">
      <div className={`absolute -left-6 top-1 w-3.5 h-3.5 rounded-full ${ver.inUse ? 'bg-primary' : 'bg-surface-dim'} ring-4 ring-surface-container-lowest`}></div>
      <div className="flex flex-col">
      <div className="flex items-center gap-space-xs">
      <span className="font-body-sm text-body-sm font-bold text-on-surface">Version {ver.version}</span>
      <span className={`font-caption text-caption px-2 py-0.5 rounded ${ver.inUse ? 'bg-primary text-on-primary' : 'bg-surface-container text-secondary'}`}>{ver.inUse ? 'In use' : 'Earlier'}</span>
      </div>
      <span className="font-caption text-caption text-secondary">Saved {ver.dateLabel}</span>
      </div>
      </div>
      ))
      )}
      </div>
      </div>

      <div className="bg-surface-container-lowest rounded-xl p-space-xl shadow-sm flex flex-col gap-space-md">
      <div className="flex items-center justify-between">
      <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">Cars on this kit</h3>
      <span className="font-label-code text-caption font-bold text-on-surface bg-surface-container px-2 py-0.5 rounded">{kitCars.length}</span>
      </div>
      <div className="space-y-space-sm pt-space-xs">
      {kitCars.length === 0 ? (
      <p className="font-body-sm text-body-sm text-on-surface-variant">No cars on this kit yet.</p>
      ) : (
        kitCars.map((v) => (
      <div key={v.vehicleId} className="bg-surface-container-low p-space-md rounded-lg flex items-center justify-between">
      <div className="flex items-center gap-space-sm">
      <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-secondary">directions_car</span>
      <span className="font-label-plate text-label-plate font-semibold text-on-surface">{v.plate}</span>
      </div>
      <div className="text-right">
      {carVersion(v.vehicleId) ? <span className="font-label-code text-[11px] bg-surface-container text-on-surface px-2 py-0.5 rounded font-medium">version {carVersion(v.vehicleId)}</span> : null}
      <div className={`font-caption text-[11px] mt-0.5 ${v.missingLabels.length ? 'text-error' : 'text-secondary'}`}>
      {v.missingLabels.length ? `Missing ${v.missingLabels.length}: ${v.missingLabels.slice(0, 3).join(', ')}${v.missingLabels.length > 3 ? '…' : ''}` : 'Full kit'}
      </div>
      </div>
      </div>
        ))
      )}
      </div>
      </div>
      </div>
      </div>
      </div>
      </div>

      {form.showMoveModal ? (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/40 backdrop-blur-[2px]" data-stitch-data-stitch-id="migration-modal">
      <div className="bg-surface-container-lowest max-w-md w-full rounded-xl p-space-xl shadow-2xl flex flex-col gap-space-lg transform transition-all">
      <div className="flex items-start gap-space-md">
      <div className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center shrink-0 text-on-surface">
      <span aria-hidden="true" className="material-symbols-outlined text-[24px]">published_with_changes</span>
      </div>
      <div>
      <span className="font-label-code text-[11px] uppercase tracking-wider text-secondary font-bold">Migration Confirmation</span>
      <h3 className="font-headline-sm text-headline-sm font-bold text-on-surface mt-0.5">{form.applyVehicleCount} cars use this kit. Move them to version {form.versionLabel}?</h3>
      </div>
      </div>
      <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              Moving the cars means their kit check uses the new list straight away: {kitCars.map((v) => v.plate).join(', ') || 'no cars'}.
            </p>
      <div className="bg-surface-container-low p-space-md rounded-lg space-y-1">
      <div className="flex justify-between font-label-code text-caption text-on-surface">
      <span>Kit:</span>
      <span className="font-bold">{tplName} (v{form.versionLabel})</span>
      </div>
      </div>
      <div className="flex items-center justify-end gap-space-md pt-space-xs flex-wrap">
      <button type="button" className="bg-surface-container text-on-surface hover:bg-surface-container-high font-body-sm font-semibold px-space-lg py-2 rounded-lg transition-colors" onClick={() => form.cancelMoveModal()}>
                Not now
              </button>
      <button type="button" className="bg-surface-container text-on-surface hover:bg-surface-container-high font-body-sm font-semibold px-space-lg py-2 rounded-lg transition-colors" onClick={() => void form.confirmPublish(false)}>
                Publish without moving
              </button>
      <button type="button" className="bg-primary text-on-primary font-body-sm font-semibold px-space-xl py-2 rounded-lg shadow-sm hover:opacity-90 transition-opacity flex items-center gap-space-xs disabled:opacity-60" disabled={!form.canPublish || form.submit.saving} onClick={() => void form.confirmPublish(true)}>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">check_circle</span>
      <span>Move {form.applyVehicleCount} cars</span>
      </button>
      </div>
      </div>
      </div>
      ) : null}

      {form.pickerOpen ? (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/40 backdrop-blur-[2px]">
      <div className="bg-surface-container-lowest max-w-lg w-full rounded-xl p-space-lg shadow-2xl flex flex-col gap-space-md max-h-[80vh]">
      <h3 className="font-headline-sm text-headline-sm font-bold text-on-surface">Add from your stock</h3>
      <p className="font-body-sm text-body-sm text-on-surface-variant">Pick an item. You can change how many go in each car after.</p>
      <div className="overflow-y-auto flex flex-col gap-space-xs" data-testid="kit-item-picker">
      {form.pickableItems.length === 0 ? (
      <p className="font-body-sm text-body-sm text-on-surface-variant py-space-md">
      {form.catalogItems.length === 0 ? 'You have no items in Stock yet. Add items under Stock first.' : 'Every stock item is already in this kit.'}
      </p>
      ) : null}
      {form.pickableItems.map((item) => {
        const id = form.strField(item, 'id', '');
        const inStore = storeOnHand(id);
        return (
      <button key={id} type="button" className="min-h-[44px] text-left px-space-md py-2 rounded-lg hover:bg-surface-container flex items-center justify-between gap-space-md" onClick={() => form.pickCatalogItem(id)}>
      <span className="flex flex-col min-w-0">
      <span className="font-body-sm font-semibold text-on-surface truncate">{form.strField(item, 'name', '—')}</span>
      <span className="font-label-code text-caption text-secondary">{form.strField(item, 'sku', '—')}</span>
      </span>
      <span className={inStore > 0 ? 'font-label-code text-caption shrink-0 text-on-surface' : 'font-label-code text-caption shrink-0 text-error'}>{inStore} in store</span>
      </button>
        );
      })}
      </div>
      <button type="button" className="self-end px-space-md py-1.5 rounded-lg bg-error-container text-error font-body-sm font-semibold" onClick={() => form.closeLinePicker()}>Cancel</button>
      </div>
      </div>
      ) : null}

      {form.newKitOpen ? (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/40 backdrop-blur-[2px]">
      <div className="bg-surface-container-lowest max-w-md w-full rounded-xl p-space-xl shadow-2xl flex flex-col gap-space-md">
      <h3 className="font-headline-sm font-bold text-on-surface">Create kit</h3>
      <label className="font-caption text-caption text-secondary uppercase font-bold" htmlFor="new-kit-name">Kit name</label>
      <input id="new-kit-name" autoFocus className="w-full min-h-[44px] bg-surface-container-low px-space-md py-2 rounded-lg text-on-surface" placeholder="For example: Car safety kit" value={form.newKitName} onChange={(e) => form.setNewKitName(e.target.value)} />
      <div className="flex justify-end gap-space-md">
      <button type="button" className="px-space-lg py-2 rounded-lg bg-error-container text-error font-semibold" onClick={() => form.setNewKitOpen(false)}>Cancel</button>
      <button type="button" className="px-space-lg py-2 rounded-lg bg-primary text-on-primary font-semibold" onClick={() => void form.createNewKit().catch(() => undefined)}>Make kit</button>
      </div>
      </div>
      </div>
      ) : null}
      </div></div>
    </div>
  );
}

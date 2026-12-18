/** Kit editor (Stitch "Kit editor" desktop + phone). */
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
  const LABEL = 'text-[15px] font-semibold text-on-surface';
  const SQUARE = 'w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center shrink-0';
  return (
    <div className="fleet-inventory-stitch w-full max-w-[1360px] mx-auto">
      <div className="bg-white rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] px-5 md:px-9 py-6 md:py-9 flex flex-col gap-6">
        <GapSubmitError message={form.submit.error} />
        <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-[#eef0f6]">
          <div>
            <p className="text-[14px] font-semibold text-on-surface-variant">Kit editor</p>
            <h1 className="font-headline-lg text-headline-lg text-on-surface mt-1">Edit kit</h1>
            <p className="text-[15px] text-on-surface-variant mt-1">Add items from your stock, then press Save kit.</p>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" onClick={() => form.newTemplate()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
              Create kit
            </button>
            <button type="button" aria-label="Close kit editor" className={SQUARE} onClick={() => form.close()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </div>
        </div>

        <div className="rounded-[20px] bg-[#f2f3f7] border border-[#e6e8f0] p-5 flex items-center gap-4">
          <span className="w-14 h-14 rounded-[16px] bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
            <span aria-hidden="true" className="material-symbols-outlined text-[28px]">cases</span>
          </span>
          <div className="min-w-0">
            <h2 className="font-headline-md text-headline-md text-on-surface truncate">{form.selectedTemplate ? tplName : 'No kit picked'}</h2>
            {form.selectedTemplate ? (
              <p className="text-[14px] text-on-surface-variant mt-0.5">
                {form.lineEditorRows.length} item{form.lineEditorRows.length === 1 ? '' : 's'} · on {kitCars.length} car{kitCars.length === 1 ? '' : 's'} · {form.versionLabel ? `saved (version ${form.versionLabel})` : 'not saved yet'}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-8 flex flex-col gap-6 min-w-0">
            <div className="rounded-[24px] border border-[#eef0f6] p-5 md:p-6 grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-4 md:items-end">
              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="tpl-name">Kit name</label>
                <div className="relative">
                  <input id="tpl-name" className="w-full h-12 pl-4 pr-11 rounded-[14px] text-[15px]" data-stitch-data-stitch-id="tpl-name" type="text" readOnly={!form.selectedTemplate || form.shell.readOnly} value={form.nameDraft} onChange={(e) => form.setNameDraft(e.target.value)} />
                  <span aria-hidden="true" className="material-symbols-outlined absolute right-3.5 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">edit</span>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <label className={LABEL} htmlFor="kit-picker">Your kits</label>
                {form.templates.length === 0 && !form.load.loading ? (
                  <p className="text-[14px] text-on-surface-variant" data-testid="kit-editor-empty">You have no kits yet. Press Create kit to make your first one.</p>
                ) : (
                  <select id="kit-picker" className="w-full h-12 pl-4 pr-10 rounded-[14px] text-[15px]" value={form.selectedTemplateId} onChange={(e) => form.selectTemplate(e.target.value)} data-testid="kit-picker">
                    {form.templates.map((t) => (
                      <option key={form.strField(t, 'id', '')} value={form.strField(t, 'id', '')}>
                        {form.strField(t, 'name', 'Kit')}{t.is_default === true ? ' (main kit)' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {!form.shell.readOnly && form.selectedTemplate ? (
                <button type="button" className="h-12 px-5 rounded-[14px] !bg-white !border-[1.5px] !border-[#fda4af] !text-[#e11d48] text-[15px] font-semibold flex items-center justify-center gap-2" onClick={() => form.setDeleteConfirmOpen(true)} data-testid="kit-delete">
                  Delete kit
                </button>
              ) : <span />}
              {form.selectedTemplate && form.nameDraft.trim() && form.nameDraft.trim() !== form.strField(form.selectedTemplate, 'name', '') ? (
                <div className="md:col-span-3 flex items-center gap-3">
                  <button type="button" className="h-11 px-5 rounded-[14px] bg-primary text-on-primary text-[14px] font-semibold disabled:opacity-60" disabled={form.submit.saving} onClick={() => void form.renameKit().catch(() => undefined)} data-testid="kit-rename-save">Save name</button>
                  <button type="button" className="h-11 px-5 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold" onClick={() => form.setNameDraft(form.strField(form.selectedTemplate ?? {}, 'name', ''))}>Undo</button>
                </div>
              ) : null}
              {form.deleteConfirmOpen && form.selectedTemplate ? (
                <div role="alert" className="md:col-span-3 flex p-4 rounded-[16px] bg-[#fff1f2] border border-[#fecdd3] items-start gap-3" data-testid="kit-delete-confirm">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#e11d48] shrink-0 mt-0.5">warning</span>
                  <div className="flex flex-col gap-1">
                    <p className="text-[15px] text-on-surface font-semibold">Delete {form.strField(form.selectedTemplate, 'name', 'this kit')}?</p>
                    <p className="text-[14px] text-on-surface-variant">
                      {form.applyVehicleCount > 0 ? `${form.applyVehicleCount} car${form.applyVehicleCount === 1 ? '' : 's'} will have no kit until you pick one. ` : ''}Your stock and the items already in cars stay as they are. This can&apos;t be undone.
                    </p>
                    <div className="flex items-center gap-3 mt-2">
                      <button type="button" className="h-11 px-4 rounded-[14px] !bg-[#e11d48] !text-white !border-0 text-[14px] font-semibold disabled:opacity-60" disabled={form.submit.saving} onClick={() => void form.deleteKit().catch(() => undefined)} data-testid="kit-delete-yes">Delete kit</button>
                      <button type="button" className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold" onClick={() => form.setDeleteConfirmOpen(false)}>Keep it</button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded-[24px] border border-[#eef0f6] overflow-hidden">
              <div className="grid grid-cols-[96px_minmax(0,1.4fr)_88px_120px_minmax(0,1.3fr)_52px] gap-3 px-5 py-4 bg-[#f8f9fd] text-[13px] font-semibold max-lg:hidden">
                <span>Order</span>
                <span>Item</span>
                <span>Quantity</span>
                <span>Required in every car</span>
                <span>Where it goes</span>
                <span className="text-right">Remove</span>
              </div>
              {form.lineEditorRows.length === 0 ? (
                <p className="px-5 py-8 text-center text-[15px] text-on-surface-variant">No items in this kit yet. Press Add item to pick from your stock.</p>
              ) : (
                form.lineEditorRows.map((line, index) => (
                  <div key={line.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] lg:grid-cols-[96px_minmax(0,1.4fr)_88px_120px_minmax(0,1.3fr)_52px] gap-3 items-center px-4 lg:px-5 py-4 border-t border-[#eef0f6] first:max-lg:border-t-0">
                    <div className="flex items-center gap-2 max-lg:row-span-2 max-lg:self-start">
                      <button type="button" aria-label={`Move ${line.name} up`} title="Move up" className={SQUARE} disabled={index === 0} onClick={() => form.moveLine(line.key, 'up')}>
                        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_upward</span>
                      </button>
                      {index < form.lineEditorRows.length - 1 ? (
                        <button type="button" aria-label={`Move ${line.name} down`} title="Move down" className={`${SQUARE} max-lg:hidden`} onClick={() => form.moveLine(line.key, 'down')}>
                          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_downward</span>
                        </button>
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-on-surface">{line.name}</p>
                      <p className="text-[13px] text-on-surface-variant">{line.sku}</p>
                    </div>
                    <input
                      aria-label={`How many ${line.name}`}
                      className="w-[72px] lg:w-full h-12 px-3 rounded-[14px] text-[15px] text-center tabular-nums max-lg:col-start-3 max-lg:row-start-1"
                      type="text"
                      inputMode="numeric"
                      value={line.qtyLabel}
                      onChange={(e) => form.updateLineQty(line.key, e.target.value)}
                    />
                    <button
                      type="button"
                      aria-pressed={line.required}
                      className={`!min-h-0 h-11 px-4 rounded-full !border-0 text-[14px] font-semibold inline-flex items-center gap-1.5 w-fit ${line.required ? '!bg-[rgba(226,223,255,0.7)] !text-[#4f46e5]' : '!bg-[#eef0f6] !text-on-surface-variant'} max-lg:col-start-2`}
                      onClick={() => form.updateLineRequired(line.key, !line.required)}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                      {line.required ? 'Required' : 'Optional'}
                    </button>
                    <input
                      aria-label={`Where ${line.name} goes`}
                      className="w-full h-12 px-4 rounded-[14px] text-[15px] max-lg:col-start-2 max-lg:col-span-2"
                      type="text"
                      value={line.installPosition}
                      placeholder="Where it goes"
                      onChange={(e) => form.updateLineInstallPosition(line.key, e.target.value)}
                    />
                    <button type="button" aria-label={`Remove ${line.name} from this kit`} className={`${SQUARE} justify-self-end max-lg:col-start-3 max-lg:row-start-2`} onClick={() => form.deleteLine(line.key)}>
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">delete</span>
                    </button>
                  </div>
                ))
              )}
              <div className="px-4 lg:px-5 py-4 border-t border-[#eef0f6]">
                <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2" onClick={() => form.addLine()}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
                  Add item
                </button>
              </div>
            </div>

            <div className="rounded-[20px] bg-[#f2f3f7] p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
              <p className="flex items-center gap-2 text-[14px] text-on-surface-variant">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#4f46e5]">info</span>
                Saving updates every car on this kit straight away.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {form.justSaved ? (
                  <span role="status" className="flex items-center gap-1 text-[14px] text-[#047857] font-semibold" data-testid="kit-saved">
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">check_circle</span>
                    Kit saved
                  </span>
                ) : null}
                <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.close()}>
                  Close
                </button>
                <button type="button" className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2 disabled:opacity-60" disabled={!form.canPublish || form.submit.saving} title={form.publishDisabledReason || 'Save kit'} onClick={() => void form.requestPublishModal()} data-testid="kit-save">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">save</span>
                  Save kit
                </button>
              </div>
            </div>
          </div>

          <div className="xl:col-span-4 flex flex-col gap-6">
            <div className="rounded-[24px] border border-[#eef0f6] p-5 md:p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-headline-md text-headline-md text-on-surface">Version history</h3>
                <span className="h-7 px-3 rounded-full bg-[#eef0f6] text-[13px] font-medium flex items-center">{form.versionHistoryRows.length} saved</span>
              </div>
              <p className="text-[14px] text-on-surface-variant">Each Save kit adds a version. Cars always use the newest one.</p>
              <div className="flex flex-col divide-y divide-[#eef0f6]" data-testid="kit-version-history">
                {form.versionHistoryRows.length === 0 ? (
                  <p className="text-[14px] text-on-surface-variant">Not saved yet. Add items and press Save kit.</p>
                ) : (
                  form.versionHistoryRows.map((ver, index) => (
                    <div key={`${ver.version}-${index}`} className="py-3 first:pt-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[16px] font-semibold text-on-surface">Version {ver.version}</span>
                        <span className={`h-6 px-2.5 rounded-full text-[12px] font-semibold flex items-center ${ver.inUse ? 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]' : 'bg-[#eef0f6] text-on-surface-variant'}`}>{ver.inUse ? 'In use' : 'Earlier'}</span>
                      </div>
                      <p className="text-[13px] text-on-surface-variant mt-0.5">Saved {ver.dateLabel}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-[24px] border border-[#eef0f6] p-5 md:p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-headline-md text-headline-md text-on-surface">Cars on this kit</h3>
                <span className="h-7 min-w-7 px-2.5 rounded-full bg-[#eef0f6] text-[13px] font-semibold flex items-center justify-center tabular-nums">{kitCars.length}</span>
              </div>
              {kitCars.length === 0 ? (
                <p className="text-[14px] text-on-surface-variant">No cars on this kit yet.</p>
              ) : (
                <div className="flex flex-col divide-y divide-[#eef0f6]">
                  {kitCars.map((v) => (
                    <div key={v.vehicleId} className="py-3 first:pt-0">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[16px] font-semibold text-on-surface">{v.plate}</span>
                        {carVersion(v.vehicleId) ? <span className="text-[13px] text-on-surface-variant">version {carVersion(v.vehicleId)}</span> : null}
                      </div>
                      <p className={`text-[14px] mt-0.5 ${v.missingLabels.length ? 'text-[#e11d48]' : 'text-[#0369a1]'}`}>
                        {v.missingLabels.length ? `Missing ${v.missingLabels.join(', ')}` : 'Full kit'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {form.showMoveModal ? (
      <div className="fixed inset-0 z-[130] flex items-end md:items-center justify-center md:p-4 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]" data-stitch-data-stitch-id="migration-modal">
      <div className="bg-white max-w-lg w-full rounded-t-[28px] md:rounded-[28px] p-6 md:p-8 shadow-2xl flex flex-col gap-5">
      <div className="flex items-start gap-4">
      <div className="w-11 h-11 rounded-full bg-[rgba(226,223,255,0.6)] text-[#4f46e5] flex items-center justify-center shrink-0">
      <span aria-hidden="true" className="material-symbols-outlined text-[24px]">published_with_changes</span>
      </div>
      <div>
      <span className="text-[14px] font-semibold text-on-surface-variant">Save kit</span>
      <h3 className="font-headline-md text-headline-md text-on-surface mt-1">{form.applyVehicleCount} cars use this kit. Move them to version {form.versionLabel}?</h3>
      </div>
      </div>
      <p className="text-[15px] text-on-surface-variant">
              Moving the cars means their kit check uses the new list straight away: {kitCars.map((v) => v.plate).join(', ') || 'no cars'}.
            </p>
      <div className="bg-[#f2f3f7] p-4 rounded-[16px]">
      <div className="flex justify-between text-[14px] text-on-surface">
      <span>Kit:</span>
      <span className="font-bold">{tplName} (v{form.versionLabel})</span>
      </div>
      </div>
      <div className="flex items-center justify-end gap-3 flex-wrap">
      <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.cancelMoveModal()}>
                Not now
              </button>
      <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => void form.confirmPublish(false)}>
                Publish without moving
              </button>
      <button type="button" className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2 disabled:opacity-60" disabled={!form.canPublish || form.submit.saving} onClick={() => void form.confirmPublish(true)}>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">check_circle</span>
      <span>Move {form.applyVehicleCount} cars</span>
      </button>
      </div>
      </div>
      </div>
      ) : null}

      {form.pickerOpen ? (
      <div className="fixed inset-0 z-[130] flex items-end md:items-center justify-center md:p-4 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]">
      <div className="bg-white max-w-lg w-full rounded-t-[28px] md:rounded-[28px] p-6 md:p-8 shadow-2xl flex flex-col gap-4 max-h-[85vh]">
      <h3 className="font-headline-md text-headline-md text-on-surface">Add from your stock</h3>
      <p className="text-[15px] text-on-surface-variant">Pick an item. You can change how many go in each car after.</p>
      <div className="overflow-y-auto flex flex-col divide-y divide-[#eef0f6]" data-testid="kit-item-picker">
      {form.pickableItems.length === 0 ? (
      <p className="text-[15px] text-on-surface-variant py-4">
      {form.catalogItems.length === 0 ? 'You have no items in Stock yet. Add items under Stock first.' : 'Every stock item is already in this kit.'}
      </p>
      ) : null}
      {form.pickableItems.map((item) => {
        const id = form.strField(item, 'id', '');
        const inStore = storeOnHand(id);
        return (
      <button key={id} type="button" className="!min-h-[56px] !h-auto !border-0 !rounded-[14px] !bg-transparent text-left px-3 py-2 hover:!bg-[#f2f3f7] flex items-center justify-between gap-4" onClick={() => form.pickCatalogItem(id)}>
      <span className="flex flex-col min-w-0">
      <span className="text-[15px] font-semibold text-on-surface truncate">{form.strField(item, 'name', '—')}</span>
      <span className="text-[13px] text-on-surface-variant">{form.strField(item, 'sku', '—')}</span>
      </span>
      <span className={inStore > 0 ? 'text-[13px] shrink-0 text-on-surface' : 'text-[13px] shrink-0 text-[#e11d48]'}>{inStore} in store</span>
      </button>
        );
      })}
      </div>
      <button type="button" className="self-end h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.closeLinePicker()}>Cancel</button>
      </div>
      </div>
      ) : null}

      {form.newKitOpen ? (
      <div className="fixed inset-0 z-[130] flex items-end md:items-center justify-center md:p-4 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]">
      <div className="bg-white max-w-md w-full rounded-t-[28px] md:rounded-[28px] p-6 md:p-8 shadow-2xl flex flex-col gap-4">
      <h3 className="font-headline-md text-headline-md text-on-surface">Create kit</h3>
      <label className="text-[15px] font-semibold text-on-surface" htmlFor="new-kit-name">Kit name</label>
      <input id="new-kit-name" autoFocus className="w-full h-12 px-4 rounded-[14px] text-[15px]" placeholder="For example: Car safety kit" value={form.newKitName} onChange={(e) => form.setNewKitName(e.target.value)} />
      <div className="flex justify-end gap-3">
      <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.setNewKitOpen(false)}>Cancel</button>
      <button type="button" className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold" onClick={() => void form.createNewKit().catch(() => undefined)}>Make kit</button>
      </div>
      </div>
      </div>
      ) : null}
    </div>
  );
}

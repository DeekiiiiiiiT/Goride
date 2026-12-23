/** Asset page (Stitch "Asset page" desktop + phone). Real asset fields only (IV-13, IV-14, IV-16, IV-20). */
import { useState, type ReactNode } from 'react';
import { useIsMobile } from '../../ui/use-mobile';
import { InventoryActionSheet } from '../InventoryHeader';
import { useIn9AssetPageForm } from './hooks/useIn9AssetPageForm';
import { goToFleetPath, vehiclePath } from '../inventoryNav';
import { useFleetTimezone, formatInFleetTz } from '../../../utils/timezoneDisplay';

function daysUntil(ymd: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(ymd)) return null;
  const due = Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86400000);
}

export function In9AssetPage() {
  const form = useIn9AssetPageForm();
  const timezone = useFleetTimezone();
  const readOnly = form.shell.readOnly;
  const phone = useIsMobile();
  const [part, setPart] = useState<'details' | 'history' | 'documents'>('details');
  const [menuOpen, setMenuOpen] = useState(false);
  if (!form.hasAsset || !form.asset) {
    return (
      <div className="fleet-inventory-stitch inventory-stitch-root p-space-xl text-center text-on-surface-variant font-body-md">
        Select an asset from the Assets tab to view its page.
      </div>
    );
  }
  const asset = form.asset;
  const assetName = form.strField(asset, 'name', 'Asset');
  const plate = form.strField(asset, 'license_plate', '');
  const vehicleId = form.strField(asset, 'vehicle_id', '');
  const locationName = form.strField(asset, 'location_name', '—');
  const status = form.strField(asset, 'status', '—').replace(/_/g, ' ');
  const savedSerial = form.strField(asset, 'serial_number', '');
  const installedAt = form.strField(asset, 'installed_at', '').slice(0, 10);
  const due = form.nextInspectionDueLabel !== '—' ? daysUntil(form.nextInspectionDueLabel) : null;
  const dueText = due == null ? null : due === 0 ? 'today' : due > 0 ? `in ${due} day${due === 1 ? '' : 's'}` : `${-due} day${due === -1 ? '' : 's'} overdue`;
  const when = (iso: string) =>
    iso && iso !== '—' ? formatInFleetTz(iso, timezone, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
  const isInstalled = form.strField(asset, 'status', '').toLowerCase() === 'installed';
  const statusText = status ? status.charAt(0).toUpperCase() + status.slice(1) : '—';
  const niceDay = (ymd: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
    if (!m) return '—';
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const WHITE = 'h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2';
  const FIELD = 'w-full h-12 px-4 rounded-[14px] text-[15px]';
  const ICON = 'w-11 h-11 rounded-full flex items-center justify-center shrink-0';
  const filterTab = (id: 'all' | 'incident' | 'custody', label: string, n: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={form.logFilter === id}
      className="h-10 px-4 text-[14px] font-semibold"
      onClick={() => form.setLogFilter(id)}
    >
      {label} ({n})
    </button>
  );
  const fact = (label: string, value: ReactNode) => (
    <div className="flex min-h-12 items-center justify-between gap-3 py-2">
      <span className="text-[14px] text-on-surface-variant">{label}</span>
      <span className="text-right text-[15px] font-semibold text-on-surface">{value}</span>
    </div>
  );
  const retireBox = form.confirmRetire ? (
    <div className="rounded-[20px] bg-[#fff1f2] border border-[#fecdd3] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4" role="alertdialog" aria-label="Confirm retire">
      <p className="text-[15px] text-on-surface font-semibold">Retire {assetName} for good? It leaves Stock value and can&apos;t be issued again.</p>
      <div className="flex items-center gap-3">
        <button type="button" data-close className={WHITE} onClick={() => form.setConfirmRetire(false)}>Keep it</button>
        <button type="button" className="h-12 px-5 rounded-[14px] !bg-[#e11d48] !text-white !border-0 text-[15px] font-semibold" onClick={() => { form.setConfirmRetire(false); void form.retire().catch(() => undefined); }}>
          Retire
        </button>
      </div>
    </div>
  ) : null;
  const errorBox = form.submit.error ? (
    <div className="rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] px-4 py-3 text-[14px]" role="alert">{form.submit.error}</div>
  ) : null;
  const historyRows = form.eventRows.length === 0 ? (
    <p className="text-[15px] text-on-surface-variant">Nothing recorded for this asset yet.</p>
  ) : (
    <ol className="relative flex flex-col gap-4 max-md:gap-2.5 pl-7 before:content-[''] before:absolute before:left-[7px] before:top-3 before:bottom-3 before:w-0.5 before:bg-[#e6e8f0]">
      {form.eventRows.map((ev) => (
        <li key={ev.id} className="relative">
          <span className="absolute -left-7 top-6 w-3.5 h-3.5 rounded-full bg-[#4f46e5] ring-4 ring-white" aria-hidden="true" />
          <div className="rounded-[18px] bg-[#f2f3f7] p-4 max-md:py-3 flex flex-col gap-1">
            <p className="text-[13px] text-on-surface-variant">
              {when(ev.when)} · <span className="font-semibold text-on-surface">{ev.label}</span>
            </p>
            {ev.body && ev.body !== ev.label ? <p className="text-[15px] text-on-surface">{ev.body}</p> : null}
            {ev.actor && ev.actor !== '—' ? <p className="text-[13px] text-on-surface-variant">By {ev.actor}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
  const documentRows = form.documents.length === 0 ? (
    <p className="text-[15px] text-on-surface-variant">No documents yet.</p>
  ) : (
    <div className="flex flex-col divide-y divide-[#eef0f6]">
      {form.documents.map((doc) => {
        const docId = form.strField(doc, 'id', form.strField(doc, 'name', 'doc'));
        const docTitle = form.strField(doc, 'name', form.strField(doc, 'title', 'Document'));
        const hasUrl = Boolean(form.strField(doc, 'signed_url', form.strField(doc, 'url', '')));
        return (
          <div key={docId} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <span className="text-[15px] text-on-surface truncate">{docTitle}</span>
            {hasUrl ? (
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" className="w-11 h-11 rounded-full bg-surface-container-lowest flex items-center justify-center" aria-label={`View ${docTitle}`} onClick={() => form.openDocument(doc)}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">visibility</span>
                </button>
                <button type="button" className="w-11 h-11 rounded-full bg-surface-container-lowest flex items-center justify-center" aria-label={`Download ${docTitle}`} onClick={() => form.downloadDocument(doc)}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">download</span>
                </button>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  if (phone) {
    const parts = [
      { id: 'details', label: 'Details' },
      { id: 'history', label: 'History' },
      { id: 'documents', label: 'Papers' },
    ] as const;
    return (
      <div className="fleet-inventory-stitch w-full">
        <div className="bg-[#f6f7fb] px-4 pb-5 pt-4 flex min-h-[70dvh] flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-headline-lg text-headline-lg text-on-surface">{assetName}</h1>
              <p className="text-[14px] text-on-surface-variant">
                {savedSerial ? <span data-stitch-data-stitch-id="serialDisplay">{savedSerial}</span> : 'No serial yet'} · {plate && isInstalled ? `Installed on ${plate}` : `${statusText} · ${plate || locationName}`}
              </p>
            </div>
            <button type="button" aria-label="Close" className="w-12 h-12 shrink-0 rounded-full flex items-center justify-center" onClick={() => form.closeAssetPage()}>
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </div>
          {!readOnly || savedSerial ? (
            <div className="flex gap-2">
              {!readOnly ? (
                <button type="button" className={`${WHITE} flex-1`} onClick={() => form.openMoveDialog()}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">local_shipping</span>
                  Move
                </button>
              ) : null}
              <button type="button" aria-label={`More for ${assetName}`} className="w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center" onClick={() => setMenuOpen(true)}>
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">more_horiz</span>
              </button>
            </div>
          ) : null}
          {retireBox}
          {errorBox}
          <div className="inv-tabs !grid !w-full grid-cols-3" role="tablist" aria-label="Asset">
            {parts.map((p) => (
              <button key={p.id} type="button" role="tab" aria-selected={part === p.id} className="!justify-center" onClick={() => setPart(p.id)}>
                {p.label}
              </button>
            ))}
          </div>

          {part === 'details' ? (
            <>
              <div className="inv-card px-4 py-1 flex flex-col divide-y divide-[#eef0f6]">
                {fact('Cost', form.valueLabel)}
                {form.totalRepairCostJmd > 0 ? fact('Total repairs', form.totalRepairCostLabel) : null}
                {fact('Installed', installedAt ? niceDay(installedAt) : '—')}
                {fact('Next inspection', <>{niceDay(form.nextInspectionDueLabel)}{dueText ? <span className={due != null && due < 0 ? 'text-[#e11d48]' : 'text-[#4f46e5]'}> · {dueText}</span> : null}</>)}
                {vehicleId ? fact('Car', (
                  <button type="button" onClick={() => goToFleetPath(vehiclePath(vehicleId))} className="h-12 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold">
                    View {plate || 'car'}
                  </button>
                )) : null}
              </div>
              {!readOnly ? (
                <div className="inv-card p-4 flex flex-col gap-2">
                  <label className="text-[15px] font-semibold text-on-surface" htmlFor="asset-serial-input">Serial number</label>
                  <div className="flex gap-2">
                    <input id="asset-serial-input" type="text" className={`${FIELD} min-w-0 flex-1`} value={form.serial} onChange={(e) => form.setSerial(e.target.value)} data-testid="asset-serial-input" />
                    <button
                      type="button"
                      className="h-12 px-4 shrink-0 rounded-[14px] bg-primary text-on-primary text-[14px] font-semibold disabled:opacity-50"
                      disabled={Boolean(form.saveSerialDisabledReason) || form.serial.trim() === savedSerial}
                      onClick={() => void form.saveSerial().catch(() => undefined)}
                    >
                      Save serial
                    </button>
                  </div>
                  <label className="mt-2 text-[15px] font-semibold text-on-surface" htmlFor="asset-check-date">Change the check date</label>
                  <input id="asset-check-date" type="date" className={FIELD} value={form.inspectionDueDate} onChange={(e) => form.setInspectionDueDate(e.target.value)} aria-label="Next check date" />
                  <input type="text" className={FIELD} placeholder="Why is the check date changing?" value={form.inspectionNote} onChange={(e) => form.setInspectionNote(e.target.value)} aria-label="Reason for the new check date" />
                  <button type="button" className="h-12 px-4 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold disabled:opacity-50" disabled={!form.inspectionNote.trim()} onClick={() => void form.saveNextInspection().catch(() => undefined)}>
                    Save check date
                  </button>
                </div>
              ) : null}
            </>
          ) : null}

          {part === 'history' ? (
            <>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Show history">
                {([['all', 'All', form.logCounts.all], ['incident', 'Notes', form.logCounts.incident], ['custody', 'Moves', form.logCounts.custody]] as const).map(([id, label, n]) => (
                  <button key={id} type="button" aria-pressed={form.logFilter === id} className={`h-12 shrink-0 px-4 !rounded-full text-[14px] font-semibold ${form.logFilter === id ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest'}`} onClick={() => form.setLogFilter(id)}>
                    {label} {n}
                  </button>
                ))}
              </div>
              <div className="inv-card p-4">{historyRows}</div>
              {!readOnly ? (
                <div className="flex gap-2">
                  <input type="text" className={`${FIELD} min-w-0 flex-1`} placeholder="Add a note" value={form.incidentNote} onChange={(e) => form.setIncidentNote(e.target.value)} aria-label="Note" />
                  <button type="button" className={`${WHITE} shrink-0 disabled:opacity-50`} disabled={!form.incidentNote.trim()} onClick={() => void form.addIncidentNote().catch(() => undefined)}>Add note</button>
                </div>
              ) : null}
            </>
          ) : null}

          {part === 'documents' ? <div className="inv-card p-4">{documentRows}</div> : null}
        </div>

        <InventoryActionSheet
          open={menuOpen}
          title={assetName}
          subtitle={savedSerial || undefined}
          onClose={() => setMenuOpen(false)}
          rows={[
            ...(!readOnly ? [
              { label: 'Send to repair', icon: 'build', onClick: () => form.openRepairDialog() },
              { label: 'Change condition', icon: 'warning', onClick: () => form.openConditionDialog() },
            ] : []),
            ...(savedSerial ? [{ label: 'Copy serial', icon: 'content_copy', onClick: () => void form.copySerial() }] : []),
            ...(!readOnly ? [{ label: 'Retire', icon: 'archive', danger: true, onClick: () => form.retireConfirmed() }] : []),
          ]}
        />
      </div>
    );
  }

  return (
    <div className="fleet-inventory-stitch w-full max-w-[1360px] mx-auto">
      <div className="bg-[#f6f7fb] rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] px-4 md:px-8 py-5 md:py-8 flex flex-col gap-6">
        <div className="flex items-center gap-4 flex-wrap">
          <button type="button" onClick={() => form.closeAssetPage()} className={WHITE}>
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
            Back
          </button>
          <p className="text-[14px] text-on-surface-variant">
            Assets <span aria-hidden="true">/</span> <span className="text-on-surface font-medium">{assetName}</span>
          </p>
        </div>

        <div className="inv-card p-5 md:p-7 flex flex-col xl:flex-row xl:items-start justify-between gap-6">
          <div className="flex items-start gap-4 min-w-0">
            <span className={`${ICON} w-14 h-14 bg-[rgba(226,223,255,0.7)] text-[#4f46e5]`}>
              <span aria-hidden="true" className="material-symbols-outlined text-[28px]">inventory_2</span>
            </span>
            <div className="flex flex-col gap-3 min-w-0">
              <h1 className="font-headline-lg text-headline-lg text-on-surface">{assetName}</h1>
              <div className="flex flex-wrap items-center gap-3">
                {savedSerial ? (
                  <>
                    <span className="inline-flex items-center gap-2 h-9 px-3 rounded-full bg-[#eef0f6] text-[14px] font-semibold text-on-surface">
                      <span className="w-1.5 h-1.5 rounded-full bg-on-surface-variant" aria-hidden="true" />
                      <span data-stitch-data-stitch-id="serialDisplay">{savedSerial}</span>
                    </span>
                    <button type="button" className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold flex items-center gap-2" aria-label="Copy serial" onClick={() => void form.copySerial()}>
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">content_copy</span>
                      Copy serial
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center h-9 px-3 rounded-full bg-[#ffedd5] text-[#c2410c] text-[14px] font-semibold">No serial yet</span>
                )}
              </div>
              <span className="inline-flex items-center gap-2 h-9 px-3 rounded-full bg-[#eef0f6] text-[14px] font-semibold text-on-surface w-fit">
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">{plate ? 'directions_car' : 'warehouse'}</span>
                {plate ? `${isInstalled ? 'Installed on' : 'At'} ${plate}` : locationName}
              </span>
              <p className="text-[14px] text-on-surface-variant">
                Status: <span className="text-on-surface font-semibold">{statusText}</span>
              </p>
            </div>
          </div>

          {!readOnly ? (
            <div className="grid grid-cols-2 md:flex md:flex-wrap gap-3 xl:max-w-[560px] xl:justify-end">
              <button type="button" className={WHITE} onClick={() => form.openMoveDialog()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">local_shipping</span>
                Move
              </button>
              <button type="button" className={WHITE} onClick={() => form.openRepairDialog()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">build</span>
                Send to repair
              </button>
              <button type="button" className={WHITE} onClick={() => form.openConditionDialog()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">warning</span>
                Change condition
              </button>
              <button
                type="button"
                className="h-12 px-5 rounded-[14px] !bg-white !border-[1.5px] !border-[#fda4af] !text-[#e11d48] text-[15px] font-semibold flex items-center justify-center gap-2"
                onClick={() => form.retireConfirmed()}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">archive</span>
                Retire
              </button>
            </div>
          ) : null}
        </div>

        {retireBox}

        {errorBox}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 md:gap-6">
          <div className="inv-card p-5 sm:p-6 flex flex-col justify-between gap-3 sm:gap-6 sm:min-h-[160px]">
            <div className="flex items-center justify-between">
              <span className="text-[15px] text-on-surface">Cost</span>
              <span className={`${ICON} bg-[rgba(226,223,255,0.7)] text-[#4f46e5]`}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">payments</span>
              </span>
            </div>
            <div>
              <p className="font-headline-md text-headline-md text-on-surface tabular-nums">{form.valueLabel}</p>
              {form.totalRepairCostJmd > 0 ? <p className="text-[13px] text-on-surface-variant mt-1">Total repairs: {form.totalRepairCostLabel}</p> : null}
            </div>
          </div>

          <div className="inv-card p-5 sm:p-6 flex flex-col justify-between gap-3 sm:gap-6 sm:min-h-[160px]">
            <div className="flex items-center justify-between">
              <span className="text-[15px] text-on-surface">Installed</span>
              <span className={`${ICON} bg-[#e0f2fe] text-[#0369a1]`}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">calendar_today</span>
              </span>
            </div>
            <p className="font-headline-md text-headline-md text-on-surface">{installedAt ? niceDay(installedAt) : '—'}</p>
          </div>

          <div className="inv-card p-6 flex flex-col gap-3">
            <label className="text-[15px] text-on-surface" htmlFor="asset-serial-input">Serial number</label>
            {!readOnly ? (
              <>
                <input id="asset-serial-input" type="text" className={FIELD} value={form.serial} onChange={(e) => form.setSerial(e.target.value)} aria-label="Serial number" data-testid="asset-serial-input" />
                <p className="text-[13px] text-on-surface-variant">From the device label</p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    className="h-11 px-4 rounded-[14px] bg-primary text-on-primary text-[14px] font-semibold disabled:opacity-50"
                    disabled={Boolean(form.saveSerialDisabledReason) || form.serial.trim() === savedSerial}
                    onClick={() => void form.saveSerial().catch(() => undefined)}
                  >
                    Save serial
                  </button>
                  {savedSerial && form.serial.trim() === savedSerial ? <span className="text-[13px] text-on-surface-variant">Saved</span> : null}
                </div>
              </>
            ) : (
              <p className="font-headline-md text-headline-md text-on-surface">{savedSerial || '—'}</p>
            )}
          </div>

          <div className="inv-card p-6 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[15px] text-on-surface">Next inspection</span>
              {dueText ? (
                <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[13px] font-semibold ${due != null && due < 0 ? 'bg-[#ffe4e6] text-[#e11d48]' : 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]'}`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                  {dueText}
                </span>
              ) : null}
            </div>
            <p className="font-headline-md text-headline-md text-on-surface">{niceDay(form.nextInspectionDueLabel)}</p>
            {!readOnly ? (
              <>
                <input type="date" className={FIELD} value={form.inspectionDueDate} onChange={(e) => form.setInspectionDueDate(e.target.value)} aria-label="Next check date" />
                <input type="text" className={FIELD} placeholder="Why is the check date changing?" value={form.inspectionNote} onChange={(e) => form.setInspectionNote(e.target.value)} aria-label="Reason for the new check date" />
                <button type="button" className="h-11 px-4 rounded-[14px] bg-primary text-on-primary text-[14px] font-semibold disabled:opacity-50" disabled={!form.inspectionNote.trim()} onClick={() => void form.saveNextInspection().catch(() => undefined)}>
                  Save check date
                </button>
                {!form.inspectionNote.trim() ? <p className="text-[13px] text-on-surface-variant">Add a note to change the check date.</p> : null}
              </>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 flex flex-col gap-4">
            <div className="inv-card p-5 md:p-7 flex flex-col gap-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="font-headline-md text-headline-md text-on-surface">History</h2>
                <div className="inv-tabs self-start" role="tablist" aria-label="Show history">
                  {filterTab('all', 'All', form.logCounts.all)}
                  {filterTab('incident', 'Notes', form.logCounts.incident)}
                  {filterTab('custody', 'Moves', form.logCounts.custody)}
                </div>
              </div>
              {historyRows}
            </div>

            {!readOnly ? (
              <div className="flex flex-col sm:flex-row gap-3">
                <input type="text" className={`${FIELD} flex-1`} placeholder="Add a note (inspection, cable check…)" value={form.incidentNote} onChange={(e) => form.setIncidentNote(e.target.value)} aria-label="Note" />
                <button type="button" className={`${WHITE} disabled:opacity-50`} disabled={!form.incidentNote.trim()} onClick={() => void form.addIncidentNote().catch(() => undefined)}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">edit</span>
                  Add note
                </button>
              </div>
            ) : null}
          </div>

          <div className="lg:col-span-4 flex flex-col gap-6">
            <div className="inv-card p-5 md:p-7 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="font-headline-md text-headline-md text-on-surface">Documents</h3>
                <span className="h-7 min-w-7 px-2.5 rounded-full bg-[#eef0f6] text-[13px] font-semibold flex items-center justify-center">{form.documents.length}</span>
              </div>
              {documentRows}
            </div>

            <div className="inv-card p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className={`${ICON} bg-[rgba(226,223,255,0.7)] text-[#4f46e5]`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{plate ? 'directions_car' : 'warehouse'}</span>
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] text-on-surface-variant">{plate ? 'Car' : 'Place'}</p>
                  <p className="text-[17px] font-semibold text-on-surface truncate">{plate || locationName}</p>
                </div>
              </div>
              {vehicleId ? (
                <button type="button" onClick={() => goToFleetPath(vehiclePath(vehicleId))} className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold flex items-center gap-1 shrink-0">
                  View car
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_forward</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

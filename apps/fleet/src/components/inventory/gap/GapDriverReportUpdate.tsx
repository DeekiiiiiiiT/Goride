/** Driver report drawer (Stitch "driver_report_update" desktop + phone). Real report + timeline (IV-11, IV-14, IV-15). */
import type { ReactNode } from 'react';
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapDrawerShell } from './GapDrawerShell';
import { useGapDriverReportUpdateForm } from './useGapDriverReportUpdateForm';
import { useInventoryShell } from '../InventoryShellContext';
import { useFleetTimezone, formatInFleetTz } from '../../../utils/timezoneDisplay';

const ISSUE_WORD: Record<string, string> = { missing: 'Missing', damaged: 'Broken', not_working: 'Not working' };
const KIND_WORD: Record<string, string> = {
  replacement_en_route: 'Replacement on the way',
  hub_collection_ready: 'Ready to collect at the hub',
  urgent_safety_item: 'Urgent safety item',
};

export function GapDriverReportUpdate(p: { reportId?: string | null; onClose?: () => void }) {
  const shell = useInventoryShell();
  const timezone = useFleetTimezone();
  const form = useGapDriverReportUpdateForm(p.reportId, p.onClose);
  const report = form.report;
  const when = (iso: unknown) =>
    iso ? formatInFleetTz(String(iso), timezone, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
  const reportRef = report ? String(report.report_no ?? String(report.id ?? '').slice(0, 8)) : '—';
  const itemLabel = report ? String(report.item_name ?? 'Kit item') : '—';
  const issue = report ? String(report.issue ?? 'missing') : 'missing';
  const plate = report ? String(report.license_plate || report.plate || 'the car') : '—';
  const status = report ? String(report.status ?? 'sent') : 'sent';
  const photos = Array.isArray(report?.photo_paths) ? (report!.photo_paths as unknown[]).map(String) : [];
  const hasGps = report?.gps_lat != null && report?.gps_lng != null;
  const steps: { key: string; label: string; at: unknown }[] = [
    { key: 'sent', label: 'Sent', at: report?.created_at },
    { key: 'seen', label: 'Seen', at: report?.seen_at },
    { key: 'fixed', label: 'Fixed', at: report?.fixed_at },
  ];
  const readOnly = shell.readOnly || form.isFixed;
  const chip = (on: boolean) =>
    `min-h-[48px] px-4 rounded-full border text-[15px] font-semibold flex items-center gap-2 disabled:opacity-50 ${on ? 'border-[#4f46e5] bg-[rgba(226,223,255,0.5)] text-[#4f46e5]' : 'border-[#e6e8f0] bg-white text-on-surface hover:bg-[#f6f7fb]'}`;
  const radio = (value: 'stock' | 'nostock', title: string, sub: ReactNode) => {
    const on = form.resolutionType === value;
    return (
      <label className={`flex items-start gap-4 p-4 rounded-[16px] border cursor-pointer ${on ? 'border-[#4f46e5] bg-[rgba(226,223,255,0.35)]' : 'border-[#e6e8f0] bg-white'}`}>
        <input checked={on} onChange={() => form.setResolutionType(value)} className="mt-1 w-5 h-5 accent-[#4f46e5]" name="resolution_type" type="radio" value={value} aria-label={title} />
        <span className="flex flex-col flex-1">
          <span className="text-[16px] font-semibold text-on-surface">{title}</span>
          <span className="text-[14px] text-on-surface-variant mt-0.5">{sub}</span>
        </span>
      </label>
    );
  };
  return (
    <GapDrawerShell onClose={p.onClose} ariaLabel="Driver report">
      <div className="fleet-inventory-stitch flex flex-col h-full min-h-0" id="report-drawer">
        <div className="px-5 md:px-8 pt-6 pb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="max-md:hidden text-[14px] text-on-surface-variant">Driver report</p>
            <h2 className="font-headline-lg text-headline-lg text-on-surface" id="drawer-title">Update reported item</h2>
          </div>
          <button type="button" onClick={p.onClose} aria-label="Close" className="w-11 h-11 rounded-[14px] bg-surface-container-lowest flex items-center justify-center shrink-0" id="btn-close-drawer">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>
        <GapSubmitError message={form.submit.error} />
        <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
          {!report ? (
            <div className="flex-1 px-5 md:px-8 py-6 flex flex-col items-start gap-4">
              <div className="w-full rounded-[20px] border border-[#e6e8f0] p-6 flex flex-col gap-2">
                <span className="w-11 h-11 rounded-full bg-[#f2f3f7] text-on-surface-variant flex items-center justify-center">
                  <span aria-hidden="true" className="material-symbols-outlined text-[22px]">search_off</span>
                </span>
                <p className="text-[17px] font-semibold text-on-surface">This report could not be found</p>
                <p className="text-[15px] text-on-surface-variant">It may have been fixed and closed already. Check Alerts for the latest.</p>
              </div>
              <button onClick={p.onClose} className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" id="btn-close-action" type="button">Close</button>
            </div>
          ) : (
            <>
              <div className="flex-1 min-h-0 overflow-y-auto px-5 md:px-8 pb-6 flex flex-col gap-6 max-md:gap-4">
                <div className="rounded-[20px] border border-[#e6e8f0] p-5 max-md:p-4 flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex flex-col gap-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[16px] font-semibold text-on-surface">Report {reportRef} · {itemLabel}</span>
                        <span className="h-7 px-2.5 rounded-full bg-[#ffe4e6] text-[#e11d48] text-[13px] font-semibold inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                          {ISSUE_WORD[issue] ?? issue}
                        </span>
                      </div>
                      <span className="text-[14px] text-on-surface-variant">{when(report.created_at)}</span>
                    </div>
                    <span className="inv-plate shrink-0">{plate}</span>
                  </div>
                  <div className="border-t border-[#eef0f6] pt-4 grid grid-cols-3 gap-3">
                    {steps.map((s) => {
                      const on = status === s.key;
                      return (
                        <div key={s.key} className="flex flex-col gap-0.5 min-w-0">
                          <span className={`flex items-center gap-2 text-[14px] font-semibold ${on ? 'text-[#4f46e5]' : 'text-on-surface'}`}>
                            <span className={`w-2 h-2 rounded-full ${on ? 'bg-[#4f46e5]' : 'bg-[#cbd5e1]'}`} aria-hidden="true" />
                            {s.label}
                          </span>
                          <span className="text-[13px] text-on-surface-variant pl-4">{s.at ? when(s.at) : '—'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-[20px] border border-[#c7d2fe] bg-[rgba(226,223,255,0.3)] p-5 max-md:p-4 flex flex-col gap-3 max-md:gap-1">
                  <span className="text-[14px] font-semibold text-[#4f46e5]">Driver&apos;s submission</span>
                  <p className="text-[16px] text-on-surface italic">{report.note ? `"${String(report.note)}"` : 'No note added.'}</p>
                  {photos.length || hasGps ? (
                    <div className="flex flex-wrap gap-2">
                      {photos.length ? (
                        <span className="h-9 px-3 rounded-full bg-white border border-[#e6e8f0] text-[14px] font-semibold inline-flex items-center gap-2">
                          <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-[#4f46e5]">photo_camera</span>
                          {photos.length} photo{photos.length === 1 ? '' : 's'} attached
                        </span>
                      ) : null}
                      {hasGps ? (
                        <span className="h-9 px-3 rounded-full bg-white border border-[#e6e8f0] text-[14px] font-semibold inline-flex items-center gap-2">
                          <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-[#4f46e5]">location_on</span>
                          GPS {Number(report.gps_lat).toFixed(4)}, {Number(report.gps_lng).toFixed(4)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[17px] font-semibold text-on-surface">Activity log</span>
                    <span className="h-7 px-2.5 rounded-full bg-[#f2f3f7] text-[13px] font-semibold inline-flex items-center">{form.updates.length + 1} event{form.updates.length === 0 ? '' : 's'}</span>
                  </div>
                  <div className="border-l-2 border-[#e6e8f0] pl-4 flex flex-col gap-3">
                    <p className="text-[15px] text-on-surface"><span className="font-semibold">Driver</span> · {when(report.created_at)}: Reported {itemLabel} {(ISSUE_WORD[issue] ?? issue).toLowerCase()}.</p>
                    {form.updates.map((u) => {
                      const byFleet = String(u.by_role ?? '') === 'fleet';
                      const kind = String(u.kind ?? '');
                      return (
                        <p key={String(u.id)} className="text-[15px] text-on-surface">
                          <span className="font-semibold">{byFleet ? 'Fleet' : 'Driver'}</span> · {when(u.created_at)}: {u.note ? String(u.note) : KIND_WORD[kind] ?? kind}
                        </p>
                      );
                    })}
                  </div>
                </div>

                {!readOnly ? (
                  <>
                    <div className="flex flex-col gap-3">
                      <span className="text-[17px] font-semibold text-on-surface">Quick replies</span>
                      <div className="flex flex-wrap gap-2" id="quick-choices-group">
                        <button type="button" onClick={() => void form.applyChip('replacement').catch(() => undefined)} disabled={form.submit.saving} className={chip(false)}>Replacement on the way</button>
                        <button type="button" onClick={() => void form.applyChip('hub-pickup').catch(() => undefined)} disabled={form.submit.saving} className={chip(false)}>Ready to collect at the hub</button>
                        <button type="button" onClick={() => void form.applyChip('urgent').catch(() => undefined)} disabled={form.submit.saving} className={chip(false)}>
                          <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-[#e11d48]">warning</span>
                          Urgent safety item
                        </button>
                      </div>
                      <p className="max-md:hidden text-[13px] text-on-surface-variant">A quick reply is sent to the driver straight away.</p>
                    </div>

                    <div className="flex flex-col gap-2">
                      <label className="text-[17px] font-semibold text-on-surface" htmlFor="driver-message-input">Message to the driver</label>
                      <textarea className="w-full min-h-[104px] px-4 py-3 rounded-[14px] text-[15px] resize-none" id="driver-message-input" rows={3} placeholder="For example: your new first-aid kit is on the way from Main store." value={form.driverMessage} onChange={(e) => form.setDriverMessage(e.target.value)} />
                      <span className="max-md:hidden text-[13px] text-on-surface-variant">Shown to the driver in the driver app.</span>
                    </div>

                    <div className="flex flex-col gap-3">
                      <span className="text-[17px] font-semibold text-on-surface">How was it fixed?</span>
                      <div aria-label="Resolution" className="flex flex-col gap-3" role="radiogroup">
                        {radio('stock', 'Mark fixed — issue from stock', <>Then opens Issue for <span className="font-semibold">{plate}</span> with {itemLabel} ticked.</>)}
                        {radio('nostock', 'Mark fixed — no stock used', 'The driver found the item, or it was fixed without the store.')}
                      </div>
                      <div className="flex items-center justify-between gap-4 pt-1">
                        <div className="flex flex-col">
                          <span className="text-[16px] font-semibold text-on-surface">Driver is responsible</span>
                          <span className="text-[14px] text-on-surface-variant">Recorded on this report.</span>
                        </div>
                        <button type="button" aria-checked={form.driverLiable} aria-label="Driver is responsible" onClick={() => form.setDriverLiable(!form.driverLiable)} className="min-h-[44px] flex items-center shrink-0" id="cost-deduction-toggle" role="switch">
                          <span className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${form.driverLiable ? 'bg-[#4f46e5]' : 'bg-[#e6e8f0]'}`}>
                            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${form.driverLiable ? 'translate-x-6' : 'translate-x-1'}`} />
                          </span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="rounded-[16px] bg-[#f6f7fb] px-4 py-3 text-[15px] text-on-surface-variant">{form.isFixed ? 'This report is fixed. Nothing more to do.' : 'You can view this report but not change it.'}</p>
                )}
              </div>

              <div className="px-5 md:px-8 py-4 border-t border-[#eef0f6] bg-white flex items-center justify-between gap-3">
                <button onClick={p.onClose} className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" id="btn-close-action" type="button">Close</button>
                {!readOnly ? (
                  <button type="button" disabled={!form.canSend || form.submit.saving} onClick={() => void form.sendUpdate().catch(() => undefined)} className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2 disabled:opacity-50" id="btn-send-update">
                    {form.submit.saving ? 'Sending…' : 'Send & mark fixed'}
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_forward</span>
                  </button>
                ) : null}
              </div>
            </>
          )}
        </GapLoadState>
      </div>
    </GapDrawerShell>
  );
}

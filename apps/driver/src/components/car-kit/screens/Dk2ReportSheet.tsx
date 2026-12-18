/** Ported from Stitch — do not simplify layout (audit §0.4). */
import { useEffect, useRef, useState } from 'react';

const ISSUE_OPTIONS = ['Damaged', 'Missing', 'Not working'] as const;
import type { DriverCarKitPayload } from '../../../services/driverInventoryApi';
import { carKitVehicleLabel } from '../carKitDisplay';

export function Dk2ReportSheet({
  kit,
  itemLabel,
  onClose,
  onSend,
  sending,
  sendError,
  offline,
}: {
  kit?: DriverCarKitPayload | null;
  itemLabel?: string | null;
  onClose?: () => void;
  onSend?: (payload: { issueType: string; notes: string; hasPhoto: boolean; photo?: File | null }) => void;
  sending?: boolean;
  sendError?: string | null;
  /** P1.4: no signal → the button says "Save on this phone". */
  offline?: boolean;
}) {
  const vehicleLabel = carKitVehicleLabel(kit);
  const problemItem = itemLabel?.trim() || 'Kit item';
  const [reportNotes, setReportNotes] = useState('');
  const [issueType, setIssueType] = useState<(typeof ISSUE_OPTIONS)[number]>('Not working');
  // P1.4: a real photo (kept on the phone until the report goes), not a tick box.
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hasPhoto = photo != null;
  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  return (
    <div className="driver-car-kit-stitch inventory-stitch-root">
      <div className="inventory-stitch-main"><div className="flex flex-col w-full relative">

      <div aria-hidden="true" className="px-gutter py-space-md opacity-40 pointer-events-none select-none">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-space-md mb-space-md shadow-sm">
      <div className="flex items-center justify-between mb-space-xs">
      <span className="font-headline-sm text-headline-sm text-slate-900 dark:text-white font-bold">Weekly Car Kit</span>
      <span className="font-label-code text-label-code text-emerald-700 dark:text-emerald-300 bg-emerald-100 font-bold px-space-xs py-0.5 rounded">4/5 Ready</span>
      </div>
      <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
      <div className="h-full bg-emerald-600 rounded-full w-4/5"></div>
      </div>
      </div>
      <div className="flex flex-col gap-space-sm">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-space-md rounded-xl flex items-center justify-between shadow-sm">
      <div className="flex items-center gap-space-sm">
      <span className="material-symbols-outlined text-emerald-600">tire_repair</span>
      <span className="font-body-md text-body-md text-slate-800 dark:text-slate-100 font-medium">Jack & Spare Tire</span>
      </div>
      <span className="material-symbols-outlined text-emerald-600" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
      </div>
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-space-md rounded-xl flex items-center justify-between shadow-sm">
      <div className="flex items-center gap-space-sm">
      <span className="material-symbols-outlined text-emerald-600">medical_services</span>
      <span className="font-body-md text-body-md text-slate-800 dark:text-slate-100 font-medium">First Aid Box</span>
      </div>
      <span className="material-symbols-outlined text-emerald-600" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
      </div>
      <div className="bg-white dark:bg-slate-900 border border-rose-300 p-space-md rounded-xl flex items-center justify-between shadow-sm">
      <div className="flex items-center gap-space-sm">
      <span className="material-symbols-outlined text-emerald-600">videocam</span>
      <span className="font-body-md text-body-md text-slate-800 dark:text-slate-100 font-medium">Kit item</span>
      </div>
      <span className="material-symbols-outlined text-rose-600">error</span>
      </div>
      </div>
      </div>

      <div className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-sm transition-opacity duration-300" id="modalBackdrop"></div>

      <div className="fixed inset-x-0 bottom-0 z-50 flex flex-col max-h-[92vh] bg-white dark:bg-slate-900 rounded-t-[28px] shadow-2xl transition-transform duration-300 ease-out transform translate-y-0 overflow-hidden border-t border-slate-200 dark:border-slate-700" id="bottomSheet">

      <div className="w-full flex items-center justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing touch-none select-none" id="sheetHandle">
      <div className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600"></div>
      </div>

      <div className="px-gutter pt-2 pb-3 flex items-start justify-between flex-shrink-0 border-b border-slate-100 dark:border-slate-800">
      <div className="flex flex-col min-w-0 pr-space-xs">
      <h2 className="font-headline-md text-[20px] font-bold text-slate-900 dark:text-white tracking-tight leading-tight truncate">Report a problem · {problemItem}</h2>
      <div className="flex items-center gap-2 mt-1.5">
      <span className="inline-flex items-center gap-1 font-label-code text-[12px] font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md uppercase tracking-wider">
      <span className="material-symbols-outlined text-[14px] text-slate-500 dark:text-slate-400">directions_car</span>
      {vehicleLabel}
      </span>
      </div>
      </div>
      <button type="button" aria-label="Close dialog" className="w-10 h-10 -mr-1 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 hover:text-slate-900 transition-colors flex-shrink-0" id="closeModalBtn" onClick={() => onClose?.()}>
      <span className="material-symbols-outlined text-[22px]">close</span>
      </button>
      </div>

      <div className="px-gutter py-4 flex-1 overflow-y-auto space-y-5 overscroll-contain">

      <div>
      <label className="block font-body-sm text-sm font-bold text-slate-900 dark:text-white mb-2">
                  Select issue type <span className="text-rose-600">*</span>
      </label>
      <div aria-label="Issue type" className="grid grid-cols-3 gap-2" role="radiogroup">

      <button type="button" aria-checked={issueType === 'Damaged'} className={issueType === 'Damaged' ? 'issue-chip h-12 min-h-[48px] px-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 font-bold text-sm flex items-center justify-center gap-1.5 transition-all shadow-sm ring-1 ring-emerald-600/20 active:scale-[0.98]' : 'issue-chip h-12 min-h-[48px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-semibold text-sm flex items-center justify-center gap-1.5 transition-all hover:bg-slate-100 active:scale-[0.98]'} data-option="Damaged" role="radio" onClick={() => setIssueType('Damaged')}>
      <span className="material-symbols-outlined text-[18px] text-slate-500 dark:text-slate-400">broken_image</span>
      <span className="truncate">Damaged</span>
      </button>

      <button type="button" aria-checked={issueType === 'Missing'} className={issueType === 'Missing' ? 'issue-chip h-12 min-h-[48px] px-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 font-bold text-sm flex items-center justify-center gap-1.5 transition-all shadow-sm ring-1 ring-emerald-600/20 active:scale-[0.98]' : 'issue-chip h-12 min-h-[48px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-semibold text-sm flex items-center justify-center gap-1.5 transition-all hover:bg-slate-100 active:scale-[0.98]'} data-option="Missing" role="radio" onClick={() => setIssueType('Missing')}>
      <span className="material-symbols-outlined text-[18px] text-slate-500 dark:text-slate-400">inventory_2</span>
      <span className="truncate">Missing</span>
      </button>

      <button type="button" aria-checked={issueType === 'Not working'} className={issueType === 'Not working' ? 'issue-chip h-12 min-h-[48px] px-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 font-bold text-sm flex items-center justify-center gap-1.5 transition-all shadow-sm ring-1 ring-emerald-600/20 active:scale-[0.98]' : 'issue-chip h-12 min-h-[48px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-semibold text-sm flex items-center justify-center gap-1.5 transition-all hover:bg-slate-100 active:scale-[0.98]'} data-option="Not working" role="radio" onClick={() => setIssueType('Not working')}>
      <span className="material-symbols-outlined text-[18px] text-emerald-600 font-bold">check</span>
      <span className="truncate">Not working</span>
      </button>
      </div>
      </div>

      <div className="flex flex-col gap-1.5">
      <label className="font-body-sm text-sm font-bold text-slate-900 dark:text-white">
                Photo proof <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
              </label>
      <div className="relative w-full rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-600 bg-slate-50/70 p-3 sm:p-4">
      {hasPhoto ? (
      <div className="flex items-center gap-3.5">
      {preview ? <img src={preview} alt="Your photo" className="w-20 h-20 rounded-xl border border-slate-200 dark:border-slate-700 object-cover shrink-0" /> : null}
      <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">Photo ready</span>
      <button type="button" className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-600 px-3 text-sm font-semibold text-slate-700 dark:text-slate-200 w-fit" onClick={() => fileRef.current?.click()}>Change photo</button>
      </div>
      </div>
      ) : (
      <button type="button" className="w-full flex flex-col items-center gap-2 py-4 text-slate-600 dark:text-slate-300" onClick={() => fileRef.current?.click()}>
      <span className="material-symbols-outlined text-[32px] text-slate-400">add_a_photo</span>
      <span className="text-sm font-semibold">Attach photo</span>
      </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        data-testid="kit-report-photo"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setPhoto(f);
          e.target.value = '';
        }}
      />
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1 pl-0.5">
      <span className="material-symbols-outlined text-[15px] text-emerald-600">verified</span>
                A photo helps the fleet fix it faster.
              </p>
      </div>

      <div className="flex flex-col gap-1.5">
      <label className="font-body-sm text-sm font-bold text-slate-900 dark:text-white" htmlFor="reportNotes">
                What happened? <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
      </label>
      <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-600 focus-within:border-emerald-600 transition-all">
      <textarea className="w-full bg-transparent font-body-md text-sm sm:text-base text-slate-900 dark:text-white placeholder:text-slate-400 resize-none focus:outline-none" id="reportNotes" placeholder="e.g. Screen flickers when the car starts" rows={3} value={reportNotes} onChange={(e) => setReportNotes(e.target.value)} />
      </div>
      </div>

      <div className="bg-slate-100 dark:bg-slate-800 border border-slate-200/80 p-3.5 rounded-xl flex items-start gap-2.5">
      <span className="material-symbols-outlined text-emerald-700 dark:text-emerald-300 text-[20px] flex-shrink-0 mt-0.5">info</span>
      <p className="font-body-sm text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-snug">
                A report alerts the fleet manager to review. It doesn't change your weekly checklist until reviewed.
              </p>
      </div>

      <div className="pt-2 space-y-2.5 pb-2">
      {sendError ? (
      <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">{sendError}</p>
      ) : null}

      <button type="button" className="w-full h-[52px] min-h-[50px] rounded-xl bg-emerald-600 text-white font-label-button text-base font-semibold shadow-md hover:bg-emerald-700 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:pointer-events-none" id="submitReportBtn" data-car-kit-self disabled={sending} onClick={() => onSend?.({ issueType, notes: reportNotes, hasPhoto, photo })}>
      <span className={`material-symbols-outlined text-[20px]${sending ? ' animate-spin' : ''}`}>{sending ? 'progress_activity' : 'send'}</span>
      <span>{sending ? 'Saving…' : offline ? 'Save on this phone' : 'Send report'}</span>
      </button>
      </div>
      </div>
      </div>
      </div>
      </div>
    </div>
  );
}

/** Snooze one alert (Stitch "Snooze alert" desktop + "snooze_alert_phone_loaded"). */
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useGapAlertSnoozePopover, type SnoozeDurationKey } from '../gap/useGapAlertSnoozePopover';

function untilDate(days: number): string {
  return new Date(Date.now() + days * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function customDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
  if (!m) return '';
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const CHOICES: { key: SnoozeDurationKey; label: string; days: number }[] = [
  { key: '1d', label: '1 day', days: 1 },
  { key: '3d', label: '3 days', days: 3 },
  { key: '7d', label: '1 week', days: 7 },
];

export function InAlertSnoozeDialog({ alertId, title, subtitle, onClose }: { alertId: string; title: string; subtitle?: string; onClose: () => void }) {
  const p = useGapAlertSnoozePopover(alertId, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const comesBack =
    p.duration === 'custom' ? customDate(p.customUntil) : untilDate(CHOICES.find((c) => c.key === p.duration)?.days ?? 3);
  const buttonLabel = p.duration === 'custom' ? (comesBack ? `Snooze until ${comesBack}` : 'Snooze') : `Snooze for ${p.durationLabel}`;
  const canSave = p.canSnooze && (p.duration !== 'custom' || Boolean(p.customUntil.trim()));
  const today = new Date();
  const minDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const option = (key: SnoozeDurationKey, label: ReactNode) => {
    const on = p.duration === key;
    return (
      <label
        key={key}
        className={`flex items-center justify-between gap-3 min-h-[56px] px-5 rounded-[16px] border cursor-pointer text-[16px] ${on ? 'border-[#a5b4fc] bg-[rgba(226,223,255,0.45)]' : 'border-[#e6e8f0] bg-white'}`}
      >
        <span className="flex items-center gap-3 text-on-surface">{label}</span>
        <input type="radio" name="snooze-duration" className="w-5 h-5 accent-[#4f46e5]" checked={on} onChange={() => p.setDuration(key)} />
      </label>
    );
  };

  return createPortal(
    <div className="fleet-inventory-stitch fixed inset-0 z-[130] flex items-end md:items-center justify-center md:p-6" role="presentation" onClick={onClose}>
      <div className="absolute inset-0 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]" aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Snooze alert"
        className="relative w-full md:max-w-xl max-h-[92vh] overflow-y-auto bg-white rounded-t-[28px] md:rounded-[28px] shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)] p-6 md:p-8 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <span className="w-11 h-11 rounded-full bg-[rgba(226,223,255,0.7)] text-[#4f46e5] flex items-center justify-center shrink-0">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">schedule</span>
          </span>
          <div className="flex-1 min-w-0">
            <h3 className="font-headline-md text-headline-md text-on-surface">Snooze alert</h3>
            <p className="text-[14px] text-on-surface-variant mt-1">{title}{subtitle ? ` · ${subtitle}` : ''}</p>
          </div>
          <button type="button" aria-label="Close" className="w-11 h-11 -mr-2 -mt-1 rounded-full hover:bg-[#f2f3f7] flex items-center justify-center shrink-0" onClick={onClose}>
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>

        <div className="flex flex-col gap-3" role="radiogroup" aria-label="How long">
          {CHOICES.map((c) => option(c.key, <>{c.label} · Until {untilDate(c.days)}</>))}
          {option(
            'custom',
            <>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">calendar_today</span>
              Until a date…
            </>,
          )}
          {p.duration === 'custom' ? (
            <input type="date" aria-label="Snooze until" min={minDate} className="w-full h-12 px-4 rounded-[14px] text-[15px]" value={p.customUntil} onChange={(e) => p.setCustomUntil(e.target.value)} />
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-[15px] font-semibold text-on-surface" htmlFor="snooze-reason">
            Reason <span className="text-[#e11d48]">*</span>
          </label>
          <textarea id="snooze-reason" className="w-full min-h-[112px] px-4 py-3 rounded-[14px] text-[15px] resize-none" placeholder="For example: replacement already ordered" value={p.reason} onChange={(e) => p.setReason(e.target.value)} />
          <p className="text-[13px] text-on-surface-variant">Snoozed alerts still count stock{comesBack ? ` and come back on ${comesBack}` : ''}.</p>
        </div>

        {p.submit.error ? <div className="rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] px-4 py-3 text-[14px]" role="alert">{p.submit.error}</div> : null}

        <div className="flex flex-col-reverse md:flex-row md:justify-end gap-3">
          <button type="button" className="h-12 px-6 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="h-12 px-6 rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
            disabled={!canSave || p.submit.saving}
            data-testid="snooze-alert-save"
            onClick={() => void p.snooze().catch(() => undefined)}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">schedule</span>
            {buttonLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

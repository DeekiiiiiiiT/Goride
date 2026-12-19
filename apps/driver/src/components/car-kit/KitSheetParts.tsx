// Section 06: parts shared by the car kit sheets (Stitch P2 report_a_kit_problem / report_a_car_problem /
// update_your_report): choice chips, an optional photo row and a note box, in the Cockpit look.
import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, Circle, CircleCheck } from 'lucide-react';

/** Wrapping pill choices (radio group), a tick on the chosen one. */
export function ChoiceChips<T extends string>({
  label,
  options,
  value,
  onChange,
  tip,
}: {
  label: string;
  options: readonly T[];
  value: T | '' | null;
  onChange: (v: T) => void;
  tip?: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-1">
        <p className="text-[16px] font-medium ck-text">{label}</p>
        {tip}
      </div>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value === o;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={on}
              data-option={o}
              onClick={() => onChange(o)}
              className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-5 text-[16px] ${
                on
                  ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] font-medium ck-accent'
                  : 'border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text'
              }`}
            >
              {on ? <Check className="h-4 w-4" aria-hidden /> : null}
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Full-width choice rows with a round tick (Update your report, Who paid the shop?). */
export function ChoiceRows<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | '' | null;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-option={o.value}
            onClick={() => onChange(o.value)}
            className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border px-5 text-left text-[16px] ${
              on ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] font-medium ck-accent' : 'border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text'
            }`}
          >
            {o.label}
            {on ? <CircleCheck className="h-6 w-6 shrink-0" aria-hidden /> : <Circle className="h-6 w-6 shrink-0 ck-muted" aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

export const KIT_TEXTAREA =
  'w-full resize-none rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3 text-[16px] ck-text placeholder:text-[var(--ck-helper)] focus:border-[var(--ck-mint)] focus:outline-none';

/** "Add a photo (optional)": a camera tile; with a photo, its thumbnail and Change. */
export function PhotoRow({
  label = 'Add a photo (optional)',
  photo,
  onPick,
  inputTestId,
}: {
  label?: string;
  photo: File | null;
  onPick: (f: File) => void;
  inputTestId?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="flex min-h-[64px] w-full items-center gap-4 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-3 text-left"
      >
        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--ck-raised-border)]">
          {preview ? <img src={preview} alt="Your photo" className="h-full w-full object-cover" /> : <Camera className="h-5 w-5 ck-muted" aria-hidden />}
        </span>
        <span className="flex-1 text-[16px] ck-text">{photo ? 'Photo added' : label}</span>
        {photo ? <span className="pr-2 text-[14px] font-medium ck-accent">Change</span> : null}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        data-testid={inputTestId}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = '';
        }}
      />
    </>
  );
}

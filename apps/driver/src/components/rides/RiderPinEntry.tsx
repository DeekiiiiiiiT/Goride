import React, { useCallback, useEffect, useRef, useState } from 'react';

type Props = {
  /** The form id the sticky "Verify PIN and start trip" button submits. */
  formId: string;
  onSubmit: (pin: string) => Promise<void>;
  error?: string | null;
  disabled?: boolean;
  /** Tells the page when all 4 digits are in, and while it is checking. */
  onStateChange?: (s: { complete: boolean; submitting: boolean }) => void;
};

/** Stitch enter_rider_s_pin_ignition_keypad_hud: four big boxes; the phone's number pad types. */
export function RiderPinEntry({ formId, onSubmit, error, disabled = false, onStateChange }: Props) {
  const [pin, setPin] = useState(['', '', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const inputRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  useEffect(() => {
    const t = window.setTimeout(() => inputRefs[0].current?.focus(), 150);
    return () => clearTimeout(t);
  }, []);

  const complete = pin.every((d) => d !== '');
  useEffect(() => {
    onStateChange?.({ complete, submitting });
  }, [complete, submitting, onStateChange]);

  const handleInputChange = useCallback(
    (index: number, value: string) => {
      const digit = value.replace(/\D/g, '').slice(-1);
      if (value !== '' && digit === '') return;
      const next = [...pin];
      next[index] = digit;
      setPin(next);
      if (digit && index < 3) inputRefs[index + 1].current?.focus();
    },
    [pin],
  );

  const handleKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent) => {
      if (e.key === 'Backspace' && !pin[index] && index > 0) inputRefs[index - 1].current?.focus();
    },
    [pin],
  );

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (pasted.length === 4) {
      setPin(pasted.split(''));
      inputRefs[3].current?.focus();
    }
  }, []);

  return (
    <form
      id={formId}
      onSubmit={(e) => {
        e.preventDefault();
        const code = pin.join('');
        if (code.length !== 4 || disabled || submitting) return;
        setSubmitting(true);
        void onSubmit(code)
          .catch(() => undefined)
          .finally(() => setSubmitting(false));
      }}
    >
      <div className="flex justify-between gap-3">
        {pin.map((digit, i) => (
          <input
            key={i}
            ref={inputRefs[i]}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={1}
            value={digit}
            onChange={(e) => handleInputChange(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={handlePaste}
            disabled={disabled || submitting}
            aria-invalid={Boolean(error)}
            className="ck-num h-16 w-full min-w-0 rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] text-center text-[28px] font-bold ck-text outline-none transition-colors focus:border-[var(--ck-mint)] focus:shadow-[0_0_14px_rgba(133,248,196,0.35)] disabled:opacity-50 touch-manipulation"
            aria-label={`PIN digit ${i + 1}`}
          />
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-center text-sm font-medium text-[var(--ck-danger)]">
          {error}
        </p>
      ) : null}
    </form>
  );
}

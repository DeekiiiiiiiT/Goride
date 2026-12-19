import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, type LucideIcon } from 'lucide-react';

/**
 * Cockpit "are you sure" card (Stitch cancel_current_trip / discard_this_trip): warning ring,
 * one question, what happens as short rows, red confirm on top, keep below. No Radix here on
 * purpose: the live trip timer and GPS freeze under a focus-trap library (see CancelTripDialog).
 * Escape keeps; focus starts on the keep button and goes back to the opener.
 */
export function CockpitConfirm({
  open,
  title,
  rows,
  confirmLabel,
  keepLabel,
  onConfirm,
  onKeep,
  layer = 120,
}: {
  open: boolean;
  title: string;
  rows: { icon: LucideIcon; label: string; tone?: 'danger' | 'mint' }[];
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
  onKeep: () => void;
  layer?: number;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const onKeepRef = useRef(onKeep);
  onKeepRef.current = onKeep;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    keepRef.current?.focus();
    // Capture + stop: this card sits on top, so Escape must not also reach the sheet under it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onKeepRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      opener?.focus?.();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center p-6" style={{ zIndex: layer }} role="presentation">
      <button type="button" tabIndex={-1} aria-label={keepLabel} className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onKeep} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ck-confirm-title"
        className="ck-canvas relative w-full max-w-sm rounded-3xl border border-[var(--ck-glass-border)] p-6 text-center shadow-2xl"
      >
        <span
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-[var(--ck-gold)] ck-gold"
          style={{ background: 'color-mix(in srgb, var(--ck-gold) 12%, transparent)' }}
          aria-hidden
        >
          <AlertTriangle className="h-6 w-6" />
        </span>
        <h2 id="ck-confirm-title" className="ck-head mt-4 text-[24px] font-bold ck-text">
          {title}
        </h2>
        <ul className="mt-4 divide-y divide-[var(--ck-glass-border)] rounded-2xl border border-[var(--ck-glass-border)] text-left">
          {rows.map(({ icon: Icon, label, tone }) => (
            <li key={label} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-[15px] ck-text">
              {label}
              <Icon className={`h-5 w-5 shrink-0 ${tone === 'danger' ? 'text-[var(--ck-danger)]' : 'ck-accent'}`} aria-hidden />
            </li>
          ))}
        </ul>
        <div className="mt-5 space-y-3">
          <button type="button" onClick={onConfirm} className="ck-btn ck-btn-danger w-full">
            {confirmLabel}
          </button>
          <button ref={keepRef} type="button" onClick={onKeep} className="ck-btn ck-btn-secondary w-full">
            {keepLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

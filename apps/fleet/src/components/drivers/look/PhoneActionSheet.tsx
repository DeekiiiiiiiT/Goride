/**
 * Phone action sheet: the phone part that replaces a desktop dropdown menu. Slides up from the
 * bottom, big 60px rows with a tinted icon, a Cancel button at the foot. Same look as the Drivers
 * list row sheet, so every "⋯" on a phone opens the same kind of sheet.
 */
import * as React from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../ui/sheet';

export const PHONE_SHEET_CLS =
  'rfd rfd-dialog max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 !bg-[var(--rfd-card)] !px-6 !pb-[max(24px,env(safe-area-inset-bottom,0px))] !pt-3';

export type PhoneSheetAction = {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** Tile colour behind the icon, e.g. "bg-indigo-100 text-indigo-600". */
  tint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Starts a new group with a thin line above it (and an optional small heading). */
  groupStart?: string | true;
  onSelect: () => void;
};

export function SheetGrabber() {
  return <span className="mx-auto mb-5 block h-1.5 w-10 rounded-full bg-[var(--rfd-border)]" aria-hidden="true" />;
}

export function PhoneActionSheet({
  open,
  onOpenChange,
  title,
  description,
  actions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  actions: PhoneSheetAction[];
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideCloseButton className={PHONE_SHEET_CLS} onOpenAutoFocus={(e) => e.preventDefault()}>
        <SheetGrabber />
        <SheetTitle className="!text-[22px] !text-[var(--rfd-ink)]">{title}</SheetTitle>
        <SheetDescription className="sr-only">{description || `Actions for ${title}`}</SheetDescription>
        <ul className="mt-3">
          {actions.map((a) => (
            <li
              key={a.key}
              className={a.groupStart ? 'mt-2 border-t border-[var(--rfd-line)] pt-2' : undefined}
            >
              {typeof a.groupStart === 'string' ? (
                <p className="px-1 pb-1 pt-1 text-[13px] font-medium text-[var(--rfd-muted)]">{a.groupStart}</p>
              ) : null}
              <button
                type="button"
                disabled={a.disabled}
                className={`flex min-h-[60px] w-full items-center gap-4 rounded-xl text-left text-[17px] disabled:opacity-50 ${
                  a.danger ? 'font-semibold text-rose-600 hover:bg-rose-50' : 'text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]'
                }`}
                onClick={() => {
                  onOpenChange(false);
                  a.onSelect();
                }}
              >
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                    a.tint || (a.danger ? 'bg-rose-100 text-rose-600' : 'bg-slate-100 text-slate-600')
                  }`}
                  aria-hidden="true"
                >
                  {a.icon}
                </span>
                {a.label}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="rfd-btn rfd-btn-secondary mt-4 w-full" onClick={() => onOpenChange(false)}>
          Cancel
        </button>
      </SheetContent>
    </Sheet>
  );
}

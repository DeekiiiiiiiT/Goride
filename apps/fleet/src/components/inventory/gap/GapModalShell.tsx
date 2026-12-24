import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function GapModalShell({
  children,
  onClose,
  ariaLabel,
  wide,
}: {
  children: ReactNode;
  onClose?: () => void;
  ariaLabel?: string;
  /** Wider frame for two-column screens (Opening balances). */
  wide?: boolean;
}) {
  return createPortal(
    <div className="fleet-inventory-stitch fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px] p-0 md:p-6">
      <div
        role="dialog"
        aria-label={ariaLabel ?? 'Inventory'}
        className={`relative flex max-h-[92vh] max-md:[--safe-b:0px] w-full ${wide ? 'max-w-6xl' : 'max-w-4xl'} flex-col overflow-hidden rounded-t-[28px] md:rounded-[28px] bg-white shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)]`}
      >
        {onClose ? (
          <button
            type="button"
            aria-label="Close"
            className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-[14px] bg-surface-container-lowest text-on-surface"
            onClick={onClose}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8">
          {children}
        </div>
        <div aria-hidden className="h-[var(--phone-b)] shrink-0 md:hidden" />
      </div>
    </div>,
    document.body,
  );
}

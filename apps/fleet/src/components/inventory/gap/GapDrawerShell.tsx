import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Right-hand drawer over one dimmed backdrop (Stitch item editor pattern). */
export function GapDrawerShell({
  children,
  onClose,
  ariaLabel,
}: {
  children: ReactNode;
  onClose?: () => void;
  ariaLabel?: string;
}) {
  return createPortal(
    <div className="fleet-inventory-stitch fixed inset-0 z-[60] flex justify-end">
      <button
        type="button"
        aria-label="Close"
        className="!min-h-0 absolute inset-0 !bg-[rgba(15,23,42,0.45)] !border-0 !rounded-none backdrop-blur-[2px]"
        onClick={() => onClose?.()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? 'Inventory'}
        className="relative z-10 flex h-full max-md:pt-[var(--safe-t)] max-md:[--safe-b:0px] w-full md:max-w-[580px] min-h-0 flex-col bg-white md:rounded-l-[28px] overflow-hidden shadow-[0_20px_60px_-20px_rgba(15,23,42,0.45)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {children}
        <div aria-hidden className="h-[var(--phone-b)] shrink-0 bg-white md:hidden" />
      </div>
    </div>,
    document.body,
  );
}

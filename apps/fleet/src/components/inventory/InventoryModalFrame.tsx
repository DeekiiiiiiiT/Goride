import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useInventoryShell } from './InventoryShellContext';

/** Fixed overlay wrapper for IN3–IN16 modals (Stitch dialog chrome). */
export function InventoryModalFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const shell = useInventoryShell();
  return createPortal(
    <div
      className="fleet-inventory-stitch fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px] p-4 md:p-6"
      role="presentation"
      onClick={() => shell.closeModal()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') shell.closeModal();
      }}
    >
      <div
        className={`relative w-full ${wide ? 'max-w-[1360px]' : 'max-w-[960px]'} my-space-lg`}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useInventoryShell } from './InventoryShellContext';

/** Fixed overlay wrapper for IN3–IN16 modals (Stitch dialog chrome). */
export function InventoryModalFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const shell = useInventoryShell();
  return createPortal(
    <div
      className="fleet-inventory-stitch fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px] max-md:items-end max-md:overflow-hidden md:p-6"
      role="presentation"
      onClick={() => shell.closeModal()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') shell.closeModal();
      }}
    >
      <div
        className={`relative w-full ${wide ? 'max-w-[1360px]' : 'max-w-[960px]'} md:my-space-lg max-md:flex max-md:max-h-[calc(100dvh-var(--safe-t)-16px)] max-md:flex-col max-md:overflow-hidden max-md:rounded-t-[28px] max-md:bg-white max-md:[--safe-b:0px]`}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          // A list or menu open inside takes the first Escape for itself.
          if (e.key === 'Escape' && !e.defaultPrevented) shell.closeModal();
        }}
      >
        {/* Phone: a sheet from the bottom; its inside scrolls above solid room for the phone's own buttons. */}
        <div className="max-md:min-h-0 max-md:flex-1 max-md:overflow-y-auto max-md:[&>*]:!mx-0 max-md:[&>*]:!max-w-none max-md:[&>*]:!px-0 max-md:[&>*>*]:!max-h-none max-md:[&>*>*]:!rounded-none max-md:[&>*>*]:!shadow-none">{children}</div>
        <div aria-hidden className="h-[var(--phone-b)] shrink-0 md:hidden" />
      </div>
    </div>,
    document.body,
  );
}

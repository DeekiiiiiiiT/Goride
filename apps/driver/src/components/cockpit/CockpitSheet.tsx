import React from 'react';
import { Drawer as DrawerPrimitive } from 'vaul';
import { X } from 'lucide-react';
import { Drawer, DrawerOverlay, DrawerPortal } from '@roam/ui';

/**
 * Cockpit bottom sheet (Stitch: handle, big title, round Close, glass body, sticky buttons).
 * Built on the vaul drawer, so it already traps focus, closes on Escape and swipe-down, and
 * gives focus back to what opened it. `dismissible={false}` while saving keeps it open.
 */
export function CockpitSheet({
  open,
  onOpenChange,
  title,
  children,
  footer,
  dismissible = true,
  tall = false,
  layer = 60,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  /** Sticky buttons at the bottom (primary last, nearest the thumb). */
  footer?: React.ReactNode;
  dismissible?: boolean;
  /** Use most of the screen (lists, trip details). */
  tall?: boolean;
  /** z-index: 60 over pages; trip screens (z 150–210) pass a higher one. */
  layer?: number;
}) {
  return (
    <Drawer open={open} onOpenChange={(o) => (dismissible || o ? onOpenChange(o) : undefined)} dismissible={dismissible} autoFocus>
      <DrawerPortal>
        <DrawerOverlay className="fixed inset-0 bg-black/55 backdrop-blur-sm" style={{ zIndex: layer }} />
        <DrawerPrimitive.Content
          aria-describedby={undefined}
          className={`ck-canvas fixed inset-x-0 bottom-0 mx-auto flex w-full max-w-lg flex-col rounded-t-3xl border-t border-[var(--ck-glass-border)] outline-none ${
            tall ? 'max-h-[92dvh]' : 'max-h-[88dvh]'
          }`}
          style={{ zIndex: layer, paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
          <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-3">
            <DrawerPrimitive.Title className="ck-head text-[24px] font-bold leading-tight ck-text">{title}</DrawerPrimitive.Title>
            <button
              type="button"
              disabled={!dismissible}
              onClick={() => onOpenChange(false)}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-text hover:bg-[var(--ck-raised)] disabled:opacity-40"
              aria-label="Close"
            >
              <X className="h-6 w-6" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer ? <div className="shrink-0 space-y-3 border-t border-[var(--ck-glass-border)] px-5 py-4">{footer}</div> : null}
        </DrawerPrimitive.Content>
      </DrawerPortal>
    </Drawer>
  );
}

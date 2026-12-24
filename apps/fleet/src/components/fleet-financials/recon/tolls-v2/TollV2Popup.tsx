import React from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../../ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../../ui/sheet';
import { useIsMobile } from '../../../ui/use-mobile';
import { cn } from '../../../ui/utils';
import { headingFont } from '../../../settings/settingsLook';

const widths = { sm: 'sm:max-w-[480px]', md: 'sm:max-w-[600px]', lg: 'sm:max-w-[760px]' } as const;

/**
 * Tolls pop-up (Stitch "pop up" on desktop, "bottom sheet" on phone): title, optional icon tile, 44px ×,
 * body, and a footer whose main button sits right on desktop and full width at the bottom on phones.
 */
export function TollV2Popup({
  open,
  onOpenChange,
  title,
  description,
  icon,
  children,
  footer,
  width = 'sm',
  testId,
  dismissable = true,
  closeLabel = 'Close',
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  width?: keyof typeof widths;
  testId?: string;
  /** False keeps the pop-up open on outside click / Escape (a required answer). */
  dismissable?: boolean;
  /** Name of the × button (change it when a footer button is also called Close). */
  closeLabel?: string;
  /** While a save runs the pop-up cannot be closed (×, outside click, Escape). */
  busy?: boolean;
}) {
  const phone = useIsMobile();
  const change = (o: boolean) => {
    if (!o && busy) return;
    onOpenChange(o);
  };
  const Title = phone ? SheetTitle : DialogTitle;
  const Desc = phone ? SheetDescription : DialogDescription;
  const head = (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon ? (
          <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#eef2ff] text-[#4f46e5] dark:bg-indigo-950/50 dark:text-indigo-300">
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <Title className="!text-[20px] !font-bold !leading-7 !text-[#0b1026] dark:!text-slate-50 md:!text-[22px]" style={headingFont}>
            {title}
          </Title>
          <Desc className={cn('mt-1 !text-[15px] !leading-[22px] !text-[#475569] dark:!text-slate-300', !description && 'sr-only')}>
            {description || title}
          </Desc>
        </div>
      </div>
      <button
        type="button"
        aria-label={closeLabel}
        onClick={() => change(false)}
        disabled={busy}
        className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 max-md:h-12 max-md:w-12 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
  const guard = dismissable && !busy ? {} : { onInteractOutside: (e: Event) => e.preventDefault(), onEscapeKeyDown: (e: KeyboardEvent) => e.preventDefault() };

  if (phone) {
    return (
      <Sheet open={open} onOpenChange={change}>
        <SheetContent
          side="bottom"
          hideCloseButton
          data-testid={testId}
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 bg-white !px-5 !pb-[max(24px,var(--safe-b))] !pt-3 dark:bg-slate-900"
          onOpenAutoFocus={(e) => e.preventDefault()}
          {...guard}
        >
          <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full bg-[#d7dbe8]" />
          {head}
          {children ? <div className="mt-5 space-y-4">{children}</div> : null}
          {footer ? <div className="mt-6 flex flex-col-reverse gap-3 [&>*]:w-full">{footer}</div> : null}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        hideCloseButton
        data-testid={testId}
        className={cn('max-h-[90dvh] gap-0 overflow-y-auto rounded-[28px] border-0 bg-white p-7 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] dark:bg-slate-900', widths[width])}
        {...guard}
      >
        {head}
        {children ? <div className="mt-6 space-y-4">{children}</div> : null}
        {footer ? <div className="mt-6 flex flex-wrap justify-end gap-3">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Soft lavender block inside a pop-up (the toll, the trip, the money). */
export function TollV2PopupPanel({ children, className, testId }: { children: React.ReactNode; className?: string; testId?: string }) {
  return (
    <div data-testid={testId} className={cn('rounded-2xl bg-[#f5f6fe] p-4 text-[15px] text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100', className)}>
      {children}
    </div>
  );
}

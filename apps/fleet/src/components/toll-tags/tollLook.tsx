import React from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { headingFont } from '../settings/settingsLook';

/** Stitch Toll Management look (projects "Roam Fleet Toll Management" phone + web, 18 Dec). Look only. */
export { btn, CardHead, Chip, headingFont, IconCircle, Panel, SCard, type Tone } from '../settings/settingsLook';

/** Only the last 4 digits of a tag number are ever shown. */
export function tagLast4(tagNumber: string): string {
  const t = (tagNumber || '').trim();
  return t.length > 4 ? t.slice(-4) : t;
}

export function MaskedTag({ tagNumber, className }: { tagNumber: string; className?: string }) {
  return (
    <span className={cn('tabular-nums', className)} style={headingFont}>
      <span aria-hidden>•••• </span>
      <span className="sr-only">Tag ending </span>
      {tagLast4(tagNumber)}
    </span>
  );
}

/** "5138KT — Toyota Roomy 2019" → plate + car. A name without a plate keeps it all as the car. */
export function splitCarName(name?: string | null): { plate: string | null; car: string } {
  const n = (name || '').trim();
  if (/^[A-Z0-9-]{4,9}$/i.test(n) && /\d/.test(n) && /[A-Z]/i.test(n)) return { plate: n.toUpperCase(), car: '' };
  const m = n.match(/^([A-Z0-9-]{4,9})\s*(?:—|–|-|·|\s)\s*(.+)$/i);
  if (m && /\d/.test(m[1]) && /[A-Z]/i.test(m[1])) return { plate: m[1].toUpperCase(), car: m[2].trim() };
  return { plate: null, car: n };
}

export function PlateBox({ plate, className }: { plate: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 shrink-0 items-center rounded-lg border border-[#d7dbe8] bg-[#f5f6fe] px-2 text-[13px] font-bold tracking-wide text-[#0b1026] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100',
        className,
      )}
      style={headingFont}
    >
      {plate}
    </span>
  );
}

export function CarLabel({ name, className }: { name?: string | null; className?: string }) {
  const { plate, car } = splitCarName(name);
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {plate ? <PlateBox plate={plate} /> : null}
      {car || !plate ? <span className="min-w-0 text-[15px] text-[#0b1026] dark:text-slate-100">{car || 'Linked car'}</span> : null}
    </span>
  );
}

export const inputCls =
  'h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] text-[#0b1026] outline-none placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 md:h-12';

export const labelCls = 'mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100';

export const helpCls = 'mt-1.5 text-[13px] text-[#64748b] dark:text-slate-400';

/** Grey grab handle at the top of a phone bottom sheet. */
export function Grabber() {
  return <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full bg-[#d7dbe8]" />;
}

/**
 * One pop-up, two shapes: a bottom sheet on a phone, a 480px dialog on desktop.
 * Title row with an optional tinted icon and a 44px close button.
 */
export function TollPopup({
  open,
  onOpenChange,
  title,
  description,
  icon,
  children,
  footer,
  label,
  roomy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Accessible name when the title is not enough. */
  label?: string;
  /** The packages drawings: wider, a bigger title, and the X on a soft circle. */
  roomy?: boolean;
}) {
  const phone = useIsMobile();
  const swipeStartY = React.useRef<number | null>(null);
  const head = (
    <div className={cn('flex justify-between gap-3', roomy ? 'items-center' : 'items-start')}>
      <div className="min-w-0">
        {icon && !phone ? <div className="mb-3">{icon}</div> : null}
        {phone ? (
          <SheetTitle className="!text-[22px] !font-bold !leading-7 !text-[#0b1026]" style={headingFont}>
            {title}
          </SheetTitle>
        ) : (
          <DialogTitle className={cn('text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50', roomy && 'text-[24px] leading-8')} style={headingFont}>
            {title}
          </DialogTitle>
        )}
        {phone ? (
          <SheetDescription className={cn('mt-1 !text-[15px] !text-[#475569]', !description && 'sr-only')}>
            {description || label || title}
          </SheetDescription>
        ) : (
          <DialogDescription className={cn('mt-1 text-[15px] text-[#4f46e5] dark:text-indigo-300', !description && 'sr-only')}>
            {description || label || title}
          </DialogDescription>
        )}
      </div>
      <button
        type="button"
        aria-label="Close"
        onClick={() => onOpenChange(false)}
        className={cn('-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800', roomy && 'mr-0 mt-0 bg-[#f1f2fb] hover:bg-[#e6e8f7] max-md:h-12 max-md:w-12 dark:bg-slate-800 dark:hover:bg-slate-700')}
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );

  if (phone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          hideCloseButton
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 bg-white !px-5 !pb-[max(24px,var(--safe-b))] !pt-3 dark:bg-slate-900"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {/* Swipe down on the grabber/title row closes the sheet; drags in the body never do. */}
          <div
            className="touch-none"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
              swipeStartY.current = e.clientY;
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerUp={(e) => {
              if (swipeStartY.current != null && e.clientY - swipeStartY.current >= 64) onOpenChange(false);
              swipeStartY.current = null;
            }}
            onPointerCancel={() => { swipeStartY.current = null; }}
          >
            <Grabber />
            {head}
          </div>
          <div className={roomy ? 'mt-3' : 'mt-5'}>{children}</div>
          {footer ? <div className="mt-6 flex flex-col-reverse gap-3">{footer}</div> : null}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className={cn('gap-0 rounded-[28px] border-0 bg-white p-7 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] sm:max-w-[480px] dark:bg-slate-900', roomy && 'p-8 sm:max-w-[520px]')}
      >
        {head}
        <div className={roomy ? 'mt-4' : 'mt-6'}>{children}</div>
        {footer ? <div className="mt-6 flex justify-end gap-3">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Number card with a coloured top edge (Tag Inventory and Toll health). */
export function StatCard({
  edge,
  icon,
  value,
  label,
  helper,
  className,
}: {
  edge: string;
  icon: React.ReactNode;
  value: React.ReactNode;
  label: string;
  helper?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-6 dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: edge }} />
      {icon}
      <p className="mt-3 text-[24px] font-extrabold leading-8 tabular-nums text-[#0b1026] md:text-[28px] dark:text-slate-50" style={headingFont}>
        {value}
      </p>
      <p className="text-[13px] font-semibold text-[#0b1026] md:text-[14px] dark:text-slate-100">{label}</p>
      {helper ? <p className="text-[12px] text-[#64748b] md:text-[13px] dark:text-slate-400">{helper}</p> : null}
    </div>
  );
}

import React, { createContext, useContext, useState, type ReactNode } from 'react';
import { Slot } from '@radix-ui/react-slot';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { cn } from '../ui/utils';

/**
 * Top-bar menus (bells, account): a drop-down on desktop, a bottom sheet on phone and tablet.
 * Same children either way — swap DropdownMenu* for Bell*.
 */
type Ctx = { compact: boolean; open: boolean; setOpen: (open: boolean) => void };
const BellCtx = createContext<Ctx>({ compact: false, open: false, setOpen: () => {} });

export function BellMenu({
  compact = false,
  onOpenChange,
  children,
}: {
  compact?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  if (!compact) {
    return (
      <BellCtx.Provider value={{ compact, open, setOpen }}>
        <DropdownMenu open={open} onOpenChange={setOpen}>
          {children}
        </DropdownMenu>
      </BellCtx.Provider>
    );
  }
  return <BellCtx.Provider value={{ compact, open, setOpen }}>{children}</BellCtx.Provider>;
}

export function BellTrigger({ children }: { children: ReactNode }) {
  const { compact, setOpen } = useContext(BellCtx);
  if (!compact) return <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>;
  return (
    <Slot onClick={() => setOpen(true)} aria-haspopup="dialog">
      {children}
    </Slot>
  );
}

export function BellContent({
  title,
  className,
  children,
  ownClose = false,
  ...rest
}: {
  title: string;
  /** The content has its own Close button, so the pop-up adds none. */
  ownClose?: boolean;
  className?: string;
  children: ReactNode;
  'data-testid'?: string;
}) {
  const { compact, open, setOpen } = useContext(BellCtx);
  if (!compact) {
    return (
      <DropdownMenuContent align="end" className={className} {...rest}>
        {children}
      </DropdownMenuContent>
    );
  }
  return (
    <ResponsiveDialog open={open} onOpenChange={setOpen}>
      <ResponsiveDialogContent hideCloseButton={ownClose} className="max-h-[85vh] overflow-y-auto sm:max-w-md" {...rest}>
        <ResponsiveDialogTitle className="sr-only">{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription className="sr-only">{title}</ResponsiveDialogDescription>
        <div className="space-y-1 pb-3">{children}</div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

type ItemProps = React.HTMLAttributes<HTMLElement> & {
  disabled?: boolean;
  onClick?: () => void;
  title?: string;
  'data-testid'?: string;
};

export function BellItem({ className, onClick, disabled, children, ...rest }: ItemProps) {
  const { compact, setOpen } = useContext(BellCtx);
  if (!compact) {
    return (
      <DropdownMenuItem className={className} onClick={onClick} disabled={disabled} {...(rest as Record<string, unknown>)}>
        {children}
      </DropdownMenuItem>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setOpen(false);
        onClick?.();
      }}
      className={cn(
        'flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-3 py-2 text-left text-[15px] font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60',
        className,
      )}
      {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}
    >
      {children}
    </button>
  );
}

export function BellLabel({ className, children }: { className?: string; children: ReactNode }) {
  const { compact } = useContext(BellCtx);
  if (!compact) return <DropdownMenuLabel className={className}>{children}</DropdownMenuLabel>;
  return <div className={cn('px-3 pb-1 pt-2 text-[17px] font-bold text-slate-900', className)}>{children}</div>;
}

export function BellSeparator() {
  const { compact } = useContext(BellCtx);
  if (!compact) return <DropdownMenuSeparator />;
  return <div className="my-2 h-px bg-[#e9ecf5]" />;
}

/** True in the phone/tablet sheet. */
export const useBellCompact = () => useContext(BellCtx).compact;

/** Closes the sheet/menu from inside (for plain buttons such as Open week). */
export function useBellClose() {
  const { setOpen } = useContext(BellCtx);
  return () => setOpen(false);
}

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { usePhone } from '../lib/device';
import { Button, cx, Icon, RoundButton } from './kit';

/** Phone: a bottom sheet. Tablet and desktop: a centred dialog. Same content. */
export function Sheet({ title, icon, danger, onClose, children, footer, wide, menu, onSubmit }: { /** ⋯ in the top row. */ menu?: ReactNode; title: string; icon?: string; danger?: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; onSubmit?: () => void }) {
  const phone = usePhone();
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fade-in fixed inset-0 z-50 bg-overlay backdrop-blur-[3px]" />
        <Dialog.Content aria-describedby={undefined} onInteractOutside={(e) => { if ((e.target as HTMLElement).closest?.('[data-toast], [data-over]')) e.preventDefault(); }}
          onOpenAutoFocus={(e) => { const box = e.currentTarget as HTMLElement; const f = box.querySelector<HTMLElement>('[data-autofocus]'); if (f) { e.preventDefault(); f.focus(); } else if (phone) { e.preventDefault(); box.focus(); } }}
          className={cx('fixed z-50 flex flex-col border border-line bg-canvas shadow-[var(--app-shadow-raised)] focus:outline-none',
            phone ? 'sheet-in inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[24px] border-x-0 border-b-0' : cx('dialog-in left-1/2 top-1/2 max-h-[90dvh] w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 rounded-[20px]', wide ? 'max-w-[680px]' : 'max-w-[520px]'))}>
          <form noValidate className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onSubmit?.(); }}>
            {phone ? <span className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-control" /> : null}
            <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-3 md:px-6 md:pt-5">
              {icon ? <Icon name={icon} size={24} className={danger ? 'text-danger' : 'text-primary'} /> : null}
              <Dialog.Title className="min-w-0 flex-1 !text-[20px]">{title}</Dialog.Title>
              {menu}<Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 md:px-6">{children}</div>
            {footer ? <footer className="pb-safe flex shrink-0 gap-3 border-t border-line px-4 pt-3 *:flex-1 md:justify-end md:px-6 md:pb-5 md:pt-4 md:*:flex-none">{footer}</footer> : null}
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type MenuItem = { label: string; icon: string; onPick: () => void; danger?: boolean; disabled?: boolean } | false | null | undefined;
/** ⋯ or any other button that opens a short list. */
export function Menu({ items, trigger, label = 'More actions' }: { items: MenuItem[]; trigger?: ReactNode; label?: string }) {
  const shown = items.filter(Boolean) as Exclude<MenuItem, false | null | undefined>[];
  if (!shown.length) return null;
  return (
    <Dropdown.Root modal={false}>
      <Dropdown.Trigger asChild>{trigger ?? <RoundButton icon="more_horiz" label={label} />}</Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content sideOffset={6} align="end" collisionPadding={12} className="fade-in z-[70] max-h-[60dvh] min-w-[220px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-card border border-control bg-raised p-1.5 shadow-[var(--app-shadow-raised)]">
          {shown.map((i) => (
            <Dropdown.Item key={i.label} disabled={i.disabled} onSelect={i.onPick} className={cx('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 text-[15px] outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[highlighted]:bg-line md:min-h-11', i.danger ? 'text-danger' : 'text-ink')}>
              <Icon name={i.icon} className={i.danger ? '' : 'text-primary'} />{i.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

type ToastAction = { label: string; icon: string; onPick: () => void };
type ToastMsg = { id: number; text: string; bad?: boolean; action?: ToastAction };
type Show = (text: string, bad?: boolean, action?: ToastAction) => void;
const ToastContext = createContext<{ show: Show; dropAction: () => void }>({ show: () => undefined, dropAction: () => undefined });
export const useToast = () => useContext(ToastContext).show;
/** Takes away a message whose button belongs to a business that's no longer open. */
export const useDropToastAction = () => useContext(ToastContext).dropAction;
export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const n = useRef(0);
  const show = useCallback<Show>((text, bad, action) => setMsg({ id: ++n.current, text, bad, action }), []);
  const dropAction = useCallback(() => setMsg((m) => (m?.action ? null : m)), []); const value = useMemo(() => ({ show, dropAction }), [show, dropAction]);
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), msg.bad || msg.action ? 8000 : 4500); return () => clearTimeout(id); }, [msg]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(12px,var(--safe-t))] z-[90] flex justify-center px-4 md:bottom-8 md:top-auto">
        {msg ? <div key={msg.id} data-toast /* A tap puts it away: on a phone it can cover the top buttons. */ onClick={() => setMsg(null)} className={cx('fade-in pointer-events-auto flex max-w-[480px] items-center gap-3 rounded-card border bg-raised px-4 py-3 text-[14px] font-medium shadow-[var(--app-shadow-raised)]', msg.bad ? 'border-danger-line' : 'border-success')}><Icon name={msg.bad ? 'error' : 'check_circle'} className={msg.bad ? 'text-danger' : 'text-success'} /><span className="min-w-0 flex-1">{msg.text}</span>{msg.action ? <Button icon={msg.action.icon} className="shrink-0" onClick={() => { setMsg(null); msg.action!.onPick(); }}>{msg.action.label}</Button> : null}</div> : null}
      </div>
    </ToastContext.Provider>
  );
}

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { usePhone } from '../lib/device';
import { cx, Icon, RoundButton, Thing, type ThingName } from './kit';

const Close = () => <Dialog.Close asChild><button type="button" aria-label="Close" title="Close" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 focus-visible:outline-signal md:h-11 md:w-11"><Icon name="close" size={22} /></button></Dialog.Close>;

/** A ticket. Phone: a sheet from the bottom. Tablet and desktop: a card in the middle, or a panel at the side. */
export function Sheet({ title, thing, icon, onClose, children, footer, side, onSubmit }: { title: string; thing?: ThingName; icon?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; side?: boolean; onSubmit?: () => void }) {
  const phone = usePhone();
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fade-in fixed inset-0 z-50 bg-overlay" />
        <Dialog.Content aria-describedby={undefined} onInteractOutside={(e) => { if ((e.target as HTMLElement).closest?.('[data-toast]')) e.preventDefault(); }}
          onOpenAutoFocus={(e) => { const box = e.currentTarget as HTMLElement; const f = box.querySelector<HTMLElement>('[data-autofocus]'); e.preventDefault(); if (f && !phone) f.focus(); else box.focus(); }}
          className={cx('fixed z-50 flex flex-col overflow-hidden bg-surface shadow-[var(--app-shadow-raised)] focus:outline-none', phone ? cx('sheet-in inset-x-0 bottom-0 rounded-t-[28px]', side ? 'top-0 !rounded-none' : 'max-h-[92dvh]') : side ? 'side-in inset-y-0 right-0 w-[min(560px,calc(100vw-48px))] rounded-l-[28px]' : 'dialog-in left-1/2 top-1/2 max-h-[90dvh] w-[calc(100vw-48px)] max-w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-[28px]')}>
          <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onSubmit?.(); }}>
            <header className={cx('ticket-strip flex shrink-0 items-center gap-3 !rounded-none px-4 py-3 md:px-6 md:py-4', side && phone && 'pt-[max(12px,var(--safe-t))]')}>
              {thing ? <Thing name={thing} size={40} /> : icon ? <Icon name={icon} size={24} className="text-signal" /> : null}<Dialog.Title className="min-w-0 flex-1 !text-[20px] text-white">{title}</Dialog.Title><Close />
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-5 md:px-6">{children}</div>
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
        <Dropdown.Content sideOffset={6} align="end" collisionPadding={12} className="fade-in z-[70] max-h-[60dvh] min-w-[220px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[20px] border border-line bg-surface p-2 shadow-[var(--app-shadow-raised)]">
          {shown.map((i) => <Dropdown.Item key={i.label} disabled={i.disabled} onSelect={i.onPick} className={cx('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 text-[15px] font-medium outline-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-raised data-[disabled]:opacity-45 md:min-h-11', i.danger ? 'text-danger' : 'text-ink')}><Icon name={i.icon} className={i.danger ? '' : 'text-primary'} />{i.label}</Dropdown.Item>)}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
/** A filter that drops a list: "Any area" with a small arrow. */
export function Pick<T extends string>({ any, label, value, options, onPick }: { /** The words for no choice. */ any: string; /** What it picks, for screen readers. */ label: string; value: T | null; options: { value: T; label: string }[]; onPick: (v: T | null) => void }) {
  const mark = (on: boolean) => (on ? 'radio_button_checked' : 'radio_button_unchecked'); const now = options.find((o) => o.value === value);
  return <Menu label={label} trigger={<button type="button" aria-label={`${label}: ${now?.label ?? any}`} className={cx('pill', now && 'on')}><span className="max-w-[180px] truncate">{now?.label ?? any}</span><Icon name="expand_more" size={20} /></button>}
    items={[{ label: any, icon: mark(!now), onPick: () => onPick(null) }, ...options.map((o) => ({ label: o.label, icon: mark(o.value === value), onPick: () => onPick(o.value) }))]} />;
}

type Show = (text: string, bad?: boolean) => void;
const ToastContext = createContext<Show>(() => undefined);
export const useToast = () => useContext(ToastContext);
export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ id: number; text: string; bad?: boolean } | null>(null); const n = useRef(0);
  const show = useCallback<Show>((text, bad) => setMsg({ id: ++n.current, text, bad }), []);
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), msg.bad ? 8000 : 4500); return () => clearTimeout(id); }, [msg]);
  return (
    <ToastContext.Provider value={show}>{children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(12px,var(--safe-t))] z-[90] flex justify-center px-4 md:bottom-8 md:top-auto">
        {msg ? <div key={msg.id} data-toast onClick={() => setMsg(null)} className="fade-in pointer-events-auto flex max-w-[480px] items-center gap-3 rounded-2xl bg-[#1a1852] px-4 py-3 text-[15px] font-semibold text-white shadow-[var(--app-shadow-raised)] dark:border dark:border-control"><Icon name={msg.bad ? 'error' : 'check_circle'} size={22} className={msg.bad ? 'text-[#ff96a8]' : 'text-signal'} /><span className="min-w-0 flex-1">{msg.text}</span></div> : null}
      </div>
    </ToastContext.Provider>
  );
}

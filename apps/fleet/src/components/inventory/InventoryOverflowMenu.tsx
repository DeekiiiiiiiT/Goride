import { useEffect, useId, useRef, useState } from 'react';
import { PhoneActionSheet } from '../drivers/look/PhoneActionSheet';

export type OverflowMenuItem = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Material symbol shown in a small square before the label (Stitch menus). */
  icon?: string;
};

type Props = {
  items: OverflowMenuItem[];
  icon?: 'more_horiz' | 'more_vert';
  className?: string;
  title?: string;
  /** In the phone's top bar: an icon only, no box round it. */
  plain?: boolean;
};

export function InventoryOverflowMenu({
  items,
  icon = 'more_horiz',
  className = '',
  title = 'More actions',
  plain = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open || plain) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, plain]);

  return (
    <div ref={rootRef} className={`relative inline-flex ${className}`}>
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-expanded={open}
        aria-haspopup={plain ? 'dialog' : 'menu'}
        aria-controls={plain ? undefined : menuId}
        className={`${plain ? 'w-12 h-12 rounded-full' : 'w-11 h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white'} flex items-center justify-center text-on-surface hover:bg-[#f2f3f7] transition-colors`}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{plain ? 'more_vert' : icon}</span>
      </button>
      {plain ? (
        <PhoneActionSheet
          open={open}
          onOpenChange={setOpen}
          title={title}
          actions={items.map((item) => ({
            key: item.label,
            label: item.label,
            icon: <span aria-hidden="true" className="material-symbols-outlined text-[22px]">{item.icon ?? 'chevron_right'}</span>,
            tint: 'bg-indigo-100 text-indigo-600',
            disabled: item.disabled,
            onSelect: item.onClick,
          }))}
        />
      ) : open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 min-w-[240px] rounded-[20px] bg-white border border-[#eef0f6] p-2 shadow-[0_24px_48px_-16px_rgba(15,23,42,0.28)]"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className="w-full min-h-[48px] text-left px-3 rounded-[14px] flex items-center gap-3 text-[15px] font-medium text-on-surface hover:bg-[#f2f3f7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4f46e5] disabled:opacity-50"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.icon ? (
                <span className="w-8 h-8 shrink-0 rounded-[10px] bg-[#f2f3f7] flex items-center justify-center text-on-surface">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">{item.icon}</span>
                </span>
              ) : null}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

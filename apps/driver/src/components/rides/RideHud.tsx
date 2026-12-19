import React from 'react';
import { MessageSquare, Phone, XCircle, type LucideIcon } from 'lucide-react';
import { RideChatUnreadDot } from '@roam/ride-chat';

/**
 * Shared COCKPIT live-trip parts (Stitch section 02 screens 5–8): one page frame, a status chip,
 * the map box, round-cornered action buttons and the red-bordered Cancel ride button.
 */

export function HudPage({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="ck-canvas flex h-full min-h-0 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col gap-3 overflow-y-auto px-4 pb-3 pt-4">{children}</div>
      {footer ? (
        <div className="mx-auto w-full max-w-lg shrink-0 space-y-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">{footer}</div>
      ) : null}
    </div>
  );
}

export function HudTitle({ title, chip, chipIcon: ChipIcon, icon: Icon }: { title: string; chip?: string; chipIcon?: LucideIcon; icon?: LucideIcon }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className="ck-head flex min-w-0 items-center gap-2 text-[26px] font-extrabold leading-tight tracking-tight ck-text">
        {Icon ? <Icon className="h-6 w-6 shrink-0 ck-accent" aria-hidden /> : null}
        {title}
      </h1>
      {chip ? (
        <span
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border bg-[var(--ck-chip-active-bg)] px-3.5 text-[13px] font-semibold ck-accent"
          style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' }}
        >
          {ChipIcon ? <ChipIcon className="h-4 w-4" aria-hidden /> : null}
          {chip}
        </span>
      ) : null}
    </div>
  );
}

export function HudMap({ label, className = 'min-h-[180px] flex-1', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="img" aria-label={label} className={`ck-glass relative overflow-hidden rounded-2xl ${className}`}>
      {children}
    </div>
  );
}

export function HudButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  ariaLabel,
  badge,
  tone = 'default',
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  badge?: boolean;
  tone?: 'default' | 'warn';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className="ck-btn ck-btn-secondary h-16 min-w-0 flex-1 flex-col gap-1 px-2 text-[13px]"
    >
      <span className="relative inline-flex">
        <Icon className={`h-5 w-5 ${tone === 'warn' ? 'ck-gold' : 'ck-accent'}`} aria-hidden />
        {badge ? <RideChatUnreadDot show className="-right-1 -top-1" /> : null}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}

/** Message + Call row. Call shows only when the ride carries a number (book-for-someone). */
export function HudContactRow({
  onMessage,
  unreadCount,
  phone,
  extra,
}: {
  onMessage: () => void;
  unreadCount: number;
  phone?: string | null;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      {extra}
      <HudButton
        icon={MessageSquare}
        label="Message"
        onClick={onMessage}
        badge={unreadCount > 0}
        ariaLabel={unreadCount > 0 ? `Message passenger, ${unreadCount} unread` : 'Message passenger'}
      />
      {phone ? <HudButton icon={Phone} label="Call" onClick={() => window.open(`tel:${phone}`, '_self')} ariaLabel="Call passenger" /> : null}
    </div>
  );
}

export function HudCancelButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="ck-btn w-full gap-2 border bg-transparent text-[15px] font-semibold text-[var(--ck-danger)]"
      style={{ borderColor: 'color-mix(in srgb, var(--ck-danger) 45%, transparent)' }}
    >
      <XCircle className="h-5 w-5" aria-hidden />
      Cancel ride
    </button>
  );
}

export function HudNote({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-xl border px-3 py-2 text-[13px] ck-gold" style={{ borderColor: 'color-mix(in srgb, var(--ck-gold) 45%, transparent)' }}>
      {children}
    </p>
  );
}

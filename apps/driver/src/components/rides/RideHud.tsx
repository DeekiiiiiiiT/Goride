import React from 'react';
import { MapPinOff, MessageSquare, Phone, XCircle, type LucideIcon } from 'lucide-react';
import { Screen } from '../frame/Screen';
import { useAlert } from '../frame/alertsStore';
import { RideActionsLock } from './RideOfflineNote';
import { RideChatUnreadDot } from '@roam/ride-chat';

/**
 * Shared COCKPIT live-trip parts (Stitch section 02 screens 5–8): one page frame,
 * the map box, round-cornered action buttons and the red-bordered Cancel ride button.
 */

/** Sheets opened from a ride screen sit above it (ride screens are z 150–155). */
const RIDE_LAYER = 220;

/** The ride page frame: name and the status icon in the top bar, the main button fixed at the bottom. */
export function HudPage({
  title,
  children,
  footer,
  trackingError,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** GPS trouble: goes behind the status icon. */
  trackingError?: string | null;
}) {
  useAlert('ride-gps', trackingError ? { icon: MapPinOff, title: 'Location', body: trackingError, tone: 'gold', order: 4 } : null);
  return (
    <Screen
      standalone
      layer={RIDE_LAYER}
      title={title}
      onBack={null}
      bodyClassName="gap-3"
      footer={footer ? <RideActionsLock>{footer}</RideActionsLock> : undefined}
    >
      <RideActionsLock marked>{children}</RideActionsLock>
    </Screen>
  );
}

export function HudMap({ label, className = 'min-h-[150px] flex-1', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="img" aria-label={label} className={`ck-glass relative overflow-hidden rounded-2xl ${className}`}>
      {/* The box stretches to fill the screen, so a map at 100% of it got no height: this layer has the box's real size. */}
      <div className="absolute inset-0">{children}</div>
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

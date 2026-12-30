import React from 'react';
import { ChevronDown, ChevronRight, MoreHorizontal } from 'lucide-react';
import { headingFont } from './settingsLook';
import { cn } from '../ui/utils';

export const phoneRowBox = 'rounded-[20px] border border-[#eef0f6] bg-white shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]';

/** One compact card in a phone list: tap it to open, the rest behind ⋯. Not tappable without `onClick`. */
export function PhoneRow({
  lead,
  title,
  chip,
  sub,
  value,
  note,
  label,
  onClick,
  href,
  newTab,
  onMore,
  moreLabel,
  disabled,
  expanded,
  children,
  testId,
}: {
  /** Picture or icon on the left. */
  lead?: React.ReactNode;
  title: React.ReactNode;
  chip?: React.ReactNode;
  sub?: React.ReactNode;
  /** The number that matters, on the right, with one short line under it. */
  value?: React.ReactNode;
  note?: React.ReactNode;
  /** What a screen reader says for the tap. */
  label?: string;
  onClick?: () => void;
  /** A link (an email, another site) in place of `onClick`. */
  href?: string;
  /** Opens `href` outside the app. */
  newTab?: boolean;
  onMore?: () => void;
  moreLabel?: string;
  disabled?: boolean;
  /** Set when the tap opens and closes `children` in place. */
  expanded?: boolean;
  /** More under the two lines, inside the card. */
  children?: React.ReactNode;
  testId?: string;
}) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-[16px] font-bold leading-6 text-[#0b1026]" style={headingFont}>{title}</span>
          {chip}
        </span>
        {sub ? <span className="mt-0.5 block text-[13px] leading-[18px] text-[#475569]">{sub}</span> : null}
      </span>
      {value != null || note ? (
        <span className="flex shrink-0 flex-col items-end gap-1 text-right">
          {value != null ? <span className="text-[16px] font-bold tabular-nums leading-6 text-[#0b1026]" style={headingFont}>{value}</span> : null}
          {note ? <span className="text-[13px] leading-[18px] text-[#475569]">{note}</span> : null}
        </span>
      ) : null}
      {expanded !== undefined ? (
        <ChevronDown className={cn('h-5 w-5 shrink-0 text-[#64748b] transition-transform', expanded && 'rotate-180')} aria-hidden />
      ) : (onClick || href) && !onMore ? <ChevronRight className="-mr-1 h-5 w-5 shrink-0 text-[#64748b]" aria-hidden /> : null}
    </>
  );
  const line = 'flex min-h-[64px] w-full min-w-0 flex-1 items-center gap-3 rounded-[20px] px-4 py-3 text-left';
  return (
    <div className={phoneRowBox} data-testid={testId}>
      <div className={cn('flex items-center', onMore && 'pr-1')}>
        {onClick ? (
          <button type="button" className={line} onClick={onClick} disabled={disabled} aria-label={label} aria-expanded={expanded}>{body}</button>
        ) : href ? (
          <a href={href} className={line} aria-label={label} {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{body}</a>
        ) : (
          <div className={line}>{body}</div>
        )}
        {onMore ? (
          <button type="button" aria-label={moreLabel} onClick={onMore} disabled={disabled} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe]">
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </div>
      {children}
    </div>
  );
}

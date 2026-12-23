/**
 * The one page frame. Top bar (Menu or Back, the screen's name, its small icons, the bell), a fixed
 * part (totals, tabs, filters), the only part that scrolls, and an optional fixed bottom button.
 * The bottom bar belongs to the shell; a step screen (`step` or `nav={false}`) hides it.
 */
import React, { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Ellipsis, Menu } from 'lucide-react';
import { cn } from '@roam/ui';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { BellButton } from './BellButton';

export interface ShellFrame {
  openMenu: () => void;
  menuButtonRef: React.RefObject<HTMLButtonElement>;
  /** Hides the bottom bar until the returned function is called. */
  hideNav: () => () => void;
}
export const ShellFrameContext = createContext<ShellFrame | null>(null);

/** One readable column at every size. */
export const COLUMN = 'mx-auto w-full min-w-0 max-w-lg sm:max-w-2xl md:max-w-3xl lg:max-w-4xl safe-x';
const ICON_BUTTON =
  'flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-text transition-colors hover:bg-[var(--ck-raised)] focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)] disabled:opacity-50';

export function BarIcon({
  label,
  icon: Icon,
  onClick,
  active = false,
  disabled,
  spin,
  expanded,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  /** Something is set behind this icon (e.g. a date other than the usual one). */
  active?: boolean;
  disabled?: boolean;
  spin?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      disabled={disabled}
      className={cn(ICON_BUTTON, active && 'bg-[var(--ck-chip-active-bg)] ck-accent')}
    >
      <Icon className={cn('h-[22px] w-[22px]', spin && 'motion-safe:animate-spin')} aria-hidden />
    </button>
  );
}

export interface MoreAction {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** ⋯ : the actions that are not the main one. */
function MoreMenu({ actions, layer }: { actions: MoreAction[]; layer: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <BarIcon label="More" icon={Ellipsis} onClick={() => setOpen(true)} />
      <CockpitSheet open={open} onOpenChange={setOpen} title="More" layer={layer}>
        <div className="space-y-3 pb-2">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={a.disabled}
              onClick={() => {
                setOpen(false);
                a.onClick();
              }}
              className={cn('ck-btn ck-btn-secondary w-full', a.danger && '!text-[var(--ck-danger)]')}
            >
              {a.label}
            </button>
          ))}
        </div>
      </CockpitSheet>
    </>
  );
}

export interface ScreenProps {
  title: string;
  /** "Step 1 of 3": this is a step screen, so the bottom bar goes. */
  step?: string;
  /** False = no bottom bar (a "do this now" screen with no step number). */
  nav?: boolean;
  /** Shown instead of Menu. `null` = neither (e.g. while saving). */
  onBack?: (() => void) | null;
  actions?: React.ReactNode;
  more?: MoreAction[];
  bell?: boolean;
  fixed?: React.ReactNode;
  footer?: React.ReactNode;
  children?: React.ReactNode;
  /** Changing this puts the screen back at its top (the title always counts). */
  scrollKey?: string;
  /** Kept by the parent of a list, so Back returns to the same place in it. */
  place?: React.MutableRefObject<number>;
  /** Drawn over everything, outside the shell: brings its own space for the phone's buttons. */
  standalone?: boolean;
  /** z-index of the sheets this bar opens. */
  layer?: number;
  titleId?: string;
  testId?: string;
  bodyClassName?: string;
}

export function Screen({
  title,
  step,
  nav = !step,
  onBack,
  actions,
  more,
  bell = true,
  fixed,
  footer,
  children,
  scrollKey = '',
  place,
  standalone = false,
  layer = 60,
  titleId,
  testId,
  bodyClassName,
}: ScreenProps) {
  const shell = useContext(ShellFrameContext);
  const scroller = useRef<HTMLDivElement>(null);
  const hideNav = !standalone && !nav ? shell?.hideNav : undefined;
  useLayoutEffect(() => hideNav?.(), [hideNav]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = place?.current ?? 0;
    el.scrollTop = target;
    if (!target) return;
    // The bottom bar comes back just after this, which makes the list shorter: set the place again then.
    const frame = requestAnimationFrame(() => (el.scrollTop = target));
    return () => cancelAnimationFrame(frame);
  }, [title, step, scrollKey, place]);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col" data-testid={testId}>
      <header className="ck-bar z-10 shrink-0 border-b border-[var(--ck-glass-border)]" style={{ paddingTop: 'var(--safe-t)' }} data-frame="top">
        <div className={cn(COLUMN, 'flex min-h-14 items-center gap-1 !pl-1 !pr-1')}>
          {onBack ? (
            <button type="button" onClick={onBack} aria-label="Back" className={ICON_BUTTON}>
              <ArrowLeft className="h-6 w-6" aria-hidden />
            </button>
          ) : onBack === undefined && shell && !standalone ? (
            <button type="button" ref={shell.menuButtonRef} onClick={shell.openMenu} aria-label="Open menu" className={ICON_BUTTON}>
              <Menu className="h-6 w-6" aria-hidden />
            </button>
          ) : (
            <span className="w-3 shrink-0" aria-hidden />
          )}
          <div className="min-w-0 flex-1 pl-1">
            <h1 id={titleId} className="ck-head line-clamp-2 text-[clamp(16px,4.8vw,19px)] font-bold leading-tight ck-text">
              {title}
            </h1>
            {step ? <p className="text-[13px] font-medium leading-tight ck-accent">{step}</p> : null}
          </div>
          {actions}
          {more && more.length > 0 ? <MoreMenu actions={more} layer={layer} /> : null}
          {bell ? <BellButton layer={layer} fullScreen={standalone} /> : null}
        </div>
      </header>
      {fixed ? (
        <div className="shrink-0" data-frame="fixed">
          <div className={cn(COLUMN, 'space-y-3 py-3')}>{fixed}</div>
        </div>
      ) : null}
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain"
        data-frame="scroll"
        onScroll={place ? (e) => (place.current = e.currentTarget.scrollTop) : undefined}
      >
        <div className={cn(COLUMN, 'flex min-h-full flex-col pb-4', fixed ? 'pt-0' : 'pt-3', bodyClassName)}>{children}</div>
      </div>
      {footer ? (
        <div className="ck-bar shrink-0 border-t border-[var(--ck-glass-border)]" data-frame="footer">
          <div className={cn(COLUMN, 'flex flex-col gap-3 py-3')}>{footer}</div>
        </div>
      ) : null}
      {standalone ? <SystemButtonsSpace /> : null}
    </div>
  );
}

/** Solid space behind the phone's own buttons, so nothing shows there. */
export function SystemButtonsSpace() {
  return <div className="ck-bar shrink-0" style={{ height: 'var(--safe-b)' }} aria-hidden data-frame="system" />;
}

export interface TabDef<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/** Tabs for a screen with more than one list; they stay still while the list moves. */
export function ScreenTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idBase,
}: {
  tabs: ReadonlyArray<TabDef<T>>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  idBase: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="ck-glass grid auto-cols-fr grid-flow-col gap-1 p-1">
      {tabs.map(({ id, label: text, count }, i) => {
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${idBase}-tab-${id}`}
            aria-selected={on}
            aria-controls={`${idBase}-panel`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(id)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = tabs[(i + step + tabs.length) % tabs.length].id;
              onChange(next);
              document.getElementById(`${idBase}-tab-${next}`)?.focus();
            }}
            className={cn(
              'flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[14px] font-semibold leading-tight transition-colors',
              on ? 'bg-[var(--ck-chip-active-bg)] ck-accent' : 'ck-muted',
            )}
          >
            <span className="line-clamp-2 min-w-0 text-center">{text}</span>
            {count ? (
              <span className="ck-num flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-current px-1 text-[12px]">{count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idBase, tab, children, className }: { idBase: string; tab: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="tabpanel" id={`${idBase}-panel`} aria-labelledby={`${idBase}-tab-${tab}`} className={cn('flex min-w-0 flex-1 flex-col', className)}>
      {children}
    </div>
  );
}

/** One slim totals card: a label, the big number, and a small line (replaces the giant dials). */
export function TotalCard({
  label,
  value,
  sub,
  right,
  children,
  busy,
  tone,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  children?: React.ReactNode;
  busy?: boolean;
  tone?: 'gold';
}) {
  return (
    <section className="ck-glass px-4 py-3" aria-label={`${label} ${value}`} aria-busy={busy}>
      <div className="flex items-center justify-between gap-3">
        {/* The amount is never cut, also at the phone's largest text. */}
        <div className="min-w-min">
          <p className="text-[13px] ck-muted">{label}</p>
          <p className={cn('ck-num whitespace-nowrap text-[26px] font-extrabold leading-tight', tone === 'gold' ? 'ck-gold' : 'ck-text')}>{value}</p>
          {sub ? <div className="text-[13px] ck-muted">{sub}</div> : null}
        </div>
        {right ? <div className="min-w-min text-right">{right}</div> : null}
      </div>
      {children}
    </section>
  );
}

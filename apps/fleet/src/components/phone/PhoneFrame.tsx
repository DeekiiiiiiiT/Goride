/**
 * The phone page frame (design rules 24-29). The shell (AppLayout) owns it: a top bar with the screen's name,
 * its small icons and the one bell; a part that stays still; the only part that scrolls; a button bar; the bottom bar.
 * Pages fill it from where they are with the parts below. On tablet and desktop those parts render in place,
 * exactly as written, so the page keeps its own layout there.
 * The data-frame marks are what the screen checker measures: keep them.
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Search, X, type LucideIcon } from 'lucide-react';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { AlertButton } from './AlertButton';

interface BarEntry {
  title?: string;
  back: boolean;
  /** A full-screen job: an X that closes it instead of a Back arrow. */
  cross?: boolean;
  nav: boolean;
  level: number;
}
export interface PageAlert {
  id: string;
  title: string;
  body?: React.ReactNode;
  tone?: 'info' | 'warning' | 'danger';
  /** False: listed behind the bell, but not in its count. */
  count?: boolean;
  actionLabel?: string;
  /** A picture for it: drawn as a white card with its main button, not a coloured strip. */
  icon?: string;
  onAction?: () => void;
  /** The action shows the details itself, so the header's alert button goes straight there. */
  opensDetails?: boolean;
  /**
   * Tablet and desktop: 'header' = important, a button in the page's header; 'bell' = for information, behind the bell.
   * Left out: the page draws `children` in place there.
   */
  wide?: 'header' | 'bell';
}
/** What the screen's name opens: the pages beside this one, and what this page is about. */
export interface PagePlace {
  pages?: { items: ReadonlyArray<{ id: string; label: string }>; current: string; onPick: (id: string) => void };
  help?: React.ReactNode;
}
interface Frame {
  slots: { search: HTMLElement | null; actions: HTMLElement | null; more: HTMLElement | null; fixed: HTMLElement | null; footer: HTMLElement | null };
  setBar: (id: string, entry: BarEntry | null, onBack?: () => void) => void;
  setAlert: (id: string, alert: PageAlert | null) => void;
  /** A page header that shows alerts is on screen. */
  header: boolean;
  setHeader: (id: string, on: boolean) => void;
  setPlace: (id: string, kind: 'pages' | 'help' | null, place?: { current: PagePlace }) => void;
}
const FrameContext = createContext<Frame | null>(null);

interface Shell {
  title?: string;
  onBack?: () => void;
  cross?: boolean;
  nav: boolean;
  alerts: PageAlert[];
  /** Read when the sheet opens, so it always shows the latest. Null: the name is just a name. */
  place: { pages: boolean; read: () => PagePlace } | null;
  slotRefs: { search: (el: HTMLElement | null) => void; actions: (el: HTMLElement | null) => void; more: (el: HTMLElement | null) => void; fixed: (el: HTMLElement | null) => void; footer: (el: HTMLElement | null) => void };
}
const ShellContext = createContext<Shell>({ nav: true, alerts: [], place: null, slotRefs: { search: () => {}, actions: () => {}, more: () => {}, fixed: () => {}, footer: () => {} } });
export const usePhoneShell = () => useContext(ShellContext);

export function PhoneFrameProvider({ children }: { children: React.ReactNode }) {
  const [search, setSearchSlot] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState<HTMLElement | null>(null);
  const [fixed, setFixed] = useState<HTMLElement | null>(null);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const [bars, setBars] = useState<Array<[string, BarEntry]>>([]);
  const [alerts, setAlerts] = useState<Array<[string, PageAlert]>>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const backs = useRef(new Map<string, () => void>());
  const [places, setPlaces] = useState<Array<[string, 'pages' | 'help']>>([]);
  const placeOf = useRef(new Map<string, { current: PagePlace }>());

  const setBar = useCallback((id: string, entry: BarEntry | null, onBack?: () => void) => {
    if (onBack) backs.current.set(id, onBack);
    else backs.current.delete(id);
    setBars((was) => {
      const rest = was.filter(([k]) => k !== id);
      return entry ? [...rest, [id, entry]] : rest;
    });
  }, []);
  const setAlert = useCallback((id: string, alert: PageAlert | null) => {
    setAlerts((was) => {
      const at = was.findIndex(([k]) => k === id);
      if (!alert) return at < 0 ? was : was.filter(([k]) => k !== id);
      return at < 0 ? [...was, [id, alert]] : was.map((x, i) => (i === at ? [id, alert] : x));
    });
  }, []);
  const setHeader = useCallback((id: string, on: boolean) => setHeaders((was) => (on ? [...was, id] : was.filter((k) => k !== id))), []);
  const setPlace = useCallback((id: string, kind: 'pages' | 'help' | null, place?: { current: PagePlace }) => {
    if (place) placeOf.current.set(id, place);
    else placeOf.current.delete(id);
    setPlaces((was) => {
      const rest = was.filter(([k]) => k !== id);
      return kind ? [...rest, [id, kind]] : rest;
    });
  }, []);

  const frame = useMemo<Frame>(() => ({ slots: { search, actions, more, fixed, footer }, setBar, setAlert, header: headers.length > 0, setHeader, setPlace }), [search, actions, more, fixed, footer, setBar, setAlert, headers.length, setHeader, setPlace]);
  // The deepest screen wins (highest level, then the newest).
  const top = bars.reduce<[string, BarEntry] | null>((best, b) => (!best || b[1].level >= best[1].level ? b : best), null);
  const topId = top?.[0];
  const shell = useMemo<Shell>(
    () => ({
      title: top?.[1].title,
      onBack: top?.[1].back && topId ? () => backs.current.get(topId)?.() : undefined,
      cross: top?.[1].cross,
      nav: bars.every(([, b]) => b.nav),
      alerts: alerts.map(([, a]) => a),
      place: places.length
        ? {
            pages: places.some(([, k]) => k === 'pages'),
            read: () => ({
              pages: places.map(([k]) => placeOf.current.get(k)?.current.pages).filter(Boolean).pop(),
              help: places.filter(([, k]) => k === 'help').map(([k]) => <React.Fragment key={k}>{placeOf.current.get(k)?.current.help}</React.Fragment>),
            }),
          }
        : null,
      slotRefs: { search: setSearchSlot, actions: setActions, more: setMore, fixed: setFixed, footer: setFooter },
    }),
    [top, topId, bars, alerts, places],
  );
  return (
    <FrameContext.Provider value={frame}>
      <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
    </FrameContext.Provider>
  );
}

/** The frame on a phone; null on tablet and desktop, or outside the shell (tests, sign-in). */
export function usePhoneFrame(): Frame | null {
  const frame = useContext(FrameContext);
  const phone = useIsMobile();
  return phone ? frame : null;
}

/**
 * Names the screen in the top bar and gives it a Back arrow. Draws nothing itself.
 * `level`: a screen inside another screen uses a higher number, so its name wins.
 */
export function PhoneTitle({ title, onBack, cross, nav = true, level = 0 }: { title?: string; onBack?: () => void; /** A full-screen job: an X instead of the arrow. */ cross?: boolean; nav?: boolean; level?: number }) {
  const frame = usePhoneFrame();
  const id = useId();
  const back = useRef(onBack);
  back.current = onBack;
  const hasBack = Boolean(onBack);
  const setBar = frame?.setBar;
  useLayoutEffect(() => {
    if (!setBar) return;
    setBar(id, { title, back: hasBack, cross, nav, level }, hasBack ? () => back.current?.() : undefined);
    return () => setBar(id, null);
  }, [setBar, id, title, hasBack, cross, nav, level]);
  return null;
}

function usePlace(kind: 'pages' | 'help', place: PagePlace, on = true) {
  const frame = usePhoneFrame();
  const id = useId();
  const latest = useRef(place);
  latest.current = place;
  const setPlace = frame?.setPlace;
  useLayoutEffect(() => {
    if (!setPlace || !on) return;
    setPlace(id, kind, latest);
    return () => setPlace(id, null);
  }, [setPlace, id, kind, on]);
  return frame !== null;
}

/**
 * The pages beside this one (Business Finance, Money, Fuel). Phone: they open from the screen's name, so they take no
 * room on the page. Tablet: `children`, the row of page buttons.
 */
export function PhonePages({ items, current, onPick, children }: NonNullable<PagePlace['pages']> & { children?: React.ReactNode }) {
  const phone = usePlace('pages', { pages: { items, current, onPick } }, items.length > 1);
  return phone ? null : <>{children}</>;
}

/** A sentence that explains the page. Phone: behind the screen's name, with an (i). In place on tablet and desktop. */
export function PhoneHelp({ children, text }: { children?: React.ReactNode; /** Other words for the phone. */ text?: React.ReactNode }) {
  const phone = usePlace('help', { help: text ?? children });
  return phone ? null : <>{children}</>;
}

/**
 * Small icons in the top bar, always in this order: search, the page's own, then ⋯ and filters (order 5 and up).
 * Nothing is drawn on tablet and desktop: the page keeps its own buttons there.
 */
export function PhoneActions({ children, order = 0 }: { children: React.ReactNode; order?: number }) {
  const slots = usePhoneFrame()?.slots;
  const slot = order < 0 ? slots?.search : order >= 5 ? slots?.more : slots?.actions;
  return slot ? createPortal(<div className="flex shrink-0 items-center" style={{ order }}>{children}</div>, slot) : null;
}

function inSlot(frame: Frame | null, slot: HTMLElement | null | undefined, order: number, className: string | undefined, children: React.ReactNode) {
  if (!frame) return <>{children}</>;
  return slot ? createPortal(<div className={cn('min-w-0', className)} style={{ order }}>{children}</div>, slot) : null;
}

/** Stays still above the list: tabs, totals, filters. In place on tablet and desktop. */
export function PhoneFixed({ children, order = 0, className }: { children: React.ReactNode; order?: number; className?: string }) {
  const frame = usePhoneFrame();
  return inSlot(frame, frame?.slots.fixed, order, className, children);
}

/** How much of the screen the still part may take, so the list always keeps most of it. */
const STILL_SHARE = 0.34;
/** A card that scrolls needs this much spare room to go still again. */
const STILL_SLACK = 32;

/**
 * The number cards above a list: they stay still and the list slides under them. Where they would leave the list
 * too little room (a tiny phone, the largest text, the keyboard open) they scroll with it instead.
 */
export function PhoneTotals({ children, className }: { children: React.ReactNode; className?: string }) {
  const slot = usePhoneFrame()?.slots.fixed;
  const own = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState(true);
  const returns = useRef(0);
  useLayoutEffect(() => {
    if (!slot) return;
    const measure = (resized: boolean) => {
      const el = own.current;
      if (!el) return;
      const rest = slot.offsetHeight - (slot.contains(el) ? el.offsetHeight : 0);
      const spare = window.innerHeight * STILL_SHARE - rest - el.offsetHeight;
      if (still) {
        if (spare < 0) setStill(false);
        return;
      }
      // Two cards on one page make room for each other, both come back, and would go round for ever: so only a
      // few times, until the screen itself changes (turned, keyboard closed).
      if (resized) returns.current = 0;
      if (spare >= STILL_SLACK && returns.current < 3) {
        returns.current += 1;
        setStill(true);
      }
    };
    const onContent = () => measure(false);
    const onScreen = () => measure(true);
    onContent();
    const watch = new ResizeObserver(onContent);
    watch.observe(slot);
    if (own.current) watch.observe(own.current);
    window.addEventListener('resize', onScreen);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', onScreen);
    };
  }, [slot, still]);
  const box = <div ref={own} className={className}>{children}</div>;
  return still ? <PhoneFixed order={10}>{box}</PhoneFixed> : box;
}

/** The main button, fixed above the bottom bar. In place on tablet and desktop. */
export function PhoneFooter({ children, order = 0, className }: { children: React.ReactNode; order?: number; className?: string }) {
  const frame = usePhoneFrame();
  return inSlot(frame, frame?.slots.footer, order, className, children);
}

/** Drawn on tablet and desktop only (big headings, Back buttons the phone bar already has). */
export function NotOnPhone({ children }: { children: React.ReactNode }) {
  return usePhoneFrame() ? null : <>{children}</>;
}
/** A page's big heading: h1 on tablet and desktop, h2 on a phone, where the top bar holds the one h1. */
export function Heading(props: React.HTMLAttributes<HTMLHeadingElement>) {
  return usePhoneFrame() ? <h2 {...props} /> : <h1 {...props} />;
}
/** Drawn on phones only. */
export function OnPhone({ children }: { children: React.ReactNode }) {
  return usePhoneFrame() ? <>{children}</> : null;
}

export const BarIcon = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: LucideIcon; active?: boolean; /** A dot beside the icon: something is switched on behind it. */ dot?: boolean }>(
  function BarIcon({ label, icon: Icon, active, dot, className, ...rest }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        aria-label={label}
        className={cn(
          'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50',
          active && 'bg-indigo-50 text-indigo-700',
          className,
        )}
        {...rest}
      >
        <Icon className="h-[22px] w-[22px]" aria-hidden />
        {dot ? <span className="absolute right-1 top-2.5 h-2 w-2 rounded-full bg-indigo-600" aria-hidden /> : null}
      </button>
    );
  },
);

export const BackIcon = ({ onClick, cross }: { onClick: () => void; cross?: boolean }) => <BarIcon label={cross ? 'Close' : 'Back'} icon={cross ? X : ArrowLeft} onClick={onClick} data-page-back />;

/**
 * Search: on a phone an icon in the top bar that opens the box; elsewhere `children` (the page's own box).
 * Closing the box clears the search, so a list never stays filtered by words nobody can see.
 */
export function PhoneSearch({
  value,
  onChange,
  label,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  /** What it looks through: "Search drivers". */
  label: string;
  children?: React.ReactNode;
}) {
  const frame = usePhoneFrame();
  const [open, setOpen] = useState(false);
  const icon = useRef<HTMLButtonElement>(null);
  if (!frame) return <>{children}</>;
  const showing = open || value !== '';
  const close = () => {
    onChange('');
    setOpen(false);
    icon.current?.focus();
  };
  return (
    <>
      <PhoneActions order={-10}>
        <BarIcon ref={icon} label={label} icon={Search} active={showing} aria-expanded={showing} onClick={() => (showing ? close() : setOpen(true))} />
      </PhoneActions>
      {showing ? (
        <PhoneFixed order={-10}>
          <div className="flex h-12 items-center gap-2 rounded-2xl border-[1.5px] border-[#d7dbe8] bg-white pl-4 focus-within:border-indigo-500">
            <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
            <input
              type="search"
              // Tapped open: type at once. Kept open by words already there: leave the keyboard down.
              autoFocus={open}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && close()}
              placeholder={label}
              aria-label={label}
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-slate-900 outline-none placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
            />
            <button type="button" aria-label="Close search" onClick={close} className="flex h-12 w-12 shrink-0 items-center justify-center text-slate-600">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </PhoneFixed>
      ) : null}
    </>
  );
}

/** A notice: behind the bell on a phone; on tablet and desktop where `wide` says, else in place (`children`) (rule 24). */
export function PhoneAlert({ children, ...alert }: PageAlert & { children?: React.ReactNode }) {
  const frame = useContext(FrameContext);
  const phone = useIsMobile();
  const { id, title, body, tone, count, actionLabel, onAction, opensDetails, wide } = alert;
  const act = useRef(onAction);
  act.current = onAction;
  const hasAction = Boolean(onAction);
  const listed = phone || wide === 'bell' || (wide === 'header' && frame?.header);
  const setAlert = listed ? frame?.setAlert : undefined;
  useEffect(() => {
    if (!setAlert) return;
    setAlert(id, { id, title, body, tone, count, actionLabel, opensDetails, wide, onAction: hasAction ? () => act.current?.() : undefined });
    return () => setAlert(id, null);
    // `body` counts only when it is plain text; anything else would be new on every draw.
  }, [setAlert, id, title, typeof body === 'string' ? body : null, tone, count, actionLabel, opensDetails, wide, hasAction]);
  if (setAlert) return null;
  // No page header to put it in (Fuel inside a week): the same button, where the alert is.
  return wide === 'header' ? <AlertButton alerts={[alert]} /> : <>{children}</>;
}

/** Tablet and desktop: the header's alert button. Put it in a page's header, before its buttons. */
export function PageAlerts() {
  const frame = useContext(FrameContext);
  const phone = useIsMobile();
  const id = useId();
  const { alerts } = usePhoneShell();
  const setHeader = phone ? undefined : frame?.setHeader;
  useLayoutEffect(() => {
    if (!setHeader) return;
    setHeader(id, true);
    return () => setHeader(id, false);
  }, [setHeader, id]);
  return setHeader ? <AlertButton alerts={alerts.filter((a) => a.wide === 'header')} /> : null;
}

/** A tab that stays loaded while another one is on screen: its top-bar icons, fixed parts and alerts are put away too. */
export function PhonePartsOff({ off, children }: { off: boolean; children: React.ReactNode }) {
  const frame = useContext(FrameContext);
  const value = useMemo<Frame | null>(
    () => (frame && off ? { slots: { search: null, actions: null, more: null, fixed: null, footer: null }, setBar: () => {}, setAlert: () => {}, header: frame.header, setHeader: () => {}, setPlace: () => {} } : frame),
    [frame, off],
  );
  return <FrameContext.Provider value={value}>{children}</FrameContext.Provider>;
}

// Stitch "Dominion Platforms" (web 1–8, phone 1–11, 29 Dec): the family tree and the pieces every Platforms screen shares.
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Btn, Chip, CloseX, IconBtn, PIcon, makerGradient, useEsc } from "../parts-database/kit/pdbKit";
import { ROUND } from "../parts-database/find/sectionShared";
import { answerLeave, usePending } from "../routes/leave";

const PHONE = "(max-width: 767px)";
export const useIsPhone = () => useSyncExternalStore(
  (tell) => { const m = window.matchMedia(PHONE); m.addEventListener("change", tell); return () => m.removeEventListener("change", tell); },
  () => window.matchMedia(PHONE).matches,
);

/** One car: a white car icon in its maker's colours. */
export function CarDot({ make, size = 40 }: { make: string; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full text-[#ffffff]" style={{ width: size, height: size, background: makerGradient(make) }}>
      <PIcon name="directions_car" size={Math.round(size * 0.46)} />
    </span>
  );
}

export type TreeNode = { key: string; make: string; label?: string; sub?: string; isNew?: boolean; onRemove?: () => void };
/** The family tree: sister cars as circles on one line. `loose` hangs on by a broken line. */
export function Tree({ nodes, size, cell, max = 99, loose, add, spread }: {
  nodes: TreeNode[];
  size: number;
  /** Width of one place on the line. */
  cell: number;
  max?: number;
  loose?: string[];
  add?: () => void;
  /** Share the room there is, up to `cell` each. */
  spread?: boolean;
}) {
  const shown = nodes.length > max ? nodes.slice(0, max - 1) : nodes;
  const more = nodes.length - shown.length;
  const line = (dashed: boolean) => (
    <span aria-hidden className={`absolute ${dashed ? "border-t-[3px] border-dashed border-[#c4b5fd]" : "h-[3px] bg-[#c4b5fd]"}`} style={{ top: size / 2 - 1.5, left: `calc(-50% + ${size / 2 + (dashed ? 6 : 0)}px)`, width: `calc(100% - ${size + (dashed ? 12 : 0)}px)` }} />
  );
  const place = { width: spread ? undefined : cell, maxWidth: cell, minWidth: spread ? size + 8 : undefined };
  const li = `relative flex flex-col items-center ${spread ? "flex-1" : "shrink-0"}`;
  return (
    <ul className="flex min-w-0" data-testid="platforms-tree">
      {shown.map((n, i) => (
        <li key={n.key} className={li} style={place}>
          {i > 0 ? line(Boolean(loose?.includes(n.key)) !== Boolean(loose?.includes(shown[i - 1].key))) : null}
          {n.onRemove ? (
            <button type="button" aria-label={`Take ${n.label} off`} onClick={n.onRemove} className="relative rounded-full">
              <CarDot make={n.make} size={size} />
              <span aria-hidden className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] shadow-sm"><PIcon name="close" size={14} /></span>
            </button>
          ) : <CarDot make={n.make} size={size} />}
          {n.isNew ? <span className="absolute rounded-full bg-[var(--pdb-solid)]" style={{ top: -14 }}><Chip tone="ok">New</Chip></span> : null}
          {n.label ? <span className="pdb-head mt-2 line-clamp-2 w-full break-words px-1 text-center text-[13px] font-bold leading-[18px] md:text-[14px]">{n.label}</span> : null}
          {n.sub ? <span className="line-clamp-1 w-full px-1 text-center text-[13px] text-[var(--pdb-muted)]">{n.sub}</span> : null}
        </li>
      ))}
      {more > 0 ? (
        <li className={li} style={place}>
          {line(false)}
          <span className="pdb-num flex items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[15px] text-[var(--pdb-accent)]" style={{ width: size, height: size }}>+{more}</span>
        </li>
      ) : null}
      {add ? (
        <li className={li} style={place}>
          {nodes.length ? line(false) : null}
          <button type="button" aria-label="Find another car" onClick={add} className="flex items-center justify-center rounded-full border-2 border-dashed border-[var(--pdb-control)] bg-[var(--pdb-solid)] text-[var(--pdb-accent)]" style={{ width: size, height: size }}><PIcon name="add" size={24} /></button>
        </li>
      ) : null}
    </ul>
  );
}

export function FamilyChip() {
  return <Chip tone="violet" icon="account_tree">Family</Chip>;
}

export function Tick({ on, square = false }: { on: boolean; square?: boolean }) {
  return (
    <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center ${square ? "rounded-[8px]" : "rounded-full"} ${on ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "border-2 border-[var(--pdb-control)]"}`}>
      {on ? <PIcon name="check" size={16} /> : null}
    </span>
  );
}

/** One car on one line: in the lists and in both pickers. With `on`, the whole row is the tick. */
export function CarRow({ make, title, line, chip, end, on, onClick, testId }: { make: string; title: string; line: string; chip?: ReactNode; end?: string; on?: boolean; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      {...(on === undefined ? {} : { role: "checkbox", "aria-checked": on })}
      onClick={onClick}
      className={`flex min-h-[72px] w-full items-center gap-3 rounded-[16px] px-3 py-2 text-left transition ${on ? "bg-[var(--pdb-tint)]" : "hover:bg-[var(--pdb-raised)]"}`}
    >
      {on === undefined ? null : <Tick on={on} />}
      <CarDot make={make} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="pdb-head break-words text-[16px] font-bold leading-5">{title}</span>
          {chip}
        </span>
        <span className="block break-words text-[13px] leading-5 text-[var(--pdb-muted)]">{line}</span>
      </span>
      {end ? <span className="shrink-0 text-[14px] font-semibold">{end}</span> : null}
      {on === undefined ? <PIcon name="chevron_right" size={20} className="text-[var(--pdb-faint)]" /> : null}
    </button>
  );
}

/** Two choices side by side: the lists, and a group's tabs. */
export function Switch<T extends string>({ value, options, onPick, label }: { value: T; options: Array<{ id: T; name: string; count: number }>; onPick: (id: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="pdb-glass flex w-full gap-1 rounded-[20px] p-1 md:inline-flex md:w-auto">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(o.id)}
            className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[16px] px-2 text-[14px] font-semibold transition md:min-h-[44px] md:flex-none md:px-5 ${on ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-text)]"}`}
          >
            {o.name} <span className="pdb-num">{o.count.toLocaleString("en-US")}</span>
          </button>
        );
      })}
    </div>
  );
}

export type MenuItem = { label: string; icon: string; danger?: boolean; href?: string; onClick?: () => void };
/** ⋯: everything that isn't the main button. */
export function Menu({ items, label = "More", quiet = false }: { items: MenuItem[]; label?: string; quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const toButton = () => box.current?.querySelector("button")?.focus();
  const move = (e: { key: string; preventDefault: () => void }) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); toButton(); } };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", key); };
  }, [open]);
  if (!items.length) return null;
  const row = (it: MenuItem) => `flex min-h-[48px] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[15px] font-semibold hover:bg-[var(--pdb-raised)] ${it.danger ? "text-[var(--pdb-danger)]" : "text-[var(--pdb-text)]"}`;
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`flex h-12 w-12 items-center justify-center rounded-full text-[var(--pdb-text)] md:h-11 md:w-11 ${quiet ? "hover:bg-[var(--pdb-raised)]" : "bg-[var(--pdb-raised)] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-solid)]"}`}>
        <PIcon name="more_horiz" size={22} />
      </button>
      {open ? (
        <div role="menu" onKeyDown={move} className="absolute right-0 top-full z-40 mt-1 w-[260px] rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
          {items.map((it) => it.href ? (
            <a key={it.label} role="menuitem" href={it.href} target="_blank" rel="noreferrer noopener" onClick={() => setOpen(false)} className={row(it)}><PIcon name={it.icon} size={20} />{it.label}</a>
          ) : (
            <button key={it.label} type="button" role="menuitem" onClick={() => { toButton(); setOpen(false); it.onClick?.(); }} className={row(it)}><PIcon name={it.icon} size={20} />{it.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Phone: the main button, always in the same place. */
export function PhoneFoot({ children }: { children: ReactNode }) {
  return <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 md:hidden [&>*]:w-full" data-testid="platforms-foot">{children}</div>;
}

function useFocusInside() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    // Tab goes round inside the open window, never to the page behind it.
    const key = (e: KeyboardEvent) => {
      const box = ref.current;
      if (e.key !== "Tab" || !box) return;
      const open = [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')].pop();
      if (open !== box) return;
      const all = [...box.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input, textarea")].filter((el) => el.offsetParent);
      const [first, last] = [all[0], all[all.length - 1]];
      if (!first) return;
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); before?.focus?.(); };
  }, []);
  return ref;
}

/** A step of a form: a full screen on a phone, a window on tablet and desktop. */
export function StepFrame({ title, step, back, onClose, busy, error, footer, children, testId }: {
  title: string;
  /** Phone: "1 of 3". */
  step?: string;
  back?: () => void;
  onClose: () => void;
  busy?: boolean;
  error?: string;
  footer: ReactNode;
  children: ReactNode;
  testId: string;
}) {
  const id = useId();
  const box = useFocusInside();
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { scroll.current?.scrollTo(0, 0); }, [title]);
  useEsc(onClose, busy);
  return (
    <div className="pdb fixed inset-x-0 bottom-0 top-[var(--dv-bar,0px)] z-[72] flex justify-center bg-[var(--pdb-overlay)] md:items-center md:p-6 md:backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} data-testid={testId} className="flex h-full w-full flex-col bg-[var(--pdb-canvas)] !outline-none md:h-auto md:max-h-[92vh] md:max-w-[760px] md:rounded-[32px] md:bg-[var(--pdb-solid)] md:shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)]">
        <div className="flex h-16 shrink-0 items-center gap-2 border-b border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 md:h-auto md:gap-3 md:border-0 md:bg-transparent md:px-8 md:pb-4 md:pt-7">
          <button type="button" aria-label={back ? "Back" : "Close"} onClick={back ?? onClose} disabled={busy} className={`${ROUND} md:hidden`}><PIcon name={back ? "arrow_back" : "close"} size={22} /></button>
          {back ? <span className="hidden md:block"><IconBtn icon="arrow_back" label="Back" onClick={back} disabled={busy} /></span> : null}
          <h2 id={id} className="pdb-head min-w-0 flex-1 text-center text-[17px] font-bold md:text-left md:text-[24px]">{title}</h2>
          <span className="pdb-num w-12 text-right text-[13px] text-[var(--pdb-muted)] md:hidden">{step}</span>
          <span className="hidden md:block"><CloseX onClick={onClose} disabled={busy} /></span>
        </div>
        <div ref={scroll} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4 md:gap-5 md:px-8 md:py-2">{children}</div>
        <div className="shrink-0 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 md:rounded-b-[32px] md:px-8 md:py-5">
          {error ? <p role="alert" className="mb-3 flex items-start gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{error}</p> : null}
          <div className="flex gap-3 md:justify-end max-md:[&>*]:flex-1">{footer}</div>
        </div>
      </div>
    </div>
  );
}

/** One question: a small window, or a sheet from the bottom on a phone. */
export function Ask({ title, children, top, yes, no, danger = true, busy, disabled, error, onYes, onNo, testId = "platforms-ask" }: {
  title: string;
  children?: ReactNode;
  top?: ReactNode;
  yes?: string;
  no: string;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  onYes?: () => void;
  onNo: () => void;
  testId?: string;
}) {
  const id = useId();
  const box = useFocusInside();
  useEsc(onNo, busy);
  return (
    <div className="pdb fixed inset-0 z-[80] flex items-end justify-center bg-[var(--pdb-overlay)] backdrop-blur-sm md:items-center md:p-6" onMouseDown={(e) => e.target === e.currentTarget && !busy && onNo()}>
      <div ref={box} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={id} data-testid={testId} className="flex max-h-[92vh] w-full flex-col items-center gap-4 overflow-y-auto rounded-t-[28px] bg-[var(--pdb-solid)] px-6 pb-[calc(24px+env(safe-area-inset-bottom))] pt-3 text-center !outline-none md:max-w-[520px] md:rounded-[32px] md:p-8">
        <span aria-hidden className="h-1.5 w-12 shrink-0 rounded-full bg-[var(--pdb-border)] md:hidden" />
        {top}
        <h2 id={id} className="pdb-head text-[20px] font-bold leading-7 md:text-[24px]">{title}</h2>
        {children ? <div className="flex flex-col gap-1 text-[15px] leading-6 text-[var(--pdb-muted)]">{children}</div> : null}
        {error ? <p role="alert" className="text-[14px] font-semibold text-[var(--pdb-danger)]">{error}</p> : null}
        <div className="mt-2 flex w-full flex-col-reverse gap-3 md:flex-row [&>*]:flex-1 max-md:[&>*]:flex-none">
          <Btn onClick={onNo} disabled={busy}>{no}</Btn>
          {yes ? <Btn kind={danger ? "dangerSolid" : "primary"} busy={busy} disabled={disabled} onClick={onYes}>{yes}</Btn> : null}
        </div>
      </div>
    </div>
  );
}

/** "Leave without saving?" for a half-filled form: from its ✕, the menu, or the browser's Back. */
export function LeaveQuestion() {
  if (!usePending()) return null;
  return <Ask title="Leave without saving?" yes="Leave" no="Keep going" onYes={() => answerLeave(true)} onNo={() => answerLeave(false)}>What you typed isn't saved.</Ask>;
}

/** After a refused save or Next: go to the first thing to put right, so it is on screen and read out. */
export function toFirstMistake() {
  requestAnimationFrame(() => {
    const open = [...document.querySelectorAll('[role="dialog"]')].pop();
    open?.querySelector<HTMLElement>('[aria-invalid="true"], [data-mistake]')?.focus();
  });
}

export function FieldBox({ label, tip, error, htmlFor, children }: { label: string; tip?: ReactNode; error?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1 text-[14px] font-semibold">
        <label htmlFor={htmlFor}>{label}</label>{tip}
      </span>
      {children}
      {error ? <span id={htmlFor ? `${htmlFor}-error` : undefined} className="text-[13px] font-semibold text-[var(--pdb-danger)]">{error}</span> : null}
    </div>
  );
}
/** A strip that says what will happen. */
export function Strip({ tone, icon, children }: { tone: "ok" | "warn" | "plain"; icon: string; children: ReactNode }) {
  const look = tone === "ok" ? "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)] font-semibold" : tone === "warn" ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)] font-semibold" : "border border-[var(--pdb-border)] bg-[var(--pdb-raised)] text-[var(--pdb-muted)]";
  return <div className={`flex items-start gap-3 rounded-[16px] px-4 py-3 text-[14px] leading-5 ${look}`}><PIcon name={icon} size={20} className="shrink-0" /><div className="flex min-w-0 flex-col gap-1">{children}</div></div>;
}

/** Shows a long list a part at a time: more comes as the end gets near. */
export function useMore(total: number, start: number, step = 60) {
  const [shown, setShown] = useState(Math.max(step, start));
  const seen = useRef<IntersectionObserver | null>(null);
  const end = useCallback((el: HTMLElement | null) => {
    seen.current?.disconnect();
    if (!el) return;
    seen.current = new IntersectionObserver((hits) => { if (hits.some((h) => h.isIntersecting)) setShown((n) => n + step); }, { rootMargin: "600px" });
    seen.current.observe(el);
  }, [step]);
  const reset = useCallback(() => setShown(step), [step]);
  return { shown: Math.min(shown, total), more: shown < total, reset, end };
}

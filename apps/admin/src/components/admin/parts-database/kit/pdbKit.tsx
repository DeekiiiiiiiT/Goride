/**
 * Parts database kit (theme dominion-aurora). Every Parts database page builds from these pieces only.
 * Colours come from kit/pdb.css variables so light and dark both work.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./pdb.css";

export function PIcon({ name, className = "", fill = false, size }: { name: string; className?: string; fill?: boolean; size?: number }) {
  return (
    <span
      aria-hidden
      className={`material-symbols-outlined ${className}`}
      style={{ ...(fill ? { fontVariationSettings: "'FILL' 1" } : {}), ...(size ? { fontSize: size } : {}) }}
    >
      {name}
    </span>
  );
}

/* ---------- buttons ---------- */
type BtnKind = "primary" | "secondary" | "danger" | "dangerSolid" | "quiet";
const BTN_BASE =
  "inline-flex min-h-[48px] md:min-h-[44px] items-center justify-center gap-2 rounded-[16px] px-5 text-[15px] font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100";
const BTN: Record<BtnKind, string> = {
  primary:
    "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)] hover:brightness-110 disabled:from-[var(--pdb-raised)] disabled:via-[var(--pdb-raised)] disabled:to-[var(--pdb-raised)] disabled:text-[var(--pdb-disabled)] disabled:shadow-none",
  secondary:
    "border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] text-[var(--pdb-accent)] hover:bg-[var(--pdb-raised)] disabled:border-[var(--pdb-border)] disabled:text-[var(--pdb-disabled)]",
  danger:
    "border-[1.5px] border-[var(--pdb-danger-border)] bg-[var(--pdb-solid)] text-[var(--pdb-danger)] hover:bg-[var(--pdb-danger-bg)] disabled:border-[var(--pdb-border)] disabled:text-[var(--pdb-disabled)]",
  dangerSolid: "bg-[#be123c] text-[#ffffff] hover:bg-[#9f1239] disabled:bg-[var(--pdb-raised)] disabled:text-[var(--pdb-disabled)]",
  quiet: "bg-[var(--pdb-raised)] text-[var(--pdb-text)] hover:bg-[var(--pdb-tint)] disabled:text-[var(--pdb-disabled)]",
};
export function btnClass(kind: BtnKind = "secondary", extra = "") {
  return `${BTN_BASE} ${BTN[kind]} ${extra}`;
}
export function Btn({
  kind = "secondary",
  icon,
  children,
  className = "",
  busy,
  disabled,
  title,
  ...rest
}: {
  kind?: BtnKind;
  icon?: string;
  children?: ReactNode;
  className?: string;
  busy?: boolean;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  return (
    <button type="button" className={btnClass(kind, className)} disabled={disabled || busy} aria-busy={busy || undefined} title={title} {...rest}>
      {busy ? <PIcon name="progress_activity" className="animate-spin text-[18px]" /> : icon ? <PIcon name={icon} className="text-[18px]" /> : null}
      {children}
    </button>
  );
}
/** Small row button (Details, Why it fits): 44px tall, still a real button. */
export function RowBtn({ children, ...rest }: { children: ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  return (
    <button
      type="button"
      className="inline-flex min-h-[48px] shrink-0 md:min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-4 text-[13px] font-semibold text-[var(--pdb-accent)] transition hover:bg-[var(--pdb-raised)] disabled:border-[var(--pdb-border)] disabled:text-[var(--pdb-disabled)]"
      {...rest}
    >
      {children}
    </button>
  );
}
export function IconBtn({ icon, label, onClick, disabled }: { icon: string; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-12 w-12 md:h-11 md:w-11 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] transition hover:bg-[var(--pdb-raised)] disabled:text-[var(--pdb-disabled)]"
    >
      <PIcon name={icon} className="text-[20px]" />
    </button>
  );
}

/* ---------- chips ---------- */
export type ChipTone = "ok" | "warn" | "slate" | "violet" | "plain";
const CHIP: Record<ChipTone, string> = {
  ok: "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]",
  warn: "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]",
  slate: "bg-[var(--pdb-slate-bg)] text-[var(--pdb-slate)]",
  violet: "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]",
  plain: "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]",
};
export function Chip({ tone = "plain", icon, children, testId }: { tone?: ChipTone; icon?: string; children: ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-flex min-h-[28px] items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-semibold ${CHIP[tone]}`}>
      {icon ? <PIcon name={icon} fill className="text-[14px]" /> : null}
      {children}
    </span>
  );
}
export function StatusChip({ status }: { status: "verified" | "needs_checking" | string | null | undefined }) {
  return status === "verified" ? (
    <Chip tone="ok" icon="check">Confirmed</Chip>
  ) : (
    <Chip tone="warn" icon="schedule">Needs checking</Chip>
  );
}
/** Choice pill (years, engine, drive, place). Pressed = solid violet. */
export function Pill({ on, onClick, children, disabled, testId }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
      className={`inline-flex min-h-[48px] md:min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition ${
        on
          ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)] shadow-[0_6px_14px_-6px_rgba(109,74,255,0.6)]"
          : "bg-[var(--pdb-raised)] text-[var(--pdb-muted)] hover:text-[var(--pdb-text)] disabled:text-[var(--pdb-disabled)]"
      }`}
    >
      {children}
    </button>
  );
}

/* ---------- layout ---------- */
export function Card({ children, className = "", testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <section data-testid={testId} className={`pdb-glass rounded-[24px] p-4 md:p-6 ${className}`}>
      {children}
    </section>
  );
}
export function Crumbs({ parts }: { parts: Array<{ label: string; onClick?: () => void }> }) {
  return (
    <nav aria-label="Where you are" className="flex flex-wrap items-center gap-2">
      {parts.map((p, i) => (
        <span key={`${p.label}-${i}`} className="flex items-center gap-2">
          {i > 0 ? <span className="text-[13px] text-[var(--pdb-faint)]">›</span> : null}
          {p.onClick ? (
            <button
              type="button"
              onClick={p.onClick}
              className="min-h-[48px] md:min-h-[44px] rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 text-[13px] font-semibold text-[var(--pdb-muted)] transition hover:text-[var(--pdb-text)]"
            >
              {p.label}
            </button>
          ) : (
            <span aria-current="page" className="rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-1.5 text-[13px] font-semibold text-[var(--pdb-text)]">
              {p.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}
export function GroupTitle({ dot, children, right }: { dot?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="pdb-head flex items-center gap-2.5 text-[17px] font-bold">
        {dot ? <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: dot }} /> : null}
        {children}
      </h3>
      {right}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder,
  label,
  autoFocus,
  testId,
  onKeyDown,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  autoFocus?: boolean;
  testId?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <PIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-faint)]" />
      <input
        type="search"
        value={value}
        autoFocus={autoFocus}
        data-testid={testId}
        onKeyDown={onKeyDown}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-12 w-full rounded-[16px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] pl-12 pr-4 text-[15px] text-[var(--pdb-text)] placeholder:text-[var(--pdb-faint)] focus:border-[var(--pdb-primary)] focus:outline-none"
      />
    </label>
  );
}
export const FIELD =
  "min-h-[48px] w-full rounded-[16px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-4 text-[15px] text-[var(--pdb-text)] placeholder:text-[var(--pdb-faint)] focus:border-[var(--pdb-primary)] focus:outline-none disabled:text-[var(--pdb-disabled)]";

/** (i) tip: opens a small in-page bubble; no browser pop-up. */
export function InfoTip({ text, label = "More information" }: { text: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-12 w-12 md:h-11 md:w-11 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-muted)]"
      >
        <PIcon name="info" className="text-[20px]" />
      </button>
      {open ? (
        <span role="note" className="absolute left-0 top-12 z-30 w-72 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 text-[13px] leading-5 text-[var(--pdb-text)] shadow-[var(--pdb-shadow)]">
          {text}
        </span>
      ) : null}
    </span>
  );
}

/** Maker colour worlds (theme makerToyota / Honda / Nissan / other A,B). */
const MAKER: Record<string, [string, string]> = {
  toyota: ["#ff5f6d", "#ffc371"],
  honda: ["#4776e6", "#8e54e9"],
  nissan: ["#11998e", "#38ef7d"],
  daihatsu: ["#ff5fa2", "#ffb86b"],
  subaru: ["#38bdf8", "#6366f1"],
  mazda: ["#f43f5e", "#a855f7"],
  suzuki: ["#84cc16", "#14b8a6"],
  mitsubishi: ["#f59e0b", "#ef4444"],
};
const OTHER: Array<[string, string]> = [["#ff5fa2", "#ffb86b"], ["#38bdf8", "#6366f1"]];
export function makerColours(make: string): [string, string] {
  const key = make.trim().toLowerCase();
  if (MAKER[key]) return MAKER[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHER[h % OTHER.length];
}
export const makerGradient = (make: string, deg = 135) => {
  const [a, b] = makerColours(make);
  return `linear-gradient(${deg}deg, ${a} 0%, ${b} 100%)`;
};

/** Area colour worlds (brakes, electrical…) keyed by words in the area name. */
const AREAS: Array<[RegExp, string, string, string]> = [
  [/brake/i, "#f97316", "#e11d48", "album"],
  [/batter|electr|light/i, "#eab308", "#f97316", "bolt"],
  [/suspens|steer/i, "#3b82f6", "#8b5cf6", "settings_input_component"],
  [/cool|climate|air ?con|hvac/i, "#0ea5e9", "#6366f1", "ac_unit"],
  [/engine/i, "#6d4aff", "#a855f7", "engineering"],
  [/belt|hose/i, "#f43f5e", "#f97316", "cable"],
  [/filter|fluid|oil/i, "#14b8a6", "#22c55e", "water_drop"],
  [/exhaust/i, "#14b8a6", "#6366f1", "air"],
  [/trans|drive|clutch/i, "#6d4aff", "#a855f7", "settings"],
  [/tyre|tire|wheel/i, "#3b82f6", "#8b5cf6", "tire_repair"],
  [/body|mirror|glass/i, "#ec4899", "#8b5cf6", "directions_car"],
];
/** The catalogue stores short area slugs ("brakes", "oil") that are not icon names: map them, else use the area's own icon. */
const AREA_SLUG_ICON: Record<string, string> = {
  brakes: "album", oil: "oil_barrel", droplet: "water_drop", wind: "air", suspension: "swap_driving_apps",
  steering: "swap_driving_apps", tires: "tire_repair", gears: "settings", belt: "cable", hoses: "cable",
  hvac: "air", lighting: "lightbulb", transmission: "settings", filter: "filter_alt", battery: "battery_full",
};
const KNOWN_ICONS = new Set(["bolt", "category", "air", "lightbulb", "settings", "build", "album", "cable", "healing"]);
function safeIcon(icon: string | null | undefined): string | null {
  const key = String(icon ?? "").trim().toLowerCase();
  if (!key) return null;
  if (AREA_SLUG_ICON[key]) return AREA_SLUG_ICON[key];
  if (key.includes("_") || KNOWN_ICONS.has(key)) return key;
  return null;
}
export function areaWorld(name: string, icon?: string | null): { from: string; to: string; icon: string } {
  const hit = AREAS.find(([re]) => re.test(name));
  const own = safeIcon(icon);
  if (hit) return { from: hit[1], to: hit[2], icon: own || hit[3] };
  return { from: "#6d4aff", to: "#a855f7", icon: own || "category" };
}
export function Blob({ from, to, icon, size = 56 }: { from: string; to: string; icon: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full text-[#ffffff] shadow-[0_12px_24px_-8px_rgba(225,29,72,0.35)]"
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` }}
    >
      <PIcon name={icon} fill size={Math.round(size / 2)} />
    </span>
  );
}

/* ---------- overlays ---------- */
/** Open overlays, newest last: Escape only closes the top one (a dialog over a sheet closes alone). */
const escStack: symbol[] = [];
export function useEsc(onClose: () => void, busy?: boolean) {
  const me = useRef(Symbol("overlay"));
  useEffect(() => {
    const id = me.current;
    escStack.push(id);
    return () => {
      const i = escStack.lastIndexOf(id);
      if (i >= 0) escStack.splice(i, 1);
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      if (escStack[escStack.length - 1] !== me.current) return;
      onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, busy]);
}
export function CloseX({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return <IconBtn icon="close" label="Close" onClick={onClick} disabled={disabled} />;
}
/** Centred dialog on desktop, bottom sheet on phone. */
export function Dialog({
  title,
  onClose,
  busy,
  width = 560,
  children,
  footer,
  testId,
}: {
  title: ReactNode;
  onClose: () => void;
  busy?: boolean;
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}) {
  const id = useId();
  useEsc(onClose, busy);
  return (
    <div
      className="pdb fixed inset-0 z-[70] flex items-end justify-center bg-[var(--pdb-overlay)] backdrop-blur-sm md:items-center md:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        data-testid={testId}
        className="flex max-h-[92vh] w-full flex-col rounded-t-[32px] bg-[var(--pdb-solid)] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] md:rounded-[32px]"
        style={{ maxWidth: width }}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6 md:px-8 md:pt-8">
          <h2 id={id} className="pdb-head text-[22px] font-bold leading-7">{title}</h2>
          <CloseX onClick={onClose} disabled={busy} />
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4 md:px-8">{children}</div>
        {footer ? (
          <div className="flex flex-col-reverse gap-3 border-t border-[var(--pdb-border)] px-6 py-4 md:flex-row md:justify-end md:px-8 md:py-5">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}
/** Side sheet on desktop (right, full height), full-height bottom sheet on phone. */
export function Sheet({
  onClose,
  children,
  footer,
  label,
  width = 560,
  testId,
}: {
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  label: string;
  width?: number;
  testId?: string;
}) {
  useEsc(onClose);
  return (
    <div className="pdb fixed inset-0 z-[65] flex items-end justify-end bg-[var(--pdb-overlay)] backdrop-blur-sm md:items-stretch" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        className="flex h-[94vh] w-full flex-col rounded-t-[32px] bg-[var(--pdb-canvas)] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] md:h-full md:rounded-l-[32px] md:rounded-tr-none"
        style={{ maxWidth: width }}
      >
        <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-[var(--pdb-border)] md:hidden" />
        <div className="flex-1 overflow-y-auto px-5 py-5 md:px-8 md:py-8">{children}</div>
        {footer ? <div className="flex flex-col-reverse gap-3 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-5 py-4 md:flex-row md:px-8">{footer}</div> : null}
      </aside>
    </div>
  );
}

/* ---------- shared states (S1–S6) ---------- */
export function LoadingTiles({ count = 6, testId = "pdb-loading" }: { count?: number; testId?: string }) {
  return (
    <div data-testid={testId} aria-busy="true" aria-label="Loading" className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="pdb-skel h-36 rounded-[24px]" />
      ))}
    </div>
  );
}
function StateBox({ icon, title, children, actions, testId, tone = "violet" }: { icon: string; title: string; children?: ReactNode; actions?: ReactNode; testId: string; tone?: "violet" | "warn" }) {
  return (
    <div data-testid={testId} className="flex flex-col items-center gap-4 rounded-[24px] border-2 border-dashed border-[var(--pdb-border)] bg-[var(--pdb-surface)] px-6 py-12 text-center">
      <span className={`flex h-16 w-16 items-center justify-center rounded-full ${tone === "warn" ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"}`}>
        <PIcon name={icon} className="text-[30px]" />
      </span>
      <p className="pdb-head text-[17px] font-bold">{title}</p>
      {children ? <div className="max-w-md text-[14px] text-[var(--pdb-muted)]">{children}</div> : null}
      {actions ? <div className="flex flex-wrap justify-center gap-3">{actions}</div> : null}
    </div>
  );
}
export function CouldNotLoad({ onRetry }: { onRetry: () => void }) {
  return (
    <StateBox icon="cloud_off" title="Couldn't load this. Nothing was changed." testId="pdb-error" tone="warn" actions={<Btn kind="primary" icon="refresh" onClick={onRetry}>Try again</Btn>} />
  );
}
export function NoMatch({ text, onClear, extra, clearLabel = "Clear search" }: { text: string; onClear: () => void; extra?: ReactNode; clearLabel?: string }) {
  return <StateBox icon="search_off" title={text} testId="pdb-no-match" actions={<><Btn onClick={onClear}>{clearLabel}</Btn>{extra}</>} />;
}
export function NotAllowed({ onBack, extra }: { onBack?: () => void; extra?: ReactNode }) {
  return <StateBox icon="lock" title="Only the owner can do this." testId="pdb-not-allowed" actions={<>{onBack ? <Btn onClick={onBack}>Back</Btn> : null}{extra}</>} />;
}
export function Empty({ title = "Nothing here yet.", children, action }: { title?: string; children?: ReactNode; action?: ReactNode }) {
  return <StateBox icon="inventory_2" title={title} testId="pdb-empty" actions={action}>{children}</StateBox>;
}
export function ConfirmDanger({
  title,
  body,
  confirmLabel,
  keepLabel = "Keep it",
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  keepLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      busy={busy}
      width={480}
      testId="pdb-confirm"
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>{keepLabel}</Btn>
          <Btn kind="dangerSolid" busy={busy} onClick={onConfirm}>{confirmLabel}</Btn>
        </>
      }
    >
      {body ? <div className="text-[15px] text-[var(--pdb-muted)]">{body}</div> : null}
    </Dialog>
  );
}

/** ⋯ on a row: the actions that aren't the main one. */
export function RowMenu({ items }: { items: Array<{ label: string; danger?: boolean; onClick: () => void }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Row actions" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--pdb-raised)]">
        <PIcon name="more_horiz" className="text-[22px]" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-12 z-30 flex w-60 flex-col rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
          {items.map((it) => (
            <button key={it.label} role="menuitem" type="button" onClick={() => { setOpen(false); it.onClick(); }} className={`min-h-[44px] rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)] ${it.danger ? "text-[var(--pdb-danger)]" : ""}`}>
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

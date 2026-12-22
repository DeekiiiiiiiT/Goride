/**
 * The shared Fuel kit (plan §5, §14 S3): one page frame, one board header, one set of states.
 * Every Fuel page (Home, Stations, Station checks, Prices, Refineries, Analytics, Gas-card programs) uses these,
 * so the look and the behaviour stay the same everywhere. Look: the owner's Stitch "Fuel control room".
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, CloudOff, Info, MoreHorizontal, RefreshCw, SearchX, WifiOff } from "lucide-react";
import "./fuelKit.css";

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

export const timeOnly = (ms: number | string) =>
  new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", hour: "numeric", minute: "2-digit" }).format(new Date(ms));

/** The page frame: the Fuel colours, the soft glow canvas and the content width. */
export function FuelPage({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="fd fd-canvas -m-4 lg:-m-8 p-4 lg:p-8">
      <div className={`fd-content mx-auto space-y-5 ${wide ? "max-w-[1280px]" : "max-w-[1180px]"}`}>{children}</div>
    </div>
  );
}

/** Shown at the top of a page while the device is offline (the last answer stays on screen). */
export function OfflineBar({ updatedAt, onRetry }: { updatedAt?: number; onRetry: () => void }) {
  return (
    <div className="fd-offline" role="status">
      <WifiOff size={18} aria-hidden />
      <p className="flex-1 text-sm font-semibold">You're offline{updatedAt ? ` · showing ${timeOnly(updatedAt)}` : ""}</p>
      <button type="button" className="fd-btn fd-btn-ghost !min-h-[36px] !px-4" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

export type Crumb = { label: string; page?: string };

/**
 * The dark control-board header: breadcrumb, title, an optional (i) tip, the page's actions
 * (main button, ⋯, Refresh) and whatever the page puts underneath (gauges or meters).
 */
export function FuelBoard({
  crumbs,
  title,
  tip,
  updated,
  actions,
  onRefresh,
  refreshing,
  onNavigate,
  children,
}: {
  crumbs: Crumb[];
  title: string;
  tip?: string;
  updated?: string | null;
  actions?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  onNavigate?: (page: string) => void;
  children?: ReactNode;
}) {
  const [showTip, setShowTip] = useState(false);
  return (
    <section className="fd-board" aria-label="Summary">
      <div className="fd-board-grid" aria-hidden />
      <div className="fd-board-glow" aria-hidden />
      <div className="relative z-10 flex flex-col gap-5 p-5 md:p-7">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <nav className="fd-crumbs" aria-label="Breadcrumb">
              {crumbs.map((c, i) => (
                <span key={c.label} className="inline-flex items-center gap-1.5">
                  {i > 0 ? <ChevronRight size={14} aria-hidden /> : null}
                  {c.page && i < crumbs.length - 1 ? (
                    <button type="button" onClick={() => onNavigate?.(c.page!)}>
                      {c.label}
                    </button>
                  ) : (
                    <span aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c.label}</span>
                  )}
                </span>
              ))}
            </nav>
            <div className="mt-1 flex items-center gap-2">
              <h1 className="text-3xl md:text-[40px] font-extrabold tracking-tight leading-tight">{title}</h1>
              {tip ? (
                <button type="button" className="fd-info" aria-label={`About ${title}`} aria-expanded={showTip} onClick={() => setShowTip((v) => !v)}>
                  <Info size={16} />
                </button>
              ) : null}
            </div>
            {tip && showTip ? <p className="mt-2 max-w-xl text-sm fd-board-muted">{tip}</p> : null}
          </div>
          <div className="flex items-center gap-3">
            {updated ? <span className="text-sm fd-board-muted max-md:hidden">Updated {updated}</span> : null}
            {actions}
            {onRefresh ? (
              <button type="button" className="fd-board-btn" onClick={onRefresh} disabled={refreshing} aria-label="Refresh">
                <RefreshCw size={18} className={refreshing ? "animate-spin" : ""} />
                <span className="max-md:hidden">Refresh</span>
              </button>
            ) : null}
          </div>
        </div>
        {updated ? <p className="-mt-4 text-sm fd-board-muted md:hidden">Updated {updated}</p> : null}
        {children}
      </div>
    </section>
  );
}

/** A flat meter on the board: a big number, a label and a thin coloured bar. */
export function Meter({ label, value, fill, colour, onClick }: { label: string; value: string; fill: number; colour: string; onClick?: () => void }) {
  const body = (
    <>
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="fd-num text-[26px] md:text-[30px] font-extrabold tabular-nums leading-tight">{value}</span>
        <span className="text-sm fd-board-muted">{label}</span>
      </div>
      <div className="fd-meter-track" aria-hidden>
        <div style={{ width: `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`, background: colour }} />
      </div>
    </>
  );
  return onClick ? (
    <button type="button" className="fd-meter fd-meter-btn text-left" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="fd-meter">{body}</div>
  );
}

/** A 270° ring gauge (Fuel home board). `fill` is 0–1. */
export function Gauge({
  value,
  of,
  label,
  caption,
  fill,
  colour,
  badge,
  onClick,
}: {
  value: string;
  of?: string;
  label: string;
  caption: string;
  fill: number;
  colour: string;
  badge?: ReactNode;
  onClick?: () => void;
}) {
  const arc = 226.2; // 270° of a r=48 circle
  const on = Math.max(0, Math.min(1, fill)) * arc;
  return (
    <button type="button" className="fd-gauge" onClick={onClick} aria-label={`${label}: ${value}${of ? ` of ${of}` : ""}. ${caption}`}>
      <span className="fd-gauge-ring">
        <svg viewBox="0 0 120 120" aria-hidden>
          <circle cx="60" cy="60" r="48" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${arc} 301.6`} />
          {on > 0 ? (
            <circle
              cx="60"
              cy="60"
              r="48"
              fill="none"
              stroke={colour}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={`${on} 301.6`}
              style={{ filter: `drop-shadow(0 0 8px ${colour}8c)` }}
            />
          ) : null}
        </svg>
        <span className="fd-gauge-mid">
          <span className="flex items-baseline gap-1 tabular-nums">
            <span className={`fd-num font-extrabold ${value.length > 6 ? "text-lg md:text-xl" : "text-2xl md:text-[28px]"}`}>{value}</span>
            {of ? <span className="text-xs fd-board-muted">/ {of}</span> : null}
          </span>
          <span className="fd-gauge-label fd-board-muted max-md:hidden">{label}</span>
        </span>
      </span>
      <span className="text-sm font-semibold md:hidden">{label}</span>
      <span className="fd-gauge-caption">
        <span>{caption}</span>
        {badge}
      </span>
    </button>
  );
}

/** The ⋯ menu: every action that isn't the page's main button. Closes on pick, Escape or a click outside. */
export function MoreMenu({ label = "More actions", items, onBoard }: { label?: string; items: { label: string; onPick: () => void; danger?: boolean; hidden?: boolean }[]; onBoard?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className={onBoard ? "fd-board-btn" : "fd-icon-btn"} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal size={20} />
      </button>
      {open ? (
        <div className="fd-menu" role="menu">
          {shown.map((i) => (
            <button
              key={i.label}
              type="button"
              role="menuitem"
              className={i.danger ? "fd-menu-item fd-menu-danger" : "fd-menu-item"}
              onClick={() => {
                setOpen(false);
                i.onPick();
              }}
            >
              {i.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function StateCard({ tone, icon, title, text, children }: { tone: "success" | "danger" | "muted"; icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="fd-state" role={tone === "danger" ? "alert" : undefined}>
      <span className="fd-state-icon" data-tone={tone}>
        {icon}
      </span>
      <p className="text-2xl font-extrabold fd-heading">{title}</p>
      <p className="fd-muted">{text}</p>
      {children ? <div className="mt-2 flex w-full justify-center">{children}</div> : null}
    </div>
  );
}

/** Couldn't load: says nothing changed and offers Try again. */
export function LoadError({ what, onRetry, busy }: { what: string; onRetry: () => void; busy?: boolean }) {
  return (
    <StateCard tone="danger" icon={<CloudOff size={28} />} title={`Couldn't load ${what}`} text="Nothing was changed. Check your connection and try again.">
      <button type="button" className="fd-btn fd-btn-primary" onClick={onRetry} disabled={busy}>
        <RefreshCw size={18} className={busy ? "animate-spin" : ""} /> Try again
      </button>
    </StateCard>
  );
}

/** Filters or search found nothing. */
export function NoMatch({ onReset, what = "stations" }: { onReset: () => void; what?: string }) {
  return (
    <StateCard tone="muted" icon={<SearchX size={28} />} title="No match" text={`No ${what} match these filters.`}>
      <button type="button" className="fd-btn fd-btn-secondary" onClick={onReset}>
        Reset filters
      </button>
    </StateCard>
  );
}

/** Grey bars in the shape of a list while it loads. */
export function ListSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div className="space-y-2" aria-label={label} aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="fd-glass rounded-2xl p-4 flex items-center gap-4 animate-pulse">
          <div className="h-[56px] w-[72px] rounded-xl max-md:hidden" style={{ background: "var(--fd-raised)" }} />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-1/2 rounded-full" style={{ background: "var(--fd-raised)" }} />
            <div className="h-3 w-1/3 rounded-full" style={{ background: "var(--fd-raised)" }} />
          </div>
          <div className="h-10 w-10 rounded-full" style={{ background: "var(--fd-raised)" }} />
        </div>
      ))}
    </div>
  );
}

/** A short message at the bottom of the screen that goes away on its own. */
export function Toast({ text, onDone }: { text: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(onDone, 6000);
    return () => clearTimeout(t);
  }, [text, onDone]);
  return text ? (
    <div className="fd-toast" role="status">
      {text}
    </div>
  ) : null;
}

/** Each fuel grade's word and colour, the same on every Fuel page. */
export const GRADES: Record<string, { label: string; colour: string }> = {
  e10_87: { label: "Gasolene 87", colour: "#10b981" },
  e10_90: { label: "Gasolene 90", colour: "#e11d48" },
  diesel: { label: "Auto diesel", colour: "#d97706" },
  ulsd: { label: "ULSD", colour: "#2563eb" },
};
export const gradeLabel = (g: string) => GRADES[g]?.label ?? g;
export const gradeColour = (g: string) => GRADES[g]?.colour ?? "#64748b";

/**
 * Sheets and pop-overs render here: at the top of the page, above Dominion's own top bar and menu
 * (a sheet inside the page sat under them). Keeps the Fuel colours by wrapping in a bare .fd layer.
 */
export function SheetLayer({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(<div className="fd fd-layer">{children}</div>, document.body);
}

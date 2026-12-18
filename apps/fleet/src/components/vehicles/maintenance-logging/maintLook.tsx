import React from "react";
import { ChevronRight, Loader2, RefreshCw, SearchX } from "lucide-react";
import { cn } from "../../ui/utils";
import { btn, headingFont } from "../../settings/settingsLook";
import "./maintLook.css";

/**
 * Stitch Maintenance look (projects "Roam Fleet Maintenance Hub" web + phone, 17 Dec). Look only; no data here.
 * Buttons and the heading font are shared with Settings so the sections match.
 */
export { btn, headingFont };

/** Pop-up that slides up from the bottom on phones (grab-handle drawer), centred card elsewhere. */
export const sheetOnPhone =
  "rmt rounded-[28px] border-[#eef0f6] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]";

/** Long pop-up that becomes a full-screen step on phones (sticky footer inside). */
export const fullOnPhone =
  "rmt rounded-[28px] border-[#eef0f6] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0";

export function MCard({ className, children, ...rest }: React.HTMLAttributes<HTMLElement> & { children: React.ReactNode }) {
  return (
    <section
      {...rest}
      className={cn(
        "rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-6",
        "dark:border-slate-800 dark:bg-slate-900",
        className,
      )}
    >
      {children}
    </section>
  );
}

const chipTones = {
  emerald: "bg-[#d1fae5] text-[#047857]",
  amber: "bg-[#fef3c7] text-[#b45309]",
  rose: "bg-[#ffe4e6] text-[#be123c]",
  violet: "bg-[#ede9fe] text-[#6d28d9]",
  indigo: "bg-[#e0e7ff] text-[#4338ca]",
  neutral: "bg-[#f1f5f9] text-[#334155]",
} as const;
export type ChipTone = keyof typeof chipTones;

/** Status chip: always a word and a dot, never wraps. */
export function MChip({ tone, children, className }: { tone: ChipTone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5",
        chipTones[tone],
        className,
      )}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

/** Small rounded plate box. */
export function PlateBox({ plate }: { plate?: string | null }) {
  if (!plate) return null;
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold leading-5 text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
      {plate}
    </span>
  );
}

const edgeTones = {
  rose: { edge: "bg-[#e11d48]", circle: "bg-[#ffe4e6] text-[#e11d48]" },
  violet: { edge: "bg-[#7c3aed]", circle: "bg-[#ede9fe] text-[#7c3aed]" },
  slate: { edge: "bg-[#64748b]", circle: "bg-[#f1f5f9] text-[#475569]" },
  indigo: { edge: "bg-[#4f46e5]", circle: "bg-[#e0e7ff] text-[#4f46e5]" },
  amber: { edge: "bg-[#d97706]", circle: "bg-[#fef3c7] text-[#d97706]" },
  sky: { edge: "bg-[#0ea5e9]", circle: "bg-[#e0f2fe] text-[#0284c7]" },
} as const;
export type EdgeTone = keyof typeof edgeTones;

/** Number card: 4px coloured top edge, tinted icon circle, big number, label, helper line. */
export function StatCard({
  tone,
  icon,
  value,
  label,
  helper,
  onClick,
  compact,
  testId,
}: {
  tone: EdgeTone;
  icon: React.ReactNode;
  value: React.ReactNode;
  label: string;
  helper?: React.ReactNode;
  onClick?: () => void;
  compact?: boolean;
  testId?: string;
}) {
  const t = edgeTones[tone];
  const body = (
    <>
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-1", t.edge)} />
      <span aria-hidden className={cn("inline-flex items-center justify-center rounded-full", t.circle, compact ? "h-10 w-10" : "h-11 w-11")}>
        {icon}
      </span>
      <span
        className={cn(
          "mt-3 block font-extrabold tabular-nums leading-tight text-[#0b1026] dark:text-slate-50",
          // Long amounts (e.g. −J$270,660.00) shrink so a half-width phone card never cuts them off.
          compact
            ? typeof value === "string" && value.length > 11
              ? "text-[19px]"
              : "text-[24px]"
            : "text-[26px] xl:text-[30px]",
          "break-words",
        )}
        style={headingFont}
      >
        {value}
      </span>
      <span className={cn("mt-1 block font-semibold text-[#0b1026] dark:text-slate-100", compact ? "text-[12px] font-medium leading-4 text-[#475569]" : "text-[15px] leading-5")}>
        {label}
      </span>
      {helper && !compact ? <span className="mt-1 block text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">{helper}</span> : null}
    </>
  );
  const cls = cn(
    "relative overflow-hidden rounded-[20px] border border-[#eef0f6] bg-white text-left shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900 md:rounded-[24px]",
    compact ? "p-3.5" : "p-5",
  );
  return onClick ? (
    <button type="button" onClick={onClick} data-testid={testId} className={cn(cls, "transition hover:-translate-y-0.5 hover:shadow-[0_24px_44px_-20px_rgba(79,70,229,0.35)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#c7d2fe]")}>
      {body}
    </button>
  ) : (
    <div className={cls} data-testid={testId}>
      {body}
    </div>
  );
}

/** Page header: title + one quiet line on the left, buttons on the right. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-[32px] font-extrabold leading-10 tracking-[-0.02em] text-[#0b1026] dark:text-slate-50 md:text-[36px] md:leading-[44px]" style={headingFont}>
          {title}
        </h1>
        {subtitle ? <p className="mt-1 text-[15px] leading-[22px] text-[#475569] dark:text-slate-400">{subtitle}</p> : null}
      </div>
      {actions ? <div className="grid grid-cols-2 gap-3 md:flex md:shrink-0">{actions}</div> : null}
    </div>
  );
}

/** Phone home row: tinted icon circle, label, helper, count pill, chevron. */
export function PhoneNavRow({
  icon,
  tone,
  label,
  helper,
  count,
  onClick,
  testId,
}: {
  icon: React.ReactNode;
  tone: EdgeTone;
  label: string;
  helper?: string;
  count?: number | null;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="flex min-h-[76px] w-full items-center gap-4 rounded-[20px] border border-[#eef0f6] bg-white px-4 py-3 text-left shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] transition active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900"
    >
      <span aria-hidden className={cn("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full", edgeTones[tone].circle)}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {label}
        </span>
        {helper ? <span className="block truncate text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">{helper}</span> : null}
      </span>
      {count != null ? (
        <span className="inline-flex min-w-[32px] shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] px-2.5 py-1 text-[13px] font-semibold tabular-nums text-[#334155] dark:bg-slate-800 dark:text-slate-200">
          {count}
        </span>
      ) : null}
      <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-[#94a3b8]" />
    </button>
  );
}

/** Count pill inside a tab. */
export function TabCount({ n, tone }: { n: number; tone: "amber" | "rose" | "neutral" }) {
  const cls =
    tone === "rose"
      ? "bg-[#ffe4e6] text-[#be123c]"
      : tone === "amber"
        ? "bg-[#fef3c7] text-[#b45309]"
        : "bg-[#f1f5f9] text-[#334155]";
  return (
    <span className={cn("ml-1 inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 text-[12px] font-bold tabular-nums leading-5", cls)}>
      {n}
    </span>
  );
}

/** One shared look for the loading, couldn't-load, empty and no-match states. */
export function StateLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <MCard>
      <div role="status" aria-label={label} className="space-y-3">
        <div className="flex items-center gap-2 text-[14px] text-[#64748b]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {label}
        </div>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60" />
        ))}
      </div>
    </MCard>
  );
}

export function StateError({ title, message, onRetry }: { title: string; message?: string; onRetry?: () => void }) {
  return (
    <MCard className="flex flex-col items-center gap-3 py-10 text-center">
      <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#ffe4e6] text-[#e11d48]">
        <span className="material-symbols-outlined text-[24px]">cloud_off</span>
      </span>
      <h3 className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
        {title}
      </h3>
      {message ? <p className="max-w-md text-[15px] leading-[22px] text-[#475569] dark:text-slate-400">{message}</p> : null}
      {onRetry ? (
        <button type="button" onClick={onRetry} className={cn(btn.secondary, "mt-1")}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          Try again
        </button>
      ) : null}
    </MCard>
  );
}

export function StateEmpty({
  icon = "directions_car",
  title,
  message,
  action,
}: {
  icon?: string;
  title: string;
  message?: string;
  action?: React.ReactNode;
}) {
  return (
    <MCard className="flex flex-col items-center gap-3 py-10 text-center">
      <span aria-hidden className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#e0e7ff] to-[#e0f2fe] text-[#4f46e5]">
        <span className="material-symbols-outlined text-[28px]">{icon}</span>
      </span>
      <h3 className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
        {title}
      </h3>
      {message ? <p className="max-w-md text-[15px] leading-[22px] text-[#475569] dark:text-slate-400">{message}</p> : null}
      {action}
    </MCard>
  );
}

export function StateNoMatch({ message = "Nothing matches your search or filters.", onClear }: { message?: string; onClear?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#f1f5f9] text-[#64748b]">
        <SearchX className="h-6 w-6" />
      </span>
      <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{message}</p>
      {onClear ? (
        <button type="button" onClick={onClear} className={btn.secondary}>
          Clear search and filters
        </button>
      ) : null}
    </div>
  );
}

/** Phone tab screen header: round back button + title. */
export function PhoneBackHeader({ title, backLabel, onBack }: { title: string; backLabel: string; onBack: () => void }) {
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-11 items-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[14px] font-semibold text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden>
          arrow_back
        </span>
        {backLabel}
      </button>
      <h1 className="min-w-0 text-[28px] font-extrabold leading-9 tracking-[-0.02em] text-[#0b1026] dark:text-slate-50" style={headingFont}>
        {title}
      </h1>
    </div>
  );
}

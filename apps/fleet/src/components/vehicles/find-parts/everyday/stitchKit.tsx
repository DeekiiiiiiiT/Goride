/**
 * Shared look for the Fleet "Find parts for everyday people" screens, taken from the Stitch exports in
 * docs/stitch/fleet-find-parts-everyday/*\/code.html (cards, tiles, chips, buttons, icons).
 * Rule G5: every action is a visible, bordered button.
 */
import type { ReactNode } from "react";
import { usePhoneFrame } from '../../../phone/PhoneFrame';

export const TXT = "text-[#0b1026] dark:text-[#fafafa]";
export const MUTED = "text-[#475569] dark:text-[#a1a1aa]";
export const CARD =
  "rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:bg-[#2a2a2d] dark:shadow-none dark:ring-1 dark:ring-[#3a3a3d]";
export const TILE = "rounded-[20px] bg-[#eef2ff] dark:bg-[#1c1c1e]";
export const MONO = "font-bold tabular-nums";

export function Icon({ name, className = "" }: { name: string; className?: string }) {
  // The Material Symbols stylesheet sets its own font-size and loads after Tailwind, so a text-[Npx] class can lose.
  // Pass the size inline so the icon always shows at the designed size.
  const px = /text-\[(\d+)px\]/.exec(className)?.[1];
  return (
    <span className={`material-symbols-outlined leading-none ${className}`} style={px ? { fontSize: `${px}px` } : undefined} aria-hidden>
      {name}
    </span>
  );
}

export function IconBox({ name, size = "md", className = "" }: { name: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const box = size === "sm" ? "h-9 w-9 rounded-[14px]" : size === "lg" ? "h-16 w-16 rounded-2xl" : "h-12 w-12 rounded-2xl";
  const icon = size === "sm" ? "text-[18px]" : size === "lg" ? "text-[30px]" : "text-[26px]";
  return (
    <div className={`flex shrink-0 items-center justify-center bg-[#e0e7ff] text-[#4f46e5] dark:bg-[#3a3a3d] dark:text-indigo-200 ${box} ${className}`}>
      <Icon name={name} className={icon} />
    </div>
  );
}

type BtnKind = "primary" | "secondary" | "soft" | "danger";
const BTN: Record<BtnKind, string> = {
  primary:
    "border border-transparent bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white hover:opacity-90 dark:text-white",
  secondary:
    "border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-[#3a3a3d] dark:bg-[#1c1c1e] dark:text-[#fafafa] dark:hover:bg-[#3a3a3d]",
  soft:
    "border-[1.5px] border-[#d7dbe8] bg-[#eef2ff] text-[#0b1026] hover:bg-[#e0e7ff] dark:border-[#3a3a3d] dark:bg-[#2a2a2d] dark:text-[#fafafa]",
  danger:
    "border border-[#be123c] bg-white text-[#be123c] hover:bg-[#fff1f2] dark:bg-[#1c1c1e] dark:text-[#f87171] dark:border-[#f87171]",
};

export function SBtn({
  children,
  onClick,
  kind = "secondary",
  icon,
  iconAfter,
  className = "",
  size = "md",
  disabled,
  title,
}: {
  children?: ReactNode;
  onClick?: () => void;
  kind?: BtnKind;
  icon?: string;
  iconAfter?: string;
  className?: string;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  title?: string;
}) {
  const pad = size === "sm" ? "min-h-[44px] px-3 text-sm" : size === "lg" ? "min-h-[52px] px-6 text-base" : "min-h-[48px] px-4 text-[15px] max-md:min-h-[52px]";
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-[14px] font-semibold transition-all active:scale-[0.98] disabled:opacity-50 ${pad} ${BTN[kind]} ${className}`}
    >
      {icon ? <Icon name={icon} className="text-[18px]" /> : null}
      {children}
      {iconAfter ? <Icon name={iconAfter} className="text-[18px]" /> : null}
    </button>
  );
}

/** Small round icon-only button with a visible border (copy, back, close). */
export function SIconBtn({ icon, onClick, label, className = "" }: { icon: string; onClick?: () => void; label: string; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#475569] transition-colors hover:bg-[#f5f6fe] hover:text-[#0b1026] dark:border-[#3a3a3d] dark:bg-[#1c1c1e] dark:text-[#a1a1aa] dark:hover:text-[#fafafa] ${className}`}
    >
      <Icon name={icon} className="text-[18px]" />
    </button>
  );
}

/** Pill button (popular chips, filters). Selected = solid near-black. */
export function SChip({
  children,
  onClick,
  selected,
  icon,
  count,
}: {
  children: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  icon?: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border-[1.5px] px-4 text-[14px] font-semibold transition-all ${
        selected
          ? "border-transparent bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_8px_20px_-10px_rgba(79,70,229,0.7)]"
          : "border-[#d7dbe8] bg-white text-[#334155] hover:bg-[#f5f6fe] dark:border-[#3a3a3d] dark:bg-[#1c1c1e] dark:text-[#fafafa]"
      }`}
    >
      {icon ? <Icon name={icon} className="text-[16px]" /> : null}
      {children}
      {count != null ? (
        <span className={`rounded-full px-1.5 text-[11px] ${selected ? "bg-white/20" : "bg-white dark:bg-[#3a3a3d]"}`}>{count}</span>
      ) : null}
    </button>
  );
}

/** Plate chip: light (on cards) or dark (car header), with the orange dot. */
export function SPlate({ plate, tone = "light" }: { plate: string; tone?: "light" | "dark" }) {
  if (!plate) return null;
  void tone;
  return (
    <span className="inline-flex w-fit shrink-0 items-center whitespace-nowrap rounded-lg border border-[#d7dbe8] bg-white px-2 py-0.5 text-[13px] font-bold leading-5 text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
      {plate}
    </span>
  );
}

export function SStatusPill({ tone, children, icon }: { tone: "amber" | "green" | "gray"; children: ReactNode; icon?: string }) {
  const cls =
    tone === "green"
      ? "bg-[#d1fae5] text-[#047857] dark:bg-[#064e3b] dark:text-[#34d399]"
      : tone === "amber"
        ? "bg-[#fef3c7] text-[#b45309] dark:bg-[#451a03] dark:text-[#fbbf24]"
        : "bg-[#f1f5f9] text-[#334155] dark:bg-[#3a3a3d] dark:text-[#a1a1aa]";
  void icon;
  return (
    <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${cls}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function SPageTitle({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  // Phone: the one main heading is the name in the top bar.
  const H = usePhoneFrame() ? "h2" : "h1";
  return (
    <div className="mb-8 max-md:mb-4 flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div className="flex flex-col gap-1.5">
        <H className={`text-[28px] max-md:text-[20px] max-md:leading-7 font-extrabold leading-9 tracking-tight sm:text-[32px] ${TXT}`} style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}>{title}</H>
        {subtitle ? <p className={`text-base ${MUTED}`}>{subtitle}</p> : null}
      </div>
      {right}
    </div>
  );
}

export function SSearch({
  value,
  onChange,
  onEnter,
  onFocus,
  placeholder,
  onClear,
  big,
}: {
  value?: string;
  onChange?: (v: string) => void;
  onEnter?: (v: string) => void;
  onFocus?: () => void;
  placeholder: string;
  onClear?: () => void;
  big?: boolean;
}) {
  return (
    <div className="relative w-full">
      <Icon name="search" className={`pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[22px] ${MUTED}`} />
      <input
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter?.((e.target as HTMLInputElement).value);
        }}
        placeholder={placeholder}
        className={`w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-14 text-base text-[#0b1026] outline-none transition-all placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:shadow-[0_0_0_3px_#c7d2fe] dark:border-[#3a3a3d] dark:bg-[#1c1c1e] dark:text-[#fafafa] dark:placeholder:text-[#a1a1aa] ${big ? "h-14" : "h-[52px]"}`}
      />
      {onClear && value ? (
        <SIconBtn icon="close" label="Clear search" onClick={onClear} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full border-0" />
      ) : null}
    </div>
  );
}

/** Material icon for an area (car home tiles). */
export function areaIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("brake")) return "disc_full";
  if (n.includes("engine")) return "oil_barrel";
  if (n.includes("filter")) return "filter_alt";
  if (n.includes("fluid")) return "water_drop";
  if (n.includes("suspension") || n.includes("steering")) return "compress";
  if (n.includes("light") || n.includes("wiper") || n.includes("visib")) return "wb_twilight";
  if (n.includes("battery") || n.includes("electric")) return "battery_charging_full";
  if (n.includes("cool") || n.includes("heat")) return "ac_unit";
  if (n.includes("transmission") || n.includes("gear")) return "settings";
  return "build";
}

/** Material icon for a part type row. */
export function partIcon(idOrName: string): string {
  const n = idOrName.toLowerCase();
  if (n.includes("shock")) return "height";
  if (n.includes("pad")) return "layers";
  if (n.includes("disc") || n.includes("rotor")) return "radio_button_checked";
  if (n.includes("caliper")) return "handyman";
  if (n.includes("sensor") || n.includes("abs")) return "speed";
  if (n.includes("shoe")) return "circle";
  if (n.includes("drum")) return "radio_button_unchecked";
  if (n.includes("cylinder") && n.includes("master")) return "precision_manufacturing";
  if (n.includes("cylinder")) return "swap_horiz";
  if (n.includes("cable")) return "cable";
  if (n.includes("hose")) return "alt_route";
  if (n.includes("fluid")) return "water_drop";
  if (n.includes("booster")) return "compress";
  if (n.includes("shock")) return "height";
  if (n.includes("oil")) return "oil_barrel";
  if (n.includes("filter")) return "filter_alt";
  if (n.includes("wiper")) return "brush";
  if (n.includes("plug")) return "bolt";
  return "build";
}

export function needIcon(label: string): string {
  const n = label.toLowerCase();
  if (n.includes("brake")) return "opacity";
  if (n.includes("cvt") || n.includes("gear") || n.includes("transmission")) return "autorenew";
  if (n.includes("wiper")) return "brush";
  if (n.includes("coolant")) return "ac_unit";
  if (n.includes("tyre") || n.includes("tire")) return "trip_origin";
  if (n.includes("battery")) return "battery_charging_full";
  return "oil_barrel";
}

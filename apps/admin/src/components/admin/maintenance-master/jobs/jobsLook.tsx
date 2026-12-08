/**
 * The Jobs section's look (docs/stitch/jobs-library-dominion, same "glass library" project as Manuals):
 * group colour worlds, glass cards, pill chips, gradient buttons. Scoped to Jobs only — Supplies, Review list and
 * History keep jobsUi.tsx / serviceItemsUi.tsx. Exact hex colours (admin dark mode remaps colour names).
 */
import type { ReactNode } from "react";
import { BTN_GLASS, BTN_MAIN, BTN_STOP, HEAD, INK, LIcon, SOFT } from "../manuals/library/libraryUi";
import { JOB_ACTION_LABEL, type Job, type JobAction, type JobGroup } from "./jobsApi";
import { partIconKey } from "../MmChips";

export { BTN_GLASS, BTN_MAIN, BTN_STOP, HEAD, INK, LIcon, SOFT };

export const CARD =
  "rounded-[24px] border border-[#ffffff]/70 bg-[#ffffff]/75 backdrop-blur-xl shadow-[0_20px_40px_-16px_rgba(109,74,255,0.18)]";
export const ROW =
  "flex items-center justify-between gap-3 rounded-[16px] border border-[#c9c4d9]/30 bg-[#ffffff]/75 p-3.5 transition hover:bg-[#f6f2ff]/70";
/** Small row button ("Edit", "Add to a section"): a real button, 44px tall. */
export const BTN_ROW =
  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[12px] border border-[#5427e6]/20 bg-[#ffffff]/85 px-4 text-[13px] font-semibold text-[#5427e6] transition hover:bg-[#e5deff]/50 disabled:cursor-not-allowed disabled:opacity-50";
export const FIELD =
  "w-full rounded-[16px] border border-[#c9c4d9]/60 bg-[#f6f2ff] px-4 py-3 text-[15px] text-[#1a1837] transition placeholder:text-[#797588] focus:border-[#6d4aff] focus:outline-none focus:ring-2 focus:ring-[#6d4aff]/20 disabled:cursor-not-allowed disabled:text-[#797588]";

export type World = { from: string; to: string; icon: string };

/** One colour world per job group (Stitch screen 1 tiles). */
const WORLDS: Record<string, World> = {
  sys_engine: { from: "#6d4aff", to: "#a855f7", icon: "engineering" },
  sys_electrical: { from: "#eab308", to: "#f97316", icon: "battery_charging_full" },
  sys_exhaust: { from: "#14b8a6", to: "#6366f1", icon: "air" },
  sys_brakes: { from: "#f43f5e", to: "#f97316", icon: "motion_photos_on" },
  sys_hvac: { from: "#0ea5e9", to: "#6366f1", icon: "ac_unit" },
  sys_suspension: { from: "#3b82f6", to: "#8b5cf6", icon: "settings_input_component" },
  sys_hybrid: { from: "#10b981", to: "#0ea5e9", icon: "ev_station" },
  sys_lighting: { from: "#eab308", to: "#f97316", icon: "lightbulb" },
  sys_belts: { from: "#f43f5e", to: "#f97316", icon: "cable" },
  sys_tires: { from: "#3b82f6", to: "#8b5cf6", icon: "tire_repair" },
  sys_filters: { from: "#14b8a6", to: "#22c55e", icon: "filter_alt" },
  sys_fluids: { from: "#0ea5e9", to: "#6366f1", icon: "water_drop" },
  sys_transmission: { from: "#6d4aff", to: "#a855f7", icon: "settings" },
  sys_shop_fees: { from: "#10b981", to: "#0ea5e9", icon: "receipt" },
};

export function worldOf(group: Pick<JobGroup, "code" | "iconKey"> | null | undefined): World {
  return WORLDS[String(group?.code ?? "")] ?? { from: "#6d4aff", to: "#a855f7", icon: partIconKey(group?.iconKey) };
}

export const gradient = (w: World, deg = 135) => `linear-gradient(${deg}deg, ${w.from} 0%, ${w.to} 100%)`;

/** Round gradient icon (group tiles, to-do tiles, section cards). */
export function Blob({ world, icon, size = 56, iconSize = 28, fill }: { world: World; icon?: string; size?: number; iconSize?: number; fill?: boolean }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full text-[#ffffff] shadow-md"
      style={{ width: size, height: size, background: gradient(world) }}
    >
      <span
        className="material-symbols-outlined"
        style={{ fontSize: iconSize, ...(fill ? { fontVariationSettings: "'FILL' 1" } : {}) }}
      >
        {icon ?? world.icon}
      </span>
    </span>
  );
}

/** Soft round job icon in a list row. */
export function JobDot({ iconKey, tone = "violet" }: { iconKey: string | null | undefined; tone?: "violet" | "aqua" }) {
  const c = tone === "aqua" ? "bg-[#a2eeff]/70 text-[#005e6c]" : "bg-[#e5deff]/70 text-[#5427e6]";
  return (
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${c}`}>
      <LIcon name={partIconKey(iconKey)} className="text-[18px]" />
    </span>
  );
}

type Tone = "violet" | "aqua" | "plain" | "coral" | "sky" | "white";
const TONE: Record<Tone, string> = {
  violet: "bg-[#e5deff] text-[#5427e6]",
  aqua: "bg-[#a2eeff] text-[#004e5a]",
  sky: "bg-[#a2eeff]/60 text-[#004e5a]",
  plain: "bg-[#f0ebff] text-[#484556]",
  coral: "bg-[#ffdad2] text-[#a7391e]",
  white: "bg-[#ffffff]/90 text-[#484556] border border-[#c9c4d9]/50",
};

export function Pill({ tone, icon, children, testId }: { tone: Tone; icon?: string; children: ReactNode; testId?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold leading-5 ${TONE[tone]}`}
      data-testid={testId}
    >
      {icon ? <LIcon name={icon} fill className="text-[14px]" /> : null}
      {children}
    </span>
  );
}

/** The chips under a job's name: Part/Service, action, High-voltage, From…, May need, No description, Quick pick. */
export function JobChips({ job, fromGroup }: { job: Job; fromGroup?: string }) {
  const mayNeed = (job.items ?? []).length;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Pill tone={job.isPart ? "violet" : "aqua"}>{job.isPart ? "Part" : "Service"}</Pill>
      <Pill tone="plain">{JOB_ACTION_LABEL[job.defaultAction as JobAction] ?? job.defaultAction}</Pill>
      {job.isHighVoltage ? <Pill tone="coral" icon="bolt">High-voltage</Pill> : null}
      {fromGroup ? <Pill tone="sky">From {fromGroup}</Pill> : null}
      {mayNeed > 0 ? (
        <Pill tone="violet" icon="format_list_bulleted" testId={`may-need-pill-${job.code}`}>
          May need · {mayNeed}
        </Pill>
      ) : null}
      {!String(job.description ?? "").trim() ? <Pill tone="coral">No description</Pill> : null}
      {job.quickJobEligible ? <Pill tone="violet" icon="bolt">Quick pick</Pill> : null}
      {job.status === "retired" ? <Pill tone="plain" icon="archive">Retired</Pill> : null}
    </div>
  );
}

/** Filter pill under the search box. */
export function FilterPill({ on, dot, onClick, children }: { on: boolean; dot?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition active:scale-95 ${
        on
          ? "bg-[#6d4aff] text-[#ffffff] shadow-md shadow-[#5427e6]/20"
          : "border border-[#ffffff]/70 bg-[#ffffff]/75 text-[#484556] backdrop-blur-md hover:text-[#1a1837]"
      }`}
    >
      {dot ? <span className="h-2 w-2 rounded-full" style={{ background: dot }} /> : null}
      {children}
    </button>
  );
}

export function RoundBack({ onClick, label = "Go back" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full bg-[#ffffff] text-[#1a1837] shadow-md shadow-[#5427e6]/10 transition hover:bg-[#f6f2ff] active:scale-95"
    >
      <LIcon name="arrow_back" className="text-[20px]" />
    </button>
  );
}

/** Breadcrumb pills: "Jobs › Engine › Sections". */
export function Crumbs({ parts }: { parts: Array<{ label: string; onClick?: () => void }> }) {
  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label="Breadcrumb">
      {parts.map((p, i) => (
        <span key={`${p.label}-${i}`} className="flex items-center gap-2">
          {i > 0 ? <span className="text-[13px] text-[#484556]/60">›</span> : null}
          {p.onClick ? (
            <button
              type="button"
              onClick={p.onClick}
              className="min-h-[36px] rounded-full border border-[#ffffff]/70 bg-[#ffffff]/75 px-4 text-[13px] font-semibold text-[#484556] backdrop-blur-md transition hover:text-[#1a1837]"
            >
              {p.label}
            </button>
          ) : (
            <span className="rounded-full bg-[#e5deff] px-4 py-1.5 text-[13px] font-semibold text-[#5427e6]">{p.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

/** Centred glass dialog (no browser pop-ups). */
export function GlassDialog({
  labelledBy,
  width = 640,
  onClose,
  busy,
  children,
  testId,
}: {
  labelledBy: string;
  width?: number;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-[#2f2d4d]/40 p-4 backdrop-blur-md"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        data-testid={testId}
        className={`my-auto w-full rounded-[32px] bg-[#ffffff] p-8 [color-scheme:light] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] ${INK}`}
        style={{ maxWidth: width }}
      >
        {children}
      </div>
    </div>
  );
}

export function CloseX({ onClick, disabled, label = "Close" }: { onClick: () => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f6f2ff] text-[#1a1837] transition hover:bg-[#e9e5ff]"
    >
      <LIcon name="close" className="text-[20px]" />
    </button>
  );
}

/** Red outline Cancel used in dialog footers (Stitch screens 5, 9). */
export const BTN_CANCEL =
  "inline-flex min-h-[44px] items-center justify-center rounded-[16px] border border-[#e11d48]/50 bg-[#ffffff] px-6 text-[15px] font-semibold text-[#ba1a1a] transition hover:bg-[#fff1f2] disabled:opacity-50";

/** A switch row ("Quick pick when logging"). */
export function SwitchRow({
  icon,
  title,
  hint,
  on,
  disabled,
  onChange,
}: {
  icon: string;
  title: string;
  hint: string;
  on: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={`flex items-center gap-4 rounded-[20px] bg-[#f6f2ff] p-4 ${disabled ? "opacity-70" : "cursor-pointer"}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e5deff] text-[#5427e6]">
        <LIcon name={icon} className="text-[20px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-[#1a1837]">{title}</span>
        <span className={`block text-[13px] leading-5 ${SOFT}`}>{hint}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={title}
        checked={on}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`relative h-7 w-12 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-[#6d4aff]/40 ${on ? "bg-[#6d4aff]" : "bg-[#c9c4d9]"}`}
      >
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-[#ffffff] shadow transition-all ${on ? "left-6" : "left-1"}`} />
      </span>
    </label>
  );
}

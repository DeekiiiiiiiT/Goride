/**
 * Shared look for Dominion "Add parts" (and Vehicles), from the Stitch exports in
 * docs/stitch/dominion-add-parts-self-serve/ and docs/stitch/dominion-vehicles-catalog/ (calm modern workspace).
 * Audit rules: no capitalised eyebrow labels (G7), every action a bordered button (G5).
 */
import type { ReactNode } from "react";

export const D_TXT = "text-[var(--pdb-text)] ";
export const D_MUTED = "text-[var(--pdb-muted)] ";
export const D_CARD =
  "rounded-[24px] bg-[var(--pdb-solid)] border border-[var(--pdb-border)] shadow-[var(--pdb-shadow)]";
export const D_TINT = "rounded-xl bg-[var(--pdb-raised)] ";
export const D_MONO = "pdb-num tabular-nums";

export function DIcon({ name, className = "", filled }: { name: string; className?: string; filled?: boolean }) {
  const px = /text-\[(\d+)px\]/.exec(className)?.[1];
  return (
    <span
      className={`material-symbols-outlined leading-none ${className}`}
      style={{ ...(px ? { fontSize: `${px}px` } : {}), ...(filled ? { fontVariationSettings: "'FILL' 1" } : {}) }}
      aria-hidden
    >
      {name}
    </span>
  );
}

export function DIconTile({ name, tone = "blue", size = "md" }: { name: string; tone?: "blue" | "grey"; size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-9 w-9 rounded-lg" : "h-12 w-12 rounded-xl";
  const icon = size === "sm" ? "text-[18px]" : "text-[24px]";
  const colour =
    tone === "blue"
      ? "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]  "
      : "bg-[var(--pdb-raised)] text-[var(--pdb-text)]  ";
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${box} ${colour}`}>
      <DIcon name={name} className={icon} />
    </span>
  );
}

/** Numbered step strip in a card. Done = green tick, current = blue tinted block, later = grey number. */
export function DStepper({
  steps,
  current,
  onJump,
}: {
  steps: string[];
  current: number;
  onJump?: (n: number) => void;
}) {
  return (
    <nav aria-label="Steps" className={`${D_CARD} mb-6 grid grid-cols-2 gap-2 p-3 sm:grid-cols-4`}>
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <button
            key={label}
            type="button"
            disabled={!done || !onJump}
            onClick={() => onJump?.(n)}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
              active ? "bg-[var(--pdb-tint)] " : done ? "hover:bg-[var(--pdb-raised)] " : ""
            }`}
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${
                done
                  ? "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]  "
                  : active
                    ? "bg-[var(--pdb-primary)] text-white"
                    : "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]  "
              }`}
            >
              {done ? <DIcon name="check" className="text-[18px]" /> : n}
            </span>
            <span className={`text-[14px] font-semibold ${active ? "text-[var(--pdb-accent)] " : done ? D_TXT : D_MUTED}`}>
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/** Question header inside a step card: blue dot, 22px question, hint, actions on the right. */
export function DQuestion({ title, hint, actions }: { title: string; hint?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-start">
      <div className="flex flex-col gap-1.5">
        <h2 className={`pdb-head flex items-center gap-2.5 text-[22px] font-bold tracking-tight ${D_TXT}`}>
          <span className="h-3 w-3 shrink-0 rounded-full bg-gradient-to-br from-[#6d4aff] to-[#8127cf]" />
          {title}
        </h2>
        {hint ? <div className={`text-[15px] leading-relaxed ${D_MUTED}`}>{hint}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function DCode({ children }: { children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-md bg-[var(--pdb-raised)] px-2 py-0.5 text-[12px] font-medium ${D_MONO} ${D_MUTED} `}>
      {children}
    </span>
  );
}

export function DPill({ tone, children, icon }: { tone: "green" | "amber" | "blue" | "grey" | "red"; children: ReactNode; icon?: string }) {
  const cls = {
    green: "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]  ",
    amber: "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]  ",
    blue: "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]  ",
    grey: "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]  ",
    red: "bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]  ",
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${cls}`}>
      {icon ? <DIcon name={icon} className="text-[14px]" /> : null}
      {children}
    </span>
  );
}

/** Bottom bar of a step: back on the left, the main action on the right. */
export function DFooter({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-5 mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-5 pb-4 pt-4 sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-6">
      <div>{left}</div>
      <div className="flex flex-wrap gap-2">{right}</div>
    </div>
  );
}

/** Source + cars strip shown above steps 3 and 4. */
export function DSourceStrip({
  source,
  cars,
  onChangeLink,
  onEditCars,
}: {
  source: string;
  cars: string[];
  onChangeLink?: () => void;
  onEditCars?: () => void;
}) {
  return (
    <div className={`${D_CARD} mb-6 flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`${D_TINT} inline-flex min-w-0 items-center gap-2 px-3 py-2`}>
          <DIcon name="link" className="text-[18px] text-[var(--pdb-accent)]" />
          <span className={`truncate text-[14px] font-medium ${D_TXT}`}>{source}</span>
        </span>
        {onChangeLink ? (
          <button
            type="button"
            onClick={onChangeLink}
            className="parts-btn parts-btn--secondary !h-8 !px-3 text-[13px]"
          >
            Change link
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-[13px] ${D_MUTED}`}>Cars:</span>
        {cars.map((c) => (
          <span
            key={c}
            className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-raised)] px-3 py-1 text-[13px] font-medium   ${D_TXT}`}
          >
            {c}
          </span>
        ))}
        {onEditCars ? (
          <button type="button" onClick={onEditCars} className="parts-btn parts-btn--secondary !h-7 !px-2.5 text-[12px]">
            <DIcon name="edit" className="text-[14px]" /> Edit cars
          </button>
        ) : null}
      </div>
    </div>
  );
}

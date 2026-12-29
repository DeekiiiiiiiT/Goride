// Pieces the catalogue section screens share: how a drawing shows, and the small words under a name.
import { useEffect, useState, type ReactNode } from "react";
import { Chip, PIcon } from "../kit/pdbKit";
import { chapterByKey } from "./carChapters";
import type { CatalogueSection, Drawing } from "./catalogueApi";

export const SECTION_PREFIX = "sec:";
export const sectionFromArea = (area: string) => (area.startsWith(SECTION_PREFIX) ? area.slice(SECTION_PREFIX.length) : "");
export const countWord = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Front, both sides" / "Front right" / "Rear" / "Before converter" / "". */
export function placeWords(position: string | null | undefined, side: string | null | undefined): string {
  const p = String(position ?? "").toLowerCase();
  const s = String(side ?? "").toLowerCase();
  const where = p === "before_cat" ? "Before converter" : p === "after_cat" ? "After converter" : p.includes("front") ? "Front" : p.includes("rear") || p.includes("back") ? "Rear" : p === "both" ? "Front and rear" : "";
  if (s === "both") return where ? `${where}, both sides` : "Both sides";
  if (s === "left" || s === "right") return where ? `${where} ${s}` : `${s[0].toUpperCase()}${s.slice(1)}`;
  return where;
}

/** A drawing on white paper, in light and dark alike. No drawing, or one that won't load, shows the section's icon. */
export function DrawingBox({ drawing, chapter, alt, className = "", icon = 44, fallback, onBroken }: {
  drawing: Drawing | null;
  chapter: CatalogueSection["chapter"];
  alt: string;
  className?: string;
  icon?: number;
  fallback?: ReactNode;
  onBroken?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [drawing?.url]);
  const show = drawing?.url && !failed;
  return (
    <span className={`flex items-center justify-center overflow-hidden ${show ? "bg-[#ffffff]" : "bg-[var(--pdb-raised)]"} ${className}`}>
      {show ? (
        <img src={drawing.url!} alt={alt} width={drawing.width} height={drawing.height} loading="lazy" decoding="async" draggable={false} onError={() => { setFailed(true); onBroken?.(); }} className="h-full w-full object-contain" />
      ) : drawing?.url && fallback ? fallback : (
        <PIcon name={chapterByKey(chapter)?.icon ?? "category"} size={icon} className="text-[var(--pdb-faint)]" />
      )}
    </span>
  );
}

export function SectionCard({ section, hit, onOpen }: { section: CatalogueSection; hit?: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-testid="fp-section-card"
      onClick={onOpen}
      className="flex flex-col gap-3 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-3 text-left shadow-[var(--pdb-shadow)] transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--pdb-primary)] md:rounded-[24px] md:p-3.5"
    >
      <DrawingBox drawing={section.drawing} chapter={section.chapter} alt="" className="aspect-[4/3] w-full rounded-[14px] border border-[var(--pdb-border)] p-2" />
      <span className="flex min-w-0 flex-col gap-1 px-0.5 pb-0.5">
        <span className="pdb-head break-words text-[15px] font-bold leading-5 md:text-[16px]">{section.name}</span>
        <span className={`text-[13px] ${section.parts ? "font-semibold text-[var(--pdb-accent)]" : "text-[var(--pdb-muted)]"}`}>
          {[section.number, section.parts ? countWord(section.parts, "part") : "No parts yet"].filter(Boolean).join(" · ")}
        </span>
        {hit ? <span className="text-[13px] text-[var(--pdb-muted)]">{hit}</span> : null}
        {section.checking ? <span><Chip tone="warn">{section.checking} to check</Chip></span> : null}
      </span>
    </button>
  );
}

export function SectionGrid({ sections, hits, onOpen }: { sections: CatalogueSection[]; hits?: Map<string, string>; onOpen: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-4">
      {sections.map((s) => <SectionCard key={s.id} section={s} hit={hits?.get(s.id)} onOpen={() => onOpen(s.id)} />)}
    </div>
  );
}

/** Phone only: one bar with Back, the screen's name and its actions. It covers Dominion's own top bar. */
export function PhoneBar({ title, onBack, backIcon = "arrow_back", backLabel = "Back", children }: { title: string; onBack: () => void; backIcon?: string; backLabel?: string; children?: ReactNode }) {
  return (
    <div className="fixed inset-x-0 top-[var(--dv-bar,0px)] z-[25] flex h-16 items-center gap-2 border-b border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 md:hidden" data-testid="fp-phone-bar">
      <button type="button" aria-label={backLabel} onClick={onBack} className={ROUND}><PIcon name={backIcon} className="text-[22px]" /></button>
      <h1 className="pdb-head min-w-0 flex-1 truncate text-center text-[17px] font-bold">{title}</h1>
      <span className="flex min-w-12 items-center justify-end gap-2">{children}</span>
    </div>
  );
}
export const ROUND = "flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-raised)] text-[var(--pdb-text)]";

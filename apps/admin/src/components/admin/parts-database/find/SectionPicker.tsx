// Stitch "Put in a section" (web dialog + phone full screen, 29 Dec). Also "Same as…" for a name with no number.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Btn, CloseX, NoMatch, PIcon, Pill, SearchBox, useEsc } from "../kit/pdbKit";
import { CHAPTERS, type ChapterKey } from "./carChapters";
import type { CatalogueSection } from "./catalogueApi";
import { DrawingBox, ROUND } from "./sectionShared";

const SMALL_WORDS = new Set(["and", "the", "for", "with", "of", "set", "kit"]);
const wordsOf = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).map((w) => w.replace(/s$/, "")).filter((w) => w.length > 2 && !SMALL_WORDS.has(w)));

/** The sections most like this part: where the same part type already sits, then the most words in common. */
export function bestMatches(sections: CatalogueSection[], words: string, suggest: string[]): CatalogueSection[] {
  const want = wordsOf(words);
  return sections
    .map((s) => ({ s, score: (suggest.includes(s.id) ? 10 : 0) + [...wordsOf(s.name)].filter((w) => want.has(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.s);
}

export function SectionPicker({ title = "Put in a section", about, confirm = "Put here", words, suggest = [], sections, current, onPick, onClose }: {
  title?: string;
  /** What is being placed: "Shock absorber · rear · 48530-B9165". */
  about: string;
  confirm?: string;
  words: string;
  suggest?: string[];
  sections: CatalogueSection[];
  current?: string;
  onPick: (section: CatalogueSection) => Promise<void>;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [chapter, setChapter] = useState<ChapterKey | "">("");
  const [picked, setPicked] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  useEsc(onClose, busy);
  const best = useMemo(() => bestMatches(sections, words, suggest), [sections, words, suggest]);
  const needle = q.trim().toLowerCase();
  const inChapter = (s: CatalogueSection) => !chapter || s.chapter === chapter;
  const list = sections.filter((s) => inChapter(s) && (!needle || `${s.number ?? ""} ${s.name}`.toLowerCase().includes(needle)));
  const top = needle ? [] : best.filter(inChapter);
  const groups = CHAPTERS.map((c) => ({ c, rows: list.filter((s) => s.chapter === c.key && !top.includes(s)) })).filter((g) => g.rows.length);
  const choice = sections.find((s) => s.id === picked);

  async function go() {
    if (!choice) return;
    setBusy(true);
    try {
      await onPick(choice);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nothing was moved. Try again.");
      setBusy(false);
    }
  }
  const row = (s: CatalogueSection) => {
    const on = picked === s.id;
    return (
      <button
        key={s.id}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => setPicked(s.id)}
        data-testid="fp-picker-row"
        className={`flex min-h-[64px] w-full items-center gap-3 rounded-[16px] border-[1.5px] bg-[var(--pdb-solid)] p-2.5 text-left ${on ? "border-[var(--pdb-primary)]" : "border-[var(--pdb-border)]"}`}
      >
        <DrawingBox drawing={s.drawing} chapter={s.chapter} alt="" icon={22} className="h-12 w-12 shrink-0 rounded-[12px] border border-[var(--pdb-border)] p-0.5" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-5">{s.name}</span>
          <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{[s.number, s.id === current ? "It's here now" : ""].filter(Boolean).join(" · ")}</span>
        </span>
        <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${on ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "border-2 border-[var(--pdb-control)]"}`}>{on ? <PIcon name="check" className="text-[16px]" /> : null}</span>
      </button>
    );
  };

  return (
    <div className="pdb fixed inset-x-0 bottom-0 top-[var(--dv-bar,0px)] z-[72] flex justify-center bg-[var(--pdb-overlay)] md:items-center md:p-6 md:backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} data-testid="fp-section-picker" className="flex h-full w-full flex-col bg-[var(--pdb-canvas)] md:h-[min(760px,92vh)] md:max-w-[640px] md:rounded-[32px] md:bg-[var(--pdb-solid)] md:shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)]">
        <div className="flex h-16 shrink-0 items-center gap-2 border-b border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 md:h-auto md:border-0 md:bg-transparent md:px-8 md:pt-7">
          <button type="button" aria-label="Back" onClick={onClose} disabled={busy} className={`${ROUND} md:hidden`}><PIcon name="arrow_back" className="text-[22px]" /></button>
          <h2 className="pdb-head flex-1 text-center text-[17px] font-bold md:text-left md:text-[22px]">{title}</h2>
          <span className="w-12 md:hidden" />
          <span className="hidden md:block"><CloseX onClick={onClose} disabled={busy} /></span>
        </div>
        <div className="flex shrink-0 flex-col gap-3 px-4 pt-3 md:px-8 md:pt-0">
          <p className="text-[14px] text-[var(--pdb-muted)]">{about}</p>
          <SearchBox value={q} onChange={setQ} label="Search sections" placeholder="Search sections" testId="fp-picker-search" />
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="Chapter">
            <Pill on={!chapter} onClick={() => setChapter("")}>All</Pill>
            {CHAPTERS.filter((c) => sections.some((s) => s.chapter === c.key)).map((c) => <Pill key={c.key} on={chapter === c.key} onClick={() => setChapter(c.key)}>{c.name}</Pill>)}
          </div>
        </div>
        <div role="radiogroup" aria-label="Sections" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-3 md:px-8">
          {top.length ? <div className="flex flex-col gap-2"><h3 className="text-[14px] font-semibold text-[var(--pdb-muted)]">Best matches</h3>{top.map(row)}</div> : null}
          {groups.map(({ c, rows }) => <div key={c.key} className="flex flex-col gap-2"><h3 className="text-[14px] font-semibold text-[var(--pdb-muted)]">{c.name}</h3>{rows.map(row)}</div>)}
          {!top.length && !groups.length ? <NoMatch text={`Nothing matches '${q.trim()}'`} onClear={() => { setQ(""); setChapter(""); }} /> : null}
        </div>
        <div className="flex shrink-0 gap-3 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 md:justify-end md:rounded-b-[32px] md:px-8 md:py-5">
          <span className="hidden md:block"><Btn onClick={onClose} disabled={busy}>Cancel</Btn></span>
          <Btn kind="primary" className="flex-1 md:flex-none" disabled={!choice || picked === current} busy={busy} onClick={() => { void go(); }} data-testid="fp-picker-put">{confirm}</Btn>
        </div>
      </div>
    </div>
  );
}

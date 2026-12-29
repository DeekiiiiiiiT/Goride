// Stitch "Car page: all sections" (web + phone, 29 Dec): the maker's own sections as cards with their drawings,
// like Amayama and YoshiParts. Plan S1; the section page, "Not placed yet" and "By problem" open inside it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSymptoms } from "../find-parts/findPartsApi";
import { fetchPartTerm } from "../partsDatabaseApi";
import { Blob, Btn, Card, Chip, Dialog, Empty, LoadingTiles, NoMatch, PIcon, Pill, SearchBox } from "../kit/pdbKit";
import { CHAPTERS, CHAPTER_PREFIX, chapterFromArea } from "./carChapters";
import { ChipBtn, NavRow, ProblemPicker, Trail } from "./carPageBits";
import { useDrawingUpload, type CarCatalogue, type CatalogueSection, type SectionNumber, type UnplacedPart } from "./catalogueApi";
import { NamesToMatch } from "./AddCataloguePage";
import { NotPlaced } from "./NotPlaced";
import { SectionPage } from "./SectionPage";
import { SECTION_PREFIX, SectionGrid, countWord, sectionFromArea } from "./sectionShared";

type Show = "all" | "with" | "without";
/** Where the list was scrolled to when a section was opened, so Back returns to the same card. */
const scrolled = new Map<string, number>();

export function CarSections({ carId, data, owner, area, searching, onArea, onPart, onNumber, onUnplaced, onPlace, onAddPage, onSort, onChanged }: {
  carId: string;
  data: CarCatalogue;
  owner: boolean;
  area: string;
  /** Phone: the search field shows after a tap on the bar's search button. */
  searching: boolean;
  onArea: (area: string, mode?: "push" | "replace") => void;
  onPart: (componentId: string) => void;
  onNumber: (n: SectionNumber, section: CatalogueSection) => void;
  onUnplaced: (p: UnplacedPart) => void;
  onPlace: (parts: UnplacedPart[]) => void;
  onAddPage: () => void;
  onSort: (savedPageId: string) => void;
  onChanged: () => void;
}) {
  const upload = useDrawingUpload(carId);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [fold, setFold] = useState(false);
  const [namesOpen, setNamesOpen] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const listed = useMemo(() => data.sections.filter((s) => s.listed), [data.sections]);
  const openId = sectionFromArea(area);
  const open = openId ? data.sections.find((s) => s.id === openId) ?? null : null;
  const chapterKey = chapterFromArea(area);
  const chapters = CHAPTERS.map((c) => ({ ...c, sections: listed.filter((s) => s.chapter === c.key) })).filter((c) => c.sections.length);
  const chapter = chapters.find((c) => c.key === chapterKey) ?? null;
  const view = open ? "section" : area === "unplaced" ? "unplaced" : area === "problems" ? "problems" : term.length >= 2 ? "search" : "list";

  // Back returns to the card that was opened; a section always opens at its top.
  const first = useRef(true);
  useLayoutEffect(() => {
    const at = open ? 0 : scrolled.get(carId);
    if (!first.current || open) window.scrollTo(0, at ?? 0);
    if (!open) scrolled.delete(carId);
    first.current = false;
  }, [open?.id, carId]); // eslint-disable-line react-hooks/exhaustive-deps
  const openSection = (id: string) => { scrolled.set(carId, window.scrollY); onArea(`${SECTION_PREFIX}${id}`, "push"); };
  const go = (a: string) => { setQ(""); setTerm(""); onArea(a); };

  const nick = useQuery({ queryKey: ["fp-car-term", term], queryFn: () => fetchPartTerm(term), enabled: term.length >= 2, staleTime: 60_000 });
  const symptoms = useQuery({ queryKey: ["parts-symptoms"], queryFn: fetchSymptoms, enabled: view === "problems", staleTime: 5 * 60_000 });
  /** Section id → what matched in it: the part's name, or "" when the section itself matched. */
  const hits = useMemo(() => {
    const found = new Map<string, string>();
    if (term.length < 2) return found;
    const needle = term.toLowerCase();
    const plain = needle.replace(/[^a-z0-9]/g, "");
    const types = new Set((nick.data?.hits ?? []).map((h) => h.componentId ?? (h.kind !== "part" ? h.id : null)).filter(Boolean));
    for (const s of data.sections) {
      if (`${s.number ?? ""} ${s.name}`.toLowerCase().includes(needle)) { found.set(s.id, ""); continue; }
      const part = s.components.find((c) => c.name.toLowerCase().includes(needle) || (c.id && types.has(c.id)));
      const number = plain.length >= 3 ? s.numbers.find((n) => n.toLowerCase().replace(/[^a-z0-9]/g, "").includes(plain)) : undefined;
      if (part || number) found.set(s.id, part?.name ?? number!);
    }
    return found;
  }, [term, nick.data, data.sections]);
  const looseHits = term.length >= 2 ? data.unplaced.filter((p) => `${p.name} ${p.number}`.toLowerCase().includes(term.toLowerCase())) : [];

  const inView = chapter ? chapter.sections : listed;
  const withParts = inView.filter((s) => s.parts).length;
  const passes = (s: CatalogueSection) => show === "all" || (show === "with" ? s.parts > 0 : !s.parts);
  const notListed = data.sections.filter((s) => !s.listed && (!chapter || s.chapter === chapter.key));
  const left = data.pages.reduce((n, p) => n + p.drawingsLeft, 0);
  const pills: Array<[Show, string, number]> = [["all", "All", inView.length], ["with", "With parts", withParts], ["without", "No parts yet", inView.length - withParts]];

  const order = data.sections.filter((s) => s.listed || s.id === openId);
  const at = open ? order.findIndex((s) => s.id === open.id) : -1;
  const step = (i: number) => (order[i] ? () => onArea(`${SECTION_PREFIX}${order[i].id}`) : null);
  const problemParts = new Set((symptoms.data?.symptoms ?? []).find((s) => s.id === problem)?.components.map((c) => c.componentId) ?? []);

  if (open) {
    const c = CHAPTERS.find((x) => x.key === open.chapter)!;
    return (
      <div className="flex flex-col gap-4 md:gap-5">
        <div className="hidden md:block">
          <Trail items={[{ label: "All sections", onClick: () => onArea("", "push") }, { label: c.name, onClick: () => onArea(`${CHAPTER_PREFIX}${c.key}`, "push") }, { label: open.name }]} />
        </div>
        <SectionPage
          key={open.id}
          carId={carId}
          section={open}
          owner={owner}
          onStep={{ prev: step(at - 1), next: step(at + 1) }}
          onAddPage={onAddPage}
          onPart={onPart}
          onNumber={(n) => onNumber(n, open)}
          onSort={onSort}
        />
      </div>
    );
  }

  const search = <SearchBox value={q} onChange={setQ} autoFocus={searching} label="Search a section or part" placeholder="Search a section or part" testId="fp-section-search" />;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]" data-testid="fp-sections">
      <nav aria-label="Chapters" className="hidden lg:block">
        <Card className="sticky top-20 flex flex-col gap-1 !p-4" testId="fp-chapters">
          <h3 className="pdb-head px-2 pb-2 text-[17px] font-bold">Chapters</h3>
          <NavRow on={!chapter && (view === "list" || view === "search")} label="All sections" count={listed.length} icon="apps" from="#6d4aff" to="#8127cf" onClick={() => go("")} />
          {chapters.map((c) => <NavRow key={c.key} on={chapter?.key === c.key} label={c.name} count={c.sections.length} icon={c.icon} from={c.from} to={c.to} onClick={() => go(`${CHAPTER_PREFIX}${c.key}`)} />)}
          <div className="my-2 h-px bg-[var(--pdb-border)]" />
          {data.unplaced.length || view === "unplaced" ? <NavRow on={view === "unplaced"} label="Not placed yet" count={data.counts.unplaced} icon="inbox" onClick={() => go("unplaced")} /> : null}
          <NavRow on={view === "problems"} label="By problem" icon="lightbulb" onClick={() => go("problems")} />
        </Card>
      </nav>

      <div className="flex min-w-0 flex-col gap-4 md:gap-5">
        <nav aria-label="Chapters" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:-mx-8 md:px-8 lg:hidden">
          {/* The chosen one comes first, so it is never scrolled out of sight. */}
          {chapter ? <ChipBtn on label={chapter.name} count={chapter.sections.length} chapter={chapter} onClick={() => go(area)} /> : null}
          {view === "unplaced" ? <ChipBtn on label="Not placed yet" count={data.counts.unplaced} icon="inbox" onClick={() => go("unplaced")} /> : null}
          {view === "problems" ? <ChipBtn on label="By problem" icon="lightbulb" onClick={() => go("problems")} /> : null}
          <ChipBtn on={!chapter && (view === "list" || view === "search")} label="All" count={listed.length} onClick={() => go("")} />
          {chapters.filter((c) => c.key !== chapter?.key).map((c) => <ChipBtn key={c.key} on={false} label={c.name} count={c.sections.length} chapter={c} onClick={() => go(`${CHAPTER_PREFIX}${c.key}`)} />)}
          {data.unplaced.length && view !== "unplaced" ? <ChipBtn on={false} label="Not placed yet" count={data.counts.unplaced} icon="inbox" onClick={() => go("unplaced")} /> : null}
          {view !== "problems" ? <ChipBtn on={false} label="By problem" icon="lightbulb" onClick={() => go("problems")} /> : null}
        </nav>

        {view === "unplaced" ? <NotPlaced parts={data.unplaced} owner={owner} onPlace={onPlace} onOpen={onUnplaced} /> : null}

        {view === "problems" ? (
          <>
            <ProblemPicker
              loading={symptoms.isLoading}
              failed={symptoms.isError}
              onRetry={() => { void symptoms.refetch(); }}
              problems={(symptoms.data?.symptoms ?? []).filter((s) => s.active !== false).map((s) => ({ id: s.id, label: s.label }))}
              picked={problem}
              onPick={setProblem}
            />
            {problem ? <ProblemResults data={data} types={problemParts} onPart={onPart} /> : null}
          </>
        ) : null}

        {view === "list" || view === "search" ? (
          <>
            <div className={searching ? "" : "hidden md:block"}>{search}</div>
            {upload?.state === "saving" ? (
              <p className="flex items-center gap-3 rounded-[18px] bg-[var(--pdb-tint)] px-4 py-3 text-[14px] font-semibold text-[var(--pdb-accent)]" role="status" data-testid="fp-saving-drawings">
                <PIcon name="progress_activity" className="animate-spin text-[20px]" />Saving drawings<span className="pdb-num ml-auto">{upload.saved} of {upload.total}</span>
              </p>
            ) : owner && left ? (
              <Btn icon="image" className="self-start" onClick={onAddPage} data-testid="fp-finish-drawings">Finish: {countWord(left, "drawing")} still to save</Btn>
            ) : null}
          </>
        ) : null}

        {view === "search" ? (
          hits.size || looseHits.length ? (
            <>
              {hits.size ? <SectionGrid sections={data.sections.filter((s) => hits.has(s.id))} hits={hits} onOpen={openSection} /> : null}
              {looseHits.length ? (
                <Card className="flex flex-wrap items-center gap-3 !p-4">
                  <span className="min-w-0 flex-1 text-[14px]"><b className="block">Not placed yet</b>{looseHits.map((p) => `${p.name} ${p.number}`).join(", ")}</span>
                  <Btn onClick={() => go("unplaced")}>Open</Btn>
                </Card>
              ) : null}
            </>
          ) : nick.isFetching ? <LoadingTiles count={4} /> : <NoMatch text={`Nothing matches '${term}'`} onClear={() => { setQ(""); setTerm(""); }} />
        ) : null}

        {view === "list" ? (
          <>
            <div className="hidden flex-wrap gap-2 md:flex" role="group" aria-label="Show">
              {pills.map(([k, label, n]) => <Pill key={k} on={show === k} onClick={() => setShow(k)}>{label} <span className="pdb-num">{n}</span></Pill>)}
              {owner && data.names.length ? <Btn icon="sell" className="ml-auto" onClick={() => setNamesOpen(true)} data-testid="fp-names-open">{countWord(data.names.length, "name")} to match</Btn> : null}
            </div>
            {owner && data.names.length ? <Btn icon="sell" className="self-start md:hidden" onClick={() => setNamesOpen(true)} data-testid="fp-names-open-phone">{countWord(data.names.length, "name")} to match</Btn> : null}
            <div className="flex items-center justify-between gap-3 md:hidden">
              <h2 className="pdb-head text-[17px] font-bold">{chapter ? chapter.name : "All sections"}{show !== "all" ? <span className="font-medium text-[var(--pdb-muted)]"> · {pills.find((p) => p[0] === show)![1].toLowerCase()}</span> : null}</h2>
              <button type="button" aria-label="Filter" onClick={() => setFilterOpen(true)} className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)]"><PIcon name="tune" className="text-[20px]" /></button>
            </div>
            {(chapter ? [chapter] : chapters).map((c) => {
              const rows = c.sections.filter(passes);
              if (!rows.length) return null;
              return (
                <section key={c.key} className="flex flex-col gap-3 md:gap-4" data-testid={`fp-chapter-${c.key}`}>
                  <h3 className={`pdb-head flex items-center gap-3 text-[18px] font-bold md:text-[22px] ${chapter ? "hidden md:flex" : ""}`}>
                    <Blob from={c.from} to={c.to} icon={c.icon} size={36} />
                    {c.name} <span className="font-semibold text-[var(--pdb-muted)]">· {rows.length}</span>
                  </h3>
                  <SectionGrid sections={rows} onOpen={openSection} />
                </section>
              );
            })}
            {!inView.some(passes) ? <NoMatch text={show === "with" ? "No section here has parts yet" : "Every section here has parts"} clearLabel="Show all" onClear={() => setShow("all")} /> : null}
            {notListed.length && show === "all" ? (
              <div className="rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" data-testid="fp-not-listed">
                <button type="button" aria-expanded={fold} onClick={() => setFold(!fold)} className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 text-left text-[15px] font-semibold">
                  Not listed for this version · {notListed.length}
                  <PIcon name={fold ? "expand_less" : "expand_more"} className="text-[22px]" />
                </button>
                {fold ? <div className="border-t border-[var(--pdb-border)] p-3 md:p-4"><SectionGrid sections={notListed} onOpen={openSection} /></div> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {filterOpen ? (
        <Dialog title="Show" onClose={() => setFilterOpen(false)} width={420}>
          <div className="flex flex-col gap-2 pb-4">
            {pills.map(([k, label, n]) => (
              <button key={k} type="button" aria-pressed={show === k} onClick={() => { setShow(k); setFilterOpen(false); }} className={`flex min-h-[52px] items-center justify-between rounded-[16px] border-[1.5px] px-4 text-[15px] font-semibold ${show === k ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "border-[var(--pdb-border)]"}`}>
                {label}<span className="pdb-num">{n}</span>
              </button>
            ))}
          </div>
        </Dialog>
      ) : null}
      {namesOpen && data.names.length ? (
        <Dialog title="Match a name" onClose={() => setNamesOpen(false)}>
          <div className="pb-4"><NamesToMatch names={data.names} sections={data.sections} onAnswered={onChanged} /></div>
        </Dialog>
      ) : null}
    </div>
  );
}

/** "By problem": the parts that can cause it, under the section they sit in. */
function ProblemResults({ data, types, onPart }: { data: CarCatalogue; types: Set<string>; onPart: (id: string) => void }) {
  const groups = data.sections.map((s) => ({ id: s.id, title: [s.number, s.name].filter(Boolean).join(" · "), rows: s.components.filter((c) => c.id && types.has(c.id)) })).filter((g) => g.rows.length);
  const loose = new Map<string, { id: string; name: string; parts: number; checking: number }>();
  for (const p of data.unplaced) {
    if (!p.componentId || !types.has(p.componentId)) continue;
    const row = loose.get(p.componentId) ?? { id: p.componentId, name: p.name, parts: 0, checking: 0 };
    row.parts += 1;
    if (p.checking) row.checking += 1;
    loose.set(p.componentId, row);
  }
  if (loose.size) groups.push({ id: "unplaced", title: "Not placed yet", rows: [...loose.values()] });
  if (!groups.length) return <Empty title="No parts on file for this problem on this car yet." />;
  return (
    <>
      {groups.map((g) => (
        <section key={g.id} className="flex flex-col gap-3">
          <h3 className="pdb-head text-[17px] font-bold">{g.title}</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {g.rows.map((c) => (
              <button key={c.id} type="button" data-testid="fp-part-tile" onClick={() => onPart(c.id!)} className="flex min-h-[68px] items-center gap-3 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3 text-left">
                <span className="min-w-0 flex-1"><span className="pdb-head block text-[15px] font-bold">{c.name}</span><span className="text-[13px] text-[var(--pdb-muted)]">{countWord(c.parts, "number")}</span></span>
                {c.checking ? <Chip tone="warn">{c.checking} to check</Chip> : null}
                <PIcon name="chevron_right" className="text-[20px] text-[var(--pdb-faint)]" />
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

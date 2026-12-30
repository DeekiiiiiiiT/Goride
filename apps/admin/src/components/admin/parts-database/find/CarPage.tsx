// Stitch "Parts car page with chapters" (19 Dec): desktop + phone screens 1 (all chapters), 2 (one chapter),
// 3 (one area). Earlier: Parts database screens 5 (part search open), 6 (By problem), 54 (Empty). Plan F4.
// 29 Dec: a car whose catalogue is set up shows the maker's own sections instead (CarSections.tsx); this file keeps the
// car card, the menu, "Every version" and cars with no sections yet (Stitch "Car with no sections yet").
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../../auth/AuthContext";
import { runFindPartsRematch } from "../../../../services/partsAutoMatchApi";
import { fetchFindParts, fetchFindPartsCoverage, fetchPartsBrowse, fetchPartTerm } from "../partsDatabaseApi";
import { fetchSymptoms } from "../find-parts/findPartsApi";
import { sectionsFrom } from "./findSections";
import { Blob, Btn, Chip, CouldNotLoad, Dialog, Empty, InfoTip, LoadingTiles, PIcon, SearchBox, areaWorld, Card } from "../kit/pdbKit";
import { driveName, engineLine, engineText, yearsText } from "./findShared";
import { ManualBadge, ManualModelBadge } from "../../vehicle-catalog/ManualBadge";
import { CarHero, ChipBtn, NavRow, ProblemPicker, Trail } from "./carPageBits";
import { CarSections } from "./CarSections";
import { AddCataloguePage } from "./AddCataloguePage";
import { useCarCatalogue, type CatalogueSection, type SectionNumber, type UnplacedPart } from "./catalogueApi";
import { PhoneBar, ROUND, sectionFromArea } from "./sectionShared";
import { CHAPTERS, CHAPTER_PREFIX, chapterFromArea, chapterOf, partsWord, sidesText, type Chapter, type ChapterKey } from "./carChapters";
import type { Version } from "./MakerAndModel";

type Tile = {
  id: string;
  name: string;
  areaId: string;
  areaName: string;
  icon: string | null;
  count: number;
  checking: number;
  positionAware: boolean;
  positions: Set<string>;
  sides: string;
};
type Area = { id: string; name: string; icon: string | null; chapter: ChapterKey; tiles: Tile[]; checking: number };
type PartFilter = "all" | "front" | "rear" | "check";

const AREA_PREVIEW = 9;

export function CarPage({
  carId,
  make,
  model,
  owner,
  area,
  onArea,
  onPart,
  onChangeVersion,
  onAddPart,
  onOpenAllParts,
  onNumber,
  onUnplaced,
  onPlace,
}: {
  carId: string;
  make: string;
  model: string;
  owner: boolean;
  area: string;
  onArea: (area: string, mode?: "push" | "replace") => void;
  onPart: (componentId: string) => void;
  onChangeVersion: () => void;
  onAddPart: () => void;
  onOpenAllParts: () => void;
  /** A part number on a section page, or one with no section yet: opens the part sheet. */
  onNumber: (n: SectionNumber, section: CatalogueSection) => void;
  onUnplaced: (p: UnplacedPart) => void;
  onPlace: (parts: UnplacedPart[]) => void;
}) {
  const { session } = useAuth();
  const any = carId === "any";
  const found = useQuery({
    queryKey: ["fp-car", carId, make, model],
    queryFn: () => fetchFindParts(any ? { make, model } : { variantId: carId }),
    staleTime: 60_000,
  });
  const browse = useQuery({ queryKey: ["parts-browse"], queryFn: fetchPartsBrowse, staleTime: 10 * 60_000 });
  const coverage = useQuery({
    queryKey: ["find-parts-coverage", carId],
    queryFn: () => fetchFindPartsCoverage(carId),
    enabled: !any,
    staleTime: 60_000,
  });
  const symptoms = useQuery({ queryKey: ["parts-symptoms"], queryFn: fetchSymptoms, enabled: area === "problems", staleTime: 5 * 60_000 });
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [inside, setInside] = useState("");
  const [navQ, setNavQ] = useState("");
  const [problem, setProblem] = useState("");
  const [filter, setFilter] = useState<PartFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [menu, setMenu] = useState(false);
  const catalogue = useCarCatalogue(carId, !any);
  const setUp = catalogue.data?.ready ? catalogue.data : null;
  const openSection = setUp?.sections.find((s) => s.id === sectionFromArea(area)) ?? null;
  const [adding, setAdding] = useState<{ savedPageId?: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [about, setAbout] = useState(false);
  /** True once a section was opened from this list, so Back can use the browser's own step back. */
  const cameFromList = useRef(false);
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);
  useEffect(() => {
    setInside("");
    setFilter("all");
    setShowAll(false);
  }, [area]);
  const termHits = useQuery({
    queryKey: ["fp-car-term", term],
    queryFn: () => fetchPartTerm(term),
    enabled: term.length >= 2,
    staleTime: 60_000,
  });

  const v = (found.data?.picked ?? found.data?.variants?.[0] ?? null) as Version | null;
  const items = useMemo(() => (found.data ? sectionsFrom(found.data).flatMap((s) => s.items) : []), [found.data]);

  const tiles = useMemo<Tile[]>(() => {
    const counts = new Map((coverage.data?.areas ?? []).map((a) => [a.id, a.count]));
    const checking = new Map<string, number>();
    const numbers = new Map<string, number>();
    const positions = new Map<string, Set<string>>();
    const sides = new Map<string, string[]>();
    for (const it of items) {
      const cid = String(it.componentId ?? "");
      if (!cid) continue;
      numbers.set(cid, (numbers.get(cid) ?? 0) + 1);
      if (it.status === "needs_checking") checking.set(cid, (checking.get(cid) ?? 0) + 1);
      if (it.position) (positions.get(cid) ?? positions.set(cid, new Set()).get(cid)!).add(String(it.position).toLowerCase());
      if (it.side) (sides.get(cid) ?? sides.set(cid, []).get(cid)!).push(String(it.side));
    }
    const out: Tile[] = [];
    for (const sys of browse.data?.systems ?? []) {
      for (const c of sys.components) {
        const count = Math.max(counts.get(c.id) ?? 0, numbers.get(c.id) ?? 0);
        if (!count) continue;
        out.push({
          id: c.id,
          name: c.plainName,
          areaId: sys.id,
          areaName: sys.plainName,
          icon: sys.icon,
          count,
          checking: checking.get(c.id) ?? 0,
          positionAware: c.positionAware,
          positions: positions.get(c.id) ?? new Set(),
          sides: sidesText(sides.get(c.id) ?? []),
        });
      }
    }
    return out;
  }, [browse.data, coverage.data, items]);

  const areas = useMemo<Area[]>(() => {
    const m = new Map<string, Area>();
    for (const t of tiles) {
      const a = m.get(t.areaId) ?? { id: t.areaId, name: t.areaName, icon: t.icon, chapter: chapterOf(t.areaName), tiles: [], checking: 0 };
      a.tiles.push(t);
      if (t.checking) a.checking += 1;
      m.set(t.areaId, a);
    }
    return [...m.values()];
  }, [tiles]);
  const chapters = useMemo(
    () => CHAPTERS.map((c) => {
      const list = areas.filter((a) => a.chapter === c.key);
      return { ...c, areas: list, count: list.reduce((s, a) => s + a.tiles.length, 0) };
    }).filter((c) => c.areas.length),
    [areas],
  );
  const total = tiles.length;

  const hitIds = useMemo(() => {
    if (term.length < 2) return null;
    const ids = new Set<string>();
    for (const h of termHits.data?.hits ?? []) {
      const cid = h.componentId ?? (h.kind !== "part" ? h.id : null);
      if (cid) ids.add(cid);
    }
    const lower = term.toLowerCase();
    for (const t of tiles) if (t.name.toLowerCase().includes(lower)) ids.add(t.id);
    for (const it of items) if (String(it.number).toLowerCase().includes(lower) && it.componentId) ids.add(String(it.componentId));
    return ids;
  }, [term, termHits.data, tiles, items]);

  const problemParts = useMemo(() => {
    const row = (symptoms.data?.symptoms ?? []).find((s) => s.id === problem);
    return row ? new Set(row.components.map((c) => c.componentId)) : null;
  }, [symptoms.data, problem]);

  // Which view the address asks for.
  const chapterKey = chapterFromArea(area);
  const openArea = !chapterKey && area && area !== "problems" ? areas.find((a) => a.id === area) ?? null : null;
  const openChapter = chapterKey
    ? chapters.find((c) => c.key === chapterKey) ?? null
    : openArea
      ? chapters.find((c) => c.key === openArea.chapter) ?? null
      : null;
  const view: "all" | "chapter" | "area" | "problems" | "search" = hitIds
    ? "search"
    : area === "problems"
      ? "problems"
      : openArea
        ? "area"
        : openChapter
          ? "chapter"
          : "all";
  const goArea = (id: string) => { setQ(""); setTerm(""); onArea(id); };

  const loading = found.isLoading || browse.isLoading || (!any && (coverage.isLoading || catalogue.isLoading));
  // A refresh that fails while the last answer is still here never takes the page away.
  const failed = [found, browse, coverage, catalogue].some((x) => x.isError && !x.data);
  const title = any ? `${make} ${model}` : v ? `${v.make} ${v.model}` : `${make} ${model}`;
  const built = v && !any ? yearsText(v.production_start_year, v.production_end_year) : "";
  const version = setUp?.version ?? "";
  const frame = v && !any ? version || String(v.chassis_code ?? "") : "";
  const drive = v && !any ? [driveName(v.drivetrain), engineText(v)].filter(Boolean).join(" · ") : "";
  const facts: Array<[string, string]> = v && !any
    ? ([
        ["Engine", engineLine(v)],
        ["Gearbox", String(v.transmission ?? "")],
        ["Drive", driveName(v.drivetrain)],
        ["Body", String(v.body_type ?? "")],
        ["Built", yearsText(v.production_start_year, v.production_end_year)],
        ["Frame", String(v.chassis_code ?? "")],
        ["Version", version],
      ] as Array<[string, string]>).filter(([, value]) => value)
    : [];

  function rematch() {
    setMenu(false);
    const token = session?.access_token ?? "";
    if (!token) return;
    void runFindPartsRematch(token, any ? undefined : carId)
      .then(() => { toast.success("Checking matches again"); void found.refetch(); if (!any) void catalogue.refetch(); })
      .catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't check matches again. Try again."));
  }

  const menuButton = (
    <div className="relative">
      <button
        type="button"
        aria-label="More actions"
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
        className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] md:h-11 md:w-11"
      >
        <PIcon name="more_horiz" className="text-[22px]" />
      </button>
      {menu ? (
        <div role="menu" className="absolute right-0 top-14 z-30 flex w-64 flex-col rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
          {facts.length ? <button role="menuitem" type="button" className={`${MENU_ITEM} lg:hidden`} onClick={() => { setMenu(false); setAbout(true); }}>About this version</button> : null}
          {owner && !any ? <button role="menuitem" type="button" className={MENU_ITEM} onClick={() => { setMenu(false); onAddPart(); }}>Add a part by hand</button> : null}
          {openSection?.siteUrl ? <a role="menuitem" href={openSection.siteUrl} target="_blank" rel="noreferrer" className={`${MENU_ITEM} flex items-center justify-between`} onClick={() => setMenu(false)}>Open the catalogue page<PIcon name="open_in_new" className="text-[18px]" /></a> : null}
          <button role="menuitem" type="button" className={MENU_ITEM} onClick={() => { setMenu(false); onOpenAllParts(); }}>
            Open in All parts
          </button>
          {owner ? (
            <button role="menuitem" type="button" className={MENU_ITEM} onClick={rematch}>
              Check matches again
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const ready = !loading && !failed && !setUp && tiles.length > 0;
  const lower = inside.trim().toLowerCase();

  const mainLabel = any ? "Add a part to this car" : openSection ? (openSection.parts ? "Update this section's page" : "Add this section's page") : "Add a catalogue page";
  const main = () => (any ? onAddPart() : setAdding({}));
  const back = () => {
    if (openSection && cameFromList.current) { cameFromList.current = false; window.history.back(); }
    else if (area) onArea("");
    else onChangeVersion();
  };
  const goTo = (a: string, mode?: "push" | "replace") => {
    if (mode === "push") cameFromList.current = !openSection;
    setSearching(false);
    onArea(a, mode);
  };

  return (
    <div className={`flex flex-col gap-4 md:gap-6 ${owner && area !== "unplaced" ? "pb-24 md:pb-0" : ""}`} data-testid="fp-car-page">
      <PhoneBar title={openSection?.name ?? title} onBack={back}>
        {setUp && !openSection && area !== "unplaced" && area !== "problems" ? (
          <button type="button" aria-label="Search" aria-expanded={searching} onClick={() => setSearching(!searching)} className={ROUND}><PIcon name="search" className="text-[22px]" /></button>
        ) : null}
        {menuButton}
      </PhoneBar>
      <div className={openSection ? "hidden md:block" : ""}>
        <CarHero
          title={title}
          line={any ? "Every version. Each number says which versions it fits." : [drive, built, frame].filter(Boolean).join(" · ")}
          short={any ? ["Every version", ""] : [drive || title, [built, frame].filter(Boolean).join(" · ")]}
          facts={facts}
          badge={any ? <ManualModelBadge make={make} model={model} /> : <ManualBadge carId={carId} />}
          onChangeVersion={onChangeVersion}
          action={owner && area !== "unplaced" && (any || (setUp && (!openSection || openSection.parts > 0)) || loading || failed) ? <Btn kind="primary" icon={any ? "add" : "upload_file"} onClick={main} data-testid="fp-car-main">{mainLabel}</Btn> : null}
          menu={menuButton}
        />
      </div>

      {loading ? <LoadingTiles /> : null}
      {failed && !loading ? <CouldNotLoad onRetry={() => { void found.refetch(); void browse.refetch(); void coverage.refetch(); void catalogue.refetch(); }} /> : null}

      {setUp && !loading && !failed ? (
        <CarSections
          carId={carId}
          data={setUp}
          owner={owner}
          area={area}
          searching={searching}
          onArea={goTo}
          onPart={onPart}
          onNumber={onNumber}
          onUnplaced={onUnplaced}
          onPlace={onPlace}
          onAddPage={() => setAdding({})}
          onSort={(savedPageId) => setAdding({ savedPageId })}
          onChanged={() => { void catalogue.refetch(); }}
        />
      ) : null}

      {!any && owner && !loading && !failed && !setUp ? <SetUpCard onAdd={() => setAdding({})} /> : null}

      {!loading && !failed && !setUp && !tiles.length ? (
        <Empty title="No parts on file for this car yet" action={owner ? <Btn icon="add" onClick={onAddPart}>Add a part by hand</Btn> : null} />
      ) : null}

      {ready ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr]">
          {/* Desktop: the Chapters panel. */}
          <nav aria-label="Chapters" className="hidden lg:block">
            <Card className="flex flex-col gap-2" testId="fp-chapters">
              <h3 className="pdb-head px-1 text-[17px] font-bold">Chapters</h3>
              <SearchBox value={navQ} onChange={setNavQ} label="Search chapters and areas" placeholder="Search chapters and areas" />
              <div className="mt-2 flex flex-col gap-1">
                <NavRow on={view === "all"} label="All chapters" count={total} icon="apps" from="#6d4aff" to="#8127cf" onClick={() => goArea("")} />
                {chapters
                  .filter((c) => !navQ.trim() || c.name.toLowerCase().includes(navQ.trim().toLowerCase()) || c.areas.some((a) => a.name.toLowerCase().includes(navQ.trim().toLowerCase())))
                  .map((c) => (
                    <div key={c.key} className="flex flex-col gap-1">
                      <NavRow
                        on={view === "chapter" && openChapter?.key === c.key}
                        label={c.name}
                        count={c.count}
                        icon={c.icon}
                        from={c.from}
                        to={c.to}
                        onClick={() => goArea(`${CHAPTER_PREFIX}${c.key}`)}
                      />
                      {openChapter?.key === c.key || navQ.trim()
                        ? c.areas
                            .filter((a) => !navQ.trim() || a.name.toLowerCase().includes(navQ.trim().toLowerCase()) || c.name.toLowerCase().includes(navQ.trim().toLowerCase()))
                            .map((a) => (
                              <NavRow key={a.id} sub on={openArea?.id === a.id} label={a.name} count={a.tiles.length} onClick={() => goArea(a.id)} />
                            ))
                        : null}
                    </div>
                  ))}
                <div className="my-2 h-px bg-[var(--pdb-border)]" />
                <NavRow on={view === "problems"} label="By problem" icon="lightbulb" onClick={() => goArea("problems")} />
              </div>
            </Card>
          </nav>

          <div className="flex min-w-0 flex-col gap-5">
            {/* Phone: chapter chips (screens 1–2). */}
            {view !== "area" ? (
              <nav aria-label="Chapters" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden">
                {/* The chosen chapter comes first, so it is never scrolled out of sight (phone screen 2). */}
                {view === "chapter" && openChapter ? (
                  <ChipBtn on label={openChapter.name} count={openChapter.count} chapter={openChapter} onClick={() => goArea(`${CHAPTER_PREFIX}${openChapter.key}`)} />
                ) : null}
                <ChipBtn on={view === "all"} label="All" count={total} onClick={() => goArea("")} />
                {chapters.filter((c) => !(view === "chapter" && openChapter?.key === c.key)).map((c) => (
                  <ChipBtn key={c.key} on={view === "chapter" && openChapter?.key === c.key} label={c.name} count={c.count} chapter={c} onClick={() => goArea(`${CHAPTER_PREFIX}${c.key}`)} />
                ))}
                <ChipBtn on={view === "problems"} label="By problem" icon="lightbulb" onClick={() => goArea("problems")} />
              </nav>
            ) : null}

            {view === "all" || view === "search" || view === "problems" ? (
              <SearchBox
                value={q}
                onChange={setQ}
                label="Search a part on this car"
                placeholder="Search a part on this car (part name, nickname or part number)"
                testId="fp-car-search"
              />
            ) : null}

            {view === "search" ? (
              termHits.isFetching && hitIds && !tiles.some((t) => hitIds.has(t.id)) ? (
                <LoadingTiles count={3} />
              ) : hitIds && !tiles.some((t) => hitIds.has(t.id)) ? (
                <Empty title={`No part on this car matches '${term}'.`} action={<Btn onClick={() => { setQ(""); setTerm(""); }}>Clear search</Btn>} />
              ) : (
                areas
                  .map((a) => ({ a, list: a.tiles.filter((t) => hitIds?.has(t.id)) }))
                  .filter((g) => g.list.length)
                  .map(({ a, list }) => (
                    <section key={a.id} className="flex flex-col gap-3">
                      <AreaHeading area={a} count={list.length} />
                      <PartGrid tiles={list} area={a} onPart={onPart} />
                    </section>
                  ))
              )
            ) : null}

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
                {problem && problemParts ? (
                  tiles.some((t) => problemParts.has(t.id)) ? (
                    areas
                      .map((a) => ({ a, list: a.tiles.filter((t) => problemParts.has(t.id)) }))
                      .filter((g) => g.list.length)
                      .map(({ a, list }) => (
                        <section key={a.id} className="flex flex-col gap-3">
                          <AreaHeading area={a} count={list.length} />
                          <PartGrid tiles={list} area={a} onPart={onPart} />
                        </section>
                      ))
                  ) : (
                    <Empty title="No parts on file for this problem on this car yet." />
                  )
                ) : null}
              </>
            ) : null}

            {/* Screen 1: every chapter with its area cards. */}
            {view === "all"
              ? chapters.map((c) => (
                  <ChapterSection key={c.key} chapter={c} count={c.count} onOpen={() => goArea(`${CHAPTER_PREFIX}${c.key}`)}>
                    <AreaGrid areas={c.areas} onArea={goArea} />
                  </ChapterSection>
                ))
              : null}

            {/* Screen 2: one chapter. */}
            {view === "chapter" && openChapter ? (
              <section className="flex flex-col gap-5" data-testid="fp-chapter">
                <Trail items={[{ label: "All chapters", onClick: () => goArea("") }, { label: openChapter.name }]} />
                <div className="flex items-center gap-4">
                  <Blob from={openChapter.from} to={openChapter.to} icon={openChapter.icon} size={56} />
                  <div>
                    <h3 className="pdb-head text-[24px] font-extrabold leading-tight md:text-[32px]">{openChapter.name}</h3>
                    <p className="text-[14px] text-[var(--pdb-muted)]">
                      {partsWord(openChapter.count)} in {openChapter.areas.length} area{openChapter.areas.length === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                <SearchBox value={inside} onChange={setInside} label="Search this chapter" placeholder="Search this chapter" testId="fp-chapter-search" />
                {(() => {
                  const list = openChapter.areas.filter((a) => !lower || a.name.toLowerCase().includes(lower) || a.tiles.some((t) => t.name.toLowerCase().includes(lower)));
                  if (!list.length) return <Empty title={`Nothing in ${openChapter.name} matches '${inside.trim()}'.`} action={<Btn onClick={() => setInside("")}>Clear search</Btn>} />;
                  const first = list[0];
                  const firstTiles = lower ? first.tiles.filter((t) => t.name.toLowerCase().includes(lower) || first.name.toLowerCase().includes(lower)) : first.tiles;
                  return (
                    <>
                      <AreaGrid areas={list} onArea={goArea} big />
                      <div className="flex items-center justify-between gap-3 pt-2">
                        <AreaHeading area={first} count={first.tiles.length} />
                        <Btn onClick={() => goArea(first.id)}>Open {first.name}</Btn>
                      </div>
                      <PartGrid tiles={firstTiles.slice(0, 4)} area={first} onPart={onPart} four />
                    </>
                  );
                })()}
              </section>
            ) : null}

            {/* Screen 3: one area. */}
            {view === "area" && openArea ? (
              <section className="flex flex-col gap-5" data-testid="fp-area">
                <Trail
                  items={[
                    { label: "All chapters", onClick: () => goArea("") },
                    ...(openChapter ? [{ label: openChapter.name, onClick: () => goArea(`${CHAPTER_PREFIX}${openChapter.key}`) }] : []),
                    { label: openArea.name },
                  ]}
                />
                {(() => {
                  const w = areaWorld(openArea.name, openArea.icon);
                  const front = openArea.tiles.filter((t) => t.positions.has("front")).length;
                  const rear = openArea.tiles.filter((t) => t.positions.has("rear")).length;
                  const check = openArea.tiles.filter((t) => t.checking > 0).length;
                  const list = openArea.tiles.filter((t) => {
                    if (lower && !t.name.toLowerCase().includes(lower)) return false;
                    if (filter === "front") return t.positions.has("front");
                    if (filter === "rear") return t.positions.has("rear");
                    if (filter === "check") return t.checking > 0;
                    return true;
                  });
                  const shown = showAll ? list : list.slice(0, AREA_PREVIEW);
                  return (
                    <>
                      <div className="flex items-center gap-4">
                        <Blob from={w.from} to={w.to} icon={w.icon} size={56} />
                        <div className="flex items-baseline gap-3">
                          <h3 className="pdb-head text-[28px] font-extrabold leading-tight md:text-[32px]">{openArea.name}</h3>
                          <span className="text-[15px] text-[var(--pdb-muted)]">{partsWord(openArea.tiles.length)}</span>
                        </div>
                      </div>
                      <SearchBox value={inside} onChange={setInside} label={`Search ${openArea.name.toLowerCase()}`} placeholder={`Search ${openArea.name.toLowerCase()}`} testId="fp-area-search" />
                      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Show">
                        <ChipBtn on={filter === "all"} label="All" count={openArea.tiles.length} onClick={() => setFilter("all")} />
                        {front ? <ChipBtn on={filter === "front"} label="Front" count={front} onClick={() => setFilter("front")} /> : null}
                        {rear ? <ChipBtn on={filter === "rear"} label="Rear" count={rear} onClick={() => setFilter("rear")} /> : null}
                        {check ? <ChipBtn on={filter === "check"} label="Needs checking" count={check} onClick={() => setFilter("check")} /> : null}
                      </div>
                      {!list.length ? (
                        <Empty title="Nothing matches" action={<Btn onClick={() => { setInside(""); setFilter("all"); }}>Clear search and filters</Btn>} />
                      ) : (
                        <PartGrid tiles={shown} area={openArea} onPart={onPart} />
                      )}
                      {list.length > shown.length ? (
                        <div className="flex justify-center">
                          <Btn onClick={() => setShowAll(true)} className="w-full md:w-auto">Show all {list.length} {openArea.name.toLowerCase()} parts</Btn>
                        </div>
                      ) : null}
                    </>
                  );
                })()}
              </section>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Phone: one sticky main button. */}
      {owner && !loading && !failed && area !== "unplaced" ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 md:hidden">
          <Btn kind="primary" icon={any ? "add" : "upload_file"} onClick={main} className="w-full" data-testid="fp-car-main-phone">{mainLabel}</Btn>
        </div>
      ) : null}

      {about ? (
        <Dialog title="About this version" onClose={() => setAbout(false)} width={420}>
          <dl className="flex flex-col gap-3 pb-4">{facts.map(([k, value]) => <div key={k} className="flex justify-between gap-4 text-[15px]"><dt className="text-[var(--pdb-muted)]">{k}</dt><dd className="text-right font-semibold">{value}</dd></div>)}</dl>
        </Dialog>
      ) : null}
      {adding ? (
        <AddCataloguePage
          carId={carId}
          model={model || title}
          carLabel={[title, built].filter(Boolean).join(" · ")}
          about={openSection ? [openSection.number, openSection.name].filter(Boolean).join(" · ") : undefined}
          savedPageId={adding.savedPageId}
          onClose={() => setAdding(null)}
          onSeeSections={() => onArea("")}
          onPlaceParts={() => onArea("unplaced")}
        />
      ) : null}
    </div>
  );
}




function ChapterSection({ chapter, count, onOpen, children }: { chapter: Chapter; count: number; onOpen: () => void; children: React.ReactNode }) {
  return (
    <section className="pdb-glass relative overflow-hidden rounded-[24px] p-4 md:p-6" data-testid={`fp-chapter-${chapter.key}`}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: `linear-gradient(90deg, ${chapter.from}, ${chapter.to})` }} />
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="pdb-head flex min-w-0 items-center gap-3 text-[18px] font-bold leading-tight md:text-[24px]">
          <Blob from={chapter.from} to={chapter.to} icon={chapter.icon} size={40} />
          <span>
            {chapter.name} <span className="font-semibold text-[var(--pdb-muted)]">· {count}</span>
          </span>
        </h3>
        <Btn onClick={onOpen} aria-label={`Open chapter ${chapter.name}`}>
          <span className="md:hidden">Open</span>
          <span className="hidden md:inline">Open chapter</span>
        </Btn>
      </div>
      {children}
    </section>
  );
}

function AreaGrid({ areas, onArea, big }: { areas: Area[]; onArea: (id: string) => void; big?: boolean }) {
  return (
    <div className={`grid grid-cols-2 gap-3 md:gap-4 ${big ? "md:grid-cols-3" : "md:grid-cols-3 xl:grid-cols-4"}`}>
      {areas.map((a) => {
        const w = areaWorld(a.name, a.icon);
        return (
          <button
            key={a.id}
            type="button"
            data-testid="fp-area-card"
            onClick={() => onArea(a.id)}
            className="flex flex-col gap-3 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-3 text-left shadow-[var(--pdb-shadow)] transition hover:-translate-y-0.5 md:rounded-[24px]"
          >
            <span className={`flex w-full items-center justify-center rounded-[16px] bg-[var(--pdb-raised)] ${big ? "aspect-[4/5]" : "aspect-square"}`}>
              <PIcon name={w.icon} size={big ? 64 : 52} className="text-[var(--pdb-primary)]" />
            </span>
            <span className="flex flex-col gap-1 px-1 pb-1">
              <span className="pdb-head text-[16px] font-bold leading-5 md:text-[17px]">{a.name}</span>
              <span className="text-[13px] text-[var(--pdb-muted)]">{partsWord(a.tiles.length)}</span>
              {a.checking ? <span><Chip tone="warn">{a.checking} to check</Chip></span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function AreaHeading({ area, count }: { area: Area; count: number }) {
  const w = areaWorld(area.name, area.icon);
  return (
    <h3 className="pdb-head flex items-center gap-3 text-[20px] font-bold">
      <Blob from={w.from} to={w.to} icon={w.icon} size={36} />
      {area.name} · {count}
    </h3>
  );
}

function PartGrid({ tiles, area, onPart, four }: { tiles: Tile[]; area: Area; onPart: (id: string) => void; four?: boolean }) {
  const w = areaWorld(area.name, area.icon);
  return (
    <div className={`grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4 ${four ? "xl:grid-cols-4" : ""}`}>
      {tiles.map((t) => (
        <button
          key={t.id}
          type="button"
          data-testid="fp-part-tile"
          onClick={() => onPart(t.id)}
          className="flex items-center gap-4 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-3 text-left shadow-[var(--pdb-shadow)] transition hover:-translate-y-0.5 md:flex-col md:items-stretch md:rounded-[24px]"
        >
          <span className="flex h-[72px] w-[96px] shrink-0 items-center justify-center rounded-[14px] bg-[var(--pdb-raised)] md:aspect-[4/3] md:h-auto md:w-full">
            <PIcon name={w.icon} size={40} className="text-[var(--pdb-primary)]" />
          </span>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="pdb-head text-[16px] font-bold leading-5 md:text-[17px]">{t.name}</span>
            <span className="text-[13px] text-[var(--pdb-muted)]">
              {t.count} number{t.count === 1 ? "" : "s"}{t.sides ? ` · ${t.sides}` : ""}
            </span>
            <span>
              {t.checking ? <Chip tone="warn" icon="schedule">{t.checking} to check</Chip> : <Chip tone="ok" icon="check">Confirmed</Chip>}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}



const MENU_ITEM = "min-h-[48px] w-full rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)] md:min-h-[44px]";

/** Stitch "Car with no sections yet": the one thing to do first. The parts already on file stay below it. */
function SetUpCard({ onAdd }: { onAdd: () => void }) {
  return (
    <Card className="flex flex-col items-center gap-5 md:flex-row md:gap-8" testId="fp-set-up">
      <span aria-hidden className="flex shrink-0 items-center px-3 py-2">
        {[["settings", "-rotate-12"], ["build", "z-10 -translate-y-1"], ["album", "rotate-12"]].map(([icon, turn]) => (
          <span key={icon} className={`-mx-1.5 flex h-20 w-16 items-center justify-center rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] shadow-[var(--pdb-shadow)] md:h-24 md:w-20 ${turn}`}>
            <PIcon name={icon} className="text-[28px] text-[var(--pdb-primary)]" />
          </span>
        ))}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex items-center gap-2">
          <h3 className="pdb-head text-[20px] font-extrabold leading-7 md:text-[24px]">Set this car up like the maker's catalogue</h3>
          <InfoTip label="How it works" text="Save the car's main page from Amayama, then add it here. Every section and drawing comes in, and the parts already on file are sorted into them." />
        </div>
        <span className="hidden md:block"><Btn kind="primary" icon="upload_file" onClick={onAdd} data-testid="fp-set-up-add">Add a catalogue page</Btn></span>
      </div>
    </Card>
  );
}

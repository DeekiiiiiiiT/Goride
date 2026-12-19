// Stitch "Parts car page with chapters" (19 Dec): desktop + phone screens 1 (all chapters), 2 (one chapter),
// 3 (one area). Earlier: Parts database screens 5 (part search open), 6 (By problem), 54 (Empty). Plan F4.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../../auth/AuthContext";
import { runFindPartsRematch } from "../../../../services/partsAutoMatchApi";
import { fetchFindParts, fetchFindPartsCoverage, fetchPartsBrowse, fetchPartTerm } from "../partsDatabaseApi";
import { fetchSymptoms } from "../find-parts/findPartsApi";
import { sectionsFrom } from "./findSections";
import { Blob, Btn, Card, Chip, CouldNotLoad, Empty, LoadingTiles, PIcon, SearchBox, areaWorld } from "../kit/pdbKit";
import { driveName, engineLine, yearsText } from "./findShared";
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
}: {
  carId: string;
  make: string;
  model: string;
  owner: boolean;
  area: string;
  onArea: (area: string) => void;
  onPart: (componentId: string) => void;
  onChangeVersion: () => void;
  onAddPart: () => void;
  onOpenAllParts: () => void;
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

  const loading = found.isLoading || browse.isLoading || (!any && coverage.isLoading);
  const failed = found.isError || browse.isError || coverage.isError;
  const title = any ? `${make} ${model}` : v ? `${v.make} ${v.model}` : `${make} ${model}`;
  const subtitle = v && !any
    ? [driveName(v.drivetrain), engineLine(v), yearsText(v.production_start_year, v.production_end_year) ? `built ${yearsText(v.production_start_year, v.production_end_year)}` : ""]
        .filter(Boolean)
        .join(" · ")
    : "";
  const facts: Array<[string, string]> = v && !any
    ? ([
        ["Engine", engineLine(v)],
        ["Gearbox", String(v.transmission ?? "")],
        ["Drive", driveName(v.drivetrain)],
        ["Body", String(v.body_type ?? "")],
        ["Built", yearsText(v.production_start_year, v.production_end_year)],
        ["Frame", String(v.chassis_code ?? "")],
      ] as Array<[string, string]>).filter(([, value]) => value)
    : [];

  function rematch() {
    setMenu(false);
    const token = session?.access_token ?? "";
    if (!token) return;
    void runFindPartsRematch(token, any ? undefined : carId)
      .then(() => { toast.success("Checking matches again"); void found.refetch(); })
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
          <button role="menuitem" type="button" className="min-h-[44px] rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)]" onClick={() => { setMenu(false); onOpenAllParts(); }}>
            Open in All parts
          </button>
          {owner ? (
            <button role="menuitem" type="button" className="min-h-[44px] rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)]" onClick={rematch}>
              Check matches again
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const ready = !loading && !failed && tiles.length > 0;
  const lower = inside.trim().toLowerCase();

  return (
    <div className={`flex flex-col gap-6 ${owner ? "pb-28 lg:pb-0" : ""}`} data-testid="fp-car-page">
      {/* Car hero. On a phone the area view swaps it for a one-line car card (phone screen 3). */}
      <Card className={`relative flex-col gap-5 overflow-hidden md:flex-row md:items-start ${view === "area" ? "hidden lg:flex" : "flex"}`}>
        <span aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#ff7a59] opacity-[0.14] blur-3xl" />
        <span className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] md:h-[140px] md:w-[200px]">
          <PIcon name="directions_car" size={48} className="text-[var(--pdb-primary)]" />
        </span>
        <div className="relative flex min-w-0 flex-1 flex-col gap-3">
          <div>
            <h2 className="pdb-head text-[28px] font-extrabold leading-tight md:text-[40px]">{title}</h2>
            {subtitle ? <p className="text-[15px] text-[var(--pdb-muted)] md:text-[16px]">{subtitle}</p> : null}
            {any ? <p className="text-[14px] text-[var(--pdb-muted)]">Every version. Each number says which versions it fits.</p> : null}
          </div>
          {facts.length ? (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
              {facts.map(([label, value]) => (
                <div key={label} className="shrink-0 rounded-[14px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 py-2">
                  <p className="text-[12px] font-semibold text-[var(--pdb-muted)]">{label}</p>
                  <p className="whitespace-nowrap text-[14px] font-semibold">{value}</p>
                </div>
              ))}
            </div>
          ) : null}
          <div>
            <button
              type="button"
              onClick={onChangeVersion}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-full border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-5 text-[14px] font-semibold text-[var(--pdb-accent)] md:min-h-[44px] md:w-auto"
            >
              <PIcon name="swap_horiz" className="text-[18px]" />
              Change version
            </button>
          </div>
        </div>
        <div className="absolute right-4 top-4 flex items-center gap-2 md:relative md:right-auto md:top-auto">
          {owner ? (
            <span className="hidden lg:inline-flex">
              <Btn kind="primary" icon="add" onClick={onAddPart} data-testid="fp-add-part-car">Add a part to this car</Btn>
            </span>
          ) : null}
          {menuButton}
        </div>
      </Card>

      {view === "area" ? (
        <Card className="flex items-center gap-3 lg:hidden" testId="fp-car-line">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)]">
            <PIcon name="directions_car" size={24} className="text-[var(--pdb-primary)]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="pdb-head block truncate text-[16px] font-bold">{title}</span>
            {subtitle ? <span className="block truncate text-[13px] text-[var(--pdb-muted)]">{subtitle}</span> : null}
          </span>
          <Btn onClick={onChangeVersion}>Change</Btn>
        </Card>
      ) : null}

      {loading ? <LoadingTiles /> : null}
      {failed && !loading ? <CouldNotLoad onRetry={() => { void found.refetch(); void browse.refetch(); void coverage.refetch(); }} /> : null}

      {!loading && !failed && !tiles.length ? (
        <Empty title="No parts on file for this car yet" action={owner ? <Btn kind="primary" icon="add" onClick={onAddPart}>Add a part to this car</Btn> : null} />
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
      {owner && ready ? (
        <div className="fixed inset-x-0 bottom-0 z-20 p-4 lg:hidden">
          <Btn kind="primary" icon="add" onClick={onAddPart} className="w-full" data-testid="fp-add-part-car-phone">Add a part to this car</Btn>
        </div>
      ) : null}
    </div>
  );
}

function NavRow({
  on,
  label,
  count,
  icon,
  from,
  to,
  sub,
  onClick,
}: {
  on: boolean;
  label: string;
  count?: number;
  icon?: string;
  from?: string;
  to?: string;
  sub?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex min-h-[44px] w-full items-center gap-3 rounded-[14px] text-left font-semibold transition ${sub ? "pl-12 pr-3 text-[13px]" : "px-3 text-[14px]"} ${
        on ? "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
      }`}
    >
      {icon && from && to ? <Blob from={from} to={to} icon={icon} size={32} /> : icon ? <PIcon name={icon} className="text-[20px] text-[var(--pdb-muted)]" /> : null}
      <span className="flex-1">{label}</span>
      {count != null ? <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{count}</span> : null}
    </button>
  );
}

function ChipBtn({ on, label, count, icon, chapter, onClick }: { on: boolean; label: string; count?: number; icon?: string; chapter?: Chapter; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition md:min-h-[44px] ${
        on
          ? "bg-[linear-gradient(135deg,#6d4aff_0%,#5427e6_60%,#8127cf_100%)] text-[#ffffff] shadow-[0_10px_20px_-10px_rgba(109,74,255,0.6)]"
          : "border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)]"
      }`}
    >
      {chapter ? <Blob from={chapter.from} to={chapter.to} icon={chapter.icon} size={24} /> : icon ? <PIcon name={icon} className="text-[18px]" /> : null}
      {label}
      {count != null ? <span className="pdb-num opacity-80">{count}</span> : null}
    </button>
  );
}

function Trail({ items }: { items: Array<{ label: string; onClick?: () => void }> }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]" data-testid="fp-trail">
      {items.map((it, i) => (
        <span key={it.label} className="flex items-center gap-2">
          {i ? <PIcon name="chevron_right" className="text-[16px] text-[var(--pdb-faint)]" /> : null}
          {it.onClick ? (
            <button type="button" onClick={it.onClick} className="min-h-[44px] rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 font-semibold">
              {it.label}
            </button>
          ) : (
            <span className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--pdb-tint)] px-3 font-semibold text-[var(--pdb-accent)]">{it.label}</span>
          )}
        </span>
      ))}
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

function ProblemPicker({
  loading,
  failed,
  onRetry,
  problems,
  picked,
  onPick,
}: {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  problems: Array<{ id: string; label: string }>;
  picked: string;
  onPick: (id: string) => void;
}) {
  if (loading) return <LoadingTiles count={3} />;
  if (failed) return <CouldNotLoad onRetry={onRetry} />;
  if (!problems.length) return <Empty title="No problems on file yet." />;
  return (
    <div className="flex flex-col gap-2" data-testid="fp-problems">
      {problems.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={picked === p.id}
          onClick={() => onPick(picked === p.id ? "" : p.id)}
          className={`flex min-h-[56px] items-center justify-between gap-3 rounded-[16px] border px-4 text-left text-[15px] font-semibold transition ${
            picked === p.id ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] hover:bg-[var(--pdb-raised)]"
          }`}
        >
          {p.label}
          {picked === p.id ? <Chip tone="violet">Showing its parts</Chip> : <PIcon name="chevron_right" className="text-[20px] text-[var(--pdb-faint)]" />}
        </button>
      ))}
    </div>
  );
}


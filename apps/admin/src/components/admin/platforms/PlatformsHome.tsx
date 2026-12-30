// Stitch "Dominion Platforms": web 1–2, phone 1, 2 and 10. The two lists: groups with sister cars, and cars without any yet.
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Btn, Dialog, Empty, IconBtn, InfoTip, NoMatch, PIcon, SearchBox } from "../parts-database/kit/pdbKit";
import { PhoneBar, ROUND } from "../parts-database/find/sectionShared";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { byMakerThenModel, count, groupName, inMakers, lineOf, makerCounts, makersOf, matches, yearWords, type Group } from "./platformsApi";
import { CarDot, CarRow, FamilyChip, PhoneFoot, Switch, Tick, Tree, useMore } from "./platformsKit";
import { placeSearch, type PlatformsPlace } from "./platformsUrl";

export const WHAT_IS_A_SISTER = "Sister cars are the same car underneath, sold under different names. A part that fits one fits the others.";
const plural = (list: "sisters" | "alone") => (list === "sisters" ? "With sisters" : "No sisters yet");

/** Where the list was, for coming back from a group. */
let left = { search: "", y: 0, shown: 0 };

export function PlatformsHome({ groups, place, owner, go, onMake }: {
  groups: Group[];
  place: PlatformsPlace;
  owner: boolean;
  go: (patch: Partial<PlatformsPlace>, mode?: "push" | "replace") => void;
  onMake: (bodyIds: string[]) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [makersOpen, setMakersOpen] = useState(false);
  const [searching, setSearching] = useState(Boolean(place.q));
  const here = useRef(placeSearch(place)).current;
  const returning = useRef(left.search === here ? left : null).current;
  const q = useDeferredValue(place.q);
  const makerKey = place.makers.join("|");
  const makers = useMemo(() => (makerKey ? makerKey.split("|") : []), [makerKey]); // the same list while typing

  const { list, other, all } = useMemo(() => {
    const found = groups.filter((g) => matches(g, q) && inMakers(g, makers));
    const mine = found.filter((g) => g.sisters === (place.list === "sisters"));
    return {
      list: place.list === "sisters" ? mine : byMakerThenModel(mine),
      other: found.length - mine.length,
      all: { sisters: groups.filter((g) => g.sisters).length, alone: groups.filter((g) => !g.sisters).length },
    };
  }, [groups, q, place.list, makers]);
  const more = useMore(list.length, returning?.shown ?? 0);
  useLayoutEffect(() => {
    if (returning) window.scrollTo(0, returning.y);
    left = { search: "", y: 0, shown: 0 };
  }, [returning]); // never changes: this runs only on the way in
  const { reset } = more;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    reset();
  }, [q, place.list, makerKey, reset]);

  const open = (id: string) => {
    left = { search: placeSearch(place), y: window.scrollY, shown: more.shown };
    go({ platform: id, tab: "cars" });
    window.scrollTo(0, 0);
  };
  const stop = () => { setPicking(false); setPicked([]); };
  const flip = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const toList = (next: "sisters" | "alone") => { stop(); go({ list: next }, "replace"); };
  const setQ = (value: string) => go({ q: value }, "replace");
  const clear = () => go({ q: "", makers: [] }, "replace");
  const otherList = place.list === "sisters" ? "alone" : "sisters";
  const makersName = place.makers.length === 0 ? "All makers" : place.makers.length === 1 ? place.makers[0] : `${place.makers.length} makers`;
  const search = <SearchBox value={place.q} onChange={setQ} placeholder="Search a car, maker or code" label="Search a car, maker or code" testId="platforms-search" />;
  const makeButton = picking ? (
    <Btn kind="primary" disabled={picked.length < 2} onClick={() => onMake(picked)}>{picked.length === 0 ? "Pick 2 cars" : picked.length === 1 ? "Pick one more" : `Make a family (${picked.length})`}</Btn>
  ) : <Btn kind="primary" icon="add" onClick={() => onMake([])}>Make a family</Btn>;

  return (
    <>
      <PhoneBar
        title={picking ? `${picked.length} chosen` : "Platforms"}
        onBack={picking ? stop : () => goDominionPage("vehicles-home")}
        backIcon={picking ? "close" : "arrow_back"}
        backLabel={picking ? "Stop choosing" : "Back"}
      >
        <button type="button" aria-label="Search" aria-expanded={searching} onClick={() => { if (searching) setQ(""); setSearching(!searching); }} className={ROUND}><PIcon name={searching ? "search_off" : "search"} size={22} /></button>
        {picking ? null : (
          <>
            <button type="button" aria-label={`Makers: ${makersName}`} onClick={() => setMakersOpen(true)} className={`${ROUND} ${place.makers.length ? "!bg-[var(--pdb-primary)] !text-[var(--pdb-on-primary)]" : ""}`}><PIcon name="tune" size={22} /></button>
            {owner && place.list === "alone" ? <button type="button" aria-label="Choose cars" onClick={() => setPicking(true)} className={ROUND}><PIcon name="check_circle" size={22} /></button> : null}
          </>
        )}
      </PhoneBar>

      <header className="hidden items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back to Vehicles" onClick={() => goDominionPage("vehicles-home")} />
        <h1 className="pdb-head text-[32px] font-extrabold leading-tight tracking-tight">Platforms</h1>
        <InfoTip text={WHAT_IS_A_SISTER} label="What is a sister car?" />
        <span className="flex-1" />
        {owner && !picking ? makeButton : null}
      </header>

      <div className="sticky top-[calc(64px+var(--dv-bar,0px))] z-10 -mx-4 flex flex-col gap-3 bg-[var(--pdb-canvas)] px-4 py-3 md:static md:mx-0 md:flex-row md:flex-wrap md:items-center md:bg-transparent md:p-0">
        {searching ? <div className="md:hidden">{search}</div> : null}
        <div className="hidden min-w-[260px] flex-1 md:block md:basis-full lg:basis-0">{search}</div>
        <Switch
          label="Which cars"
          value={place.list}
          onPick={toList}
          options={[{ id: "sisters", name: plural("sisters"), count: all.sisters }, { id: "alone", name: plural("alone"), count: all.alone }]}
        />
        <div className="hidden gap-3 md:flex">
          <Btn onClick={() => setMakersOpen(true)}>{makersName}<PIcon name="expand_more" size={20} /></Btn>
          {owner && place.list === "alone" ? <Btn onClick={picking ? stop : () => setPicking(true)}>{picking ? "Stop choosing" : "Select"}</Btn> : null}
        </div>
      </div>

      {place.makers.length ? (
        <div className="flex flex-wrap gap-2" aria-label="Chosen makers">
          {place.makers.map((make) => (
            <button key={make} type="button" aria-label={`Clear ${make}`} onClick={() => go({ makers: place.makers.filter((m) => m !== make) }, "replace")} className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-4 text-[14px] font-semibold md:min-h-[44px]">
              {make}<PIcon name="close" size={18} />
            </button>
          ))}
        </div>
      ) : null}

      {list.length === 0 ? (
        q || place.makers.length
          ? other && !picking ? null : <NoMatch text={q ? `Nothing matches "${q}"` : "No cars from these makers"} onClear={clear} clearLabel="Clear" />
          : <Empty title={place.list === "sisters" ? "No sister cars yet." : "Every car has a sister."} />
      ) : place.list === "sisters" ? (
        <ul className="grid gap-4 md:grid-cols-2 md:gap-6 xl:grid-cols-3" data-testid="platforms-groups">
          {list.slice(0, more.shown).map((g) => <li key={g.id} className="flex"><GroupCard group={g} onOpen={() => open(g.id)} /></li>)}
        </ul>
      ) : (
        <ul className="pdb-glass grid gap-1 rounded-[24px] p-2 md:p-4 lg:grid-cols-2 lg:gap-x-6" data-testid="platforms-alone">
          {list.slice(0, more.shown).map((g) => {
            const id = g.bodies[0]?.id ?? g.id;
            const m = g.models[0];
            return (
              <li key={g.id}>
                <CarRow
                  testId="platforms-row"
                  make={m?.make ?? ""}
                  title={`${m?.make ?? ""} ${m?.model ?? ""}`.trim()}
                  line={lineOf([yearWords(g.yearFrom, g.yearTo), g.bodies[0]?.code])}
                  on={picking ? picked.includes(id) : undefined}
                  onClick={() => (picking ? flip(id) : open(g.id))}
                />
              </li>
            );
          })}
        </ul>
      )}
      {more.more ? <div ref={more.end} className="pdb-skel h-24 rounded-[24px]" aria-hidden /> : null}

      {(q || place.makers.length) && other > 0 && !picking ? (
        <div className="flex justify-center"><Btn onClick={() => toList(otherList)}>{`${other.toLocaleString("en-US")} ${list.length ? "more " : ""}in ${plural(otherList)}`}</Btn></div>
      ) : null}

      {owner ? <PhoneFoot>{makeButton}</PhoneFoot> : null}
      {picking ? (
        <div className="sticky bottom-6 z-20 hidden items-center gap-4 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-6 py-4 shadow-[var(--pdb-shadow)] md:flex" data-testid="platforms-chosen">
          <span className="pdb-head shrink-0 text-[16px] font-bold">{picked.length} chosen</span>
          <div className="min-w-0 flex-1 overflow-hidden"><Tree size={28} cell={44} max={8} nodes={picked.map((id) => { const g = groups.find((x) => x.bodies.some((b) => b.id === id)); return { key: id, make: g?.models[0]?.make ?? "" }; })} /></div>
          <Btn onClick={() => setPicked([])} disabled={!picked.length}>Clear</Btn>
          {makeButton}
        </div>
      ) : null}
      {makersOpen ? (
        <MakerSheet
          groups={groups.filter((g) => g.sisters === (place.list === "sisters") && matches(g, q))}
          chosen={place.makers}
          onClose={() => setMakersOpen(false)}
          onShow={(makers) => { setMakersOpen(false); go({ makers }, "replace"); }}
        />
      ) : null}
    </>
  );
}

function GroupCard({ group: g, onOpen }: { group: Group; onOpen: () => void }) {
  const nodes = g.models.map((m) => ({ key: `${m.make}|${m.model}`, make: m.make }));
  return (
    <button
      type="button"
      data-testid="platforms-card"
      onClick={onOpen}
      className="pdb-glass flex w-full flex-col gap-3 rounded-[20px] p-4 text-left transition hover:-translate-y-0.5 md:gap-4 md:rounded-[24px] md:p-6"
    >
      <span className="md:hidden"><Tree size={44} cell={56} max={5} nodes={nodes} /></span>
      <span className="hidden md:block"><Tree size={56} cell={66} max={4} nodes={nodes} /></span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="pdb-head line-clamp-2 break-words text-[16px] font-bold leading-6 md:text-[18px]">{groupName(g)}</span>
        <span className="break-words text-[14px] leading-5 text-[var(--pdb-muted)]">{lineOf([makersOf(g.models).join(", "), yearWords(g.yearFrom, g.yearTo), g.kind === "platform" && g.bodies[0]?.code])}</span>
      </span>
      <span className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[var(--pdb-muted)]">
        <span className="pdb-num">{count(g.cars, "car")}</span>
        {g.parts ? <span className="pdb-num">{count(g.parts, "part")}</span> : null}
        {g.shared ? <span className="pdb-num">{count(g.shared, "shared part")}</span> : null}
        {g.kind === "family" ? <span className="ml-auto"><FamilyChip /></span> : null}
      </span>
    </button>
  );
}

function MakerSheet({ groups, chosen, onClose, onShow }: { groups: Group[]; chosen: string[]; onClose: () => void; onShow: (makers: string[]) => void }) {
  const [on, setOn] = useState(chosen);
  const [q, setQ] = useState("");
  const makers = useMemo(() => {
    const list = makerCounts(groups);
    for (const make of chosen) if (!list.some((m) => m.make === make)) list.push({ make, groups: 0 });
    return list.sort((a, b) => b.groups - a.groups || a.make.localeCompare(b.make));
  }, [groups, chosen]);
  const seen = makers.filter((m) => m.make.toLowerCase().includes(q.trim().toLowerCase()));
  const showing = groups.filter((g) => inMakers(g, on)).length;
  return (
    <Dialog
      title="Makers"
      onClose={onClose}
      width={520}
      testId="platforms-makers"
      footer={<><Btn onClick={() => { setOn([]); setQ(""); }} disabled={!on.length && !q}>Clear</Btn><Btn kind="primary" onClick={() => onShow(on)}>{`Show ${showing.toLocaleString("en-US")}`}</Btn></>}
    >
      <div className="flex flex-col gap-3">
        <SearchBox value={q} onChange={setQ} placeholder="Search makers" label="Search makers" />
        {seen.length ? (
          <ul className="flex flex-col">
            {seen.map((m) => {
              const ticked = on.includes(m.make);
              return (
                <li key={m.make}>
                  <button type="button" role="checkbox" aria-checked={ticked} onClick={() => setOn((now) => (ticked ? now.filter((x) => x !== m.make) : [...now, m.make]))} className={`flex min-h-[56px] w-full items-center gap-3 rounded-[16px] px-3 text-left ${ticked ? "bg-[var(--pdb-tint)]" : "hover:bg-[var(--pdb-raised)]"}`}>
                    <CarDot make={m.make} size={32} />
                    <span className="min-w-0 flex-1 text-[15px] font-semibold">{m.make}</span>
                    <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{m.groups}</span>
                    <Tick on={ticked} square />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="py-6 text-center text-[14px] text-[var(--pdb-muted)]">No maker called "{q}"</p>}
      </div>
    </Dialog>
  );
}

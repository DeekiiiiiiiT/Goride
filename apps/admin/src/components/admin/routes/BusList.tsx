// Dominion → Routes → Buses → All buses, and the ones ready to publish (docs/plans/jutc-buses.md §6)
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { KINDS, kindWord, lineName, PARTS, standing, type BusHome, type BusList as List, type Part } from "./busWords";
import { road, useRoadQuery } from "./roadApi";
import { BUS, Btn, Confirm, Empty, Foot, Head, Loading, Shown } from "./roadParts";
import { money } from "./roadFormat";
import type { Page } from "./RoutesSection";

export const BusSign = ({ number, big }: { number: string; big?: boolean }) => <span className="pr-bussign" data-big={big || undefined}><span className="sr-only">Bus </span>{number}</span>;

export function BusList({ country, f, open, change, back, owner, say, fresh }: Page) {
  const part = (PARTS.some(([p]) => p === f.state) ? f.state : "all") as Part, [typed, setTyped] = useState(f.q), [sheet, setSheet] = useState(false), [all, setAll] = useState<{ n: number; mark: string } | null>(null);
  useEffect(() => { if (typed.trim() === f.q) return; const wait = window.setTimeout(() => change({ q: typed.trim() }), 300); return () => window.clearTimeout(wait); }, [typed, f.q, change]);
  const home = useRoadQuery<BusHome>("/buses").data;
  const list = useInfiniteQuery({ queryKey: ["road", "buslist", part, f.type, f.q], initialPageParam: 0, networkMode: "always", retry: 1, staleTime: 10_000, queryFn: ({ pageParam }) => road<List>(`/buses/list?${new URLSearchParams({ part, kind: f.type, q: f.q, skip: String(pageParam) })}`), getNextPageParam: (last, pages) => { const have = pages.reduce((n, p) => n + p.rows.length, 0); return last.rows.length && have < last.total ? have : undefined; } });
  const rows = useMemo(() => [...new Map((list.data?.pages || []).flatMap((p) => p.rows).map((r) => [r.id, r])).values()], [list.data]), total = list.data?.pages[0]?.total;
  const end = useRef<HTMLDivElement>(null), next = list.fetchNextPage, canMore = list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError;
  useEffect(() => { const el = end.current; if (!el || !canMore) return; const seen = new IntersectionObserver((e) => { if (e[0].isIntersecting) void next(); }, { rootMargin: "600px" }); seen.observe(el); return () => seen.disconnect(); }, [canMore, next, rows.length]);
  const on = (part === "all" ? 0 : 1) + (f.type ? 1 : 0), narrowed = Boolean(f.q || on);
  const filters = <><select className="pr-select" aria-label="State" value={part} onChange={(e) => change({ state: e.target.value === "all" ? "" : e.target.value })}>{PARTS.map(([v, label]) => <option key={v} value={v}>{v === "all" ? "Any state" : label}</option>)}</select><select className="pr-select" aria-label="Kind" value={f.type} onChange={(e) => change({ type: e.target.value })}>{KINDS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></>;
  const every = owner && part === "ready" && !f.q && !f.type && home?.ready && home.ready_mark && rows.length ? <Btn kind="main" onClick={() => setAll({ n: home.ready, mark: home.ready_mark! })}>{home.ready === 1 ? "Publish it" : `Publish all ${home.ready.toLocaleString("en-US")}`}</Btn> : null;
  return (
    <>
      <Head title={part === "ready" ? "Ready to publish" : part === "reports" ? "Something's wrong" : "All buses"} back={back} chips={total ? <span className="pm-chip">{total.toLocaleString("en-US")}</span> : null} side={<><button type="button" className="pm-iconbtn pm-round pr-onlyphone" aria-label={on ? `Filters, ${on} on` : "Filters"} onClick={() => setSheet(true)}><SlidersHorizontal size={20} />{on ? <span className="pm-dot" /> : null}</button>{every ? <span className="pm-notphone">{every}</span> : null}</>} />
      <div className="pm-panel pr-tools">
        <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search a number or a stop" placeholder="Search a number or a stop" value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
        <div className="pr-filters pm-notphone">{filters}</div>
      </div>
      <Shown query={list} rows={6}>
        {rows.length ? <ul className="pm-panel pr-list pr-buslist" aria-label="Buses">{rows.map((b) => { const [word, colour] = standing(b), fare = b.kind === "premium" ? b.card : b.cash ?? b.card; return (
          <li key={b.id}><button type="button" onClick={() => open({ view: "bus", id: b.id })}><BusSign number={b.number} />
            <span className="pr-names"><strong>{lineName(b)}</strong><small>{kindWord(b.kind)}</small></span>
            <span className="pr-side"><b data-none={fare === null || undefined}>{fare === null ? "No fare" : money(fare, country)}</b><span className="pr-chips"><span className={`pm-chip ${colour}`}>{word}</span>{b.reports ? <span className="pm-chip pm-chip-wait">Reported</span> : null}</span></span>
            <ChevronRight className="pm-notphone" size={20} aria-hidden="true" /></button></li>); })}</ul>
          : <Empty title={f.q ? "No buses match" : part === "ready" ? "None are ready" : part === "reports" ? "All caught up" : narrowed ? "No buses match" : "No buses yet"} text={part === "ready" && !f.q ? "A bus is ready once both end stops are checked and it has a fare" : undefined} icon={f.q || (narrowed && part !== "reports") ? WORK_ICON.noMatch : part === "reports" ? undefined : BUS.icon}>{narrowed ? <Btn onClick={() => { setTyped(""); change({ q: "", state: "", type: "" }); }}>Show all buses</Btn> : null}</Empty>}
        {list.isFetchNextPageError ? <Btn onClick={() => void next()}>Show more</Btn> : list.hasNextPage ? <div ref={end}><Loading rows={2} /></div> : null}
      </Shown>
      {every ? <Foot>{every}</Foot> : null}
      {sheet ? <Popup title="Filters" onClose={() => setSheet(false)} footer={<><Btn onClick={() => change({ state: "", type: "" })}>Clear</Btn><Btn kind="main" onClick={() => setSheet(false)}>Show {total?.toLocaleString("en-US") ?? ""}</Btn></>}><div className="pr-sheetfilters">{filters}</div></Popup> : null}
      {all ? <Confirm title={all.n === 1 ? "Publish this bus?" : `Publish ${all.n.toLocaleString("en-US")} buses?`} text="People will see them in Roam Plug, with the fares shown here." yes="Publish" onClose={() => setAll(null)} run={async () => {
        try { const r = await road<{ published: number }>("/buses/publish", "POST", { mark: all.mark }); say(`${r.published.toLocaleString("en-US")} published`); } finally { await fresh(); }
      }} /> : null}
    </>
  );
}

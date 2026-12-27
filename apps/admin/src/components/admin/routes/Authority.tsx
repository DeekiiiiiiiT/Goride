// Dominion → Routes → Transport Authority: say yes or no to what changed on their website (docs/plans/transport-authority-updates.md §6)
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Check, ChevronRight, ListChecks, MoreHorizontal, RefreshCw, Search, X } from "lucide-react";
import { PlaceIcon, Popup, WORK_ICON } from "@roam/platform-ops-ui";
import { askAll, checkedLine, dayOf, NOTICE_STATE, titleOf, whyLine, type Part, type TaHome, type TaItem, type TaList } from "./taWords";
import { road, RoadError, useRoadQuery, words } from "./roadApi";
import { Btn, Confirm, Empty, Foot, Head, Line, Loading, Shown, TownPicker } from "./roadParts";
import { isBus, kindName, money } from "./roadFormat";
import type { Page } from "./RoutesSection";

const PARTS = [["prices", "Prices"], ["routes", "New routes"], ["look", "Needs a look"]] as const;
const TITLE = { prices: "Transport Authority", routes: "Transport Authority", look: "Transport Authority", later: "Prices starting later" };

export function Authority(page: Page) {
  const { country, f, open, change, back, say, fresh, canEdit, owner } = page, part = (["routes", "look", "later"].includes(f.state) ? f.state : "prices") as Part, area = f.town;
  const home = useRoadQuery<TaHome>("/ta"), h = home.data;
  const [typed, setTyped] = useState(f.q), [searching, setSearching] = useState(Boolean(f.q)), [about, setAbout] = useState(false), [picked, setPicked] = useState<Set<string> | null>(null), [one, setOne] = useState<TaItem | null>(null), [all, setAll] = useState(false), [town, setTown] = useState<TaItem | null>(null), [busy, setBusy] = useState(""), [wrong, setWrong] = useState<{ id: string; text: string } | null>(null), [checking, setChecking] = useState("");
  useEffect(() => { if (typed.trim() === f.q) return; const wait = window.setTimeout(() => change({ q: typed.trim() }), 300); return () => window.clearTimeout(wait); }, [typed, f.q, change]);
  useEffect(() => { setPicked(null); setWrong(null); }, [part, area, f.q]);
  const params = new URLSearchParams({ area, q: f.q });
  const list = useInfiniteQuery({ queryKey: ["road", "ta", part, area, f.q], initialPageParam: 0, networkMode: "always", retry: 1, staleTime: 10_000, queryFn: ({ pageParam }) => road<TaList>(`/ta/${part}?${params}&skip=${pageParam}`), getNextPageParam: (last, pages) => { const have = pages.reduce((n, p) => n + p.rows.length, 0); return last.rows.length && have < last.total ? have : undefined; } });
  const d = list.data?.pages[0], rows = useMemo(() => [...new Map((list.data?.pages || []).flatMap((p) => p.rows).map((r) => [r.key, r])).values()], [list.data]);
  const end = useRef<HTMLDivElement>(null), next = list.fetchNextPage, canMore = list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError;
  useEffect(() => { const el = end.current; if (!el || !canMore) return; const seen = new IntersectionObserver((e) => { if (e[0].isIntersecting) void next(); }, { rootMargin: "600px" }); seen.observe(el); return () => seen.disconnect(); }, [canMore, next, rows.length, Boolean(h)]); // the counts can come after the list, and the end of it shows only then

  const said = (r: { used: number; live: number; waiting: number }, what: Part) => (what === "routes" ? `${r.used} added` : what === "later" ? `${r.used} will start on their day` : `${r.used} changed${r.live ? `, ${r.live} live now` : ""}${r.waiting ? `, ${r.waiting} for the owner to publish` : ""}`);
  /** Saves one answer. What went wrong shows beside what was pressed. */
  const act = async (id: string, work: () => Promise<string>) => {
    setBusy(id); setWrong(null);
    try { say(await work()); setOne(null); setPicked(null); } catch (err) { setWrong({ id, text: words(err) }); if (err instanceof RoadError && err.status === 409) { setPicked(null); } }
    await fresh(); setBusy("");
  };
  const use = (keys: string[]) => road<{ used: number; live: number; waiting: number }>("/ta/use", "POST", { keys }).then((r) => said(r, one?.kind === "new_route" ? "routes" : part));
  const notNow = (keys: string[]) => road("/ta/not-now", "POST", { keys }).then(() => "Put away");
  const check = async () => {
    setAbout(false); setChecking("Checking their pages"); setWrong(null);
    try {
      // The pages, then one notice at a time, then the comparing, so each step is short.
      for (let i = 0, more = true; more && i < 15; i++) { if (i) setChecking("Reading the notices"); const r = await road<{ more: boolean; why: string | null }>("/ta/check", "POST", { more: i > 0 }); more = r.more; if (r.why) setWrong({ id: "check", text: r.why }); }
      say("Checked");
    } catch (err) { setWrong({ id: "check", text: words(err) }); }
    await fresh(); setChecking("");
  };
  const sayWrong = (id: string) => (wrong?.id === id ? <p className="pm-error" role="alert">{wrong.text}</p> : null);

  const flip = (key: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(key)) n.add(key); return n; });
  const waiting = Boolean(busy || checking), group = canEdit && part !== "look" && rows.length > 0, count = picked?.size || 0, line = h ? checkedLine(h) : null;
  const parish = h?.areas.length ? <select className="pr-select" aria-label="Parish" value={area} onChange={(e) => change({ town: e.target.value })}><option value="">All parishes</option>{area && !h.areas.includes(area) ? <option value={area}>{area}</option> : null}{h.areas.map((a) => <option key={a} value={a}>{a}</option>)}</select> : null;
  const main = !group ? null : picked ? <><Btn disabled={!count || waiting} busy={busy === "not"} onClick={() => void act("not", () => notNow([...picked]))}>Not now</Btn><Btn kind="main" disabled={!count || waiting} busy={busy === "pick"} onClick={() => void act("pick", () => use([...picked]))}>{part === "routes" ? "Add" : "Use"} {count || ""}</Btn></>
    : <Btn kind="main" disabled={waiting} onClick={() => { setWrong(null); setAll(true); }}>{part === "routes" ? "Add all" : "Use all"} {d!.total.toLocaleString("en-US")}</Btn>;
  const select = group ? <Btn icon={picked ? <X size={18} aria-hidden="true" /> : <ListChecks size={18} aria-hidden="true" />} onClick={() => setPicked(picked ? null : new Set())}>{picked ? "Done" : "Select"}</Btn> : null;

  const price = (i: TaItem) => <span className="pr-side"><b>{i.was !== null && i.kind !== "new_route" ? <><s>{money(i.was, country)}</s> <i aria-label="to">→</i> </> : null}{i.amount === null ? <span data-none>No price yet</span> : money(i.amount, country)}</b>{i.live ? <span className="pr-chips"><span className="pm-chip pm-chip-plug">Live now</span></span> : null}</span>;
  const row = (i: TaItem) => <li key={i.key}><button type="button" {...(picked ? { role: "checkbox", "aria-checked": picked.has(i.key) } : {})} onClick={() => (picked ? flip(i.key) : (setWrong(null), setOne(i)))}>
    {picked ? <span className="pr-pickbox" data-on={picked.has(i.key) || undefined} aria-hidden="true">{picked.has(i.key) ? <Check size={16} /> : null}</span> : <span className="pm-notphone"><Line bus={isBus(i.type || "", country.transport)} /></span>}<span className="pr-onlyphone"><Line bus={isBus(i.type || "", country.transport)} tall /></span>
    <span className="pr-names"><strong><span>{i.from}</span><i aria-label="to"> → </i><span>{i.to}</span></strong><small>{[i.via ? `via ${i.via}` : "", part === "routes" ? (i.type ? kindName(i.type, country.transport) : "Kind not known") : "", part === "later" ? `From ${dayOf(i.start)}` : "", i.area || ""].filter(Boolean).join(" · ")}</small></span>{price(i)}{picked ? null : <ChevronRight className="pm-notphone" size={20} aria-hidden="true" />}</button></li>;

  const card = (i: TaItem) => {
    const b = (label: string, name: string, work: () => void, first = false) => <Btn key={name} kind={first ? "main" : ""} busy={busy === i.key + name} disabled={waiting} onClick={work}>{label}</Btn>, run = (name: string, work: () => Promise<string>) => () => void act(i.key + name, work), later = (label = "Not now") => b(label, "not", run("not", () => notNow([i.key])));
    const source = i.key.slice(i.key.indexOf("|") + 1);
    const buttons = i.kind === "price" ? [b(`Use ${money(i.amount, country)}`, "use", run("use", () => use([i.key])), true), later(i.was !== null ? `Keep ${money(i.was, country)}` : "Not now")]
      : i.kind === "place" ? [b("Choose the town", "town", () => setTown(i), true), later()]
      : i.kind === "held" ? [b("Use it anyway", "yes", run("yes", async () => { await road(`/ta/held/${source}`, "POST", { use: true }); return "It counts from the next check"; })), b("Throw away", "no", run("no", async () => { await road(`/ta/held/${source}`, "POST", { use: false }); return "Thrown away"; }))] : [later()];
    return <li key={i.key} className="pm-panel pr-card" data-kind={i.kind}><header><strong>{titleOf(i)}</strong>{i.via ? <small>via {i.via}</small> : null}{i.live ? <span className="pm-chip pm-chip-plug">Live now</span> : null}</header><p>{whyLine(i, country)}</p>{i.facts.day ? <p className="pm-quiet">{dayOf(i.facts.day)}</p> : null}
      {wrong?.id.startsWith(i.key) ? <p className="pm-error" role="alert">{wrong.text}</p> : null}
      <div className="pr-cardbtns">{canEdit ? buttons : null}{i.route ? <Btn onClick={() => open({ view: "route", id: i.route! })}>Open route</Btn> : null}</div></li>;
  };
  const firstPlace = rows.findIndex((r) => r.kind === "place"), empty = f.q || area ? <Empty title="Nothing matches" icon={WORK_ICON.noMatch}><Btn onClick={() => { setTyped(""); change({ q: "", town: "" }); }}>Clear</Btn></Empty>
    : h?.never ? <Empty title="Not checked yet" icon="classical-building" text="It checks by itself every morning">{canEdit ? <Btn kind="main" busy={Boolean(checking)} onClick={() => void check()}>Check now</Btn> : null}</Empty> : <Empty title={part === "look" ? "Nothing to look at" : part === "routes" ? "No new routes" : part === "later" ? "None starting later" : "Everything matches the Transport Authority"} />;

  return (
    <>
      <Head title={TITLE[part]} back={back} side={<><button type="button" className="pm-iconbtn pm-round" aria-label="Search" aria-expanded={searching} onClick={() => { if (searching) setTyped(""); setSearching(!searching); }}>{searching ? <X size={20} /> : <Search size={20} />}</button><span className="pr-headwide">{parish}</span>{canEdit ? <Btn className="pm-notphone" icon={<RefreshCw size={18} aria-hidden="true" />} busy={Boolean(checking)} disabled={waiting} onClick={() => void check()}>Check now</Btn> : null}<button type="button" className="pm-iconbtn pm-round" aria-label="About checks" onClick={() => setAbout(true)}><MoreHorizontal size={20} /></button></>} />
      <div className="pr-tabar">
        {part === "later" ? null : <div className="pm-tabs" role="tablist" aria-label="What changed">{PARTS.map(([key, label]) => <button key={key} type="button" role="tab" className="pm-tab" aria-selected={part === key} onClick={() => change({ state: key === "prices" ? "" : key })}>{label}{h && h[key] ? <span className="pm-tabcount">{h[key].toLocaleString("en-US")}</span> : null}</button>)}</div>}
        {checking ? <p className="pr-checked" role="status"><RefreshCw size={16} className="pm-turn" aria-hidden="true" />{checking}</p> : line ? <p className="pr-checked" data-bad={line.bad || undefined}>{line.text}</p> : null}
        <span className="pm-headside">{select}<span className="pm-notphone pr-groupbtns">{main}</span></span>
      </div>
      {searching ? <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a town" placeholder="Search a town" value={typed} onChange={(e) => setTyped(e.target.value)} /></div> : null}
      {sayWrong("check")}{sayWrong("pick")}{sayWrong("not")}
      <Shown query={{ ...list, data: list.data && h ? list.data : undefined, isError: list.isError || home.isError, error: list.error || home.error, refetch: () => { void home.refetch(); void list.refetch(); } }} rows={6}>
        {!rows.length ? empty : part === "look" ? <>
          {firstPlace !== 0 ? <ul className="pr-cards" aria-label="Needs a look">{(firstPlace < 0 ? rows : rows.slice(0, firstPlace)).map(card)}</ul> : null}
          {firstPlace >= 0 ? <><h2 className="pr-parthead">{f.q || area ? "Places to add" : `${(h?.places || 0).toLocaleString("en-US")} ${h?.places === 1 ? "place" : "places"} to add`}</h2><ul className="pr-cards" aria-label="Places to add">{rows.slice(firstPlace).map(card)}</ul></> : null}
        </> : <ul className="pm-panel pr-list" aria-label={part === "routes" ? "New routes" : "Prices"}>{rows.map(row)}</ul>}
        {list.isFetchNextPageError ? <Btn onClick={() => void next()}>Show more</Btn> : list.hasNextPage ? <div ref={end}><Loading rows={2} /></div> : null}
      </Shown>
      {main ? <Foot><span className="pr-footpair">{main}</span></Foot> : null}
      {one ? <Popup title={titleOf(one)} busy={Boolean(busy)} onClose={() => setOne(null)} footer={canEdit ? <><Btn busy={busy === "one-not"} disabled={waiting} onClick={() => void act("one-not", () => notNow([one.key]))}>Not now</Btn><Btn kind="main" busy={busy === "one"} disabled={waiting} onClick={() => void act("one", () => use([one.key]))}>{one.kind === "new_route" ? "Add it" : `Use ${money(one.amount, country)}`}</Btn></> : undefined}>
        {one.kind === "new_route" ? <p><b>{one.amount === null ? "No price yet" : money(one.amount, country)}</b></p> : <div className="pr-versus"><div><small>Ours</small><strong>{one.was === null ? "None" : money(one.was, country)}</strong></div><div data-new><small>The Authority</small><strong>{money(one.amount, country)}</strong></div></div>}
        <p className="pm-quiet">{[one.type ? kindName(one.type, country.transport) : "Kind not known", one.area, one.facts.km ? `${one.facts.km} km` : "", one.start ? `From ${dayOf(one.start)}` : ""].filter(Boolean).join(" · ")}</p>
        {one.facts.old ? <p className="pm-quiet">Their older page says {money(one.facts.old, country)}. Not confirmed, so we don't use it</p> : null}
        {one.live && one.kind === "price" ? <p>{owner ? "Live now. People see the new price at once." : "Live now. The owner still has to publish it."}</p> : null}
        {sayWrong("one")}{sayWrong("one-not")}
        {one.route ? <Btn onClick={() => { setOne(null); open({ view: "route", id: one.route! }); }}>Open route</Btn> : null}
      </Popup> : null}
      {all && d ? <Confirm {...askAll(part, d, owner)} yes={part === "routes" ? "Add all" : "Use all"} onClose={() => { setAll(false); void fresh(); }} run={async () => { const r = await road<{ used: number; live: number; waiting: number }>("/ta/use", "POST", { all: part, area, q: f.q, seen: d.seen }); await fresh(); say(said(r, part)); }} /> : null}
      {town ? <TownPicker country={country.code} title={`Where is ${town.from}?`} start={town.facts.maybe?.[0]?.name || ""} onClose={() => setTown(null)} onPick={(t) => { const i = town; setTown(null); void act(`${i.key}town`, async () => { await road("/ta/town", "POST", { key: i.key, town: t.id }); return "Remembered. Its routes show after the next check"; }); }} /> : null}
      {about && h ? <About h={h} page={page} parish={parish} checking={waiting} onCheck={() => void check()} onLater={() => { setAbout(false); open({ view: "authority", state: "later" }); }} onClose={() => setAbout(false)} /> : null}
    </>
  );
}

function About({ h, page, parish, checking, onCheck, onLater, onClose }: { h: TaHome; page: Page; parish: React.ReactNode; checking: boolean; onCheck: () => void; onLater: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const flip = async () => { setBusy(true); setError(""); try { await road("/ta/setting", "POST", { on: !h.on }); await page.fresh(); } catch (err) { setError(words(err)); } setBusy(false); };
  return (
    <Popup title="About checks" onClose={onClose}>
      <div className="pr-backrow"><span id="ta-daily">Check every day, 6:20 am</span>{page.canEdit ? <button type="button" role="switch" aria-checked={h.on} aria-labelledby="ta-daily" className="pr-switch" disabled={busy} onClick={() => void flip()}><i /></button> : <b>{h.on ? "On" : "Off"}</b>}</div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      {page.canEdit ? <span className="pr-onlyphone pr-wide"><Btn icon={<RefreshCw size={18} aria-hidden="true" />} disabled={checking} onClick={onCheck}>Check now</Btn></span> : null}
      {parish ? <label className="pm-field pr-narrowonly"><span>Parish</span>{parish}</label> : null}
      {h.later ? <Btn icon={<ChevronRight size={18} aria-hidden="true" />} onClick={onLater}>Prices starting later ({h.later})</Btn> : null}
      <h3>Notices</h3>
      {h.notices.length ? <ul className="pr-notices">{h.notices.map((n) => <li key={n.id}><PlaceIcon name="memo" size="small" /><span className="pm-itemtext"><strong>{n.title}</strong><small>{[dayOf(n.day), n.rows ? `${n.rows.toLocaleString("en-US")} prices` : ""].filter(Boolean).join(" · ")}</small></span><span className={`pm-chip ${NOTICE_STATE[n.state][1]}`}>{NOTICE_STATE[n.state][0]}</span></li>)}</ul> : <p className="pm-quiet">None yet</p>}
    </Popup>
  );
}

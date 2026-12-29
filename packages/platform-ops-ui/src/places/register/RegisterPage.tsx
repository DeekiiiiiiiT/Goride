// Stitch: places_and_maps_places, places_and_maps_places_picked (web), places, places_picked, search (phone)
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronLeft, ChevronRight, CircleCheck, Download, Ellipsis, ListChecks, Lock, MapPin, MapPinned, Merge, Plus, Search, Shapes, SlidersHorizontal, SquareCheck, Tag, Upload, X, type LucideIcon } from "lucide-react";
import { visibleTaxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import { useAddress } from "../look/useAddress";
import "../look/placesLook.css";
import "./places.css";
import { FiltersPanel, PINS, SOURCES, STATUS, toFix } from "./FiltersPanel";
import { ImportPlaces } from "./ImportPlaces";
import { ChangeMany, type Bulk } from "./PlaceDialogs";
import { AddPlace, usePhone, type AddStart } from "./PlaceForms";
import { PlaceSheet, type Go } from "./PlaceSheet";
import { SearchPlaces } from "./SearchPlaces";
import { StatusChip } from "./placeParts";
import { ToVisit } from "./ToVisit";
import { exportPlaces, loadRegister, loadTaxonomy } from "./registerApi";
import { areaLine, formatUpdated, issueChips, showName, type RegisterRow } from "./registerFormat";

const EMPTY: Record<string, string> = { q: "", group: "", category: "", type: "", status: "", brand: "", parish: "", pin: "", source: "", issue: "", sort: "name", dir: "asc", p: "1", place: "", view: "" };
const NONE = { status: "", pin: "", issue: "" };
const CARDS: { key: string; label: string; icon: string; colour?: string; filter: Record<string, string> }[] = [
  { key: "total", label: "All", icon: WORK_ICON.places, filter: NONE },
  { key: "verified", label: "On Roam Plug", icon: WORK_ICON.verified, colour: "#d5e8d4", filter: { ...NONE, status: "verified" } },
  { key: "pending", label: "Waiting", icon: WORK_ICON.waiting, colour: "#fff2cc", filter: { ...NONE, status: "pending" } },
  { key: "unchecked", label: "Unchecked", icon: WORK_ICON.pinChecked, colour: "#f8cecc", filter: { ...NONE, pin: "unchecked" } },
  { key: "needAttention", label: "Need attention", icon: WORK_ICON.attention, colour: "#fff2cc", filter: { ...NONE, issue: "attention" } },
];
const HEADS: [string, string][] = [["name", "Place"], ["parish_name", "Where"], ["status", "Status"], ["", "To fix"], ["facility_count", "Facilities"], ["updated_at", "Updated"]];
const BULKS: [Bulk, string, string, LucideIcon][] = [
  ["set_brand", "Set brand", "Brand", Tag], ["pin_confirmed", "Pins are right", "Pins right", MapPin], ["verify", "Verify", "Verify", CircleCheck], ["type", "Change type", "", Shapes],
  ["add-facility", "Add a facility", "", ListChecks], ["remove-facility", "Remove a facility", "", ListChecks], ["duplicate_of", "Join", "", Merge],
];

export function RegisterPage({ apiBase, getToken, canWrite, onNavigate }: { apiBase: string; getToken: () => Promise<string | null>; canWrite: boolean; onNavigate?: Go }) {
  const desk = { apiBase, getToken };
  const phone = usePhone();
  const cache = useQueryClient();
  const { filters, go, open, close } = useAddress(EMPTY, "place");
  const [typed, setTyped] = useState(filters.q);
  const [picked, setPicked] = useState<RegisterRow[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [panel, setPanel] = useState<"add" | "import" | "filters" | "search" | null>(null);
  const [menu, setMenu] = useState<"page" | "bulk" | null>(null);
  const [missing, setMissing] = useState<{ id: string; list: string[] } | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const strip = useRef<HTMLDivElement>(null);

  const [adding, setAdding] = useState<AddStart | undefined>();
  const { place, view, ...listFilters } = filters;
  const taxonomyQuery = useQuery({ queryKey: ["places-taxonomy", apiBase], queryFn: () => loadTaxonomy(apiBase, getToken), staleTime: 600_000 });
  const list = useQuery({ queryKey: ["places-register", "list", listFilters], queryFn: () => loadRegister(apiBase, getToken, listFilters), placeholderData: keepPreviousData, networkMode: "always" });
  const taxonomy = taxonomyQuery.data ? visibleTaxonomy(taxonomyQuery.data) : null;
  const rows = list.data?.rows || [];
  const summary = list.data?.summary;
  const total = list.data?.total || 0;
  const page = Math.max(1, Number(filters.p) || 1);
  const pages = Math.max(1, Math.ceil(total / 50));

  // A space typed after a word stays: the search itself is saved without it.
  useEffect(() => { setTyped((now) => (now.trim() === filters.q ? now : filters.q)); }, [filters.q]);
  useEffect(() => {
    if (typed.trim() === filters.q) return;
    const wait = window.setTimeout(() => go({ q: typed.trim() }), 300);
    return () => window.clearTimeout(wait);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);
  useEffect(() => {
    if (!notice) return;
    const wait = window.setTimeout(() => setNotice(null), notice.bad ? 8000 : 4000);
    return () => window.clearTimeout(wait);
  }, [notice]);
  // The chosen type is brought into view in the sideways row on a phone.
  useEffect(() => {
    const on = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (strip.current && on) strip.current.scrollLeft = on.offsetLeft - 60;
  }, [filters.type, Boolean(summary)]);

  const refresh = () => { void cache.invalidateQueries({ queryKey: ["places-register"] }); void cache.invalidateQueries({ queryKey: ["places-overview"] }); };
  const changed = (text: string) => { setNotice({ text }); refresh(); };
  const stopPicking = () => { setPicked([]); setSelecting(false); setMenu(null); };
  const has = (id: string) => picked.some((row) => row.id === id);
  const toggle = (row: RegisterRow) => setPicked((now) => (now.some((item) => item.id === row.id) ? now.filter((item) => item.id !== row.id) : [...now, row]));
  const allOn = rows.length > 0 && rows.every((row) => has(row.id));
  const togglePage = () => setPicked((now) => (allOn ? now.filter((item) => !rows.some((row) => row.id === item.id)) : [...now, ...rows.filter((row) => !now.some((item) => item.id === row.id))]));
  const exportAll = () => { setMenu(null); exportPlaces(apiBase, getToken, listFilters).then(() => setNotice({ text: "Export started" })).catch(() => setNotice({ text: "Couldn't export", bad: true })); };

  const word = (list: [string, string, string?][], key: string) => list.find(([value]) => value === filters[key])?.[1] || filters[key];
  const chips = [
    ["q", filters.q && `“${filters.q}”`], ["status", filters.status && word(STATUS, "status")], ["issue", filters.issue && (filters.issue === "attention" ? "Need attention" : word(toFix(), "issue"))], ["parish", filters.parish],
    ["brand", filters.brand && (filters.brand === "none" ? "No brand" : taxonomy?.brands.find((brand) => brand.id === filters.brand)?.name || "Brand")], ["source", filters.source && `From ${word(SOURCES, "source")}`], ["pin", filters.pin && `Pin: ${word(PINS, "pin")}`],
    ["group", filters.group && (taxonomy?.groups.find((row) => row.code === filters.group)?.label || filters.group)], ["category", filters.category && (taxonomy?.categories.find((row) => row.code === filters.category)?.label || filters.category)],
  ].filter((chip): chip is [string, string] => Boolean(chip[1]));
  const filtered = chips.length > 0 || Boolean(filters.type);
  const clear = () => { setTyped(""); go({ ...EMPTY, sort: filters.sort, dir: filters.dir }); };
  const cardOn = (card: (typeof CARDS)[number]) => ["status", "pin", "issue"].every((key) => filters[key] === card.filter[key as keyof typeof NONE]);
  const inPanel = chips.filter(([key]) => ["status", "issue", "parish", "brand", "source", "pin"].includes(key)).length;
  const nothingYet = list.isSuccess && summary?.total === 0;

  const menuItems: [string, LucideIcon, () => void][] = [
    ...(canWrite && phone && rows.length ? [["Select", SquareCheck, () => { setMenu(null); setSelecting(true); }] as [string, LucideIcon, () => void]] : []),
    ...(canWrite ? [["Add a list to visit", Upload, () => { setMenu(null); setPanel("import"); }] as [string, LucideIcon, () => void]] : []),
    ["To visit", MapPinned, () => { setMenu(null); go({ ...EMPTY, view: "visit" }, true); }],
    ["Export", Download, exportAll],
  ];
  const picking = picked.length > 0 || selecting;

  const add = (start?: AddStart) => { setAdding(start); setPanel("add"); };
  const said = notice ? <div className={`pm-float${notice.bad ? "" : " pm-float-ok"}`} role="status"><span>{notice.text}</span><button type="button" className="pm-iconbtn" aria-label="Close message" onClick={() => setNotice(null)}><X size={18} /></button></div> : null;
  const forms = <>
      {panel === "add" ? <AddPlace desk={desk} taxonomy={taxonomy} start={adding} onClose={() => setPanel(null)} onOpen={(id) => { setPanel(null); open(id); }} onCreated={(id, left, said) => { setPanel(null); setMissing(left.length ? { id, list: left } : null); changed(left.length ? "Saved for later" : said); open(id); }} /> : null}
      {place ? <PlaceSheet key={place} desk={desk} id={place} taxonomy={taxonomy} canWrite={canWrite} startMissing={missing?.id === place ? missing.list : undefined} onClose={close} onOpen={open} onChanged={changed} onNavigate={onNavigate} /> : null}
  </>;
  if (view === "visit") return <><ToVisit desk={desk} taxonomy={taxonomy} canWrite={canWrite} onBack={() => go({ ...EMPTY }, true)} onAdd={add} />{forms}{said ? <div className="pm">{said}</div> : null}</>;

  return (
    <div className={`pm pm-places${picking ? " pm-picking" : ""}`}>
      {phone && picking ? (
        <header className="pm-head pm-pickhead">
          <button type="button" className="pm-iconbtn" aria-label="Stop selecting" onClick={stopPicking}><X size={22} /></button>
          <h1>{picked.length} picked</h1>
          <button type="button" className="pm-btn" onClick={togglePage}>{allOn ? "None" : "All"}</button>
        </header>
      ) : (
        <header className="pm-head">
          <div className="pm-titlerow"><h1>Places</h1>{canWrite ? null : <span className="pm-chip"><Lock size={14} aria-hidden="true" />View only</span>}</div>
          <div className="pm-headside">
            {phone ? <button type="button" className="pm-iconbtn" aria-label="Search places" onClick={() => setPanel("search")}><Search size={22} /></button> : null}
            <div className="pm-add">
              <button type="button" className="pm-iconbtn pm-round" aria-label="More" aria-expanded={menu === "page"} onClick={() => setMenu(menu === "page" ? null : "page")}><Ellipsis size={20} /></button>
              {menu === "page" ? <><div className="pm-scrim" onClick={() => setMenu(null)} /><div className="pm-menu">{menuItems.map(([label, Icon, act]) => <button key={label} type="button" onClick={act}><Icon size={20} aria-hidden="true" />{label}</button>)}</div></> : null}
            </div>
            {canWrite && !phone ? <button type="button" className="pm-btn pm-btn-main" onClick={() => add()}><Plus size={18} aria-hidden="true" />Add a place</button> : null}
          </div>
        </header>
      )}

      {phone && picking ? null : <>
        <div className="pm-counts" role="group" aria-label="Show">
          {CARDS.map((card) => (
            <button key={card.key} type="button" className="pm-panel pm-countcard" aria-pressed={cardOn(card)} onClick={() => go(card.filter)}>
              <PlaceIcon name={card.icon} colour={card.colour} /><span><strong>{summary ? Number(summary[card.key as keyof typeof summary]).toLocaleString("en-US") : "–"}</strong>{card.label}</span>
            </button>
          ))}
        </div>
        {phone ? null : (
          <div className="pm-findrow">
            <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search places" placeholder="Search name, brand, address or phone" value={typed} onChange={(event) => setTyped(event.target.value)} />
              {typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => { setTyped(""); go({ q: "" }); }}><X size={18} /></button> : null}</div>
            <button type="button" className="pm-btn" onClick={() => setPanel("filters")}><SlidersHorizontal size={18} aria-hidden="true" />Filters{inPanel ? <span className="pm-tabcount">{inPanel}</span> : null}</button>
          </div>
        )}
        <div className="pm-typerow">
          <div className="pm-chipset pm-typestrip" role="group" aria-label="Type" ref={strip}>
            <button type="button" className="pm-pickchip" aria-pressed={!filters.type} onClick={() => go({ type: "" })}>All types</button>
            {(summary?.byType || []).map((row) => <button key={row.type} type="button" className="pm-pickchip" aria-pressed={filters.type === row.type} onClick={() => go({ type: filters.type === row.type ? "" : row.type })}><PlaceIcon name={iconFor("place_type", row.type)} colour={typeTint(row.type)} size="peek" />{row.label}<small>{row.count}</small></button>)}
          </div>
          {phone ? <button type="button" className="pm-iconbtn pm-round" aria-label={inPanel ? `Filters, ${inPanel} on` : "Filters"} onClick={() => setPanel("filters")}><SlidersHorizontal size={20} />{inPanel ? <span className="pm-dot" /> : null}</button> : null}
        </div>
        {chips.length ? <div className="pm-chipset" role="group" aria-label="Filters on">{chips.map(([key, label]) => <button key={key} type="button" className="pm-pickchip pm-filteron" aria-label={`Remove ${label}`} onClick={() => { if (key === "q") setTyped(""); go({ [key]: "" }); }}>{label}<X size={16} aria-hidden="true" /></button>)}</div> : null}
      </>}

      {list.isLoading ? <div role="status" aria-label="Loading" className="pm-rowskels">{[1, 2, 3, 4, 5, 6].map((n) => <div key={n} className="pm-skel" />)}</div>
        : !list.data ? (
          <section className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" /><h2>Couldn't load places</h2><p>Nothing was changed</p><button type="button" className="pm-btn pm-btn-main" disabled={list.isFetching} onClick={() => void list.refetch()}>Try again</button></section>
        ) : nothingYet ? (
          <section className="pm-panel pm-empty"><PlaceIcon name={WORK_ICON.places} size="hero" /><h2>No places yet</h2>{canWrite ? <button type="button" className="pm-btn pm-btn-main" onClick={() => add()}>Add a place</button> : null}</section>
        ) : !rows.length ? (
          <section className="pm-panel pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h2>No places match</h2>{filtered ? <button type="button" className="pm-btn pm-btn-main" onClick={clear}>Clear filters</button> : <button type="button" className="pm-btn pm-btn-main" onClick={() => go({ p: "1" })}>First page</button>}</section>
        ) : (
          <section className={phone ? "" : "pm-panel pm-tablecard"} aria-label="Places list" aria-busy={list.isPlaceholderData}>
            {phone ? <ul className="pm-placecards">{rows.map((row) => { const fix = issueChips(row); const on = has(row.id); return (
              <li key={row.id}><button type="button" className="pm-panel pm-placecard" {...(picking ? { role: "checkbox", "aria-checked": on } : {})} onContextMenu={(event) => { if (!canWrite || picking) return; event.preventDefault(); setSelecting(true); toggle(row); }} onClick={() => (picking ? toggle(row) : open(row.id))}>
                {picking ? <span className="pm-round-tick" data-on={on || undefined} aria-hidden="true">{on ? <Check size={16} strokeWidth={3} /> : null}</span> : null}
                <PlaceIcon name={iconFor("place_type", row.place_type)} colour={typeTint(row.place_type)} />
                <span className="pm-itemtext"><strong>{showName(row.name)}</strong><small>{areaLine(row)}</small></span>
                {fix.length ? <span className="pm-chip pm-chip-fix">{fix.length > 1 ? `${fix.length} to fix` : fix[0]}</span> : <StatusChip status={row.status} unchecked={row.pin_unchecked} hidden={row.hidden} />}
                {picking ? null : <ChevronRight size={18} className="pm-chev" aria-hidden="true" />}
              </button></li>); })}</ul> : (
              <table className="pm-table">
                <thead><tr>
                  {canWrite ? <th className="pm-tickcell"><label className="pm-tickbox"><input type="checkbox" aria-label="Pick every place on this page" checked={allOn} onChange={togglePage} /></label></th> : null}
                  {HEADS.map(([key, label]) => { const on = filters.sort === key; const Arrow = !on ? ArrowUpDown : filters.dir === "asc" ? ArrowUp : ArrowDown; return (
                    <th key={label} data-col={label} aria-sort={on ? (filters.dir === "asc" ? "ascending" : "descending") : undefined}>{key ? <button type="button" onClick={() => go({ sort: key, dir: on && filters.dir === "asc" ? "desc" : "asc" })}>{label}<Arrow size={14} aria-hidden="true" /></button> : label}</th>); })}
                  <th aria-hidden="true" />
                </tr></thead>
                <tbody>{rows.map((row) => (
                  <tr key={row.id} data-on={has(row.id) || undefined} onClick={() => open(row.id)}>
                    {canWrite ? <td className="pm-tickcell" onClick={(event) => event.stopPropagation()}><label className="pm-tickbox"><input type="checkbox" aria-label={`Pick ${showName(row.name)}`} checked={has(row.id)} onChange={() => toggle(row)} /></label></td> : null}
                    <td><button type="button" className="pm-namecell" onClick={(event) => { event.stopPropagation(); open(row.id); }}><PlaceIcon name={iconFor("place_type", row.place_type)} colour={typeTint(row.place_type)} /><span className="pm-itemtext"><strong>{showName(row.name)}</strong><small>{row.type_label || row.place_type}</small></span></button></td>
                    <td>{areaLine(row)}</td><td><StatusChip status={row.status} unchecked={row.pin_unchecked} hidden={row.hidden} /></td>
                    <td><div className="pm-chipset">{issueChips(row).map((chip) => <span key={chip} className={`pm-chip pm-chip-wrap${chip === "No phone" ? "" : " pm-chip-fix"}`}>{chip}</span>)}</div></td>
                    <td data-col="Facilities">{row.facility_count ?? 0}</td><td className="pm-nowrap">{formatUpdated(row.updated_at)}</td><td><ChevronRight size={18} className="pm-chev" aria-hidden="true" /></td>
                  </tr>))}</tbody>
              </table>
            )}
            <div className="pm-pager pm-pagerwide">
              <span className="pm-quiet">{(page - 1) * 50 + 1}–{Math.min(total, page * 50)} of {total.toLocaleString("en-US")}</span>
              {pages > 1 ? <div className="pm-pagebtns"><button type="button" className="pm-iconbtn" aria-label="Previous page" disabled={page <= 1} onClick={() => go({ p: String(page - 1) })}><ChevronLeft size={20} /></button>
                {Array.from({ length: pages }, (_, index) => index + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1).map((n) => <button key={n} type="button" className="pm-iconbtn pm-pageno" aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined} onClick={() => go({ p: String(n) })}>{n}</button>)}
                <button type="button" className="pm-iconbtn" aria-label="Next page" disabled={page >= pages} onClick={() => go({ p: String(page + 1) })}><ChevronRight size={20} /></button></div> : null}
            </div>
          </section>
        )}

      {canWrite && phone && !picking ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={() => add()}><Plus size={20} aria-hidden="true" />Add a place</button></div> : null}
      {canWrite && picking && (picked.length || phone) ? (
        <div className="pm-pickbar" role="group" aria-label="Change picked places">
          {phone ? null : <span className="pm-picked"><b>{picked.length}</b>{picked.length === 1 ? "place picked" : "places picked"}</span>}
          {BULKS.filter(([key]) => (phone ? ["set_brand", "pin_confirmed", "verify"].includes(key) : key === "set_brand" || key === "pin_confirmed" || key === "verify")).map(([key, label, short, Icon]) => <button key={key} type="button" className="pm-barbtn" disabled={!picked.length} onClick={() => setBulk(key)}><Icon size={18} aria-hidden="true" />{phone ? short : label}</button>)}
          <div className="pm-add">
            <button type="button" className="pm-barbtn" aria-expanded={menu === "bulk"} disabled={!picked.length} onClick={() => setMenu(menu === "bulk" ? null : "bulk")}><Ellipsis size={18} aria-hidden="true" />More</button>
            {menu === "bulk" ? <><div className="pm-scrim" onClick={() => setMenu(null)} /><div className="pm-menu pm-menu-up">{BULKS.slice(3).filter(([key]) => key !== "duplicate_of" || picked.length > 1).map(([key, label, , Icon]) => <button key={key} type="button" onClick={() => { setMenu(null); setBulk(key); }}><Icon size={20} aria-hidden="true" />{label}</button>)}</div></> : null}
          </div>
          {phone ? null : <button type="button" className="pm-iconbtn" aria-label="Clear picked" onClick={stopPicking}><X size={20} /></button>}
        </div>
      ) : null}
      {list.data && list.isError ? <div className="pm-float" role="status"><span>{navigator.onLine ? "Couldn't refresh" : "Offline"}</span><button type="button" className="pm-btn" onClick={() => void list.refetch()}>Retry</button></div>
        : said}

      {panel === "filters" ? <FiltersPanel desk={desk} taxonomy={taxonomy} filters={listFilters} onClose={() => setPanel(null)} onApply={(next) => { setPanel(null); go(next); }} /> : null}
      {panel === "search" ? <SearchPlaces desk={desk} start={filters.q} onClose={() => setPanel(null)} onOpen={(id) => { setPanel(null); open(id); }} onShowAll={(q) => { setPanel(null); setTyped(q); go({ q }); }} /> : null}
      {panel === "import" ? <ImportPlaces desk={desk} onClose={() => setPanel(null)} onSaved={refresh} onShow={() => { setPanel(null); setTyped(""); go({ ...EMPTY, view: "visit" }, true); }} /> : null}
      {bulk ? <ChangeMany desk={desk} taxonomy={taxonomy} action={bulk} picked={picked} onClose={() => setBulk(null)} onPartly={refresh} onDone={(text) => { setBulk(null); stopPicking(); changed(text); }} /> : null}
      {forms}
    </div>
  );
}

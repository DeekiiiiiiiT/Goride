import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, LocateFixed, MapPin, Search, X } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { WORK_ICON, iconFor } from "../look/placeIcons";
import { Face } from "./LinkParts";
import { PinMap } from "./PinMap";
import type { Desk } from "./PinPicker";
import { usePhone, type AddStart } from "./PlaceForms";
import { loadLeads, setLead, type Lead } from "./registerApi";
import { distanceLabel, metresApart, showName } from "./registerFormat";

type Here = { lat: number; lng: number };
const whereAmI = () => new Promise<Here>((done, no) => {
  if (!navigator.geolocation) { no(new Error("off")); return; }
  navigator.geolocation.getCurrentPosition((at) => done({ lat: Number(at.coords.latitude.toFixed(7)), lng: Number(at.coords.longitude.toFixed(7)) }), no, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
});

/** Places from an outside list that nobody has seen yet. "I'm here" opens the Add form at the phone's own spot, so the pin is ours. */
export function ToVisit({ desk, taxonomy, canWrite, onBack, onAdd }: { desk: Desk; taxonomy: Taxonomy | null; canWrite: boolean; onBack: () => void; onAdd: (start: AddStart) => void }) {
  const phone = usePhone();
  const cache = useQueryClient();
  const [view, setView] = useState<"list" | "map">("list");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [me, setMe] = useState<Here | null>(null);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [gone, setGone] = useState<Lead | null>(null);
  useEffect(() => { const wait = window.setTimeout(() => { setQ(typed.trim()); setPage(1); }, 300); return () => window.clearTimeout(wait); }, [typed]);
  useEffect(() => { if (!gone) return; const wait = window.setTimeout(() => setGone(null), 8000); return () => window.clearTimeout(wait); }, [gone]);
  const list = useQuery({ queryKey: ["places-register", "leads", q, page], networkMode: "always", placeholderData: keepPreviousData, queryFn: () => loadLeads(desk.apiBase, desk.getToken, { q, page: String(page) }) });
  const rows = useMemo(() => {
    const all = list.data?.rows || [];
    const far = (row: Lead) => (me && row.lat != null && row.lng != null ? metresApart(me, { lat: row.lat, lng: row.lng }) : Infinity);
    return me ? [...all].sort((a, b) => far(a) - far(b)) : all;
  }, [list.data, me]);
  const pinned = rows.filter((row) => row.lat != null && row.lng != null);
  const refresh = () => cache.invalidateQueries({ queryKey: ["places-register", "leads"] });
  const nameOf = (row: Lead) => showName(row.name || row.brand?.name || taxonomy?.placeTypes.find((kind) => kind.slug === row.place_type)?.label || "Place");

  async function near() {
    setBusy("near");
    setError("");
    try { setMe(await whereAmI()); } catch { setError("Location is off. Turn it on for this site."); }
    setBusy("");
  }
  async function here(row: Lead) {
    setBusy(row.id);
    setError("");
    let at: Here | null = null;
    try { at = await whereAmI(); } catch { /* the map opens by the list's own spot, and they place the pin */ }
    setBusy("");
    onAdd({ type: row.place_type, brandId: row.brand?.id || "", at, near: row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : undefined, lead: row.id });
  }
  async function notHere(row: Lead) {
    setBusy(row.id);
    setError("");
    try { await setLead(desk.apiBase, desk.getToken, row.id, "not_here"); setGone(row); setOpen(""); await refresh(); } catch (err) { setError((err as Error).message); }
    setBusy("");
  }
  async function undo(row: Lead) {
    setGone(null);
    try { await setLead(desk.apiBase, desk.getToken, row.id, "to_visit"); await refresh(); } catch (err) { setError((err as Error).message); }
  }

  const card = (row: Lead) => (
    <li key={row.id} className="pm-panel pm-lead" data-on={open === row.id || undefined}>
      <button type="button" className="pm-row" onClick={() => setOpen(open === row.id ? "" : row.id)} aria-pressed={open === row.id}><Face type={row.place_type} logo={row.brand?.logo_url} /><span className="pm-itemtext"><strong>{nameOf(row)}</strong><small className="pm-quiet">{row.address || row.source?.name || "No address"}</small></span>
        {me && row.lat != null && row.lng != null ? <span className="pm-count">{distanceLabel(metresApart(me, { lat: row.lat, lng: row.lng }))}</span> : null}</button>
      {canWrite ? <div className="pm-leadbtns"><button type="button" className="pm-btn" disabled={Boolean(busy)} onClick={() => void notHere(row)}>Not here</button><button type="button" className="pm-btn pm-btn-main" disabled={Boolean(busy)} onClick={() => void here(row)}><MapPin size={18} aria-hidden="true" />{busy === row.id ? "Finding you…" : "I'm here"}</button></div> : null}
    </li>
  );
  const chosen = rows.find((row) => row.id === open);
  const map = pinned.length ? <PinMap height={phone ? 420 : 560} link={false} pins={pinned.map((row) => ({ lat: row.lat!, lng: row.lng!, icon: iconFor("place_type", row.place_type), main: row.id === open }))} onTap={(index) => setOpen(pinned[index].id)} /> : <div className="pm-panel pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>No pins on this list</h3></div>;
  return (
    <div className="pm pm-visit">
      <button type="button" className="pm-btn pm-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />Places</button>
      <header className="pm-head"><div className="pm-titlerow"><h1>To visit</h1>{list.data ? <span className="pm-chip">{list.data.total.toLocaleString("en-US")}</span> : null}</div>
        <div className="pm-headside"><button type="button" className="pm-btn" disabled={busy === "near"} aria-pressed={Boolean(me)} onClick={() => void near()}><LocateFixed size={18} aria-hidden="true" />{busy === "near" ? "Finding you…" : "Near me"}</button></div></header>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search to visit" placeholder="Name or address" value={typed} onChange={(event) => setTyped(event.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {phone && rows.length ? <div className="pm-chipset" role="group" aria-label="Show as">{(["list", "map"] as const).map((key) => <button key={key} type="button" className="pm-pickchip" aria-pressed={view === key} onClick={() => setView(key)}>{key === "list" ? "List" : "Map"}</button>)}</div> : null}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      {list.isLoading ? <div role="status" aria-label="Loading" className="pm-rowskels">{[1, 2, 3, 4].map((n) => <div key={n} className="pm-skel" />)}</div>
        : !list.data ? <section className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" /><h2>Couldn't load this list</h2><button type="button" className="pm-btn pm-btn-main" disabled={list.isFetching} onClick={() => void list.refetch()}>Try again</button></section>
        : !rows.length ? <section className="pm-panel pm-empty"><PlaceIcon name={q ? WORK_ICON.noMatch : WORK_ICON.allDone} colour={q ? undefined : "#d5e8d4"} size="hero" /><h2>{q ? "Nothing by that name" : "Nothing to visit"}</h2>{q ? <button type="button" className="pm-btn" onClick={() => setTyped("")}>Clear search</button> : null}</section>
        : phone ? (view === "map" ? <>{map}{chosen ? <ul className="pm-placecards">{card(chosen)}</ul> : null}</> : <ul className="pm-placecards">{rows.map(card)}</ul>)
        : <div className="pm-visitcols"><ul className="pm-placecards">{(chosen ? [chosen, ...rows.filter((row) => row !== chosen)] : rows).map(card)}</ul><div className="pm-visitmap">{map}</div></div>}
      {(list.data?.pages || 1) > 1 ? <div className="pm-pager"><span className="pm-quiet">Page {page} of {list.data!.pages}</span><div className="pm-pagebtns"><button type="button" className="pm-iconbtn" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={20} /></button><button type="button" className="pm-iconbtn" aria-label="Next page" disabled={page >= list.data!.pages} onClick={() => setPage(page + 1)}><ChevronRight size={20} /></button></div></div> : null}
      {gone ? <div className="pm-float pm-float-ok" role="status"><span>{nameOf(gone)}: not here</span><button type="button" className="pm-btn" onClick={() => void undo(gone)}>Undo</button></div> : null}
    </div>
  );
}

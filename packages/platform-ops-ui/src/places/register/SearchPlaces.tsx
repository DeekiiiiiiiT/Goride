import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Clock, Search, X } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import type { Desk } from "./PinPicker";
import { StatusChip } from "./placeParts";
import { loadRegister } from "./registerApi";
import { areaLine, showName } from "./registerFormat";

const KEY = "dominion_places_searches";
const recent = (): string[] => { try { const saved = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(saved) ? saved.filter((item) => typeof item === "string").slice(0, 5) : []; } catch { return []; } };
const remember = (text: string) => { try { localStorage.setItem(KEY, JSON.stringify([text, ...recent().filter((item) => item !== text)].slice(0, 5))); } catch { /* private window */ } };

export function SearchPlaces({ desk, start, onClose, onOpen, onShowAll }: { desk: Desk; start: string; onClose: () => void; onOpen: (id: string) => void; onShowAll: (text: string) => void }) {
  const [typed, setTyped] = useState(start);
  const [text, setText] = useState(start);
  const [before] = useState(recent);
  useEffect(() => { const wait = window.setTimeout(() => setText(typed.trim()), 300); return () => window.clearTimeout(wait); }, [typed]);
  const found = useQuery({ queryKey: ["places-register", "find", text], enabled: text.length > 1, queryFn: () => loadRegister(desk.apiBase, desk.getToken, { q: text }) });
  const rows = text.length > 1 ? found.data?.rows || [] : [];
  return (
    <Popup title="Search places" full onClose={onClose} footer={rows.length > 1 ? <button type="button" className="pm-btn pm-btn-main" onClick={() => { remember(text); onShowAll(text); }}>Show all {found.data?.total}</button> : undefined}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search places" placeholder="Name, brand, address or phone" value={typed} onChange={(event) => setTyped(event.target.value)} />
        {typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {text.length > 1 ? (
        found.isError ? <p className="pm-error" role="alert">Couldn't search. Try again.</p>
          : found.isLoading ? <div className="pm-skel" role="status" aria-label="Searching" style={{ height: 160 }} />
          : rows.length ? <ul className="pm-placecards">{rows.slice(0, 20).map((row) => <li key={row.id}><button type="button" className="pm-panel pm-placecard" onClick={() => { remember(text); onOpen(row.id); }}><PlaceIcon name={iconFor("place_type", row.place_type)} colour={typeTint(row.place_type)} /><span className="pm-itemtext"><strong>{showName(row.name)}</strong><small>{areaLine(row)}</small></span><StatusChip status={row.status} /><ChevronRight size={18} className="pm-chev" aria-hidden="true" /></button></li>)}</ul>
          : <div className="pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h3>No places match</h3></div>
      ) : before.length ? <><p className="pm-kicker">Recent</p><div className="pm-pickrows">{before.map((item) => <button key={item} type="button" className="pm-row" onClick={() => setTyped(item)}><Clock size={20} aria-hidden="true" /><span className="pm-name">{item}</span></button>)}</div></> : null}
    </Popup>
  );
}

import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, MapPin, Search, X } from "lucide-react";
import { exactSpot, findPlaces, SHORTEST, type Spotted } from "./placeSearch";
import { inBox, outsideLine, pinPlaced, type CountryBox } from "./registerFormat";

type At = { lat: number; lng: number };

/** Type a place, choose it from the list, and the map goes there. What was typed stays, so the other ones it found are a tap away. */
export function PlaceFinder({ country, near, hand = 0, other, onPick }: {
  country: CountryBox; /** Nearer places come first. */ near: At | null; /** Goes up when the pin is placed by hand: a search still looking then leaves it alone. */ hand?: number; /** One last try when nothing has that name: an address. */ other?: (typed: string) => Promise<At>; onPick: (at: At, name: string) => void;
}) {
  const [typed, setTyped] = useState(""), [list, setList] = useState<{ q: string; rows: Spotted[] } | null>(null), [open, setOpen] = useState(false), [on, setOn] = useState(-1), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const id = useId(), q = typed.trim(), turn = useRef(0), box = useRef<HTMLDivElement>(null);
  const where = useRef({ country, near }); where.current = { country, near };
  const rows = list && list.q === q ? list.rows : [], shown = open && rows.length > 0;
  useEffect(() => { setBusy(false); return () => { turn.current++; }; }, [hand]);

  // Looks while they type, once they pause.
  useEffect(() => {
    if (q.length < SHORTEST || /^[-\d.,\s]+$/.test(q)) return;
    const stop = new AbortController();
    const wait = window.setTimeout(() => {
      findPlaces(q, where.current.country, where.current.near, stop.signal).then((found) => { if (!stop.signal.aborted) { setList({ q, rows: found }); setOn(-1); } }).catch(() => { /* Find says what is wrong */ });
    }, 350);
    return () => { stop.abort(); window.clearTimeout(wait); };
  }, [q]);

  const take = (at: At, name: string) => {
    if (!inBox(country, at) && !pinPlaced(at.lat, at.lng)) { setError(`That place is o${outsideLine().slice(1)}`); return; }
    setOpen(false); setOn(-1); setError(""); onPick({ lat: at.lat, lng: at.lng }, name);
  };
  const find = async () => {
    if (!q || busy) return;
    if (shown && on >= 0) return take(rows[on], rows[on].name);
    const mine = ++turn.current;
    setBusy(true); setError("");
    try {
      const { country: land, near: by } = where.current;
      const exact = await exactSpot(q, land, by || { lat: ((land.min_lat ?? 0) + (land.max_lat ?? 0)) / 2, lng: ((land.min_lng ?? 0) + (land.max_lng ?? 0)) / 2 });
      if (mine !== turn.current) return;
      if (exact) return take(exact, q);
      let found: Spotted[] = [], down = false;
      try { found = await findPlaces(q, land, by); } catch (err) { if (!other) throw err; down = true; }
      if (mine !== turn.current) return;
      if (found.length === 1) return take(found[0], found[0].name);
      if (found.length) { setList({ q, rows: found }); setOpen(true); setOn(-1); return; }
      const last = other ? await other(q).catch(() => null) : null;
      if (mine !== turn.current) return;
      if (last) take(last, q); else setError(down ? "Search isn't working right now. Tap the map instead" : `Couldn't find “${q}”. Tap the map instead`);
    } catch {
      if (mine === turn.current) setError(navigator.onLine ? "Search isn't working right now. Tap the map instead" : "No signal to search. Tap the map instead");
    } finally { if (mine === turn.current) setBusy(false); }
  };
  const type = (next: string) => { turn.current++; setBusy(false); setTyped(next); setOpen(true); setOn(-1); setError(""); };

  return (
    <div className="pm-finder" ref={box} onBlur={(e) => { if (!box.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <div className="pm-findrow">
        <div className="pm-search">
          <Search size={18} aria-hidden="true" />
          <input role="combobox" aria-label="Search a place" aria-expanded={shown} aria-controls={`${id}list`} aria-autocomplete="list" aria-activedescendant={shown && on >= 0 ? `${id}${on}` : undefined} autoComplete="off" enterKeyHint="search" maxLength={120} placeholder="Search a place" value={typed}
            onChange={(e) => type(e.target.value)} onClick={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); void find(); }
              else if (e.key === "Escape" && shown) { e.stopPropagation(); setOpen(false); }
              else if (rows.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setOpen(true); setOn((n) => (e.key === "ArrowDown" ? (n + 1) % rows.length : n <= 0 ? rows.length - 1 : n - 1)); }
            }} />
          {typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => { type(""); box.current?.querySelector("input")?.focus(); }}><X size={18} /></button> : null}
        </div>
        <button type="button" className="pm-btn" disabled={!q || busy} onClick={() => void find()}>{busy ? <LoaderCircle size={18} className="pm-turn" aria-label="Finding" /> : "Find"}</button>
      </div>
      <ul id={`${id}list`} role="listbox" aria-label="Places found" className="pm-found" hidden={!shown}>
        {shown ? rows.map((r, i) => (
          <li key={r.key} id={`${id}${i}`} role="option" aria-selected={i === on} className="pm-row" onMouseDown={(e) => e.preventDefault()} onClick={() => take(r, r.name)}>
            <MapPin size={18} aria-hidden="true" /><span className="pm-itemtext"><strong>{r.name}</strong>{r.sub ? <small>{r.sub}</small> : null}</span>
          </li>)) : null}
      </ul>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </div>
  );
}

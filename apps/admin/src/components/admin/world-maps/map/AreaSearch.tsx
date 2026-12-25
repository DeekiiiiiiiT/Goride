import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LoaderCircle, Search, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { fetchSearch } from "../jamaica-map/jamaicaMapApi";
import { kindName } from "./mapFormat";

/** Find a parish, town, community or area code. Enter opens the first match. */
export function AreaSearch({ token, focus, onPick }: { token: string; focus?: boolean; onPick: (pcode: string) => void }) {
  const [typed, setTyped] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => { const wait = window.setTimeout(() => setAsked(typed.trim()), 250); return () => window.clearTimeout(wait); }, [typed]);
  const on = asked.length > 1 && typed.trim().length > 1;
  const found = useQuery({ queryKey: ["map-search", asked], queryFn: () => fetchSearch(token, asked), enabled: on, staleTime: 60_000, retry: 1 });
  const pick = (pcode: string) => { setTyped(""); setAsked(""); onPick(pcode); };
  const hits = found.data || [];
  return (
    <div className="pm-areasearch">
      <div className="pm-search">
        <Search size={18} aria-hidden="true" />
        <input autoFocus={focus} aria-label="Search the map" placeholder="Parish, town, community or code" value={typed} onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && asked === typed.trim() && hits[0]) pick(hits[0].pcode); if (event.key === "Escape" && typed) { event.stopPropagation(); setTyped(""); } }} />
        {found.isFetching ? <LoaderCircle size={18} className="pm-turn" aria-label="Searching" /> : null}
        {typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}
      </div>
      {on && !found.isFetching ? (
        <div className="pm-hits" role="region" aria-label="Search results">
          {found.isError ? <p className="pm-quiet" role="alert">Couldn't search. Try again.</p> : !hits.length ? <p className="pm-quiet" role="status">Nothing called “{asked}”</p> : (
            <ul>{hits.map((hit) => (
              <li key={hit.pcode}><button type="button" className="pm-row" onClick={() => pick(hit.pcode)}>
                <PlaceIcon name={AREA_ICON[hit.admin_level]} size="small" />
                <span className="pm-itemtext"><strong>{hit.name}</strong><small>{kindName(hit.admin_level)}{hit.parent_name ? ` in ${hit.parent_name}` : ""}</small></span>
              </button></li>
            ))}</ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

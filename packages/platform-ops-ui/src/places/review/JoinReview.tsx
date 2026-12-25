import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { iconFor, typeTint } from "../look/placeIcons";
import { PinMap } from "../register/PinMap";
import type { Desk } from "../register/PinPicker";
import { usePhone } from "../register/PlaceForms";
import { loadRegister, loadSpot } from "../register/registerApi";
import { distanceLabel, metresApart, showName, statusLabel } from "../register/registerFormat";
import { nameOf, peopleLabel, type ReviewItem } from "./reviewFormat";

/** "Which place is it?": the places close by, nearest first, or any other by name. */
export function JoinReview({ desk, item, busy, error, onClose, onJoin, onDifferent }: { desk: Desk; item: ReviewItem; busy: boolean; error: string; onClose: () => void; onJoin: (id: string, name: string) => void; onDifferent: (id: string) => void }) {
  const phone = usePhone();
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => { const wait = window.setTimeout(() => setSearch(typed.trim()), 300); return () => window.clearTimeout(wait); }, [typed]);
  const lat = item.place?.lat ?? item.payload.lat, lng = item.place?.lng ?? item.payload.lng;
  const type = item.place?.place_type || "";
  const near = useQuery({ queryKey: ["places-register", "near", item.place_id], enabled: lat != null && lng != null, queryFn: () => loadSpot(desk.apiBase, desk.getToken, lat!, lng!, type, item.place_id) });
  const found = useQuery({ queryKey: ["places-register", "find", search], enabled: search.length > 1, queryFn: () => loadRegister(desk.apiBase, desk.getToken, { q: search }) });
  const looking = search.length > 1;
  const rows = looking
    ? (found.data?.rows || []).filter((row) => row.id !== item.place_id && row.status !== "duplicate").slice(0, 9).map((row) => ({ id: row.id, name: row.name, type: row.place_type, status: row.status, lat: row.lat, lng: row.lng, metres: lat != null && lng != null && row.lat != null && row.lng != null ? metresApart({ lat, lng }, { lat: row.lat, lng: row.lng }) : null }))
    : (near.data?.nearby || []).slice(0, 9).map((row) => ({ id: row.id, name: row.name, type: row.place_type, status: row.status, lat: row.lat, lng: row.lng, metres: row.distance_m as number | null }));
  const ask = looking ? found : near;
  const pins = rows.flatMap((row, index) => (row.lat != null && row.lng != null ? [{ lat: row.lat, lng: row.lng, icon: null, text: String(index + 1), main: picked?.id === row.id }] : []));
  return (
    <Popup title="Which place is it?" width={860} full busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn" disabled={busy || !picked} onClick={() => picked && onDifferent(picked.id)}>Not the same place</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || !picked} onClick={() => picked && onJoin(picked.id, picked.name)}>{busy ? "Saving…" : phone || !picked ? "Join to this place" : `Join to ${showName(picked.name)}`}</button>
    </>}>
      <div className="pm-thing"><PlaceIcon name={iconFor("place_type", type)} colour={typeTint(type)} /><span>{showName(nameOf(item))}<small className="pm-quiet pm-block-line">{[item.place?.town_name || item.place?.parish_name, peopleLabel(item.distinct_users)].filter(Boolean).join(" · ")}</small></span></div>
      <div className="pm-joinreview">
        {lat != null && lng != null ? <PinMap height={phone ? 200 : 340} link={false} pins={[{ lat, lng, icon: iconFor("place_type", type) }, ...pins]} /> : null}
        <div className="pm-joinlist">
          <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search places" placeholder="Search places" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
          <p className="pm-kicker">{looking ? "Results" : "Nearby"}</p>
          <div role="radiogroup" aria-label="Places" className="pm-pickrows">
            {rows.map((row, index) => (
              <button key={row.id} type="button" role="radio" aria-checked={picked?.id === row.id} className="pm-row pm-choice" onClick={() => setPicked({ id: row.id, name: row.name })}>
                <PlaceIcon name={iconFor("place_type", row.type)} colour={typeTint(row.type)} /><span className="pm-itemtext"><strong>{index + 1}. {showName(row.name)}</strong><small>{[row.metres == null ? "" : `${distanceLabel(row.metres)} away`, statusLabel(row.status)].filter(Boolean).join(" · ")}</small></span><span className="pm-radio" aria-hidden="true" />
              </button>
            ))}
            {rows.length ? null : <p className="pm-quiet">{ask.isError ? "Couldn't look. Try again." : ask.isLoading ? "Looking…" : looking ? "No places match" : "Nothing within 1 km. Search by name."}</p>}
          </div>
        </div>
      </div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { PinPicker, PlaceIcon, Popup, savePlace, type At } from "@roam/platform-ops-ui";
import { desk, useRoadQuery, words, type Country, type Stand, type Town } from "./roadApi";
import { Btn, Loading, STAND } from "./roadParts";

const far = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m away` : `${(m / 1000).toFixed(1)} km away`);

/** The stands near a town, nearest first, or a new one. */
export function StandPicker({ country, town, have, onPick, onClose }: { country: Country; town: Town; have: string[]; onPick: (stand: Stand) => void; onClose: () => void }) {
  const near = useRoadQuery<{ stands: Stand[] }>(`/stands?country=${country.code}&town=${encodeURIComponent(town.id)}`), [adding, setAdding] = useState(false);
  const stands = near.data?.stands.filter((s) => !have.includes(s.id));
  if (adding) return <NewStand country={country} town={town} onClose={() => setAdding(false)} onSaved={onPick} />;
  return (
    <Popup title={`Stands in ${town.name}`} full onClose={onClose} footer={<Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>New stand</Btn>}>
      {near.isError ? <p className="pm-error" role="alert">{words(near.error)}</p> : !stands ? <Loading rows={3} /> : stands.length ? <ul className="pm-pickrows" aria-label="Stands">{stands.map((s) => (
        <li key={s.id}><button type="button" className="pm-row" onClick={() => onPick(s)}><PlaceIcon name={STAND.icon} colour={STAND.colour} /><span className="pm-itemtext"><strong>{s.name}</strong><small>{[s.address, s.metres != null ? far(s.metres) : null].filter(Boolean).join(" · ")}</small></span>{s.on_map ? null : <span className="pm-chip pm-chip-wait">Not on the map</span>}<ChevronRight size={18} aria-hidden="true" /></button></li>))}</ul>
        : <div className="pm-empty"><PlaceIcon name={STAND.icon} colour={STAND.colour} size="hero" /><h3>No stands here yet</h3></div>}
    </Popup>
  );
}

function NewStand({ country, town, onSaved, onClose }: { country: Country; town: Town; onSaved: (stand: Stand) => void; onClose: () => void }) {
  const [name, setName] = useState(""), [how, setHow] = useState(""), [at, setAt] = useState<At>({ lat: town.lat, lng: town.lng }), [moved, setMoved] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try {
      const got = await savePlace(desk.apiBase, desk.getToken, null, { placeType: "taxi_stand", name: name.trim(), address: how.trim() || null, lat: at.lat, lng: at.lng, pinState: "confirmed", verify: true });
      onSaved({ id: got.id, name: name.trim(), type: "taxi_stand", lat: at.lat, lng: at.lng, on_map: got.ok !== false });
    } catch (err) { setError(words(err)); setBusy(false); }
  };
  return (
    <Popup title="New stand" full width={620} busy={busy} onClose={onClose} footer={<><Btn disabled={busy} onClick={onClose}>Back</Btn><Btn kind="main" busy={busy} disabled={name.trim().length < 3 || !moved} onClick={() => void save()}>Save stand</Btn></>}>
      <label className="pm-field"><span>Name</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <label className="pm-field"><span>How to find it</span><input value={how} maxLength={160} onChange={(e) => setHow(e.target.value)} /></label>
      {moved ? null : <p className="pm-quiet">Tap the map where the taxis wait</p>}
      <PinPicker desk={desk} at={at} type="taxi_stand" icon={STAND.icon} radius={40} street country={country.code} onMove={(next) => { setAt(next); setMoved(true); }} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

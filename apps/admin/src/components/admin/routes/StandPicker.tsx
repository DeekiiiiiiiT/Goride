import { useEffect, useRef, useState } from "react";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import { PinPicker, PlaceIcon, Popup, savePlace, type At } from "@roam/platform-ops-ui";
import { desk, road, useRoadQuery, words, type Country, type Stand, type Town } from "./roadApi";
import { Btn, Loading, STAND } from "./roadParts";
import { CentreForm } from "./CentreForm";
import { CentrePicker, taxisTo, useKit } from "./standParts";
import type { Page } from "./RoutesSection";

const far = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m away` : `${(m / 1000).toFixed(1)} km away`);

/** The stands near a town, nearest first, or a new one. */
export function StandPicker({ country, town, to, have, fresh, say, onPick, onClose }: { country: Country; town: Town; /** Where the route goes. */ to: Town; have: string[]; onPick: (stand: Stand) => void; onClose: () => void } & Pick<Page, "fresh" | "say">) {
  const near = useRoadQuery<{ stands: Stand[] }>(`/stands?country=${country.code}&town=${encodeURIComponent(town.id)}`), [adding, setAdding] = useState(false);
  const stands = near.data?.stands.filter((s) => !have.includes(s.id));
  if (adding) return <NewStand country={country} town={town} to={to} fresh={fresh} say={say} onClose={() => setAdding(false)} onSaved={onPick} />;
  return (
    <Popup title={`Stands in ${town.name}`} full onClose={onClose} footer={<Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>New stand</Btn>}>
      {near.isError ? <p className="pm-error" role="alert">{words(near.error)}</p> : !stands ? <Loading rows={3} /> : stands.length ? <ul className="pm-pickrows" aria-label="Stands">{stands.map((s) => (
        <li key={s.id}><button type="button" className="pm-row" onClick={() => onPick(s)}><PlaceIcon name={STAND.icon} colour={STAND.colour} /><span className="pm-itemtext"><strong>{s.name}</strong><small>{[s.address, s.metres != null ? far(s.metres) : null].filter(Boolean).join(" · ")}</small></span>{s.on_map ? null : <span className="pm-chip pm-chip-wait">Not on the map</span>}<ChevronRight size={18} aria-hidden="true" /></button></li>))}</ul>
        : <div className="pm-empty"><PlaceIcon name={STAND.icon} colour={STAND.colour} size="hero" /><h3>No stands here yet</h3></div>}
    </Popup>
  );
}

/** A stand for this route: which transport centre, the exact spot, and a name that is already there. */
function NewStand({ country, town, to, fresh, say, onSaved, onClose }: { country: Country; town: Town; to: Town; onSaved: (stand: Stand) => void; onClose: () => void } & Pick<Page, "fresh" | "say">) {
  const kit = useKit(country.code), centres = kit.data?.centres?.filter((c) => c.town.id === town.id);
  const [chosen, setChosen] = useState<string | null>(null), [name, setName] = useState(taxisTo(to.name)), [how, setHow] = useState(""), [at, setAt] = useState<At>({ lat: town.lat, lng: town.lng }), [moved, setMoved] = useState(false), [open, setOpen] = useState<"" | "centre" | "new" | "same">(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  /** Saved, but not in its centre yet: trying again doesn't make a second one. */
  const made = useRef<Stand | null>(null);
  const centre = centres?.find((c) => c.key === chosen), same = centre?.stands || [];
  const choose = (key: string) => { setError(""); setOpen(""); setChosen(key); };
  // The map goes to the centre, unless the spot is already picked.
  useEffect(() => { if (centre && !moved) setAt({ lat: centre.lat, lng: centre.lng }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [centre?.key]);
  const save = async () => {
    const wrong = chosen === null || (chosen && !centre) ? "Choose the transport centre" : !moved ? "Tap the map where the taxis wait" : name.trim().length < 3 ? "Give the stand a name" : "";
    if (wrong) return setError(wrong);
    setBusy(true); setError("");
    try {
      const facts = { name: name.trim(), address: how.trim() || null, lat: at.lat, lng: at.lng, pinState: "confirmed" as const, verify: true }, got = await savePlace(desk.apiBase, desk.getToken, made.current?.id ?? null, made.current ? facts : { placeType: "taxi_stand", ...facts });
      made.current = { id: got.id ?? made.current!.id, name: name.trim(), type: "taxi_stand", lat: at.lat, lng: at.lng, on_map: got.ok !== false };
      if (chosen) await road(`/stands/${encodeURIComponent(made.current.id)}/centre`, "POST", { country: country.code, centre: chosen });
      onSaved(made.current);
      void fresh();
    } catch (err) { setError(words(err)); setBusy(false); }
  };
  return (
    <>
      <Popup title="New stand" full width={620} busy={busy} onClose={onClose} footer={<><Btn disabled={busy} onClick={onClose}>Back</Btn><Btn kind="main" busy={busy} onClick={() => void save()}>Save stand</Btn></>}>
        <button type="button" className="pr-town pr-open1" disabled={!centres && !kit.isError} onClick={() => setOpen("centre")}><small>Transport centre</small><strong data-none={chosen === null || undefined}>{centre?.name ?? (chosen === "" ? "None. On the roadside" : "Choose")}</strong><ChevronRight size={20} aria-hidden="true" /></button>
        {moved ? null : <p className="pm-quiet">Tap the map where the taxis wait</p>}
        {same.length ? <Btn icon={<MapPin size={18} aria-hidden="true" />} onClick={() => setOpen("same")}>Same spot as another stand</Btn> : null}
        <PinPicker desk={desk} at={at} type="taxi_stand" icon={STAND.icon} radius={40} google country={country.code} onMove={(next) => { setError(""); setAt(next); setMoved(true); }} />
        <label className="pm-field"><span>Name</span><input value={name} maxLength={80} onChange={(e) => { setError(""); setName(e.target.value); }} /></label>
        <label className="pm-field"><span>How to find it</span><input value={how} maxLength={160} placeholder="In front of the pharmacy" onChange={(e) => setHow(e.target.value)} /></label>
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
      </Popup>
      {open === "centre" ? <CentrePicker centres={centres || []} value={chosen ?? undefined} onPick={choose} onNew={() => setOpen("new")} onClose={() => setOpen("")} /> : null}
      {open === "new" ? <CentreForm country={country} kit={kit.data} near={town} fresh={fresh} say={say} onSaved={choose} onClose={() => setOpen("")} /> : null}
      {open === "same" ? <Popup title="Same spot as" full onClose={() => setOpen("")}><ul className="pm-pickrows" aria-label="Stands here">{same.map((s) => <li key={s.id}><button type="button" className="pm-row" onClick={() => { setAt({ lat: s.lat, lng: s.lng }); setMoved(true); setError(""); setOpen(""); }}><PlaceIcon name={STAND.icon} colour={STAND.colour} /><span className="pm-itemtext"><strong>{s.name}</strong></span></button></li>)}</ul></Popup> : null}
    </>
  );
}

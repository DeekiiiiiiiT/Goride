import { useState } from "react";
import { Camera, ChevronRight, MapPin } from "lucide-react";
import { loadPlace, PinMap, PinPicker, PlaceIcon, Popup, savePlace, type At } from "@roam/platform-ops-ui";
import { useQuery } from "@tanstack/react-query";
import { desk, road, useRoadQuery, words, type State, type Way } from "./roadApi";
import { Btn, Foot, Head, Line, Shown, STAND, StateChip } from "./roadParts";
import { isBus, money, readHours, writeHours } from "./roadFormat";
import { HoursField } from "./HoursField";
import { useUnsaved } from "./leave";
import { smallPhoto, standPhotoUrl } from "./standPhoto";
import type { Page } from "./RoutesSection";

type Leaves = { route: string; way: Way; type: string; to: string; via: string | null; fare: number | null; state: State; waiting: boolean };
type Detail = Awaited<ReturnType<typeof loadPlace>>;

export function StandPage(page: Page) {
  const { f, back } = page, query = useQuery({ queryKey: ["road", "stand", f.stand], queryFn: () => loadPlace(desk.apiBase, desk.getToken, f.stand), networkMode: "always", retry: 1 });
  if (!query.data) return <><Head title="Stand" back={back} /><Shown query={query}>{null}</Shown></>;
  return <Body key={query.data.place.updated_at || ""} {...page} detail={query.data} />;
}

function Body({ country, open, back, say, fresh, canEdit, detail }: Page & { detail: Detail }) {
  const p = detail.place, attributes = (p.attributes || {}) as { opening?: unknown; photo_key?: string }, ways = useRoadQuery<{ ways: Leaves[] }>(`/stands/${encodeURIComponent(p.id)}/ways`);
  const [first] = useState(() => ({ name: p.name, how: p.address || "", at: p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } as At : null, hours: readHours(attributes.opening) }));
  const [v, setV] = useState(first), [moving, setMoving] = useState(false), [busy, setBusy] = useState(false), [photoBusy, setPhotoBusy] = useState(false), [photo, setPhoto] = useState(attributes.photo_key || ""), [error, setError] = useState("");
  const set = (next: Partial<typeof v>) => { setError(""); setV((now) => ({ ...now, ...next })); };
  const onMap = detail.public && p.pin_state === "confirmed", dirty = JSON.stringify(v) !== JSON.stringify(first);
  useUnsaved(dirty);
  const wrongHours = v.hours?.mode === "some" && (!v.hours.days.length || !v.hours.from || !v.hours.to || v.hours.from === v.hours.to);
  const save = async () => {
    setBusy(true); setError("");
    try {
      const body: Record<string, unknown> = {};
      if (v.name.trim() !== first.name) body.name = v.name.trim();
      if (v.how.trim() !== first.how) body.address = v.how.trim();
      if (v.at && JSON.stringify(v.at) !== JSON.stringify(first.at)) Object.assign(body, { lat: v.at.lat, lng: v.at.lng, pinState: "confirmed" });
      if (JSON.stringify(v.hours) !== JSON.stringify(first.hours) && v.hours) {
        // The newest details, so a photo added since stays.
        const now = ((await loadPlace(desk.apiBase, desk.getToken, p.id)).place.attributes || {}) as Record<string, unknown>, { opening: _old, ...rest } = now, opening = writeHours(v.hours);
        body.attributes = opening ? { ...rest, opening } : rest;
      }
      if (!onMap) { body.pinState = "confirmed"; body.verify = true; }
      const got = await savePlace(desk.apiBase, desk.getToken, p.id, body);
      await fresh();
      say(got.missing?.length ? `Saved. Still needs: ${got.missing.join(", ").replace(/_/g, " ")}` : "Saved");
      if (got.missing?.length) setBusy(false);
    } catch (err) { setError(words(err)); }
    setBusy(false);
  };
  const add = async (file: File) => {
    setPhotoBusy(true); setError("");
    try { const got = await road<{ photo: string }>(`/stands/${encodeURIComponent(p.id)}/photo`, "POST", { photo: await smallPhoto(file) }); setPhoto(got.photo); say("Photo saved"); }
    catch (err) { setError(words(err)); }
    setPhotoBusy(false);
  };
  const button = canEdit ? <Btn kind="main" busy={busy} disabled={(!dirty && onMap) || v.name.trim().length < 3 || !v.at || wrongHours} onClick={() => void save()}>{onMap ? "Save" : "Save and put on the map"}</Btn> : null;
  return (
    <>
      <Head title={p.name} back={back} picture={<span className="pm-notphone"><PlaceIcon name={STAND.icon} colour={STAND.colour} /></span>} chips={<span className={`pm-chip ${onMap ? "pm-chip-used" : "pm-chip-wait"}`}>{onMap ? "On the map" : "Not on the map"}</span>} side={<span className="pm-notphone">{button}</span>} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <div className="pr-two">
        <div className="pr-standmap"><PinMap height={380} pins={v.at ? [{ ...v.at, icon: STAND.icon }] : []} />{canEdit ? <Btn icon={<MapPin size={18} aria-hidden="true" />} onClick={() => setMoving(true)}>Move pin</Btn> : null}</div>
        <section className="pm-panel pm-block" aria-label="Stand"><fieldset className="pr-plain" disabled={!canEdit || busy}>
          <label className="pm-field"><span>Name</span><input value={v.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></label>
          <label className="pm-field"><span>How to find it</span><input value={v.how} maxLength={160} onChange={(e) => set({ how: e.target.value })} /></label>
          <HoursField value={v.hours} onChange={(hours) => set({ hours })} />
          {wrongHours ? <p className="pm-error" role="alert">Choose the days and two different times</p> : null}
          <div className="pm-field"><span>Photo</span><div className="pr-photo">{photo ? <img src={standPhotoUrl(photo)} alt={`The stand at ${p.name}`} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /> : <PlaceIcon name="camera" size="type" />}{canEdit ? <label className="pm-btn pm-filebtn"><Camera size={18} aria-hidden="true" />{photoBusy ? "Saving…" : photo ? "Change photo" : "Add a photo"}<input type="file" accept="image/*" aria-label="Photo of the stand" disabled={photoBusy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void add(file); }} /></label> : null}</div></div>
        </fieldset></section>
      </div>
      <section className="pm-panel pm-block" aria-label="Leaves from here"><h2>Leaves from here</h2><Shown query={ways} rows={2}>{ways.data?.ways.length ? <ul className="pr-list pr-inner">{ways.data.ways.map((w) => <li key={w.route + w.way}><button type="button" onClick={() => open({ view: "route", id: w.route })}><Line bus={isBus(w.type, country.transport)} /><span className="pr-names"><strong><span>{w.to}</span></strong>{w.via ? <small>via {w.via}</small> : null}</span><span className="pr-side"><b data-none={w.fare === null || undefined}>{w.fare === null ? "No fare" : money(w.fare, country)}</b><span className="pr-chips"><StateChip state={w.state} waiting={w.waiting} /></span></span><ChevronRight className="pm-notphone" size={20} aria-hidden="true" /></button></li>)}</ul> : <p className="pm-quiet">No routes leave from here yet</p>}</Shown></section>
      {button ? <Foot>{button}</Foot> : null}
      {moving ? <Popup title="Move pin" full width={720} onClose={() => setMoving(false)} footer={<Btn kind="main" onClick={() => setMoving(false)}>Done</Btn>}><PinPicker desk={desk} at={v.at} type={p.place_type} except={p.id} icon={STAND.icon} radius={40} height={420} country={country.code} onMove={(at) => set({ at })} /></Popup> : null}
    </>
  );
}

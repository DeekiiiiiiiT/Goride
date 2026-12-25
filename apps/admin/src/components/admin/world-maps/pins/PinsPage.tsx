// Stitch: places_and_maps_pins, _edit_pin (web and phone)
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import L from "leaflet";
import { ChevronRight, LoaderCircle, Minus, Plus, Scan, Search, X } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { PIN_ICON, WORK_ICON, iconUrl } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { useAddress } from "@roam/platform-ops-ui/places/look/useAddress.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import { PinMap } from "@roam/platform-ops-ui/places/register/PinMap.tsx";
import "@roam/platform-ops-ui/places/look/placesLook.css";
import "@roam/platform-ops-ui/places/register/places.css";
import "@roam/platform-ops-ui/places/categories/categories.css";
import "@roam/platform-ops-ui/places/review/review.css";
import { fetchBoundaries } from "../levels/levelsApi";
import { AskFirst } from "../map/BorderEditor";
import { whereLine } from "../map/mapFormat";
import { Note, useNote } from "../map/MapPage";
import { JAMAICA, mapText, useStreetMap } from "../map/useStreetMap";
import "../map/map.css";
import { KINDS, fetchPins, kindLabel, pointInJamaica, sameKind, savePin, type MapPin } from "./pinsApi";

const EMPTY: Record<string, string> = { q: "", kind: "", status: "", pin: "" };
const TINT = "#dbe6ff";
const iconOf = (kind: string) => PIN_ICON[kind] || PIN_ICON.pin;

export function PinsPage({ token, canWrite }: { token: string; canWrite: boolean }) {
  const phone = usePhone();
  const cache = useQueryClient();
  const { filters, go, open, close } = useAddress(EMPTY, "pin");
  const [note, setNote, hideNote] = useNote();
  const pins = useQuery({ queryKey: ["map-pins"], queryFn: () => fetchPins(token), staleTime: 30_000, retry: 1 });
  const areas = useQueries({ queries: [1, 2, 3].map((level) => ({ queryKey: ["map-areas", level], queryFn: () => fetchBoundaries(token, level), staleTime: 60_000, retry: 1 })) });
  const stamp = areas.map((load) => load.dataUpdatedAt).join();
  const where = useMemo(() => new Map(areas.flatMap((load) => load.data || []).map((row) => [row.pcode, row.admin_level > 1 ? `${row.name}, ${whereLine(row)}` : row.name])), [stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = pins.data || [];
  const { q, kind, status } = filters;
  const text = q.trim().toLowerCase();
  const shown = all.filter((pin) => (!text || pin.name.toLowerCase().includes(text) || (pin.pcode || "").toLowerCase().includes(text) || (where.get(pin.pcode || "") || "").toLowerCase().includes(text)) && (!kind || sameKind(pin.kind, kind)) && (!status || pin.status === status));
  const now = filters.pin && filters.pin !== "new" ? all.find((pin) => pin.id === filters.pin) : undefined;
  const chip = (key: "kind" | "status", value: string, label: string, count: number, icon?: string) => (
    <button key={label} type="button" className="pm-pickchip" aria-pressed={filters[key] === value && (value !== "" || !status)} onClick={() => go(value ? { [key]: filters[key] === value ? "" : value } : { kind: "", status: "" })}>
      {icon ? <PlaceIcon name={icon} colour={TINT} size="small" /> : null}{label}<small>{count}</small>
    </button>
  );
  const others = all.filter((pin) => sameKind(pin.kind, "other")).length;
  const retired = all.filter((pin) => pin.status === "retired").length;
  return (
    <div className="pm-pins">
      <header className="pm-head">
        <div className="pm-titlerow"><h1>Map pins</h1>{canWrite ? null : <span className="pm-chip">View only</span>}</div>
        {canWrite && !phone ? <button type="button" className="pm-btn pm-btn-main" onClick={() => open("new")}><Plus size={18} />Add a pin</button> : null}
      </header>
      {pins.isError && !pins.data ? (
        <div className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} size="hero" /><h2>Couldn't load the pins</h2><p>Check your connection.</p><button type="button" className="pm-btn pm-btn-main" onClick={() => void pins.refetch()}>Try again</button></div>
      ) : (
        <>
          <div className="pm-pintools">
            <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search pins" placeholder="Search pins" value={q} onChange={(event) => go({ q: event.target.value })} />{q ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => go({ q: "" })}><X size={18} /></button> : null}</div>
            {pins.data ? <div className="pm-pinchips" role="group" aria-label="Kind of pin">
              {chip("kind", "", "All", all.length)}
              {KINDS.map((key) => chip("kind", key, kindLabel(key), all.filter((pin) => pin.kind === key).length, iconOf(key)))}
              {others ? chip("kind", "other", "Other", others, PIN_ICON.pin) : null}
              {retired ? <>{chip("status", "active", "Shown", all.length - retired)}{chip("status", "retired", "Retired", retired)}</> : null}
            </div> : null}
          </div>
          <div className="pm-pincols">
            <section aria-label="Pins">
              {!pins.data ? <div className="pm-rowskels" role="status" aria-label="Loading">{[1, 2, 3, 4].map((n) => <div key={n} className="pm-skel" />)}</div>
                : !shown.length ? <div className="pm-panel pm-empty" role="status"><PlaceIcon name={all.length ? WORK_ICON.noMatch : PIN_ICON.pin} colour="#f8cecc" size="hero" /><h3>{all.length ? "No pins match" : "No pins yet"}</h3>{all.length ? <button type="button" className="pm-btn" onClick={() => go({ q: "", kind: "", status: "" })}>Clear filters</button> : null}</div>
                  : <ul className="pm-panel pm-pinlist">{shown.map((pin) => (
                    <li key={pin.id}><button type="button" className="pm-row" aria-pressed={pin.id === filters.pin} onClick={() => open(pin.id)}>
                      <PlaceIcon name={iconOf(pin.kind)} colour={TINT} /><span className="pm-itemtext pm-grow"><strong>{pin.name}</strong><small>{where.get(pin.pcode || "") || (pin.pcode ? "" : "No area")}</small></span>
                      {pin.status === "retired" ? <span className="pm-chip">Retired</span> : null}<ChevronRight size={18} className="pm-chev" />
                    </button></li>
                  ))}</ul>}
            </section>
            <PinsMap pins={shown} picked={filters.pin} onPick={open} />
          </div>
          {canWrite && phone ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={() => open("new")}><Plus size={18} />Add a pin</button></div> : null}
        </>
      )}
      {filters.pin === "new" && canWrite ? <PinForm token={token} phone={phone} onClose={close} onSaved={(text) => { void cache.invalidateQueries({ queryKey: ["map-pins"] }); void cache.invalidateQueries({ queryKey: ["map-area"] }); close(); setNote(text); }} /> : null}
      {now ? canWrite ? <PinForm key={now.id} token={token} phone={phone} pin={now} area={where.get(now.pcode || "")} onClose={close} onSaved={(text) => { void cache.invalidateQueries({ queryKey: ["map-pins"] }); void cache.invalidateQueries({ queryKey: ["map-area"] }); close(); setNote(text); }} /> : (
        <Popup title={now.name} side icon={iconOf(now.kind)} colour={TINT} width={560} onClose={close}>
          <div className="pm-chipset"><span className="pm-chip">{kindLabel(now.kind)}</span>{now.status === "retired" ? <span className="pm-chip">Retired</span> : null}<span className="pm-chip">View only</span></div>
          <PinMap pins={[{ lat: now.lat, lng: now.lng, icon: iconOf(now.kind) }]} height={280} label={where.get(now.pcode || "")} />
          <p className="pm-quiet">{now.lat}, {now.lng}</p>
        </Popup>
      ) : null}
      {filters.pin && filters.pin !== "new" && pins.data && !now ? <Popup title="This pin isn't here any more" onClose={close}><p>It may have been changed by someone else.</p></Popup> : null}
      <Note text={note} onClose={hideNote} />
    </div>
  );
}

function PinsMap({ pins, picked, onPick }: { pins: MapPin[]; picked: string; onPick: (id: string) => void }) {
  const { box, map } = useStreetMap();
  const pick = useRef(onPick);
  pick.current = onPick;
  const key = JSON.stringify(pins);
  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    for (const pin of pins) {
      if (!pointInJamaica(pin.lat, pin.lng)) continue;
      const on = pin.id === picked;
      const face = document.createElement("span");
      face.className = `pm-smallpin pm-tappin${on ? " pm-tappin-on" : ""}${pin.status === "retired" ? " pm-tappin-off" : ""}`;
      const image = document.createElement("img");
      image.src = iconUrl(iconOf(pin.kind));
      image.alt = "";
      face.append(image);
      if (on) face.append(mapText(pin.name, "pm-tapname"));
      L.marker([pin.lat, pin.lng], { title: pin.name, alt: pin.name, zIndexOffset: on ? 1000 : 0, icon: L.divIcon({ html: face, className: "", iconSize: [44, 44] }) }).addTo(group).on("click", () => pick.current(pin.id));
    }
    return () => { group.remove(); };
  }, [map, key, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="pm-panel pm-bigmap pm-pinsmap" aria-label="Map of the pins">
      <div ref={box} className="pm-mapbox" />
      <div className="pm-maptools">
        <button type="button" className="pm-iconbtn" aria-label="Zoom in" onClick={() => map?.zoomIn()}><Plus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label="Zoom out" onClick={() => map?.zoomOut()}><Minus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label="Show all of Jamaica" onClick={() => map?.fitBounds(JAMAICA)}><Scan size={20} /></button>
      </div>
    </section>
  );
}

function PinForm({ token, pin, area, phone, onSaved, onClose }: { token: string; pin?: MapPin; area?: string; phone: boolean; onSaved: (text: string) => void; onClose: () => void }) {
  const first = useRef({ name: pin?.name || "", kind: pin?.kind || "", lat: pin ? String(pin.lat) : "", lng: pin ? String(pin.lng) : "", on: pin?.status !== "retired", reason: "" }).current;
  const [value, setValue] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const set = (partial: Partial<typeof value>) => setValue((old) => ({ ...old, ...partial }));
  const lat = value.lat.trim() ? Number(value.lat) : NaN, lng = value.lng.trim() ? Number(value.lng) : NaN;
  const placed = Number.isFinite(lat) && Number.isFinite(lng);
  const inside = pointInJamaica(lat, lng);
  const changed = JSON.stringify(value) !== JSON.stringify(first);
  const really = changed && JSON.stringify({ ...value, reason: "" }) !== JSON.stringify(first);
  const ready = Boolean(value.name.trim() && value.kind && inside && value.reason.trim() && really);
  const leave = () => { if (changed) setLeaving(true); else onClose(); };
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await savePin(token, { name: value.name.trim(), kind: value.kind, lat, lng, status: value.on ? "active" : "retired", reason: value.reason.trim() }, pin?.id);
      onSaved(pin ? `${value.name.trim()} saved` : `${value.name.trim()} added`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Couldn't save the pin. Try again."); setBusy(false); }
  }
  return (
    <>
      <Popup title={pin ? "Edit pin" : "Add a pin"} side full width={560} icon={iconOf(value.kind)} colour={TINT} busy={busy} onClose={leave} footer={<>
        {phone ? null : <button type="button" className="pm-btn" disabled={busy} onClick={leave}>Cancel</button>}
        <button type="button" className="pm-btn pm-btn-main" disabled={!ready || busy} onClick={() => void save()}>{busy ? <><LoaderCircle size={18} className="pm-turn" />Saving</> : "Save"}</button>
      </>}>
        <PinMap height={phone ? 220 : 280} pins={placed ? [{ lat, lng, icon: iconOf(value.kind) }] : []} onPick={(a, b) => set({ lat: a.toFixed(6), lng: b.toFixed(6) })}
          label={!placed ? "Tap the map to drop the pin" : !inside ? "Outside Jamaica" : value.lat === first.lat && value.lng === first.lng && area ? area : "Inside Jamaica"} />
        <div className="pm-field" role="group" aria-label="Kind"><span>Kind</span>
          <div className="pm-pinkinds">{KINDS.map((key) => <button key={key} type="button" className="pm-pick" aria-pressed={value.kind === key} onClick={() => set({ kind: key })}><PlaceIcon name={iconOf(key)} colour={TINT} size="type" /><span>{kindLabel(key)}</span></button>)}</div>
        </div>
        <label className="pm-field"><span>Name</span><input value={value.name} maxLength={80} onChange={(event) => set({ name: event.target.value })} /></label>
        <div className="pm-twosmall">
          <label className="pm-field"><span>Latitude</span><input inputMode="text" value={value.lat} aria-invalid={placed && !inside} onChange={(event) => set({ lat: event.target.value })} /></label>
          <label className="pm-field"><span>Longitude</span><input inputMode="text" value={value.lng} aria-invalid={placed && !inside} onChange={(event) => set({ lng: event.target.value })} /></label>
        </div>
        {pin ? <button type="button" className="pm-toggle" role="switch" aria-checked={value.on} onClick={() => set({ on: !value.on })}><span className="pm-grow">Show this pin</span><i aria-hidden="true" /></button> : null}
        <label className="pm-field"><span>{pin ? "Reason for this change" : "Reason for adding it"}</span><textarea rows={2} value={value.reason} onChange={(event) => set({ reason: event.target.value })} /></label>
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
      </Popup>
      {leaving ? <AskFirst ask={{ title: "Leave without saving?", yes: "Leave", stop: true, run: onClose }} onClose={() => setLeaving(false)} /> : null}
    </>
  );
}

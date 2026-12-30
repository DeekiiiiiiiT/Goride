import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import L from "leaflet";
import { Expand, Layers, Minus, Plus, Scan, X } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { AREA_ICON, PIN_ICON, iconUrl } from "@roam/platform-ops-ui/places/look/placeIcons.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import { fetchPins, fetchShapes, type MapShape } from "../jamaica-map/jamaicaMapApi";
import { shapeRequests } from "../jamaica-map/jamaicaMapFormat";
import { AreaSearch } from "./AreaSearch";
import { latLngs, partsFromRings, type Part } from "./mapFormat";
import { JAMAICA, mapText, useStreetMap } from "./useStreetMap";

type LayerKey = "parishes" | "towns" | "communities" | "pins";
const LAYERS: { key: LayerKey; label: string; icon: string; tint?: string; from: number; hint?: string }[] = [
  { key: "parishes", label: "Parishes", icon: AREA_ICON[1], from: 0 },
  { key: "towns", label: "Towns", icon: AREA_ICON[2], from: 10, hint: "Zoom in" },
  { key: "communities", label: "Communities", icon: AREA_ICON[3], from: 12, hint: "Zoom in more" },
  { key: "pins", label: "Pins", icon: PIN_ICON.pin, tint: "#f8cecc", from: 0 },
];
const LINE: Record<number, L.PolylineOptions> = {
  1: { color: "#334155", weight: 2 },
  2: { color: "#1d4ed8", weight: 1.5, dashArray: "5 5" },
  3: { color: "#475569", weight: 1, dashArray: "2 4" },
};
/** Smaller areas sit on top, so a tap picks the smallest area shown. */
const NAMES_FROM: Record<number, number> = { 1: 8.5, 2: 11.5, 3: 13.5 };

export type Picked = { pcode: string; name: string; level: number; parts: Part[]; at: { lat: number; lng: number } | null; /** No border: the circle Roam Plug shows. */ circle?: Part[] };

const shapeOf = (picked: Picked): Part[] => (picked.parts.length ? picked.parts : picked.circle || []);

export function AreaMap({ token, picked, hover, onPick, onNote }: {
  token: string; picked: Picked | null; hover: string | null; onPick: (pcode: string) => void; onNote: (text: string) => void;
}) {
  const card = useRef<HTMLElement>(null);
  const phone = usePhone();
  const [satellite, setSatellite] = useState(false);
  const { box, map, noSatellite } = useStreetMap({ satellite, ownNames: true });
  const [on, setOn] = useState<Record<LayerKey, boolean>>({ parishes: true, towns: true, communities: false, pins: false });
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ zoom: number; bbox: [number, number, number, number] | null }>({ zoom: 8, bbox: null });
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => { if (noSatellite) { setSatellite(false); onNote("Satellite isn't available right now"); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [noSatellite]);

  useEffect(() => {
    if (!map) return;
    const look = () => {
      const b = map.getBounds().pad(0.15), step = map.getZoom() >= 12 ? 100 : 20;
      setView({ zoom: map.getZoom(), bbox: [Math.floor(b.getWest() * step) / step, Math.floor(b.getSouth() * step) / step, Math.ceil(b.getEast() * step) / step, Math.ceil(b.getNorth() * step) / step] });
    };
    look();
    map.on("moveend zoomend", look);
    return () => { map.off("moveend zoomend", look); };
  }, [map]);

  const wanted = shapeRequests(view.zoom, view.bbox, on);
  const loads = useQueries({ queries: ["1", "2", "3"].map((level) => {
    const request = wanted.find((row) => row.levels === level);
    return { queryKey: ["map-shapes", level, request?.bbox || ""], queryFn: () => fetchShapes(token, request!), enabled: Boolean(request), staleTime: 300_000, retry: 1, placeholderData: keepPreviousData };
  }) });
  const failed = loads.some((load, i) => load.isError && wanted.some((row) => row.levels === String(i + 1)));
  const stamp = loads.map((load) => load.dataUpdatedAt).join() + wanted.map((row) => row.levels + (row.bbox || "")).join();
  const shapes = useMemo(() => {
    const byCode = new Map<string, MapShape>();
    loads.forEach((load, i) => { if (wanted.some((row) => row.levels === String(i + 1))) for (const shape of load.data || []) byCode.set(shape.pcode, shape); });
    return [...byCode.values()].sort((a, b) => a.admin_level - b.admin_level);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);
  const pins = useQuery({ queryKey: ["map-pins"], queryFn: () => fetchPins(token), enabled: on.pins, staleTime: 60_000, retry: 1 });

  const named = [1, 2, 3].map((level) => view.zoom >= NAMES_FROM[level] && (level === 1 ? view.zoom < NAMES_FROM[2] : level === 2 ? view.zoom < NAMES_FROM[3] || !on.communities : true)).join();
  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    const names = named.split(",").map((word) => word === "true");
    const taken: { x: number; y: number; half: number }[] = [];
    for (const shape of shapes) {
      if (shape.pcode === picked?.pcode) continue;
      const line = LINE[shape.admin_level] || LINE[3];
      const area = L.polygon(latLngs(partsFromRings(shape.rings)), { ...line, fillColor: "#1d4ed8", fillOpacity: shape.pcode === hover ? 0.2 : 0.03, className: "pm-area" }).addTo(group);
      area.on("click", () => pick.current(shape.pcode));
      area.on("mouseover", () => area.setStyle({ fillOpacity: 0.14 }));
      area.on("mouseout", () => area.setStyle({ fillOpacity: 0.03 }));
      if (names[shape.admin_level - 1] && shape.center_lat != null && shape.center_lng != null) {
        // A name that would sit on top of another is left out until the map is closer.
        const { x, y } = map.latLngToLayerPoint([shape.center_lat, shape.center_lng]), half = shape.name.length * 3.4 + 3;
        if (taken.some((other) => Math.abs(other.y - y) < 15 && Math.abs(other.x - x) < other.half + half)) continue;
        taken.push({ x, y, half });
        L.marker([shape.center_lat, shape.center_lng], { interactive: false, keyboard: false, icon: L.divIcon({ html: mapText(shape.name, `pm-areaname pm-areaname${shape.admin_level}`), className: "", iconSize: [0, 0] }) }).addTo(group);
      }
    }
    return () => { group.remove(); };
  }, [map, shapes, hover, named, view.zoom, picked?.pcode]);

  useEffect(() => {
    if (!map || !picked || !shapeOf(picked).length) return;
    const group = L.layerGroup().addTo(map);
    L.polygon(latLngs(shapeOf(picked)), { color: "#1d4ed8", weight: picked.parts.length ? 4 : 3, dashArray: picked.parts.length ? undefined : "8 6", fillColor: "#1d4ed8", fillOpacity: picked.parts.length ? 0.16 : 0.08, interactive: false, className: picked.parts.length ? "pm-line-picked" : "pm-line-circle" }).addTo(group);
    if (picked.at) L.marker([picked.at.lat, picked.at.lng], { interactive: false, keyboard: false, icon: L.divIcon({ html: mapText(picked.name, "pm-areapill"), className: "", iconSize: [0, 0] }) }).addTo(group);
    return () => { group.remove(); };
  }, [map, picked]);

  // Go to the area that was picked, and back to the whole island when it closes.
  const shown = useRef(false);
  useEffect(() => {
    if (!map) return;
    if (!picked) { if (shown.current) { shown.current = false; map.invalidateSize(); map.fitBounds(JAMAICA); } return; }
    if (!shapeOf(picked).length) return;
    shown.current = true;
    map.invalidateSize();
    map.fitBounds(L.polygon(latLngs(shapeOf(picked))).getBounds(), { padding: [36, 36], maxZoom: 16 });
  }, [map, picked]);

  useEffect(() => {
    if (!map || !on.pins) return;
    const group = L.layerGroup().addTo(map);
    for (const pin of pins.data || []) {
      if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) continue;
      const face = document.createElement("span");
      face.className = "pm-smallpin";
      face.title = pin.name;
      const image = document.createElement("img");
      image.src = iconUrl(PIN_ICON[pin.kind] || PIN_ICON.pin);
      image.alt = pin.name;
      face.append(image);
      L.marker([pin.lat, pin.lng], { interactive: false, keyboard: false, icon: L.divIcon({ html: face, className: "", iconSize: [32, 32] }) }).addTo(group);
    }
    return () => { group.remove(); };
  }, [map, on.pins, pins.data]);

  const flip = (key: LayerKey) => setOn((now) => ({ ...now, [key]: !now[key] }));
  const hint = (row: typeof LAYERS[number]) => (on[row.key] && row.hint && view.zoom < row.from ? row.hint : "");
  const fit = () => map?.fitBounds(picked && shapeOf(picked).length ? L.polygon(latLngs(shapeOf(picked))).getBounds() : JAMAICA, { padding: [24, 24], maxZoom: 16 });
  const full = () => { if (document.fullscreenElement) void document.exitFullscreen(); else card.current?.requestFullscreen?.().catch(() => onNote("Full screen isn't available here")); };
  return (
    <>
    <section ref={card} className={`pm-panel pm-bigmap${picked ? " pm-bigmap-area" : ""}`} aria-label="Map of Jamaica" data-zoom={view.zoom}>
      <div ref={box} className="pm-mapbox" />
      {phone ? null : <div className="pm-maptop">
        <AreaSearch token={token} onPick={onPick} />
        <Switch label="Map style" value={satellite ? "satellite" : "map"} options={[["map", "Map"], ["satellite", "Satellite"]]} onChange={(next) => setSatellite(next === "satellite")} />
      </div>}
      {failed ? <div className="pm-maperror" role="alert"><span>Couldn't load the borders</span><button type="button" className="pm-btn" onClick={() => loads.forEach((load) => { if (load.isError) void load.refetch(); })}>Try again</button></div> : null}
      <div className="pm-maptools">
        <button type="button" className="pm-iconbtn" aria-label="Zoom in" onClick={() => map?.zoomIn()}><Plus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label="Zoom out" onClick={() => map?.zoomOut()}><Minus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label={picked ? `Show all of ${picked.name}` : "Show all of Jamaica"} onClick={fit}><Scan size={20} /></button>
        {phone ? null : <button type="button" className="pm-iconbtn" aria-label="Full screen" onClick={full}><Expand size={20} /></button>}
      </div>
      <div className="pm-maplayers">
        {open && !phone ? (
          <div className="pm-layercard" role="group" aria-label="Layers">
            <header><strong>Layers</strong><button type="button" className="pm-iconbtn" aria-label="Close layers" onClick={() => setOpen(false)}><X size={18} /></button></header>
            {LAYERS.map((row) => (
              <label key={row.key} className="pm-check"><input type="checkbox" checked={on[row.key]} onChange={() => flip(row.key)} /><span className="pm-grow">{row.label}</span>{hint(row) ? <small className="pm-quiet">{hint(row)}</small> : null}</label>
            ))}
          </div>
        ) : null}
        <button type="button" className="pm-btn pm-layerbtn" aria-expanded={open} onClick={() => setOpen(!open)}><Layers size={18} />Layers</button>
      </div>
    </section>
      {/* Outside the map card: inside it, the list below would sit on top of the sheet. */}
      {open && phone ? (
        <Popup title="Layers" onClose={() => setOpen(false)}>
          <div className="pm-two pm-styles" role="group" aria-label="Map style">
            {([["map", "Map"], ["satellite", "Satellite"]] as const).map(([key, label]) => (
              <button key={key} type="button" className="pm-pick pm-stylecard" data-style={key} aria-pressed={satellite === (key === "satellite")} onClick={() => setSatellite(key === "satellite")}><i aria-hidden="true" /><span>{label}</span></button>
            ))}
          </div>
          <div>{LAYERS.map((row) => (
            <button key={row.key} type="button" className="pm-toggle" role="switch" aria-checked={on[row.key]} onClick={() => flip(row.key)}>
              <PlaceIcon name={row.icon} colour={row.tint} /><span className="pm-grow">{row.label}</span>{hint(row) ? <span className="pm-chip">{hint(row)}</span> : null}<i aria-hidden="true" />
            </button>
          ))}</div>
        </Popup>
      ) : null}
    </>
  );
}

/** Two or three choices side by side, one always on. */
export function Switch<T extends string>({ label, value, options, onChange, wide }: { label: string; value: T; options: readonly (readonly [T, string, React.ReactNode?])[]; onChange: (next: T) => void; wide?: boolean }) {
  return (
    <div className={`pm-switch${wide ? " pm-switch-wide" : ""}`} role="group" aria-label={label}>
      {options.map(([key, text, icon]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{icon}{text}</button>)}
    </div>
  );
}

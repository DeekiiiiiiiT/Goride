import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Map as MapIcon, Minus, Plus } from "lucide-react";
import { MAP_TILES } from "../../utils/mapTiles";
import { googleMapUrl } from "../../utils/googleMap";
import { iconUrl } from "../look/placeIcons";

export type Pin = { lat: number; lng: number; icon: string | null; main?: boolean; /** A number in the pin instead of a picture. */ text?: string; /** A small dot: where one person stood. */ dot?: boolean; /** Tapped as wrong. */ bad?: boolean };

/** Street map with picture pins. With onPick the first pin can be dragged, or tap the map to move it. */
export function PinMap({ pins, radius, height = 220, line, link = true, colour, label, google, goes = 0, start, onPick, onTap }: {
  pins: Pin[]; radius?: number; height?: number; line?: string; /** Joins the pins with a dashed line. */ link?: boolean; /** A thick, solid line in this colour: a route. */ colour?: string; label?: string; /** A button that opens Google Maps at the first pin. */ google?: boolean; /** Goes up when a place was searched: the map goes to the first pin, wherever it was. */ goes?: number; /** Where to look first, close up. */ start?: { lat: number; lng: number }; onPick?: (lat: number, lng: number) => void; /** A pin was tapped: which one. */ onTap?: (index: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const tap = useRef(onTap);
  tap.current = onTap;
  const moved = useRef(false);
  const fitted = useRef("");
  const went = useRef(goes);
  const begun = useRef(start);

  useEffect(() => {
    if (!box.current) return;
    const next = L.map(box.current, { zoomControl: false, scrollWheelZoom: Boolean(pick.current) }).setView(begun.current ? [begun.current.lat, begun.current.lng] : [18.1, -77.3], begun.current ? 17 : 8);
    L.tileLayer(MAP_TILES.LIGHT, { attribution: MAP_TILES.ATTRIBUTION }).addTo(next);
    next.attributionControl.setPrefix(false);
    layer.current = L.layerGroup().addTo(next);
    next.on("click", (event) => { moved.current = true; pick.current?.(event.latlng.lat, event.latlng.lng); });
    map.current = next;
    fitted.current = "";
    const watch = new ResizeObserver(() => next.invalidateSize());
    watch.observe(box.current);
    return () => { watch.disconnect(); next.remove(); map.current = null; };
  }, []);

  const key = JSON.stringify([pins, radius, line, link, colour, goes]);
  useEffect(() => {
    const at = map.current, group = layer.current;
    if (!at || !group) return;
    group.clearLayers();
    pins.forEach((pin, index) => {
      const spot: L.LatLngTuple = [pin.lat, pin.lng];
      if (radius && index === 0) L.circle(spot, { radius, color: "#1d4ed8", weight: 2, dashArray: "6 6", fillOpacity: 0.12, interactive: false }).addTo(group);
      if (pin.dot) { L.circleMarker(spot, { radius: 5, color: "#ffffff", weight: 2, fillColor: "#1d4ed8", fillOpacity: 1, interactive: false }).addTo(group); return; }
      const face = document.createElement("span");
      if (pin.text) face.textContent = pin.text;
      face.className = `pm-mappin${pin.main === false ? " pm-mappin-other" : ""}${pin.bad ? " pm-mappin-bad" : ""}`;
      if (pin.icon) {
        const image = document.createElement("img");
        image.src = iconUrl(pin.icon);
        image.alt = "";
        face.append(image);
      }
      const marker = L.marker(spot, { icon: L.divIcon({ html: face, className: "", iconSize: [44, 44], iconAnchor: [22, 22] }), draggable: Boolean(pick.current) && index === 0 && pin.main !== false, keyboard: false }).addTo(group);
      if (tap.current) marker.on("click", () => tap.current?.(index));
      marker.on("dragend", () => { const now = marker.getLatLng(); moved.current = true; pick.current?.(now.lat, now.lng); });
    });
    if (pins.length > 1) {
      const both = pins.map((pin): L.LatLngTuple => [pin.lat, pin.lng]);
      if (link) L.polyline(both, colour ? { color: colour, weight: 6, interactive: false } : { color: "#1d4ed8", weight: 2, dashArray: "6 6", interactive: false }).addTo(group);
      const same = JSON.stringify(both);
      // Moved by hand, or only a pin's look changed: leave the map where they are working.
      if (went.current !== goes) at.setView(both[0], 17, { animate: false });
      // Opened close up on one place: only this pin moves the map, never the others round it.
      else if (begun.current) { if (!moved.current && pins[0].main !== false && fitted.current !== same) at.setView(both[0], 17, { animate: false }); }
      else if (!(pick.current && moved.current) && fitted.current !== same) at.fitBounds(L.latLngBounds(both).pad(tap.current ? 0.15 : 0.6), { animate: false, maxZoom: 18 });
      fitted.current = same;
      moved.current = false;
    } else if (pins[0] && moved.current && went.current === goes) {
      moved.current = false; // staff moved the pin by hand: leave the map where they are working
    } else if (pins[0] && !(begun.current && pins[0].main === false)) at.setView([pins[0].lat, pins[0].lng], pick.current ? 17 : 16, { animate: false });
    moved.current = false;
    went.current = goes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Google opens at the pin being placed, else where the map started. Never at a neighbour.
  const there = pins.find((pin) => pin.main !== false) ?? start;
  return (
    <div className="pm-map" style={{ height }}>
      <div ref={box} className="pm-mapbox" />
      {line ? <span className="pm-mapline">{line}</span> : null}
      {label ? <span className="pm-maplabel" role="status">{label}</span> : null}
      {google && there ? <a className="pm-btn pm-mapgoogle" href={googleMapUrl(there.lat, there.lng)} target="_blank" rel="noopener noreferrer"><MapIcon size={18} aria-hidden="true" />Google Maps</a> : null}
      <div className="pm-mapzoom">
        <button type="button" className="pm-iconbtn" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}><Plus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}><Minus size={20} /></button>
      </div>
    </div>
  );
}

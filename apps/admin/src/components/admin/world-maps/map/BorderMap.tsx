import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Expand, Minus, Plus, Scan } from "lucide-react";
import { latLngs, type Part, type Point } from "./mapFormat";
import { mapText, useStreetMap } from "./useStreetMap";

export type Drawing = { parts: Part[]; piece: number; corner: number | null; fresh: boolean };
export type Neighbour = { pcode: string; name: string; parts: Part[]; parent: boolean; at: Point | null };
const MOST = 150;
const LIVE = "#334155", DRAFT = "#1d4ed8";

/** The border on the street map. While drawing, corners can be moved, added (drag or tap the small dots) and picked. */
export function BorderMap({ circle, live, draft, view, neighbours, drawing, phone, fitKey, other, onDraw, onNote, children }: {
  /** A small community with no live border: the circle people see now. */ circle: Part[]; live: Part[]; draft: Part[]; view: "live" | "draft" | "both"; neighbours: Neighbour[]; drawing: Drawing | null; phone: boolean; fitKey: string; /** What the blue line is: "Draft 2" or "Old 0". */ other: string;
  onDraw: (next: Drawing, changed: boolean) => void; onNote: (text: string) => void; children?: React.ReactNode;
}) {
  const card = useRef<HTMLElement>(null);
  const { box, map } = useStreetMap({ ownNames: true });
  const [moved, setMoved] = useState(0);
  const [crowded, setCrowded] = useState(false);
  const now = useRef({ drawing, onDraw });
  now.current = { drawing, onDraw };
  const subject = drawing?.parts.length ? drawing.parts : draft.length ? draft : live;

  const fit = () => {
    const drawn = subject.filter((part) => part.outer.length > 1);
    const parts = drawn.length ? drawn : circle;
    if (map && parts.length) { map.invalidateSize(); map.fitBounds(L.polygon(latLngs(parts)).getBounds(), { padding: [40, 40], maxZoom: 17 }); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fit, [map, fitKey, live.length + draft.length > 0, circle.length > 0]);
  useEffect(() => { if (!map) return; const on = () => setMoved((n) => n + 1); map.on("moveend zoomend", on); return () => { map.off("moveend zoomend", on); }; }, [map]);

  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    for (const area of neighbours) {
      L.polygon(latLngs(area.parts), area.parent ? { color: "#7c3aed", weight: 2, dashArray: "8 6", fill: false, interactive: false } : { color: "#64748b", weight: 1.5, fillColor: "#64748b", fillOpacity: 0.12, interactive: false }).addTo(group);
      if (!area.parent && area.at) L.marker([area.at.lat, area.at.lng], { interactive: false, keyboard: false, icon: L.divIcon({ html: mapText(area.name, "pm-areaname"), className: "", iconSize: [0, 0] }) }).addTo(group);
    }
    return () => { group.remove(); };
  }, [map, neighbours]);

  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    if (circle.length) L.polygon(latLngs(circle), { color: LIVE, weight: 2, dashArray: "4 6", fill: false, interactive: false, className: "pm-line-circle" }).addTo(group);
    if (live.length && (drawing || view !== "draft" || !draft.length)) L.polygon(latLngs(live), { color: LIVE, weight: 3, fillColor: LIVE, fillOpacity: draft.length || drawing ? 0 : 0.14, interactive: false, className: "pm-line-live" }).addTo(group);
    if (!drawing && draft.length && view !== "live") L.polygon(latLngs(draft), { color: DRAFT, weight: 4, fillColor: DRAFT, fillOpacity: 0.14, interactive: false, className: "pm-line-draft" }).addTo(group);
    return () => { group.remove(); };
  }, [map, circle, live, draft, view, drawing !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drawing: the shape, its corners, and a small dot halfway along each side to add one.
  useEffect(() => {
    if (!map || !drawing) { setCrowded(false); return; }
    const group = L.layerGroup().addTo(map);
    const { parts, piece, corner } = drawing;
    const send = (outer: Point[], next: Partial<Drawing> = {}) => now.current.onDraw({ ...drawing, parts: parts.map((part, i) => (i === piece ? { ...part, outer } : part)), ...next }, true);
    parts.forEach((part, i) => {
      if (i === piece) return;
      L.polygon(latLngs([part]), { color: DRAFT, weight: 3, dashArray: "6 6", fillColor: DRAFT, fillOpacity: 0.1 }).addTo(group)
        .on("click", (event) => { L.DomEvent.stop(event); if (!drawing.fresh) now.current.onDraw({ ...drawing, piece: i, corner: null }, false); });
    });
    const part = parts[piece];
    if (!part) return () => { group.remove(); };
    const line = (outer: Point[]) => latLngs([{ ...part, outer }])[0];
    const shape = part.outer.length > 2 ? L.polygon(line(part.outer), { color: DRAFT, weight: 4, fillColor: DRAFT, fillOpacity: 0.14, interactive: false }) : L.polyline(line(part.outer)[0], { color: DRAFT, weight: 4, interactive: false });
    shape.addTo(group);
    const frame = map.getBounds().pad(0.05);
    const near = part.outer.map((point, i) => ({ point, i })).filter(({ point }) => frame.contains([point.lat, point.lng]));
    setCrowded(near.length > MOST);
    if (near.length <= MOST) {
      const dot = (point: Point, small: boolean, on: boolean, title: string) => L.marker([point.lat, point.lng], { draggable: true, keyboard: false, title, zIndexOffset: small ? 0 : 1000, icon: L.divIcon({ html: mapText("", `pm-corner${small ? " pm-corner-add" : ""}${on ? " pm-corner-on" : ""}`), className: "", iconSize: small ? [28, 28] : [36, 36] }) }).addTo(group);
      const at = (marker: L.Marker): Point => { const p = marker.getLatLng(); return { lat: Number(p.lat.toFixed(7)), lng: Number(p.lng.toFixed(7)) }; };
      const show = (outer: Point[]) => { if (shape instanceof L.Polygon) shape.setLatLngs(line(outer)); else shape.setLatLngs(line(outer)[0]); };
      for (const { point, i } of near) {
        const put = (next: Point) => part.outer.map((old, k) => (k === i ? next : old));
        const marker = dot(point, false, corner === i, "Corner");
        marker.on("click", (event) => { L.DomEvent.stop(event); now.current.onDraw({ ...drawing, corner: corner === i ? null : i }, false); });
        marker.on("drag", () => show(put(at(marker))));
        marker.on("dragend", () => send(put(at(marker)), { corner: i }));
        const after = part.outer[(i + 1) % part.outer.length];
        if (part.outer.length < 3 || map.latLngToContainerPoint([point.lat, point.lng]).distanceTo(map.latLngToContainerPoint([after.lat, after.lng])) < 56) continue;
        const half = dot({ lat: (point.lat + after.lat) / 2, lng: (point.lng + after.lng) / 2 }, true, false, "Add a corner");
        const add = (next: Point) => [...part.outer.slice(0, i + 1), next, ...part.outer.slice(i + 1)];
        half.on("click", (event) => { L.DomEvent.stop(event); send(add(at(half)), { corner: i + 1 }); });
        half.on("drag", () => show(add(at(half))));
        half.on("dragend", () => send(add(at(half)), { corner: i + 1 }));
      }
    }
    return () => { group.remove(); };
  }, [map, drawing, moved]);

  useEffect(() => {
    if (!map || !drawing) return;
    const tap = (event: L.LeafletMouseEvent) => {
      const d = now.current.drawing;
      if (!d) return;
      if (!d.fresh) { if (d.corner != null) now.current.onDraw({ ...d, corner: null }, false); return; }
      const point = { lat: Number(event.latlng.lat.toFixed(7)), lng: Number(event.latlng.lng.toFixed(7)) };
      now.current.onDraw({ ...d, corner: null, parts: d.parts.map((part, i) => (i === d.piece ? { ...part, outer: [...part.outer, point] } : part)) }, true);
    };
    map.on("click", tap);
    map.doubleClickZoom.disable();
    return () => { map.off("click", tap); map.doubleClickZoom.enable(); };
  }, [map, drawing !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = drawing?.parts[drawing.piece]?.outer.length ?? 0;
  const tip = !drawing ? "" : crowded ? "Zoom in to move corners" : drawing.fresh && count < 3 ? "Tap the map to add corners" : "";
  const full = () => { if (document.fullscreenElement) void document.exitFullscreen(); else card.current?.requestFullscreen?.().catch(() => onNote("Full screen isn't available here")); };
  return (
    <section ref={card} className="pm-panel pm-bordermap" aria-label="Border map" data-corners={drawing ? count : undefined}>
      <div ref={box} className="pm-mapbox" />
      {children}
      {tip ? <span className="pm-maptip" role="status">{tip}</span> : null}
      <div className="pm-maptools">
        <button type="button" className="pm-iconbtn" aria-label="Zoom in" onClick={() => map?.zoomIn()}><Plus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label="Zoom out" onClick={() => map?.zoomOut()}><Minus size={20} /></button>
        <button type="button" className="pm-iconbtn" aria-label="Show the whole border" onClick={fit}><Scan size={20} /></button>
        {phone ? null : <button type="button" className="pm-iconbtn" aria-label="Full screen" onClick={full}><Expand size={20} /></button>}
      </div>
      {phone ? null : <ul className="pm-mapkey" aria-label="Key">{circle.length ? <li data-line="circle">Circle shown now</li> : <li data-line="live">Live</li>}{draft.length || drawing ? <li data-line="draft">{drawing ? "Drawing" : other}</li> : null}{neighbours.some((area) => area.parent) ? <li data-line="parent">{neighbours.find((area) => area.parent)?.name}</li> : null}</ul>}
    </section>
  );
}

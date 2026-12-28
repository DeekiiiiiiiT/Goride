import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import type { Country, Pin } from './country';
import { lookOf } from './kinds';

/** Maps: OpenStreetMap through Leaflet. */
const tiles = () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>', maxZoom: 19 });
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pinHtml = (type: string, name: string, on = false) => { const look = lookOf(type); const label = name.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`); return `<button type="button" tabindex="-1" aria-label="${label}" class="rp-pin ${on ? 'on' : ''}"><span style="background:var(--${look.tint})"><img src="${import.meta.env.BASE_URL}icons/places/${look.icon}.svg" alt=""></span></button>`; };
const pinIcon = (type: string, name: string, on = false) => L.divIcon({ className: '', html: pinHtml(type, name, on), iconSize: [48, 48], iconAnchor: [24, 24] });
type Dot = Pin & { id: string; type: string; name: string };

/** `covered` is how much of the map's height the list hides. */
export function NearbyMap({ spots, me, centre, box, picked, onPick, covered, turn }: { spots: Dot[]; me: Pin | null; centre: Pin | null; box: Country['box'] | null; picked: string | null; onPick: (id: string | null) => void; covered: number; /** Goes up when "My location" is tapped. */ turn: number }) {
  const host = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const group = useRef<L.LayerGroup | null>(null); const pick = useRef(onPick); pick.current = onPick;
  const marks = useRef(new Map<string, { mark: L.Marker; dot: Dot }>()); const hidden = useRef(covered); hidden.current = covered;
  const look = (at: Pin, zoom: number, slide = false) => {
    const m = map.current; if (!m) return;
    const up = (m.getSize().y * hidden.current) / 2;
    m.setView(m.unproject(m.project([at.lat, at.lng], zoom).add([0, up]), zoom), zoom, { animate: slide && !still() });
  };
  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: false, attributionControl: true }); m.attributionControl.setPrefix(false); m.attributionControl.setPosition('topright');
    if (box) m.fitBounds([[box.minLat, box.minLng], [box.maxLat, box.maxLng]], { animate: false }); else m.setView([15, 0], 1);
    tiles().addTo(m); m.on('click', () => pick.current(null)); map.current = m;
    const many = L as typeof L & { markerClusterGroup: (o: object) => L.LayerGroup };
    group.current = many.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 44, disableClusteringAtZoom: 17, animate: !still(), iconCreateFunction: (c: { getChildCount: () => number }) => L.divIcon({ className: '', html: `<button type="button" tabindex="-1" class="rp-many" aria-label="${c.getChildCount()} places">${c.getChildCount()}</button>`, iconSize: [48, 48], iconAnchor: [24, 24] }) }).addTo(m);
    const fit = new ResizeObserver(() => m.invalidateSize({ pan: false })); fit.observe(host.current!);
    return () => { fit.disconnect(); m.remove(); map.current = null; };
    // The map is made once; what's on it changes below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Nowhere to look from yet: the whole country, once we know it.
  useEffect(() => { if (box && !centre) map.current?.fitBounds([[box.minLat, box.minLng], [box.maxLat, box.maxLng]], { animate: false, paddingBottomRight: [0, map.current.getSize().y * hidden.current] }); }, [box]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const g = group.current; if (!g) return;
    g.clearLayers(); marks.current.clear();
    for (const dot of spots) { const mark = L.marker([dot.lat, dot.lng], { icon: pinIcon(dot.type, dot.name, dot.id === picked), keyboard: false }).on('click', () => pick.current(dot.id)); marks.current.set(dot.id, { mark, dot }); g.addLayer(mark); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots]);
  useEffect(() => {
    marks.current.forEach(({ mark, dot }) => mark.setIcon(pinIcon(dot.type, dot.name, dot.id === picked)));
    const on = picked ? marks.current.get(picked)?.dot : null;
    if (on) look(on, Math.max(map.current?.getZoom() || 15, 15), true);
  }, [picked, spots]); // eslint-disable-line react-hooks/exhaustive-deps
  // Close enough to walk, or as wide as it takes to see the nearest few.
  const near = spots.slice(0, 3); const key = centre ? `${centre.lat.toFixed(4)},${centre.lng.toFixed(4)}:${near.map((s) => s.id).join()}:${turn}` : '';
  useEffect(() => {
    if (!centre || !map.current) return;
    let zoom = 16;
    const m = map.current; const tall = m.getSize().y * (1 - hidden.current) - 80;
    for (; zoom > 9; zoom -= 1) { const at = m.project([centre.lat, centre.lng], zoom); if (near.every((s) => { const p = m.project([s.lat, s.lng], zoom); return Math.abs(p.x - at.x) < m.getSize().x / 2 - 30 && Math.abs(p.y - at.y) < Math.max(40, tall / 2); })) break; }
    look(centre, zoom, turn > 0);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!me || !map.current) return undefined;
    const dot = L.marker([me.lat, me.lng], { icon: L.divIcon({ className: '', html: '<div class="rp-me"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false, zIndexOffset: -100 }).addTo(map.current);
    return () => { dot.remove(); };
  }, [me?.lat, me?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className="rp-map" role="region" aria-label="Map" />;
}

/** A small map with one pin. It doesn't move under a finger that is scrolling the page. */
export function MiniMap({ at, type, name }: { at: Pin; type: string; name: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false }).setView([at.lat, at.lng], 16);
    m.attributionControl.setPrefix(false); tiles().addTo(m); L.marker([at.lat, at.lng], { icon: pinIcon(type, name), interactive: false, keyboard: false }).addTo(m);
    return () => { m.remove(); };
  }, [at.lat, at.lng, type, name]);
  return <div className="rp-minimap" role="img" aria-label={`Map of ${name}`}><div ref={host} className="rp-map" /></div>;
}

/** Where a community is: its edge, or a circle round its middle. No pin, because the taxi stops anywhere in it. */
export function AreaMap({ at, border, name }: { at: Pin; border?: GeoJSON.MultiPolygon | null; name: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false }).setView([at.lat, at.lng], 15);
    const style = { color: '#1456f0', weight: 3, fillColor: '#1456f0', fillOpacity: 0.16, interactive: false };
    m.attributionControl.setPrefix(false); tiles().addTo(m); const area = border ? L.geoJSON(border, { style, interactive: false }) : L.circle([at.lat, at.lng], { ...style, radius: 500 });
    area.addTo(m); m.fitBounds(area.getBounds().pad(0.1), { animate: false });
    return () => { m.remove(); };
  }, [at.lat, at.lng, border]);
  return <div className="rp-minimap tall" role="img" aria-label={`Map of ${name}`}><div ref={host} className="rp-map" /></div>;
}

/** Stops in order, joined by a dashed line: which way it goes, not the exact road. */
export function LineMap({ stops, on, name }: { stops: (Pin & { id: string; name: string })[]; on: Pin | null; name: string }) {
  const host = useRef<HTMLDivElement>(null); const key = JSON.stringify([stops.map((s) => [s.lat, s.lng]), on && [on.lat, on.lng]]);
  useEffect(() => {
    const line = stops.map((s): L.LatLngTuple => [s.lat, s.lng]); const css = getComputedStyle(host.current!); const blue = '#1456f0', white = css.getPropertyValue('--app-surface').trim() || '#fff';
    const m = L.map(host.current!, { zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false }).fitBounds(L.latLngBounds(line).pad(0.18), { animate: false, maxZoom: 16 });
    m.attributionControl.setPrefix(false); tiles().addTo(m);
    L.polyline(line, { color: blue, weight: 4, dashArray: '2 9', interactive: false }).addTo(m);
    for (const s of stops) L.circleMarker([s.lat, s.lng], { radius: 7, color: blue, weight: 4, fillColor: white, fillOpacity: 1, interactive: false }).addTo(m);
    if (on) L.marker([on.lat, on.lng], { icon: pinIcon('bus_stop', name), interactive: false, keyboard: false }).addTo(m);
    return () => { m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, name]);
  return <div className="rp-minimap tall" role="img" aria-label={`Map of ${name}`}><div ref={host} className="rp-map" /></div>;
}

/** The pin stays in the middle and the map moves under it. */
export function PinMap({ start, turn, onMove }: { start: Pin; turn: number; onMove: (at: Pin) => void }) {
  const host = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const say = useRef(onMove); say.current = onMove;
  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: false }).setView([start.lat, start.lng], 18); m.attributionControl.setPrefix(false); m.attributionControl.setPosition('bottomleft'); tiles().addTo(m);
    m.on('moveend', () => { const { lat, lng } = m.getCenter(); say.current({ lat, lng }); }); map.current = m;
    return () => { m.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (turn) map.current?.setView([start.lat, start.lng], 18, { animate: !still() }); }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className="rp-map" aria-label="Map. Move it to place the pin" />;
}

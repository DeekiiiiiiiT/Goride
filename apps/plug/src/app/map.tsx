import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import type { Country, Pin } from './country';
import { streetMap } from '@roam/street-map';
import { lookOf } from './kinds';
import { smallLogo } from './picture';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const plain = (words: string) => words.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const pinHtml = (type: string, name: string, on = false, logo?: string | null) => { const look = lookOf(type), own = logo || null; return `<button type="button" tabindex="-1" aria-label="${plain(name)}" class="rp-pin ${on ? 'on' : ''} ${own ? 'logo' : ''}"><span${own ? '' : ` style="background:var(--${look.tint})"`}><img ${own ? `data-logo="${plain(own)}" data-tint="${look.tint}" data-icon="${look.icon}" ` : ''}src="${own ? plain(smallLogo(own)) : `${import.meta.env.BASE_URL}icons/places/${look.icon}.svg`}" alt=""></span></button>`; };
/** A logo that couldn't load: the picture for the kind shows instead. Nothing is remembered, so the next time it's drawn it tries again. An image's error doesn't bubble, so it's caught on the way down. */
function noLogo(e: Event) {
  const img = e.target as HTMLElement | null; if (!(img instanceof HTMLImageElement) || !img.dataset.logo) return;
  delete img.dataset.logo; img.closest('.rp-pin')?.classList.remove('logo'); img.parentElement!.style.background = `var(--${img.dataset.tint})`; img.src = `${import.meta.env.BASE_URL}icons/places/${img.dataset.icon}.svg`;
}
const pinIcon = (type: string, name: string, on = false) => L.divIcon({ className: '', html: pinHtml(type, name, on), iconSize: [48, 48], iconAnchor: [24, 24] });
type Dot = Pin & { id: string; type: string; name: string; /** The company's. */ logo?: string | null; /** What their car's fuel costs there. */ price?: number | null; label?: string; /** That price is over a week old. */ old?: boolean };
const priceTag = (words: string, old: boolean) => (words ? `<span class="rp-pinprice ${old ? 'old' : ''}">${words}</span>` : '');
const dotIcon = (d: Dot, on: boolean) => L.divIcon({ className: '', html: pinHtml(d.type, d.label ? `${d.name}, ${d.label}` : d.name, on, d.logo) + priceTag(d.label || '', Boolean(d.old)), iconSize: [48, 48], iconAnchor: [24, 24] });
/** Several in one spot. All the same kind: that kind's own picture (one company's: its logo), how many, and the cheapest. Mixed: just how many. */
function manyIcon(dots: Dot[], sign: (n: number) => string) {
  const look = lookOf(dots[0].type), same = dots.every((d) => lookOf(d.type).icon === look.icon), n = dots.length;
  if (!same) return L.divIcon({ className: '', html: `<button type="button" tabindex="-1" class="rp-many" aria-label="${n} places">${n}</button>`, iconSize: [48, 48], iconAnchor: [24, 24] });
  // A fresh price is worth more than an old cheaper one.
  const priced = dots.filter((d) => d.price != null), fresh = priced.filter((d) => !d.old), from = fresh.length ? fresh : priced;
  const words = from.length ? `from ${sign(Math.min(...from.map((d) => d.price!)))}` : '';
  return L.divIcon({ className: '', html: pinHtml(dots[0].type, `${n} places${words ? `, ${words}` : ''}`, false, dots.every((d) => d.logo === dots[0].logo) ? dots[0].logo : null).replace('</button>', `<b class="rp-pincount">${n > 99 ? '99+' : n}</b></button>`) + priceTag(words, from.length > 0 && !fresh.length), iconSize: [48, 48], iconAnchor: [24, 24] });
}
type Group = L.LayerGroup & { refreshClusters: () => void; options: { maxClusterRadius: number } };
/** How close two pins may be before they group. With prices under them they need more room, or one hides another's price. */
const CLOSE = 44, CLOSE_PRICED = 72;

/** `covered` is how much of the map's height the list hides. */
export function NearbyMap({ spots, ready, asked, sign, me, centre, box, picked, onPick, covered, turn, wide, all }: { spots: Dot[]; /** The answer is in. */ ready: boolean; /** What was asked, without where: a new question is a new view. */ asked: string; sign: (n: number) => string; me: Pin | null; centre: Pin | null; box: Country['box'] | null; picked: string | null; onPick: (id: string | null) => void; covered: number; /** Goes up when "My location" is tapped. */ turn: number; /** They chose how far: show all of it, not only the nearest few. */ wide: boolean; /** The view is all of them, not where the person is. */ all: boolean }) {
  const host = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const group = useRef<Group | null>(null); const pick = useRef(onPick); pick.current = onPick;
  const marks = useRef(new Map<string, { mark: L.Marker; dot: Dot; drawn: string }>()); const write = useRef(sign); write.current = sign;
  /** The map moves along with them until they move it themself. */
  const along = useRef(true); const hidden = useRef(covered); hidden.current = covered;
  const look = (at: Pin, zoom: number, slide = false) => {
    const m = map.current; if (!m) return;
    const up = (m.getSize().y * hidden.current) / 2;
    m.setView(m.unproject(m.project([at.lat, at.lng], zoom).add([0, up]), zoom), zoom, { animate: slide && !still() });
  };
  /** A group was tapped: as close as shows every one of them apart, in the part of the map the list and the buttons leave free. */
  const split = (ats: L.LatLng[]) => {
    const m = map.current; if (!m) return; const size = m.getSize(), wide = size.x - 2 * 84, /* Room for half a pin above and below, and for the price under it. */ tall = size.y * (1 - hidden.current) - (group.current?.options.maxClusterRadius === CLOSE_PRICED ? 104 : 60), now = m.getZoom();
    const fits = (zoom: number) => { const b = L.bounds(ats.map((at) => m.project(at, zoom))), s = b.getSize(); return s.x <= wide && s.y <= Math.max(44, tall); };
    let zoom = 17; while (zoom > now + 1 && !fits(zoom)) zoom -= 1;
    const middle = m.unproject(L.bounds(ats.map((at) => m.project(at, zoom))).getCenter(), zoom); look(middle, Math.max(zoom, now), true);
  };
  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: false, attributionControl: true }); m.attributionControl.setPrefix(false); m.attributionControl.setPosition('topright');
    if (box) m.fitBounds([[box.minLat, box.minLng], [box.maxLat, box.maxLng]], { animate: false }); else m.setView([15, 0], 1);
    streetMap().addTo(m); m.on('click', () => pick.current(null)); map.current = m;
    const free = () => { along.current = false; }; m.on('dragstart', free); const fingers = (e: TouchEvent) => { if (e.touches.length > 1) free(); }; const el = host.current!; el.addEventListener('touchstart', fingers, { passive: true }); el.addEventListener('wheel', free, { passive: true }); el.addEventListener('error', noLogo, true);
    const many = L as typeof L & { markerClusterGroup: (o: object) => Group };
    group.current = many.markerClusterGroup({ showCoverageOnHover: false, zoomToBoundsOnClick: false, maxClusterRadius: CLOSE, disableClusteringAtZoom: 17, animate: !still(), iconCreateFunction: (c: { getAllChildMarkers: () => (L.Marker & { dot: Dot })[] }) => manyIcon(c.getAllChildMarkers().map((x) => x.dot), write.current) }).addTo(m);
    group.current.on('clusterclick', (e) => { free(); split((e as unknown as { layer: { getAllChildMarkers: () => L.Marker[] } }).layer.getAllChildMarkers().map((x) => x.getLatLng())); });
    const fit = new ResizeObserver(() => m.invalidateSize({ pan: false })); fit.observe(host.current!);
    return () => { fit.disconnect(); el.removeEventListener('touchstart', fingers); el.removeEventListener('wheel', free); el.removeEventListener('error', noLogo, true); m.remove(); map.current = null; };
    // The map is made once; what's on it changes below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Nowhere to look from yet: the whole country, once we know it.
  useEffect(() => { if (box && !centre && !all) map.current?.fitBounds([[box.minLat, box.minLng], [box.maxLat, box.maxLng]], { animate: false, paddingBottomRight: [0, map.current.getSize().y * hidden.current] }); }, [box]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const g = group.current; if (!g) return;
    // Only what changed is touched, so a pin never blinks while they drive.
    const room = spots.some((d) => d.label) ? CLOSE_PRICED : CLOSE;
    if (spots.length && g.options.maxClusterRadius !== room) { g.options.maxClusterRadius = room; g.clearLayers(); marks.current.clear(); }
    const now = new Map(spots.map((d) => [d.id, d])); let priced = false;
    marks.current.forEach(({ mark, dot }, id) => { const d = now.get(id); if (!d || d.lat !== dot.lat || d.lng !== dot.lng) { g.removeLayer(mark); marks.current.delete(id); } });
    for (const dot of spots) {
      const drawn = JSON.stringify([dot.type, dot.logo, dot.name, dot.label, dot.old, dot.id === picked]), had = marks.current.get(dot.id);
      if (had?.drawn === drawn) continue;
      if (had) { if (had.dot.label !== dot.label || had.dot.old !== dot.old || had.dot.logo !== dot.logo) priced = true; Object.assign(had.mark, { dot }); had.mark.setIcon(dotIcon(dot, dot.id === picked)); marks.current.set(dot.id, { mark: had.mark, dot, drawn }); continue; }
      const mark = Object.assign(L.marker([dot.lat, dot.lng], { icon: dotIcon(dot, dot.id === picked), keyboard: false }), { dot }).on('click', () => pick.current(dot.id));
      marks.current.set(dot.id, { mark, dot, drawn }); g.addLayer(mark);
    }
    if (priced) g.refreshClusters();
  }, [spots, picked]);
  const shown = Boolean(picked && spots.some((s) => s.id === picked));
  useEffect(() => {
    const on = shown && picked ? marks.current.get(picked)?.dot : null;
    if (on) { along.current = false; look(on, Math.max(map.current?.getZoom() || 15, 15), true); }
  }, [picked, shown]); // eslint-disable-line react-hooks/exhaustive-deps -- only when what is picked changes, not each time the pins do
  // Close enough to walk, or as wide as it takes to see the nearest few.
  const near = all ? [] : wide ? spots : spots.slice(0, 3); const answered = useRef(''); if (ready) answered.current = asked;
  // Once it's been answered, an answer that comes later is not a new view.
  const key = centre || all ? `${asked}:${answered.current === asked}:${turn}` : ''; const fitted = useRef<Pin | null>(null), turned = useRef(turn);
  useEffect(() => {
    // "My location" was tapped just now, not some time before.
    const mine = turn !== turned.current; turned.current = turn;
    if (all && map.current && !(centre && mine)) {
      along.current = false; fitted.current = centre; const size = map.current.getSize();
      if (spots.length && !shown) map.current.fitBounds(L.latLngBounds(spots.map((s) => [s.lat, s.lng])), { animate: false, maxZoom: 15, paddingTopLeft: [48, 40], paddingBottomRight: [84, size.y * hidden.current + 60] });
      return;
    }
    if (!centre || !map.current) return;
    along.current = !shown; fitted.current = centre;
    let zoom = 16;
    const m = map.current; const tall = m.getSize().y * (1 - hidden.current) - 80;
    for (; zoom > 9; zoom -= 1) { const at = m.project([centre.lat, centre.lng], zoom); if (near.every((s) => { const p = m.project([s.lat, s.lng], zoom); return Math.abs(p.x - at.x) < m.getSize().x / 2 - 30 && Math.abs(p.y - at.y) < Math.max(40, tall / 2); })) break; }
    look(centre, zoom, mine);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // They moved: the map goes along, as close in as it was.
  useEffect(() => {
    if (!centre || !map.current || fitted.current === centre) return;
    if (along.current) look(centre, map.current.getZoom(), true);
  }, [centre?.lat, centre?.lng]); // eslint-disable-line react-hooks/exhaustive-deps -- only when they move
  const dot = useRef<L.Marker | null>(null);
  useEffect(() => {
    if (!map.current) return;
    if (!me) { dot.current?.remove(); dot.current = null; return; }
    if (dot.current) { dot.current.setLatLng([me.lat, me.lng]); return; }
    dot.current = L.marker([me.lat, me.lng], { icon: L.divIcon({ className: '', html: '<div class="rp-me"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false, zIndexOffset: -100 }).addTo(map.current);
  }, [me?.lat, me?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className="rp-map" role="region" aria-label="Map" />;
}

/** A small map with one pin. It doesn't move under a finger that is scrolling the page. */
export function MiniMap({ at, type, name }: { at: Pin; type: string; name: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false }).setView([at.lat, at.lng], 16);
    m.attributionControl.setPrefix(false); streetMap().addTo(m); L.marker([at.lat, at.lng], { icon: pinIcon(type, name), interactive: false, keyboard: false }).addTo(m);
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
    m.attributionControl.setPrefix(false); streetMap().addTo(m); const area = border ? L.geoJSON(border, { style, interactive: false }) : L.circle([at.lat, at.lng], { ...style, radius: 500 });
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
    m.attributionControl.setPrefix(false); streetMap().addTo(m);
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
    const m = L.map(host.current!, { zoomControl: false }).setView([start.lat, start.lng], 18); m.attributionControl.setPrefix(false); m.attributionControl.setPosition('bottomleft'); streetMap().addTo(m);
    m.on('moveend', () => { const { lat, lng } = m.getCenter(); say.current({ lat, lng }); }); map.current = m;
    return () => { m.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (turn) map.current?.setView([start.lat, start.lng], 18, { animate: !still() }); }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className="rp-map" aria-label="Map. Move it to place the pin" />;
}

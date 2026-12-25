import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Button, Notice } from './kit';

const ISLAND = L.latLng(18.11, -77.3); const COAST = L.latLngBounds([17.7, -78.4], [18.55, -76.15]);
const inJamaica = (lat: number, lng: number) => lat >= 17.6 && lat <= 18.6 && lng >= -78.5 && lng <= -76;
const icon = L.divIcon({ className: '', html: '<div class="shop-pin"><span class="icon">location_on</span></div>', iconSize: [44, 44], iconAnchor: [22, 22] });

/** One shop on a real map. No pin yet (null): the whole island. With `onMove` the pin can be dragged, or put down with a tap. */
export function ShopMap({ lat, lng, onMove, height = 200, label, zoom = 15, others }: { lat: number | null; lng: number | null; onMove?: (lat: number, lng: number) => void; height?: number; label: string; zoom?: number; /** Other places to see beside it. */ others?: { lat: number; lng: number; name: string }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(); const pin = useRef<L.Marker>();
  const move = useRef(onMove); move.current = onMove;
  const editable = !!onMove;
  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { center: lat === null || lng === null ? ISLAND : [lat, lng], zoom: lat === null ? 8 : zoom, scrollWheelZoom: false, dragging: editable, zoomControl: false, doubleClickZoom: editable, touchZoom: editable, keyboard: editable, minZoom: 7 });
    if (lat === null) m.fitBounds(COAST, { animate: false });
    if (editable) L.control.zoom({ position: 'bottomright' }).addTo(m);
    m.attributionControl.setPosition('bottomleft').setPrefix(false);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(m);
    const p = L.marker(lat === null || lng === null ? ISLAND : [lat, lng], { icon, draggable: editable, keyboard: false, alt: label }); if (lat !== null) p.addTo(m);
    for (const o of others ?? []) { const name = document.createElement('span'); name.textContent = o.name; L.circleMarker([o.lat, o.lng], { radius: 8, weight: 3, color: '#f59e0b', fillColor: '#111827', fillOpacity: 1 }).bindTooltip(name, { permanent: true, direction: 'top', offset: [0, -8] }).addTo(m); }
    if (others?.length && lat !== null && lng !== null) m.fitBounds(L.latLngBounds([[lat, lng], ...others.map((o): [number, number] => [o.lat, o.lng])]).pad(0.4), { maxZoom: zoom, animate: false });
    const put = (at: L.LatLng) => { if (!inJamaica(at.lat, at.lng)) { p.setLatLng(last); return; } last = at; p.setLatLng(at).addTo(m); move.current?.(at.lat, at.lng); };
    let last = p.getLatLng();
    p.on('dragend', () => put(p.getLatLng()));
    if (editable) m.on('click', (e) => put(e.latlng));
    map.current = m; pin.current = p;
    const size = new ResizeObserver(() => m.invalidateSize()); size.observe(box.current);
    return () => { size.disconnect(); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable, JSON.stringify(others)]);
  useEffect(() => { if (lat === null || lng === null || !map.current) return; pin.current?.setLatLng([lat, lng]).addTo(map.current); if (map.current.getZoom() < 13 || !map.current.getBounds().contains([lat, lng])) map.current.setView([lat, lng], 16); }, [lat, lng]);
  return <div ref={box} role="group" aria-label={label} className="w-full overflow-hidden rounded-xl border border-line" style={{ height }} />;
}

export function UseMyLocation({ onFound }: { onFound: (lat: number, lng: number) => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const ask = () => {
    setError('');
    if (!navigator.geolocation) { setError("This device can't share its location. Tap the map instead."); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!here.current) return;
      setBusy(false);
      if (inJamaica(coords.latitude, coords.longitude)) onFound(coords.latitude, coords.longitude); else setError("You're not in Jamaica right now. Tap the map instead.");
    }, () => { setBusy(false); setError('Location is off for this site. Tap the map instead.'); }, { enableHighAccuracy: true, timeout: 15000 });
  };
  return <><Button icon="my_location" busy={busy} onClick={ask} className="w-full">Use my location</Button>{error ? <Notice>{error}</Notice> : null}</>;
}

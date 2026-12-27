import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const icon = L.divIcon({ className: '', html: '<div class="shop-pin"><span class="icon">location_on</span></div>', iconSize: [44, 44], iconAnchor: [22, 22] });
export type Spot = { lat: number; lng: number; name: string };
/** One shop on the real map, with what's near it. `move`: it can be dragged and zoomed. */
export function ShopMap({ lat, lng, label, others, move, className, zoom = 15 }: { lat: number; lng: number; label: string; others?: Spot[]; move?: boolean; className?: string; zoom?: number }) {
  const box = useRef<HTMLDivElement>(null); const near = JSON.stringify(others ?? []);
  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { center: [lat, lng], zoom, scrollWheelZoom: false, dragging: !!move, zoomControl: false, doubleClickZoom: !!move, touchZoom: !!move, keyboard: !!move });
    if (move) L.control.zoom({ position: 'topright' }).addTo(m);
    m.attributionControl.setPosition('bottomleft').setPrefix(false);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(m);
    L.marker([lat, lng], { icon, keyboard: false, alt: label, interactive: false, zIndexOffset: 1000 }).addTo(m);
    const spots = JSON.parse(near) as Spot[];
    // Names stand above their dot, one side each, so two close shops stay readable.
    spots.forEach((o, i) => { const name = document.createElement('span'); name.textContent = o.name; L.circleMarker([o.lat, o.lng], { radius: 9, weight: 3, color: '#1f1b63', fillColor: '#ffd21f', fillOpacity: 1 }).bindTooltip(name, { permanent: true, direction: (['top', 'bottom', 'left', 'right'] as const)[i % 4], offset: [[0, -10], [0, 10], [-10, 0], [10, 0]][i % 4] as [number, number] }).addTo(m); });
    if (spots.length) m.fitBounds(L.latLngBounds([[lat, lng], ...spots.map((o): [number, number] => [o.lat, o.lng])]).pad(0.5), { maxZoom: 18, animate: false });
    const size = new ResizeObserver(() => m.invalidateSize()); size.observe(box.current);
    return () => { size.disconnect(); m.remove(); };
  }, [lat, lng, near, move, zoom, label]);
  return <div ref={box} role="group" aria-label={label} className={className ?? 'h-[180px] w-full'} />;
}

/**
 * A street map (Leaflet + OpenStreetMap) with one car marker: near-black with a pulsing ring when Online,
 * grey otherwise, and a small white plate label above it.
 */
import React, { useEffect, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}

function carIcon(label: string, live: boolean): L.DivIcon {
  const ring = live
    ? '<span class="absolute animate-ping h-12 w-12 rounded-full bg-black/20"></span>'
    : '';
  const fill = live ? 'bg-[#030213]' : 'bg-slate-500';
  return L.divIcon({
    className: '',
    iconSize: [120, 76],
    iconAnchor: [60, 56],
    html: `<div class="flex flex-col items-center">
      <div class="mb-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium tabular-nums text-slate-900 shadow-sm">${escapeHtml(label)}</div>
      <div class="relative flex items-center justify-center">${ring}
        <div class="relative flex h-10 w-10 items-center justify-center rounded-full border-2 border-white text-white shadow-md ${fill}">
          <span class="material-symbols-outlined text-[20px]">directions_car</span>
        </div>
      </div>
    </div>`,
  });
}

export function VehicleLocationMap({
  lat,
  lng,
  label,
  live,
  zoom = 15,
  showZoom = false,
  className = 'h-[360px]',
}: {
  lat: number;
  lng: number;
  label: string;
  live: boolean;
  zoom?: number;
  showZoom?: boolean;
  className?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!boxRef.current || mapRef.current) return;
    const map = L.map(boxRef.current, { zoomControl: showZoom, attributionControl: true }).setView([lat, lng], zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // The map is made once; position changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (markerRef.current) markerRef.current.remove();
    markerRef.current = L.marker([lat, lng], { icon: carIcon(label, live), keyboard: false }).addTo(map);
    map.setView([lat, lng], map.getZoom() || zoom);
  }, [lat, lng, label, live, zoom]);

  return (
    <div
      ref={boxRef}
      role="img"
      aria-label={`Map showing ${label}`}
      className={`relative z-0 w-full overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low ${className}`}
    />
  );
}

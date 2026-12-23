import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import { publicGet } from '../api';
import { writeStationCache } from '../offline';
import { getPlugRuntime } from '../shell/click';
import { sortedChips, type PlugChip } from './plugChips';
import { readPumpQuote, type JaaPrices } from './pumpPrice';

type Station = { id: string; name: string; brand?: string; lat: number; lng: number; prices?: Record<string, unknown>; jaa_prices?: JaaPrices };
type Place = { id: string; name: string; kind: string; lat: number; lng: number };

function pinPrice(prices: Record<string, unknown> | undefined, grade: string, jaa?: JaaPrices): string {
  const value = readPumpQuote(prices, grade, jaa).price;
  return value == null ? '' : String(Math.round(value));
}

function pinColor(name: string, brand?: string): string {
  const blob = `${brand || ''} ${name}`.toLowerCase();
  if (blob.includes('rubis')) return '#c8102e';
  if (blob.includes('total')) return '#d1001c';
  if (blob.includes('texaco')) return '#e10600';
  if (blob.includes('fesco')) return '#c8960c';
  if (blob.includes('petcom')) return '#0b7a3b';
  if (blob.includes('unipet')) return '#1d4e89';
  return '#a33900';
}

function listenRecenter(map: L.Map, zoom: number) {
  const recenter = () => {
    const lat = Number(sessionStorage.getItem('plug-lat'));
    const lng = Number(sessionStorage.getItem('plug-lng'));
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      map.setView([lat, lng], zoom);
      return;
    }
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      sessionStorage.setItem('plug-lat', String(pos.coords.latitude));
      sessionStorage.setItem('plug-lng', String(pos.coords.longitude));
      map.setView([pos.coords.latitude, pos.coords.longitude], zoom);
    });
  };
  window.addEventListener('plug-recenter', recenter);
  return () => window.removeEventListener('plug-recenter', recenter);
}

export function ExploreMap() {
  const node = useRef<HTMLDivElement>(null);
  const [grade, setGrade] = useState(sessionStorage.getItem('plug-grade') || 'e10_87');
  const [chip, setChip] = useState(sessionStorage.getItem('plug-chip') || '');
  const [stations, setStations] = useState<Station[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [icons, setIcons] = useState<Record<string, string>>({});

  useEffect(() => {
    const load = () => {
      setGrade(sessionStorage.getItem('plug-grade') || 'e10_87');
      const next = sessionStorage.getItem('plug-chip') || '';
      setChip(next);
      if (!next || next === 'fuel') {
        void publicGet<{ stations: Station[] }>('/stations')
          .then((body) => {
            const rows = body.stations || [];
            writeStationCache(rows);
            setStations(rows);
          })
          .catch(() => setStations([]));
      } else setStations([]);
      const placePath = !next ? '/places' : `/places?kind=${encodeURIComponent(next === 'fuel' ? 'fuel' : next)}`;
      void publicGet<{ places: Place[] }>(placePath).then((body) => setPlaces(body.places || [])).catch(() => setPlaces([]));
      void publicGet<{ plugChips?: PlugChip[] }>('/places/taxonomy').then((body) => {
        const nextIcons: Record<string, string> = {};
        for (const row of sortedChips(body.plugChips)) nextIcons[row.chip] = row.icon;
        setIcons(nextIcons);
      }).catch(() => setIcons({}));
    };
    load();
    window.addEventListener('plug-refresh', load);
    return () => window.removeEventListener('plug-refresh', load);
  }, []);

  useEffect(() => {
    const host = node.current;
    if (!host) return;
    const map = L.map(host, { zoomControl: false, attributionControl: true }).setView([18.0128, -76.7967], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    const leaflet = L as typeof L & {
      markerClusterGroup: (options: {
        showCoverageOnHover: boolean;
        maxClusterRadius: number;
        disableClusteringAtZoom: number;
        spiderfyOnMaxZoom: boolean;
        iconCreateFunction: (cluster: { getChildCount: () => number }) => L.DivIcon;
      }) => L.LayerGroup;
    };
    const group = leaflet.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 56,
      disableClusteringAtZoom: 17,
      spiderfyOnMaxZoom: true,
      iconCreateFunction: (cluster) => L.divIcon({
        className: '',
        html: `<span style="display:flex;width:44px;height:44px;border-radius:999px;background:#a33900;color:#fff;align-items:center;justify-content:center;font:700 13px Inter,sans-serif;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.28)">${cluster.getChildCount()}</span>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      }),
    });
    stations.filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lng)).forEach((row) => {
      const price = pinPrice(row.prices, grade, row.jaa_prices);
      const color = pinColor(row.name, row.brand);
      const label = row.name.replace(/[<>&"]/g, '');
      const icon = L.divIcon({
        className: '',
        html: `<button type="button" aria-label="${label}" data-station-id="${row.id}" data-live-name="${label}" data-live-row="station" style="width:44px;height:44px;border:2px solid #fff;border-radius:999px;background:${color};color:#fff;padding:0;font:700 11px Inter,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.28)">${price}</button>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
      L.marker([row.lat, row.lng], { icon }).on('click', () => {
        sessionStorage.setItem('plug-station', row.id);
        getPlugRuntime().go(`/stations/${row.id}`);
      }).addTo(group);
    });
    places.filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lng)).forEach((row) => {
      const label = row.name.replace(/[<>&"]/g, '');
      const iconName = icons[row.kind] || 'place';
      const icon = L.divIcon({
        className: '',
        html: `<button type="button" aria-label="${label}" style="width:44px;height:44px;border:2px solid #fff;border-radius:999px;background:#1e1b17;color:#fff;padding:0;box-shadow:0 2px 8px rgba(0,0,0,.28)"><span class="material-symbols-outlined" style="font-size:22px;line-height:40px">${iconName}</span></button>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
      L.marker([row.lat, row.lng], { icon }).on('click', () => {
        getPlugRuntime().go(`/places/${row.id}`);
      }).addTo(group);
    });
    group.addTo(map);
    const stopRecenter = listenRecenter(map, map.getZoom());
    return () => {
      stopRecenter();
      group.remove();
      map.remove();
    };
  }, [stations, places, grade, chip, icons]);

  return <div ref={node} className="absolute inset-0 z-0" />;
}

export function PinMap() {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = node.current;
    if (!host) return;
    const startLat = Number(sessionStorage.getItem('plug-pin-lat') || sessionStorage.getItem('plug-lat') || 18.017);
    const startLng = Number(sessionStorage.getItem('plug-pin-lng') || sessionStorage.getItem('plug-lng') || -76.8);
    const map = L.map(host, { zoomControl: false }).setView([startLat, startLng], 17);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    const save = () => {
      const center = map.getCenter();
      sessionStorage.setItem('plug-pin-lat', String(center.lat));
      sessionStorage.setItem('plug-pin-lng', String(center.lng));
    };
    map.on('moveend', save);
    save();
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          sessionStorage.setItem('plug-accuracy', String(pos.coords.accuracy));
          sessionStorage.setItem('plug-lat', String(pos.coords.latitude));
          sessionStorage.setItem('plug-lng', String(pos.coords.longitude));
          sessionStorage.setItem('plug-pin-lat', String(pos.coords.latitude));
          sessionStorage.setItem('plug-pin-lng', String(pos.coords.longitude));
          map.setView([pos.coords.latitude, pos.coords.longitude], 17);
        },
        () => sessionStorage.setItem('plug-accuracy', '999'),
        { enableHighAccuracy: true },
      );
    }
    const stopRecenter = listenRecenter(map, 17);
    return () => {
      stopRecenter();
      map.remove();
    };
  }, []);
  return <div ref={node} className="absolute inset-0 z-0" />;
}

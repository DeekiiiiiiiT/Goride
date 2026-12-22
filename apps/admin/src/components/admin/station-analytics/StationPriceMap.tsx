// Map (plan §5.7): every station in the filters, coloured from cheaper (teal) to dearer (red) by price fifth.
// Square = verified, round = pending, hollow = no price, stripes = may be outdated. Tap a dot, then "Open price".
import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { formatJmdPerLitre, formatWhen } from "./stationAnalyticsFormat";
import type { StationRow } from "./stationAnalyticsApi";

/** Cheapest fifth → dearest fifth. */
const SHADES = ["#0f766e", "#14b8a6", "#94a3b8", "#f97316", "#be123c"];

function quintile(price: number, prices: number[]): number {
  if (prices.length < 2) return 2;
  const sorted = [...prices].sort((a, b) => a - b);
  const index = sorted.findIndex((value) => value >= price);
  return Math.min(4, Math.floor((Math.max(index, 0) / sorted.length) * 5));
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);

export function StationPriceMap({
  stations,
  onOpen,
  onFixPins,
}: {
  stations: StationRow[];
  onOpen: (placeId: string) => void;
  onFixPins: () => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const prices = useMemo(
    () => stations.map((station) => station.price).filter((price): price is number => price != null),
    [stations],
  );
  const unchecked = stations.filter((station) => station.pinState === "unchecked").length;
  const mapped = stations.filter((station) => station.lat != null && station.lng != null).length;

  useEffect(() => {
    if (!host.current || mapRef.current) return;
    const dark = document.documentElement.classList.contains("dark");
    const map = L.map(host.current, { zoomControl: true, scrollWheelZoom: false }).setView([18.1, -77.3], 8);
    L.tileLayer(
      dark
        ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      { attribution: "&copy; OpenStreetMap" },
    ).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    stations.forEach((station) => {
      if (station.lat == null || station.lng == null) return;
      bounds.push([station.lat, station.lng]);
      const verified = station.status === "verified";
      const priced = station.price != null;
      const shade = priced ? SHADES[quintile(station.price as number, prices)] : "transparent";
      const size = verified ? 12 : 11;
      const name = escapeHtml(station.name);
      const icon = L.divIcon({
        className: "",
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<span title="${name}" style="display:block;width:${size}px;height:${size}px;background:${shade};border:2px solid ${priced ? "#ffffff" : "#94a3b8"};box-shadow:0 0 0 1px rgba(11,31,42,0.35);border-radius:${verified ? "2px" : "99px"};${station.outdated ? "background-image:repeating-linear-gradient(45deg,#d97706,#d97706 1px,transparent 1px,transparent 3px);" : ""}"></span>`,
      });
      const marker = L.marker([station.lat, station.lng], { icon, title: station.name });
      const age = formatWhen(station.lastReportAt);
      marker.bindPopup(`
        <strong>${name}</strong><br/>
        ${escapeHtml(station.brand || "No brand set")} · ${escapeHtml(station.parish || "Parish unknown")}<br/>
        ${priced ? formatJmdPerLitre(station.price) : "No price"}
        ${station.outdated ? " · May be outdated" : ""}<br/>
        ${station.reportCount ?? 0} reports · ${age.relative}
        <br/><button type="button" class="an-popup-btn" data-open="${escapeHtml(station.placeId)}">Open price</button>
      `);
      marker.on("popupopen", () => {
        const button = map.getContainer().querySelector(`[data-open="${CSS.escape(station.placeId)}"]`);
        button?.addEventListener("click", () => onOpen(station.placeId), { once: true });
      });
      marker.addTo(layer);
    });
    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), { padding: [16, 16], maxZoom: 12 });
    else if (bounds.length === 1) map.setView(bounds[0], 12);
  }, [stations, prices, onOpen]);

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-map-title">
      <header className="an-panel-head">
        <h2 id="an-map-title" className="an-panel-title">
          Map
        </h2>
        <span className="an-legend" aria-label="Colours: cheaper to dearer">
          <span>
            <i className="an-dot" style={{ background: SHADES[0] }} /> Cheaper
          </span>
          <span>
            <i className="an-dot" style={{ background: SHADES[4] }} /> Dearer
          </span>
          <span className="max-md:hidden">
            <i className="an-dot an-dot-hollow" /> No price
          </span>
        </span>
      </header>
      <div className="an-map-wrap">
        <div ref={host} className="an-map" role="img" aria-label={`Map of ${mapped} stations`} />
        <span className="an-map-chip">
          Jamaica · {mapped} {mapped === 1 ? "station" : "stations"} mapped
        </span>
      </div>
      {unchecked > 0 ? (
        <div className="an-fixline">
          <span>
            <span className="fd-num font-bold">{unchecked}</span> of {stations.length} pins not checked
          </span>
          <button type="button" className="fd-btn fd-btn-ghost an-btn-sm" onClick={onFixPins}>
            Open
          </button>
        </div>
      ) : null}
      <p className="an-foot max-md:hidden">Square = verified · round = pending · stripes = may be outdated</p>
    </section>
  );
}

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { NearbyStation } from "./stationChecksApi";

/** The fill spot (orange, with its spread) and stations within 1 km (green verified, amber pending). Picking a station highlights it. */
export function CheckMap({
  lat,
  lng,
  spreadM,
  nearby,
  selectedId,
  onPick,
}: {
  lat: number | null;
  lng: number | null;
  spreadM: number | null;
  nearby: NearbyStation[];
  selectedId?: string | null;
  onPick?: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!host.current || mapRef.current) return;
    const start: [number, number] = lat != null && lng != null ? [lat, lng] : [18.1, -77.3];
    const map = L.map(host.current, { zoomControl: true, attributionControl: true }).setView(start, lat != null ? 16 : 9);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap" }).addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const points: L.LatLngExpression[] = [];
    if (lat != null && lng != null) {
      if (spreadM && spreadM > 5) L.circle([lat, lng], { radius: spreadM, color: "#c2410c", weight: 1, fillOpacity: 0.08 }).addTo(layer);
      L.circleMarker([lat, lng], { radius: 9, color: "#ffffff", weight: 3, fillColor: "#c2410c", fillOpacity: 1 })
        .bindTooltip("Fill spot")
        .addTo(layer);
      points.push([lat, lng]);
    }
    for (const s of nearby) {
      const picked = s.id === selectedId;
      const colour = s.status === "verified" ? "#047857" : "#a16207";
      if (s.fenceM && picked) L.circle([s.lat, s.lng], { radius: s.fenceM, color: colour, weight: 1, dashArray: "4 4", fillOpacity: 0.05 }).addTo(layer);
      const m = L.circleMarker([s.lat, s.lng], { radius: picked ? 10 : 7, color: picked ? "#0d1f26" : "#ffffff", weight: 2, fillColor: colour, fillOpacity: 1 })
        .bindTooltip(`${s.name} · ${Math.round(s.distanceM)} m`)
        .addTo(layer);
      if (onPick) m.on("click", () => onPick(s.id));
      points.push([s.lat, s.lng]);
    }
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 17 });
    setTimeout(() => map.invalidateSize(), 0);
  }, [lat, lng, spreadM, nearby, selectedId, onPick]);

  return <div ref={host} className="fd-map" role="img" aria-label="Map of the fill spot and nearby stations" />;
}

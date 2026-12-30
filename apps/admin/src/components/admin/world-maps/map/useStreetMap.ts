import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { loadPartnerMapsApi } from "@roam/geo-ui";
import { streetMap } from "@roam/street-map";

export const JAMAICA = L.latLngBounds([17.68, -78.4], [18.55, -76.16]);

/** The section's street map. Satellite puts Google's picture underneath and keeps it lined up; drawing stays the same. `ownNames`: the page writes the area names itself, so the map leaves its own out. */
export function useStreetMap({ satellite = false, ownNames = false } = {}) {
  const box = useRef<HTMLDivElement>(null);
  const streets = useRef<L.GridLayer | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [noSatellite, setNoSatellite] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const next = L.map(box.current, { zoomControl: false, zoomDelta: 1, zoomSnap: 0.25, minZoom: 6.5, maxZoom: 19 });
    next.fitBounds(JAMAICA, { animate: false });
    streets.current = streetMap({ light: true, places: !ownNames }).addTo(next);
    next.attributionControl.setPrefix(false);
    const watch = new ResizeObserver(() => next.invalidateSize());
    watch.observe(box.current);
    setMap(next);
    return () => { watch.disconnect(); next.remove(); setMap(null); };
  }, [ownNames]);

  useEffect(() => {
    if (!map || !satellite) return;
    setNoSatellite(false);
    let off = false;
    let google_: google.maps.Map | null = null;
    const host = document.createElement("div");
    host.className = "pm-satellite";
    const spot = () => { const c = map.getCenter(); return { center: { lat: c.lat, lng: c.lng }, zoom: map.getZoom() }; };
    const follow = () => google_?.moveCamera(spot());
    map.getContainer().prepend(host);
    loadPartnerMapsApi().then(() => {
      if (off) return;
      map.options.zoomSnap = 1;
      map.setZoom(Math.round(map.getZoom()), { animate: false });
      google_ = new google.maps.Map(host, { ...spot(), mapTypeId: "hybrid", disableDefaultUI: true, gestureHandling: "none", keyboardShortcuts: false });
      streets.current?.remove();
      map.on("move zoom", follow);
    }).catch(() => { if (!off) setNoSatellite(true); });
    return () => {
      off = true;
      map.options.zoomSnap = 0.25;
      map.off("move zoom", follow);
      host.remove();
      // The map itself may already be gone when the page closes.
      if (map.getContainer().isConnected) streets.current?.addTo(map);
    };
  }, [map, satellite]);

  return { box, map, noSatellite };
}

/** Text and pictures go in as elements, never as HTML, so a name can't break the page. */
export function mapText(text: string, className: string): HTMLElement {
  const face = document.createElement("span");
  face.className = className;
  face.textContent = text;
  return face;
}

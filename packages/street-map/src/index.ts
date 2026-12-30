import type L from 'leaflet';
import { leafletLayer } from 'protomaps-leaflet';
import './fonts.css';
import { lookFor } from './look';
import { onMissed, streetView } from './source';

/** Where the credit leads. Every app that uses this map also has a "Map data" line with it: that is what lets the credit leave the map. */
export const MAP_LICENCE = 'https://www.openstreetmap.org/copyright';
const CREDIT = `&copy; <a href="${MAP_LICENCE}" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>`;
type Drawn = L.GridLayer & ReturnType<typeof lookFor> & { _map: L.Map; views: Map<string, unknown>; clearLayout(): void; rerenderTiles(): void };

const SEEN_FOR = 5000;
let credited = false;
const leaving = new Set<() => void>();
/** The licence's rule: the credit is in sight for five seconds, or until someone uses the map. Then it leaves every map until the app is opened again. */
function brief(map: L.Map): () => void {
  const el = map.attributionControl?.getContainer(); if (!el) return () => undefined;
  const box = map.getContainer(), go = () => el.classList.add('gone'), uses = ['pointerdown', 'wheel', 'keydown'] as const;
  el.classList.add('street-credit'); if (credited) { go(); return () => undefined; }
  let timer = 0, inSight = false;
  const done = () => { credited = true; leaving.forEach((f) => f()); };
  const used = (e: Event) => { if (inSight && !el.contains(e.target as Node)) done(); };
  // A small map can start below the fold: the five seconds begin when the credit is really on the screen.
  const eye = new IntersectionObserver((all) => { inSight = all[all.length - 1].isIntersecting; window.clearTimeout(timer); if (inSight) timer = window.setTimeout(done, SEEN_FOR); }, { threshold: 0.9 });
  const stop = () => { eye.disconnect(); window.clearTimeout(timer); leaving.delete(end); uses.forEach((u) => box.removeEventListener(u, used, true)); };
  const end = () => { go(); stop(); };
  leaving.add(end); eye.observe(el); uses.forEach((u) => box.addEventListener(u, used, { capture: true, passive: true }));
  return stop;
}

/** The map background, shared by every Roam app: put it on a Leaflet map in place of a tile layer. If it can't be read it stays plain and tries again: the pins don't need it. `light`: stays light in dark mode, for screens whose own lines are made for a light map. `places: false`: no town and area names, for screens that write their own. */
export function streetMap({ light = false, places = true }: { light?: boolean; places?: boolean } = {}): L.GridLayer {
  const isDark = () => !light && document.documentElement.classList.contains('dark'), look = () => lookFor(isDark(), places);
  // Names wait for their font. If it never comes, the phone's own is used.
  const font = (f: string) => document.fonts.load(f).catch(() => []).then(() => ({ status: 'fulfilled', reason: new Error() }));
  const layer = leafletLayer({
    ...look(), url: 'unused.pmtiles', attribution: CREDIT, maxZoom: 19,
    // Sharper than 2 can't be seen on a map, and costs a cheap phone more than twice the memory.
    devicePixelRatio: Math.min(2, window.devicePixelRatio || 1),
    tasks: [font("600 13px 'Inter'"), font("700 13px 'Outfit'")],
  }) as unknown as Drawn;
  layer.views = new Map([['', streetView()]]);

  let dark = isDark(), timer = 0, tries = 0;
  const again = () => { window.clearTimeout(timer); timer = 0; layer.rerenderTiles(); };
  const online = () => { tries = 0; again(); };
  const missed = () => { if (!timer) { timer = window.setTimeout(again, Math.min(60_000, 4000 * 2 ** tries)); tries += 1; } };
  // Someone looking at a new street shouldn't sit out the long wait that built up on an old one.
  const moved = () => { if (tries < 2) return; tries = 0; if (timer) { window.clearTimeout(timer); timer = 0; missed(); } };
  let on: L.Map | null = null;
  const turned = new MutationObserver(() => { if (dark === isDark()) return; dark = isDark(); Object.assign(layer, look()); layer.clearLayout(); layer.rerenderTiles(); });
  let off = () => undefined as void, uncredit = () => undefined as void;
  layer.on('add', () => { off = onMissed(missed); on = layer._map; on.on('moveend', moved); uncredit = brief(on); window.addEventListener('online', online); turned.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); });
  layer.on('remove', () => { off(); uncredit(); on?.off('moveend', moved); window.clearTimeout(timer); timer = 0; window.removeEventListener('online', online); turned.disconnect(); });
  return layer;
}

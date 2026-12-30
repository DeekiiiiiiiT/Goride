import type L from 'leaflet';
import { leafletLayer } from 'protomaps-leaflet';
import './fonts.css';
import { lookFor } from './look';
import { onMissed, streetView } from './source';

const CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
const isDark = () => document.documentElement.classList.contains('dark');
type Drawn = L.GridLayer & ReturnType<typeof lookFor> & { _map: L.Map; views: Map<string, unknown>; clearLayout(): void; rerenderTiles(): void };

/** The map background, shared by every Roam app: put it on a Leaflet map in place of a tile layer. If it can't be read it stays plain and tries again: the pins don't need it. */
export function streetMap(): L.GridLayer {
  // Names wait for their font. If it never comes, the phone's own is used.
  const font = (f: string) => document.fonts.load(f).catch(() => []).then(() => ({ status: 'fulfilled', reason: new Error() }));
  const layer = leafletLayer({
    ...lookFor(isDark()), url: 'unused.pmtiles', attribution: CREDIT, maxZoom: 19,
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
  const turned = new MutationObserver(() => { if (dark === isDark()) return; dark = isDark(); Object.assign(layer, lookFor(dark)); layer.clearLayout(); layer.rerenderTiles(); });
  let off = () => undefined as void;
  layer.on('add', () => { off = onMissed(missed); on = layer._map; on.on('moveend', moved); window.addEventListener('online', online); turned.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); });
  layer.on('remove', () => { off(); on?.off('moveend', moved); window.clearTimeout(timer); timer = 0; window.removeEventListener('online', online); turned.disconnect(); });
  return layer;
}

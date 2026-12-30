import { PMTiles, type RangeResponse, type Source } from 'pmtiles';
import { PmtilesSource, TileCache, View, type Bbox, type Feature, type TileSource, type Zxy } from 'protomaps-leaflet';

/**
 * Where the map background comes from: our own copy of OpenStreetMap, one file per country, read a piece at a time.
 * scripts/street-map-refresh.mjs makes the files. Nothing here ever asks another company's server. See docs/plans/plug-own-map.md.
 */
const HOME = (import.meta.env.VITE_STREET_MAP || `${import.meta.env.VITE_PARTNERS_MEDIA || 'https://media.roamfleet.co'}/maps`).replace(/\/+$/, '');
/** The country files' closest zoom. Closer than that, the same lines are drawn bigger. */
const CLOSEST = 15;
const WAIT = 30_000, KEPT = 'roam-map-files';
/** [west, south, east, north] */
type Box = [number, number, number, number];
type Files = { world: { file: string; zoom: number }; countries: Record<string, { file: string; box: Box }> };
type Tile = Map<string, Feature[]>;
/** No answer, or the wrong one. Any other error means what we read makes no sense. */
class Missed extends Error {}
class Gone extends Missed {}

/** One answer, or an error after half a minute: a slow signal must not hold a tile for ever. */
async function ask(url: string, more?: RequestInit): Promise<Response> {
  const stop = new AbortController(); const late = setTimeout(() => stop.abort(), WAIT);
  try {
    const r = await fetch(url, { ...more, signal: stop.signal });
    if (r.status === 404) throw new Gone(`Not there: ${url}`);
    if (!r.ok) throw new Missed(`${r.status}: ${url}`);
    return new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers });
  } catch (e) { throw e instanceof Missed ? e : new Missed(`${url}: ${String(e)}`); } finally { clearTimeout(late); }
}

const whole = (v: unknown): v is Files => { const f = v as Files | null; return Boolean(f && typeof f.world?.file === 'string' && Number.isInteger(f.world.zoom) && f.countries && Object.values(f.countries).every((c) => typeof c.file === 'string' && Array.isArray(c.box) && c.box.length === 4)); };
const kept = (): Files | null => { try { const v: unknown = JSON.parse(localStorage.getItem(KEPT) || 'null'); return whole(v) ? v : null; } catch { return null; } };
const keep = (f: Files | null) => { try { if (f) localStorage.setItem(KEPT, JSON.stringify(f)); else localStorage.removeItem(KEPT); } catch { /* private mode */ } };
async function latest(): Promise<Files> {
  const v: unknown = await (await ask(`${HOME}/maps.json`)).json();
  if (!whole(v)) throw new Error('The list of map files is not right');
  keep(v); return v;
}
const namesIn = (f: Files) => [f.world.file, ...Object.values(f.countries).map((c) => c.file)];

/** Pieces already read stay on the phone, so a street seen before is there at once, costs no data, and shows with no signal. Phones' own stores don't keep pieces of a big file reliably. */
const SHELF = 'roam-map', MOST = 1000;
const shelf = async () => { try { return await caches.open(SHELF); } catch { return null; } };
/** Takes away files that are no longer used, and the oldest pieces past about 25 MB. */
async function tidy(used: string[]) {
  const s = await shelf(); if (!s) return;
  const all = await s.keys(), live = all.filter((k) => used.some((f) => k.url.startsWith(`${HOME}/${f}?`))), extra = new Set(live.slice(0, Math.max(0, live.length - MOST)));
  await Promise.all(all.filter((k) => !live.includes(k) || extra.has(k)).map((k) => s.delete(k)));
}
async function forget(file: string) { const s = await shelf(); for (const k of (await s?.keys()) ?? []) if (k.url.startsWith(`${HOME}/${file}?`)) await s!.delete(k); }

let list: Promise<Files> | null = null;
/** Which files to read. The ones from last time are used at once; newer ones are for the next time the app opens. */
function files(): Promise<Files> {
  if (list) return list;
  const old = kept(), now = latest();
  now.then((v) => tidy([...namesIn(v), ...(old ? namesIn(old) : [])])).catch(() => undefined);
  const mine: Promise<Files> = old ? Promise.resolve(old) : now;
  list = mine; mine.catch(() => { if (list === mine) list = null; });
  return mine;
}

class OneFile implements Source {
  constructor(private file: string) {}
  getKey() { return this.file; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const url = `${HOME}/${this.file}`, key = `${url}?piece=${offset}-${length}`, s = await shelf(), had = await s?.match(key).catch(() => undefined);
    if (had) return { data: await had.arrayBuffer() };
    const r = await ask(url, { headers: { range: `bytes=${offset}-${offset + length - 1}` }, cache: s ? 'no-store' : 'default' });
    // 200 is the whole file, or a hotel's sign-in page.
    if (r.status !== 206) throw new Missed(`Not a piece of the file: ${r.status}`);
    const data = await r.arrayBuffer();
    s?.put(key, new Response(data)).catch(() => undefined); // a full phone: it's read again next time
    return { data };
  }
}
const open = new Map<string, PmtilesSource>();
async function read(file: string, at: Zxy, size: number): Promise<Tile> {
  const had = open.get(file), it = had ?? new PmtilesSource(new PMTiles(new OneFile(file)), false);
  if (!had) open.set(file, it);
  try { return await it.get(at, size); } catch (e) {
    // The reader remembers a failed read for ever, so the next try starts with a new one.
    if (open.get(file) === it) open.delete(file);
    if (e instanceof Gone) { keep(null); list = null; }
    if (!(e instanceof Missed)) await forget(file).catch(() => undefined);
    throw e;
  }
}

const lng = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
const lat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
export const touches = ([w, s, e, n]: Box, { z, x, y }: Zxy) => lng(x, z) < e && lng(x + 1, z) > w && lat(y + 1, z) < n && lat(y, z) > s;

/** A piece of a far-away view drawn bigger: only land and sea, for places no country file covers. */
export function enlarge(from: Tile, size: number, k: number, ox: number, oy: number): Tile {
  const out: Tile = new Map();
  for (const name of ['earth', 'water']) {
    const near: Feature[] = [];
    for (const f of from.get(name) ?? []) {
      const b: Bbox = { minX: f.bbox.minX * k - ox * size, minY: f.bbox.minY * k - oy * size, maxX: f.bbox.maxX * k - ox * size, maxY: f.bbox.maxY * k - oy * size };
      if (f.geomType !== 3 || b.maxX < 0 || b.maxY < 0 || b.minX > size || b.minY > size) continue;
      near.push({ ...f, bbox: b, geom: f.geom.map((ring) => ring.map((p) => p.clone().mult(k).add({ x: -ox * size, y: -oy * size } as typeof p))) });
    }
    out.set(name, near);
  }
  return out;
}

const heard = new Set<() => void>();
/** Hear when a piece couldn't be read. Gives back how to stop. */
export const onMissed = (tell: () => void) => { heard.add(tell); return () => { heard.delete(tell); }; };

class Street implements TileSource {
  async get(at: Zxy, size: number): Promise<Tile> {
    // Last month's file is taken away in the end: read the list again and go on with the new one.
    try { return await this.find(at, size).catch((e: unknown) => { if (e instanceof Gone) return this.find(at, size); throw e; }); } catch (e) { heard.forEach((tell) => tell()); throw e; }
  }
  private async find(at: Zxy, size: number): Promise<Tile> {
    const { world, countries } = await files();
    if (at.z <= world.zoom) return await read(world.file, at, size);
    for (const c of Object.values(countries)) if (touches(c.box, at)) { const tile = await read(c.file, at, size); if (tile.size) return tile; }
    const up = at.z - world.zoom, k = 2 ** up, x = at.x >> up, y = at.y >> up;
    return enlarge(await shared.get({ z: world.zoom, x, y }), size, k, at.x - x * k, at.y - y * k);
  }
}
/** One store for every map, so opening a place doesn't read again what Nearby just drew. */
const shared = new TileCache(new Street(), 512);
export const streetView = () => new View(shared, CLOSEST, 1);

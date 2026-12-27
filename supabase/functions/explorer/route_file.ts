/**
 * What an uploaded workbook of taxi routes means (docs/plans/roam-plug-revamp.md §4).
 * Works on plain rows, so the check before loading and the load itself always give the same answer.
 *
 * - A place name is asked about once, not once for each row it is on.
 * - The file says one way. The way back stays "not known" until a person ticks it.
 * - A name that is on the map in another parish only counts when it is close to the other end of the taxi's trip.
 */
export type FileRow = { n: number; area?: string | null; from?: string | null; to?: string | null; fare?: unknown; type?: unknown };
export type Town = { id: string; name: string; area: string; lat: number; lng: number };
export type Known = { id: string; type: string; sure: boolean; a: string; b: string; via: string | null; ab: { state: string; fare: number | null }; ba: { state: string; fare: number | null } };
export type Book = { towns: Town[]; names: { area: string; key: string; id: string }[]; types: { slug: string; name: string; short: string }[]; routes: Known[]; rows: Record<string, string> };
/** names: "area|key" → a town, or null for "leave it out". fares: "route|way" → which one to use. fixed: row → the fare typed for it. */
export type Answers = { names?: Record<string, string | null>; fares?: Record<string, "new" | "ours">; fixed?: Record<string, number | null> };
export type Ask =
  | { kind: "name"; id: string; name: string; area: string; rows: number; maybe: { id: string; name: string; area: string }[] }
  | { kind: "fare"; id: string; from: string; to: string; via: string | null; ours: number; file: number; live: boolean }
  | { kind: "row"; id: string; n: number; words: string; why: "fare" | "town" };
type Way = "ab" | "ba";
type Plan = { id: string | null; type: string | null; type_sure: boolean; a: string; b: string; via: string | null; goes: Way[]; fares: Partial<Record<Way, number>> };
export type Look = {
  counts: { rows: number; added: number; changed: number; same: number; unreadable: number; left: number };
  asks: Ask[];
  names: { area: string; spelling: string; key: string; pcode: string }[];
  routes: Plan[];
  rows: { key: string; n: number; area: string; from: string; to: string; via: string | null; type: string | null; fare: number | null; outcome: "loaded" | "same" | "kept_ours" | "no_town" | "unreadable" }[];
};

export const MAX_ROWS = 5000;
const NEAR_KM = 35;
const text = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
/** "St. Ann''s Bay", "Saint Anns Bay" and "St Ann's Bay" are one name. */
export const townKey = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/\bst\b\.?/g, "saint").replace(/\bmt\b\.?/g, "mount").replace(/[^a-z0-9]/g, "");
export const areaKey = (area: string) => townKey(area.replace(/\bparish\b/i, ""));

export function splitVia(name: string): { town: string; via: string | null } {
  const [town, ...rest] = text(name).split(/\s*[,(]?\s*\bvia\b\s*/i);
  const via = rest.join(" ").replace(/\)$/, "").trim();
  return { town: town.trim(), via: via || null };
}
export function readFare(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^0-9.]/g, "") || NaN);
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}
export const words = (v: unknown) => text(v).toLowerCase().replace(/[^a-z ]/g, "").replace(/ies\b/g, "y").replace(/s\b/g, "").trim();

function km(a: Town, b: Town) {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371;
}
/** Letters that differ, up to `most`. */
export function apart(a: string, b: string, most = 2): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > most) return most + 1;
    row = next;
  }
  return row[b.length];
}

type Found = { sure?: Town; far?: Town[] };
/** Which town a written name means. An uploaded file and the Transport Authority's website both use this, so they always agree. */
export function townFinder(book: Book, answers: Answers = {}) {
  const town = new Map(book.towns.map((t) => [t.id, t]));
  const byKey = new Map<string, Town[]>();
  for (const t of book.towns) for (const k of new Set([t.name, ...t.name.split("/")].map(townKey))) byKey.set(k, [...(byKey.get(k) || []), t]);
  const spelled = new Map(book.names.map((n) => [`${n.area}|${n.key}`, n.id]));
  const inArea = (t: Town, area: string) => { const k = areaKey(t.area); return area === k || (k.length > 4 && area.includes(k)); };

  /** The town when it is sure, or the ones it may be. */
  const find = (name: string, area: string): Found => {
    const key = townKey(name), told = answers.names?.[`${area}|${key}`];
    if (told) { const t = town.get(told); if (t) return { sure: t }; }
    const known = town.get(spelled.get(`${area}|${key}`) || spelled.get(`|${key}`) || "");
    if (known) return { sure: known };
    const all = byKey.get(key) || [], here = all.filter((t) => inArea(t, area));
    return here.length === 1 ? { sure: here[0] } : { far: here.length ? here : all };
  };
  const maybeOf = (name: string, area: string, far: Town[]) => {
    const key = townKey(name), score = new Map<Town, number>(far.map((t) => [t, 0]));
    if (key.length >= 4) for (const t of book.towns) {
      const k = townKey(t.name);
      const s = k.startsWith(key) || key.startsWith(k) && k.length >= 5 ? 1 : key.length >= 6 && k.includes(key) ? 2 : 2 + apart(key, k, key.length > 7 ? 2 : 1);
      if (s <= (key.length > 7 ? 4 : 3) && !score.has(t)) score.set(t, s);
    }
    return [...score].sort((x, y) => Number(inArea(y[0], area)) - Number(inArea(x[0], area)) || x[1] - y[1] || x[0].name.localeCompare(y[0].name)).slice(0, 3).map(([t]) => ({ id: t.id, name: t.name, area: t.area }));
  };

  // In another parish, but close to the other end: that is the one.
  const settle = (one: Found, other: Found) => { if (one.sure || !one.far?.length || !other.sure) return; const near = one.far.filter((x) => km(x, other.sure!) <= NEAR_KM); if (near.length === 1) one.sure = near[0]; };
  return { town, find, maybeOf, settle };
}

export function lookAtFile(file: FileRow[], book: Book, answers: Answers = {}): Look {
  const { town, find, maybeOf, settle } = townFinder(book, answers);
  const names = new Map<string, Extract<Ask, { kind: "name" }>>(), used = new Map<string, Look["names"][number]>();
  const asks: Ask[] = [], rows: Look["rows"] = [], plans = new Map<string, Plan>(), seen = new Set<string>();
  const live = new Map<string, { plan: Plan; fare: Partial<Record<Way, number | null>>; live: Partial<Record<Way, boolean>>; from: Known | null }>();
  for (const r of book.routes) {
    const plan: Plan = { id: r.id, type: null, type_sure: r.sure, a: r.a, b: r.b, via: r.via, goes: [], fares: {} };
    live.set(r.id, { plan, from: r, fare: { ab: r.ab.fare, ba: r.ba.fare }, live: { ab: r.ab.state === "published", ba: r.ba.state === "published" } });
  }
  const counts = { rows: 0, added: 0, changed: 0, same: 0, unreadable: 0, left: 0 };
  const touched = new Set<string>(), added = new Set<string>(), fareAsked = new Set<string>();

  for (const raw of file) {
    const from = splitVia(text(raw.from)), to = splitVia(text(raw.to)), via = to.via || from.via, area = areaKey(text(raw.area));
    if (!from.town && !to.town && raw.fare == null && raw.type == null) continue;
    counts.rows += 1;
    const said = words(raw.type), type = said ? book.types.find((t) => words(t.name) === said || words(t.short) === said) : undefined;
    const fixed = answers.fixed?.[String(raw.n)];
    const fare = readFare(raw.fare) ?? (fixed ? readFare(fixed) : null);
    const key = [area, townKey(from.town), townKey(to.town), via ? townKey(via) : "", said, fare ?? ""].join("|");
    const keep = (outcome: Look["rows"][number]["outcome"]) => { rows.push({ key, n: raw.n, area: text(raw.area), from: from.town, to: to.town, via, type: type?.slug ?? null, fare, outcome }); };
    if (seen.has(key)) { counts.same += 1; continue; }
    seen.add(key);
    if (book.rows[key]) { counts.same += 1; continue; }
    if (!from.town || !to.town || (fare === null && !type) || townKey(from.town) === townKey(to.town)) {
      const why = !from.town || !to.town || townKey(from.town) === townKey(to.town) ? "town" as const : "fare" as const;
      keep("unreadable");
      counts.unreadable += 1;
      if (fixed === undefined) asks.push({ kind: "row", id: String(raw.n), n: raw.n, words: [from.town, to.town].filter(Boolean).join(" → "), why });
      continue;
    }
    const f = find(from.town, area), t = find(to.town, area);
    settle(f, t); settle(t, f);
    const lost = ([[from.town, f], [to.town, t]] as const).filter(([, x]) => !x.sure);
    if (lost.length) {
      for (const [name, x] of lost) {
        const id = `${area}|${townKey(name)}`, had = names.get(id);
        if (had) had.rows += 1;
        else { const ask = { kind: "name" as const, id, name, area: text(raw.area), rows: 1, maybe: maybeOf(name, area, x.far || []) }; names.set(id, ask); if (answers.names?.[id] === undefined) asks.push(ask); }
      }
      keep("no_town"); counts.left += 1;
      continue;
    }
    const [a, b] = [f.sure!, t.sure!];
    if (a.id === b.id) { keep("unreadable"); counts.unreadable += 1; if (fixed === undefined) asks.push({ kind: "row", id: String(raw.n), n: raw.n, words: `${from.town} → ${to.town}`, why: "town" }); continue; }
    for (const name of [from.town, to.town]) { const id = `${area}|${townKey(name)}`, chosen = answers.names?.[id]; if (chosen && town.has(chosen)) used.set(id, { area, spelling: name, key: townKey(name), pcode: chosen }); }

    const ends = [a.id, b.id].sort().join("~"), viaKey = via ? townKey(via) : "";
    const same = [...live].filter(([, r]) => [r.plan.a, r.plan.b].sort().join("~") === ends && (r.plan.via ? townKey(r.plan.via) : "") === viaKey);
    const kindOf = (r: (typeof same)[number][1]) => r.plan.type ?? r.from?.type ?? "";
    // A row with a kind goes to that kind of route, or to one whose kind nobody knew yet. A row without one is for every kind there.
    let mine = type ? same.filter(([, r]) => kindOf(r) === type.slug) : same;
    if (type && !mine.length) mine = same.filter(([, r]) => !r.plan.type_sure && !r.live.ab && !r.live.ba).slice(0, 1);
    let fresh = false;
    if (!mine.length) {
      const id = `new:${live.size}`;
      const plan: Plan = { id: null, type: type?.slug ?? book.types[0]?.slug ?? null, type_sure: Boolean(type), a: a.id, b: b.id, via, goes: [], fares: {} };
      live.set(id, { plan, from: null, fare: {}, live: {} });
      plans.set(id, plan); added.add(id); fresh = true;
      mine = [[id, live.get(id)!]];
    }
    let outcome: "loaded" | "same" | "kept_ours" = fresh ? "loaded" : "same";
    for (const [id, r] of mine) {
      const way: Way = r.plan.a === a.id ? "ab" : "ba";
      const mark = () => { plans.set(id, r.plan); if (!added.has(id)) touched.add(id); outcome = "loaded"; };
      if (type && !r.plan.type_sure) { r.plan.type = type.slug; r.plan.type_sure = true; mark(); }
      if (!r.plan.goes.includes(way) && (!r.from || r.from[way].state === "unknown")) { r.plan.goes.push(way); mark(); }
      if (fare === null) continue;
      const ours = r.fare[way] ?? null;
      if (ours === fare) continue;
      if (ours === null) { r.plan.fares[way] = fare; r.fare[way] = fare; mark(); continue; }
      const askId = `${ends}|${viaKey}|${kindOf(r)}|${way}|${fare}`, told = answers.fares?.[askId];
      if (told === "new") { r.plan.fares[way] = fare; r.fare[way] = fare; mark(); }
      else {
        if (outcome === "same") outcome = "kept_ours";
        if (!told && !fareAsked.has(askId)) { fareAsked.add(askId); asks.push({ kind: "fare", id: askId, from: a.name, to: b.name, via, ours, file: fare, live: Boolean(r.live[way]) }); }
      }
    }
    if (outcome === "same") counts.same += 1;
    // A different fare nobody has decided on is asked about again next time.
    if (outcome !== "kept_ours" || asks.every((x) => x.kind !== "fare" || !x.id.startsWith(`${ends}|${viaKey}|`))) keep(outcome);
  }
  counts.added = added.size;
  counts.changed = touched.size;
  asks.sort((x, y) => order(x) - order(y) || (y.kind === "name" ? y.rows : 0) - (x.kind === "name" ? x.rows : 0));
  return { counts, asks, names: [...used.values()], routes: [...plans.values()], rows };
}
const order = (x: Ask) => (x.kind === "fare" ? 0 : x.kind === "name" ? (x.maybe.length ? 1 : 3) : 2);

/**
 * What the Transport Authority says today, beside our own routes (docs/plans/transport-authority-updates.md §5).
 * Works on plain rows: no network, no database. It only makes the list to review; a person says yes.
 */
import { areaKey, type Book, type Known, readFare, splitVia, townFinder, townKey, words } from "./route_file.ts";
import { fits, type Rate } from "./ta_read.ts";

export type Source = { id: string; what: "fares_page" | "routes_page" | "list_page" | "notice"; title: string; day: string | null; kind: string | null; state: string; why: string | null; mark: string | null; allowed: string | null; rates: Rate[]; rows: number; held: boolean; pending: boolean; failing: boolean; read: boolean };
/** source, n, area, from, to, via, type, start, km, amount, fits */
export type Kept = [string, number, string | null, string, string, string | null, string | null, string | null, number | null, number | null, boolean | null];
/** route, way, checked, fare asked at the stand, the day it was asked, live fare, waiting fare */
export type WayNow = [string, "ab" | "ba", unknown, number | null, string | null, number | null, number | null];
export type Board = { sources: Source[]; rows: Kept[]; ways: WayNow[] };
export type Item = {
  key: string; kind: "price" | "later" | "new_route" | "place" | "unsure" | "notice" | "held"; why?: "odd" | "stand"; print: string;
  route_id?: string; way?: "ab" | "ba"; source_id?: string; type?: string | null; area?: string | null; from_name?: string; to_name?: string; town_a?: string; town_b?: string; via?: string | null;
  was?: number | null; amount?: number | null; start?: string | null; rows?: number; facts?: Record<string, unknown>;
};
export type Compared = { items: Item[]; official: { route: string; way: "ab" | "ba"; amount: number; start: string }[]; seen: string[]; held: { id: string; why: string }[]; whole: boolean };

const middle = (list: number[]) => { const s = [...list].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
const rise = (was: number, now: number) => (now / was - 1) * 100;
/** The pages write "&" and "St.", the notices "and", our own list "St". */
const areaName = (area: string | null) => (area || "").replace(/\s*&\s*/g, " and ").replace(/\bSt\.?\s+/g, "St. ").trim() || null;
/** "Route Taxis", "Route taxi" and "Rural Stage Carriages" → our own kind of taxi. */
export const typeOf = (said: string, book: Book) => { const w = words(said); return w ? book.types.find((t) => words(t.name) === w || words(t.short) === w)?.slug ?? null : null; };

type Said = { source: Source; start: string; km: number | null; amount: number; fits: boolean | null };
type Trip = { a: string; b: string; via: string | null; area: string | null; types: Set<string>; said: Map<string, Said[]>; old: number | null };

export function compare(board: Board, book: Book, today: string): Compared {
  // Held with its old rows kept: the old rows still count. Held as a whole: it doesn't.
  const sources = new Map(board.sources.map((s) => [s.id, s])), usable = (s: Source | undefined): s is Source => Boolean(s && (s.state === "read" || (s.state === "held" && s.held)));
  const finder = townFinder(book), found = new Map<string, ReturnType<typeof finder.find>>(), items: Item[] = [], held: Compared["held"] = [];
  const find = (name: string, area: string) => { const k = `${area}|${townKey(name)}`; let f = found.get(k); if (!f) found.set(k, f = finder.find(name, area)); return { ...f }; };
  const rateOf = (s: Source, start: string) => s.rates.find((r) => r.start === start) ?? board.sources.find((o) => o.kind === s.kind && o.rates.some((r) => r.start === start))?.rates.find((r) => r.start === start);

  const trips = new Map<string, Trip>(), places = new Map<string, { name: string; area: string | null; key: string; trips: Set<string>; far: NonNullable<ReturnType<typeof finder.find>["far"]> }>();
  for (const [source, , area, fromName, toName, via, type, start, km, amount, fit] of board.rows) {
    const s = sources.get(source);
    if (!usable(s)) continue;
    const ak = areaKey(area || ""), f = find(fromName, ak), t = find(toName, ak), viaKey = via ? townKey(via) : "";
    finder.settle(f, t); finder.settle(t, f);
    if (!f.sure || !t.sure) {
      const trip = `${ak}|${townKey(fromName)}|${townKey(toName)}|${viaKey}`;
      for (const [name, x] of [[fromName, f], [toName, t]] as const) if (!x.sure) {
        const id = `${ak}|${townKey(name)}`, p = places.get(id) ?? { name, area: areaName(area), key: townKey(name), trips: new Set<string>(), far: x.far || [] };
        p.trips.add(trip); places.set(id, p);
      }
      continue;
    }
    if (f.sure.id === t.sure.id) continue;
    const key = `${f.sure.id}>${t.sure.id}|${viaKey}`, trip = trips.get(key) ?? { a: f.sure.id, b: t.sure.id, via, area: areaName(area), types: new Set<string>(), said: new Map<string, Said[]>(), old: null };
    trips.set(key, trip);
    if (type) trip.types.add(type);
    if (s.what === "fares_page") { trip.old = amount; continue; }
    if (s.what !== "notice" || !type || !start || amount === null) continue;
    trip.said.set(type, [...(trip.said.get(type) || []), { source: s, start, km, amount, fits: fit ?? fits(km, amount, rateOf(s, start)) }]);
  }

  const now = new Map(board.ways.map((w) => [`${w[0]}|${w[1]}`, w])), ends = new Map<string, Known[]>();
  for (const r of book.routes) { const k = `${[r.a, r.b].sort().join("~")}|${r.via ? townKey(r.via) : ""}`; ends.set(k, [...(ends.get(k) || []), r]); }
  /** The newest start wins. Two with the same start: the later notice, then the smaller one (a parish's own beats the main one). */
  const best = (list: Said[]) => [...list].sort((x, y) => y.start.localeCompare(x.start) || (y.source.day || "").localeCompare(x.source.day || "") || x.source.rows - y.source.rows)[0];

  const seen = new Set<string>(), official: Compared["official"] = [], lines: { trip: Trip; type: string | null; route: Known | null; way: "ab" | "ba"; ours: number | null; pick: Said | null; two: number | null; later: Said | null }[] = [];
  for (const [key, trip] of trips) {
    const viaKey = key.slice(key.indexOf("|") + 1), here = ends.get(`${[trip.a, trip.b].sort().join("~")}|${viaKey}`) || [], taken = new Set<string>();
    for (const type of trip.types.size ? [...trip.types].sort() : [null]) {
      // A route whose kind nobody knew yet can be this one, as with a file.
      const mine = type === null ? here : [here.find((r) => r.type === type) ?? here.find((r) => !r.sure && !taken.has(r.id) && !trip.types.has(r.type))].filter((r): r is Known => Boolean(r));
      const all = type ? trip.said.get(type) || [] : [], started = all.filter((s) => s.start <= today), pick = started.length ? best(started) : null, ahead = all.filter((s) => s.start > today);
      const next = ahead.length ? best(ahead.filter((s) => s.start === ahead.map((x) => x.start).sort()[0])) : null;
      const two = pick ? started.find((s) => s.source.id === pick.source.id && s.start === pick.start && s.amount !== pick.amount)?.amount ?? null : null;
      for (const route of mine.length ? mine : [null]) {
        if (route) { seen.add(route.id); taken.add(route.id); }
        const way = !route || route.a === trip.a ? "ab" as const : "ba" as const, w = route ? now.get(`${route.id}|${way}`) : undefined;
        lines.push({ trip, type, route, way, ours: w ? w[6] ?? w[5] : null, pick, two, later: next });
      }
    }
  }

  // How far each notice moves our prices. One that would move them oddly as a whole is held back.
  const moves = new Map<string, number[]>();
  for (const l of lines) if (l.pick && l.ours !== null && l.pick.fits !== false && l.two === null) moves.set(l.pick.source.id, [...(moves.get(l.pick.source.id) || []), rise(l.ours, l.pick.amount)]);
  for (const [id, list] of moves) {
    const s = sources.get(id)!, mid = middle(list);
    if (s.state === "read" && s.allowed !== s.mark && list.length >= 5 && (mid < 0 || mid > 30)) held.push({ id, why: mid < 0 ? "Most of its prices are lower than ours, so we changed nothing" : `Its prices are about ${Math.round(mid)}% higher than ours, so we changed nothing` });
  }
  if (held.length) {
    // Again without them, so an older notice still answers for its trips.
    const out = new Set(held.map((h) => h.id)), again = compare({ ...board, sources: board.sources.map((s) => (out.has(s.id) ? { ...s, state: "held", held: false, why: held.find((h) => h.id === s.id)!.why } : s)) }, book, today);
    return { ...again, held: [...held, ...again.held], whole: false };
  }
  const usual = new Map([...moves].map(([id, list]) => { const moved = list.filter((m) => m !== 0); return [id, moved.length >= 5 ? Math.min(30, Math.max(0, middle(moved))) : 15] as const; }));

  for (const l of lines) {
    const { trip, route, way, pick } = l, from = finder.town.get(trip.a)!.name, to = finder.town.get(trip.b)!.name;
    const base = { type: l.type, area: trip.area, from_name: from, to_name: to, via: trip.via };
    if (!route) {
      const good = pick && pick.fits !== false && l.two === null ? pick : null;
      items.push({ ...base, key: `new|${l.type ?? ""}|${trip.a}>${trip.b}|${trip.via ? townKey(trip.via) : ""}`, kind: "new_route", print: `${good?.amount ?? ""}|${good?.start ?? ""}`, town_a: trip.a, town_b: trip.b, amount: good?.amount ?? null, start: good?.start ?? null, source_id: good?.source.id, facts: { ...(good ? { km: good.km } : trip.old ? { old: trip.old } : {}) } });
      continue;
    }
    const w = now.get(`${route.id}|${way}`), spot = `${route.id}|${way}`, mine = { ...base, type: l.type ?? route.type, route_id: route.id, way, was: l.ours };
    if (pick && (pick.fits === false || l.two !== null)) {
      const rate = rateOf(pick.source, pick.start), should = rate && pick.km !== null ? Math.round((rate.base + rate.perKm * pick.km) / rate.round) * rate.round : null;
      if (l.ours !== pick.amount || l.two !== null) items.push({ ...mine, key: `price|${spot}`, kind: "unsure", print: `${pick.amount}|${l.two ?? ""}|${pick.start}`, amount: pick.amount, start: pick.start, source_id: pick.source.id, facts: { km: pick.km, ...(l.two !== null ? { two: l.two } : { should }) } });
    } else if (pick) {
      official.push({ route: route.id, way, amount: pick.amount, start: pick.start });
      if (l.ours !== pick.amount) {
        const stand = w && w[3] !== null && w[4] && w[4] >= pick.start && w[3] !== pick.amount, jump = l.ours !== null && Math.abs(rise(l.ours, pick.amount) - usual.get(pick.source.id)!) > 15;
        items.push({ ...mine, key: `price|${spot}`, kind: "price", ...(stand ? { why: "stand" as const } : jump ? { why: "odd" as const } : {}), print: `${pick.amount}|${pick.start}${stand ? `|${w![3]}` : ""}`, amount: pick.amount, start: pick.start, source_id: pick.source.id, facts: { km: pick.km, ...(stand ? { stand: w![3] } : {}) } });
      }
    }
    if (l.later && l.later.fits !== false && l.later.amount !== (pick?.amount ?? l.ours)) items.push({ ...mine, key: `later|${spot}`, kind: "later", print: `${l.later.amount}|${l.later.start}`, amount: l.later.amount, start: l.later.start, source_id: l.later.source.id, facts: { km: l.later.km } });
  }
  // Two rows can be one route when nobody said its kind. One line each is enough.
  const once = new Map(items.map((i) => [i.key, i]));

  for (const [id, p] of places) once.set(`place|${id}`, { key: `place|${id}`, kind: "place", print: "place", area: p.area, from_name: p.name, rows: p.trips.size, facts: { area: id.slice(0, id.indexOf("|")), name: p.key, maybe: finder.maybeOf(p.name, id.slice(0, id.indexOf("|")), p.far) } });
  for (const s of board.sources) {
    const facts = { title: s.title, day: s.day, why: s.why };
    if (s.state === "held") once.set(`held|${s.id}`, { key: `held|${s.id}`, kind: "held", print: s.mark || "", source_id: s.id, facts });
    if (s.what === "notice" && (s.state === "unknown" || s.state === "no_file")) once.set(`notice|${s.id}`, { key: `notice|${s.id}`, kind: "notice", print: s.state, source_id: s.id, facts });
  }
  const whole = board.sources.every((s) => !s.pending && !s.failing && s.state !== "held") && board.sources.filter((s) => s.what !== "notice" && s.what !== "list_page").every((s) => s.read);
  return { items: [...once.values()], official: [...new Map(official.map((o) => [`${o.route}|${o.way}`, o])).values()], seen: [...seen], held, whole };
}

export type Saved = { n: number; area: string | null; from_name: string; to_name: string; via: string | null; type: string | null; start: string | null; km: number | null; amount: number | null; fits: boolean | null };
/** A page's row, ready to keep. */
export function pageRow(what: string, r: { area: string; from: string; to: string; value: string }, n: number, book: Book): Saved {
  const from = splitVia(r.from), to = splitVia(r.to);
  return { n, area: r.area || null, from_name: from.town, to_name: to.town, via: to.via || from.via, type: what === "routes_page" ? typeOf(r.value, book) : null, start: null, km: null, amount: what === "fares_page" ? readFare(r.value) : null, fits: null };
}

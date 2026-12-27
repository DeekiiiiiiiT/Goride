/**
 * Reads the Transport Authority's pages and notices (docs/plans/transport-authority-updates.md §8).
 * Text in, plain rows out. No network, no database. It never guesses: what it can't be sure of is left empty or left out.
 *
 * In the real notices a name can sit 9 points off its own fare, one amount can come in three pieces ("$1", "8", "0.00"),
 * a long name runs onto two lines, and a parish carries on over the page. So columns come from the headings, and rows from bands of the page.
 */
import { getDocumentProxy } from "npm:unpdf@0.12.1";
import { areaKey } from "./route_file.ts";

export type PageRow = { area: string; from: string; to: string; value: string };
export type Notice = { title: string; path: string | null; day: string | null };
export type Kind = "route_taxi" | "rural_stage";
export type Rate = { start: string; base: number; perKm: number; round: number };
export type NoticeRow = { area: string | null; from: string; to: string; km: number | null; fares: { start: string; amount: number }[] };
export type NoticeRead = { kind: Kind | null; rates: Rate[]; rows: NoticeRow[] };
export type Piece = { x: number; end: number; y: number; s: string };

const clean = (v: string) => v.replace(/\s+/g, " ").trim();
const CODES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (html: string) => clean(html.replace(/<[^>]*>/g, " ").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, c: string) => {
  const n = c[0] === "#" ? (/^#x/i.test(c) ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : NaN;
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : CODES[c.toLowerCase()] ?? all;
}));

/** "Routes and Fares" and "Available Routes" are made the same way: a heading for each parish, then rows of three. */
export function readPage(html: string): PageRow[] {
  const out: PageRow[] = [];
  for (const part of html.split(/<h3[^>]*>/i).slice(1)) {
    const end = part.search(/<\/h3>/i), area = plain(part.slice(0, Math.max(end, 0)));
    // One row at a time, so a row with a cell missing never borrows the next row's.
    for (const row of part.split(/class="[^"]*\blocationOrigin\b[^"]*"[^>]*>/i).slice(1)) {
      const cell = /^([\s\S]*?)<\/div>[\s\S]*?class="[^"]*\blocationDestination\b[^"]*"[^>]*>([\s\S]*?)<\/div>[\s\S]*?class="column"[^>]*>([\s\S]*?)<\/div>/i.exec(row);
      out.push(cell ? { area, from: plain(cell[1]), to: plain(cell[2]), value: plain(cell[3]) } : { area, from: plain(row.split(/<\/div>/i)[0]), to: "", value: "" });
    }
  }
  return out;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = MONTHS.join("|");
const day = (month: string, date: string | number, year: string) => { const m = MONTHS.indexOf(month.toLowerCase()) + 1, d = Number(date); return m > 0 && d >= 1 && d <= 31 ? `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null; };

/** Every notice listed, newest or not, with the address of its file. A link without a file has no address. */
export function readNotices(html: string): Notice[] {
  return html.split(/<div[^>]*class="[^"]*\bdoc-container\b[^"]*"[^>]*>/i).slice(1).map((part) => {
    const head = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(part), link = /href="([^"]*)"/i.exec(part), when = new RegExp(`(${MONTH})\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i").exec(plain(part.slice(head ? head.index + head[0].length : 0)));
    const path = plain(link?.[1] || "");
    return { title: plain(head?.[1] || "").slice(0, 200), path: /\.pdf$/i.test(path) ? path : null, day: when ? day(when[1], when[2], when[3]) : null };
  }).filter((n) => n.title);
}
/** What a notice's title says it is about. Charter taxis and city buses aren't ours. */
export const kindOf = (title: string): Kind | "other" | null => /hackney|jutc/i.test(title) ? "other" : /rural\s+stage/i.test(title) ? "rural_stage" : /route\s+tax/i.test(title) ? "route_taxi" : null;

/** Pieces of one printed line, joined the way they are seen. */
function joined(pieces: Piece[]): string {
  let out = "", end = NaN;
  for (const p of [...pieces].sort((a, b) => a.x - b.x)) { if (out && p.x - end > 1.2 && !out.endsWith(" ")) out += " "; out += p.s; end = p.end; }
  return clean(out);
}
function lines(pieces: Piece[], near = 3): { y: number; pieces: Piece[] }[] {
  const out: { y: number; pieces: Piece[] }[] = [];
  for (const p of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) { const last = out.at(-1); if (last && last.y - p.y <= near) last.pieces.push(p); else out.push({ y: p.y, pieces: [p] }); }
  return out;
}
const number = (s: string) => { const t = s.replace(/[$,\s]/g, ""); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
/** "CROSS ROADS VIA SLIPE" → "Cross Roads via Slipe". A name already in small letters stays as it is. */
export const named = (s: string) => s.replace(/[A-Z][A-Z']+/g, (w) => w[0] + w.slice(1).toLowerCase()).replace(/\bvia\b/gi, "via");

type Columns = { left: number; to: number; km: [number, number]; fares: { from: number; end: number; start: string | null }[]; bottom: number };
const middle = (p: { x: number; end: number }) => (p.x + p.end) / 2;

/** The columns, from the page's own headings: Origin, Destination, Distance, then one or more fares. */
function columnsOf(page: Piece[], starts: string[]): Columns | null {
  for (const line of lines(page, 4)) {
    const find = (re: RegExp) => line.pieces.find((p) => re.test(p.s.trim()));
    const from = find(/^ori?gin$/i), to = find(/^destination$/i), km = find(/^distance/i), fares = line.pieces.filter((p) => /^(new(\s+fare)?|fare)$/i.test(p.s.trim())).sort((a, b) => a.x - b.x);
    if (!from || !to || !km || !fares.length || !(from.x < to.x && to.x < km.x && km.x < fares[0].x)) continue;
    const under = page.filter((p) => p.y < line.y - 4 && line.y - p.y < 45), edges = fares.slice(1).map((f, i) => (middle(fares[i]) + middle(f)) / 2);
    const spots = fares.map((f, i) => ({ from: i ? edges[i - 1] : (km.end + f.x) / 2, end: edges[i] ?? Infinity }));
    let bottom = line.y - 4;
    const labels = spots.map((spot) => {
      const label = under.filter((p) => middle(p) > spot.from && middle(p) <= spot.end && /[(a-z]|^\d{4}\)?$/i.test(p.s));
      for (const p of label) bottom = Math.min(bottom, p.y - 2);
      return lines(label).map((l) => joined(l.pieces)).join(" ");
    });
    return {
      left: from.x, to: to.x - 6, km: [km.x - 14, Math.max(km.end, km.x) + 2], bottom,
      fares: spots.map((spot, i) => {
        const said = new RegExp(`(${MONTH})\\D{0,3}(\\d{4})`, "i").exec(labels[i]);
        if (said) { const month = `${said[2]}-${String(MONTHS.indexOf(said[1].toLowerCase()) + 1).padStart(2, "0")}`; return { ...spot, start: starts.find((s) => s.startsWith(month)) ?? `${month}-01` }; }
        // "(2023)" is what it used to be. A column with no date is what the notice says starts now.
        return { ...spot, start: /\d{4}/.test(labels[i]) ? null : starts[0] ?? null };
      }),
    };
  }
  return null;
}

/** Some pages print the names left of their heading: the second column starts where most of its names start. */
function settled(c: Columns, body: Piece[]): Columns {
  const at = new Map<number, number>();
  for (const p of body) if (p.x > c.left + 40 && p.x < c.km[0] - 10 && Math.abs(p.x - c.to) < 60) at.set(Math.round(p.x), (at.get(Math.round(p.x)) || 0) + 1);
  const most = [...at].sort((a, b) => b[1] - a[1])[0];
  return most ? { ...c, to: most[0] - 4 } : c;
}

/** Works on the pieces of text of each page, so a check can hand it a page without making a PDF. */
export function readPieces(pages: Piece[][], areas: string[], title = ""): NoticeRead {
  const first = lines(pages[0] || []).map((l) => joined(l.pieces)).join("\n"), flat = first.replace(/\s+/g, " ");
  const known = new Map(areas.map((a) => [areaKey(a), a])), starts: string[] = [];
  for (const m of flat.matchAll(new RegExp(`effect(?:ive)?\\b[^.]{0,60}?(${MONTH})\\s+(\\d{1,2})\\s*,\\s*(\\d{4})`, "gi"))) { const d = day(m[1], m[2], m[3]); if (d && !starts.includes(d)) starts.push(d); }
  const round = Number(/nearest\s+\$\s*(\d+)/i.exec(flat)?.[1] || 10), rates: Rate[] = [];
  for (const m of flat.matchAll(new RegExp(`(${MONTH})\\s+(\\d{4})\\s*\\$\\s*(\\d+\\.\\d\\d)\\s*\\$\\s*(\\d+\\.\\d\\d)`, "gi"))) {
    const month = `${m[2]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}`;
    rates.push({ start: starts.find((s) => s.startsWith(month)) ?? `${month}-01`, base: Number(m[3]), perKm: Number(m[4]), round });
  }

  type Name = { col: "from" | "to"; y: number; s: string };
  type Anchor = { y: number; km: number | null; fares: { start: string; amount: number }[]; area: string | null; names: Name[] };
  const table: { rows: Anchor[]; loose: Name[] }[] = [];
  let cols: Columns | null = null, area: string | null = null;
  for (const page of pages) {
    const mine = columnsOf(page, starts);
    if (mine) cols = mine;
    if (!cols) continue;
    const top = mine ? mine.bottom : Infinity, foot = lines(page).find((l) => /^(n\.?\s*b\.|please note\b)/i.test(joined(l.pieces)))?.y ?? -Infinity, body = page.filter((p) => p.y < top && p.y > foot + 3), c = settled(cols, body), rows: Anchor[] = [], loose: Name[] = [];
    // A parish is written alone above its rows; on the first page it can be above the headings too.
    const heads: { y: number; area: string }[] = [];
    const alone = lines(page).filter((l) => !l.pieces.some((p) => p.x > c.km[0] - 4)), used = new Set<Piece>();
    alone.forEach((l, i) => {
      const next = alone[i + 1], one = joined(l.pieces), two = next && l.y - next.y < 18 ? `${one} ${joined(next.pieces)}` : "";
      const hit = two && known.get(areaKey(two)) ? [l, next] : known.get(areaKey(one)) ? [l] : null; // "Kingston" / "& St. Andrew" is one parish, not Kingston
      if (hit && !used.has(l.pieces[0])) { heads.push({ y: l.y, area: known.get(areaKey(hit.length > 1 ? two : one))! }); for (const h of hit) h.pieces.forEach((p) => used.add(p)); }
    });
    for (const l of lines(body.filter((p) => middle(p) > c.km[0]))) {
      const km = number(joined(l.pieces.filter((p) => middle(p) > c.km[0] && middle(p) <= c.km[1]))), fares: Anchor["fares"] = [];
      let cells = 0, printed = false; // a page number has neither a distance nor a dollar sign
      for (const f of c.fares) { const s = joined(l.pieces.filter((p) => middle(p) > f.from && middle(p) <= f.end && middle(p) > c.km[1])), n = number(s); if (n) { cells += 1; if (/\$|\.\d\d$/.test(s)) printed = true; if (f.start) fares.push({ start: f.start, amount: n }); } }
      if (cells && (km !== null || printed)) rows.push({ y: l.y, km, fares, area: null, names: [] });
    }
    if (!rows.length) { if (heads.length) area = heads.at(-1)!.area; continue; }
    const low = rows.at(-1)!.y - 30;
    for (const l of lines(body.filter((p) => !used.has(p) && middle(p) <= c.km[0] && p.y > low && p.x > c.left - 12))) for (const col of ["from", "to"] as const) {
      const s = joined(l.pieces.filter((p) => (p.x < c.to) === (col === "from")));
      if (s) loose.push({ col, y: l.y, s });
    }
    for (const r of rows) { const over = heads.filter((h) => h.y > r.y).at(-1); r.area = over?.area ?? area; }
    area = heads.at(-1)?.area ?? area;
    table.push({ rows, loose });
  }

  // A name on its row's own line is that row's. One in between belongs to the row above or the row below: the whole notice is made one way.
  const share = (down: boolean) => {
    let empty = 0, far = 0;
    for (const { rows, loose } of table) {
      for (const r of rows) r.names = [];
      for (const n of loose) {
        const on = rows.find((r) => Math.abs(r.y - n.y) <= 3), over = rows.filter((r) => r.y > n.y).at(-1), under = rows.find((r) => r.y < n.y), to = on ?? (down ? under : over);
        if (to && Math.abs(to.y - n.y) < 30) { to.names.push(n); if (!on) far += Math.abs(to.y - n.y); } else empty += 1;
      }
      for (const r of rows) for (const col of ["from", "to"] as const) if (!r.names.some((n) => n.col === col)) empty += 1;
    }
    return { empty, far };
  };
  const below = share(true), above = share(false);
  if (below.empty < above.empty || (below.empty === above.empty && below.far < above.far)) share(true);
  // The odd row made the other way: it has no name, and the row next to it has two.
  for (const { rows } of table) rows.forEach((r, i) => {
    for (const col of ["from", "to"] as const) {
      if (r.names.some((n) => n.col === col)) continue;
      for (const next of [rows[i - 1], rows[i + 1]]) {
        const mine = next?.names.filter((n) => n.col === col) || [], spare = mine.length > 1 ? mine.find((n) => Math.abs(n.y - next.y) > 3 && Math.abs(n.y - r.y) < Math.abs(n.y - next.y)) : undefined;
        if (spare) { next.names.splice(next.names.indexOf(spare), 1); r.names.push(spare); break; }
      }
    }
  });
  const name = (r: Anchor, col: "from" | "to") => named(r.names.filter((n) => n.col === col).sort((a, b) => b.y - a.y).map((n) => n.s).join(" "));
  return { kind: kindOf(title || flat.slice(0, 300)) as Kind | null, rates, rows: table.flatMap((t) => t.rows.map((r) => ({ area: r.area, from: name(r, "from"), to: name(r, "to"), km: r.km, fares: r.fares }))) };
}

/** Whether a fare is what the notice's own rule gives. Null when the rule or the distance isn't known. */
export function fits(km: number | null, amount: number, rate: Rate | undefined): boolean | null {
  return km === null || !rate ? null : Math.abs(rate.base + km * rate.perKm - amount) <= rate.round / 2 + 0.001;
}

export const MOST_PAGES = 60;
export async function readNotice(bytes: Uint8Array, areas: string[], title = ""): Promise<NoticeRead> {
  const pdf = await getDocumentProxy(bytes);
  try {
    if (pdf.numPages > MOST_PAGES) throw new Error("too many pages");
    const pages: Piece[][] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i), { items } = await page.getTextContent();
      pages.push((items as { str?: string; width?: number; transform?: number[] }[]).filter((t) => t.str?.trim() && t.transform).map((t) => ({ x: t.transform![4], end: t.transform![4] + (t.width || 0), y: t.transform![5], s: t.str! })));
      page.cleanup();
    }
    return readPieces(pages, areas, title);
  } finally { await pdf.destroy(); }
}

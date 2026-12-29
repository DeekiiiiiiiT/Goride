/**
 * Parts by catalogue section (docs/plans/parts-catalogue-layout.md §5): works out which section each of a car's part
 * numbers sits in. Nothing here is stored, so it can never go stale: the owner's own choice, then the section page the
 * number was read from, then the one section the same part type and place already sits in, then "Not placed yet".
 */
export type ChapterKey = "engine" | "chassis" | "body" | "electrical";
export const CHAPTER_KEYS: ChapterKey[] = ["engine", "chassis", "body", "electrical"];

/** The sites whose main page can be read. `numbers` = it prints the maker's section numbers; `exact` = made for one frame. */
export const CATALOGUE_SITES: Record<string, { numbers: boolean; exact: boolean }> = {
  "amayama.com": { numbers: true, exact: false },
  "yoshiparts.com": { numbers: false, exact: true },
};

export const normNumber = (s: string | null | undefined) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const normBrand = (s: string | null | undefined) => String(s ?? "").trim().toLowerCase();

/** "Cylinder Head & Gasket" and "Cylinder head and gasket" are one name. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** "Rear Monitor Display" → "Rear monitor display". Short all-capital words (ABS, EGR) stay as they are. */
export function sentenceCase(name: string): string {
  let first = true;
  // A line printed all in capitals ("BOLT, FLANGE") says nothing about which words are short names.
  const shouting = name === name.toUpperCase() && /\s/.test(name.trim());
  return name.trim().replace(/\s+/g, " ").replace(/[\p{L}\p{N}']+/gu, (word) => {
    const start = first;
    first = false;
    if (!shouting && /^[A-Z0-9]{2,4}$/.test(word)) return word;
    const low = word.toLowerCase();
    return start ? low.charAt(0).toUpperCase() + low.slice(1) : low;
  });
}

/** The section number in a catalogue page's link: ".../147983/chassis/4803" → "4803". */
export function sectionFromLink(url: string | null | undefined): string | null {
  const m = String(url ?? "").split(/[?#]/)[0].match(/\/(?:engine|chassis|body|electric|electrical)\/([A-Za-z0-9_-]{2,20})\/?$/);
  return m ? m[1] : null;
}

/** False when a catalogue link says it is another maker's list (".../epc/daihatsu-japan/..." for a Toyota): its numbers mean other sections. */
export function linkIsMakers(url: string | null | undefined, maker: string | null | undefined): boolean {
  const slug = String(url ?? "").toLowerCase().match(/\/epc\/([^/?#]+)\//)?.[1];
  const want = normBrand(maker).replace(/[^a-z0-9]+/g, "-");
  return !slug || !want || slug === want || slug.startsWith(`${want}-`);
}

/** "48510U - ABSORBER ASSY, FRONT RH" → its code and the page's own name for the part. */
export function codeAndName(line: string | null | undefined): { code: string | null; name: string | null } {
  const m = String(line ?? "").trim().match(/^([A-Z0-9]{3,8})\s+-\s+(.+)$/i);
  return m ? { code: m[1].toUpperCase(), name: m[2].trim() } : { code: null, name: null };
}

export type CarPart = {
  partId: string;
  name: string;
  number: string;
  brand: string | null;
  kind: string | null;
  tier: number;
  position: string | null;
  side: string | null;
  componentId: string | null;
  evidenceUrl: string | null;
  matchStatus: string | null;
  decision: string | null;
  fitSource: string | null;
  via: string | null;
  groupId: string | null;
  yearFrom: number | null;
  yearTo: number | null;
  /** Read from the maker's own page and passed every check (proven_listings.ts). */
  proven?: boolean;
};

export type PageRead = {
  id: string;
  url: string | null;
  site: string | null;
  at: string;
  grade: string | null;
  rows: Array<{
    number: string;
    line: string | null;
    lineNo: number | null;
    group: string | null;
    reason: string | null;
    dates: string | null;
    partType: string | null;
    place: string | null;
  }>;
  drawings: Array<{ id: string; key: string; width: number; height: number }>;
};

export type Section = {
  id: string;
  number: string | null;
  name: string;
  chapter: ChapterKey;
  sort_order: number;
  needs_answer: boolean;
};

export type SectionLink = {
  page_id: string;
  section_id: string;
  source_url: string | null;
  drawing_ref: string | null;
  saved_ref: string | null;
  drawing: { r2_key: string; width: number; height: number; site: string } | null;
};

export type MainPage = { id: string; site: string; grade: string; source_url: string; exact_frame: boolean; updated_at: string };
export type OwnerPlace = { number_norm: string; brand_norm: string; position: string; side: string; section_id: string };

export type CarCatalogue = {
  maker: string;
  parts: CarPart[];
  reads: PageRead[];
  sections: Section[];
  links: SectionLink[];
  pages: MainPage[];
  places: OwnerPlace[];
};

const placeKey = (p: { number: string; brand: string | null; position: string | null; side: string | null }) =>
  [normNumber(p.number), normBrand(p.brand), p.position ?? "", p.side ?? ""].join("|");
/** One part number of one brand: what every count counts (rule 6). */
export const partKey = (p: { number: string; brand: string | null }) => `${normNumber(p.number)}|${normBrand(p.brand)}`;

const axleOf = (s: string | null | undefined) => String(s ?? "").toLowerCase().match(/\b(front|rear)\b/)?.[1] ?? null;
/** A number listed for the front never takes a rear row's section, and the other way round. */
const placeAgrees = (rowPlace: string | null, position: string | null) => {
  const a = axleOf(rowPlace);
  const b = axleOf(position);
  return !a || !b || a === b;
};

export const isChecking = (p: CarPart) => p.matchStatus === "needs_checking" || (p.decision !== "confirmed" && !p.proven);

/** Every part row with the sections it sits in (none = not placed yet). */
export function placeParts(car: CarCatalogue): Array<{ part: CarPart; sections: string[]; byOwner: boolean }> {
  const byId = new Map(car.sections.map((s) => [s.id, s]));
  const byNumber = new Map(car.sections.filter((s) => s.number).map((s) => [s.number as string, s.id]));
  const owner = new Map(car.places.map((p) => [[p.number_norm, p.brand_norm, p.position, p.side].join("|"), p.section_id]));
  const readRows = new Map<string, Array<{ section: string; place: string | null }>>();
  for (const page of car.reads) {
    const section = byNumber.get(sectionFromLink(page.url) ?? "");
    if (!section) continue;
    for (const row of page.rows) {
      const n = normNumber(row.number);
      if (n) (readRows.get(n) ?? readRows.set(n, []).get(n)!).push({ section, place: row.place });
    }
  }
  const out = car.parts.map((part) => {
    const mine = owner.get(placeKey(part));
    if (mine && byId.has(mine)) return { part, sections: [mine], byOwner: true };
    const found = new Set<string>();
    for (const r of readRows.get(normNumber(part.number)) ?? []) if (placeAgrees(r.place, part.position)) found.add(r.section);
    // A part shared from a sister car can carry another maker's page.
    const linked = linkIsMakers(part.evidenceUrl, car.maker) ? byNumber.get(sectionFromLink(part.evidenceUrl) ?? "") : undefined;
    if (linked) found.add(linked);
    return { part, sections: [...found], byOwner: false };
  });
  const typeSections = new Map<string, Set<string>>();
  const typeKey = (p: CarPart) => (p.componentId ? `${p.componentId}|${p.position ?? ""}` : "");
  for (const row of out) {
    const k = typeKey(row.part);
    if (!k) continue;
    for (const id of row.sections) (typeSections.get(k) ?? typeSections.set(k, new Set()).get(k)!).add(id);
  }
  for (const row of out) {
    if (row.sections.length) continue;
    const same = typeSections.get(typeKey(row.part));
    if (same?.size === 1) row.sections = [...same];
  }
  return out;
}

export type DrawingPick = { key: string; width: number; height: number; site: string | null; grade: string | null };

/** The one version (M900A-AGBGE) this car's own main pages are for; null while they name none, or more than one. */
export function carVersion(car: CarCatalogue): string | null {
  const exact = car.pages.filter((p) => p.exact_frame);
  const grades = new Set((exact.length ? exact : car.pages).map((p) => p.grade).filter(Boolean));
  return grades.size === 1 ? [...grades][0] : null;
}
const isFull = (d: { width: number; height: number }) => d.width >= 300 && d.height >= 300;

/** Rule 12: a section page's own drawings when it has been read, else the main page's; never the icon when a full one exists. */
export function sectionDrawings(car: CarCatalogue, section: Section): DrawingPick[] {
  const reads = section.number ? car.reads.filter((p) => sectionFromLink(p.url) === section.number && p.drawings.length) : [];
  const own = carVersion(car);
  const read = reads.find((p) => own && p.grade === own) ?? reads[0];
  if (read) return read.drawings.map((d) => ({ key: d.key, width: d.width, height: d.height, site: read.site, grade: gradeWord(read.grade) }));
  const main = mainDrawing(car, section.id);
  return main ? [main] : [];
}

function mainDrawing(car: CarCatalogue, sectionId: string): DrawingPick | null {
  const all = car.links.filter((l) => l.section_id === sectionId && l.drawing);
  const best = all.find((l) => isFull(l.drawing!)) ?? all[0];
  if (!best) return null;
  const d = best.drawing!;
  return { key: d.r2_key, width: d.width, height: d.height, site: d.site, grade: gradeWord(car.pages.find((p) => p.id === best.page_id)?.grade ?? null) };
}

export function cardDrawing(car: CarCatalogue, section: Section): DrawingPick | null {
  const main = mainDrawing(car, section.id);
  if (main && isFull(main)) return main;
  return sectionDrawings(car, section).find(isFull) ?? main;
}

/** The link to open for a section: the site parts can be read from comes first. */
function siteLink(car: CarCatalogue, sectionId: string): { url: string; site: string } | null {
  const site = new Map(car.pages.map((p) => [p.id, p.site]));
  const links = car.links.filter((l) => l.section_id === sectionId && l.source_url);
  const best = links.find((l) => CATALOGUE_SITES[site.get(l.page_id) ?? ""]?.numbers) ?? links[0];
  return best ? { url: best.source_url!, site: site.get(best.page_id) ?? "" } : null;
}

export type SectionCard = {
  id: string;
  number: string | null;
  name: string;
  chapter: ChapterKey;
  listed: boolean;
  parts: number;
  checking: number;
  /** The part types in it, by name: what search, "By problem" and the picker use. */
  components: Array<{ id: string | null; name: string; parts: number; checking: number }>;
  numbers: string[];
  drawing: DrawingPick | null;
  siteUrl: string | null;
};

export function buildCar(car: CarCatalogue) {
  const placed = placeParts(car);
  const exact = new Set(car.pages.filter((p) => p.exact_frame).map((p) => p.id));
  const onExact = new Set(car.links.filter((l) => exact.has(l.page_id)).map((l) => l.section_id));
  const linked = new Set(car.links.map((l) => l.section_id));
  const holding = new Map<string, CarPart[]>();
  for (const row of placed) for (const id of row.sections) (holding.get(id) ?? holding.set(id, []).get(id)!).push(row.part);

  const chapterAt = (s: Section) => CHAPTER_KEYS.indexOf(s.chapter);
  const sections: SectionCard[] = car.sections
    .filter((s) => linked.has(s.id) || holding.has(s.id))
    .sort((a, b) => chapterAt(a) - chapterAt(b) || Number(a.sort_order) - Number(b.sort_order) || a.name.localeCompare(b.name))
    .map((s) => {
      const parts = holding.get(s.id) ?? [];
      return {
        id: s.id,
        number: s.number,
        name: s.name,
        chapter: s.chapter,
        listed: !exact.size || onExact.has(s.id) || parts.length > 0,
        parts: new Set(parts.map(partKey)).size,
        checking: new Set(parts.filter(isChecking).map(partKey)).size,
        components: componentsOf(parts),
        numbers: [...new Set(parts.map((p) => p.number))],
        drawing: cardDrawing(car, s),
        siteUrl: siteLink(car, s.id)?.url ?? null,
      };
    });

  // A number with any place still open is not placed yet, so placed + not placed is always the whole car.
  const open = new Map<string, CarPart[]>();
  for (const row of placed) if (!row.sections.length) (open.get(partKey(row.part)) ?? open.set(partKey(row.part), []).get(partKey(row.part))!).push(row.part);
  const total = new Set(car.parts.map(partKey)).size;
  const unplaced = [...open.values()].flat().map((p) => ({
    partId: p.partId,
    name: p.name,
    number: p.number,
    brand: p.brand,
    componentId: p.componentId,
    position: p.position,
    side: p.side,
    checking: isChecking(p),
    suggest: p.componentId ? sections.filter((s) => s.components.some((x) => x.id === p.componentId)).map((s) => s.id) : [],
  })).sort((a, b) => a.name.localeCompare(b.name) || a.number.localeCompare(b.number));

  return {
    version: carVersion(car),
    sections,
    unplaced,
    counts: { parts: total, placed: total - open.size, unplaced: open.size },
    names: car.sections.filter((s) => s.needs_answer && linked.has(s.id)).map((s) => ({
      id: s.id, name: s.name, chapter: s.chapter, pageId: car.links.find((l) => l.section_id === s.id)!.page_id,
    })),
    pages: car.pages.map((p) => {
      const mine = car.links.filter((l) => l.page_id === p.id);
      return {
        id: p.id,
        site: p.site,
        grade: p.grade,
        url: p.source_url,
        exact: p.exact_frame,
        sections: mine.length,
        drawingsWanted: mine.filter((l) => l.drawing_ref).length,
        drawingsLeft: mine.filter((l) => l.drawing_ref && l.drawing_ref !== l.saved_ref).length,
        addedAt: p.updated_at,
      };
    }),
  };
}

function componentsOf(parts: CarPart[]): SectionCard["components"] {
  const by = new Map<string, CarPart[]>();
  for (const p of parts) (by.get(p.componentId ?? p.name) ?? by.set(p.componentId ?? p.name, []).get(p.componentId ?? p.name)!).push(p);
  return [...by.values()].map((list) => ({
    id: list[0].componentId,
    name: list[0].name,
    parts: new Set(list.map(partKey)).size,
    checking: new Set(list.filter(isChecking).map(partKey)).size,
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** "left", "right" or "both"; empty when the maker gives no side. */
const sideOf = (sides: Array<string | null>) => {
  const s = new Set(sides.map((x) => String(x ?? "").toLowerCase()));
  return s.has("both") || (s.has("left") && s.has("right")) ? "both" : s.has("left") ? "left" : s.has("right") ? "right" : "";
};

const gradeWord = (g: string | null) => (g ? g.slice(g.lastIndexOf("-") + 1) : null);
const yearsText = (from: number | null, to: number | null) => (!from && !to ? null : from === to ? String(from) : `${from ?? "…"} – ${to ?? "now"}`);

const monthNo = (s: string) => {
  const m = s.trim().match(/^(\d{1,2})\.(\d{4})$/);
  return m ? Number(m[2]) * 12 + Number(m[1]) : /^now$/i.test(s.trim()) ? Infinity : null;
};
/** One number can take several rows on a page, a stretch of dates each: stretches that touch are one, a real gap shows both. */
export function joinDates(texts: Array<string | null | undefined>): string | null {
  const odd: string[] = [];
  const spans: Array<{ from: string; to: string; a: number; b: number }> = [];
  for (const t of new Set(texts.map((x) => String(x ?? "").trim()).filter(Boolean))) {
    const [from, to, more] = t.split(/\s*[–-]\s*/);
    const a = monthNo(from);
    const b = to && more === undefined ? monthNo(to) : null;
    if (a === null || b === null || b < a) odd.push(t);
    else spans.push({ from, to, a, b });
  }
  spans.sort((x, y) => x.a - y.a || x.b - y.b);
  const out: typeof spans = [];
  for (const s of spans) {
    const last = out.at(-1);
    if (!last || s.a > last.b + 1) out.push({ ...s });
    else if (s.b > last.b) Object.assign(last, { to: s.to, b: s.b });
  }
  return [...out.map((s) => `${s.from} – ${s.to}`), ...odd].join(", ") || null;
}

export function buildSection(car: CarCatalogue, sectionId: string) {
  const section = car.sections.find((s) => s.id === sectionId);
  if (!section) return null;
  const reads = section.number ? car.reads.filter((p) => sectionFromLink(p.url) === section.number) : [];
  const rowsFor = (part: CarPart) =>
    reads.flatMap((page) =>
      page.rows.filter((r) => normNumber(r.number) === normNumber(part.number) && placeAgrees(r.place, part.position))
        .map((r) => ({ page, row: r }))
    );
  const gradesHere = new Set(reads.map((p) => p.grade).filter(Boolean));

  // Another grade's number for the same place: shown beside ours, never saved as a part (rule 10).
  // This car's own grade is no other version: there the unsaved number is an old one, listed under what was not kept.
  const ownGrade = carVersion(car);
  const notes = new Map<string, Array<{ grade: string | null; number: string }>>();
  const noted = new Set<string>();
  for (const page of reads) {
    if (ownGrade && page.grade === ownGrade) continue;
    for (const r of page.rows) {
      const ours = r.group === "not_saved" ? String(r.reason ?? "").match(/different number here \(([^)]+)\)/)?.[1] : null;
      if (!ours || page.rows.some((x) => normNumber(x.number) === normNumber(ours))) continue;
      const list = notes.get(normNumber(ours)) ?? notes.set(normNumber(ours), []).get(normNumber(ours))!;
      if (!list.some((x) => normNumber(x.number) === normNumber(r.number))) list.push({ grade: gradeWord(page.grade), number: r.number });
      noted.add(normNumber(r.number));
    }
  }

  type Group = {
    key: string;
    name: string;
    componentId: string | null;
    position: string | null;
    side: string;
    codes: string[];
    order: number;
    numbers: Array<Record<string, unknown> & { tier: number; number: string }>;
  };
  const groups = new Map<string, Group>();
  // One number at one place is one line, whichever sides it is listed for; left and right get a row each only when
  // their numbers differ (48510 right, 48520 left).
  const lines = new Map<string, Array<{ part: CarPart; byOwner: boolean }>>();
  for (const row of placeParts(car)) {
    if (!row.sections.includes(sectionId)) continue;
    const k = `${row.part.componentId ?? row.part.name}|${row.part.position ?? ""}|${partKey(row.part)}`;
    (lines.get(k) ?? lines.set(k, []).get(k)!).push(row);
  }
  for (const rows of lines.values()) {
    const row = rows[0];
    const p = row.part;
    const side = sideOf(rows.map((r) => r.part.side));
    const key = `${p.componentId ?? p.name}|${p.position ?? ""}|${side}`;
    const g = groups.get(key) ?? groups.set(key, {
      key, name: p.name, componentId: p.componentId, position: p.position, side, codes: [], order: Number.MAX_SAFE_INTEGER, numbers: [],
    }).get(key)!;
    const hits = rowsFor(p);
    for (const h of hits) {
      const code = codeAndName(h.row.line).code;
      if (code && !g.codes.includes(code)) g.codes.push(code);
      if (h.row.lineNo != null) g.order = Math.min(g.order, h.row.lineNo);
    }
    const dated = hits.find((h) => h.row.dates);
    const grades = [...new Set(hits.map((h) => gradeWord(h.page.grade)).filter((x): x is string => Boolean(x)))];
    g.numbers.push({
      partId: p.partId,
      number: p.number,
      brand: p.brand,
      kind: p.kind,
      tier: p.tier,
      places: rows.map((r) => ({ position: r.part.position, side: r.part.side })),
      checking: rows.some((r) => isChecking(r.part)),
      dates: joinDates(hits.filter((h) => h.page === dated?.page).map((h) => h.row.dates)) ?? yearsText(p.yearFrom, p.yearTo),
      grade: gradesHere.size > 1 && grades.length === 1 ? grades[0] : null,
      others: notes.get(normNumber(p.number)) ?? [],
      fitSource: p.fitSource,
      via: p.via,
      evidenceUrl: p.evidenceUrl,
      componentId: p.componentId,
      groupId: p.groupId,
      name: p.name,
      byOwner: row.byOwner,
    });
  }
  // The same part at the same place, listed with no side: it is the "both sides" row, not a second one.
  for (const g of [...groups.values()]) {
    const both = g.side === "" ? groups.get(`${g.componentId ?? g.name}|${g.position ?? ""}|both`) : undefined;
    if (!both) continue;
    both.numbers.push(...g.numbers);
    both.codes = [...new Set([...both.codes, ...g.codes])];
    both.order = Math.min(both.order, g.order);
    groups.delete(g.key);
  }
  const parts = [...groups.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name) || String(b.position).localeCompare(String(a.position)));
  for (const g of parts) {
    g.codes.sort();
    g.numbers.sort((a, b) => a.tier - b.tier || a.number.localeCompare(b.number));
  }

  const onCar = new Set(car.parts.map((p) => normNumber(p.number)));
  const newest = reads[0] ?? null;
  const notKept: Array<{ code: string | null; name: string; number: string }> = [];
  for (const r of newest?.rows ?? []) {
    const n = normNumber(r.number);
    if (!n || onCar.has(n) || noted.has(n) || notKept.some((x) => normNumber(x.number) === n)) continue;
    const { code, name } = codeAndName(r.line);
    notKept.push({ code, name: sentenceCase(name ?? r.partType ?? "Part"), number: r.number });
  }
  return {
    parts,
    notKept,
    lastPageId: newest?.id ?? null,
    drawings: sectionDrawings(car, section),
    // The pages added for this section are all another version's: said on the page until this car's own one is added.
    otherVersion: ownGrade && gradesHere.size && !gradesHere.has(ownGrade)
      ? { page: gradeWord(reads.find((p) => p.grade)!.grade)!, car: gradeWord(ownGrade)! }
      : null,
    site: siteLink(car, sectionId),
  };
}

/**
 * A catalogue's main page: many section links and no section of its own in the address. Checked before the AI reads, so
 * it never costs anything. Reads the raw file: a single-file page keeps its links as "=3D" text split over lines.
 */
export function looksLikeMainPage(bytes: Uint8Array, site: string, url: string): boolean {
  if (!CATALOGUE_SITES[site] || sectionFromLink(url) || /\/products\//.test(url)) return false;
  const text = new TextDecoder("latin1").decode(bytes).replace(/=\r?\n/g, "").replace(/=3D/gi, "=");
  const found = new Set<string>();
  for (const m of text.matchAll(/href=["'][^"']*?(\/(?:engine|chassis|body|electric)\/[A-Za-z0-9_-]{2,20}|\/products\/[^"'?#]+)(?=["'?#])/gi)) {
    found.add(m[1].toLowerCase());
    if (found.size >= 20) return true;
  }
  return false;
}

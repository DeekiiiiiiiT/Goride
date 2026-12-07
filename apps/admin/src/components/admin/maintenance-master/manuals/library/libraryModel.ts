/**
 * The Manuals library's data, as plain functions (docs/stitch/manuals-library-dominion).
 *
 * - The list endpoint returns one row per platform FAMILY. The Roomy has two (2WD M900, 4WD M910), so the old page
 *   showed it twice. The library joins families that share make + model into one model ("one book per model").
 * - One book that covers both families (extra_platform_ids, or two older rows with the same file_sha256) is ONE
 *   document that "fits 2WD and 4WD".
 * - The coverage ribbon splits the catalogue's build periods by each document's built run.
 */
import type { BuildPeriod, DocType, ManualSummary, ModelFamilyRow } from "../manualsApi";
import { docTypeOf } from "../manualsApi";

export type LibStatus = "reading" | "waiting_check" | "stopped" | "rejected" | "checked";

/** Least finished first: a document is only as done as its least done copy. */
const STATUS_RANK: Record<string, number> = { reading: 0, waiting_check: 1, stopped: 2, rejected: 3, checked: 4 };

export type LibCopy = { manual: ManualSummary; family: ModelFamilyRow; version: string };

export type LibDoc = {
  key: string;
  title: string;
  docType: DocType;
  market: string;
  status: LibStatus;
  copies: LibCopy[];
  pageCount: number;
  pagesToRead: number;
  run: BuildPeriod | null;
  uploadedAt: string | null;
  checkedAt: string | null;
  /**
   * BU-ENG-66: the book is still "reading" five minutes after it was saved and has no page job — an upload that never
   * finished. The library says so and offers the file again instead of showing a silent "Reading".
   */
  stuck: boolean;
  /**
   * R9-4: what the server's health view found wrong with this book (0 = nothing known is wrong). The copies of one PDF
   * are the same book, so the largest copy's count stands for it — never the sum.
   */
  problemCount: number;
  hasProblems: boolean;
};

export type LibModel = {
  key: string;
  make: string;
  model: string;
  /** The body type of this vehicle section ("Van", "Truck", "Minivan"); null = the body is not recorded (BU-ENG-40). */
  body: string | null;
  alsoSoldAs: string[];
  families: ModelFamilyRow[];
  versions: string[];
  periods: BuildPeriod[];
  docs: LibDoc[];
};

export type LibMaker = { make: string; models: LibModel[]; docCount: number };

function clean(s: string | null | undefined): string {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

/** "Toyota Roomy 2016–2020" → "Toyota Roomy" (an older server sends only the name). */
export function stripYears(name: string): string {
  return clean(name.replace(/\s\d{4}(?:\s*[–-]\s*(?:\d{4})?)?\s*$/, ""));
}

/** The family's make and model: the server's own fields, else read from its plain name. */
export function makeModelOf(f: ModelFamilyRow): { make: string; model: string } {
  if (f.make && f.model) return { make: clean(f.make), model: clean(f.model) };
  const name = stripYears(clean(f.name ?? f.label ?? f.code));
  const [make, ...rest] = name.split(" ");
  return { make: make || "Other", model: rest.join(" ") || name };
}

/** "2WD (M900)" from the catalogue label, else "2WD · M900A". The catalogue label's sister list ("Roomy / Tank …") is never shown. */
export function versionOf(f: ModelFamilyRow): string {
  const fromLabel = clean(f.label)
    .split("·")
    .map((p) => p.trim())
    .filter((p) => p && !p.includes("/") && !p.includes("—") && !/family/i.test(p))
    .join(" · ");
  if (fromLabel) return fromLabel;
  // An internal family code ("M900-2WD-FAMILY") is never shown; a chassis code ("M900A") is.
  const code = f.code && !/family/i.test(f.code) ? f.code : "";
  return [f.drivetrain, code].filter(Boolean).join(" · ");
}

/** The year a book's cover shows: the year in its own name ("Toyota Roomy 2019 owner's manual"), else its build start. */
export function docYear(title: string | null | undefined, run: BuildPeriod | null | undefined): number | null {
  const m = String(title ?? "").match(/\b(19[5-9]\d|20\d\d)\b/);
  return m ? Number(m[1]) : (run?.from_year ?? null);
}

/** A date-only value ("2019-06-26") in plain words, never shifted by the time zone: "26 Jun 2019". */
export function dayText(value: string | null | undefined): string {
  const m = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return mon ? `${Number(m[3])} ${mon} ${m[1]}` : "";
}

/** Pages waiting to be tried again (queued with a reason from their last try), as plain lines for the screen. */
export function retryLines(pages: Array<{ pdf_page: number; printed_page: number | null; status: string; error: string | null }>): string[] {
  return pages
    .filter((p) => p.status === "queued" && p.error)
    .map((p) => {
      const name = p.printed_page != null && p.printed_page >= 1 ? `Page ${p.printed_page}` : `Front page ${p.pdf_page}`;
      return `${name}: the last try did not work, so Roam tries again shortly. Why: ${p.error}`;
    });
}

export function monthIndex(year: number, month: number | null | undefined, end: boolean): number {
  const m = month != null && month >= 1 && month <= 12 ? month : end ? 12 : 1;
  return year * 12 + (m - 1);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "November 2018 – August 2020", "September 2020 – now"; short = "Nov 2018 – Aug 2020". */
export function periodLabel(p: BuildPeriod | null, short = false): string {
  if (!p?.from_year) return "";
  const names = short ? MON : MONTHS;
  const side = (y: number, m: number | null) => (m != null && m >= 1 && m <= 12 ? `${names[m - 1]} ${y}` : String(y));
  const start = side(p.from_year, p.from_month);
  const end = p.to_year ? side(p.to_year, p.to_month) : "now";
  return start === end ? start : `${start} – ${end}`;
}

function runOf(m: ManualSummary): BuildPeriod | null {
  if (!m.year_from) return null;
  return { from_year: m.year_from, from_month: m.month_from ?? null, to_year: m.year_to ?? null, to_month: m.month_to ?? null };
}

function spanOf(p: BuildPeriod): [number, number] {
  return [monthIndex(p.from_year ?? 0, p.from_month, false), p.to_year ? monthIndex(p.to_year, p.to_month, true) : Infinity];
}

export function overlaps(a: BuildPeriod, b: BuildPeriod): boolean {
  const [a0, a1] = spanOf(a);
  const [b0, b1] = spanOf(b);
  return a0 <= b1 && b0 <= a1;
}

/** One book per PDF: copies saved to several families (same fingerprint) are joined. `keep` narrows to one section. */
export function documentsOf(families: ModelFamilyRow[], keep?: (m: ManualSummary) => boolean): LibDoc[] {
  const byKey = new Map<string, LibCopy[]>();
  for (const family of families) {
    for (const manual of family.manuals) {
      if (keep && !keep(manual)) continue;
      const key = manual.file_sha256 || manual.id;
      const list = byKey.get(key) ?? [];
      list.push({ manual, family, version: versionOf(family) });
      byKey.set(key, list);
    }
  }
  const docs: LibDoc[] = [];
  for (const [key, copies] of byKey) {
    copies.sort((a, b) => a.version.localeCompare(b.version));
    const first = copies[0].manual;
    const status = copies
      .map((c) => c.manual.status)
      .sort((a, b) => (STATUS_RANK[a] ?? 0) - (STATUS_RANK[b] ?? 0))[0] as LibStatus;
    const checked = copies.map((c) => c.manual.checked_at).filter(Boolean).sort().pop() ?? null;
    // BU-ENG-66: the server marks a reading book with 0 page jobs after five minutes; any copy of the PDF says it.
    const stuck = status === "reading" && copies.some((c) => c.manual.stuck === true);
    // R9-4: one PDF saved to two families is one book — its copies' problems are not added up twice.
    const problemCount = copies.reduce((most, c) => Math.max(most, Number(c.manual.problem_count ?? 0) || 0), 0);
    docs.push({
      key,
      title: first.title,
      docType: docTypeOf(first.doc_type),
      market: first.market,
      status,
      copies,
      pageCount: first.page_count,
      pagesToRead: first.pages_count ?? Math.max(0, first.page_to - first.page_from + 1),
      run: runOf(first),
      uploadedAt: (first.uploaded_at ?? first.created_at) as string | null,
      checkedAt: checked as string | null,
      stuck,
      problemCount,
      hasProblems: problemCount > 0,
    });
  }
  // Newest first.
  return docs.sort((a, b) => String(b.uploadedAt ?? "").localeCompare(String(a.uploadedAt ?? "")));
}

function uniquePeriods(list: BuildPeriod[]): BuildPeriod[] {
  const seen = new Map<string, BuildPeriod>();
  for (const p of list) if (p.from_year) seen.set(`${p.from_year}-${p.from_month}-${p.to_year}-${p.to_month}`, p);
  return [...seen.values()].sort((a, b) => spanOf(a)[0] - spanOf(b)[0]);
}

/**
 * A family split by each book's OWN car (BU-ENG-25). Twin cars share one family ("ZRR80G — Toyota Esquire, Toyota
 * Noah, Toyota Voxy"; "NCP160V — Toyota Probox, Toyota Succeed") and the family names its first car, so filing by the
 * family put Voxy books under Noah and Succeed books under Probox. Each part keeps the family (versions, build
 * periods) but holds only the books of one car. A family with no book is filed under its own car, as before.
 */
export function familyParts(f: ModelFamilyRow): Array<{ make: string; model: string; family: ModelFamilyRow }> {
  const own = makeModelOf(f);
  if (!f.manuals.length) return [{ ...own, family: f }];
  const parts = new Map<string, { make: string; model: string; family: ModelFamilyRow }>();
  for (const manual of f.manuals) {
    const make = clean(manual.make) || own.make;
    const model = clean(manual.model) || own.model;
    const key = `${make.toLowerCase()}|${model.toLowerCase()}`;
    const part = parts.get(key) ?? { make, model, family: { ...f, manuals: [] } };
    part.family.manuals.push(manual);
    parts.set(key, part);
  }
  return [...parts.values()];
}

// ---------------------------------------------------------------------------
// One section per vehicle: make + model + body type (BU-ENG-40)
// ---------------------------------------------------------------------------

function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  return clean(a).toLowerCase() === clean(b).toLowerCase();
}

/** The section key: "toyota|liteace|van". A car with no body recorded keeps the plain make|model key. */
export function sectionKey(make: string, model: string, body: string | null | undefined): string {
  const base = `${clean(make).toLowerCase()}|${clean(model).toLowerCase()}`;
  const b = clean(body);
  return b ? `${base}|${b.toLowerCase()}` : base;
}

/** "Toyota Liteace Van"; a body not recorded reads "Toyota Succeed body not recorded" only beside a sibling body. */
export function sectionLabel(m: { make: string; model: string; body: string | null }, hasSiblingBody = false): string {
  const base = `${clean(m.make)} ${clean(m.model)}`.trim();
  if (m.body) return `${base} ${m.body}`.trim();
  return hasSiblingBody ? `${base} body not recorded` : base;
}

/**
 * The body a car belongs to (BU-ENG-40): its own, or — when the catalogue has not recorded one — the one body every
 * other car of that model prints. A model with two bodies leaves it unrecorded, and it gets its own section. Never
 * guessed.
 */
function carBody(car: NonNullable<ModelFamilyRow["cars"]>[number], all: NonNullable<ModelFamilyRow["cars"]>): string | null {
  const own = clean(car.body_type);
  if (own) return own;
  const bodies = new Set(
    all.filter((c) => sameName(c.make, car.make) && sameName(c.model, car.model)).map((c) => clean(c.body_type)).filter(Boolean),
  );
  return bodies.size === 1 ? [...bodies][0] : null;
}

/** The section a book's car belongs in: its own model, or a badge it lists (BU-ENG-32), plus a body it covers. */
function coversSection(m: LibModel, manual: ManualSummary): boolean {
  // The maker too: two makers can sell a car of the same name, and a book never crosses them.
  const bookMake = clean(manual.make);
  if (bookMake && !sameName(bookMake, m.make)) return false;
  const badges = [clean(manual.model) || m.model, ...(manual.models ?? []).map((b) => clean(b))].filter(Boolean);
  if (!badges.some((b) => sameName(b, m.model))) return false;
  // A book whose tables prove their bodies shows only under those; with no body proof it covers the badge's cars.
  const bodies = (manual.body_types ?? []).map((b) => clean(b)).filter(Boolean);
  if (!bodies.length) return true;
  return m.body != null && bodies.some((b) => sameName(b, m.body));
}

/** Families joined into vehicles (make + model + body), vehicles filed under their maker (BU-ENG-40). */
export function groupLibrary(rows: ModelFamilyRow[]): LibMaker[] {
  const models = new Map<string, LibModel>();
  // Every car the rows know, so a car with no body can join the one body its model prints.
  const allCars = rows.flatMap((r) => r.cars ?? []);
  const ensure = (make: string, model: string, body: string | null): LibModel => {
    const key = sectionKey(make, model, body);
    const cur = models.get(key) ?? { key, make, model, body, alsoSoldAs: [], families: [], versions: [], periods: [], docs: [] };
    models.set(key, cur);
    return cur;
  };
  const addFamily = (cur: LibModel, f: ModelFamilyRow) => {
    // A family can arrive in parts (familyParts: one part per book name). The section keeps ONE copy of the family
    // with every part's books: the documents are then filtered by coversSection, so a Voxy book still never appears
    // under Noah (BU-ENG-25) — while the books of two names in one vehicle (the "HiAce Commuter / Regius Ace" books
    // under Hiace Bus) are no longer lost (BU-ENG-43).
    const known = cur.families.find((x) => x.platform_id === f.platform_id);
    if (known) {
      for (const man of f.manuals) if (!known.manuals.some((m) => m.id === man.id)) known.manuals.push(man);
    } else cur.families.push(f);
    const familyCar = makeModelOf(f);
    const twins = [...f.also_sold_as, `${familyCar.make} ${familyCar.model}`];
    const own = `${cur.make} ${cur.model}`.toLowerCase();
    for (const a of twins) if (!cur.alsoSoldAs.includes(a) && a.toLowerCase() !== own) cur.alsoSoldAs.push(a);
    const v = versionOf(f);
    if (v && !cur.versions.includes(v)) cur.versions.push(v);
  };
  // The main section of each family: most cars of that section, then by key (the old "family main car" rule).
  const familyCounts = new Map<string, Map<string, number>>();
  for (const { make, model, family: f } of rows.flatMap(familyParts)) {
    const cars = f.cars ?? [];
    if (!cars.length) {
      // An older server (or a model with no car row): one section, body not recorded — exactly as before.
      const cur = ensure(make, model, null);
      addFamily(cur, f);
      cur.periods = uniquePeriods([...cur.periods, ...(f.periods ?? [])]);
      continue;
    }
    // Every car the family holds is a vehicle section. A twin family (ZRR80W: Noah and Voxy) creates a section for
    // each car; the books are attached per section below, so a Voxy book never appears under the Noah.
    for (const car of cars) {
      const body = carBody(car, allCars);
      const cur = ensure(clean(car.make) || make, clean(car.model) || model, body);
      addFamily(cur, f);
      const counts = familyCounts.get(f.platform_id) ?? new Map<string, number>();
      counts.set(cur.key, (counts.get(cur.key) ?? 0) + 1);
      familyCounts.set(f.platform_id, counts);
      cur.periods = uniquePeriods([
        ...cur.periods,
        {
          from_year: car.from_year ?? null,
          from_month: car.from_month ?? null,
          to_year: car.to_year ?? null,
          to_month: car.to_month ?? null,
        },
      ]);
    }
  }
  for (const m of models.values()) {
    m.periods = m.periods.filter((p) => p.from_year);
    m.versions.sort();
    m.docs = [];
  }
  // The main section of each family (most cars), for the one book that names no vehicle at all (see below).
  const familyMain = new Map<string, string>();
  for (const [fam, counts] of familyCounts) {
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best) familyMain.set(fam, best[0]);
  }
  // One document per PDF, filed by the vehicle it names: the sections its own model or a badge it lists covers
  // (BU-ENG-25/32). A book no car carries gets its OWN section, named after the book's make + model (BU-ENG-43) — never
  // its family's main vehicle, which put the HiAce Commuter books inside the Regiusace section.
  const bookSections = new Map<string, { make: string; model: string; families: ModelFamilyRow[]; docs: LibDoc[] }>();
  for (const d of documentsOf(rows)) {
    const owners = [...models.values()].filter((m) => d.copies.some((c) => coversSection(m, c.manual)));
    if (owners.length) {
      for (const m of owners) if (!m.docs.some((x) => x.key === d.key)) m.docs.push(d);
      continue;
    }
    const first = d.copies[0];
    const own = makeModelOf(first.family);
    const make = clean(first.manual.make) || own.make;
    const model = clean(first.manual.model) || own.model;
    if (!make || !model) {
      // A book that names no vehicle: it stays on its family's main vehicle, as before.
      for (const c of d.copies) {
        const key = familyMain.get(c.family.platform_id);
        const sec = key ? models.get(key) : undefined;
        if (sec && !sec.docs.some((x) => x.key === d.key)) {
          sec.docs.push(d);
          break;
        }
      }
      continue;
    }
    const key = sectionKey(make, model, null);
    const group = bookSections.get(key) ?? { make, model, families: [], docs: [] };
    for (const c of d.copies) if (!group.families.some((f) => f.platform_id === c.family.platform_id)) group.families.push(c.family);
    group.docs.push(d);
    bookSections.set(key, group);
  }
  // The book sections last: their shelf is the books' own build years (no car stands behind them), so the books show.
  for (const group of bookSections.values()) {
    const cur = ensure(group.make, group.model, null);
    for (const f of group.families) addFamily(cur, f);
    cur.periods = uniquePeriods([...cur.periods, ...group.docs.map((d) => d.run).filter((p): p is BuildPeriod => p != null)]);
    for (const d of group.docs) if (!cur.docs.some((x) => x.key === d.key)) cur.docs.push(d);
  }
  const makers = new Map<string, LibMaker>();
  for (const m of models.values()) {
    const mk = makers.get(m.make.toLowerCase()) ?? { make: m.make, models: [], docCount: 0 };
    mk.models.push(m);
    mk.docCount += m.docs.length;
    makers.set(m.make.toLowerCase(), mk);
  }
  for (const mk of makers.values()) {
    mk.models.sort((a, b) => a.model.localeCompare(b.model) || String(a.body ?? "").localeCompare(String(b.body ?? "")));
  }
  return [...makers.values()].sort((a, b) => a.make.localeCompare(b.make));
}

/** The bodies a model prints, so a page can say "body not recorded" only beside a sibling body. */
export function siblingBodies(models: LibModel[], m: LibModel): boolean {
  return models.some((x) => x.key !== m.key && sameName(x.make, m.make) && sameName(x.model, m.model) && x.body != null);
}

export type CoverState = "checked" | "waiting" | "reading" | "none";

export type CoverSegment = { period: BuildPeriod; state: CoverState; docs: LibDoc[] };

function stateOf(docs: LibDoc[]): CoverState {
  if (docs.some((d) => d.status === "checked")) return "checked";
  if (docs.some((d) => d.status === "waiting_check")) return "waiting";
  if (docs.some((d) => d.status === "reading")) return "reading";
  return "none";
}

function toPeriod(start: number, end: number): BuildPeriod {
  return {
    from_year: Math.floor(start / 12),
    from_month: (start % 12) + 1,
    to_year: end === Infinity ? null : Math.floor(end / 12),
    to_month: end === Infinity ? null : (end % 12) + 1,
  };
}

/**
 * The coverage ribbon: each catalogue build period, cut where a document's run starts or ends inside it. A part
 * that no document covers is "none". Neighbouring parts with the same documents are joined.
 */
export function coverageOf(periods: BuildPeriod[], docs: LibDoc[]): CoverSegment[] {
  const out: CoverSegment[] = [];
  // A navigation manual stands behind no car: it holds no maintenance values, so it never covers a period (BU-ENG-23).
  const standing = docs.filter((d) => d.docType !== "navigation");
  // Year-only runs are snapped to one build period (see effectiveRun).
  const dated = standing
    .map((d) => ({ ...d, run: effectiveRun(d, periods) }))
    .filter((d) => d.run);
  for (const p of periods) {
    const [p0, p1] = spanOf(p);
    const cuts = new Set<number>([p0]);
    for (const d of dated) {
      const [d0, d1] = spanOf(d.run as BuildPeriod);
      if (d0 > p0 && d0 <= p1) cuts.add(d0);
      if (d1 !== Infinity && d1 + 1 > p0 && d1 < p1) cuts.add(d1 + 1);
    }
    const starts = [...cuts].sort((a, b) => a - b);
    starts.forEach((s, i) => {
      const e = i + 1 < starts.length ? starts[i + 1] - 1 : p1;
      const seg = toPeriod(s, e);
      // A document with no run is placed by nothing; a dated one where it overlaps.
      const here = dated.filter((d) => overlaps(d.run as BuildPeriod, seg)).map((d) => standing.find((x) => x.key === d.key) as LibDoc);
      const prev = out[out.length - 1];
      const sameDocs = prev && prev.docs.length === here.length && prev.docs.every((d) => here.includes(d));
      const touching = prev && spanOf(prev.period)[1] + 1 === s;
      if (prev && sameDocs && touching) prev.period = toPeriod(spanOf(prev.period)[0], e);
      else out.push({ period: seg, state: stateOf(here), docs: here });
    });
  }
  return out;
}

function overlapMonths(a: BuildPeriod, b: BuildPeriod): number {
  const [a0, a1] = spanOf(a);
  const [b0, b1] = spanOf(b);
  const end = Math.min(a1, b1, 9999 * 12);
  return Math.max(0, end - Math.max(a0, b0) + 1);
}

/**
 * The run a document stands for on the shelves and the ribbon. A run known to the month is used as it is. A
 * year-only run (saved before months were stored: "2020 onward") is snapped to the ONE catalogue build period it
 * overlaps most, so it never spills into the period before (Jan–Aug 2020 belongs to the older Roomy).
 */
export function effectiveRun(d: LibDoc, periods: BuildPeriod[]): BuildPeriod | null {
  if (!d.run) return null;
  if (d.run.from_month != null || !periods.length) return d.run;
  const best = [...periods].sort((a, b) => overlapMonths(d.run as BuildPeriod, b) - overlapMonths(d.run as BuildPeriod, a))[0];
  return overlapMonths(d.run, best) ? best : d.run;
}

/** Each document on the one shelf (build period) it overlaps most; undated documents on the newest shelf. */
export function assignShelves(periods: BuildPeriod[], docs: LibDoc[]): Map<number, LibDoc[]> {
  const out = new Map<number, LibDoc[]>();
  periods.forEach((_, i) => out.set(i, []));
  if (!periods.length) return out;
  const newest = periods.length - 1;
  for (const d of docs) {
    const run = effectiveRun(d, periods);
    let at = newest;
    if (run) {
      let bestN = -1;
      periods.forEach((p, i) => {
        const n = overlapMonths(run, p);
        if (n > bestN) {
          bestN = n;
          at = i;
        }
      });
    }
    out.get(at)?.push(d);
  }
  return out;
}

/**
 * Each shelf's documents that sit on ANOTHER shelf but whose run covers some of its build years (a 2016–2023 book on the
 * 2016–2023 shelf also covers the Nov 2016 – Sep 2019 shelf). A shelf with none of its own and none here has no book.
 */
export function coveringShelves(periods: BuildPeriod[], shelves: Map<number, LibDoc[]>): Map<number, Array<{ doc: LibDoc; shelf: number }>> {
  const out = new Map<number, Array<{ doc: LibDoc; shelf: number }>>();
  periods.forEach((p, i) => {
    const own = shelves.get(i) ?? [];
    const list: Array<{ doc: LibDoc; shelf: number }> = [];
    for (const [shelf, there] of shelves) {
      if (shelf === i) continue;
      for (const d of there) {
        if (own.includes(d)) continue;
        const run = effectiveRun(d, periods);
        if (run && overlapMonths(run, p) > 0) list.push({ doc: d, shelf });
      }
    }
    out.set(i, list);
  });
  return out;
}

export function statusCounts(docs: LibDoc[]): Record<LibStatus, number> {
  const c: Record<LibStatus, number> = { reading: 0, waiting_check: 0, stopped: 0, rejected: 0, checked: 0 };
  for (const d of docs) c[d.status] = (c[d.status] ?? 0) + 1;
  return c;
}

/**
 * 7 Dec: the library's own numbers in BOOKS, the same unit as the health card ("274 books waiting") and the database.
 * A book that covers two models sits under both models, so counting documents per model counted it twice
 * (312 waiting against 274 books). Each saved book (manual id) counts once, by its own status.
 */
export function bookCounts(docs: LibDoc[]): Record<LibStatus, number> {
  const c: Record<LibStatus, number> = { reading: 0, waiting_check: 0, stopped: 0, rejected: 0, checked: 0 };
  const seen = new Set<string>();
  for (const d of docs) {
    for (const copy of d.copies) {
      const id = String(copy.manual.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const s = String(copy.manual.status) as LibStatus;
      if (s in c) c[s] += 1;
    }
  }
  return c;
}

/** R9-4: how many books the server's health view flags (the "Has problems" button's own number). */
export function problemCount(docs: LibDoc[]): number {
  return docs.filter((d) => d.hasProblems).length;
}

/** The Manuals list's filters: the status buttons, the kind buttons and R9-4's "Has problems" switch. */
export type DocFilter = {
  /** "all" or one of the status buttons. */
  status: string;
  /** "all" or one of the kind buttons. */
  kind: string;
  /** R9-4: only the books the health view flagged. */
  problemsOnly?: boolean;
};

/** Whether the list shows this book under the current filters (the one place the filters are read). */
export function docMatches(d: LibDoc, filter: DocFilter): boolean {
  if (filter.status !== "all" && d.status !== filter.status) return false;
  if (filter.kind !== "all" && d.docType !== filter.kind) return false;
  if (filter.problemsOnly === true && !d.hasProblems) return false;
  return true;
}

/** Each maker's colour world (shelf ribbon, covers, glows). Unknown makes get a fixed pick from two fallbacks. */
const MAKER_COLOURS: Record<string, [string, string]> = {
  toyota: ["#ff5f6d", "#ffc371"],
  honda: ["#4776e6", "#8e54e9"],
  nissan: ["#11998e", "#38ef7d"],
  mazda: ["#ff5fa2", "#ffb86b"],
  suzuki: ["#38bdf8", "#6366f1"],
  daihatsu: ["#f97316", "#facc15"],
  subaru: ["#2563eb", "#22d3ee"],
  mitsubishi: ["#ef4444", "#f472b6"],
};
const FALLBACK: Array<[string, string]> = [
  ["#ff5fa2", "#ffb86b"],
  ["#38bdf8", "#6366f1"],
];

export function makerColours(make: string): [string, string] {
  const k = make.toLowerCase();
  if (MAKER_COLOURS[k]) return MAKER_COLOURS[k];
  let h = 0;
  for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FALLBACK[h % FALLBACK.length];
}

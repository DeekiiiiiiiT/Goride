/**
 * The Manuals library's data, as plain functions (docs/stitch/manuals-library-dominion).
 *
 * - The list endpoint returns one row per platform FAMILY. The Roomy has two (2WD M900, 4WD M910), so the old page
 *   showed it twice. The library joins families that share make + model into one model ("one book per model").
 * - One book that covers both families (extra_platform_ids, or two older rows with the same file_sha256) is ONE
 *   document that "fits 2WD and 4WD".
 * - The coverage ribbon splits the catalogue's build periods by each document's built run.
 */
import type { BuildPeriod, ManualSummary, ModelFamilyRow } from "../manualsApi";

export type LibStatus = "reading" | "waiting_check" | "stopped" | "rejected" | "checked";

/** Least finished first: a document is only as done as its least done copy. */
const STATUS_RANK: Record<string, number> = { reading: 0, waiting_check: 1, stopped: 2, rejected: 3, checked: 4 };

export type LibCopy = { manual: ManualSummary; family: ModelFamilyRow; version: string };

export type LibDoc = {
  key: string;
  title: string;
  docType: "owners_manual" | "schedule";
  market: string;
  status: LibStatus;
  copies: LibCopy[];
  pageCount: number;
  pagesToRead: number;
  run: BuildPeriod | null;
  uploadedAt: string | null;
  checkedAt: string | null;
};

export type LibModel = {
  key: string;
  make: string;
  model: string;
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

/** One document per PDF: copies saved to several families (same fingerprint) are joined. */
export function documentsOf(families: ModelFamilyRow[]): LibDoc[] {
  const byKey = new Map<string, LibCopy[]>();
  for (const family of families) {
    for (const manual of family.manuals) {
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
    docs.push({
      key,
      title: first.title,
      docType: first.doc_type === "owners_manual" ? "owners_manual" : "schedule",
      market: first.market,
      status,
      copies,
      pageCount: first.page_count,
      pagesToRead: first.pages_count ?? Math.max(0, first.page_to - first.page_from + 1),
      run: runOf(first),
      uploadedAt: (first.uploaded_at ?? first.created_at) as string | null,
      checkedAt: checked as string | null,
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

/** Families joined into models (make + model), models filed under their maker. */
export function groupLibrary(rows: ModelFamilyRow[]): LibMaker[] {
  const models = new Map<string, LibModel>();
  for (const f of rows) {
    const { make, model } = makeModelOf(f);
    const key = `${make.toLowerCase()}|${model.toLowerCase()}`;
    const cur = models.get(key) ?? { key, make, model, alsoSoldAs: [], families: [], versions: [], periods: [], docs: [] };
    cur.families.push(f);
    for (const a of f.also_sold_as) if (!cur.alsoSoldAs.includes(a) && a.toLowerCase() !== `${make} ${model}`.toLowerCase()) cur.alsoSoldAs.push(a);
    const v = versionOf(f);
    if (v && !cur.versions.includes(v)) cur.versions.push(v);
    cur.periods = uniquePeriods([...cur.periods, ...(f.periods ?? [])]);
    models.set(key, cur);
  }
  for (const m of models.values()) {
    m.versions.sort();
    m.docs = documentsOf(m.families);
  }
  const makers = new Map<string, LibMaker>();
  for (const m of models.values()) {
    const mk = makers.get(m.make.toLowerCase()) ?? { make: m.make, models: [], docCount: 0 };
    mk.models.push(m);
    mk.docCount += m.docs.length;
    makers.set(m.make.toLowerCase(), mk);
  }
  for (const mk of makers.values()) mk.models.sort((a, b) => a.model.localeCompare(b.model));
  return [...makers.values()].sort((a, b) => a.make.localeCompare(b.make));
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
  // Year-only runs are snapped to one build period (see effectiveRun).
  const dated = docs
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
      const here = dated.filter((d) => overlaps(d.run as BuildPeriod, seg)).map((d) => docs.find((x) => x.key === d.key) as LibDoc);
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

export function statusCounts(docs: LibDoc[]): Record<LibStatus, number> {
  const c: Record<LibStatus, number> = { reading: 0, waiting_check: 0, stopped: 0, rejected: 0, checked: 0 };
  for (const d of docs) c[d.status] = (c[d.status] ?? 0) + 1;
  return c;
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

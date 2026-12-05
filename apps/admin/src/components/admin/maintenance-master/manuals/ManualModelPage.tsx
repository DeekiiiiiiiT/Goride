/**
 * One model's shelf (docs/stitch/manuals-library-dominion, screen 2): the model's families joined (Roomy 2WD M900 +
 * 4WD M910), its coverage ribbon, then one shelf per catalogue build period with the documents standing on it.
 * Every action of the old model page is kept: check, see the numbers, read again, stop reading, read failed pages
 * again, choose different pages, the model's specs and what every car of the model uses now.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { MaintenanceServiceCategory } from "../../../../types/maintenance";
import type { MaintenanceRule } from "../maintenanceMasterApi";
import type { ModelRef } from "./ManualsTab";
import { MARKETS, docKindLabel, getManual, listModelFamilies, marketLabel, rereadPages, stopManual, type ManualDetail, type ManualSummary, type ModelFamilyRow } from "./manualsApi";
import { dateText } from "./manualsUi";
import { pageListText } from "./specsFormat";
import { isSetAsideValue } from "./setAsideText";
import { CoverageLegend, type StatusPick } from "./library/Coverage";
import { ModelSpecsPanel, ModelTabBar, type ModelTab } from "./library/ModelSpecsPanel";
import {
  assignShelves,
  coverageOf,
  coveringShelves,
  docYear,
  groupLibrary,
  retryLines,
  periodLabel,
  sectionLabel,
  type LibCopy,
  type LibDoc,
  type LibModel,
} from "./library/libraryModel";
import {
  BTN_GLASS,
  BTN_MAIN,
  BTN_STOP,
  Breadcrumb,
  BookCover,
  Chip,
  CountryChip,
  EmptyCover,
  GLASS,
  GLASS_SOFT,
  HEAD,
  KindChip,
  LIcon,
  LibraryCanvas,
  SOFT,
  STATE_COLOUR,
  StatusChip,
} from "./library/libraryUi";
import { makerColours } from "./library/libraryModel";
import { markModelAdded } from "./batch/CheckEveryModel";
import { ModelBookCars } from "./batch/ModelBookCars";
import { storedBooksOf, type ModelCheck } from "./batch/modelBookCheck";

type Props = {
  token: string;
  model: ModelRef;
  rules: MaintenanceRule[];
  categories: MaintenanceServiceCategory[];
  canEdit: boolean;
  canApprove: boolean;
  /** Bumped by the parent when something changed elsewhere (an approval). */
  refreshKey: number;
  onBack: () => void;
  /** The breadcrumb's maker: open that maker's models. */
  onMaker?: (make: string) => void;
  onOpenCheck: (manualId: string) => void;
  onOpenDoc: (docKey: string) => void;
  onUpload: (platformId: string, modelName: string) => void;
  /** BU-ENG-74: a "Check every model" result for this model (Manuals home → Open), shown without a second read. */
  bookCarsCheck?: ModelCheck | null;
  onChanged: () => void;
};

/** Load every family of a model and every manual's detail. Shared with the document page. */
export function useModelShelf(token: string, model: ModelRef, refreshKey: number) {
  const [rows, setRows] = useState<ModelFamilyRow[]>([]);
  const [details, setDetails] = useState<Record<string, ManualDetail>>({});
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  // 74-22: a model's books were all fetched at once (Noah + Voxy ≈ 40 full books): each took 10–30 s (1,890 loads on
  // 2 Dec, median 21 s), loads overlapped, and "Add these cars" waited behind them for minutes. Now 4 books at a time,
  // and a load asked for while one runs waits for it and runs once after.
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const loadOnce = useCallback(async () => {
    try {
      const lists = await Promise.all(model.platformIds.map((id) => listModelFamilies(token, { platformId: id })));
      const fams = lists.flatMap((l) => l.items);
      setRows(fams);
      const ids = fams.flatMap((f) => f.manuals).map((m) => m.id);
      const map: Record<string, ManualDetail> = {};
      let next = 0;
      const worker = async () => {
        while (next < ids.length) {
          const id = ids[next++];
          const d = await getManual(token, id).catch(() => null);
          if (d) map[d.manual.id] = d;
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
      setDetails(map);
      setError("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "This model could not be loaded.");
    } finally {
      setLoaded(true);
    }
  }, [token, model.platformIds]);
  // The rerun uses the latest model's load, never the one the first call captured.
  const latest = useRef(loadOnce);
  latest.current = loadOnce;
  const load = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const run = (async () => {
      do {
        again.current = false;
        await latest.current();
      } while (again.current);
    })();
    running.current = run;
    try {
      await run;
    } finally {
      running.current = null;
    }
  }, [loadOnce]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // While a document is being read, check every 10 seconds.
  const reading = rows.some((f) => f.manuals.some((m) => m.status === "reading"));
  useEffect(() => {
    if (!reading) return;
    const t = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(t);
  }, [reading, load]);

  // The families of a model can also hold other models' cars; pick the section this page was opened for.
  const lib: LibModel | null = useMemo(() => {
    const all = groupLibrary(rows).flatMap((mk) => mk.models);
    return all.find((m) => m.key === model.key) ?? all[0] ?? null;
  }, [rows, model.key]);
  const siblingBody = useMemo(() => {
    const all = groupLibrary(rows).flatMap((mk) => mk.models);
    return all.some((x) => x.key !== model.key && x.make === lib?.make && x.model === lib?.model && x.body != null);
  }, [rows, model.key, lib?.make, lib?.model]);
  return { rows, details, error, loaded, lib, siblingBody, load };
}

/** A book's edition date: the date it prints, else the first build month it covers, else when it was uploaded. */
export function editionKey(m: Pick<ManualSummary, "printed_date" | "year_from" | "month_from" | "uploaded_at" | "created_at">): string {
  if (m.printed_date) return String(m.printed_date).slice(0, 10);
  if (m.year_from) return `${m.year_from}-${String(m.month_from ?? 1).padStart(2, "0")}-01`;
  return String(m.uploaded_at ?? m.created_at ?? "").slice(0, 10);
}

/**
 * The checked books used first (review 4.3/4.4): the NEWEST edition wins among books of the same market, the same
 * kind (owner's manual / maintenance note) and the same engine — the rule the database enforces when a value is
 * approved. Books of another market or engine fill other cars, so each such group has its own "used first"; the
 * older editions are backups (kept as evidence).
 */
export function usedFirstIds(rows: ModelFamilyRow[]): Set<string> {
  const byId = new Map<string, ManualSummary>();
  for (const f of rows) for (const m of f.manuals) if (m.status === "checked") byId.set(m.id, m);
  const groups = new Map<string, ManualSummary[]>();
  for (const m of byId.values()) {
    const engines = Array.isArray(m.engine_codes) ? [...m.engine_codes].map((e) => e.toUpperCase()).sort().join("+") : "?";
    const key = [String(m.market ?? "").toUpperCase(), String(m.doc_type ?? ""), engines].join("|");
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out = new Set<string>();
  for (const list of groups.values()) {
    const newest = [...list].sort((a, b) =>
      editionKey(b).localeCompare(editionKey(a)) || String(b.uploaded_at ?? "").localeCompare(String(a.uploaded_at ?? "")))[0];
    if (newest) out.add(newest.id);
  }
  return out;
}

export function fitsText(doc: LibDoc): string {
  const drives = doc.copies.map((c) => c.version.split(" · ")[0]).filter(Boolean);
  if (drives.length > 1) return `Fits ${drives.slice(0, -1).join(", ")} and ${drives[drives.length - 1]}`;
  return doc.copies[0]?.version ? `Fits ${doc.copies[0].version}` : "";
}

export function pagesText(doc: LibDoc, details: Record<string, ManualDetail>): string {
  const d = details[doc.copies[0].manual.id];
  const list = d?.manual.printed_pages?.length ? pageListText(d.manual.printed_pages) : "";
  const reading = doc.status === "reading" ? "reading " : "";
  return `${doc.pageCount} pages · ${reading}${list ? `pages ${list}` : `${doc.pagesToRead} pages`}`;
}

/** 74-30: the country the books are written for, as one small button that opens a short list (an in-page menu). */
function RegionPicker({ regions, value, onPick }: { regions: Array<{ code: string; n: number; name: string; flag: string }>; value: string | null; onPick: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const now = regions.find((r) => r.code === value) ?? regions[0];
  const flagOf = (r: { flag: string }) => (r.flag ? <span aria-hidden>{r.flag}</span> : <LIcon name="public" className="text-[16px]" />);
  return (
    <div ref={box} className="relative" data-testid="mm-region-tabs">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[#e4e1ee] bg-[#ffffff] px-3 text-[13px] font-semibold text-[#1b1b24] hover:border-[#c4b5fd]"
        onClick={() => setOpen((o) => !o)}
      >
        {flagOf(now)}
        {now.name}
        <span className="text-[12px] font-bold text-[#7a7689]">{now.n}</span>
        <LIcon name="expand_more" className="text-[18px] text-[#7a7689]" />
      </button>
      {open ? (
        <ul role="listbox" className="absolute left-0 z-20 mt-1 min-w-[200px] rounded-2xl border border-[#e4e1ee] bg-[#ffffff] p-1 shadow-[0_16px_32px_-12px_rgba(29,27,58,0.3)]">
          {regions.map((r) => (
            <li key={r.code}>
              <button
                type="button"
                role="option"
                aria-selected={r.code === now.code}
                className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 text-left text-[13px] font-semibold ${r.code === now.code ? "bg-[#f6f2ff] text-[#6d4aff]" : "text-[#1b1b24] hover:bg-[#f6f2ff]"}`}
                onClick={() => {
                  onPick(r.code);
                  setOpen(false);
                }}
              >
                {flagOf(r)}
                <span className="flex-1">{r.name}</span>
                <span className="text-[12px] font-bold text-[#7a7689]">{r.n}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ManualModelPage({ token, model, rules, categories, canEdit, canApprove, refreshKey, onBack, onMaker, onOpenCheck, onOpenDoc, onUpload, onChanged, bookCarsCheck }: Props) {
  const { rows, details, error, loaded, lib, siblingBody, load } = useModelShelf(token, model, refreshKey);
  const [busy, setBusy] = useState(false);
  // Documents (the shelves), Specs, Service schedule: one at a time.
  const [pageTab, setPageTab] = useState<ModelTab>("documents");
  // 74-28: the header's "Check this model's books for cars" button and the check's progress.
  const [carsAsk, setCarsAsk] = useState(false);
  const [carsProgress, setCarsProgress] = useState<string | null>(null);

  const name = lib ? sectionLabel(lib, siblingBody) : model.name || "This vehicle";
  const firstFamily = rows[0]?.platform_id ?? model.platformIds[0];
  const firstUsed = useMemo(() => usedFirstIds(rows), [rows]);
  const [ca] = makerColours(lib?.make ?? "");

  const stop = async (copies: LibCopy[]) => {
    setBusy(true);
    try {
      // One book can show once per family it covers: stop each book once.
      const ids = [...new Set(copies.filter((x) => x.manual.status === "reading").map((x) => x.manual.id))];
      for (const id of ids) await stopManual(token, id);
      toast.success("Stopped. The numbers found so far are kept as drafts.");
      await load();
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not stop reading.");
    } finally {
      setBusy(false);
    }
  };

  const reread = async (targets: Array<{ id: string; pages: number[] }>) => {
    setBusy(true);
    try {
      // One book can show once per family it covers: read each book once.
      const once = [...new Map(targets.map((t) => [t.id, t])).values()];
      for (const t of once) await rereadPages(token, t.id, t.pages);
      const n = targets[0]?.pages.length ?? 0;
      toast.success(`Reading ${n} page${n === 1 ? "" : "s"} again.`);
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not read those pages again.");
    } finally {
      setBusy(false);
    }
  };

  // Only the pages each copy was told to read (DOC-03), not every page in between.
  const allPagesOf = (c: LibCopy) => {
    const listed = details[c.manual.id]?.manual.pages;
    if (listed?.length) return listed;
    const all: number[] = [];
    for (let p = c.manual.page_from; p <= c.manual.page_to; p += 1) all.push(p);
    return all;
  };

  const anyApproved = rules.some((r) => r.status === "active" && r.source_type === "maker_manual" && rows.some((f) => String(r.platform_id ?? "") === f.platform_id));

  const docs = lib?.docs ?? [];
  const periods = lib?.periods ?? [];

  // Region tabs inside Documents: one per market the books are written for, most books first.
  const regionOf = (d: LibDoc) => {
    const code = String(d.market ?? "").toUpperCase();
    return MARKETS.some((x) => x.value === code) ? code : "NONE";
  };
  const regions = useMemo(() => {
    const count = new Map<string, number>();
    for (const d of docs) count.set(regionOf(d), (count.get(regionOf(d)) ?? 0) + 1);
    const order = (c: string) => (c === "NONE" ? 999 : MARKETS.findIndex((x) => x.value === c));
    return [...count.entries()].sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0])).map(([code, n]) => ({ code, n }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs]);
  const [regionPick, setRegionPick] = useState<string | null>(null);
  const region = regions.some((r) => r.code === regionPick) ? regionPick : (regions[0]?.code ?? null);
  const regionDocs = region ? docs.filter((d) => regionOf(d) === region) : docs;
  const regionName = (code: string) => (code === "NONE" ? "Region not set" : marketLabel(code).label);

  const segments = coverageOf(periods, regionDocs);
  const shelves = assignShelves(periods, regionDocs);
  // 74-26: a shelf whose years a book on another shelf covers is covered, not "No document yet".
  const covering = coveringShelves(periods, shelves);
  // 74-27: the status key is a row of tabs; each shows only the documents in that state ("No document yet": only the
  // build years no book covers).
  const [statusPick, setStatusPick] = useState<StatusPick>("all");
  const docState = (d: LibDoc): StatusPick | null =>
    d.status === "checked" ? "checked" : d.status === "waiting_check" ? "waiting" : d.status === "reading" ? "reading" : null;
  const emptyShelves = periods.filter((_, i) => !(shelves.get(i) ?? []).length && !(covering.get(i) ?? []).length).length;
  const statusCounts: Record<StatusPick, number> = {
    all: regionDocs.length,
    checked: regionDocs.filter((d) => docState(d) === "checked").length,
    reading: regionDocs.filter((d) => docState(d) === "reading").length,
    waiting: regionDocs.filter((d) => docState(d) === "waiting").length,
    none: emptyShelves,
  };
  const shownOf = (i: number): LibDoc[] | null => {
    const own = shelves.get(i) ?? [];
    if (statusPick === "all") return !own.length && (covering.get(i) ?? []).length ? null : own;
    if (statusPick === "none") return !own.length && !(covering.get(i) ?? []).length ? [] : null;
    const picked = own.filter((d) => docState(d) === statusPick);
    return picked.length ? picked : null;
  };
  const anyShown = periods.some((_, i) => shownOf(i) !== null);
  const order = periods.map((_, i) => i).reverse();
  const checkedRuns = docs.filter((d) => d.status === "checked" && d.run).map((d) => d.run);

  const cover = (d: LibDoc) => ({
    make: lib?.make ?? "",
    model: [lib?.model, lib?.body].filter(Boolean).join(" "),
    kind: docKindLabel(d.docType),
    year: docYear(d.title, d.run),
  });

  const DocCard = ({ d }: { d: LibDoc }) => {
    const first = d.copies[0];
    const det = details[first.manual.id];
    const failed = (det?.pages ?? []).filter((p) => p.status === "failed");
    const readingCopy = d.copies.find((c) => c.manual.status === "reading");
    const prog = readingCopy ? details[readingCopy.manual.id]?.progress : det?.progress;
    const done = prog?.pages_done ?? 0;
    const totalPages = prog?.pages_total ?? d.pagesToRead;
    const waiting = d.copies.filter((c) => c.manual.status === "waiting_check");
    const isOwners = d.docType === "owners_manual";
    // Only the numbers waiting for a decision; the rules approved before are in use and not "found" again.
    const found = (c: LibCopy) => (details[c.manual.id]?.rows ?? []).filter((r) => r.status !== "active").length;
    // Only the specs waiting for a decision: after "Read again" the ones approved before (still in use) and the
    // ones rejected before stay in the list, and counting them made "37 found" read as "73 found".
    // Step 5c item 1: a draft set aside (an older edition, or the same lamp printed twice) is decided, not waiting.
    const specs = (c: LibCopy) => (details[c.manual.id]?.specs ?? []).filter((s) => s.status !== "active" && s.status !== "rejected" && !isSetAsideValue(s.set_aside_kind)).length;
    const specsSetAside = (c: LibCopy) => (details[c.manual.id]?.specs ?? []).filter((s) => isSetAsideValue(s.set_aside_kind)).length;
    const approvedBefore = (c: LibCopy) => (details[c.manual.id]?.specs ?? []).filter((s) => s.status === "active").length;
    const glow = d.status === "waiting_check" ? "shadow-[0_18px_36px_-12px_rgba(255,176,32,0.45)]" : "";
    return (
      <article className={`${GLASS_SOFT} ${glow} flex flex-col gap-5 p-5 sm:flex-row`} data-testid="mm-manual-card">
        <button type="button" className="self-center sm:self-start" onClick={() => onOpenDoc(d.key)} aria-label={`Open ${d.title}`}>
          <BookCover {...cover(d)} width={120} />
        </button>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            <KindChip docType={d.docType} />
            <CountryChip market={d.market} />
            <StatusChip status={d.status} />
            {d.status === "checked" ? (
              d.copies.some((c) => firstUsed.has(c.manual.id)) ? <Chip tone="violet" icon="check">Used first</Chip> : <Chip tone="slate">Backup</Chip>
            ) : null}
          </div>
          <button type="button" className={`${HEAD} block text-left text-[18px] font-bold hover:text-[#5427e6]`} onClick={() => onOpenDoc(d.key)}>
            {d.title}
          </button>
          <ul className={`space-y-1 text-[13px] ${SOFT}`}>
            {fitsText(d) ? (
              <li className="flex items-center gap-1.5">
                <LIcon name="directions_car" className="text-[16px]" />
                {fitsText(d)}
              </li>
            ) : null}
            <li className="flex items-center gap-1.5">
              <LIcon name="description" className="text-[16px]" />
              {pagesText(d, details)}
            </li>
            <li className="flex items-center gap-1.5">
              <LIcon name="schedule" className="text-[16px]" />
              {d.status === "checked" && d.checkedAt ? `Checked ${dateText(d.checkedAt)}` : d.uploadedAt ? `Uploaded ${dateText(d.uploadedAt)}` : ""}
            </li>
          </ul>

          {d.copies.length > 1 && new Set(d.copies.map((c) => c.manual.status)).size > 1 ? (
            <div className="space-y-1.5 rounded-2xl bg-[#ffffff]/70 p-3" data-testid="mlib-copies">
              {d.copies.map((c) => (
                <div key={c.manual.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold">{c.version}</span>
                  <span className="flex items-center gap-2">
                    <StatusChip status={c.manual.status} />
                    {c.manual.status === "waiting_check" ? (
                      <button type="button" className={`${BTN_GLASS} min-h-[36px] px-3 py-1 text-[12px]`} onClick={() => onOpenCheck(c.manual.id)}>
                        Check
                      </button>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {d.status === "reading" && readingCopy && retryLines(details[readingCopy.manual.id]?.pages ?? []).length ? (
            <p className="flex items-start gap-2 rounded-2xl bg-[#fff3d6] px-3 py-2 text-[13px] font-medium text-[#b45309]" data-testid="mlib-retrying">
              <LIcon name="replay" className="text-[16px]" />
              {retryLines(details[readingCopy.manual.id]?.pages ?? [])[0]}
            </p>
          ) : null}
          {d.status === "reading" ? (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[13px] font-semibold">
                <span className="text-[#1d4ed8]">Reading</span>
                <span className={SOFT}>
                  {done} of {totalPages} pages done
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#dbeafe]">
                <div
                  className="relative h-full rounded-full bg-gradient-to-r from-[#3b82f6] to-[#6366f1] transition-all"
                  style={{ width: `${totalPages ? Math.max(4, (done / totalPages) * 100) : 4}%` }}
                >
                  <div className="absolute inset-0 animate-pulse bg-[#ffffff]/40" />
                </div>
              </div>
            </div>
          ) : null}

          {d.status !== "reading" && failed.length ? (
            <div className="rounded-2xl bg-[#fff3d6] p-3 text-[13px] text-[#b45309]" data-testid="mm-failed-pages">
              <p className="flex items-center gap-1.5 font-bold">
                <LIcon name="warning" className="text-[16px]" fill />
                {failed.length === 1
                  ? `Page ${failed[0].printed_page ?? failed[0].pdf_page} could not be read`
                  : `Pages ${failed.map((p) => p.printed_page ?? p.pdf_page).join(" and ")} could not be read`}
              </p>
              <ul className="mt-1 space-y-0.5">
                {failed.map((p) => (
                  <li key={p.pdf_page}>
                    Page {p.printed_page ?? p.pdf_page}: {p.error ?? "Roam found nothing it could read."}
                  </li>
                ))}
              </ul>
              {det?.progress.pages_done ? (
                <p className="mt-1 text-[#047857]">
                  The other {det.progress.pages_done} page{det.progress.pages_done === 1 ? "" : "s"} read fine.
                </p>
              ) : null}
            </div>
          ) : null}

          {d.docType === "navigation" ? (
            <p className="rounded-2xl bg-[#f1f5f9] p-3 text-[13px] font-medium text-[#475569]">
              <LIcon name="explore" className="mr-1 align-middle text-[16px]" />
              A navigation manual: it holds no maintenance values, so there is nothing to check and no car uses it.
            </p>
          ) : d.status === "waiting_check" && waiting[0] ? (
            <p className="rounded-2xl bg-[#fff3d6] p-3 text-[13px] font-medium text-[#b45309]">
              <LIcon name="emoji_objects" className="mr-1 align-middle text-[16px]" fill />
              {isOwners
                ? specs(waiting[0]) || found(waiting[0])
                  ? `${specs(waiting[0])} spec${specs(waiting[0]) === 1 ? "" : "s"} to check${found(waiting[0]) ? ` and ${found(waiting[0])} interval${found(waiting[0]) === 1 ? "" : "s"}` : ""}. Check them against the pages, then approve.${
                      approvedBefore(waiting[0]) ? ` The ${approvedBefore(waiting[0])} you approved before stay in use until you approve the new ones.` : ""
                    }`
                  : `Nothing is waiting for you.${specsSetAside(waiting[0]) ? ` ${specsSetAside(waiting[0])} value${specsSetAside(waiting[0]) === 1 ? "" : "s"} are set aside: an older edition of the same market prints the figure, or the same lamp is printed twice. They stay in the book as evidence.` : ""}`
                : `${found(waiting[0])} number${found(waiting[0]) === 1 ? "" : "s"} found. Check them against the pages, then approve.`}
            </p>
          ) : null}

          {d.status === "rejected" || d.status === "stopped" ? (
            <p className={`text-[13px] ${SOFT}`}>
              {d.status === "rejected"
                ? `Rejected: ${String(det?.manual.reject_reason ?? "")}`
                : `Stopped${det?.manual.stop_reason ? `: ${String(det.manual.stop_reason)}` : "."}`}
              {found(first) ? ` ${found(first)} number${found(first) === 1 ? "" : "s"} kept as drafts.` : ""}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2 pt-1">
            {d.status === "waiting_check" && waiting[0] && d.docType !== "navigation" ? (
              <button type="button" className={BTN_MAIN} onClick={() => onOpenCheck(waiting[0].manual.id)}>
                {isOwners
                  ? specs(waiting[0]) || found(waiting[0])
                    ? "Check specs"
                    : "See what was set aside"
                  : failed.length ? `Check the ${found(waiting[0])} numbers found` : "Check numbers"}
                <LIcon name="arrow_forward" className="text-[18px]" />
              </button>
            ) : null}
            {d.status === "checked" ? (
              <button type="button" className={BTN_GLASS} onClick={() => onOpenCheck((d.copies.find((c) => c.manual.status === "checked") ?? first).manual.id)}>
                <LIcon name="visibility" className="text-[18px]" />
                {isOwners ? "See the specs" : "See the numbers"}
              </button>
            ) : null}
            {d.status === "stopped" && found(first) ? (
              <button type="button" className={BTN_GLASS} onClick={() => onOpenCheck(first.manual.id)}>
                Check the {found(first)} numbers found
              </button>
            ) : null}
            {d.status === "reading" ? (
              <button type="button" className={BTN_GLASS} onClick={() => onOpenDoc(d.key)}>
                <LIcon name="visibility" className="text-[18px]" />
                See progress
              </button>
            ) : null}
            {d.status !== "reading" && failed.length && canEdit ? (
              <>
                <button
                  type="button"
                  className={BTN_GLASS}
                  disabled={busy}
                  onClick={() =>
                    void reread(
                      d.copies.map((c) => ({
                        id: c.manual.id,
                        pages: (details[c.manual.id]?.pages ?? []).filter((p) => p.status === "failed").map((p) => p.pdf_page),
                      })).filter((t) => t.pages.length),
                    )
                  }
                >
                  <LIcon name="sync" className="text-[18px]" />
                  Read {failed.length === 1 ? "that page" : `those ${failed.length} pages`} again
                </button>
                <button type="button" className={BTN_GLASS} onClick={() => onUpload(first.family.platform_id, name)}>
                  <LIcon name="edit_document" className="text-[18px]" />
                  Choose different pages
                </button>
              </>
            ) : null}
            {(d.status === "checked" || d.status === "waiting_check") && canEdit ? (
              <button type="button" className={BTN_GLASS} disabled={busy} onClick={() => void reread(d.copies.map((c) => ({ id: c.manual.id, pages: allPagesOf(c) })))}>
                <LIcon name="cached" className="text-[18px]" />
                Read again
              </button>
            ) : null}
            {d.status === "reading" && canApprove ? (
              <button type="button" className={BTN_STOP} disabled={busy} onClick={() => void stop(d.copies)}>
                <LIcon name="cancel" className="text-[18px]" />
                Stop reading
              </button>
            ) : null}
          </div>
        </div>
      </article>
    );
  };

  return (
    <LibraryCanvas testId="mm-manual-model">
      <Breadcrumb
        parts={[
          { label: "Library", onClick: onBack },
          ...(lib ? [{ label: lib.make, onClick: onMaker ? () => onMaker(lib.make) : undefined }] : []),
          { label: lib?.model ? sectionLabel(lib, siblingBody) : name },
        ]}
      />
      {/* Hero in the maker's colour world */}
      <section
        className="relative overflow-hidden rounded-[24px] px-6 py-4 text-[#ffffff] shadow-[0_16px_32px_-16px_rgba(29,27,58,0.35)]"
        style={{ backgroundImage: `linear-gradient(120deg, ${makerColours(lib?.make ?? "")[0]}, ${makerColours(lib?.make ?? "")[1]})` }}
      >
        {/* 74-29: a slim banner — name on the left, the two actions on the right (owner: "way thinner"). */}
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className={`${HEAD} text-[26px] font-extrabold leading-tight tracking-tight`}>{name}</h2>
            {lib?.alsoSoldAs.length ? <p className="text-[13px] opacity-90">Also sold as {lib.alsoSoldAs.join(", ")}</p> : null}
          </div>
          <div>
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#ffffff] px-4 text-[14px] font-bold shadow-[0_12px_24px_-8px_rgba(29,27,58,0.35)] hover:bg-[#ffffff]/90"
                  style={{ color: ca }}
                  onClick={() => onUpload(firstFamily, name)}
                >
                  <LIcon name="add" className="text-[20px]" />
                  Add a document
                </button>
                {/* 74-28: the books-for-cars check starts here; its list still shows under the tabs. */}
                <button
                  type="button"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#ffffff]/25 px-4 text-[14px] font-bold text-[#ffffff] ring-1 ring-[#ffffff]/60 backdrop-blur hover:bg-[#ffffff]/35 disabled:opacity-60"
                  disabled={Boolean(carsProgress) || !docs.length}
                  aria-busy={Boolean(carsProgress)}
                  data-testid="mm-model-book-cars-check"
                  onClick={() => {
                    setPageTab("documents");
                    setCarsAsk(true);
                  }}
                >
                  <LIcon name={carsProgress ? "progress_activity" : "directions_car"} className={`text-[20px] ${carsProgress ? "animate-spin" : ""}`} />
                  {carsProgress ?? "Check this model's books for cars"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {error ? <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#e11d48]">{error}</p> : null}

      {anyApproved && checkedRuns.length ? (
        <p className="flex items-center gap-3 rounded-3xl bg-[#dcfce7]/90 px-5 py-4 text-[15px] font-medium text-[#047857] shadow-sm">
          <LIcon name="check_circle" className="text-[22px]" fill />
          Every {name} built {periodLabel(checkedRuns[0]) || "for these years"} uses its checked documents.
        </p>
      ) : null}

      {loaded && !docs.length ? (
        <p className="flex items-center gap-3 rounded-3xl bg-[#f3e8ff]/90 px-5 py-4 text-[15px] font-medium text-[#7e22ce] shadow-sm">
          <LIcon name="shield" className="text-[22px]" fill />
          Every {name} uses Roam policy until you add its owner&apos;s manual or maintenance note.
        </p>
      ) : null}

      <ModelTabBar tab={pageTab} onTab={setPageTab} documents={docs.length} />

      {pageTab === "documents" ? (
      <>
      {/* BU-ENG-74: the cars this model's books print — added above the shelves; the shelves are unchanged. */}
      {canEdit ? (
        <ModelBookCars
          key={model.key}
          token={token}
          make={lib?.make ?? null}
          books={storedBooksOf(docs.flatMap((d) => d.copies.map((c) => c.manual)), details)}
          initial={bookCarsCheck ?? null}
          showButton={false}
          runAsk={carsAsk}
          onRunTaken={() => setCarsAsk(false)}
          onProgress={setCarsProgress}
          onAdded={() => markModelAdded(model.key)}
          onChanged={() => {
            void load();
            onChanged();
          }}
        />
      ) : null}
      {/* 74-30: one thin filter row — the country picker on the left, the status chips on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {regions.length ? (
          <RegionPicker
            regions={regions.map((r) => ({ code: r.code, n: r.n, name: regionName(r.code), flag: r.code === "NONE" ? "" : marketLabel(r.code).flag }))}
            value={region}
            onPick={setRegionPick}
          />
        ) : (
          <span />
        )}
        <CoverageLegend pick={statusPick} counts={statusCounts} onPick={setStatusPick} />
      </div>

      {!loaded ? (
        <p className={`text-[14px] ${SOFT}`}>Loading this model…</p>
      ) : periods.length && !anyShown ? (
        <section className={`${GLASS} p-6 text-[15px] ${SOFT}`} data-testid="mlib-status-empty">
          {statusPick === "none"
            ? `Every build year of the ${name} has a document in this region.`
            : `Nothing here: no ${name} document is ${statusPick === "checked" ? "checked" : statusPick === "reading" ? "being read" : "waiting for you"} in this region.`}
        </section>
      ) : periods.length ? (
        order.map((i) => {
          const p = periods[i];
          // 74-26: a section with no book of its own whose years a book on another section covers is not shown.
          // 74-27: and only the documents in the picked status.
          const list = shownOf(i);
          if (list === null) return null;
          const seg = segments.filter((s) => s.period.from_year != null && list.some((d) => s.docs.includes(d)));
          const dot = list.length ? STATE_COLOUR[seg[0]?.state ?? "none"] : STATE_COLOUR.none;
          return (
            <section key={i} className="space-y-4" data-testid="mlib-period-shelf">
              <div className="flex flex-wrap items-center gap-3">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: dot }} />
                <h3 className={`${HEAD} text-[24px] font-bold`}>Built {periodLabel(p)}</h3>
                <Chip tone={list.length ? "mint" : "lilac"}>{list.length ? `${list.length} document${list.length === 1 ? "" : "s"}` : "No document yet"}</Chip>
              </div>
              <div className="h-1 rounded-full" style={{ backgroundImage: `linear-gradient(90deg, ${dot}, ${dot}33)` }} />
              {list.length ? (
                <div className="grid gap-5 xl:grid-cols-2">
                  {list.map((d) => (
                    <DocCard key={d.key} d={d} />
                  ))}
                </div>
              ) : (
                <div className={`${GLASS_SOFT} flex flex-col items-center gap-5 p-6 sm:flex-row`}>
                  <EmptyCover label={periodLabel(p, true)} width={110} />
                  <div className="space-y-3">
                    <h4 className={`${HEAD} text-[18px] font-bold`}>No document for these build years yet</h4>
                    <p className={`text-[14px] ${SOFT}`}>No owner&apos;s manual or maintenance note for cars built {periodLabel(p)}. Roam&apos;s own rule is used.</p>
                    {canEdit ? (
                      <button type="button" className={BTN_MAIN} onClick={() => onUpload(firstFamily, name)}>
                        <LIcon name="add" className="text-[18px]" />
                        Add a document
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </section>
          );
        })
      ) : regionDocs.length ? (
        <section className="grid gap-5 xl:grid-cols-2">
          {regionDocs.map((d) => (
            <DocCard key={d.key} d={d} />
          ))}
        </section>
      ) : (
        <section className={`${GLASS} p-6 text-[15px] ${SOFT}`}>No document for this model yet. Every {name} uses Roam policy until you add one.</section>
      )}
      </>
      ) : (
        /* Specs and service schedule: one car version at a time, a glass overlay per group. */
        <ModelSpecsPanel token={token} model={lib?.model ?? name} details={details} tab={pageTab} />
      )}
    </LibraryCanvas>
  );
}

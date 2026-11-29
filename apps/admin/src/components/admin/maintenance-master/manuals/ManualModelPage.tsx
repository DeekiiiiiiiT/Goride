/**
 * One model's shelf (docs/stitch/manuals-library-dominion, screen 2): the model's families joined (Roomy 2WD M900 +
 * 4WD M910), its coverage ribbon, then one shelf per catalogue build period with the documents standing on it.
 * Every action of the old model page is kept: check, see the numbers, read again, stop reading, read failed pages
 * again, choose different pages, the model's specs and what every car of the model uses now.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { MaintenanceServiceCategory } from "../../../../types/maintenance";
import type { MaintenanceRule } from "../maintenanceMasterApi";
import type { ModelRef } from "./ManualsTab";
import { getManual, listModelFamilies, rereadPages, stopManual, type ManualDetail, type ManualSummary, type ModelFamilyRow } from "./manualsApi";
import { dateText } from "./manualsUi";
import { pageListText } from "./specsFormat";
import { CoveragePanel } from "./library/Coverage";
import { ModelSpecsPanel, ModelTabBar, type ModelTab } from "./library/ModelSpecsPanel";
import {
  assignShelves,
  coverageOf,
  docYear,
  groupLibrary,
  retryLines,
  periodLabel,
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
  FannedStack,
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
  onChanged: () => void;
};

/** Load every family of a model and every manual's detail. Shared with the document page. */
export function useModelShelf(token: string, model: ModelRef, refreshKey: number) {
  const [rows, setRows] = useState<ModelFamilyRow[]>([]);
  const [details, setDetails] = useState<Record<string, ManualDetail>>({});
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const lists = await Promise.all(model.platformIds.map((id) => listModelFamilies(token, { platformId: id })));
      const fams = lists.flatMap((l) => l.items);
      setRows(fams);
      const ds = await Promise.all(fams.flatMap((f) => f.manuals).map((m) => getManual(token, m.id).catch(() => null)));
      const map: Record<string, ManualDetail> = {};
      for (const d of ds) if (d) map[d.manual.id] = d;
      setDetails(map);
      setError("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "This model could not be loaded.");
    } finally {
      setLoaded(true);
    }
  }, [token, model.platformIds]);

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

  // The families of a model can also hold other models' cars; pick the model this page was opened for.
  const lib: LibModel | null = useMemo(() => {
    const all = groupLibrary(rows).flatMap((mk) => mk.models);
    return all.find((m) => m.key === model.key) ?? all[0] ?? null;
  }, [rows, model.key]);
  return { rows, details, error, loaded, lib, load };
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

export function ManualModelPage({ token, model, rules, categories, canEdit, canApprove, refreshKey, onBack, onMaker, onOpenCheck, onOpenDoc, onUpload, onChanged }: Props) {
  const { rows, details, error, loaded, lib, load } = useModelShelf(token, model, refreshKey);
  const [busy, setBusy] = useState(false);
  // Documents (the shelves), Specs, Service schedule: one at a time.
  const [pageTab, setPageTab] = useState<ModelTab>("documents");

  const name = lib ? `${lib.make} ${lib.model}` : model.name || "This model";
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
  const segments = coverageOf(periods, docs);
  const shelves = assignShelves(periods, docs);
  const order = periods.map((_, i) => i).reverse();
  const checkedRuns = docs.filter((d) => d.status === "checked" && d.run).map((d) => d.run);

  const cover = (d: LibDoc) => ({
    make: lib?.make ?? "",
    model: lib?.model ?? "",
    kind: d.docType === "owners_manual" ? "Owner's manual" : "Maintenance note",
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
    const specs = (c: LibCopy) => (details[c.manual.id]?.specs ?? []).filter((s) => s.status !== "active" && s.status !== "rejected").length;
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

          {d.status === "waiting_check" && waiting[0] ? (
            <p className="rounded-2xl bg-[#fff3d6] p-3 text-[13px] font-medium text-[#b45309]">
              <LIcon name="emoji_objects" className="mr-1 align-middle text-[16px]" fill />
              {isOwners
                ? `${specs(waiting[0])} spec${specs(waiting[0]) === 1 ? "" : "s"} to check${found(waiting[0]) ? ` and ${found(waiting[0])} interval${found(waiting[0]) === 1 ? "" : "s"}` : ""}. Check them against the pages, then approve.${
                    approvedBefore(waiting[0]) ? ` The ${approvedBefore(waiting[0])} you approved before stay in use until you approve the new ones.` : ""
                  }`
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
            {d.status === "waiting_check" && waiting[0] ? (
              <button type="button" className={BTN_MAIN} onClick={() => onOpenCheck(waiting[0].manual.id)}>
                {isOwners ? "Check specs" : failed.length ? `Check the ${found(waiting[0])} numbers found` : "Check numbers"}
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
          { label: lib?.model ?? name },
        ]}
      />
      {/* Hero in the maker's colour world */}
      <section
        className="relative overflow-hidden rounded-[32px] p-8 text-[#ffffff] shadow-[0_24px_48px_-16px_rgba(29,27,58,0.35)] lg:p-10"
        style={{ backgroundImage: `linear-gradient(120deg, ${makerColours(lib?.make ?? "")[0]}, ${makerColours(lib?.make ?? "")[1]})` }}
      >
        <div className="pointer-events-none absolute -right-16 -top-16 h-72 w-72 rounded-full bg-[#ffffff]/20 blur-3xl" />
        <div className="relative flex flex-col items-center gap-10 md:flex-row md:items-center">
          {docs.length ? <FannedStack covers={docs.map(cover)} width={170} /> : <EmptyCover label={lib?.model ?? "No document"} width={170} />}
          <div className="space-y-3">
            <h2 className={`${HEAD} text-[40px] font-extrabold leading-tight tracking-tight`}>{name}</h2>
            {lib?.alsoSoldAs.length ? <p className="text-[15px] opacity-90">Also sold as {lib.alsoSoldAs.join(", ")}</p> : null}
            <div className="flex flex-wrap gap-2">
              {lib?.versions.map((v) => (
                <span key={v} className="inline-flex h-8 items-center rounded-full bg-[#ffffff]/25 px-3 text-[13px] font-semibold backdrop-blur">
                  {v}
                </span>
              ))}
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#ffffff]/25 px-3 text-[13px] font-semibold backdrop-blur">
                <LIcon name="library_books" className="text-[16px]" />
                {docs.length} document{docs.length === 1 ? "" : "s"}
              </span>
            </div>
            {canEdit ? (
              <button
                type="button"
                className="mt-2 inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-[#ffffff] px-5 text-[14px] font-bold shadow-[0_12px_24px_-8px_rgba(29,27,58,0.35)] hover:bg-[#ffffff]/90"
                style={{ color: ca }}
                onClick={() => onUpload(firstFamily, name)}
              >
                <LIcon name="add" className="text-[20px]" />
                Add a document
              </button>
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
      <CoveragePanel segments={segments} canEdit={canEdit} onAdd={() => onUpload(firstFamily, name)} />

      {!loaded ? (
        <p className={`text-[14px] ${SOFT}`}>Loading this model…</p>
      ) : periods.length ? (
        order.map((i) => {
          const p = periods[i];
          const list = shelves.get(i) ?? [];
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
      ) : docs.length ? (
        <section className="grid gap-5 xl:grid-cols-2">
          {docs.map((d) => (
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

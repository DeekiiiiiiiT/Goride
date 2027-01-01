/**
 * One document (docs/stitch/manuals-library-dominion, screen 3): its cover and facts, reading progress page by page,
 * the pages Roam reads, and what Roam takes from it. A document saved to several families (2WD + 4WD) shows each
 * copy's progress with a switch.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useModelShelf } from "./ManualModelPage";
import type { ModelRef } from "./ManualsTab";
import { docKindLabel, getBookTables, getManualHealth, marketLabel, rereadPages, stopManual, type BookHealthAnswer, type BookTablesAnswer, type ManualPage } from "./manualsApi";
import { dateText } from "./manualsUi";
import { ManualProblemsCard } from "./ManualProblems";
import { ManualTablesToDecideCard } from "./ManualTablesToDecideCard";
import { SPEC_GROUPS, pageListText, pageReadLine } from "./specsFormat";
import { setAsideCounts } from "./setAsideText";
import { dayText, docYear, periodLabel, retryLines, sectionLabel } from "./library/libraryModel";
import {
  BTN_GLASS,
  BTN_MAIN,
  BTN_STOP,
  BookCover,
  Chip,
  CountryChip,
  GLASS,
  HEAD,
  IconBlob,
  KindChip,
  LIcon,
  LibraryCanvas,
  SOFT,
  StatusChip,
} from "./library/libraryUi";

type Props = {
  token: string;
  model: ModelRef;
  docKey: string;
  canEdit: boolean;
  canApprove: boolean;
  refreshKey: number;
  onBack: () => void;
  onOpenCheck: (manualId: string) => void;
  onUpload: (platformId: string, modelName: string) => void;
  onChanged: () => void;
  /** B4: "Decide →" on one of the book's unclear tables opens "Choose the right figure". */
  onOpenTable?: (manualId: string, tableId: string, bookTitle: string) => void;
};

const TILE: Record<string, { box: string; icon: string; cls: string; word: string }> = {
  done: { box: "bg-[#ffffff]", icon: "check_circle", cls: "text-[#10b981]", word: "Read" },
  reading: { box: "bg-[#eff6ff] ring-2 ring-[#3b82f6]", icon: "sync", cls: "animate-spin text-[#3b82f6]", word: "Reading" },
  queued: { box: "bg-[#ffffff]/70", icon: "hourglass_empty", cls: "text-[#f59e0b]", word: "Waiting" },
  failed: { box: "bg-[#fff3d6] ring-1 ring-[#ffb020]", icon: "priority_high", cls: "text-[#b45309]", word: "Not read" },
  skipped: { box: "bg-[#ffffff]/50 opacity-60", icon: "block", cls: "text-[#94a3b8]", word: "Skipped" },
  retrying: { box: "bg-[#fff3d6] ring-1 ring-[#ffb020]", icon: "replay", cls: "text-[#b45309]", word: "Trying again" },
};

function PageTile({ p }: { p: ManualPage }) {
  // A page waiting after a failed try shows it, instead of looking like a page that was never tried.
  const t = p.status === "queued" && p.error ? TILE.retrying : (TILE[p.status] ?? TILE.queued);
  const label = p.printed_page != null && p.printed_page >= 1 ? `Page ${p.printed_page}` : `Front page ${p.pdf_page}`;
  // L1 (CR-03): a page that read fine but threw values away says how many. An old page (null) is "not counted" and
  // keeps the plain word: zero is never assumed.
  const dropped = p.status === "done" && p.rows_dropped != null && p.rows_dropped > 0 ? p.rows_dropped : 0;
  return (
    <div
      className={`flex min-h-[132px] flex-col justify-between rounded-2xl p-3 shadow-[0_8px_20px_-10px_rgba(109,74,255,0.25)] ${t.box}`}
      title={dropped ? pageReadLine(p) : t.word}
    >
      <div className="space-y-1.5 rounded-xl bg-[#f6f2ff] p-2.5">
        <div className="h-1.5 w-3/4 rounded bg-[#c9bfff]" />
        <div className="h-1 w-full rounded bg-[#e3dfff]" />
        <div className="h-1 w-2/3 rounded bg-[#e3dfff]" />
        <div className="h-1 w-5/6 rounded bg-[#e3dfff]" />
      </div>
      <div className="flex items-center justify-between text-[12px] font-semibold">
        <span>{label}</span>
        <LIcon name={t.icon} className={`text-[18px] ${t.cls}`} fill={p.status === "done"} />
      </div>
      {dropped ? (
        <p className="mt-1 text-[10px] font-semibold leading-tight text-[#b45309]" data-testid="mmp-page-dropped">
          {dropped} value{dropped === 1 ? "" : "s"} had no home in Roam
        </p>
      ) : null}
    </div>
  );
}

function Ring({ done, total }: { done: number; total: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const part = total ? done / total : 0;
  return (
    <div className="relative h-[84px] w-[84px] shrink-0">
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90">
        <circle cx="42" cy="42" r={r} fill="none" stroke="#e9e5ff" strokeWidth="8" />
        <circle cx="42" cy="42" r={r} fill="none" stroke="url(#mlibRing)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${Math.max(0.02, part) * c} ${c}`} />
        <defs>
          <linearGradient id="mlibRing" x1="0" x2="1">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#6d4aff" />
          </linearGradient>
        </defs>
      </svg>
      <span className={`${HEAD} absolute inset-0 flex flex-col items-center justify-center text-[18px] font-extrabold leading-none`}>
        {done}/{total}
        <span className={`mt-1 text-[10px] font-bold uppercase tracking-wider ${SOFT}`}>read</span>
      </span>
    </div>
  );
}

/**
 * Step 6 item 4: the pages this book "maybe missed" — read fine with 0 values, their own text prints a figure, and the
 * other reader read the page once more and still found nothing. Kept as a list, never dropped: the owner can ask for
 * one page again.
 */
export function maybeMissedPages(pages: ManualPage[]): ManualPage[] {
  return pages.filter(
    (p) => p.status === "done" && (p.rows_found ?? 0) === 0 && p.figure_words === true && p.empty_reread_at != null,
  );
}

export function ManualDocumentPage({ token, model, docKey, canEdit, canApprove, refreshKey, onBack, onOpenCheck, onUpload, onChanged, onOpenTable }: Props) {
  const { details, error, loaded, lib, load } = useModelShelf(token, model, refreshKey);
  const [copyIx, setCopyIx] = useState(0);
  const [busy, setBusy] = useState(false);

  const doc = lib?.docs.find((d) => d.key === docKey) ?? null;
  const name = lib ? sectionLabel(lib, false) : model.name;

  // R9-4: what the catalogue says is wrong with this book, read once when the page (or the shown copy) opens. It never
  // blocks the page: the answer is independent of every other read here, and a failure only hides the card's list.
  const copyId = doc ? doc.copies[Math.min(copyIx, doc.copies.length - 1)].manual.id : "";
  const [problems, setProblems] = useState<BookHealthAnswer | null>(null);
  const [problemsError, setProblemsError] = useState("");
  const [problemsLoading, setProblemsLoading] = useState(false);
  const [problemsAsked, setProblemsAsked] = useState(0);
  useEffect(() => {
    if (!copyId) return;
    let live = true;
    setProblemsLoading(true);
    setProblemsError("");
    getManualHealth(token, copyId)
      .then((answer) => {
        if (live) setProblems(answer);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setProblems(null);
        setProblemsError(e instanceof Error ? e.message : "the check could not be read");
      })
      .finally(() => {
        if (live) setProblemsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, copyId, problemsAsked]);

  // B4: the book's unclear tables (one decision each). Read with the problems; a failure is one quiet line.
  const [tables, setTables] = useState<BookTablesAnswer | null>(null);
  const [tablesError, setTablesError] = useState("");
  const ownersBook = doc?.docType === "owners_manual";
  const tablesWanted = Boolean(onOpenTable);
  useEffect(() => {
    setTables(null);
    if (!copyId || !ownersBook || !tablesWanted) return;
    let live = true;
    setTablesError("");
    getBookTables(token, copyId)
      .then((answer) => {
        if (live) setTables(answer);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setTables(null);
        setTablesError(e instanceof Error ? e.message : "not read");
      });
    return () => {
      live = false;
    };
  }, [token, copyId, ownersBook, tablesWanted, refreshKey]);

  if (!doc) {
    return (
      <LibraryCanvas testId="mlib-document">
        <button type="button" className={BTN_GLASS} onClick={onBack}>
          <LIcon name="arrow_back" className="text-[18px]" />
          {name || "Back"}
        </button>
        <p className={`text-[15px] ${SOFT}`}>{error || (loaded ? "This document is no longer in the library." : "Loading the document…")}</p>
      </LibraryCanvas>
    );
  }

  const copy = doc.copies[Math.min(copyIx, doc.copies.length - 1)];
  const det = details[copy.manual.id];
  const pages = det?.pages ?? [];
  const done = det?.progress.pages_done ?? pages.filter((p) => p.status === "done").length;
  const total = det?.progress.pages_total ?? (pages.length || doc.pagesToRead);
  const readingNow = pages.find((p) => p.status === "reading");
  const isOwners = doc.docType === "owners_manual";
  const isNavigation = doc.docType === "navigation";
  const specs = Object.values(details)
    .filter((d) => doc.copies.some((c) => c.manual.id === d.manual.id))
    .flatMap((d) => d.specs ?? [])
    .filter((s) => s.status !== "rejected");
  // Step 5c item 1: a value set aside (an older edition, or the same lamp printed twice) is decided, not waiting.
  const specCounts = setAsideCounts(specs);
  const specsSetAside = specCounts.setAside;
  const specsWaiting = specCounts.waiting;
  const printed = det?.manual.printed_pages?.length ? pageListText(det.manual.printed_pages) : "";
  const run = doc.run;
  const monthsKnown = run?.from_month != null;
  const country = marketLabel(doc.market);

  const stop = async () => {
    setBusy(true);
    try {
      for (const id of [...new Set(doc.copies.filter((x) => x.manual.status === "reading").map((x) => x.manual.id))]) await stopManual(token, id);
      toast.success("Stopped. The numbers found so far are kept as drafts.");
      await load();
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not stop reading.");
    } finally {
      setBusy(false);
    }
  };

  // Step 6 item 4: an empty page that prints figures, read once more by the other reader and still empty, is listed
  // here as "maybe missed" — never silently gone. Its button asks Roam to read that one page again.
  const maybeMissed = maybeMissedPages(pages);
  const readThatPage = async (pageNo: number) => {
    setBusy(true);
    try {
      await rereadPages(token, copy.manual.id, [pageNo]);
      toast.success("Roam will read that page again in the background.");
      await load();
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That page could not be asked for again.");
    } finally {
      setBusy(false);
    }
  };

  const headline =
    copy.manual.status === "reading"
      ? readingNow
        ? `Reading page ${readingNow.printed_page ?? readingNow.pdf_page}`
        : done
          ? "Reading"
          : "Waiting to start reading"
      : copy.manual.status === "waiting_check"
        ? "Read. Ready for you to check"
        : copy.manual.status === "checked"
          ? "Read and checked"
          : copy.manual.status === "rejected"
            ? "Rejected"
            : "Stopped";

  const facts: Array<{ icon: string; from: string; to: string; value: string; line: string }> = [
    { icon: "directions_car", from: "#ff5f6d", to: "#ffc371", value: `${name}${doc.copies.length > 1 ? " · " + doc.copies.map((c) => c.version.split(" · ")[0]).join(" and ") : ""}`, line: doc.copies.map((c) => c.version.split(" · ")[1] ?? c.version).filter(Boolean).join(" · ") },
    ...(run
      ? [
          {
            icon: "calendar_month",
            from: "#6d4aff",
            to: "#a855f7",
            value: periodLabel(run),
            line: det?.manual.car_scope?.note ? det.manual.car_scope.note : monthsKnown ? "From the first edition to the end of this version in your catalogue" : "Years from the document",
          },
        ]
      : det?.manual.car_scope?.note
        ? [{ icon: "checklist", from: "#6d4aff", to: "#a855f7", value: `${det.manual.car_scope.confirmed?.length ?? 0} car version${det.manual.car_scope.confirmed?.length === 1 ? "" : "s"}`, line: det.manual.car_scope.note }]
        : []),
    { icon: "public", from: "#8b5cf6", to: "#c084fc", value: `${country.flag} ${country.label}`, line: "Who the book was written for" },
    ...(det?.manual.printed_date ? [{ icon: "bookmark", from: "#ffb020", to: "#f59e0b", value: `Printed ${dayText(String(det.manual.printed_date))}`, line: "The date printed on the document" }] : []),
    ...(det?.manual.oil_monitor === "every_car" || det?.manual.oil_monitor === "some_cars"
      ? [{
          icon: "oil_barrel",
          from: "#0ea5e9",
          to: "#22d3ee",
          value: det.manual.oil_monitor === "every_car" ? "Has an oil monitor" : "Oil monitor on some versions only",
          line: det.manual.oil_monitor_printed_page ? `Page ${det.manual.oil_monitor_printed_page}` : "",
        }]
      : []),
    { icon: "description", from: "#6366f1", to: "#3b82f6", value: `${doc.pageCount} pages`, line: `Roam reads ${doc.pagesToRead} of them` },
    ...(doc.uploadedAt ? [{ icon: "schedule", from: "#10b981", to: "#34d399", value: dateText(doc.uploadedAt), line: "Added to the library" }] : []),
  ];

  return (
    <LibraryCanvas testId="mlib-document">
      <div className="space-y-4">
        <button type="button" className={BTN_GLASS} onClick={onBack}>
          <LIcon name="arrow_back" className="text-[18px]" />
          {name}
        </button>
        <h2 className={`${HEAD} text-[40px] font-extrabold leading-tight tracking-tight`}>{doc.title}</h2>
        <div className="flex flex-wrap gap-2">
          <KindChip docType={doc.docType} />
          <CountryChip market={doc.market} />
          <StatusChip status={doc.status} />
        </div>
      </div>
      {error ? <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#e11d48]">{error}</p> : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <div className="flex justify-center">
            <BookCover make={lib?.make ?? ""} model={[lib?.model, lib?.body].filter(Boolean).join(" ")} kind={docKindLabel(doc.docType)} year={docYear(doc.title, run)} width={300} />
          </div>
          <section className={`${GLASS} p-6`}>
            <h3 className={`${HEAD} text-[18px] font-bold`}>About this book</h3>
            <ul className="mt-4 space-y-4">
              {facts.map((f) => (
                <li key={f.icon + f.value} className="flex items-start gap-3">
                  <IconBlob icon={f.icon} from={f.from} to={f.to} />
                  <span>
                    <span className="block text-[15px] font-bold">{f.value}</span>
                    {f.line ? <span className={`block text-[13px] ${SOFT}`}>{f.line}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="space-y-6">
          <section className={`${GLASS} p-6 lg:p-8`} data-testid="mlib-reading">
            <div className="flex flex-wrap items-center gap-5">
              <Ring done={done} total={total} />
              <div className="min-w-0 flex-1">
                <h3 className={`${HEAD} text-[24px] font-bold`}>{headline}</h3>
                <p className={`text-[14px] ${SOFT}`}>
                  Roam reads {total} of {doc.pageCount} pages
                </p>
              </div>
              {isNavigation ? (
                <p className="max-w-[360px] rounded-2xl bg-[#f1f5f9] px-4 py-3 text-[13px] font-medium text-[#475569]">
                  <LIcon name="explore" className="mr-1 align-middle text-[16px]" />
                  A navigation manual: it holds no maintenance values. Roam does not read it and it never writes a figure to a car.
                </p>
              ) : copy.manual.status === "waiting_check" ? (
                <button type="button" className={BTN_MAIN} onClick={() => onOpenCheck(copy.manual.id)}>
                  {isOwners ? (specsWaiting ? "Check specs" : "See what was set aside") : "Check numbers"}
                  <LIcon name="arrow_forward" className="text-[18px]" />
                </button>
              ) : copy.manual.status === "checked" ? (
                <button type="button" className={BTN_GLASS} onClick={() => onOpenCheck(copy.manual.id)}>
                  <LIcon name="visibility" className="text-[18px]" />
                  {isOwners ? "See the specs" : "See the numbers"}
                </button>
              ) : null}
            </div>
            {doc.copies.length > 1 ? (
              <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="Copy">
                {doc.copies.map((c, i) => (
                  <button
                    key={c.manual.id}
                    type="button"
                    aria-pressed={i === copyIx}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold ${
                      i === copyIx ? "bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff]" : "bg-[#ffffff]/80 text-[#484556]"
                    }`}
                    onClick={() => setCopyIx(i)}
                  >
                    {c.version}
                    <span className="opacity-80">· {c.manual.status === "waiting_check" ? "waiting" : c.manual.status}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {pages.map((p) => (
                <PageTile key={p.pdf_page} p={p} />
              ))}
            </div>
            {retryLines(pages).length ? (
              <ul className="mt-5 space-y-2" data-testid="mlib-retrying">
                {retryLines(pages).map((line) => (
                  <li key={line} className="flex items-start gap-2 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[13px] font-medium text-[#b45309]">
                    <LIcon name="replay" className="text-[18px]" />
                    {line}
                  </li>
                ))}
              </ul>
            ) : null}
            {maybeMissed.length ? (
              <div className="mt-5 space-y-2" data-testid="mlib-maybe-missed">
                <p className="flex items-start gap-2 rounded-2xl bg-[#eef2ff] px-4 py-3 text-[13px] text-[#1e3a8a]">
                  <LIcon name="search" className="mt-0.5 text-[18px] text-[#6d4aff]" />
                  <span>
                    <b>
                      {maybeMissed.length} page{maybeMissed.length === 1 ? "" : "s"} may have been missed
                    </b>{" "}
                    — the page prints figures, Roam found nothing on it, and the other reader found nothing either. They
                    are kept here so nothing is silently gone; read one again if the page looks right to you.
                  </span>
                </p>
                <ul className="space-y-2">
                  {maybeMissed.map((p) => {
                    const label = p.printed_page != null && p.printed_page >= 1 ? `Page ${p.printed_page}` : `Front page ${p.pdf_page}`;
                    return (
                      <li
                        key={p.pdf_page}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#ffffff]/80 px-4 py-3 text-[13px]"
                      >
                        <span className="font-semibold">{label}</span>
                        <button
                          type="button"
                          className={`${BTN_GLASS} min-h-[40px] px-4 py-1 text-[13px]`}
                          disabled={busy || !canEdit}
                          onClick={() => void readThatPage(p.pdf_page)}
                          data-testid={`mlib-maybe-missed-read-${p.pdf_page}`}
                        >
                          <LIcon name="refresh" className="text-[18px]" />
                          Read again
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {!isNavigation && specsSetAside ? (
              <p
                className="mt-5 flex items-start gap-2 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[13px] text-[#6b21a8]"
                data-testid="mlib-set-aside-line"
              >
                <LIcon name="inventory_2" className="text-[18px]" />
                <span>
                  <b>
                    {specsSetAside} value{specsSetAside === 1 ? "" : "s"} set aside
                  </b>{" "}
                  — not waiting: an older edition of the same market prints the figure for those cars, or the same lamp is
                  printed twice in this book. {specsWaiting ? "" : "Nothing here is waiting for you. "}
                  They stay in the book as evidence, and the book's page names the newer edition that decides.
                </span>
              </p>
            ) : null}
            {copy.manual.status === "reading" ? (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <p className={`flex items-center gap-2 text-[14px] ${SOFT}`}>
                  <LIcon name="info" className="text-[18px] text-[#6d4aff]" />
                  You can leave this page. Roam carries on and lets you know when it&apos;s ready to check.
                </p>
                {canApprove ? (
                  <button type="button" className={BTN_STOP} disabled={busy} onClick={() => void stop()}>
                    <LIcon name="cancel" className="text-[18px]" />
                    Stop reading
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>

          {onOpenTable ? (
            <ManualTablesToDecideCard
              answer={tables}
              error={tablesError}
              onDecide={(tableId) => onOpenTable(copy.manual.id, tableId, doc.title)}
              onSeeThem={() => onOpenCheck(copy.manual.id)}
            />
          ) : null}

          <ManualProblemsCard
            loading={problemsLoading}
            error={problemsError}
            answer={problems}
            onRetry={() => setProblemsAsked((n) => n + 1)}
          />

          <section className={`${GLASS} p-6 lg:p-8`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={`${HEAD} text-[22px] font-bold`}>Pages Roam reads</h3>
              {canEdit ? (
                <button type="button" className={BTN_GLASS} onClick={() => onUpload(copy.family.platform_id, name)}>
                  <LIcon name="edit" className="text-[18px]" />
                  Choose different pages
                </button>
              ) : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(printed ? printed.split(", ") : [`${doc.pagesToRead} pages`]).map((c) => (
                <Chip key={c} tone="violet" icon="description">
                  {c}
                </Chip>
              ))}
            </div>
            <p className={`mt-3 flex items-center gap-2 text-[13px] ${SOFT}`}>
              <LIcon name="info" className="text-[16px]" />
              Page numbers are the ones printed in the book.
            </p>
          </section>

          {isOwners ? (
            <section className={`${GLASS} p-6 lg:p-8`}>
              <h3 className={`${HEAD} text-[22px] font-bold`}>What Roam takes from this book</h3>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {SPEC_GROUPS.map((g, i) => {
                  const n = specs.filter((s) => s.kind === g.kind).length;
                  const colours = [
                    ["#ffb020", "#f59e0b"],
                    ["#ff5f6d", "#ffc371"],
                    ["#8b5cf6", "#c084fc"],
                    ["#10b981", "#34d399"],
                    ["#38bdf8", "#6366f1"],
                  ][i % 5];
                  return (
                    <div key={g.kind} className="rounded-3xl bg-[#ffffff]/80 p-4 shadow-sm">
                      <IconBlob icon={g.icon} from={colours[0]} to={colours[1]} />
                      <p className="mt-3 text-[14px] font-semibold">{g.title}</p>
                      <p className={`${HEAD} text-[20px] font-extrabold`}>{n ? n : "—"}</p>
                    </div>
                  );
                })}
              </div>
              <p className={`mt-3 flex items-center gap-2 text-[13px] ${SOFT}`}>
                <LIcon name="auto_awesome" className="text-[16px] text-[#6d4aff]" />
                {doc.status === "reading" ? "Filled in when reading is done." : "How many values Roam found of each kind."}
              </p>
            </section>
          ) : null}
        </div>
      </div>
    </LibraryCanvas>
  );
}

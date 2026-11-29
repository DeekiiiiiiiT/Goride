/**
 * One document (docs/stitch/manuals-library-dominion, screen 3): its cover and facts, reading progress page by page,
 * the pages Roam reads, and what Roam takes from it. A document saved to several families (2WD + 4WD) shows each
 * copy's progress with a switch.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useModelShelf } from "./ManualModelPage";
import type { ModelRef } from "./ManualsTab";
import { marketLabel, stopManual, type ManualPage } from "./manualsApi";
import { dateText } from "./manualsUi";
import { SPEC_GROUPS, pageListText } from "./specsFormat";
import { dayText, docYear, periodLabel, retryLines } from "./library/libraryModel";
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
  return (
    <div className={`flex h-[132px] flex-col justify-between rounded-2xl p-3 shadow-[0_8px_20px_-10px_rgba(109,74,255,0.25)] ${t.box}`} title={t.word}>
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

export function ManualDocumentPage({ token, model, docKey, canEdit, canApprove, refreshKey, onBack, onOpenCheck, onUpload, onChanged }: Props) {
  const { details, error, loaded, lib, load } = useModelShelf(token, model, refreshKey);
  const [copyIx, setCopyIx] = useState(0);
  const [busy, setBusy] = useState(false);

  const doc = lib?.docs.find((d) => d.key === docKey) ?? null;
  const name = lib ? `${lib.make} ${lib.model}` : model.name;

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
  const specs = Object.values(details)
    .filter((d) => doc.copies.some((c) => c.manual.id === d.manual.id))
    .flatMap((d) => d.specs ?? [])
    .filter((s) => s.status !== "rejected");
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
            line: monthsKnown ? "From the first edition to the end of this version in your catalogue" : "Years from the document",
          },
        ]
      : []),
    { icon: "public", from: "#8b5cf6", to: "#c084fc", value: `${country.flag} ${country.label}`, line: "Who the book was written for" },
    ...(det?.manual.printed_date ? [{ icon: "bookmark", from: "#ffb020", to: "#f59e0b", value: `Printed ${dayText(String(det.manual.printed_date))}`, line: "The date printed on the document" }] : []),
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
            <BookCover make={lib?.make ?? ""} model={lib?.model ?? ""} kind={isOwners ? "Owner's manual" : "Maintenance note"} year={docYear(doc.title, run)} width={300} />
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
              {copy.manual.status === "waiting_check" ? (
                <button type="button" className={BTN_MAIN} onClick={() => onOpenCheck(copy.manual.id)}>
                  {isOwners ? "Check specs" : "Check numbers"}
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

/**
 * The checking desk's shared parts (docs/stitch/manuals-library-check-dominion): header with breadcrumb, small cover
 * and progress ring; the page picker; the book page with previous / next; the sticky bottom bar; the glass dialog.
 */
import { useEffect, useState, type ReactNode } from "react";
import { PdfPagePreview } from "../PdfPagePreview";
import { translateManualPage } from "../manualsApi";
import { BookCover, BTN_GLASS, Breadcrumb, GLASS, GLASS_SOFT, HEAD, LIcon, SOFT } from "./libraryUi";

export type Crumbs = { onLibrary?: () => void; onMaker?: () => void; onModel: () => void };

/** "Toyota C-HR" → ["Toyota", "C-HR"]. */
export function splitModelName(name: string): [string, string] {
  const clean = name.replace(/\s\d{4}.*$/, "").trim();
  const [make, ...rest] = clean.split(" ");
  return [make || clean, rest.join(" ") || clean];
}

function Ring({ done, total }: { done: number; total: number }) {
  const size = 64;
  const r = 26;
  const c = 2 * Math.PI * r;
  const part = total ? done / total : 0;
  return (
    <div className="relative h-16 w-16 shrink-0">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="#ede9fe" strokeWidth="6" />
        {part ? <circle cx="32" cy="32" r={r} fill="none" stroke={part >= 1 ? "#10b981" : "#6d4aff"} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${part * c} ${c}`} /> : null}
      </svg>
      <span className={`${HEAD} absolute inset-0 flex items-center justify-center text-[14px] font-extrabold`}>
        {done}/{total}
      </span>
    </div>
  );
}

export function CheckHeader({
  modelName,
  kind,
  title,
  line,
  done,
  total,
  needChecking,
  crumbs,
}: {
  modelName: string;
  kind: "owners_manual" | "schedule";
  title: string;
  line: ReactNode;
  done: number;
  total: number;
  needChecking: number;
  crumbs: Crumbs;
}) {
  const [make, model] = splitModelName(modelName);
  return (
    <>
      <Breadcrumb
        parts={[
          { label: "Library", onClick: crumbs.onLibrary },
          { label: make, onClick: crumbs.onMaker },
          { label: model, onClick: crumbs.onModel },
          { label: title },
        ]}
      />
      <section className={`${GLASS} flex flex-wrap items-center gap-6 p-6`}>
        <BookCover make={make} model={model} kind={kind === "owners_manual" ? "Owner's manual" : "Maintenance note"} width={72} />
        <div className="min-w-0 flex-1">
          <h2 className={`${HEAD} text-[40px] font-extrabold leading-tight tracking-tight`}>{title}</h2>
          <div className={`mt-1 flex flex-wrap items-center gap-2 text-[14px] ${SOFT}`}>{line}</div>
        </div>
        <div className="flex items-center gap-4 rounded-3xl bg-[#ffffff]/80 p-3 pr-5 shadow-sm">
          <Ring done={done} total={total} />
          <span>
            <span className="block text-[15px] font-bold">
              {done} of {total} checked
            </span>
            {needChecking ? (
              <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#fff3d6] px-2.5 py-0.5 text-[12px] font-bold text-[#b45309]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {needChecking} need{needChecking === 1 ? "s" : ""} checking
              </span>
            ) : done >= total && total ? (
              <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#dcfce7] px-2.5 py-0.5 text-[12px] font-bold text-[#047857]">
                <LIcon name="check" className="text-[14px]" />
                All checked
              </span>
            ) : null}
          </span>
        </div>
      </section>
    </>
  );
}

/** Round page pills; pages with values are bright and carry a dot, pages with none are faded. */
export function PagePicker({
  pages,
  page,
  hasValues,
  label,
  onPick,
  extra,
  bare,
}: {
  pages: number[];
  page: number;
  hasValues: (p: number) => boolean;
  label: (p: number) => string;
  onPick: (p: number) => void;
  /** Anything to show on the right of the same row (the check page's status tabs). */
  extra?: ReactNode;
  /** No card of its own: the row sits inside a card the page already draws (the check page joins it to its buttons). */
  bare?: boolean;
}) {
  return (
    <section className={bare ? "flex flex-wrap items-center gap-1.5" : `${GLASS_SOFT} flex flex-wrap items-center gap-1.5 px-4 py-3`} aria-label="Pages">
      <span className={`mr-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider ${SOFT}`}>
        <LIcon name="auto_stories" className="text-[18px] text-[#6d4aff]" />
        Pages
      </span>
      {pages.map((p) => {
        const on = p === page;
        const has = hasValues(p);
        return (
          <button
            key={p}
            type="button"
            aria-pressed={on}
            className={`relative min-h-[40px] min-w-[44px] rounded-full px-3 text-[13px] font-semibold transition ${
              on
                ? "bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[0_6px_14px_-4px_rgba(109,74,255,0.6)]"
                : has
                  ? "bg-[#ffffff]/90 text-[#1a1837] shadow-sm hover:bg-[#ffffff]"
                  : "text-[#a8a3bd] hover:bg-[#ffffff]/60"
            }`}
            onClick={() => onPick(p)}
          >
            {label(p)}
            {has && !on ? <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#6d4aff]" /> : null}
          </button>
        );
      })}
      {/* 7 Dec (owner): the check page's status tabs sit on the same row as the pages, on the right. */}
      {extra ? <div className="ml-auto flex flex-wrap items-center gap-2">{extra}</div> : null}
    </section>
  );
}

/** The book's page in a glass panel, with previous / next. */
export function PagePanel({
  token,
  manualId,
  page,
  pages,
  label,
  onPick,
}: {
  token: string;
  manualId: string;
  page: number;
  pages: number[];
  label: (p: number) => string;
  onPick: (p: number) => void;
}) {
  const ix = pages.indexOf(page);
  const prev = ix > 0 ? pages[ix - 1] : null;
  const next = ix >= 0 && ix < pages.length - 1 ? pages[ix + 1] : null;
  const title = /^\d+$/.test(label(page)) ? `Page ${label(page)}` : label(page);
  // Plan T (7 Dec): the page in English, asked for by the owner and shown beside the picture (never a browser pop-up).
  const [english, setEnglish] = useState<{ state: "idle" | "loading" | "done" | "error"; text: string }>({ state: "idle", text: "" });
  useEffect(() => setEnglish({ state: "idle", text: "" }), [manualId, page]);
  const translate = () => {
    setEnglish({ state: "loading", text: "" });
    const asked = page;
    translateManualPage(token, manualId, asked)
      .then((r) => setEnglish((cur) => (cur.state === "loading" && asked === page ? { state: "done", text: r.text_en } : cur)))
      .catch((e: unknown) =>
        setEnglish((cur) => (cur.state === "loading" ? { state: "error", text: e instanceof Error ? e.message : "The page could not be translated." } : cur)));
  };
  return (
    <section className={`${GLASS} self-start p-5`} data-testid="mm-page-panel">
      <p className={`${HEAD} mb-4 flex items-center gap-2 text-[18px] font-bold`}>
        <LIcon name="menu_book" className="text-[22px] text-[#6d4aff]" />
        {title}
      </p>
      <div className="overflow-hidden rounded-2xl bg-[#ffffff] shadow-[0_16px_32px_-16px_rgba(29,27,58,0.35)]">
        <PdfPagePreview token={token} manualId={manualId} page={page} width={440} />
      </div>
      <div className="mt-4 space-y-3" data-testid="mm-page-translate">
        {english.state === "idle" ? (
          <button type="button" className={`${BTN_GLASS} min-h-[44px] w-full justify-center`} onClick={translate} data-testid="mm-page-translate-button">
            <LIcon name="translate" className="text-[18px]" />
            Translate this page
          </button>
        ) : english.state === "loading" ? (
          <p className={`flex min-h-[44px] items-center justify-center gap-2 text-[14px] ${SOFT}`} role="status">
            <LIcon name="progress_activity" className="animate-spin text-[18px]" />
            Translating this page…
          </p>
        ) : english.state === "error" ? (
          <div className="space-y-2 rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] text-[#9f1239]" role="alert">
            <p>{english.text}</p>
            <button type="button" className={`${BTN_GLASS} min-h-[44px]`} onClick={translate}>
              Try again
            </button>
          </div>
        ) : (
          <div className={`${GLASS_SOFT} space-y-3 p-4`} data-testid="mm-page-english">
            <div className="flex items-center justify-between gap-2">
              <p className={`${HEAD} flex items-center gap-2 text-[15px] font-bold`}>
                <LIcon name="translate" className="text-[18px] text-[#6d4aff]" />
                {title} in English
              </p>
              <button type="button" className={`${BTN_GLASS} min-h-[44px]`} onClick={() => setEnglish({ state: "idle", text: "" })} data-testid="mm-page-english-close">
                Close
              </button>
            </div>
            <p className="max-h-[480px] overflow-auto whitespace-pre-wrap text-[13px] leading-relaxed text-[#1a1837]">{english.text}</p>
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between gap-2">
        <button type="button" disabled={prev == null} className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-[#ffffff]/90 px-4 text-[13px] font-semibold shadow-sm disabled:opacity-40" onClick={() => prev != null && onPick(prev)}>
          <LIcon name="chevron_left" className="text-[18px]" />
          {prev != null ? (/^\d+$/.test(label(prev)) ? `Page ${label(prev)}` : label(prev)) : "Previous"}
        </button>
        <span className={`text-[12px] font-bold uppercase tracking-wider ${SOFT}`}>
          {ix + 1} of {pages.length}
        </span>
        <button type="button" disabled={next == null} className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-[#ffffff]/90 px-4 text-[13px] font-semibold shadow-sm disabled:opacity-40" onClick={() => next != null && onPick(next)}>
          {next != null ? (/^\d+$/.test(label(next)) ? `Page ${label(next)}` : label(next)) : "Next"}
          <LIcon name="chevron_right" className="text-[18px]" />
        </button>
      </div>
    </section>
  );
}

/** The sticky bar at the bottom of a checking page: the rule in one line, then the actions. */
export function BottomBar({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="sticky bottom-4 z-30 mt-6">
      <div className={`${GLASS} flex flex-wrap items-center gap-3 px-5 py-3`}>
        <p className={`flex min-w-[240px] flex-1 items-center gap-2 text-[14px] ${SOFT}`}>
          <LIcon name="verified_user" className="text-[20px] text-[#6d4aff]" />
          {text}
        </p>
        {children}
      </div>
    </div>
  );
}

const BADGE: Record<string, [string, string, string]> = {
  approve: ["#10b981", "#34d399", "done_all"],
  reject: ["#f43f5e", "#fb7185", "block"],
  edit: ["#6d4aff", "#a855f7", "edit"],
};

/** A centred glass dialog over the blurred page. */
export function GlassDialog({
  badge,
  title,
  line,
  children,
  footer,
  onClose,
  width = 560,
}: {
  badge?: "approve" | "reject" | "edit";
  title: string;
  line?: ReactNode;
  children?: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  width?: number;
}) {
  const b = badge ? BADGE[badge] : null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1837]/40 p-6 backdrop-blur-sm [color-scheme:light]" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="relative w-full overflow-hidden rounded-[28px] border border-[#ffffff]/70 bg-[#ffffff]/95 p-8 text-center text-[#1a1837] shadow-[0_30px_80px_-20px_rgba(109,74,255,0.45)] backdrop-blur-xl"
        style={{ maxWidth: width }}
      >
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#6d4aff] via-[#a855f7] to-[#ff7a59]" />
        <button type="button" className="absolute right-5 top-5 flex h-11 w-11 items-center justify-center rounded-full bg-[#f6f2ff] hover:bg-[#ede9fe]" aria-label="Close" onClick={onClose}>
          <LIcon name="close" className="text-[20px]" />
        </button>
        {b ? (
          <span
            className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl text-[#ffffff]"
            style={{ backgroundImage: `linear-gradient(135deg, ${b[0]}, ${b[1]})`, boxShadow: `0 12px 24px -8px ${b[0]}99` }}
          >
            <LIcon name={b[2]} className="text-[32px]" />
          </span>
        ) : null}
        <h3 className={`${HEAD} mt-5 text-[28px] font-extrabold`}>{title}</h3>
        {line ? <p className={`mt-2 text-[15px] ${SOFT}`}>{line}</p> : null}
        {children ? <div className="mt-5 text-left">{children}</div> : null}
        <div className="mt-7 flex items-center justify-between gap-3">{footer}</div>
      </div>
    </div>
  );
}

export const TEXTAREA = "mt-2 h-28 w-full rounded-2xl border border-[#e3dfff] bg-[#faf8ff] p-4 text-[15px] outline-none focus:border-[#c9bfff] focus:bg-[#ffffff]";
export const INPUT = "mt-2 h-12 w-full rounded-2xl border border-[#e3dfff] bg-[#faf8ff] px-4 text-[16px] font-semibold outline-none focus:border-[#c9bfff] focus:bg-[#ffffff]";

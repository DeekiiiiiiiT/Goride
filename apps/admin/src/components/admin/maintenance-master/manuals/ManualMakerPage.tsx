/**
 * One maker (docs/stitch/manuals-library-dominion, browse screen 2): every model of the maker in the catalogue,
 * those with a document first, the rest as empty books on shelves grouped by first letter.
 */
import { useEffect, useMemo, useState } from "react";
import type { ModelRef } from "./ManualsTab";
import { docKindLabel, docTypeOf, getLibrary, type LibraryModel } from "./manualsApi";
import { CoverageBar } from "./library/Coverage";
import { coverageOf, docYear, makerColours, sectionKey, sectionLabel, statusCounts, type LibDoc } from "./library/libraryModel";
import {
  AlphabetBar,
  BTN_GLASS,
  BTN_MAIN,
  Breadcrumb,
  Chip,
  EmptyCover,
  FannedStack,
  FillRing,
  GLASS,
  GLASS_SOFT,
  HEAD,
  LIcon,
  LibraryCanvas,
  SOFT,
  ShelfBoard,
} from "./library/libraryUi";

type Props = {
  token: string;
  make: string;
  canEdit: boolean;
  refreshKey: number;
  onLibrary: () => void;
  onOpenModel: (ref: ModelRef) => void;
  onOpenCheck: (manualId: string, ref: ModelRef) => void;
  onUpload: (platformId: string | null, name: string) => void;
};

type Show = "all" | "with" | "none";
type Sort = "az" | "versions" | "newest";

export function refOfLibraryModel(m: LibraryModel): ModelRef {
  return {
    key: sectionKey(m.make, m.model, m.body),
    name: [m.make, m.model, m.body].filter(Boolean).join(" "),
    platformIds: m.document_platform_ids.length ? m.document_platform_ids : m.main_platform_ids?.length ? m.main_platform_ids : m.platform_ids,
  };
}

/** "Liteace Van"; a body not recorded is named only beside a sibling body of the same model (BU-ENG-40). */
export function modelLabelOf(m: LibraryModel, all: LibraryModel[]): string {
  const sibling = all.some((x) => !(x.model === m.model && (x.body ?? null) === (m.body ?? null)) && x.model === m.model && x.body != null);
  return sectionLabel({ make: m.make, model: m.model, body: m.body ?? null }, sibling);
}

/** The library route's documents in the shape the shared helpers read (status, run, key). */
export function libDocsOf(m: LibraryModel): LibDoc[] {
  return m.documents.map(
    (d) =>
      ({
        key: d.key,
        title: d.title,
        docType: docTypeOf(d.doc_type),
        market: d.market,
        status: d.status,
        copies: [],
        pageCount: 0,
        pagesToRead: 0,
        run: d.year_from ? { from_year: d.year_from, from_month: d.month_from, to_year: d.year_to, to_month: d.month_to } : null,
        uploadedAt: d.uploaded_at,
        checkedAt: null,
        // BU-ENG-66: the section route carries the same reading/0-job flag the model list does.
        stuck: d.stuck === true,
        // R9-4: the same book-health flag the model list sends (0 = no known problem).
        problemCount: Number(d.problem_count ?? 0) || 0,
        hasProblems: Number(d.problem_count ?? 0) > 0,
      }) as LibDoc,
  );
}

export function builtText(m: LibraryModel): string {
  const years = m.year_from ? `Built ${m.year_from} – ${m.year_to ?? "now"}` : "";
  return [years, `${m.versions} version${m.versions === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
}

export function ManualMakerPage({ token, make, canEdit, refreshKey, onLibrary, onOpenModel, onOpenCheck, onUpload }: Props) {
  const [models, setModels] = useState<LibraryModel[]>([]);
  const [versions, setVersions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("az");
  const [letter, setLetter] = useState("");
  const [limit, setLimit] = useState(40);

  useEffect(() => {
    let live = true;
    setLoading(true);
    getLibrary(token, make)
      .then((r) => {
        if (!live) return;
        setModels(r.models ?? []);
        setVersions(r.makers.find((m) => m.make.toLowerCase() === make.toLowerCase())?.versions ?? 0);
        setError("");
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "This maker could not be loaded."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [token, make, refreshKey]);

  const [ca, cb] = makerColours(make);
  const withDocs = models.filter((m) => m.documents.length);
  const allDocs = withDocs.flatMap((m) => libDocsOf(m));
  const counts = statusCounts(allDocs);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = models.filter(
      (m) =>
        (!needle || `${m.model} ${m.body ?? ""}`.toLowerCase().includes(needle)) &&
        (show === "all" || (show === "with" ? m.documents.length > 0 : m.documents.length === 0)) &&
        (!letter || m.model.toUpperCase().startsWith(letter)),
    );
    const by = {
      az: (a: LibraryModel, b: LibraryModel) => a.model.localeCompare(b.model) || String(a.body ?? "").localeCompare(String(b.body ?? "")),
      versions: (a: LibraryModel, b: LibraryModel) => b.versions - a.versions || a.model.localeCompare(b.model) || String(a.body ?? "").localeCompare(String(b.body ?? "")),
      newest: (a: LibraryModel, b: LibraryModel) => (b.year_from ?? 0) - (a.year_from ?? 0) || a.model.localeCompare(b.model) || String(a.body ?? "").localeCompare(String(b.body ?? "")),
    }[sort];
    return list.sort(by);
  }, [models, q, show, sort, letter]);

  const shownWith = shown.filter((m) => m.documents.length);
  const shownNone = shown.filter((m) => !m.documents.length);
  const visibleNone = shownNone.slice(0, Math.max(0, limit));
  const groups = new Map<string, LibraryModel[]>();
  for (const m of visibleNone) {
    const l = /^[A-Z]/.test(m.model.toUpperCase()) ? m.model.charAt(0).toUpperCase() : "#";
    groups.set(l, [...(groups.get(l) ?? []), m]);
  }
  const letters = new Set(models.map((m) => m.model.charAt(0).toUpperCase()));

  const cover = (m: LibraryModel) =>
    libDocsOf(m).map((d) => ({ make: m.make, model: [m.model, m.body].filter(Boolean).join(" "), kind: docKindLabel(d.docType), year: docYear(d.title, d.run) }));

  return (
    <LibraryCanvas testId="mlib-maker-page">
      <Breadcrumb parts={[{ label: "Library", onClick: onLibrary }, { label: make }]} />

      <section
        className="relative overflow-hidden rounded-[32px] p-8 text-[#ffffff] shadow-[0_24px_48px_-16px_rgba(29,27,58,0.35)] lg:p-10"
        style={{ backgroundImage: `linear-gradient(120deg, ${ca}, ${cb})` }}
      >
        <div className="pointer-events-none absolute -right-16 -top-16 h-72 w-72 rounded-full bg-[#ffffff]/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center">
          <span className={`${HEAD} flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-[#ffffff] text-[36px] font-extrabold shadow-lg`} style={{ color: ca }}>
            {make.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1 space-y-3">
            <h2 className={`${HEAD} text-[40px] font-extrabold leading-tight tracking-tight`}>{make}</h2>
            <p className="text-[15px] opacity-90">
              {models.length} model{models.length === 1 ? "" : "s"} · {versions.toLocaleString("en-US")} car versions in your catalogue
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#ffffff]/25 px-3 text-[13px] font-semibold backdrop-blur">
                <LIcon name="menu_book" className="text-[16px]" />
                {withDocs.length} model{withDocs.length === 1 ? "" : "s"} with a document
              </span>
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#ffffff]/25 px-3 text-[13px] font-semibold backdrop-blur">
                <LIcon name="library_books" className="text-[16px]" />
                {allDocs.length} document{allDocs.length === 1 ? "" : "s"}
              </span>
              {counts.waiting_check ? (
                <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#ffffff]/90 px-3 text-[13px] font-bold text-[#b45309]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                  {counts.waiting_check} waiting for you
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-3xl bg-[#ffffff]/20 p-3 pr-5 backdrop-blur">
            <FillRing done={withDocs.length} total={models.length} size={56} colour="#ffffff" />
            <span className="text-[13px] font-semibold">
              <span className="block text-[18px] font-extrabold">
                {withDocs.length} of {models.length}
              </span>
              models filled
            </span>
          </div>
          {canEdit ? (
            <button
              type="button"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-[#ffffff] px-5 text-[14px] font-bold shadow-[0_12px_24px_-8px_rgba(29,27,58,0.35)] hover:bg-[#ffffff]/90"
              style={{ color: ca }}
              onClick={() => onUpload(null, make)}
            >
              <LIcon name="add" className="text-[20px]" />
              Add a document
            </button>
          ) : null}
        </div>
      </section>

      <section className={`${GLASS_SOFT} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <LIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[22px] text-[#6d4aff]" />
            <input
              className="h-12 w-full rounded-2xl border border-transparent bg-[#f6f2ff] pl-12 pr-4 text-[15px] outline-none focus:border-[#c9bfff] focus:bg-[#ffffff]"
              placeholder={`Search ${make} models…`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label={`Search ${make} models`}
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {(
              [
                ["all", "All models", models.length],
                ["with", "With a document", withDocs.length],
                ["none", "No document yet", models.length - withDocs.length],
              ] as Array<[Show, string, number]>
            ).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={show === k}
                className={`min-h-[40px] rounded-full px-4 text-[13px] font-semibold ${
                  show === k ? "bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[0_6px_16px_-4px_rgba(109,74,255,0.5)]" : "bg-[#ffffff]/80 text-[#484556] hover:bg-[#ffffff]"
                }`}
                onClick={() => setShow(k)}
              >
                {label} {n}
              </button>
            ))}
          </div>
          <label className="flex min-h-[40px] items-center gap-2 rounded-full bg-[#ffffff]/80 px-3 text-[13px] font-semibold text-[#484556]">
            <LIcon name="swap_vert" className="text-[18px] text-[#6d4aff]" />
            <select className="bg-transparent outline-none" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="az">Sort: A–Z</option>
              <option value="versions">Sort: Most versions</option>
              <option value="newest">Sort: Newest</option>
            </select>
          </label>
        </div>
        <AlphabetBar letters={letters} active={letter} onPick={setLetter} />
      </section>

      {error ? <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#e11d48]">{error}</p> : null}
      {loading ? <p className={`text-[14px] ${SOFT}`}>Loading {make}…</p> : null}

      {!loading && shownWith.length ? (
        <section className="space-y-4" data-testid="mlib-with-doc">
          <h3 className={`${HEAD} flex items-center gap-2 text-[22px] font-bold`}>
            <span className="h-3 w-3 rounded-full bg-[#10b981]" />
            With a document
            <Chip tone="mint">
              {shownWith.length} model{shownWith.length === 1 ? "" : "s"}
            </Chip>
          </h3>
          <div className={`${GLASS} p-6`}>
            <div className="grid grid-cols-1 gap-8 md:grid-cols-2 xl:grid-cols-3">
              {shownWith.map((m) => {
                const docs = libDocsOf(m);
                const c = statusCounts(docs);
                const waiting = m.documents.find((d) => d.waiting_ids?.length);
                const ref = refOfLibraryModel(m);
                // The catalogue's real build periods: one made-up 2016 – now period would stretch a year-only
                // document over every year (the June 2021 list painted all of the Roomy green).
                const periods = m.periods?.length ? m.periods : [{ from_year: m.year_from, from_month: null, to_year: m.year_to, to_month: null }];
                return (
                  <article key={`${m.model}|${m.body ?? ""}`} className="flex flex-col" data-testid="mm-model-row">
                    <button type="button" className="flex justify-center py-2" onClick={() => onOpenModel(ref)} aria-label={`Open ${modelLabelOf(m, models)}`}>
                      <FannedStack covers={cover(m)} width={140} />
                    </button>
                    <h4 className={`${HEAD} mt-4 text-[17px] font-bold`}>
                      {modelLabelOf(m, models)}
                    </h4>
                    <p className={`text-[13px] ${SOFT}`}>{builtText(m)}</p>
                    {m.year_from ? (
                      <div className="mt-3">
                        <CoverageBar segments={coverageOf(periods, docs)} />
                      </div>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {c.reading ? <Chip tone="blue" icon="sync">{c.reading} reading</Chip> : null}
                      {c.waiting_check ? <Chip tone="amber" pulse>{c.waiting_check} waiting</Chip> : null}
                      {c.checked ? <Chip tone="mint" icon="check">{c.checked} checked</Chip> : null}
                      {c.stopped + c.rejected ? <Chip tone="slate">{c.stopped + c.rejected} stopped</Chip> : null}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {waiting && waiting.doc_type !== "navigation" ? (
                        <button type="button" className={BTN_MAIN} onClick={() => onOpenCheck(waiting.waiting_ids[0], ref)}>
                          {waiting.doc_type === "owners_manual" ? "Check specs" : "Check numbers"}
                        </button>
                      ) : null}
                      <button type="button" className={BTN_GLASS} onClick={() => onOpenModel(ref)}>
                        <LIcon name="visibility" className="text-[18px]" />
                        Open
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <ShelfBoard make={make} />
          </div>
        </section>
      ) : null}

      {!loading && shownNone.length ? (
        <section className="space-y-4" data-testid="mlib-no-doc">
          <h3 className={`${HEAD} flex items-center gap-2 text-[22px] font-bold`}>
            <span className="h-3 w-3 rounded-full bg-[#c4b5fd]" />
            No document yet
            <Chip tone="lilac">
              {shownNone.length} model{shownNone.length === 1 ? "" : "s"}
            </Chip>
          </h3>
          {[...groups.entries()].map(([l, list]) => (
            <div key={l} className={`${GLASS} flex gap-6 p-6`}>
              <div className="w-14 shrink-0 text-center">
                <span className={`${HEAD} block text-[44px] font-extrabold leading-none text-[#c9bfff]`}>{l}</span>
                <span className={`mt-1 block text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>
                  {list.length} model{list.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
                  {list.map((m) => {
                    const linked = m.platform_ids.length > 0;
                    const ref = refOfLibraryModel(m);
                    return (
                      <article key={`${m.model}|${m.body ?? ""}`} className="flex flex-col items-start" data-testid="mm-model-row">
                        <button
                          type="button"
                          disabled={!linked}
                          className="disabled:cursor-default"
                          onClick={() => onOpenModel(ref)}
                          aria-label={`Open ${modelLabelOf(m, models)}`}
                        >
                          <EmptyCover label={m.model} width={112} />
                        </button>
                        <p className={`${HEAD} mt-3 text-[15px] font-bold`}>{modelLabelOf(m, models)}</p>
                        <p className={`text-[12px] ${SOFT}`}>{builtText(m)}</p>
                        {linked ? (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <Chip tone="lilac" icon="shield">Roam policy</Chip>
                            {canEdit ? (
                              <button
                                type="button"
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-gradient-to-r from-[#6d4aff] to-[#8127cf] px-3 text-[12px] font-bold text-[#ffffff] shadow-[0_6px_14px_-6px_rgba(109,74,255,0.6)]"
                                onClick={() => onUpload((m.main_platform_ids?.[0] ?? m.platform_ids[0]) as string, `${m.make} ${m.model}`)}
                              >
                                <LIcon name="add" className="text-[16px]" />
                                Add
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <p className={`mt-2 text-[12px] ${SOFT}`}>Needs a model family before a document can be added.</p>
                        )}
                      </article>
                    );
                  })}
                </div>
                <ShelfBoard make={make} />
              </div>
            </div>
          ))}
          {shownNone.length > visibleNone.length ? (
            <div className="flex items-center justify-between">
              <p className={`text-[14px] ${SOFT}`}>
                Showing {visibleNone.length + shownWith.length} of {shown.length} models
              </p>
              <button type="button" className={BTN_GLASS} onClick={() => setLimit((n) => n + 60)}>
                Show more {make} models
                <LIcon name="expand_more" className="text-[18px]" />
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {!loading && !shown.length ? (
        <section className={`${GLASS} flex flex-col items-center px-6 py-12 text-center`}>
          <LIcon name="search" className="text-[40px] text-[#6d4aff]" />
          <h3 className={`${HEAD} mt-4 text-[22px] font-bold`}>No {make} model matches that.</h3>
          <button
            type="button"
            className={`${BTN_GLASS} mt-5`}
            onClick={() => {
              setQ("");
              setShow("all");
              setLetter("");
            }}
          >
            Show every {make} model
          </button>
        </section>
      ) : null}
    </LibraryCanvas>
  );
}

/**
 * Manuals tab = the car library (docs/stitch/manuals-library-dominion, browse screens 1, 4, 5):
 * - "All" is the whole library: every maker in the catalogue, each opening onto its models (ManualMakerPage);
 * - "Waiting for you" / "Reading" / "Checked" list the documents to act on, grouped by maker;
 * - a search finds makers and models.
 * A model's 2WD/4WD families are one book, and a PDF saved to several families is one document.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { MaintenanceServiceCategory } from "../../../../types/maintenance";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import type { MaintenanceRule } from "../maintenanceMasterApi";
import { CheckNumbersPage } from "./CheckNumbersPage";
import { ManualDocumentPage } from "./ManualDocumentPage";
import { ManualMakerPage } from "./ManualMakerPage";
import { ManualModelPage, fitsText } from "./ManualModelPage";
import { getLibrary, getVerificationSummary, listModelFamilies, type LibraryResponse, type ModelFamilyRow } from "./manualsApi";
import { dateText } from "./manualsUi";
import { UploadManualDialog } from "./UploadManualDialog";
import { CoverageBar } from "./library/Coverage";
import { coverageOf, docYear, groupLibrary, periodLabel, statusCounts, type LibDoc, type LibModel } from "./library/libraryModel";
import {
  AlphabetBar,
  BTN_GLASS,
  BTN_MAIN,
  BookCover,
  Chip,
  CountryChip,
  EmptyCover,
  FannedStack,
  GLASS,
  GLASS_SOFT,
  HEAD,
  IconBlob,
  KindChip,
  LIcon,
  LibraryCanvas,
  MakerRibbon,
  MakerTile,
  SOFT,
  StatusChip,
} from "./library/libraryUi";

export type ModelRef = { key: string; name: string; platformIds: string[] };

type View =
  | { kind: "list" }
  | { kind: "maker"; make: string }
  | { kind: "model"; model: ModelRef }
  | { kind: "doc"; model: ModelRef; docKey: string }
  | { kind: "check"; model: ModelRef; manualId: string; back: View };

type Props = {
  token: string;
  catalog: VehicleCatalogRecord[];
  rules: MaintenanceRule[];
  categories: MaintenanceServiceCategory[];
  canEdit: boolean;
  canApprove: boolean;
  /** Ask from elsewhere (the schedule drawer) to upload for one model. */
  uploadRequest?: { platformId: string; name: string; at: number } | null;
  onCountChanged: (modelsWithManual: number) => void;
  onRulesChanged: () => void;
};

type StatusFilter = "all" | "waiting_check" | "reading" | "checked";
type KindFilter = "all" | "owners_manual" | "schedule";
type MakerSort = "models" | "az" | "documents";

export function modelRefOf(m: LibModel): ModelRef {
  return { key: m.key, name: `${m.make} ${m.model}`, platformIds: m.families.map((f) => f.platform_id) };
}

function coverOf(m: LibModel, d: LibDoc) {
  return {
    make: m.make,
    model: m.model,
    kind: d.docType === "owners_manual" ? "Owner's manual" : "Maintenance note",
    year: docYear(d.title, d.run),
  };
}

export function ManualsTab({ token, rules, categories, canEdit, canApprove, uploadRequest, onCountChanged, onRulesChanged }: Props) {
  const [view, setView] = useState<View>({ kind: "list" });
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [searchRows, setSearchRows] = useState<ModelFamilyRow[]>([]);
  const [withManual, setWithManual] = useState<ModelFamilyRow[]>([]);
  const [withoutCount, setWithoutCount] = useState(0);
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [upload, setUpload] = useState<{ platformId: string; name: string } | null | "free">(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [sort, setSort] = useState<MakerSort>("models");
  const [letter, setLetter] = useState("");
  const [makerLimit, setMakerLimit] = useState(20);
  // The catalogue is placeholder data until a maker's manual stands behind it: how much is verified so far.
  const [verified, setVerified] = useState<{ models_total: number; models_verified: number; versions_total: number; versions_verified: number; versions_with_note?: number } | null>(null);

  const loadCounts = useCallback(async () => {
    try {
      const [a, b, lib] = await Promise.all([
        listModelFamilies(token, { hasManual: "true" }),
        listModelFamilies(token, { hasManual: "false" }),
        getLibrary(token).catch(() => null),
      ]);
      void getVerificationSummary(token).then(setVerified).catch(() => setVerified(null));
      setWithManual(a.items);
      setWithoutCount(b.total);
      setLibrary(lib);
      onCountChanged(a.total);
      setError(lib ? "" : "The full library needs the latest server. Showing the models that have a document.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "The library could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [token, onCountChanged]);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts, refreshKey]);

  // A search also finds models (any model family), shown next to the makers that match.
  useEffect(() => {
    if (!query) {
      setSearchRows([]);
      return;
    }
    let live = true;
    listModelFamilies(token, { q: query })
      .then((r) => live && setSearchRows(r.items))
      .catch(() => live && setSearchRows([]));
    return () => {
      live = false;
    };
  }, [token, query, refreshKey]);

  useEffect(() => {
    if (!uploadRequest) return;
    let live = true;
    void listModelFamilies(token, { platformId: uploadRequest.platformId })
      .then((r) => r.items[0]?.name ?? r.items[0]?.label ?? uploadRequest.name)
      .catch(() => uploadRequest.name)
      .then((name) => live && setUpload({ platformId: uploadRequest.platformId, name }));
    return () => {
      live = false;
    };
  }, [uploadRequest, token]);

  const changed = () => {
    setRefreshKey((k) => k + 1);
    onRulesChanged();
  };

  const shelf = useMemo(() => groupLibrary(withManual), [withManual]);
  const allModels = useMemo(() => shelf.flatMap((mk) => mk.models), [shelf]);
  const allDocs = useMemo(() => allModels.flatMap((m) => m.docs.map((d) => ({ m, d }))), [allModels]);
  const counts = useMemo(() => statusCounts(allDocs.map(({ d }) => d)), [allDocs]);
  const searchModels = useMemo(() => groupLibrary(searchRows).flatMap((mk) => mk.models), [searchRows]);

  const docShown = (d: LibDoc) => (status === "all" || d.status === status) && (kind === "all" || d.docType === kind);
  const continueRow = [...allDocs.filter(({ d }) => d.status === "waiting_check"), ...allDocs.filter(({ d }) => d.status === "reading")]
    .filter(({ d }) => kind === "all" || d.docType === kind)
    .slice(0, 2);
  const reading = allDocs.find(({ d }) => d.status === "reading");

  const totals = library?.totals;
  const makers = useMemo(() => {
    const list = [...(library?.makers ?? [])].filter((m) => !letter || m.make.toUpperCase().startsWith(letter));
    const by = {
      models: (a: typeof list[number], b: typeof list[number]) => b.models - a.models || a.make.localeCompare(b.make),
      az: (a: typeof list[number], b: typeof list[number]) => a.make.localeCompare(b.make),
      documents: (a: typeof list[number], b: typeof list[number]) => b.documents - a.documents || b.models - a.models,
    }[sort];
    return list.sort(by);
  }, [library, sort, letter]);
  const makerLetters = new Set((library?.makers ?? []).map((m) => m.make.charAt(0).toUpperCase()));
  const needle = query.toLowerCase();
  const makerHits = query ? (library?.makers ?? []).filter((m) => m.make.toLowerCase().includes(needle)) : [];

  const openCheck = (m: LibModel, d: LibDoc, back: View) => {
    const copy = d.copies.find((c) => c.manual.status === "waiting_check") ?? d.copies[0];
    setView({ kind: "check", model: modelRefOf(m), manualId: copy.manual.id, back });
  };

  const dialog = (
    <UploadManualDialog
      open={upload !== null}
      token={token}
      preset={upload && upload !== "free" ? upload : null}
      onClose={() => setUpload(null)}
      onUploaded={(_id, platformId) => {
        setUpload(null);
        const owner = allModels.find((m) => m.families.some((f) => f.platform_id === platformId));
        setView({ kind: "model", model: owner ? modelRefOf(owner) : { key: platformId, name: "", platformIds: [platformId] } });
        changed();
      }}
    />
  );

  const makeOfRef = (ref: ModelRef) => ref.name.split(" ")[0] || "";

  if (view.kind === "check") {
    return (
      <>
        <CheckNumbersPage
          token={token}
          manualId={view.manualId}
          modelName={view.model.name}
          categories={categories}
          canApprove={canApprove}
          canEdit={canEdit}
          onBack={() => setView(view.back)}
          onChanged={changed}
          crumbs={{
            onLibrary: () => setView({ kind: "list" }),
            onMaker: () => setView({ kind: "maker", make: makeOfRef(view.model) }),
          }}
        />
        {dialog}
      </>
    );
  }

  if (view.kind === "maker") {
    return (
      <>
        <ManualMakerPage
          token={token}
          make={view.make}
          canEdit={canEdit}
          refreshKey={refreshKey}
          onLibrary={() => setView({ kind: "list" })}
          onOpenModel={(model) => setView({ kind: "model", model })}
          onOpenCheck={(manualId, model) => setView({ kind: "check", model, manualId, back: view })}
          onUpload={(platformId, name) => setUpload(platformId ? { platformId, name } : "free")}
        />
        {dialog}
      </>
    );
  }

  if (view.kind === "model") {
    return (
      <>
        <ManualModelPage
          token={token}
          model={view.model}
          rules={rules}
          categories={categories}
          canEdit={canEdit}
          canApprove={canApprove}
          refreshKey={refreshKey}
          onBack={() => setView({ kind: "list" })}
          onMaker={(make) => setView({ kind: "maker", make: make || makeOfRef(view.model) })}
          onOpenCheck={(manualId) => setView({ kind: "check", model: view.model, manualId, back: view })}
          onOpenDoc={(docKey) => setView({ kind: "doc", model: view.model, docKey })}
          onUpload={(platformId, name) => setUpload({ platformId, name })}
          onChanged={changed}
        />
        {dialog}
      </>
    );
  }

  if (view.kind === "doc") {
    return (
      <>
        <ManualDocumentPage
          token={token}
          model={view.model}
          docKey={view.docKey}
          canEdit={canEdit}
          canApprove={canApprove}
          refreshKey={refreshKey}
          onBack={() => setView({ kind: "model", model: view.model })}
          onOpenCheck={(manualId) => setView({ kind: "check", model: view.model, manualId, back: view })}
          onUpload={(platformId, name) => setUpload({ platformId, name })}
          onChanged={changed}
        />
        {dialog}
      </>
    );
  }

  const clearSearch = () => {
    setQ("");
    setQuery("");
  };
  const listView: View = { kind: "list" };

  // A document card for the status lists (screen 4).
  const DocRow = ({ m, d }: { m: LibModel; d: LibDoc }) => (
    <article className={`${GLASS_SOFT} flex flex-col gap-5 p-5 sm:flex-row ${d.status === "waiting_check" ? "shadow-[0_18px_36px_-12px_rgba(255,176,32,0.45)]" : ""}`}>
      <BookCover {...coverOf(m, d)} width={150} className="self-center sm:self-start" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          <KindChip docType={d.docType} />
          <CountryChip market={d.market} />
          <StatusChip status={d.status} />
        </div>
        <h4 className={`${HEAD} text-[19px] font-bold`}>{d.title}</h4>
        <ul className={`space-y-1 text-[13px] ${SOFT}`}>
          {fitsText(d) ? <li>{fitsText(d)}</li> : null}
          {d.run ? <li>Built {periodLabel(d.run)}</li> : null}
          <li>
            {d.pageCount ? `${d.pageCount} pages · ` : ""}
            {d.pagesToRead} pages to read
          </li>
          {d.uploadedAt ? <li>Uploaded {dateText(d.uploadedAt)}</li> : null}
        </ul>
        {d.status === "waiting_check" ? (
          <p className="rounded-2xl bg-[#fff3d6] p-3 text-[13px] font-medium text-[#b45309]">
            <LIcon name="auto_awesome" className="mr-1 align-middle text-[16px]" />
            Roam has read it. Check the numbers against the pages, then approve.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {d.status === "waiting_check" ? (
            <button type="button" className={BTN_MAIN} onClick={() => openCheck(m, d, listView)}>
              {d.docType === "owners_manual" ? "Check specs" : "Check numbers"}
              <LIcon name="arrow_forward" className="text-[18px]" />
            </button>
          ) : d.status === "reading" ? (
            <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "doc", model: modelRefOf(m), docKey: d.key })}>
              See progress
            </button>
          ) : d.status === "checked" ? (
            <button type="button" className={BTN_GLASS} onClick={() => openCheck(m, d, listView)}>
              {d.docType === "owners_manual" ? "See the specs" : "See the numbers"}
            </button>
          ) : null}
          <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "model", model: modelRefOf(m) })}>
            <LIcon name="open_in_new" className="text-[18px]" />
            Open the model
          </button>
        </div>
      </div>
    </article>
  );

  const STATUS_TITLE: Record<Exclude<StatusFilter, "all">, [string, string]> = {
    waiting_check: ["Waiting for you", "Roam has read these documents. Check the numbers against the pages, then approve."],
    reading: ["Being read", "Roam is reading these documents now. You can leave the page; it carries on."],
    checked: ["Checked", "Every car of these models uses their numbers."],
  };

  return (
    <LibraryCanvas testId="mm-manuals-tab">
      {/* Hero */}
      <section className={`${GLASS} relative flex flex-col items-center justify-between gap-8 overflow-hidden p-8 md:flex-row lg:p-10`}>
        <div className="pointer-events-none absolute -bottom-20 -right-20 h-80 w-80 rounded-full bg-gradient-to-br from-[#6d4aff]/20 to-[#ff5fa2]/25 blur-2xl" />
        <div className="relative z-10 max-w-xl space-y-4">
          <h1 className={`${HEAD} text-[40px] font-extrabold leading-tight tracking-tight`}>Your car library</h1>
          <p className={`text-[15px] leading-relaxed ${SOFT}`}>
            Every car maker and model in your catalogue. Add an owner&apos;s manual or maintenance note once, and every car of that model uses it.
          </p>
          {canEdit ? (
            <button type="button" className={BTN_MAIN} onClick={() => setUpload("free")} data-testid="mlib-add">
              <LIcon name="add_circle" className="text-[20px]" />
              Add a document
            </button>
          ) : null}
        </div>
        <div className="relative z-10 hidden w-[300px] space-y-3 rounded-3xl bg-[#ffffff]/60 p-4 shadow-sm md:block" aria-hidden="true">
          {[
            ["#ff5f6d", "#4776e6", "#11998e", "", "#ff5fa2"],
            ["#38bdf8", "", "#8e54e9", "#ffc371", ""],
          ].map((row, r) => (
            <div key={r} className="flex items-end gap-1.5 border-b-4 border-[#ffffff]/80 pb-0.5">
              {row.map((c, i) => (
                <span
                  key={i}
                  className={`w-7 rounded-t-md ${c ? "" : "border border-dashed border-[#c4b5fd] bg-[#faf5ff]"}`}
                  style={{ height: [60, 76, 52, 70, 64][i], ...(c ? { backgroundImage: `linear-gradient(180deg, ${c}, ${c}aa)` } : {}) }}
                />
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* How full the library is */}
      {totals ? (
        <section className={`${GLASS_SOFT} p-5`} data-testid="mlib-fill">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`${HEAD} flex items-center gap-2 text-[18px] font-bold`}>
              <LIcon name="local_library" className="text-[22px] text-[#6d4aff]" fill />
              {totals.models_with_document} of {totals.models.toLocaleString("en-US")} models have a document
            </p>
            <div className={`flex flex-wrap gap-4 text-[13px] font-semibold ${SOFT}`}>
              <span>{totals.makers} makers</span>
              <span>{totals.models.toLocaleString("en-US")} models</span>
              <Chip tone="violet">{totals.documents} documents</Chip>
            </div>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full border border-dashed border-[#c4b5fd] bg-[#faf5ff]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#6d4aff] to-[#a855f7]"
              style={{ width: `${Math.max(1, (totals.models_with_document / Math.max(1, totals.models)) * 100)}%` }}
            />
          </div>
          {verified ? (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[#047857]" data-testid="mlib-verified">
              <LIcon name="verified" className="text-[18px]" />
              {verified.versions_verified.toLocaleString("en-US")} of {verified.versions_total.toLocaleString("en-US")} catalogue versions
              ({verified.models_verified} of {verified.models_total.toLocaleString("en-US")} models) are verified by a maker&apos;s manual.
              <span className={`font-normal ${SOFT}`}>The rest is placeholder data until a manual covers it.</span>
            </p>
          ) : null}
          {verified?.versions_with_note != null ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[#0153dc]" data-testid="mlib-noted">
              <LIcon name="event_repeat" className="text-[18px]" />
              {verified.versions_with_note.toLocaleString("en-US")} of {verified.versions_total.toLocaleString("en-US")} versions have a service
              schedule from a maker&apos;s note.
              <span className={`font-normal ${SOFT}`}>The rest use Roam&apos;s default rules.</span>
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Stat tiles */}
      <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4" data-testid="mlib-stats">
        <div className={`${GLASS_SOFT} p-5`}>
          <IconBlob icon="menu_book" from="#6d4aff" to="#8127cf" />
          <p className={`${HEAD} mt-4 text-[22px] font-extrabold`}>
            {allModels.length} model{allModels.length === 1 ? "" : "s"}
          </p>
          <p className={`text-[14px] font-semibold ${SOFT}`}>with a document</p>
          <p className={`mt-2 truncate text-[13px] ${SOFT}`}>{allModels.map((m) => `${m.make} ${m.model}`).join(", ") || "None yet"}</p>
        </div>
        <button type="button" className={`${GLASS_SOFT} p-5 text-left`} onClick={() => setStatus("reading")}>
          <IconBlob icon="sync" from="#3b82f6" to="#6366f1" spin={counts.reading > 0} />
          <p className={`${HEAD} mt-4 text-[22px] font-extrabold`}>{counts.reading} being read</p>
          <p className={`truncate text-[14px] font-semibold ${SOFT}`}>{reading ? reading.d.title : "Nothing being read"}</p>
          {counts.reading ? (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e9e5ff]">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-[#3b82f6] to-[#6366f1]" />
            </div>
          ) : null}
        </button>
        <div className={`${GLASS_SOFT} p-5 ${counts.waiting_check ? "shadow-[0_16px_32px_-8px_rgba(255,176,32,0.25)]" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <IconBlob icon="priority_high" from="#ffb020" to="#f59e0b" />
            {counts.waiting_check ? (
              <button
                type="button"
                className="min-h-[36px] rounded-full bg-[#fff3d6] px-3 text-[12px] font-bold text-[#b45309] hover:bg-[#ffe8b0]"
                onClick={() => setStatus("waiting_check")}
              >
                Show them
              </button>
            ) : null}
          </div>
          <p className={`${HEAD} mt-4 text-[22px] font-extrabold`}>{counts.waiting_check} waiting for you</p>
          <p className={`mt-1 text-[13px] ${SOFT}`}>Check the numbers and approve</p>
        </div>
        <div className={`${GLASS_SOFT} p-5`}>
          <IconBlob icon="verified_user" from="#a855f7" to="#c084fc" />
          <p className={`${HEAD} mt-4 text-[22px] font-extrabold`}>{withoutCount.toLocaleString("en-US")} on Roam policy</p>
          <p className={`mt-1 text-[13px] ${SOFT}`}>No document yet. Roam&apos;s own rule is used.</p>
        </div>
      </section>

      {/* Continue where you left off */}
      {continueRow.length && status === "all" && !query ? (
        <section className="space-y-4" data-testid="mlib-continue">
          <h2 className={`${HEAD} flex items-center gap-2 text-[22px] font-bold`}>
            <span className="h-2.5 w-2.5 rounded-full bg-[#ffb020]" />
            Continue where you left off
          </h2>
          <div className="grid gap-5 lg:grid-cols-2">
            {continueRow.map(({ m, d }) => (
              <div key={d.key} className={`${GLASS_SOFT} flex items-center gap-4 p-4`}>
                <BookCover {...coverOf(m, d)} width={64} />
                <div className="min-w-0 flex-1">
                  <p className={`${HEAD} truncate text-[17px] font-bold`}>{d.title}</p>
                  <div className="mt-1.5">
                    <StatusChip status={d.status} />
                  </div>
                </div>
                {d.status === "waiting_check" ? (
                  <button type="button" className={BTN_MAIN} onClick={() => openCheck(m, d, listView)}>
                    {d.docType === "owners_manual" ? "Check specs" : "Check numbers"}
                    <LIcon name="arrow_forward" className="text-[18px]" />
                  </button>
                ) : (
                  <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "doc", model: modelRefOf(m), docKey: d.key })}>
                    See progress
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Toolbar */}
      <section className={`${GLASS_SOFT} space-y-3 p-3`}>
        <div className="flex flex-wrap items-center gap-3">
          <form
            className="relative min-w-[260px] flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(q.trim());
            }}
          >
            <LIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[22px] text-[#6d4aff]" />
            <input
              className="h-12 w-full rounded-2xl border border-transparent bg-[#f6f2ff] pl-12 pr-12 text-[15px] outline-none focus:border-[#c9bfff] focus:bg-[#ffffff]"
              placeholder="Search a maker or model…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onBlur={() => {
                if (q.trim() !== query) setQuery(q.trim());
              }}
              aria-label="Search a maker or model"
            />
            {q ? (
              <button
                type="button"
                className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#ffffff] text-[#484556] shadow-sm hover:bg-[#f0ebff]"
                aria-label="Clear search"
                onClick={clearSearch}
              >
                <LIcon name="close" className="text-[18px]" />
              </button>
            ) : null}
          </form>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="View">
            {(
              [
                ["all", "All", null],
                ["waiting_check", "Waiting for you", counts.waiting_check],
                ["reading", "Reading", counts.reading],
                ["checked", "Checked", counts.checked],
              ] as Array<[StatusFilter, string, number | null]>
            ).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={status === k}
                className={`min-h-[40px] rounded-full px-4 text-[13px] font-semibold transition ${
                  status === k ? "bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[0_6px_16px_-4px_rgba(109,74,255,0.5)]" : "bg-[#ffffff]/80 text-[#484556] hover:bg-[#ffffff]"
                }`}
                onClick={() => setStatus(k)}
              >
                {label}
                {n != null ? ` ${n}` : ""}
              </button>
            ))}
          </div>
          {canEdit ? (
            <button type="button" className={BTN_MAIN} onClick={() => setUpload("free")}>
              <LIcon name="add" className="text-[18px]" />
              Add a document
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-full bg-[#f0ebff] p-1" role="group" aria-label="Kind">
            {(
              [
                ["all", "All kinds"],
                ["owners_manual", "Owner's manuals"],
                ["schedule", "Maintenance notes"],
              ] as Array<[KindFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                className={`min-h-[36px] rounded-full px-3 text-[12px] font-semibold ${kind === k ? "bg-[#ffffff] text-[#5427e6] shadow-sm" : "text-[#484556]"}`}
                onClick={() => setKind(k)}
              >
                {label}
              </button>
            ))}
          </div>
          {status === "all" && !query ? (
            <label className="flex min-h-[40px] items-center gap-2 rounded-full bg-[#ffffff]/80 px-3 text-[13px] font-semibold text-[#484556]">
              <LIcon name="swap_vert" className="text-[18px] text-[#6d4aff]" />
              <select className="bg-transparent outline-none" value={sort} onChange={(e) => setSort(e.target.value as MakerSort)} aria-label="Sort makers">
                <option value="models">Sort: Most models</option>
                <option value="az">Sort: A–Z</option>
                <option value="documents">Sort: Most documents</option>
              </select>
            </label>
          ) : null}
        </div>
      </section>

      {error ? <p className="rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#b45309]">{error}</p> : null}
      {loading ? <p className={`text-[14px] ${SOFT}`}>Loading the library…</p> : null}

      {/* Search: makers and models */}
      {!loading && query ? (
        <section className="space-y-6" data-testid="mlib-search">
          <p className={`flex items-center gap-2 text-[15px] ${SOFT}`}>
            <span className="h-2 w-2 rounded-full bg-[#6d4aff]" />
            <span>
              <b className="text-[#5427e6]">
                {makerHits.length} maker{makerHits.length === 1 ? "" : "s"}
              </b>{" "}
              and{" "}
              <b className="text-[#5427e6]">
                {searchModels.length} model{searchModels.length === 1 ? "" : "s"}
              </b>{" "}
              match “{query}”.
            </span>
          </p>
          {makerHits.length ? (
            <div className="space-y-3">
              <h3 className={`${HEAD} text-[22px] font-bold`}>Makers</h3>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
                {makerHits.map((m) => (
                  <MakerTile key={m.make} make={m.make} models={m.models} withDoc={m.models_with_document} covers={m.covers} onOpen={() => setView({ kind: "maker", make: m.make })} />
                ))}
              </div>
            </div>
          ) : null}
          {searchModels.length ? (
            <div className="space-y-3">
              <h3 className={`${HEAD} text-[22px] font-bold`}>Models</h3>
              <div className={`${GLASS} grid grid-cols-1 gap-8 p-6 sm:grid-cols-2 xl:grid-cols-3`}>
                {searchModels.map((m) => {
                  const c = statusCounts(m.docs);
                  return (
                    <article key={m.key} className="flex flex-col" data-testid="mm-model-row">
                      <span className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>{m.make}</span>
                      <div className="flex justify-center py-3">
                        {m.docs.length ? <FannedStack covers={m.docs.map((d) => coverOf(m, d))} width={130} /> : <EmptyCover label={m.model} width={130} />}
                      </div>
                      <h4 className={`${HEAD} text-[17px] font-bold`}>
                        {m.make} {m.model}
                      </h4>
                      {m.alsoSoldAs.length ? <p className={`text-[13px] ${SOFT}`}>Also sold as {m.alsoSoldAs.join(", ")}</p> : null}
                      {m.versions.length ? <p className={`text-[12px] font-semibold ${SOFT}`}>{m.versions.join(" · ")}</p> : null}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.docs.length ? (
                          <>
                            {c.reading ? <Chip tone="blue" icon="sync">{c.reading} reading</Chip> : null}
                            {c.waiting_check ? <Chip tone="amber" pulse>{c.waiting_check} waiting</Chip> : null}
                            {c.checked ? <Chip tone="mint" icon="check">{c.checked} checked</Chip> : null}
                          </>
                        ) : (
                          <Chip tone="lilac" icon="shield">Roam policy</Chip>
                        )}
                      </div>
                      <div className="mt-4">
                        {m.docs.length ? (
                          <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "model", model: modelRefOf(m) })}>
                            Open model
                          </button>
                        ) : canEdit ? (
                          <button type="button" className={BTN_MAIN} onClick={() => setUpload({ platformId: m.families[0].platform_id, name: `${m.make} ${m.model}` })}>
                            <LIcon name="add" className="text-[18px]" />
                            Add a document
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : null}
          {!makerHits.length && !searchModels.length ? (
            <section className={`${GLASS} flex flex-col items-center px-6 py-14 text-center`} data-testid="mlib-empty">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[#ffffff] shadow-[0_10px_30px_-10px_rgba(109,74,255,0.4)]">
                <LIcon name="search" className="text-[36px] text-[#6d4aff]" />
              </span>
              <h3 className={`${HEAD} mt-5 text-[26px] font-bold`}>No maker or model matches that. Try the make or the model name.</h3>
              <p className={`mt-2 max-w-lg text-[15px] ${SOFT}`}>Every car with no document uses Roam policy.</p>
              <button type="button" className={`${BTN_GLASS} mt-6`} onClick={clearSearch}>
                <LIcon name="restart_alt" className="text-[18px]" />
                Clear search
              </button>
            </section>
          ) : null}
        </section>
      ) : null}

      {/* Status lists: documents to act on, grouped by maker */}
      {!loading && !query && status !== "all" ? (
        <section className="space-y-6" data-testid="mlib-status-list">
          <div>
            <h2 className={`${HEAD} text-[40px] font-extrabold tracking-tight`}>{STATUS_TITLE[status][0]}</h2>
            <p className={`text-[15px] ${SOFT}`}>{STATUS_TITLE[status][1]}</p>
          </div>
          {shelf
            .map((mk) => ({ mk, rows: mk.models.flatMap((m) => m.docs.filter(docShown).map((d) => ({ m, d }))) }))
            .filter((x) => x.rows.length)
            .map(({ mk, rows }) => (
              <div key={mk.make} className="space-y-4">
                <MakerRibbon make={mk.make} line={`${rows.length} document${rows.length === 1 ? "" : "s"}`} />
                <div className="grid gap-5 xl:grid-cols-2">
                  {rows.map(({ m, d }) => (
                    <DocRow key={d.key} m={m} d={d} />
                  ))}
                </div>
              </div>
            ))}
          {!allDocs.some(({ d }) => docShown(d)) ? (
            <section className={`${GLASS} p-8 text-center text-[15px] ${SOFT}`}>Nothing here right now.</section>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`flex items-center gap-2 text-[14px] ${SOFT}`}>
              <LIcon name="verified" className="text-[18px] text-[#6d4aff]" />
              When you approve, every car of that model uses the numbers.
            </p>
            <button type="button" className={BTN_GLASS} onClick={() => setStatus("all")}>
              <LIcon name="arrow_back" className="text-[18px]" />
              Back to the library
            </button>
          </div>
        </section>
      ) : null}

      {/* The whole library: every maker */}
      {!loading && !query && status === "all" ? (
        library ? (
          <section className="space-y-5" data-testid="mlib-makers">
            <AlphabetBar letters={makerLetters} active={letter} onPick={setLetter} />
            <h3 className={`${HEAD} flex items-center gap-2 text-[22px] font-bold`}>
              All makers <Chip tone="violet">{makers.length} makers</Chip>
            </h3>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {makers.slice(0, makerLimit).map((m) => (
                <MakerTile key={m.make} make={m.make} models={m.models} withDoc={m.models_with_document} covers={m.covers} onOpen={() => setView({ kind: "maker", make: m.make })} />
              ))}
            </div>
            <div className="flex items-center justify-between">
              <p className={`text-[14px] ${SOFT}`}>
                Showing {Math.min(makerLimit, makers.length)} of {makers.length} makers
              </p>
              {makers.length > makerLimit ? (
                <button type="button" className={BTN_GLASS} onClick={() => setMakerLimit((n) => n + 40)}>
                  Show more makers
                  <LIcon name="expand_more" className="text-[18px]" />
                </button>
              ) : null}
            </div>
          </section>
        ) : (
          // An older server has no library route: show the models that have a document, as before.
          shelf.map((mk) => (
            <section key={mk.make} className="space-y-4" data-testid="mlib-shelf">
              <MakerRibbon make={mk.make} line={`${mk.models.length} model${mk.models.length === 1 ? "" : "s"} · ${mk.docCount} document${mk.docCount === 1 ? "" : "s"}`} />
              <div className={`${GLASS} grid grid-cols-1 gap-8 p-6 sm:grid-cols-2 xl:grid-cols-3`}>
                {mk.models.map((m) => (
                  <article key={m.key} className="flex flex-col">
                    <div className="flex justify-center py-2">
                      <FannedStack covers={m.docs.map((d) => coverOf(m, d))} width={140} />
                    </div>
                    <h4 className={`${HEAD} mt-4 text-[17px] font-bold`}>
                      {m.make} {m.model}
                    </h4>
                    {m.periods.length ? (
                      <div className="mt-3">
                        <CoverageBar segments={coverageOf(m.periods, m.docs)} />
                      </div>
                    ) : null}
                    <div className="mt-4">
                      <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "model", model: modelRefOf(m) })}>
                        Open
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))
        )
      ) : null}
      {dialog}
    </LibraryCanvas>
  );
}

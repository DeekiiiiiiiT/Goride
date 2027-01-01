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
import { ChooseFigurePage } from "./ChooseFigurePage";
import { ManualMakerPage } from "./ManualMakerPage";
import { ManualModelPage, fitsText } from "./ManualModelPage";
import { docKindLabel, decideReasonLabel, decideRunName, getDecideDryRun, getDecideRuns, getDecideSettings, getLibrary, listAllModelFamilies, listModelFamilies, replaceAllDrafts, runDecideBatch, runSecondReadBatch, runVersionPages, saveDecideCount, setDecideSettings, undoDecideRun, type DecideDryRun, type DecideRunRow, type LibraryResponse, type ModelFamilyRow } from "./manualsApi";
import { ManualsHealthCard } from "./ManualsHealthCard";
import { ManualQuestions, ManualQuestionsBanner } from "./ManualQuestions";
import { HardToReadList } from "./HardToReadList";
import { setAsideLine } from "./setAsideText";
import { doneText, failedText, progressText, replaceEveryBook, type ReplaceRun } from "./replaceDraftsProgress";
import { dateText } from "./manualsUi";
import { AddManualsDialog } from "./batch/AddManualsDialog";
import { CheckEveryModel } from "./batch/CheckEveryModel";
import type { ModelCheck } from "./batch/modelBookCheck";
import { CoverageBar } from "./library/Coverage";
import { coverageOf, docMatches, docYear, groupLibrary, periodLabel, problemCount, sectionLabel, statusCounts, bookCounts, type LibDoc, type LibModel } from "./library/libraryModel";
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
  | { kind: "questions" }
  | { kind: "maker"; make: string }
  | { kind: "model"; model: ModelRef; bookCars?: ModelCheck | null; back?: View }
  | { kind: "doc"; model: ModelRef; docKey: string; back?: View }
  | { kind: "check"; model: ModelRef; manualId: string; back: View }
  | { kind: "figure"; model: ModelRef; manualId: string; tableId: string; bookTitle: string; back: View };

/** One step up from a view: where the owner came from, else the library (a document: its own model). */
function upOf(view: View): View | null {
  if (view.kind === "list") return null;
  if (view.kind === "check" || view.kind === "figure") return view.back;
  if (view.kind === "doc") return view.back ?? { kind: "model", model: view.model };
  if (view.kind === "model") return view.back ?? { kind: "list" };
  return { kind: "list" };
}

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
  /** A car was added from the upload window: the catalogue list is reloaded. */
  onCatalogChanged?: () => void;
  /** The page's round Back arrow asks this first: it steps up inside Manuals and answers true, or answers false
   *  on the library itself so the arrow leaves Manuals. */
  registerBack?: (stepUp: (() => boolean) | null, down?: boolean) => void;
};

type StatusFilter = "all" | "waiting_check" | "reading" | "checked";
type KindFilter = "all" | "owners_manual" | "schedule" | "navigation";
type MakerSort = "models" | "az" | "documents";

/** One row of the Tools menu. */
const TOOL_ITEM =
  "flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] text-[#1c1a2e] hover:bg-[#f6f2ff] disabled:opacity-60";

/** A small secondary button (show more / less). Looks like a button, never like a link. */
const SMALL_PILL =
  "inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#e4dcff] bg-[#ffffff] px-3 text-[12px] font-semibold text-[#5427e6] hover:bg-[#f6f2ff]";

export function modelRefOf(m: LibModel): ModelRef {
  return { key: m.key, name: [m.make, m.model, m.body].filter(Boolean).join(" "), platformIds: m.families.map((f) => f.platform_id) };
}

/** "Toyota Liteace Van"; a body not recorded is named only beside a sibling body of the same model (BU-ENG-40). */
function sectionTitle(m: LibModel, all: LibModel[]): string {
  const sibling = all.some((x) => x.key !== m.key && x.make === m.make && x.model === m.model && x.body != null);
  return sectionLabel(m, sibling);
}

function coverOf(m: LibModel, d: LibDoc) {
  return {
    make: m.make,
    model: [m.model, m.body].filter(Boolean).join(" "),
    kind: docKindLabel(d.docType),
    year: docYear(d.title, d.run),
  };
}

export function ManualsTab({ token, catalog, rules, categories, canEdit, canApprove, uploadRequest, onCountChanged, onRulesChanged, onCatalogChanged, registerBack }: Props) {
  const [view, setView] = useState<View>({ kind: "list" });
  useEffect(() => {
    if (!registerBack) return;
    registerBack(() => {
      const up = upOf(view);
      if (!up) return false;
      setView(up);
      window.scrollTo({ top: 0 });
      return true;
    }, upOf(view) !== null);
    return () => registerBack(null);
  }, [registerBack, view]);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [searchRows, setSearchRows] = useState<ModelFamilyRow[]>([]);
  const [withManual, setWithManual] = useState<ModelFamilyRow[]>([]);
  const [withoutCount, setWithoutCount] = useState(0);
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [upload, setUpload] = useState<{ platformId: string; name: string } | null | "free">(null);
  /** BU-ENG-66: the stuck book the add dialog was opened for. Its title is shown in the dialog, so the owner adds it again. */
  const [readd, setReadd] = useState<{ title: string; sha256: string | null } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  /** BU-ENG-74: the Manuals home's "Check every model" panel is open. */
  const [checkAll, setCheckAll] = useState(false);
  /** Step E (E-2 / W-14): the "Hard to read" list is open. */
  const [hardToRead, setHardToRead] = useState(false);
  // After a bulk upload: "4 documents added. Roam is reading them now." (S7), until the owner closes it.
  const [added, setAdded] = useState(0);
  /** S1-S5 "Re-check every book's cars": the walk's progress, shown in place (never a pop-up). */
  const [replace, setReplace] = useState<{ busy: boolean; text: string }>({ busy: false, text: "" });
  /** Step E (E-1): the version-page pass's progress and per-book result, shown in place (never a pop-up). */
  const [versionPages, setVersionPages] = useState<{ busy: boolean; text: string }>({ busy: false, text: "" });
  /** 5 Dec tidy-up: Roam's rule and the book tools sit behind one button each, so the library comes first. */
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleHowOpen, setRuleHowOpen] = useState(false);
  const [dryDetailsOpen, setDryDetailsOpen] = useState(false);
  const [pastRunsOpen, setPastRunsOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  useEffect(() => {
    if (!toolsOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element | null)?.closest?.("#mm-tools-menu, [data-testid='mm-tools-open']")) {
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [toolsOpen]);
  /**
   * Step 3 - the decide step (G1 + G7): the switch, the dry run, the walk and the undo. Everything shows in place;
   * nothing waits on a pop-up.
   */
  const [decide, setDecide] = useState<{
    loaded: boolean;
    on: boolean;
    busy: boolean;
    dry: DecideDryRun | null;
    text: string;
    runs: DecideRunRow[];
  }>({ loaded: false, on: false, busy: false, dry: null, text: "", runs: [] });
  const [status, setStatus] = useState<StatusFilter>("all");
  const [kind, setKind] = useState<KindFilter>("all");
  /** R9-4: "Has problems" — only the books the health view flags (it stays on while a status or a kind is chosen). */
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [sort, setSort] = useState<MakerSort>("models");
  const [letter, setLetter] = useState("");
  const [makerLimit, setMakerLimit] = useState(20);

  const loadCounts = useCallback(async () => {
    try {
      const [a, b, lib] = await Promise.all([
        listAllModelFamilies(token, { hasManual: "true" }),
        listModelFamilies(token, { hasManual: "false" }),
        getLibrary(token).catch(() => null),
      ]);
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

  /**
   * S1-S5: the values already stored were placed by the rules of their day, so each book's waiting values are placed
   * again by the current rule — the same `retickDrafts` the engine save runs, 20 books a call. The progress and the
   * result are shown in place under the button, never as a pop-up.
   */
  const recheckEveryBook = async () => {
    if (replace.busy) return;
    let last: ReplaceRun = { books: 0, changed: 0, left: 0, failures: [], batches: 0 };
    setReplace({ busy: true, text: "Re-checking the books…" });
    try {
      const run = await replaceEveryBook(
        (after) => replaceAllDrafts(token, after),
        (progress) => {
          last = progress;
          setReplace({ busy: true, text: progressText(progress) });
        },
      );
      setReplace({ busy: false, text: run.left > 0 ? progressText(run) : doneText(run) });
      setRefreshKey((k) => k + 1);
      onRulesChanged();
    } catch (e: unknown) {
      setReplace({ busy: false, text: failedText(last, e) });
    }
  };

  /**
   * Step E (E-1): read the version pages of the next few books. This is what lets Step D's car adder add a 4WD / manual /
   * turbo version: on live only one book holds version rows, so nothing is added until each book's 型式 page is read.
   * It is paced (a few books a call, never the whole library), costs the same as any other paid page read, and shows
   * per book what it read and what came of it.
   */
  const readVersionPages = async () => {
    if (versionPages.busy) return;
    setVersionPages({ busy: true, text: "Reading the books' version pages…" });
    try {
      const answer = await runVersionPages(token, { books: 3 });
      setVersionPages({ busy: false, text: answer.message ?? "" });
      setRefreshKey((k) => k + 1);
    } catch (e: unknown) {
      setVersionPages({ busy: false, text: e instanceof Error ? e.message : "That didn't work. Please try again." });
    }
  };

  /**
   * Step 3 - the decide step (G1 + G7). The switch and the dry run are read from the server; the dry run is the same
   * question the write path asks, counted only, so it never writes and never pays for a second read. The walk takes
   * the waiting values in batches (like "Re-check every book's cars") and shows its progress in place.
   */
  const refreshDecide = async (): Promise<boolean | null> => {
    try {
      const [settings, runs] = await Promise.all([
        getDecideSettings(token),
        getDecideRuns(token).catch(() => ({ runs: [] as DecideRunRow[] })),
      ]);
      setDecide((d) => ({ ...d, loaded: true, on: settings.auto_approve, runs: runs.runs ?? [] }));
      return settings.auto_approve;
    } catch {
      setDecide((d) => ({ ...d, loaded: true }));
      return null;
    }
  };

  const countDryRun = async () => {
    if (decide.busy) return;
    setDecide((d) => ({ ...d, busy: true, text: "Counting the waiting values…" }));
    try {
      // The server counts about 6,000 values per call; carry on from where it stopped until every value is counted,
      // adding the parts up, so the panel always shows the whole library (R3-05).
      let total: DecideDryRun | null = null;
      let after: string | null = null;
      for (let call = 0; call < 20; call += 1) {
        const part: DecideDryRun = await getDecideDryRun(token, null, after);
        const prev = total as DecideDryRun | null;
        const byCode: Record<string, number> = { ...(prev?.byCode ?? {}) };
        for (const [code, n] of Object.entries(part.byCode ?? {})) byCode[code] = (byCode[code] ?? 0) + n;
        total = {
          ...part,
          rows: (prev?.rows ?? 0) + part.rows,
          approved: (prev?.approved ?? 0) + part.approved,
          secondBook: (prev?.secondBook ?? 0) + part.secondBook,
          catalogue: (prev?.catalogue ?? 0) + part.catalogue,
          secondReadApproved: (prev?.secondReadApproved ?? 0) + part.secondReadApproved,
          // Step D (D-3): a value waiting for its third read is a read of the page too, so it counts on the same line.
          needsSecondRead: (prev?.needsSecondRead ?? 0) + part.needsSecondRead + (part.needsThirdRead ?? 0),
          needsThirdRead: (prev?.needsThirdRead ?? 0) + (part.needsThirdRead ?? 0),
          // The pages behind those reads are counted per call; adding them up can only overstate the estimate, never
          // understate it, which is the safe way round for a cost shown to a person.
          pagesNeedingRead: (prev?.pagesNeedingRead ?? 0) + part.pagesNeedingRead,
          estimatedCostUsd: (prev?.estimatedCostUsd ?? 0) + part.estimatedCostUsd,
          maxBatchMs: Math.max(prev?.maxBatchMs ?? 0, part.maxBatchMs ?? 0),
          waiting: (prev?.waiting ?? 0) + part.waiting,
          // Step 5c item 1: set-aside values are decided, not waiting, and are counted on their own line.
          setAside: (prev?.setAside ?? 0) + (part.setAside ?? 0),
          setAsideOlderEdition: (prev?.setAsideOlderEdition ?? 0) + (part.setAsideOlderEdition ?? 0),
          setAsideDuplicate: (prev?.setAsideDuplicate ?? 0) + (part.setAsideDuplicate ?? 0),
          byCode,
        };
        const shown: DecideDryRun = total;
        setDecide((d) => ({
          ...d,
          dry: shown,
          text: shown.complete ? "" : `Counting… ${shown.rows.toLocaleString("en-US")} done, ${shown.rowsLeft.toLocaleString("en-US")} to go.`,
        }));
        if (part.complete || !part.after || part.after === after || part.rows === 0) break;
        after = part.after;
      }
      const dry = total;
      setDecide((d) => ({
        ...d,
        dry,
        busy: false,
        text: !dry || dry.complete ? "" : `Counted ${dry.rows} waiting values so far; ${dry.rowsLeft} still to count.`,
      }));
      // Step 6 item 3: the finished count is saved, so the health card can name the top reasons without counting
      // again (a full count takes seconds on live; the card must answer at once).
      if (dry?.complete && dry.rows > 0) {
        await saveDecideCount(token, {
          rows: dry.rows,
          would_approve: dry.approved,
          waiting: dry.waiting,
          set_aside: dry.setAside,
          by_code: dry.byCode,
        }).catch(() => undefined);
        setRefreshKey((k) => k + 1);
      }
    } catch (e: unknown) {
      setDecide((d) => ({ ...d, busy: false, text: e instanceof Error ? e.message : "The count could not be made." }));
    }
  };

  const toggleDecide = async () => {
    if (decide.busy || !decide.loaded) return;
    const next = !decide.on;
    setDecide((d) => ({ ...d, busy: true, text: next ? "Turning Roam's rule on…" : "Turning Roam's rule off…" }));
    try {
      const answer = await setDecideSettings(token, next);
      setDecide((d) => ({ ...d, busy: false, on: answer.auto_approve, text: answer.message ?? "" }));
    } catch (e: unknown) {
      setDecide((d) => ({ ...d, busy: false, text: e instanceof Error ? e.message : "The switch could not be saved." }));
    }
  };

  // R3-06: the walk decides a few books per call (3) and the screen leaves the database alone for a few seconds
  // between calls, so the small instance is never handed back-to-back batches again.
  const WALK_PAUSE_MS = 4_000;

  const runEverythingWaiting = async () => {
    if (decide.busy) return;
    let approved = 0;
    let waited = 0;
    let setAside = 0;
    let books = 0;
    let left = 0;
    let needed = 0;
    let done = false;
    let cursor: string | null = null;
    // One run for the whole walk, so its undo button undoes all of it.
    let runId: string | null = null;
    let guard = 0;
    setDecide((d) => ({ ...d, busy: true, text: "Roam is deciding the waiting values…" }));
    try {
      while (!done && guard < 2000) {
        guard += 1;
        const answer = await runDecideBatch(token, cursor, runId);
        runId = answer.run_id ?? runId;
        if (answer.skipped) {
          // Another decide (the worker or a second tab) holds the lock. Nothing was written; wait and ask again.
          setDecide((d) => ({ ...d, text: "Another decide is running; waiting a few seconds…" }));
          await new Promise((r) => setTimeout(r, WALK_PAUSE_MS));
          continue;
        }
        books += answer.books_done ?? 0;
        approved += answer.approved ?? 0;
        waited += answer.waited ?? 0;
        setAside += answer.set_aside ?? 0;
        needed += answer.second_reads_needed ?? 0;
        left = answer.books_left ?? left;
        cursor = answer.next_after ?? null;
        done = answer.done === true || !cursor || left === 0 || (answer.books_done ?? 0) === 0;
        setDecide((d) => ({
          ...d,
          text: `Decided ${books} book${books === 1 ? "" : "s"}: Roam approved ${approved} value${approved === 1 ? "" : "s"} by itself; ${waited} wait for a person` +
            (setAside ? `; ${setAside} set aside (an older edition, or the same lamp printed twice — not waiting)` : "") +
            `; ${left} book${left === 1 ? "" : "s"} still to go.`,
        }));
        if (!done) await new Promise((r) => setTimeout(r, WALK_PAUSE_MS));
      }
      setDecide((d) => ({
        ...d,
        busy: false,
        text: done
          ? `Decided ${books} book${books === 1 ? "" : "s"}: Roam approved ${approved} value${approved === 1 ? "" : "s"} by itself. ${waited} wait for a person` +
            (setAside ? `; ${setAside} set aside (an older edition, or the same lamp printed twice — not waiting)` : "") +
            `; ${needed} need a second read and the worker will read them. Every waiting book has been decided.`
          : `Roam approved ${approved} so far; ${left} book${left === 1 ? "" : "s"} still to go. Press the button again to carry on.`,
      }));
      await refreshDecide();
      setRefreshKey((k) => k + 1);
      onRulesChanged();
    } catch (e: unknown) {
      setDecide((d) => ({ ...d, busy: false, text: e instanceof Error ? e.message : "The walk stopped." }));
    }
  };

  /**
   * Step 4e: "Do the second reads". It walks the books that still hold a value waiting for a second read, a few books
   * a call, the same way the walk does: one run for the whole press (so its Undo undoes all of it), the progress in
   * place, and the server stops by itself when the reader's budget is used up (and says so).
   */
  const runSecondReads = async () => {
    if (decide.busy) return;
    let runId: string | null = null;
    let cursor: string | null = null;
    let done = false;
    let guard = 0;
    let approved = 0;
    let pages = 0;
    let left = 0;
    let needed = 0;
    let stopText = "";
    setDecide((d) => ({ ...d, busy: true, text: "Roam is reading the pages that need a second read…" }));
    try {
      while (!done && guard < 2000) {
        guard += 1;
        const answer = await runSecondReadBatch(token, cursor, runId);
        runId = answer.run_id ?? runId;
        if (answer.skipped) {
          setDecide((d) => ({ ...d, text: "Another decide is running; waiting a few seconds…" }));
          await new Promise((r) => setTimeout(r, WALK_PAUSE_MS));
          continue;
        }
        approved += answer.approved ?? 0;
        pages += answer.pages_read ?? 0;
        left = answer.books_left ?? left;
        needed += answer.second_reads_needed ?? 0;
        cursor = answer.next_after ?? cursor;
        done = answer.done === true;
        if (answer.stopped === "budget") stopText = answer.message ?? "Roam stopped: the budget is used up.";
        setDecide((d) => ({
          ...d,
          text: `Read ${pages} page${pages === 1 ? "" : "s"}: Roam approved ${approved} value${approved === 1 ? "" : "s"} by the second read` +
            (left ? `; ${left} book${left === 1 ? "" : "s"} still to go.` : "."),
        }));
        if (!done) await new Promise((r) => setTimeout(r, 1_000));
      }
      setDecide((d) => ({
        ...d,
        busy: false,
        text: stopText ||
          (done && pages === 0
            ? "Nothing is waiting for a second read. Roam records a book's second reads while it decides the book, so press \"Run on everything waiting\" first if this looks empty."
            : `Read ${pages} page${pages === 1 ? "" : "s"}: Roam approved ${approved} value${approved === 1 ? "" : "s"} by the second read.` +
              (left ? ` ${left} book${left === 1 ? "" : "s"} still to go — press the button again to carry on.` : " Every value that needed a second read has one now.")),
      }));
      await refreshDecide();
      setRefreshKey((k) => k + 1);
      onRulesChanged();
    } catch (e: unknown) {
      setDecide((d) => ({ ...d, busy: false, text: e instanceof Error ? e.message : "The second reads stopped." }));
    }
  };

  const undoRun = async (runId: string) => {
    if (decide.busy) return;
    setDecide((d) => ({ ...d, busy: true, text: "Putting the old values back…" }));
    try {
      const answer = await undoDecideRun(token, runId);
      setDecide((d) => ({ ...d, busy: false, text: answer.message ?? "Undone." }));
      await refreshDecide();
      setRefreshKey((k) => k + 1);
      onRulesChanged();
    } catch (e: unknown) {
      setDecide((d) => ({ ...d, busy: false, text: e instanceof Error ? e.message : "The undo did not work." }));
    }
  };

  // Once, when the panel can be used: read the switch only. 6 Dec: the full count is NEVER started by opening the page
  // (it ran on every open and helped freeze the live database at 00:12 UTC). The health card shows the last saved
  // count; the "Count again" button still counts on purpose.
  useEffect(() => {
    if (!canApprove) return;
    void refreshDecide();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canApprove, token]);

  const shelf = useMemo(() => groupLibrary(withManual), [withManual]);
  const allModels = useMemo(() => shelf.flatMap((mk) => mk.models), [shelf]);
  const allDocs = useMemo(() => allModels.flatMap((m) => m.docs.map((d) => ({ m, d }))), [allModels]);
  const counts = useMemo(() => bookCounts(allDocs.map(({ d }) => d)), [allDocs]);
  // R9-4: how many books the server's health view flags ("Has problems 12").
  const problems = useMemo(() => problemCount(allDocs.map(({ d }) => d)), [allDocs]);
  const searchModels = useMemo(() => groupLibrary(searchRows).flatMap((mk) => mk.models), [searchRows]);

  const docShown = (d: LibDoc) => docMatches(d, { status, kind, problemsOnly });
  /** R9-4: the status list is also the screen for "Has problems" on its own, with no status chosen. */
  const showingList = status !== "all" || problemsOnly;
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

  // `&book=` opens one book straight away: its check when it waits for one, its own page when not.
  const [wanted, setWanted] = useState(() => new URLSearchParams(window.location.search).get("book") ?? "");
  useEffect(() => {
    if (!wanted || !allDocs.length) return;
    const hit = allDocs.find(({ d }) => d.copies.some((c) => c.manual.id === wanted));
    setWanted("");
    const url = new URL(window.location.href);
    url.searchParams.delete("book");
    window.history.replaceState(window.history.state, "", url);
    if (!hit) return;
    const copy = hit.d.copies.find((c) => c.manual.id === wanted);
    if (copy?.manual.status === "waiting_check") setView({ kind: "check", model: modelRefOf(hit.m), manualId: wanted, back: { kind: "list" } });
    else setView({ kind: "doc", model: modelRefOf(hit.m), docKey: hit.d.key, back: { kind: "list" } });
  }, [wanted, allDocs]);

  const dialog = (
    <>
      <AddManualsDialog
        open={upload !== null}
        token={token}
        catalog={catalog}
        preset={upload && upload !== "free" ? upload : null}
        stuck={readd}
        onClose={() => {
          setUpload(null);
          setReadd(null);
        }}
        onDone={(count) => {
          setUpload(null);
          setReadd(null);
          setAdded(count);
          changed();
        }}
        onCatalogChanged={onCatalogChanged}
      />
      {added ? (
        <div
          className="fixed bottom-6 right-6 z-40 flex items-center gap-3 rounded-3xl border border-[#bbf7d0] bg-[#ffffff]/95 py-3 pl-4 pr-3 text-[#1a1837] shadow-[0_20px_40px_-12px_rgba(16,185,129,0.45)] backdrop-blur-xl"
          role="status"
          data-testid="mlib-added-toast"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#dcfce7] text-[#047857]">
            <LIcon name="check" className="text-[22px]" />
          </span>
          <span className="text-[14px]">
            <span className="block font-semibold">
              {added} document{added === 1 ? "" : "s"} added
            </span>
            <span className="block text-[#484556]">Roam is reading {added === 1 ? "it" : "them"} now.</span>
          </span>
          <button
            type="button"
            className={BTN_GLASS}
            onClick={() => {
              setAdded(0);
              setStatus("reading");
              setView({ kind: "list" });
            }}
          >
            See them
            <LIcon name="arrow_forward" className="text-[18px]" />
          </button>
          <button type="button" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[#f6f2ff]" aria-label="Close message" onClick={() => setAdded(0)}>
            <LIcon name="close" className="text-[18px]" />
          </button>
        </div>
      ) : null}
    </>
  );

  const makeOfRef = (ref: ModelRef) => ref.name.split(" ")[0] || "";
  /** The decide panel's small derived text: the wait reasons in plain words, and the runs that can be undone. */
  const decideReasonsText = decide.dry
    ? Object.entries(decide.dry.byCode).sort((a, b) => b[1] - a[1]).map(([code, n]) => `${n} ${decideReasonLabel(code)}`).join(", ")
    : "";
  // Step 5c item 1: set-aside values are decided, counted on their own line, never in "wait".
  const setAsideCountText = decide.dry ? setAsideLine(decide.dry.setAsideOlderEdition, decide.dry.setAsideDuplicate) : null;
  const runsUndo = decide.runs.filter((run) => run.approved > 0 && !run.undone_at).slice(0, 5);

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

  if (view.kind === "questions") {
    return (
      <>
        <LibraryCanvas testId="mlib-questions">
          <ManualQuestions token={token} canAnswer={canApprove} onBack={() => setView({ kind: "list" })} onChanged={changed} />
        </LibraryCanvas>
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
          onOpenModel={(model) => setView({ kind: "model", model, back: view })}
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
          onOpenDoc={(docKey) => setView({ kind: "doc", model: view.model, docKey, back: view })}
          onUpload={(platformId, name) => setUpload({ platformId, name })}
          onChanged={changed}
          bookCarsCheck={view.bookCars ?? null}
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
          onBack={() => setView(upOf(view) ?? { kind: "list" })}
          onOpenCheck={(manualId) => setView({ kind: "check", model: view.model, manualId, back: view })}
          onUpload={(platformId, name) => setUpload({ platformId, name })}
          onChanged={changed}
          onOpenTable={(manualId, tableId, bookTitle) => setView({ kind: "figure", model: view.model, manualId, tableId, bookTitle, back: view })}
        />
        {dialog}
      </>
    );
  }

  if (view.kind === "figure") {
    return (
      <>
        <ChooseFigurePage
          token={token}
          manualId={view.manualId}
          bookTitle={view.bookTitle}
          tableId={view.tableId}
          canDecide={canApprove}
          onBack={() => setView(view.back)}
          onOpenBook={() => setView({ kind: "check", model: view.model, manualId: view.manualId, back: view })}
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
          {d.hasProblems ? (
            <span
              className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-[#ffe4e6] px-3 text-[12px] font-bold text-[#be123c]"
              data-testid="mlib-doc-problems"
              title="Problems Roam found by checking this book against the car catalogue"
            >
              <LIcon name="report_problem" className="text-[15px]" />
              {d.problemCount} problem{d.problemCount === 1 ? "" : "s"}
            </span>
          ) : null}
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
        {d.status === "reading" && d.stuck ? (
          <p className="rounded-2xl bg-[#fff3d6] p-3 text-[13px] font-medium text-[#b45309]" role="alert">
            <LIcon name="error" className="mr-1 align-middle text-[16px]" />
            Upload didn't finish — add the file again.
          </p>
        ) : d.status === "waiting_check" && d.docType !== "navigation" ? (
          <p className="rounded-2xl bg-[#fff3d6] p-3 text-[13px] font-medium text-[#b45309]">
            <LIcon name="auto_awesome" className="mr-1 align-middle text-[16px]" />
            Roam has read it. Check the numbers against the pages, then approve.
          </p>
        ) : d.docType === "navigation" ? (
          <p className="rounded-2xl bg-[#f1f5f9] p-3 text-[13px] font-medium text-[#475569]">
            <LIcon name="explore" className="mr-1 align-middle text-[16px]" />
            A navigation manual: it holds no maintenance values, so there is nothing to check and no car uses it.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {d.status === "waiting_check" && d.docType !== "navigation" ? (
            <button type="button" className={BTN_MAIN} onClick={() => openCheck(m, d, listView)}>
              {d.docType === "owners_manual" ? "Check specs" : "Check numbers"}
              <LIcon name="arrow_forward" className="text-[18px]" />
            </button>
          ) : d.status === "reading" && d.stuck ? (
            <>
              <button
                type="button"
                className={BTN_MAIN}
                onClick={() => {
                  setReadd({ title: d.title, sha256: d.copies[0]?.manual.file_sha256 ?? null });
                  setUpload("free");
                }}
                data-testid="mlib-add-file-again"
              >
                <LIcon name="upload" className="text-[18px]" />
                Add the file again
              </button>
              <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "doc", model: modelRefOf(m), docKey: d.key, back: listView })}>
                See progress
              </button>
            </>
          ) : d.status === "reading" ? (
            <button type="button" className={BTN_GLASS} onClick={() => setView({ kind: "doc", model: modelRefOf(m), docKey: d.key, back: listView })}>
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
    waiting_check: ["Waiting for you", "Roam has read these documents. Check the numbers against the pages, then approve. A value set aside (an older edition, or the same lamp printed twice) does not wait for you."],
    reading: ["Being read", "Roam is reading these documents now. You can leave the page; it carries on. A file whose upload didn't finish says so, with a button to add it again."],
    checked: ["Checked", "Roam has decided every value: the cars use the figures, and a value an older edition gave is kept in the book as evidence."],
  };

  /** A tile picks its status; the same tile again goes back to everything. Leaves "Cars the books print". */
  const pickStatus = (next: Exclude<StatusFilter, "all">) => {
    setStatus(!checkAll && status === next ? "all" : next);
    setCheckAll(false);
  };
  const tileClass = (active: boolean, bg: string) =>
    `flex min-h-[44px] min-w-0 items-center gap-3 rounded-2xl p-3 text-left transition ${bg} ${
      active ? "ring-2 ring-[#6d4aff] ring-offset-2" : "hover:brightness-[0.98]"
    }`;

  return (
    <LibraryCanvas testId="mm-manuals-tab">
      {/* Header, how full the library is, and the four counts — one panel */}
      <section className={`${GLASS} relative overflow-hidden px-6 py-5`} data-testid="mlib-fill">
        <div className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-48 rounded-full bg-gradient-to-br from-[#6d4aff]/20 to-[#ff5fa2]/25 blur-2xl" />
        <div className="relative z-10 flex items-center justify-between gap-6">
        <div className="min-w-0">
          <h1 className={`${HEAD} text-[26px] font-extrabold leading-tight tracking-tight`}>Your car library</h1>
          <p className={`mt-1 text-[14px] ${SOFT}`}>
            Every car maker and model in your catalogue. Add an owner&apos;s manual or maintenance note once, and every car of that model uses it.
          </p>
          {canApprove ? (
            <button
              type="button"
              className={`${BTN_GLASS} mt-3 min-h-[44px]`}
              aria-expanded={ruleOpen}
              aria-controls="mm-decide-panel"
              onClick={() => setRuleOpen((o) => !o)}
              data-testid="mm-rule-open"
            >
              <LIcon name="auto_awesome" className="text-[18px] text-[#6d4aff]" fill />
              Roam&apos;s rule
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  decide.on ? "bg-[#dcfce7] text-[#15803d]" : "bg-[#f1f5f9] text-[#475569]"
                }`}
              >
                {decide.loaded ? (decide.on ? "On" : "Off") : "…"}
              </span>
              <LIcon name={ruleOpen ? "expand_less" : "expand_more"} className="text-[18px]" />
            </button>
          ) : null}
        </div>
        {/* A small bookshelf: skinny upright books, a few gaps still waiting for a document */}
        <div className="hidden w-[210px] shrink-0 rounded-xl bg-[#ffffff]/60 px-3 pt-3 shadow-sm md:block" aria-hidden="true">
          <div className="flex items-end justify-between border-b-[3px] border-[#d8cffd]">
            {(
              [
                ["#ff5f6d", 40], ["#4776e6", 48], ["#11998e", 36], ["", 42], ["#ff5fa2", 46], ["#ffc371", 34],
                ["#8e54e9", 44], ["", 38], ["#38bdf8", 48], ["#ff5f6d", 36], ["#11998e", 42], ["", 46],
              ] as const
            ).map(([c, h], i) => (
              <span
                key={i}
                className={`relative w-3 rounded-t-[3px] ${c ? "" : "border border-b-0 border-dashed border-[#c4b5fd] bg-[#faf5ff]"}`}
                style={{ height: h, ...(c ? { backgroundImage: `linear-gradient(180deg, ${c}, ${c}bb)` } : {}) }}
              >
                {c ? <span className="absolute inset-x-0 top-[22%] h-[3px] bg-[#ffffff]/70" /> : null}
              </span>
            ))}
          </div>
        </div>
        </div>

        <div className="relative z-10 mt-5 border-t border-[#ede9fe] pt-5">
        {totals ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className={`${HEAD} flex items-center gap-2 text-[18px] font-bold`}>
                <LIcon name="local_library" className="text-[22px] text-[#6d4aff]" fill />
                {totals.models_with_document} of {totals.models.toLocaleString("en-US")} models have a document
              </p>
              <div className={`flex flex-wrap gap-4 text-[13px] font-semibold ${SOFT}`}>
                <span>{totals.makers} makers</span>
                <span>{totals.models.toLocaleString("en-US")} models</span>
              </div>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full border border-dashed border-[#c4b5fd] bg-[#faf5ff]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#6d4aff] to-[#a855f7]"
                style={{ width: `${Math.max(1, (totals.models_with_document / Math.max(1, totals.models)) * 100)}%` }}
              />
            </div>
          </>
        ) : null}

        {/* The tiles ARE the status filters (5 Dec): click one to list those books, click it again for everything. */}
        <div
          className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${counts.reading ? "lg:grid-cols-4" : "lg:grid-cols-3"} ${totals ? "mt-4" : ""}`}
          data-testid="mlib-stats"
        >
          <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-[#faf5ff] p-3">
            <IconBlob icon="menu_book" from="#6d4aff" to="#8127cf" />
            <div className="min-w-0">
              <p className={`${HEAD} text-[16px] font-extrabold`}>
                {totals?.models_with_document ?? allModels.length} model{(totals?.models_with_document ?? allModels.length) === 1 ? "" : "s"} <span className={`text-[13px] font-semibold ${SOFT}`}>with a document</span>
              </p>
              <p className={`truncate text-[12px] ${SOFT}`}>{allModels.map((m) => sectionTitle(m, allModels)).join(", ") || "None yet"}</p>
            </div>
          </div>
          {counts.reading ? (
            <button
              type="button"
              aria-pressed={!checkAll && status === "reading"}
              className={tileClass(!checkAll && status === "reading", "bg-[#faf5ff]")}
              onClick={() => pickStatus("reading")}
              data-testid="mlib-tile-reading"
            >
              <IconBlob icon="sync" from="#3b82f6" to="#6366f1" spin />
              <div className="min-w-0">
                <p className={`${HEAD} text-[16px] font-extrabold`}>{counts.reading} being read</p>
                <p className={`truncate text-[12px] ${SOFT}`}>{reading ? reading.d.title : "Roam is reading"}</p>
              </div>
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={!checkAll && status === "waiting_check"}
            className={tileClass(!checkAll && status === "waiting_check", counts.waiting_check ? "bg-[#fff3d6]" : "bg-[#faf5ff]")}
            onClick={() => pickStatus("waiting_check")}
            data-testid="mlib-tile-waiting"
          >
            <IconBlob icon="priority_high" from="#ffb020" to="#f59e0b" />
            <div className="min-w-0 flex-1">
              <p className={`${HEAD} text-[16px] font-extrabold`}>{counts.waiting_check} waiting for you</p>
              <p className={`truncate text-[12px] ${SOFT}`}>Check the numbers and approve</p>
            </div>
          </button>
          <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-[#faf5ff] p-3">
            <IconBlob icon="verified_user" from="#a855f7" to="#c084fc" />
            <div className="min-w-0">
              <p className={`${HEAD} text-[16px] font-extrabold`}>{(totals ? Math.max(0, totals.models - totals.models_with_document) : withoutCount).toLocaleString("en-US")} on Roam policy</p>
              <p className={`truncate text-[12px] ${SOFT}`}>No document yet. Roam&apos;s own rule is used.</p>
            </div>
          </div>
        </div>
        </div>
      </section>

      {/* Step 6 item 3: ONE health card, above Roam's rule. Green when nothing needs the owner; otherwise one line per
          problem, each with a button that opens the place to fix it. Every number comes from mm_health. */}
      <ManualQuestionsBanner token={token} refreshKey={refreshKey} onOpen={() => setView({ kind: "questions" })} />
      <ManualsHealthCard
        token={token}
        refreshKey={refreshKey}
        canApprove={canApprove}
        decideOn={decide.on}
        onShowWaiting={() => {
          setStatus("waiting_check");
          setView({ kind: "list" });
        }}
        onShowReading={() => {
          setStatus("reading");
          setView({ kind: "list" });
        }}
        onRunEverything={() => {
          setRuleOpen(true);
          void runEverythingWaiting();
        }}
        onOpenBook={(manualId) => {
          const hit = allDocs.find(({ d }) => d.copies.some((c) => c.manual.id === manualId));
          if (hit) setView({ kind: "doc", model: modelRefOf(hit.m), docKey: hit.d.key, back: listView });
          else setStatus("reading");
        }}
        onShowStalled={() => {
          document.querySelector('[data-testid="mlib-stalled-cars"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        onSeeRule={() => {
          setRuleOpen(true);
          window.setTimeout(() => {
            document.querySelector('[data-testid="mm-decide-panel"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 0);
        }}
      />

      {/* Step 3: Roam's own rule - the switch, what it would approve, the walk and the undo. No pop-ups.
          5 Dec: it opens from the "Roam's rule" button at the top, so the library comes first. */}
      {canApprove && ruleOpen ? (
        <section id="mm-decide-panel" className={`${GLASS_SOFT} space-y-4 p-5`} data-testid="mm-decide-panel">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className={`${HEAD} flex items-center gap-2 text-[18px] font-bold`}>
                <LIcon name="auto_awesome" className="text-[20px] text-[#6d4aff]" fill />
                Roam&apos;s rule
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <p className={`text-[13px] ${SOFT}`}>The maker&apos;s book is the truth. Roam approves a waiting value only when it is proved.</p>
                <button
                  type="button"
                  className={SMALL_PILL}
                  aria-expanded={ruleHowOpen}
                  onClick={() => setRuleHowOpen((o) => !o)}
                  data-testid="mm-decide-how"
                >
                  {ruleHowOpen ? "Hide how it works" : "How it works"}
                </button>
              </div>
              {ruleHowOpen ? (
                <p className={`mt-2 max-w-2xl text-[13px] ${SOFT}`}>
                  Roam puts a waiting value live by itself when another book prints the same figure for the same car,
                  the catalogue already holds it, or a second reader reads the same page the same way. Roam&apos;s own
                  normal range never overrules the book: it only points a person at an unusual figure. Everything else
                  stays on the check screen with its reason.
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className={`${decide.on ? BTN_MAIN : BTN_GLASS} min-h-[44px]`}
              aria-pressed={decide.on}
              disabled={decide.busy || !decide.loaded}
              onClick={() => void toggleDecide()}
              data-testid="mm-decide-switch"
            >
              <LIcon name={decide.on ? "toggle_on" : "toggle_off"} className="text-[20px]" />
              {decide.on ? "On — Roam may approve proved values" : "Off — every value waits for a person"}
            </button>
          </div>

          {decide.dry ? (
            <div className="rounded-2xl bg-[#f6f2ff] px-4 py-3 text-[14px] text-[#484556]" data-testid="mm-decide-dry-run">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2" data-testid="mm-decide-summary">
                <span>
                  <b className="text-[18px] text-[#5427e6]">{decide.dry.approved.toLocaleString("en-US")}</b> Roam would approve
                </span>
                <span>
                  <b className="text-[18px]">{decide.dry.waiting.toLocaleString("en-US")}</b> wait for a person
                </span>
                {decide.dry.needsSecondRead ? (
                  <span>
                    <b className="text-[18px]">{decide.dry.needsSecondRead.toLocaleString("en-US")}</b> need a second read
                  </span>
                ) : null}
                <button
                  type="button"
                  className={SMALL_PILL}
                  aria-expanded={dryDetailsOpen}
                  onClick={() => setDryDetailsOpen((o) => !o)}
                  data-testid="mm-decide-details"
                >
                  {dryDetailsOpen ? "Hide details" : "Show details"}
                </button>
              </div>
              {dryDetailsOpen ? (
                <div className="mt-3 space-y-1 border-t border-[#e4dcff] pt-3 text-[13px]">
                  <p>
                    Approve: second book {decide.dry.secondBook.toLocaleString("en-US")}, catalogue{" "}
                    {decide.dry.catalogue.toLocaleString("en-US")}, second read{" "}
                    {decide.dry.secondReadApproved.toLocaleString("en-US")}.
                  </p>
                  {decideReasonsText ? <p>Wait: {decideReasonsText}.</p> : null}
                  {decide.dry.pagesNeedingRead ? (
                    <p>
                      Second read: {decide.dry.pagesNeedingRead.toLocaleString("en-US")} page
                      {decide.dry.pagesNeedingRead === 1 ? "" : "s"}, about ${decide.dry.estimatedCostUsd.toFixed(2)}.
                    </p>
                  ) : null}
                  {/* Step 5c item 1: set aside is not waiting. Its own line, in plain words; the book screen names both books. */}
                  {setAsideCountText ? <p data-testid="mm-decide-set-aside">{setAsideCountText}</p> : null}
                  <p className={`text-[12px] ${SOFT}`}>
                    Counted on {decide.dry.rows.toLocaleString("en-US")} value
                    {decide.dry.rows === 1 ? "" : "s"}
                    {decide.dry.complete ? "" : ` — ${decide.dry.rowsLeft.toLocaleString("en-US")} still to count`}. The
                    count writes nothing and pays for no second read.
                    {decide.dry.maxBatchMs
                      ? ` Slowest batch ${(decide.dry.maxBatchMs / 1000).toFixed(1)} s (must stay under 20 s).`
                      : ""}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`${BTN_GLASS} min-h-[44px]`}
              disabled={decide.busy}
              onClick={() => void countDryRun()}
              data-testid="mm-decide-count"
            >
              <LIcon name="calculate" className="text-[18px]" />
              {decide.dry ? "Count again" : "See what Roam would approve"}
            </button>
            {decide.on ? (
              <button
                type="button"
                className={`${BTN_MAIN} min-h-[44px]`}
                disabled={decide.busy}
                onClick={() => void runEverythingWaiting()}
                data-testid="mm-decide-run-everything"
              >
                <LIcon name="play_arrow" className="text-[18px]" />
                Run on everything waiting
              </button>
            ) : null}
          </div>

          {runsUndo.length ? (
            <div className="space-y-2" data-testid="mm-decide-runs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>
                  {pastRunsOpen ? "Rule approvals from a run" : "Latest run"}
                </p>
                {runsUndo.length > 1 ? (
                  <button
                    type="button"
                    className={SMALL_PILL}
                    aria-expanded={pastRunsOpen}
                    onClick={() => setPastRunsOpen((o) => !o)}
                    data-testid="mm-decide-past-runs"
                  >
                    {pastRunsOpen ? "Hide past runs" : `Past runs (${runsUndo.length - 1})`}
                  </button>
                ) : null}
              </div>
              <ul className="space-y-2">
                {(pastRunsOpen ? runsUndo : runsUndo.slice(0, 1)).map((run) => (
                  <li
                    key={run.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#ffffff]/80 px-4 py-3 text-[13px]"
                  >
                    <span>
                      <b>{decideRunName(run)}</b> · {run.approved} approved · {run.waited} wait
                      {run.set_aside ? ` · ${run.set_aside} set aside (not waiting)` : ""}
                      {run.stopped ? ` · stopped: ${run.stopped}` : ""}
                    </span>
                    <button
                      type="button"
                      className={`${BTN_GLASS} min-h-[44px]`}
                      disabled={decide.busy}
                      onClick={() => void undoRun(run.id)}
                      data-testid="mm-decide-undo"
                    >
                      <LIcon name="undo" className="text-[18px]" />
                      Undo this run
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* A run's progress stays in sight even with Roam's rule closed (no pop-ups). */}
      {canApprove && decide.text ? (
        <p
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-[#fff3d6] px-4 py-3 text-[13px] text-[#b45309]"
          data-testid="mm-decide-progress"
        >
          {decide.text}
        </p>
      ) : null}

      {/* A car the worker could not match to its books after 5 tries (BU-ENG-16): shown here, on the library. */}
      {(library?.stalled_cars?.length ?? 0) > 0 ? (
        <section className="rounded-2xl border border-[#fecaca] bg-[#fef2f2] p-4" data-testid="mlib-stalled-cars">
          <p className={`${HEAD} flex items-center gap-2 text-[15px] font-bold text-[#b91c1c]`}>
            <LIcon name="error" className="text-[20px]" fill />
            {library?.stalled_cars?.length} car{library?.stalled_cars?.length === 1 ? "" : "s"} could not be matched to its books
          </p>
          <ul className="mt-2 space-y-1">
            {(library?.stalled_cars ?? []).map((c) => (
              <li key={c.car_id} className="text-[13px] text-[#7f1d1d]">
                <span className="font-semibold">{c.label}</span>
                {c.last_error ? ` — ${c.last_error}` : ""}
                <span className={SOFT}> · {c.attempts} tries</span>
              </li>
            ))}
          </ul>
          <p className={`mt-2 text-[12px] ${SOFT}`}>
            Roam tries again as soon as the car is edited in the catalogue. Nothing on the books changed.
          </p>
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
                // Waiting and Reading are the tiles above (5 Dec): one place each, not two.
                ["all", "All", null],
                ["checked", "Checked", counts.checked],
              ] as Array<[StatusFilter, string, number | null]>
            ).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={!checkAll && status === k}
                className={`min-h-[40px] rounded-full px-4 text-[13px] font-semibold transition ${
                  !checkAll && status === k ? "bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[0_6px_16px_-4px_rgba(109,74,255,0.5)]" : "bg-[#ffffff]/80 text-[#484556] hover:bg-[#ffffff]"
                }`}
                onClick={() => {
                  setStatus(k);
                  setCheckAll(false);
                }}
              >
                {label}
                {n != null ? ` ${n}` : ""}
              </button>
            ))}
            {/* R9-4: what Roam found when it checked every book against the car catalogue. */}
            <button
              type="button"
              aria-pressed={!checkAll && problemsOnly}
              data-testid="mm-has-problems-filter"
              title="Books with a value on a car the book does not cover, or a word Roam has no word for"
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition ${
                !checkAll && problemsOnly
                  ? "bg-gradient-to-r from-[#e11d48] to-[#f97316] text-[#ffffff] shadow-[0_6px_16px_-4px_rgba(225,29,72,0.5)]"
                  : "bg-[#ffffff]/80 text-[#484556] hover:bg-[#ffffff]"
              }`}
              onClick={() => {
                setProblemsOnly((on) => !on);
                setCheckAll(false);
              }}
            >
              <LIcon name="report_problem" className="text-[18px]" />
              Has problems{problems ? ` ${problems}` : ""}
            </button>
            {/* Step E (E-2 / W-14): the values every read of the page still disagrees on, grouped by book. */}
            <button
              type="button"
              aria-pressed={hardToRead}
              data-testid="mm-hard-to-read-open"
              title="Values the page was read three times for, and the answers still differ: only a person can settle them"
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition ${
                hardToRead
                  ? "bg-gradient-to-r from-[#b45309] to-[#f59e0b] text-[#ffffff] shadow-[0_6px_16px_-4px_rgba(180,83,9,0.5)]"
                  : "bg-[#ffffff]/80 text-[#484556] hover:bg-[#ffffff]"
              }`}
              onClick={() => {
                setHardToRead((on) => !on);
                setCheckAll(false);
              }}
            >
              <LIcon name="visibility_off" className="text-[18px]" />
              Hard to read
            </button>
          </div>
          {canEdit ? (
            <div className="relative flex flex-wrap gap-2">
              <button
                type="button"
                className={`${BTN_GLASS} min-h-[44px]`}
                aria-expanded={toolsOpen}
                aria-controls="mm-tools-menu"
                onClick={() => setToolsOpen((o) => !o)}
                data-testid="mm-tools-open"
              >
                <LIcon name="build" className="text-[18px]" />
                Tools
                <LIcon name={toolsOpen ? "expand_less" : "expand_more"} className="text-[18px]" />
              </button>
              <button type="button" className={BTN_MAIN} onClick={() => setUpload("free")}>
                <LIcon name="add" className="text-[18px]" />
                Add a document
              </button>
              {toolsOpen ? (
                // Jobs you run on the whole library (not filters). In-page menu, never a browser pop-up.
                <div
                  id="mm-tools-menu"
                  role="menu"
                  className="absolute right-0 top-full z-20 mt-2 w-[320px] space-y-1 rounded-2xl border border-[#e4dcff] bg-[#ffffff] p-2 shadow-[0_16px_40px_-12px_rgba(76,29,149,0.35)]"
                  data-testid="mm-tools-menu"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className={TOOL_ITEM}
                    onClick={() => {
                      setCheckAll(true);
                      setToolsOpen(false);
                    }}
                    data-testid="mm-check-every-model-open"
                  >
                    <LIcon name="directions_car" className="text-[18px] text-[#6d4aff]" />
                    <span>
                      <span className="block font-semibold">Cars the books print</span>
                      <span className={`block text-[12px] ${SOFT}`}>Every car each book covers</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={TOOL_ITEM}
                    disabled={replace.busy}
                    onClick={() => {
                      setToolsOpen(false);
                      void recheckEveryBook();
                    }}
                    data-testid="mm-recheck-every-book"
                  >
                    <LIcon name="published_with_changes" className="text-[18px] text-[#6d4aff]" />
                    <span>
                      <span className="block font-semibold">{replace.busy ? "Re-checking…" : "Re-check every book's cars"}</span>
                      <span className={`block text-[12px] ${SOFT}`}>Place every book&apos;s values again by today&apos;s rule</span>
                    </span>
                  </button>
                  {canApprove && decide.on ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={TOOL_ITEM}
                      disabled={versionPages.busy}
                      onClick={() => {
                        setToolsOpen(false);
                        void readVersionPages();
                      }}
                      data-testid="mm-version-pages-run"
                    >
                      <LIcon name="rule" className="text-[18px] text-[#6d4aff]" />
                      <span>
                        <span className="block font-semibold">
                          {versionPages.busy ? "Reading version pages…" : "Read the books' version pages"}
                        </span>
                        <span className={`block text-[12px] ${SOFT}`}>
                          A few books a call, so a 4WD / manual car can be added from the book&apos;s own table
                        </span>
                      </span>
                    </button>
                  ) : null}
                  {canApprove && decide.on ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={TOOL_ITEM}
                      disabled={decide.busy}
                      onClick={() => {
                        setToolsOpen(false);
                        void runSecondReads();
                      }}
                      data-testid="mm-decide-second-reads"
                    >
                      <LIcon name="menu_book" className="text-[18px] text-[#6d4aff]" />
                      <span>
                        <span className="block font-semibold">Do the second reads</span>
                        <span className={`block text-[12px] ${SOFT}`}>Read single-book pages again with the other reader</span>
                      </span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-full bg-[#f0ebff] p-1" role="group" aria-label="Kind">
            {(
              [
                ["all", "All kinds"],
                ["owners_manual", "Owner's manuals"],
                ["schedule", "Maintenance notes"],
                ["navigation", "Navigation manuals"],
              ] as Array<[KindFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={!checkAll && kind === k}
                className={`min-h-[36px] rounded-full px-3 text-[12px] font-semibold ${!checkAll && kind === k ? "bg-[#ffffff] text-[#5427e6] shadow-sm" : "text-[#484556]"}`}
                onClick={() => {
                  setKind(k);
                  setCheckAll(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {checkAll && canEdit ? (
            // Opened from Tools: say what is showing, with a clear way back.
            <button
              type="button"
              className="flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#ffffff] px-3 text-[12px] font-semibold text-[#5427e6] shadow-sm hover:bg-[#f6f2ff]"
              onClick={() => setCheckAll(false)}
              data-testid="mm-check-every-model-close"
            >
              <LIcon name="directions_car" className="text-[16px]" />
              Showing: cars the books print
              <LIcon name="close" className="text-[16px]" />
            </button>
          ) : null}
          {!showingList && !query && !checkAll ? (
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

      {replace.text ? (
        <p
          className="rounded-2xl bg-[#f6f2ff] px-4 py-3 text-[13px] text-[#484556]"
          role="status"
          aria-live="polite"
          data-testid="mm-recheck-every-book-progress"
        >
          {replace.text}
        </p>
      ) : null}

      {/* Step E (E-1): what the version-page pass read and what came of it, book by book. */}
      {versionPages.text ? (
        <p
          className="rounded-2xl bg-[#f6f2ff] px-4 py-3 text-[13px] text-[#484556]"
          role="status"
          aria-live="polite"
          data-testid="mm-version-pages-result"
        >
          {versionPages.text}
        </p>
      ) : null}

      {checkAll && canEdit ? (
        <CheckEveryModel token={token} models={allModels} onOpen={(m, check) => setView({ kind: "model", model: modelRefOf(m), bookCars: check })} />
      ) : null}

      {/* Step E (E-2 / W-14): "Hard to read" — the values whose reads still differ, grouped by book. Opening one goes
          to that book's own check screen (the same row view), with every read beside the page picture. */}
      {hardToRead ? (
        <HardToReadList
          token={token}
          onClose={() => setHardToRead(false)}
          onOpenBook={(book) => {
            setHardToRead(false);
            // The book's own family comes with the row, so the check screen opens even when this library page has not
            // loaded that model yet. Its name is the one the row printed (the book's title as a last resort).
            const name = [book.make, book.model].filter(Boolean).join(" ") || book.title;
            setView({
              kind: "check",
              model: { key: book.manual_id, name, platformIds: book.platform_id ? [book.platform_id] : [] },
              manualId: book.manual_id,
              back: { kind: "list" },
            });
          }}
        />
      ) : null}

      {error ? <p className="rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#b45309]">{error}</p> : null}
      {loading ? <p className={`text-[14px] ${SOFT}`}>Loading the library…</p> : null}

      {/* Search: makers and models */}
      {!loading && !hardToRead && query && !(checkAll && canEdit) ? (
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
                        {sectionTitle(m, searchModels)}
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

      {/* Status lists: documents to act on, grouped by maker — and R9-4's "Has problems" list */}
      {!loading && !hardToRead && !query && showingList && !(checkAll && canEdit) ? (
        <section className="space-y-6" data-testid="mlib-status-list">
          <div>
            <h2 className={`${HEAD} text-[40px] font-extrabold tracking-tight`}>
              {status !== "all" ? STATUS_TITLE[status][0] : "Books with problems"}
            </h2>
            <p className={`text-[15px] ${SOFT}`}>
              {status !== "all"
                ? STATUS_TITLE[status][1]
                : "Checked against the car catalogue right now: a value on a car the book does not cover, or a word Roam has no word for."}
            </p>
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
            <section className={`${GLASS} p-8 text-center text-[15px] ${SOFT}`}>
              {problemsOnly && status === "all" ? "No book has a problem right now." : "Nothing here right now."}
            </section>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`flex items-center gap-2 text-[14px] ${SOFT}`}>
              <LIcon name="verified" className="text-[18px] text-[#6d4aff]" />
              When you approve, every car of that model uses the numbers.
            </p>
            <button
              type="button"
              className={BTN_GLASS}
              onClick={() => {
                setStatus("all");
                setProblemsOnly(false);
              }}
            >
              <LIcon name="arrow_back" className="text-[18px]" />
              Back to the library
            </button>
          </div>
        </section>
      ) : null}

      {/* The whole library: every maker */}
      {!loading && !hardToRead && !query && !showingList && !(checkAll && canEdit) ? (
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
                      {sectionTitle(m, mk.models)}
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

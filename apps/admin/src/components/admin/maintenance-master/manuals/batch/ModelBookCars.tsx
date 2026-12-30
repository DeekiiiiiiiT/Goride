/**
 * BU-ENG-74 (S5–S6) — "Check this model's books for cars" on a model page: the model's stored books are read in the
 * browser one at a time, then shown as one "Cars these books print" panel. Added to the existing page; nothing else on
 * it changes.
 */
import { useEffect, useRef, useState } from "react";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { createVehicleCatalog, listVehicleCatalog } from "../../../../../services/vehicleCatalogService";
import { applyBookCars, getLibrary, getManualPagePdf, liveToken } from "../manualsApi";
import { openPdfBytes, readPagesText } from "../pdfTools";
import { BTN_GLASS, LIcon } from "../library/libraryUi";
import { BookCarsPanel, type BookCarsState } from "./BookCarsPanel";
import { addBookCars } from "./bookCarsApply";
import { checkModelBooks, type ModelCheck, type StoredBook } from "./modelBookCheck";
import { cachedPageText, savePageText } from "./pageTextCache";

/** One stored page's text: its one-page PDF as bytes from fleet-ops, read with pdf.js. */
export async function readStoredPage(token: string, manualId: string, page: number): Promise<string> {
  // A page read once is kept in this browser: a second check reads it from here, not from the server.
  const kept = await cachedPageText(manualId, page);
  if (kept != null) return kept;
  const doc = await openPdfBytes(await getManualPagePdf(token, manualId, page));
  try {
    const text = (await readPagesText(doc, [1]))[0]?.text ?? "";
    // An empty page is not kept: a page that came back blank is read again next time.
    if (text) void savePageText(manualId, page, text);
    return text;
  } finally {
    void doc.loadingTask.destroy();
  }
}

/** The make's catalogue cars, full rows (engine, gearbox, market …). */
export async function makeCatalogue(token: string, make: string | null): Promise<VehicleCatalogRecord[]> {
  const { items } = await listVehicleCatalog(await liveToken(token));
  const want = String(make ?? "").trim().toLowerCase();
  return (items ?? []).filter((car) => String(car.make ?? "").trim().toLowerCase() === want);
}

/** 74-25: the 型式 codes every book of the make has saved (null = the server did not say: removals are listed as before). */
export async function makeSavedCodes(token: string, make: string | null): Promise<string[] | null> {
  if (!make) return null;
  return getLibrary(token, make)
    .then((r) => r.saved_codes ?? null)
    .catch(() => null);
}

export function ModelBookCars({
  token,
  make,
  books,
  initial,
  onChanged,
  onAdded,
  showButton = true,
  runAsk = false,
  onRunTaken,
  onProgress,
}: {
  token: string;
  make: string | null;
  books: StoredBook[];
  /** A check already finished from the Manuals home (S7 → Open): shown without a second read. */
  initial?: ModelCheck | null;
  onChanged?: () => void;
  /** 74-23: Add these cars finished — the Manuals home card stops showing the old count. */
  onAdded?: () => void;
  /** 74-28: false when the page shows the check button itself (the model page header). */
  showButton?: boolean;
  /** 74-28: the page's button was pressed: start a check, then call onRunTaken. */
  runAsk?: boolean;
  onRunTaken?: () => void;
  /** 74-28: "Reading 2 of 5…" while a check runs, null when it is not running (for the page's button). */
  onProgress?: (text: string | null) => void;
}) {
  const [check, setCheck] = useState<ModelCheck | null>(initial ?? null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [state, setState] = useState<BookCarsState>({ step: "ready" });
  const running = useRef(false);

  const run = async () => {
    if (running.current || !books.length) return;
    running.current = true;
    setCheck(null);
    setState({ step: "reading", note: `Reading book 1 of ${books.length}…` });
    setProgress({ done: 0, total: books.length });
    try {
      const [catalog, savedCodes] = await Promise.all([makeCatalogue(token, make), makeSavedCodes(token, make)]);
      const result = await checkModelBooks(books, catalog, {
        savedCodes,
        readPage: (id, page) => readStoredPage(token, id, page),
        onBook: (done, total) => {
          setProgress({ done, total });
          if (done < total) setState({ step: "reading", note: `Reading book ${done + 1} of ${total}…` });
        },
      });
      setCheck(result);
      setState({ step: "ready" });
    } catch (e: unknown) {
      setState({ step: "error", message: e instanceof Error ? e.message.replace(/\.$/, "") : "the books could not be read" });
    } finally {
      running.current = false;
      setProgress(null);
    }
  };

  const add = async () => {
    if (!check || state.step === "busy") return;
    setState({ step: "busy" });
    try {
      const outcome = await addBookCars(
        check.list,
        { books: check.bookCodes, reason: `Cars these books print: ${make ?? ""} (${books.length} books)` },
        { createCar: async (payload) => createVehicleCatalog(await liveToken(token), payload), apply: (body) => applyBookCars(token, body) },
      );
      setState({ step: "done", outcome });
      onAdded?.();
      onChanged?.();
    } catch (e: unknown) {
      setState({ step: "error", message: e instanceof Error ? e.message.replace(/\.$/, "") : "the server did not answer" });
    }
  };

  const reading = state.step === "reading";
  const progressText = reading && progress ? `Reading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : reading ? "Reading…" : null;
  useEffect(() => {
    if (!runAsk) return;
    onRunTaken?.();
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runAsk]);
  useEffect(() => {
    onProgress?.(progressText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressText]);
  return (
    <div className="space-y-4" data-testid="mm-model-book-cars">
      {showButton ? (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_GLASS} onClick={() => void run()} disabled={reading || !books.length} aria-busy={reading} data-testid="mm-model-book-cars-check">
          <LIcon name={reading ? "progress_activity" : "directions_car"} className={`text-[18px] ${reading ? "animate-spin" : ""}`} />
          {reading && progress ? `Reading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : "Check this model's books for cars"}
        </button>
        {!books.length ? <p className="text-[14px] text-[#484556]">This model has no stored book to read yet.</p> : null}
      </div>
      ) : null}
      {reading || check || state.step === "error" ? (
        <BookCarsPanel
          list={check?.list ?? null}
          state={state.step === "error" && !check ? { step: "error", message: state.message } : state}
          title="Cars these books print"
          books={books.length}
          onAdd={() => (check ? void add() : void run())}
        />
      ) : null}
    </div>
  );
}

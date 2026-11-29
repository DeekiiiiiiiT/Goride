/**
 * Add car documents — many PDFs at once (docs/manuals-bulk-upload-audit.md, Stitch: docs/stitch/manuals-bulk-upload-dominion).
 *
 * S1 choose → rows read 3 at a time (S2) → one check list (S3, S4 open row, S8 preset, S9 reader off, S10 nothing
 * ready) → upload 2 at a time (S5) → summary (S6). The rows and their rules live in rowStatus / readQueue /
 * uploadQueue; this file only draws them and wires the real PDF reader and server calls in.
 */
import { useEffect, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { createVehicleCatalog, listVehicleCatalog } from "../../../../../services/vehicleCatalogService";
import { VehicleCatalogEditDialog, emptyForm, toCreatePayload, type CatalogCreateExtras, type FormState } from "../../../vehicle-catalog/VehicleCatalogEditDialog";
import {
  ApiError,
  getCarScope,
  MARKETS,
  manualCountry,
  manualsOnFile,
  uploadManual,
  type IdentifyResult,
  type Market,
} from "../manualsApi";
import { buildUploadStart, identifyPdf } from "../identifyFile";
import { readPdfFile, type PdfInfo } from "../pdfTools";
import { BookCover, BTN_GLASS, BTN_MAIN, BTN_STOP, Chip, CountryChip, HEAD, KindChip, LIcon } from "../library/libraryUi";
import { ManualRowFields } from "../ManualRowFields";
import { addFiles, batchBytes, FILE_RULES, MAX_BATCH_BYTES, MAX_FILES } from "./batchFiles";
import { filePickerProps, filesFromDrop, type DropItemLike } from "./folderDrop";
import { createReadQueue, type PdfRead } from "./readQueue";
import { createUploadQueue } from "./uploadQueue";
import {
  canUpload,
  placeFamily,
  refusalAction,
  refreshRow,
  rowAdded,
  rowBuiltRun,
  rowCar,
  rowEngineLabel,
  rowFamilies,
  uploadAllLabel,
  uploadEngineCodes,
  uploadableRows,
  type BatchFile,
  type BatchRow,
  type Preset,
} from "./rowStatus";
import { batchHeader, canClose, closeQuestion, countLine, familyWords, filterCounts, filterRows, summaryOf, type BatchFilter } from "./batchScreen";
import { bookCarFill, copySisterFields, readBookSpecs, sisterMarks, undoSisterFields, type BookCarFill } from "./bookCar";

type Props = {
  open: boolean;
  token: string;
  /** The catalogue cars, for the row's "find the car yourself" picker. */
  catalog: VehicleCatalogRecord[];
  /** Opened from one model: only books for that car can be added (S8). */
  preset?: Preset | null;
  onClose: () => void;
  /** `Done` after uploads: how many books went to the library. */
  onDone: (uploaded: number) => void;
  /** A car was added from a row: the page reloads the picker list. */
  onCatalogChanged?: () => void;
};

type Phase = "choose" | "list" | "summary";

const WAITING_FOR_READER = "Waiting for the reader";

const MB = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** The PDF read the queue carries: the open document goes with it to the identify step, then is closed. */
type OpenPdf = PdfRead & { info: PdfInfo };

function StatusChip({ row }: { row: BatchRow }) {
  switch (row.status) {
    case "ready":
      return <Chip tone="mint" icon="check_circle">Ready</Chip>;
    case "needs_you":
      return <Chip tone="amber" icon="priority_high">Needs you</Chip>;
    case "already":
      return <Chip tone="slate" icon="verified_user">Already in library</Chip>;
    case "not_in_catalogue":
      return <Chip tone="rose" icon="no_crash">Not in catalogue</Chip>;
    case "wrong_car":
      return <Chip tone="rose" icon="block">Wrong car</Chip>;
    case "could_not_read":
      return <Chip tone="rose" icon="warning">Could not read</Chip>;
    case "reading":
      return <Chip tone="blue" icon="sync">Reading</Chip>;
    case "waiting":
      return row.reason === WAITING_FOR_READER ? (
        <Chip tone="slate" icon="schedule">Waiting for the reader</Chip>
      ) : (
        <Chip tone="slate" icon="hourglass_empty">Waiting its turn</Chip>
      );
    case "uploading":
      return <Chip tone="violet" icon="upload">Sending</Chip>;
    case "uploaded":
      return <Chip tone="blue" icon="sync" pulse>Reading now</Chip>;
    default:
      return <Chip tone="rose" icon="error">Not sent</Chip>;
  }
}

function RowPicture({ row }: { row: BatchRow }) {
  const book = row.book;
  if (book?.make && book.model) {
    return <BookCover make={book.make} model={book.model} kind={row.docType === "schedule" || book.doc_type === "schedule" ? "Note" : "Manual"} width={52} />;
  }
  const pdf = /\.pdf$/i.test(row.fileName);
  return (
    <span className="flex h-[69px] w-[52px] shrink-0 items-center justify-center rounded-xl bg-[#ffffff] shadow-[0_8px_18px_-8px_rgba(109,74,255,0.45)]">
      <LIcon name={pdf ? "picture_as_pdf" : "image"} className={`text-[26px] ${pdf ? "text-[#e11d48]" : "text-[#797588]"}`} />
    </span>
  );
}

/** The soft lines under a row's name: only what is known (finding 15). */
function rowLines(row: BatchRow): string[] {
  const book = row.book;
  if (!book) {
    return [["PDF", MB(row.sizeBytes), row.pageCount ? `${row.pageCount} pages` : ""].filter(Boolean).join(" · ")];
  }
  if (book.source === "library") {
    return [[rowCar(row), rowBuiltRun(row) ? `Built ${rowBuiltRun(row)}` : ""].filter(Boolean).join(" · "), rowAdded(row)].filter(Boolean);
  }
  const families = rowFamilies(row).map((f) => familyWords(f.label || f.name, rowCar(row))).filter(Boolean);
  const pages = row.pages ?? book.pages;
  return [
    [rowCar(row), ...families].filter(Boolean).join(" · "),
    [rowBuiltRun(row) ? `Built ${rowBuiltRun(row)}` : "", pages.length ? `${pages.length} of ${row.pageCount ?? book.page_count ?? "?"} pages to read` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
}

export function AddManualsDialog({ open, token, catalog, preset, onClose, onDone, onCatalogChanged }: Props) {
  const rowsRef = useRef<BatchRow[]>([]);
  const results = useRef(new Map<string, IdentifyResult>());
  /** The specifications pages already read from each book (BU-ENG-20): no second read, no extra reader call. */
  const specPages = useRef(new Map<string, Array<{ pdf_page: number; text: string }>>());
  /** The picker list is slim; the full rows are fetched once for the badge-twin copy (BU-ENG-20). */
  const fullCatalog = useRef<VehicleCatalogRecord[] | null>(null);
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);
  const [phase, setPhase] = useState<Phase>("choose");
  const [filter, setFilter] = useState<BatchFilter>("all");
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [skipped, setSkipped] = useState("");
  const [readerOff, setReaderOff] = useState("");
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pumping = useRef(false);
  // The catalogue's own "Add vehicle" form, opened from a row whose car is not in the catalogue (BU-ENG-06).
  const [addCarRow, setAddCarRow] = useState<BatchRow | null>(null);
  const [carForm, setCarForm] = useState<FormState>(() => emptyForm());
  const [carSaving, setCarSaving] = useState(false);
  /** What the book proved for the open Add vehicle form (BU-ENG-20). */
  const [addCarFill, setAddCarFill] = useState<BookCarFill | null>(null);
  /** The book's market proof, kept for the create payload (the form has no market field). */
  const [addCarMarket, setAddCarMarket] = useState<CatalogCreateExtras | null>(null);
  const [sisterOn, setSisterOn] = useState(false);

  useEffect(() => {
    if (!open) return;
    rowsRef.current = [];
    readQueue.current = null;
    results.current = new Map();
    specPages.current = new Map();
    fullCatalog.current = null;
    setPhase("choose");
    setFilter("all");
    setOpenRow(null);
    setSkipped("");
    setReaderOff("");
    setAsking(false);
    setSending(null);
    setAddCarRow(null);
    setAddCarFill(null);
    setAddCarMarket(null);
    setSisterOn(false);
    redraw();
  }, [open, preset]);

  // One read queue per opened window (its in-batch duplicate check starts empty); the rows array is shared, so rows
  // added later join the next round.
  const readQueue = useRef<ReturnType<typeof createReadQueue> | null>(null);
  const getReadQueue = () => {
    if (readQueue.current) return readQueue.current;
    readQueue.current = createReadQueue(rowsRef.current, {
      readPdf: async (file: BatchFile): Promise<OpenPdf> => {
        let info: PdfInfo;
        try {
          info = await readPdfFile(file as File);
        } catch (err) {
          // Not really a PDF, damaged or locked: the same file fails the same way, so no Try again (finding 14).
          throw Object.assign(err instanceof Error ? err : new Error("This PDF could not be opened."), { refusal: true });
        }
        return { pageCount: info.pageCount, sha256: info.sha256, info, close: () => void info.doc.destroy() };
      },
      onFile: async (hashes) => {
        try {
          return (await manualsOnFile(token, hashes)).items;
        } catch (err) {
          // A server without the on-file check yet: read the file anyway; the upload's 409 still stops a second copy.
          if (err instanceof ApiError && err.status === 404) return [];
          throw err;
        }
      },
      identify: async (row, pdf) => {
        try {
          const { result, specifications } = await identifyPdf(token, row.fileName, (pdf as OpenPdf).info);
          results.current.set(row.id, result);
          specPages.current.set(row.id, specifications);
          return result;
        } catch (err) {
          if (err instanceof ApiError && (err.code === "READER_OFF" || err.code === "STORAGE_OFF")) {
            setReaderOff(err.code === "READER_OFF" ? "Roam's reader is switched off on this server." : "This server needs updating before files can be added.");
            throw new Error(WAITING_FOR_READER);
          }
          throw err;
        }
      },
      onChange: (row) => {
        // A row the reader could not reach waits for it; it is not a failed file (S9).
        if (row.status === "could_not_read" && row.reason === WAITING_FOR_READER) {
          row.status = "waiting";
          row.canRetry = false;
        }
        redraw();
      },
    });
    return readQueue.current;
  };

  const pump = async () => {
    if (pumping.current) return;
    pumping.current = true;
    try {
      // Keep reading while new rows keep arriving ("Add more files" during a read), unless the reader is off.
      while (rowsRef.current.some((row) => row.status === "waiting")) {
        await getReadQueue().run();
        if (rowsRef.current.every((row) => row.status !== "waiting" || row.reason === WAITING_FOR_READER)) break;
      }
    } finally {
      pumping.current = false;
      redraw();
    }
  };

  if (!open) return null;

  const rows = rowsRef.current;

  const take = (files: BatchFile[], extraSkipped = "") => {
    const added = addFiles(files, { count: rows.length, bytes: batchBytes(rows) }, { preset: preset ?? null });
    rows.push(...added.rows);
    setSkipped([extraSkipped, added.skippedLine].filter(Boolean).join(" "));
    if (rows.length) setPhase("list");
    redraw();
    void pump();
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const items = Array.from(e.dataTransfer.items ?? []);
    const hasFolder = items.some((item) => item.webkitGetAsEntry?.()?.isDirectory);
    if (hasFolder) {
      const dropped = await filesFromDrop(items as unknown as DropItemLike[], {
        remainingFiles: MAX_FILES - rows.length,
        remainingBytes: MAX_BATCH_BYTES - batchBytes(rows),
      });
      take(dropped.files, dropped.skippedLine);
    } else {
      take(Array.from(e.dataTransfer.files ?? []));
    }
  };

  const upload = async (row: BatchRow) => {
    const result = results.current.get(row.id);
    const book = row.book;
    if (!result || !book || !row.sha256 || !row.pageCount) throw new Error("Read this file again before sending it.");
    const market = (row.market ?? book.market) as Market;
    // The family the owner placed the book on (when Roam could not) is the one it is saved for.
    const targets = row.placedFamily ? [row.placedFamily] : result.families;
    return uploadManual(
      token,
      buildUploadStart({
        found: result,
        targets,
        presetPlatformId: preset?.platformId ?? null,
        market,
        docType: (row.docType ?? book.doc_type ?? "owners_manual") === "schedule" ? "schedule" : "owners_manual",
        title: book.title,
        sha256: row.sha256,
        pageCount: row.pageCount,
        fileBytes: row.sizeBytes,
        pdfPages: row.pages ?? book.pages,
        offset: Number(result.page_offset ?? 0),
        engineCodes: uploadEngineCodes(row),
        country: row.market ? MARKETS.find((m) => m.value === row.market)?.label ?? null : manualCountry(result) || null,
      }),
      row.file as File,
      () => undefined,
    );
  };

  const sendRows = async (only: BatchRow[] | null) => {
    const list = only ?? uploadableRows(rows);
    if (!list.length) return;
    setOpenRow(null);
    setSending({ done: 0, total: list.length });
    const queue = createUploadQueue(list, { upload });
    const ticker = setInterval(() => {
      setSending({ done: list.filter((r) => r.status === "uploaded" || r.status === "already" || r.status === "not_sent").length, total: list.length });
    }, 250);
    try {
      await queue.run();
    } finally {
      clearInterval(ticker);
      setSending(null);
      redraw();
    }
    if (!only) {
      setFilter("all");
      setPhase("summary");
    }
  };

  const retrySend = async (row: BatchRow) => {
    row.status = "ready";
    await sendRows([row]);
  };

  const remove = (row: BatchRow) => {
    const i = rows.indexOf(row);
    if (i >= 0) rows.splice(i, 1);
    if (openRow === row.id) setOpenRow(null);
    if (!rows.length) setPhase("choose");
    redraw();
  };

  /** The row's car is not in the catalogue: open the catalogue's own Add vehicle form, filled from the book. */
  const openAddCar = (row: BatchRow) => {
    const book = row.book;
    if (!book) return;
    const fill = bookCarFill({
      book,
      result: results.current.get(row.id) ?? null,
      specs: readBookSpecs(specPages.current.get(row.id) ?? []),
      catalog,
    });
    setAddCarFill(fill);
    setAddCarMarket(fill.market);
    setSisterOn(false);
    setCarForm({ ...emptyForm(), ...fill.form });
    setAddCarRow(row);
    // The picker list is slim (no dimensions or tyres). The full rows are fetched once, only for this rare form,
    // so the badge-twin offer can copy the book's missing figures. A failure leaves the book's own fill intact.
    void listVehicleCatalog(token)
      .then(({ items }) => {
        if (!items?.length) return;
        fullCatalog.current = items;
        setAddCarFill((previous) => {
          // Re-run with the same variant the owner may already have picked, so its twin is not swapped.
          const pickedVariant = previous?.view.chosen.find(
            (id) => id.startsWith("c:") || id.startsWith("v:"),
          );
          const richer = bookCarFill(
            {
              book,
              result: results.current.get(row.id) ?? null,
              specs: readBookSpecs(specPages.current.get(row.id) ?? []),
              catalog: items,
            },
            pickedVariant,
          );
          if (!previous) return richer;
          return {
            ...previous,
            sister: richer.sister,
            view: {
              ...previous.view,
              sister: richer.view.sister,
              familyLabel: richer.view.familyLabel,
            },
          };
        });
      })
      .catch(() => undefined);
  };

  /** A book that prints several variants: the owner picks one; it is added to the form, never merged. */
  const chooseBookVariant = (id: string) => {
    if (!addCarRow?.book) return;
    const fill = bookCarFill(
      {
        book: addCarRow.book,
        result: results.current.get(addCarRow.id) ?? null,
        specs: readBookSpecs(specPages.current.get(addCarRow.id) ?? []),
        catalog: fullCatalog.current ?? catalog,
      },
      id,
    );
    setAddCarFill((previous) => {
      // A code and an engine may be picked separately: keep the other group's pick and its mark, replace this group's.
      const group = fill.choices.find((choice) => choice.id === id)?.group;
      const kept = (previous?.view.chosen ?? []).filter((previousId) => {
        const previousGroup = previous?.choices.find((choice) => choice.id === previousId)?.group;
        return previousGroup !== group;
      });
      return {
        ...fill,
        view: {
          ...fill.view,
          chosen: [...kept, id],
          marks: { ...(previous?.view.marks ?? {}), ...fill.view.marks },
        },
      };
    });
    setAddCarMarket((previous) => fill.market ?? previous);
    setSisterOn(false);
    setCarForm((form) => ({ ...form, ...fill.form }));
  };

  /** The twin copy is off by default; unticking puts back only the values still copied, never an edit. */
  const toggleSister = (on: boolean) => {
    const sister = addCarFill?.sister;
    if (!sister) return;
    setSisterOn(on);
    setCarForm((form) => (on ? copySisterFields(form, sister) : undoSisterFields(form, sister)));
  };

  const saveCar = async () => {
    if (!addCarRow) return;
    const row = addCarRow;
    setCarSaving(true);
    try {
      const created = await createVehicleCatalog(token, toCreatePayload(carForm, addCarMarket ?? {}));
      setAddCarRow(null);
      setAddCarFill(null);
      setAddCarMarket(null);
      setSisterOn(false);
      toast.success(`${[created?.make, created?.model].filter(Boolean).join(" ") || "The car"} is in the catalogue now.`);
      onCatalogChanged?.();
      // Put the book straight on the new car's family when the catalogue gave it one.
      if (created?.id) {
        const scope = await getCarScope(token, created.id).catch(() => null);
        if (scope?.model) {
          placeFamily(row, {
            platform_id: scope.model.platform_id,
            name: scope.model.name,
            label: null,
            make: String(created.make ?? ""),
            model: String(created.model ?? ""),
          });
          redraw();
        }
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The car could not be added to the catalogue.");
    } finally {
      setCarSaving(false);
    }
  };

  const tryClose = () => {
    if (!canClose(rows)) return;
    if (closeQuestion(rows)) setAsking(true);
    else finish();
  };
  const finish = () => {
    const uploaded = rows.filter((row) => row.status === "uploaded").length;
    if (uploaded) onDone(uploaded);
    else onClose();
  };

  const busySending = Boolean(sending);
  const header = batchHeader(rows, { presetName: preset?.name ?? null, sending });
  const counts = filterCounts(rows);
  const shown = filterRows(rows, filter);
  const readyCount = uploadableRows(rows).length;
  const stillReading = rows.some((row) => row.status === "reading" || (row.status === "waiting" && !readerOff));
  const question = closeQuestion(rows);
  const summary = summaryOf(rows);
  // The book's own marks, plus the twin's `copied` marks while the owner has the copy on (BU-ENG-20).
  const addCarView = addCarFill
    ? {
        ...addCarFill.view,
        marks:
          sisterOn && addCarFill.sister
            ? { ...addCarFill.view.marks, ...sisterMarks(carForm, addCarFill.sister) }
            : addCarFill.view.marks,
      }
    : null;
  // A refused row stays in the summary after the owner places its car, so it can be sent again from here (BU-ENG-17).
  const summaryRows = [
    ...rows.filter((row) => row.status !== "uploaded" && (row.status === "not_sent" || row.refusal != null)),
    ...rows.filter((row) => row.status === "uploaded"),
  ];
  const needYou = rows.filter((row) => row.status === "needs_you");

  const footer =
    phase === "summary" ? (
      <>
        <button type="button" className={BTN_GLASS} onClick={() => inputRef.current?.click()}>
          <LIcon name="note_add" className="text-[18px]" />
          Add more files
        </button>
        <button type="button" className={BTN_MAIN} onClick={finish} data-testid="mm-batch-done">
          Done
          <LIcon name="check" className="text-[18px]" />
        </button>
      </>
    ) : (
      <>
        <div>
          <button type="button" className={BTN_STOP} onClick={tryClose} disabled={busySending} data-testid="mm-batch-cancel">
            <LIcon name="close" className="text-[18px]" />
            {phase === "choose" ? "Cancel" : "Close"}
          </button>
          {busySending && sending ? <p className="mt-1 text-[12px] text-[#484556]">Uploading {header.title.replace("Uploading ", "")} — this takes a moment.</p> : null}
        </div>
        {phase === "choose" ? (
          <span className="text-[13px] text-[#797588]">Waiting for files…</span>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-3">
            <button type="button" className={BTN_GLASS} onClick={() => inputRef.current?.click()} disabled={busySending || rows.length >= MAX_FILES}>
              <LIcon name="add_circle" className="text-[18px]" />
              Add more files
            </button>
            {readerOff ? (
              <button
                type="button"
                className={BTN_MAIN}
                onClick={() => {
                  setReaderOff("");
                  rows.filter((row) => row.status === "waiting").forEach((row) => (row.reason = ""));
                  void pump();
                }}
              >
                <LIcon name="refresh" className="text-[18px]" />
                Try again
              </button>
            ) : (
              <button type="button" className={BTN_MAIN} onClick={() => void sendRows(null)} disabled={busySending || readyCount === 0} data-testid="mm-batch-upload-all">
                <LIcon name={busySending ? "progress_activity" : "cloud_upload"} className={`text-[18px] ${busySending ? "animate-spin" : ""}`} />
                {busySending ? "Uploading…" : uploadAllLabel(rows)}
              </button>
            )}
          </div>
        )}
      </>
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#1a1837]/40 p-6 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Add car documents"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => void onDrop(e)}
    >
      <div
        className="relative my-6 flex w-full max-w-[960px] flex-col rounded-[32px] border border-[#ffffff]/70 bg-[#ffffff]/95 text-[#1a1837] shadow-[0_30px_80px_-20px_rgba(109,74,255,0.45)] backdrop-blur-xl [color-scheme:light]"
        data-testid="mm-batch"
      >
        <input
          ref={inputRef}
          type="file"
          {...filePickerProps()}
          className="hidden"
          onChange={(e) => {
            take(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />

        <div className="px-10 pt-10">
          <button
            type="button"
            className="absolute right-7 top-7 flex h-11 w-11 items-center justify-center rounded-full border border-[#e3dfff] bg-[#ffffff] shadow-sm hover:bg-[#f6f2ff] disabled:opacity-40"
            aria-label="Close"
            onClick={phase === "summary" ? finish : tryClose}
            disabled={busySending}
          >
            <LIcon name="close" className="text-[20px]" />
          </button>

          {readerOff ? (
            <div className="mb-6 flex items-start gap-3 rounded-2xl bg-[#fff3d6] px-5 py-4 pr-14" role="alert" data-testid="mm-batch-reader-off">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ffffff] text-[#b45309] shadow-sm">
                <LIcon name="warning" className="text-[20px]" />
              </span>
              <div>
                <p className="text-[16px] font-semibold text-[#92400e]">{readerOff}</p>
                <p className="text-[14px] text-[#b45309]">These files cannot be read right now. They are still here.</p>
              </div>
            </div>
          ) : null}

          {preset && phase !== "summary" ? (
            <span className="mb-3 inline-flex h-8 items-center gap-2 rounded-full bg-gradient-to-r from-[#ff5f6d] to-[#ffc371] px-3 text-[13px] font-semibold text-[#ffffff]">
              <LIcon name="directions_car" className="text-[16px]" />
              Adding to {preset.name}
            </span>
          ) : null}

          {phase === "summary" ? (
            <div className="flex flex-col items-center text-center">
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-gradient-to-br from-[#10b981] to-[#34d399] text-[#ffffff] shadow-[0_14px_30px_-10px_rgba(16,185,129,0.7)]">
                <LIcon name="check" className="text-[40px]" />
              </span>
              <h2 className={`${HEAD} mt-5 text-[34px] font-extrabold`}>{summary.title}</h2>
              <p className="mt-1 text-[16px] text-[#484556]">{summary.title === "Nothing was sent" ? "None of these files could go to the library." : "Roam is reading them now. You can leave this open."}</p>
            </div>
          ) : (
            <div className="pr-12">
              <h2 className={`${HEAD} text-[34px] font-extrabold tracking-tight`}>{phase === "choose" ? "Add car documents" : header.title}</h2>
              <p className="mt-1 text-[15px] text-[#484556]">
                {phase === "choose" ? "Owner's manuals, maintenance notes and service schedules. Roam reads each one and fills in the details." : header.line}
              </p>
            </div>
          )}

          {skipped ? (
            <p className="mt-4 rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c]" role="status">
              {skipped}
            </p>
          ) : null}

          {phase !== "choose" && rows.length && !stillReading ? (
            <p className={`mt-5 rounded-2xl bg-[#f6f2ff] px-4 py-3 text-[14px] font-semibold text-[#5427e6] ${phase === "summary" ? "text-center" : ""}`} data-testid="mm-batch-counts">
              {countLine(rows)}
            </p>
          ) : null}

          {phase === "list" && !stillReading && !busySending && rows.length ? (
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show">
              {(
                [
                  ["all", "All"],
                  ["ready", "Ready"],
                  ["needs_you", "Needs you"],
                  ["already", "Already in library"],
                  ["problems", "Problems"],
                ] as const
              ).map(([key, label]) => {
                const on = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold transition ${on ? "bg-gradient-to-r from-[#6d4aff] to-[#a855f7] text-[#ffffff] shadow-[0_6px_16px_-6px_rgba(109,74,255,0.6)]" : "bg-[#f2ebff] text-[#484556] hover:bg-[#ece4ff]"}`}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                    <span className={`rounded-full px-2 text-[12px] ${on ? "bg-[#ffffff]/25" : "bg-[#ffffff]"}`}>{counts[key]}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="px-10 pb-4 pt-6">
          {phase === "choose" ? (
            <>
              <button
                type="button"
                className={`flex h-[300px] w-full flex-col items-center justify-center gap-3 rounded-[28px] border-2 border-dashed transition ${dragging ? "border-[#6d4aff] bg-[#f3e8ff]" : "border-[#c4b5fd] bg-gradient-to-b from-[#faf5ff] to-[#ffffff] hover:from-[#f3e8ff]"}`}
                onClick={() => inputRef.current?.click()}
                data-testid="mm-batch-drop"
              >
                <span className="relative flex h-14 w-20 items-center justify-center rounded-full bg-[#ffffff] shadow-[0_14px_30px_-10px_rgba(109,74,255,0.5)]">
                  <LIcon name="picture_as_pdf" className="text-[30px] text-[#ff5f6d]" />
                  <LIcon name="auto_awesome" className="absolute -right-2 -top-2 text-[18px] text-[#ffb020]" />
                </span>
                <span className={`${HEAD} text-[24px] font-bold`}>Drop the PDFs here</span>
                <span className="flex items-center gap-3 text-[13px] text-[#797588]">
                  <span className="h-px w-20 bg-[#e3dfff]" />
                  OR
                  <span className="h-px w-20 bg-[#e3dfff]" />
                </span>
                <span className={BTN_GLASS}>
                  <LIcon name="folder_open" className="text-[18px]" />
                  Choose PDFs
                </span>
                <span className="text-[13px] text-[#484556]">{FILE_RULES}</span>
              </button>
              <div className="mt-5 grid gap-3 md:grid-cols-3">
                {(
                  [
                    ["event_repeat", "Maintenance note — when each part is changed", "#10b981", "#34d399"],
                    ["menu_book", "Owner's manual — oil, tyres, battery and bulbs", "#6d4aff", "#a855f7"],
                    ["translate", "Japanese or English", "#ff5f6d", "#ffc371"],
                  ] as const
                ).map(([icon, text, c1, c2]) => (
                  <div key={text} className="flex items-center gap-3 rounded-3xl bg-[#ffffff] p-4 text-[14px] shadow-[0_4px_16px_rgba(109,74,255,0.06)]">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#ffffff]" style={{ backgroundImage: `linear-gradient(135deg, ${c1}, ${c2})` }}>
                      <LIcon name={icon} className="text-[20px]" />
                    </span>
                    {text}
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {phase === "list" && !stillReading && !busySending && !readerOff && rows.length && readyCount === 0 && needYou.length ? (
            <div className="mb-4 flex flex-col items-center rounded-3xl bg-[#f6f2ff] px-6 py-8 text-center" data-testid="mm-batch-nothing-ready">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#ffffff] text-[#6d4aff] shadow-md">
                <LIcon name="help" className="text-[32px]" />
              </span>
              <p className={`${HEAD} mt-4 text-[20px] font-bold`}>
                {needYou.length === 1 ? "One book needs one answer." : `${needYou.length} books need one answer each.`}
              </p>
              <p className="mt-1 text-[15px] text-[#484556]">Open a file and answer its question, or add more files.</p>
            </div>
          ) : null}

          {phase === "list" ? (
            <div className="space-y-3" data-testid="mm-batch-rows">
              {shown.length === 0 ? <p className="rounded-2xl bg-[#faf8ff] px-4 py-6 text-center text-[14px] text-[#484556]">Nothing here. Try another filter.</p> : null}
              {shown.map((row) => {
                const isOpen = openRow === row.id;
                const refusal = refusalAction(row);
                const problem = ["not_in_catalogue", "wrong_car", "could_not_read", "not_sent"].includes(row.status);
                const quiet = busySending && row.status !== "uploading" && row.status !== "uploaded" && !canUpload(row);
                const engine = rowEngineLabel(row);
                return (
                  <div
                    key={row.id}
                    className={`rounded-3xl transition ${row.status === "needs_you" ? "bg-[#fff8ec] shadow-[0_0_0_1px_#fcd9a0,0_10px_30px_-12px_rgba(255,176,32,0.45)]" : problem ? "bg-[#fff5f6]" : "bg-[#faf8ff]"} ${quiet || row.status === "waiting" ? "opacity-70" : ""}`}
                    data-testid="mm-batch-row"
                    data-status={row.status}
                  >
                    <div className="flex flex-wrap items-center gap-4 p-4">
                      <RowPicture row={row} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={`${HEAD} text-[17px] font-bold [overflow-wrap:anywhere]`}>{row.book?.title || row.fileName}</p>
                          {row.book?.doc_type || row.docType ? <KindChip docType={row.docType ?? row.book?.doc_type} /> : null}
                          {row.market ?? row.book?.market ? <CountryChip market={String(row.market ?? row.book?.market)} /> : null}
                          {/* A book for two engines lists both (BU-ENG-08): the chip grows a line rather than pushing
                              the row's buttons off a narrow screen. */}
                          {engine ? (
                            <Chip tone="white" className="max-w-full">
                              <span className="min-w-0 whitespace-normal text-left [overflow-wrap:anywhere]">{engine}</span>
                            </Chip>
                          ) : null}
                        </div>
                        {rowLines(row).map((line) => (
                          <p key={line} className="mt-0.5 text-[14px] text-[#484556]">
                            {line}
                          </p>
                        ))}
                        {row.status === "reading" ? (
                          <div className="mt-2 max-w-[420px]">
                            <p className="flex items-center gap-2 text-[13px] font-semibold text-[#1d4ed8]">
                              <LIcon name="progress_activity" className="animate-spin text-[16px]" />
                              {row.progress?.step === "opening" ? "Opening the PDF…" : "Finding the pages…"}
                            </p>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#e0e7ff]">
                              <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-[#3b82f6] to-[#6d4aff]" />
                            </div>
                          </div>
                        ) : null}
                        {row.status === "uploading" ? (
                          <div className="mt-2 max-w-[420px]">
                            <p className="text-[13px] font-semibold text-[#5427e6]">Sending the PDF…</p>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#ede9fe]">
                              <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-[#6d4aff] to-[#a855f7]" />
                            </div>
                          </div>
                        ) : null}
                        {busySending && canUpload(row) ? <p className="mt-1 text-[13px] text-[#484556]">Next</p> : null}
                        {quiet && !canUpload(row) ? <p className="mt-1 text-[13px] text-[#797588]">Not being sent</p> : null}
                        {row.reason && row.status !== "uploaded" && row.status !== "waiting" && !quiet ? (
                          <p className={`mt-1 flex items-start gap-1 text-[14px] ${row.status === "needs_you" ? "text-[#b45309]" : problem ? "text-[#be123c]" : "text-[#484556]"}`}>
                            {row.status === "needs_you" || problem ? <LIcon name="error" className="mt-0.5 text-[16px]" /> : null}
                            {row.reason}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <StatusChip row={row} />
                        {!busySending ? (
                          <>
                            {row.status === "ready" ? (
                              <>
                                <button type="button" className={BTN_GLASS} onClick={() => setOpenRow(isOpen ? null : row.id)} aria-expanded={isOpen}>
                                  Open
                                </button>
                                <button type="button" className={BTN_MAIN} onClick={() => void sendRows([row])}>
                                  Upload this one
                                </button>
                              </>
                            ) : null}
                            {row.status === "needs_you" ? (
                              <button type="button" className={BTN_MAIN} onClick={() => setOpenRow(isOpen ? null : row.id)} aria-expanded={isOpen} data-testid="mm-batch-fix">
                                <LIcon name="edit_note" className="text-[18px]" />
                                Fix
                              </button>
                            ) : null}
                            {row.status === "not_in_catalogue" ? (
                              <button
                                type="button"
                                className={BTN_MAIN}
                                onClick={() => setOpenRow(isOpen ? null : row.id)}
                                aria-expanded={isOpen}
                                data-testid="mm-batch-place-car-button"
                              >
                                <LIcon name="add_location_alt" className="text-[18px]" />
                                Place the car
                              </button>
                            ) : null}
                            {(row.status === "could_not_read" && row.canRetry) ? (
                              <button
                                type="button"
                                className={BTN_GLASS}
                                onClick={() => {
                                  void getReadQueue().retry(row.id).then(redraw);
                                  redraw();
                                }}
                              >
                                Try again
                              </button>
                            ) : null}
                            {refusal === "place_car" ? (
                              <button
                                type="button"
                                className={BTN_MAIN}
                                onClick={() => setOpenRow(isOpen ? null : row.id)}
                                aria-expanded={isOpen}
                                data-testid="mm-batch-place-car-button"
                              >
                                <LIcon name="add_location_alt" className="text-[18px]" />
                                Place the car
                              </button>
                            ) : null}
                            {refusal === "try_again" ? (
                              <button type="button" className={BTN_GLASS} onClick={() => void retrySend(row)}>
                                Try again
                              </button>
                            ) : null}
                            {row.status !== "reading" && row.status !== "uploaded" && !(row.status === "waiting" && stillReading) ? (
                              <button type="button" className={BTN_GLASS} onClick={() => remove(row)}>
                                Remove
                              </button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                    {isOpen && row.book && !busySending ? (
                      <ManualRowFields
                        row={row}
                        offset={Number(results.current.get(row.id)?.page_offset ?? 0)}
                        token={token}
                        catalog={catalog}
                        onChanged={redraw}
                        onKeep={() => {
                          refreshRow(row);
                          setOpenRow(null);
                        }}
                        onRemove={() => remove(row)}
                        onAddCar={() => openAddCar(row)}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {phase === "summary" ? (
            <div className="space-y-3" data-testid="mm-batch-summary">
              {/* A book the server refused stays in the summary, first, with the server's own reason and the answer
                  that fixes it (BU-ENG-07: the 2010 Probox was refused and the summary showed only "1 not sent";
                  BU-ENG-17: a car refusal opens the same Place the car panel as the list rows). */}
              {summaryRows.map((row) => {
                const isOpen = openRow === row.id;
                const refusal = refusalAction(row);
                return (
                  <div
                    key={row.id}
                    className={`rounded-3xl ${row.status === "not_sent" ? "bg-[#fff5f6]" : "bg-[#faf8ff]"}`}
                    data-testid={row.status === "not_sent" ? "mm-batch-summary-not-sent" : undefined}
                  >
                    <div className="flex flex-wrap items-center gap-4 p-4">
                      <RowPicture row={row} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={`${HEAD} text-[17px] font-bold`}>{row.book?.title || row.fileName}</p>
                          <StatusChip row={row} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px] text-[#484556]">
                          <KindChip docType={row.docType ?? row.book?.doc_type} />
                          {row.market ?? row.book?.market ? <CountryChip market={String(row.market ?? row.book?.market)} /> : null}
                          {rowEngineLabel(row) ? <span className="min-w-0 [overflow-wrap:anywhere]">{rowEngineLabel(row)}</span> : null}
                          <span>{rowLines(row)[1] ?? ""}</span>
                        </div>
                        {row.status !== "uploaded" && row.reason ? (
                          <p className={`mt-1 flex items-start gap-1 text-[14px] ${row.status === "needs_you" ? "text-[#b45309]" : "text-[#be123c]"}`}>
                            <LIcon name="error" className="mt-0.5 text-[16px]" />
                            {row.reason}
                          </p>
                        ) : null}
                      </div>
                      {row.status !== "uploaded" ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {refusal === "place_car" ? (
                            <button type="button" className={BTN_MAIN} onClick={() => setOpenRow(isOpen ? null : row.id)} aria-expanded={isOpen} data-testid="mm-batch-summary-place-car">
                              <LIcon name="add_location_alt" className="text-[18px]" />
                              Place the car
                            </button>
                          ) : null}
                          {refusal === "try_again" ? (
                            <button type="button" className={BTN_MAIN} onClick={() => void retrySend(row)}>
                              Try again
                            </button>
                          ) : null}
                          {row.status === "ready" ? (
                            <button type="button" className={BTN_MAIN} onClick={() => void sendRows([row])} data-testid="mm-batch-summary-send-again">
                              <LIcon name="cloud_upload" className="text-[18px]" />
                              Send again
                            </button>
                          ) : null}
                          {row.status === "needs_you" ? (
                            <button type="button" className={BTN_MAIN} onClick={() => setOpenRow(isOpen ? null : row.id)} aria-expanded={isOpen} data-testid="mm-batch-summary-fix">
                              <LIcon name="edit_note" className="text-[18px]" />
                              Fix
                            </button>
                          ) : null}
                          <button type="button" className={BTN_GLASS} onClick={() => remove(row)}>
                            Remove
                          </button>
                        </div>
                      ) : null}
                    </div>
                    {isOpen && row.book ? (
                      <ManualRowFields
                        row={row}
                        offset={Number(results.current.get(row.id)?.page_offset ?? 0)}
                        token={token}
                        catalog={catalog}
                        onChanged={redraw}
                        onKeep={() => {
                          refreshRow(row);
                          setOpenRow(null);
                        }}
                        onRemove={() => remove(row)}
                        onAddCar={() => openAddCar(row)}
                      />
                    ) : null}
                  </div>
                );
              })}
              {summary.needYou ? (
                <div className="flex flex-wrap items-center gap-4 rounded-3xl bg-[#fff8ec] p-5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#fff3d6] text-[#b45309]">
                    <LIcon name="warning" className="text-[24px]" />
                  </span>
                  <p className="min-w-0 flex-1 text-[15px] text-[#92400e]">
                    <span className="font-semibold">{summary.needYou}</span> Open them from the list again to answer their question.
                  </p>
                  <button
                    type="button"
                    className={BTN_GLASS}
                    onClick={() => {
                      setFilter("needs_you");
                      setPhase("list");
                    }}
                  >
                    Show me
                    <LIcon name="arrow_forward" className="text-[18px]" />
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="sticky bottom-0 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-b-[32px] border-t border-[#efeaff] bg-[#ffffff]/95 px-10 py-5 backdrop-blur-xl">
          {footer}
        </div>

        {asking && question ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-[32px] bg-[#1a1837]/30 p-6 backdrop-blur-sm" role="alertdialog" aria-label="Close without sending">
            <div className="w-full max-w-[420px] rounded-3xl bg-[#ffffff] p-6 text-center shadow-[0_30px_60px_-20px_rgba(109,74,255,0.5)]">
              <p className={`${HEAD} text-[20px] font-bold`}>{question.line}</p>
              <p className="mt-1 text-[14px] text-[#484556]">Closing now loses them. Books already sent stay in the library.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <button type="button" className={BTN_GLASS} onClick={() => setAsking(false)} data-testid="mm-batch-keep-them">
                  {question.keep}
                </button>
                <button
                  type="button"
                  className={BTN_STOP}
                  onClick={() => {
                    setAsking(false);
                    finish();
                  }}
                  data-testid="mm-batch-lose"
                >
                  {question.lose}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* The catalogue's own Add vehicle form, for a car the catalogue does not have yet (BU-ENG-06). */}
        <VehicleCatalogEditDialog
          open={Boolean(addCarRow)}
          onOpenChange={(next) => {
            if (!next) setAddCarRow(null);
          }}
          editingId={null}
          form={carForm}
          setForm={setCarForm}
          update={(key) => (value) => setCarForm((form) => ({ ...form, [key]: value }))}
          saving={carSaving}
          onSave={() => void saveCar()}
          bookFill={addCarView}
          onChooseBookVariant={chooseBookVariant}
          sisterOn={sisterOn}
          onSisterChange={toggleSister}
        />
      </div>
    </div>
  );
}

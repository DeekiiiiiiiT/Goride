import { useEffect, useRef, useState } from "react";
import {
  MARKETS,
  builtRunLabel,
  drivetrainOf,
  familyYears,
  identifyDocument,
  manualCountry,
  manualName,
  manualYear,
  uploadManual,
  type DocType,
  type IdentifyResult,
  type Market,
} from "./manualsApi";
import { Icon, Pill } from "./manualsUi";
// The library look (docs/stitch/manuals-library-dominion, screen 4): the dialog is restyled, its logic is unchanged.
import { BTN_GLASS as BTN_SECONDARY, BTN_MAIN as BTN_PRIMARY, BTN_STOP as BTN_DANGER, HEAD } from "./library/libraryUi";
import { drawPage, pageAsJpegBase64, readPagesText, readPdfFile, type PdfInfo } from "./pdfTools";

/**
 * Screens 1, 2, 3 and 7 of build step 6b: choose the PDF, Roam reads its first pages and fills in the car, country,
 * document type, name, printed date and pages; the owner checks and presses Upload (DOC-01 … DOC-05).
 */
type Props = {
  open: boolean;
  token: string;
  /** Opened from a model's row: the document must fit that model, or it is not uploaded. */
  preset?: { platformId: string; name: string } | null;
  onClose: () => void;
  onUploaded: (manualId: string, platformId: string) => void;
};

const MAX_BYTES = 100 * 1024 * 1024;

type Step = "choose" | "reading" | "found";

function Thumb({ info, pdfPage }: { info: PdfInfo; pdfPage: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    setBad(false);
    drawPage(info.doc, pdfPage, ref.current, 72).catch(() => setBad(true));
  }, [info, pdfPage]);
  return (
    <div className="flex h-[96px] w-[72px] items-center justify-center overflow-hidden rounded-md border border-[#e6e7ee] bg-[#ffffff] shadow-sm">
      {bad ? <Icon name="description" className="text-[28px] text-[#e3dfff]" /> : <canvas ref={ref} />}
    </div>
  );
}

/** "402–407, 412, 520" (printed) → PDF page list. */
export function parsePrintedPages(input: string, offset: number, pageCount: number): number[] {
  const out = new Set<number>();
  for (const part of input.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:[-–](\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let p = Math.min(a, b); p <= Math.max(a, b); p += 1) {
      const pdf = p + offset;
      if (pdf >= 1 && pdf <= pageCount) out.add(pdf);
    }
  }
  return [...out].sort((x, y) => x - y);
}

/** Group PDF pages into chips, shown as printed numbers ("Front page 3" when the printed number would be < 1). */
export function pageChips(pdfPages: number[], offset: number): Array<{ label: string; pages: number[] }> {
  const sorted = [...new Set(pdfPages)].sort((a, b) => a - b);
  const chips: Array<{ label: string; pages: number[] }> = [];
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    const first = run[0] - offset;
    const last = run[run.length - 1] - offset;
    const label = first < 1 ? (run.length === 1 ? `Front page ${run[0]}` : `Front pages ${run[0]}–${run[run.length - 1]}`) : first === last ? String(first) : `${first}–${last}`;
    chips.push({ label, pages: run });
    run = [];
  };
  for (const p of sorted) {
    const prev = run[run.length - 1];
    const crossesFront = prev != null && (prev - offset < 1) !== (p - offset < 1);
    if (prev != null && (p !== prev + 1 || crossesFront)) flush();
    run.push(p);
  }
  flush();
  return chips;
}

/**
 * How many real words a PDF's text layer holds: Japanese characters, and Latin words of 3+ letters that are not
 * codes. Page codes (KBTH040101), page numbers and stray marks ("n", "l") do not count.
 */
export function realWordCount(text: string): number {
  const japanese = (text.match(/[぀-ヿ一-鿿]/g) ?? []).length;
  const latin = text.split(/\s+/).filter((w) => /^[A-Za-z]{3,}[.,;:]?$/.test(w)).length;
  return japanese + latin;
}

export function UploadManualDialog({ open, token, preset, onClose, onUploaded }: Props) {
  const [step, setStep] = useState<Step>("choose");
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<PdfInfo | null>(null);
  const [found, setFound] = useState<IdentifyResult | null>(null);
  const [scanned, setScanned] = useState(false);
  const [docType, setDocType] = useState<DocType>("schedule");
  const [market, setMarket] = useState<Market | "">("");
  // The engine the book is for (review 2.2): the reader's answer pre-ticked; "whole" = every engine of the model.
  const [engineChoice, setEngineChoice] = useState<string[] | "whole" | null>(null);
  // The reader found the engine in the book: shown as chosen; the owner only opens the list to change it.
  const [engineFromBook, setEngineFromBook] = useState(false);
  const [changingEngine, setChangingEngine] = useState(false);
  const [title, setTitle] = useState("");
  const [offset, setOffset] = useState(0);
  const [pdfPages, setPdfPages] = useState<number[]>([]);
  const [addInput, setAddInput] = useState("");
  const [stage, setStage] = useState<"" | "starting" | "sending" | "queueing">("");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStep("choose");
    setFile(null);
    setInfo(null);
    setFound(null);
    setScanned(false);
    setDocType("schedule");
    setMarket("");
    setEngineChoice(null);
    setEngineFromBook(false);
    setChangingEngine(false);
    setTitle("");
    setOffset(0);
    setPdfPages([]);
    setAddInput("");
    setStage("");
    setError("");
  }, [open, preset]);

  if (!open) return null;

  const fieldSure = (name: string) => found?.fields?.[name]?.sure !== false;
  const fieldReason = (name: string) => found?.fields?.[name]?.reason ?? "";

  const choose = async (f: File | null) => {
    setError("");
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setError("That file is bigger than 100 MB. Save a smaller copy of the document.");
      return;
    }
    setFile(f);
    setStep("reading");
    let readOk = false;
    try {
      const read = await readPdfFile(f);
      readOk = true;
      setInfo(read);
      const first = Array.from({ length: Math.min(15, read.pageCount) }, (_, i) => i + 1);
      // The last pages too: a book prints its edition and model year there (2019年10月 発行). They go first so they
      // always fit inside the size the server reads.
      const last = Array.from({ length: Math.min(3, Math.max(0, read.pageCount - 15)) }, (_, i) => read.pageCount - i);
      const texts = (await readPagesText(read.doc, [...last, ...first])).filter((t) => t.text.length > 20);
      const isScan = texts.length === 0;
      // The first words of every page (its running header), read here for free, so the reader can find the
      // specifications chapter at the back of a 500-page book.
      const heads = isScan
        ? []
        : (await readPagesText(read.doc, Array.from({ length: read.pageCount }, (_, i) => i + 1)))
          .map((t) => ({ pdf_page: t.pdf_page, text: t.text.slice(0, 100) }))
          .filter((t) => t.text.length > 0);
      setScanned(isScan);
      // A scan: pictures of the first pages. A typed book can still print its cover and back pages as pictures
      // (the Roomy's edition dates are on its back cover): those go as pictures too, beside the text.
      const withText = new Set(texts.map((t) => t.pdf_page));
      // A book whose text layer holds no real words (the Roomy book draws its Japanese as shapes; only page codes
      // like KBTH040101 come out) is read from pictures: the cover, the contents pages (where the specifications
      // chapter's page number is) and the back cover (edition dates).
      const wordless = !isScan && realWordCount(texts.map((t) => t.text).join(" ")) < 40;
      const picturePages = isScan
        ? first.slice(0, 6)
        : wordless
          ? [...new Set([1, 2, 3, 4, read.pageCount - 1, read.pageCount])].filter((p) => p >= 1 && p <= read.pageCount).slice(0, 6)
          : [...new Set([1, ...[...last].reverse()])].filter((p) => p >= 1 && !withText.has(p)).slice(0, 4);
      const shots = await Promise.all(
        // Wider for a typed book's cover and back pages: their edition lines are small print.
        picturePages.map(async (p) => ({ p, data: await pageAsJpegBase64(read.doc, p, isScan ? 900 : 1400).catch(() => "") })),
      );
      const images = shots.filter((s) => s.data);
      const result = await identifyDocument(token, {
        file_name: f.name,
        page_count: read.pageCount,
        pages_text: texts,
        page_heads: heads,
        page_images: images.map((s) => s.data),
        page_images_pages: images.map((s) => s.p),
        page_images_type: "image/jpeg",
      });
      setFound(result);
      setDocType(result.doc_type === "owners_manual" ? "owners_manual" : "schedule");
      setMarket((MARKETS.find((m) => m.value === String(result.market ?? "").toUpperCase())?.value ?? "") as Market | "");
      setTitle(manualName(result));
      {
        const offered = (result.engines ?? []).map((e) => e.code.toUpperCase());
        const read = (result.engine_codes ?? []).map((c) => c.toUpperCase()).filter((c) => offered.includes(c));
        const real = (result.engines ?? []).filter((e) => read.includes(e.code.toUpperCase())).map((e) => e.code);
        setEngineChoice(real.length ? real : null);
        setEngineFromBook(real.length > 0);
        setChangingEngine(false);
      }
      setOffset(Number(result.page_offset ?? 0));
      setPdfPages(result.pages.map((p) => p.pdf_page));
      setStep("found");
    } catch (e: unknown) {
      // Roam could not read it. The car is never picked by hand, so the owner tries again or chooses another file.
      setError(e instanceof Error ? e.message : "Roam could not read this PDF. Try again, or choose another file.");
      setStep(readOk ? "found" : "choose");
    }
  };

  const chips = pageChips(pdfPages, offset);
  // The families the document is saved to: every catalogue family it fits. Opened from one model's row, that
  // model must be one of them. Nothing is picked by hand.
  const matched = found?.families ?? [];
  // Everything below comes from the manual itself, not from the catalogue.
  const modelYear = found ? manualYear(found) : null;
  const manualVehicle = found ? [found.make, found.model].filter(Boolean).join(" ") || (matched[0]?.name ?? "") : "";
  const countryName = found ? manualCountry(found) : "";
  // Only a server that works out the build run sends month_from; an older one sends years only.
  const hasRun = Boolean(found && "month_from" in found && found.year_from);
  const builtRun = hasRun && found ? builtRunLabel(found) : "";
  const fe = String(found?.first_edition_date ?? "").match(/^(\d{4})-(\d{2})/);
  const firstEdition = fe ? builtRunLabel({ year_from: Number(fe[1]), month_from: Number(fe[2]), year_to: Number(fe[1]), month_to: Number(fe[2]) }) : "";
  const engines = found?.engines ?? [];
  const engineAsked = engines.length > 1;
  const pickedEngines = engineChoice === "whole" ? [] : engineChoice ?? [];
  const togglePickedEngine = (code: string) =>
    setEngineChoice((cur) => {
      const list = cur === "whole" || cur == null ? [] : cur;
      const next = list.includes(code) ? list.filter((c) => c !== code) : [...list, code];
      return next.length ? next : null;
    });
  const presetMissing = Boolean(preset && found && !matched.some((f) => f.platform_id === preset.platformId));
  const targets = presetMissing ? [] : matched;
  const blocker = !file || !info
    ? "Choose the PDF."
    : !found
      ? "Roam could not read this document."
      : presetMissing
        ? "This document is for a different car."
        : !targets.length
          ? "This car is not in the catalogue."
          // An older server matches loosely (any Corolla for a Corolla manual). Never save on its say-so.
          : !("match_problem" in found)
            ? "Upload is off until Roam's new car matching is live."
          : !market || !countryName
        ? "Roam could not find the country."
        : engineAsked && engineChoice == null
          ? "Say which engine this book is for."
        : !title.trim()
            ? "Give the document a name."
            : !pdfPages.length
              ? "Add the pages to read."
              : "";

  const send = async () => {
    if (blocker || !file || !info || !market || !targets.length) return;
    setError("");
    try {
      // One book, one check: the book is saved once for every family it covers (2WD and 4WD), read once and
      // checked once; each value goes to the cars its own label names. The opened family is the main one.
      const main = targets.find((t) => t.platform_id === preset?.platformId) ?? targets[0];
      const others = targets.filter((t) => t.platform_id !== main.platform_id).map((t) => t.platform_id);
      // Without a build run from the book, the years are the widest the covered families span.
      const yearHint = { printed_date: modelYear ? String(modelYear) : found?.printed_date ?? null, year_from: found?.year_from ?? null };
      const spans = targets.map((t) => familyYears(t, yearHint));
      const froms = spans.map((y) => y.from).filter((y): y is number => y != null);
      const tos = spans.map((y) => y.to);
      const span = { from: froms.length ? Math.min(...froms) : null, to: tos.some((y) => y == null) ? null : Math.max(...(tos as number[])) };
      let firstId: string | null = null;
      {
        const target = main;
        const { manualId } = await uploadManual(
        token,
        {
          platform_id: target.platform_id,
          extra_platform_ids: others,
          // The book's own vehicle: only its cars are filled, never the Tank, Thor or Justy from a Roomy book.
          make: found?.make ?? null,
          model: found?.model ?? null,
          market,
          title: title.trim(),
          file_sha256: info.sha256,
          page_count: info.pageCount,
          page_from: Math.min(...pdfPages),
          page_to: Math.max(...pdfPages),
          file_bytes: file.size,
          doc_type: docType,
          pages: pdfPages,
          page_offset: offset,
          // The build run Roam worked out (first edition to the end of the catalogue version), else that family's years.
          ...(hasRun
            ? { year_from: found?.year_from ?? null, year_to: found?.year_to ?? null, month_from: found?.month_from ?? null, month_to: found?.month_to ?? null }
            : {
              year_from: span.from,
              year_to: span.to,
            }),
          printed_date: found?.printed_date ?? null,
          // Only asked when the model has more than one engine; one engine is settled by the cars themselves.
          ...(engineAsked ? { engine_codes: pickedEngines } : {}),
          country: countryName || null,
        },
        file,
        setStage,
        );
        firstId = firstId ?? manualId;
      }
      const home = preset?.platformId ?? targets[0].platform_id;
      onUploaded(firstId ?? "", home);
    } catch (e: unknown) {
      setStage("");
      setError(e instanceof Error ? e.message : "The document could not be uploaded.");
    }
  };

  const busy = stage !== "";
  const stageText =
    stage === "starting" ? "Getting ready…" : stage === "sending" ? "Sending the PDF…" : stage === "queueing" ? "Starting to read…" : "";
  // A read-only fact from the manual, drawn like the vehicle rows: icon, value, where it came from, a tick.
  const InfoCard = ({ icon, title, line, sure = true, testId }: { icon: string; title: string; line: string; sure?: boolean; testId?: string }) => (
    <div
      className={`flex min-h-[44px] items-center gap-3 rounded-2xl border px-3 py-2 ${sure ? "border-[#e3dfff] bg-[#faf8ff]" : "border-[#e0b44a] bg-[#fff8e6]"}`}
      data-testid={testId}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6d4aff] to-[#a855f7] text-[#ffffff] shadow-[0_6px_14px_-4px_rgba(109,74,255,0.5)]">
        <Icon name={icon} className="text-[20px]" />
      </span>
      <span className="flex-1">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="block text-[13px] text-[#484556]">{line}</span>
      </span>
      <Icon name={sure ? "check" : "info"} className={`text-[20px] ${sure ? "text-[#059669]" : "text-[#8a5a00]"}`} />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#1a1837]/40 p-6 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add a car document">
      <div className="relative w-full max-w-[720px] rounded-[28px] border border-[#ffffff]/70 bg-[#ffffff]/95 p-8 text-[#1a1837] shadow-[0_30px_80px_-20px_rgba(109,74,255,0.45)] backdrop-blur-xl" data-testid="mm-upload-manual">
        <button
          type="button"
          className="absolute right-6 top-6 flex h-11 w-11 items-center justify-center rounded-full border border-[#e3dfff] bg-[#ffffff] shadow-sm hover:bg-[#f6f2ff]"
          aria-label="Close"
          onClick={onClose}
          disabled={busy}
        >
          <Icon name="close" className="text-[20px]" />
        </button>

        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => void choose(e.target.files?.[0] ?? null)}
        />

        {step === "choose" ? (
          <>
            <h2 className={`${HEAD} text-[32px] font-extrabold`}>Add a car document</h2>
            <p className="mt-1 text-[15px] text-[#484556]">Drop in a maintenance sheet, a maintenance booklet or an owner's manual. Roam fills in the rest.</p>
            {error ? <p className="mt-4 rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#e11d48]">{error}</p> : null}
            <button
              type="button"
              className="mt-6 flex h-[260px] w-full flex-col items-center justify-center gap-2 rounded-[28px] border-2 border-dashed border-[#c4b5fd] bg-gradient-to-b from-[#faf5ff] to-[#f6f2ff] transition hover:from-[#f3e8ff]"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void choose(e.dataTransfer.files?.[0] ?? null);
              }}
            >
              <span className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-[#ffffff] shadow-[0_14px_30px_-10px_rgba(109,74,255,0.5)]">
                <Icon name="picture_as_pdf" className="text-[40px] text-[#e11d48]" />
                <Icon name="auto_awesome" className="absolute -right-3 -top-3 text-[22px] text-[#ffb020]" />
              </span>
              <span className={`${HEAD} mt-2 text-[24px] font-bold`}>Drop the PDF here</span>
              <span className="text-[13px] text-[#484556]">or</span>
              <span className={BTN_SECONDARY}>
                <Icon name="upload_file" className="text-[18px]" />
                Choose a PDF
              </span>
              <span className="text-[13px] text-[#484556]">Up to 100 MB</span>
            </button>
            <div className="mt-5 grid gap-3 md:grid-cols-3">
              {(
                [
                  ["event_repeat", "Maintenance sheet or booklet — when each part is changed", "#22d3ee", "#3b82f6"],
                  ["menu_book", "Owner's manual — oil, tyres, battery and bulbs", "#6d4aff", "#a855f7"],
                  ["translate", "Japanese or English", "#ff5f6d", "#ffc371"],
                ] as const
              ).map(([icon, text, c1, c2]) => (
                <div key={text} className="flex items-start gap-3 rounded-3xl bg-[#ffffff]/80 p-4 text-[13px] font-semibold shadow-sm">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#ffffff]"
                    style={{ backgroundImage: `linear-gradient(135deg, ${c1}, ${c2})`, boxShadow: `0 6px 14px -4px ${c1}88` }}
                  >
                    <Icon name={icon} className="text-[20px]" />
                  </span>
                  {text}
                </div>
              ))}
            </div>
            <div className="mt-8">
              <button type="button" className={BTN_DANGER} onClick={onClose}>
                <Icon name="close" className="text-[18px]" />
                Cancel
              </button>
            </div>
          </>
        ) : null}

        {step === "reading" ? (
          <div className="flex flex-col items-center py-10 text-center" data-testid="mm-upload-reading">
            <div className="relative flex h-40 w-64 items-end justify-center" aria-hidden="true">
              <div className="absolute bottom-0 h-32 w-28 -translate-x-[54px] -rotate-6 rounded-l-2xl rounded-r-md bg-[#ffffff] shadow-[0_18px_30px_-14px_rgba(29,27,58,0.45)]">
                <div className="space-y-2 p-4">
                  <div className="h-1.5 w-3/4 rounded bg-[#c9bfff]" />
                  <div className="h-1 w-full rounded bg-[#ede9fe]" />
                  <div className="h-1 w-5/6 rounded bg-[#ede9fe]" />
                  <div className="h-1 w-2/3 rounded bg-[#ede9fe]" />
                </div>
              </div>
              <div className="absolute bottom-0 h-32 w-28 translate-x-[54px] rotate-6 rounded-l-md rounded-r-2xl bg-[#ffffff] shadow-[0_18px_30px_-14px_rgba(29,27,58,0.45)]">
                <div className="space-y-2 p-4">
                  <div className="h-1.5 w-2/3 rounded bg-[#c9bfff]" />
                  <div className="h-1 w-full rounded bg-[#ede9fe]" />
                  <div className="h-1 w-3/4 rounded bg-[#ede9fe]" />
                </div>
                <div className="absolute inset-0 animate-pulse rounded-r-2xl bg-gradient-to-r from-transparent via-[#3b82f6]/15 to-transparent" />
              </div>
              <span className="absolute -top-1 right-6 flex h-14 w-14 items-center justify-center rounded-full bg-[#ffffff] shadow-lg">
                <Icon name="search" className="text-[28px] text-[#6d4aff]" />
              </span>
            </div>
            <p className={`${HEAD} mt-8 text-[28px] font-extrabold`}>Reading the pages…</p>
            <p className="mt-1 flex items-center gap-2 text-[14px] text-[#484556]">
              <Icon name="picture_as_pdf" className="text-[18px] text-[#e11d48]" />
              {file?.name}
              {file ? <span className="rounded-full bg-[#ede9fe] px-2 py-0.5 text-[12px] font-bold text-[#5427e6]">{(file.size / (1024 * 1024)).toFixed(1)} MB</span> : null}
            </p>
            <div className="mt-6 h-2 w-full max-w-md overflow-hidden rounded-full bg-[#ede9fe]">
              <div className="h-full animate-pulse rounded-full bg-gradient-to-r from-[#6d4aff] to-[#a855f7]" style={{ width: info ? "66%" : "25%" }} />
            </div>
            <div className="mt-6 grid w-full gap-3 sm:grid-cols-3">
              {(
                [
                  ["Opening the PDF", info ? "done" : "now"],
                  ["Finding the car, the country and the years…", info ? "now" : "later"],
                  ["Choosing the pages to read", "later"],
                ] as const
              ).map(([text, state]) => (
                <div
                  key={text}
                  className={`flex items-center gap-3 rounded-2xl p-3 text-left text-[13px] font-semibold ${state === "now" ? "bg-[#ffffff] shadow-[0_10px_24px_-12px_rgba(109,74,255,0.45)]" : "bg-[#ffffff]/60"} ${state === "later" ? "text-[#797588]" : ""}`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${state === "done" ? "bg-[#dcfce7] text-[#047857]" : state === "now" ? "bg-[#ede9fe] text-[#6d4aff]" : "bg-[#f6f2ff] text-[#a8a3bd]"}`}>
                    <Icon name={state === "done" ? "check" : state === "now" ? "sync" : "hourglass_empty"} className={`text-[18px] ${state === "now" ? "animate-spin" : ""}`} />
                  </span>
                  {text}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {step === "found" ? (
          <>
            <h2 className={`${HEAD} flex items-center gap-3 text-[28px] font-bold`}>
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#10b981] to-[#34d399] shadow-[0_8px_18px_-6px_rgba(16,185,129,0.6)]">
                <Icon name="check_circle" className="text-[24px] text-[#ffffff]" />
              </span>
              {found && !found.unsure.length ? "Roam found this" : "Roam found some of this"}
            </h2>
            <p className="mt-1 text-[15px] text-[#484556]">
              {scanned ? "This PDF is a scan, so Roam read the first pages as pictures. " : ""}
              Check it, then press Upload.
            </p>
            {error ? (
              <p className="mt-4 rounded-2xl border border-[#f3c5c4] bg-[#fdecec] px-3 py-2 text-[14px] text-[#a83836]" role="alert">
                {error}
              </p>
            ) : null}

            <div className="mt-5 flex items-center gap-3 rounded-2xl bg-[#f6f2ff] p-4">
              <Icon name="picture_as_pdf" className="text-[32px] text-[#a83836]" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[15px]">{file?.name}</p>
                <p className="text-[13px] text-[#484556]">
                  {file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : ""} · {info?.pageCount ?? "?"} pages
                </p>
              </div>
              <button type="button" className={BTN_SECONDARY} onClick={() => inputRef.current?.click()} disabled={busy}>
                Choose another file
              </button>
            </div>

            <div className="mt-6 space-y-6">
              <div>
                <p className="text-[15px] font-semibold">What is it?</p>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {(
                    [
                      { value: "schedule" as const, icon: "event_repeat", title: "Service schedule", line: "When each part is changed" },
                      { value: "owners_manual" as const, icon: "menu_book", title: "Owner's manual", line: "Oil, tyres, battery and bulbs" },
                    ] as const
                  ).map((o) => {
                    const on = docType === o.value;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        aria-pressed={on}
                        className={`relative rounded-2xl border p-4 text-left ${on ? "border-2 border-[#6d4aff] bg-[#f6f2ff]" : "border-[#e3dfff] bg-[#ffffff]"}`}
                        onClick={() => setDocType(o.value)}
                      >
                        <Pill tone={o.value === "schedule" ? "blue" : "slate"} icon={o.icon}>
                          {o.title}
                        </Pill>
                        {on ? <Icon name="check_circle" className="absolute right-3 top-3 text-[22px] text-[#6d4aff]" /> : null}
                        <span className="mt-2 block text-[14px] text-[#484556]">{o.line}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-[15px] font-semibold">Vehicle</p>
                {targets.length ? (
                  <div className="mt-2 space-y-2" data-testid="mm-upload-matches">
                    {targets.map((f) => (
                      <div key={f.platform_id} className="flex min-h-[60px] items-center gap-3 rounded-2xl border border-[#e3dfff] bg-[#faf8ff] px-3 py-2">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff5f6d] to-[#ffc371] text-[#ffffff] shadow-[0_6px_14px_-4px_rgba(255,95,109,0.5)]">
                          <Icon name="directions_car" className="text-[20px]" />
                        </span>
                        <span className="flex-1">
                          <span className="block text-[15px] font-medium">
                            {[manualVehicle, modelYear].filter(Boolean).join(" ")}
                          </span>
                          {drivetrainOf(f.label) ? (
                            <span className="block text-[13px] text-[#484556]">{drivetrainOf(f.label)}</span>
                          ) : null}
                        </span>
                        <Icon name="check" className="text-[20px] text-[#059669]" />
                      </div>
                    ))}
                    {builtRun ? (
                      <InfoCard
                        icon="calendar_month"
                        title={`Built ${builtRun}`}
                        line={firstEdition ? `From the first edition (${firstEdition}) to the end of this version in your catalogue` : "From the manual and your catalogue"}
                        testId="mm-upload-built"
                      />
                    ) : modelYear ? (
                      <InfoCard icon="calendar_month" title={`Model year ${modelYear}`} line={fieldReason("model_year") || "From the manual"} sure={fieldSure("model_year")} />
                    ) : (
                      <InfoCard icon="calendar_month" title="Year not printed" line="The manual does not print its model year." sure={false} />
                    )}
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-start gap-4 rounded-3xl bg-gradient-to-br from-[#fff1f2] to-[#ffe4e6] p-5 text-[14px] text-[#9f1239] shadow-sm" role="alert" data-testid="mm-upload-no-match">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#ffffff] text-[#e11d48] shadow-sm">
                      <Icon name="no_crash" className="text-[26px]" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-3">
                    <p className="leading-relaxed">
                    {!found ? (
                      "Roam could not read which car this is. Try again, or choose another file."
                    ) : presetMissing ? (
                      <>
                        This document is for {matched.length ? matched.map((f) => f.label || f.name).join(" and ") : [found.make, found.model].filter(Boolean).join(" ") || "another car"}, not {preset?.name}. It can't be added here.
                      </>
                    ) : found.match_problem === "several_generations" ? (
                      <>
                        {[found.make, found.model].filter(Boolean).join(" ")} is in your catalogue more than once, for different years. This
                        manual prints no model year or chassis code, so Roam can&apos;t tell which one it is for, and it is not uploaded.
                      </>
                    ) : (
                      <>
                        {[found.make, found.model, modelYear].filter(Boolean).join(" ") || "This car"}
                        {found.model_codes?.length ? ` (${found.model_codes.join(", ")})` : ""} is not in your catalogue. Add it to the catalogue first, then upload this document.
                      </>
                    )}
                    </p>
                    <button type="button" className={BTN_SECONDARY} onClick={() => inputRef.current?.click()} disabled={busy}>
                      <Icon name="upload_file" className="text-[18px]" />
                      Choose another file
                    </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <p className="text-[15px] font-semibold">Country</p>
                {countryName ? (
                  <div className="mt-2">
                    <InfoCard icon="public" title={countryName} line={fieldReason("market") || "From the manual"} sure={fieldSure("market")} testId="mm-upload-country" />
                  </div>
                ) : (
                  <p className="mt-2 rounded-3xl bg-gradient-to-br from-[#fff1f2] to-[#ffe4e6] px-5 py-4 text-[14px] text-[#9f1239] shadow-sm" role="alert">
                    Roam could not find which country this manual is for. Try again, or choose another file.
                  </p>
                )}
              </div>

              {engineAsked ? (
                <div data-testid="mm-upload-engine">
                  <p className="text-[15px] font-semibold">Engine</p>
                  <p className="mt-1 text-[13px] text-[#484556]">
                    {engineFromBook && !changingEngine
                      ? "Roam read the engine in the book, so you do not need to choose."
                      : found?.engine || (found?.engine_codes ?? []).length
                      ? `The book says: ${[found?.engine, ...(found?.engine_codes ?? [])].filter(Boolean).join(" · ")}. Check it on the book's engine page.`
                      : "Roam did not find the engine in the book. Look at its engine page and choose."}{" "}
                    Its values only go on cars with this engine.
                  </p>
                  {engineFromBook && !changingEngine && engineChoice !== "whole" && pickedEngines.length ? (
                    <div className="mt-2 flex flex-wrap items-center gap-3" data-testid="mm-upload-engine-read">
                      <span className="inline-flex min-h-[44px] items-center rounded-full bg-[#dcfce7] px-4 text-[14px] font-semibold text-[#166534]">
                        {pickedEngines.join(" + ")} · read from the book
                      </span>
                      <button type="button" className={`${BTN_SECONDARY} min-h-[44px]`} onClick={() => setChangingEngine(true)} data-testid="mm-upload-engine-change">
                        Change
                      </button>
                    </div>
                  ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {engines.map((e) => {
                      const on = engineChoice !== "whole" && pickedEngines.includes(e.code);
                      return (
                        <button key={e.code} type="button" aria-pressed={on} className={`${on ? BTN_PRIMARY : BTN_SECONDARY} min-h-[44px]`} onClick={() => togglePickedEngine(e.code)} data-testid="mm-upload-engine-option">
                          {e.code}
                          {e.type ? ` · ${e.type}` : ""} · {e.cars} car{e.cars === 1 ? "" : "s"}
                        </button>
                      );
                    })}
                    <button type="button" aria-pressed={engineChoice === "whole"} className={`${engineChoice === "whole" ? BTN_PRIMARY : BTN_SECONDARY} min-h-[44px]`} onClick={() => setEngineChoice("whole")} data-testid="mm-upload-engine-whole">
                      It covers every engine
                    </button>
                  </div>
                  )}
                </div>
              ) : null}

              <div>
                <p className="text-[15px] font-semibold">Name</p>
                <p className="mt-2 text-[15px]" data-testid="mm-upload-name">{title}</p>
              </div>

              <div>
                <p className="text-[15px] font-semibold">Pages to read</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {chips.map((c) => (
                    <span key={c.label} className="inline-flex h-9 items-center gap-1 rounded-full bg-[#ede9fe] pl-3 pr-1 font-mono text-[13px] font-semibold text-[#5427e6]">
                      {c.label}
                      <button
                        type="button"
                        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[#ffffff]"
                        aria-label={`Remove pages ${c.label}`}
                        onClick={() => setPdfPages((prev) => prev.filter((p) => !c.pages.includes(p)))}
                      >
                        <Icon name="close" className="text-[16px]" />
                      </button>
                    </span>
                  ))}
                  <input
                    className="h-9 w-36 rounded-full border border-[#e3dfff] px-3 font-mono text-[13px]"
                    placeholder="e.g. 402–407"
                    value={addInput}
                    onChange={(e) => setAddInput(e.target.value)}
                    aria-label="Pages to add"
                  />
                  <button
                    type="button"
                    className={`${BTN_SECONDARY} h-9 text-[13px]`}
                    disabled={!addInput.trim() || !info}
                    onClick={() => {
                      if (!info) return;
                      const add = parsePrintedPages(addInput, offset, info.pageCount);
                      setPdfPages((prev) => [...new Set([...prev, ...add])].sort((a, b) => a - b));
                      setAddInput("");
                    }}
                  >
                    <Icon name="add" className="text-[16px]" />
                    Add pages
                  </button>
                </div>
                {info && chips.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {chips.slice(0, 6).map((c) => (
                      <figure key={c.label} className="flex flex-col items-center gap-1">
                        <Thumb info={info} pdfPage={c.pages[0]} />
                        <figcaption className="font-mono text-[11px] text-[#484556]">{c.label.split("–")[0]}</figcaption>
                      </figure>
                    ))}
                  </div>
                ) : null}
                {pdfPages.length && info ? (
                  <p className="mt-2 text-[13px] text-[#059669]">
                    {pdfPages.length} page{pdfPages.length === 1 ? "" : "s"} to read
                    {info.pageCount > pdfPages.length ? ` instead of ${info.pageCount}` : ""}
                    {found?.pages.length ? ` — ${found.pages[0].reason}` : ""}
                  </p>
                ) : null}
                {offset ? (
                  <p className="mt-1 text-[12px] text-[#484556]">Page numbers are the ones printed in the book (printed = PDF page − {offset}).</p>
                ) : null}
              </div>

            </div>

            <div className="mt-8 flex items-center justify-between gap-3">
              <button type="button" className={BTN_DANGER} onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <div className="text-right">
                <button type="button" className={BTN_PRIMARY} onClick={() => void send()} disabled={busy || Boolean(blocker)}>
                  <Icon name="upload" className="text-[20px]" />
                  {busy ? stageText : "Add to library"}
                </button>
                {blocker && !busy ? <p className="mt-1 text-[13px] text-[#484556]">{blocker}</p> : null}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}


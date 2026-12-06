/**
 * B4 "Choose the right figure" (docs/stitch/manuals-choose-figure-dominion-prompt.txt, screens 2–5): one unclear table of
 * a book, settled in one go. The book's page sits beside the figures; each figure gets its cars (or "Not for our cars");
 * "Use these" saves the whole table. Two figures on one car with no words to tell them apart turn the card rose and the
 * button waits. Saved shows what changed, with an undo.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  decideTable,
  getBookTables,
  undoTableDecision,
  type BookTablesAnswer,
  type DecideTable,
  type TableCar,
  type TableDecideAnswer,
  type TableFigure,
} from "./manualsApi";
import { PdfPagePreview } from "./PdfPagePreview";
import {
  choiceCount,
  conflictLine,
  decideBody,
  emptyPicks,
  guideSteps,
  figureConflicts,
  figureStatus,
  pagesText,
  printedPage,
  quickGroups,
  settledCount,
  summaryLine,
  tableItemName,
  toneOf,
  type Picks,
} from "./chooseFigureModel";
import { HEAD, LIcon, LibraryCanvas } from "./library/libraryUi";

const INKC = "text-[#1d1b3a]";
const SOFTC = "text-[#5e5b7a]";
const BTN_PRIMARY =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-[#4500d8] to-[#6d4aff] px-6 text-[15px] font-semibold text-[#ffffff] shadow-[0_12px_28px_-8px_rgba(109,74,255,0.45)] transition-transform duration-150 ease-out hover:-translate-y-0.5";
const BTN_PRIMARY_OFF =
  "inline-flex min-h-[48px] cursor-not-allowed items-center justify-center gap-2 rounded-[14px] bg-[#ede9fe] px-6 text-[15px] font-semibold text-[#5e5b7a]";
const BTN_SECOND =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] border border-[#6d4aff]/25 bg-[#ffffff]/80 px-4 text-[13px] font-semibold text-[#4500d8] backdrop-blur-md transition-colors duration-150 hover:bg-[#ede9fe]/60 disabled:cursor-not-allowed disabled:opacity-50";
const BTN_SECOND_LG = BTN_SECOND.replace("min-h-[44px]", "min-h-[48px]").replace("text-[13px]", "text-[15px]");
const BTN_CLEAR =
  "inline-flex min-h-[44px] items-center justify-center rounded-[14px] border border-[#e2ddf8] bg-[#ffffff]/80 px-4 text-[13px] font-semibold text-[#5e5b7a] transition-colors duration-150 hover:bg-[#f6f4ff]";
const BTN_DANGER =
  "inline-flex min-h-[44px] items-center justify-center rounded-[14px] border border-[#e11d48]/35 bg-[#ffffff] px-4 text-[13px] font-semibold text-[#e11d48] transition-colors duration-150 hover:bg-[#ffe4e6] disabled:cursor-not-allowed disabled:opacity-50";
const PANEL = "rounded-[32px] border border-[#ffffff]/60 bg-[#ffffff]/75 backdrop-blur-xl";

type Props = {
  token: string;
  manualId: string;
  bookTitle: string;
  tableId: string;
  canDecide: boolean;
  onBack: () => void;
  onOpenBook: () => void;
  onChanged?: () => void;
};

type Saved = { table: DecideTable; picks: Picks; answer: TableDecideAnswer; at: Date };

function Pill({ tone, icon, children, testId }: { tone: "decide" | "choice" | "conflict" | "muted" | "saved"; icon?: string; children: string; testId?: string }) {
  const cls = {
    decide: "bg-[#fff3d6] text-[#92400e] shadow-[0_4px_14px_rgba(255,176,32,0.22)]",
    choice: "bg-[#cffafe] text-[#1d1b3a]",
    conflict: "bg-[#ffe4e6] text-[#1d1b3a]",
    muted: "bg-[#f1f5f9] text-[#475569]",
    saved: "bg-[#dcfce7] text-[#1d1b3a]",
  }[tone];
  const iconCls = { decide: "text-[#ffb020]", choice: "text-[#0891b2]", conflict: "text-[#e11d48]", muted: "", saved: "text-[#059669]" }[tone];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-4 py-1 text-[13px] font-semibold ${cls}`} data-testid={testId}>
      {icon ? <LIcon name={icon} fill className={`text-[16px] ${iconCls}`} /> : null}
      {children}
    </span>
  );
}

function Badge({ index, small }: { index: number; small?: boolean }) {
  const tone = toneOf(index);
  return (
    <span className={`${small ? "h-7 w-7 text-[13px]" : "h-8 w-8 text-[15px]"} ${HEAD} inline-flex shrink-0 items-center justify-center rounded-full font-bold ${tone.badge}`}>
      {index + 1}
    </span>
  );
}

function CarChip({ car, picked, index, onToggle, disabled }: { car: TableCar; picked: boolean; index: number; onToggle: () => void; disabled?: boolean }) {
  const tone = toneOf(index);
  return (
    <button
      type="button"
      aria-pressed={picked}
      disabled={disabled}
      onClick={onToggle}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-1 shadow-sm transition-colors duration-150 disabled:cursor-not-allowed ${
        picked ? `border-2 ${tone.ring} ${tone.tint}` : "border border-[#e2ddf8] bg-[#ffffff]/85 hover:border-[#6d4aff]"
      } ${INKC}`}
    >
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ff5f6d] to-[#ffc371] text-[#ffffff]">
        <LIcon name="directions_car" fill className="text-[14px]" />
      </span>
      <span className="text-[13px] font-semibold">{car.name}</span>
      {car.years ? <span className={`text-[13px] ${SOFTC}`}>{car.years}</span> : null}
      {picked ? <LIcon name="check_circle" fill className={`text-[18px] ${tone.tick}`} /> : null}
    </button>
  );
}

function Words({ figure }: { figure: TableFigure }) {
  const ticked = figure.suggested?.length ?? 0;
  const look = figure.unchecked ?? [];
  return (
    <div className="flex flex-col gap-2">
      {figure.words ? (
        <p className={`rounded-[12px] bg-[#f6f4ff] px-4 py-2 text-[15px] italic ${INKC}`}>&ldquo;{figure.words}&rdquo;</p>
      ) : (
        <p className="rounded-[12px] bg-[#f1f5f9] px-4 py-2 text-[15px] italic text-[#475569]">The book prints no words for this figure</p>
      )}
      {ticked ? (
        <p className="flex items-start gap-2 text-[14px] text-[#047857]" data-testid={`mlib-figure-ticked-${figure.id}`}>
          <LIcon name="auto_awesome" className="text-[18px]" />
          {`Roam ticked ${ticked} car${ticked === 1 ? "" : "s"} from these words. Check ${ticked === 1 ? "it" : "them"}.`}
        </p>
      ) : null}
      {look.length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[12px] bg-[#fff7e6] px-4 py-2 text-[14px] text-[#92400e]" data-testid={`mlib-figure-lookup-${figure.id}`}>
          <LIcon name="travel_explore" className="text-[18px]" />
          <span className="font-semibold">Find out which cars have:</span>
          {look.map((w) => (
            <span key={w} className="rounded-full bg-[#ffffff] px-3 py-1 font-semibold">
              {w}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function HowToFinish({ steps }: { steps: string[] }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-[#c4b5fd] bg-[#f6f4ff] p-6" data-testid="mlib-choose-figure-guide">
      <h3 className={`${HEAD} flex items-center gap-2 text-[18px] font-bold ${INKC}`}>
        <LIcon name="lightbulb" className="text-[22px] text-[#6d4aff]" />
        How to finish this table
      </h3>
      <ol className="flex flex-col gap-2">
        {steps.map((step, i) => (
          <li key={step} className={`flex items-start gap-3 text-[15px] ${INKC}`}>
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#6d4aff] text-[13px] font-bold text-white">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ChooseFigurePage({ token, manualId, bookTitle, tableId, canDecide, onBack, onOpenBook, onChanged }: Props) {
  const [answer, setAnswer] = useState<BookTablesAnswer | null>(null);
  const [loadError, setLoadError] = useState("");
  const [currentId, setCurrentId] = useState(tableId);
  const [picks, setPicks] = useState<Picks>({});
  const [page, setPage] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const next = await getBookTables(token, manualId);
      setAnswer(next);
      return next;
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : "The tables could not be read.");
      return null;
    }
  }, [token, manualId]);

  useEffect(() => {
    void load();
  }, [load]);

  const table = answer?.tables.find((t) => t.id === currentId) ?? null;
  const offset = answer?.page_offset ?? 0;
  const cars = answer?.cars ?? [];
  const carName = useMemo(() => new Map(cars.map((c) => [c.id, c.name])), [cars]);

  useEffect(() => {
    if (!table) return;
    setPicks(emptyPicks(table));
    setPage(table.pages[0] ?? null);
    setSaveError("");
    // A new table opens fresh; the same table re-read keeps nothing stale.
  }, [table?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const item = table ? tableItemName(table) : saved ? tableItemName(saved.table) : "";
  const shownTable = saved?.table ?? table;
  const subtitle = shownTable ? [tableItemName(shownTable), pagesText(shownTable.pages, offset), bookTitle].filter(Boolean).join(" · ") : bookTitle;

  const save = async (body: ReturnType<typeof decideBody>, used: Picks) => {
    if (!table) return;
    setBusy(true);
    setSaveError("");
    try {
      const out = await decideTable(token, manualId, body);
      setSaved({ table, picks: used, answer: out, at: new Date() });
      onChanged?.();
      await load();
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : "The table could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (!saved) return;
    setBusy(true);
    setSaveError("");
    try {
      await undoTableDecision(token, saved.answer.decision_id);
      const id = saved.table.id;
      setSaved(null);
      onChanged?.();
      await load();
      setCurrentId(id);
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : "The decision could not be undone.");
    } finally {
      setBusy(false);
    }
  };

  const nextTable = saved ? answer?.tables.find((t) => t.id !== saved.table.id) ?? null : null;

  return (
    <LibraryCanvas testId="mlib-choose-figure">
      <div>
        <button type="button" className={BTN_SECOND_LG} onClick={onBack}>
          <LIcon name="arrow_back" className="text-[18px]" />
          {bookTitle}
        </button>
      </div>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1">
          <h2 className={`${HEAD} text-[34px] font-extrabold leading-[42px] tracking-[-0.6px] ${INKC}`}>Choose the right figure</h2>
          <p className={`text-[15px] ${SOFTC}`}>{subtitle}</p>
        </div>
        {saved ? <Pill tone="saved" icon="check_circle">Saved</Pill> : table ? <Pill tone="decide" icon="wb_sunny">To decide</Pill> : null}
      </div>

      {loadError ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[20px] bg-[#ffe4e6] px-6 py-4 text-[15px] text-[#e11d48]">
          <LIcon name="info" fill className="text-[20px]" />
          <span className="flex-1">The tables could not be read ({loadError}).</span>
          <button type="button" className={BTN_SECOND} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      {saved ? (
        <SavedView
          saved={saved}
          cars={cars}
          busy={busy}
          error={saveError}
          canUndo={canDecide}
          next={nextTable}
          onUndo={() => void undo()}
          onBack={onBack}
          onNext={(id) => {
            setSaved(null);
            setCurrentId(id);
          }}
        />
      ) : !answer && !loadError ? (
        <section className={`${PANEL} p-8`} aria-live="polite">
          <p className={`flex items-center gap-2 text-[15px] ${SOFTC}`}>
            <LIcon name="hourglass_empty" className="text-[20px] text-[#6d4aff]" />
            Loading the book&apos;s table…
          </p>
        </section>
      ) : answer && !table ? (
        <section className={`${PANEL} flex flex-col items-start gap-4 p-8`} data-testid="mlib-choose-figure-gone">
          <h3 className={`${HEAD} text-[22px] font-bold ${INKC}`}>This table is no longer waiting</h3>
          <p className={`text-[15px] ${SOFTC}`}>Someone settled it, or Roam placed its figures by itself. Nothing is lost.</p>
          <button type="button" className={BTN_SECOND_LG} onClick={onBack}>
            Back to the book
          </button>
        </section>
      ) : table ? (
        <TablePanel
          token={token}
          manualId={manualId}
          table={table}
          cars={cars}
          carName={carName}
          offset={offset}
          picks={picks}
          setPicks={setPicks}
          page={page}
          setPage={setPage}
          zoom={zoom}
          setZoom={setZoom}
          busy={busy}
          canDecide={canDecide}
          error={saveError}
          item={item}
          onOpenBook={onOpenBook}
          onSave={() => void save(decideBody(table, picks), picks)}
          onSetAside={() => {
            const all: Picks = {};
            for (const f of table.figures) all[f.id] = { cars: [], aside: true };
            void save(decideBody(table, all), all);
          }}
        />
      ) : null}
    </LibraryCanvas>
  );
}

function TablePanel(props: {
  token: string;
  manualId: string;
  table: DecideTable;
  cars: TableCar[];
  carName: Map<string, string>;
  offset: number;
  picks: Picks;
  setPicks: (fn: (p: Picks) => Picks) => void;
  page: number | null;
  setPage: (p: number) => void;
  zoom: number;
  setZoom: (fn: (z: number) => number) => void;
  busy: boolean;
  canDecide: boolean;
  error: string;
  item: string;
  onOpenBook: () => void;
  onSave: () => void;
  onSetAside: () => void;
}) {
  const { token, manualId, table, cars, carName, offset, picks, setPicks, setPage, zoom, setZoom, busy, canDecide, error } = props;
  // The table's first page until the person picks another (the first paint never waits for the effect).
  const page = props.page != null && table.pages.includes(props.page) ? props.page : (table.pages[0] ?? null);
  const conflicts = figureConflicts(table, picks);
  const settled = settledCount(table, picks);
  const total = table.figures.length;
  const ready = settled === total && conflicts.size === 0;
  const summary = summaryLine(table, picks, cars);
  const groups = quickGroups(cars);

  const setFigure = (id: string, fn: (p: { cars: string[]; aside: boolean }) => { cars: string[]; aside: boolean }) =>
    setPicks((all) => ({ ...all, [id]: fn(all[id] ?? { cars: [], aside: false }) }));

  return (
    <section className={`${PANEL} flex flex-col gap-8 p-6 shadow-[0_30px_80px_-20px_rgba(109,74,255,0.45)] lg:p-8`} data-testid="mlib-choose-figure-panel">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-5">
          <div className="relative rounded-[16px] border border-[#e2ddf8] bg-[#ffffff] p-4 shadow-[0_18px_40px_-12px_rgba(29,27,58,0.16)]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-full bg-[#ede9fe] px-4 py-1 text-[13px] font-semibold text-[#4500d8]">
                page {page != null ? printedPage(page, offset) : "—"}
              </span>
              {table.pages.length > 1 ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Pages of this table">
                  {table.pages.map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={p === page}
                      onClick={() => setPage(p)}
                      className={`min-h-[44px] rounded-full px-4 text-[13px] font-semibold ${
                        p === page ? "bg-gradient-to-r from-[#4500d8] to-[#6d4aff] text-[#ffffff]" : "border border-[#e2ddf8] bg-[#ffffff] text-[#5e5b7a]"
                      }`}
                    >
                      page {printedPage(p, offset)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="overflow-auto">
              {page != null ? <PdfPagePreview token={token} manualId={manualId} page={page} width={Math.round(440 * zoom)} zoomable={false} showNumber={false} /> : null}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Zoom out"
                disabled={zoom <= 1}
                onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
                className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full border border-[#e2ddf8] bg-[#ffffff]/85 shadow-sm hover:bg-[#ffffff] disabled:opacity-40"
              >
                <LIcon name="remove" className="text-[20px]" />
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                disabled={zoom >= 3}
                onClick={() => setZoom((z) => Math.min(3, z + 0.5))}
                className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full border border-[#e2ddf8] bg-[#ffffff]/85 shadow-sm hover:bg-[#ffffff] disabled:opacity-40"
              >
                <LIcon name="add" className="text-[20px]" />
              </button>
            </div>
            <button type="button" className={BTN_SECOND_LG} onClick={props.onOpenBook}>
              Open the whole book
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-7">
          <HowToFinish steps={guideSteps(table, cars)} />
          <p className={`text-[15px] font-semibold ${SOFTC}`}>
            {total} figure{total === 1 ? "" : "s"} · {cars.length} car version{cars.length === 1 ? "" : "s"} · give each figure its cars
          </p>
          {table.figures.map((figure, index) => {
            const pick = picks[figure.id] ?? { cars: [], aside: false };
            const status = figureStatus(table, picks, figure, conflicts);
            const tone = toneOf(index);
            const pageChip = table.pages.length > 1 && figure.page != null ? `page ${printedPage(figure.page, offset)}` : null;

            if (status === "aside") {
              return (
                <article key={figure.id} className={`flex flex-col gap-2 rounded-[20px] border-l-[6px] ${tone.stripe} bg-[#ffffff]/75 p-4 opacity-90 shadow-sm`} data-testid={`mlib-figure-${index}`}>
                  <header className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <Badge index={index} small />
                      <h3 className={`${HEAD} text-[22px] font-bold ${SOFTC}`}>{figure.value_text}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <Pill tone="muted">Not for our cars</Pill>
                      <button type="button" className={BTN_SECOND} onClick={() => setFigure(figure.id, () => ({ cars: [], aside: false }))}>
                        Undo
                      </button>
                    </div>
                  </header>
                  {figure.words ? (
                    <p className={`rounded-[12px] bg-[#f6f4ff] px-4 py-1 text-[15px] italic ${SOFTC}`}>&ldquo;{figure.words}&rdquo;</p>
                  ) : null}
                </article>
              );
            }

            const conflict = conflicts.get(figure.id);
            const shared = status === "choice" ? choiceCount(table, picks, figure) : 0;
            return (
              <article key={figure.id} className={`flex flex-col gap-4 rounded-[20px] border-l-[6px] ${tone.stripe} bg-[#ffffff] p-6 shadow-sm`} data-testid={`mlib-figure-${index}`}>
                <header className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <Badge index={index} />
                    <h3 className={`${HEAD} text-[28px] font-extrabold tracking-[-0.4px] ${INKC}`}>{figure.value_text}</h3>
                    {pageChip ? <span className={`text-[13px] font-semibold ${SOFTC}`}>{pageChip}</span> : null}
                  </div>
                  {status === "none" ? (
                    <Pill tone="decide" icon="wb_sunny">No cars yet</Pill>
                  ) : status === "conflict" ? (
                    <Pill tone="conflict" icon="info" testId={`mlib-figure-${index}-rose`}>Needs words</Pill>
                  ) : status === "choice" ? (
                    <Pill tone="choice" icon="call_split">{`Choice on ${shared} car${shared === 1 ? "" : "s"}`}</Pill>
                  ) : (
                    <Pill tone="saved" icon="check_circle">{`${pick.cars.length} car${pick.cars.length === 1 ? "" : "s"}`}</Pill>
                  )}
                </header>

                <Words figure={figure} />

                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`text-[13px] font-semibold ${SOFTC}`}>For these cars:</span>
                    <div className="flex flex-wrap items-center gap-2">
                      {groups.map((g) => (
                        <button
                          key={g.label}
                          type="button"
                          className={BTN_SECOND}
                          disabled={!canDecide}
                          onClick={() => setFigure(figure.id, (p) => ({ ...p, cars: [...new Set([...p.cars, ...g.ids])] }))}
                        >
                          {g.label}
                        </button>
                      ))}
                      {groups.length === 0 ? (
                        <button type="button" className={BTN_SECOND} disabled={!canDecide} onClick={() => setFigure(figure.id, (p) => ({ ...p, cars: cars.map((c) => c.id) }))}>
                          All cars
                        </button>
                      ) : null}
                      <button type="button" className={BTN_CLEAR} disabled={!canDecide} onClick={() => setFigure(figure.id, (p) => ({ ...p, cars: [] }))}>
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {cars.map((car) => (
                      <CarChip
                        key={car.id}
                        car={car}
                        index={index}
                        disabled={!canDecide}
                        picked={pick.cars.includes(car.id)}
                        onToggle={() =>
                          setFigure(figure.id, (p) => ({
                            ...p,
                            cars: p.cars.includes(car.id) ? p.cars.filter((c) => c !== car.id) : [...p.cars, car.id],
                          }))
                        }
                      />
                    ))}
                  </div>
                </div>

                {status === "choice" ? (
                  <p className={`pt-1 text-[13px] ${SOFTC}`}>
                    Each of these cars gets {figure.value_text} and the other figure as choices, named by the book&apos;s words.
                  </p>
                ) : null}

                {conflict ? (
                  <div className="flex flex-col gap-4 rounded-[12px] border border-[#e11d48]/30 bg-[#ffe4e6] p-4" data-testid={`mlib-figure-${index}-conflict`}>
                    <div className="flex items-start gap-2">
                      <LIcon name="info" fill className="mt-0.5 shrink-0 text-[20px] text-[#e11d48]" />
                      <p className={`text-[15px] ${INKC}`}>{conflictLine(conflict.cars.map((c) => carName.get(c) ?? "A car"), conflict.others)}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        className={BTN_SECOND}
                        onClick={() => setFigure(figure.id, (p) => ({ ...p, cars: p.cars.filter((c) => !conflict.cars.includes(c)) }))}
                      >
                        Clear these cars
                      </button>
                      <button type="button" className={BTN_DANGER} onClick={() => setFigure(figure.id, () => ({ cars: [], aside: true }))}>
                        Not for our cars
                      </button>
                    </div>
                  </div>
                ) : (
                  <footer className="flex justify-end pt-1">
                    <button type="button" className={BTN_DANGER} disabled={!canDecide} onClick={() => setFigure(figure.id, () => ({ cars: [], aside: true }))}>
                      Not for our cars
                    </button>
                  </footer>
                )}
              </article>
            );
          })}
        </div>
      </div>

      {summary ? (
        <div className="flex items-start gap-4 rounded-[16px] border border-[#e2ddf8] bg-[#f6f4ff] px-6 py-4" data-testid="mlib-choose-figure-summary">
          <LIcon name="info" fill className="mt-0.5 shrink-0 text-[22px] text-[#4500d8]" />
          <p className={`text-[15px] ${INKC}`}>{summary}</p>
        </div>
      ) : null}

      {error ? (
        <p className="flex items-start gap-2 rounded-[16px] bg-[#ffe4e6] px-6 py-4 text-[15px] text-[#e11d48]" role="alert">
          <LIcon name="info" fill className="mt-0.5 text-[20px]" />
          {error}
        </p>
      ) : null}

      <div className="sticky bottom-4 z-20 flex flex-col justify-between gap-4 rounded-[20px] border border-[#e2ddf8] bg-[#ffffff]/90 px-6 py-4 shadow-sm backdrop-blur-xl sm:flex-row sm:items-center">
        <p className={`text-[15px] font-semibold tabular-nums ${SOFTC}`} data-testid="mlib-choose-figure-settled">
          {settled} of {total} figure{total === 1 ? "" : "s"} settled
        </p>
        <div className="flex flex-col items-end gap-1">
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" className={BTN_SECOND_LG} disabled={busy || !canDecide} onClick={props.onSetAside}>
              Set this table aside
            </button>
            <button
              type="button"
              className={ready && canDecide && !busy ? BTN_PRIMARY : BTN_PRIMARY_OFF}
              disabled={!ready || !canDecide || busy}
              onClick={props.onSave}
            >
              {busy ? "Saving…" : "Use these"}
            </button>
          </div>
          {!canDecide ? (
            <p className={`text-[13px] ${SOFTC}`}>Only an owner can decide a table</p>
          ) : !ready ? (
            <p className={`text-[13px] ${SOFTC}`}>{conflicts.size ? "Fix the rose card first" : "Give each figure its cars, or mark it not for our cars"}</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function SavedView({
  saved,
  cars,
  busy,
  error,
  canUndo,
  next,
  onUndo,
  onBack,
  onNext,
}: {
  saved: Saved;
  cars: TableCar[];
  busy: boolean;
  error: string;
  canUndo: boolean;
  next: DecideTable | null;
  onUndo: () => void;
  onBack: () => void;
  onNext: (id: string) => void;
}) {
  const { table, picks, answer, at } = saved;
  const item = tableItemName(table);
  const written = new Map(answer.figures.map((f) => [f.row_id, f]));
  const allAside = table.figures.every((f) => picks[f.id]?.aside);
  // Cars the database would not write, grouped by its own reason (newer edition, another car's figure, …).
  const refusedByReason = new Map<string, number>();
  for (const f of answer.figures) {
    for (const r of f.refused ?? []) refusedByReason.set(r.reason, (refusedByReason.get(r.reason) ?? 0) + 1);
  }
  const refusedLines = [...refusedByReason].map(([reason, n]) => {
    const why = reason.replace(/[.\s]+$/, "");
    return `${n} car${n === 1 ? " was" : "s were"} left out: ${why}.`;
  });
  const when = at.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const line = [
    summaryLine(table, picks, cars),
    ...refusedLines,
    `Saved ${when}.`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <section className="flex flex-col items-start gap-6 rounded-[32px] border border-[#10b981]/35 bg-[#ffffff]/85 p-8 shadow-[0_24px_60px_-16px_rgba(16,185,129,0.28)] backdrop-blur-xl sm:flex-row sm:items-center" data-testid="mlib-choose-figure-saved">
        <div className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#dcfce7] text-[#059669]">
          <LIcon name="check_circle" fill className="text-[30px]" />
        </div>
        <div className="flex flex-col gap-1">
          <h3 className={`${HEAD} text-[22px] font-bold ${INKC}`}>{allAside ? `${item} is set aside` : `${item} is on its cars`}</h3>
          <p className={`max-w-prose text-[15px] ${SOFTC}`}>{line}</p>
        </div>
      </section>

      <section className={`${PANEL} flex flex-col gap-6 p-8 shadow-[0_30px_80px_-20px_rgba(109,74,255,0.28)]`}>
        <h3 className={`${HEAD} text-[22px] font-bold ${INKC}`}>What changed</h3>
        <div className="flex flex-col gap-4">
          {table.figures.map((figure, index) => {
            const pick = picks[figure.id];
            const out = written.get(figure.id);
            return (
              <div
                key={figure.id}
                className={`flex flex-col justify-between gap-4 rounded-[20px] border border-[#e2ddf8] p-6 sm:flex-row sm:items-center ${pick?.aside ? "bg-[#ffffff]/80" : "bg-[#ffffff]"}`}
              >
                <div className="flex items-center gap-4">
                  <Badge index={index} />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline">
                    <span className={`${HEAD} shrink-0 text-[18px] font-bold tabular-nums ${pick?.aside ? SOFTC : INKC}`}>{figure.value_text}</span>
                    {!pick?.aside && figure.words ? <span className={`text-[15px] ${SOFTC}`}>{figure.words}</span> : null}
                  </div>
                </div>
                {pick?.aside ? (
                  <Pill tone="muted">Not for our cars</Pill>
                ) : (
                  <Pill tone="saved" icon="check_circle">{`On ${out?.written ?? pick?.cars.length ?? 0} car${(out?.written ?? pick?.cars.length ?? 0) === 1 ? "" : "s"}`}</Pill>
                )}
              </div>
            );
          })}
        </div>

        {error ? (
          <p className="flex items-start gap-2 rounded-[16px] bg-[#ffe4e6] px-6 py-4 text-[15px] text-[#e11d48]" role="alert">
            <LIcon name="info" fill className="mt-0.5 text-[20px]" />
            {error}
          </p>
        ) : null}

        <footer className="flex flex-col justify-between gap-4 border-t border-[#e2ddf8] pt-4 sm:flex-row sm:items-center">
          {canUndo ? (
            <button type="button" className={BTN_DANGER.replace("min-h-[44px]", "min-h-[48px]").replace("text-[13px]", "text-[15px]")} disabled={busy} onClick={onUndo}>
              {busy ? "Undoing…" : "Undo this decision"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" className={BTN_SECOND_LG} onClick={onBack}>
              Back to the book
            </button>
            {next ? (
              <button type="button" className={BTN_PRIMARY} onClick={() => onNext(next.id)}>
                Next table: {tableItemName(next)} →
              </button>
            ) : null}
          </div>
        </footer>
      </section>
    </>
  );
}

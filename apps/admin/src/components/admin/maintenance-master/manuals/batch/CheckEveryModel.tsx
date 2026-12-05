/**
 * BU-ENG-74 (S7) — "Check every model" on the Manuals home: the model check run model by model (one at a time), each
 * card's chip going Waiting → Reading n of m → "n to add" / "Nothing to add" / "No model table · nothing to check". It never applies
 * anything: Open takes the owner to that model's page with its finished list (no second read). Stop ends after the
 * model being read.
 *
 * 2 Dec (owner: "let me choose the make and the models … do it in small portions"): the owner picks a make and ticks
 * the models to check; each finished model is saved in this browser at once, so a reload, Open or Stop loses nothing,
 * and the next run skips nothing it was not asked to redo. The pages read are kept too (`pageTextCache`), so checking
 * a model again reads it from this browser.
 */
import { useEffect, useMemo, useState } from "react";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { getManualRow, listModelFamilies, type ManualDetail, type ModelFamilyRow } from "../manualsApi";
import { BTN_GLASS, BTN_MAIN, BTN_STOP, Chip, HEAD, LIcon } from "../library/libraryUi";
import { groupLibrary, type LibModel } from "../library/libraryModel";
import { makeCatalogue, makeSavedCodes, readStoredPage } from "./ModelBookCars";
import { checkModelBooks, storedBooksOf, type ModelCheck } from "./modelBookCheck";

type CardState =
  | { step: "waiting" }
  | { step: "reading"; done: number; total: number }
  | { step: "checked"; check: ModelCheck; toAdd: number; at?: string; addedAt?: string }
  | { step: "none" }
  | { step: "failed"; message: string };

/** Saved results, one per model key. v2 = lists built after the run-1 fixes (R1-01 … R1-06); older ones are not kept. */
const SAVED = "mm.bookCars.v2";

type Saved = Record<string, { at: string; toAdd: number; check: ModelCheck; addedAt?: string }>;

function loadSaved(): Saved {
  try {
    const raw = localStorage.getItem(SAVED);
    return raw ? (JSON.parse(raw) as Saved) : {};
  } catch {
    return {};
  }
}

function saveOne(key: string, entry: Saved[string] | null) {
  try {
    const all = loadSaved();
    if (entry) all[key] = { ...entry, check: { ...entry.check, books: [] } };
    else delete all[key];
    localStorage.setItem(SAVED, JSON.stringify(all));
    window.dispatchEvent(new Event(SAVED_EVENT));
  } catch {
    // A full or blocked storage only means the result is not kept: the run itself goes on.
  }
}

/**
 * 74-23: "Add these cars" pressed on a model's page — its card stops showing the count from before the Add (the
 * owner's 3 Dec screenshot: Noah "11 to add" after all 11 were added). The card says Added, and Open starts that model
 * fresh instead of showing the old list again. A new Check of the model replaces this.
 */
export function markModelAdded(key: string) {
  const entry = loadSaved()[key];
  if (entry) saveOne(key, { ...entry, toAdd: 0, addedAt: new Date().toISOString() });
}

const savedCards = (): Record<string, CardState> =>
  Object.fromEntries(Object.entries(loadSaved()).map(([k, v]) => [k, { step: "checked", check: v.check, toAdd: v.toAdd, at: v.at, addedAt: v.addedAt } as CardState]));

/** Only one run at a time, even when the owner opens a model and comes back while it reads. */
let runningNow = false;
/** Stop reaches the run even from a panel opened again while it reads. */
let stopNow = false;
const SAVED_EVENT = "mm-book-cars-saved";

const isOwners = (m: LibModel) => m.docs.some((d) => d.docType === "owners_manual");
const nameOf = (m: LibModel) => `${m.model}${m.body ? ` ${m.body}` : ""}`;

/** 74-15: the full model list, kept for this browser session so the panel opens at once the next time. */
let allModelsCache: LibModel[] | null = null;

/** Every model with an owner's manual: page 1 gives the total, then every other page is fetched at the same time. */
async function loadAllModels(token: string): Promise<LibModel[]> {
  const first = await listModelFamilies(token, { hasManual: "true", page: 1 });
  const size = Math.max(1, first.items.length);
  const pages = Math.min(200, Math.ceil(Number(first.total ?? 0) / size));
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) => listModelFamilies(token, { hasManual: "true", page: i + 2 })),
  );
  const rows: ModelFamilyRow[] = [...first.items, ...rest.flatMap((r) => r.items)];
  return groupLibrary(rows).flatMap((mk) => mk.models);
}

export function CheckEveryModel({ token, models, onOpen }: { token: string; models: LibModel[]; onOpen: (model: LibModel, check: ModelCheck | null) => void }) {
  const [cards, setCards] = useState<Record<string, CardState>>(savedCards);
  const [running, setRunning] = useState(runningNow);
  /** Every model with an owner's manual: the home holds only the first page of the list, so all pages are loaded. */
  const [all, setAll] = useState<LibModel[] | null>(allModelsCache);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [make, setMake] = useState<string>("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // A run started before this panel was opened again keeps saving: show each model as it lands, and the end of the run.
  useEffect(() => {
    const refresh = () => {
      setCards((now) => ({ ...now, ...savedCards() }));
      setRunning(runningNow);
    };
    window.addEventListener(SAVED_EVENT, refresh);
    return () => window.removeEventListener(SAVED_EVENT, refresh);
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        // A kept list shows at once; it is refreshed quietly behind it.
        const fresh = await loadAllModels(token);
        allModelsCache = fresh;
        if (live) setAll(fresh);
      } catch (e: unknown) {
        if (live && !allModelsCache) setLoadError(e instanceof Error ? e.message : "The model list did not load.");
      }
    })();
    return () => {
      live = false;
    };
  }, [token]);

  const owners = useMemo(() => (all ?? models).filter(isOwners), [all, models]);
  const makes = useMemo(() => [...new Set(owners.map((m) => m.make))].sort((a, b) => a.localeCompare(b)), [owners]);
  useEffect(() => {
    if (!make && makes.length) setMake(makes[0]);
  }, [make, makes]);
  const ofMake = owners.filter((m) => m.make === make);

  const set = (key: string, state: CardState) => setCards((now) => ({ ...now, [key]: state }));

  const toggle = (key: string) =>
    setPicked((now) => {
      const next = new Set(now);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const pickAll = () => setPicked(new Set(ofMake.map((m) => m.key)));
  const pickNotChecked = () => setPicked(new Set(ofMake.filter((m) => cards[m.key]?.step !== "checked").map((m) => m.key)));
  const pickNone = () => setPicked(new Set());

  const run = async () => {
    if (runningNow) return;
    const list = owners.filter((m) => picked.has(m.key));
    if (!list.length) return;
    runningNow = true;
    setRunning(true);
    stopNow = false;
    for (const m of list) set(m.key, { step: "waiting" });
    const catalogues = new Map<string, VehicleCatalogRecord[]>();
    const savedByMake = new Map<string, string[] | null>();
    try {
      for (const model of list) {
        if (stopNow) break;
        try {
          const manuals = model.docs.filter((d) => d.docType === "owners_manual").flatMap((d) => d.copies.map((c) => c.manual));
          const details: Record<string, ManualDetail> = {};
          for (const id of [...new Set(manuals.map((m) => m.id))]) {
            const detail = await getManualRow(token, id).catch(() => null);
            if (detail) details[id] = detail;
          }
          const books = storedBooksOf(manuals, details);
          if (!books.length) {
            set(model.key, { step: "none" });
            continue;
          }
          set(model.key, { step: "reading", done: 0, total: books.length });
          const makeKey = model.make.trim().toLowerCase();
          if (!catalogues.has(makeKey)) catalogues.set(makeKey, await makeCatalogue(token, model.make));
          if (!savedByMake.has(makeKey)) savedByMake.set(makeKey, await makeSavedCodes(token, model.make));
          const check = await checkModelBooks(books, catalogues.get(makeKey) ?? [], {
            savedCodes: savedByMake.get(makeKey) ?? null,
            readPage: (id, page) => readStoredPage(token, id, page),
            onBook: (done, total) => set(model.key, { step: "reading", done, total }),
          });
          const toAdd = check.list.lines.filter((l) => l.kind !== "complete").length;
          const at = new Date().toISOString();
          // Saved the moment it is finished: a reload, Open or Stop never loses it.
          saveOne(model.key, { at, toAdd, check });
          set(model.key, { step: "checked", check, toAdd, at });
        } catch (e: unknown) {
          set(model.key, { step: "failed", message: e instanceof Error ? e.message : "could not be read" });
        }
      }
    } finally {
      runningNow = false;
      window.dispatchEvent(new Event(SAVED_EVENT));
      setRunning(false);
      setPicked(new Set());
    }
  };

  const chip = (state: CardState | undefined) => {
    if (!state) return <Chip tone="slate">Not checked</Chip>;
    if (state.step === "waiting") return <Chip tone="slate">Waiting</Chip>;
    if (state.step === "reading") return <Chip tone="blue" pulse>{`Reading ${Math.min(state.done + 1, state.total)} of ${state.total}`}</Chip>;
    if (state.step === "failed") return <Chip tone="rose" icon="error">Could not read</Chip>;
    if (state.step === "none") return <Chip tone="slate">No stored book to read</Chip>;
    if (state.check.list.noTable) return <Chip tone="slate" icon="info">No model table · nothing to check</Chip>;
    if (state.addedAt) return <Chip tone="mint" icon="check">Added</Chip>;
    return state.toAdd ? <Chip tone="violet" icon="auto_awesome">{`${state.toAdd} to add`}</Chip> : <Chip tone="mint" icon="check">Nothing to add</Chip>;
  };

  const when = (state: CardState | undefined) => {
    if (state?.step !== "checked" || !state.at) return null;
    const d = new Date(state.addedAt ?? state.at);
    return `${state.addedAt ? "Added" : "Checked"} ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  };

  const inRun = Object.entries(cards).filter(([, c]) => c.step === "waiting" || c.step === "reading").length;
  const checkedOfMake = ofMake.filter((m) => cards[m.key]?.step === "checked").length;

  return (
    <section className="space-y-4 rounded-[32px] border border-[#ffffff]/60 bg-[#ffffff]/80 p-6 backdrop-blur-xl shadow-[0_30px_80px_-24px_rgba(109,74,255,0.35)]" data-testid="mm-check-every-model">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className={`${HEAD} text-[22px] font-bold text-[#1d1b3a]`}>Cars the books print</h3>
          <p className="text-[14px] text-[#484556]">
            {running
              ? `Checking ${inRun} model${inRun === 1 ? "" : "s"}. Each one is saved as soon as it is done. Nothing is added until you open a model and press its button.`
              : "Pick a make and tick the models to check. Each finished model is saved in this browser, so you can stop, reload or open one at any time."}
          </p>
        </div>
        {running ? (
          <button type="button" className={BTN_STOP} onClick={() => (stopNow = true)} data-testid="mm-check-every-model-stop">
            <LIcon name="stop_circle" className="text-[18px]" />
            Stop after this model
          </button>
        ) : (
          <button type="button" className={BTN_MAIN} onClick={() => void run()} disabled={!picked.size} data-testid="mm-check-every-model-run">
            <LIcon name="directions_car" className="text-[18px]" />
            {picked.size ? `Check ${picked.size} model${picked.size === 1 ? "" : "s"}` : "Tick the models to check"}
          </button>
        )}
      </div>

      {loadError ? <p className="rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#b45309]">{`The full model list did not load (${loadError}). Showing the models on this page.`}</p> : null}
      {!all && !loadError ? <p className="text-[14px] text-[#484556]">Loading every model with an owner's manual…</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-[44px] items-center gap-2 rounded-full bg-[#ffffff] px-4 text-[14px] font-semibold text-[#1d1b3a] shadow-sm">
          Make
          <select className="bg-transparent outline-none" value={make} onChange={(e) => { setMake(e.target.value); pickNone(); }} disabled={running} aria-label="Make" data-testid="mm-check-make">
            {makes.map((m) => (
              <option key={m} value={m}>{`${m} (${owners.filter((x) => x.make === m).length})`}</option>
            ))}
          </select>
        </label>
        <button type="button" className={BTN_GLASS} onClick={pickNotChecked} disabled={running || !ofMake.length} data-testid="mm-check-pick-unchecked">
          Tick the ones not checked yet
        </button>
        <button type="button" className={BTN_GLASS} onClick={pickAll} disabled={running || !ofMake.length} data-testid="mm-check-pick-all">
          Tick all
        </button>
        <button type="button" className={BTN_GLASS} onClick={pickNone} disabled={running || !picked.size} data-testid="mm-check-pick-none">
          Clear
        </button>
        <span className="text-[14px] text-[#484556]">{`${checkedOfMake} of ${ofMake.length} checked`}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ofMake.map((model) => {
          const state = cards[model.key];
          const check = state?.step === "checked" && !state.addedAt ? state.check : null;
          const busy = state?.step === "reading" || state?.step === "waiting";
          return (
            <div key={model.key} className="flex items-center gap-3 rounded-[20px] bg-[#ffffff] p-4 shadow-sm" data-testid="mm-check-model-card">
              <label className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[#6d4aff]"
                  checked={picked.has(model.key)}
                  onChange={() => toggle(model.key)}
                  disabled={running}
                  aria-label={`Check ${model.make} ${nameOf(model)}`}
                />
              </label>
              <div className="min-w-0 flex-1">
                <p className={`${HEAD} truncate text-[16px] font-bold text-[#1d1b3a]`}>{`${model.make} ${nameOf(model)}`}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {chip(state)}
                  {when(state) ? <span className="text-[12px] text-[#484556]">{when(state)}</span> : null}
                </div>
              </div>
              <button type="button" className={BTN_GLASS} onClick={() => onOpen(model, check)} disabled={busy}>
                Open
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

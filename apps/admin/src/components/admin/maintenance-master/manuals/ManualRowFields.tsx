/**
 * One open row of the bulk upload (S4, docs/stitch/manuals-bulk-upload-dominion/add_car_documents_engine_question_row_6_open):
 * what it is, the car (with its picks when Roam could not place it), the country, the engine question, the name and
 * the pages to read. The owner only answers what the book did not say; everything else is shown as read.
 */
import { useEffect, useState } from "react";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { EMPTY_PICK, MmCarPicker, type CarPick } from "../MmCarPicker";
import { getCarScope, MARKETS, type DocType, type Market } from "./manualsApi";
import { pageChips, parsePrintedPages } from "./identifyFile";
import { BTN_GLASS, BTN_MAIN, BTN_STOP, HEAD, LIcon } from "./library/libraryUi";
import {
  EVERY_ENGINE_LABEL,
  asksCarVersions,
  chooseEngine,
  clearPlacement,
  engineAsks,
  needsPlacement,
  pickCars,
  placeChoices,
  placeFamily,
  rowBuiltRun,
  rowCar,
  rowChoices,
  rowCountry,
  rowFamilies,
  rowTitle,
  setCountry,
  setDocType,
  setPages,
  tickAllVersions,
  toggleCarVersion,
  unpickCars,
  type BatchRow,
} from "./batch/rowStatus";
import { engineWords } from "./batch/engineWords";
import { familyWords } from "./batch/batchScreen";
import { CarVersionsPicker } from "./batch/CarVersionsPicker";
import { HandPickCar } from "./batch/HandPickCar";

const LABEL = "text-[12px] font-bold uppercase tracking-[0.12em] text-[#797588]";

function FactRow({ icon, from, to, title, line, tick = true }: { icon: string; from: string; to: string; title: string; line?: string; tick?: boolean }) {
  return (
    <div className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-[#ffffff] px-4 py-2 shadow-[0_2px_10px_rgba(109,74,255,0.06)]">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#ffffff]"
        style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
      >
        <LIcon name={icon} className="text-[18px]" />
      </span>
      <span className="min-w-0 flex-1 text-[14px]">
        <span className="font-semibold">{title}</span>
        {line ? <span className="text-[#484556]"> · {line}</span> : null}
      </span>
      {tick ? <LIcon name="check_circle" className="text-[20px] text-[#059669]" /> : null}
    </div>
  );
}

export function ManualRowFields({
  row,
  offset,
  token,
  catalog,
  onChanged,
  onKeep,
  onRemove,
  onAddCar,
}: {
  row: BatchRow;
  /** Printed page = PDF page − offset, from the book's own read. */
  offset: number;
  token: string;
  /** The catalogue cars, for "find the car yourself". */
  catalog: VehicleCatalogRecord[];
  onChanged: () => void;
  onKeep: () => void;
  onRemove: () => void;
  /** Opens the catalogue's own "Add vehicle" form for a car the catalogue does not have yet. */
  onAddCar: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [addInput, setAddInput] = useState("");
  const [carPick, setCarPick] = useState<CarPick>(EMPTY_PICK);
  const [carBusy, setCarBusy] = useState(false);
  const [carError, setCarError] = useState("");
  const book = row.book;

  // The owner picked a car: its model family is the family the book is for (the old one-file dialog did the same).
  useEffect(() => {
    if (!carPick.versionId || !token) return;
    let live = true;
    setCarBusy(true);
    setCarError("");
    getCarScope(token, carPick.versionId)
      .then((scope) => {
        if (!live) return;
        if (!scope.model) {
          setCarError("This car has no model family yet, so a manual can't be added for it.");
          return;
        }
        placeFamily(row, {
          platform_id: scope.model.platform_id,
          name: scope.model.name,
          label: null,
          make: carPick.make,
          model: carPick.model,
        });
        onChanged();
      })
      .catch((e: unknown) => {
        if (live) setCarError(e instanceof Error ? e.message : "Could not look up that car.");
      })
      .finally(() => {
        if (live) setCarBusy(false);
      });
    return () => {
      live = false;
    };
  }, [carPick.versionId, token]);

  if (!book) return null;

  const rawType = row.docType ?? book.doc_type ?? "owners_manual";
  const docType: DocType = rawType === "schedule" || rawType === "navigation" ? rawType : "owners_manual";
  const pdfPages = row.pages ?? book.pages;
  const chips = pageChips(pdfPages, offset);
  const country = rowCountry(row);
  const market = row.market ?? book.market;
  const run = rowBuiltRun(row);
  const asks = engineAsks(row);
  // A booklet that names two cars: its exact versions are confirmed here, and they carry their own engines.
  const versions = asksCarVersions(row) ? row.carVersions ?? null : null;
  const choices = rowChoices(row);
  const toConfirm = versions?.step === "ask" ? versions.ticks.length : null;
  const showEngine = !versions && book.engines.length > 1;
  const families = rowFamilies(row);
  const picks = placeChoices(row);
  const place = needsPlacement(row);
  // A car that is not in the catalogue is ADDED, never picked (owner, 30 Nov, BU-ENG-27): no family list, no pickers,
  // and no name or pages while the car is missing.
  const adding = row.status === "not_in_catalogue";
  const change = (fn: () => void) => {
    fn();
    onChanged();
  };

  // Roam read the wrong car, or none: the owner picks it. Open at once where that is what the row is waiting for.
  const handPick = (
    <HandPickCar
      key={row.pickedCars ? `picked-${rowCar(row)}` : "read"}
      token={token}
      catalog={catalog}
      make={row.pickedCars?.cars[0]?.make ?? book.make}
      startOpen={adding || row.status === "wrong_car"}
      label={row.pickedCars ? "Choose another model" : undefined}
      onPicked={(found) => change(() => pickCars(row, found))}
    />
  );

  return (
    <div className="space-y-6 rounded-b-3xl bg-[#f7f3ff] px-4 pb-6 pt-5 sm:px-6" data-testid="mm-batch-panel">
      {adding ? handPick : null}
      {place ? (
        <div className="rounded-2xl bg-[#ffffff] p-5 shadow-[0_2px_10px_rgba(109,74,255,0.06)]" data-testid="mm-batch-place-car">
          <p className={LABEL}>Car</p>
          <p className={`${HEAD} mt-2 text-[18px] font-bold`}>
            {adding ? "Add this car to your catalogue." : picks.length ? `This document fits ${picks.length} model famil${picks.length === 1 ? "y" : "ies"}. Pick the one it is for.` : "Roam could not place the car. Pick it."}
          </p>
          <p className="mt-1 text-[14px] text-[#484556]">
            {book.match_problem === "several_generations"
              ? "Your catalogue has more than one generation of this car, and the book does not say which."
              : row.refusal === "car"
                ? "Roam could not tell which car this book is for. Pick the one it is for."
                : `${rowCar(row) || "This book"} is not in your catalogue under that name yet.`}
          </p>
          {picks.length && !adding ? (
            <div className="mt-3 space-y-2">
              {picks.map((f) => (
                <button
                  key={f.platform_id}
                  type="button"
                  disabled={carBusy}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl border border-[#e3dfff] bg-[#ffffff] px-3 py-2 text-left hover:border-[#6d4aff] hover:bg-[#faf8ff]"
                  onClick={() => change(() => placeFamily(row, f))}
                  data-testid="mm-batch-place-option"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff5f6d] to-[#ffc371] text-[#ffffff]">
                    <LIcon name="directions_car" className="text-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{f.name}</span>
                    {f.label ? <span className="block text-[13px] text-[#484556]">{familyWords(f.label, rowCar(row))}</span> : null}
                  </span>
                  <span className="text-[13px] font-semibold text-[#6d4aff]">Pick</span>
                </button>
              ))}
              <p className="pt-1 text-[13px] text-[#5d5f68]">Or find the car yourself:</p>
            </div>
          ) : null}
          {adding ? null : (
          <div className="mt-3">
            <MmCarPicker catalog={catalog} value={carPick} onChange={setCarPick} disabled={carBusy} />
            {carError ? <p className="mt-1 text-[13px] text-[#be123c]">{carError}</p> : null}
          </div>
          )}
          <div className="mt-4 rounded-2xl bg-[#f6f2ff] px-4 py-3">
            <p className="text-[14px] text-[#484556]">
              {adding
                ? "The Add vehicle form opens filled from the book. Check it and press Create. The files stay in this list."
                : "Not in your catalogue at all? Add it the way you normally do, then pick it here. The files stay in this list."}
            </p>
            <button type="button" className={`${adding ? BTN_MAIN : BTN_GLASS} mt-2 min-h-[44px]`} onClick={onAddCar} data-testid="mm-batch-add-car">
              <LIcon name="add_circle" className="text-[18px]" />
              Add this car to the catalogue
            </button>
          </div>
        </div>
      ) : null}

      <div>
        <p className={LABEL}>What is it?</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(
            [
              { value: "schedule" as const, icon: "event_repeat", title: "Service schedule", line: "When each part is changed", from: "#22d3ee", to: "#3b82f6" },
              { value: "owners_manual" as const, icon: "menu_book", title: "Owner's manual", line: "Oil, tyres, battery and bulbs", from: "#6d4aff", to: "#a855f7" },
            ] as const
          ).map((o) => {
            const on = docType === o.value;
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                className={`relative flex min-h-[64px] items-center gap-3 rounded-2xl p-3 text-left transition ${on ? "border-2 border-[#6d4aff] bg-[#f3eeff]" : "border border-[#e3dfff] bg-[#ffffff] hover:bg-[#faf8ff]"}`}
                onClick={() => change(() => setDocType(row, o.value))}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#ffffff]" style={{ backgroundImage: `linear-gradient(135deg, ${o.from}, ${o.to})` }}>
                  <LIcon name={o.icon} className="text-[20px]" />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold">{o.title}</span>
                  <span className="block text-[13px] text-[#484556]">{o.line}</span>
                </span>
                {on ? <LIcon name="check_circle" className="absolute right-3 top-3 text-[20px] text-[#6d4aff]" /> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className={LABEL}>Vehicle</p>
        <div className="mt-2 space-y-2">
          {versions && choices ? (
            <CarVersionsPicker
              choices={choices}
              ticks={versions.ticks}
              market={market}
              built={run}
              error={versions.error}
              onToggle={(id) => change(() => toggleCarVersion(row, id))}
              onTickAll={(on) => change(() => tickAllVersions(row, on))}
            />
          ) : families.map((f) => (
            <FactRow
              key={f.platform_id}
              icon="directions_car"
              from="#ff5f6d"
              to="#ffc371"
              title={[rowCar(row), book.car_year].filter(Boolean).join(" ")}
              line={familyWords(f.label || f.name, rowCar(row)) || undefined}
            />
          ))}
          {run && !versions ? <FactRow icon="calendar_month" from="#3b82f6" to="#22d3ee" title={`Built ${run}`} line="From the first edition to the end of this version in your catalogue" tick={false} /> : null}
          {row.placedFamily ? (
            <button type="button" className={`${BTN_GLASS} min-h-[44px]`} onClick={() => change(() => clearPlacement(row))} data-testid="mm-batch-change-car">
              <LIcon name="directions_car" className="text-[18px]" />
              Change car
            </button>
          ) : null}
          {row.pickedCars ? (
            <button type="button" className={BTN_GLASS} onClick={() => change(() => unpickCars(row))} data-testid="mm-batch-hand-undo">
              <LIcon name="undo" className="text-[18px]" />
              Use Roam's answer instead
            </button>
          ) : null}
          {adding ? null : handPick}
        </div>
      </div>

      <div>
        <p className={LABEL}>Country</p>
        <div className="mt-2 flex min-h-[52px] flex-wrap items-center gap-3 rounded-2xl bg-[#ffffff] px-4 py-2 shadow-[0_2px_10px_rgba(109,74,255,0.06)]">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6d4aff] to-[#a855f7] text-[#ffffff]">
            <LIcon name="public" className="text-[18px]" />
          </span>
          <span className="min-w-0 flex-1 text-[14px] font-semibold">
            {market ? (
              <>
                {country.flag} {country.label} <span className="font-normal text-[#484556]">· {row.market ? "Your answer" : "From the book"}</span>
              </>
            ) : (
              <span className="text-[#b45309]">The book does not say. Choose the country.</span>
            )}
          </span>
          {market ? <LIcon name="check_circle" className="text-[20px] text-[#059669]" /> : null}
          <button type="button" className={`${BTN_GLASS} min-h-[44px]`} onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
            Change country
          </button>
        </div>
        {picking ? (
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Country">
            {MARKETS.map((m) => {
              const on = market === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={on}
                  className={`${on ? BTN_MAIN : BTN_GLASS} min-h-[44px]`}
                  onClick={() => {
                    change(() => setCountry(row, m.value as Market));
                    setPicking(false);
                  }}
                >
                  {m.flag} {m.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {showEngine ? (
        <div className="rounded-2xl bg-[#ffffff] p-5 shadow-[0_2px_10px_rgba(109,74,255,0.06)]" data-testid="mm-batch-engine">
          <p className={LABEL}>Engine</p>
          <p className={`${HEAD} mt-2 text-[18px] font-bold`}>Which engine is this book for?</p>
          {book.engine_text ? <p className="mt-1 text-[14px] italic text-[#484556]">The book only says {book.engine_text}.</p> : null}
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {book.engines.map((e) => {
              const on = Boolean(row.engineChoice?.includes(e.code));
              return (
                <button
                  key={e.code}
                  type="button"
                  aria-pressed={on}
                  className={`relative min-h-[64px] rounded-2xl p-3 text-left transition ${on ? "border-2 border-[#6d4aff] bg-[#f3eeff]" : "border border-[#e3dfff] bg-[#ffffff] hover:bg-[#faf8ff]"}`}
                  onClick={() => change(() => chooseEngine(row, e.code))}
                  data-testid="mm-batch-engine-option"
                >
                  <span className="block text-[15px] font-semibold">
                    {engineWords(e)} · {e.cars} car{e.cars === 1 ? "" : "s"}
                  </span>
                  <span className="block font-mono text-[12px] text-[#797588]">{e.code}</span>
                  {on ? <LIcon name="check_circle" className="absolute right-3 top-3 text-[20px] text-[#6d4aff]" /> : null}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={row.engineChoice?.length === 0}
              className={`min-h-[64px] rounded-2xl p-3 text-left text-[15px] font-semibold transition ${row.engineChoice?.length === 0 ? "border-2 border-[#6d4aff] bg-[#f3eeff]" : "border border-[#e3dfff] bg-[#ffffff] hover:bg-[#faf8ff]"}`}
              onClick={() => change(() => chooseEngine(row, null))}
            >
              {EVERY_ENGINE_LABEL}
            </button>
          </div>
          <p className="mt-3 text-[13px] text-[#484556]">
            {asks ? "Choose one, then press Keep. " : ""}Its values only go on cars with this engine.
          </p>
        </div>
      ) : null}

      {adding ? null : (
      <>
      <div>
        <p className={LABEL}>Name</p>
        <p className="mt-2 text-[15px]">{rowTitle(row)}</p>
      </div>

      <div>
        <p className={LABEL}>Pages to read</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {chips.map((c) => (
            <span key={c.label} className="inline-flex h-12 items-center gap-1 rounded-full bg-[#ede9fe] pl-4 font-mono md:h-11 text-[13px] font-semibold text-[#5427e6]">
              {c.label}
              <button
                type="button"
                className="flex h-12 w-12 md:h-11 md:w-11 items-center justify-center rounded-full hover:bg-[#ffffff]"
                aria-label={`Remove pages ${c.label}`}
                onClick={() => change(() => setPages(row, pdfPages.filter((p) => !c.pages.includes(p))))}
              >
                <LIcon name="close" className="text-[16px]" />
              </button>
            </span>
          ))}
          <input
            className="h-11 w-40 rounded-full border border-[#e3dfff] bg-[#ffffff] px-4 font-mono text-[13px]"
            placeholder="e.g. 402–407"
            value={addInput}
            onChange={(e) => setAddInput(e.target.value)}
            aria-label="Pages to add"
          />
          <button
            type="button"
            className={BTN_GLASS}
            disabled={!addInput.trim() || !row.pageCount}
            onClick={() => {
              const add = parsePrintedPages(addInput, offset, row.pageCount ?? 0);
              change(() => setPages(row, [...pdfPages, ...add]));
              setAddInput("");
            }}
          >
            <LIcon name="add" className="text-[18px]" />
            Add pages
          </button>
        </div>
        {pdfPages.length ? (
          <p className="mt-2 text-[13px] font-semibold text-[#059669]">
            {pdfPages.length} page{pdfPages.length === 1 ? "" : "s"} to read{row.pageCount && row.pageCount > pdfPages.length ? ` instead of ${row.pageCount}` : ""}
          </p>
        ) : null}
        {offset ? <p className="mt-1 text-[12px] text-[#484556]">Page numbers are the ones printed in the book (printed = PDF page − {offset}).</p> : null}
      </div>
      </>
      )}

      <div className="sticky bottom-0 z-[3] -mx-4 flex items-center justify-between gap-3 bg-[#f7f3ff] px-4 py-3 sm:static sm:mx-0 sm:px-0 sm:pb-0 sm:pt-2">
        <button type="button" className={BTN_STOP} onClick={onRemove}>
          <LIcon name="delete" className="text-[18px]" />
          Remove file
        </button>
        <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {toConfirm === 0 ? <span className="text-[13px] text-[#484556]">Tick at least one version.</span> : null}
          <button type="button" className={`${BTN_MAIN} disabled:opacity-50`} onClick={onKeep} disabled={toConfirm === 0} data-testid="mm-batch-keep">
            {toConfirm == null ? "Keep" : `Confirm ${toConfirm} version${toConfirm === 1 ? "" : "s"}`}
          </button>
        </span>
      </div>
    </div>
  );
}

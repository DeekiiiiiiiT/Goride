/**
 * "Choose the cars myself": for a book Roam put on the wrong car, or on none. The owner picks the model from the
 * catalogue (never typed), and its versions come up as a tick list. Works for any book, and one press brings Roam's own
 * answer back.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { ApiError, modelVersions, type CarChoices } from "../manualsApi";
import { BTN_GLASS, LIcon } from "../library/libraryUi";
import { catalogueModels } from "./carVersions";

const SELECT =
  "mt-1 h-12 w-full rounded-2xl border border-[#c9bfff] bg-[#ffffff] px-3 text-[16px] text-[#1b1b21] focus:border-[#6d4aff] focus:outline-none focus:ring-2 focus:ring-[#6d4aff]/30 disabled:opacity-50";
const LABEL = "block text-[14px] font-semibold text-[#484556]";

export function HandPickCar({ token, catalog, make: readMake, startOpen, label = "Choose the cars myself", onPicked }: {
  token: string;
  catalog: VehicleCatalogRecord[];
  /** The make Roam read, when it read one: it is filled in, and can be changed. */
  make: string | null;
  /** Open at once when this is the answer the row is waiting for. */
  startOpen: boolean;
  label?: string;
  onPicked: (choices: CarChoices) => void;
}) {
  const makes = useMemo(() => catalogueModels(catalog), [catalog]);
  const [open, setOpen] = useState(startOpen);
  const [make, setMake] = useState(() => makes.find((one) => one.make.toLowerCase() === String(readMake ?? "").trim().toLowerCase())?.make ?? "");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const asked = useRef(0);
  // The row was closed, sent or removed while the versions were on their way: a late answer changes nothing.
  useEffect(() => () => {
    asked.current += 1;
  }, []);

  const find = async (wanted: string) => {
    const mine = ++asked.current;
    setBusy(true);
    setError("");
    try {
      const choices = await modelVersions(token, { make, model: wanted });
      if (asked.current === mine) onPicked(choices);
    } catch (e: unknown) {
      if (asked.current === mine) {
        // Only the server's own words are shown; a dropped connection has none the owner could read.
        setError(!navigator.onLine ? "You're offline. Connect, then try again." : e instanceof ApiError ? e.message : "Roam couldn't find its versions. Try again.");
      }
    } finally {
      if (asked.current === mine) setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className={BTN_GLASS} onClick={() => setOpen(true)} data-testid="mm-batch-hand-pick">
        <LIcon name="checklist" className="text-[18px]" />
        {label}
      </button>
    );
  }
  const models = makes.find((one) => one.make === make)?.models ?? [];
  return (
    <div className="rounded-2xl bg-[#ffffff] p-4 shadow-[0_2px_10px_rgba(109,74,255,0.06)]" data-testid="mm-batch-hand-pick-panel">
      <p className="text-[16px] font-bold">Which car is this book for?</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          Make
          <select
            className={SELECT}
            value={make}
            disabled={busy}
            onChange={(e) => {
              setMake(e.target.value);
              setModel("");
              setError("");
            }}
            data-testid="mm-batch-hand-make"
          >
            <option value="">Choose a make</option>
            {makes.map((one) => <option key={one.make} value={one.make}>{one.make}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Model
          <select
            className={SELECT}
            value={model}
            disabled={busy || !make}
            onChange={(e) => {
              setModel(e.target.value);
              if (e.target.value) void find(e.target.value);
            }}
            data-testid="mm-batch-hand-model"
          >
            <option value="">{make ? "Choose a model" : "Choose the make first"}</option>
            {models.map((one) => <option key={one} value={one}>{one}</option>)}
          </select>
        </label>
      </div>
      <div role="status" className="mt-2 min-h-[24px] text-[14px] text-[#484556]">
        {busy ? (
          <span className="flex items-center gap-2">
            <LIcon name="progress_activity" className="animate-spin text-[18px]" />
            Finding its versions…
          </span>
        ) : null}
      </div>
      {error ? (
        <div className="mt-1 rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#be123c]" role="alert">
          <p>{error}</p>
          {model ? (
            <button type="button" className={`${BTN_GLASS} mt-2`} onClick={() => void find(model)}>
              Try again
            </button>
          ) : null}
        </div>
      ) : null}
      {startOpen ? null : (
        <button
          type="button"
          className={`${BTN_GLASS} mt-1`}
          onClick={() => {
            asked.current += 1;
            setBusy(false);
            setModel("");
            setError("");
            setOpen(false);
          }}
          data-testid="mm-batch-hand-cancel"
        >
          Cancel
        </button>
      )}
    </div>
  );
}

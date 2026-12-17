/**
 * F5 "Which car is this for?" (Stitch: which_car_is_this_for_one_car_named_on_the_paper / _one_paper_two_cars).
 * One car: a searchable list, "Use this car". Two or more plates on the paper: give each group of lines to its car,
 * "Log N services". Nothing saves a service here — it sets the car(s), then Check one paper opens for the first.
 */
import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../ui/dialog";
import { filterCars, paperSaysLine, splitDraft, startingCar, unknownPlate, type PaperCheck } from "./paperCheck";
import { paperMoney } from "./paperRows";

export function PaperCarPicker({
  paper,
  busy,
  onCancel,
  onUseCar,
  onSplit,
}: {
  paper: PaperCheck;
  busy: boolean;
  onCancel: () => void;
  onUseCar: (vehicleId: string) => void;
  onSplit: (groups: Array<{ vehicleId: string; lineIds: string[] }>) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(() => startingCar(paper));
  const draft = useMemo(() => splitDraft(paper), [paper]);
  const canSplit = paper.plates.length > 1 && draft.length > 1 && paper.lines.length > 0;
  // Two plates read, but Fleet can still say the whole paper is for one car.
  const [oneCar, setOneCar] = useState(false);
  const twoCars = canSplit && !oneCar;
  const [groupCars, setGroupCars] = useState<Array<string | null>>(() => draft.map((g) => g.vehicleId));
  const unknown = unknownPlate(paper.plates, paper.cars);
  const says = paperSaysLine(paper.plates);
  const list = filterCars(paper.cars, query);

  const splitReady = twoCars && groupCars.every(Boolean) && new Set(groupCars).size > 1;
  const subtotal = paper.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const carLabel = (id: string | null) => {
    const c = paper.cars.find((x) => x.id === id);
    return c ? [c.plate, c.name].filter(Boolean).join(" · ") : "";
  };

  return (
    <Dialog open onOpenChange={(o) => (!o ? onCancel() : undefined)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[760px] rmt rounded-[28px] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0" data-testid="paper-car-picker">
        <DialogTitle className="text-2xl font-semibold">Which car is this for?</DialogTitle>
        <DialogDescription className="text-[#475569]">{says ?? "No plate was read on the paper."}</DialogDescription>

        {twoCars ? (
          <section className="mt-4 space-y-4">
            <div>
              <p className="text-[15px] font-semibold text-[#0b1026]">
                This paper names {draft.length} cars — split it
              </p>
              <p className="mt-1 text-sm text-[#475569]">Give each line to its car. We'll log one service for each car from this one paper.</p>
            </div>
            {draft.map((g, i) => (
              <div key={g.plate} className="rounded-[16px] border-[1.5px] border-[#d7dbe8] p-5" data-testid="paper-split-group">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d7dbe8]/60 pb-4">
                  <span className="text-lg font-medium text-[#0b1026]">{carLabel(groupCars[i]) || g.plate}</span>
                  <select
                    aria-label={`Car for ${g.plate}`}
                    value={groupCars[i] ?? ""}
                    onChange={(e) => setGroupCars((cur) => cur.map((v, j) => (j === i ? e.target.value || null : v)))}
                    className="min-h-[44px] min-w-[260px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[#0b1026]"
                  >
                    <option value="">Pick the car</option>
                    {paper.cars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {[c.plate, c.name].filter(Boolean).join(" · ")}
                      </option>
                    ))}
                  </select>
                </div>
                <ul className="divide-y divide-outline-variant/60">
                  {paper.lines
                    .filter((l) => g.lineIds.includes(l.id))
                    .map((l) => (
                      <li key={l.id} className="flex justify-between gap-4 py-3 text-sm">
                        <span className="text-[#0b1026]">
                          {l.raw_text}
                          {l.qty ? ` ×${l.qty}` : ""}
                        </span>
                        <span className="font-bold tabular-nums text-[#0b1026]">{paperMoney(l.amount, paper.currency) ?? ""}</span>
                      </li>
                    ))}
                </ul>
                {!groupCars[i] ? (
                  <p className="mt-2 text-sm text-red-700 dark:text-red-300">
                    We don't have a car with that plate. Pick the car, or reject the papers.
                  </p>
                ) : null}
              </div>
            ))}
            <p className="text-sm text-[#475569]">
              Subtotal {paperMoney(subtotal, paper.currency) ?? "—"} · one paper, {draft.length === 2 ? "two" : draft.length} services.
            </p>
          </section>
        ) : (
          <section className="mt-4 space-y-3">
            <label className="flex min-h-[48px] items-center gap-3 rounded-[16px] border-[1.5px] border-[#d7dbe8] px-4">
              <Search className="h-5 w-5 text-[#475569]" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search plate, make or model"
                className="min-w-0 flex-1 bg-transparent text-[#0b1026] outline-none"
              />
            </label>
            {unknown && !picked ? (
              <p className="text-sm text-red-700 dark:text-red-300">We don't have a car with that plate. Pick the car, or reject the papers.</p>
            ) : null}
            <ul className="max-h-[360px] space-y-2 overflow-y-auto" role="radiogroup">
              {list.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={picked === c.id}
                    onClick={() => setPicked(c.id)}
                    className={`flex min-h-[56px] w-full items-center gap-4 rounded-[20px] border px-4 text-left ${
                      picked === c.id ? "border-2 border-[#4f46e5] bg-[#f5f6fe] dark:border-indigo-400" : "border-[#d7dbe8]"
                    }`}
                  >
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${picked === c.id ? "border-[#4f46e5]" : "border-[#cbd5e1]"}`}>
                      {picked === c.id ? <span className="h-2.5 w-2.5 rounded-full bg-[#4f46e5]" /> : null}
                    </span>
                    <span className="rounded bg-[#eef0f6] px-2 py-0.5 font-bold text-sm text-[#0b1026]">{c.plate ?? "—"}</span>
                    <span className="flex-1 text-[#0b1026]">{c.name}</span>
                    <span className="text-sm text-[#475569]">{c.driverName}</span>
                  </button>
                </li>
              ))}
              {!list.length ? <li className="py-6 text-center text-sm text-[#475569]">No car matches.</li> : null}
            </ul>
          </section>
        )}

        {canSplit ? (
          <button
            type="button"
            onClick={() => setOneCar((v) => !v)}
            className="mt-4 min-h-[48px] rounded-[14px] border border-[#d7dbe8] px-4 text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe]"
          >
            {oneCar ? "Split it across the cars" : "It's all for one car"}
          </button>
        ) : null}

        <div className="mt-6 flex items-center justify-between gap-3">
          <button type="button" onClick={onCancel} className="min-h-[48px] rounded-[14px] border border-[#d7dbe8] px-5 font-medium text-[#0b1026]">
            Cancel
          </button>
          {twoCars ? (
            <button
              type="button"
              disabled={!splitReady || busy}
              onClick={() => onSplit(draft.map((g, i) => ({ vehicleId: groupCars[i] as string, lineIds: g.lineIds })))}
              className="min-h-[44px] rounded-[14px] px-5 text-[15px] font-semibold disabled:opacity-50 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105"
            >
              Log {draft.length} services
            </button>
          ) : (
            <button
              type="button"
              disabled={!picked || busy}
              onClick={() => picked && onUseCar(picked)}
              className="min-h-[44px] rounded-[14px] px-5 text-[15px] font-semibold disabled:opacity-50 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105"
            >
              Use this car
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

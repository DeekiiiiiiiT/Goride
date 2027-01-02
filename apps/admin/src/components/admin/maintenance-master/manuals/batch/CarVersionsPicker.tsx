/**
 * The exact catalogue versions a two-name booklet is for, as a tick list. The ones on sale on the booklet's date are
 * already ticked; the rest are behind one button, each with its reason. A version that started after the booklet was
 * printed can be seen but not ticked.
 */
import { useState } from "react";
import type { CarChoices } from "../manualsApi";
import { BTN_GLASS, LIcon } from "../library/libraryUi";
import { basisLine, carVersionsQuestion, missingNamesLine, severalMakes, tickable, versionLine, versionLines, versionTitle, type VersionLine } from "./carVersions";

function VersionTick({ car, on, withMake, onToggle }: { car: VersionLine; on: boolean; withMake: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      disabled={car.locked}
      onClick={onToggle}
      className={`flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-4 py-2 text-left transition ${on ? "border-2 border-[#6d4aff] bg-[#f3eeff]" : "border border-[#e3dfff] bg-[#ffffff]"} ${car.locked ? "cursor-not-allowed bg-[#f4f2fa]" : "hover:bg-[#faf8ff]"}`}
      data-testid="mm-batch-version"
      data-state={car.state}
    >
      <LIcon
        name={on ? "check_box" : car.locked ? "block" : "check_box_outline_blank"}
        className={`text-[24px] ${on ? "text-[#6d4aff]" : "text-[#797588]"}`}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold [overflow-wrap:anywhere]">{versionTitle(car, withMake)}</span>
        <span className="block text-[13px] text-[#484556]">{versionLine(car)}</span>
        {car.why ? <span className="block text-[13px] text-[#92400e]">{car.why}</span> : null}
      </span>
    </button>
  );
}

export function CarVersionsPicker({ choices, ticks, market, built, error, onToggle, onTickAll }: {
  choices: CarChoices;
  ticks: string[];
  market: string | null;
  /** The build dates the ticked versions give, blank until they are known. */
  built: string;
  error: string;
  onToggle: (id: string) => void;
  /** Only for a model chosen by hand: a book is often for every version of it. */
  onTickAll: (on: boolean) => void;
}) {
  const [showOthers, setShowOthers] = useState(false);
  const missing = missingNamesLine(choices);
  if (!market) {
    return <p className="rounded-2xl bg-[#fff8ec] px-4 py-3 text-[14px] text-[#92400e]">Choose the country below first. Then Roam shows the versions sold there.</p>;
  }
  const { main, others } = versionLines(choices, market);
  const picked = choices.basis === "picked";
  if (picked && !main.length) {
    return <p className="rounded-2xl bg-[#fff8ec] px-4 py-3 text-[14px] text-[#92400e]" data-testid="mm-batch-version-none">{carVersionsQuestion(choices, { ticks, step: "ask", error: "" }, market)}</p>;
  }
  const all = picked ? tickable(choices, market) : [];
  const allOn = all.length > 0 && all.every((id) => ticks.includes(id));
  // A version the owner ticked by hand stays in view when the list is folded.
  const folded = others.filter((car) => !ticks.includes(car.id));
  const shown = showOthers ? others : others.filter((car) => ticks.includes(car.id));
  return (
    <div className="space-y-2" data-testid="mm-batch-versions">
      <p className="text-[14px] text-[#484556]">{basisLine(choices)}{picked || choices.basis === "owner" || choices.basis === "owners_manuals" ? "" : " Check them, then confirm."}</p>
      {missing ? (
        <p className="flex items-start gap-2 rounded-2xl bg-[#fff8ec] px-4 py-3 text-[14px] text-[#92400e]" data-testid="mm-batch-version-missing">
          <LIcon name="info" className="mt-0.5 text-[18px]" />
          {missing}
        </p>
      ) : null}
      {error ? <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#be123c]" role="alert">{error}</p> : null}
      {all.length > 1 ? (
        <button type="button" className={BTN_GLASS} onClick={() => onTickAll(!allOn)} data-testid="mm-batch-version-all">
          <LIcon name={allOn ? "remove_done" : "done_all"} className="text-[18px]" />
          {allOn ? "Untick all" : `Tick all ${all.length}`}
        </button>
      ) : null}
      <div role="group" aria-label="Car versions this book is for" className="space-y-2">
        {[...main, ...shown].map((car) => (
          <VersionTick key={car.id} car={car} withMake={severalMakes(choices)} on={ticks.includes(car.id)} onToggle={() => onToggle(car.id)} />
        ))}
      </div>
      {folded.length ? (
        <button type="button" className={`${BTN_GLASS} min-h-[48px]`} onClick={() => setShowOthers((on) => !on)} aria-expanded={showOthers} data-testid="mm-batch-version-others">
          <LIcon name={showOthers ? "expand_less" : "expand_more"} className="text-[18px]" />
          {showOthers ? "Hide other versions" : `${folded.length} other version${folded.length === 1 ? "" : "s"}`}
        </button>
      ) : null}
      {built ? <p className="text-[14px] font-semibold text-[#484556]" data-testid="mm-batch-version-built">These versions were built {built}.</p> : null}
    </div>
  );
}

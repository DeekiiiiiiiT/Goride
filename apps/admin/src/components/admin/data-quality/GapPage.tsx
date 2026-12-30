// Stitch "Dominion Data quality" 8–9: which cars lack one thing, by maker and then by model.
import { useDeferredValue } from "react";
import { useQuery } from "@tanstack/react-query";
import { Btn, Empty, NoMatch, PIcon } from "../parts-database/kit/pdbKit";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { yearWords } from "../platforms/platformsApi";
import { CarDot, CarRow, PhoneFoot, useMore } from "../platforms/platformsKit";
import { GAP, QUALITY_KEY, count, fetchGap, hasWords, type Overview } from "./qualityApi";
import { ListTop, Ring, Waiting } from "./qualityKit";
import type { GapId, Go, QualityPlace } from "./qualityUrl";

/** What fills this gap. Factory numbers are added on a car, so its page is the way there. */
const FILL: Partial<Record<GapId, { label: string; icon: string; go: () => void }>> = (() => {
  const manuals = { label: "Open Manuals", icon: "menu_book", go: () => goDominionPage("maintenance-templates", { tab: "manuals" }) };
  return { manual: manuals, years: manuals, frame: manuals, parts: { label: "Add parts", icon: "add", go: () => goDominionPage("parts-catalog", { tab: "add-parts" }) } };
})();

export function GapPage({ place, overview, go, up }: { place: QualityPlace; overview: Overview | undefined; go: Go; up: (patch: Partial<QualityPlace>) => void }) {
  const { gap, make } = place;
  const words = GAP[gap];
  const query = useQuery({ queryKey: [...QUALITY_KEY, "gap", gap, make.toLowerCase()], queryFn: () => fetchGap(gap, make) });
  const q = useDeferredValue(place.q.trim());
  const rows = query.data ?? [];
  const list = rows.filter((r) => !q || hasWords(`${r.make} ${r.model ?? ""}`, q));
  const more = useMore(list.length, 0);
  const total = rows.reduce((n, r) => n + r.cars, 0);
  const g = overview?.gaps[gap];
  const fill = FILL[gap];
  const fillButton = fill ? <Btn kind="primary" icon={fill.icon} onClick={fill.go}>{fill.label}</Btn> : null;
  return (
    <>
      <ListTop
        title={make || words.empty}
        onBack={() => up(make ? { make: "", q: "" } : { view: "", tab: "missing", q: "" })}
        search={rows.length > 9 || place.q ? { value: place.q, onChange: (value) => go({ q: value }, "replace"), placeholder: make ? "Search a model" : "Search a maker" } : undefined}
        action={fillButton}
      />
      <Waiting query={query} tiles={6}>
        {rows.length ? (
          <div className="pdb-glass flex items-center gap-4 rounded-[20px] p-4 md:rounded-[24px] md:px-6" data-testid="quality-gap-top">
            {make ? <CarDot make={make} size={56} /> : <Ring have={g?.have ?? 0} of={g?.of ?? 1} from={words.from} to={words.to} icon={words.icon} size={64} />}
            <p className="min-w-0 flex-1">
              <b className="pdb-head block text-[17px] font-bold leading-6 md:text-[18px]">{make ? words.missing(total) : g ? `${g.have.toLocaleString("en-US")} of ${g.of.toLocaleString("en-US")} cars ${words.have}` : words.missing(total)}</b>
              <span className="text-[14px] text-[var(--pdb-muted)]">{make ? count(rows.length, "model") : words.missing(total)}</span>
            </p>
          </div>
        ) : null}
        {list.length ? make ? (
          <ul className="pdb-glass grid gap-1 rounded-[24px] p-2 md:p-4 lg:grid-cols-2 lg:gap-x-6" data-testid="quality-models">
            {list.slice(0, more.shown).map((r) => (
              <li key={r.model}><CarRow testId="quality-model" make={r.make} title={r.model ?? ""} line={[yearWords(r.from, r.to), count(r.cars, "car")].filter(Boolean).join(" · ")} onClick={() => goDominionPage("motor-vehicles", { v: "model", make: r.make, model: r.model ?? "" })} /></li>
            ))}
          </ul>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 md:gap-6 xl:grid-cols-3" data-testid="quality-makers">
            {list.slice(0, more.shown).map((r) => (
              <li key={r.make}>
                <button type="button" data-testid="quality-maker" onClick={() => { go({ make: r.make, q: "" }); window.scrollTo(0, 0); }} className="pdb-glass flex w-full items-center gap-4 rounded-[20px] p-4 text-left transition hover:-translate-y-0.5 md:rounded-[24px] md:p-6">
                  <CarDot make={r.make} size={48} />
                  <span className="min-w-0 flex-1">
                    <span className="pdb-head block break-words text-[17px] font-bold">{r.make}</span>
                    <span className="block text-[13px] text-[var(--pdb-muted)]">{r.cars === 1 ? "car" : "cars"} in {count(r.models ?? 0, "model")}</span>
                  </span>
                  <b className="pdb-head pdb-num text-[24px] font-extrabold md:text-[28px]">{r.cars.toLocaleString("en-US")}</b>
                  <PIcon name="chevron_right" size={22} className="text-[var(--pdb-faint)]" />
                </button>
              </li>
            ))}
          </ul>
        ) : q ? <NoMatch text={`Nothing matches "${q}"`} onClear={() => go({ q: "" }, "replace")} /> : <Empty title="Nothing missing here." action={<Btn onClick={() => up(make ? { make: "" } : { view: "" })}>Back</Btn>} />}
        {more.more ? <div ref={more.end} className="pdb-skel h-24 rounded-[24px]" aria-hidden /> : null}
      </Waiting>
      {fillButton ? <PhoneFoot>{fillButton}</PhoneFoot> : null}
    </>
  );
}

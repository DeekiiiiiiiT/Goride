// Stitch "Dominion Data quality" 3–4: parts that wait for a check, and the window that confirms them.
import { useDeferredValue, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Blob, Btn, Chip, Empty, FIELD, InfoTip, NoMatch, PIcon, areaWorld, btnClass } from "../parts-database/kit/pdbKit";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { siteName, yearWords } from "../platforms/platformsApi";
import { CarDot, FieldBox, StepFrame, Tick, useMore } from "../platforms/platformsKit";
import { QUALITY_KEY, carName, confirmFits, count, fetchParts, hasWords, lineOf, numbersLine, partWords, placeOf, placesOf, reasonWords, reasonsOf, sharedNote, tickedAtFirst, undoFits, type Fit, type PartToCheck } from "./qualityApi";
import { Cars, ListTop, Waiting, useChange } from "./qualityKit";
import { readPlace, type Go, type QualityPlace } from "./qualityUrl";

const pages = (fits: Fit[]) => [...new Set(fits.map((f) => f.url).filter((u): u is string => Boolean(u && /^https?:/i.test(u))))];
/** Where the part can be changed or taken off one car: its own page in the parts database. */
const openPart = (part: PartToCheck, fit: Fit) => goDominionPage("parts-catalog", part.componentId
  ? { fp: "part", make: fit.make, model: fit.model, car: fit.carId, part: part.componentId, ...(fit.position ? { pos: fit.position } : {}), ...(fit.side ? { side: fit.side } : {}) }
  : { fp: "car", make: fit.make, model: fit.model, car: fit.carId });

function Source({ url, small }: { url: string; small?: boolean }) {
  return <a href={url} target="_blank" rel="noreferrer noopener" aria-label={`See the source, ${siteName(url)}`} title={siteName(url)} className={small ? "flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-accent)] hover:bg-[var(--pdb-raised)] md:h-11 md:w-11" : btnClass("secondary", "whitespace-nowrap max-md:flex-1 max-md:px-2")}><PIcon name="language" size={20} />{small ? null : "See the source"}</a>;
}

export function PartsToCheck({ place, owner, go, up }: { place: QualityPlace; owner: boolean; go: Go; up: (patch: Partial<QualityPlace>) => void }) {
  const query = useQuery({ queryKey: [...QUALITY_KEY, "fits"], queryFn: fetchParts, staleTime: 0 });
  const q = useDeferredValue(place.q.trim());
  const list = useMemo(() => (query.data ?? []).filter((p) => !q || hasWords(partWords(p), q)), [query.data, q]);
  const more = useMore(list.length, 0, 40);
  const part = query.data?.find((p) => p.groupId === place.open);
  return (
    <>
      <ListTop title="Parts to check" onBack={() => up({ view: "", q: "", open: "" })} search={{ value: place.q, onChange: (value) => go({ q: value }, "replace"), placeholder: "Search a part, number or car" }} />
      <Waiting query={query}>
        {list.length ? (
          <ul className="flex flex-col gap-3 md:gap-4" data-testid="quality-parts">
            {list.slice(0, more.shown).map((p) => <li key={p.groupId}><PartCard part={p} owner={owner} onOpen={() => go({ open: p.groupId })} /></li>)}
          </ul>
        ) : q ? <NoMatch text={`Nothing matches "${q}"`} onClear={() => go({ q: "" }, "replace")} /> : <Empty title="Every part is checked." action={<Btn onClick={() => up({ view: "" })}>Back to Data quality</Btn>} />}
        {more.more ? <div ref={more.end} className="pdb-skel h-24 rounded-[24px]" aria-hidden /> : null}
      </Waiting>
      {part ? <ConfirmPart key={part.groupId} part={part} owner={owner} onClose={() => up({ open: "" })} /> : null}
    </>
  );
}

function PartCard({ part, owner, onOpen }: { part: PartToCheck; owner: boolean; onOpen: () => void }) {
  const world = areaWorld(part.name);
  const reasons = reasonsOf(part.fits);
  const sources = pages(part.fits);
  return (
    <article data-testid="quality-part" className="pdb-glass flex flex-col gap-4 rounded-[20px] p-4 md:rounded-[24px] md:p-6 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <Blob {...world} size={48} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1 basis-[60%] lg:flex-none lg:basis-auto">
              <h2 className="pdb-head break-words text-[17px] font-bold leading-6">{part.name}</h2>
              {part.numbers.length ? <p className="break-words text-[13px] text-[var(--pdb-muted)]">{numbersLine(part.numbers)}</p> : null}
            </div>
            {placesOf(part.fits).map((p) => <Chip key={p}>{p}</Chip>)}
          </div>
          {reasons.slice(0, 2).map((r) => <p key={r} className="flex items-start gap-2 self-stretch rounded-[12px] bg-[var(--pdb-warn-bg)] px-3 py-2 text-[14px] font-semibold leading-5 text-[var(--pdb-warn)] lg:bg-transparent lg:p-0"><PIcon name="schedule" size={18} className="shrink-0" /><span className="min-w-0 break-words">{r}</span></p>)}
          {reasons.length > 2 ? <p className="text-[13px] text-[var(--pdb-muted)]">{count(reasons.length - 2, "more reason")}</p> : null}
          <Cars cars={part.fits} />
        </div>
      </div>
      <div className="flex shrink-0 gap-3">
        {sources.length === 1 ? <Source url={sources[0]} /> : null}
        <Btn kind={owner ? "primary" : "secondary"} className="max-md:flex-1" onClick={onOpen}>{owner ? "Confirm" : "Open"}</Btn>
      </div>
    </article>
  );
}

function ConfirmPart({ part, owner, onClose }: { part: PartToCheck; owner: boolean; onClose: () => void }) {
  const change = useChange();
  const [ticked, setTicked] = useState(() => tickedAtFirst(part));
  const on = part.fits.filter((f) => ticked.includes(f.id));
  const note = sharedNote(on);
  const [typed, setTyped] = useState<{ of: string; text: string } | null>(null);
  const text = note !== null && typed?.of === note ? typed.text : note ?? "";
  const all = on.length === part.fits.length;
  const manyReasons = reasonsOf(part.fits).length > 1;
  const cars = new Set(on.map((f) => f.carId)).size;
  const save = async () => {
    const ok = await change.run("confirm", async () => {
      const done = await confirmFits(on.map((f) => f.id), note !== null && text.trim() !== note ? text.trim() : undefined);
      if (!done.done) return { said: "Already confirmed" };
      const changed = new Set(on.filter((f) => done.ids.includes(f.id)).map((f) => f.carId)).size;
      return { said: `Confirmed for ${count(changed, "car")}`, undo: async () => ((await undoFits(done.ids)).done ? "Back in Parts to check" : "It was changed since, so nothing was undone") };
    });
    if (ok && readPlace().open === part.groupId) onClose(); // Back may have closed it while it was saving
  };
  return (
    <StepFrame testId="quality-confirm" title={part.name} onClose={onClose} busy={Boolean(change.busy)} error={change.error} footer={owner ? <>
      <Btn onClick={onClose} disabled={Boolean(change.busy)}>Cancel</Btn>
      <Btn kind="primary" busy={change.busy === "confirm"} disabled={!on.length} onClick={() => void save()}>{on.length ? `Confirm ${count(cars, "car")}` : "Tick the right cars"}</Btn>
    </> : <Btn onClick={onClose}>Close</Btn>}>
      <p className="break-words text-[14px] text-[var(--pdb-muted)]">{lineOf([part.numbers.slice(0, 4).join(", ") + (part.numbers.length > 4 ? ` and ${part.numbers.length - 4} more` : ""), placesOf(part.fits).join(", ")])}</p>
      {owner && part.fits.length > 1 ? (
        <div className="flex items-center justify-between gap-3">
          <span className="pdb-num text-[14px] font-semibold">{on.length} of {part.fits.length} ticked</span>
          <Btn onClick={() => setTicked(all ? [] : part.fits.map((f) => f.id))}>{all ? "Clear" : "Tick all"}</Btn>
        </div>
      ) : null}
      <ul className="flex flex-col gap-2">
        {part.fits.map((f) => {
          const yes = ticked.includes(f.id);
          const line = lineOf([yearWords(f.from, f.to), f.trim, f.engine, placeOf(f)]);
          const inside = (
            <>
              {owner ? <Tick on={yes} /> : null}
              <CarDot make={f.make} size={36} />
              <span className="min-w-0 flex-1">
                <span className="pdb-head block break-words text-[15px] font-bold leading-5">{carName(f)}</span>
                <span className="block break-words text-[13px] text-[var(--pdb-muted)]">{line}</span>
                {manyReasons || !owner ? <span className="block break-words text-[13px] font-semibold text-[var(--pdb-warn)]">{reasonWords(f)}</span> : null}
              </span>
            </>
          );
          const row = "flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-[16px] px-3 py-2 text-left";
          return (
            <li key={f.id} data-testid="quality-fit" className="flex items-center gap-2">
              {owner ? <button type="button" role="checkbox" aria-checked={yes} aria-label={lineOf([carName(f), line])} onClick={() => setTicked((now) => (yes ? now.filter((x) => x !== f.id) : [...now, f.id]))} className={`${row} ${yes ? "bg-[var(--pdb-tint)]" : "bg-[var(--pdb-raised)]"}`}>{inside}</button> : <div className={`${row} bg-[var(--pdb-raised)]`}>{inside}</div>}
              {f.url && /^https?:/i.test(f.url) ? <Source url={f.url} small /> : null}
              <button type="button" aria-label={`Change or remove it on ${carName(f)}`} title="Change or remove" onClick={() => openPart(part, f)} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-accent)] hover:bg-[var(--pdb-raised)] md:h-11 md:w-11"><PIcon name="edit" size={20} /></button>
            </li>
          );
        })}
      </ul>
      {owner && note !== null ? (
        <FieldBox label="Your note" htmlFor="quality-note" tip={<InfoTip text="Stays on the part. Empty it if it no longer matters." label="About the note" />}>
          <input id="quality-note" className={FIELD} maxLength={300} value={text} onChange={(e) => setTyped({ of: note, text: e.target.value })} />
        </FieldBox>
      ) : null}
    </StepFrame>
  );
}

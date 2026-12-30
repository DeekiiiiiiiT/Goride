// Stitch web 5, phone 5: find a car by model, maker or frame code. Used to make a family and to choose the other car of a shared part.
import { useDeferredValue, useEffect, useMemo, useRef, type RefObject } from "react";
import { Chip, SearchBox } from "../parts-database/kit/pdbKit";
import { lineOf, makersOf, matches, modelNames, yearWords, type PickBody } from "./platformsApi";
import { CarRow, useMore } from "./platformsKit";

export const pickName = (b: PickBody) => `${makersOf(b.models)[0]} ${modelNames(b.models).join(", ")}`;

export function CarPicker({ bodies, q, onQ, picked, onPick, single, searchBox }: {
  bodies: PickBody[];
  q: string;
  onQ: (q: string) => void;
  picked: string[];
  onPick: (body: PickBody) => void;
  /** One tap chooses it, instead of ticking several. */
  single?: boolean;
  searchBox?: RefObject<HTMLDivElement>;
}) {
  const late = useDeferredValue(q);
  const list = useMemo(() => bodies.filter((b) => matches({ models: b.models, bodies: [b] }, late)), [bodies, late]);
  const more = useMore(list.length, 0, 40);
  const { reset } = more;
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else reset(); }, [late, reset]);
  return (
    <>
      <div ref={searchBox}><SearchBox value={q} onChange={onQ} placeholder="Search a car, maker or code" label="Search a car, maker or code" testId="platforms-pick-search" /></div>
      {list.length ? (
        <ul className="flex flex-col gap-1 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2" data-testid="platforms-pick-list">
          {list.slice(0, more.shown).map((b) => (
            <li key={b.id}>
              <CarRow
                testId="platforms-pick"
                make={b.models[0].make}
                title={pickName(b)}
                line={lineOf([yearWords(b.yearFrom, b.yearTo), b.code])}
                chip={!single && b.familyId ? <Chip tone="warn">In another family</Chip> : null}
                on={single ? undefined : picked.includes(b.id)}
                onClick={() => onPick(b)}
              />
            </li>
          ))}
          {more.more ? <li ref={more.end} className="pdb-skel h-16 rounded-[16px]" aria-hidden /> : null}
        </ul>
      ) : <p className="py-8 text-center text-[14px] text-[var(--pdb-muted)]" data-testid="platforms-pick-none">{q ? `No car matches "${q}"` : "No cars to pick."}</p>}
    </>
  );
}

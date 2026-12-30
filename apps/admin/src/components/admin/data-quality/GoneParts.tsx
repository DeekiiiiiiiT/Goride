// Stitch "Dominion Data quality" 5: fits whose part no longer exists.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Btn, Empty, IconBtn, PIcon } from "../parts-database/kit/pdbKit";
import { Ask } from "../platforms/platformsKit";
import { QUALITY_KEY, count, dayWords, fetchGone, removeGone, undoFits, type GonePart } from "./qualityApi";
import { Cars, ListTop, Waiting, useChange } from "./qualityKit";
import type { QualityPlace } from "./qualityUrl";

export function GoneParts({ owner, up }: { owner: boolean; up: (patch: Partial<QualityPlace>) => void }) {
  const query = useQuery({ queryKey: [...QUALITY_KEY, "gone"], queryFn: fetchGone, staleTime: 0 });
  const change = useChange();
  const [asking, setAsking] = useState<GonePart[] | null>(null);
  const list = query.data ?? [];
  const fits = (parts: GonePart[]) => parts.reduce((n, p) => n + p.fits, 0);
  const remove = async () => {
    if (!asking) return;
    const ok = await change.run("remove", async () => {
      const done = await removeGone(asking.map((p) => p.groupId));
      if (!done.done) return { said: "Already gone" };
      return { said: `${count(done.done, "fit")} removed`, undo: async () => { const back = (await undoFits(done.ids)).done; return back ? `${count(back, "fit")} put back` : "They were changed since, so nothing was put back"; } };
    });
    if (ok) setAsking(null);
  };
  return (
    <>
      <ListTop
        title="Parts that are gone"
        tip="The part was deleted, but these cars still point at it. Nobody sees these fits."
        onBack={() => up({ view: "" })}
        action={owner && list.length > 1 ? <Btn kind="danger" icon="delete" onClick={() => setAsking(list)}>{`Remove all ${list.length}`}</Btn> : null}
        phoneAction={owner && list.length > 1 ? <IconBtn icon="delete_sweep" label={`Remove all ${list.length}`} onClick={() => setAsking(list)} /> : null}
      />
      <Waiting query={query}>
        {list.length ? (
          <ul className="grid gap-3 md:grid-cols-2 md:gap-6" data-testid="quality-gone">
            {list.map((p) => (
              <li key={p.groupId} data-testid="quality-gone-part" className="pdb-glass flex flex-col gap-4 rounded-[20px] p-4 md:rounded-[24px] md:p-6">
                <div className="flex items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-raised)] text-[var(--pdb-muted)]"><PIcon name="link_off" size={24} /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="pdb-head break-words text-[17px] font-bold leading-6">{p.name || "Part with no name"}</h2>
                    <p className="text-[13px] text-[var(--pdb-muted)]">{p.at ? `Added ${dayWords(p.at)}` : ""}</p>
                  </div>
                  <span className="pdb-num shrink-0 text-[15px] font-bold">{count(p.fits, "fit")}</span>
                </div>
                <Cars cars={p.cars} />
                {owner ? <Btn kind="danger" icon="delete" className="mt-auto self-stretch md:self-end" onClick={() => setAsking([p])}>Remove</Btn> : null}
              </li>
            ))}
          </ul>
        ) : <Empty title="Every fit has its part." action={<Btn onClick={() => up({ view: "" })}>Back to Data quality</Btn>} />}
      </Waiting>
      {asking ? (
        <Ask testId="quality-remove" title={`Remove ${count(fits(asking), "fit")}?`} yes="Remove" no="Keep" busy={change.busy === "remove"} error={change.error} onYes={() => void remove()} onNo={() => { change.clear(); setAsking(null); }}>
          The cars and all their other parts stay.
        </Ask>
      ) : null}
    </>
  );
}

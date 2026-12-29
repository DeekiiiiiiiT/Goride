// Stitch "Not placed yet" (web + phone, 29 Dec): part numbers with no section, one at a time or several at once. Plan S8.
import { useState } from "react";
import { Btn, Card, Empty, PIcon, StatusChip } from "../kit/pdbKit";
import type { UnplacedPart } from "./catalogueApi";
import { PhoneBar, placeWords } from "./sectionShared";

const keyOf = (p: UnplacedPart) => [p.number, p.brand, p.position, p.side].join("|");

export function NotPlaced({ parts, owner, onPlace, onOpen }: {
  parts: UnplacedPart[];
  owner: boolean;
  onPlace: (parts: UnplacedPart[]) => void;
  onOpen: (p: UnplacedPart) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const chosen = parts.filter((p) => picked.has(keyOf(p)));
  const all = chosen.length === parts.length;
  const stop = () => { setPicking(false); setPicked(new Set()); };
  const toggle = (k: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const pickAll = () => setPicked(all ? new Set() : new Set(parts.map(keyOf)));

  if (!parts.length) return <Empty title="Every part is in a section" />;
  return (
    <section className={`flex flex-col gap-4 ${picking ? "pb-24 md:pb-0" : ""}`} data-testid="fp-not-placed">
      {picking ? <PhoneBar title={`${chosen.length} selected`} onBack={stop} backIcon="close" backLabel="Stop selecting"><Btn onClick={pickAll}>{all ? "None" : "All"}</Btn></PhoneBar> : null}
      <div className="flex min-h-12 items-center gap-3">
        <span className="hidden h-11 w-11 items-center justify-center rounded-full bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)] md:flex"><PIcon name="inbox" className="text-[22px]" /></span>
        <h2 className="pdb-head flex-1 text-[20px] font-extrabold md:text-[28px]">{picking ? <span className="hidden md:inline">{chosen.length} selected</span> : null}<span className={picking ? "md:hidden" : ""}>Not placed yet</span></h2>
        {owner && !picking ? <Btn onClick={() => setPicking(true)} data-testid="fp-not-placed-select">Select</Btn> : null}
        {picking ? (
          <span className="hidden gap-2 md:flex">
            <Btn onClick={stop}>Cancel</Btn>
            <Btn onClick={pickAll}>{all ? "Clear all" : "Select all"}</Btn>
            <Btn kind="primary" disabled={!chosen.length} onClick={() => onPlace(chosen)}>Put {chosen.length || ""} in a section</Btn>
          </span>
        ) : null}
      </div>
      <ul className="flex flex-col gap-3">
        {parts.map((p) => {
          const k = keyOf(p);
          const on = picked.has(k);
          const words = (
            <span className="min-w-0 flex-1">
              <span className="pdb-head block text-[15px] font-bold leading-5">{[p.name, placeWords(p.position, p.side).toLowerCase()].filter(Boolean).join(" · ")}</span>
              <span className="block break-words text-[14px] text-[var(--pdb-muted)]">{[p.brand, p.number].filter(Boolean).join(" ")}</span>
            </span>
          );
          return (
            <li key={k} data-testid="fp-not-placed-row">
              {picking ? (
                <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(k)} className={`flex min-h-[68px] w-full items-center gap-3 rounded-[18px] border-[1.5px] bg-[var(--pdb-solid)] px-4 py-3 text-left ${on ? "border-[var(--pdb-primary)]" : "border-[var(--pdb-border)]"}`}>
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${on ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "border-2 border-[var(--pdb-control)]"}`}>{on ? <PIcon name="check" className="text-[16px]" /> : null}</span>
                  {words}
                  <StatusChip status={p.checking ? "needs_checking" : "verified"} />
                </button>
              ) : (
                <Card className="flex flex-wrap items-center gap-3 !rounded-[18px] !px-4 !py-3">
                  {words}
                  <StatusChip status={p.checking ? "needs_checking" : "verified"} />
                  <span className="flex w-full gap-2 md:w-auto">
                    <Btn className="flex-1" onClick={() => onOpen(p)} aria-label={`Details of ${p.number}`}>Details</Btn>
                    {owner ? <Btn className="flex-1 whitespace-nowrap" onClick={() => onPlace([p])}>Put in a section</Btn> : null}
                  </span>
                </Card>
              )}
            </li>
          );
        })}
      </ul>
      {picking ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 md:hidden">
          <Btn kind="primary" className="w-full" disabled={!chosen.length} onClick={() => onPlace(chosen)}>Put {chosen.length || ""} in a section</Btn>
        </div>
      ) : null}
    </section>
  );
}

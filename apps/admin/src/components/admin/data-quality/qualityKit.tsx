// The pieces the Data quality screens share: the ring, the top of a list, and cars as small coloured circles.
import { useId, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CouldNotLoad, IconBtn, InfoTip, LoadingTiles, PIcon, SearchBox } from "../parts-database/kit/pdbKit";
import { PhoneBar, ROUND } from "../parts-database/find/sectionShared";
import { CarDot } from "../platforms/platformsKit";
import { modelsOf } from "./qualityApi";

/** How much is there: a ring that fills clockwise from the top. */
export function Ring({ have, of, from, to, icon, size = 112 }: { have: number; of: number; from: string; to: string; icon: string; size?: number }) {
  const id = useId();
  const thick = Math.round(size / 11);
  const r = (size - thick) / 2;
  const round = 2 * Math.PI * r;
  const share = of ? Math.min(1, have / of) : 1;
  // Something is never drawn as nothing, and almost full is never drawn as full.
  const drawn = share === 0 ? 0 : share === 1 ? round : Math.min(round - thick * 1.6, Math.max(1, share * round));
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} className="-rotate-90">
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--pdb-tint)" strokeWidth={thick} />
        {drawn ? <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={thick} strokeLinecap="round" strokeDasharray={`${drawn} ${round}`} /> : null}
      </svg>
      <span className="absolute" style={{ color: from }}><PIcon name={icon} fill size={Math.round(size * 0.3)} /></span>
    </span>
  );
}

/** The top of every list: Back, the title, a search when the list is long, and one action. */
export function ListTop({ title, tip, onBack, search, action, phoneAction }: {
  title: string;
  tip?: string;
  onBack: () => void;
  search?: { value: string; onChange: (value: string) => void; placeholder: string };
  action?: ReactNode;
  /** A round button in the phone's top bar. */
  phoneAction?: ReactNode;
}) {
  const [open, setOpen] = useState(Boolean(search?.value));
  const box = search ? <SearchBox value={search.value} onChange={search.onChange} placeholder={search.placeholder} label={search.placeholder} testId="quality-search" /> : null;
  return (
    <>
      <PhoneBar title={title} onBack={onBack}>
        {search ? <button type="button" aria-label="Search" aria-expanded={open} onClick={() => { if (open) search.onChange(""); setOpen(!open); }} className={ROUND}><PIcon name={open ? "search_off" : "search"} size={22} /></button> : null}
        {phoneAction}
      </PhoneBar>
      <header className="hidden flex-wrap items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back" onClick={onBack} />
        <h1 className="pdb-head text-[32px] font-extrabold leading-tight tracking-tight">{title}</h1>
        {tip ? <InfoTip text={tip} label={`About ${title}`} /> : null}
        <span className="flex-1" />
        {box ? <div className="w-[320px]">{box}</div> : null}
        {action}
      </header>
      {search && open ? <div className="md:hidden">{box}</div> : null}
    </>
  );
}

/** Loading, failed, or the list. */
export function Waiting({ query, tiles = 4, children }: { query: { data: unknown; isError: boolean; refetch: () => unknown }; tiles?: number; children: ReactNode }) {
  if (query.data !== undefined) return <>{children}</>;
  return query.isError ? <CouldNotLoad onRetry={() => void query.refetch()} /> : <LoadingTiles count={tiles} testId="quality-loading" />;
}

/** The models a thing is about: a few circles with names, and how many more. */
export function Cars({ cars, max = 4 }: { cars: Array<{ make: string; model: string }>; max?: number }) {
  const all = modelsOf(cars);
  const shown = all.length > max ? all.slice(0, max - 1) : all;
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {shown.map((c) => (
        <li key={`${c.make}|${c.model}`} className="flex items-center gap-2 text-[14px] font-semibold"><CarDot make={c.make} size={28} />{c.make} {c.model}</li>
      ))}
      {all.length > shown.length ? <li className="pdb-num flex h-7 items-center rounded-full bg-[var(--pdb-tint)] px-3 text-[13px] font-semibold text-[var(--pdb-accent)]">+{all.length - shown.length}</li> : null}
    </ul>
  );
}

/** On a phone the message goes at the bottom: at the top it would cover Back and the menu. */
export const where = () => (window.matchMedia("(max-width: 767px)").matches ? { position: "bottom-center" as const } : {});

/** One change at a time: says what happened, offers Undo, and brings every screen that counts up to date. */
export function useChange() {
  const client = useQueryClient();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function run(id: string, work: () => Promise<{ said: string; undo?: () => Promise<string> }>): Promise<boolean> {
    if (busy) return false;
    setBusy(id);
    setError("");
    try {
      const { said, undo } = await work();
      toast.success(said, undo ? {
        ...where(),
        duration: 10_000,
        action: {
          label: "Undo",
          onClick: () => {
            undo()
              .then((text) => { toast.success(text, where()); return client.invalidateQueries(); })
              .catch((e: unknown) => { toast.error(e instanceof Error ? e.message : "Could not undo that.", where()); });
          },
        },
      } : where());
      await client.invalidateQueries(); // parts, cars and counts are on many screens; only the open one reads again now
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Nothing was changed.");
      return false;
    } finally {
      setBusy("");
    }
  }
  return { busy, error, run, clear: () => setError("") };
}

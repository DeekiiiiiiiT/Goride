// Stitch web 7, phone 8–9: a part this car shares with a car that is not its sister. Opens empty: nothing is ever filled in for the person.
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, FIELD, InfoTip, PIcon, Pill, areaWorld } from "../parts-database/kit/pdbKit";
import { fetchPartsBrowse } from "../parts-database/partsDatabaseApi";
import { leave, useUnsaved } from "../routes/leave";
import { CarPicker } from "./CarPicker";
import { bodyName, useAskAgain } from "./GroupPage";
import { EMPTY_DRAFT, alreadyShared, checkYears, draftOf, isWebLink, lineOf, modelNames, pickBodies, saveSharedPart, type Group, type GroupDetail, type SharedPart, type SharedPartDraft } from "./platformsApi";
import { CarDot, FieldBox, StepFrame, Strip, toFirstMistake, useIsPhone } from "./platformsKit";

type Step = "part" | "years" | "other";
const YEAR = `${FIELD} pdb-num px-3 text-center`;

export function SharedPartForm({ d, groups, change, onClose, onSaved }: { d: GroupDetail; groups: Group[]; change?: SharedPart; onClose: () => void; onSaved: () => void }) {
  const phone = useIsPhone();
  const again = useAskAgain();
  const [first] = useState<SharedPartDraft>(() => (change ? draftOf(change) : { ...EMPTY_DRAFT, hereId: d.bodies.length === 1 ? d.bodies[0].id : "" }));
  const [f, setF] = useState(first);
  const [part, setPart] = useState(change?.partType ?? "");
  const [step, setStep] = useState<Step>("part");
  const [q, setQ] = useState("");
  const [tried, setTried] = useState<"" | "part" | "all">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const types = useQuery({ queryKey: ["platforms", "part-types"], queryFn: fetchPartsBrowse, staleTime: 10 * 60_000 });
  const others = useMemo(() => {
    const mine = new Set(d.bodies.map((b) => b.id));
    return pickBodies(groups).filter((b) => !mine.has(b.id));
  }, [groups, d.bodies]);

  const set = (patch: Partial<SharedPartDraft>) => { setError(""); setF((now) => ({ ...now, ...patch })); };
  useUnsaved(!saved && (JSON.stringify(f) !== JSON.stringify(first) || part !== (change?.partType ?? "")));
  const close = () => leave(onClose);

  const allTypes = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; area: string }>();
    for (const s of types.data?.systems ?? []) for (const c of s.components) if (!seen.has(c.id)) seen.set(c.id, { id: c.id, name: c.plainName, area: s.plainName });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [types.data]);
  const typed = part.trim().toLowerCase();
  const suggestions = f.partTypeId || !typed ? [] : allTypes.filter((t) => `${t.name} ${t.area}`.toLowerCase().includes(typed)).sort((a, b) => Number(!a.name.toLowerCase().startsWith(typed)) - Number(!b.name.toLowerCase().startsWith(typed))).slice(0, 7);

  const here = d.bodies.find((b) => b.id === f.hereId);
  const other = others.find((b) => b.id === f.otherId);
  const otherName = other ? modelNames(other.models).join(", ") : change && f.otherId === change.otherId ? change.otherModels?.join(", ") || change.otherCode : "";
  const otherMaker = other?.models[0].make ?? change?.otherMaker ?? "";
  const otherCode = other?.code ?? change?.otherCode ?? "";
  const years = checkYears(f);
  const twice = f.hereId && f.otherId && f.partTypeId ? alreadyShared(d.shared, f, change?.id) : false;
  const need = {
    here: !f.hereId ? "Choose which of these cars." : undefined,
    other: !f.otherId ? "Choose the other car." : undefined,
    part: !f.partTypeId ? "Choose a part from the list." : twice ? "This shared part is already saved." : undefined,
    source: !isWebLink(f.source) ? "Paste a web link, like https://…" : undefined,
  };
  const partOk = !need.here && !need.other && !need.part;
  const yearsOk = !years.here && !years.there && !need.source;
  const show = (at: "part" | "all", text?: string) => (tried === "all" || tried === at ? text : undefined);

  async function save() {
    setTried("all");
    if (!partOk) { setStep("part"); toFirstMistake(); return; }
    if (!yearsOk) { toFirstMistake(); return; }
    setBusy(true);
    setError("");
    try {
      await saveSharedPart(d.id, { ...f, source: f.source.trim(), note: f.note.trim() }, change?.id);
      flushSync(() => setSaved(true)); // closing goes Back, and that must not ask about work that is saved
      toast.success("Shared part saved");
      onSaved();
      void again();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  if (step === "other") {
    return (
      <StepFrame testId="platforms-other-step" title="Choose the other car" back={() => setStep("part")} onClose={close} footer={<Btn onClick={() => setStep("part")}>Back</Btn>}>
        <CarPicker single bodies={others} q={q} onQ={setQ} picked={[]} onPick={(b) => { set({ otherId: b.id }); setStep("part"); }} />
      </StepFrame>
    );
  }

  const box = "max-md:rounded-[20px] max-md:border max-md:border-[var(--pdb-border)] max-md:bg-[var(--pdb-solid)] max-md:p-4";
  const tile = "flex min-h-[72px] min-w-0 flex-1 items-center gap-3 md:rounded-[20px] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-raised)] md:p-4";
  const names = (title: string, line: string) => (
    <span className="min-w-0 flex-1"><span className="pdb-head block break-words text-[16px] font-bold leading-5">{title}</span><span className="block text-[13px] leading-5 text-[var(--pdb-muted)]">{line}</span></span>
  );
  const thePart = (
    <>
      <div className={box}>
        <div className="flex flex-col gap-2 md:flex-row md:items-stretch md:gap-3">
          <div className={tile}>
            {here ? <><CarDot make={here.cars[0]?.make ?? here.maker} size={44} />{names([...new Set(here.cars.map((c) => c.model))].join(", ") || here.code, lineOf([here.cars[0]?.make ?? here.maker, here.code]))}</> : <span className="text-[14px] font-semibold text-[var(--pdb-muted)]">Which of these cars?</span>}
          </div>
          <span aria-hidden className="flex items-center text-[var(--pdb-accent)] max-md:pl-3"><PIcon name="link" size={22} /><span className="ml-4 h-px flex-1 bg-[var(--pdb-border)] md:hidden" /></span>
          <div className={tile}>
            {f.otherId ? <><CarDot make={otherMaker} size={44} />{names(otherName, lineOf([otherMaker, otherCode]))}<Btn className="shrink-0 !px-4" onClick={() => setStep("other")}>Change</Btn></> : <Btn className="w-full" icon="search" onClick={() => setStep("other")}>Choose the other car</Btn>}
          </div>
        </div>
        {d.bodies.length > 1 ? (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Which of these cars?">
            {d.bodies.map((b) => <Pill key={b.id} on={b.id === f.hereId} onClick={() => set({ hereId: b.id })}>{bodyName(b)}</Pill>)}
          </div>
        ) : null}
        {show("part", need.here ?? need.other) ? <p data-mistake tabIndex={-1} role="alert" className="mt-2 text-[13px] font-semibold text-[var(--pdb-danger)] outline-none">{need.here ?? need.other}</p> : null}
      </div>
      <div className={box}>
        <FieldBox label="Part" htmlFor="shared-part" error={twice ? need.part : show("part", need.part)}>
          <span className="relative block">
            <PIcon name={f.partTypeId ? areaWorld(part).icon : "search"} size={20} className={`pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 ${f.partTypeId ? "text-[var(--pdb-accent)]" : "text-[var(--pdb-faint)]"}`} />
            <input id="shared-part" autoComplete="off" className={`${FIELD} pl-12`} value={part} placeholder="Search a part" aria-invalid={Boolean(twice || show("part", need.part))} aria-describedby="shared-part-error" onChange={(e) => { setPart(e.target.value); set({ partTypeId: "" }); }} />
          </span>
          {types.isError ? <span className="flex items-center gap-3 text-[13px] text-[var(--pdb-muted)]">The parts list didn't load.<Btn onClick={() => void types.refetch()}>Try again</Btn></span> : null}
          {suggestions.length ? (
            <ul className="rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-1" data-testid="platforms-part-list">
              {suggestions.map((t) => (
                <li key={t.id}><button type="button" onClick={() => { setPart(t.name); set({ partTypeId: t.id }); }} className="flex min-h-[48px] w-full items-center gap-3 rounded-[12px] px-3 text-left hover:bg-[var(--pdb-raised)]"><PIcon name={areaWorld(t.area).icon} size={20} className="text-[var(--pdb-accent)]" /><span className="flex-1 text-[15px] font-semibold">{t.name}</span><span className="text-[13px] text-[var(--pdb-muted)]">{t.area}</span></button></li>
              ))}
            </ul>
          ) : typed && !f.partTypeId && types.data ? <span className="text-[13px] text-[var(--pdb-muted)]">No part called "{part.trim()}"</span> : null}
        </FieldBox>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className={box}>
          <Pills label="Place" value={f.position} options={[["front", "Front"], ["rear", "Rear"], ["", "Anywhere"]]} onPick={(position) => set({ position, side: position ? f.side : "" })} />
        </div>
        {f.position ? <div className={box}><Pills label="Side" value={f.side} options={[["left", "Left"], ["right", "Right"], ["both", "Both"], ["", "Any"]]} onPick={(side) => set({ side })} /></div> : null}
      </div>
      <div className={box}>
        <Pills label="Covers" tip={<InfoTip label="What does it cover?" text="This part: only this one. The whole system: everything that works with it, like all the brakes." />} value={f.scope} options={[["component", "This part"], ["system", "The whole system"]]} onPick={(scope) => set({ scope: scope as SharedPartDraft["scope"] })} />
      </div>
    </>
  );
  const year = (key: "hereFrom" | "hereTo" | "otherFrom" | "otherTo", label: string, hint: string, bad?: string) => (
    <input aria-label={label} inputMode="numeric" maxLength={4} autoComplete="off" placeholder={hint} aria-invalid={Boolean(bad)} className={YEAR} value={f[key]} onChange={(e) => set({ [key]: e.target.value.replace(/\D/g, "") })} />
  );
  const halfTyped = [f.hereFrom, f.hereTo, f.otherFrom, f.otherTo].some((y) => y && y.length < 4);
  const theYears = (
    <>
      <div className={`flex flex-col gap-4 ${box}`}>
        <div className="grid gap-4 md:grid-cols-2">
          {([["Built here", "hereFrom", "hereTo", years.here, here ? bodyName(here) : ""], ["Built there", "otherFrom", "otherTo", years.there, otherName]] as const).map(([label, from, to, bad, whose]) => (
            <div key={label} className="flex flex-col gap-1.5" role="group" aria-label={label}>
              <span className="flex items-baseline justify-between gap-3 text-[14px] font-semibold">{label}<span className="truncate text-[13px] font-normal text-[var(--pdb-muted)] md:hidden">{whose}</span></span>
              <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">{year(from, `${label} from`, "From", halfTyped && tried !== "all" ? undefined : bad)}<span className="text-[14px] text-[var(--pdb-muted)]">to</span>{year(to, `${label} to`, "To", halfTyped && tried !== "all" ? undefined : bad)}</span>
              {bad && (!halfTyped || tried === "all") ? <span className="text-[13px] font-semibold text-[var(--pdb-danger)]">{bad}</span> : null}
            </div>
          ))}
        </div>
        {halfTyped ? null : years.good ? <Strip tone="ok" icon="check_circle">{years.good}</Strip> : years.here || years.there ? null : <Strip tone="plain" icon="info">No years means every year.</Strip>}
      </div>
      <div className={`flex flex-col gap-4 ${box}`}>
        <FieldBox label="Source link" htmlFor="shared-source" error={show("all", need.source)}>
          <span className="relative block">
            <PIcon name="public" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--pdb-faint)]" />
            <input id="shared-source" type="url" inputMode="url" autoComplete="off" className={`${FIELD} pl-12`} value={f.source} placeholder="Paste the web page" aria-invalid={Boolean(show("all", need.source))} aria-describedby="shared-source-error" onChange={(e) => set({ source: e.target.value })} />
          </span>
        </FieldBox>
        <FieldBox label="Note (optional)" htmlFor="shared-note">
          <textarea id="shared-note" rows={2} maxLength={500} className={`${FIELD} py-3`} value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </FieldBox>
      </div>
    </>
  );

  const title = change ? "Change this shared part" : "Add a shared part";
  if (phone && step === "part") {
    return <StepFrame testId="platforms-share-step" title={title} step="1 of 2" onClose={close} footer={<Btn kind="primary" onClick={() => { setTried("part"); if (partOk) { setTried(""); setStep("years"); } else toFirstMistake(); }}>Next</Btn>}>{thePart}</StepFrame>;
  }
  const saveButton = <Btn kind="primary" busy={busy} onClick={() => void save()}>Save shared part</Btn>;
  if (phone) return <StepFrame testId="platforms-years-step" title="Years and source" step="2 of 2" back={() => setStep("part")} onClose={close} busy={busy} error={error} footer={saveButton}>{theYears}</StepFrame>;
  return <StepFrame testId="platforms-share-step" title={title} onClose={close} busy={busy} error={error} footer={<><Btn onClick={close} disabled={busy}>Cancel</Btn>{saveButton}</>}>{thePart}{theYears}</StepFrame>;
}

function Pills({ label, tip, value, options, onPick }: { label: string; tip?: React.ReactNode; value: string; options: Array<[string, string]>; onPick: (value: string) => void }) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <span className="flex items-center gap-1 text-[14px] font-semibold">{label}{tip}</span>
      <div className="flex flex-wrap gap-2">{options.map(([id, name]) => <Pill key={id} on={value === id} onClick={() => onPick(id)}>{name}</Pill>)}</div>
    </div>
  );
}

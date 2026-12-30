// Stitch web 5–6, phone 5–7: make a family of sister cars, or add cars to one.
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { Btn, FIELD, InfoTip, PIcon } from "../parts-database/kit/pdbKit";
import { leave, useUnsaved } from "../routes/leave";
import { CarPicker, pickName } from "./CarPicker";
import { useAskAgain } from "./GroupPage";
import { groupName, isWebLink, makersOf, modelNames, pickBodies, saveFamily, suggestedName, type Group, type PickBody } from "./platformsApi";
import { FieldBox, StepFrame, Strip, Tree, toFirstMistake, useIsPhone, type TreeNode } from "./platformsKit";

const SOURCE_TIP = "The web page that says these are the same car underneath. The maker's own page is best.";

export function FamilyForm({ groups, base: given, start, onClose, onSaved }: {
  groups: Group[];
  /** Adding to this group: a family, or one platform with no family yet. */
  base?: Group & { source?: string | null };
  /** Cars already ticked in the list. */
  start: string[];
  onClose: () => void;
  onSaved: (familyId: string) => void;
}) {
  const phone = useIsPhone();
  const base = useRef(given).current; // as it was when the form opened: a refresh behind it never restarts it
  const again = useAskAgain();
  const all = useMemo(() => pickBodies(groups), [groups]);
  const family = base?.kind === "family" ? base : undefined;
  const fixed = useMemo(() => (family ? all.filter((b) => b.familyId === family.id) : []), [all, family]);
  const first = useRef(base && !family ? base.bodies.map((b) => b.id) : start).current;
  const [picked, setPicked] = useState<string[]>(first);
  const [step, setStep] = useState<"pick" | "source" | "check">(start.length > 1 ? "source" : "pick");
  const [q, setQ] = useState("");
  const [typedName, setTypedName] = useState<string | null>(family ? groupName(family) : null);
  const [source, setSource] = useState(family?.source ?? "");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const searchBox = useRef<HTMLDivElement>(null);

  const chosen = picked.map((id) => all.find((b) => b.id === id)).filter((b): b is PickBody => Boolean(b) && !fixed.includes(b!));
  const offered = useMemo(() => (family ? all.filter((b) => b.familyId !== family.id) : all), [all, family]);
  const everyone = [...fixed, ...chosen];
  const name = typedName ?? suggestedName(everyone);
  const need = family ? 1 - chosen.length : 2 - chosen.length;
  const changed = picked.join() !== first.join() || (typedName !== null && typedName !== (family ? groupName(family) : null)) || source !== (family?.source ?? "") || Boolean(note);
  useUnsaved(!saved && (changed || start.length > 0));
  const close = () => leave(onClose);

  /** Bodies that leave a family they are in now, and whether that family ends. */
  const leaves = useMemo(() => {
    const out = new Map<string, { name: string; cars: PickBody[] }>();
    for (const b of chosen) if (b.familyId) out.set(b.familyId, { name: b.familyName ?? "", cars: [...(out.get(b.familyId)?.cars ?? []), b] });
    return [...out].map(([id, x]) => ({ id, ...x, ends: all.filter((b) => b.familyId === id).length - x.cars.length < 2 }));
  }, [picked, all]);

  const nameError = tried && !name.trim() ? "Give it a name." : undefined;
  const sourceError = tried && !isWebLink(source) ? "Paste a web link, like https://…" : undefined;
  const ready = Boolean(name.trim()) && isWebLink(source);
  const flip = (b: PickBody) => { setError(""); setPicked((now) => (now.includes(b.id) ? now.filter((x) => x !== b.id) : [...now, b.id])); };

  async function save() {
    setTried(true);
    if (!ready || need > 0) { toFirstMistake(); return; }
    setBusy(true);
    setError("");
    try {
      const done = await saveFamily({ familyId: family?.id, label: name.trim(), platformIds: chosen.map((b) => b.id), evidenceUrl: source.trim(), reason: note.trim() || undefined, action: "add", move: leaves.length > 0 });
      flushSync(() => setSaved(true)); // closing goes Back, and that must not ask about work that is saved
      toast.success(`${name.trim()} saved`);
      onSaved(done.familyId ?? "");
      void again();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      void again(); // someone else may have changed the family meanwhile
    }
  }

  const node = (b: PickBody, extra: Partial<TreeNode> = {}): TreeNode => ({ key: b.id, make: b.models[0].make, label: modelNames(b.models).join(", "), ...extra });
  const wide = everyone.length > 4;

  if (step === "pick") {
    const findNext = () => searchBox.current?.querySelector("input")?.focus();
    return (
      <StepFrame
        testId="platforms-pick-step"
        title={phone ? "Pick the cars" : "Which cars are sisters?"}
        step="1 of 3"
        onClose={close}
        footer={<>
          <Btn className="max-md:hidden" onClick={close}>Cancel</Btn>
          <Btn kind="primary" disabled={need > 0} onClick={() => setStep("source")}>{need > 1 ? `Pick ${need} cars` : need === 1 ? (everyone.length ? "Pick one more" : "Pick a car") : "Next"}</Btn>
        </>}
      >
        {everyone.length ? (
          <div className="shrink-0 overflow-x-auto rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4 pt-5" data-testid="platforms-picked">
            <div className="mx-auto w-max"><Tree size={56} cell={96} nodes={[...fixed.map((b) => node(b)), ...chosen.map((b) => node(b, { onRemove: () => flip(b) }))]} add={findNext} /></div>
          </div>
        ) : null}
        <CarPicker bodies={offered} q={q} onQ={setQ} picked={picked} onPick={flip} searchBox={searchBox} />
      </StepFrame>
    );
  }

  const fields = (
    <div className="flex flex-col gap-4 max-md:rounded-[20px] max-md:border max-md:border-[var(--pdb-border)] max-md:bg-[var(--pdb-solid)] max-md:p-4">
      <FieldBox label="Name" htmlFor="family-name" error={nameError}>
        <input id="family-name" className={FIELD} value={name} maxLength={80} aria-invalid={Boolean(nameError)} aria-describedby="family-name-error" onChange={(e) => setTypedName(e.target.value)} />
      </FieldBox>
      <FieldBox label="Source link" htmlFor="family-source" error={sourceError} tip={<InfoTip text={SOURCE_TIP} label="What counts as a source?" />}>
        <span className="relative block">
          <PIcon name="public" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--pdb-faint)]" />
          <input id="family-source" type="url" inputMode="url" autoComplete="off" className={`${FIELD} pl-12`} value={source} placeholder="Paste the web page" aria-invalid={Boolean(sourceError)} aria-describedby="family-source-error" onChange={(e) => setSource(e.target.value)} />
        </span>
      </FieldBox>
      <FieldBox label="Note (optional)" htmlFor="family-note">
        <textarea id="family-note" rows={2} maxLength={500} className={`${FIELD} py-3`} value={note} onChange={(e) => setNote(e.target.value)} />
      </FieldBox>
    </div>
  );
  if (phone && step === "source") {
    return (
      <StepFrame
        testId="platforms-source-step"
        title="Name and source"
        step="2 of 3"
        back={() => setStep("pick")}
        onClose={close}
        error={error}
        footer={<Btn kind="primary" onClick={() => { setTried(true); if (ready) setStep("check"); else toFirstMistake(); }}>Next</Btn>}
      >
        <div className="shrink-0 overflow-x-auto py-1"><div className="mx-auto w-max"><Tree size={44} cell={72} nodes={everyone.map((b) => ({ key: b.id, make: b.models[0].make }))} /></div></div>
        {fields}
      </StepFrame>
    );
  }
  return (
    <StepFrame
      testId="platforms-check-step"
      title="Check the family"
      step="3 of 3"
      back={() => setStep(phone ? "source" : "pick")}
      onClose={close}
      busy={busy}
      error={error}
      footer={<>
        <Btn className="max-md:hidden" onClick={close} disabled={busy}>Cancel</Btn>
        <Btn kind="primary" busy={busy} disabled={need > 0} onClick={() => void save()}>{leaves.length ? "Move and save" : "Save family"}</Btn>
      </>}
    >
      <div className="flex shrink-0 flex-col items-center gap-3 max-md:rounded-[20px] max-md:border max-md:border-[var(--pdb-border)] max-md:bg-[var(--pdb-solid)] max-md:p-4" data-testid="platforms-after">
        <div className="max-w-full overflow-x-auto pt-4"><div className="mx-auto w-max"><Tree size={phone ? 64 : wide ? 64 : 88} cell={phone ? 92 : wide ? 104 : 144} nodes={everyone.map((b) => node(b, { sub: makersOf(b.models).join(", "), isNew: !fixed.includes(b) }))} /></div></div>
        {phone ? <p className="pdb-head break-words text-center text-[18px] font-bold">{name}</p> : null}
      </div>
      {leaves.map((x) => (
        <Strip key={x.id} tone="warn" icon="swap_horiz">
          <span>{x.cars.map(pickName).join(", ")} {x.cars.length === 1 ? "leaves" : "leave"} {x.name}.</span>
          {x.ends ? <span>That family ends, because it has fewer than 2 cars left.</span> : null}
        </Strip>
      ))}
      {phone ? null : fields}
      <Strip tone="plain" icon="link">Parts and service schedules for one will also show for the {everyone.length > 2 ? "others" : "other"}.</Strip>
    </StepFrame>
  );
}

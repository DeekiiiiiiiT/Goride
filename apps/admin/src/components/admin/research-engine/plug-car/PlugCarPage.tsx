// Stitch "plug-id-label" Dominion screens 1–3 (web and phone): which car is this, save this code, new version. Never says who is waiting.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../../../auth/AuthContext";
import { Btn, Card, Chip, Dialog, FIELD, IconBtn, PIcon, SearchBox } from "../../parts-database/kit/pdbKit";
import { Ask, CarDot, FieldBox, Menu, PhoneFoot, Strip, Tick, toFirstMistake, useIsPhone } from "../../platforms/platformsKit";
import { ReError, ReSkeleton } from "../ReKit";
import { answerWords, carsWord, checksOf, choiceName, factsOf, nameOf, Refused, waitingApi, yearsOf, type Answer, type CarChoice, type Check, type WaitingCar } from "./plugWaitingApi";
import "./plugCar.css";

export const PlugChip = () => <Chip tone="violet" icon="power" testId="plug-chip">Roam Plug</Chip>;
const words = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");
/** Two buttons side by side, on a phone too. */
const Pair = ({ children }: { children: ReactNode }) => <div className="flex w-full gap-3 max-md:[&>*]:flex-1 md:contents">{children}</div>;
/** The metal plate from the car door. */
export const Plate = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`plug-plate ${className}`}><i /><i /><i /><i />{children}</div>;

export type Note = { text: string; undo?: string };
export function PlugCarPage({ job, onBack, onDone }: { job: string; onBack: () => void; onDone: (note: Note) => void }) {
  const { session } = useAuth(); const token = session?.access_token ?? ""; const phone = useIsPhone();
  const [car, setCar] = useState<WaitingCar | null>(null); const [own, setOwn] = useState<CarChoice[]>([]); const [gone, setGone] = useState(false); const [failed, setFailed] = useState("");
  const [picked, setPicked] = useState<CarChoice | null>(null); const [open, setOpen] = useState<"" | "save" | "version" | "clearer">(""); const [error, setError] = useState(""); const [saved, setSaved] = useState(""); const [busy, setBusy] = useState(false); const [all, setAll] = useState(false);
  const [q, setQ] = useState(""); const [found, setFound] = useState<{ q: string; list: CarChoice[] } | null>(null); const [finding, setFinding] = useState(false); const [notFound, setNotFound] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setFailed("");
    try { const d = await waitingApi.one(token, job); setCar(d.car); setOwn(d.choices); setPicked((p) => d.choices.find((c) => c.id === p?.id) ?? p); setGone(false); } catch (err) { if (err instanceof Refused && err.status === 404) setGone(true); else setFailed(words(err)); }
  }, [token, job]);
  useEffect(() => { void load(); }, [load]);
  // Find another car: asked once the typing stops, and only the newest answer counts.
  useEffect(() => {
    const text = q.trim(); setNotFound("");
    if (text.length < 2) { setFound(null); return; }
    let live = true;
    const wait = setTimeout(() => { waitingApi.one(token, job, text).then((d) => { if (live) setFound({ q: text, list: d.choices }); }, (err) => { if (live) setNotFound(words(err)); }); }, 300);
    return () => { live = false; clearTimeout(wait); };
  }, [q, token, job]);

  if (gone) return <Frame onBack={onBack}><Card className="flex flex-col items-center gap-4 !py-16 text-center" testId="plug-car-gone"><span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"><PIcon name="check" size={30} /></span><h2 className="pdb-head text-[20px] font-bold">Nobody is waiting for this one now</h2><Btn kind="primary" onClick={onBack}>Back to the list</Btn></Card></Frame>;
  if (!car) return <Frame onBack={onBack}>{failed ? <ReError title="Couldn't load this car" message={failed} onRetry={() => void load()} /> : <ReSkeleton rows={4} testId="plug-car-loading" />}</Frame>;

  const label = Boolean(car.label_code), name = nameOf(car, own), facts = factsOf(car, name), shown = phone && !all ? facts.filter((f) => f.first) : facts;
  const searching = q.trim().length >= 2, list = searching ? found?.list ?? [] : own, rows = picked && !list.some((c) => c.id === picked.id) ? [picked, ...list] : list;
  const finish = (a: Answer) => {
    if (a.checking || (a.left && !a.ready)) { setOpen(""); setSaved(answerWords(a)); void load(); return; }
    onDone({ text: answerWords(a), undo: a.code });
  };
  /** Another person answered while this was open. */
  const stale = (err: unknown) => { if (err instanceof Refused && (err.code === "answered" || err.code === "missing" || err.status === 404)) { setOpen(""); setGone(true); return true; } return false; };
  const again = async () => { setBusy(true); setSaved(""); setError(""); try { const a = await waitingApi.again(token, job); if (a.ready) onDone({ text: answerWords(a) }); else { setSaved("Still no car that fits by itself"); void load(); } } catch (err) { if (!stale(err)) setError(words(err)); } finally { setBusy(false); } };
  const clearer = async () => { setBusy(true); setError(""); try { const a = await waitingApi.clearer(token, job); onDone({ text: `Asked ${a.asked === 1 ? "them" : `all ${a.asked}`} for a clearer photo` }); } catch (err) { if (!stale(err)) setError(words(err)); } finally { setBusy(false); } };
  const choose = () => { setSaved(""); if (!picked) { setError("Choose the car first"); return; } setError(""); setOpen("save"); };
  const main = <Btn kind="primary" className="!min-h-[48px]" onClick={choose} data-testid="plug-this-car">It's this car</Btn>, version = (icon?: string) => <Btn icon={icon} className="!min-h-[48px]" onClick={() => { setSaved(""); setError(""); setOpen("version"); }} data-testid="plug-new-version">New version</Btn>;
  const menu = [{ label: "Check again", icon: "refresh", onClick: () => void again() }, ...(phone && label ? [{ label: "Ask for a clearer photo", icon: "photo_camera", onClick: () => { setError(""); setOpen("clearer"); } }] : [])];
  const told = <>{error && !open ? <Strip tone="warn" icon="error"><span role="alert">{error}</span></Strip> : null}{saved ? <Strip tone="ok" icon="check"><span role="status">{saved}</span></Strip> : null}</>;
  return (
    <Frame onBack={onBack} chips={<><PlugChip /><Chip icon="schedule" testId="plug-waiting-count">{car.waiting} waiting</Chip></>} right={<Menu items={menu} />}>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <Card testId="plug-facts" className="flex flex-col gap-4">
          <h2 className="pdb-head text-[18px] font-bold">{label ? "From the label" : "From the papers"}</h2>
          {car.has_photo ? <Photo token={token} job={job} /> : null}
          <Plate><dl>{shown.map((f) => <div key={f.word}><dt>{f.word}</dt><dd>{f.value}</dd></div>)}</dl></Plate>
          {label ? <p className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pdb-ok)]"><PIcon name="check_circle" size={20} />Frame matches the papers</p> : null}
          {phone && facts.length > facts.filter((f) => f.first).length ? <Btn onClick={() => setAll((v) => !v)}>{all ? "See less" : `See all ${facts.length}`}</Btn> : null}
        </Card>
        <section aria-label="It could be" className="flex min-w-0 flex-col gap-4 md:rounded-[24px] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-surface)] md:p-6 md:shadow-[var(--pdb-shadow)]">
          <div className="flex min-h-[28px] items-center justify-between gap-3"><h2 className="pdb-head text-[18px] font-bold">It could be</h2>{phone ? <IconBtn icon={finding ? "close" : "search"} label={finding ? "Close search" : "Find another car"} onClick={() => { setFinding((v) => !v); setQ(""); }} /> : null}</div>
          {phone && finding ? <SearchBox value={q} onChange={setQ} placeholder="Find another car" label="Find another car" autoFocus testId="plug-find" /> : null}
          {rows.length ? <div role="radiogroup" aria-label="It could be" className="flex flex-col gap-3">{rows.map((c) => <Choice key={c.id} c={c} checks={checksOf(car, c)} code={car.label_code ? c.code_status === "needs_check" ? <Chip tone="warn" icon="schedule">Code needs checking</Chip> : c.code_status ? <Chip>Has this code</Chip> : <Chip>No code yet</Chip> : null} on={picked?.id === c.id} onPick={() => { setPicked(c); setError(""); setSaved(""); }} />)}</div> : null}
          {searching ? notFound ? <Strip tone="warn" icon="error">{notFound}</Strip> : found?.q !== q.trim() ? <div role="status" className="pdb-skel h-20 rounded-[20px]" aria-label="Loading" /> : !found.list.length ? <p className="py-4 text-center text-[14px] text-[var(--pdb-muted)]" data-testid="plug-find-none">No {name.make} matches "{q.trim()}"</p> : null : !own.length ? <p className="py-4 text-center text-[14px] text-[var(--pdb-muted)]" data-testid="plug-no-choices">Nothing close in the catalogue</p> : null}
          {phone ? null : <SearchBox value={q} onChange={setQ} placeholder="Find another car" label="Find another car" testId="plug-find" />}
        </section>
      </div>
      {told}
      {phone ? <PhoneFoot><div className="flex gap-3 [&>:first-child]:flex-[1.6] [&>*]:flex-1 [&>*]:!px-3">{main}{version()}</div></PhoneFoot> : <div className="flex flex-wrap justify-end gap-3" data-testid="plug-actions">{label ? <Btn icon="photo_camera" className="!min-h-[48px]" onClick={() => { setError(""); setOpen("clearer"); }}>Ask for a clearer photo</Btn> : null}{version("add")}{main}</div>}
      {open === "save" && picked ? <SaveCode car={car} choice={picked} onClose={() => setOpen("")} onSave={async (body) => { try { finish(await waitingApi.thisCar(token, job, { catalogId: picked.id, ...body })); } catch (err) { if (!stale(err)) throw err; } }} /> : null}
      {open === "version" ? <NewVersion car={car} name={name} choices={own} onClose={() => setOpen("")} onSave={async (body) => { try { finish(await waitingApi.newVersion(token, job, body)); } catch (err) { if (!stale(err)) throw err; } }} /> : null}
      {open === "clearer" ? <Ask title="Ask for a clearer photo?" yes="Ask" no="Cancel" danger={false} busy={busy} error={error} onYes={() => void clearer()} onNo={() => { setError(""); setOpen(""); }} testId="plug-clearer">{car.waiting === 1 ? "They get one alert. This photo is deleted." : `All ${car.waiting} get one alert. These photos are deleted.`}</Ask> : null}
    </Frame>
  );
}

export function Frame({ onBack, chips, right, children }: { onBack: () => void; chips?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="pdb relative min-h-[600px] w-full overflow-clip" style={{ background: "var(--pdb-hero)" }} data-testid="plug-car">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-b)" }} />
      <div className="relative mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 pb-32 pt-4 md:gap-6 md:px-8 md:pb-12 md:pt-8">
        <header className="flex items-center gap-3">
          <IconBtn icon="arrow_back" label="Back" onClick={onBack} />
          <h1 className="pdb-head min-w-0 flex-1 text-[20px] font-extrabold leading-tight md:flex-none md:text-[32px]">Which car is this?</h1>
          {chips ? <div className="hidden flex-1 items-center gap-2 md:flex">{chips}</div> : <span className="hidden flex-1 md:block" />}
          {right}
        </header>
        {chips ? <div className="flex gap-2 md:hidden">{chips}</div> : null}
        {children}
      </div>
    </div>
  );
}

type Shown = Pick<CarChoice, "make" | "model" | "trim_name" | "from_year" | "to_year">;
/** One catalogue car. `off`: something about it can't be this car, so it can't be chosen. */
export function Choice({ c, checks, code, on, off, onPick, testId = "plug-choice" }: { c: Shown; checks: Check[]; code?: ReactNode; on: boolean; off?: boolean; onPick: () => void; testId?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={off} onClick={onPick} data-testid={testId} className={`flex w-full items-center gap-3 rounded-[20px] bg-[var(--pdb-solid)] p-4 text-left transition md:gap-4 ${off ? "m-px cursor-not-allowed border border-[var(--pdb-border)] opacity-70" : on ? "border-2 border-[var(--pdb-primary)]" : "m-px border border-[var(--pdb-border)] hover:bg-[var(--pdb-raised)]"}`}>
      <Tick on={on} /><CarDot make={c.make} size={48} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-col md:flex-row md:items-baseline md:justify-between md:gap-3"><b className="pdb-head break-words text-[17px] font-bold leading-6">{choiceName(c)}</b><span className="shrink-0 text-[14px] text-[var(--pdb-muted)]">{yearsOf(c.from_year, c.to_year)}</span></span>
        <span className="mt-2 flex flex-wrap gap-2">{checks.map((k) => <Chip key={k.word} tone={k.ok ? "ok" : "warn"} icon={k.ok ? "check" : undefined}>{k.word}</Chip>)}{code}</span>
      </span>
    </button>
  );
}

/** The label's photo. Its link ends by itself, so it is asked for again when it does. */
function Photo({ token, job }: { token: string; job: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined); const [failed, setFailed] = useState(false); const [big, setBig] = useState(false); const tried = useRef(false);
  const ask = useCallback(async () => { setFailed(false); setUrl(undefined); try { setUrl(await waitingApi.photo(token, job)); } catch { setFailed(true); } }, [token, job]);
  useEffect(() => { void ask(); }, [ask]);
  const broken = () => { if (tried.current) setFailed(true); else { tried.current = true; void ask(); } };
  if (url === null) return null;
  return (
    <div className="relative flex h-[150px] items-center justify-center overflow-hidden rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] md:h-[260px]" data-testid="plug-photo">
      {failed ? <div className="flex flex-col items-center gap-3 text-[14px] text-[var(--pdb-muted)]">Couldn't load the photo<Btn icon="refresh" onClick={() => { tried.current = false; void ask(); }}>Try again</Btn></div>
        : !url ? <div className="pdb-skel absolute inset-0" role="status" aria-label="Loading" />
        : <><img src={url} alt="The ID label" onError={broken} className="h-full w-full object-contain" /><span className="absolute bottom-3 right-3"><IconBtn icon="open_in_full" label="Make bigger" onClick={() => setBig(true)} /></span></>}
      {big && url ? <Dialog title="The ID label" width={1000} onClose={() => setBig(false)} testId="plug-photo-big"><img src={url} alt="The ID label" onError={broken} className="mx-auto max-h-[72vh] w-full object-contain" /></Dialog> : null}
    </div>
  );
}

const CHECKED = [["parts_catalogue", "Maker's parts catalogue"], ["manual", "Maker's manual"], ["maker_recall", "Maker's recall list"], ["owner_label", "Owner's label only"]] as const;
export function SaveCode({ car, choice, onClose, onSave }: { car: WaitingCar; choice: Shown; onClose: () => void; onSave: (body: { checkedAgainst?: string; source?: string }) => Promise<void> }) {
  const id = useId(); const label = Boolean(car.label_code); const [kind, setKind] = useState(""); const [page, setPage] = useState(""); const [bad, setBad] = useState<{ kind?: string; page?: string }>({}); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const only = kind === "owner_label";
  const save = async () => {
    const wrong = label ? { ...(kind ? {} : { kind: "Choose what you checked it against" }), ...(kind && !only && !page.trim() ? { page: "Type the page or paste the link" } : {}) } : {};
    setBad(wrong); setError("");
    if (Object.keys(wrong).length) { toFirstMistake(); return; }
    setBusy(true); try { await onSave(label ? { checkedAgainst: kind, source: page.trim() } : {}); } catch (err) { setError(words(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog title={label ? "Save this code?" : "Is it this car?"} onClose={onClose} busy={busy} testId="plug-save" footer={<Pair><Btn className="!min-h-[48px]" onClick={onClose} disabled={busy}>Cancel</Btn><Btn kind="primary" className="!min-h-[48px]" busy={busy} onClick={() => void save()}>{label ? "Save" : "Yes, it's this car"}</Btn></Pair>}>
      <div className="flex flex-col gap-4">
        {label ? <><Plate className="low"><b>{car.label_code}</b></Plate><PIcon name="arrow_downward" size={24} className="self-center text-[var(--pdb-accent)]" /></> : null}
        <div className="flex items-center gap-4 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4"><CarDot make={choice.make} size={48} /><span className="min-w-0"><b className="pdb-head block break-words text-[17px] font-bold">{choiceName(choice)}</b><span className="text-[14px] text-[var(--pdb-muted)]">{yearsOf(choice.from_year, choice.to_year)}</span></span></div>
        {label ? <>
          <FieldBox label="Checked against" htmlFor={`${id}k`} error={bad.kind}><Pick id={`${id}k`} value={kind} bad={Boolean(bad.kind)} onChange={(v) => { setKind(v); setBad({}); }} options={[["", "Choose"], ...CHECKED]} /></FieldBox>
          {only ? null : <FieldBox label="Page or link" htmlFor={`${id}p`} error={bad.page}><input id={`${id}p`} value={page} maxLength={300} aria-invalid={Boolean(bad.page)} onChange={(e) => { setPage(e.target.value); setBad({}); }} className={FIELD} /></FieldBox>}
        </> : null}
        {only ? <Strip tone="warn" icon="schedule">The code is kept to be checked. {car.waiting === 1 ? "The car keeps" : "The cars keep"} waiting.</Strip> : <Strip tone="ok" icon="notifications">{carsWord(car.waiting)} will be ready</Strip>}
        {error ? <p role="alert" className="flex items-start gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{error}</p> : null}
      </div>
    </Dialog>
  );
}
function Pick({ id, value, onChange, options, bad }: { id: string; value: string; onChange: (v: string) => void; options: ReadonlyArray<readonly [string, string]>; bad?: boolean }) {
  return <span className="relative block"><select id={id} value={value} aria-invalid={bad} onChange={(e) => onChange(e.target.value)} className={`${FIELD} plug-select`}>{options.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select><PIcon name="expand_more" size={22} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--pdb-muted)]" /></span>;
}

const FUELS = [["", "Not known"], ["Petrol", "Petrol"], ["Hybrid", "Hybrid"], ["Diesel", "Diesel"], ["Electric", "Electric"]] as const, DRIVES = [["", "Not known"], ["FWD", "Front"], ["RWD", "Rear"], ["4WD", "All four"]] as const, BOXES = [["", "Not known"], ["Automatic", "Automatic"], ["CVT", "CVT"], ["Manual", "Manual"]] as const;
/** `start`: what a Fleet car's own details already say. */
export function NewVersion({ car, name, choices, start, onClose, onSave }: { car: WaitingCar; name: { make: string; model: string }; choices: CarChoice[]; start?: { engine: string; gearbox: string; drive: string; trim: string }; onClose: () => void; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const id = useId(); const same = choices.filter((c) => c.same_start); const one = (k: "from_year" | "to_year") => (same.length && same.every((c) => c[k] === same[0][k]) ? String(same[0][k] ?? "") : "");
  const [f, setF] = useState({ model: name.model, frame: car.vin ? "" : car.starts_with, engine: car.label_engine ?? "", cc: car.cc ? String(car.cc) : "", gearbox: "", drive: "", fuel: FUELS.find(([v]) => v && v.toLowerCase() === car.fuel)?.[0] ?? "", trim: "", from: one("from_year"), to: one("to_year"), ...start });
  const [bad, setBad] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setBad((b) => { const { [k]: _, ...rest } = b; return rest; }); };
  const save = async () => {
    const wrong: Record<string, string> = {}; const year = (v: string) => /^\d{4}$/.test(v.trim()) && Number(v) >= 1950 && Number(v) <= new Date().getFullYear() + 2;
    if (!f.model.trim()) wrong.model = "Type the model"; if (!f.frame.trim()) wrong.frame = "Type the frame code"; if (!year(f.from)) wrong.from = "Check the first year"; if (f.to.trim() && (!year(f.to) || Number(f.to) < Number(f.from))) wrong.to = "Check the last year"; if (f.cc.trim() && !(Number(f.cc) >= 300 && Number(f.cc) <= 20000)) wrong.cc = "Check the size";
    setBad(wrong); setError("");
    if (Object.keys(wrong).length) { toFirstMistake(); return; }
    setBusy(true); try { await onSave({ make: name.make, model: f.model, chassisCode: f.frame, engineCode: f.engine, cc: f.cc.trim() || null, gearbox: f.gearbox, drive: f.drive, fuel: f.fuel, trim: f.trim, fromYear: f.from.trim(), toYear: f.to.trim() || null }); } catch (err) { setError(words(err)); } finally { setBusy(false); }
  };
  const box = (k: keyof typeof f, label: string, more: { chip?: boolean; number?: boolean; hint?: string } = {}) => <FieldBox key={k} label={label} htmlFor={id + k} error={bad[k]} tip={more.chip ? <FromLabel /> : undefined}><input id={id + k} value={f[k]} inputMode={more.number ? "numeric" : undefined} placeholder={more.hint} aria-invalid={Boolean(bad[k])} maxLength={60} onChange={(e) => set(k)(more.number ? e.target.value.replace(/[^\d]/g, "") : e.target.value)} className={FIELD} /></FieldBox>;
  const pick = (k: keyof typeof f, label: string, options: ReadonlyArray<readonly [string, string]>, note?: string) => <FieldBox key={k} label={label} htmlFor={id + k} tip={note ? <span className="ml-auto text-[13px] font-medium text-[var(--pdb-muted)]">{note}</span> : undefined}><Pick id={id + k} value={f[k]} onChange={set(k)} options={options} /></FieldBox>;
  return (
    <Dialog title={<>New version<span className="block text-[15px] font-normal text-[var(--pdb-muted)]">{name.make} {name.model}{car.vin ? "" : ` · ${car.starts_with}`}</span></>} onClose={onClose} busy={busy} width={620} testId="plug-version" footer={<Pair><Btn className="!min-h-[48px]" onClick={onClose} disabled={busy}>Cancel</Btn><Btn kind="primary" className="!min-h-[48px]" busy={busy} onClick={() => void save()}>Add version</Btn></Pair>}>
      <div className="grid gap-4 md:grid-cols-2">
        {car.label_code ? <FieldBox label="Code" htmlFor={`${id}code`} tip={<FromLabel />}><input id={`${id}code`} value={car.label_code} readOnly className={`${FIELD} font-semibold`} /></FieldBox> : null}
        {car.vin ? box("frame", "Frame code") : null}{box("engine", "Engine", { chip: Boolean(car.label_engine) })}{box("cc", "Size in cc", { number: true })}{pick("gearbox", "Gearbox", BOXES, car.label_gearbox ? `Label: ${car.label_gearbox}` : undefined)}{pick("drive", "Drive", DRIVES)}{pick("fuel", "Fuel", FUELS)}{box("model", "Model")}{box("trim", "Version name", { hint: "Optional" })}
        <div className="grid grid-cols-2 gap-3 md:col-span-2">{box("from", "Made from", { number: true })}{box("to", "To", { number: true, hint: "Still made" })}</div>
      </div>
      <div className="mt-4 flex flex-col gap-3"><Strip tone="warn" icon="schedule">Specs and parts still need checking</Strip>{error ? <p role="alert" className="flex items-start gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{error}</p> : null}</div>
    </Dialog>
  );
}
const FromLabel = () => <span className="ml-auto rounded-full bg-[var(--pdb-ok-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--pdb-ok)]">From the label</span>;

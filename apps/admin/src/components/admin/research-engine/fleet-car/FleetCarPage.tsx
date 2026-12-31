// A Fleet car waiting for an answer: which car is this? The same page as a Roam Plug car, with "Send back". Never says whose car it is.
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../../auth/AuthContext";
import { Btn, Card, Chip, FIELD, IconBtn, PIcon, SearchBox } from "../../parts-database/kit/pdbKit";
import { Ask, FieldBox, PhoneFoot, Strip, useIsPhone } from "../../platforms/platformsKit";
import { ReError, ReSkeleton } from "../ReKit";
import { Choice, Frame, NewVersion, Plate, SaveCode, type Note } from "../plug-car/PlugCarPage";
import { Refused } from "../plug-car/plugWaitingApi";
import { asWaiting, chipsOf, factsOf, fleetWaitingApi, nameFor, readyWords, startOf, type FleetCar, type FleetChoice } from "./fleetWaitingApi";

export const FleetChip = () => <Chip tone="violet" icon="directions_car" testId="fleet-chip">Roam Fleet</Chip>;
const words = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");
const REASONS = ["Check the chassis number", "Check the make and model", "Check the year"];

export function FleetCarPage({ job, onBack, onDone }: { job: string; onBack: () => void; onDone: (note: Note) => void }) {
  const { session } = useAuth(); const token = session?.access_token ?? ""; const phone = useIsPhone();
  const [car, setCar] = useState<FleetCar | null>(null); const [own, setOwn] = useState<FleetChoice[]>([]); const [gone, setGone] = useState(false); const [failed, setFailed] = useState("");
  const [picked, setPicked] = useState<FleetChoice | null>(null); const [open, setOpen] = useState<"" | "save" | "version" | "back">(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [reason, setReason] = useState("");
  const [q, setQ] = useState(""); const [found, setFound] = useState<{ q: string; list: FleetChoice[] } | null>(null); const [finding, setFinding] = useState(false); const [notFound, setNotFound] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setFailed("");
    try { const d = await fleetWaitingApi.one(token, job); setCar(d.car); setOwn(d.choices); } catch (err) { if (closed(err)) setGone(true); else setFailed(words(err)); }
  }, [token, job]);
  useEffect(() => { void load(); }, [load]);
  // Find another car: asked once the typing stops, and only the newest answer counts.
  useEffect(() => {
    const text = q.trim(); setNotFound("");
    if (text.length < 2) { setFound(null); return; }
    let live = true;
    const wait = setTimeout(() => { fleetWaitingApi.one(token, job, text).then((d) => { if (live) setFound({ q: text, list: d.choices }); }, (err) => { if (live) setNotFound(words(err)); }); }, 300);
    return () => { live = false; clearTimeout(wait); };
  }, [q, token, job]);

  if (gone) return <Frame onBack={onBack}><Card className="flex flex-col items-center gap-4 !py-16 text-center" testId="fleet-car-gone"><span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"><PIcon name="check" size={30} /></span><h2 className="pdb-head text-[20px] font-bold">This one isn't waiting any more</h2><Btn kind="primary" onClick={onBack}>Back to the list</Btn></Card></Frame>;
  if (!car) return <Frame onBack={onBack}>{failed ? <ReError title="Couldn't load this car" message={failed} onRetry={() => void load()} /> : <ReSkeleton rows={4} testId="fleet-car-loading" />}</Frame>;

  const name = nameFor(car, own), facts = factsOf(car, name), missing = facts.filter((f) => f.missing).length;
  const searching = q.trim().length >= 2, list = searching ? found?.list ?? [] : own, rows = picked && !list.some((c) => c.id === picked.id) ? [picked, ...list] : list;
  /** Somebody else answered, or the car left the fleet, while this was open. */
  const stale = (err: unknown) => { if (closed(err)) { setOpen(""); setGone(true); return true; } return false; };
  /** Answered: leave. Anything the page can't settle itself is shown where the person is looking. */
  const answer = async (ask: () => Promise<{ ready: number }>) => { try { onDone({ text: readyWords((await ask()).ready) }); } catch (err) { if (stale(err)) return; if (err instanceof Refused && ["twin", "no_car", "not_saved"].includes(err.code ?? "")) void load(); throw err; } };
  const sendBack = async () => {
    if (reason.trim().length < 3) { setError("Say what they need to check"); return; }
    setBusy(true); setError("");
    try { await fleetWaitingApi.sendBack(token, job, reason.trim()); onDone({ text: "Sent back to the fleet" }); } catch (err) { if (!stale(err)) setError(words(err)); } finally { setBusy(false); }
  };
  const go = (what: "version" | "back") => () => { setError(""); setOpen(what); };
  const main = <Btn kind="primary" className="!min-h-[48px]" onClick={() => { if (!picked) { setError("Choose the car first"); return; } setError(""); setOpen("save"); }} data-testid="fleet-this-car">It's this car</Btn>;
  const version = (icon?: string) => <Btn icon={icon} className="!min-h-[48px]" onClick={go("version")} data-testid="fleet-new-version">New version</Btn>;
  const back = <Btn icon="undo" className="!min-h-[48px]" onClick={go("back")} data-testid="fleet-send-back">Send back</Btn>;
  return (
    <Frame onBack={onBack} chips={<FleetChip />}>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <Card testId="fleet-facts" className="flex flex-col gap-4">
          <h2 className="pdb-head text-[18px] font-bold">What the fleet sent</h2>
          <Plate><dl>{facts.map((f) => <div key={f.word}><dt>{f.word}</dt><dd className={f.missing ? "!font-normal opacity-70" : ""}>{f.value}</dd></div>)}</dl></Plate>
          {missing ? <Strip tone="warn" icon="help">{missing === 1 ? "1 detail is" : `${missing} details are`} missing</Strip> : null}
          {phone ? back : null}
        </Card>
        <section aria-label="It could be" className="flex min-w-0 flex-col gap-4 md:rounded-[24px] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-surface)] md:p-6 md:shadow-[var(--pdb-shadow)]">
          <div className="flex min-h-[28px] items-center justify-between gap-3"><h2 className="pdb-head text-[18px] font-bold">It could be</h2>{phone ? <IconBtn icon={finding ? "close" : "search"} label={finding ? "Close search" : "Find another car"} onClick={() => { setFinding((v) => !v); setQ(""); }} /> : null}</div>
          {phone && finding ? <SearchBox value={q} onChange={setQ} placeholder="Find another car" label="Find another car" autoFocus testId="fleet-find" /> : null}
          {rows.length ? <div role="radiogroup" aria-label="It could be" className="flex flex-col gap-3">{rows.map((c) => <Choice key={c.id} c={c} checks={chipsOf(c)} off={c.cant_be} on={picked?.id === c.id} testId="fleet-choice" onPick={() => { setPicked(c); setError(""); }} />)}</div> : null}
          {searching ? notFound ? <Strip tone="warn" icon="error">{notFound}</Strip> : found?.q !== q.trim() ? <div role="status" className="pdb-skel h-20 rounded-[20px]" aria-label="Loading" /> : !found.list.length ? <p className="py-4 text-center text-[14px] text-[var(--pdb-muted)]" data-testid="fleet-find-none">No {name.make} matches "{q.trim()}"</p> : null : !own.length ? <p className="py-4 text-center text-[14px] text-[var(--pdb-muted)]" data-testid="fleet-no-choices">Not in the catalogue yet</p> : null}
          {phone ? null : <SearchBox value={q} onChange={setQ} placeholder="Find another car" label="Find another car" testId="fleet-find" />}
        </section>
      </div>
      {error && !open ? <Strip tone="warn" icon="error"><span role="alert">{error}</span></Strip> : null}
      {phone ? <PhoneFoot><div className="flex gap-3 [&>:first-child]:flex-[1.6] [&>*]:flex-1 [&>*]:!px-3">{main}{version()}</div></PhoneFoot> : <div className="flex flex-wrap justify-end gap-3" data-testid="fleet-actions">{back}{version("add")}{main}</div>}
      {open === "save" && picked ? <SaveCode car={asWaiting(car)} choice={picked} onClose={() => setOpen("")} onSave={() => answer(() => fleetWaitingApi.thisCar(token, job, picked.id))} /> : null}
      {open === "version" ? <NewVersion car={asWaiting(car)} name={name} choices={[]} start={startOf(car)} onClose={() => setOpen("")} onSave={(body) => answer(() => fleetWaitingApi.newVersion(token, job, body))} /> : null}
      {open === "back" ? (
        <Ask title="Send this car back?" yes="Send back" no="Cancel" danger={false} busy={busy} error={error} onYes={() => void sendBack()} onNo={() => { setError(""); setOpen(""); }} testId="fleet-back">
          <div className="flex w-full flex-col gap-4 text-left">
            <div className="flex flex-wrap gap-2">{REASONS.map((r) => <Btn key={r} aria-pressed={reason === r} onClick={() => { setReason(r); setError(""); }}>{r}</Btn>)}</div>
            <FieldBox label="What should they check?" htmlFor="fleet-back-reason"><input id="fleet-back-reason" value={reason} maxLength={300} onChange={(e) => { setReason(e.target.value); setError(""); }} className={FIELD} /></FieldBox>
          </div>
        </Ask>
      ) : null}
    </Frame>
  );
}
const closed = (err: unknown) => err instanceof Refused && (err.status === 404 || ["answered", "missing", "gone"].includes(err.code ?? ""));

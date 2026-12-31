// Stitch web 4, 5 and 9, phone 4, 5 and 9: a tile per key part, the section a missing one is in, and "Not on this car".
import { useState } from "react";
import { ResearchJobDrawer } from "../research-engine/ResearchJobDrawer";
import { Btn, Chip, Dialog, FIELD, PIcon, btnClass } from "../parts-database/kit/pdbKit";
import { useCarCatalogue } from "../parts-database/find/catalogueApi";
import { DrawingBox } from "../parts-database/find/sectionShared";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { Ask, FieldBox, Strip } from "../platforms/platformsKit";
import { carJobsApi, type CarJob, type Part, type PartState } from "./carJobsApi";

const ICON: Record<string, string> = {
  "ENG-OIL": "oil_barrel", "FILT-OF": "filter_alt", "FILT-AIR": "air", "HVAC-CABIN": "airwave", "ENG-SPARK": "bolt", "BELT-SERP": "all_inclusive", "ENG-THERM": "thermostat",
  "BRK-PADS": "album", "BRK-ROTOR": "trip_origin", "SUS-SHOCK": "swap_vert", "LGT-WIPER": "water_drop", "FILT-FUELFILT": "local_gas_station", "EXH-GLOW": "local_fire_department",
};
const LOOK: Record<PartState, { box: string; tick: string; colour: string; said: string }> = {
  ready: { box: "border-[var(--pdb-ok)] bg-[var(--pdb-solid)]", tick: "check_circle", colour: "text-[var(--pdb-ok)]", said: "ready" },
  question: { box: "border-[var(--pdb-warn)] bg-[var(--pdb-solid)]", tick: "help", colour: "text-[var(--pdb-warn)]", said: "needs your answer" },
  checking: { box: "border-[var(--pdb-warn)] bg-[var(--pdb-solid)]", tick: "schedule", colour: "text-[var(--pdb-warn)]", said: "to check" },
  missing: { box: "border-dashed border-[var(--pdb-primary)] bg-[var(--pdb-solid)]", tick: "add_circle", colour: "text-[var(--pdb-accent)]", said: "missing" },
  not_found: { box: "border-[var(--pdb-border)] bg-[var(--pdb-raised)]", tick: "remove_circle", colour: "text-[var(--pdb-warn)]", said: "not found" },
  not_on_car: { box: "border-[var(--pdb-border)] bg-[var(--pdb-raised)]", tick: "block", colour: "text-[var(--pdb-muted)]", said: "not on this car" },
};
function lineOfPart(p: Part, oil: CarJob["oil"]): string {
  if (p.state === "ready") {
    if (p.code === "ENG-OIL") return [oil?.engine_oil_grade, oil?.engine_oil_capacity_with_filter_l ?? oil?.engine_oil_capacity_l].filter(Boolean).join(" · ") || "Ready";
    return p.numbers?.length ? `${p.numbers[0]}${p.numbers.length > 1 ? ` +${p.numbers.length - 1}` : ""}` : "Ready";
  }
  if (p.state === "question") return "Needs your answer";
  if (p.state === "checking") return "To check";
  if (p.state === "not_on_car") return "Not on this car";
  if (p.state === "not_found") return "Not found";
  if (p.code === "ENG-OIL") return "From the manual";
  return p.section?.number ? `Section ${p.section.number}` : p.section?.name ?? "Missing";
}
const openPart = (d: CarJob, p: Part) => goDominionPage("parts-catalog", p.componentId ? { fp: "part", make: d.make, model: d.model, car: d.id, part: p.componentId } : { fp: "car", make: d.make, model: d.model, car: d.id });

export type Changes = { busy: string; error: string; clear: () => void; run: (id: string, work: () => Promise<{ said: string; undo?: () => Promise<string> }>) => Promise<boolean> };

export function PartsStop({ d, token, canWrite, owner, change, openCode, onOpen, onCantFind, onQuestions, onAddPage, onChanged }: {
  d: CarJob; token: string; canWrite: boolean; owner: boolean; change: Changes; openCode: string; onOpen: (code: string) => void; onCantFind: (p: Part) => void; onQuestions: () => void; onAddPage: (about?: string) => void; onChanged: () => void;
}) {
  const p = d.parts.find((x) => x.code === openCode);
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4" data-testid="job-parts">
        {d.parts.map((x) => {
          const look = LOOK[x.state];
          return (
            <li key={x.code}>
              <button type="button" data-testid="job-part" data-code={x.code} data-state={x.state} aria-label={`${x.label}: ${look.said}`} onClick={() => (x.state === "ready" || x.state === "checking" ? openPart(d, x) : onOpen(x.code))} className={`flex h-full min-h-[132px] w-full flex-col gap-2 rounded-[20px] border-[1.5px] p-4 text-left transition hover:-translate-y-0.5 ${look.box}`}>
                <span className="flex w-full items-center justify-between"><PIcon name={ICON[x.code] ?? "build"} size={26} className="text-[var(--pdb-muted)]" /><PIcon name={look.tick} fill={x.state === "ready"} size={22} className={look.colour} /></span>
                <span className="pdb-head mt-auto text-[16px] font-bold leading-5">{x.label}</span>
                <span className={`pdb-num break-words text-[14px] leading-5 ${x.state === "ready" ? "text-[var(--pdb-muted)]" : look.colour}`}>{lineOfPart(x, d.oil)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {d.counts.questions ? (
        <div className="flex flex-col gap-3 rounded-[20px] bg-[var(--pdb-warn-bg)] p-4 md:flex-row md:items-center md:justify-between md:px-6">
          <span className="flex items-center gap-3 text-[16px] font-semibold text-[var(--pdb-warn)]"><PIcon name="help" size={22} />{d.counts.questions === 1 ? "1 question waiting" : `${d.counts.questions} questions waiting`}</span>
          <Btn onClick={onQuestions} data-testid="job-answer">{canWrite ? "Answer" : "See them"}</Btn>
        </div>
      ) : null}
      {p?.state === "question" ? <ResearchJobDrawer token={token} jobId={p.question} fallbackTitle={p.label} fallbackCar={`${d.make} ${d.model}`} onClose={() => onOpen("")} onChanged={() => onChanged()} />
        : p?.state === "not_on_car" ? <OnCarAfterAll d={d} p={p} canWrite={canWrite} change={change} onClose={() => onOpen("")} />
        : p && (p.state === "missing" || p.state === "not_found") ? <MissingPart key={p.code} d={d} p={p} canWrite={canWrite} owner={owner} change={change} onClose={() => onOpen("")} onCantFind={() => { onOpen(""); onCantFind(p); }} onAddPage={(about) => { onOpen(""); onAddPage(about); }} /> : null}
    </>
  );
}

function MissingPart({ d, p, canWrite, owner, change, onClose, onCantFind, onAddPage }: { d: CarJob; p: Part; canWrite: boolean; owner: boolean; change: Changes; onClose: () => void; onCantFind: () => void; onAddPage: (about?: string) => void }) {
  const catalogue = useCarCatalogue(d.id, Boolean(p.section));
  const [not, setNot] = useState(false);
  const s = p.section;
  const drawn = catalogue.data?.sections.find((x) => x.id === s?.id);
  const site = s?.url ?? d.pages.find((x) => x.url)?.url ?? null;
  const oil = p.code === "ENG-OIL";
  const about = s ? [s.number, s.name].filter(Boolean).join(" · ") : undefined;
  if (not) return <NotOnCar d={d} p={p} change={change} onClose={() => { change.clear(); setNot(false); }} onSaved={onClose} />;
  return (
    <Dialog title={p.label} onClose={onClose} testId="missing-part" width={580}>
      <div className="flex flex-col gap-5 pb-4">
        {oil ? <Strip tone="plain" icon="menu_book">Its grade and amount come from the manual</Strip> : s ? (
          <div className="flex items-center gap-4 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4" data-testid="missing-section">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name={ICON[p.code] ?? "build"} size={24} /></span>
            <span className="min-w-0 flex-1"><b className="pdb-num block text-[16px] font-bold">{s.number ? `Section ${s.number}` : "Section"}</b><span className="block break-words text-[15px] text-[var(--pdb-muted)]">{s.name}</span></span>
            {drawn?.drawing ? <DrawingBox drawing={drawn.drawing} chapter={drawn.chapter} alt="" className="h-16 w-20 shrink-0 rounded-[14px] border border-[var(--pdb-border)] p-1" icon={24} /> : null}
          </div>
        ) : <Strip tone="plain" icon="layers">{d.pages.length ? "The catalogue page doesn't list its section" : "Add the car's main page first"}</Strip>}
        {oil ? (
          <Btn kind="primary" onClick={() => goDominionPage("maintenance-templates", { tab: "manuals", ...(d.books.find((b) => b.type === "owners_manual") ? { book: d.books.find((b) => b.type === "owners_manual")!.id } : {}) })}>Open the manual</Btn>
        ) : (
          <div className="flex flex-col gap-3 md:flex-row">
            {site ? <a href={site} target="_blank" rel="noreferrer noopener" className={btnClass("primary", "md:flex-[2]")} data-testid="missing-open"><PIcon name="open_in_new" className="text-[18px]" />Open on the site</a> : null}
            {owner ? <Btn kind={site ? "secondary" : "primary"} icon="add" className="md:flex-1 !whitespace-nowrap" onClick={() => onAddPage(site ? about : undefined)} data-testid="missing-add">{d.pages.length ? "Add this page" : "Add main page"}</Btn> : null}
          </div>
        )}
        {canWrite ? (
          <div className="flex gap-3 border-t border-[var(--pdb-border)] pt-5 [&>*]:flex-1 [&>*]:!px-2">
            {p.componentId && !oil ? <Btn onClick={() => setNot(true)} data-testid="missing-not-on-car">Not on this car</Btn> : null}
            {p.state === "not_found" ? <Btn icon="search" busy={change.busy === p.code} onClick={() => void change.run(p.code, async () => { await carJobsApi.lookAgain(d.id, p.code); return { said: `${p.label} is back on the list` }; }).then((ok) => { if (ok) onClose(); })}>Look again</Btn> : <Btn onClick={onCantFind} data-testid="missing-cant-find">I can't find it</Btn>}
          </div>
        ) : null}
        {change.error ? <p role="alert" className="text-[14px] font-semibold text-[var(--pdb-danger)]">{change.error}</p> : null}
      </div>
    </Dialog>
  );
}

const HOW = ["The manual says so", "Checked the car", "Other"];
function NotOnCar({ d, p, change, onClose, onSaved }: { d: CarJob; p: Part; change: Changes; onClose: () => void; onSaved: () => void }) {
  const [how, setHow] = useState("");
  const [other, setOther] = useState("");
  const [missing, setMissing] = useState("");
  const save = async () => {
    const reason = how === "Other" ? other.trim() : how;
    if (reason.length < 3) { setMissing(how ? "Say how you know" : "Pick one"); return; }
    const ok = await change.run(p.code, async () => {
      await carJobsApi.notOnCar(d.id, p.code, reason);
      return { said: `${p.label}: not on this car`, undo: async () => { await carJobsApi.onCarAfterAll(d.id, p.code); return `${p.label} is back`; } };
    });
    if (ok) onSaved();
  };
  return (
    <Dialog title="Not on this car" onClose={onClose} busy={change.busy === p.code} testId="not-on-car" width={560} footer={<><Btn onClick={onClose} disabled={change.busy === p.code}>Cancel</Btn><Btn kind="primary" busy={change.busy === p.code} onClick={() => void save()} data-testid="not-on-car-save">Not on this car</Btn></>}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-4 rounded-[20px] bg-[var(--pdb-raised)] p-4"><PIcon name={ICON[p.code] ?? "build"} size={28} className="text-[var(--pdb-muted)]" /><span><b className="pdb-head block text-[17px] font-bold">{p.label}</b><span className="text-[14px] text-[var(--pdb-muted)]">{d.make} {d.model}</span></span></div>
        <fieldset className="flex flex-col gap-3"><legend className="mb-3 text-[15px] font-semibold">How do you know?</legend>
          <div className="flex flex-wrap gap-2">{HOW.map((h) => <button key={h} type="button" aria-pressed={how === h} onClick={() => { setHow(h); setMissing(""); }} className={`min-h-[48px] rounded-[14px] border-[1.5px] px-4 text-[14px] font-semibold md:min-h-[44px] ${how === h ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "border-[var(--pdb-control)]"}`}>{h}</button>)}</div>
        </fieldset>
        {how === "Other" ? <FieldBox label="How do you know?" htmlFor="not-on-car-why"><input id="not-on-car-why" className={FIELD} value={other} maxLength={300} onChange={(e) => { setOther(e.target.value); setMissing(""); }} /></FieldBox> : null}
        <Strip tone="warn" icon="event_busy">Its service comes off the schedule too</Strip>
        {missing || change.error ? <p role="alert" className="text-[14px] font-semibold text-[var(--pdb-danger)]">{missing || change.error}</p> : null}
      </div>
    </Dialog>
  );
}

/** It turns out the car does have it: the part and its service come back. */
function OnCarAfterAll({ d, p, canWrite, change, onClose }: { d: CarJob; p: Part; canWrite: boolean; change: Changes; onClose: () => void }) {
  const wide = Boolean(p.notOnCar && p.notOnCar.scope !== "variant");
  const [ask, setAsk] = useState(false);
  const back = async (all: boolean) => {
    const ok = await change.run(p.code, async () => { await carJobsApi.onCarAfterAll(d.id, p.code, all); return { said: `${p.label} and its service are back` }; });
    if (ok) onClose();
  };
  if (ask) return <Ask title="Bring it back for every car?" yes="Every car" no="Keep it" danger={false} busy={change.busy === p.code} error={change.error} onYes={() => void back(true)} onNo={() => { change.clear(); setAsk(false); }} testId="on-car-all">This was set for more cars than this one.</Ask>;
  return (
    <Dialog title={p.label} onClose={onClose} testId="on-car" width={480} footer={canWrite ? <Btn icon="undo" busy={change.busy === p.code} onClick={() => (wide ? setAsk(true) : void back(false))} data-testid="on-car-undo">It is on this car</Btn> : undefined}>
      <div className="flex flex-col items-start gap-3 pb-2"><Chip icon="block">Not on this car</Chip>{p.notOnCar?.reason ? <p className="text-[15px] text-[var(--pdb-muted)]">{p.notOnCar.reason}</p> : null}{change.error ? <p role="alert" className="text-[14px] font-semibold text-[var(--pdb-danger)]">{change.error}</p> : null}</div>
    </Dialog>
  );
}

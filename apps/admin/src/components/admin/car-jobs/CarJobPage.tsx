// Stitch web 2–5, phone 2–5: one car, its road, and the stop that needs something.
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmPowertrain } from "../../../services/vehicleCatalogService";
import { researchApi, type ResearchJobListItem } from "../../../services/researchEngineService";
import { VehicleProposalDrawer } from "../research-engine/ResearchVehiclesTab";
import { AddCataloguePage } from "../parts-database/find/AddCataloguePage";
import { PhoneBar } from "../parts-database/find/sectionShared";
import { Btn, Chip, CouldNotLoad, Dialog, IconBtn, PIcon } from "../parts-database/kit/pdbKit";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { POWERTRAIN_ICON } from "../powertrain/powertrainModel";
import { CarDot, Menu, PhoneFoot, Strip } from "../platforms/platformsKit";
import { useChange, where } from "../data-quality/qualityKit";
import { BookStop } from "./BookStop";
import { PartsStop } from "./PartsStop";
import { JOBS_KEY, Refused, carJobsApi, factsLine, nextWords, roadOf, stopOf, type CarJob, type Stop } from "./carJobsApi";
import { Road, STOPS, StopDot } from "./carJobsKit";
import type { Go, JobsPlace } from "./carJobsUrl";

const KINDS = [
  { name: "Petrol", powertrain: "ice", fuel: "petrol" }, { name: "Hybrid", powertrain: "hev", fuel: "petrol" }, { name: "Diesel", powertrain: "ice", fuel: "diesel" },
  { name: "Electric", powertrain: "bev", fuel: "electric" }, { name: "Plug-in hybrid", powertrain: "phev", fuel: "petrol" }, { name: "Mild hybrid", powertrain: "mhev", fuel: "petrol" },
];
const WHAT: Record<string, string> = { manual: "the manual", schedule: "the schedule", main_page: "the catalogue page" };

export function useCarJob(id: string) {
  return useQuery({ queryKey: [...JOBS_KEY, "one", id], queryFn: () => carJobsApi.one(id), enabled: Boolean(id), staleTime: 0, retry: (n, e) => n < 1 && !(e instanceof Refused && e.status < 500 && e.status > 0) });
}

export function CarJobPage({ place, token, canWrite, owner, go, up }: { place: JobsPlace; token: string; canWrite: boolean; owner: boolean; go: Go; up: (patch: Partial<JobsPlace>) => void }) {
  const client = useQueryClient();
  const query = useCarJob(place.job);
  const change = useChange();
  const [shut, setShut] = useState(false);
  const [cantFind, setCantFind] = useState<{ what: string; name: string } | null>(null);
  const [page, setPage] = useState<{ about?: string } | null>(null);
  const [part, setPart] = useState("");
  const [found, setFound] = useState<ResearchJobListItem | null>(null);
  const moved = query.data && "movedTo" in query.data ? query.data.movedTo : "";
  useEffect(() => { if (moved) go({ job: moved }, "replace"); }, [moved, go]);
  // A version or a frame code Roam looked up for this car, waiting for a yes or a no.
  const looked = useQuery({ queryKey: [...JOBS_KEY, "facts", place.job], queryFn: () => researchApi.jobs(token, ["vehicle_identity", "vehicle"]), enabled: Boolean(token), staleTime: 60_000 });
  const facts = (looked.data ?? []).find((j) => j.vehicleCatalogId === place.job && j.state === "needs_review" && !j.roamPlug && !j.roamFleet) ?? null;

  // A question about the car itself (its frame code) is on the other side of the Questions page.
  const aboutCar = (looked.data ?? []).filter((j) => j.vehicleCatalogId === place.job && (j.state === "needs_review" || j.state === "browser_check")).length;

  const back = () => up({ job: "", stop: "", view: "" });
  const d = query.data && !("movedTo" in query.data) ? query.data : null;
  if (!d) {
    const gone = query.error instanceof Refused && query.error.status === 404;
    return (
      <>
        <PhoneBar title="Pending catalog" onBack={back} />
        <div className="hidden md:block"><IconBtn icon="arrow_back" label="Back" onClick={back} /></div>
        {gone ? (
          <div className="pdb-glass flex flex-col items-center gap-4 rounded-[24px] px-6 py-14 text-center" data-testid="job-gone"><StopDot state="closed" icon="remove" size={64} /><h1 className="pdb-head text-[21px] font-extrabold">This car isn't in the catalogue any more</h1><Btn kind="primary" onClick={() => go({ job: "", stop: "", view: "" }, "replace")}>Back to the list</Btn></div>
        ) : query.isError ? <CouldNotLoad onRetry={() => void query.refetch()} /> : <div className="flex flex-col gap-4 md:gap-6" aria-busy="true" aria-label="Loading" data-testid="job-loading"><div className="pdb-skel h-[240px] rounded-[24px]" /><div className="pdb-skel h-[320px] rounded-[24px]" /></div>}
      </>
    );
  }

  const name = `${d.make} ${d.model}`;
  const next = stopOf(d.next);
  const open = shut ? null : place.stop || next;
  const at = roadOf(d.steps);
  const pick = (stop: Stop) => { setShut(stop === open); go({ stop }, "replace"); };
  const fresh = () => { void client.invalidateQueries({ queryKey: JOBS_KEY }); void client.invalidateQueries({ queryKey: ["fp-car", d.id] }); };
  const look = (what: string, name: string) => void change.run(what, async () => { await carJobsApi.lookAgain(d.id, what); return { said: `Looking for ${name} again` }; });
  const giveUp = async () => {
    if (!cantFind) return;
    const { what, name: thing } = cantFind;
    const ok = await change.run(what, async () => {
      await carJobsApi.cantFind(d.id, what);
      return { said: `Closed ${thing} for now`, undo: async () => { await carJobsApi.lookAgain(d.id, what); return `Looking for ${thing} again`; } };
    });
    if (ok) { setCantFind(null); go({ stop: "" }, "replace"); }
  };
  const research = () => void change.run("research", async () => {
    const { result } = await researchApi.fillCar(token, d.id);
    return { said: result.identityFirst ? "Roam is finding this car's frame code first" : "Roam is researching this car" };
  });
  const kind = (k: (typeof KINDS)[number]) => void change.run(`kind-${k.name}`, async () => { await confirmPowertrain(token, d.id, k.powertrain, k.fuel); go({ stop: "" }, "replace"); return { said: `${name}: ${k.name.toLowerCase()}` }; });
  const openCar = () => goDominionPage("motor-vehicles", { v: "car", make: d.make, model: d.model, car: d.id });
  const menu = [
    ...(canWrite ? [{ label: "Research this car now", icon: "travel_explore", onClick: research }] : []),
    { label: "Every version", icon: "account_tree", onClick: () => go({ view: "versions" }) },
    { label: "See its history", icon: "history", onClick: () => go({ view: "history", rows: "parts" }) },
  ];

  const said: Record<Stop, string> = {
    car: at.car === "done" ? [name, d.frame].filter(Boolean).join(" ") : "Petrol, hybrid, diesel or electric?",
    book: at.book === "done" ? "Manual and schedule on file" : at.book === "closed" ? `No ${[d.steps.manual === "closed" ? "manual" : "", d.steps.schedule === "closed" ? "schedule" : ""].filter(Boolean).join(" or ")} found` : d.steps.manual !== "open" ? "Needs its schedule" : d.steps.schedule !== "open" ? "Needs its manual" : "Needs both",
    page: at.page === "done" ? `${d.pages.length} main ${d.pages.length === 1 ? "page" : "pages"}, ${d.pages.reduce((n, p) => n + p.sections, 0)} sections` : at.page === "closed" ? "Not found" : "Not added yet",
    parts: at.car === "open" ? "Say which car first" : at.parts === "done" ? `All ${d.counts.parts} ready` : `${d.counts.ready} of ${d.counts.parts} ready`,
  };
  const inside: Record<Stop, () => ReactNode> = {
    car: () => (
      <>
        {at.car === "open" ? canWrite ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3" role="group" aria-label="What powers it?">
            {KINDS.map((k) => <Btn key={k.name} className="!min-h-[64px] !justify-start" icon={k.name === "Diesel" ? "oil_barrel" : POWERTRAIN_ICON[k.powertrain as keyof typeof POWERTRAIN_ICON]} busy={change.busy === `kind-${k.name}`} disabled={Boolean(change.busy)} onClick={() => kind(k)} data-testid="job-kind">{k.name}</Btn>)}
          </div>
        ) : <Strip tone="plain" icon="help">Its kind isn't known yet</Strip> : null}
        {facts ? <div className="flex flex-col gap-3 rounded-[20px] bg-[var(--pdb-warn-bg)] p-4 md:flex-row md:items-center md:justify-between" data-testid="job-facts"><span className="text-[15px] font-semibold text-[var(--pdb-warn)]">Roam found details for this car</span><Btn onClick={() => setFound(facts)}>Review</Btn></div> : null}
        {at.car === "done" ? (
          <dl className="grid grid-cols-2 gap-4 text-[15px] md:grid-cols-4">
            {([["Years", factsLine({ ...d, cc: null, fuel: null, powertrain: null, frame: null })], ["Engine", d.engine], ["Frame", d.frame], ["Made for", d.market], ["Trim", d.trim]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-[13px] text-[var(--pdb-muted)]">{k}</dt><dd className="break-words font-semibold">{v}</dd></div>)}
          </dl>
        ) : null}
      </>
    ),
    book: () => <BookStop d={d} token={token} canWrite={canWrite} busy={change.busy} onStay={() => go({ stop: "book" }, "replace")} onNext={() => go({ stop: "" }, "replace")} onCantFind={(what) => setCantFind({ what, name: WHAT[what] })} onLook={(what) => look(what, WHAT[what])} />,
    page: () => (
      <>
        {d.pages.length ? (
          <ul className="flex flex-col gap-3">
            {d.pages.map((p) => (
              <li key={p.id} className="flex items-center gap-4 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4" data-testid="job-page">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name="language" size={24} /></span>
                <span className="min-w-0 flex-1"><b className="pdb-head block break-words text-[16px] font-bold">{p.site ?? "Catalogue page"}</b><span className="block text-[14px] text-[var(--pdb-muted)]">{[p.grade ? `Grade ${p.grade}` : "", `${p.sections} ${p.sections === 1 ? "section" : "sections"}`].filter(Boolean).join(" · ")}</span></span>
                <Menu quiet label={`More for ${p.site ?? "this page"}`} items={[{ label: "See its sections", icon: "grid_view", onClick: () => goDominionPage("parts-catalog", { fp: "car", make: d.make, model: d.model, car: d.id }) }, ...(p.url ? [{ label: "Open on the site", icon: "open_in_new", href: p.url }] : [])]} />
              </li>
            ))}
          </ul>
        ) : null}
        <div className={`flex flex-col items-center gap-4 rounded-[24px] text-center ${d.pages.length ? "" : "border-2 border-dashed border-[var(--pdb-control)] px-4 py-8"}`}>
          {d.pages.length ? null : <><PIcon name="layers" size={36} className="text-[var(--pdb-accent)]" /><p className="pdb-head text-[17px] font-bold">{at.page === "closed" ? "Not found yet" : "Add the car's main page"}</p></>}
          <div className="flex w-full flex-wrap justify-center gap-3 max-md:[&>*]:flex-1 max-md:[&>*]:!px-2">
            {owner ? <Btn kind={d.pages.length ? "secondary" : "primary"} icon="add" className="!whitespace-nowrap" onClick={() => setPage({})} data-testid="job-add-page">{d.pages.length ? "Add another" : "Add main page"}</Btn> : null}
            {canWrite && at.page === "open" ? <Btn kind="quiet" onClick={() => setCantFind({ what: "main_page", name: WHAT.main_page })} data-testid="job-cant-page">I can't find it</Btn> : null}
            {canWrite && at.page === "closed" ? <Btn icon="search" busy={change.busy === "main_page"} onClick={() => look("main_page", WHAT.main_page)}>Look again</Btn> : null}
          </div>
        </div>
        {d.pages.length && d.counts.missing ? <Strip tone="plain" icon="info">Parts come from each section's own page. {d.counts.missing} still missing.</Strip> : null}
      </>
    ),
    parts: () => at.car === "open" ? <Strip tone="plain" icon="help">Say what powers this car first</Strip> : <PartsStop d={d} token={token} canWrite={canWrite} owner={owner} change={change} openCode={part} onOpen={(code) => { change.clear(); setPart(code); }} onCantFind={(p) => setCantFind({ what: p.code, name: p.label.toLowerCase() })} onQuestions={() => go({ view: "questions", rows: d.counts.questions > aboutCar ? "parts" : "cars" })} onAddPage={(about) => setPage({ about })} onChanged={fresh} />,
  };
  const TITLE: Record<Stop, string> = { car: "Which car", book: "Manual and schedule", page: "Catalogue page", parts: "Key parts" };

  // Phone: the next step, always in the same place. It goes there, or opens it.
  const nextPart = d.next === "parts" ? d.parts.find((p) => p.state === "missing" && p.code !== "ENG-OIL") ?? d.parts.find((p) => p.state === "missing") : undefined;
  const foot = !canWrite || !next ? null : open !== next ? { label: nextWords(d).button, go: () => { setShut(false); go({ stop: next }, "replace"); window.scrollTo({ top: 0 }); } }
    : nextPart ? { label: "Add the next part", go: () => setPart(nextPart.code) } : d.next === "answer" ? { label: nextWords(d).button, go: () => go({ view: "questions", rows: "parts" }) } : null;

  return (
    <>
      <PhoneBar title={name} onBack={back}><Menu items={[{ label: "Open the car", icon: "directions_car", onClick: openCar }, ...menu]} /></PhoneBar>
      <header className="hidden items-center gap-3 md:flex"><IconBtn icon="arrow_back" label="Back" onClick={back} /><span className="flex-1" /><Btn icon="directions_car" onClick={openCar}>Open the car</Btn><Menu items={menu} /></header>
      <section className="pdb-glass flex flex-col gap-6 rounded-[24px] p-4 md:gap-8 md:p-8" data-testid="job-face" data-next={d.next ?? ""}>
        <div className="flex items-center gap-4 md:gap-6">
          <span className="md:hidden"><CarDot make={d.make} size={56} /></span><span className="hidden md:block"><CarDot make={d.make} size={88} /></span>
          <div className="flex min-w-0 flex-col items-start gap-1"><h1 className="pdb-head break-words text-[22px] font-extrabold leading-7 md:text-[34px] md:leading-[42px]">{name}</h1><p className="break-words text-[15px] text-[var(--pdb-muted)] md:text-[17px]">{factsLine(d)}</p>
            {d.next ? null : <Chip tone={d.gaps.length ? "warn" : "ok"} icon={d.gaps.length ? "remove_circle" : "check_circle"} testId="job-ready">{d.gaps.length ? "Ready, with gaps" : "Ready"}</Chip>}
          </div>
        </div>
        <Road steps={d.steps} now={next} big onPick={(s) => { setShut(false); go({ stop: s }, "replace"); }} />
      </section>
      {d.job ? null : <Strip tone="plain" icon="info"><span>Nobody has this car yet</span>{canWrite ? <Btn className="mt-2 self-start" busy={change.busy === "start"} onClick={() => void change.run("start", async () => { await carJobsApi.start(d.id); return { said: `${name} is on the list` }; })}>Put it on the list</Btn> : null}</Strip>}
      {change.error && !cantFind && !part ? <p role="alert" className="flex items-center gap-2 text-[15px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{change.error}</p> : null}
      {[...STOPS].sort((a, b) => Number(b.id === open) - Number(a.id === open)).map((s) => {
        const on = s.id === open;
        return (
          // No blur here: a blurred box traps the pop-ups opened inside it, and they must cover the whole screen.
          <section key={s.id} style={{ backdropFilter: "none", WebkitBackdropFilter: "none" }} className={`pdb-glass rounded-[24px] ${on ? "p-4 md:p-8" : ""}`} data-testid={`stop-${s.id}`} data-open={on}>
            <h2>
              <button type="button" aria-expanded={on} onClick={() => pick(s.id)} className={`flex w-full items-center gap-3 text-left md:gap-4 ${on ? "min-h-[48px]" : "min-h-[72px] rounded-[24px] px-4 md:px-8"}`}>
                {on ? <span className="pdb-head flex-1 text-[20px] font-extrabold md:text-[26px]">{TITLE[s.id]}{s.id === "parts" && d.counts.parts ? <span className="pdb-num ml-3 inline-flex rounded-full bg-[var(--pdb-tint)] px-3 py-1 align-middle text-[14px] font-semibold text-[var(--pdb-accent)]">{d.counts.ready} of {d.counts.parts}</span> : null}</span>
                  : <><StopDot state={at[s.id]} now={next === s.id} icon={s.icon} size={32} /><span className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-4"><b className="pdb-head text-[17px] font-bold">{s.name}</b><span className="break-words text-[15px] font-normal text-[var(--pdb-muted)]">{said[s.id]}</span></span></>}
                <PIcon name={on ? "expand_less" : "expand_more"} size={24} className="text-[var(--pdb-muted)]" />
              </button>
            </h2>
            {on ? <div className="mt-4 flex flex-col gap-4 md:mt-6 md:gap-6">{inside[s.id]()}</div> : null}
          </section>
        );
      })}
      {foot ? <PhoneFoot><Btn kind="primary" onClick={foot.go} data-testid="job-foot">{foot.label}</Btn></PhoneFoot> : null}
      {cantFind ? (
        <Dialog title={`Can't find ${cantFind.name}?`} onClose={() => { change.clear(); setCantFind(null); }} busy={Boolean(change.busy)} width={520} testId="cant-find" footer={<><Btn onClick={() => { change.clear(); setCantFind(null); }} disabled={Boolean(change.busy)}>Keep looking</Btn><Btn kind="primary" busy={change.busy === cantFind.what} onClick={() => void giveUp()} data-testid="cant-find-yes">I can't find it</Btn></>}>
          <div className="flex flex-col items-center gap-5 py-4 text-center"><span aria-hidden className="flex h-28 w-20 items-center justify-center rounded-[16px] border-2 border-dashed border-[var(--pdb-control)] bg-[var(--pdb-raised)] text-[var(--pdb-muted)]"><PIcon name="search" size={32} /></span><p className="text-[16px] text-[var(--pdb-muted)]">We'll close it for now and open it again if one turns up.</p>{change.error ? <p role="alert" className="text-[14px] font-semibold text-[var(--pdb-danger)]">{change.error}</p> : null}</div>
        </Dialog>
      ) : null}
      {page ? <AddCataloguePage carId={d.id} model={d.model} carLabel={`${name} · ${factsLine(d)}`} about={page.about} onClose={() => { setPage(null); fresh(); }} onSeeSections={() => goDominionPage("parts-catalog", { fp: "car", make: d.make, model: d.model, car: d.id })} onPlaceParts={() => goDominionPage("parts-catalog", { fp: "car", make: d.make, model: d.model, car: d.id, area: "unplaced" })} /> : null}
      {found ? <VehicleProposalDrawer token={token} job={found} canWrite={canWrite} onClose={() => setFound(null)} onChanged={(text) => { toast.success(text, where()); fresh(); }} /> : null}
    </>
  );
}

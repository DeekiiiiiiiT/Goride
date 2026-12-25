// Drawings: web 10–15 (add, choose a part, no book yet, missing hard use, edit, check), phone 14–21
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookPlus, Check, ChevronLeft, ChevronRight, FileText, Search, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { createMaintenanceRule, patchMaintenanceRule, type MaintenanceRule, type ScheduleOverview, type SchedulePart } from "../maintenanceMasterApi";
import { getCarScope, listModelFamilies } from "../manuals/manualsApi";
import { SEVERE_MISSING, scheduleBlocker, type FormStep } from "../scheduleDrawerModel";
import { useCars, useDesk, useRefresh, useRules } from "./desk";
import { CarPicker } from "./CarPicker";
import { Hint, PartIcon } from "./parts";
import { PagePopup, cardsOf } from "./ScheduleSheet";
import { draftBody, type Draft, type Who } from "./draft";
import { SURE_WORD, areaColour, bodyIcon, byArea, carLine, carName, every, modelTitle, onlyForWords, partName, ruleHard, ruleText, rung, yearsWords } from "./scheduleWords";

const WHO: Array<{ id: Who; label: string; icon: string; colour: string }> = [
  { id: "global", label: "Every car", icon: "globe-showing-americas", colour: "#dbe6ff" },
  { id: "platform", label: "One model", icon: "automobile", colour: "#f8cecc" },
  { id: "engine_family", label: "One engine", icon: "nut-and-bolt", colour: "#e1d5e7" },
  { id: "variant", label: "One version", icon: "key", colour: "#fff2cc" },
];
const SOURCES: Array<{ id: Draft["source"]; label: string; icon: string; colour: string }> = [
  { id: "maker_manual", label: "Car maker", icon: "green-book", colour: "#d5e8d4" },
  { id: "part_maker", label: "Part maker", icon: "package", colour: "#ffe6cc" },
  { id: "roam_policy", label: "Roam", icon: "shield", colour: "#dbe6ff" },
];
const STEP_NAME: Record<FormStep, string> = { 1: "Which part?", 2: "Which cars?", 3: "How often?", 4: "Where is it from?" };
const always = { staleTime: 60_000, networkMode: "always", retry: 1 } as const;

export function ScheduleForm({ data, draft, start, onDraft, onClose, onUpload }: { data: ScheduleOverview; draft: Draft; /** As it opened, to tell what was typed, also after a trip to Manuals. */ start: Draft; onDraft: (next: Draft) => void; onClose: () => void; onUpload: (platformId: string, name: string) => void }) {
  const { token, owner, phone, say, openSchedule } = useDesk();
  const refresh = useRefresh();
  const rules = useRules(token);
  const [picking, setPicking] = useState<"" | "part" | "car">("");
  const [step, setStep] = useState<FormStep>(!draft.part ? 1 : draft === start ? 2 : 4);
  const [list, setList] = useState(Boolean(draft.rule));
  const [checking, setChecking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [shown, setShown] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (partial: Partial<Draft>) => { setShown(false); setError(""); onDraft({ ...draft, ...partial }); };
  const { cars } = useCars(token);
  // A one-version schedule opened before the car list arrived gets its car as soon as it does.
  const savedCar = String(draft.rule?.vehicle_catalog_id ?? "");
  useEffect(() => { const car = !draft.car && savedCar ? cars.find((c) => c.id === savedCar) : null; if (car) onDraft({ ...draft, car }); }, [cars, savedCar]); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = Boolean(draft.rule);
  const part = data.parts.find((p) => p.id === draft.part);

  const scope = useQuery({ queryKey: ["service-schedules", "scope", draft.car?.id], queryFn: () => getCarScope(token, draft.car!.id), enabled: Boolean(draft.car), ...always });
  const model = draft.car ? scope.data?.model?.platform_id ?? "" : draft.savedModel;
  const engine = draft.car ? scope.data?.engine?.engine_family_id ?? "" : draft.savedEngine;
  const books = useQuery({ queryKey: ["service-schedules", "books", model], queryFn: () => listModelFamilies(token, { platformId: model }), enabled: Boolean(model), ...always });
  const manuals = useMemo(() => (books.data?.items[0]?.manuals ?? []).filter((m) => m.status !== "rejected"), [books.data]);
  const manual = manuals.find((m) => m.id === draft.manual);
  // Another car's book can't be this car's proof.
  const manualId = manual || !books.data ? draft.manual : "";
  const pageOffset = manual?.page_offset ?? (draft.rule?.evidence_page != null && draft.rule.printed_page != null && draft.rule.manual_id === draft.manual ? Number(draft.rule.evidence_page) - draft.rule.printed_page : 0);
  const input = {
    componentId: draft.part, scope: draft.who, carVersionId: draft.car?.id ?? savedCar, platformId: model, engineFamilyId: engine,
    carHasNoModel: Boolean(scope.data && !scope.data.model), carHasNoEngine: Boolean(scope.data && !scope.data.engine),
    intervalKm: draft.km, intervalMonths: draft.months, sourceType: draft.source, familyForManual: model, manualCount: manuals.length, manualId,
    evidencePage: draft.page, oneFigure: draft.oneNumber, severeKm: draft.hardKm, severeMonths: draft.hardMonths, evidenceUrl: draft.link,
  };
  const looking = scope.isLoading || (draft.source === "maker_manual" && books.isLoading);
  const lookupFailed = scope.isError && Boolean(draft.car) && draft.who !== "variant" && draft.who !== "global";
  const blocked = (only?: FormStep) => (looking ? "Looking up this car…" : lookupFailed ? "Couldn't look up this car. Try again" : (!only || only === 4) && draft.source === "maker_manual" && draft.who !== "global" && books.isError ? "Couldn't load the books. Try again" : scheduleBlocker(input, only));
  const blocker = blocked();
  const allRules = rules.data ?? [];
  const cards = cardsOf(allRules);
  const card = draft.car ? scope.data?.model?.card : draft.rule?.model_card;
  const whoWords = draft.who === "global" ? "Every car"
    : draft.who === "platform" ? (card ? modelTitle(card, cards) : draft.car ? carName(draft.car) : "Pick a car")
      : draft.who === "engine_family" ? (draft.car ? scope.data?.engine?.name ?? carName(draft.car) : draft.rule?.engine_name ?? "Pick a car")
        : draft.car ? `${carName(draft.car)} · ${carLine(draft.car)}` : "Pick a car";
  const normal = every(draft.km === "" ? null : Number(draft.km), draft.months === "" ? null : Number(draft.months));
  const hard = draft.oneNumber ? "Same as normal" : every(draft.hardKm === "" ? null : Number(draft.hardKm), draft.hardMonths === "" ? null : Number(draft.hardMonths));
  const changed = JSON.stringify({ ...draft, car: draft.car?.id ?? savedCar }) !== JSON.stringify({ ...start, car: start.car?.id ?? savedCar });
  const leave = () => { if (changed) setLeaving(true); else onClose(); };

  const save = async (status: "draft" | "active") => {
    setBusy(true); setError("");
    try {
      const body = draftBody({ ...draft, manual: manualId }, status, data, { model, engine }, pageOffset);
      const res = draft.rule ? await patchMaintenanceRule(token, draft.rule.id, body) : await createMaintenanceRule(token, body);
      await refresh();
      const sent = Boolean((res as { proposal?: unknown }).proposal);
      const item = (res as { item?: MaintenanceRule }).item;
      // The database holds back a second schedule for the same cars until someone picks one.
      say(sent ? "Sent to the owner" : status === "draft" ? "Draft saved" : item?.status === "needs_checking" ? "Saved. It waits in Review" : "Schedule saved");
      onClose();
      const id = item?.id;
      if (!sent && id) openSchedule(id);
    } catch (e) {
      setBusy(false);
      setError(navigator.onLine ? (e instanceof Error && e.message) || "Couldn't save. Nothing was changed." : "You're offline. Nothing was changed.");
    }
  };
  const next = () => { if (blocker) setShown(true); else { setShown(false); setChecking(true); } };

  const fields: Record<FormStep, React.ReactNode> = {
    1: part ? <button type="button" className="ss-box" onClick={() => setPicking("part")}><PartIcon code={part.code} area={part.area_code} /><span className="pm-itemtext"><strong>{partName(part.name)}</strong><small>{part.area_name}</small></span><span className="pm-btn ss-fake">Change</span></button>
      : <button type="button" className="pm-btn ss-wide" onClick={() => setPicking("part")}><Search size={18} aria-hidden="true" />Choose a part</button>,
    2: <>
      <div className="ss-tiles" role="radiogroup" aria-label="Which cars">{WHO.map((w) => <Tile key={w.id} {...w} on={draft.who === w.id} onClick={() => set({ who: w.id })} />)}</div>
      {draft.who !== "global" ? <button type="button" className="ss-box" onClick={() => setPicking("car")}>
        <PlaceIcon {...bodyIcon(draft.car?.body_type ?? card?.body_type)} /><span className="pm-itemtext"><strong>{whoWords === "Pick a car" ? "Pick a car" : draft.who === "variant" && draft.car ? carName(draft.car) : whoWords}</strong>
          <small>{scope.isLoading ? "Looking it up…" : draft.who === "variant" && draft.car ? carLine(draft.car) : card && draft.who === "platform" ? [yearsWords(card.year_from, card.year_to), card.also.length ? `Also ${card.also.join(", ")}` : ""].filter(Boolean).join(" · ") : draft.car ? carName(draft.car) : ""}</small></span><span className="pm-btn ss-fake">{draft.car || card || draft.savedEngine ? "Change" : "Pick"}</span></button> : null}
      {lookupFailed ? <p className="pm-error" role="alert">Couldn&apos;t look up this car <button type="button" className="pm-btn" onClick={() => void scope.refetch()}>Try again</button></p> : null}
      {draft.who !== "variant" ? <div className="ss-years"><span>Only some years</span><Num label="First year" unit="from" value={draft.from} onChange={(from) => set({ from })} /><Num label="Last year" unit="to" value={draft.to} onChange={(to) => set({ to })} /></div> : null}
      {draft.rule?.applies_to ? <p className="pm-quiet">Only for: {onlyForWords(String(draft.rule.applies_to))}</p> : null}
    </>,
    3: <>
      <div className="pm-two">
        <section className="ss-numbercard"><h3>Normal</h3><Num label="Normal km" unit="km" value={draft.km} onChange={(km) => set({ km })} /><Num label="Normal months" unit="months" value={draft.months} onChange={(months) => set({ months })} /></section>
        <section className={`ss-numbercard ss-warm${shown && blocker === SEVERE_MISSING ? " ss-missing" : ""}`}><h3>Hard use</h3><Num label="Hard use km" unit="km" value={draft.oneNumber ? "" : draft.hardKm} disabled={draft.oneNumber} onChange={(hardKm) => set({ hardKm })} /><Num label="Hard use months" unit="months" value={draft.oneNumber ? "" : draft.hardMonths} disabled={draft.oneNumber} onChange={(hardMonths) => set({ hardMonths })} /></section>
      </div>
      <label className="pm-check"><input type="checkbox" checked={draft.oneNumber} onChange={(event) => set({ oneNumber: event.target.checked })} />The book gives one number</label>
    </>,
    4: <>
      <div className="ss-tiles ss-tiles3" role="radiogroup" aria-label="Source">{SOURCES.map((s) => <Tile key={s.id} {...s} on={draft.source === s.id} onClick={() => set({ source: s.id })} />)}</div>
      {draft.source === "maker_manual" ? draft.who === "global" ? <p className="pm-warn">A car maker&apos;s number is for one model, not every car</p>
        : !model ? <p className="pm-quiet">{scope.isLoading ? "Looking up this car…" : draft.car ? "This car has no model group yet, so it has no books" : "Pick the car first"}</p>
          : books.isLoading ? <p className="pm-quiet" role="status">Looking for its books…</p>
            : books.isError ? <p className="pm-error" role="alert">Couldn&apos;t load the books <button type="button" className="pm-btn" onClick={() => void books.refetch()}>Try again</button></p>
              : !manuals.length ? <div className="pm-warn"><span>No book for the {card?.name ?? (draft.car ? carName(draft.car) : "car")} yet</span><button type="button" className="pm-btn" onClick={() => onUpload(model, card?.name ?? "this model")}><BookPlus size={18} aria-hidden="true" />Upload a manual</button></div>
                : <div className="ss-book"><label className="pm-field"><span>Book</span><select value={manualId} onChange={(event) => set({ manual: event.target.value })}><option value="">Choose the book</option>{manuals.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
                  <Num label="Page" unit="page" value={draft.page} onChange={(page) => set({ page })} />
                  {manualId && Number(draft.page) >= 1 ? <button type="button" className="pm-btn" onClick={() => setPreview(true)}><FileText size={18} aria-hidden="true" />See the page</button> : null}</div> : null}
      {draft.source === "part_maker" ? <label className="pm-field"><span>Link to the page</span><input type="url" inputMode="url" placeholder="https://" value={draft.link} onChange={(event) => set({ link: event.target.value })} /></label> : null}
      <div className="ss-sure"><h3>How sure?</h3><div className="pm-chipset" role="radiogroup" aria-label="How sure">{(["confirmed", "likely", "uncertain"] as const).map((s) => <button key={s} type="button" role="radio" aria-checked={draft.sure === s} aria-pressed={draft.sure === s} className="pm-pickchip" onClick={() => set({ sure: s })}>{SURE_WORD[s]}</button>)}</div></div>
    </>,
  };
  const problem = error || (shown && blocker) ? <p className="pm-error" role="alert">{error || blocker}</p> : null;
  const pop = <>
    {picking === "part" ? <PartPicker parts={data.parts} now={draft.part} onClose={() => setPicking("")} onPick={(id) => { set({ part: id }); setPicking(""); if (phone && !editing) setStep(2); }} /> : null}
    {picking === "car" ? <CarPicker confirm="Use this car" onClose={() => setPicking("")} onPick={(car) => { set({ car, who: draft.who === "global" ? "platform" : draft.who }); setPicking(""); }} /> : null}
    {preview && manualId ? <PagePopup token={token} manualId={manualId} page={Number(draft.page) + pageOffset} title={`${manual?.title ?? "Book"}, page ${draft.page}`} onClose={() => setPreview(false)} /> : null}
    {leaving ? <Popup title="Leave without saving?" icon="warning" colour="#fff2cc" onClose={() => setLeaving(false)} footer={<><button type="button" className="pm-btn" onClick={() => setLeaving(false)}>Keep editing</button><button type="button" className="pm-btn pm-btn-stopmain" onClick={onClose}>Leave</button></>}><p>What you typed will be lost.</p></Popup> : null}
  </>;

  if (checking && part) {
    const everyone = allRules.find((r) => String(r.component_id) === draft.part && rung(r) === "global" && r.status === "active" && r.id !== draft.rule?.id);
    const twin = allRules.find((r) => r.id !== draft.rule?.id && String(r.component_id) === draft.part && r.status === "active" && !r.applies_to && rung(r) === draft.who && (draft.who === "global" || (draft.who === "platform" ? r.platform_id === model : draft.who === "engine_family" ? r.engine_family_id === engine : r.vehicle_catalog_id === draft.car?.id)));
    const live = draft.rule?.status === "active";
    const now = live && draft.rule ? { a: ruleText(draft.rule), b: ruleHard(draft.rule) } : everyone ? { a: ruleText(everyone), b: ruleHard(everyone) } : null;
    const source = draft.source === "maker_manual" ? `${manual?.title ?? "Book"}, page ${draft.page}` : SOURCES.find((s) => s.id === draft.source)!.label;
    return (
      <>
        <Popup title={phone ? "Check and save" : "Check this change"} full width={640} busy={busy} onClose={() => setChecking(false)} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={() => setChecking(false)}>Back</button><button type="button" className="pm-btn pm-btn-main pm-grow" disabled={busy} onClick={() => void save("active")}>{busy ? "Saving…" : owner ? "Save schedule" : "Send to the owner"}</button></>}>
          <div className="ss-box ss-still"><PartIcon code={part.code} area={part.area_code} /><span className="pm-itemtext"><strong>{partName(part.name)}</strong><small>{whoWords}{draft.from || draft.to ? ` · ${yearsWords(Number(draft.from) || null, Number(draft.to) || null)}` : ""}</small></span></div>
          <div className="ss-nownew">
            <section><h3>Now</h3>{now ? <><strong>{now.a}</strong>{now.b ? <small>Hard use: {now.b}</small> : null}{!live ? <span className="pm-chip">Every car&apos;s number</span> : null}</> : <strong className="ss-soft">No schedule</strong>}</section>
            <span className="pm-arrow" aria-hidden="true"><ArrowRight size={20} /></span>
            <section data-new><h3>New</h3><strong>{normal || "Hard use only"}</strong>{hard ? <small>Hard use: {hard}</small> : null}</section>
          </div>
          <div className="ss-box ss-still"><PlaceIcon name={SOURCES.find((s) => s.id === draft.source)!.icon} size="small" colour="#d5e8d4" /><span className="pm-itemtext"><strong>{source}</strong></span><span className="pm-chip">{SURE_WORD[draft.sure]}</span></div>
          {twin ? <p className="pm-warn">These cars already have {ruleText(twin) || "a schedule"}. This one will wait in Review until you pick one.</p> : null}
          {twin && owner ? null : <p className="pm-quiet">{owner ? "Goes live now" : twin ? "The owner approves it first" : "Goes live when the owner approves it"}</p>}
          {problem}
        </Popup>{pop}
      </>
    );
  }

  const band = editing && part ? <div className="pm-hero" style={{ "--pm-group": areaColour(part.area_code) } as CSSProperties}><PartIcon code={part.code} area={part.area_code} size="hero" /><div className="pm-herotext"><h2>Edit {partName(part.name).toLowerCase()}</h2><p>{whoWords}</p></div></div> : undefined;
  if (phone && editing && list) {
    const rows: Array<[FormStep, string, string]> = [[2, "Which cars", whoWords], [3, "How often", [normal, hard ? `Hard use: ${hard}` : ""].filter(Boolean).join(" · ") || "Not set"], [4, "Where it comes from", draft.source === "maker_manual" ? `${manual?.title ?? "Book"}${draft.page ? `, page ${draft.page}` : ""}` : SOURCES.find((s) => s.id === draft.source)!.label], [1, "Part", part ? partName(part.name) : "Not set"]];
    return <><Popup title="Edit schedule" band={band} full busy={busy} onClose={leave} footer={<button type="button" className="pm-btn pm-btn-main pm-grow" disabled={looking || (!changed && draft.rule?.status === "active")} onClick={next}>Next: check</button>}>
      <ul className="ss-boxes">{rows.map(([to, label, value]) => <li key={to}><button type="button" className="ss-box" onClick={() => { setStep(to); setList(false); setShown(false); }}><span className="pm-itemtext"><small>{label}</small><strong>{value}</strong></span><ChevronRight size={18} className="pm-chev" aria-hidden="true" /></button></li>)}</ul>
      {draft.rule?.status !== "active" ? <button type="button" className="pm-btn" disabled={busy || looking || !changed} onClick={() => void save("draft")}>Save as draft</button> : null}
      {problem}
    </Popup>{pop}</>;
  }
  if (phone) {
    const stop = blocked(step) || (step === 4 ? blocker : "");
    const message = stop || (step === 3 && blocker === SEVERE_MISSING ? blocker : "");
    const forward = () => {
      if (stop) {
        // Something missing on an earlier step: go back to it, with the message beside its boxes.
        const at = editing ? undefined : blocker === SEVERE_MISSING ? 3 : ([lookupFailed ? 2 : 0, 1, 2, 3] as FormStep[]).find((n) => n && n < step && blocked(n));
        if (at) setStep(at);
        setShown(true);
        return;
      }
      setShown(false); if (editing) setList(true); else if (step === 4) setChecking(true); else setStep((step + 1) as FormStep); };
    const chips = editing ? [] : ([[1, part ? partName(part.name) : ""], [2, whoWords], [3, normal]] as Array<[FormStep, string]>).filter(([n, t]) => n < step && t);
    return (
      <><Popup title={editing ? "Edit schedule" : "Add a schedule"} full busy={busy} onClose={leave} footer={<>{editing ? <button type="button" className="pm-btn" onClick={() => setList(true)}><ChevronLeft size={18} aria-hidden="true" />Back</button> : step > 1 ? <button type="button" className="pm-btn" onClick={() => { setShown(false); setStep((step - 1) as FormStep); }}><ChevronLeft size={18} aria-hidden="true" />Back</button> : null}<button type="button" className="pm-btn pm-btn-main pm-grow" disabled={busy || looking} onClick={forward}>{editing ? "Done" : step === 4 ? "Next: check" : "Next"}</button></>}>
        {editing ? null : <><div className="pm-steps ss-steps4" role="img" aria-label={`Step ${step} of 4`}>{[1, 2, 3, 4].map((n) => <span key={n} data-on={n <= step || undefined} />)}</div>
          {chips.length ? <div className="pm-chipset">{chips.map(([n, t]) => <button key={n} type="button" className="pm-pickchip pm-filteron" onClick={() => setStep(n)}>{t}</button>)}</div> : null}</>}
        <h3 className="ss-ask">{STEP_NAME[step]}</h3>
        <div className="ss-step" key={step}>{fields[step]}</div>
        {!editing && step === 4 && part ? <button type="button" className="pm-btn" disabled={busy || looking} onClick={() => void save("draft")}>Save as draft</button> : null}
        {error || (shown && message) ? <p className="pm-error" role="alert">{error || message}</p> : null}
      </Popup>{pop}</>
    );
  }
  return (
    <><Popup title={editing ? "Edit schedule" : "Add a schedule"} picture={<PlaceIcon name="calendar" colour="#f8cecc" />} band={band} side width={720} busy={busy} onClose={leave} footer={<>
      {editing && draft.rule?.status === "active" ? <button type="button" className="pm-btn" disabled={busy} onClick={leave}>Cancel</button> : <button type="button" className="pm-btn" disabled={busy || looking || !part} onClick={() => void save("draft")}>Save as draft</button>}
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || looking || (editing && !changed && draft.rule?.status === "active")} onClick={next}>Next: check</button></>}>
      {([1, 2, 3, 4] as FormStep[]).map((n) => <section key={n} className="ss-formstep"><h3><span aria-hidden="true">{n}</span>{STEP_NAME[n]}{n === 3 ? <Hint label="About hard use">Hard use is a car that drives a lot, or mostly on short trips. It uses the shorter number.</Hint> : null}</h3>{fields[n]}</section>)}
      {problem}
    </Popup>{pop}</>
  );
}

const Tile = ({ label, icon, colour, on, onClick }: { label: string; icon: string; colour: string; on: boolean; onClick: () => void }) => (
  <button type="button" role="radio" aria-checked={on} aria-pressed={on} className="pm-pick ss-tile" onClick={onClick}><PlaceIcon name={icon} colour={colour} /><span>{label}</span>{on ? <Check className="pm-pickon" aria-hidden="true" /> : null}</button>
);

const Num = ({ label, unit, value, disabled, onChange }: { label: string; unit: string; value: string; disabled?: boolean; onChange: (value: string) => void }) => (
  <label className="ss-num"><input inputMode="numeric" autoComplete="off" aria-label={label} disabled={disabled} value={unit === "km" && value ? Number(value).toLocaleString("en-US") : value} onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 7))} /><span aria-hidden="true">{unit}</span></label>
);

function PartPicker({ parts, now, onPick, onClose }: { parts: SchedulePart[]; now: string; onPick: (id: string) => void; onClose: () => void }) {
  const [find, setFind] = useState("");
  const [area, setArea] = useState("");
  const [on, setOn] = useState(now);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = parts.filter((p) => words.every((w) => `${p.name} ${p.area_name ?? ""}`.toLowerCase().includes(w)));
  const shown = hits.filter((p) => !area || p.area_id === area).sort((a, b) => Number(a.group !== "scheduled") - Number(b.group !== "scheduled"));
  const [most, setMost] = useState(30);
  return (
    <Popup title="Choose a part" icon="nut-and-bolt" full width={760} onClose={onClose} footer={<><button type="button" className="pm-btn" onClick={onClose}>Cancel</button><button type="button" className="pm-btn pm-btn-main pm-grow" disabled={!on} onClick={() => onPick(on)}>Use this part</button></>}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search a part" placeholder="Search a part" value={find} onChange={(event) => { setFind(event.target.value); setArea(""); }} />{find ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setFind("")}><X size={18} /></button> : null}</div>
      <div className="ss-areas" role="group" aria-label="Area"><button type="button" className="pm-pickchip" aria-pressed={!area} onClick={() => setArea("")}>All</button>{byArea(hits).map((a) => <button key={a.id} type="button" className="pm-pickchip" aria-pressed={area === a.id} onClick={() => setArea(area === a.id ? "" : a.id)}><PartIcon code={null} area={a.code} size="peek" />{a.name}</button>)}</div>
      {shown.length ? <ul className="ss-parttiles">{shown.slice(0, most).map((p) => <li key={p.id}><button type="button" className="pm-pick ss-tile" aria-pressed={on === p.id} onClick={() => setOn(p.id)}><PartIcon code={p.code} area={p.area_code} /><span>{partName(p.name)}</span>{on === p.id ? <Check className="pm-pickon" aria-hidden="true" /> : null}</button></li>)}</ul>
        : <div className="pm-empty"><PlaceIcon name="magnifying-glass-tilted-left" size="hero" /><h3>No parts match</h3><button type="button" className="pm-btn" onClick={() => { setFind(""); setArea(""); }}>Clear search</button></div>}
      {shown.length > most ? <button type="button" className="pm-btn ss-showall" onClick={() => setMost(most + 60)}>Show more</button> : null}
    </Popup>
  );
}

// Drawings: web 3 "pick a car", phone 4–5
import { ManualBadge, ManualModelBadge } from "../../vehicle-catalog/ManualBadge";
import { useMemo, useState } from "react";
import { Check, ChevronLeft, Search, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { useCars, useDesk } from "./desk";
import { Failed, Loading } from "./parts";
import { bodyIcon, carYears, versionChoices, type CatalogCar } from "./scheduleWords";

const STEPS = ["Make", "Model", "Years", "Version"] as const;
const ASK = ["Which make?", "Which model?", "Which years?", "Which version?"];

/** Make, model, years, version. A step with one answer is answered for you. */
export function CarPicker({ confirm, onPick, onClose }: { confirm: string; onPick: (car: CatalogCar) => void; onClose: () => void }) {
  const { token, phone } = useDesk();
  const { query, cars } = useCars(token);
  const [picked, setPicked] = useState<string[]>([]);
  const [version, setVersion] = useState("");
  const [find, setFind] = useState("");
  const step = picked.length;
  const [make, model, years] = picked;
  const ofModel = useMemo(() => cars.filter((c) => c.make === make && c.model === model), [cars, make, model]);
  const versions = useMemo(() => (step === 3 ? versionChoices(ofModel.filter((c) => carYears(c) === years)) : []), [ofModel, step, years]);
  const chosen = versions.length === 1 ? versions[0].car : versions.find((v) => v.car.id === version)?.car;
  const uniq = (rows: string[]) => [...new Set(rows)].sort((a, b) => a.localeCompare(b));
  const yearsOf = (rows: CatalogCar[]) => [...new Map([...rows].sort((a, b) => (b.production_start_year ?? 0) - (a.production_start_year ?? 0)).map((c) => [carYears(c), c])).keys()];
  const options = step === 0 ? uniq(cars.map((c) => c.make)) : step === 1 ? uniq(cars.filter((c) => c.make === make).map((c) => c.model)) : step === 2 ? yearsOf(ofModel) : [];
  const shown = options.filter((o) => o.toLowerCase().includes(find.trim().toLowerCase()));
  const choose = (value: string) => {
    let next = [...picked, value];
    if (next.length === 1) { const only = uniq(cars.filter((c) => c.make === value).map((c) => c.model)); if (only.length === 1) next = [...next, only[0]]; }
    if (next.length === 2) { const only = yearsOf(cars.filter((c) => c.make === next[0] && c.model === next[1])); if (only.length === 1) next = [...next, only[0]]; }
    setPicked(next); setFind(""); setVersion("");
  };
  const backTo = (n: number) => { setPicked(picked.slice(0, n)); setFind(""); setVersion(""); };
  const face = (o: string) => (step === 1 ? bodyIcon(cars.find((c) => c.make === make && c.model === o)?.body_type) : null);
  return (
    <Popup title="Pick a car" icon={phone ? undefined : "automobile"} full width={720} onClose={onClose} footer={step || !phone ? <>{step ? <button type="button" className="pm-btn" onClick={() => backTo(step - 1)}><ChevronLeft size={18} aria-hidden="true" />Back</button> : <button type="button" className="pm-btn" onClick={onClose}>Cancel</button>}{step === 3 ? <button type="button" className="pm-btn pm-btn-main pm-grow" disabled={!chosen} onClick={() => chosen && onPick(chosen)}>{confirm}</button> : null}</> : undefined}>
      {phone ? <><div className="pm-steps ss-steps4" aria-hidden="true">{STEPS.map((s, i) => <span key={s} data-on={i <= step || undefined} />)}</div>
        {step ? <div className="pm-chipset">{picked.map((p, i) => <button key={i} type="button" className="pm-pickchip pm-filteron" aria-label={`Change ${STEPS[i].toLowerCase()}, ${p}`} onClick={() => backTo(i)}>{p}<X size={16} aria-hidden="true" /></button>)}</div> : null}</>
        : <ol className="ss-stepline">{STEPS.map((s, i) => <li key={s} data-state={i < step ? "done" : i === step ? "now" : undefined}><button type="button" disabled={i >= step} onClick={() => backTo(i)}><span>{i < step ? <Check size={16} /> : i + 1}</span><b>{s}</b>{picked[i] ? <small>{picked[i]}</small> : null}</button></li>)}</ol>}
      <h3 className="ss-ask">{ASK[step]}</h3>
      {query.isLoading ? <Loading rows={5} /> : query.isError && !cars.length ? <Failed what="the cars" busy={query.isFetching} onRetry={() => void query.refetch()} /> : step < 3 ? <>
        {options.length > 8 ? <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label={`Find a ${STEPS[step].toLowerCase()}`} placeholder={`Find a ${STEPS[step].toLowerCase()}`} value={find} onChange={(event) => setFind(event.target.value)} />{find ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setFind("")}><X size={18} /></button> : null}</div> : null}
        {shown.length ? <ul className="ss-choices">{shown.map((o) => { const icon = face(o); return <li key={o}><button type="button" className="ss-box" onClick={() => choose(o)}>{icon ? <PlaceIcon {...icon} size="small" /> : step === 0 ? <span className="pm-logo pm-logo-none ss-letter" aria-hidden="true">{o.charAt(0)}</span> : null}<span className="pm-itemtext"><strong>{o}</strong>{step === 1 ? <ManualModelBadge make={make} model={o} /> : null}</span></button></li>; })}</ul> : <p className="pm-quiet">Nothing matches</p>}
      </> : <div className="ss-versions" role="radiogroup" aria-label="Version">{versions.map(({ car, label }) => { const [first, ...rest] = label.split(" · "); const lead = rest.length > 1 ? `${first} · ${rest[0]}` : first; const tail = rest.length > 1 ? rest.slice(1) : rest; const on = chosen?.id === car.id; return (
        <button key={car.id} type="button" role="radio" aria-checked={on} className="ss-box pm-choice" onClick={() => setVersion(car.id)}><PlaceIcon {...bodyIcon(car.body_type)} /><span className="pm-itemtext"><strong>{lead}</strong>{tail.length ? <small>{tail.join(" · ")}</small> : null}<ManualBadge carId={car.id} /></span><span className="pm-radio" aria-hidden="true" /></button>); })}</div>}
    </Popup>
  );
}

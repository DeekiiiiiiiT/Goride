// Drawings: web 1 "by car", phone 1 "schedules by car", phone 3 "search"
import { ManualBadge } from "../../vehicle-catalog/ManualBadge";
import { useMemo, useRef, useState } from "react";
import { CarFront, Search, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import type { ScheduleOverview } from "../maintenanceMasterApi";
import { lately, useCars, useDesk } from "./desk";
import { Chevron, NumberCard, PartIcon } from "./parts";
import { bodyIcon, carLine, carName, filterParts, findCars, modelTitle, partName, yearsWords } from "./scheduleWords";

const NONE = { group: "scheduled", area: "", q: "", src: "", who: "", sure: "", status: "" };

export function ByCar({ data, onPick }: { data: ScheduleOverview; onPick: () => void }) {
  const { phone, filters, go } = useDesk();
  const recent = useMemo(lately, []);
  const models = useRef<HTMLElement>(null);
  const first = phone ? 6 : 8;
  const all = Boolean(filters.models);
  const shown = all ? data.models : data.models.slice(0, first);
  const review = data.review.pairs + data.review.requests + data.review.checking;
  const count = (who: string) => filterParts(data.parts, { ...NONE, who }, []).length;
  const openCar = (car: string) => go({ car, part: "", show: "", use: "" }, true);
  return (
    <>
      {phone ? null : (
        <section className="pm-panel pm-block">
          <h2>What does this car need?</h2>
          <CarSearch onOpen={openCar} side={<button type="button" className="pm-btn" onClick={onPick}><CarFront size={18} aria-hidden="true" />Pick a car</button>} />
          {recent.length ? <div className="ss-lately"><span className="pm-quiet">Opened lately</span><div className="pm-chipset">{recent.slice(0, 4).map((car) => <button key={car.id} type="button" className="pm-pickchip" title={car.line} onClick={() => openCar(car.id)}><PlaceIcon {...bodyIcon(car.body)} size="peek" />{car.name} {car.line.match(/\d{4}/)?.[0] ?? ""}</button>)}</div></div> : null}
        </section>
      )}
      <div className="pm-counts pm-counts4" role="group" aria-label="At a glance">
        <NumberCard icon="calendar" colour="#f8cecc" count={count("")} label={phone ? "On a schedule" : "Parts on a schedule"} onClick={() => go({ view: "part", ...NONE }, true)} />
        <NumberCard icon="globe-showing-americas" colour="#dbe6ff" count={count("every")} label="For every car" onClick={() => go({ view: "part", ...NONE, who: "every" }, true)} />
        <NumberCard icon="automobile" colour="#f8cecc" count={data.models.length} label={phone ? "Models" : "Models with their own numbers"} onClick={() => { go({ models: "all" }); requestAnimationFrame(() => models.current?.scrollIntoView({ block: "start", behavior: "smooth" })); }} />
        <NumberCard icon="inbox-tray" colour="#dbe6ff" count={review} label="To review" onClick={() => go({ tab: "review" }, true)} />
      </div>
      {phone && recent.length ? (
        <section className="pm-panel ss-listcard"><h2>Opened lately</h2>
          <ul>{recent.slice(0, 3).map((car) => <li key={car.id}><button type="button" className="pm-row" onClick={() => openCar(car.id)}><PlaceIcon {...bodyIcon(car.body)} /><span className="pm-itemtext"><strong>{car.name}</strong><small>{car.line}</small></span><Chevron /></button></li>)}</ul>
        </section>
      ) : null}
      <section className="pm-panel pm-block" ref={models}>
        <h2>{phone ? "Own numbers" : "Models with their own numbers"}<span className="pm-tabcount">{data.models.length}</span></h2>
        {data.models.length ? <ul className="ss-models">{shown.map((m) => (
          <li key={m.platform_id}><button type="button" className="ss-model" disabled={!m.car_id} onClick={() => m.car_id && openCar(m.car_id)}>
            <PlaceIcon {...bodyIcon(m.body_type)} size="type" /><strong>{modelTitle(m, data.models)}</strong><small>{yearsWords(m.year_from, m.year_to)}</small>{m.car_id ? <ManualBadge carId={m.car_id} /> : null}<span className="pm-chip">{m.parts} {m.parts === 1 ? "part" : "parts"}</span>
          </button></li>))}</ul> : <p className="pm-quiet">No model has its own numbers yet</p>}
        {data.models.length > first ? <button type="button" className="pm-btn ss-showall" onClick={() => go({ models: all ? "" : "all" })}>{all ? "Show fewer" : `Show all ${data.models.length}`}</button> : null}
      </section>
    </>
  );
}

/** One box over the whole catalogue: make, model, year and plain version words. */
export function CarSearch({ onOpen, side, parts, onPart, onText }: { onOpen: (id: string) => void; side?: React.ReactNode; parts?: ScheduleOverview["parts"]; onPart?: (id: string) => void; onText?: (text: string) => void }) {
  const { token } = useDesk();
  const { query, cars } = useCars(token);
  const [text, setText] = useState("");
  const found = useMemo(() => findCars(cars, text), [cars, text]);
  const partHits = useMemo(() => (text.trim() && parts ? parts.filter((p) => text.toLowerCase().trim().split(/\s+/).every((w) => p.name.toLowerCase().includes(w))).sort((a, b) => (a.group === "scheduled" ? 0 : 1) - (b.group === "scheduled" ? 0 : 1)).slice(0, 6) : []), [parts, text]);
  const type = (value: string) => { setText(value); onText?.(value); };
  return (
    <div className="ss-search">
      <div className="pm-findrow">
        <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label={parts ? "Search cars and parts" : "Search a car"} placeholder={parts ? "Car or part" : "Search a car, like Toyota Roomy 2020"} autoFocus={Boolean(parts)} value={text} onChange={(event) => type(event.target.value)} />{text ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => type("")}><X size={18} /></button> : null}</div>
        {side}
      </div>
      {text.trim() ? (
        query.isLoading ? <p className="pm-quiet" role="status">Loading cars…</p>
          : query.isError && !cars.length ? <p className="pm-error" role="alert">Couldn&apos;t load the cars. <button type="button" className="pm-btn" onClick={() => void query.refetch()}>Try again</button></p>
            : found.total || partHits.length ? (
              <div className="ss-hits">
                {found.total ? <section><h3>Cars <span className="pm-tabcount">{found.total}</span></h3><ul>{found.hits.map((car) => <li key={car.id}><button type="button" className="pm-row" onClick={() => onOpen(car.id)}><PlaceIcon {...bodyIcon(car.body_type)} size="small" /><span className="pm-itemtext"><strong>{carName(car)}</strong><small>{carLine(car)}</small><ManualBadge carId={car.id} /></span><Chevron /></button></li>)}</ul>{found.total > found.hits.length ? <p className="pm-quiet">Add the year or version to narrow it down</p> : null}</section> : null}
                {partHits.length ? <section><h3>Parts</h3><ul>{partHits.map((p) => <li key={p.id}><button type="button" className="pm-row" onClick={() => onPart?.(p.id)}><PartIcon code={p.code} area={p.area_code} size="small" /><span className="pm-itemtext"><strong>{partName(p.name)}</strong><small>{p.area_name}</small></span><Chevron /></button></li>)}</ul></section> : null}
              </div>
            ) : <div className="pm-empty ss-nohits"><PlaceIcon name="magnifying-glass-tilted-left" size="hero" /><h3>Nothing matches</h3><button type="button" className="pm-btn" onClick={() => type("")}>Clear search</button></div>
      ) : null}
    </div>
  );
}

// Drawings: web 4–6 (a car's schedule, by distance, in hard use), phone 6–9
import { ManualBadge } from "../../vehicle-catalog/ManualBadge";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CarFront, ChevronDown, Download, Gauge, List, Milestone, Plus } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { carScheduleExportUrl, downloadCsv, type CarScheduleItem } from "../maintenanceMasterApi";
import { rememberCar, useCarSchedule, useDesk } from "./desk";
import { Chevron, Empty, Failed, Loading, More, PartIcon, Stale, Switch } from "./parts";
import { SET_FOR, SOURCE_WORD, STATUS_WORD, bodyIcon, byArea, carLine, carName, every, kmText, numbersOf, onlyForWords, partName, roadStops, soonerWords, type CatalogCar } from "./scheduleWords";

export function CarPage({ onPick }: { onPick: () => void }) {
  const { token, canWrite, phone, filters, go, form, leaveTo, say, openSchedule } = useDesk();
  const query = useCarSchedule(token, filters.car);
  const car = query.data?.catalog as unknown as CatalogCar | undefined;
  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const [closed, setClosed] = useState(true);
  const hard = filters.use === "hard";
  const road = filters.show === "road";
  useEffect(() => { if (car) rememberCar({ id: car.id, name: carName(car), line: carLine(car), body: car.body_type ?? null }); }, [car]);
  const back = <button type="button" className="pm-iconbtn pm-round" aria-label="Back to Service schedules" onClick={() => go({ car: "", show: "", use: "" }, true)}><ArrowLeft size={20} /></button>;
  const save = () => void downloadCsv(carScheduleExportUrl(filters.car, hard), token, "service-schedule.csv").then(() => say("Schedule downloaded"), () => say("Couldn't download. Try again.", true));
  const more = car ? [
    ...(phone ? [{ icon: CarFront, label: "Pick another car", onClick: onPick }] : []),
    { icon: Milestone, label: "Open in Vehicles", onClick: () => leaveTo("motor-vehicles", { v: "car", make: car.make, model: car.model, car: car.id }) },
    { icon: Download, label: hard ? "Export hard use numbers" : "Export this schedule", onClick: save },
  ] : [];

  if (query.isLoading) return <><header className="pm-head"><div className="pm-titlerow">{back}<h1>Car</h1></div></header><Loading rows={7} /></>;
  if (!query.data || !car) return <><header className="pm-head"><div className="pm-titlerow">{back}<h1>Car</h1></div><button type="button" className="pm-btn" onClick={onPick}>Change car</button></header><Failed what="this car" busy={query.isFetching} onRetry={() => void query.refetch()} /></>;

  const maker = items.filter((i) => i.source_type === "maker_manual").length;
  const shared = items.filter((i) => i.template_scope === "global").length;
  const away = query.data.not_on_car;
  const facts = [["calendar", `${items.length} ${items.length === 1 ? "part" : "parts"}`], ...(maker ? [["green-book", `${maker} from the car maker`]] : []), ...(shared ? [["globe-showing-americas", `${shared} same as every car`]] : [])];
  return (
    <>
      <header className="pm-head ss-pagehead">
        {phone ? null : back}
        <section className="pm-panel ss-carhead">
          {phone ? back : null}
          <PlaceIcon {...bodyIcon(car.body_type)} size="hero" />
          <div className="ss-headtext"><h1>{carName(car)}</h1><p>{carLine(car)}</p><ManualBadge carId={car.id} /></div>
          <div className="pm-headside">
            {phone ? null : <button type="button" className="pm-btn" onClick={onPick}>Change car</button>}
            {canWrite && !phone ? <button type="button" className="pm-btn pm-btn-main" onClick={() => form({ car })}><Plus size={18} aria-hidden="true" />Add a schedule</button> : null}
            <More items={more} />
          </div>
          {items.length ? <ul className="ss-facts">{facts.map(([icon, text]) => <li key={icon}><PlaceIcon name={icon} size="peek" />{text}</li>)}</ul> : null}
        </section>
      </header>
      {items.length ? (
        <div className="ss-switches">
          <Switch label="View" value={road ? "road" : ""} onChange={(show) => go({ show })} options={[{ id: "", label: "List", icon: phone ? undefined : List }, { id: "road", label: "By distance", icon: phone ? undefined : Milestone }]} />
          <Switch label="Driving" value={filters.use} onChange={(use) => go({ use })} options={[{ id: "", label: "Normal" }, { id: "hard", label: "Hard use", icon: phone ? undefined : Gauge, tone: "warm" }]} />
        </div>
      ) : null}
      {!items.length ? <Empty icon="calendar" colour="#dbe6ff" title="No schedule for this car">{canWrite ? <button type="button" className="pm-btn pm-btn-main" onClick={() => form({ car })}>Add a schedule</button> : null}</Empty>
        : <div className="ss-fade" key={`${filters.show}${filters.use}`}>{road ? <Road items={items} hard={hard} onOpen={openSchedule} /> : hard ? <HardList items={items} onOpen={openSchedule} /> : <NormalList items={items} phone={phone} onOpen={openSchedule} />}</div>}
      {away.length ? (
        <section className="pm-panel ss-away">
          <button type="button" className="pm-row" aria-expanded={!closed} onClick={() => setClosed(!closed)}><span className="pm-name">Not on this car</span><span className="pm-tabcount">{away.length}</span><ChevronDown size={20} className="pm-chev" aria-hidden="true" /></button>
          {closed ? null : <ul>{away.map((a) => <li key={a.component_id}><strong>{partName(a.component_name)}</strong><span className="pm-quiet">{a.reason}</span></li>)}</ul>}
        </section>
      ) : null}
      {phone && canWrite ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={() => form({ car })}><Plus size={18} aria-hidden="true" />Add a schedule</button></div> : null}
      <Stale query={query} />
    </>
  );
}

const SET_CHIP = (scope: string) => (scope === "global" ? "pm-chip" : "pm-chip pm-chip-plug");

function Row({ item, hard, sub, onOpen, side }: { item: CarScheduleItem; hard: boolean; sub?: string; onOpen: (id: string) => void; side?: React.ReactNode }) {
  const n = numbersOf(item, hard);
  return (
    <li><button type="button" className="pm-row ss-row" onClick={() => onOpen(item.rule_id)}>
      <PartIcon code={item.component_code} area={item.area_code} />
      <span className="pm-itemtext"><strong>{partName(item.component_name)}</strong>{sub ? <small>{sub}</small> : null}</span>
      <span className="ss-number">{n.text}{side && !n.hardOnly && item.hard_use === "sooner" ? <s>{every(item.interval_km, item.hard_km == null ? item.interval_months : null, item.interval_km_max, item.interval_months_max)}</s> : null}</span>
      <span className="ss-rowchip">{item.status === "needs_checking" ? <span className="pm-chip pm-chip-wait">{STATUS_WORD.needs_checking}</span> : null}{side ?? <>{n.hardOnly ? <span className="pm-chip pm-chip-wait">Hard use only</span> : null}<span className={SET_CHIP(item.template_scope)}>{SET_FOR[item.template_scope] ?? "This model"}</span></>}</span>
      <Chevron />
    </button></li>
  );
}

function NormalList({ items, phone, onOpen }: { items: CarScheduleItem[]; phone: boolean; onOpen: (id: string) => void }) {
  const named = new Set<string>();
  const from = (item: CarScheduleItem) => {
    const parts = [onlyForWords(item.only_for)];
    if (item.manual_title && item.printed_page != null) {
      parts.push(phone || named.has(item.manual_title) ? `Page ${item.printed_page}` : `${item.manual_title}, page ${item.printed_page}`);
      named.add(item.manual_title);
    } else parts.push(item.manual_title ?? SOURCE_WORD[item.source_type] ?? "");
    return parts.filter(Boolean).join(" · ");
  };
  return (
    <section className="pm-panel ss-list">
      {byArea(items).map((area) => (
        <div key={area.id} className="ss-area"><h2><PartIcon code={null} area={area.code} size="peek" />{area.name}</h2>
          <ul>{area.rows.map((item) => <Row key={item.component_id} item={item} hard={false} sub={from(item)} onOpen={onOpen} />)}</ul></div>
      ))}
    </section>
  );
}

function HardList({ items, onOpen }: { items: CarScheduleItem[]; onOpen: (id: string) => void }) {
  const only = items.filter((i) => i.hard_use === "only");
  const sooner = items.filter((i) => i.hard_use === "sooner");
  const same = items.filter((i) => i.hard_use !== "sooner" && i.hard_use !== "only");
  const block = (title: string, rows: CarScheduleItem[], side?: (i: CarScheduleItem) => React.ReactNode, glow = false) => rows.length ? (
    <section className="pm-panel ss-list"><h2 className="ss-listtitle">{title}<span className="pm-tabcount">{rows.length}</span></h2>
      <ul className={glow ? "ss-glow" : undefined}>{rows.map((item) => <Row key={item.component_id} item={item} hard onOpen={onOpen} side={side?.(item) ?? <></>} />)}</ul></section>
  ) : null;
  return (
    <>
      {block("Sooner in hard use", sooner, (i) => <span className="pm-chip pm-chip-wait">{soonerWords(i)}</span>, true)}
      {block("Only in hard use", only)}
      {block("Same as normal", same)}
    </>
  );
}

function Road({ items, hard, onOpen }: { items: CarScheduleItem[]; hard: boolean; onOpen: (id: string) => void }) {
  const { stops, byTime } = roadStops(items, hard);
  const chip = (item: CarScheduleItem, extra?: string) => (
    <li key={item.component_id}><button type="button" className="ss-roadpart" onClick={() => onOpen(item.rule_id)}><PartIcon code={item.component_code} area={item.area_code} size="small" /><span>{partName(item.component_name)}</span>{extra ? <small>{extra}</small> : null}{!hard && item.hard_use === "only" ? <small className="pm-chip pm-chip-wait">Hard use only</small> : null}</button></li>
  );
  return (
    <>
      {stops.length ? <section className="pm-panel ss-road" aria-label="By distance"><ol>{stops.map((stop) => <li key={stop.km} className="ss-stop"><h2>{kmText(stop.km)}</h2><ul>{stop.items.map((item) => chip(item))}</ul></li>)}</ol></section> : null}
      {byTime.length ? <section className="pm-panel ss-bytime"><h2><PlaceIcon name="mantelpiece-clock" size="small" colour="#fff2cc" />By time only</h2><ul>{byTime.map((item) => chip(item, numbersOf(item, hard).text))}</ul></section> : null}
    </>
  );
}

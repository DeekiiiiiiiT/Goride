// Drawings: web 7–8 (a part, no schedule yet), phone 10–11
import { useMemo, useState } from "react";
import { ArrowLeft, Plus, Search, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import type { CSSProperties } from "react";
import type { MaintenanceRule, ScheduleOverview } from "../maintenanceMasterApi";
import { useCars, useDesk, useRules } from "./desk";
import { SourceChip } from "./ByPart";
import { Chevron, Empty, Failed, Loading, PartIcon, Stale } from "./parts";
import { STATUS_WORD, SURE_WORD, areaColour, ownRows, partName, ruleHardOnly, ruleText, rung, statusChip, sureChip, type OwnRow } from "./scheduleWords";

const FIRST = 8;

export function PartPage({ data }: { data: ScheduleOverview }) {
  const { token, canWrite, phone, filters, go, form, openSchedule } = useDesk();
  const query = useRules(token);
  const { cars } = useCars(token);
  const [find, setFind] = useState("");
  const [all, setAll] = useState(false);
  const part = data.parts.find((p) => p.id === filters.part);
  const rules = useMemo(() => (query.data ?? []).filter((r) => String(r.component_id) === filters.part), [query.data, filters.part]);
  const everyone = rules.filter((r) => rung(r) === "global");
  const own = useMemo(() => ownRows(rules, cars), [rules, cars]);
  const back = <button type="button" className="pm-iconbtn pm-round" aria-label="Back to parts" onClick={() => go({ part: "", view: "part" }, true)}><ArrowLeft size={20} /></button>;
  if (!part) return <><header className="pm-head"><div className="pm-titlerow">{back}<h1>Part</h1></div></header><Empty icon="magnifying-glass-tilted-left" title="This part isn't here any more" /></>;
  const add = () => form({ componentId: part.id });
  const hits = own.filter((row) => `${row.title} ${row.years} ${(row.card?.also ?? []).join(" ")}`.toLowerCase().includes(find.trim().toLowerCase()));
  const shown = all || find ? hits : hits.slice(0, FIRST);
  const models = own.filter((r) => r.card).length;
  const live = own.reduce((sum, row) => sum + row.rules.filter((r) => r.status === "active").length, 0);
  const changed = rules.map((r) => String(r.updated_at ?? "")).sort().pop();
  const none = part.group === "as_needed" ? "Done when needed" : "No schedule yet";
  return (
    <>
      <header className="pm-head ss-pagehead">
        {phone ? null : back}
        <section className="pm-panel ss-carhead ss-parthead" style={{ "--pm-group": areaColour(part.area_code) } as CSSProperties}>
          {phone ? back : null}<PartIcon code={part.code} area={part.area_code} size="hero" />
          <div className="ss-headtext"><h1>{partName(part.name)}</h1><p>{part.area_name}</p>
            <div className="pm-chips">{live ? <span className="pm-chip pm-chip-plug">{live} own {live === 1 ? "schedule" : "schedules"}</span> : null}{models ? <span className="pm-chip pm-chip-plug">{models} {models === 1 ? "model" : "models"}</span> : null}{query.data && !rules.length ? <span className="pm-chip">{none}</span> : null}</div></div>
          {canWrite && !phone ? <div className="pm-headside"><button type="button" className="pm-btn pm-btn-main" onClick={add}><Plus size={18} aria-hidden="true" />Add a schedule</button></div> : null}
        </section>
      </header>
      {query.isLoading ? <Loading rows={5} />
        : !query.data ? <Failed what="this part" busy={query.isFetching} onRetry={() => void query.refetch()} />
          : !rules.length ? <Empty icon={part.group === "as_needed" ? "hammer-and-wrench" : "calendar"} colour="#dbe6ff" title={none} line={part.group === "as_needed" ? "Changed when a job calls for it" : undefined}>{canWrite && !phone ? <button type="button" className="pm-btn pm-btn-main" onClick={add}><Plus size={18} aria-hidden="true" />Add a schedule</button> : null}</Empty>
            : <>
              <section className="pm-panel pm-block"><h2>Every car</h2>
                {everyone.length ? <ul className="ss-boxes">{everyone.map((r) => <li key={r.id}><button type="button" className="ss-box ss-everyone" onClick={() => openSchedule(r.id)}><PlaceIcon name="globe-showing-americas" colour="#dbe6ff" /><strong>{ruleText(r) || "No number yet"}</strong><Chips rule={r} /><Chevron /></button></li>)}</ul>
                  : <p className="pm-quiet">Only some models have this on a schedule</p>}</section>
              {own.length ? (
                <section className="pm-panel pm-block">
                  <div className="ss-blockhead"><h2>{phone ? "Own numbers" : "Cars with their own number"}<span className="pm-tabcount">{own.length}</span></h2>
                    {own.length > FIRST ? <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Find a model" placeholder="Find a model" value={find} onChange={(event) => setFind(event.target.value)} />{find ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setFind("")}><X size={18} /></button> : null}</div> : null}</div>
                  {hits.length ? <ul className="ss-boxes">{shown.map((row) => <Own key={row.key} row={row} onOpen={openSchedule} />)}</ul> : <p className="pm-quiet">No model matches</p>}
                  {!find && hits.length > FIRST ? <button type="button" className="pm-btn ss-showall" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${hits.length}`}</button> : null}
                </section>
              ) : null}
              {changed ? <p className="pm-quiet ss-changed">Last changed {new Date(changed).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p> : null}
            </>}
      {phone && canWrite && query.data ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={add}><Plus size={18} aria-hidden="true" />Add a schedule</button></div> : null}
      <Stale query={query} />
    </>
  );
}

function Chips({ rule }: { rule: MaintenanceRule }) {
  const sure = String(rule.confidence ?? "uncertain");
  return <span className="ss-chips">{rule.status !== "active" ? <span className={`pm-chip${statusChip(rule.status)}`}>{STATUS_WORD[rule.status]}</span> : null}{ruleHardOnly(rule) ? <span className="pm-chip pm-chip-wait">Hard use only</span> : null}<SourceChip source={String(rule.source_type ?? "roam_policy")} /><span className={`pm-chip${sureChip(sure)}`}>{SURE_WORD[sure]}</span></span>;
}

function Own({ row, onOpen }: { row: OwnRow; onOpen: (id: string) => void }) {
  const sources = [...new Set(row.rules.map((r) => String(r.source_type ?? "roam_policy")))];
  const books = new Set(row.rules.map((r) => r.manual_id).filter(Boolean)).size;
  const other = [...new Set(row.rules.map((r) => r.status).filter((s) => s !== "active"))];
  return (
    <li><button type="button" className="ss-box" onClick={() => onOpen(row.rules[0].id)}>
      <PlaceIcon {...row.icon} />
      <span className="pm-itemtext"><strong>{row.title}</strong><small>{row.years}</small></span>
      <span className="ss-lines">{row.lines.map((l) => <span key={`${l.label}${l.text}${l.rules[0].status}`}>{l.label ? <small>{l.label}</small> : null}{l.text || "No number yet"}{ruleHardOnly(l.rules[0]) ? <small className="pm-chip pm-chip-wait">Hard use only</small> : null}</span>)}</span>
      <span className="ss-chips">{other.map((s) => <span key={s} className={`pm-chip${statusChip(s)}`}>{STATUS_WORD[s]}</span>)}{sources.map((s) => <SourceChip key={s} source={s} />)}{books > 1 ? <span className="pm-chip">{books} books</span> : null}</span>
      <Chevron />
    </button></li>
  );
}

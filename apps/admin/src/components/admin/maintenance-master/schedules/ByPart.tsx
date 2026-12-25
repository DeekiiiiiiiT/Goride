// Drawings: web 2 "by part", web 17 "filters", web 26 "no match", phone 2, 23, 34
import { useEffect, useMemo, useState } from "react";
import { Check, Search, SlidersHorizontal, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import type { MaintenanceRule, ScheduleOverview, SchedulePart } from "../maintenanceMasterApi";
import { useDesk, useRules } from "./desk";
import { Chevron, Empty, Failed, Loading, NumberCard, PartIcon } from "./parts";
import { SOURCE_ICON, SOURCE_WORD, STATUS_WORD, SURE_WORD, bestOf, byArea, every, filterParts, partName, sureChip, type PartFilters } from "./scheduleWords";

const GROUPS = [["scheduled", "On a schedule", "calendar", "#f8cecc"], ["as_needed", "Done when needed", "hammer-and-wrench", "#dbe6ff"], ["none", "No schedule yet", "hourglass-not-done", "#fff2cc"]] as const;
const CLEAR = { area: "", q: "", src: "", who: "", sure: "", status: "" };
const PAGE = 25;
const SOURCES = ["maker_manual", "part_maker", "roam_policy"];

const ownWords = (p: SchedulePart) => (p.own_models ? `${p.own_models} ${p.own_models === 1 ? "model" : "models"}` : p.own_rules ? `${p.own_rules} other` : "None");
const everyWords = (p: SchedulePart) => (p.everyone ? every(p.everyone.interval_km, p.everyone.interval_months) || every(p.everyone.severe_interval_km, p.everyone.severe_interval_months) : "Only some models");

export function ByPart({ data }: { data: ScheduleOverview }) {
  const { token, phone, canWrite, filters, go, form } = useDesk();
  const [panel, setPanel] = useState(false);
  const [most, setMost] = useState(PAGE);
  const rules = useRules(token, panel || Boolean(filters.status));
  const f = filters as unknown as PartFilters;
  const key = JSON.stringify([f.group, f.area, f.q, f.src, f.who, f.sure, f.status]);
  useEffect(() => setMost(PAGE), [key]);
  const list = rules.data ?? [];
  const anyArea = useMemo(() => filterParts(data.parts, { ...f, area: "" }, list), [data.parts, key, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = f.area ? anyArea.filter((p) => p.area_id === f.area) : anyArea;
  const areas = useMemo(() => byArea(anyArea), [anyArea]);
  const picked = [f.src, f.who, f.sure, f.status].filter(Boolean).length;
  const narrowed = picked || f.q || f.area;
  const scheduled = f.group === "scheduled" || Boolean(f.status);
  const openPart = (part: string) => go({ part }, true);
  const waiting = Boolean(f.status) && !rules.data;
  return (
    <>
      <div className="pm-counts ss-three" role="group" aria-label="Show">
        {GROUPS.map(([id, label, icon, colour]) => <NumberCard key={id} icon={icon} colour={colour} label={label} count={data.parts.filter((p) => p.group === id).length} on={!f.status && f.group === id} onClick={() => go({ group: id, ...CLEAR })} />)}
      </div>
      <div className="pm-findrow">
        <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search a part" placeholder="Search a part" value={f.q} onChange={(event) => go({ q: event.target.value })} />{f.q ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => go({ q: "" })}><X size={18} /></button> : null}</div>
        {scheduled ? <button type="button" className={phone ? "pm-iconbtn pm-round" : "pm-btn"} aria-label={picked ? `Filters, ${picked} on` : "Filters"} onClick={() => setPanel(true)}><SlidersHorizontal size={18} aria-hidden="true" />{phone ? (picked ? <span className="pm-dot" /> : null) : picked ? `Filters · ${picked}` : "Filters"}</button> : null}
      </div>
      {picked ? <div className="pm-chipset">
        {f.src.split(",").filter(Boolean).map((s) => <On key={s} text={SOURCE_WORD[s]} onClear={() => go({ src: f.src.split(",").filter((x) => x !== s).join(",") })} />)}
        {f.who ? <On text={f.who === "every" ? "For every car" : "Own numbers"} onClear={() => go({ who: "" })} /> : null}
        {f.sure ? <On text={SURE_WORD[f.sure]} onClear={() => go({ sure: "" })} /> : null}
        {f.status ? <On text={STATUS_WORD[f.status]} onClear={() => go({ status: "" })} /> : null}
      </div> : null}
      {areas.length > 1 || f.area ? (
        <div className="ss-areas" role="group" aria-label="Area">
          <button type="button" className="pm-pickchip" aria-pressed={!f.area} onClick={() => go({ area: "" })}>All</button>
          {areas.map((a) => <button key={a.id} type="button" className="pm-pickchip" aria-pressed={f.area === a.id} onClick={() => go({ area: f.area === a.id ? "" : a.id })}><PartIcon code={null} area={a.code} size="peek" />{a.name}<small>{a.rows.length}</small></button>)}
        </div>
      ) : null}
      {waiting ? (rules.isError ? <Failed what="these schedules" onRetry={() => void rules.refetch()} /> : <Loading />)
        : !shown.length ? (narrowed
          ? <Empty icon="magnifying-glass-tilted-left" title="No parts match"><button type="button" className="pm-btn" onClick={() => go(CLEAR)}>{f.q && !picked && !f.area ? "Clear search" : "Clear filters"}</button></Empty>
          : <Empty icon="calendar" colour="#dbe6ff" title={f.group === "scheduled" ? "Nothing on a schedule yet" : "Nothing here"}>{canWrite && f.group === "scheduled" ? <button type="button" className="pm-btn pm-btn-main" onClick={() => form({})}>Add a schedule</button> : null}</Empty>)
          : phone || !scheduled ? (
            <ul className={phone ? "pm-placecards" : "ss-partgrid"}>{shown.slice(0, most).map((p) => (
              <li key={p.id}><button type="button" className="pm-panel pm-placecard ss-partcard" onClick={() => openPart(p.id)}><PartIcon code={p.code} area={p.area_code} />
                <span className="pm-itemtext"><strong>{partName(p.name)}</strong><small>{scheduled && p.group === "scheduled" ? everyWords(p) : p.area_name}</small>{scheduled && p.own_rules ? <span className="pm-chip pm-chip-plug">{ownWords(p)}</span> : null}</span><Chevron /></button></li>))}</ul>
          ) : (
            <section className="pm-panel pm-tablecard"><table className="pm-table"><thead><tr><th>Part</th><th>Every car</th><th>Own numbers</th><th data-col="source">Source</th><th data-col="sure">How sure</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{shown.slice(0, most).map((p) => { const source = p.everyone?.source_type ?? bestOf(p.sources, SOURCES); const sure = p.everyone?.confidence ?? bestOf(p.confidences, ["confirmed", "likely", "uncertain"]); return (
                <tr key={p.id} onClick={() => openPart(p.id)}>
                  <td><button type="button" className="pm-namecell" onClick={(event) => { event.stopPropagation(); openPart(p.id); }}><PartIcon code={p.code} area={p.area_code} /><span className="pm-itemtext"><strong>{partName(p.name)}</strong><small>{p.area_name}</small></span></button></td>
                  <td>{p.group === "scheduled" ? p.everyone ? everyWords(p) : <span className="pm-quiet">Only some models</span> : <span className="pm-quiet">Nothing live</span>}</td>
                  <td>{p.own_rules ? ownWords(p) : <span className="pm-quiet">None</span>}</td>
                  <td data-col="source">{source ? <SourceChip source={source} /> : null}</td>
                  <td data-col="sure">{sure ? <span className={`pm-chip${sureChip(sure)}`}>{SURE_WORD[sure]}</span> : null}</td>
                  <td><Chevron /></td>
                </tr>); })}</tbody></table></section>
          )}
      {!waiting && shown.length > most ? <div className="ss-more"><span className="pm-quiet">{most} of {shown.length}</span><button type="button" className="pm-btn" onClick={() => setMost(most + PAGE)}>Show more</button></div> : null}
      {panel ? <PartFilterPanel parts={data.parts} rules={list} rulesReady={Boolean(rules.data)} now={f} onClose={() => setPanel(false)} onApply={(next) => { setPanel(false); go(next); }} /> : null}
    </>
  );
}

const On = ({ text, onClear }: { text: string; onClear: () => void }) => <button type="button" className="pm-pickchip pm-filteron" aria-label={`Remove ${text}`} onClick={onClear}>{text}<X size={16} aria-hidden="true" /></button>;
export const SourceChip = ({ source }: { source: string }) => <span className={`pm-chip ss-source${source === "maker_manual" ? " pm-chip-used" : ""}`}><PlaceIcon name={SOURCE_ICON[source] ?? "shield"} size="peek" colour="#ffffff" />{SOURCE_WORD[source] ?? "Roam"}</span>;

function PartFilterPanel({ parts, rules, rulesReady, now, onClose, onApply }: { parts: SchedulePart[]; rules: MaintenanceRule[]; rulesReady: boolean; now: PartFilters; onClose: () => void; onApply: (next: Record<string, string>) => void }) {
  const [draft, setDraft] = useState({ src: now.src, who: now.who, sure: now.sure, status: now.status });
  const total = filterParts(parts, { ...now, ...draft }, rules).length;
  const on = draft.src.split(",").filter(Boolean);
  const chips = (key: "who" | "sure" | "status", label: string, rows: Array<[string, string]>) => <section><h3>{label}</h3><div className="pm-chipset" role="group" aria-label={label}>{rows.map(([value, text]) => <button key={value || "any"} type="button" className="pm-pickchip" aria-pressed={draft[key] === value} onClick={() => setDraft({ ...draft, [key]: value })}>{text}</button>)}</div></section>;
  const wait = Boolean(draft.status) && !rulesReady;
  return (
    <Popup title="Filters" side width={440} onClose={onClose} footer={<><button type="button" className="pm-btn" onClick={() => setDraft({ src: "", who: "", sure: "", status: "" })}>Clear</button><button type="button" className="pm-btn pm-btn-main pm-grow" disabled={wait} onClick={() => onApply(draft)}>{wait ? "Loading…" : `Show ${total} ${total === 1 ? "part" : "parts"}`}</button></>}>
      <section><h3>Source</h3><div role="group" aria-label="Source">{SOURCES.map((s) => { const active = on.includes(s); return (
        <button key={s} type="button" className="pm-row" role="checkbox" aria-checked={active} onClick={() => setDraft({ ...draft, src: SOURCES.filter((x) => (x === s ? !active : on.includes(x))).join(",") })}>
          <PlaceIcon name={SOURCE_ICON[s]} colour={s === "maker_manual" ? "#d5e8d4" : s === "part_maker" ? "#ffe6cc" : "#dbe6ff"} size="small" /><span className="pm-name">{SOURCE_WORD[s]}</span><span className="pm-count">{filterParts(parts, { ...now, ...draft, src: s }, rules).length}</span><span className="pm-tick" aria-hidden="true">{active ? <Check size={14} className="sr-only" /> : null}</span>
        </button>); })}</div></section>
      {chips("who", "Which cars", [["", "Any"], ["every", "Every car"], ["own", "Own numbers"]])}
      {chips("sure", "How sure", [["", "Any"], ["confirmed", "Checked"], ["likely", "Likely"], ["uncertain", "Not sure"]])}
      {chips("status", "Status", [["", "Live"], ["needs_checking", "Needs checking"], ["draft", "Draft"]])}
    </Popup>
  );
}

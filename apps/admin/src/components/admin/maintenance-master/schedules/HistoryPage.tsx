// Drawings: web 23–24 (history, one change), phone 30–32
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Download, Search, SlidersHorizontal, X } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { downloadCsv, fetchMaintenanceHistoryKind, historyExportUrl } from "../maintenanceMasterApi";
import { fetchJobs } from "../jobs/jobsApi";
import { buildHistoryEntries, initials, type HistoryEntry, type HistoryKind } from "../historySentences";
import { useDesk, useRules } from "./desk";
import { Chevron, Empty, Failed, Loading, Stale } from "./parts";

const KINDS = [["all", "All", "card-file-box"], ["schedules", "Schedules", "calendar"], ["jobs", "Jobs", "hammer-and-wrench"], ["sections", "Sections", "file-folder"], ["links", "Also-do links", "link"], ["supplies", "Supplies", "package"]] as const;
const RANGES = [["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["0", "All time"]] as const;
const FACE: Record<HistoryKind, [string, string, string]> = { schedule: ["calendar", "#f8cecc", "Schedule"], job: ["hammer-and-wrench", "#dbe6ff", "Job"], section: ["file-folder", "#fff2cc", "Section"], link: ["link", "#e1d5e7", "Also do"], supply: ["package", "#ffe6cc", "Supply"], may_need: ["package", "#d5e8d4", "May need"] };
/** The server gives the newest 200 changes. */
const MOST = 200;

export function HistoryPage() {
  const { token, phone, filters, go, say, openSchedule } = useDesk();
  const kind = (KINDS.some(([id]) => id === filters.kind) ? filters.kind : "all") as (typeof KINDS)[number][0];
  const query = useQuery({ queryKey: ["service-schedules", "history", kind], queryFn: () => fetchMaintenanceHistoryKind(token, kind), staleTime: 30_000, networkMode: "always", retry: 1 });
  const jobs = useQuery({ queryKey: ["service-schedules", "job-names"], queryFn: () => fetchJobs(token), staleTime: 300_000, networkMode: "always", retry: 1 });
  const rules = useRules(token);
  const [open, setOpen] = useState<HistoryEntry | null>(null);
  const [ranges, setRanges] = useState(false);
  const entries = useMemo(() => {
    if (!query.data) return [];
    const j = jobs.data;
    const from = (rows: Array<{ id: string; name: string }> | undefined, other: string) => { const map = new Map((rows ?? []).map((r) => [r.id, r.name])); return (id: unknown) => map.get(String(id)) ?? other; };
    return buildHistoryEntries(query.data, { job: from(j?.jobs, "a job"), group: from(j?.groups, "a group"), section: from(j?.sectionGroups.flatMap((g) => g.sections), "a section"), supply: from(j?.supplies, "a supply") });
  }, [query.data, jobs.data]);
  const since = Number(filters.days) ? Date.now() - Number(filters.days) * 86_400_000 : 0;
  const words = filters.find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = entries.filter((e) => (!since || Date.parse(e.createdAt) >= since) && words.every((w) => e.sentence.toLowerCase().includes(w)));
  const days: Array<{ day: string; items: HistoryEntry[] }> = [];
  for (const e of shown) {
    const day = new Date(e.createdAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    if (days[days.length - 1]?.day !== day) days.push({ day, items: [] });
    days[days.length - 1].items.push(e);
  }
  const save = () => void downloadCsv(historyExportUrl(), token, "service-schedules-history.csv").then(() => say("History downloaded"), () => say("Couldn't download. Try again.", true));
  const range = RANGES.find(([d]) => d === filters.days)?.[1] ?? "Last 30 days";
  const live = open?.entityId && (rules.data ?? []).some((r) => r.id === open.entityId) ? open.entityId : "";
  return (
    <>
      <header className="pm-head"><h1>History</h1><button type="button" className={phone ? "pm-iconbtn pm-round" : "pm-btn"} aria-label="Export" onClick={save}><Download size={18} aria-hidden="true" />{phone ? null : "Export"}</button></header>
      <div className="pm-findrow"><div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search history" placeholder="Search history" value={filters.find} onChange={(event) => go({ find: event.target.value })} />{filters.find ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => go({ find: "" })}><X size={18} /></button> : null}</div>
        <button type="button" className="pm-btn" aria-label={`Dates: ${range}`} onClick={() => setRanges(true)}><SlidersHorizontal size={18} aria-hidden="true" />{range}</button></div>
      <div className="ss-areas" role="group" aria-label="Kind">{KINDS.map(([id, label, icon]) => <button key={id} type="button" className="pm-pickchip" aria-pressed={kind === id} onClick={() => go({ kind: id })}><PlaceIcon name={icon} size="peek" />{label}</button>)}</div>
      {query.isLoading ? <Loading rows={7} /> : !query.data ? <Failed what="history" busy={query.isFetching} onRetry={() => void query.refetch()} />
        : !shown.length ? <Empty icon="card-file-box" colour="#dbe6ff" title={entries.length ? "No changes match" : "No changes yet"}>{entries.length ? <button type="button" className="pm-btn" onClick={() => go({ find: "", days: "0" })}>{filters.find ? "Clear search" : "See all time"}</button> : null}</Empty>
          : days.map((d) => <section key={d.day} className="pm-panel ss-list ss-history"><h2 className="ss-listtitle">{d.day}</h2><ul>{d.items.map((e) => { const [icon, colour, word] = FACE[e.kind]; return (
            <li key={e.key}><button type="button" className="pm-row" onClick={() => setOpen(e)}><PlaceIcon name={icon} colour={colour} size="small" /><span className="pm-itemtext"><strong>{e.sentence.replace(/\.$/, "")}</strong><small>{word} · {e.actor}</small></span><time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</time><Chevron /></button></li>); })}</ul></section>)}
      {query.data && query.data.length >= MOST && shown.length ? <p className="pm-quiet ss-changed">Newest {MOST} changes</p> : null}
      {ranges ? <Popup title="Dates" onClose={() => setRanges(false)}><div role="radiogroup" aria-label="Dates">{RANGES.map(([d, label]) => <button key={d} type="button" role="radio" aria-checked={filters.days === d} className="pm-row" onClick={() => { setRanges(false); go({ days: d }); }}><span className="pm-name">{label}</span><span className="pm-radio" aria-hidden="true" /></button>)}</div></Popup> : null}
      {open ? <Popup title={FACE[open.kind][2]} icon={FACE[open.kind][0]} colour={FACE[open.kind][1]} width={560} onClose={() => setOpen(null)} footer={live ? <button type="button" className="pm-btn pm-btn-main pm-grow" onClick={() => { setOpen(null); openSchedule(live); }}>Open this schedule</button> : undefined}>
        <p className="ss-ask">{open.sentence.replace(/\.$/, "")}</p>
        <div className="ss-who"><span className="ss-face" aria-hidden="true">{initials(open.actor)}</span><span className="pm-itemtext"><strong>{open.actor}</strong><small>{new Date(open.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</small></span></div>
        {open.changes.length ? <ul className="ss-changes">{open.changes.map((c) => <li key={c.field}><h3>{c.field.charAt(0).toUpperCase() + c.field.slice(1)}</h3><span>{c.before || "Empty"}</span><ArrowRight size={16} aria-hidden="true" /><b>{c.after || "Empty"}</b></li>)}</ul> : null}
      </Popup> : null}
      <Stale query={query} />
    </>
  );
}

/** Dominion → Logos: every company that needs a logo, in one place (docs/plans/dominion-logos.md). */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CloudOff, ImageUp, Lock, Search, SearchX } from "lucide-react";
import { LogoTile, plainName, type LogoGroup } from "@roam/roam-shared";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import "@roam/platform-ops-ui/places/look/placesLook.css";
import { LeaveAsk } from "../routes/LeaveAsk";
import { AddLogos } from "./AddLogos";
import { Initials } from "./Initials";
import { LogoCard } from "./LogoCard";
import { GROUPS, loadLogos, LOGOS_KEY, usesText, type Company } from "./logosApi";
import { useFileDrop } from "./useFileDrop";
import "./logos.css";

type Show = "all" | "missing" | "done";
const SHOWS: Show[] = ["all", "missing", "done"];
const LABEL: Record<Show, string> = { all: "All", missing: "Missing", done: "Done" };
const start = () => {
  const at = new URLSearchParams(window.location.search), group = at.get("group"), show = at.get("show") as Show;
  return { group: GROUPS.some((one) => one.id === group) ? group as LogoGroup : null, show: SHOWS.includes(show) ? show : "all" as Show };
};

export function LogosPage({ canWrite }: { canWrite: boolean }) {
  const queries = useQueryClient();
  const list = useQuery({ queryKey: LOGOS_KEY, queryFn: loadLogos, networkMode: "always", retry: 1 });
  const [{ group, show }, setView] = useState(start);
  const [words, setWords] = useState("");
  const [adding, setAdding] = useState<File[] | null>(null);
  const [open, setOpen] = useState<Company | null>(null);
  const companies = list.data ?? [];

  /** Kept in the address, so a reload or a shared link opens the same list. */
  const view = (next: Partial<{ group: LogoGroup | null; show: Show }>) => {
    const to = { group, show, ...next }, url = new URL(window.location.href);
    if (to.group) url.searchParams.set("group", to.group); else url.searchParams.delete("group");
    if (to.show !== "all") url.searchParams.set("show", to.show); else url.searchParams.delete("show");
    window.history.replaceState(window.history.state, "", url);
    setView(to);
  };
  const refresh = () => Promise.all([list.refetch(), queries.invalidateQueries({ queryKey: ["catalog-makers"] }), queries.invalidateQueries({ queryKey: ["places-taxonomy"] })]);

  // With a pop-up open, that pop-up takes the files.
  const over = useFileDrop(canWrite && !adding && !open && companies.length > 0 ? setAdding : null);

  const asked = plainName(words);
  const inGroup = companies.filter((one) => !group || one.group === group);
  const count = { all: inGroup.length, done: inGroup.filter((one) => one.logo).length, missing: inGroup.filter((one) => !one.logo).length };
  // A search looks everywhere, whatever is picked.
  const shown = asked
    ? companies.filter((one) => [one.name, ...one.aliases].some((name) => plainName(name).includes(asked)))
    : inGroup.filter((one) => show === "all" || (show === "done") === Boolean(one.logo));
  const sections = GROUPS.map((one) => ({ ...one, rows: shown.filter((row) => row.group === one.id).sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)) })).filter((one) => one.rows.length);

  if (!list.data) {
    return list.isError ? (
      <div className="pm"><div className="pm-panel pm-empty" role="alert"><CloudOff size={36} aria-hidden="true" /><h3>Couldn't load logos</h3><button type="button" className="pm-btn pm-btn-main" onClick={() => void list.refetch()}>Try again</button></div></div>
    ) : (
      <div className="pm" aria-busy="true" aria-label="Loading logos"><div className="pm-skel" style={{ height: 56 }} /><div className="pm-skel" style={{ height: 84 }} /><div className="pm-skel" style={{ height: 480 }} /></div>
    );
  }

  return (
    <div className="pm" data-testid="logos-page">
      <header className="pm-head lg-head">
        <div><h1>Logos</h1><p>{companies.filter((one) => one.logo).length} of {companies.length} done</p></div>
        {canWrite ? <button type="button" className="pm-btn pm-btn-main" onClick={() => setAdding([])}><ImageUp size={20} aria-hidden="true" />Add logos</button>
          : <span className="pm-chip pm-readonly"><Lock size={16} aria-hidden="true" />View only</span>}
      </header>
      {list.isError ? <div className="pm-panel pm-note" role="alert"><CloudOff size={20} aria-hidden="true" /><span>Couldn't refresh. This may be out of date.</span><button type="button" className="pm-btn" onClick={() => void list.refetch()}>Try again</button></div> : null}

      <div className="lg-groups" role="group" aria-label="Groups" tabIndex={0}>
        {GROUPS.map((one) => {
          const all = companies.filter((row) => row.group === one.id), done = all.filter((row) => row.logo).length;
          if (!all.length) return null;
          return (
            <button key={one.id} type="button" className="pm-panel lg-group" aria-pressed={group === one.id} onClick={() => { setWords(""); view({ group: group === one.id ? null : one.id }); }}>
              <PlaceIcon name={one.picture} colour={one.colour} size="card" />
              <span className="lg-grouptext"><strong>{one.label}</strong><small>{done} of {all.length}</small><i aria-hidden="true"><b style={{ width: `${(done / all.length) * 100}%` }} /></i></span>
            </button>
          );
        })}
      </div>

      <div className="lg-tools">
        <label className="pm-search"><Search size={20} aria-hidden="true" /><input type="search" placeholder="Search companies" aria-label="Search companies" value={words} onChange={(event) => setWords(event.target.value)} /></label>
        <div className="pm-tabs" role="group" aria-label="Show">
          {SHOWS.map((one) => <button key={one} type="button" className="pm-tab" aria-pressed={!asked && show === one} onClick={() => { setWords(""); view({ show: one }); }}>{LABEL[one]}<span className="pm-tabcount">{count[one]}</span></button>)}
        </div>
      </div>

      {sections.map((one) => (
        <section key={one.id} className="lg-section" aria-label={one.label}>
          {group && !asked ? null : <h2>{one.label}</h2>}
          <ul className="lg-grid">
            {one.rows.map((company) => (
              <li key={company.id}>
                <button type="button" className="pm-panel lg-card" aria-label={`${company.name}, ${company.logo ? "has a logo" : "no logo yet"}`} onClick={() => setOpen(company)}>
                  <LogoTile src={company.logo} size={64}><Initials company={company} /></LogoTile>
                  <strong>{company.name}</strong>
                  {usesText(company) ? <small>{usesText(company)}</small> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {sections.length ? null : asked
        ? <div className="pm-panel pm-empty"><SearchX size={32} aria-hidden="true" /><h3>No company called "{words.trim()}"</h3><button type="button" className="pm-btn" onClick={() => setWords("")}>Clear</button></div>
        : show === "missing"
          ? <div className="pm-panel pm-empty"><CheckCircle2 size={36} className="lg-ok" aria-hidden="true" /><h3>Every one has a logo</h3></div>
          : <div className="pm-panel pm-empty"><ImageUp size={36} aria-hidden="true" /><h3>No logos yet</h3>{canWrite ? <button type="button" className="pm-btn pm-btn-main" onClick={() => setAdding([])}>Add logos</button> : null}</div>}

      {over ? <div className="lg-over" aria-hidden="true"><ImageUp size={48} /><strong>Drop your logos</strong></div> : null}
      {adding ? <AddLogos companies={companies} first={adding} onSaved={refresh} onClose={() => setAdding(null)} /> : null}
      {open ? <LogoCard company={open} canWrite={canWrite} onSaved={refresh} onClose={() => setOpen(null)} /> : null}
      <LeaveAsk />
    </div>
  );
}

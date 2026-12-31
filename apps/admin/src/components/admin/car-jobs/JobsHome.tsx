// Stitch web 1 and 10, phone 1 and 10: one card per car that needs something, and the cars that are finished.
import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { toast } from "sonner";
import { researchApi } from "../../../services/researchEngineService";
import { noticeText, openTrustedSources, useResearchNotices } from "../research-engine/ResearchNoticeBanners";
import { FleetChip } from "../research-engine/fleet-car/FleetCarPage";
import { PlugChip } from "../research-engine/plug-car/PlugCarPage";
import { spoken } from "../research-engine/plug-car/plugWaitingApi";
import { Btn, Chip, CouldNotLoad, IconBtn, InfoTip, NoMatch, PIcon, SearchBox } from "../parts-database/kit/pdbKit";
import { ROUND } from "../parts-database/find/sectionShared";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { CarDot, Menu, PhoneFoot, useMore, type MenuItem } from "../platforms/platformsKit";
import { where } from "../data-quality/qualityKit";
import { factsLine, gapWords, isWaiting, matchesText, nextWords, roadOf, stopOf, type CarItem, type JobItem, type JobList } from "./carJobsApi";
import { Road, STOPS, StopDot } from "./carJobsKit";
import type { Go, JobsPlace } from "./carJobsUrl";

const NAME = "pdb-head break-words text-[19px] font-extrabold leading-6 md:text-[21px]";

/** One strip at a time: whatever stops research, or research switched off. */
function Notice({ engineOff, onSettings }: { engineOff: boolean; onSettings: () => void }) {
  const notices = useResearchNotices();
  const first = notices[0];
  const said = engineOff ? { text: "Research is off", target: "settings" as const } : first ? noticeText(first) : null;
  if (!said) return null;
  return (
    <div className="pdb-glass flex flex-col gap-3 rounded-[20px] p-4 md:flex-row md:items-center" data-testid="jobs-notice">
      <span className="flex min-w-0 flex-1 items-center gap-3 text-[15px]"><PIcon name={engineOff ? "power_settings_new" : "pause_circle"} size={22} className="shrink-0 text-[var(--pdb-warn)]" />{said.text}</span>
      <Btn onClick={said.target === "settings" ? onSettings : openTrustedSources}>{said.target === "settings" ? "Open settings" : "Open trusted sources"}</Btn>
    </div>
  );
}

function JobCard({ item, canWrite, onOpen }: { item: JobItem; canWrite: boolean; onOpen: () => void }) {
  const waiting = isWaiting(item);
  // A car somebody typed can be all capitals; the page that answers it writes it the same way.
  const name = waiting ? `${spoken(item.make)} ${spoken(item.model)}` : `${item.make} ${item.model}`;
  const words = nextWords(item);
  const steps = waiting ? { car: "open", manual: "open", schedule: "open", page: "open", parts: "open" } as const : item.steps;
  return (
    <li className="pdb-glass flex flex-col gap-5 rounded-[24px] p-4 md:gap-7 md:p-7" data-testid="job-card" data-job={waiting ? item.job : item.id}>
      <div className="flex min-w-0 items-start gap-4">
        <span className="md:hidden"><CarDot make={item.make} size={48} /></span>
        <span className="hidden md:block"><CarDot make={item.make} size={64} /></span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className={NAME}>{name}</h2>
          <p className="break-words text-[15px] leading-5 text-[var(--pdb-muted)]">{factsLine(item)}</p>
          {waiting ? (
            <span className="mt-1.5 flex flex-wrap gap-2">
              <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-[var(--pdb-danger-bg)] px-3 py-1 text-[13px] font-semibold text-[var(--pdb-danger)]"><PIcon name="lock" size={15} />Can't be used yet</span>
              {item.app === "fleet" ? <FleetChip /> : <PlugChip />}
              {item.waiting > 1 ? <Chip icon="schedule">{item.waiting} waiting</Chip> : null}
            </span>
          ) : null}
        </div>
      </div>
      <div className="mt-auto flex flex-col gap-5">
        <Road steps={steps} now={waiting ? "car" : stopOf(item.next)} />
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-[15px] text-[var(--pdb-muted)]">{words.line}</p>
          <Btn kind={waiting ? "primary" : "secondary"} className="shrink-0 !whitespace-nowrap" onClick={onOpen} aria-label={`${canWrite ? words.button : "Open"}: ${name}`} data-testid="job-next">{canWrite ? words.button : "Open"}</Btn>
        </div>
      </div>
    </li>
  );
}

function PastRow({ item, onOpen }: { item: CarItem; onOpen: () => void }) {
  const at = roadOf(item.steps);
  return (
    <li>
      <button type="button" data-testid="job-past" onClick={onOpen} className="flex min-h-[72px] w-full items-center gap-3 rounded-[16px] px-2 py-3 text-left hover:bg-[var(--pdb-raised)] md:gap-4 md:px-4">
        <CarDot make={item.make} size={44} />
        <span className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-center md:gap-6">
          <span className="min-w-0 md:flex-1">
            <span className="pdb-head block break-words text-[16px] font-bold leading-5">{item.make} {item.model}</span>
            <span className="block break-words text-[14px] leading-5 text-[var(--pdb-muted)]">{factsLine(item)}</span>
          </span>
          <span className="hidden items-center gap-1.5 md:flex">{STOPS.map((s) => <StopDot key={s.id} state={at[s.id]} icon={s.icon} size={22} />)}</span>
          {item.gaps.length ? <span className="text-[14px] text-[var(--pdb-muted)] md:w-[220px]">{gapWords(item.gaps)}</span> : <span className="hidden md:block md:w-[220px]" />}
          <span className="md:w-[150px]"><Chip tone={item.gaps.length ? "warn" : "ok"} icon={item.gaps.length ? "remove_circle" : "check_circle"}>{item.gaps.length ? "Ready, with gaps" : "Ready"}</Chip></span>
        </span>
        <PIcon name="chevron_right" size={22} className="shrink-0 text-[var(--pdb-faint)]" />
      </button>
    </li>
  );
}

export function JobsHome({ query, place, token, canWrite, engineOff, go, onStart }: {
  query: UseQueryResult<JobList>; place: JobsPlace; token: string; canWrite: boolean; engineOff: boolean; go: Go; onStart: () => void;
}) {
  const [searching, setSearching] = useState(Boolean(place.q));
  const [sending, setSending] = useState(false);
  const d = query.data;
  const past = place.list === "history";
  const items = (d?.items ?? []).filter((i) => !place.q.trim() || matchesText(i, place.q));
  const more = useMore(items.length, 0, 40);
  const open = (i: JobItem) => (isWaiting(i) ? go({ waiting: i.job, app: i.app, view: "" }) : go({ job: i.id, stop: "", view: "" }));
  const again = async () => {
    if (sending) return;
    setSending(true);
    try {
      const { requeued: n } = await researchApi.reprocessQueued(token);
      toast.success(`${n} waiting ${n === 1 ? "lookup" : "lookups"} sent again`, where());
    } catch (e) { toast.error(e instanceof Error ? e.message : "That didn't work. Try again.", where()); } finally { setSending(false); }
  };
  const menu: MenuItem[] = [
    { label: "All research", icon: "manage_search", onClick: () => go({ view: "research", rows: "parts" }) },
    { label: "Research settings", icon: "tune", onClick: () => go({ view: "settings" }) },
    { label: "Download list", icon: "download", onClick: () => void researchApi.exportCsv(token).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "The list didn't download. Try again.", where())) },
    ...(canWrite ? [{ label: "Send waiting research again", icon: "sync", onClick: () => void again() }] : []),
  ];
  const box = <SearchBox value={place.q} onChange={(q) => go({ q }, "replace")} placeholder="Search a car or frame code" label="Search a car or frame code" testId="jobs-search" />;
  const back = () => goDominionPage("vehicles-home");
  const pills = (
    <div role="group" aria-label="What to show" className="flex w-full gap-1 rounded-[18px] bg-[var(--pdb-raised)] p-1 md:w-auto md:gap-3 md:bg-transparent md:p-0">
      {([["needs", "Needs you", d?.needs], ["history", "History", null]] as const).map(([id, name, n]) => (
        <button key={id} type="button" aria-pressed={place.list === id} data-testid={`jobs-${id}`} onClick={() => go({ list: id }, "replace")} className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[14px] px-5 text-[15px] font-semibold transition md:min-h-[44px] md:flex-none md:rounded-[16px] ${place.list === id ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)] shadow-[0_6px_14px_-6px_rgba(109,74,255,0.6)]" : "text-[var(--pdb-text)] md:bg-[var(--pdb-solid)]"}`}>
          {name}{n != null ? <span className={`pdb-num flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-[13px] ${place.list === id ? "bg-[rgba(255,255,255,0.22)]" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"}`} data-testid="jobs-needs-count">{n}</span> : null}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <div className="fixed inset-x-0 top-[var(--dv-bar,0px)] z-[25] flex h-16 items-center gap-2 border-b border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 md:hidden" data-testid="jobs-phone-bar">
        <button type="button" aria-label="Back to Vehicles" onClick={back} className={ROUND}><PIcon name="arrow_back" size={22} /></button>
        <h1 className="pdb-head min-w-0 flex-1 truncate text-[18px] font-bold">Pending catalog</h1>
        <button type="button" aria-label="Search" aria-expanded={searching} onClick={() => { if (searching) go({ q: "" }, "replace"); setSearching(!searching); }} className={ROUND}><PIcon name={searching ? "search_off" : "search"} size={22} /></button>
        <Menu items={menu} />
      </div>
      <header className="hidden items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back to Vehicles" onClick={back} />
        <h1 className="pdb-head text-[32px] font-extrabold leading-tight tracking-tight">Pending catalog</h1>
        <InfoTip label="About Pending catalog" text="Cars people use, and what each one still needs." />
        <span className="flex-1" />
        {canWrite ? <Btn kind="primary" icon="add" onClick={onStart} data-testid="jobs-start">Start a car</Btn> : null}
        <Menu items={menu} />
      </header>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {pills}
        <div className="hidden w-[340px] md:block">{box}</div>
      </div>
      {searching ? <div className="md:hidden">{box}</div> : null}
      <Notice engineOff={engineOff} onSettings={() => go({ view: "settings" })} />
      {!d ? query.isError ? <CouldNotLoad onRetry={() => void query.refetch()} /> : (
        <div className="grid gap-4 md:grid-cols-2 md:gap-6" aria-busy="true" aria-label="Loading" data-testid="jobs-loading">{[0, 1, 2, 3].map((n) => <div key={n} className="pdb-skel h-[250px] rounded-[24px]" />)}</div>
      ) : (
        <>
          {query.isError ? <p role="status" className="flex items-center gap-2 text-[14px] text-[var(--pdb-warn)]" data-testid="jobs-stale"><PIcon name="cloud_off" size={20} />Couldn't refresh. Showing the last list.</p> : null}
          {items.length ? past ? (
            <ul className="pdb-glass flex flex-col divide-y divide-[var(--pdb-border)] rounded-[24px] p-2 md:p-3">{(items as CarItem[]).slice(0, more.shown).map((i) => <PastRow key={i.id} item={i} onOpen={() => open(i)} />)}</ul>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 md:gap-6">{items.slice(0, more.shown).map((i) => <JobCard key={isWaiting(i) ? i.job : i.id} item={i} canWrite={canWrite} onOpen={() => open(i)} />)}</ul>
          ) : place.q.trim() ? <NoMatch text={`No car matches "${place.q.trim()}"`} onClear={() => go({ q: "" }, "replace")} /> : (
            <div className="pdb-glass flex flex-col items-center gap-3 rounded-[24px] px-6 py-14 text-center" data-testid="jobs-empty">
              <StopDot state={past ? "open" : "done"} icon="history" size={64} />
              <p className="pdb-head text-[21px] font-extrabold">{past ? "No finished cars yet" : "Every car is ready"}</p>
            </div>
          )}
          {more.more ? <span ref={more.end} className="pdb-skel h-20 rounded-[24px]" aria-hidden /> : null}
          {!past && d.other > 0 ? (
            <button type="button" data-testid="jobs-other" onClick={() => go({ view: "other", rows: "parts" })} className="pdb-glass flex min-h-[64px] w-full items-center gap-3 rounded-[24px] px-4 text-left md:px-7">
              <PIcon name="help" size={24} className="text-[var(--pdb-accent)]" />
              <span className="pdb-head text-[16px] font-bold">Other questions</span>
              <span className="pdb-num flex h-7 min-w-7 items-center justify-center rounded-full bg-[var(--pdb-tint)] px-2 text-[14px] text-[var(--pdb-accent)]">{d.other}</span>
              <span className="flex-1" />
              <PIcon name="chevron_right" size={22} className="text-[var(--pdb-faint)]" />
            </button>
          ) : null}
        </>
      )}
      {canWrite ? <PhoneFoot><Btn kind="primary" icon="add" onClick={onStart} data-testid="jobs-start-phone">Start a car</Btn></PhoneFoot> : null}
    </>
  );
}

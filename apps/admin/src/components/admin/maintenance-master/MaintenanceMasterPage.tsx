import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, CalendarClock, Download, Gauge, History, Inbox, Package, Plus, Search, Wrench } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { useAddress } from "@roam/platform-ops-ui/places/look/useAddress.ts";
import { usePhone } from "@roam/platform-ops-ui/places/register/PlaceForms.tsx";
import "@roam/platform-ops-ui/places/look/placesLook.css";
import "@roam/platform-ops-ui/places/register/places.css";
import "@roam/platform-ops-ui/places/review/review.css";
import "./maintenanceMasterTheme.css";
import "./schedules/serviceSchedules.css";
import { useAuth } from "../../auth/AuthContext";
import { SectionTabs, type SectionTab } from "../SectionTabs";
import { fetchAllMaintenanceCategories, fetchMaintenanceGovernanceFlag, loadRoamPolicyStarter, type MaintenanceRule } from "./maintenanceMasterApi";
import type { MaintenanceServiceCategory } from "../../../types/maintenance";
import { JobsTab } from "./jobs/JobsTab";
import { ManualsTab } from "./manuals/ManualsTab";
import { SuppliesTab } from "./supplies/SuppliesTab";
import { ByCar, CarSearch } from "./schedules/ByCar";
import { ByPart } from "./schedules/ByPart";
import { CarPage } from "./schedules/CarPage";
import { CarPicker } from "./schedules/CarPicker";
import { HardUsePanel } from "./schedules/HardUsePanel";
import { HistoryPage } from "./schedules/HistoryPage";
import { PartPage } from "./schedules/PartPage";
import { ReviewPage } from "./schedules/ReviewPage";
import { ScheduleForm } from "./schedules/ScheduleForm";
import { ScheduleSheet } from "./schedules/ScheduleSheet";
import { ADDRESS, DeskContext, useCars, useOverview, useRefresh, useRules, type Desk, type FormPreset } from "./schedules/desk";
import { startDraft, type Draft } from "./schedules/draft";
import { Failed, Loading, More, Notice, Stale, Switch } from "./schedules/parts";

const TABS: SectionTab[] = [
  { id: "schedules", label: "Schedules", icon: CalendarClock },
  { id: "manuals", label: "Manuals", icon: BookOpen },
  { id: "jobs", label: "Jobs", icon: Wrench },
  { id: "supplies", label: "Supplies", icon: Package },
  { id: "review", label: "Review", icon: Inbox },
  { id: "history", label: "History", icon: History },
];
const WRITE_ROLES = new Set(["platform_owner", "platform_support", "platform_catalog_editor"]);
const always = { staleTime: 60_000, networkMode: "always", retry: 1 } as const;

/** Dominion → Service schedules: what each car needs, its manuals, jobs and supplies, what waits, and what changed. */
export function MaintenanceMasterPage({ onNavigate }: { onNavigate: (page: string, params?: Record<string, string>) => void }) {
  const { session, role } = useAuth();
  const token = session?.access_token ?? "";
  const canWrite = WRITE_ROLES.has(String(role ?? ""));
  const owner = role === "platform_owner";
  const phone = usePhone();
  const { filters, go, open: openSchedule, close: closeSchedule } = useAddress(ADDRESS, "schedule");
  const tab = TABS.some((t) => t.id === filters.tab) ? filters.tab : "schedules";

  const flag = useQuery({ queryKey: ["service-schedules", "on"], queryFn: () => fetchMaintenanceGovernanceFlag(token), enabled: Boolean(token), ...always });
  const overview = useOverview(token);
  const cars = useCars(token);
  const client = useQueryClient();
  const refresh = useRefresh();

  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [start, setStart] = useState<Draft | null>(null);
  const [upload, setUpload] = useState<{ platformId: string; name: string; at: number } | null>(null);
  const [popup, setPopup] = useState<"" | "car" | "hard" | "search" | "starter">("");
  const say = useCallback((text: string, bad = false) => setNote({ text, bad }), []);
  useEffect(() => {
    if (!note || note.bad) return;
    const timer = window.setTimeout(() => setNote(null), 5000);
    return () => window.clearTimeout(timer);
  }, [note]);

  // Manuals, Jobs and Supplies step up one level inside themselves; the arrow shows only when they are a level down.
  const step = useRef<(() => boolean) | null>(null);
  const [down, setDown] = useState(false);
  const registerBack = useCallback((fn: (() => boolean) | null, isDown = false) => { step.current = fn; setDown(Boolean(fn) && isDown); }, []);

  const carList = cars.cars;
  const form = useCallback((preset: FormPreset) => { const next = startDraft(preset, carList); setUpload(null); setStart(next); setDraft(next); }, [carList]);
  const desk = useMemo<Desk>(() => ({ token, canWrite, owner, phone, filters, go, openSchedule, closeSchedule, say, form, leaveTo: onNavigate }), [token, canWrite, owner, phone, filters, go, openSchedule, closeSchedule, say, form, onNavigate]);

  // A copied link opens at the top of its own page, and so does every tab, part and car.
  const place = `${tab}|${filters.car}|${filters.part}|${filters.view}`;
  useEffect(() => { window.scrollTo({ top: 0 }); document.querySelector("main")?.scrollTo?.({ top: 0 }); }, [place]);

  if (!token) return null;
  if (flag.data === false) return <div className="pm"><section className="pm-panel pm-empty"><PlaceIcon name="calendar" colour="#dbe6ff" size="hero" /><h2>Service schedules are off</h2><p>Turn them on in Settings</p></section></div>;

  const data = overview.data;
  const waiting = data ? data.review.pairs + data.review.requests + data.review.checking : 0;
  const openTab = (id: string) => { setUpload(null); go({ ...ADDRESS, tab: id }, true); };
  const pickCar = (id: string) => { setPopup(""); go({ car: id, part: "", show: "", use: "" }, true); };
  const waitingForBook = Boolean(draft && upload);
  const view = filters.view === "part" ? "part" : "car";

  const home = (
    <>
      <header className="pm-head"><div className="pm-titlerow"><h1>Service schedules</h1>{canWrite || role === undefined ? null : <span className="pm-chip">View only</span>}</div>
        <div className="pm-headside">
          {phone ? <button type="button" className="pm-iconbtn pm-round" aria-label="Search cars and parts" onClick={() => setPopup("search")}><Search size={20} /></button> : <button type="button" className="pm-btn" onClick={() => setPopup("hard")}><Gauge size={18} aria-hidden="true" />Hard use rule</button>}
          {canWrite && !phone ? <button type="button" className="pm-btn pm-btn-main" onClick={() => form({})}><Plus size={18} aria-hidden="true" />Add a schedule</button> : null}
          <More items={[...(phone && canWrite ? [{ icon: Plus, label: "Add a schedule", onClick: () => form({}) }] : []), ...(phone ? [{ icon: Gauge, label: "Hard use rule", onClick: () => setPopup("hard") }] : []), ...(owner ? [{ icon: Download, label: "Add Roam's starter set", onClick: () => setPopup("starter") }] : [])]} />
        </div></header>
      <Switch label="Show schedules" value={view} onChange={(next) => go({ view: next })} options={[{ id: "car", label: "By car" }, { id: "part", label: "By part" }]} />
      {data ? <div className="ss-stack ss-fade" key={view}>{view === "part" ? <ByPart data={data} /> : <ByCar data={data} onPick={() => setPopup("car")} />}</div>
        : overview.isError ? <Failed what="the schedules" busy={overview.isFetching} onRetry={() => void overview.refetch()} /> : <Loading rows={5} cards={phone ? 0 : 4} />}
      {phone && data ? view === "car" ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={() => setPopup("car")}>Pick a car</button></div>
        : canWrite ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={() => form({})}><Plus size={18} aria-hidden="true" />Add a schedule</button></div> : null : null}
      <Stale query={overview} />
    </>
  );
  const needsData = (page: (ready: NonNullable<typeof data>) => React.ReactNode) => (data ? page(data) : overview.isError ? <Failed what="this page" busy={overview.isFetching} onRetry={() => void overview.refetch()} /> : <Loading rows={6} />);

  return (
    <DeskContext.Provider value={desk}>
      <div className="pm ss">
        <SectionTabs label="Service schedules" open={tab} onOpen={openTab} tabs={TABS.map((t) => (t.id === "review" ? { ...t, waiting } : t))} />
        <div className="pm-page pm-places" key={`${tab}|${filters.car}|${filters.part}`}>
          {tab === "schedules" ? filters.car ? <CarPage onPick={() => setPopup("car")} /> : filters.part ? needsData((d) => <PartPage data={d} />) : home : null}
          {tab === "review" ? needsData((d) => <ReviewPage data={d} />) : null}
          {tab === "history" ? <HistoryPage /> : null}
          {tab === "manuals" || tab === "jobs" || tab === "supplies" ? (
            <div className="maintenance-master-stitch ss-older">
              <h1 className="sr-only">{TABS.find((t) => t.id === tab)?.label}</h1>
              {down ? <button type="button" className="pm-iconbtn pm-round ss-olderback" aria-label="Back" onClick={() => void step.current?.()}><ArrowLeft size={20} /></button> : null}
              <div>
                {tab === "manuals" ? <Manuals token={token} cars={cars.query.data?.items ?? []} canEdit={canWrite} owner={owner} upload={upload} registerBack={registerBack} onChanged={() => void refresh()} onCars={() => void client.invalidateQueries({ queryKey: ["vehicle-catalog-picker"] })} /> : null}
                {tab === "jobs" ? <JobsTab token={token} canWrite={canWrite} registerBack={registerBack} /> : null}
                {tab === "supplies" ? <SuppliesTab token={token} canWrite={canWrite} registerBack={registerBack} /> : null}
              </div>
            </div>
          ) : null}
        </div>
        {data && filters.schedule && !draft ? <ScheduleSheet key={filters.schedule} data={data} /> : null}
        {data && draft && !waitingForBook ? <ScheduleForm data={data} draft={draft} start={start ?? draft} onDraft={setDraft} onClose={() => setDraft(null)} onUpload={(platformId, name) => { setUpload({ platformId, name, at: Date.now() }); go({ ...ADDRESS, tab: "manuals" }, true); }} /> : null}
        {waitingForBook ? <div className="pm-float" role="status"><span>Your schedule is kept</span><button type="button" className="pm-btn pm-btn-main" onClick={() => { setUpload(null); void refresh(); go({ ...ADDRESS }, true); }}>Back to the schedule</button></div> : null}
        {popup === "car" ? <CarPicker confirm="See its schedule" onClose={() => setPopup("")} onPick={(car) => pickCar(car.id)} /> : null}
        {popup === "hard" ? <HardUsePanel onClose={() => setPopup("")} /> : null}
        {popup === "search" && data ? <Popup title="Search" full onClose={() => setPopup("")}><CarSearch parts={data.parts} onOpen={pickCar} onPart={(part) => { setPopup(""); go({ part }, true); }} /></Popup> : null}
        {popup === "starter" ? <Starter token={token} onClose={() => setPopup("")} onDone={async (text) => { setPopup(""); await refresh(); say(text); }} /> : null}
        {note ? <Notice text={note.text} bad={note.bad} onClose={() => setNote(null)} /> : null}
      </div>
    </DeskContext.Provider>
  );
}

const NO_RULES: MaintenanceRule[] = [];
const ignore = () => {};
function Manuals({ token, cars, canEdit, owner, upload, registerBack, onChanged, onCars }: { token: string; cars: Parameters<typeof ManualsTab>[0]["catalog"]; canEdit: boolean; owner: boolean; upload: { platformId: string; name: string; at: number } | null; registerBack: (fn: (() => boolean) | null, down?: boolean) => void; onChanged: () => void; onCars: () => void }) {
  const rules = useRules(token);
  const kinds = useQuery({ queryKey: ["service-schedules", "categories"], queryFn: () => fetchAllMaintenanceCategories(token), ...always });
  const parts = useMemo(() => ((kinds.data ?? []) as unknown as MaintenanceServiceCategory[]).filter((c) => c.kind === "component"), [kinds.data]);
  return <ManualsTab token={token} catalog={cars} rules={rules.data ?? NO_RULES} categories={parts} canEdit={canEdit} canApprove={owner} uploadRequest={upload} onCountChanged={ignore} onRulesChanged={onChanged} onCatalogChanged={onCars} registerBack={registerBack} />;
}

function Starter({ token, onClose, onDone }: { token: string; onClose: () => void; onDone: (text: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async () => {
    setBusy(true); setError("");
    try {
      const { created, skipped, unmatched } = await loadRoamPolicyStarter(token);
      await onDone([`Added ${created.length}`, `${skipped.length} already there`, unmatched.length ? `${unmatched.length} without a part` : ""].filter(Boolean).join(", "));
    } catch (e) { setBusy(false); setError(navigator.onLine ? (e instanceof Error && e.message) || "Couldn't add them. Nothing was changed." : "You're offline. Nothing was changed."); }
  };
  return (
    <Popup title="Add Roam's starter set?" icon="shield" busy={busy} onClose={onClose} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={() => void add()}>{busy ? "Adding…" : "Add them"}</button></>}>
      <p>Adds Roam&apos;s own numbers as drafts. No car uses a draft until you save it as live.</p>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
